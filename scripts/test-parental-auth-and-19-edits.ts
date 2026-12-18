/**
 * Focused Verification Suite:
 *  A. USA VOYAGER — Additional Parental Authorization Requirement (Minors < 18)
 *  B. All 19 Visual, Copy, Onboarding & No-Assumed-Teacher Edits
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WelcomeQuestionnaireCard } from '../src/components/WelcomeQuestionnaireCard.tsx';
import {
  AGE_CONFIRM_BUTTON_ES,
  FINAL_SAVE_BUTTON_ES,
  OFFICIAL_WELCOME_MESSAGE_ES,
  PARENTAL_ADULT_GREETING_ES,
  PARENTAL_PRESENCE_REQUEST_ES,
  RESUME_CONVERSATION_LABEL_ES,
  applyStudentOnboardingAnswerToState,
  buildPausedMinorProfilePayload,
  buildQuestionnaireLiveContextSummary,
  buildQuestionnaireProfilePayload,
  buildQuestionnaireStepPrompt,
  commitApprovedStepAnswer,
  createInitialQuestionnaireState,
  getAgeAdaptiveInterestPresets,
  getQuestionnaireStepOrder,
  isMinorAccountPendingParentalVerification,
  markParentalAdultPresent,
  pauseOnboardingAwaitingParent,
  submitParentalAuthorizationForm,
  validateParentalAuthorizationSubmission,
} from '../src/domain/WelcomeQuestionnaire.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

const noop = () => {};
const renderCard = (state: ReturnType<typeof createInitialQuestionnaireState>) =>
  renderToStaticMarkup(
    React.createElement(WelcomeQuestionnaireCard, {
      state,
      selectedLang: 'ES',
      isDarkMode: false,
      onConfirmName: noop,
      onConfirmAge: noop,
      onConfirmCountry: noop,
      onParentalAdultPresent: noop,
      onPauseParentalAuthorization: noop,
      onSubmitParentalAuthorization: noop,
      onOpenPrivacyPolicy: noop,
      onOpenTermsOfService: noop,
      onConfirmInterests: noop,
      onConfirmWeeklyTime: noop,
      onConfirmSchedule: noop,
      onConfirmTeacherReferral: noop,
      onSelectOption: noop,
      onEditStep: noop,
      onApproveAndSaveAll: noop,
    })
  );

console.log('Running USA Voyager Parental Authorization & 19 Edits Verification Suite...\n');

test('A1. Minor (<18) enters parental_authorization immediately after Age with verbatim request; Adults (18+) skip it', () => {
  let minor = createInitialQuestionnaireState(null, true);
  minor = commitApprovedStepAnswer(minor, 'name', { firstName: 'Mateo', lastName: 'Luna' });
  minor = commitApprovedStepAnswer(minor, 'age', 11);
  assert.equal(minor.step, 'parental_authorization');
  assert.equal(minor.answers.parentalAuthorization.phase, 'AWAITING_ADULT_PRESENCE');

  assert.equal(
    PARENTAL_PRESENCE_REQUEST_ES,
    'Para continuar, necesito que tu mamá, papá o tutor legal esté contigo.\n\nPor favor, llámale y cuéntale que quieres aprender inglés con Voyager.\n\nNecesito su autorización para que podamos continuar.'
  );
  assert.equal(buildQuestionnaireStepPrompt('parental_authorization', minor.answers, 'ES'), PARENTAL_PRESENCE_REQUEST_ES);

  // Voice/tool cannot auto-fill or bypass parental_authorization
  const voiceBlocked = applyStudentOnboardingAnswerToState(minor, {
    countryOfResidence: 'México',
    confirmDraft: true,
    approveAll: true,
  });
  assert.equal(voiceBlocked.nextState.step, 'parental_authorization');
  assert.equal(voiceBlocked.shouldConfirmDraft, false);
  assert.equal(voiceBlocked.shouldFinalizeAll, false);

  // Item 5 & 6: Awaiting-adult card shows warning icon, spoken-only text (not written inside card), and unselected 1pt black outline pills
  const awaitingHtml = renderCard(minor);
  assert.ok(awaitingHtml.includes('data-testid="parental-awaiting-warning-icon"'));
  assert.ok(!awaitingHtml.includes('Para continuar, necesito que tu mamá'), 'Awaiting-adult text must be spoken by Voyager, not written inside the card');
  assert.ok(awaitingHtml.includes('border-[1pt] border-black bg-transparent'), 'Default pills must have no background and 1pt black outline');
  assert.ok(!awaitingHtml.includes('bg-[#00FFFF] hover:bg-[#00E5E5] text-[#0D1E4A]'), 'No pill should be pre-selected with cyan background');

  // Adult (18+) skips parental_authorization directly to country_of_residence
  let adult = createInitialQuestionnaireState(null, true);
  adult = commitApprovedStepAnswer(adult, 'name', { firstName: 'Elena', lastName: 'Cruz' });
  adult = commitApprovedStepAnswer(adult, 'age', 18);
  assert.equal(adult.step, 'country_of_residence');
  assert.equal(getQuestionnaireStepOrder('PROFESSIONAL', 18).includes('parental_authorization'), false);
});

test('A2. Pause when no parent/guardian is available preserves ONLY permitted info, blocks free plan/educational access, and allows resuming later', () => {
  let minor = createInitialQuestionnaireState(null, true);
  minor = commitApprovedStepAnswer(minor, 'name', { firstName: 'Sofía', lastName: 'Ríos' });
  minor = commitApprovedStepAnswer(minor, 'age', 14);
  const paused = pauseOnboardingAwaitingParent(minor);
  assert.equal(paused.step, 'parental_authorization');
  assert.equal(paused.answers.parentalAuthorization.phase, 'PAUSED_AWAITING_ADULT');
  assert.ok(paused.answers.parentalAuthorization.pausedAt);

  const pausedPayload = buildPausedMinorProfilePayload(paused.answers);
  assert.equal(pausedPayload.name, 'Sofía Ríos');
  assert.equal(pausedPayload.age, 14);
  assert.equal(pausedPayload.accountActivated, false);
  assert.equal(pausedPayload.parentalConsentVerified, false);
  assert.equal(pausedPayload.parentalAuthorizationStatus, 'PAUSED_AWAITING_ADULT');
  assert.equal(pausedPayload.freePlanAccessGranted, false);
  assert.equal(pausedPayload.educationalFeaturesGranted, false);
  assert.equal(pausedPayload.onboardingCompleted, false);
  assert.equal('country' in pausedPayload, false, 'Paused minor payload must preserve ONLY permitted info');

  // Gate detects paused minor as pending parental verification
  assert.equal(isMinorAccountPendingParentalVerification(pausedPayload), true);

  // Resuming from saved paused profile lands right back on parental_authorization
  const resumed = createInitialQuestionnaireState(pausedPayload, true);
  assert.equal(resumed.step, 'parental_authorization');
  assert.equal(resumed.answers.firstName, 'Sofía');
  assert.equal(resumed.answers.age, 14);

  const pausedHtml = renderCard(paused);
  assert.ok(pausedHtml.includes('data-testid="parental-paused-panel"'));
  assert.ok(pausedHtml.includes('data-testid="parental-resume-adult-present-btn"'));
});

test('A3. Adult direct greeting, 4 adult-only fields, mandatory policy/free-plan reviews, no credit card, and physical presence alone insufficient', () => {
  let minor = createInitialQuestionnaireState(null, true);
  minor = commitApprovedStepAnswer(minor, 'name', { firstName: 'Diego', lastName: 'Paz' });
  minor = commitApprovedStepAnswer(minor, 'age', 12);

  const adultPresent = markParentalAdultPresent(minor);
  assert.equal(adultPresent.answers.parentalAuthorization.phase, 'ADULT_FORM');
  assert.equal(
    PARENTAL_ADULT_GREETING_ES,
    'Bienvenido a Voyager. Para autorizar el acceso del menor a nuestra plataforma educativa, necesitamos que usted complete personalmente la siguiente información.'
  );
  assert.equal(buildQuestionnaireStepPrompt('parental_authorization', adultPresent.answers, 'ES'), PARENTAL_ADULT_GREETING_ES);

  const formHtml = renderCard(adultPresent);
  assert.ok(formHtml.includes('data-testid="parental-adult-form"'));
  // Item 7: Written greeting & notice box removed from card (explained verbally by Voyager)
  assert.ok(!formHtml.includes('Bienvenido a Voyager. Para autorizar'));
  assert.ok(!formHtml.includes('No se requiere tarjeta de crédito'));
  // Item 8: Name broken into First & Last name
  assert.ok(formHtml.includes('data-testid="guardian-first-name-input"'));
  assert.ok(formHtml.includes('data-testid="guardian-last-name-input"'));
  assert.ok(formHtml.includes('data-testid="guardian-relationship-select"'));
  assert.ok(formHtml.includes('data-testid="guardian-phone-input"'));
  assert.ok(formHtml.includes('data-testid="guardian-email-input"'));
  // Item 9: Only ONE acceptance checkbox
  const checkboxCount = (formHtml.match(/type="checkbox"/g) || []).length;
  assert.equal(checkboxCount, 1, 'Parental form must have strictly ONE acceptance checkbox');
  assert.ok(formHtml.includes('data-testid="guardian-single-acceptance-checkbox"'));
  // Item 3: Confirm button matches Google logo green (#34A853)
  assert.ok(formHtml.includes('bg-[#34A853]'));

  // Item 10: Validation collects & defines ALL missing requirements at once
  const invalid = validateParentalAuthorizationSubmission({
    guardianFirstName: 'Felipe',
    guardianLastName: '',
    guardianRelationship: 'Padre',
    guardianPhone: '',
    guardianEmail: '',
    completedPersonallyByAdult: false,
    reviewedPrivacyPolicy: false,
    reviewedTermsOfService: false,
    reviewedFreePlanBenefits: false,
    explicitConsentGiven: false,
  });
  assert.equal(invalid.valid, false);
  assert.ok(Array.isArray(invalid.missingRequirements) && invalid.missingRequirements.length === 4);
  assert.ok(invalid.error?.includes('Apellido'));
  assert.ok(invalid.error?.includes('Número de teléfono válido'));
  assert.ok(invalid.error?.includes('Correo electrónico válido'));
  assert.ok(invalid.error?.includes('Confirmación y aceptación'));

  // Valid adult submission with split first/last name advances to country_of_residence while keeping consentVerified=false & accountActivated=false
  const submitted = submitParentalAuthorizationForm(adultPresent, {
    guardianFirstName: 'Carlos',
    guardianLastName: 'Paz',
    guardianRelationship: 'Padre',
    guardianPhone: '+1 (555) 234-5678',
    guardianEmail: 'carlos.paz@example.com',
    completedPersonallyByAdult: true,
    reviewedPrivacyPolicy: true,
    reviewedTermsOfService: true,
    reviewedFreePlanBenefits: true,
    explicitConsentGiven: true,
  });
  assert.equal(submitted.valid, true, submitted.error || '');
  assert.equal(submitted.nextState.step, 'country_of_residence');
  const pa = submitted.nextState.answers.parentalAuthorization;
  assert.equal(pa.guardianFirstName, 'Carlos');
  assert.equal(pa.guardianLastName, 'Paz');
  assert.equal(pa.guardianFullName, 'Carlos Paz');
  assert.equal(pa.phase, 'PENDING_VERIFICATION');
  assert.equal(pa.creditCardRequired, false);
  assert.equal(pa.physicalPresenceAloneInsufficient, true);
  assert.equal(pa.consentVerified, false);
  assert.equal(pa.verificationMechanismStatus, 'PENDING_LEGAL_REVIEW');

  // Final minor profile payload must NOT activate account or grant free plan / educational features yet
  const payload = buildQuestionnaireProfilePayload(submitted.nextState.answers, null, 'ES');
  assert.equal(payload.accountActivated, false);
  assert.equal(payload.parentalConsentVerified, false);
  assert.equal(payload.parentalAuthorizationStatus, 'PENDING_VERIFICATION');
  assert.equal(payload.freePlanAccessGranted, false);
  assert.equal(payload.educationalFeaturesGranted, false);
  assert.equal(isMinorAccountPendingParentalVerification(payload), true);

  // Live context includes strict adult-only spoken explanation instructions
  const liveCtx = buildQuestionnaireLiveContextSummary(adultPresent, 'ES');
  assert.ok(liveCtx.includes('MANDATORY PARENTAL AUTHORIZATION'));
  assert.ok(liveCtx.includes('No se requiere tarjeta de crédito'));
  assert.ok(liveCtx.includes('Política de Privacidad'));
  assert.ok(liveCtx.includes('PARENTAL_FORM_ADULT_ONLY') || liveCtx.includes('NEVER ask the minor'));
});

test('B1. Gold color chip (#D9A830) for avatar & Google logo, Google green (#34A853), 100% Cyan (#00FFFF), and no-pill warning resume button', () => {
  const indexCss = fs.readFileSync('src/index.css', 'utf8');
  assert.ok(indexCss.includes('--voyager-yellow: #FFFF00;'));
  assert.ok(indexCss.includes('--voyager-cyan: #00FFFF;'));
  // Passport role colors remain untouched
  assert.ok(indexCss.includes('--passport-bg: #0D1E4A;'));
  assert.ok(indexCss.includes('--passport-bg: #2C0C14;'));
  assert.ok(indexCss.includes('--passport-bg: #03291B;'));

  const liveAgentSrc = fs.readFileSync('src/components/LiveAgent.tsx', 'utf8');
  assert.ok(liveAgentSrc.includes('bg-[#D9A830] hover:bg-[#C69727]'), 'Google logo circle must use gold color chip #D9A830');
  assert.ok(liveAgentSrc.includes('w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#D9A830]'), 'Voyager chat robot icon must use gold color chip #D9A830');
  assert.ok(liveAgentSrc.includes('bg-[#00FFFF] text-[#0D1E4A]'));
  assert.ok(liveAgentSrc.includes('data-testid="minor-parental-verification-gate"'));
});

test('B2. Exact welcome copy with "así", no forward > arrow anywhere in onboarding, Google green checkmarks, no duplicate country rows, shortened 11–13 interests', () => {
  assert.equal(
    OFFICIAL_WELCOME_MESSAGE_ES,
    'Yo soy USA Voyager, tu pasaporte al inglés americano. Para comenzar, por favor, escribe tu nombre completo en las casillas de abajo. Luego, pulsa el botón que confirma tu nombre y así podremos continuar nuestra conversación.'
  );
  assert.equal(RESUME_CONVERSATION_LABEL_ES, 'Continúa conversación');
  assert.equal(AGE_CONFIRM_BUTTON_ES, '¿Es esta tu edad?');
  assert.equal(FINAL_SAVE_BUTTON_ES, 'Guarda mis datos');

  // Item 12: shortened AGE_11_13 interests
  assert.deepEqual(
    getAgeAdaptiveInterestPresets({ age: 11, track: 'ESTUDIO', schoolLevel: 'ELEMENTARY_SCHOOL' }).map((p) => p.labelES),
    ['Deportes', 'Videojuegos', 'Música', 'Ciencia', 'Arte', 'Mundo de Aventuras']
  );

  const cardSrc = fs.readFileSync('src/components/WelcomeQuestionnaireCard.tsx', 'utf8');
  assert.ok(!cardSrc.includes('onboarding-nav-next-btn'), 'Forward > button must be completely removed across all onboarding steps');

  // Step 1 Name: "Confirma nombre" & no > arrow
  let s = createInitialQuestionnaireState(null, true);
  const nameHtml = renderCard(s);
  assert.ok(nameHtml.includes('Confirma nombre'));
  assert.ok(!nameHtml.includes('Confirmar nombre'));
  assert.ok(!nameHtml.includes('onboarding-nav-next-btn'));

  // Step 2 Age: "¿Es esta tu edad?" button next to green check, no separate duplicate text above
  s = commitApprovedStepAnswer(s, 'name', { firstName: 'Mateo', lastName: 'Ríos' });
  const ageHtml = renderCard(s);
  assert.ok(ageHtml.includes('¿Es esta tu edad?'));
  assert.ok(!ageHtml.includes('Sí, esa es mi edad.'));

  // Step Country: "Selecciona el país donde vives" & zero duplicate option rows below dropdown
  s = commitApprovedStepAnswer(s, 'age', 22);
  assert.equal(s.step, 'country_of_residence');
  const countryHtml = renderCard(s);
  assert.ok(countryHtml.includes('Selecciona el país donde vives'));
  assert.ok(!countryHtml.includes('Selecciona tu país de residencia'));
  assert.ok(!countryHtml.includes('questionnaire-option-'), 'Duplicate country button rows must be eliminated');

  // Step Interests: "Confirma tus intereses"
  s = commitApprovedStepAnswer(s, 'country_of_residence', 'México');
  s = commitApprovedStepAnswer(s, 'track', 'ESTUDIO');
  s = commitApprovedStepAnswer(s, 'student_school_level', 'COLLEGE_UNIVERSITY');
  s = commitApprovedStepAnswer(s, 'student_goal', 'ACADEMIC_SUCCESS');
  const interestsHtml = renderCard(s);
  assert.ok(interestsHtml.includes('Confirma tus intereses'));

  // Step Weekly Time: "Horas que puedo dedicar al estudio"
  s = commitApprovedStepAnswer(s, 'personal_interests', ['Deportes y entretenimiento']);
  const weeklyHtml = renderCard(s);
  assert.ok(weeklyHtml.includes('Horas que puedo dedicar al estudio'));

  // Step Schedule: "Confirma horario"
  s = commitApprovedStepAnswer(s, 'student_weekly_time', 4);
  const scheduleHtml = renderCard(s);
  assert.ok(scheduleHtml.includes('Confirma horario'));

  // Step Teacher Referral: "Confirma" (when yes/input shown)
  s = commitApprovedStepAnswer(s, 'student_schedule', [
    { dayOfWeek: 1, enabled: true, startTime: '18:00', endTime: '20:00', repeats: true },
  ]);
  s = commitApprovedStepAnswer(s, 'english_level', 'EVERYDAY_CONVERSATIONS');
  const referralHtml = renderCard(s);
  assert.ok(referralHtml.includes('data-testid="teacher-referral-form"'));
  assert.ok(cardSrc.includes("{isES ? 'Confirma' : 'Confirm'}"));

  // Step Final Review: "Guarda mis datos"
  s = commitApprovedStepAnswer(s, 'teacher_referral', {
    referredByTeacher: false,
    referringTeacherName: '',
    referringTeacherId: null,
    referringTeacherRegistered: false,
    referralAuthorizationGranted: false,
  });
  const reviewHtml = renderCard(s);
  assert.ok(reviewHtml.includes('Guarda mis datos'));
  assert.ok(!reviewHtml.includes('Guardar mis datos'));
});

test('B3. Item 19 & Server/Rules safeguards: No assumed teachers, server PARENTAL_FORM_ADULT_ONLY guard, and local firestore.rules minor gate', () => {
  const liveAgentSrc = fs.readFileSync('src/components/LiveAgent.tsx', 'utf8');
  assert.ok(!liveAgentSrc.includes('Profesor García'), 'Must not hardcode Profesor García');
  assert.ok(!liveAgentSrc.includes('Lecciones de mi Profesora'), 'Must not assume an assigned teacher for lessons');

  const roadmapSrc = fs.readFileSync('src/components/RoadmapPanel.tsx', 'utf8');
  assert.ok(!roadmapSrc.includes('Profesora Voyager'), 'Must not fabricate Profesora Voyager teacher messages');
  assert.ok(roadmapSrc.includes('const hasAssignedTeacher = Boolean('), 'Must conditionally hide Profe breakdown when no teacher is assigned');

  const calendarSrc = fs.readFileSync('src/components/ActivityCalendar.tsx', 'utf8');
  assert.ok(calendarSrc.includes('hasAssignedTeacherForExport'), 'Must suppress Alejandra François export tasks when no teacher is assigned');
  assert.ok(calendarSrc.includes('hasAssignedTeacherForTasks'), 'Must suppress Alejandra François baseline tasks when no teacher is assigned');

  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.ok(serverSrc.includes('PARENTAL_FORM_ADULT_ONLY'), 'server.ts must block onboarding tool calls during parental_authorization');
  assert.ok(serverSrc.includes('MANDATORY PARENTAL AUTHORIZATION'), 'server.ts must match the live parental authorization context header');
  assert.ok(serverSrc.includes('escribe tu nombre completo'));
  assert.ok(serverSrc.includes('pulsa el botón que confirma tu nombre'));

  const rulesSrc = fs.readFileSync('firestore.rules', 'utf8');
  assert.ok(rulesSrc.includes('isSafeMinorActivationCreate'));
  assert.ok(rulesSrc.includes('isSafeMinorActivationUpdate'));
});

console.log(`\nALL ${passed} PARENTAL AUTHORIZATION & 19 EDITS TESTS PASSED!`);
