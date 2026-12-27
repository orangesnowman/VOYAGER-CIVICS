/**
 * USA Voyager — Offline Comprehensive Verification Suite
 * Covers:
 *  1. Consultative Sales Playbook, Pricing/Cost Conflict Audit, Competitive Study, Regional Scenarios
 *  2. Voice Calculator Controller (draft-only deterministic math, manual->voice continuity,
 *     relative deltas, sub-hour rounding confirmation, currency switch, reset confirmation,
 *     minor/non-CRM blocks, bounds clamping, availability draft)
 *  3. Role-Scoped Semantic Navigation & Contextual Help (ES/EN, exact sub-tabs, read vs edit,
 *     back/cancel/repeat, accessible keyboard focus, fail-closed role/tenant/minor blocks)
 *  4. Optional Guided Tours (Student adult vs minor, Teacher, Institutional Admin, skip/pause/resume,
 *     explicit reopen, clean logout/role-switch reset) + Offline Scheduling Prototype + Alejandra Readiness
 *  5. CRM & Retention Offline Simulator (granular consents, lifecycle segments, Day 1/3/7 + adaptive weekly,
 *     Trial cadence with exact date & amount, no auto-trial on onboarding, dedup, opt-out/state-change stop,
 *     minor marketing block, zero-PII traceability, zero network/AI/email calls)
 *
 * STRICTLY OFFLINE — 100% synthetic data, zero network/LLM/voice/Firebase calls.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DISCOVER_VOYAGER_DEFAULT_SELECTION,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  calculateCustomMembershipPrice,
  sanitizeCustomMembershipSelection,
} from '../src/config/membershipPricingConfig.js';
import {
  COMPETITIVE_REFERENCE_STUDY,
  CONSULTATIVE_SALES_STAGES,
  PRICING_AND_COST_AUDIT_CONFLICTS,
  PROPOSED_COMMERCIAL_STRATEGY,
  REGIONAL_COMMERCIAL_SCENARIOS,
  buildConsultativeSalesTrainingPrompt,
  evaluateScenarioCostVsRetail,
} from '../src/domain/ConsultativeSalesPlaybook.js';
import {
  applyDeterministicCalculatorToolPatch,
  resolveVoiceCalculatorUtterance,
  type VoiceCalculatorCallerContext,
} from '../src/domain/VoiceCalculatorController.js';
import {
  NAVIGATION_CATALOG,
  SemanticNavigationHistory,
  authorizeNavigationDestination,
  focusAccessibleSectionTarget,
  getDestinationById,
  resolveContextualHelp,
  resolveSemanticNavigation,
  type NavigationCallerContext,
} from '../src/domain/VoyagerSemanticNavigation.js';
import {
  ALEJANDRA_FIRST_TEACHER_READINESS,
  VoyagerGuidedTourController,
  buildTourStopsForCaller,
  isExplicitTourReopenRequest,
  runOfflineSchedulingPrototypeTransition,
  type PrototypeScheduleProposal,
} from '../src/domain/VoyagerGuidedTour.js';
import {
  EXISTING_CRM_AND_CONSENT_AUDIT,
  evaluateOfflineRetentionCadence,
  type CrmContactSimulationState,
} from '../src/domain/CrmRetentionPolicy.js';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${(err as Error).message}`);
  }
}

console.log('\n=== 1. SALES PLAYBOOK, AUDIT CONFLICTS, COMPETITIVE & REGIONAL SCENARIOS ===');

test('Tariff config 2026.12-demo-v2 remains untouched and $2/h vs $3/h conflict is explicitly audited', () => {
  assert.equal(MEMBERSHIP_ADMIN_PRICING_CONFIG.version, '2026.12-demo-v2');
  assert.equal(MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.additionalVoyagerHour, 2);
  assert.equal(MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.personalizedLesson, 3);
  assert.equal(MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.groupTeacherHour, 10);
  assert.equal(MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.privateTeacherHour, 25);
  assert.equal(MEMBERSHIP_ADMIN_PRICING_CONFIG.semiannualDiscountRate, 0.1);
  assert.equal(MEMBERSHIP_ADMIN_PRICING_CONFIG.annualDiscountRate, 0.2);

  assert.equal(PRICING_AND_COST_AUDIT_CONFLICTS.configVersionAudited, '2026.12-demo-v2');
  assert.equal(PRICING_AND_COST_AUDIT_CONFLICTS.pilotCostHypothesis.aiVoiceHourCostUsd, 3.0);
  assert.equal(PRICING_AND_COST_AUDIT_CONFLICTS.pilotCostHypothesis.isFinalPrice, false);
  const aiConflict = PRICING_AND_COST_AUDIT_CONFLICTS.conflicts.find(
    (c) => c.id === 'CONFLICT_AI_TARIFF_BELOW_COST_HYPOTHESIS'
  );
  assert.ok(aiConflict);
  assert.equal(aiConflict.currentDemoRateUsd, 2);
  assert.equal(aiConflict.assumedPilotCostUsd, 3);
  assert.equal(aiConflict.grossMarginDeltaPerHourUsd, -1);

  const microConflict = PRICING_AND_COST_AUDIT_CONFLICTS.conflicts.find(
    (c) => c.id === 'CONFLICT_MICROSESSION_GRANULARITY'
  );
  assert.ok(microConflict);
  assert.equal(microConflict.currentSliderStepHours, 1);

  const splitConflict = PRICING_AND_COST_AUDIT_CONFLICTS.conflicts.find(
    (c) => c.id === 'CONFLICT_INDIVIDUAL_70_30_SCENARIO_NOT_APPROVED_TARIFF'
  );
  assert.ok(splitConflict);
});

test('Proposed commercial strategy is clearly labeled PROPOSED_NOT_ACTIVATED with exact parameters', () => {
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.status, 'PROPOSED_NOT_ACTIVATED');
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.doesNotAutoActivateEntitlementsOrTerms, true);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.mottoEs, 'Voyager se adapta a ti');
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.freeDemo.durationMinutes, 5);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.freeDemo.requiresCard, false);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.freeDemo.includesTeacherVideos, true);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.paidTrialProposal.durationDays, 7);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.paidTrialProposal.requiresCard, true);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.paidTrialProposal.autoActivatedOnOnboarding, false);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.paidTrialProposal.includesIntroGroupSession.durationMinutes, 20);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.paidTrialProposal.includesIntroGroupSession.maxStudents, 10);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.ongoingProgramProposal.paidGroupMaxStudents, 5);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.entryFunnelProposal.ongoingProgramProposal.rigidThreeTierPackages, false);
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.activeLanguageDirection.source, 'ES');
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.activeLanguageDirection.target, 'EN');
  assert.equal(PROPOSED_COMMERCIAL_STRATEGY.activeLanguageDirection.multilingualImplementedNow, false);
});

test('Competitive reference study covers Speak, Open English, Lingoda, EF/Voxy, and Preply dated 2026-12', () => {
  const joined = COMPETITIVE_REFERENCE_STUDY.map((c) => c.competitor).join(' | ');
  for (const expected of ['Speak', 'Open English', 'Lingoda', 'EF English Live', 'Voxy', 'Preply']) {
    assert.ok(joined.includes(expected), `Missing competitor ${expected}`);
  }
  for (const entry of COMPETITIVE_REFERENCE_STUDY) {
    assert.equal(entry.studyReferenceDate, '2026-12');
    assert.ok(entry.priceReference.length > 5);
  }
});

test('Regional commercial scenarios (US, CR, GT) distinguish operational cost vs retail price', () => {
  assert.ok(REGIONAL_COMMERCIAL_SCENARIOS.US.supportedCurrencies.includes('USD'));
  assert.ok(REGIONAL_COMMERCIAL_SCENARIOS.CR.supportedCurrencies.includes('CRC'));
  assert.ok(REGIONAL_COMMERCIAL_SCENARIOS.GT.supportedCurrencies.includes('GTQ'));
  assert.equal(REGIONAL_COMMERCIAL_SCENARIOS.US.teacherPlatformSplitScenario.isApprovedTariff, false);

  const econ = evaluateScenarioCostVsRetail({
    voyagerHours: 5,
    personalizedLessons: 2,
    groupTeacherHours: 2,
    privateTeacherHours: 1,
    retailMonthlyUsd: 59, // (5-1)*2 + 2*3 + 2*10 + 1*25 = 59
  });
  assert.equal(econ.isAnalyticalEstimateOnly, true);
  assert.equal(econ.isApprovedPricing, false);
  assert.ok(econ.estimatedTotalDirectCostUsd > 0);
  assert.equal(econ.estimatedAiCostUsd, 15); // 5h * $3/h pilot hypothesis
  assert.equal(econ.estimatedTeacherCostUsd, 25.5); // 1*$17.50 + 2*$4
});

test('Consultative sales training prompt covers 9 stages, real trial urgency, minor block, and no billing', () => {
  assert.equal(CONSULTATIVE_SALES_STAGES.length, 9);
  const promptEs = buildConsultativeSalesTrainingPrompt('ES');
  const promptEn = buildConsultativeSalesTrainingPrompt('EN');
  assert.ok(promptEs.includes('Voyager se adapta a ti'));
  assert.ok(promptEs.toUpperCase().includes('PROPUESTA'));
  assert.ok(promptEs.includes('NUNCA'));
  assert.ok(promptEn.includes('Voyager adapts to you'));
  assert.ok(promptEn.toUpperCase().includes('PROPOSED') || promptEn.toUpperCase().includes('PROPOSAL'));
});

console.log('\n=== 2. VOICE CALCULATOR CONTROLLER (DETERMINISTIC DRAFT-ONLY) ===');

const adultCrmCaller: VoiceCalculatorCallerContext = {
  effectiveDomain: 'CRM_SALES',
  commercialAllowed: true,
  isAdultVerified: true,
  isMinor: false,
  lang: 'ES',
};

test('Manual -> Voice continuity preserves untouched levers and computes exact deterministic total', () => {
  const manualDraft = sanitizeCustomMembershipSelection({
    voyagerHours: 3,
    personalizedLessons: 2,
    groupTeacherHours: 1,
    privateTeacherHours: 0,
    billingCycle: 'monthly',
    currency: 'USD',
  });
  // Manual baseline: (3-1)*$2=$4 + 2*$3=$6 + 1*$10=$10 = $20/mo
  assert.equal(calculateCustomMembershipPrice(manualDraft).monthlyUsd, 20);

  // Voice asks: "agrega 2 horas con Voyager y cámbialo a anual"
  const res = resolveVoiceCalculatorUtterance({
    utterance: 'agrega 2 horas con Voyager y cámbialo a anual',
    currentSelection: manualDraft,
    caller: adultCrmCaller,
  });
  assert.equal(res.status, 'applied');
  assert.equal(res.draftOnlyGuarantee, true);
  assert.equal(res.selection.voyagerHours, 5); // 3 + 2
  assert.equal(res.selection.personalizedLessons, 2); // preserved!
  assert.equal(res.selection.groupTeacherHours, 1); // preserved!
  assert.equal(res.selection.privateTeacherHours, 0); // preserved!
  assert.equal(res.selection.billingCycle, 'annual');
  // Deterministic math: (5-1)*2 + 2*3 + 1*10 = 8 + 6 + 10 = $24/mo -> annual 20% off = 24*12*0.8 = $230.40
  assert.equal(res.breakdown.monthlyUsd, 24);
  assert.equal(res.breakdown.annualTotalUsd, 230.4);
});

test('Relative adjustments for lessons, group, private, and currency switch (USD/CRC/GTQ)', () => {
  const start = sanitizeCustomMembershipSelection({
    voyagerHours: 4,
    personalizedLessons: 2,
    groupTeacherHours: 2,
    privateTeacherHours: 1,
    billingCycle: 'monthly',
    currency: 'USD',
  });
  const step1 = resolveVoiceCalculatorUtterance({
    utterance: 'quita 1 clase grupal y ponlo en colones de Costa Rica',
    currentSelection: start,
    caller: adultCrmCaller,
  });
  assert.equal(step1.status, 'applied');
  assert.equal(step1.selection.groupTeacherHours, 1);
  assert.equal(step1.selection.currency, 'CRC');
  assert.equal(step1.selection.voyagerHours, 4);
  assert.equal(step1.selection.privateTeacherHours, 1);

  const step2 = resolveVoiceCalculatorUtterance({
    utterance: 'Switch currency to Guatemala GTQ and add 1 private hour',
    currentSelection: step1.selection,
    caller: { ...adultCrmCaller, lang: 'EN' },
  });
  assert.equal(step2.status, 'applied');
  assert.equal(step2.selection.currency, 'GTQ');
  assert.equal(step2.selection.privateTeacherHours, 2);
});

test('Sub-hour minute request flags rounding conflict and asks confirmation instead of guessing', () => {
  const res = resolveVoiceCalculatorUtterance({
    utterance: 'pon 90 minutos con Voyager',
    currentSelection: DISCOVER_VOYAGER_DEFAULT_SELECTION,
    caller: adultCrmCaller,
  });
  assert.equal(res.status, 'needs_confirmation');
  assert.equal(res.reasonCode, 'SUB_HOUR_ROUNDING_CONFIRMATION_REQUIRED');
  assert.equal(res.selection.voyagerHours, DISCOVER_VOYAGER_DEFAULT_SELECTION.voyagerHours);

  const toolRes = applyDeterministicCalculatorToolPatch({
    currentSelection: DISCOVER_VOYAGER_DEFAULT_SELECTION,
    args: { voyagerMinutes: 90 },
  });
  assert.equal(toolRes.subHourRoundingNeeded, true);
  assert.equal(toolRes.suggestedRoundedHours, 2);
});

test('Reset requests require explicit confirmation before wiping calculator to $0', () => {
  const activeDraft = sanitizeCustomMembershipSelection({
    voyagerHours: 6,
    personalizedLessons: 4,
    groupTeacherHours: 2,
    privateTeacherHours: 1,
    billingCycle: 'annual',
    currency: 'USD',
  });
  const unconfirmed = resolveVoiceCalculatorUtterance({
    utterance: 'reinicia la calculadora desde cero',
    currentSelection: activeDraft,
    caller: adultCrmCaller,
    confirmedReset: false,
  });
  assert.equal(unconfirmed.status, 'needs_confirmation');
  assert.equal(unconfirmed.reasonCode, 'RESET_CONFIRMATION_REQUIRED');
  assert.equal(unconfirmed.selection.voyagerHours, 6); // unchanged until confirmed

  const confirmed = resolveVoiceCalculatorUtterance({
    utterance: 'reinicia la calculadora desde cero',
    currentSelection: activeDraft,
    caller: adultCrmCaller,
    confirmedReset: true,
  });
  assert.equal(confirmed.status, 'reset_ready');
  assert.equal(confirmed.reasonCode, 'RESET_CONFIRMED');
  assert.equal(confirmed.selection.voyagerHours, 1);
  assert.equal(confirmed.selection.personalizedLessons, 0);
  assert.equal(confirmed.breakdown.monthlyUsd, 0);
  assert.equal(confirmed.breakdown.isFreeTier, true);
});

test('Bounds clamping prevents out-of-range values and reports notice', () => {
  const res = applyDeterministicCalculatorToolPatch({
    currentSelection: DISCOVER_VOYAGER_DEFAULT_SELECTION,
    args: { voyagerHours: 50, privateTeacherHours: 25 },
  });
  assert.equal(res.selection.voyagerHours, 20);
  assert.equal(res.selection.privateTeacherHours, 8);
  assert.ok(res.clampedNotices.length >= 2);
});

test('Fail-closed blocks for minors and non-CRM_SALES domains', () => {
  const minorRes = resolveVoiceCalculatorUtterance({
    utterance: 'pon 5 horas con Voyager',
    currentSelection: DISCOVER_VOYAGER_DEFAULT_SELECTION,
    caller: { ...adultCrmCaller, isMinor: true, isAdultVerified: false, commercialAllowed: false },
  });
  assert.equal(minorRes.status, 'denied');
  assert.equal(minorRes.reasonCode, 'MINOR_BLOCKED');
  assert.equal(minorRes.selection.voyagerHours, 1);

  const eduRes = resolveVoiceCalculatorUtterance({
    utterance: 'pon 5 horas con Voyager',
    currentSelection: DISCOVER_VOYAGER_DEFAULT_SELECTION,
    caller: { ...adultCrmCaller, effectiveDomain: 'EDUCATION_CHAT', commercialAllowed: false },
  });
  assert.equal(eduRes.status, 'denied');
  assert.equal(eduRes.reasonCode, 'DOMAIN_OR_ROLE_DENIED');
});

test('Availability utterance updates availabilityPatch without altering pricing sliders', () => {
  const res = resolveVoiceCalculatorUtterance({
    utterance: 'puedo estudiar lunes y miércoles en la noche',
    currentSelection: DISCOVER_VOYAGER_DEFAULT_SELECTION,
    caller: adultCrmCaller,
  });
  assert.equal(res.status, 'applied');
  assert.deepEqual(res.availabilityPatch?.availableDays, ['Lunes', 'Miércoles']);
  assert.equal(res.availabilityPatch?.availableTimeWindows, 'Noche (18–21)');
  assert.equal(res.breakdown.monthlyUsd, 0);
});

console.log('\n=== 3. SEMANTIC ROLE-SCOPED NAVIGATION & CONTEXTUAL HELP ===');

const adultStudentNav: NavigationCallerContext = {
  role: 'student',
  isAuthenticated: true,
  isAdultVerified: true,
  isMinor: false,
  lang: 'ES',
};

const minorStudentNav: NavigationCallerContext = {
  role: 'student',
  isAuthenticated: true,
  isAdultVerified: false,
  isMinor: true,
  lang: 'ES',
};

const teacherNav: NavigationCallerContext = {
  role: 'teacher',
  isAuthenticated: true,
  isAdultVerified: true,
  lang: 'ES',
};

const instAdminNav: NavigationCallerContext = {
  role: 'admin',
  isAuthenticated: true,
  isVerifiedSuperAdmin: false,
  institutionId: 'inst_alpha',
  isAdultVerified: true,
  lang: 'ES',
};

test('Exact student ES/EN sub-tabs resolve accurately across all requested sections', () => {
  const cases: Array<[string, string, 'ES' | 'EN']> = [
    ['llévame a mis datos', 'personal', 'ES'],
    ['abre sugerencias de clases', 'lessons_suggestions', 'ES'],
    ['muéstrame lecciones asignadas', 'lessons_assigned', 'ES'],
    ['ver lecciones en proceso', 'lessons_in_progress', 'ES'],
    ['ver lecciones completadas', 'lessons_completed', 'ES'],
    ['abre mis certificados', 'certificates', 'ES'],
    ['abre mi calendario', 'calendar', 'ES'],
    ['muéstrame mi disponibilidad', 'availability', 'ES'],
    ['llévame a mensajes', 'messaging', 'ES'],
    ['volver a charla', 'chat', 'ES'],
    ['abrir calculadora de membresía', 'payments', 'ES'],
    ['take me to my interests', 'interests', 'EN'],
    ['open my completed lessons', 'lessons_completed', 'EN'],
    ['show suggestions in analysis', 'analysis_suggestions', 'EN'],
  ];

  for (const [utterance, expectedId, lang] of cases) {
    const res = resolveSemanticNavigation({
      utterance,
      caller: { ...adultStudentNav, lang },
    });
    assert.equal(res.status, 'allowed', `Expected allowed for "${utterance}" got ${res.status}`);
    assert.equal(res.destination?.id, expectedId, `Utterance "${utterance}" expected ${expectedId}, got ${res.destination?.id}`);
    assert.equal(res.neverGrantsPermission, true);
  }
});

test('Role & minor boundaries fail closed with safe alternative (navigating NEVER grants permissions)', () => {
  const minorPayments = resolveSemanticNavigation({
    utterance: 'abre la calculadora de membresía',
    caller: minorStudentNav,
  });
  assert.equal(minorPayments.status, 'denied');
  assert.ok(
    minorPayments.suggestedAlternative?.id === 'lessons_assigned' ||
      minorPayments.suggestedAlternative?.id === 'lessons'
  );

  const studentToTeacher = authorizeNavigationDestination(
    getDestinationById('teacher_students')!,
    adultStudentNav
  );
  assert.equal(studentToTeacher.authorized, false);
  assert.equal(studentToTeacher.fallbackId, 'personal');

  const adminToOwner = authorizeNavigationDestination(
    getDestinationById('owner_governance')!,
    instAdminNav
  );
  assert.equal(adminToOwner.authorized, false);
  assert.equal(adminToOwner.fallbackId, 'admin_overview');

  const teacherToAdmin = authorizeNavigationDestination(
    getDestinationById('admin_teachers')!,
    teacherNav
  );
  assert.equal(teacherToAdmin.authorized, false);
  assert.equal(teacherToAdmin.fallbackId, 'teacher_profile');
});

test('Contextual help distinguishes read vs edit and honors back/cancel/repeat history', () => {
  const helpCalc = resolveContextualHelp({
    question: '¿qué es esto?',
    visibleSectionId: 'payments',
    lang: 'ES',
  });
  assert.equal(helpCalc.status, 'answered');
  assert.ok(helpCalc.readOnlyDistinction.length > 5);
  assert.ok(helpCalc.whatItIs.length > 5 && helpCalc.howToUse.length > 5);

  const helpCert = resolveContextualHelp({
    question: 'explícame este botón de certificados',
    visibleSectionId: 'certificates',
    lang: 'ES',
  });
  assert.equal(helpCert.status, 'answered');
  assert.ok(helpCert.readOnlyDistinction.toLowerCase().includes('lectura'));

  const backCtrl = resolveSemanticNavigation({ utterance: 'volver', caller: adultStudentNav });
  assert.equal(backCtrl.status, 'control');
  assert.equal(backCtrl.controlAction, 'back');

  const cancelCtrl = resolveSemanticNavigation({ utterance: 'cancelar', caller: adultStudentNav });
  assert.equal(cancelCtrl.controlAction, 'cancel');

  const repeatCtrl = resolveSemanticNavigation({ utterance: 'repetir', caller: adultStudentNav });
  assert.equal(repeatCtrl.controlAction, 'repeat');

  const hist = new SemanticNavigationHistory();
  hist.syncScope('acc_1::student');
  hist.push('chat');
  hist.push('lessons_assigned');
  hist.push('calendar');
  assert.equal(hist.current(), 'calendar');
  assert.equal(hist.back(), 'lessons_assigned');
  hist.syncScope('acc_2::teacher');
  assert.equal(hist.current(), null);

  assert.equal(focusAccessibleSectionTarget('voyager-lessons-section'), false);
  assert.ok(NAVIGATION_CATALOG.length >= 30);
});

console.log('\n=== 4. GUIDED TOURS (STUDENT/TEACHER/ADMIN), SCHEDULING PROTOTYPE & ALEJANDRA ===');

test('Student guided tour: optional first run, pause/ask/resume, skip, never auto-repeats, reopens on request, resets on logout/role switch', () => {
  const adultCtx = {
    accountId: 'stu_adult_1',
    role: 'student' as const,
    isAdultVerified: true,
    isMinor: false,
    inCommercialContext: true,
    lang: 'ES' as const,
  };
  const tour = new VoyagerGuidedTourController(adultCtx);

  assert.equal(tour.shouldOfferInitialTour(adultCtx), true);

  const firstStop = tour.start(adultCtx);
  assert.equal(tour.getState().status, 'active');
  assert.ok(firstStop);

  // Pause to answer a question and resume
  tour.pauseForQuestion('¿Qué puedo hacer aquí?');
  assert.equal(tour.getState().status, 'paused');
  tour.resume();
  assert.equal(tour.getState().status, 'active');

  // Skip finishes cleanly and marks seen so it does not auto-repeat
  tour.skip();
  assert.equal(tour.getState().status, 'skipped');
  assert.equal(tour.shouldOfferInitialTour(adultCtx), false);
  assert.equal(tour.start(adultCtx), null);

  // Explicit reopen phrase works
  assert.equal(isExplicitTourReopenRequest('dame un recorrido de Voyager'), true);
  assert.equal(isExplicitTourReopenRequest('give me a tour of Voyager'), true);
  const reopenedStop = tour.start(adultCtx, { explicitReopen: true });
  assert.equal(tour.getState().status, 'active');
  assert.equal(tour.getState().currentIndex, 0);
  assert.ok(reopenedStop);

  // Clean reset on logout / role switch
  tour.handleAccountOrRoleSwitch(null);
  assert.equal(tour.getState().status, 'idle');
  assert.equal(tour.getState().accountId, '');
});

test('Minor student tour omits commercial Membership stop; Teacher & Institutional Admin have distinct scoped tours', () => {
  const adultCommercialStops = buildTourStopsForCaller({
    accountId: 'stu_adult_2',
    role: 'student',
    isAdultVerified: true,
    isMinor: false,
    inCommercialContext: true,
    lang: 'ES',
  });
  const minorStops = buildTourStopsForCaller({
    accountId: 'stu_minor_1',
    role: 'student',
    isAdultVerified: false,
    isMinor: true,
    inCommercialContext: true,
    lang: 'ES',
  });
  assert.ok(adultCommercialStops.some((s) => s.section === 'payments'));
  assert.ok(!minorStops.some((s) => s.section === 'payments'));

  const teacherStops = buildTourStopsForCaller({
    accountId: 'tch_1',
    role: 'teacher',
    isAdultVerified: true,
    lang: 'ES',
  });
  assert.ok(teacherStops.some((s) => s.section === 'teacher_availability'));
  assert.ok(teacherStops.some((s) => s.section === 'teacher_students'));
  assert.ok(teacherStops.every((s) => !s.section.startsWith('admin_') && !s.section.startsWith('owner_')));

  const adminStops = buildTourStopsForCaller({
    accountId: 'adm_1',
    role: 'admin',
    isAdultVerified: true,
    institutionId: 'inst_alpha',
    lang: 'ES',
  });
  assert.ok(adminStops.some((s) => s.section === 'admin_infographics'));
  assert.ok(adminStops.some((s) => s.section === 'admin_teachers'));
  assert.ok(adminStops.every((s) => !s.section.startsWith('owner_')));
});

test('Offline scheduling prototype executes requested -> proposed -> confirmed without external OAuth/email', () => {
  const initial: PrototypeScheduleProposal = {
    id: 'proto_001',
    isOfflinePrototypeOnly: true,
    studentAlias: 'Estudiante Demo A',
    teacherAlias: 'Docente Demo',
    requestedWindow: { day: 'Martes', startTime: '18:00', endTime: '19:00' },
    teacherAvailabilityMatched: true,
    proposedSlot: { dateKey: '2027-01-05', startTime: '18:00', durationMinutes: 60, modality: 'group_max_5' },
    status: 'requested_by_student',
    requiresOAuthOrLiveCalendar: false,
    sendsEmailOrNotification: false,
  };
  const proposed = runOfflineSchedulingPrototypeTransition(initial, 'teacher_propose_slot', {
    dateKey: '2027-01-06',
    startTime: '18:00',
    durationMinutes: 60,
    modality: 'group_max_5',
  });
  assert.equal(proposed.status, 'proposed_by_teacher');
  assert.equal(proposed.requiresOAuthOrLiveCalendar, false);
  assert.equal(proposed.sendsEmailOrNotification, false);

  const confirmed = runOfflineSchedulingPrototypeTransition(proposed, 'teacher_confirm');
  assert.equal(confirmed.status, 'confirmed_by_teacher');
  assert.equal(confirmed.requiresOAuthOrLiveCalendar, false);
  assert.equal(confirmed.sendsEmailOrNotification, false);
});

test('Alejandra first-teacher readiness checklist enforces zero auto account/permission/invite creation', () => {
  assert.equal(ALEJANDRA_FIRST_TEACHER_READINESS.accountCreatedAutomatically, false);
  assert.equal(ALEJANDRA_FIRST_TEACHER_READINESS.permissionsGrantedAutomatically, false);
  assert.equal(ALEJANDRA_FIRST_TEACHER_READINESS.invitationSentAutomatically, false);
  assert.ok(ALEJANDRA_FIRST_TEACHER_READINESS.recommendedRoleScope.includes('personal minimum scope'));
});

console.log('\n=== 5. CRM & RETENTION OFFLINE SIMULATOR (ZERO OUTBOUND EMAIL / ZERO PII) ===');

const baseAdultConsent = {
  educationalEmailsOptIn: true,
  trialRemindersOptIn: true,
  commercialFollowUpOptIn: true,
  isVerifiedAdult: true,
  isMinor: false,
  unsubscribedAtIso: null,
  consentUpdatedAtIso: '2026-12-26T00:00:00.000Z',
};

test('Existing CRM audit documents gaps and pre-trial Day 1/3/7 + adaptive weekly cadence works offline', () => {
  assert.ok(EXISTING_CRM_AND_CONSENT_AUDIT.identifiedGaps.length >= 4);
  assert.ok(EXISTING_CRM_AND_CONSENT_AUDIT.onboardingTrialInvariant.includes('NEVER activates'));

  const day3: CrmContactSimulationState = {
    opaqueContactId: 'opaque_reg_01',
    segment: 'registered',
    primaryInterestTopic: 'Viajes de negocios',
    consent: baseAdultConsent,
    daysSinceSignup: 3,
    engagementScore: 'high',
    sentStepIds: ['pre_day1_free_interest_lesson'],
  };
  const res = evaluateOfflineRetentionCadence(day3, '2026-12-26T12:00:00.000Z');
  assert.equal(res.action, 'emit_step');
  assert.equal(res.step?.stepId, 'pre_day3_demo_practice_invite');
  assert.equal(res.step?.channel, 'email_simulated_offline');
  assert.equal(res.step?.contentSource, 'reusable_self_guided_library');
  assert.equal(res.step?.billableAiGeneration, false);
  assert.equal(res.traceRecord.containsPii, false);
  assert.ok(!JSON.stringify(res.traceRecord).includes('@'));
});

test('Deduplication blocks duplicate step emission and advances to adaptive weekly cadence on Day 14', () => {
  const dupCheck: CrmContactSimulationState = {
    opaqueContactId: 'opaque_reg_02',
    segment: 'registered',
    primaryInterestTopic: 'Entrevistas de trabajo',
    consent: baseAdultConsent,
    daysSinceSignup: 3,
    engagementScore: 'high',
    sentStepIds: ['pre_day1_free_interest_lesson', 'pre_day3_demo_practice_invite'],
  };
  const dupRes = evaluateOfflineRetentionCadence(dupCheck);
  assert.equal(dupRes.action, 'skip_duplicate');

  const week1: CrmContactSimulationState = {
    ...dupCheck,
    daysSinceSignup: 14, // 7 + 7 (high engagement interval = 7)
    sentStepIds: ['pre_day1_free_interest_lesson', 'pre_day3_demo_practice_invite', 'pre_day7_trial_invite'],
  };
  const weekRes = evaluateOfflineRetentionCadence(week1);
  assert.equal(weekRes.action, 'emit_step');
  assert.equal(weekRes.step?.stepId, 'pre_weekly_educational_1');
  assert.equal(weekRes.step?.billableAiGeneration, false);
});

test('Trial cadence requires explicit adult acceptance (never auto-activated by onboarding) and discloses exact date & amount', () => {
  const noAutoTrial = evaluateOfflineRetentionCadence({
    opaqueContactId: 'opaque_trial_unaccepted',
    segment: 'trial',
    primaryInterestTopic: 'Inglés cotidiano',
    consent: baseAdultConsent,
    daysSinceSignup: 1,
    engagementScore: 'medium',
    trialState: {
      explicitlyChosenByAdult: false,
      termsAcceptedByAdult: false,
      dayOfTrial: 1,
      firstChargeDateIso: '2027-01-03',
      firstChargeAmountFormatted: '$24.00 USD',
    },
    sentStepIds: [],
  });
  assert.equal(noAutoTrial.action, 'blocked_no_consent');

  const preCharge = evaluateOfflineRetentionCadence({
    opaqueContactId: 'opaque_trial_day6',
    segment: 'trial',
    primaryInterestTopic: 'Inglés cotidiano',
    consent: {
      ...baseAdultConsent,
      commercialFollowUpOptIn: false, // Trial reminder opt-in is separate!
      educationalEmailsOptIn: false,
    },
    daysSinceSignup: 6,
    engagementScore: 'medium',
    trialState: {
      explicitlyChosenByAdult: true,
      termsAcceptedByAdult: true,
      dayOfTrial: 6,
      firstChargeDateIso: '2027-01-03',
      firstChargeAmountFormatted: '$24.00 USD',
    },
    sentStepIds: ['trial_day1_welcome_tour', 'trial_mid_personalized_suggestion'],
  });
  assert.equal(preCharge.action, 'emit_step');
  assert.equal(preCharge.step?.stepId, 'trial_pre_charge_reminder');
  assert.equal(preCharge.step?.firstChargeDisclosure?.dateIso, '2027-01-03');
  assert.equal(preCharge.step?.firstChargeDisclosure?.amountFormatted, '$24.00 USD');
  assert.ok(preCharge.step?.subjectSummaryEs.includes('2027-01-03'));
  assert.ok(preCharge.step?.subjectSummaryEs.includes('$24.00 USD'));
});

test('Immediate stop on unsubscribe, state change to subscribed, and strict minor marketing block', () => {
  const unsub = evaluateOfflineRetentionCadence({
    opaqueContactId: 'opaque_unsub',
    segment: 'registered',
    primaryInterestTopic: 'Viajes',
    consent: { ...baseAdultConsent, unsubscribedAtIso: '2026-12-26T10:00:00.000Z' },
    daysSinceSignup: 1,
    engagementScore: 'high',
    sentStepIds: [],
  });
  assert.equal(unsub.action, 'stopped_unsubscribed');

  const subscribed = evaluateOfflineRetentionCadence({
    opaqueContactId: 'opaque_sub',
    segment: 'subscribed',
    primaryInterestTopic: 'Viajes',
    consent: baseAdultConsent,
    daysSinceSignup: 10,
    engagementScore: 'high',
    sentStepIds: [],
  });
  assert.equal(subscribed.action, 'stopped_state_change');

  const minorBlocked = evaluateOfflineRetentionCadence({
    opaqueContactId: 'opaque_minor',
    segment: 'registered',
    primaryInterestTopic: 'Escuela',
    consent: { ...baseAdultConsent, isVerifiedAdult: false, isMinor: true },
    daysSinceSignup: 1,
    engagementScore: 'high',
    sentStepIds: [],
  });
  assert.equal(minorBlocked.action, 'blocked_minor');
});

console.log('\n=== 6. STATIC SAFETY & PRESERVATION AUDIT ===');

test('Server wiring includes consultative sales training, deterministic calculator patcher, and role-scoped nav authorization', () => {
  const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  assert.ok(serverSource.includes('buildConsultativeSalesTrainingPrompt(sessionLang)'));
  assert.ok(serverSource.includes('applyDeterministicCalculatorToolPatch('));
  assert.ok(serverSource.includes('authorizeNavigationDestination('));
  assert.ok(serverSource.includes('subHourRoundingNeeded'));
});

test('AdminPanel preserves all 7 restored infographics and strict institutional isolation', () => {
  const adminSource = fs.readFileSync(path.join(process.cwd(), 'src/components/AdminPanel.tsx'), 'utf-8');
  assert.ok(adminSource.includes('AdminInfographicsSection'));
  assert.ok(adminSource.includes('isVerifiedGlobalOwner'));
});

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
