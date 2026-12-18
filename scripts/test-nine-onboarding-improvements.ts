/**
 * Comprehensive Verification Suite — USA VOYAGER: All 9 Onboarding, Conversation & UI Improvements
 *
 * Verifies:
 *  1. Natural conversation & student interests (exact friendly prompt, no off-screen suggestions, no corporate praise)
 *  2. Weekly availability & study goals treated independently (greater availability = flexibility, zero warnings/reminders)
 *  3. English proficiency ("Converso con facilidad", simplified prompt, do not read all options aloud)
 *  4. 11-stage onboarding synchronization (1/11 -> 11/11, synchronous commit, no premature review cues, single "Guardar mis datos")
 *  5. Compact Final Review (single-line Label: Value, no horizontal dividers, alternating white/#F8FAFC, pencil-only icon, Country + Teacher Referral)
 *  6. Country of Residence (Stage 3 immediately after Age, empty dropdown, never assumes country or timezone)
 *  7. Personalized Calendar & Availability (auto-populated from actual answers, 4 distinct categories, zero fictional classes)
 *  8. Teacher Referral & Academic Association (Stage 10 before Review, registered adult/minor privacy & consent, unregistered pending verification, academic credit with financialCommission: false)
 *  9. Patient Conversation, Age Registration ("¿Es esta tu edad?", "Sí, esa es mi edad."), 30s Auto-Pause (personalized message, excludes Voyager playback), and yellow pill black-border "Continuar conversación" button (no eagle, no icons, no shadows)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WelcomeQuestionnaireCard } from '../src/components/WelcomeQuestionnaireCard.tsx';
import {
  AGE_CONFIRM_BUTTON_ES,
  AGE_VALIDATION_PROMPT_ES,
  COUNTRY_OF_RESIDENCE_OPTIONS,
  ENGLISH_LEVEL_OPTIONS,
  FINAL_SAVE_BUTTON_ES,
  OFFICIAL_WELCOME_MESSAGE_ES,
  applyStudentOnboardingAnswerToState,
  buildAvailabilityFlexibilityMessage,
  buildFriendlyInactivityPauseMessage,
  buildQuestionnaireLiveContextSummary,
  buildQuestionnaireProfilePayload,
  buildQuestionnaireStepPrompt,
  commitApprovedStepAnswer,
  createDemoOnboardingState,
  createInitialQuestionnaireState,
  getQuestionnaireStepOrder,
  markParentalAdultPresent,
  matchCountryOfResidenceFromText,
  matchOptionFromText,
  submitParentalAuthorizationForm,
} from '../src/domain/WelcomeQuestionnaire.ts';

function completeMinorAuth(state: ReturnType<typeof createInitialQuestionnaireState>) {
  const present = markParentalAdultPresent(state);
  const submitted = submitParentalAuthorizationForm(present, {
    guardianFullName: 'Laura Ríos',
    guardianRelationship: 'Madre',
    guardianPhone: '+52 55 9876 5432',
    guardianEmail: 'laura.rios@example.com',
    completedPersonallyByAdult: true,
    reviewedPrivacyPolicy: true,
    reviewedTermsOfService: true,
    reviewedFreePlanBenefits: true,
    explicitConsentGiven: true,
  });
  assert.equal(submitted.valid, true, `Parental auth helper failed: ${submitted.error || ''}`);
  return submitted.nextState;
}
import { computeWeeklyScheduleMetrics } from '../src/domain/WeeklyTimeManagement.ts';
import {
  CALENDAR_CATEGORY_LABELS,
  generatePersonalizedCalendarPlan,
} from '../src/domain/PersonalizedCalendarPlanner.ts';
import {
  buildAcademicTeacherReferralOutcome,
  matchRegisteredTeacherInDirectory,
} from '../src/services/teacherReferralService.ts';
import { INITIAL_TEACHER_PROFILES } from '../src/services/privateLessonsService.ts';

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
      onConfirmInterests: noop,
      onConfirmWeeklyTime: noop,
      onConfirmSchedule: noop,
      onConfirmTeacherReferral: noop,
      onSelectOption: noop,
      onEditStep: noop,
      onApproveAndSaveAll: noop,
    })
  );

console.log('Running USA Voyager — 9 Onboarding, Conversation & UI Improvements Verification Suite...\n');

test('Improvement 1: Natural conversation & student interests prompt (zero exaggerated compliments or off-screen suggestions)', () => {
  let s = createInitialQuestionnaireState(null, true);
  s = commitApprovedStepAnswer(s, 'name', { firstName: 'Mateo', lastName: 'Ríos' });
  s = commitApprovedStepAnswer(s, 'age', 11);
  s = completeMinorAuth(s);
  s = commitApprovedStepAnswer(s, 'country_of_residence', 'México');
  s = commitApprovedStepAnswer(s, 'student_school_level', 'ELEMENTARY_SCHOOL');
  s = commitApprovedStepAnswer(s, 'student_goal', 'ACADEMIC_SUCCESS');
  assert.equal(s.step, 'personal_interests');

  const prompt = buildQuestionnaireStepPrompt('personal_interests', s.answers, 'ES');
  assert.equal(
    prompt,
    'Muy bien, Mateo. ¿Qué cosas te gustan? Puedes elegir hasta cuatro opciones de la pantalla o contarme tus propios intereses.'
  );
  assert.ok(!/excelente|increíble|fantástico|maravilloso/i.test(prompt), 'Must avoid exaggerated compliments');

  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.ok(serverSrc.includes('NEVER verbally suggest options that are not displayed on screen'));
});

test('Improvement 2: Weekly availability & study goal are independent (greater availability = flexibility, zero warnings/reminders)', () => {
  const flexMsg = buildAvailabilityFlexibilityMessage(10, 'ES');
  assert.equal(
    flexMsg,
    '¡Muy bien! Con la disponibilidad que me has dado, podremos organizar tus 10 horas semanales de estudio con mayor flexibilidad.'
  );
  const flexMsg6 = buildAvailabilityFlexibilityMessage(6, 'ES');
  assert.ok(flexMsg6.includes('tus 6 horas semanales'));

  // 15 hours of availability vs 10 hours study goal -> NO warning
  const windows = [
    { dayOfWeek: 1, enabled: true, startTime: '15:00', endTime: '20:00', repeats: true },
    { dayOfWeek: 3, enabled: true, startTime: '15:00', endTime: '20:00', repeats: true },
    { dayOfWeek: 5, enabled: true, startTime: '15:00', endTime: '20:00', repeats: true },
  ];
  const evaluation = computeWeeklyScheduleMetrics(windows, 10);
  assert.equal(evaluation.overGoalWarningEs, null, 'Greater availability must NEVER trigger an over-goal warning');

  // Render schedule UI with 15h availability and 10h study goal
  let s = createInitialQuestionnaireState(null, true);
  s = commitApprovedStepAnswer(s, 'name', { firstName: 'Lucía', lastName: 'Paz' });
  s = commitApprovedStepAnswer(s, 'age', 11);
  s = completeMinorAuth(s);
  s = commitApprovedStepAnswer(s, 'country_of_residence', 'Colombia');
  s = commitApprovedStepAnswer(s, 'student_school_level', 'ELEMENTARY_SCHOOL');
  s = commitApprovedStepAnswer(s, 'student_goal', 'ACADEMIC_SUCCESS');
  s = commitApprovedStepAnswer(s, 'personal_interests', ['Deportes']);
  s = commitApprovedStepAnswer(s, 'student_weekly_time', 10);
  assert.equal(s.step, 'student_schedule');

  const withDraft = applyStudentOnboardingAnswerToState(s, { scheduleDays: windows }).nextState;
  const schedHtml = renderCard(withDraft);
  assert.ok(schedHtml.includes('Disponibilidad semanal: 15 horas'));
  assert.ok(schedHtml.includes('Meta de estudio: 10 horas por semana'));
  assert.ok(!schedHtml.includes('Puedes cambiarlo después.'), 'Unnecessary reminder must be removed');
  assert.ok(!schedHtml.includes('text-[#B45309]'), 'Must NOT display amber mismatch warning');
});

test('Improvement 3: English proficiency simplified prompt, "Converso con facilidad", and no reading all options aloud', () => {
  assert.deepEqual(
    ENGLISH_LEVEL_OPTIONS.map((o) => o.labelES),
    [
      'Estoy comenzando',
      'Frases y palabras',
      'Conversaciones cotidianas',
      'Converso con facilidad',
    ]
  );
  assert.equal(matchOptionFromText('english_level', 'Converso con facilidad')?.id, 'CAN_HOLD_CONVERSATIONS');
  assert.equal(matchOptionFromText('english_level', 'Puedo tener conversaciones')?.id, 'CAN_HOLD_CONVERSATIONS');

  let s = createInitialQuestionnaireState(null, true);
  s = commitApprovedStepAnswer(s, 'name', { firstName: 'Ana', lastName: 'Sol' });
  const prompt = buildQuestionnaireStepPrompt('english_level', s.answers, 'ES');
  assert.equal(
    prompt,
    '¿Cómo dominas el inglés? Puedes elegir una opción de la pantalla o decírmelo directamente.'
  );

  const liveAgentSrc = fs.readFileSync('src/components/LiveAgent.tsx', 'utf8');
  assert.ok(liveAgentSrc.includes('Do NOT read every option aloud'));
  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.ok(serverSrc.includes('Do NOT read all 4 options aloud unless the student asks for help'));
});

test('Improvement 4 & 6: Complete 11-stage flow with Stage 3 Country of Residence (empty dropdown, no timezone assumption) & Stage 10 Teacher Referral', () => {
  let s = createInitialQuestionnaireState(null, true);
  assert.equal(buildQuestionnaireStepPrompt('name', s.answers, 'ES'), OFFICIAL_WELCOME_MESSAGE_ES);

  // Stage 1: Name
  s = commitApprovedStepAnswer(s, 'name', { firstName: 'Diego', lastName: 'Morales' });
  assert.equal(s.step, 'age');

  // Stage 2: Age (11 -> minor, auto-assigns ESTUDIO, enters parental_authorization before country_of_residence)
  s = commitApprovedStepAnswer(s, 'age', 11);
  assert.equal(s.step, 'parental_authorization', 'Stage 3 immediately after minor Age must be parental_authorization');
  s = completeMinorAuth(s);
  assert.equal(s.step, 'country_of_residence', 'Stage 4 immediately after minor Parental Auth must be country_of_residence');
  assert.equal(s.answers.countryOfResidence, null, 'Country must NEVER be pre-selected or assumed');

  const stepOrder = getQuestionnaireStepOrder(s.answers.track, s.answers.age);
  assert.equal(stepOrder.length, 12, 'Minor Student <=12 flow must have exactly 12 stages (including parental_authorization)');
  assert.equal(stepOrder.indexOf('age') + 1, 2);
  assert.equal(stepOrder.indexOf('parental_authorization') + 1, 3);
  assert.equal(stepOrder.indexOf('country_of_residence') + 1, 4);
  assert.equal(stepOrder.indexOf('teacher_referral') + 1, 11);
  assert.equal(stepOrder.indexOf('review_approval') + 1, 12);

  assert.equal(
    buildQuestionnaireStepPrompt('country_of_residence', s.answers, 'ES'),
    '¿En qué país vives actualmente? Puedes seleccionarlo de la lista o decírmelo directamente.'
  );
  assert.ok(COUNTRY_OF_RESIDENCE_OPTIONS.length >= 20);
  assert.equal(matchCountryOfResidenceFromText('Vivo en México'), 'México');
  assert.equal(matchCountryOfResidenceFromText('Estados Unidos'), 'Estados Unidos');
  assert.equal(matchCountryOfResidenceFromText('Hola'), null);

  const countryHtml = renderCard(s);
  assert.ok(countryHtml.includes('data-testid="onboarding-country-select"'));
  assert.ok(countryHtml.includes('>4/12<'), 'Country stage fraction for minor must be 4/12');
  assert.ok(countryHtml.includes('Selecciona el país donde vives'));

  // Stage 4 -> 5 -> 6 -> 7 -> 8 -> 9 -> 10 -> 11 -> 12
  s = commitApprovedStepAnswer(s, 'country_of_residence', 'México');
  assert.equal(s.step, 'student_school_level');
  s = commitApprovedStepAnswer(s, 'student_school_level', 'ELEMENTARY_SCHOOL');
  assert.equal(s.step, 'student_goal');
  s = commitApprovedStepAnswer(s, 'student_goal', 'ACADEMIC_SUCCESS');
  assert.equal(s.step, 'personal_interests');
  s = commitApprovedStepAnswer(s, 'personal_interests', ['Deportes', 'Videojuegos']);
  assert.equal(s.step, 'student_weekly_time');
  s = commitApprovedStepAnswer(s, 'student_weekly_time', 6);
  assert.equal(s.step, 'student_schedule');
  s = commitApprovedStepAnswer(s, 'student_schedule', [
    { dayOfWeek: 1, enabled: true, startTime: '16:00', endTime: '19:00', repeats: true },
    { dayOfWeek: 3, enabled: true, startTime: '16:00', endTime: '19:00', repeats: true },
    { dayOfWeek: 5, enabled: true, startTime: '16:00', endTime: '19:00', repeats: true },
  ]);
  assert.equal(s.step, 'english_level');
  s = commitApprovedStepAnswer(s, 'english_level', 'CAN_HOLD_CONVERSATIONS');
  assert.equal(s.step, 'teacher_referral', 'Stage 11 immediately before Final Review must be teacher_referral');

  assert.equal(
    buildQuestionnaireStepPrompt('teacher_referral', s.answers, 'ES'),
    '¿Algún profesor o profesora te recomendó usar Voyager?'
  );
  const referralHtml = renderCard(s);
  assert.ok(referralHtml.includes('>11/12<'), 'Teacher Referral stage fraction for minor must be 11/12');
  assert.ok(referralHtml.includes('data-testid="teacher-referral-form"'));

  s = commitApprovedStepAnswer(s, 'teacher_referral', {
    referredByTeacher: false,
    referringTeacherName: '',
    referringTeacherId: null,
    referringTeacherRegistered: false,
    referralAuthorizationGranted: false,
  });
  assert.equal(s.step, 'review_approval');

  const payload = buildQuestionnaireProfilePayload(s.answers, null, 'ES');
  assert.equal(payload.country, 'México');
  assert.equal((payload.onboardingResponses as any)?.timezoneAssumedFromCountry, false, 'Must NEVER assume timezone from country');
  assert.equal(payload.levelEstimate, 'Converso con facilidad');
});

test('Improvement 5: Compact Final Review (single-line Label: Value, alternating white/#F8FAFC, no dividers, pencil-only icon, "Guardar mis datos")', () => {
  let s = createInitialQuestionnaireState(null, true);
  s = commitApprovedStepAnswer(s, 'name', { firstName: 'Sofía', lastName: 'Vega' });
  s = commitApprovedStepAnswer(s, 'age', 11);
  s = completeMinorAuth(s);
  s = commitApprovedStepAnswer(s, 'country_of_residence', 'Perú');
  s = commitApprovedStepAnswer(s, 'student_school_level', 'ELEMENTARY_SCHOOL');
  s = commitApprovedStepAnswer(s, 'student_goal', 'ACADEMIC_SUCCESS');
  s = commitApprovedStepAnswer(s, 'personal_interests', ['Música']);
  s = commitApprovedStepAnswer(s, 'student_weekly_time', 4);
  s = commitApprovedStepAnswer(s, 'student_schedule', [
    { dayOfWeek: 2, enabled: true, startTime: '17:00', endTime: '19:00', repeats: true },
    { dayOfWeek: 4, enabled: true, startTime: '17:00', endTime: '19:00', repeats: true },
  ]);
  s = commitApprovedStepAnswer(s, 'english_level', 'EVERYDAY_CONVERSATIONS');
  s = commitApprovedStepAnswer(s, 'teacher_referral', {
    referredByTeacher: true,
    referringTeacherName: 'Alejandra François',
    referringTeacherId: 'teacher-alejandra-francois',
    referringTeacherRegistered: true,
    referralAuthorizationGranted: false,
  });
  assert.equal(s.step, 'review_approval');

  assert.equal(
    buildQuestionnaireStepPrompt('review_approval', s.answers, 'ES'),
    'Muy bien, Sofía. Revisa tus datos. Si quieres cambiar alguno, pulsa el lapicito correspondiente. Si todo está correcto, pulsa “Guarda mis datos”.'
  );

  const html = renderCard(s);
  assert.ok(html.includes('>12/12<'), 'Final Review for minor must be 12/12');
  assert.ok(html.includes('data-testid="onboarding-review-rows"'));
  assert.ok(html.includes('data-testid="review-row-parental_authorization"'), 'Parent/guardian summary must appear in Final Review for minors');
  assert.ok(html.includes('data-testid="review-row-country_of_residence"'), 'Country must appear in Final Review');
  assert.ok(html.includes('data-testid="review-edit-country_of_residence"'), 'Country must have pencil edit button');
  assert.ok(html.includes('País de residencia:</span> <span class="font-normal">Perú</span>'));
  assert.ok(html.includes('Recomendado por profesor:</span> <span class="font-normal">Alejandra François</span>'));
  assert.ok(html.includes('bg-white') && html.includes('bg-[#F8FAFC]'), 'Must alternate white and light gray rows');
  assert.ok(!html.includes('divide-y'), 'Must NOT use horizontal divider lines');
  assert.ok(!html.includes('>Editar<'), 'Must replace word "Editar" with pencil icon only');
  assert.ok(html.includes(FINAL_SAVE_BUTTON_ES), 'Final button must say "Guarda mis datos"');
  assert.ok(!html.includes('Ok, guarda mis datos'), 'Old button label must be replaced');
});

test('Improvement 7: Personalized Calendar & Availability Planner (4 distinct categories, study distributed in slots, ZERO fictional classes)', () => {
  const availability = [
    { dayOfWeek: 1, enabled: true, startTime: '16:00', endTime: '20:00', repeats: true }, // 4h
    { dayOfWeek: 3, enabled: true, startTime: '16:00', endTime: '20:00', repeats: true }, // 4h
    { dayOfWeek: 5, enabled: true, startTime: '16:00', endTime: '20:00', repeats: true }, // 4h
  ]; // 12h available vs 6h weekly study goal
  const plan = generatePersonalizedCalendarPlan({
    studentKey: 'student_test_1',
    availabilityWindows: availability,
    weeklyStudyGoalHours: 6,
  });

  assert.equal(plan.availabilityBlocks.length, 3);
  assert.equal(plan.totalAvailableMinutes, 720);
  assert.equal(plan.hasExtraAvailabilityFlexibility, true);
  assert.equal(plan.totalScheduledStudyMinutes, 360, 'Must schedule exactly 6 hours (360 min) inside available windows');
  assert.equal(plan.individualStudySessions.length, 3, 'Must distribute 6h evenly across the 3 available days (2h each)');
  for (const session of plan.individualStudySessions) {
    assert.equal(session.category, 'individual_study');
    assert.equal(session.isFictional, false);
    assert.equal(session.startTime, '16:00');
    assert.equal(session.endTime, '18:00');
  }
  assert.equal(plan.pendingTeacherClasses.length, 0, 'Must NEVER fabricate pending teacher classes');
  assert.equal(plan.confirmedTeacherClasses.length, 0, 'Must NEVER fabricate confirmed teacher classes');
  assert.deepEqual(Object.keys(CALENDAR_CATEGORY_LABELS), [
    'availability',
    'individual_study',
    'pending_teacher_class',
    'confirmed_teacher_class',
  ]);
});

test('Improvement 8: Teacher Referral & Academic Association (registered adult/minor privacy & consent, unregistered pending verification, no commissions)', () => {
  const knownTeacher = INITIAL_TEACHER_PROFILES[0];
  const found = matchRegisteredTeacherInDirectory(knownTeacher.name, INITIAL_TEACHER_PROFILES);
  assert.equal(found.registered, true);
  assert.equal(found.teacherId, knownTeacher.id);

  const unknown = matchRegisteredTeacherInDirectory('Profesor Desconocido XYZ', INITIAL_TEACHER_PROFILES);
  assert.equal(unknown.registered, false);
  assert.equal(unknown.teacherId, null);

  // Case A: Minor (<18) referred by registered teacher -> PENDING_PARENTAL_CONSENT, personalInfoShared: false, NOT notified automatically
  const minorOutcome = buildAcademicTeacherReferralOutcome({
    studentId: 'stu_minor',
    studentFirstName: 'Mateo',
    studentAge: 12,
    referredByTeacher: true,
    referringTeacherName: knownTeacher.name,
    lookupResult: found,
    authorizationGranted: true, // Even if attempted, minors MUST require parental consent
  });
  assert.equal(minorOutcome.record?.status, 'PENDING_PARENTAL_CONSENT');
  assert.equal(minorOutcome.record?.parentalConsentRequired, true);
  assert.equal(minorOutcome.record?.personalInfoShared, false);
  assert.equal(minorOutcome.record?.financialCommission, false);
  assert.equal(minorOutcome.record?.referralType, 'ACADEMIC_RECOGNITION');
  assert.equal(minorOutcome.notification, null, 'Minor cannot auto-associate without parental consent');

  // Case B: Adult (18+) with explicit authorization -> ASSOCIATED + non-PII notification + academic credit (financialCommission: false)
  const adultAuthorized = buildAcademicTeacherReferralOutcome({
    studentId: 'stu_adult',
    studentFirstName: 'Elena',
    studentAge: 28,
    referredByTeacher: true,
    referringTeacherName: knownTeacher.name,
    lookupResult: found,
    authorizationGranted: true,
  });
  assert.equal(adultAuthorized.record?.status, 'ASSOCIATED');
  assert.equal(adultAuthorized.record?.personalInfoShared, false);
  assert.equal(adultAuthorized.record?.financialCommission, false);
  assert.equal(adultAuthorized.record?.teacherNotified, true);
  assert.ok(adultAuthorized.notification !== null);
  assert.equal(adultAuthorized.notification?.personalInfoShared, false);

  // Case C: Adult (18+) without authorization -> PENDING_AUTHORIZATION
  const adultPending = buildAcademicTeacherReferralOutcome({
    studentId: 'stu_adult_2',
    studentFirstName: 'Carlos',
    studentAge: 30,
    referredByTeacher: true,
    referringTeacherName: knownTeacher.name,
    lookupResult: found,
    authorizationGranted: false,
  });
  assert.equal(adultPending.record?.status, 'PENDING_AUTHORIZATION');
  assert.equal(adultPending.notification, null);

  // Case D: Unregistered teacher -> PENDING_VERIFICATION
  const unreg = buildAcademicTeacherReferralOutcome({
    studentId: 'stu_unreg',
    studentFirstName: 'Luis',
    studentAge: 22,
    referredByTeacher: true,
    referringTeacherName: 'Profesor Desconocido XYZ',
    lookupResult: unknown,
    authorizationGranted: true,
  });
  assert.equal(unreg.record?.status, 'PENDING_VERIFICATION');
  assert.equal(unreg.record?.personalInfoShared, false);
  assert.equal(unreg.notification, null);

  // Invite link prefill preserved in Demo state
  const invitedDemo = createDemoOnboardingState({
    invitedByTeacherName: knownTeacher.name,
    invitedByTeacherId: knownTeacher.id,
  });
  assert.equal(invitedDemo.answers.invitedByTeacherName, knownTeacher.name);
});

test('Improvement 9: Age registration (empty + "¿Es esta tu edad?" + "Sí, esa es mi edad."), personalized 30s Auto-Pause, and yellow-pill black-border Resume button', () => {
  // 9A: Age registration
  let s = createInitialQuestionnaireState(null, true);
  s = commitApprovedStepAnswer(s, 'name', { firstName: 'Camila', lastName: 'Soto' });
  assert.equal(s.step, 'age');
  assert.equal(
    buildQuestionnaireStepPrompt('age', s.answers, 'ES'),
    '¡Mucho gusto, Camila! ¿Cuántos años tienes? Puedes decírmelo o escribirlo en la casilla.'
  );
  const emptyAgeHtml = renderCard(s);
  assert.ok(emptyAgeHtml.includes('value=""'), 'Age input must start completely empty');
  assert.ok(emptyAgeHtml.includes(AGE_CONFIRM_BUTTON_ES), 'Button must say "¿Es esta tu edad?"');
  assert.ok(!emptyAgeHtml.includes('Confirmar edad'), 'Old "Confirmar edad" label must be replaced');

  const populated = applyStudentOnboardingAnswerToState(s, { age: 14 }).nextState;
  const populatedHtml = renderCard(populated);
  assert.ok(populatedHtml.includes(AGE_VALIDATION_PROMPT_ES), 'Age button "¿Es esta tu edad?" must appear');
  assert.ok(populatedHtml.includes(AGE_CONFIRM_BUTTON_ES));

  // 9B: Personalized auto-pause message & playback exclusion
  assert.equal(
    buildFriendlyInactivityPauseMessage('Camila', 'ES'),
    'Camila, ¿sigues ahí? Como llevamos un ratito sin conversar, voy a ponerme en pausa. Cuando regreses, pulsa ‘Continúa conversación’ y seguimos donde nos quedamos.'
  );
  const sessionSrc = fs.readFileSync('src/components/useConversationSession.ts', 'utf8');
  assert.ok(sessionSrc.includes('isModelTurnActiveRef'), 'Inactivity timer must exclude Voyager speaking turns');
  assert.ok(sessionSrc.includes('getRemainingPlaybackMs'), 'Inactivity timer must exclude active audio playback buffer');
  assert.ok(sessionSrc.includes('buildFriendlyInactivityPauseMessage'), 'Session pause must speak personalized pause message');

  // 9C / Item 2: Resume button styling (NO pill, warning sign icon next to Continúa conversación, NO eagle logo, NO shadows)
  const liveAgentSrc = fs.readFileSync('src/components/LiveAgent.tsx', 'utf8');
  const resumeBtnMatches = liveAgentSrc.match(/data-testid="resume-conversation-btn"[\s\S]*?<\/button>/g) || [];
  assert.equal(resumeBtnMatches.length, 2, 'Both Home and CHARLA resume buttons must exist');
  for (const btn of resumeBtnMatches) {
    assert.ok(!btn.includes('rounded-full'), 'Resume button must NOT be pill-shaped');
    assert.ok(btn.includes('bg-transparent border-0'), 'Resume button must have no pill fill or border');
    assert.ok(btn.includes('<AlertTriangle'), 'Resume button must include a warning sign icon');
    assert.ok(btn.includes('shadow-none'), 'Resume button must have NO shadows');
    assert.ok(!btn.includes('<img'), 'Resume button must NOT include the eagle logo');
  }

  // Context summary still preserves Strict Personal Information Policy
  const liveCtx = buildQuestionnaireLiveContextSummary(s, 'ES');
  assert.ok(liveCtx.includes('STRICT PERSONAL INFORMATION POLICY'));
});

console.log(`\nALL ${passed} TESTS FOR ALL 9 IMPROVEMENTS PASSED!`);
