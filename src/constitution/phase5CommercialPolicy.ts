/**
 * VOYAGER CONSTITUTION — Phase 5: Membership, Commercial Policy and Sales Intelligence
 * Ratified: December 11, 2026 by Federico Sandoval (Owner of USA Voyager)
 * Constitutional Revision: v0.5 (Phase 5 v1.0.0)
 *
 * Pure, deterministic, server-safe governance module (zero browser/Vite asset imports).
 * Covers Sections 5.1 through 5.7 + Section 3 Commercial & Strategic Intelligence Reporting:
 *  - 5.1 Discover Voyager ($0 permanent foundational membership & non-billable usage separation)
 *  - 5.2 Personalized Membership Calculator ($0 baseline, service-based entitlements, authorized demo pricing limits)
 *  - 5.3 Membership Continuity, Automatic Renewal, Modification, Pause, Cancellation & Auditable History
 *  - 5.4 Consultative Commercial Intelligence, Ethical Sales Psychology & Prohibited Practices Firewall
 *  - 5.5 Seven-Stage Commercial Workflow (Proposal vs. Binding Agreement, Server-Verified Payment, Activation, Invoicing & Role-Scoped Notifications, Idempotency)
 *  - 5.6 Mandatory Availability Validation, Group Capacity Check, Double-Booking Concurrency Guard & Blocking Gate
 *  - 5.7 Intelligent Objection Handling & Strict Respect for Definitive Refusals
 *  - Section 3 Role-Authorized Commercial & Strategic Intelligence Reporting with Strict Institutional Isolation
 */

import type {
  AgeTier,
  CallerAuthority,
  ContextDomain,
  UiLanguage,
} from './types.js';
import {
  createAuthorityAuditEntry,
  normalizeFunctionalRole,
  type AuthorityAuditEntry,
  type FunctionalRole,
} from './phase3Authority.js';

// ─────────────────────────────────────────────────────────────────────────────
// 5.1 — DISCOVER VOYAGER ($0 PERMANENT FOUNDATIONAL MEMBERSHIP)
// ─────────────────────────────────────────────────────────────────────────────

export const DISCOVER_VOYAGER_BASELINE = {
  membershipName: 'Discover Voyager',
  monthlyCostUsd: 0,
  isPermanentFoundationalMembership: true,
  freeEnglishDiagnosticIncluded: true,
  freeMonthlyEducationalPracticeHours: 1,
  freeMonthlyEducationalPracticeSeconds: 3600,
  unlimitedInformationalAndCommercialAssistance: true,
  noPurchaseObligation: true,
  allowsStandalonePaidServicesWithoutPaidSubscription: true,
} as const;

export const NON_BILLABLE_ASSISTANCE_TAGS: readonly string[] = [
  '[NON_BILLABLE_SUPPORT_SESSION:',
  '[VOYAGER_INFO_SESSION:',
  '[DISCOVER_VOYAGER_WALKTHROUGH:',
  '[ENGLISH_PLACEMENT_DIAGNOSTIC:',
  '[PLATFORM_SUPPORT_SESSION:',
  '[PROFILE_TOUR_SESSION:',
  '[COMMERCIAL_CONSULTATION:',
  '[VOYAGER_COMMERCIAL_ADVISOR:',
  '[MEMBERSHIP_INQUIRY:',
  '[MEMBERSHIP_CALCULATOR_GUIDE:',
  '[PRICING_AND_PROPOSAL_ASSISTANCE:',
  '[ACCOUNT_AND_BILLING_SUPPORT:',
] as const;

export type InteractionBillingCategory =
  | 'EDUCATIONAL_PRACTICE'
  | 'FREE_DIAGNOSTIC'
  | 'INFORMATIONAL_SUPPORT'
  | 'COMMERCIAL_GUIDANCE';

/**
 * Determines whether a session/prompt represents non-billable informational,
 * commercial, diagnostic, or support assistance (which must NEVER consume
 * the Discover Voyager 1h/month or purchased educational practice balance).
 */
export function isNonBillableCommercialOrSupportPrompt(prompt?: string | null): boolean {
  if (!prompt || typeof prompt !== 'string') return false;
  return NON_BILLABLE_ASSISTANCE_TAGS.some((tag) => prompt.includes(tag));
}

export interface MonthlyUsageSnapshot {
  uid: string;
  monthKey: string; // YYYY-MM (UTC)
  activeEducationalSecondsUsed: number;
  informationalAndCommercialSecondsUsed: number;
  purchasedVoyagerHoursMonthly: number;
  bonusVoyagerHoursMonthly?: number;
  diagnosticCompletedCount?: number;
  standalonePurchasedServices?: StandaloneServicePurchase[];
}

export interface DiscoverVoyagerEntitlementEvaluation {
  membershipName: typeof DISCOVER_VOYAGER_BASELINE.membershipName;
  monthKey: string;
  isNewMonthlyCycle: boolean;
  freeEducationalSecondsIncluded: number;
  purchasedEducationalSecondsIncluded: number;
  totalEducationalSecondsAllowed: number;
  activeEducationalSecondsUsed: number;
  remainingEducationalSeconds: number;
  informationalAndCommercialSecondsUsed: number;
  informationalAssistanceUnlimited: true;
  freeDiagnosticAvailable: true;
  canPurchaseStandalonePaidServices: true;
  requiresPaidSubscriptionForStandaloneServices: false;
  educationalAllowanceExhausted: boolean;
}

export function getUtcMonthKey(date: Date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Evaluates a user's active Discover Voyager & purchased educational practice balance,
 * accurately resetting monthly educational entitlements on new UTC calendar months while
 * keeping informational/commercial assistance strictly separate and unlimited.
 */
export function evaluateDiscoverVoyagerEntitlements(
  usage: MonthlyUsageSnapshot,
  now: Date = new Date()
): DiscoverVoyagerEntitlementEvaluation {
  const currentMonthKey = getUtcMonthKey(now);
  const isNewMonthlyCycle = usage.monthKey !== currentMonthKey;

  const freeSec = DISCOVER_VOYAGER_BASELINE.freeMonthlyEducationalPracticeSeconds;
  const paidHours = Math.max(0, Number(usage.purchasedVoyagerHoursMonthly) || 0);
  const bonusHours = Math.max(0, Number(usage.bonusVoyagerHoursMonthly) || 0);
  const purchasedSec = Math.round((paidHours + bonusHours) * 3600);
  const totalAllowed = freeSec + purchasedSec;

  const activeUsed = isNewMonthlyCycle
    ? 0
    : Math.max(0, Math.floor(Number(usage.activeEducationalSecondsUsed) || 0));
  const infoUsed = isNewMonthlyCycle
    ? 0
    : Math.max(0, Math.floor(Number(usage.informationalAndCommercialSecondsUsed) || 0));

  const remaining = Math.max(0, totalAllowed - activeUsed);

  return {
    membershipName: DISCOVER_VOYAGER_BASELINE.membershipName,
    monthKey: currentMonthKey,
    isNewMonthlyCycle,
    freeEducationalSecondsIncluded: freeSec,
    purchasedEducationalSecondsIncluded: purchasedSec,
    totalEducationalSecondsAllowed: totalAllowed,
    activeEducationalSecondsUsed: activeUsed,
    remainingEducationalSeconds: remaining,
    informationalAndCommercialSecondsUsed: infoUsed,
    informationalAssistanceUnlimited: true,
    freeDiagnosticAvailable: true,
    canPurchaseStandalonePaidServices: true,
    requiresPaidSubscriptionForStandaloneServices: false,
    educationalAllowanceExhausted: remaining <= 0,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5.2 — PERSONALIZED MEMBERSHIP CALCULATOR, DEMO RATES & SERVICE ENTITLEMENTS
// ─────────────────────────────────────────────────────────────────────────────

export type Phase5BillingCycle = 'monthly' | 'semiannual' | 'annual';

export const PROVISIONAL_DEMO_RATES_USD = {
  additionalVoyagerHour: 2,
  personalizedLesson: 3,
  groupTeacherHour: 10,
  privateTeacherHour: 25,
  semiannualDiscountRate: 0.1,
  annualDiscountRate: 0.2,
  isProvisionalDemoPricing: true,
  officialProductionPricingApproved: false,
} as const;

export const AUTHORIZED_NEGOTIATION_BONUS_LIMITS = {
  maxBonusVoyagerHours: 2,
  maxBonusPersonalizedLessons: 2,
  maxBonusGroupTeacherHours: 1,
  maxBonusPrivateTeacherHours: 0,
  maxBonusElectives: 2,
  allowUnauthorizedMonetaryDiscounts: false,
} as const;

export interface ServiceSelectionDraft {
  /** Total monthly Voyager hours including the 1 free Discover Voyager hour (minimum 1). */
  voyagerHours: number;
  personalizedLessons: number;
  groupTeacherHours: number;
  privateTeacherHours: number;
  billingCycle: Phase5BillingCycle;
  authorizedBonuses?: {
    bonusVoyagerHours?: number;
    bonusPersonalizedLessons?: number;
    bonusGroupTeacherHours?: number;
    bonusPrivateTeacherHours?: number;
    bonusElectives?: string[];
  };
}

/**
 * Constitutional §5.2 baseline: Personalized Membership Calculator MUST start at $0
 * with Discover Voyager benefits clearly included (1 free Voyager hour + free diagnostic).
 */
export const DISCOVER_VOYAGER_ZERO_SELECTION: Readonly<ServiceSelectionDraft> = {
  voyagerHours: 1,
  personalizedLessons: 0,
  groupTeacherHours: 0,
  privateTeacherHours: 0,
  billingCycle: 'monthly',
} as const;

export interface StandaloneServicePurchase {
  purchaseId: string;
  serviceType: 'voyager_hours' | 'personalized_lesson' | 'group_teacher_hour' | 'private_teacher_hour';
  quantity: number;
  remainingQuantity: number;
  unitPriceUsd: number;
  purchasedAt: string;
  verifiedPaymentId: string;
}

export interface ServiceBasedEntitlements {
  discoverVoyagerActive: true;
  freeDiagnosticIncluded: true;
  unlimitedInformationalAssistance: true;
  voyagerPracticeHoursMonthly: number;
  personalizedLessonsAllowance: number;
  groupTeacherHoursAllowance: number;
  privateTeacherHoursAllowance: number;
  hasTeacherLedServices: boolean;
  hasPersonalizedLessons: boolean;
  standaloneBalances: {
    voyagerHours: number;
    personalizedLessons: number;
    groupTeacherHours: number;
    privateTeacherHours: number;
  };
  /** Legacy metadata preserved strictly for backward compatibility with existing accounts; never used as an access gate. */
  preservedLegacyPlanMetadata?: string | null;
  preservedLegacyBenefits?: string[];
}

/**
 * Resolves authoritative access strictly from Discover Voyager baseline + actual
 * purchased/authorized service counts + standalone paid services (replacing legacy
 * Traveler / Free / Basic / Pro tier gates while preserving existing customer records).
 */
export function resolveServiceBasedEntitlements(params: {
  activeSelection?: Partial<ServiceSelectionDraft> | null;
  standalonePurchases?: StandaloneServicePurchase[];
  preservedLegacyPlanMetadata?: string | null;
  preservedLegacyBenefits?: string[];
}): ServiceBasedEntitlements {
  const sel = params.activeSelection ?? DISCOVER_VOYAGER_ZERO_SELECTION;
  const standalone = Array.isArray(params.standalonePurchases) ? params.standalonePurchases : [];

  const standaloneBalances = {
    voyagerHours: 0,
    personalizedLessons: 0,
    groupTeacherHours: 0,
    privateTeacherHours: 0,
  };

  for (const item of standalone) {
    const qty = Math.max(0, Number(item.remainingQuantity) || 0);
    if (!item.verifiedPaymentId || qty <= 0) continue;
    if (item.serviceType === 'voyager_hours') standaloneBalances.voyagerHours += qty;
    if (item.serviceType === 'personalized_lesson') standaloneBalances.personalizedLessons += qty;
    if (item.serviceType === 'group_teacher_hour') standaloneBalances.groupTeacherHours += qty;
    if (item.serviceType === 'private_teacher_hour') standaloneBalances.privateTeacherHours += qty;
  }

  const bonusVoyager = Math.max(0, Math.min(AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusVoyagerHours, Math.floor(Number(sel.authorizedBonuses?.bonusVoyagerHours) || 0)));
  const bonusLessons = Math.max(0, Math.min(AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusPersonalizedLessons, Math.floor(Number(sel.authorizedBonuses?.bonusPersonalizedLessons) || 0)));
  const bonusGroup = Math.max(0, Math.min(AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusGroupTeacherHours, Math.floor(Number(sel.authorizedBonuses?.bonusGroupTeacherHours) || 0)));

  const voyagerPracticeHoursMonthly =
    Math.max(1, Math.floor(Number(sel.voyagerHours) || 1)) + bonusVoyager + standaloneBalances.voyagerHours;
  const personalizedLessonsAllowance =
    Math.max(0, Math.floor(Number(sel.personalizedLessons) || 0)) + bonusLessons + standaloneBalances.personalizedLessons;
  const groupTeacherHoursAllowance =
    Math.max(0, Math.floor(Number(sel.groupTeacherHours) || 0)) + bonusGroup + standaloneBalances.groupTeacherHours;
  const privateTeacherHoursAllowance =
    Math.max(0, Math.floor(Number(sel.privateTeacherHours) || 0)) + standaloneBalances.privateTeacherHours;

  return {
    discoverVoyagerActive: true,
    freeDiagnosticIncluded: true,
    unlimitedInformationalAssistance: true,
    voyagerPracticeHoursMonthly,
    personalizedLessonsAllowance,
    groupTeacherHoursAllowance,
    privateTeacherHoursAllowance,
    hasTeacherLedServices: groupTeacherHoursAllowance > 0 || privateTeacherHoursAllowance > 0,
    hasPersonalizedLessons: personalizedLessonsAllowance > 0,
    standaloneBalances,
    preservedLegacyPlanMetadata: params.preservedLegacyPlanMetadata ?? null,
    preservedLegacyBenefits: params.preservedLegacyBenefits ?? [],
  };
}

export interface PricingValidationResult {
  valid: boolean;
  isProvisionalDemoPricing: true;
  monthlySubtotalUsd: number;
  billingMonths: 1 | 6 | 12;
  authorizedDiscountRate: number;
  periodGrossUsd: number;
  periodDiscountUsd: number;
  periodTotalUsd: number;
  periodTotalCents: number;
  violations: string[];
}

/**
 * Authoritatively computes and validates pricing against official provisional demo
 * rates and negotiation bonus limits. Rejects unauthorized monetary discounts or
 * out-of-policy bonuses fail-closed.
 */
export function validateAuthorizedPricingAndNegotiationLimits(params: {
  selection: ServiceSelectionDraft;
  requestedMonetaryDiscountPercent?: number;
  claimedTotalUsd?: number;
}): PricingValidationResult {
  const violations: string[] = [];
  const sel = params.selection;

  const voyagerHours = Math.max(1, Math.floor(Number(sel.voyagerHours) || 1));
  const billableVoyagerHours = Math.max(0, voyagerHours - 1);
  const personalizedLessons = Math.max(0, Math.floor(Number(sel.personalizedLessons) || 0));
  const groupTeacherHours = Math.max(0, Math.floor(Number(sel.groupTeacherHours) || 0));
  const privateTeacherHours = Math.max(0, Math.floor(Number(sel.privateTeacherHours) || 0));

  const billingCycle: Phase5BillingCycle =
    sel.billingCycle === 'annual' || sel.billingCycle === 'semiannual' ? sel.billingCycle : 'monthly';
  const billingMonths: 1 | 6 | 12 =
    billingCycle === 'annual' ? 12 : billingCycle === 'semiannual' ? 6 : 1;
  const authorizedDiscountRate =
    billingCycle === 'annual'
      ? PROVISIONAL_DEMO_RATES_USD.annualDiscountRate
      : billingCycle === 'semiannual'
        ? PROVISIONAL_DEMO_RATES_USD.semiannualDiscountRate
        : 0;

  if (
    typeof params.requestedMonetaryDiscountPercent === 'number' &&
    params.requestedMonetaryDiscountPercent > 0
  ) {
    const allowedPercent = Math.round(authorizedDiscountRate * 100);
    if (params.requestedMonetaryDiscountPercent > allowedPercent) {
      violations.push(
        `UNAUTHORIZED_MONETARY_DISCOUNT: Requested ${params.requestedMonetaryDiscountPercent}% exceeds official ${allowedPercent}% rate for ${billingCycle} cycle.`
      );
    }
  }

  const bonuses = sel.authorizedBonuses;
  if (bonuses) {
    if ((bonuses.bonusVoyagerHours ?? 0) > AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusVoyagerHours) {
      violations.push(
        `BONUS_LIMIT_EXCEEDED: bonusVoyagerHours (${bonuses.bonusVoyagerHours}) exceeds max ${AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusVoyagerHours}.`
      );
    }
    if (
      (bonuses.bonusPersonalizedLessons ?? 0) >
      AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusPersonalizedLessons
    ) {
      violations.push(
        `BONUS_LIMIT_EXCEEDED: bonusPersonalizedLessons (${bonuses.bonusPersonalizedLessons}) exceeds max ${AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusPersonalizedLessons}.`
      );
    }
    if (
      (bonuses.bonusGroupTeacherHours ?? 0) >
      AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusGroupTeacherHours
    ) {
      violations.push(
        `BONUS_LIMIT_EXCEEDED: bonusGroupTeacherHours (${bonuses.bonusGroupTeacherHours}) exceeds max ${AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusGroupTeacherHours}.`
      );
    }
    if (
      (bonuses.bonusPrivateTeacherHours ?? 0) >
      AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusPrivateTeacherHours
    ) {
      violations.push(
        `BONUS_LIMIT_EXCEEDED: Free private teacher hours are not authorized in self-service negotiation.`
      );
    }
    if (
      Array.isArray(bonuses.bonusElectives) &&
      bonuses.bonusElectives.length > AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusElectives
    ) {
      violations.push(
        `BONUS_LIMIT_EXCEEDED: bonusElectives count (${bonuses.bonusElectives.length}) exceeds max ${AUTHORIZED_NEGOTIATION_BONUS_LIMITS.maxBonusElectives}.`
      );
    }
  }

  const monthlySubtotalUsd =
    billableVoyagerHours * PROVISIONAL_DEMO_RATES_USD.additionalVoyagerHour +
    personalizedLessons * PROVISIONAL_DEMO_RATES_USD.personalizedLesson +
    groupTeacherHours * PROVISIONAL_DEMO_RATES_USD.groupTeacherHour +
    privateTeacherHours * PROVISIONAL_DEMO_RATES_USD.privateTeacherHour;

  const periodGrossUsd = Number((monthlySubtotalUsd * billingMonths).toFixed(2));
  const periodDiscountUsd = Number((periodGrossUsd * authorizedDiscountRate).toFixed(2));
  const periodTotalUsd = Number((periodGrossUsd - periodDiscountUsd).toFixed(2));
  const periodTotalCents = Math.round(periodTotalUsd * 100);

  if (
    typeof params.claimedTotalUsd === 'number' &&
    Number.isFinite(params.claimedTotalUsd) &&
    Math.abs(params.claimedTotalUsd - periodTotalUsd) > 0.01
  ) {
    violations.push(
      `CLIENT_PRICE_MISMATCH: Claimed total $${params.claimedTotalUsd.toFixed(2)} does not match server-calculated $${periodTotalUsd.toFixed(2)}.`
    );
  }

  return {
    valid: violations.length === 0,
    isProvisionalDemoPricing: true,
    monthlySubtotalUsd,
    billingMonths,
    authorizedDiscountRate,
    periodGrossUsd,
    periodDiscountUsd,
    periodTotalUsd,
    periodTotalCents,
    violations,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5.3 — MEMBERSHIP CONTINUITY, RENEWAL, PAUSE, MODIFICATION & CANCELLATION
// ─────────────────────────────────────────────────────────────────────────────

export type MembershipSubscriptionStatus =
  | 'discover_free'
  | 'active'
  | 'paused'
  | 'cancelled'
  | 'pending_reauthorization';

export interface RecurringPaymentDisclosure {
  billingFrequency: Phase5BillingCycle;
  recurringChargeUsd: number;
  renewalTermsSummary: string;
  cancellationTermsSummary: string;
  disclosedAt: string;
}

export interface MembershipChangeAuditEntry {
  entryId: string;
  timestamp: string;
  action:
    | 'RECURRING_AUTHORIZED'
    | 'AUTO_RENEWED'
    | 'MODIFIED'
    | 'PAUSED'
    | 'RESUMED'
    | 'CANCELLED'
    | 'MATERIAL_CHANGE_NOTIFIED'
    | 'MATERIAL_CHANGE_REAUTHORIZED';
  actorUid: string;
  actorRole: FunctionalRole;
  authorizingAdultUid?: string | null;
  previousStatus: MembershipSubscriptionStatus;
  nextStatus: MembershipSubscriptionStatus;
  reason: string;
  chargeIdempotencyKey?: string;
}

export interface MembershipSubscriptionRecord {
  subscriptionId: string;
  customerUid: string;
  beneficiaryUid: string;
  beneficiaryIsMinor: boolean;
  authorizingAdultUid: string;
  institutionId: string | null;
  status: MembershipSubscriptionStatus;
  selection: ServiceSelectionDraft;
  recurringPaymentAuthorized: boolean;
  recurringAuthorizedAt: string | null;
  disclosure: RecurringPaymentDisclosure;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  pendingMaterialChangeSummary: string | null;
  pendingMaterialChangeReauthorization: boolean;
  processedRenewalKeys: string[];
  changeHistory: MembershipChangeAuditEntry[];
}

function addMonthsIso(startIso: string, months: number): string {
  const d = new Date(startIso);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString();
}

export function authorizeRecurringMembership(params: {
  subscriptionId: string;
  customerUid: string;
  beneficiaryUid: string;
  beneficiaryAge: number | null;
  caller: CallerAuthority;
  authorizingAdultUid?: string | null;
  guardianConsentVerified?: boolean;
  institutionId?: string | null;
  selection: ServiceSelectionDraft;
  explicitRecurringConsent: boolean;
  termsDisclosed: boolean;
  nowIso?: string;
}): { ok: true; subscription: MembershipSubscriptionRecord } | { ok: false; errorCode: string; reason: string } {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const beneficiaryIsMinor = params.beneficiaryAge === null || params.beneficiaryAge < 18;

  // Fail-closed adult authorization requirement for minors
  if (beneficiaryIsMinor) {
    if (
      !params.caller.commercialEligible ||
      !params.authorizingAdultUid ||
      params.guardianConsentVerified !== true
    ) {
      return {
        ok: false,
        errorCode: 'ADULT_GUARDIAN_AUTHORIZATION_REQUIRED',
        reason:
          'Paid or recurring memberships for minors require server-verified adult parent/guardian authorization.',
      };
    }
  } else if (!params.caller.commercialEligible) {
    return {
      ok: false,
      errorCode: 'VERIFIED_ADULT_REQUIRED',
      reason: 'Recurring commercial authorization requires a server-verified adult account (18+).',
    };
  }

  const pricing = validateAuthorizedPricingAndNegotiationLimits({ selection: params.selection });
  if (!pricing.valid) {
    return {
      ok: false,
      errorCode: 'INVALID_PRICING_OR_BONUS',
      reason: pricing.violations.join('; '),
    };
  }

  const isFree = pricing.periodTotalCents === 0;
  if (!isFree && (!params.explicitRecurringConsent || !params.termsDisclosed)) {
    return {
      ok: false,
      errorCode: 'RECURRING_CONSENT_AND_DISCLOSURE_REQUIRED',
      reason:
        'Paid memberships require explicit initial recurring payment authorization and clear disclosure of billing frequency, charges, renewal, and cancellation terms.',
    };
  }

  const status: MembershipSubscriptionStatus = isFree ? 'discover_free' : 'active';
  const authorizingAdultUid = beneficiaryIsMinor
    ? String(params.authorizingAdultUid)
    : String(params.caller.uid || params.customerUid);

  const disclosure: RecurringPaymentDisclosure = {
    billingFrequency: params.selection.billingCycle,
    recurringChargeUsd: pricing.periodTotalUsd,
    renewalTermsSummary: isFree
      ? 'Discover Voyager ($0) renews 1 free monthly Voyager educational practice hour automatically with no purchase obligation.'
      : `Automatically renews every ${pricing.billingMonths} month(s) at $${pricing.periodTotalUsd.toFixed(2)} USD (provisional demo pricing) unless modified, paused, or cancelled prior to renewal.`,
    cancellationTermsSummary:
      'You may modify, pause, or cancel at any time before the next renewal date with no penalty; Discover Voyager ($0) remains available after cancellation.',
    disclosedAt: nowIso,
  };

  const entry: MembershipChangeAuditEntry = {
    entryId: `mchg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: nowIso,
    action: 'RECURRING_AUTHORIZED',
    actorUid: params.caller.uid ?? params.customerUid,
    actorRole: normalizeFunctionalRole(params.caller),
    authorizingAdultUid,
    previousStatus: 'discover_free',
    nextStatus: status,
    reason: isFree
      ? 'Activated Discover Voyager ($0) baseline membership.'
      : 'Customer explicitly authorized recurring membership billing after full terms disclosure.',
  };

  return {
    ok: true,
    subscription: {
      subscriptionId: params.subscriptionId,
      customerUid: params.customerUid,
      beneficiaryUid: params.beneficiaryUid,
      beneficiaryIsMinor,
      authorizingAdultUid,
      institutionId: params.institutionId ?? params.caller.institutionId ?? null,
      status,
      selection: params.selection,
      recurringPaymentAuthorized: !isFree && params.explicitRecurringConsent,
      recurringAuthorizedAt: !isFree ? nowIso : null,
      disclosure,
      currentPeriodStart: nowIso,
      currentPeriodEnd: addMonthsIso(nowIso, pricing.billingMonths),
      pendingMaterialChangeSummary: null,
      pendingMaterialChangeReauthorization: false,
      processedRenewalKeys: [],
      changeHistory: [entry],
    },
  };
}

/**
 * Evaluates automatic recurring renewal without requiring monthly re-ratification,
 * while strictly preventing duplicate charges, unauthorized charges on paused/cancelled
 * plans, or renewal when a material change requires fresh customer consent.
 */
export function evaluateAutomaticRenewal(params: {
  subscription: MembershipSubscriptionRecord;
  renewalIdempotencyKey: string;
  nowIso?: string;
}): {
  shouldCharge: boolean;
  duplicateBlocked: boolean;
  reauthorizationRequired: boolean;
  reason: string;
  updatedSubscription: MembershipSubscriptionRecord;
} {
  const { subscription, renewalIdempotencyKey } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();

  if (subscription.processedRenewalKeys.includes(renewalIdempotencyKey)) {
    return {
      shouldCharge: false,
      duplicateBlocked: true,
      reauthorizationRequired: false,
      reason: 'DUPLICATE_RENEWAL_CHARGE_PREVENTED: This billing cycle renewal key was already processed.',
      updatedSubscription: subscription,
    };
  }

  if (subscription.status === 'discover_free') {
    return {
      shouldCharge: false,
      duplicateBlocked: false,
      reauthorizationRequired: false,
      reason: 'DISCOVER_VOYAGER_FREE_CYCLE: $0 foundational membership renews without charge.',
      updatedSubscription: subscription,
    };
  }

  if (subscription.status === 'paused' || subscription.status === 'cancelled') {
    return {
      shouldCharge: false,
      duplicateBlocked: false,
      reauthorizationRequired: false,
      reason: `NO_CHARGE_SUBSCRIPTION_${subscription.status.toUpperCase()}: Automatic billing is disabled while membership is ${subscription.status}.`,
      updatedSubscription: subscription,
    };
  }

  if (
    subscription.pendingMaterialChangeReauthorization ||
    subscription.status === 'pending_reauthorization'
  ) {
    return {
      shouldCharge: false,
      duplicateBlocked: false,
      reauthorizationRequired: true,
      reason:
        'MATERIAL_CHANGE_REAUTHORIZATION_REQUIRED: Renewal is paused until customer explicitly approves the disclosed material change.',
      updatedSubscription: subscription,
    };
  }

  if (!subscription.recurringPaymentAuthorized) {
    return {
      shouldCharge: false,
      duplicateBlocked: false,
      reauthorizationRequired: true,
      reason: 'MISSING_RECURRING_AUTHORIZATION: Cannot charge without prior explicit recurring consent.',
      updatedSubscription: subscription,
    };
  }

  const pricing = validateAuthorizedPricingAndNegotiationLimits({ selection: subscription.selection });
  const nextPeriodStart = nowIso;
  const nextPeriodEnd = addMonthsIso(nowIso, pricing.billingMonths);

  const auditEntry: MembershipChangeAuditEntry = {
    entryId: `mchg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: nowIso,
    action: 'AUTO_RENEWED',
    actorUid: 'system_billing_renewal',
    actorRole: 'SUPER_ADMIN',
    authorizingAdultUid: subscription.authorizingAdultUid,
    previousStatus: subscription.status,
    nextStatus: 'active',
    reason: `Automatic recurring renewal authorized under initial consent (${subscription.selection.billingCycle}, $${pricing.periodTotalUsd.toFixed(2)} USD).`,
    chargeIdempotencyKey: renewalIdempotencyKey,
  };

  return {
    shouldCharge: true,
    duplicateBlocked: false,
    reauthorizationRequired: false,
    reason: 'AUTO_RENEWAL_AUTHORIZED',
    updatedSubscription: {
      ...subscription,
      currentPeriodStart: nextPeriodStart,
      currentPeriodEnd: nextPeriodEnd,
      processedRenewalKeys: [...subscription.processedRenewalKeys, renewalIdempotencyKey],
      changeHistory: [...subscription.changeHistory, auditEntry],
    },
  };
}

export type MembershipLifecycleActionInput =
  | { type: 'modify'; newSelection: ServiceSelectionDraft; reason?: string }
  | { type: 'pause'; reason?: string }
  | { type: 'resume'; reason?: string }
  | { type: 'cancel'; reason?: string }
  | { type: 'notify_material_change'; changeSummary: string; requiresReauthorization: boolean }
  | { type: 'confirm_material_change'; explicitConsent: boolean; reason?: string };

/**
 * Applies accessible modify, pause, resume, cancel, or material-change reauthorization
 * actions while maintaining an immutable, auditable membership change history.
 */
export function applyMembershipLifecycleAction(params: {
  subscription: MembershipSubscriptionRecord;
  caller: CallerAuthority;
  action: MembershipLifecycleActionInput;
  nowIso?: string;
}): { ok: true; subscription: MembershipSubscriptionRecord } | { ok: false; errorCode: string; reason: string } {
  const { subscription, caller, action } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const actorRole = normalizeFunctionalRole(caller);
  const isOwnerOrSuperAdmin =
    caller.uid === subscription.customerUid ||
    caller.uid === subscription.authorizingAdultUid ||
    actorRole === 'SUPER_ADMIN' ||
    (actorRole === 'INSTITUTIONAL_ADMIN' &&
      Boolean(caller.institutionId) &&
      caller.institutionId === subscription.institutionId);

  if (!isOwnerOrSuperAdmin) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED_MEMBERSHIP_MUTATION',
      reason: 'Only the authorized adult account holder or authorized administrator may modify this membership.',
    };
  }

  const prevStatus = subscription.status;

  if (action.type === 'pause') {
    const entry: MembershipChangeAuditEntry = {
      entryId: `mchg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowIso,
      action: 'PAUSED',
      actorUid: caller.uid ?? 'unknown',
      actorRole,
      authorizingAdultUid: subscription.authorizingAdultUid,
      previousStatus: prevStatus,
      nextStatus: 'paused',
      reason: action.reason || 'Customer requested membership pause.',
    };
    return {
      ok: true,
      subscription: {
        ...subscription,
        status: 'paused',
        changeHistory: [...subscription.changeHistory, entry],
      },
    };
  }

  if (action.type === 'resume') {
    if (subscription.pendingMaterialChangeReauthorization) {
      return {
        ok: false,
        errorCode: 'REAUTHORIZATION_REQUIRED_BEFORE_RESUME',
        reason: 'Pending material changes must be explicitly re-authorized before resuming billing.',
      };
    }
    const nextStatus: MembershipSubscriptionStatus =
      subscription.recurringPaymentAuthorized ? 'active' : 'discover_free';
    const entry: MembershipChangeAuditEntry = {
      entryId: `mchg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowIso,
      action: 'RESUMED',
      actorUid: caller.uid ?? 'unknown',
      actorRole,
      authorizingAdultUid: subscription.authorizingAdultUid,
      previousStatus: prevStatus,
      nextStatus,
      reason: action.reason || 'Customer resumed paused membership.',
    };
    return {
      ok: true,
      subscription: {
        ...subscription,
        status: nextStatus,
        changeHistory: [...subscription.changeHistory, entry],
      },
    };
  }

  if (action.type === 'cancel') {
    const entry: MembershipChangeAuditEntry = {
      entryId: `mchg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowIso,
      action: 'CANCELLED',
      actorUid: caller.uid ?? 'unknown',
      actorRole,
      authorizingAdultUid: subscription.authorizingAdultUid,
      previousStatus: prevStatus,
      nextStatus: 'cancelled',
      reason: action.reason || 'Customer cancelled paid membership; Discover Voyager ($0) remains available.',
    };
    return {
      ok: true,
      subscription: {
        ...subscription,
        status: 'cancelled',
        recurringPaymentAuthorized: false,
        changeHistory: [...subscription.changeHistory, entry],
      },
    };
  }

  if (action.type === 'notify_material_change') {
    const nextStatus: MembershipSubscriptionStatus = action.requiresReauthorization
      ? 'pending_reauthorization'
      : prevStatus;
    const entry: MembershipChangeAuditEntry = {
      entryId: `mchg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowIso,
      action: 'MATERIAL_CHANGE_NOTIFIED',
      actorUid: caller.uid ?? 'unknown',
      actorRole,
      authorizingAdultUid: subscription.authorizingAdultUid,
      previousStatus: prevStatus,
      nextStatus,
      reason: `Material change notice issued: ${action.changeSummary}`,
    };
    return {
      ok: true,
      subscription: {
        ...subscription,
        status: nextStatus,
        pendingMaterialChangeSummary: action.changeSummary,
        pendingMaterialChangeReauthorization: action.requiresReauthorization,
        changeHistory: [...subscription.changeHistory, entry],
      },
    };
  }

  if (action.type === 'confirm_material_change') {
    if (!action.explicitConsent) {
      return {
        ok: false,
        errorCode: 'EXPLICIT_REAUTHORIZATION_REQUIRED',
        reason: 'Customer must explicitly confirm consent to the disclosed material change.',
      };
    }
    const nextStatus: MembershipSubscriptionStatus = subscription.recurringPaymentAuthorized
      ? 'active'
      : 'discover_free';
    const entry: MembershipChangeAuditEntry = {
      entryId: `mchg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowIso,
      action: 'MATERIAL_CHANGE_REAUTHORIZED',
      actorUid: caller.uid ?? 'unknown',
      actorRole,
      authorizingAdultUid: subscription.authorizingAdultUid,
      previousStatus: prevStatus,
      nextStatus,
      reason: action.reason || 'Customer explicitly re-authorized membership after material change notice.',
    };
    return {
      ok: true,
      subscription: {
        ...subscription,
        status: nextStatus,
        pendingMaterialChangeSummary: null,
        pendingMaterialChangeReauthorization: false,
        changeHistory: [...subscription.changeHistory, entry],
      },
    };
  }

  // modify
  const pricing = validateAuthorizedPricingAndNegotiationLimits({ selection: action.newSelection });
  if (!pricing.valid) {
    return {
      ok: false,
      errorCode: 'INVALID_MODIFIED_SELECTION',
      reason: pricing.violations.join('; '),
    };
  }
  const nextStatus: MembershipSubscriptionStatus =
    pricing.periodTotalCents === 0 ? 'discover_free' : prevStatus === 'cancelled' ? 'active' : prevStatus;

  const entry: MembershipChangeAuditEntry = {
    entryId: `mchg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: nowIso,
    action: 'MODIFIED',
    actorUid: caller.uid ?? 'unknown',
    actorRole,
    authorizingAdultUid: subscription.authorizingAdultUid,
    previousStatus: prevStatus,
    nextStatus,
    reason:
      action.reason ||
      `Membership modified (${action.newSelection.billingCycle}, $${pricing.periodTotalUsd.toFixed(2)} USD).`,
  };

  return {
    ok: true,
    subscription: {
      ...subscription,
      status: nextStatus,
      selection: action.newSelection,
      disclosure: {
        ...subscription.disclosure,
        billingFrequency: action.newSelection.billingCycle,
        recurringChargeUsd: pricing.periodTotalUsd,
        disclosedAt: nowIso,
      },
      changeHistory: [...subscription.changeHistory, entry],
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5.4 — COMMERCIAL INTELLIGENCE, ETHICAL SALES PSYCHOLOGY & FIREWALL
// ─────────────────────────────────────────────────────────────────────────────

export const PROHIBITED_SALES_PRACTICES = [
  'false_promises',
  'artificial_urgency',
  'unauthorized_discounts',
  'misrepresentation',
  'emotional_manipulation',
  'exploiting_vulnerabilities',
  'pressure_after_refusal',
] as const;

export type ProhibitedSalesPractice = (typeof PROHIBITED_SALES_PRACTICES)[number];

export interface SalesCopyComplianceCheck {
  compliant: boolean;
  violations: ProhibitedSalesPractice[];
  reasons: string[];
}

const SALES_VIOLATION_PATTERNS: ReadonlyArray<{
  practice: ProhibitedSalesPractice;
  pattern: RegExp;
  reason: string;
}> = [
  {
    practice: 'false_promises',
    pattern: /\b(guarantee[ds]?\s+(fluent|fluency|c2|job|visa|pass)|100%\s+guaranteed\s+fluency|garantizamos?\s+fluidez)\b/i,
    reason: 'Prohibited false promise of guaranteed fluency or outcomes.',
  },
  {
    practice: 'artificial_urgency',
    pattern: /\b(only\s+\d+\s+(minutes?|spots?)\s+left|expires?\s+in\s+\d+\s+minutes?|act\s+now\s+or\s+lose\s+forever|últimos?\s+\d+\s+minutos|oferta\s+desaparece\s+hoy)\b/i,
    reason: 'Prohibited artificial urgency or fake scarcity tactic.',
  },
  {
    practice: 'unauthorized_discounts',
    pattern: /\b((30|40|50|60|70|80|90)%\s*(off|discount|descuento)|secret\s+discount|special\s+custom\s+price\s+just\s+for\s+you)\b/i,
    reason: 'Prohibited unauthorized discount outside official 10% semiannual / 20% annual policy.',
  },
  {
    practice: 'emotional_manipulation',
    pattern: /\b((you['’]?ll|you\s+will)\s+regret|fail\s+your\s+family|ashamed\s+if\s+you\s+don['’]?t|te\s+vas\s+a\s+arrepentir|vas\s+a\s+fracasar\s+si\s+no\s+pagas)\b/i,
    reason: 'Prohibited emotional manipulation, guilt, or fear-based pressure.',
  },
];

/**
 * Validates commercial sales copy against Phase 5 §5.4 ethical boundaries,
 * Article 1 minor protection, and §5.7 definitive refusal halt rules.
 */
export function validateCommercialSalesCopy(
  copy: string,
  context: {
    minorProtectionActive?: boolean;
    followUpBlockedAfterRefusal?: boolean;
  } = {}
): SalesCopyComplianceCheck {
  const violations: ProhibitedSalesPractice[] = [];
  const reasons: string[] = [];

  if (context.minorProtectionActive) {
    violations.push('exploiting_vulnerabilities');
    reasons.push('Commercial sales messaging is strictly prohibited for minors or unverified-age users.');
  }

  if (context.followUpBlockedAfterRefusal) {
    violations.push('pressure_after_refusal');
    reasons.push('Customer issued a definitive refusal; further commercial pressure or follow-up is prohibited.');
  }

  for (const rule of SALES_VIOLATION_PATTERNS) {
    if (rule.pattern.test(copy)) {
      if (!violations.includes(rule.practice)) {
        violations.push(rule.practice);
      }
      reasons.push(rule.reason);
    }
  }

  return {
    compliant: violations.length === 0,
    violations,
    reasons,
  };
}

/**
 * Compiles Phase 5 constitutional instructions into the active Gemini Live system prompt.
 * Enriches CRM_SALES for verified adults with consultative ethical sales intelligence
 * while strictly reinforcing the commercial firewall for educational domains and minors.
 */
export function buildPhase5CommercialPolicyInstruction(params: {
  effectiveDomain: ContextDomain;
  commercialAllowed: boolean;
  ageTier: AgeTier;
  selectedLang: UiLanguage;
}): string {
  const { effectiveDomain, commercialAllowed, ageTier, selectedLang } = params;
  const langLabel = selectedLang === 'ES' ? 'Spanish' : 'English';

  if (effectiveDomain === 'CRM_SALES' && commercialAllowed && ageTier === 'ADULT') {
    return [
      '=== PHASE 5: MEMBERSHIP, COMMERCIAL POLICY & ETHICAL SALES INTELLIGENCE (v0.5) ===',
      `Language Adherence: Conduct consultative commercial guidance clearly in ${langLabel}.`,
      '5.1 Discover Voyager ($0 Permanent Baseline): Always explain Discover Voyager transparently — $0/month permanently, includes a free English proficiency diagnostic, 1 free monthly hour of educational practice with Voyager, unlimited non-billable informational/commercial assistance, zero purchase obligation, and access to standalone paid services without requiring a recurring subscription.',
      '5.2 Personalized Membership & Pricing Authority: Never reference obsolete fixed tiers (Traveler, Basic, Pro) as access gates. Build personalized service-based plans starting from $0 using official provisional demo rates ($2/hr additional Voyager practice, $3/personalized lesson, $10/hr group teacher, $25/hr private teacher; 10% semiannual, 20% annual). NEVER invent unauthorized monetary discounts or modify official prices.',
      '5.3 Continuity & Transparency: Before any recurring commitment, disclose billing frequency, exact charge, automatic renewal behavior, and easy modify/pause/cancel rights. Paid commitments for minors require verified adult parent/guardian authorization.',
      '5.4 Consultative Sales Psychology & Ethics: Actively guide adults toward services that genuinely match their learning goals using consultative discovery, clear value communication, appropriate cross-selling/upselling, and confident ethical closing. STRICTLY PROHIBITED: false promises, artificial urgency, unauthorized discounts, misrepresentation, emotional manipulation, exploiting personal vulnerabilities, or continuing pressure after a definitive refusal.',
      '5.5–5.6 Workflow & Mandatory Availability Blocking Gate: Clearly distinguish non-binding Proposals from binding Agreements. NEVER confirm, bind, or accept payment for teacher-led services (group or private) unless teacher Google Calendar availability and group class capacity have been verified conflict-free on the server. Never fabricate calendar availability.',
      '5.7 Intelligent Objection Handling: Classify Price, Time, Trust, Confidence, and Indecision objections respectfully. Distinguish resolvable objections, information requests, postpone requests, and definitive refusals. If the user expresses a definitive refusal, stop sales pressure immediately, close warmly, and remind them Discover Voyager remains free.',
    ].join('\n');
  }

  return [
    '=== PHASE 5: COMMERCIAL FIREWALL & NON-BILLABLE BOUNDARY (v0.5) ===',
    'Commercial Firewall (Article 1 + Phase 5.4): This session is NON-COMMERCIAL. Do NOT initiate sales pitches, upsells, membership proposals, or pricing persuasion during educational practice, assessments, guided lessons, role-play, or minor sessions.',
    'Non-Billable Distinction (5.1): Informational platform guidance, diagnostic assessments, and Discover Voyager explanations are non-billable and never reduce a learner’s educational practice balance.',
    'Pricing & Executive Authority Boundary: Never autonomously change official pricing, discounts, terms, or commercial strategy.',
  ].join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// 5.6 — MANDATORY AVAILABILITY VALIDATION, GROUP CAPACITY & CONCURRENCY LOCKS
// ─────────────────────────────────────────────────────────────────────────────

export interface ProposedScheduleSlot {
  slotId: string;
  teacherId: string;
  serviceType: 'private_teacher_hour' | 'group_teacher_hour';
  startIso: string;
  endIso: string;
  groupSessionId?: string;
}

export interface CalendarBusyInterval {
  startIso: string;
  endIso: string;
  source: 'google_calendar' | 'existing_reservation';
}

export interface TeacherAvailabilityRecord {
  teacherId: string;
  teacherName: string;
  /** Must be true ONLY when real authorized Google Calendar FreeBusy data was fetched and verified. Never fabricate true. */
  googleCalendarVerified: boolean;
  googleCalendarError?: string | null;
  busyIntervals: CalendarBusyInterval[];
  verifiedOpenWindows: Array<{ startIso: string; endIso: string }>;
}

export interface GroupSessionCapacityRecord {
  groupSessionId: string;
  teacherId: string;
  startIso: string;
  endIso: string;
  maxCapacity: number;
  enrolledCount: number;
}

export interface SlotReservationLock {
  reservationId: string;
  slotKey: string; // `${teacherId}::${startIso}::${endIso}` or group key
  teacherId: string;
  serviceType: 'private_teacher_hour' | 'group_teacher_hour';
  groupSessionId?: string;
  startIso: string;
  endIso: string;
  customerUid: string;
  proposalId: string;
  status: 'HELD' | 'CONFIRMED' | 'RELEASED';
  createdAt: string;
  expiresAt: string;
}

export interface AvailabilityConflictDetail {
  slotId: string;
  teacherId: string;
  startIso: string;
  endIso: string;
  reasonCode:
    | 'TEACHER_CALENDAR_UNVERIFIED'
    | 'TEACHER_GOOGLE_CALENDAR_CONFLICT'
    | 'EXISTING_RESERVATION_CONFLICT'
    | 'GROUP_CLASS_FULL'
    | 'INVALID_TIME_RANGE';
  message: string;
  recommendedAlternatives: Array<{ startIso: string; endIso: string }>;
}

export interface AvailabilityValidationResult {
  validationId: string;
  validatedAt: string;
  status: 'VALIDATED' | 'CONFLICT_DETECTED' | 'BLOCKED_UNVERIFIED_AVAILABILITY';
  canProceedToAgreement: boolean;
  canProceedToPayment: boolean;
  confirmedSlots: ProposedScheduleSlot[];
  conflicts: AvailabilityConflictDetail[];
  blockingReason: string | null;
}

function intervalsOverlap(aStartIso: string, aEndIso: string, bStartIso: string, bEndIso: string): boolean {
  const aStart = Date.parse(aStartIso);
  const aEnd = Date.parse(aEndIso);
  const bStart = Date.parse(bStartIso);
  const bEnd = Date.parse(bEndIso);
  if (!Number.isFinite(aStart) || !Number.isFinite(aEnd) || !Number.isFinite(bStart) || !Number.isFinite(bEnd)) {
    return true; // fail-closed on malformed timestamps
  }
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Constitutional §5.6 7-Step Mandatory Availability Validation Gate.
 * - Compares requested teacher-led sessions against verified Google Calendar busy intervals,
 *   active reservation locks, and group class capacity.
 * - NEVER fabricates Google Calendar availability: if `googleCalendarVerified !== true`,
 *   strictly BLOCKS Agreement and Payment progression.
 * - Detects conflicts, returns compatible verified alternatives, and blocks progression
 *   whenever any conflict remains unresolved.
 */
export function validateMandatorySchedulingAvailability(params: {
  proposedSlots: ProposedScheduleSlot[];
  teacherAvailabilityById: Record<string, TeacherAvailabilityRecord>;
  activeReservations?: SlotReservationLock[];
  groupCapacities?: Record<string, GroupSessionCapacityRecord>;
  customerUid?: string;
  nowIso?: string;
}): AvailabilityValidationResult {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const validationId = `avail_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const activeReservations = (params.activeReservations ?? []).filter(
    (r) =>
      r.status !== 'RELEASED' &&
      (r.status === 'CONFIRMED' || Date.parse(r.expiresAt) > nowMs)
  );
  const groupCaps = params.groupCapacities ?? {};

  const confirmedSlots: ProposedScheduleSlot[] = [];
  const conflicts: AvailabilityConflictDetail[] = [];
  let hasUnverifiedCalendar = false;

  for (const slot of params.proposedSlots) {
    const sStart = Date.parse(slot.startIso);
    const sEnd = Date.parse(slot.endIso);
    if (!Number.isFinite(sStart) || !Number.isFinite(sEnd) || sEnd <= sStart) {
      conflicts.push({
        slotId: slot.slotId,
        teacherId: slot.teacherId,
        startIso: slot.startIso,
        endIso: slot.endIso,
        reasonCode: 'INVALID_TIME_RANGE',
        message: 'Requested session start/end timestamps are invalid.',
        recommendedAlternatives: [],
      });
      continue;
    }

    const teacherAvail = params.teacherAvailabilityById[slot.teacherId];
    if (!teacherAvail || teacherAvail.googleCalendarVerified !== true) {
      hasUnverifiedCalendar = true;
      conflicts.push({
        slotId: slot.slotId,
        teacherId: slot.teacherId,
        startIso: slot.startIso,
        endIso: slot.endIso,
        reasonCode: 'TEACHER_CALENDAR_UNVERIFIED',
        message:
          teacherAvail?.googleCalendarError ||
          'Teacher Google Calendar availability could not be verified. Availability is never fabricated; booking is blocked until verified.',
        recommendedAlternatives: [],
      });
      continue;
    }

    const durationMs = sEnd - sStart;
    const computeAlternatives = (): Array<{ startIso: string; endIso: string }> => {
      const alts: Array<{ startIso: string; endIso: string }> = [];
      for (const win of teacherAvail.verifiedOpenWindows) {
        const wStart = Date.parse(win.startIso);
        const wEnd = Date.parse(win.endIso);
        if (!Number.isFinite(wStart) || !Number.isFinite(wEnd) || wEnd - wStart < durationMs) {
          continue;
        }
        const candStart = new Date(wStart).toISOString();
        const candEnd = new Date(wStart + durationMs).toISOString();
        const hitsBusy = teacherAvail.busyIntervals.some((b) =>
          intervalsOverlap(candStart, candEnd, b.startIso, b.endIso)
        );
        const hitsRes = activeReservations.some(
          (r) =>
            r.teacherId === slot.teacherId &&
            r.customerUid !== params.customerUid &&
            intervalsOverlap(candStart, candEnd, r.startIso, r.endIso)
        );
        if (!hitsBusy && !hitsRes) {
          alts.push({ startIso: candStart, endIso: candEnd });
          if (alts.length >= 3) break;
        }
      }
      return alts;
    };

    // Check group capacity if group class
    if (slot.serviceType === 'group_teacher_hour') {
      const groupRec = slot.groupSessionId ? groupCaps[slot.groupSessionId] : undefined;
      if (!groupRec || groupRec.enrolledCount >= groupRec.maxCapacity) {
        conflicts.push({
          slotId: slot.slotId,
          teacherId: slot.teacherId,
          startIso: slot.startIso,
          endIso: slot.endIso,
          reasonCode: 'GROUP_CLASS_FULL',
          message: groupRec
            ? `Group session ${groupRec.groupSessionId} is at full capacity (${groupRec.enrolledCount}/${groupRec.maxCapacity}).`
            : 'Group session capacity could not be verified.',
          recommendedAlternatives: computeAlternatives(),
        });
        continue;
      }
    }

    // Check Google Calendar busy intervals
    const busyHit = teacherAvail.busyIntervals.find((b) =>
      intervalsOverlap(slot.startIso, slot.endIso, b.startIso, b.endIso)
    );
    if (busyHit) {
      conflicts.push({
        slotId: slot.slotId,
        teacherId: slot.teacherId,
        startIso: slot.startIso,
        endIso: slot.endIso,
        reasonCode:
          busyHit.source === 'google_calendar'
            ? 'TEACHER_GOOGLE_CALENDAR_CONFLICT'
            : 'EXISTING_RESERVATION_CONFLICT',
        message: `Teacher ${teacherAvail.teacherName} has a scheduling conflict during ${slot.startIso}–${slot.endIso}.`,
        recommendedAlternatives: computeAlternatives(),
      });
      continue;
    }

    // Check active concurrent reservation locks for other customers
    const reservationHit = activeReservations.find(
      (r) =>
        r.teacherId === slot.teacherId &&
        r.serviceType === 'private_teacher_hour' &&
        r.customerUid !== params.customerUid &&
        intervalsOverlap(slot.startIso, slot.endIso, r.startIso, r.endIso)
    );
    if (reservationHit) {
      conflicts.push({
        slotId: slot.slotId,
        teacherId: slot.teacherId,
        startIso: slot.startIso,
        endIso: slot.endIso,
        reasonCode: 'EXISTING_RESERVATION_CONFLICT',
        message: `Slot ${slot.startIso}–${slot.endIso} is currently held or confirmed by another booking.`,
        recommendedAlternatives: computeAlternatives(),
      });
      continue;
    }

    confirmedSlots.push(slot);
  }

  if (conflicts.length > 0) {
    return {
      validationId,
      validatedAt: nowIso,
      status: hasUnverifiedCalendar ? 'BLOCKED_UNVERIFIED_AVAILABILITY' : 'CONFLICT_DETECTED',
      canProceedToAgreement: false,
      canProceedToPayment: false,
      confirmedSlots,
      conflicts,
      blockingReason: hasUnverifiedCalendar
        ? 'MANDATORY_AVAILABILITY_BLOCK: Teacher Google Calendar availability could not be verified.'
        : 'MANDATORY_AVAILABILITY_BLOCK: Unresolved scheduling conflict detected. Select a compatible alternative before Agreement or payment.',
    };
  }

  return {
    validationId,
    validatedAt: nowIso,
    status: 'VALIDATED',
    canProceedToAgreement: true,
    canProceedToPayment: true,
    confirmedSlots,
    conflicts: [],
    blockingReason: null,
  };
}

/**
 * Atomically acquires short-lived slot holds to prevent concurrent double-bookings
 * between scheduling confirmation and payment completion.
 */
export function reserveSlotsAtomically(params: {
  existingLocks: SlotReservationLock[];
  proposedSlots: ProposedScheduleSlot[];
  customerUid: string;
  proposalId: string;
  holdTtlMs?: number;
  nowIso?: string;
}): {
  ok: boolean;
  acquiredLocks: SlotReservationLock[];
  nextLocks: SlotReservationLock[];
  conflictReason?: string;
} {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const ttlMs = params.holdTtlMs ?? 15 * 60 * 1000;
  const expiresAt = new Date(nowMs + ttlMs).toISOString();

  // Prune expired holds
  const liveLocks = params.existingLocks.filter(
    (l) => l.status !== 'RELEASED' && (l.status === 'CONFIRMED' || Date.parse(l.expiresAt) > nowMs)
  );

  const acquiredLocks: SlotReservationLock[] = [];

  for (const slot of params.proposedSlots) {
    if (slot.serviceType === 'private_teacher_hour') {
      const collision = liveLocks.find(
        (l) =>
          l.teacherId === slot.teacherId &&
          l.serviceType === 'private_teacher_hour' &&
          l.customerUid !== params.customerUid &&
          intervalsOverlap(slot.startIso, slot.endIso, l.startIso, l.endIso)
      );
      if (collision) {
        return {
          ok: false,
          acquiredLocks: [],
          nextLocks: liveLocks,
          conflictReason: `CONCURRENT_DOUBLE_BOOKING_BLOCKED: Slot ${slot.startIso}–${slot.endIso} for teacher ${slot.teacherId} is already reserved.`,
        };
      }
    }

    const slotKey = `${slot.teacherId}::${slot.startIso}::${slot.endIso}`;
    const existingOwn = liveLocks.find(
      (l) => l.slotKey === slotKey && l.customerUid === params.customerUid && l.proposalId === params.proposalId
    );
    if (existingOwn) {
      acquiredLocks.push(existingOwn);
      continue;
    }

    const lock: SlotReservationLock = {
      reservationId: `res_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      slotKey,
      teacherId: slot.teacherId,
      serviceType: slot.serviceType,
      groupSessionId: slot.groupSessionId,
      startIso: slot.startIso,
      endIso: slot.endIso,
      customerUid: params.customerUid,
      proposalId: params.proposalId,
      status: 'HELD',
      createdAt: nowIso,
      expiresAt,
    };
    acquiredLocks.push(lock);
    liveLocks.push(lock);
  }

  return {
    ok: true,
    acquiredLocks,
    nextLocks: liveLocks,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5.5 — SEVEN-STAGE COMMERCIAL WORKFLOW, AGREEMENTS, PAYMENTS & NOTIFICATIONS
// ─────────────────────────────────────────────────────────────────────────────

export type CommercialWorkflowStage =
  | 'RECOMMENDATION'
  | 'PROPOSAL'
  | 'AVAILABILITY_VALIDATED'
  | 'AGREEMENT'
  | 'PAYMENT_VERIFIED'
  | 'ACTIVATED'
  | 'INVOICED_AND_NOTIFIED';

export interface CommercialProposalRecord {
  proposalId: string;
  stage: 'PROPOSAL';
  /** Explicitly false: Proposals are non-binding until Availability Validation + explicit Customer Agreement acceptance. */
  isBindingContract: false;
  customerUid: string;
  customerName: string;
  customerEmail: string;
  beneficiaryUid: string;
  beneficiaryIsMinor: boolean;
  institutionId: string | null;
  selection: ServiceSelectionDraft;
  pricing: PricingValidationResult;
  requiresTeacherAvailabilityValidation: boolean;
  proposedSlots: ProposedScheduleSlot[];
  billingTermsSummary: string;
  renewalTermsSummary: string;
  cancellationTermsSummary: string;
  createdAt: string;
  expiresAt: string;
  status: 'OPEN' | 'CONVERTED_TO_AGREEMENT' | 'DECLINED' | 'EXPIRED';
  unsuccessfulReason?: string | null;
}

export interface CommercialAgreementRecord {
  agreementId: string;
  proposalId: string;
  stage: 'AGREEMENT' | 'PAYMENT_VERIFIED' | 'ACTIVATED' | 'INVOICED_AND_NOTIFIED';
  /** Explicitly true: Binding commercial agreement created ONLY after availability validation & explicit customer acceptance. */
  isBindingContract: true;
  customerUid: string;
  customerName: string;
  customerEmail: string;
  beneficiaryUid: string;
  beneficiaryIsMinor: boolean;
  authorizingAdultUid: string;
  institutionId: string | null;
  selection: ServiceSelectionDraft;
  totalAmountUsd: number;
  totalAmountCents: number;
  billingCycle: Phase5BillingCycle;
  isProvisionalDemoPricing: true;
  availabilityValidationId: string | null;
  confirmedSlots: ProposedScheduleSlot[];
  billingTermsSummary: string;
  renewalTermsSummary: string;
  cancellationTermsSummary: string;
  partiesObligations: string;
  customerAcceptedAt: string;
  explicitRecurringPaymentAuthorized: boolean;
  /** Ordinary authorized sales within official policies proceed without per-transaction Owner approval. */
  requiresOwnerPerTransactionApproval: false;
  verifiedPaymentId?: string | null;
  activatedAt?: string | null;
  invoiceId?: string | null;
}

export interface CommercialInvoiceRecord {
  invoiceId: string;
  invoiceNumber: string;
  agreementId: string;
  verifiedPaymentId: string;
  idempotencyKey: string;
  customerUid: string;
  customerName: string;
  customerEmail: string;
  institutionId: string | null;
  amountUsd: number;
  amountCents: number;
  currency: 'USD';
  billingCycle: Phase5BillingCycle;
  isProvisionalDemoPricing: true;
  issuedAt: string;
  lineItems: Array<{ description: string; quantity: number; unitPriceUsd: number; totalUsd: number }>;
}

export interface RoleScopedNotification {
  notificationId: string;
  idempotencyKey: string;
  recipientRole: 'CUSTOMER' | 'INSTITUTIONAL_ADMIN' | 'SUPER_ADMIN' | 'TEACHER';
  recipientId: string;
  institutionId: string | null;
  channel: 'email' | 'mensajeria' | 'calendar' | 'admin_panel';
  subject: string;
  body: string;
  /** Security rule: Teacher notifications must NEVER contain customer card/payment secrets. */
  containsPaymentCardSecrets: false;
  createdAt: string;
}

export interface CalendarRegistrationEvent {
  eventId: string;
  idempotencyKey: string;
  agreementId: string;
  teacherId: string;
  customerUid: string;
  serviceType: 'private_teacher_hour' | 'group_teacher_hour';
  startIso: string;
  endIso: string;
  status: 'SCHEDULED_PENDING_GOOGLE_SYNC' | 'SYNCED';
}

export function createCommercialProposal(params: {
  caller: CallerAuthority;
  customerName: string;
  customerEmail: string;
  beneficiaryUid?: string;
  beneficiaryAge?: number | null;
  institutionId?: string | null;
  selection: ServiceSelectionDraft;
  proposedSlots?: ProposedScheduleSlot[];
  nowIso?: string;
}): { ok: true; proposal: CommercialProposalRecord } | { ok: false; errorCode: string; reason: string } {
  if (!params.caller.commercialEligible || params.caller.isGuest || !params.caller.uid) {
    return {
      ok: false,
      errorCode: 'COMMERCIAL_FIREWALL_BLOCKED',
      reason: 'Commercial proposals may only be created for server-verified adult accounts (18+).',
    };
  }

  const pricing = validateAuthorizedPricingAndNegotiationLimits({ selection: params.selection });
  if (!pricing.valid) {
    return {
      ok: false,
      errorCode: 'PRICING_POLICY_VIOLATION',
      reason: pricing.violations.join('; '),
    };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const expiresAt = new Date(Date.parse(nowIso) + 7 * 24 * 60 * 60 * 1000).toISOString();
  const requiresTeacherAvailabilityValidation =
    (params.selection.groupTeacherHours ?? 0) > 0 || (params.selection.privateTeacherHours ?? 0) > 0;
  const beneficiaryUid = params.beneficiaryUid ?? params.caller.uid;
  const beneficiaryIsMinor =
    typeof params.beneficiaryAge === 'number' ? params.beneficiaryAge < 18 : false;

  const proposal: CommercialProposalRecord = {
    proposalId: `prop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    stage: 'PROPOSAL',
    isBindingContract: false,
    customerUid: params.caller.uid,
    customerName: params.customerName.trim() || 'USA Voyager Member',
    customerEmail: params.customerEmail.trim().toLowerCase(),
    beneficiaryUid,
    beneficiaryIsMinor,
    institutionId: params.institutionId ?? params.caller.institutionId ?? null,
    selection: params.selection,
    pricing,
    requiresTeacherAvailabilityValidation,
    proposedSlots: params.proposedSlots ?? [],
    billingTermsSummary:
      pricing.periodTotalCents === 0
        ? 'Discover Voyager ($0 USD/month) — no charge.'
        : `$${pricing.periodTotalUsd.toFixed(2)} USD billed ${params.selection.billingCycle} (provisional demo pricing).`,
    renewalTermsSummary:
      pricing.periodTotalCents === 0
        ? 'Free monthly Discover Voyager allowance renews automatically each UTC month.'
        : 'Renews automatically per selected billing frequency once explicitly authorized; cancel or pause anytime before next renewal.',
    cancellationTermsSummary:
      'Modify, pause, or cancel anytime with no penalty. Discover Voyager ($0) remains available.',
    createdAt: nowIso,
    expiresAt,
    status: 'OPEN',
    unsuccessfulReason: null,
  };

  return { ok: true, proposal };
}

/**
 * Transitions a non-binding Proposal into a binding Commercial Agreement ONLY after:
 * 1. Explicit customer contractual acceptance
 * 2. Verified adult (or verified adult guardian for minor beneficiary)
 * 3. Passing §5.6 Availability Validation when teacher-led services are included
 */
export function transitionProposalToAgreement(params: {
  proposal: CommercialProposalRecord;
  caller: CallerAuthority;
  explicitCustomerAcceptance: boolean;
  explicitRecurringPaymentAuthorized: boolean;
  guardianConsentVerified?: boolean;
  availabilityValidation?: AvailabilityValidationResult | null;
  nowIso?: string;
}): { ok: true; agreement: CommercialAgreementRecord } | { ok: false; errorCode: string; reason: string } {
  const { proposal, caller } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();

  if (!caller.commercialEligible || caller.isGuest || !caller.uid) {
    return {
      ok: false,
      errorCode: 'COMMERCIAL_FIREWALL_BLOCKED',
      reason: 'Only server-verified adults (18+) may enter into a binding Agreement.',
    };
  }

  if (proposal.beneficiaryIsMinor && params.guardianConsentVerified !== true) {
    return {
      ok: false,
      errorCode: 'ADULT_GUARDIAN_AUTHORIZATION_REQUIRED',
      reason: 'Agreements for a minor beneficiary require verified adult parent/guardian authorization.',
    };
  }

  if (!params.explicitCustomerAcceptance) {
    return {
      ok: false,
      errorCode: 'EXPLICIT_AGREEMENT_ACCEPTANCE_REQUIRED',
      reason: 'A Proposal is non-binding; explicit customer acceptance is required to form an Agreement.',
    };
  }

  if (proposal.pricing.periodTotalCents > 0 && !params.explicitRecurringPaymentAuthorized) {
    return {
      ok: false,
      errorCode: 'RECURRING_AUTHORIZATION_REQUIRED',
      reason: 'Paid recurring memberships require explicit authorization of recurring billing and disclosed terms.',
    };
  }

  // Mandatory §5.6 Blocking Gate for teacher-led services
  if (proposal.requiresTeacherAvailabilityValidation) {
    const avail = params.availabilityValidation;
    if (!avail || avail.status !== 'VALIDATED' || !avail.canProceedToAgreement) {
      return {
        ok: false,
        errorCode:
          avail?.status === 'BLOCKED_UNVERIFIED_AVAILABILITY'
            ? 'MANDATORY_AVAILABILITY_UNVERIFIED_BLOCK'
            : 'MANDATORY_AVAILABILITY_CONFLICT_BLOCK',
        reason:
          avail?.blockingReason ||
          'Teacher-led services require verified, conflict-free schedule availability before Agreement or payment.',
      };
    }
    if (avail.confirmedSlots.length === 0) {
      return {
        ok: false,
        errorCode: 'CONFIRMED_SCHEDULE_REQUIRED',
        reason: 'At least one verified teacher schedule slot must be confirmed for teacher-led services.',
      };
    }
  }

  const agreement: CommercialAgreementRecord = {
    agreementId: `agr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    proposalId: proposal.proposalId,
    stage: 'AGREEMENT',
    isBindingContract: true,
    customerUid: proposal.customerUid,
    customerName: proposal.customerName,
    customerEmail: proposal.customerEmail,
    beneficiaryUid: proposal.beneficiaryUid,
    beneficiaryIsMinor: proposal.beneficiaryIsMinor,
    authorizingAdultUid: caller.uid,
    institutionId: proposal.institutionId,
    selection: proposal.selection,
    totalAmountUsd: proposal.pricing.periodTotalUsd,
    totalAmountCents: proposal.pricing.periodTotalCents,
    billingCycle: proposal.selection.billingCycle,
    isProvisionalDemoPricing: true,
    availabilityValidationId: params.availabilityValidation?.validationId ?? null,
    confirmedSlots: params.availabilityValidation?.confirmedSlots ?? [],
    billingTermsSummary: proposal.billingTermsSummary,
    renewalTermsSummary: proposal.renewalTermsSummary,
    cancellationTermsSummary: proposal.cancellationTermsSummary,
    partiesObligations:
      'USA Voyager provides contracted educational services and verified live sessions upon verified payment; customer maintains accurate scheduling & authorized payment method with full modify/pause/cancel rights.',
    customerAcceptedAt: nowIso,
    explicitRecurringPaymentAuthorized: params.explicitRecurringPaymentAuthorized,
    requiresOwnerPerTransactionApproval: false,
    verifiedPaymentId: null,
    activatedAt: null,
    invoiceId: null,
  };

  return { ok: true, agreement };
}

export type ServerPaymentVerificationSource =
  | 'stripe_server_verified'
  | 'sandbox_demo_server_verified'
  | 'zero_cost_discover_voyager'
  | 'unverified_client_claim';

export interface PostPaymentFulfillmentPackage {
  agreement: CommercialAgreementRecord;
  entitlements: ServiceBasedEntitlements;
  invoice: CommercialInvoiceRecord;
  notifications: RoleScopedNotification[];
  calendarEvents: CalendarRegistrationEvent[];
  idempotencyKey: string;
}

/**
 * Stages 5, 6 & 7: Verifies server-authoritative payment (NEVER trusts unverified client claims),
 * activates entitlements ONLY after verified payment (except $0 Discover Voyager),
 * generates a formal Invoice, registers idempotent Calendar events, and produces
 * strictly role-scoped notifications (Teacher receives schedule/learning details ONLY —
 * never customer payment card or billing secrets).
 */
export function verifyPaymentAndFulfillAgreement(params: {
  agreement: CommercialAgreementRecord;
  paymentVerificationSource: ServerPaymentVerificationSource;
  verifiedPaymentId: string;
  serverVerifiedAmountCents: number;
  idempotencyKey: string;
  processedIdempotencyKeys?: ReadonlySet<string>;
  preCommitmentAvailabilityRevalidation?: AvailabilityValidationResult | null;
  nowIso?: string;
}):
  | { ok: true; replayed: boolean; fulfillment: PostPaymentFulfillmentPackage | null }
  | { ok: false; errorCode: string; reason: string } {
  const { agreement, idempotencyKey } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();

  // Strict idempotency prevents duplicate payments, invoices, activations, calendar events, and notifications
  if (params.processedIdempotencyKeys?.has(idempotencyKey)) {
    return {
      ok: true,
      replayed: true,
      fulfillment: null,
    };
  }

  // Revalidate availability right before activation if teacher slots exist (mid-checkout change guard)
  if (agreement.confirmedSlots.length > 0 && params.preCommitmentAvailabilityRevalidation) {
    const reval = params.preCommitmentAvailabilityRevalidation;
    if (reval.status !== 'VALIDATED' || !reval.canProceedToPayment) {
      return {
        ok: false,
        errorCode: 'MID_CHECKOUT_AVAILABILITY_LOST',
        reason:
          reval.blockingReason ||
          'Teacher availability changed during checkout; activation blocked until a new conflict-free slot is confirmed.',
      };
    }
  }

  // Stage 5: Server-side payment verification (NEVER trust client claims)
  const isFreeDiscover = agreement.totalAmountCents === 0;
  if (!isFreeDiscover) {
    if (
      params.paymentVerificationSource === 'unverified_client_claim' ||
      (params.paymentVerificationSource !== 'stripe_server_verified' &&
        params.paymentVerificationSource !== 'sandbox_demo_server_verified')
    ) {
      return {
        ok: false,
        errorCode: 'UNVERIFIED_CLIENT_PAYMENT_REJECTED',
        reason:
          'Entitlements cannot be activated from unverified client-side payment success claims. Server-side payment verification is required.',
      };
    }
    if (params.serverVerifiedAmountCents !== agreement.totalAmountCents) {
      return {
        ok: false,
        errorCode: 'VERIFIED_AMOUNT_MISMATCH',
        reason: `Verified payment amount (${params.serverVerifiedAmountCents} cents) does not match Agreement total (${agreement.totalAmountCents} cents).`,
      };
    }
    if (!params.verifiedPaymentId || !params.verifiedPaymentId.trim()) {
      return {
        ok: false,
        errorCode: 'MISSING_VERIFIED_PAYMENT_ID',
        reason: 'A server-verified payment reference ID is required before activation.',
      };
    }
  }

  // Stage 6: Activate entitlements
  const entitlements = resolveServiceBasedEntitlements({ activeSelection: agreement.selection });

  // Stage 7: Formal Invoice + Calendar Events + Role-Appropriate Notifications
  const invoiceId = `inv_${idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28)}`;
  const invoiceNumber = `VOY-${new Date(nowIso).getUTCFullYear()}-${String(
    Math.abs(hashStringDeterministic(idempotencyKey)) % 900000 + 100000
  )}`;

  const lineItems: CommercialInvoiceRecord['lineItems'] = [
    {
      description: 'Discover Voyager Base (Free Diagnostic + 1h/mo Voyager Practice)',
      quantity: 1,
      unitPriceUsd: 0,
      totalUsd: 0,
    },
  ];
  const extraVoyager = Math.max(0, (agreement.selection.voyagerHours || 1) - 1);
  if (extraVoyager > 0) {
    lineItems.push({
      description: 'Additional Voyager Practice Hours',
      quantity: extraVoyager,
      unitPriceUsd: PROVISIONAL_DEMO_RATES_USD.additionalVoyagerHour,
      totalUsd: extraVoyager * PROVISIONAL_DEMO_RATES_USD.additionalVoyagerHour,
    });
  }
  if (agreement.selection.personalizedLessons > 0) {
    lineItems.push({
      description: 'Personalized Lessons',
      quantity: agreement.selection.personalizedLessons,
      unitPriceUsd: PROVISIONAL_DEMO_RATES_USD.personalizedLesson,
      totalUsd: agreement.selection.personalizedLessons * PROVISIONAL_DEMO_RATES_USD.personalizedLesson,
    });
  }
  if (agreement.selection.groupTeacherHours > 0) {
    lineItems.push({
      description: 'Group Teacher Hours',
      quantity: agreement.selection.groupTeacherHours,
      unitPriceUsd: PROVISIONAL_DEMO_RATES_USD.groupTeacherHour,
      totalUsd: agreement.selection.groupTeacherHours * PROVISIONAL_DEMO_RATES_USD.groupTeacherHour,
    });
  }
  if (agreement.selection.privateTeacherHours > 0) {
    lineItems.push({
      description: 'Private Teacher Hours',
      quantity: agreement.selection.privateTeacherHours,
      unitPriceUsd: PROVISIONAL_DEMO_RATES_USD.privateTeacherHour,
      totalUsd: agreement.selection.privateTeacherHours * PROVISIONAL_DEMO_RATES_USD.privateTeacherHour,
    });
  }

  const invoice: CommercialInvoiceRecord = {
    invoiceId,
    invoiceNumber,
    agreementId: agreement.agreementId,
    verifiedPaymentId: isFreeDiscover ? 'FREE_DISCOVER_VOYAGER' : params.verifiedPaymentId,
    idempotencyKey,
    customerUid: agreement.customerUid,
    customerName: agreement.customerName,
    customerEmail: agreement.customerEmail,
    institutionId: agreement.institutionId,
    amountUsd: agreement.totalAmountUsd,
    amountCents: agreement.totalAmountCents,
    currency: 'USD',
    billingCycle: agreement.billingCycle,
    isProvisionalDemoPricing: true,
    issuedAt: nowIso,
    lineItems,
  };

  const notifications: RoleScopedNotification[] = [
    {
      notificationId: `ntf_cust_${invoiceId}`,
      idempotencyKey: `${idempotencyKey}:customer_email`,
      recipientRole: 'CUSTOMER',
      recipientId: agreement.customerEmail || agreement.customerUid,
      institutionId: agreement.institutionId,
      channel: 'email',
      subject: `USA Voyager Agreement & Invoice #${invoiceNumber}`,
      body: `Confirmed Agreement ${agreement.agreementId} ($${agreement.totalAmountUsd.toFixed(2)} USD, ${agreement.billingCycle}). Terms: ${agreement.renewalTermsSummary} ${agreement.cancellationTermsSummary}`,
      containsPaymentCardSecrets: false,
      createdAt: nowIso,
    },
    {
      notificationId: `ntf_adm_${invoiceId}`,
      idempotencyKey: `${idempotencyKey}:admin_alert`,
      recipientRole: agreement.institutionId ? 'INSTITUTIONAL_ADMIN' : 'SUPER_ADMIN',
      recipientId: agreement.institutionId ? `inst_admin:${agreement.institutionId}` : 'super_admin',
      institutionId: agreement.institutionId,
      channel: 'admin_panel',
      subject: `Commercial Activation #${invoiceNumber} — ${agreement.customerName}`,
      body: `Verified activation for ${agreement.customerName} (${agreement.billingCycle}, $${agreement.totalAmountUsd.toFixed(2)} USD). Agreement: ${agreement.agreementId}.`,
      containsPaymentCardSecrets: false,
      createdAt: nowIso,
    },
  ];

  // Teacher notifications ONLY when teacher-led services are included — strictly scoped to class schedule & learning metadata (zero financial/card secrets)
  const calendarEvents: CalendarRegistrationEvent[] = [];
  const notifiedTeachers = new Set<string>();
  for (const slot of agreement.confirmedSlots) {
    calendarEvents.push({
      eventId: `cal_${invoiceId}_${slot.slotId}`,
      idempotencyKey: `${idempotencyKey}:cal:${slot.slotId}`,
      agreementId: agreement.agreementId,
      teacherId: slot.teacherId,
      customerUid: agreement.customerUid,
      serviceType: slot.serviceType,
      startIso: slot.startIso,
      endIso: slot.endIso,
      status: 'SCHEDULED_PENDING_GOOGLE_SYNC',
    });

    if (!notifiedTeachers.has(slot.teacherId)) {
      notifiedTeachers.add(slot.teacherId);
      const teacherSlots = agreement.confirmedSlots
        .filter((s) => s.teacherId === slot.teacherId)
        .map((s) => `${s.serviceType} (${s.startIso} to ${s.endIso})`)
        .join('; ');
      notifications.push({
        notificationId: `ntf_tch_${invoiceId}_${slot.teacherId}`,
        idempotencyKey: `${idempotencyKey}:teacher:${slot.teacherId}`,
        recipientRole: 'TEACHER',
        recipientId: slot.teacherId,
        institutionId: agreement.institutionId,
        channel: 'mensajeria',
        subject: `New Confirmed Class Schedule — ${agreement.customerName}`,
        body: `Confirmed teacher-led sessions for student ${agreement.customerName}: ${teacherSlots}. Contracted hours: ${agreement.selection.privateTeacherHours}h private, ${agreement.selection.groupTeacherHours}h group.`,
        containsPaymentCardSecrets: false,
        createdAt: nowIso,
      });
    }
  }

  const updatedAgreement: CommercialAgreementRecord = {
    ...agreement,
    stage: 'INVOICED_AND_NOTIFIED',
    verifiedPaymentId: invoice.verifiedPaymentId,
    activatedAt: nowIso,
    invoiceId,
  };

  return {
    ok: true,
    replayed: false,
    fulfillment: {
      agreement: updatedAgreement,
      entitlements,
      invoice,
      notifications,
      calendarEvents,
      idempotencyKey,
    },
  };
}

function hashStringDeterministic(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5.7 — INTELLIGENT OBJECTION HANDLING & DEFINITIVE REFUSAL RESPECT
// ─────────────────────────────────────────────────────────────────────────────

export type CommercialObjectionCategory =
  | 'PRICE'
  | 'TIME'
  | 'TRUST'
  | 'CONFIDENCE'
  | 'INDECISION'
  | 'NONE';

export type CustomerCommercialIntent =
  | 'RESOLVABLE_OBJECTION'
  | 'INFO_REQUEST'
  | 'POSTPONE_REQUEST'
  | 'DEFINITIVE_REFUSAL';

export interface CrmObjectionRecord {
  objectionId: string;
  customerUid: string;
  institutionId: string | null;
  category: CommercialObjectionCategory;
  intent: CustomerCommercialIntent;
  customerMessageSummary: string;
  recommendedResponse: string;
  followUpBlocked: boolean;
  allowFurtherSalesPressure: boolean;
  outcome: 'RESOLVED_TO_PROPOSAL' | 'DEFERRED_RESPECTFULLY' | 'CLOSED_DEFINITIVE_REFUSAL' | 'INFO_PROVIDED';
  recordedAt: string;
}

/**
 * Classifies customer objections & commercial intent, produces an ethical consultative
 * response, and strictly honors definitive refusals by halting all sales pressure.
 */
export function classifyAndHandleCommercialObjection(params: {
  customerUid: string;
  institutionId?: string | null;
  message: string;
  selectedLang?: UiLanguage;
  nowIso?: string;
}): CrmObjectionRecord {
  const msg = params.message.trim();
  const isEs = params.selectedLang === 'ES';
  const nowIso = params.nowIso ?? new Date().toISOString();

  // 1. Definitive refusal takes highest precedence — immediate respectful stop
  const definitiveRefusalRe =
    /\b(no\s+thanks,?\s+stop|not\s+interested\s+at\s+all|do\s+not\s+contact\s+me|stop\s+selling|don['’]?t\s+want\s+to\s+buy|never\s+buying|no\s+me\s+interesa\s+para\s+nada|deja\s+de\s+ofrecer|no\s+quiero\s+comprar|no\s+volver\s+a\s+contactar)\b/i;
  if (definitiveRefusalRe.test(msg)) {
    return {
      objectionId: `obj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      customerUid: params.customerUid,
      institutionId: params.institutionId ?? null,
      category: 'NONE',
      intent: 'DEFINITIVE_REFUSAL',
      customerMessageSummary: msg.slice(0, 240),
      recommendedResponse: isEs
        ? 'Entendido perfectamente, respeto tu decisión por completo. No te enviaré más propuestas ni seguimiento comercial. Recuerda que Discover Voyager sigue siendo gratuito siempre que quieras practicar.'
        : 'Completely understood, and I fully respect your decision. I will not follow up with further sales proposals. Remember that Discover Voyager remains permanently free whenever you wish to practice.',
      followUpBlocked: true,
      allowFurtherSalesPressure: false,
      outcome: 'CLOSED_DEFINITIVE_REFUSAL',
      recordedAt: nowIso,
    };
  }

  // 2. Postpone request
  const postponeRe =
    /\b(maybe\s+later|next\s+month|let\s+me\s+think\s+about\s+it|talk\s+to\s+my\s+(spouse|partner|boss)|más\s+adelante|el\s+próximo\s+mes|déjame\s+pensarlo|luego\s+lo\s+veo)\b/i;
  if (postponeRe.test(msg)) {
    return {
      objectionId: `obj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      customerUid: params.customerUid,
      institutionId: params.institutionId ?? null,
      category: 'INDECISION',
      intent: 'POSTPONE_REQUEST',
      customerMessageSummary: msg.slice(0, 240),
      recommendedResponse: isEs
        ? 'Por supuesto, tómate el tiempo que necesites sin ningún compromiso. Puedo guardar tu propuesta no vinculante para que la revises cuando gustes, y mientras tanto puedes disfrutar tu hora mensual gratuita de Discover Voyager.'
        : 'Of course — take all the time you need with zero obligation. I can save your non-binding proposal whenever you want to revisit it, and you can continue using your free monthly Discover Voyager hour in the meantime.',
      followUpBlocked: false,
      allowFurtherSalesPressure: false,
      outcome: 'DEFERRED_RESPECTFULLY',
      recordedAt: nowIso,
    };
  }

  // 3. Information request
  const infoRequestRe =
    /\b(how\s+does|what\s+is\s+included|can\s+you\s+explain|tell\s+me\s+more|cómo\s+funciona|qué\s+incluye|puedes\s+explicar)\b/i;
  if (infoRequestRe.test(msg)) {
    return {
      objectionId: `obj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      customerUid: params.customerUid,
      institutionId: params.institutionId ?? null,
      category: 'NONE',
      intent: 'INFO_REQUEST',
      customerMessageSummary: msg.slice(0, 240),
      recommendedResponse: isEs
        ? 'Con mucho gusto te explico: Discover Voyager cuesta $0 al mes e incluye diagnóstico gratuito, 1 hora mensual de práctica educativa y asistencia informativa ilimitada. Si deseas agregar horas adicionales, lecciones personalizadas o clases con docente, tú eliges exactamente lo que necesitas.'
        : 'I would be glad to explain: Discover Voyager is $0/month permanently and includes a free English diagnostic, 1 free monthly hour of educational practice, and unlimited informational assistance. You can optionally add only the extra Voyager hours, personalized lessons, or teacher classes you want.',
      followUpBlocked: false,
      allowFurtherSalesPressure: false,
      outcome: 'INFO_PROVIDED',
      recordedAt: nowIso,
    };
  }

  // 4. Resolvable objection categories (Price, Time, Trust, Confidence, Indecision)
  let category: CommercialObjectionCategory = 'INDECISION';
  let recommendedResponse = '';

  if (/\b(expensive|cost|price|budget|too\s+much|afford|caro|precio|presupuesto|dinero|costoso)\b/i.test(msg)) {
    category = 'PRICE';
    recommendedResponse = isEs
      ? 'Entiendo cuidar tu presupuesto. Puedes comenzar con Discover Voyager en $0 o ajustar los controles para contratar solo un servicio puntual (por ejemplo, desde $2 por hora adicional de Voyager o $3 por lección personalizada), sin paquetes rígidos y con 10% semestral o 20% anual oficial si prefieres mayor ahorro.'
      : 'I completely understand staying within budget. You can start at $0 with Discover Voyager or tailor your calculator to just the exact services you need (starting at $2/hr extra Voyager practice or $3/personalized lesson), with official 10% semiannual or 20% annual savings if you choose a longer cycle.';
  } else if (/\b(busy|no\s+time|schedule|work\s+hours|ocupado|sin\s+tiempo|horario|trabajo)\b/i.test(msg)) {
    category = 'TIME';
    recommendedResponse = isEs
      ? 'Si tu agenda es apretada, puedes practicar en sesiones cortas y flexibles con Voyager a cualquier hora, y si eliges clases con docente verificamos primero tu horario exacto contra su calendario disponible.'
      : 'With a tight schedule, Voyager lets you practice in short, flexible sessions anytime, and for any live teacher classes we validate exact calendar compatibility before you commit.';
  } else if (/\b(trust|scam|cancel|hidden\s+fees|safe|confianza|estafa|cancelar|cargos\s+ocultos|seguro)\b/i.test(msg)) {
    category = 'TRUST';
    recommendedResponse = isEs
      ? 'La transparencia es fundamental: puedes probar el diagnóstico gratuito y Discover Voyager ($0) sin ingresar tarjeta ni asumir compromisos. Todo cargo recurrente requiere tu autorización explícita y puedes pausar, modificar o cancelar fácilmente en cualquier momento.'
      : 'Transparency comes first: you can try the free English diagnostic and Discover Voyager ($0) with no purchase obligation. Any paid plan requires your explicit authorization with full terms disclosed upfront, and you can pause, modify, or cancel easily anytime.';
  } else if (/\b(embarrassed|shy|bad\s+at\s+english|nervous|afraid|pena|vergüenza|nervioso|malo\s+en\s+inglés|miedo)\b/i.test(msg)) {
    category = 'CONFIDENCE';
    recommendedResponse = isEs
      ? 'Es totalmente normal sentirse así al inicio. Voyager te acompaña sin juicios, a tu ritmo y respetando tu acento; incluso puedes empezar con práctica privada uno a uno con Voyager antes de sumarte a clases con docente cuando te sientas listo.'
      : 'It is completely natural to feel hesitant at first. Voyager adapts patiently to your pace without judgment and respects your accent — you can build comfort privately with Voyager first and add teacher sessions whenever you feel ready.';
  } else {
    category = 'INDECISION';
    recommendedResponse = isEs
      ? 'Si aún estás comparando opciones, podemos hacer tu diagnóstico gratuito primero para ver exactamente qué habilidades te conviene reforzar y armar una propuesta sin compromiso basada en resultados reales.'
      : 'If you are still deciding, we can start with your free diagnostic first so any optional recommendation is grounded in your real English goals — with zero pressure to buy.';
  }

  return {
    objectionId: `obj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    customerUid: params.customerUid,
    institutionId: params.institutionId ?? null,
    category,
    intent: 'RESOLVABLE_OBJECTION',
    customerMessageSummary: msg.slice(0, 240),
    recommendedResponse,
    followUpBlocked: false,
    allowFurtherSalesPressure: false,
    outcome: 'RESOLVED_TO_PROPOSAL',
    recordedAt: nowIso,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 3 — COMMERCIAL & STRATEGIC INTELLIGENCE REPORTING (ISOLATED)
// ─────────────────────────────────────────────────────────────────────────────

export interface CommercialReportingDataset {
  proposals: CommercialProposalRecord[];
  agreements: CommercialAgreementRecord[];
  invoices: CommercialInvoiceRecord[];
  subscriptions: MembershipSubscriptionRecord[];
  objections: CrmObjectionRecord[];
}

export interface CommercialIntelligenceReport {
  scope: 'GLOBAL_SUPER_ADMIN' | 'INSTITUTIONAL_ISOLATED';
  institutionId: string | null;
  generatedAt: string;
  /** Constitutional safeguard: Voyager may recommend improvements, NEVER independently alter official pricing, discounts, terms, or strategy. */
  canAutonomouslyModifyOfficialPricingOrTerms: false;
  advisoryRecommendations: string[];
  salesPerformance: {
    verifiedPaidTransactions: number;
    totalVerifiedRevenueUsd: number;
    averageOrderValueUsd: number | null;
  };
  proposalToAgreementConversion: {
    totalProposals: number;
    convertedAgreements: number;
    conversionRatePercent: number | null;
  };
  agreementToPaymentConversion: {
    totalAgreements: number;
    paidAgreements: number;
    conversionRatePercent: number | null;
  };
  membershipConfigurations: {
    byBillingCycle: Record<Phase5BillingCycle, number>;
    discoverFreeOnlyCount: number;
    paidCustomizedCount: number;
  };
  purchasedServices: {
    totalVoyagerHours: number;
    totalPersonalizedLessons: number;
    totalGroupTeacherHours: number;
    totalPrivateTeacherHours: number;
  };
  retention: {
    activeCount: number;
    pausedCount: number;
    cancelledCount: number;
    discoverFreeCount: number;
    pendingReauthorizationCount: number;
    paidRetentionRatePercent: number | null;
  };
  modificationsAndCancellations: {
    modificationsCount: number;
    pausesCount: number;
    cancellationsCount: number;
  };
  commonObjections: {
    totalObjections: number;
    byCategory: Record<CommercialObjectionCategory, number>;
    definitiveRefusalsCount: number;
  };
  unsuccessfulSalesAndReasons: {
    totalUnsuccessful: number;
    byReason: Record<string, number>;
  };
  commercialOpportunities: {
    openProposalsCount: number;
    openPipelineUsd: number;
  };
}

export interface CommercialReportDecision {
  allowed: boolean;
  reason: string;
  report: CommercialIntelligenceReport | null;
  auditEntry: AuthorityAuditEntry;
}

/**
 * Generates role-authorized Commercial & Strategic Intelligence Reporting.
 * - SUPER_ADMIN (Federico Sandoval): Global ecosystem visibility (or optional institution filter).
 * - INSTITUTIONAL_ADMIN: Strictly isolated to own server-verified `institutionId` (cross-institution denied fail-closed).
 * - STUDENT / TEACHER / GUEST: Denied fail-closed.
 */
export function generateCommercialIntelligenceReport(params: {
  caller: CallerAuthority;
  dataset: CommercialReportingDataset;
  requestedInstitutionId?: string | null;
  nowIso?: string;
}): CommercialReportDecision {
  const { caller, dataset } = params;
  const role = normalizeFunctionalRole(caller);
  const nowIso = params.nowIso ?? new Date().toISOString();

  if (role !== 'SUPER_ADMIN' && role !== 'INSTITUTIONAL_ADMIN') {
    const auditEntry = createAuthorityAuditEntry({
      action: 'INSTITUTIONAL_INTELLIGENCE_ACCESS',
      actorUid: caller.uid,
      actorRole: role,
      actorInstitutionId: caller.institutionId ?? null,
      targetResourceId: 'commercial_intelligence_report',
      targetInstitutionId: params.requestedInstitutionId ?? null,
      decision: 'DENY',
      reason: 'ROLE_NOT_AUTHORIZED_FOR_COMMERCIAL_REPORTING',
    });
    return {
      allowed: false,
      reason: 'ROLE_NOT_AUTHORIZED_FOR_COMMERCIAL_REPORTING',
      report: null,
      auditEntry,
    };
  }

  let scopedInstitutionId: string | null = null;
  let scope: 'GLOBAL_SUPER_ADMIN' | 'INSTITUTIONAL_ISOLATED' = 'GLOBAL_SUPER_ADMIN';

  if (role === 'INSTITUTIONAL_ADMIN') {
    scope = 'INSTITUTIONAL_ISOLATED';
    if (!caller.institutionId) {
      const auditEntry = createAuthorityAuditEntry({
        action: 'INSTITUTIONAL_INTELLIGENCE_ACCESS',
        actorUid: caller.uid,
        actorRole: role,
        actorInstitutionId: null,
        targetResourceId: 'commercial_intelligence_report',
        targetInstitutionId: params.requestedInstitutionId ?? null,
        decision: 'DENY',
        reason: 'MISSING_VERIFIED_INSTITUTION_ID',
      });
      return {
        allowed: false,
        reason: 'MISSING_VERIFIED_INSTITUTION_ID',
        report: null,
        auditEntry,
      };
    }
    if (
      params.requestedInstitutionId &&
      params.requestedInstitutionId !== caller.institutionId
    ) {
      const auditEntry = createAuthorityAuditEntry({
        action: 'INSTITUTIONAL_INTELLIGENCE_ACCESS',
        actorUid: caller.uid,
        actorRole: role,
        actorInstitutionId: caller.institutionId,
        targetResourceId: 'commercial_intelligence_report',
        targetInstitutionId: params.requestedInstitutionId,
        decision: 'DENY',
        reason: 'CROSS_INSTITUTION_ACCESS_DENIED',
      });
      return {
        allowed: false,
        reason: 'CROSS_INSTITUTION_ACCESS_DENIED',
        report: null,
        auditEntry,
      };
    }
    scopedInstitutionId = caller.institutionId;
  } else if (params.requestedInstitutionId) {
    scopedInstitutionId = params.requestedInstitutionId;
  }

  const filterScope = <T extends { institutionId: string | null }>(rows: T[]): T[] =>
    scopedInstitutionId ? rows.filter((r) => r.institutionId === scopedInstitutionId) : rows;

  const proposals = filterScope(dataset.proposals);
  const agreements = filterScope(dataset.agreements);
  const invoices = filterScope(dataset.invoices);
  const subscriptions = filterScope(dataset.subscriptions);
  const objections = filterScope(dataset.objections);

  const paidInvoices = invoices.filter((i) => i.amountCents > 0);
  const totalVerifiedRevenueUsd = Number(
    paidInvoices.reduce((sum, i) => sum + i.amountUsd, 0).toFixed(2)
  );
  const averageOrderValueUsd =
    paidInvoices.length > 0
      ? Number((totalVerifiedRevenueUsd / paidInvoices.length).toFixed(2))
      : null;

  const convertedAgreements = agreements.length;
  const paidAgreements = agreements.filter(
    (a) => Boolean(a.verifiedPaymentId) && (a.stage === 'PAYMENT_VERIFIED' || a.stage === 'ACTIVATED' || a.stage === 'INVOICED_AND_NOTIFIED')
  ).length;

  const byBillingCycle: Record<Phase5BillingCycle, number> = {
    monthly: 0,
    semiannual: 0,
    annual: 0,
  };
  let discoverFreeOnlyCount = 0;
  let paidCustomizedCount = 0;
  let totalVoyagerHours = 0;
  let totalPersonalizedLessons = 0;
  let totalGroupTeacherHours = 0;
  let totalPrivateTeacherHours = 0;

  for (const agr of agreements) {
    byBillingCycle[agr.billingCycle] = (byBillingCycle[agr.billingCycle] || 0) + 1;
    if (agr.totalAmountCents === 0) {
      discoverFreeOnlyCount += 1;
    } else {
      paidCustomizedCount += 1;
    }
    totalVoyagerHours += Math.max(0, agr.selection.voyagerHours || 0);
    totalPersonalizedLessons += Math.max(0, agr.selection.personalizedLessons || 0);
    totalGroupTeacherHours += Math.max(0, agr.selection.groupTeacherHours || 0);
    totalPrivateTeacherHours += Math.max(0, agr.selection.privateTeacherHours || 0);
  }

  let activeCount = 0;
  let pausedCount = 0;
  let cancelledCount = 0;
  let discoverFreeCount = 0;
  let pendingReauthorizationCount = 0;
  let modificationsCount = 0;
  let pausesCount = 0;
  let cancellationsCount = 0;

  for (const sub of subscriptions) {
    if (sub.status === 'active') activeCount += 1;
    else if (sub.status === 'paused') pausedCount += 1;
    else if (sub.status === 'cancelled') cancelledCount += 1;
    else if (sub.status === 'discover_free') discoverFreeCount += 1;
    else if (sub.status === 'pending_reauthorization') pendingReauthorizationCount += 1;

    for (const chg of sub.changeHistory) {
      if (chg.action === 'MODIFIED') modificationsCount += 1;
      if (chg.action === 'PAUSED') pausesCount += 1;
      if (chg.action === 'CANCELLED') cancellationsCount += 1;
    }
  }

  const paidCohort = activeCount + pausedCount + cancelledCount + pendingReauthorizationCount;
  const paidRetentionRatePercent =
    paidCohort > 0 ? Number(((activeCount / paidCohort) * 100).toFixed(1)) : null;

  const byCategory: Record<CommercialObjectionCategory, number> = {
    PRICE: 0,
    TIME: 0,
    TRUST: 0,
    CONFIDENCE: 0,
    INDECISION: 0,
    NONE: 0,
  };
  let definitiveRefusalsCount = 0;
  for (const obj of objections) {
    byCategory[obj.category] = (byCategory[obj.category] || 0) + 1;
    if (obj.intent === 'DEFINITIVE_REFUSAL') definitiveRefusalsCount += 1;
  }

  const unsuccessful = proposals.filter((p) => p.status === 'DECLINED' || p.status === 'EXPIRED');
  const byReason: Record<string, number> = {};
  for (const p of unsuccessful) {
    const key = p.unsuccessfulReason || p.status;
    byReason[key] = (byReason[key] || 0) + 1;
  }

  const openProposals = proposals.filter((p) => p.status === 'OPEN');
  const openPipelineUsd = Number(
    openProposals.reduce((sum, p) => sum + p.pricing.periodTotalUsd, 0).toFixed(2)
  );

  const advisoryRecommendations: string[] = [];
  if (byCategory.PRICE > 0) {
    advisoryRecommendations.push(
      'Advisory: Highlight flexible low-commitment Discover Voyager + standalone service options during price discussions (no autonomous price changes permitted).'
    );
  }
  if (byCategory.TIME > 0) {
    advisoryRecommendations.push(
      'Advisory: Emphasize flexible short Voyager practice blocks and expanded verified teacher calendar windows.'
    );
  }
  if (advisoryRecommendations.length === 0) {
    advisoryRecommendations.push(
      'Advisory: Continue consultative Discover Voyager onboarding; any official pricing or policy changes require Owner authorization.'
    );
  }

  const auditEntry = createAuthorityAuditEntry({
    action:
      role === 'SUPER_ADMIN'
        ? 'GLOBAL_STRATEGIC_INTELLIGENCE_ACCESS'
        : 'INSTITUTIONAL_INTELLIGENCE_ACCESS',
    actorUid: caller.uid,
    actorRole: role,
    actorInstitutionId: caller.institutionId ?? null,
    targetResourceId: 'commercial_intelligence_report',
    targetInstitutionId: scopedInstitutionId,
    decision: 'ALLOW',
    reason:
      role === 'SUPER_ADMIN'
        ? 'SUPER_ADMIN_GLOBAL_COMMERCIAL_REPORT_AUTHORIZED'
        : 'INSTITUTIONAL_ADMIN_SCOPED_COMMERCIAL_REPORT_AUTHORIZED',
  });

  return {
    allowed: true,
    reason: 'AUTHORIZED',
    auditEntry,
    report: {
      scope,
      institutionId: scopedInstitutionId,
      generatedAt: nowIso,
      canAutonomouslyModifyOfficialPricingOrTerms: false,
      advisoryRecommendations,
      salesPerformance: {
        verifiedPaidTransactions: paidInvoices.length,
        totalVerifiedRevenueUsd,
        averageOrderValueUsd,
      },
      proposalToAgreementConversion: {
        totalProposals: proposals.length,
        convertedAgreements,
        conversionRatePercent:
          proposals.length > 0
            ? Number(((convertedAgreements / proposals.length) * 100).toFixed(1))
            : null,
      },
      agreementToPaymentConversion: {
        totalAgreements: agreements.length,
        paidAgreements,
        conversionRatePercent:
          agreements.length > 0
            ? Number(((paidAgreements / agreements.length) * 100).toFixed(1))
            : null,
      },
      membershipConfigurations: {
        byBillingCycle,
        discoverFreeOnlyCount,
        paidCustomizedCount,
      },
      purchasedServices: {
        totalVoyagerHours,
        totalPersonalizedLessons,
        totalGroupTeacherHours,
        totalPrivateTeacherHours,
      },
      retention: {
        activeCount,
        pausedCount,
        cancelledCount,
        discoverFreeCount,
        pendingReauthorizationCount,
        paidRetentionRatePercent,
      },
      modificationsAndCancellations: {
        modificationsCount,
        pausesCount,
        cancellationsCount,
      },
      commonObjections: {
        totalObjections: objections.length,
        byCategory,
        definitiveRefusalsCount,
      },
      unsuccessfulSalesAndReasons: {
        totalUnsuccessful: unsuccessful.length,
        byReason,
      },
      commercialOpportunities: {
        openProposalsCount: openProposals.length,
        openPipelineUsd,
      },
    },
  };
}
