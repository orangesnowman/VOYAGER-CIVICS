/**
 * Comprehensive Verification Suite:
 *  - Pre-login short Spanish message (identity, purpose, Google logo invite, privacy reassurance)
 *  - Exact CHARLA Welcome Questionnaire opening ('¿Cómo quieres que te llame? Escribe tu nombre aquí.')
 *  - Typed-name enforcement (voice proposals can never overwrite/advance name)
 *  - Early age approval -> immediate context update & automatic minor protections (<18)
 *  - All 3 tracks (Student, Teacher, Professional), NO 'Viajante' for new users, NO role/permission change for Teacher
 *  - Backward compatibility with legacy 'VIAJANTE' & legacy 'DOCENTES' profiles
 *  - Explicit approval AND explicit rejection (both proposal-level and final-review-level)
 *  - Profile persistence, returning users, and session refresh (before and after approval)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WelcomeQuestionnaireCard } from '../src/components/WelcomeQuestionnaireCard.tsx';
import {
  buildMultiBlockScheduleWindows,
  calculateWeeklyScheduleMinutes,
} from '../src/domain/WeeklyTimeManagement.ts';
import {
  TRACK_OPTIONS,
  STUDENT_SCHOOL_LEVEL_OPTIONS,
  STUDENT_GOAL_OPTIONS,
  STUDENT_WEEKLY_TIME_OPTIONS,
  TRAVELER_GOAL_OPTIONS,
  PROF_GOAL_OPTIONS,
  PROF_INTEREST_OPTIONS,
  TEACHER_ORG_OPTIONS,
  TEACHER_MODALITY_OPTIONS,
  ENGLISH_LEVEL_OPTIONS,
  applyStudentOnboardingAnswerToState,
  buildQuestionnaireLiveContextSummary,
  buildQuestionnaireProfilePayload,
  buildQuestionnaireStepPrompt,
  commitApprovedStepAnswer,
  createDemoOnboardingState,
  createInitialQuestionnaireState,
  extractExplicitAgeFromUtterance,
  extractExplicitWeeklyHoursFromUtterance,
  formatStudentScheduleSummary,
  formatWeeklyMinutesSummary,
  getAgeAdaptiveInterestPlaceholder,
  getAgeAdaptiveInterestPresets,
  getAllowedTracksForAge,
  getOptionLabel,
  getOptionsForStep,
  getPersonalInterestPresetsForTrack,
  getQuestionnaireStepOrder,
  isMinorAge,
  isTrackAllowedForAge,
  markParentalAdultPresent,
  matchOptionFromText,
  parseAgeFromText,
  parseWeeklyHoursValue,
  rejectQuestionnaireReview,
  resolveOnboardingInterestAgeBand,
  sanitizePersonalInterests,
  shouldAutoAssignStudentForAge,
  shouldStartWelcomeQuestionnaire,
  submitParentalAuthorizationForm,
} from '../src/domain/WelcomeQuestionnaire.ts';

function completeMinorParentalAuth(state: ReturnType<typeof createInitialQuestionnaireState>) {
  const present = markParentalAdultPresent(state);
  const submitted = submitParentalAuthorizationForm(present, {
    guardianFullName: 'María Morales',
    guardianRelationship: 'Madre',
    guardianPhone: '+52 55 1234 5678',
    guardianEmail: 'maria.morales@example.com',
    completedPersonallyByAdult: true,
    reviewedPrivacyPolicy: true,
    reviewedTermsOfService: true,
    reviewedFreePlanBenefits: true,
    explicitConsentGiven: true,
  });
  assert.equal(submitted.valid, true, `Parental auth helper failed: ${submitted.error || ''}`);
  return submitted.nextState;
}
import { compileSystemPrompt } from '../src/constitution/compileSystemPrompt.ts';
import { COMMERCIAL_TOOL_NAMES, resolveAllowedToolNames } from '../src/constitution/toolPermissions.ts';
import { translations } from '../src/components/Translations.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('Running full Welcome Questionnaire, Minor Protection, Approval/Rejection & Refresh test suite...');

test('1. Pre-login short Spanish message identifies Voyager, states purpose, invites Google logo tap, and guarantees privacy', () => {
  const es = translations.ES.welcomeMsg;
  assert.ok(es.includes('Yo soy USA Voyager'), 'Must identify USA Voyager');
  assert.ok(es.toLowerCase().includes('inglés americano'), 'Must state purpose (American English tutor)');
  assert.ok(es.includes('Google'), 'Must invite tapping the Google logo');
  assert.ok(es.toLowerCase().includes('privada') && es.toLowerCase().includes('nunca se compartirá'), 'Must clarify privacy');
  assert.ok(es.length <= 240, `Pre-login message should stay short (got ${es.length} chars)`);
});

test('2. Exact opening CHARLA prompt & typed-name enforcement', () => {
  const initial = createInitialQuestionnaireState(null, true);
  assert.equal(initial.step, 'name');
  const step1Prompt = buildQuestionnaireStepPrompt('name', initial.answers, 'ES');
  assert.equal(
    step1Prompt,
    'Yo soy USA Voyager, tu pasaporte al inglés americano. Para comenzar, por favor, escribe tu nombre completo en las casillas de abajo. Luego, pulsa el botón que confirma tu nombre y así podremos continuar nuestra conversación.'
  );

  // Voice tool cannot bypass typed name
  const voiceAttempt = applyStudentOnboardingAnswerToState(initial, {
    age: 30,
    track: 'PROFESSIONAL',
    confirmDraft: true,
    approveAll: true,
  });
  assert.equal(voiceAttempt.nextState.step, 'name');
  assert.equal(voiceAttempt.nextState.studentProvidedDraft, null);
  assert.equal(voiceAttempt.shouldConfirmDraft, false);
  assert.equal(voiceAttempt.shouldFinalizeAll, false);

  const afterName = commitApprovedStepAnswer(initial, 'name', {
    firstName: 'Sofía',
    lastName: 'Mendoza',
  });
  assert.equal(afterName.step, 'age');
  assert.equal(afterName.answers.nameConfirmedByTyping, true);
  assert.equal(afterName.answers.firstName, 'Sofía');
  assert.equal(afterName.answers.lastName, 'Mendoza');
});

test('3. Approved minor age (<18) immediately updates context and enforces automatic minor safeguards', () => {
  assert.equal(isMinorAge(10), true);
  assert.equal(isMinorAge(15), true);
  assert.equal(isMinorAge(18), false);
  assert.equal(isMinorAge(null), false);

  // Simulate an account requesting CRM_SALES right after approving minor age 14
  for (const minorCase of [
    { age: 10, expectedTier: 'CHILD', expectedStage: 'Child < 13 (age 10)' },
    { age: 15, expectedTier: 'TEEN', expectedStage: 'Teen 13–17 (age 15)' },
  ]) {
    const policy = compileSystemPrompt({
      caller: {
        uid: 'minor_user_1',
        email: 'minor@example.com',
        role: 'STUDENT',
        isAdmin: false,
        verifiedAge: null, // Not yet persisted in Firestore — immediate clientAgeHint must STILL tighten!
        commercialEligible: true,
      },
      requestedDomain: 'CRM_SALES',
      conversationMode: 'ADAPTIVE',
      selectedLang: 'ES',
      learner: {
        displayName: 'Lucas',
        cefrLevel: 'A1',
        clientAgeHint: minorCase.age,
      },
    });

    assert.equal(policy.ageTier, minorCase.expectedTier);
    assert.equal(policy.commercialAllowed, false, 'Minors must NEVER be allowed commercial actions');
    assert.equal(policy.effectiveDomain, 'EDUCATION_CHAT', 'CRM_SALES must downgrade to EDUCATION_CHAT for minors');
    assert.equal(policy.domainDowngraded, true);
    for (const commercialTool of COMMERCIAL_TOOL_NAMES) {
      assert.equal(
        policy.allowedToolNames.includes(commercialTool),
        false,
        `Commercial tool ${commercialTool} must be stripped for minors`
      );
    }
    assert.ok(policy.systemInstruction.includes(minorCase.expectedStage));
    assert.ok(policy.systemInstruction.includes('MINOR PROTECTION'));
  }

  // Adult 5-stage active adaptation (Young Adult, Adult, Mature Adult)
  for (const adultCase of [
    { age: 24, stage: 'Young Adult 18–29 (age 24)' },
    { age: 42, stage: 'Adult 30–54 (age 42)' },
    { age: 64, stage: 'Mature Adult 55+ (age 64)' },
  ]) {
    const policy = compileSystemPrompt({
      caller: {
        uid: 'adult_user_1',
        email: 'adult@example.com',
        role: 'STUDENT',
        isAdmin: false,
        verifiedAge: adultCase.age,
        commercialEligible: true,
      },
      requestedDomain: 'EDUCATION_CHAT',
      conversationMode: 'ADAPTIVE',
      selectedLang: 'ES',
      learner: {
        displayName: 'Elena',
        cefrLevel: 'B1',
        clientAgeHint: adultCase.age,
      },
    });
    assert.equal(policy.ageTier, 'ADULT');
    assert.ok(policy.systemInstruction.includes(adultCase.stage));
  }
});

test('4. All 4 age-gated tracks (Student, Professional, Traveler, Teacher) & NO role escalation for Teacher', () => {
  assert.deepEqual(
    TRACK_OPTIONS.map((t) => t.id),
    ['ESTUDIO', 'PROFESSIONAL', 'VIAJANTE', 'DOCENTES']
  );
  assert.equal(STUDENT_SCHOOL_LEVEL_OPTIONS.length, 3);
  assert.equal(STUDENT_GOAL_OPTIONS.length, 4);
  assert.equal(TRAVELER_GOAL_OPTIONS.length, 3);
  assert.equal(STUDENT_WEEKLY_TIME_OPTIONS.length, 4);
  assert.equal(PROF_GOAL_OPTIONS.length, 3);
  assert.equal(PROF_INTEREST_OPTIONS.length, 4);
  assert.equal(TEACHER_ORG_OPTIONS.length, 4);
  assert.equal(TEACHER_MODALITY_OPTIONS.length, 3);
  assert.equal(ENGLISH_LEVEL_OPTIONS.length, 4);

  // Track 1: Student (ESTUDIO) — includes country_of_residence + 4 personal interests + weekly study goal + availability + english_level + teacher_referral
  let s = createInitialQuestionnaireState(null, true);
  s = commitApprovedStepAnswer(s, 'name', { firstName: 'Mateo', lastName: 'Cruz' });
  s = commitApprovedStepAnswer(s, 'age', 16);
  assert.equal(s.step, 'parental_authorization');
  s = completeMinorParentalAuth(s);
  assert.equal(s.step, 'country_of_residence');
  s = commitApprovedStepAnswer(s, 'country_of_residence', 'México');
  assert.equal(s.step, 'track');
  s = commitApprovedStepAnswer(s, 'track', 'ESTUDIO');
  assert.equal(s.step, 'student_school_level');
  s = commitApprovedStepAnswer(s, 'student_school_level', 'HIGH_SCHOOL');
  assert.equal(s.step, 'student_goal');
  s = commitApprovedStepAnswer(s, 'student_goal', 'STUDY_ABROAD');
  assert.equal(s.step, 'personal_interests');
  assert.ok(getPersonalInterestPresetsForTrack('ESTUDIO', 'ES').length >= 4);
  assert.deepEqual(
    sanitizePersonalInterests(['Ciencia y tecnología', 'Deportes', 'Música', 'Cine y series', 'Extra']),
    ['Ciencia y tecnología', 'Deportes', 'Música', 'Cine y series']
  );
  s = commitApprovedStepAnswer(s, 'personal_interests', [
    'Ciencia y tecnología',
    'Deportes',
    'Música',
    'Cine y series',
  ]);
  assert.equal(s.step, 'student_weekly_time');
  assert.equal(parseWeeklyHoursValue('HOURS_6'), 6);
  assert.equal(parseWeeklyHoursValue('5 horas a la semana'), 5);
  s = commitApprovedStepAnswer(s, 'student_weekly_time', 6);
  assert.equal(s.step, 'student_schedule');
  const scheduleDraft = applyStudentOnboardingAnswerToState(s, {
    scheduleDays: [
      { dayOfWeek: 1, enabled: true, startTime: '18:00', endTime: '20:00' },
      { dayOfWeek: 3, enabled: true, startTime: '18:00', endTime: '20:00' },
      { dayOfWeek: 5, enabled: true, startTime: '18:00', endTime: '20:00' },
    ],
  });
  assert.equal(scheduleDraft.nextState.studentProvidedDraft?.step, 'student_schedule');
  assert.ok(Array.isArray(scheduleDraft.nextState.studentProvidedDraft?.value));
  s = commitApprovedStepAnswer(
    s,
    'student_schedule',
    scheduleDraft.nextState.studentProvidedDraft!.value
  );
  assert.equal(s.step, 'english_level');
  s = commitApprovedStepAnswer(s, 'english_level', 'EVERYDAY_CONVERSATIONS');
  assert.equal(s.step, 'teacher_referral');
  s = commitApprovedStepAnswer(s, 'teacher_referral', {
    referredByTeacher: false,
    referringTeacherName: '',
    referringTeacherId: null,
    referringTeacherRegistered: false,
    referralAuthorizationGranted: false,
  });
  assert.equal(s.step, 'review_approval');
  const sPayload = buildQuestionnaireProfilePayload(s.answers, null, 'ES');
  assert.equal(sPayload.name, 'Mateo Cruz');
  assert.equal(sPayload.age, 16);
  assert.equal(sPayload.country, 'México');
  assert.equal(sPayload.category, 'Estudiante');
  assert.equal(sPayload.education, 'Secundaria');
  assert.equal(sPayload.goal, 'Estudiar en el Extranjero');
  assert.equal(sPayload.interests, 'Ciencia y tecnología, Deportes, Música, Cine y series');
  assert.equal(sPayload.timePerWeek, '6 hr/wk');
  assert.equal(sPayload.levelEstimate, 'Conversaciones cotidianas');
  assert.equal((sPayload.onboardingResponses as any)?.selfReportedEnglishLevel, 'Conversaciones cotidianas');
  assert.equal((sPayload.onboardingResponses as any)?.englishLevelAssessmentPending, true);
  assert.equal((sPayload.onboardingResponses as any)?.studentWeeklyHours, 6);
  assert.deepEqual((sPayload.onboardingResponses as any)?.personalInterests, [
    'Ciencia y tecnología',
    'Deportes',
    'Música',
    'Cine y series',
  ]);
  assert.equal(
    formatStudentScheduleSummary((sPayload.onboardingResponses as any)?.studentSchedule, 'ES'),
    'Lun, Mié, Vie (18:00–20:00)'
  );
  assert.equal('role' in sPayload, false);

  // Track 2: Teacher (DOCENTES) — includes country_of_residence + path-related personal interests + availability, skips english_level AND MUST NOT alter server role or admin permissions
  let t = createInitialQuestionnaireState(null, true);
  t = commitApprovedStepAnswer(t, 'name', { firstName: 'Elena', lastName: 'Ríos' });
  t = commitApprovedStepAnswer(t, 'age', 38);
  t = commitApprovedStepAnswer(t, 'country_of_residence', 'Colombia');
  t = commitApprovedStepAnswer(t, 'track', 'DOCENTES');
  assert.equal(t.step, 'teacher_org');
  t = commitApprovedStepAnswer(t, 'teacher_org', 'ACADEMIA');
  assert.equal(t.step, 'teacher_modality');
  t = commitApprovedStepAnswer(t, 'teacher_modality', 'HIBRIDO');
  assert.equal(t.step, 'personal_interests');
  t = commitApprovedStepAnswer(t, 'personal_interests', [
    'Metodología docente',
    'Tecnología educativa',
    'Evaluación oral',
    'Diseño curricular',
  ]);
  assert.equal(t.step, 'student_weekly_time');
  t = commitApprovedStepAnswer(t, 'student_weekly_time', 8);
  assert.equal(t.step, 'student_schedule');
  t = commitApprovedStepAnswer(t, 'student_schedule', [
    { dayOfWeek: 2, enabled: true, startTime: '09:00', endTime: '11:00', repeats: true },
    { dayOfWeek: 4, enabled: true, startTime: '09:00', endTime: '11:00', repeats: true },
  ]);
  assert.equal(t.step, 'review_approval', 'Teacher track must skip english_level and teacher_referral and go directly to review_approval after schedule');
  const tPayload = buildQuestionnaireProfilePayload(t.answers, { role: 'STUDENT' }, 'ES');
  assert.equal(tPayload.category, 'Docente');
  assert.equal(tPayload.education, 'Academia de Idiomas');
  assert.equal(tPayload.goal, 'Academia de Idiomas — Sistema híbrido');
  assert.equal(tPayload.interests, 'Metodología docente, Tecnología educativa, Evaluación oral, Diseño curricular');
  assert.equal(tPayload.timePerWeek, '8 hr/wk');
  assert.equal(tPayload.levelEstimate, undefined, 'Teacher track must not set an estimated English level');
  assert.equal('role' in tPayload, false, 'Selecting Teacher track must NEVER write role');
  assert.equal('isAdmin' in tPayload, false, 'Selecting Teacher track must NEVER write isAdmin');

  // Track 3: Professional (PROFESSIONAL) — includes country_of_residence + path-related personal interests + availability + english_level + teacher_referral
  let p = createInitialQuestionnaireState(null, true);
  p = commitApprovedStepAnswer(p, 'name', { firstName: 'Andrés', lastName: 'López' });
  p = commitApprovedStepAnswer(p, 'age', 31);
  p = commitApprovedStepAnswer(p, 'country_of_residence', 'Chile');
  p = commitApprovedStepAnswer(p, 'track', 'PROFESSIONAL');
  assert.equal(p.step, 'prof_goal');
  p = commitApprovedStepAnswer(p, 'prof_goal', 'CONSEGUIR_EMPLEO');
  assert.equal(p.step, 'prof_interest');
  p = commitApprovedStepAnswer(p, 'prof_interest', 'GERENCIA');
  assert.equal(p.step, 'personal_interests');
  p = commitApprovedStepAnswer(p, 'personal_interests', [
    'Liderazgo',
    'Negociación',
    'Presentaciones',
    'Entrevistas',
  ]);
  assert.equal(p.step, 'student_weekly_time');
  p = commitApprovedStepAnswer(p, 'student_weekly_time', 4);
  assert.equal(p.step, 'student_schedule');
  p = commitApprovedStepAnswer(p, 'student_schedule', [
    { dayOfWeek: 1, enabled: true, startTime: '19:00', endTime: '20:00', repeats: true },
    { dayOfWeek: 3, enabled: true, startTime: '19:00', endTime: '20:00', repeats: true },
  ]);
  assert.equal(p.step, 'english_level');
  p = commitApprovedStepAnswer(p, 'english_level', 'STARTING_OUT');
  assert.equal(p.step, 'teacher_referral');
  p = commitApprovedStepAnswer(p, 'teacher_referral', {
    referredByTeacher: false,
    referringTeacherName: '',
    referringTeacherId: null,
    referringTeacherRegistered: false,
    referralAuthorizationGranted: false,
  });
  assert.equal(p.step, 'review_approval');
  const pPayload = buildQuestionnaireProfilePayload(p.answers, null, 'ES');
  assert.equal(pPayload.category, 'Profesional');
  assert.equal(pPayload.goal, 'Conseguir Empleo — Gerencia');
  assert.equal(pPayload.interests, 'Liderazgo, Negociación, Presentaciones, Entrevistas');
  assert.equal(pPayload.timePerWeek, '4 hr/wk');
  assert.equal(pPayload.levelEstimate, 'Estoy comenzando');
});

test('5. Backward compatibility with legacy VIAJANTE and legacy DOCENTES data', () => {
  assert.equal(getOptionLabel('track', 'VIAJANTE', 'ES'), 'Viajero');
  assert.equal(getOptionLabel('track', 'VIAJANTE', 'EN'), 'Traveler');
  assert.equal(getOptionLabel('teacher_org', 'PROFESOR_INGLES', 'ES'), 'Profesor de Inglés');
  assert.equal(matchOptionFromText('track', 'Soy docente', 30)?.id, 'DOCENTES');
  assert.equal(matchOptionFromText('track', 'Soy docente', 15), null, 'Ages 13-17 must NEVER match Docente');
  assert.equal(matchOptionFromText('track', 'Viajante', 15)?.id, 'VIAJANTE', 'Ages 13-17 must match Viajero/Viajante');
  assert.equal(matchOptionFromText('track', 'Viajante', 12), null, 'Ages <=12 must NEVER match Viajero');
  assert.equal(parseAgeFromText('Tengo 14 años'), 14);

  // Returning user with legacy VIAJANTE data is preserved and NOT forced through new onboarding
  const legacyTravelerProfile = {
    uid: 'legacy_viajante_1',
    name: 'Laura Gómez',
    category: 'Viajante',
    goal: 'Travel: Explorar',
    onboardingCompleted: true,
    onboardingResponses: { track: 'VIAJANTE' },
  };
  assert.equal(shouldStartWelcomeQuestionnaire(legacyTravelerProfile), false);
});

test('6. Explicit approval AND explicit rejection (proposal-level & final review-level)', () => {
  let state = createInitialQuestionnaireState(null, true);
  state = commitApprovedStepAnswer(state, 'name', { firstName: 'Diego', lastName: 'Paz' });

  // Student-stated age: first mention populates the field draft and waits for explicit confirmation (never auto-commits)
  const stated = applyStudentOnboardingAnswerToState(state, { age: 29, confirmDraft: true });
  assert.equal(stated.nextState.studentProvidedDraft?.value, 29);
  assert.equal(stated.shouldConfirmDraft, false, 'First age mention must NOT auto-confirm before Voyager repeats it aloud');
  assert.equal(stated.nextState.answers.ageApproved, false);

  // Replacing with a corrected age (e.g. user says "no, 30") updates the student-stated draft and repeats again without auto-confirming
  const replaced = applyStudentOnboardingAnswerToState(stated.nextState, { age: 30, confirmDraft: true });
  assert.equal(replaced.nextState.studentProvidedDraft?.value, 30);
  assert.equal(replaced.shouldConfirmDraft, false, 'Corrected age must also be repeated and verified before confirming');

  // Explicit user confirmation ("sí, correcto") sends confirmDraft: true -> confirms student-stated age
  const confirmedAge = applyStudentOnboardingAnswerToState(replaced.nextState, { confirmDraft: true });
  assert.equal(confirmedAge.shouldConfirmDraft, true, 'Explicit confirmation after repeat must confirm student-stated age');

  // Clearing draft -> stays on age step, age still unapproved
  const cleared = { ...stated.nextState, studentProvidedDraft: null };
  assert.equal(cleared.step, 'age');
  assert.equal(cleared.answers.ageApproved, false);

  // Now complete flow to review_approval
  state = commitApprovedStepAnswer(cleared, 'age', 25);
  state = commitApprovedStepAnswer(state, 'country_of_residence', 'Argentina');
  state = commitApprovedStepAnswer(state, 'track', 'PROFESSIONAL');
  state = commitApprovedStepAnswer(state, 'prof_goal', 'COMUNICARME_TRABAJO');
  state = commitApprovedStepAnswer(state, 'prof_interest', 'VENTAS');
  state = commitApprovedStepAnswer(state, 'personal_interests', ['Ventas', 'Negociación', 'Presentaciones', 'Networking']);
  state = commitApprovedStepAnswer(state, 'student_weekly_time', 4);
  state = commitApprovedStepAnswer(state, 'student_schedule', [
    { dayOfWeek: 2, enabled: true, startTime: '18:00', endTime: '20:00', repeats: true },
  ]);
  state = commitApprovedStepAnswer(state, 'english_level', 'PHRASES_AND_WORDS');
  state = commitApprovedStepAnswer(state, 'teacher_referral', {
    referredByTeacher: false,
    referringTeacherName: '',
    referringTeacherId: null,
    referringTeacherRegistered: false,
    referralAuthorizationGranted: false,
  });
  assert.equal(state.step, 'review_approval');

  // Final review-level REJECTION: keeps questionnaire open, marks reviewRejected, NOTHING saved yet
  const rejected = rejectQuestionnaireReview(state);
  assert.equal(rejected.active, true);
  assert.equal(rejected.step, 'review_approval');
  assert.equal(rejected.reviewRejected, true);
  assert.equal(rejected.savedAt, undefined);

  // Live context reflects review state cleanly
  const reviewLiveSummary = buildQuestionnaireLiveContextSummary(rejected, 'ES');
  assert.ok(
    reviewLiveSummary.includes('Final Stage (Review)') && reviewLiveSummary.includes('Guarda mis datos')
  );

  // User edits age and then explicitly approves via tool/button -> produces persisted payload
  const approvedTrigger = applyStudentOnboardingAnswerToState(rejected, { approveAll: true });
  assert.equal(approvedTrigger.shouldFinalizeAll, true);
  const finalPayload = buildQuestionnaireProfilePayload(rejected.answers, null, 'ES');
  assert.equal(finalPayload.onboardingCompleted, true);
  assert.equal(finalPayload.welcomeQuestionnaireCompleted, true);
  assert.equal(finalPayload.age, 25);
});

test('7. Profile persistence, returning users, and session refresh (before vs after approval)', () => {
  // Brand-new profile created at first login (before approval)
  const freshProfile = {
    uid: 'new_user_1',
    name: 'María',
    onboardingCompleted: false,
    welcomeQuestionnaireCompleted: false,
  };
  assert.equal(shouldStartWelcomeQuestionnaire(freshProfile), true, 'First login triggers questionnaire');

  // Session refresh BEFORE explicit approval (e.g., user rejected or refreshed mid-flow)
  const refreshedBeforeApproval = { ...freshProfile };
  assert.equal(
    shouldStartWelcomeQuestionnaire(refreshedBeforeApproval),
    true,
    'Refresh before approval must re-open questionnaire in CHARLA'
  );

  // Explicit approval saves payload into Firestore profile
  let flow = createInitialQuestionnaireState(freshProfile, true);
  flow = commitApprovedStepAnswer(flow, 'name', { firstName: 'María', lastName: 'Silva' });
  flow = commitApprovedStepAnswer(flow, 'age', 17);
  flow = completeMinorParentalAuth(flow);
  flow = commitApprovedStepAnswer(flow, 'country_of_residence', 'México');
  flow = commitApprovedStepAnswer(flow, 'track', 'ESTUDIO');
  flow = commitApprovedStepAnswer(flow, 'student_school_level', 'COLLEGE_UNIVERSITY');
  flow = commitApprovedStepAnswer(flow, 'student_goal', 'ACADEMIC_SUCCESS');
  flow = commitApprovedStepAnswer(flow, 'personal_interests', ['Ciencia', 'Lectura', 'Viajes', 'Tecnología']);
  flow = commitApprovedStepAnswer(flow, 'student_weekly_time', 4);
  flow = commitApprovedStepAnswer(flow, 'student_schedule', [
    { dayOfWeek: 2, enabled: true, startTime: '17:00', endTime: '19:00', repeats: true },
    { dayOfWeek: 4, enabled: true, startTime: '17:00', endTime: '19:00', repeats: true },
  ]);
  flow = commitApprovedStepAnswer(flow, 'english_level', 'EVERYDAY_CONVERSATIONS');
  const persistedAfterApproval = {
    ...freshProfile,
    ...buildQuestionnaireProfilePayload(flow.answers, freshProfile, 'ES'),
  };

  // Session refresh AFTER explicit approval
  assert.equal(
    shouldStartWelcomeQuestionnaire(persistedAfterApproval),
    false,
    'Refresh after approval must NOT re-open questionnaire'
  );
  assert.equal(persistedAfterApproval.name, 'María Silva');
  assert.equal(persistedAfterApproval.age, 17);
  assert.equal(persistedAfterApproval.welcomeQuestionnaireCompleted, true);

  // Returning user with pre-existing profile
  const returningUser = {
    uid: 'returning_1',
    name: 'Federico Sandoval',
    category: 'Profesional',
    goal: 'Executive Communication',
    onboardingCompleted: true,
  };
  assert.equal(shouldStartWelcomeQuestionnaire(returningUser), false);

  // Tool allowlist check
  assert.ok(resolveAllowedToolNames('EDUCATION_CHAT', false).includes('record_student_onboarding_answer'));
  assert.equal(resolveAllowedToolNames('CRM_SALES', true).includes('record_student_onboarding_answer'), false);
});

test('8. Demo Onboarding mode & intent-aware unauthenticated homepage policy', () => {
  const demo = createDemoOnboardingState();
  assert.equal(demo.active, true);
  assert.equal(demo.isDemoMode, true);
  assert.equal(demo.step, 'name');
  assert.equal(demo.answers.firstName, '');

  let d = commitApprovedStepAnswer(demo, 'name', { firstName: 'Camila', lastName: 'Vega' });
  const ageCtx = buildQuestionnaireLiveContextSummary(d, 'ES');
  assert.ok(
    ageCtx.includes('PROFILE-CREATION-ONLY MODE (NOT TEACHING YET)'),
    'Active questionnaire context must strictly prohibit teaching and off-topic drift'
  );
  assert.ok(
    ageCtx.includes('CONFIRMED SO FAR (DO NOT ASK AGAIN OR RESTART): Name="Camila Vega"'),
    'Active questionnaire context must carry confirmed answers forward so Voyager never restarts'
  );
  d = commitApprovedStepAnswer(d, 'age', 15);
  d = completeMinorParentalAuth(d);
  d = commitApprovedStepAnswer(d, 'country_of_residence', 'México');
  d = commitApprovedStepAnswer(d, 'track', 'ESTUDIO');
  const branchCtx = buildQuestionnaireLiveContextSummary(d, 'ES');
  assert.ok(
    branchCtx.includes('PROFILE-CREATION-ONLY MODE (NOT TEACHING YET)'),
    'Branch steps must remain strictly in profile-creation-only mode'
  );
  assert.ok(
    branchCtx.includes('Age=15') && branchCtx.includes('Track=ESTUDIO'),
    'Branch context must preserve confirmed age & track across reconnects'
  );
  d = commitApprovedStepAnswer(d, 'student_school_level', 'HIGH_SCHOOL');
  d = commitApprovedStepAnswer(d, 'student_goal', 'SPEAK_CONFIDENTLY');
  d = commitApprovedStepAnswer(d, 'personal_interests', ['Música', 'Deportes', 'Cine', 'Viajes']);
  d = commitApprovedStepAnswer(d, 'student_weekly_time', 4);
  d = commitApprovedStepAnswer(d, 'student_schedule', [
    { dayOfWeek: 1, enabled: true, startTime: '18:00', endTime: '19:00', repeats: true },
    { dayOfWeek: 3, enabled: true, startTime: '18:00', endTime: '19:00', repeats: true },
  ]);
  d = commitApprovedStepAnswer(d, 'english_level', 'STARTING_OUT');
  d = commitApprovedStepAnswer(d, 'teacher_referral', {
    referredByTeacher: false,
    referringTeacherName: '',
    referringTeacherId: null,
    referringTeacherRegistered: false,
    referralAuthorizationGranted: false,
  });
  assert.equal(d.step, 'review_approval');
  assert.equal(d.isDemoMode, true);

  // Unauthenticated guest homepage system prompt must know visitor intent and forbid generic "work on today" prompts
  const guestPolicy = compileSystemPrompt({
    caller: {
      uid: null,
      email: null,
      role: 'GUEST',
      isAdmin: false,
      verifiedAge: null,
      commercialEligible: false,
    },
    requestedDomain: 'EDUCATION_CHAT',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'ES',
    activity: {
      activeTab: 'home',
    },
  });
  assert.ok(
    guestPolicy.systemInstruction.includes('UNAUTHENTICATED GUEST HOMEPAGE (DEMO CHARLA)'),
    'Guest homepage prompt must use intent-aware demo directive'
  );
  assert.ok(
    guestPolicy.systemInstruction.includes('NEVER ask generic questions'),
    'Guest homepage prompt must forbid generic "what would you like to work on today?" questions'
  );
});

test('9. Mandatory Age-Based Onboarding Enforcement across ages 10, 12, 13, 17, and 18', () => {
  // === AGES 10 AND 12 (<= 12): Auto-assign Student, SKIP track completely, proceed directly to «¿En qué grado escolar estás?» ===
  for (const childAge of [10, 12]) {
    assert.equal(shouldAutoAssignStudentForAge(childAge), true, `Age ${childAge} must auto-assign Student`);
    assert.deepEqual(getAllowedTracksForAge(childAge), ['ESTUDIO']);
    assert.equal(isTrackAllowedForAge('ESTUDIO', childAge), true);
    assert.equal(isTrackAllowedForAge('DOCENTES', childAge), false);
    assert.equal(isTrackAllowedForAge('PROFESSIONAL', childAge), false);
    assert.equal(isTrackAllowedForAge('VIAJANTE', childAge), false);
    assert.deepEqual(
      getOptionsForStep('track', childAge),
      [],
      `Age ${childAge} must expose 0 track options because track step is skipped`
    );

    let s = createInitialQuestionnaireState(null, true);
    s = commitApprovedStepAnswer(s, 'name', { firstName: 'Mateo', lastName: 'Pérez' });
    assert.equal(s.step, 'age');

    // Student-stated age -> must repeat & wait before committing
    const stated = applyStudentOnboardingAnswerToState(s, { age: childAge, confirmDraft: true });
    assert.equal(stated.shouldConfirmDraft, false);
    assert.equal(stated.nextState.studentProvidedDraft?.value, childAge);

    // User confirms age -> automatically assigns ESTUDIO, enters mandatory parental_authorization before country_of_residence, then skips track directly to student_school_level
    s = commitApprovedStepAnswer(stated.nextState, 'age', childAge);
    assert.equal(s.answers.age, childAge);
    assert.equal(s.answers.track, 'ESTUDIO', `Age ${childAge} must auto-assign ESTUDIO`);
    assert.equal(s.step, 'parental_authorization', `Age ${childAge} must require parental_authorization immediately after age`);
    s = completeMinorParentalAuth(s);
    assert.equal(s.step, 'country_of_residence', `Age ${childAge} must ask country_of_residence immediately after parental_authorization`);
    s = commitApprovedStepAnswer(s, 'country_of_residence', 'México');
    assert.equal(
      s.step,
      'student_school_level',
      `Age ${childAge} must skip track and land directly on student_school_level after country`
    );

    // Exact conversational question check
    const gradePromptES = buildQuestionnaireStepPrompt(s.step, s.answers, 'ES');
    assert.ok(gradePromptES.startsWith('¿En qué nivel estás?'));
    assert.ok(!gradePromptES.includes('Universidad'), `Age ${childAge} prompt must NOT mention Universidad`);
    const liveCtx = buildQuestionnaireLiveContextSummary(s, 'ES');
    assert.ok(liveCtx.includes('student_school_level'));
    assert.ok(liveCtx.includes('¿En qué nivel estás?'));
    assert.ok(!liveCtx.includes('COLLEGE_UNIVERSITY'), `Age ${childAge} live context must omit COLLEGE_UNIVERSITY`);
    assert.ok(!liveCtx.includes('CURRENT ACTIVE STEP = track'));

    // Synchronized step counter (includes parental_authorization, omits 'track' -> 12 steps, currently 5/12)
    const stepOrder = getQuestionnaireStepOrder(s.answers.track, s.answers.age);
    assert.equal(stepOrder.includes('track'), false, `Age ${childAge} stepOrder must omit track`);
    assert.equal(stepOrder.includes('parental_authorization'), true, `Age ${childAge} stepOrder must include parental_authorization`);
    assert.equal(stepOrder.length, 12);
    assert.equal(stepOrder.indexOf(s.step) + 1, 5, `Age ${childAge} student_school_level must be step 5/12`);

    // Application logic must block voice, text, and direct commit attempts to switch track to Teacher/Professional/Traveler
    for (const forbidden of ['DOCENTES', 'PROFESSIONAL', 'VIAJANTE'] as const) {
      const voiceBlocked = applyStudentOnboardingAnswerToState(s, { track: forbidden, confirmDraft: true });
      assert.equal(voiceBlocked.nextState.answers.track, 'ESTUDIO');
      assert.equal(voiceBlocked.nextState.studentProvidedDraft, null);
      const commitBlocked = commitApprovedStepAnswer(s, 'track', forbidden);
      assert.equal(commitBlocked.answers.track, 'ESTUDIO');
      assert.equal(commitBlocked.step, 'student_school_level');
    }
    assert.equal(matchOptionFromText('track', 'Soy docente', childAge), null);
    assert.equal(matchOptionFromText('track', 'Profesional', childAge), null);
    assert.equal(matchOptionFromText('track', 'Viajero', childAge), null);

    // Complete full Student flow for childAge & verify parental consent / minor protection preserved
    s = commitApprovedStepAnswer(s, 'student_school_level', 'ELEMENTARY_SCHOOL');
    assert.equal(s.step, 'student_goal');
    s = commitApprovedStepAnswer(s, 'student_goal', 'ACADEMIC_SUCCESS');
    assert.equal(s.step, 'personal_interests');
    s = commitApprovedStepAnswer(s, 'personal_interests', ['Ciencia', 'Deportes', 'Música', 'Juegos']);
    assert.equal(s.step, 'student_weekly_time');
    s = commitApprovedStepAnswer(s, 'student_weekly_time', 4);
    assert.equal(s.step, 'student_schedule');
    s = commitApprovedStepAnswer(s, 'student_schedule', [
      { dayOfWeek: 1, enabled: true, startTime: '16:00', endTime: '17:00', repeats: true },
    ]);
    assert.equal(s.step, 'english_level');
    s = commitApprovedStepAnswer(s, 'english_level', 'STARTING_OUT');
    assert.equal(s.step, 'teacher_referral');
    s = commitApprovedStepAnswer(s, 'teacher_referral', {
      referredByTeacher: false,
      referringTeacherName: '',
      referringTeacherId: null,
      referringTeacherRegistered: false,
      referralAuthorizationGranted: false,
    });
    assert.equal(s.step, 'review_approval');
    assert.equal(stepOrder.indexOf(s.step) + 1, 12);

    const payload = buildQuestionnaireProfilePayload(s.answers, null, 'ES');
    assert.equal(payload.age, childAge);
    assert.equal(payload.category, 'Estudiante');
    assert.equal((payload.onboardingResponses as any)?.minorProtectionActive, true);
    assert.equal((payload.onboardingResponses as any)?.parentalConsentRequired, true);
    assert.equal(isMinorAge(childAge), true);

    const policy = compileSystemPrompt({
      caller: {
        uid: `child_${childAge}`,
        email: `child_${childAge}@example.com`,
        role: 'STUDENT',
        isAdmin: false,
        verifiedAge: childAge,
        commercialEligible: true,
      },
      requestedDomain: 'CRM_SALES',
      conversationMode: 'ADAPTIVE',
      selectedLang: 'ES',
      learner: { displayName: 'Mateo', cefrLevel: 'A1', clientAgeHint: childAge },
    });
    assert.equal(policy.ageTier, 'CHILD');
    assert.equal(policy.commercialAllowed, false);
    assert.equal(policy.effectiveDomain, 'EDUCATION_CHAT');
  }

  // === AGES 13 AND 17 (13–17): Display ONLY Student and Traveler ===
  for (const teenAge of [13, 17]) {
    assert.equal(shouldAutoAssignStudentForAge(teenAge), false);
    assert.deepEqual(getAllowedTracksForAge(teenAge), ['ESTUDIO', 'VIAJANTE']);
    assert.deepEqual(
      getOptionsForStep('track', teenAge).map((o) => o.id),
      ['ESTUDIO', 'VIAJANTE'],
      `Age ${teenAge} must display ONLY Student and Traveler`
    );

    let s = createInitialQuestionnaireState(null, true);
    s = commitApprovedStepAnswer(s, 'name', { firstName: 'Sofía', lastName: 'Luna' });
    s = commitApprovedStepAnswer(s, 'age', teenAge);
    assert.equal(s.step, 'parental_authorization');
    s = completeMinorParentalAuth(s);
    assert.equal(s.step, 'country_of_residence');
    s = commitApprovedStepAnswer(s, 'country_of_residence', 'Colombia');
    assert.equal(s.step, 'track', `Age ${teenAge} must show track step after country`);
    assert.equal(s.answers.track, null);

    // Track prompt must mention ONLY Estudiante & Viajero, NEVER Docente or Profesional
    const trackPromptES = buildQuestionnaireStepPrompt('track', s.answers, 'ES');
    assert.ok(trackPromptES.includes('Estudiante') && trackPromptES.includes('Viajero'));
    assert.ok(!trackPromptES.includes('Docente') && !trackPromptES.includes('Profesional'));

    const trackPromptEN = buildQuestionnaireStepPrompt('track', s.answers, 'EN');
    assert.ok(trackPromptEN.includes('Student') && trackPromptEN.includes('Traveler'));
    assert.ok(!trackPromptEN.includes('Teacher') && !trackPromptEN.includes('Professional'));

    // Synchronized step counter before choosing track: includes parental_authorization & 'track' at position 5
    const preTrackOrder = getQuestionnaireStepOrder(s.answers.track, s.answers.age);
    assert.equal(preTrackOrder.includes('track'), true);
    assert.equal(preTrackOrder.indexOf('track') + 1, 5);

    // Reject DOCENTES & PROFESSIONAL across voice answers, text matching, and direct commits
    for (const forbidden of ['DOCENTES', 'PROFESSIONAL'] as const) {
      assert.equal(isTrackAllowedForAge(forbidden, teenAge), false);
      const voiceAttempt = applyStudentOnboardingAnswerToState(s, { track: forbidden, confirmDraft: true });
      assert.equal(voiceAttempt.nextState.studentProvidedDraft, null);
      assert.equal(voiceAttempt.nextState.answers.track, null);
      const commitAttempt = commitApprovedStepAnswer(s, 'track', forbidden);
      assert.equal(commitAttempt.answers.track, null);
      assert.equal(commitAttempt.step, 'track');
    }
    assert.equal(matchOptionFromText('track', 'Soy docente', teenAge), null);
    assert.equal(matchOptionFromText('track', 'Soy profesional', teenAge), null);
    assert.equal(matchOptionFromText('track', 'Soy estudiante', teenAge)?.id, 'ESTUDIO');
    assert.equal(matchOptionFromText('track', 'Viajero', teenAge)?.id, 'VIAJANTE');

    // Path A: Traveler (VIAJANTE) completes cleanly with synchronized 12-step order (includes parental_authorization)
    let tFlow = commitApprovedStepAnswer(s, 'track', 'VIAJANTE');
    assert.equal(tFlow.step, 'traveler_goal');
    const travelerOrder = getQuestionnaireStepOrder('VIAJANTE', teenAge);
    assert.equal(travelerOrder.length, 12);
    assert.equal(travelerOrder.indexOf('traveler_goal') + 1, 6);
    tFlow = commitApprovedStepAnswer(tFlow, 'traveler_goal', 'CULTURA');
    assert.equal(tFlow.step, 'personal_interests');
    assert.ok(getPersonalInterestPresetsForTrack('VIAJANTE').length >= 4);
    tFlow = commitApprovedStepAnswer(tFlow, 'personal_interests', [
      'Viajes internacionales',
      'Cultura estadounidense',
      'Gastronomía',
      'Conversación diaria',
    ]);
    assert.equal(tFlow.step, 'student_weekly_time');
    tFlow = commitApprovedStepAnswer(tFlow, 'student_weekly_time', 4);
    assert.equal(tFlow.step, 'student_schedule');
    tFlow = commitApprovedStepAnswer(tFlow, 'student_schedule', [
      { dayOfWeek: 6, enabled: true, startTime: '10:00', endTime: '12:00', repeats: true },
    ]);
    assert.equal(tFlow.step, 'english_level');
    tFlow = commitApprovedStepAnswer(tFlow, 'english_level', 'EVERYDAY_CONVERSATIONS');
    assert.equal(tFlow.step, 'teacher_referral');
    tFlow = commitApprovedStepAnswer(tFlow, 'teacher_referral', {
      referredByTeacher: false,
      referringTeacherName: '',
      referringTeacherId: null,
      referringTeacherRegistered: false,
      referralAuthorizationGranted: false,
    });
    assert.equal(tFlow.step, 'review_approval');
    assert.equal(travelerOrder.indexOf(tFlow.step) + 1, 12);

    const tPayload = buildQuestionnaireProfilePayload(tFlow.answers, null, 'ES');
    assert.equal(tPayload.age, teenAge);
    assert.equal(tPayload.category, 'Viajero');
    assert.equal(tPayload.goal, 'Cultura');
    assert.equal((tPayload.onboardingResponses as any)?.minorProtectionActive, true);
    assert.equal((tPayload.onboardingResponses as any)?.parentalConsentRequired, true);

    // Path B: Student (ESTUDIO) lands on exact «¿En qué nivel estás?» with 13-step order (includes parental_authorization)
    const sFlow = commitApprovedStepAnswer(s, 'track', 'ESTUDIO');
    assert.equal(sFlow.step, 'student_school_level');
    assert.ok(buildQuestionnaireStepPrompt(sFlow.step, sFlow.answers, 'ES').startsWith('¿En qué nivel estás?'));
    const studentTeenOrder = getQuestionnaireStepOrder('ESTUDIO', teenAge);
    assert.equal(studentTeenOrder.length, 13);
    assert.equal(studentTeenOrder.indexOf('student_school_level') + 1, 6);

    // Parental consent & TEEN policy safeguards remain active
    const policy = compileSystemPrompt({
      caller: {
        uid: `teen_${teenAge}`,
        email: `teen_${teenAge}@example.com`,
        role: 'STUDENT',
        isAdmin: false,
        verifiedAge: teenAge,
        commercialEligible: true,
      },
      requestedDomain: 'CRM_SALES',
      conversationMode: 'ADAPTIVE',
      selectedLang: 'ES',
      learner: { displayName: 'Sofía', cefrLevel: 'A2', clientAgeHint: teenAge },
    });
    assert.equal(policy.ageTier, 'TEEN');
    assert.equal(policy.commercialAllowed, false);
    assert.equal(policy.effectiveDomain, 'EDUCATION_CHAT');
  }

  // === AGE 18 (18+): Display Student, Professional, Traveler, and Teacher ===
  assert.equal(shouldAutoAssignStudentForAge(18), false);
  assert.deepEqual(getAllowedTracksForAge(18), ['ESTUDIO', 'PROFESSIONAL', 'VIAJANTE', 'DOCENTES']);
  assert.deepEqual(
    getOptionsForStep('track', 18).map((o) => o.id),
    ['ESTUDIO', 'PROFESSIONAL', 'VIAJANTE', 'DOCENTES'],
    'Age 18 must display Student, Professional, Traveler, and Teacher in order'
  );

  let adult = createInitialQuestionnaireState(null, true);
  adult = commitApprovedStepAnswer(adult, 'name', { firstName: 'Carlos', lastName: 'Mora' });
  adult = commitApprovedStepAnswer(adult, 'age', 18);
  assert.equal(adult.step, 'country_of_residence');
  adult = commitApprovedStepAnswer(adult, 'country_of_residence', 'Perú');
  assert.equal(adult.step, 'track');
  assert.equal(adult.answers.track, null);
  const adultTrackPromptES = buildQuestionnaireStepPrompt('track', adult.answers, 'ES');
  assert.ok(
    adultTrackPromptES.includes('¿Con cuál de estos perfiles te identificas mejor?') &&
      adultTrackPromptES.includes('pantalla')
  );

  // All 4 tracks selectable and synchronized at age 18
  for (const trackId of ['ESTUDIO', 'PROFESSIONAL', 'VIAJANTE', 'DOCENTES'] as const) {
    assert.equal(isTrackAllowedForAge(trackId, 18), true);
    const chosen = commitApprovedStepAnswer(adult, 'track', trackId);
    assert.equal(chosen.answers.track, trackId);
    const order = getQuestionnaireStepOrder(trackId, 18);
    assert.equal(order.includes('track'), true);
    assert.equal(order.indexOf(chosen.step) + 1, 5);
  }

  const adultTeacher = commitApprovedStepAnswer(adult, 'track', 'DOCENTES');
  const adultPayload = buildQuestionnaireProfilePayload(adultTeacher.answers, null, 'ES');
  assert.equal(adultPayload.age, 18);
  assert.equal((adultPayload.onboardingResponses as any)?.minorProtectionActive, false);
  assert.equal((adultPayload.onboardingResponses as any)?.parentalConsentRequired, false);
  assert.equal(isMinorAge(18), false);

  // === Editing age downward dynamically enforces rules and clears disallowed tracks ===
  // 18 (DOCENTES) -> edited to 12: auto-assigns ESTUDIO, requires parental_authorization first!
  const downgradedTo12 = commitApprovedStepAnswer(adultTeacher, 'age', 12);
  assert.equal(downgradedTo12.answers.age, 12);
  assert.equal(downgradedTo12.answers.track, 'ESTUDIO');
  assert.equal(downgradedTo12.step, 'parental_authorization');
  const downgradedTo12AfterAuth = completeMinorParentalAuth(downgradedTo12);
  assert.equal(downgradedTo12AfterAuth.step, 'student_school_level');

  // 18 (DOCENTES) -> edited to 17: clears disallowed DOCENTES, requires parental_authorization, then returns to track with only Student & Traveler
  const downgradedTo17 = commitApprovedStepAnswer(adultTeacher, 'age', 17);
  assert.equal(downgradedTo17.answers.age, 17);
  assert.equal(downgradedTo17.answers.track, null);
  assert.equal(downgradedTo17.step, 'parental_authorization');
  const downgradedTo17AfterAuth = completeMinorParentalAuth(downgradedTo17);
  assert.equal(downgradedTo17AfterAuth.step, 'track');
  assert.deepEqual(
    getOptionsForStep('track', downgradedTo17AfterAuth.answers.age).map((o) => o.id),
    ['ESTUDIO', 'VIAJANTE']
  );
});

test('10. Rendered WelcomeQuestionnaireCard UI matches mandatory rules for ages 10, 12, 13, 17, and 18', () => {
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

  // Ages 10 & 12: Card renders Nivel Escolar (5/12) after Parental Auth & Country with ONLY Primaria & Secundaria (NO Universidad), NEVER Perfil/Docente/Profesional/Viajero
  for (const age of [10, 12]) {
    let st = createInitialQuestionnaireState(null, true);
    st = commitApprovedStepAnswer(st, 'name', { firstName: 'Leo', lastName: 'Ruiz' });
    st = commitApprovedStepAnswer(st, 'age', age);
    st = completeMinorParentalAuth(st);
    st = commitApprovedStepAnswer(st, 'country_of_residence', 'México');
    const html = renderCard(st);
    assert.ok(html.includes('onboarding-folder-tab-student_school_level'), `Age ${age} UI tab must be student_school_level`);
    assert.ok(html.includes('Nivel Escolar'), `Age ${age} UI tab title must be Nivel Escolar`);
    assert.ok(html.includes('>5/12<'), `Age ${age} UI step counter must be 5/12`);
    assert.ok(html.includes('Primaria') && html.includes('Secundaria'));
    assert.ok(!html.includes('Universidad'), `Age ${age} UI must NOT show Universidad`);
    assert.ok(!html.includes('Escuela Primaria') && !html.includes('Escuela Secundaria'));
    assert.ok(!html.includes('Docente'), `Age ${age} UI must NEVER show Docente`);
    assert.ok(!html.includes('Profesional'), `Age ${age} UI must NEVER show Profesional`);
    assert.ok(!html.includes('Viajero'), `Age ${age} UI must NEVER show Viajero`);
  }

  // Ages 13 & 17: Card renders Perfil after Parental Auth & Country with ONLY Estudiante & Viajero
  for (const age of [13, 17]) {
    let st = createInitialQuestionnaireState(null, true);
    st = commitApprovedStepAnswer(st, 'name', { firstName: 'Valeria', lastName: 'Díaz' });
    st = commitApprovedStepAnswer(st, 'age', age);
    st = completeMinorParentalAuth(st);
    st = commitApprovedStepAnswer(st, 'country_of_residence', 'Colombia');
    const html = renderCard(st);
    assert.ok(html.includes('onboarding-folder-tab-track'), `Age ${age} UI tab must be track`);
    assert.ok(html.includes('Perfil'), `Age ${age} UI tab title must be Perfil`);
    assert.ok(html.includes('Estudiante'), `Age ${age} UI must show Estudiante`);
    assert.ok(html.includes('Viajero'), `Age ${age} UI must show Viajero`);
    assert.ok(!html.includes('Docente'), `Age ${age} UI must NEVER show Docente`);
    assert.ok(!html.includes('Profesional'), `Age ${age} UI must NEVER show Profesional`);
  }

  // Age 18: Card renders Perfil after Country with Student, Professional, Traveler, and Teacher in exact order
  let st18 = createInitialQuestionnaireState(null, true);
  st18 = commitApprovedStepAnswer(st18, 'name', { firstName: 'Daniel', lastName: 'Soto' });
  st18 = commitApprovedStepAnswer(st18, 'age', 18);
  st18 = commitApprovedStepAnswer(st18, 'country_of_residence', 'Perú');
  const html18 = renderCard(st18);
  assert.ok(html18.includes('onboarding-folder-tab-track'), 'Age 18 UI tab must be track');
  const idxStudent = html18.indexOf('Estudiante');
  const idxProf = html18.indexOf('Profesional');
  const idxTraveler = html18.indexOf('Viajero');
  const idxTeacher = html18.indexOf('Docente');
  assert.ok(idxStudent > -1 && idxProf > idxStudent && idxTraveler > idxProf && idxTeacher > idxTraveler,
    'Age 18 UI must display Estudiante, Profesional, Viajero, Docente in order');
});

test('11. Mejores calificaciones label, all 7 age-adaptive interest ranges (exact 6 items), Passport Blue buttons (no black/checkmarks), and inline placeholders', () => {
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

  // 1. Verify ACADEMIC_SUCCESS displays "Mejores calificaciones" (never "Éxito Académico")
  assert.equal(getOptionLabel('student_goal', 'ACADEMIC_SUCCESS', 'ES'), 'Mejores calificaciones');
  let goalState = createInitialQuestionnaireState(null, true);
  goalState = commitApprovedStepAnswer(goalState, 'name', { firstName: 'Ana', lastName: 'Sol' });
  goalState = commitApprovedStepAnswer(goalState, 'age', 15);
  goalState = completeMinorParentalAuth(goalState);
  goalState = commitApprovedStepAnswer(goalState, 'country_of_residence', 'México');
  goalState = commitApprovedStepAnswer(goalState, 'track', 'ESTUDIO');
  goalState = commitApprovedStepAnswer(goalState, 'student_school_level', 'HIGH_SCHOOL');
  assert.equal(goalState.step, 'student_goal');
  assert.ok(buildQuestionnaireStepPrompt('student_goal', goalState.answers, 'ES').includes('¿Por qué quieres estudiar inglés?'));
  assert.ok(!buildQuestionnaireStepPrompt('student_goal', goalState.answers, 'ES').includes('Éxito Académico'));
  const goalHtml = renderCard(goalState);
  assert.ok(goalHtml.includes('Mejores calificaciones'));
  assert.ok(!goalHtml.includes('Éxito Académico'));

  // 2. Verify ALL 7 age ranges with exact 6 baseline interests, placeholders, conversational sync, and Passport Blue UI
  const ageRangeCases: Array<{
    band: ReturnType<typeof resolveOnboardingInterestAgeBand>;
    ages: number[];
    defaultTrack: 'ESTUDIO' | 'PROFESSIONAL' | 'VIAJANTE' | 'DOCENTES';
    expected6: string[];
  }> = [
    {
      band: 'AGE_5_7',
      ages: [5, 7],
      defaultTrack: 'ESTUDIO',
      expected6: [
        'Animales y naturaleza',
        'Dibujos animados',
        'Juguetes y juegos',
        'Cuentos y aventuras',
        'Música y baile',
        'Dibujos y manualidades',
      ],
    },
    {
      band: 'AGE_8_10',
      ages: [8, 10],
      defaultTrack: 'ESTUDIO',
      expected6: [
        'Deportes y juegos',
        'Videojuegos',
        'Dinosaurios y animales',
        'Ciencia y experimentos',
        'Arte y manualidades',
        'Aventuras y exploración',
      ],
    },
    {
      band: 'AGE_11_13',
      ages: [11, 13],
      defaultTrack: 'ESTUDIO',
      expected6: [
        'Deportes',
        'Videojuegos',
        'Música',
        'Ciencia',
        'Arte',
        'Mundo de Aventuras',
      ],
    },
    {
      band: 'AGE_14_17',
      ages: [14, 17],
      defaultTrack: 'ESTUDIO',
      expected6: [
        'Deportes y actividad física',
        'Música y entretenimiento',
        'Tecnología y redes sociales',
        'Moda y creatividad',
        'Viajes y culturas',
        'Estudios y futuro profesional',
      ],
    },
    {
      band: 'AGE_18_25',
      ages: [18, 25],
      defaultTrack: 'ESTUDIO',
      expected6: [
        'Deportes y entretenimiento',
        'Tecnología e innovación',
        'Estudios y desarrollo profesional',
        'Emprendimiento y negocios',
        'Viajes y culturas',
        'Música y vida social',
      ],
    },
    {
      band: 'AGE_26_59',
      ages: [26, 42, 59],
      defaultTrack: 'PROFESSIONAL',
      expected6: [
        'Negocios y desarrollo profesional',
        'Tecnología e innovación',
        'Deportes y bienestar',
        'Viajes y gastronomía',
        'Arte y cultura',
        'Finanzas y desarrollo personal',
      ],
    },
    {
      band: 'AGE_60_PLUS',
      ages: [60, 72],
      defaultTrack: 'VIAJANTE',
      expected6: [
        'Viajes y culturas',
        'Historia y arte',
        'Deportes y bienestar',
        'Tecnología e innovación',
        'Música y entretenimiento',
        'Naturaleza y pasatiempos',
      ],
    },
  ];

  const seenPlaceholders = new Set<string>();
  for (const tc of ageRangeCases) {
    for (const age of tc.ages) {
      assert.equal(resolveOnboardingInterestAgeBand(age), tc.band, `Age ${age} must map to ${tc.band}`);
      const presets = getAgeAdaptiveInterestPresets({
        age,
        track: tc.defaultTrack,
        schoolLevel: tc.defaultTrack === 'ESTUDIO' ? 'HIGH_SCHOOL' : null,
      });
      assert.equal(presets.length, 6, `Age ${age} must provide EXACTLY 6 interest suggestions`);
      assert.deepEqual(
        presets.map((p) => p.labelES),
        tc.expected6,
        `Age ${age} baseline interests must match specification`
      );
      // Every suggestion must survive sanitizePersonalInterests (<= 4 words) untouched
      assert.deepEqual(
        sanitizePersonalInterests(presets.slice(0, 4).map((p) => p.labelES), 4),
        tc.expected6.slice(0, 4)
      );

      // Age-adapted inline placeholder
      const placeholder = getAgeAdaptiveInterestPlaceholder(age, 'ES');
      assert.ok(placeholder.startsWith('Agrega uno propio (ej.'), `Age ${age} placeholder must be inline in Spanish`);
      seenPlaceholders.add(placeholder);

      // Build state at personal_interests step with 2 selected items to verify selected button styling
      let st = createInitialQuestionnaireState(null, true);
      st = commitApprovedStepAnswer(st, 'name', { firstName: 'Test', lastName: 'User' });
      st = commitApprovedStepAnswer(st, 'age', age);
      if (age < 18) {
        st = completeMinorParentalAuth(st);
      }
      st = commitApprovedStepAnswer(st, 'country_of_residence', 'México');
      if (age >= 13) {
        st = commitApprovedStepAnswer(st, 'track', tc.defaultTrack);
      }
      if (st.answers.track === 'ESTUDIO') {
        st = commitApprovedStepAnswer(st, 'student_school_level', age <= 10 ? 'ELEMENTARY_SCHOOL' : 'HIGH_SCHOOL');
        st = commitApprovedStepAnswer(st, 'student_goal', 'ACADEMIC_SUCCESS');
      } else if (st.answers.track === 'PROFESSIONAL') {
        st = commitApprovedStepAnswer(st, 'prof_goal', 'COMUNICARME_TRABAJO');
        st = commitApprovedStepAnswer(st, 'prof_interest', 'GERENCIA');
      } else if (st.answers.track === 'VIAJANTE') {
        st = commitApprovedStepAnswer(st, 'traveler_goal', 'CULTURA');
      }
      assert.equal(st.step, 'personal_interests', `Age ${age} must reach personal_interests without extra questions`);

      // Conversational prompt & live context synchronized with all 6 on-screen options
      const promptES = buildQuestionnaireStepPrompt('personal_interests', st.answers, 'ES');
      const liveCtx = buildQuestionnaireLiveContextSummary(st, 'ES');
      assert.ok(promptES.includes('¿Qué cosas te gustan?'), `Age ${age} prompt must use natural interests question`);
      for (const label of tc.expected6) {
        assert.ok(liveCtx.includes(label), `Age ${age} live context must include "${label}"`);
      }

      // Render UI card with 2 selected presets and verify 100% Cyan (#00FFFF) highlight, NO black buttons, NO checkmarks inside interest buttons, inline placeholder
      const stWithSelection = {
        ...st,
        answers: {
          ...st.answers,
          personalInterests: [tc.expected6[0], tc.expected6[1]],
        },
      };
      const html = renderCard(stWithSelection);
      const presetButtonMatches = html.match(/data-testid="interest-preset-/g) || [];
      assert.equal(presetButtonMatches.length, 6, `Age ${age} UI must render exactly 6 interest preset buttons`);
      for (const label of tc.expected6) {
        assert.ok(html.includes(label), `Age ${age} UI must display "${label}"`);
      }
      assert.ok(html.includes('bg-[#00FFFF]'), `Age ${age} UI must use 100% Cyan (#00FFFF) for selected & action highlight buttons`);
      assert.ok(!html.includes('bg-black'), `Age ${age} UI must NEVER use black buttons`);
      assert.ok(!html.includes('border-black'), `Age ${age} UI must NEVER use black borders`);
      assert.ok(!html.includes('O agrega uno propio'), `Age ${age} UI must NOT render an external label above the custom input`);
      assert.ok(html.includes('placeholder="Agrega uno propio"'), `Age ${age} UI must use short "Agrega uno propio" inline placeholder`);
      assert.ok(html.includes('data-testid="add-custom-interest-btn"'), `Age ${age} UI must use circular + add icon button`);
      assert.ok(!html.includes('+ Agregar'), `Age ${age} UI must replace "+ Agregar" text with add icon`);
      // Verify selected interest buttons contain NO <svg> checkmarks inside them
      const firstSelectedBtn = html.match(/data-testid="interest-preset-[^"]+"[^>]*aria-pressed="true"[^>]*>([\s\S]*?)<\/button>/);
      assert.ok(firstSelectedBtn, `Age ${age} UI must render selected interest button with aria-pressed="true"`);
      assert.ok(!firstSelectedBtn![1].includes('<svg'), `Age ${age} selected interest button must NOT contain a checkmark icon`);
    }
  }
  assert.equal(seenPlaceholders.size, 7, 'All 7 age ranges must have distinct age-adapted custom placeholders');

  // 3. Verify profile & educational level personalization still yields exactly 6 items
  const uniTeen = getAgeAdaptiveInterestPresets({ age: 17, track: 'ESTUDIO', schoolLevel: 'COLLEGE_UNIVERSITY' });
  assert.equal(uniTeen.length, 6);
  assert.ok(uniTeen.some((p) => p.labelES === 'Universidad y futuro profesional'));

  const teacherAdult = getAgeAdaptiveInterestPresets({ age: 35, track: 'DOCENTES' });
  assert.equal(teacherAdult.length, 6);
  assert.ok(teacherAdult.some((p) => p.labelES === 'Educación y enseñanza'));

  const travelerTeen = getAgeAdaptiveInterestPresets({ age: 13, track: 'VIAJANTE' });
  assert.equal(travelerTeen.length, 6);
  assert.ok(travelerTeen.some((p) => p.labelES === 'Viajes y culturas'));
});

test('12. All 10 onboarding polish, copy, availability, multi-block schedule, simplified English level & button refinements', () => {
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
        onRejectSaveAll: noop,
      })
    );

  // Item 4: Passport Google circle uses the exact gold color chip (#D9A830)
  const liveAgentSource = fs.readFileSync('src/components/LiveAgent.tsx', 'utf8');
  assert.ok(
    liveAgentSource.includes('data-testid="passport-home-google-icon"') &&
      liveAgentSource.includes('bg-[#D9A830] hover:bg-[#C69727]'),
    'Passport Google ENTRADA logo circle must use the gold color chip (#D9A830)'
  );

  // Item 2: Name step moves labels inside input boxes (no external <label> tags) & zero black in buttons
  const nameState = createInitialQuestionnaireState(null, true);
  const nameHtml = renderCard(nameState);
  assert.ok(nameHtml.includes('placeholder="Nombre *"'), 'Name input must have Nombre * inside box');
  assert.ok(nameHtml.includes('placeholder="Apellido *"'), 'Last name input must have Apellido * inside box');
  assert.ok(!nameHtml.includes('<label'), 'Name step must not render external labels above inputs');
  assert.ok(!nameHtml.includes('border-black') && !nameHtml.includes('bg-black'));

  // Item 1: Opening Voyager text exact wording with "y así podremos"
  assert.equal(
    buildQuestionnaireStepPrompt('name', nameState.answers, 'ES'),
    'Yo soy USA Voyager, tu pasaporte al inglés americano. Para comenzar, por favor, escribe tu nombre completo en las casillas de abajo. Luego, pulsa el botón que confirma tu nombre y así podremos continuar nuestra conversación.'
  );

  // Item 4: Age step moves EDAD inside box without "(ej. 28)" & removes helper paragraph
  const ageState = commitApprovedStepAnswer(nameState, 'name', { firstName: 'Lucía', lastName: 'Ramos' });
  const ageHtml = renderCard(ageState);
  assert.ok(ageHtml.includes('placeholder="Edad"'), 'Age input must have plain Edad inside box');
  assert.ok(!ageHtml.includes('(ej. 28)'), 'Age placeholder must not include (ej. 28)');
  assert.ok(!ageHtml.includes('<label'), 'Age step must not render external EDAD label above input');
  assert.ok(
    !ageHtml.includes('También puedes escribir tu edad en el chat o decírsela a Voyager.'),
    'Age helper text must be removed'
  );

  // Item 5: School Grade options are Primaria, Secundaria, Universidad (without "Escuela")
  assert.deepEqual(
    STUDENT_SCHOOL_LEVEL_OPTIONS.map((o) => o.labelES),
    ['Primaria', 'Secundaria', 'Universidad']
  );

  // Item 7: Step 7 Study goal exact question & range support (no days/times asked)
  let s = commitApprovedStepAnswer(ageState, 'age', 11);
  s = completeMinorParentalAuth(s);
  s = commitApprovedStepAnswer(s, 'country_of_residence', 'México');
  s = commitApprovedStepAnswer(s, 'student_school_level', 'ELEMENTARY_SCHOOL');
  s = commitApprovedStepAnswer(s, 'student_goal', 'ACADEMIC_SUCCESS');
  s = commitApprovedStepAnswer(s, 'personal_interests', [
    'Deportes',
    'Videojuegos',
    'Música',
    'Ciencia',
  ]);
  assert.equal(s.step, 'student_weekly_time');
  assert.equal(
    buildQuestionnaireStepPrompt('student_weekly_time', s.answers, 'ES'),
    '¿Cuántas horas a la semana quieres estudiar inglés?'
  );
  assert.equal(
    buildQuestionnaireStepPrompt('student_weekly_time', s.answers, 'EN'),
    'How many hours per week would you like to study English?'
  );
  assert.equal(parseWeeklyHoursValue('3'), 3);
  assert.equal(parseWeeklyHoursValue('3-5'), 4);
  assert.equal(parseWeeklyHoursValue('3–5 horas'), 4);
  assert.equal(parseWeeklyHoursValue('entre 4 y 6 horas'), 5);
  assert.equal(parseWeeklyHoursValue('2 a 4'), 3);

  // Item 8: Step 8 Weekly Schedule exact question, multi-block per day & different times per day, weekly hours total & confirmation gate
  s = commitApprovedStepAnswer(s, 'student_weekly_time', 4);
  assert.equal(s.step, 'student_schedule');
  assert.equal(
    buildQuestionnaireStepPrompt('student_schedule', s.answers, 'ES'),
    '¿Qué días y en qué horarios tienes disponibilidad para estudiar?'
  );
  assert.equal(
    buildQuestionnaireStepPrompt('student_schedule', s.answers, 'EN'),
    'Which days and times are you available to study?'
  );

  const multiBlockInput = [
    { dayOfWeek: 1, enabled: true, startTime: '08:00', endTime: '09:00', repeats: true },
    { dayOfWeek: 1, enabled: true, startTime: '18:00', endTime: '19:30', repeats: true },
    { dayOfWeek: 3, enabled: true, startTime: '17:00', endTime: '18:30', repeats: true },
  ];
  const builtBlocks = buildMultiBlockScheduleWindows(multiBlockInput);
  assert.equal(builtBlocks.length, 3, 'Must preserve multiple blocks on the same day AND different times per day');
  const totalMins = calculateWeeklyScheduleMinutes(builtBlocks);
  assert.equal(totalMins, 240, 'Total weekly minutes must equal 4 hours (240 min)');
  assert.equal(formatWeeklyMinutesSummary(totalMins, 'ES'), '4 horas');
  assert.equal(
    formatStudentScheduleSummary(builtBlocks, 'ES'),
    'Lun (08:00–09:00, 18:00–19:30) · Mié (17:00–18:30)'
  );

  // Student-stated schedule draft must NOT auto-confirm on first mention; populates schedule + weekly total for confirmation
  const schedDraft = applyStudentOnboardingAnswerToState(s, {
    scheduleDays: multiBlockInput,
    confirmDraft: true,
  });
  assert.equal(schedDraft.shouldConfirmDraft, false, 'Schedule must wait for student confirmation before saving');
  assert.equal(schedDraft.nextState.studentProvidedDraft?.step, 'student_schedule');
  const schedConfirmed = applyStudentOnboardingAnswerToState(schedDraft.nextState, { confirmDraft: true });
  assert.equal(schedConfirmed.shouldConfirmDraft, true, 'Explicit yes after showing weekly total must confirm schedule');

  const schedHtml = renderCard(schedDraft.nextState);
  assert.ok(schedHtml.includes('data-testid="add-schedule-block-btn"'), 'Schedule UI must allow adding multiple blocks');
  assert.ok(schedHtml.includes('Disponibilidad semanal: 4 horas'), 'Schedule UI must display weekly availability hours');
  assert.ok(!schedHtml.includes('Puedes cambiarlo después.'), 'Unnecessary schedule reminder must be removed');
  assert.ok(!schedHtml.includes('Voyager propone registrar'), 'Schedule UI must NEVER render Voyager proposal banner');

  // Item 9: Simplified English Level step (exact question, exact 4 options in order, NO A1–C2, NO "No estoy seguro", NO descriptions)
  s = commitApprovedStepAnswer(s, 'student_schedule', builtBlocks);
  assert.equal(s.step, 'english_level');
  assert.equal(
    buildQuestionnaireStepPrompt('english_level', s.answers, 'ES'),
    '¿Cómo dominas el inglés? Puedes elegir una opción de la pantalla o decírmelo directamente.'
  );
  assert.deepEqual(
    ENGLISH_LEVEL_OPTIONS.map((o) => o.labelES),
    [
      'Estoy comenzando',
      'Frases y palabras',
      'Conversaciones cotidianas',
      'Converso con facilidad',
    ]
  );
  for (const opt of ENGLISH_LEVEL_OPTIONS) {
    assert.equal(opt.descriptionES, undefined, 'English level options must have NO explanatory descriptions');
    assert.equal(opt.descriptionEN, undefined, 'English level options must have NO explanatory descriptions');
    assert.ok(!/A1|A2|B1|B2|C1|C2/i.test(opt.labelES), 'Must NOT show CEFR A1-C2 labels');
    assert.ok(!opt.labelES.includes('No estoy seguro'), 'Must NOT include No estoy seguro');
  }
  assert.equal(matchOptionFromText('english_level', 'Estoy comenzando')?.id, 'STARTING_OUT');
  assert.equal(matchOptionFromText('english_level', 'Solo frases y palabras')?.id, 'PHRASES_AND_WORDS');
  assert.equal(matchOptionFromText('english_level', 'Conversaciones cotidianas')?.id, 'EVERYDAY_CONVERSATIONS');
  assert.equal(matchOptionFromText('english_level', 'Converso con facilidad')?.id, 'CAN_HOLD_CONVERSATIONS');

  const levelHtml = renderCard(s);
  const levelVisibleText = levelHtml.replace(/<[^>]+>/g, ' ');
  assert.ok(!/\b(A1|A2|B1|B2|C1|C2)\b/.test(levelVisibleText), 'English Level card must NOT display A1–C2');
  assert.ok(!levelVisibleText.includes('No estoy seguro'), 'English Level card must NOT display No estoy seguro');
  assert.ok(
    levelHtml.indexOf('Estoy comenzando') < levelHtml.indexOf('Frases y palabras') &&
      levelHtml.indexOf('Frases y palabras') < levelHtml.indexOf('Conversaciones cotidianas') &&
      levelHtml.indexOf('Conversaciones cotidianas') < levelHtml.indexOf('Converso con facilidad'),
    'English Level card must display the 4 options in exact order'
  );

  // Item 10: Stage 10 Teacher Referral -> Stage 11 Review step CTA "Guardar mis datos"
  s = commitApprovedStepAnswer(s, 'english_level', 'CAN_HOLD_CONVERSATIONS');
  assert.equal(s.step, 'teacher_referral');
  s = commitApprovedStepAnswer(s, 'teacher_referral', {
    referredByTeacher: false,
    referringTeacherName: '',
    referringTeacherId: null,
    referringTeacherRegistered: false,
    referralAuthorizationGranted: false,
  });
  assert.equal(s.step, 'review_approval');
  const reviewHtml = renderCard(s);
  assert.ok(reviewHtml.includes('Guarda mis datos'), 'Review CTA must say "Guarda mis datos"');
  assert.ok(!reviewHtml.includes('Aprobar y guardar en Mis Datos'), 'Old review CTA text must be replaced');
  assert.ok(!reviewHtml.includes('No guardar todavía'), '"No guardar todavía" button must be removed');
  assert.ok(!reviewHtml.includes('questionnaire-reject-save-btn'), 'Reject button element must be removed');

  // Verify Viajero description, "marco" instead of "escojo", and no duplicate "Perfecto" prefix on track prompts
  let teenTrackState = commitApprovedStepAnswer(ageState, 'age', 13);
  teenTrackState = completeMinorParentalAuth(teenTrackState);
  teenTrackState = commitApprovedStepAnswer(teenTrackState, 'country_of_residence', 'México');
  assert.equal(teenTrackState.step, 'track');
  const teenTrackHtml = renderCard(teenTrackState);
  assert.ok(
    teenTrackHtml.includes('Viajes y comunicación cotidiana'),
    'Viajero card must display "Viajes y comunicación cotidiana"'
  );
  assert.ok(
    !teenTrackHtml.includes('cultura') && !teenTrackHtml.includes('EE.UU.'),
    'Viajero card must not include "cultura" or "en EE.UU."'
  );
  const teenTrackPrompt = buildQuestionnaireStepPrompt('track', teenTrackState.answers, 'ES');
  assert.ok(!teenTrackPrompt.startsWith('Perfecto'), 'Track prompt must not prepend duplicate Perfecto');
  assert.ok(teenTrackPrompt.includes('pantalla'), 'Teen track prompt must guide student naturally');
  assert.ok(!teenTrackPrompt.includes('escojo'), 'Teen track prompt must not use "escojo"');

  let adultTrackState = commitApprovedStepAnswer(ageState, 'age', 25);
  adultTrackState = commitApprovedStepAnswer(adultTrackState, 'country_of_residence', 'México');
  const adultTrackPrompt = buildQuestionnaireStepPrompt('track', adultTrackState.answers, 'ES');
  assert.ok(!adultTrackPrompt.startsWith('Perfecto'), 'Adult track prompt must not prepend duplicate Perfecto');
  assert.ok(adultTrackPrompt.includes('pantalla'), 'Adult track prompt must guide student naturally');
  assert.ok(!adultTrackPrompt.includes('escojo'), 'Adult track prompt must not use "escojo"');

  const profGoalPrompt = buildQuestionnaireStepPrompt('prof_goal', adultTrackState.answers, 'ES');
  assert.ok(profGoalPrompt.includes('pantalla'), 'Prof goal prompt must guide student naturally');
  assert.ok(!profGoalPrompt.includes('escojo'), 'Prof goal prompt must not use "escojo"');

  // Verify NO black classes exist on ANY <button> across all rendered steps
  for (const htmlSample of [nameHtml, ageHtml, teenTrackHtml, schedHtml, levelHtml, reviewHtml]) {
    const buttonTags = htmlSample.match(/<button\b[^>]*>/g) || [];
    for (const tag of buttonTags) {
      assert.ok(
        !tag.includes('bg-black') && !tag.includes('border-black') && !tag.includes('text-black'),
        `Found forbidden black class in button: ${tag}`
      );
    }
  }
});

test('14. Latest 11 edits: nivel/no-Universidad for young ages, 2-col interests, simple numeric hours, clean-slate single-row schedule, smiling robot avatar & optional Google Calendar', () => {
  const renderCard = (st: ReturnType<typeof createInitialQuestionnaireState>) =>
    renderToStaticMarkup(
      React.createElement(WelcomeQuestionnaireCard, {
        state: st,
        selectedLang: 'ES',
        isDarkMode: false,
        onConfirmName: () => {},
        onConfirmAge: () => {},
        onConfirmCountry: () => {},
        onSelectOption: () => {},
        onConfirmInterests: () => {},
        onConfirmWeeklyTime: () => {},
        onConfirmSchedule: () => {},
        onConfirmTeacherReferral: () => {},
        onEditStep: () => {},
        onApproveAndSaveAll: () => {},
        onRejectSaveAll: () => {},
      })
    );

  // 1. Age 11: uses "nivel", hides Universidad; Age 18 Student still includes Universidad
  let young = createInitialQuestionnaireState(null, true);
  young = commitApprovedStepAnswer(young, 'name', { firstName: 'Mateo', lastName: 'Solís' });
  young = commitApprovedStepAnswer(young, 'age', 11);
  young = completeMinorParentalAuth(young);
  young = commitApprovedStepAnswer(young, 'country_of_residence', 'México');
  assert.equal(young.step, 'student_school_level');
  assert.deepEqual(
    getOptionsForStep('student_school_level', 11).map((o) => o.id),
    ['ELEMENTARY_SCHOOL', 'HIGH_SCHOOL']
  );
  assert.ok(buildQuestionnaireStepPrompt('student_school_level', young.answers, 'ES').includes('¿En qué nivel estás?'));
  assert.ok(!buildQuestionnaireStepPrompt('student_school_level', young.answers, 'ES').includes('Universidad'));
  assert.deepEqual(
    getOptionsForStep('student_school_level', 18).map((o) => o.id),
    ['ELEMENTARY_SCHOOL', 'HIGH_SCHOOL', 'COLLEGE_UNIVERSITY']
  );

  // 3. Interests rendered as 2-column grid
  young = commitApprovedStepAnswer(young, 'student_school_level', 'ELEMENTARY_SCHOOL');
  young = commitApprovedStepAnswer(young, 'student_goal', 'ACADEMIC_SUCCESS');
  assert.equal(young.step, 'personal_interests');
  const interestsHtml = renderCard(young);
  assert.ok(interestsHtml.includes('data-testid="personal-interests-grid"'));
  assert.ok(interestsHtml.includes('sm:grid-cols-2'), 'Interests must render in a 2-column grid');

  // 4. Weekly hours: no 4 preset cards, simple number input with text inside pill (no OTRA CANTIDAD label, no Ej.)
  young = commitApprovedStepAnswer(young, 'personal_interests', ['Deportes y competencias']);
  assert.equal(young.step, 'student_weekly_time');
  assert.deepEqual(getOptionsForStep('student_weekly_time', 11), []);
  const hoursHtml = renderCard(young);
  assert.ok(hoursHtml.includes('data-testid="student-weekly-time-form"'));
  assert.ok(hoursHtml.includes('type="number"'), 'Weekly time input must be a simple number field');
  assert.ok(hoursHtml.includes('placeholder="Horas por semana"'), 'Weekly time text must be inside the pill');
  assert.ok(!hoursHtml.includes('2 horas / semana'), 'Preset hour cards must be removed');
  assert.ok(!hoursHtml.includes('OTRA CANTIDAD'), 'External OTRA CANTIDAD label must be removed');
  assert.ok(!hoursHtml.includes('Ej.'), 'Placeholder must not include Ej.');

  // 5, 6, 7, 8, 9. Step 8 Schedule starts from clean slate + single-row days, time row, and summary
  young = commitApprovedStepAnswer(young, 'student_weekly_time', 4);
  assert.equal(young.step, 'student_schedule');
  const cleanScheduleHtml = renderCard(young);
  assert.ok(!cleanScheduleHtml.includes('schedule-weekly-total-summary'), 'Fresh schedule step must start clean with no pre-selected days or summary');
  assert.ok(!cleanScheduleHtml.includes('schedule-blocks-list'), 'Fresh schedule step must have no pre-populated blocks');
  assert.ok(cleanScheduleHtml.includes('grid-cols-7'), 'All 7 days must fit in one row');
  assert.ok(cleanScheduleHtml.includes('data-testid="schedule-time-row"') && cleanScheduleHtml.includes('flex-nowrap'), 'DESDE, HASTA, and + must fit in one row');

  // 10 & 11. Verify smiling robot face default avatar and optional Google Calendar label in source
  const roadmapSrc = fs.readFileSync('src/components/RoadmapPanel.tsx', 'utf8');
  assert.ok(roadmapSrc.includes('data-testid="default-robot-face-avatar"'), 'Default avatar must use smiling robot face');
  const calendarSrc = fs.readFileSync('src/components/ActivityCalendar.tsx', 'utf8');
  assert.ok(calendarSrc.includes('Integrar con Google Calendar (opcional)'), 'Google Calendar ES label must be marked optional');
  assert.ok(calendarSrc.includes('Integrate with Google Calendar (optional)'), 'Google Calendar EN label must be marked optional');
});

test('15. Strict Personal Information Policy: zero proposals, empty unanswered fields, student-utterance grounding, and no extra approval panels', () => {
  const renderCard = (st: ReturnType<typeof createInitialQuestionnaireState>) =>
    renderToStaticMarkup(
      React.createElement(WelcomeQuestionnaireCard, {
        state: st,
        selectedLang: 'ES',
        isDarkMode: false,
        onConfirmName: () => {},
        onConfirmAge: () => {},
        onConfirmCountry: () => {},
        onSelectOption: () => {},
        onConfirmInterests: () => {},
        onConfirmWeeklyTime: () => {},
        onConfirmSchedule: () => {},
        onConfirmTeacherReferral: () => {},
        onEditStep: () => {},
        onApproveAndSaveAll: () => {},
        onRejectSaveAll: () => {},
      })
    );

  // 1. After confirming "Juan Valdeaano", Step 2 Age starts strictly EMPTY with zero proposal banners
  let st = createInitialQuestionnaireState(null, true);
  st = commitApprovedStepAnswer(st, 'name', { firstName: 'Juan', lastName: 'Valdeaano' });
  assert.equal(st.step, 'age');
  assert.equal(st.answers.age, null);
  assert.equal(st.studentProvidedDraft, null);

  const emptyAgeHtml = renderCard(st);
  assert.ok(emptyAgeHtml.includes('data-testid="onboarding-age-input"'), 'Age input must be rendered');
  assert.ok(emptyAgeHtml.includes('value=""'), 'Unanswered age input MUST be completely empty');
  assert.ok(!emptyAgeHtml.includes('value="25"'), 'Age input must NEVER default to 25');
  assert.ok(!emptyAgeHtml.includes('Voyager propone registrar'), 'Proposal banner must be completely removed');
  assert.ok(!emptyAgeHtml.includes('Voyager proposes'), 'EN proposal banner must be completely removed');
  assert.ok(!emptyAgeHtml.includes('>Aprobar<'), 'Extra Aprobar button must not exist');
  assert.ok(!emptyAgeHtml.includes('>Cambiar<'), 'Extra Cambiar button must not exist');
  assert.ok(emptyAgeHtml.includes('¿Es esta tu edad?'), 'Updated "¿Es esta tu edad?" button must be rendered');

  // 2. When student actually provides an age (e.g. 14), ONLY the existing age input populates — still zero extra approval panel
  const withStudentAge = applyStudentOnboardingAnswerToState(st, { age: 14 });
  assert.equal(withStudentAge.nextState.studentProvidedDraft?.step, 'age');
  assert.equal(withStudentAge.nextState.studentProvidedDraft?.value, 14);
  const populatedAgeHtml = renderCard(withStudentAge.nextState);
  assert.ok(!populatedAgeHtml.includes('Voyager propone registrar'), 'Even with student-stated draft, NEVER show Voyager propone registrar banner');
  assert.ok(!populatedAgeHtml.includes('>Aprobar<'), 'Even with student-stated draft, NEVER show extra Aprobar panel');
  assert.ok(populatedAgeHtml.includes('¿Es esta tu edad?'), 'Updated "¿Es esta tu edad?" button must be used');

  // 3. Cross-step isolation: while on Step 2 (age), unrelated personal fields (track, weeklyHours) are strictly ignored
  const crossStepAttempt = applyStudentOnboardingAnswerToState(st, {
    track: 'PROFESSIONAL',
    weeklyHours: 5,
    confirmDraft: true,
  });
  assert.equal(crossStepAttempt.nextState, st, 'Answers for unrelated steps must be ignored completely');

  // 4. Utterance grounding parsers strictly distinguish genuine student statements from unclear/silent utterances
  assert.equal(extractExplicitAgeFromUtterance(''), null);
  assert.equal(extractExplicitAgeFromUtterance('Hola Voyager'), null);
  assert.equal(extractExplicitAgeFromUtterance('Juan Valdeaano'), null);
  assert.equal(extractExplicitAgeFromUtterance('Mmm no sé, déjame pensar'), null);
  assert.equal(extractExplicitAgeFromUtterance('Tengo 14 años'), 14);
  assert.equal(extractExplicitAgeFromUtterance('25'), 25);
  assert.equal(extractExplicitAgeFromUtterance('Tengo quince años'), 15);
  assert.equal(extractExplicitAgeFromUtterance('Tengo veinticinco años'), 25);
  assert.equal(extractExplicitAgeFromUtterance('I am thirty two years old'), 32);
  assert.equal(extractExplicitAgeFromUtterance('Tengo cuarenta y dos'), 42);

  assert.equal(extractExplicitWeeklyHoursFromUtterance(''), null);
  assert.equal(extractExplicitWeeklyHoursFromUtterance('Hola, no estoy seguro'), null);
  assert.equal(extractExplicitWeeklyHoursFromUtterance('5 horas a la semana'), 5);
  assert.equal(extractExplicitWeeklyHoursFromUtterance('cuatro horas'), 4);
  assert.equal(extractExplicitWeeklyHoursFromUtterance('between 3 and 5 hours'), 4);
  assert.equal(extractExplicitWeeklyHoursFromUtterance('ten hours per week'), 10);

  // 5. System prompt, live context summary, server.ts, and LiveAgent.tsx enforce the Strict Personal Information Policy
  const compiled = compileSystemPrompt({
    caller: {
      uid: 'strict_policy_student',
      email: 'student@example.com',
      role: 'STUDENT',
      isAdmin: false,
      verifiedAge: null,
      commercialEligible: false,
    },
    requestedDomain: 'EDUCATION_CHAT',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'ES',
  });
  assert.ok(
    compiled.systemInstruction.includes('STRICT PERSONAL INFORMATION POLICY'),
    'Compiled system prompt must include STRICT PERSONAL INFORMATION POLICY'
  );
  assert.ok(
    compiled.systemInstruction.includes('NEVER propose, assume, estimate, infer, or invent personal information'),
    'Compiled system prompt must forbid proposing or inventing personal info'
  );
  const ageCtx = buildQuestionnaireLiveContextSummary(st, 'ES');
  assert.ok(ageCtx.includes('STRICT PERSONAL INFORMATION POLICY'));
  assert.ok(ageCtx.includes('record_student_onboarding_answer'));
  assert.ok(!ageCtx.includes('propose_welcome_questionnaire_answer'));

  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.ok(serverSrc.includes('NO_STUDENT_RESPONSE_YET'), 'server.ts must block onboarding tool calls before the student responds');
  assert.ok(serverSrc.includes('UNGROUNDED_PERSONAL_INFO'), 'server.ts must verify student-stated age against student utterance');
  assert.ok(!serverSrc.includes('propose_welcome_questionnaire_answer'), 'server.ts must have zero propose_welcome_questionnaire_answer references');

  const cardSrc = fs.readFileSync('src/components/WelcomeQuestionnaireCard.tsx', 'utf8');
  assert.ok(!cardSrc.includes('Voyager propone registrar'), 'WelcomeQuestionnaireCard must have zero proposal banners');
  assert.ok(!cardSrc.includes('pendingProposal'), 'WelcomeQuestionnaireCard must have zero pendingProposal references');
});

console.log(`\nALL ${passed} WELCOME QUESTIONNAIRE, MINOR SAFEGUARD, AGE-BASED ONBOARDING & REFRESH TESTS PASSED.`);
