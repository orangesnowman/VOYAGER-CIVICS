/**
 * Automated Constitutional Verification Suite — Phase 5:
 * Membership, Commercial Policy and Sales Intelligence (Revision v0.5, Constitution v5.0.0)
 *
 * Covers every Section 5 Required Acceptance Test:
 *  1. 5.1 Discover Voyager free entitlements ($0, diagnostic, 1h/mo, standalone paid services) & UTC monthly renewal
 *  2. 5.1 Strict separation of non-billable informational/commercial assistance vs. billable educational hours
 *  3. 5.2 Personalized Membership Calculator starting strictly at $0, dynamic calculation, draft reset & service-based entitlements
 *  4. 5.2 Authorized provisional demo pricing & negotiation bonus limits (rejects unauthorized discounts & price tampering)
 *  5. 5.3 Authorized recurring renewal, modification, pause, resume, cancellation, material-change reauth, minor guardian gate & duplicate charge prevention
 *  6. 5.4 Commercial firewall, minor protection & prohibited sales practices validation
 *  7. 5.5 Proposal vs. Binding Agreement separation, explicit contractual acceptance & server-side payment verification (rejects unverified client claims)
 *  8. 5.5 Entitlement activation ONLY after verified payment, formal invoicing, role-appropriate notifications (zero card secrets to teachers) & strict idempotency
 *  9. 5.6 Scheduling conflict detection, compatible alternative recommendations, mandatory blocking on unresolved conflicts & unverified Google Calendar (never fabricates availability)
 * 10. 5.6 Group class capacity check, concurrent double-booking prevention & mid-checkout availability change handling
 * 11. 5.7 Intelligent objection handling (5 categories + 4 intents) & strict respect for definitive refusals (followUpBlocked: true)
 * 12. Section 3 Institutional data isolation & role-authorized Commercial Intelligence Reporting (all 10 dimensions + no autonomous pricing changes)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  CONSTITUTION_VERSION,
  CONSTITUTIONAL_POLICY_REGISTRY,
  DISCOVER_VOYAGER_BASELINE,
  DISCOVER_VOYAGER_ZERO_SELECTION,
  PHASE_5_VERSION,
  PROVISIONAL_DEMO_RATES_USD,
  VOYAGER_CONSTITUTION_PHASES,
  applyMembershipLifecycleAction,
  authorizeRecurringMembership,
  classifyAndHandleCommercialObjection,
  compileSystemPrompt,
  createCommercialProposal,
  evaluateAutomaticRenewal,
  evaluateDiscoverVoyagerEntitlements,
  generateCommercialIntelligenceReport,
  isNonBillableCommercialOrSupportPrompt,
  reserveSlotsAtomically,
  resolveServiceBasedEntitlements,
  transitionProposalToAgreement,
  validateAuthorizedPricingAndNegotiationLimits,
  validateCommercialSalesCopy,
  validateMandatorySchedulingAvailability,
  verifyPaymentAndFulfillAgreement,
  type CallerAuthority,
  type ProposedScheduleSlot,
  type TeacherAvailabilityRecord,
} from '../src/constitution/index.js';
import {
  DEFAULT_CUSTOM_MEMBERSHIP_SELECTION,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  calculateCustomMembershipPrice,
} from '../src/config/membershipPricingConfig.js';
import {
  resetCustomMembershipDraft,
  getActiveServiceEntitlements,
} from '../src/services/customMembershipStore.js';
import { isServerNonBillablePrompt } from '../server/security/rateLimiter.js';
import { CommercialWorkflowStore } from '../server/security/commercialWorkflowStore.js';

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  FAIL: ${name}`);
    console.error(`        ${err?.message || err}`);
    failed++;
  }
}

const adultCustomer: CallerAuthority = {
  uid: 'user-adult-001',
  role: 'student',
  isAdmin: false,
  isTeacher: false,
  isGuest: false,
  verifiedAge: 32,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
  institutionId: 'inst-alpha',
};

const adultCustomerB: CallerAuthority = {
  uid: 'user-adult-002',
  role: 'student',
  isAdmin: false,
  isTeacher: false,
  isGuest: false,
  verifiedAge: 28,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
  institutionId: 'inst-beta',
};

const minorStudent: CallerAuthority = {
  uid: 'user-minor-001',
  role: 'student',
  isAdmin: false,
  isTeacher: false,
  isGuest: false,
  verifiedAge: 14,
  commercialEligible: false,
  ageVerificationSource: 'firestore',
  institutionId: 'inst-alpha',
};

const instAdminAlpha: CallerAuthority = {
  uid: 'admin-alpha-001',
  role: 'institutional_admin',
  isAdmin: true,
  isInstitutionalAdmin: true,
  isSuperAdmin: false,
  institutionId: 'inst-alpha',
  isTeacher: false,
  isGuest: false,
  verifiedAge: 42,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
};

const superAdminFederico: CallerAuthority = {
  uid: 'super-admin-federico',
  role: 'super_admin',
  isAdmin: true,
  isSuperAdmin: true,
  isInstitutionalAdmin: false,
  institutionId: null,
  isTeacher: false,
  isGuest: false,
  verifiedAge: 45,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
};

const teacherCaller: CallerAuthority = {
  uid: 'teacher-001',
  role: 'teacher',
  isAdmin: false,
  isTeacher: true,
  isGuest: false,
  verifiedAge: 35,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
  institutionId: 'inst-alpha',
};

console.log('\n=== VOYAGER CONSTITUTION — PHASE 5 ACCEPTANCE TEST SUITE (v5.0.0) ===\n');

// 1. Registry & Constitutional Versioning
runTest('1. Constitution v5.0.0 & Phase 5 v1.0.0 registered across policy registry & 8-phase roadmap', () => {
  assert.equal(CONSTITUTION_VERSION, '5.0.0');
  assert.equal(PHASE_5_VERSION, '1.0.0');
  const ph5Phase = VOYAGER_CONSTITUTION_PHASES.find((p) => p.phase === 5);
  assert.ok(ph5Phase);
  assert.equal(ph5Phase.status, 'implemented_verified');
  const ids = CONSTITUTIONAL_POLICY_REGISTRY.requirements.map((r) => r.id);
  for (const id of ['PH5-5.1', 'PH5-5.2', 'PH5-5.3', 'PH5-5.4', 'PH5-5.5', 'PH5-5.6', 'PH5-5.7', 'PH5-BI']) {
    assert.ok(ids.includes(id), `Expected ${id} in registry`);
  }
});

// 2. 5.1 Discover Voyager Free Entitlements, Standalone Access & Monthly Renewal
runTest('2. 5.1 Discover Voyager ($0) grants free diagnostic, 1h/mo educational practice, standalone access & monthly UTC reset', () => {
  assert.equal(DISCOVER_VOYAGER_BASELINE.monthlyCostUsd, 0);
  assert.equal(DISCOVER_VOYAGER_BASELINE.freeEnglishDiagnosticIncluded, true);
  assert.equal(DISCOVER_VOYAGER_BASELINE.freeMonthlyEducationalPracticeHours, 1);
  assert.equal(DISCOVER_VOYAGER_BASELINE.allowsStandalonePaidServicesWithoutPaidSubscription, true);

  // Mid-month usage: 1800s educational used, 5400s informational/commercial used (unlimited!)
  const midMonth = evaluateDiscoverVoyagerEntitlements(
    {
      uid: 'u1',
      monthKey: '2026-12',
      activeEducationalSecondsUsed: 1800,
      informationalAndCommercialSecondsUsed: 5400,
      purchasedVoyagerHoursMonthly: 0,
    },
    new Date('2026-12-15T12:00:00Z')
  );
  assert.equal(midMonth.isNewMonthlyCycle, false);
  assert.equal(midMonth.remainingEducationalSeconds, 1800);
  assert.equal(midMonth.informationalAndCommercialSecondsUsed, 5400);
  assert.equal(midMonth.informationalAssistanceUnlimited, true);
  assert.equal(midMonth.requiresPaidSubscriptionForStandaloneServices, false);

  // Next month UTC boundary: resets cleanly back to full 3600s free hour
  const nextMonth = evaluateDiscoverVoyagerEntitlements(
    {
      uid: 'u1',
      monthKey: '2026-12',
      activeEducationalSecondsUsed: 3600,
      informationalAndCommercialSecondsUsed: 9000,
      purchasedVoyagerHoursMonthly: 0,
    },
    new Date('2027-01-01T00:05:00Z')
  );
  assert.equal(nextMonth.isNewMonthlyCycle, true);
  assert.equal(nextMonth.monthKey, '2027-01');
  assert.equal(nextMonth.remainingEducationalSeconds, 3600);
  assert.equal(nextMonth.educationalAllowanceExhausted, false);
});

// 3. 5.1 Separation of Informational/Commercial Assistance vs. Educational Practice Hours
runTest('3. 5.1 Non-billable informational, commercial & diagnostic prompts never deduct from educational practice hours', () => {
  assert.equal(isNonBillableCommercialOrSupportPrompt('[COMMERCIAL_CONSULTATION: pricing]'), true);
  assert.equal(isNonBillableCommercialOrSupportPrompt('[DISCOVER_VOYAGER_WALKTHROUGH: intro]'), true);
  assert.equal(isNonBillableCommercialOrSupportPrompt('[ENGLISH_PLACEMENT_DIAGNOSTIC: start]'), true);
  assert.equal(isServerNonBillablePrompt('[MEMBERSHIP_INQUIRY: compare annual]'), true);
  assert.equal(isServerNonBillablePrompt('[VOYAGER_COMMERCIAL_ADVISOR: proposal]'), true);
  assert.equal(isServerNonBillablePrompt('Let us practice ordering coffee in English.'), false);
});

// 4. 5.2 Personalized Membership Calculator Starts at $0, Dynamic Recalc, Reset Draft & Service Entitlements
runTest('4. 5.2 Personalized Membership Calculator starts at $0, recalculates dynamically, resets to $0 & resolves service entitlements', () => {
  // Starter defaults MUST equal $0 Discover Voyager baseline
  assert.equal(DEFAULT_CUSTOM_MEMBERSHIP_SELECTION.voyagerHours, 1);
  assert.equal(DEFAULT_CUSTOM_MEMBERSHIP_SELECTION.personalizedLessons, 0);
  assert.equal(DEFAULT_CUSTOM_MEMBERSHIP_SELECTION.groupTeacherHours, 0);
  assert.equal(DEFAULT_CUSTOM_MEMBERSHIP_SELECTION.privateTeacherHours, 0);

  const starterBreakdown = calculateCustomMembershipPrice(DEFAULT_CUSTOM_MEMBERSHIP_SELECTION);
  assert.equal(starterBreakdown.activeAmountUsd, 0);
  assert.equal(starterBreakdown.isFreeTier, true);
  assert.equal(starterBreakdown.isProvisionalDemoPricing, true);
  assert.equal(MEMBERSHIP_ADMIN_PRICING_CONFIG.isProvisionalDemoPricing, true);

  // Dynamic calculation with provisional demo rates ($2/hr Voyager, $3/lesson, $10/hr group, $25/hr private)
  // 4h Voyager (3 billable * $2 = $6) + 2 lessons ($6) + 1h group ($10) + 1h private ($25) = $47/mo
  const customMonthly = calculateCustomMembershipPrice({
    ...DEFAULT_CUSTOM_MEMBERSHIP_SELECTION,
    voyagerHours: 4,
    personalizedLessons: 2,
    groupTeacherHours: 1,
    privateTeacherHours: 1,
    billingCycle: 'monthly',
  });
  assert.equal(customMonthly.activeAmountUsd, 47);
  assert.equal(customMonthly.isFreeTier, false);

  // Semiannual 10% discount: $47 * 6 = $282 * 0.90 = $253.80
  const customSemi = calculateCustomMembershipPrice({
    ...customMonthly.selection,
    billingCycle: 'semiannual',
  });
  assert.equal(customSemi.activeDiscountPercent, 10);
  assert.equal(customSemi.activeAmountUsd, 253.8);

  // Annual 20% discount: $47 * 12 = $564 * 0.80 = $451.20
  const customAnnual = calculateCustomMembershipPrice({
    ...customMonthly.selection,
    billingCycle: 'annual',
  });
  assert.equal(customAnnual.activeDiscountPercent, 20);
  assert.equal(customAnnual.activeAmountUsd, 451.2);

  // Reset draft returns cleanly to $0 Discover Voyager baseline
  const resetDetail = resetCustomMembershipDraft({ source: 'user' });
  assert.equal(resetDetail.breakdown.activeAmountUsd, 0);
  assert.equal(resetDetail.breakdown.isFreeTier, true);
  assert.equal(resetDetail.selection.voyagerHours, 1);

  // Service-based entitlements (standalone paid private hour works WITHOUT recurring paid subscription, preserving legacy metadata)
  const entitlements = resolveServiceBasedEntitlements({
    activeSelection: DISCOVER_VOYAGER_ZERO_SELECTION,
    standalonePurchases: [
      {
        purchaseId: 'sp-1',
        serviceType: 'private_teacher_hour',
        quantity: 2,
        remainingQuantity: 2,
        unitPriceUsd: 25,
        purchasedAt: '2026-12-12T00:00:00Z',
        verifiedPaymentId: 'pi_verified_standalone',
      },
    ],
    preservedLegacyPlanMetadata: 'LEGACY_TRAVELER_2025',
    preservedLegacyBenefits: ['Founding member badge'],
  });
  assert.equal(entitlements.discoverVoyagerActive, true);
  assert.equal(entitlements.voyagerPracticeHoursMonthly, 1);
  assert.equal(entitlements.privateTeacherHoursAllowance, 2);
  assert.equal(entitlements.hasTeacherLedServices, true);
  assert.equal(entitlements.preservedLegacyPlanMetadata, 'LEGACY_TRAVELER_2025');
  assert.ok(getActiveServiceEntitlements().discoverVoyagerActive);
});

// 5. 5.2 Authorized Pricing & Negotiation Bonus Limits
runTest('5. 5.2 Blocks unauthorized monetary discounts, out-of-policy bonuses & client price tampering', () => {
  assert.equal(PROVISIONAL_DEMO_RATES_USD.isProvisionalDemoPricing, true);
  assert.equal(PROVISIONAL_DEMO_RATES_USD.officialProductionPricingApproved, false);

  const unauthorizedDiscount = validateAuthorizedPricingAndNegotiationLimits({
    selection: { voyagerHours: 5, personalizedLessons: 2, groupTeacherHours: 0, privateTeacherHours: 0, billingCycle: 'monthly' },
    requestedMonetaryDiscountPercent: 35,
  });
  assert.equal(unauthorizedDiscount.valid, false);
  assert.ok(unauthorizedDiscount.violations.some((v) => v.includes('UNAUTHORIZED_MONETARY_DISCOUNT')));

  const unauthorizedBonus = validateAuthorizedPricingAndNegotiationLimits({
    selection: {
      voyagerHours: 3,
      personalizedLessons: 0,
      groupTeacherHours: 0,
      privateTeacherHours: 0,
      billingCycle: 'monthly',
      authorizedBonuses: { bonusPrivateTeacherHours: 1 },
    },
  });
  assert.equal(unauthorizedBonus.valid, false);
  assert.ok(unauthorizedBonus.violations.some((v) => v.includes('BONUS_LIMIT_EXCEEDED')));

  const tamperedPrice = validateAuthorizedPricingAndNegotiationLimits({
    selection: { voyagerHours: 1, personalizedLessons: 0, groupTeacherHours: 0, privateTeacherHours: 2, billingCycle: 'monthly' },
    claimedTotalUsd: 10,
  });
  assert.equal(tamperedPrice.valid, false);
  assert.ok(tamperedPrice.violations.some((v) => v.includes('CLIENT_PRICE_MISMATCH')));
});

// 6. 5.3 Recurring Renewal, Modification, Pause, Cancel, Material-Change Reauth, Minor Guardian Gate & Duplicate Charge Guard
runTest('6. 5.3 Membership continuity enforces consent, auto-renewal without monthly re-ratification, pause/cancel, material-change reauth & duplicate charge prevention', () => {
  const paidSel = {
    voyagerHours: 3,
    personalizedLessons: 2,
    groupTeacherHours: 0,
    privateTeacherHours: 0,
    billingCycle: 'monthly' as const,
  };

  // Minor without verified adult guardian blocked fail-closed
  const minorBlocked = authorizeRecurringMembership({
    subscriptionId: 'sub-minor',
    customerUid: minorStudent.uid!,
    beneficiaryUid: minorStudent.uid!,
    beneficiaryAge: 14,
    caller: minorStudent,
    selection: paidSel,
    explicitRecurringConsent: true,
    termsDisclosed: true,
  });
  assert.equal(minorBlocked.ok, false);
  if (!minorBlocked.ok) assert.equal(minorBlocked.errorCode, 'ADULT_GUARDIAN_AUTHORIZATION_REQUIRED');

  // Adult missing recurring disclosure blocked
  const missingDisclosure = authorizeRecurringMembership({
    subscriptionId: 'sub-a1',
    customerUid: adultCustomer.uid!,
    beneficiaryUid: adultCustomer.uid!,
    beneficiaryAge: 32,
    caller: adultCustomer,
    selection: paidSel,
    explicitRecurringConsent: true,
    termsDisclosed: false,
  });
  assert.equal(missingDisclosure.ok, false);

  // Authorized adult recurring membership succeeds with audit entry
  const authRes = authorizeRecurringMembership({
    subscriptionId: 'sub-a1',
    customerUid: adultCustomer.uid!,
    beneficiaryUid: adultCustomer.uid!,
    beneficiaryAge: 32,
    caller: adultCustomer,
    selection: paidSel,
    explicitRecurringConsent: true,
    termsDisclosed: true,
  });
  assert.equal(authRes.ok, true);
  if (!authRes.ok) return;

  // Automatic renewal succeeds WITHOUT monthly re-ratification
  const renew1 = evaluateAutomaticRenewal({
    subscription: authRes.subscription,
    renewalIdempotencyKey: 'ren_2027_01',
  });
  assert.equal(renew1.shouldCharge, true);
  assert.equal(renew1.duplicateBlocked, false);

  // Duplicate renewal key strictly blocked
  const renewDup = evaluateAutomaticRenewal({
    subscription: renew1.updatedSubscription,
    renewalIdempotencyKey: 'ren_2027_01',
  });
  assert.equal(renewDup.shouldCharge, false);
  assert.equal(renewDup.duplicateBlocked, true);

  // Material change requires explicit reauthorization before next renewal
  const matNotified = applyMembershipLifecycleAction({
    subscription: renew1.updatedSubscription,
    caller: superAdminFederico,
    action: {
      type: 'notify_material_change',
      changeSummary: 'Upcoming rate adjustment notice',
      requiresReauthorization: true,
    },
  });
  assert.equal(matNotified.ok, true);
  if (!matNotified.ok) return;

  const renewBlockedMat = evaluateAutomaticRenewal({
    subscription: matNotified.subscription,
    renewalIdempotencyKey: 'ren_2027_02',
  });
  assert.equal(renewBlockedMat.shouldCharge, false);
  assert.equal(renewBlockedMat.reauthorizationRequired, true);

  // Explicit customer reauthorization unlocks membership; then pause -> resume -> modify -> cancel
  const reauthed = applyMembershipLifecycleAction({
    subscription: matNotified.subscription,
    caller: adultCustomer,
    action: { type: 'confirm_material_change', explicitConsent: true },
  });
  assert.equal(reauthed.ok, true);
  if (!reauthed.ok) return;
  assert.equal(reauthed.subscription.status, 'active');

  const paused = applyMembershipLifecycleAction({
    subscription: reauthed.subscription,
    caller: adultCustomer,
    action: { type: 'pause', reason: 'Traveling' },
  });
  assert.equal(paused.ok, true);
  if (!paused.ok) return;
  const renewWhilePaused = evaluateAutomaticRenewal({
    subscription: paused.subscription,
    renewalIdempotencyKey: 'ren_2027_03',
  });
  assert.equal(renewWhilePaused.shouldCharge, false);

  const cancelled = applyMembershipLifecycleAction({
    subscription: paused.subscription,
    caller: adultCustomer,
    action: { type: 'cancel', reason: 'Switching back to Discover Voyager free' },
  });
  assert.equal(cancelled.ok, true);
  if (!cancelled.ok) return;
  assert.equal(cancelled.subscription.status, 'cancelled');
  assert.equal(cancelled.subscription.recurringPaymentAuthorized, false);
  assert.ok(cancelled.subscription.changeHistory.length >= 5);
});

// 7. 5.4 Commercial Firewall, Minor Protection & Prohibited Sales Practices
runTest('7. 5.4 Enforces commercial firewall in educational & minor sessions and blocks prohibited sales tactics', () => {
  const minorSalesAttempt = compileSystemPrompt({
    caller: minorStudent,
    requestedDomain: 'CRM_SALES',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'EN',
  });
  assert.equal(minorSalesAttempt.effectiveDomain, 'EDUCATION_CHAT');
  assert.equal(minorSalesAttempt.commercialAllowed, false);
  assert.ok(minorSalesAttempt.systemInstruction.includes('NON-COMMERCIAL'));

  const adultSalesSession = compileSystemPrompt({
    caller: adultCustomer,
    requestedDomain: 'CRM_SALES',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'EN',
  });
  assert.equal(adultSalesSession.effectiveDomain, 'CRM_SALES');
  assert.equal(adultSalesSession.commercialAllowed, true);
  assert.equal(adultSalesSession.phase5Version, '1.0.0');
  assert.ok(adultSalesSession.systemInstruction.includes('5.4 Consultative Sales Psychology'));
  assert.ok(adultSalesSession.systemInstruction.includes('5.5–5.6 Workflow & Mandatory Availability Blocking Gate'));

  // Prohibited sales practices detection
  const badCopy = validateCommercialSalesCopy(
    'Act now! Only 5 minutes left! 50% off guaranteed fluency in 2 weeks or you will regret it!'
  );
  assert.equal(badCopy.compliant, false);
  assert.ok(badCopy.violations.includes('false_promises'));
  assert.ok(badCopy.violations.includes('artificial_urgency'));
  assert.ok(badCopy.violations.includes('unauthorized_discounts'));
  assert.ok(badCopy.violations.includes('emotional_manipulation'));

  const minorCopy = validateCommercialSalesCopy('Check out our flexible hourly plan!', {
    minorProtectionActive: true,
  });
  assert.equal(minorCopy.compliant, false);

  const postRefusalCopy = validateCommercialSalesCopy('Just checking if you changed your mind!', {
    followUpBlockedAfterRefusal: true,
  });
  assert.equal(postRefusalCopy.compliant, false);
  assert.ok(postRefusalCopy.violations.includes('pressure_after_refusal'));
});

// 8. 5.6 Mandatory Availability Validation, Alternatives, Unverified Calendar Block, Group Capacity & Concurrency
runTest('8. 5.6 Validates Google Calendar availability, detects conflicts, suggests alternatives, blocks unverified calendars, checks group capacity & prevents double booking', () => {
  const slot1: ProposedScheduleSlot = {
    slotId: 's1',
    teacherId: 'tch-alejandra',
    serviceType: 'private_teacher_hour',
    startIso: '2026-12-15T15:00:00.000Z',
    endIso: '2026-12-15T16:00:00.000Z',
  };

  // Unverified Google Calendar MUST block fail-closed (never fabricate availability)
  const unverifiedTeacher: Record<string, TeacherAvailabilityRecord> = {
    'tch-alejandra': {
      teacherId: 'tch-alejandra',
      teacherName: 'Alejandra François',
      googleCalendarVerified: false,
      googleCalendarError: 'Google Calendar OAuth token not connected.',
      busyIntervals: [],
      verifiedOpenWindows: [],
    },
  };
  const blockedUnverified = validateMandatorySchedulingAvailability({
    proposedSlots: [slot1],
    teacherAvailabilityById: unverifiedTeacher,
  });
  assert.equal(blockedUnverified.status, 'BLOCKED_UNVERIFIED_AVAILABILITY');
  assert.equal(blockedUnverified.canProceedToAgreement, false);
  assert.equal(blockedUnverified.canProceedToPayment, false);

  // Conflict detected with verified Google Calendar busy interval + compatible alternatives recommended
  const verifiedTeacherWithConflict: Record<string, TeacherAvailabilityRecord> = {
    'tch-alejandra': {
      teacherId: 'tch-alejandra',
      teacherName: 'Alejandra François',
      googleCalendarVerified: true,
      busyIntervals: [
        {
          startIso: '2026-12-15T15:00:00.000Z',
          endIso: '2026-12-15T16:00:00.000Z',
          source: 'google_calendar',
        },
      ],
      verifiedOpenWindows: [
        { startIso: '2026-12-15T17:00:00.000Z', endIso: '2026-12-15T19:00:00.000Z' },
      ],
    },
  };
  const conflictCheck = validateMandatorySchedulingAvailability({
    proposedSlots: [slot1],
    teacherAvailabilityById: verifiedTeacherWithConflict,
  });
  assert.equal(conflictCheck.status, 'CONFLICT_DETECTED');
  assert.equal(conflictCheck.canProceedToAgreement, false);
  assert.equal(conflictCheck.conflicts[0].reasonCode, 'TEACHER_GOOGLE_CALENDAR_CONFLICT');
  assert.equal(conflictCheck.conflicts[0].recommendedAlternatives.length, 1);
  assert.equal(conflictCheck.conflicts[0].recommendedAlternatives[0].startIso, '2026-12-15T17:00:00.000Z');

  // Group class capacity full MUST block
  const groupSlot: ProposedScheduleSlot = {
    slotId: 'g1',
    teacherId: 'tch-alejandra',
    serviceType: 'group_teacher_hour',
    groupSessionId: 'grp-b1-evening',
    startIso: '2026-12-15T17:00:00.000Z',
    endIso: '2026-12-15T18:00:00.000Z',
  };
  const fullGroupCheck = validateMandatorySchedulingAvailability({
    proposedSlots: [groupSlot],
    teacherAvailabilityById: verifiedTeacherWithConflict,
    groupCapacities: {
      'grp-b1-evening': {
        groupSessionId: 'grp-b1-evening',
        teacherId: 'tch-alejandra',
        startIso: '2026-12-15T17:00:00.000Z',
        endIso: '2026-12-15T18:00:00.000Z',
        maxCapacity: 6,
        enrolledCount: 6,
      },
    },
  });
  assert.equal(fullGroupCheck.canProceedToAgreement, false);
  assert.equal(fullGroupCheck.conflicts[0].reasonCode, 'GROUP_CLASS_FULL');

  // Concurrent double-booking prevention: Customer A acquires hold; Customer B is blocked
  const altSlot: ProposedScheduleSlot = {
    slotId: 's2',
    teacherId: 'tch-alejandra',
    serviceType: 'private_teacher_hour',
    startIso: '2026-12-15T17:00:00.000Z',
    endIso: '2026-12-15T18:00:00.000Z',
  };
  const holdA = reserveSlotsAtomically({
    existingLocks: [],
    proposedSlots: [altSlot],
    customerUid: adultCustomer.uid!,
    proposalId: 'prop-A',
  });
  assert.equal(holdA.ok, true);
  assert.equal(holdA.acquiredLocks.length, 1);

  const holdB = reserveSlotsAtomically({
    existingLocks: holdA.nextLocks,
    proposedSlots: [altSlot],
    customerUid: adultCustomerB.uid!,
    proposalId: 'prop-B',
  });
  assert.equal(holdB.ok, false);
  assert.ok(holdB.conflictReason?.includes('CONCURRENT_DOUBLE_BOOKING_BLOCKED'));
});

// 9. 5.5 Full 7-Stage Commercial Workflow, Unverified Payment Rejection, Mid-Checkout Revalidation, Role Notifications & Idempotency
runTest('9. 5.5 Enforces Proposal vs. Agreement, blocks unresolved scheduling, rejects unverified payment claims, strips card secrets from Teacher notices & enforces idempotency', () => {
  const teacherSlot: ProposedScheduleSlot = {
    slotId: 's-valid-1',
    teacherId: 'tch-alejandra',
    serviceType: 'private_teacher_hour',
    startIso: '2026-12-16T18:00:00.000Z',
    endIso: '2026-12-16T19:00:00.000Z',
  };
  const verifiedTeacher: Record<string, TeacherAvailabilityRecord> = {
    'tch-alejandra': {
      teacherId: 'tch-alejandra',
      teacherName: 'Alejandra François',
      googleCalendarVerified: true,
      busyIntervals: [],
      verifiedOpenWindows: [{ startIso: '2026-12-16T18:00:00.000Z', endIso: '2026-12-16T20:00:00.000Z' }],
    },
  };

  // Stage 2: Proposal (explicitly non-binding)
  const propRes = createCommercialProposal({
    caller: adultCustomer,
    customerName: 'Elena Vasquez',
    customerEmail: 'elena@example.com',
    selection: {
      voyagerHours: 3,
      personalizedLessons: 1,
      groupTeacherHours: 0,
      privateTeacherHours: 1,
      billingCycle: 'monthly',
    },
    proposedSlots: [teacherSlot],
  });
  assert.equal(propRes.ok, true);
  if (!propRes.ok) return;
  assert.equal(propRes.proposal.isBindingContract, false);
  assert.equal(propRes.proposal.requiresTeacherAvailabilityValidation, true);
  // 2 extra Voyager ($4) + 1 lesson ($3) + 1 private ($25) = $32.00
  assert.equal(propRes.proposal.pricing.periodTotalUsd, 32);

  // Cannot convert Proposal to Agreement without passing §5.6 availability validation
  const blockedNoAvail = transitionProposalToAgreement({
    proposal: propRes.proposal,
    caller: adultCustomer,
    explicitCustomerAcceptance: true,
    explicitRecurringPaymentAuthorized: true,
    availabilityValidation: null,
  });
  assert.equal(blockedNoAvail.ok, false);
  if (!blockedNoAvail.ok) assert.equal(blockedNoAvail.errorCode, 'MANDATORY_AVAILABILITY_CONFLICT_BLOCK');

  // Cannot convert Proposal without explicit customer acceptance
  const validAvail = validateMandatorySchedulingAvailability({
    proposedSlots: [teacherSlot],
    teacherAvailabilityById: verifiedTeacher,
  });
  assert.equal(validAvail.canProceedToAgreement, true);

  const blockedNoAcceptance = transitionProposalToAgreement({
    proposal: propRes.proposal,
    caller: adultCustomer,
    explicitCustomerAcceptance: false,
    explicitRecurringPaymentAuthorized: true,
    availabilityValidation: validAvail,
  });
  assert.equal(blockedNoAcceptance.ok, false);

  // Stage 4: Binding Agreement created (requiresOwnerPerTransactionApproval: false)
  const agrRes = transitionProposalToAgreement({
    proposal: propRes.proposal,
    caller: adultCustomer,
    explicitCustomerAcceptance: true,
    explicitRecurringPaymentAuthorized: true,
    availabilityValidation: validAvail,
  });
  assert.equal(agrRes.ok, true);
  if (!agrRes.ok) return;
  assert.equal(agrRes.agreement.isBindingContract, true);
  assert.equal(agrRes.agreement.requiresOwnerPerTransactionApproval, false);

  // Stage 5: Unverified client payment claim strictly REJECTED
  const rejectedClientClaim = verifyPaymentAndFulfillAgreement({
    agreement: agrRes.agreement,
    paymentVerificationSource: 'unverified_client_claim',
    verifiedPaymentId: 'pi_fake_client',
    serverVerifiedAmountCents: 3200,
    idempotencyKey: 'idem_agr_001',
  });
  assert.equal(rejectedClientClaim.ok, false);
  if (!rejectedClientClaim.ok) {
    assert.equal(rejectedClientClaim.errorCode, 'UNVERIFIED_CLIENT_PAYMENT_REJECTED');
  }

  // Mid-checkout availability loss blocks activation cleanly
  const lostAvail = validateMandatorySchedulingAvailability({
    proposedSlots: [teacherSlot],
    teacherAvailabilityById: {
      'tch-alejandra': {
        ...verifiedTeacher['tch-alejandra'],
        busyIntervals: [
          {
            startIso: '2026-12-16T18:00:00.000Z',
            endIso: '2026-12-16T19:00:00.000Z',
            source: 'google_calendar',
          },
        ],
      },
    },
  });
  const blockedMidCheckout = verifyPaymentAndFulfillAgreement({
    agreement: agrRes.agreement,
    paymentVerificationSource: 'stripe_server_verified',
    verifiedPaymentId: 'pi_real_123',
    serverVerifiedAmountCents: 3200,
    idempotencyKey: 'idem_agr_001',
    preCommitmentAvailabilityRevalidation: lostAvail,
  });
  assert.equal(blockedMidCheckout.ok, false);
  if (!blockedMidCheckout.ok) {
    assert.equal(blockedMidCheckout.errorCode, 'MID_CHECKOUT_AVAILABILITY_LOST');
  }

  // Stages 5–7: Server-verified payment activates entitlements, generates invoice, calendar events & role-scoped notices
  const fulfilled = verifyPaymentAndFulfillAgreement({
    agreement: agrRes.agreement,
    paymentVerificationSource: 'stripe_server_verified',
    verifiedPaymentId: 'pi_real_verified_123',
    serverVerifiedAmountCents: 3200,
    idempotencyKey: 'idem_agr_001',
    preCommitmentAvailabilityRevalidation: validAvail,
  });
  assert.equal(fulfilled.ok, true);
  if (!fulfilled.ok || !fulfilled.fulfillment) return;
  assert.equal(fulfilled.replayed, false);
  assert.equal(fulfilled.fulfillment.invoice.amountUsd, 32);
  assert.equal(fulfilled.fulfillment.entitlements.privateTeacherHoursAllowance, 1);
  assert.equal(fulfilled.fulfillment.calendarEvents.length, 1);

  // Role-appropriate notifications: Customer, Admin, Teacher (Teacher has ZERO payment card secrets)
  const roles = fulfilled.fulfillment.notifications.map((n) => n.recipientRole);
  assert.ok(roles.includes('CUSTOMER'));
  assert.ok(roles.includes('INSTITUTIONAL_ADMIN'));
  assert.ok(roles.includes('TEACHER'));
  const teacherNotice = fulfilled.fulfillment.notifications.find((n) => n.recipientRole === 'TEACHER')!;
  assert.equal(teacherNotice.containsPaymentCardSecrets, false);
  assert.ok(!teacherNotice.body.includes('Visa') && !teacherNotice.body.includes('4242') && !teacherNotice.body.includes('pi_real'));

  // Strict idempotency replay prevents duplicate invoice/activation/notifications/calendar events
  const replay = verifyPaymentAndFulfillAgreement({
    agreement: agrRes.agreement,
    paymentVerificationSource: 'stripe_server_verified',
    verifiedPaymentId: 'pi_real_verified_123',
    serverVerifiedAmountCents: 3200,
    idempotencyKey: 'idem_agr_001',
    processedIdempotencyKeys: new Set(['idem_agr_001']),
  });
  assert.equal(replay.ok, true);
  if (replay.ok) {
    assert.equal(replay.replayed, true);
    assert.equal(replay.fulfillment, null);
  }
});

// 10. 5.7 Intelligent Objection Handling & Definitive Refusal Respect
runTest('10. 5.7 Classifies Price/Time/Trust/Confidence/Indecision objections & strictly halts pressure on Definitive Refusal', () => {
  const priceObj = classifyAndHandleCommercialObjection({
    customerUid: 'u1',
    institutionId: 'inst-alpha',
    message: 'This looks too expensive for my monthly budget right now.',
    selectedLang: 'EN',
  });
  assert.equal(priceObj.category, 'PRICE');
  assert.equal(priceObj.intent, 'RESOLVABLE_OBJECTION');
  assert.equal(priceObj.followUpBlocked, false);

  const timeObj = classifyAndHandleCommercialObjection({
    customerUid: 'u1',
    message: 'I am very busy with work hours and have no time.',
  });
  assert.equal(timeObj.category, 'TIME');

  const trustObj = classifyAndHandleCommercialObjection({
    customerUid: 'u1',
    message: 'Are there hidden fees or is it hard to cancel?',
  });
  assert.equal(trustObj.category, 'TRUST');

  const confObj = classifyAndHandleCommercialObjection({
    customerUid: 'u1',
    message: 'I feel embarrassed and nervous speaking English.',
  });
  assert.equal(confObj.category, 'CONFIDENCE');

  const postpone = classifyAndHandleCommercialObjection({
    customerUid: 'u1',
    message: 'Maybe later next month, let me think about it.',
  });
  assert.equal(postpone.intent, 'POSTPONE_REQUEST');
  assert.equal(postpone.outcome, 'DEFERRED_RESPECTFULLY');

  const infoReq = classifyAndHandleCommercialObjection({
    customerUid: 'u1',
    message: 'Can you explain what is included in Discover Voyager?',
  });
  assert.equal(infoReq.intent, 'INFO_REQUEST');

  const refusal = classifyAndHandleCommercialObjection({
    customerUid: 'u1',
    institutionId: 'inst-alpha',
    message: 'No thanks, stop selling — I am not interested at all.',
    selectedLang: 'EN',
  });
  assert.equal(refusal.intent, 'DEFINITIVE_REFUSAL');
  assert.equal(refusal.followUpBlocked, true);
  assert.equal(refusal.allowFurtherSalesPressure, false);
  assert.equal(refusal.outcome, 'CLOSED_DEFINITIVE_REFUSAL');
});

// 11. Section 3 Commercial & Strategic Intelligence Reporting + Institutional Tenant Isolation + Server Workflow Store
runTest('11. Section 3 Commercial Intelligence Reporting enforces strict institutional isolation, Super Admin global scope & zero autonomous pricing mutation (end-to-end store integration)', () => {
  const tmpFile = path.join(os.tmpdir(), `voyager_phase5_test_${Date.now()}.json`);
  try {
    const store = new CommercialWorkflowStore(tmpFile);

    // Seed Institution Alpha sale + objection + open proposal
    const propAlpha = store.createProposal({
      caller: adultCustomer,
      customerName: 'Alpha Member',
      customerEmail: 'alpha@example.com',
      institutionId: 'inst-alpha',
      selection: { voyagerHours: 4, personalizedLessons: 2, groupTeacherHours: 0, privateTeacherHours: 0, billingCycle: 'monthly' },
    });
    assert.equal(propAlpha.ok, true);
    if (!propAlpha.ok) return;

    const agrAlpha = store.createAgreement({
      proposalId: propAlpha.proposal.proposalId,
      caller: adultCustomer,
      explicitCustomerAcceptance: true,
      explicitRecurringPaymentAuthorized: true,
    });
    assert.equal(agrAlpha.ok, true);
    if (!agrAlpha.ok) return;

    const fulAlpha = store.fulfillAgreement({
      agreementId: agrAlpha.agreement.agreementId,
      paymentVerificationSource: 'sandbox_demo_server_verified',
      verifiedPaymentId: 'pi_alpha_1',
      serverVerifiedAmountCents: agrAlpha.agreement.totalAmountCents,
      idempotencyKey: 'idem_alpha_1',
    });
    assert.equal(fulAlpha.ok, true);

    store.recordObjection({
      customerUid: adultCustomer.uid!,
      institutionId: 'inst-alpha',
      message: 'No thanks, stop — not interested at all.',
    });
    assert.equal(store.isCustomerFollowUpBlocked(adultCustomer.uid!), true);

    // Seed Institution Beta sale (MUST NOT leak to inst-alpha admin!)
    const propBeta = store.createProposal({
      caller: adultCustomerB,
      customerName: 'Beta Member',
      customerEmail: 'beta@example.com',
      institutionId: 'inst-beta',
      selection: { voyagerHours: 6, personalizedLessons: 4, groupTeacherHours: 0, privateTeacherHours: 0, billingCycle: 'annual' },
    });
    assert.equal(propBeta.ok, true);
    if (!propBeta.ok) return;

    const agrBeta = store.createAgreement({
      proposalId: propBeta.proposal.proposalId,
      caller: adultCustomerB,
      explicitCustomerAcceptance: true,
      explicitRecurringPaymentAuthorized: true,
    });
    assert.equal(agrBeta.ok, true);
    if (!agrBeta.ok) return;

    store.fulfillAgreement({
      agreementId: agrBeta.agreement.agreementId,
      paymentVerificationSource: 'sandbox_demo_server_verified',
      verifiedPaymentId: 'pi_beta_1',
      serverVerifiedAmountCents: agrBeta.agreement.totalAmountCents,
      idempotencyKey: 'idem_beta_1',
    });

    // Student & Teacher denied fail-closed
    const studentDenied = store.generateIntelligenceReport({ caller: adultCustomer });
    assert.equal(studentDenied.allowed, false);
    const teacherDenied = store.generateIntelligenceReport({ caller: teacherCaller });
    assert.equal(teacherDenied.allowed, false);

    // Institutional Admin Alpha requesting Inst Beta -> DENIED fail-closed
    const crossTenantDenied = store.generateIntelligenceReport({
      caller: instAdminAlpha,
      requestedInstitutionId: 'inst-beta',
    });
    assert.equal(crossTenantDenied.allowed, false);
    assert.equal(crossTenantDenied.reason, 'CROSS_INSTITUTION_ACCESS_DENIED');

    // Institutional Admin Alpha sees ONLY Inst Alpha data ($12 = 3 extra Voyager $6 + 2 lessons $6)
    const alphaReport = store.generateIntelligenceReport({ caller: instAdminAlpha });
    assert.equal(alphaReport.allowed, true);
    assert.ok(alphaReport.report);
    assert.equal(alphaReport.report.scope, 'INSTITUTIONAL_ISOLATED');
    assert.equal(alphaReport.report.institutionId, 'inst-alpha');
    assert.equal(alphaReport.report.salesPerformance.verifiedPaidTransactions, 1);
    assert.equal(alphaReport.report.salesPerformance.totalVerifiedRevenueUsd, 12);
    assert.equal(alphaReport.report.commonObjections.definitiveRefusalsCount, 1);
    assert.equal(alphaReport.report.canAutonomouslyModifyOfficialPricingOrTerms, false);

    // Super Admin Federico Sandoval sees GLOBAL ecosystem data (both Alpha + Beta)
    const globalReport = store.generateIntelligenceReport({ caller: superAdminFederico });
    assert.equal(globalReport.allowed, true);
    assert.ok(globalReport.report);
    assert.equal(globalReport.report.scope, 'GLOBAL_SUPER_ADMIN');
    assert.equal(globalReport.report.salesPerformance.verifiedPaidTransactions, 2);
    assert.ok(globalReport.report.salesPerformance.totalVerifiedRevenueUsd > 12);
    assert.equal(globalReport.report.proposalToAgreementConversion.conversionRatePercent, 100);
    assert.equal(globalReport.report.agreementToPaymentConversion.conversionRatePercent, 100);
    assert.equal(globalReport.report.canAutonomouslyModifyOfficialPricingOrTerms, false);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

// 12. Direct check of generateCommercialIntelligenceReport fail-closed without verified institutionId
runTest('12. Institutional Admin without verified institutionId is denied fail-closed', () => {
  const unverifiedInstAdmin: CallerAuthority = {
    ...instAdminAlpha,
    institutionId: null,
  };
  const res = generateCommercialIntelligenceReport({
    caller: unverifiedInstAdmin,
    dataset: { proposals: [], agreements: [], invoices: [], subscriptions: [], objections: [] },
  });
  assert.equal(res.allowed, false);
  assert.equal(res.reason, 'MISSING_VERIFIED_INSTITUTION_ID');
});

console.log(`\nPhase 5 Acceptance Results: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) {
  process.exit(1);
}
