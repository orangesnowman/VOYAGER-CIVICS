/**
 * Centralized Administrative Pricing Configuration — USA Voyager Custom Membership
 *
 * Single source of truth shared across:
 *  - Frontend CustomMembershipBuilder UI
 *  - Voyager Live Voice Assistant tool execution
 *  - Backend price validation routes (/api/membership/config, /api/membership/calculate)
 *  - Student profile, commercial agreements, & teacher follow-up ecosystem
 *
 * DEMO NOTICE: All unit rates, discounts, and currency conversions below are
 * provisional demo rates until live billing is activated.
 */

export type BillingCycle = 'monthly' | 'semiannual' | 'annual';

export type MembershipCurrencyCode =
  | 'USD'
  | 'MXN'
  | 'ARS'
  | 'BOB'
  | 'BRL'
  | 'CLP'
  | 'COP'
  | 'CRC'
  | 'CUP'
  | 'DOP'
  | 'GTQ'
  | 'HNL'
  | 'HTG'
  | 'NIO'
  | 'PAB'
  | 'PEN'
  | 'PYG'
  | 'UYU'
  | 'VES'
  | 'CAD'
  | 'EUR'
  | 'GBP';

export interface MembershipCurrencySpec {
  code: MembershipCurrencyCode;
  symbol: string;
  rateFromUsd: number;
  decimals: 0 | 2;
  labelEn: string;
  labelEs: string;
}

export interface MembershipSliderLimit {
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  freeIncluded: number;
}

export interface AuthorizedDemoBonusCaps {
  maxBonusVoyagerHours: number;
  maxBonusPersonalizedLessons: number;
  maxBonusGroupTeacherHours: number;
  maxBonusPrivateTeacherHours: number;
  maxBonusElectives: number;
}

export interface CustomMembershipAuthorizedBonuses {
  bonusVoyagerHours: number;
  bonusPersonalizedLessons: number;
  bonusGroupTeacherHours: number;
  bonusPrivateTeacherHours: number;
  bonusElectives: string[];
}

export interface MembershipAdminPricingConfig {
  version: string;
  isProvisionalDemoPricing: boolean;
  freeIncludedBenefits: {
    englishDiagnostic: boolean;
    monthlyVoyagerHours: number;
  };
  /** Provisional unit tariffs in USD per month */
  unitRatesUsd: {
    additionalVoyagerHour: number;
    personalizedLesson: number;
    groupTeacherHour: number;
    privateTeacherHour: number;
  };
  /** Discount applied when billingCycle === 'semiannual' (6 months, e.g. 0.10 = 10% off) */
  semiannualDiscountRate: number;
  /** Discount applied when billingCycle === 'annual' (12 months, e.g. 0.20 = 20% off) */
  annualDiscountRate: number;
  /** Maximum complimentary demo incentives Voyager is authorized to grant during negotiation */
  authorizedDemoBonusCaps: AuthorizedDemoBonusCaps;
  limits: {
    voyagerHours: MembershipSliderLimit;
    personalizedLessons: MembershipSliderLimit;
    groupTeacherHours: MembershipSliderLimit;
    privateTeacherHours: MembershipSliderLimit;
  };
  defaultBillingCycle: BillingCycle;
  defaultCurrency: MembershipCurrencyCode;
  currencies: MembershipCurrencySpec[];
}

export interface CustomMembershipSelection {
  voyagerHours: number;
  personalizedLessons: number;
  groupTeacherHours: number;
  privateTeacherHours: number;
  billingCycle: BillingCycle;
  currency: MembershipCurrencyCode;
  /** Optional authorized complimentary demo benefits reflected on sliders without increasing price */
  authorizedBonuses?: CustomMembershipAuthorizedBonuses;
}

export interface CustomMembershipPriceBreakdown {
  isProvisionalDemoPricing: boolean;
  selection: CustomMembershipSelection;
  billableVoyagerHours: number;
  billablePersonalizedLessons: number;
  billableGroupTeacherHours: number;
  billablePrivateTeacherHours: number;
  appliedBonuses: CustomMembershipAuthorizedBonuses;
  complimentaryValueUsd: number;
  lineItemsUsd: {
    voyagerHoursUsd: number;
    personalizedLessonsUsd: number;
    groupTeacherHoursUsd: number;
    privateTeacherHoursUsd: number;
  };
  periodMonths: 1 | 6 | 12;
  monthlyUsd: number;
  semiannualSubtotalUsd: number;
  semiannualDiscountRate: number;
  semiannualDiscountUsd: number;
  semiannualTotalUsd: number;
  semiannualMonthlyEquivalentUsd: number;
  annualSubtotalUsd: number;
  annualDiscountRate: number;
  annualDiscountUsd: number;
  annualTotalUsd: number;
  annualMonthlyEquivalentUsd: number;
  /** Regular (undiscounted) total in USD for the active billingCycle */
  activeRegularAmountUsd: number;
  /** Discount rate (0, 0.10, 0.20) for the active billingCycle */
  activeDiscountRate: number;
  /** Discount percentage integer (0, 10, 20) for the active billingCycle */
  activeDiscountPercent: number;
  /** Total monetary savings in USD for the active billingCycle */
  activeSavingsUsd: number;
  /** Monthly equivalent in USD for the active billingCycle */
  activeMonthlyEquivalentUsd: number;
  /** Authoritative preferential amount in USD for the active billingCycle */
  activeAmountUsd: number;
  currency: MembershipCurrencySpec;
  /** Authoritative preferential amount converted into the selected currency */
  activeAmountConverted: number;
  formattedPrice: string;
  formattedRegularPrice: string;
  formattedSavingsAmount: string;
  formattedMonthlyEquivalent: string;
  formattedComplimentaryValue: string;
  formattedMonthlyPrice: string;
  formattedSemiannualRegularPrice: string;
  formattedSemiannualTotalPrice: string;
  formattedSemiannualSavingsAmount: string;
  formattedSemiannualMonthlyEquivalent: string;
  formattedAnnualRegularPrice: string;
  formattedAnnualTotalPrice: string;
  formattedAnnualSavingsAmount: string;
  formattedAnnualMonthlyEquivalent: string;
  isFreeTier: boolean;
}

export const MEMBERSHIP_ADMIN_CURRENCIES: MembershipCurrencySpec[] = [
  { code: 'USD', symbol: '$', rateFromUsd: 1, decimals: 2, labelEn: 'USD ($) · United States', labelEs: 'USD ($) · EE.UU.' },
  { code: 'MXN', symbol: '$', rateFromUsd: 20, decimals: 2, labelEn: 'MXN ($) · Mexico', labelEs: 'MXN ($) · México' },
  { code: 'ARS', symbol: '$', rateFromUsd: 1050, decimals: 0, labelEn: 'ARS ($) · Argentina', labelEs: 'ARS ($) · Argentina' },
  { code: 'BOB', symbol: 'Bs', rateFromUsd: 6.91, decimals: 2, labelEn: 'BOB (Bs) · Bolivia', labelEs: 'BOB (Bs) · Bolivia' },
  { code: 'BRL', symbol: 'R$', rateFromUsd: 5.8, decimals: 2, labelEn: 'BRL (R$) · Brazil', labelEs: 'BRL (R$) · Brasil' },
  { code: 'CLP', symbol: '$', rateFromUsd: 960, decimals: 0, labelEn: 'CLP ($) · Chile', labelEs: 'CLP ($) · Chile' },
  { code: 'COP', symbol: '$', rateFromUsd: 4250, decimals: 0, labelEn: 'COP ($) · Colombia', labelEs: 'COP ($) · Colombia' },
  { code: 'CRC', symbol: '₡', rateFromUsd: 515, decimals: 0, labelEn: 'CRC (₡) · Costa Rica', labelEs: 'CRC (₡) · Costa Rica' },
  { code: 'CUP', symbol: '$', rateFromUsd: 24, decimals: 2, labelEn: 'CUP ($) · Cuba', labelEs: 'CUP ($) · Cuba' },
  { code: 'DOP', symbol: 'RD$', rateFromUsd: 60.5, decimals: 2, labelEn: 'DOP (RD$) · Dominican Republic', labelEs: 'DOP (RD$) · Rep. Dominicana' },
  { code: 'GTQ', symbol: 'Q', rateFromUsd: 7.75, decimals: 2, labelEn: 'GTQ (Q) · Guatemala', labelEs: 'GTQ (Q) · Guatemala' },
  { code: 'HNL', symbol: 'L', rateFromUsd: 25.3, decimals: 2, labelEn: 'HNL (L) · Honduras', labelEs: 'HNL (L) · Honduras' },
  { code: 'HTG', symbol: 'G', rateFromUsd: 132, decimals: 0, labelEn: 'HTG (G) · Haiti', labelEs: 'HTG (G) · Haití' },
  { code: 'NIO', symbol: 'C$', rateFromUsd: 36.8, decimals: 2, labelEn: 'NIO (C$) · Nicaragua', labelEs: 'NIO (C$) · Nicaragua' },
  { code: 'PAB', symbol: 'B/.', rateFromUsd: 1, decimals: 2, labelEn: 'PAB (B/.) · Panama', labelEs: 'PAB (B/.) · Panamá' },
  { code: 'PEN', symbol: 'S/', rateFromUsd: 3.75, decimals: 2, labelEn: 'PEN (S/) · Peru', labelEs: 'PEN (S/) · Perú' },
  { code: 'PYG', symbol: '₲', rateFromUsd: 7800, decimals: 0, labelEn: 'PYG (₲) · Paraguay', labelEs: 'PYG (₲) · Paraguay' },
  { code: 'UYU', symbol: '$U', rateFromUsd: 43, decimals: 2, labelEn: 'UYU ($U) · Uruguay', labelEs: 'UYU ($U) · Uruguay' },
  { code: 'VES', symbol: 'Bs.', rateFromUsd: 47, decimals: 2, labelEn: 'VES (Bs.) · Venezuela', labelEs: 'VES (Bs.) · Venezuela' },
  { code: 'CAD', symbol: 'CA$', rateFromUsd: 1.39, decimals: 2, labelEn: 'CAD (CA$) · Canada', labelEs: 'CAD (CA$) · Canadá' },
  { code: 'EUR', symbol: '€', rateFromUsd: 0.92, decimals: 2, labelEn: 'EUR (€) · Euro', labelEs: 'EUR (€) · Euro' },
  { code: 'GBP', symbol: '£', rateFromUsd: 0.79, decimals: 2, labelEn: 'GBP (£) · United Kingdom', labelEs: 'GBP (£) · Reino Unido' },
];

export const MEMBERSHIP_ADMIN_PRICING_CONFIG: MembershipAdminPricingConfig = {
  version: '2026.12-demo-v2',
  isProvisionalDemoPricing: true,
  freeIncludedBenefits: {
    englishDiagnostic: true,
    monthlyVoyagerHours: 1,
  },
  // Established provisional unit rates (USD/month):
  // Default (4h Voyager, 3 lessons, 1h group, 0h private) =
  // (4 - 1) * $2 + 3 * $3 + 1 * $10 + 0 * $25 = $6 + $9 + $10 = $25.00/mo.
  // Free-only combination (1h Voyager, 0 lessons, 0h group, 0h private) = $0.00.
  unitRatesUsd: {
    additionalVoyagerHour: 2.0,
    personalizedLesson: 3.0,
    groupTeacherHour: 10.0,
    privateTeacherHour: 25.0,
  },
  semiannualDiscountRate: 0.1,
  annualDiscountRate: 0.2,
  authorizedDemoBonusCaps: {
    maxBonusVoyagerHours: 4,
    maxBonusPersonalizedLessons: 3,
    maxBonusGroupTeacherHours: 1,
    maxBonusPrivateTeacherHours: 1,
    maxBonusElectives: 3,
  },
  limits: {
    // Phase 5 §5.2: Calculator MUST start at $0 (Discover Voyager baseline: 1 free Voyager hr + free diagnostic)
    voyagerHours: { min: 1, max: 20, step: 1, defaultValue: 1, freeIncluded: 1 },
    personalizedLessons: { min: 0, max: 12, step: 1, defaultValue: 0, freeIncluded: 0 },
    groupTeacherHours: { min: 0, max: 8, step: 1, defaultValue: 0, freeIncluded: 0 },
    privateTeacherHours: { min: 0, max: 8, step: 1, defaultValue: 0, freeIncluded: 0 },
  },
  defaultBillingCycle: 'monthly',
  defaultCurrency: 'USD',
  currencies: MEMBERSHIP_ADMIN_CURRENCIES,
};

export const EMPTY_AUTHORIZED_BONUSES: CustomMembershipAuthorizedBonuses = {
  bonusVoyagerHours: 0,
  bonusPersonalizedLessons: 0,
  bonusGroupTeacherHours: 0,
  bonusPrivateTeacherHours: 0,
  bonusElectives: [],
};

export const DEFAULT_CUSTOM_MEMBERSHIP_SELECTION: CustomMembershipSelection = {
  voyagerHours: MEMBERSHIP_ADMIN_PRICING_CONFIG.limits.voyagerHours.defaultValue,
  personalizedLessons: MEMBERSHIP_ADMIN_PRICING_CONFIG.limits.personalizedLessons.defaultValue,
  groupTeacherHours: MEMBERSHIP_ADMIN_PRICING_CONFIG.limits.groupTeacherHours.defaultValue,
  privateTeacherHours: MEMBERSHIP_ADMIN_PRICING_CONFIG.limits.privateTeacherHours.defaultValue,
  billingCycle: MEMBERSHIP_ADMIN_PRICING_CONFIG.defaultBillingCycle,
  currency: MEMBERSHIP_ADMIN_PRICING_CONFIG.defaultCurrency,
  authorizedBonuses: { ...EMPTY_AUTHORIZED_BONUSES, bonusElectives: [] },
};

/** Phase 5 §5.1–5.2 explicit alias for the $0 Discover Voyager starter configuration. */
export const DISCOVER_VOYAGER_DEFAULT_SELECTION: CustomMembershipSelection = {
  ...DEFAULT_CUSTOM_MEMBERSHIP_SELECTION,
  authorizedBonuses: { ...EMPTY_AUTHORIZED_BONUSES, bonusElectives: [] },
};

function clampInteger(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function resolveMembershipCurrency(
  rawCode?: unknown,
  config: MembershipAdminPricingConfig = MEMBERSHIP_ADMIN_PRICING_CONFIG
): MembershipCurrencySpec {
  const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  return (
    config.currencies.find((c) => c.code === code) ||
    config.currencies.find((c) => c.code === config.defaultCurrency) ||
    config.currencies[0]
  );
}

function sanitizeElectivesList(raw: unknown, maxCount: number, fallback: string[]): string[] {
  if (raw === undefined) return fallback.slice(0, maxCount);
  if (!Array.isArray(raw)) return fallback.slice(0, maxCount);
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
    if (cleaned.length >= maxCount) break;
  }
  return cleaned;
}

export function normalizeBillingCycle(rawValue: unknown, fallback: BillingCycle = 'monthly'): BillingCycle {
  const billingRaw = typeof rawValue === 'string' ? rawValue.trim().toLowerCase() : '';
  if (billingRaw === 'annual' || billingRaw === 'anual' || billingRaw === 'yearly' || billingRaw === '12m') {
    return 'annual';
  }
  if (
    billingRaw === 'semiannual' ||
    billingRaw === 'semi-annual' ||
    billingRaw === 'semi_annual' ||
    billingRaw === 'semestral' ||
    billingRaw === 'biannual' ||
    billingRaw === '6m'
  ) {
    return 'semiannual';
  }
  if (billingRaw === 'monthly' || billingRaw === 'mensual' || billingRaw === '1m') {
    return 'monthly';
  }
  return fallback;
}

export function sanitizeCustomMembershipSelection(
  input: Partial<CustomMembershipSelection> | Record<string, unknown> | null | undefined,
  base: CustomMembershipSelection = DEFAULT_CUSTOM_MEMBERSHIP_SELECTION,
  config: MembershipAdminPricingConfig = MEMBERSHIP_ADMIN_PRICING_CONFIG
): CustomMembershipSelection {
  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const billingCycle = normalizeBillingCycle(raw.billingCycle, base.billingCycle);

  const currencySpec =
    raw.currency !== undefined
      ? resolveMembershipCurrency(raw.currency, config)
      : resolveMembershipCurrency(base.currency, config);

  const voyagerHours = clampInteger(
    raw.voyagerHours,
    config.limits.voyagerHours.min,
    config.limits.voyagerHours.max,
    base.voyagerHours
  );
  const personalizedLessons = clampInteger(
    raw.personalizedLessons,
    config.limits.personalizedLessons.min,
    config.limits.personalizedLessons.max,
    base.personalizedLessons
  );
  const groupTeacherHours = clampInteger(
    raw.groupTeacherHours,
    config.limits.groupTeacherHours.min,
    config.limits.groupTeacherHours.max,
    base.groupTeacherHours
  );
  const privateTeacherHours = clampInteger(
    raw.privateTeacherHours,
    config.limits.privateTeacherHours.min,
    config.limits.privateTeacherHours.max,
    base.privateTeacherHours
  );

  // Merge authorized complimentary demo bonuses (from nested authorizedBonuses or top-level bonus* keys)
  const baseBonuses: CustomMembershipAuthorizedBonuses = {
    ...EMPTY_AUTHORIZED_BONUSES,
    ...(base.authorizedBonuses || {}),
    bonusElectives: Array.isArray(base.authorizedBonuses?.bonusElectives)
      ? [...base.authorizedBonuses.bonusElectives]
      : [],
  };
  const nestedBonuses =
    raw.authorizedBonuses && typeof raw.authorizedBonuses === 'object' && !Array.isArray(raw.authorizedBonuses)
      ? (raw.authorizedBonuses as Record<string, unknown>)
      : {};

  const caps = config.authorizedDemoBonusCaps;
  const maxEligibleVoyagerBonus = Math.min(
    caps.maxBonusVoyagerHours,
    Math.max(0, voyagerHours - config.freeIncludedBenefits.monthlyVoyagerHours)
  );
  const maxEligibleLessonsBonus = Math.min(caps.maxBonusPersonalizedLessons, personalizedLessons);
  const maxEligibleGroupBonus = Math.min(caps.maxBonusGroupTeacherHours, groupTeacherHours);
  const maxEligiblePrivateBonus = Math.min(caps.maxBonusPrivateTeacherHours, privateTeacherHours);

  const rawBonusVoyager =
    nestedBonuses.bonusVoyagerHours !== undefined ? nestedBonuses.bonusVoyagerHours : raw.bonusVoyagerHours;
  const rawBonusLessons =
    nestedBonuses.bonusPersonalizedLessons !== undefined
      ? nestedBonuses.bonusPersonalizedLessons
      : raw.bonusPersonalizedLessons;
  const rawBonusGroup =
    nestedBonuses.bonusGroupTeacherHours !== undefined
      ? nestedBonuses.bonusGroupTeacherHours
      : raw.bonusGroupTeacherHours;
  const rawBonusPrivate =
    nestedBonuses.bonusPrivateTeacherHours !== undefined
      ? nestedBonuses.bonusPrivateTeacherHours
      : raw.bonusPrivateTeacherHours;
  const rawBonusElectives =
    nestedBonuses.bonusElectives !== undefined ? nestedBonuses.bonusElectives : raw.bonusElectives;

  const authorizedBonuses: CustomMembershipAuthorizedBonuses = {
    bonusVoyagerHours: clampInteger(
      rawBonusVoyager,
      0,
      maxEligibleVoyagerBonus,
      Math.min(baseBonuses.bonusVoyagerHours, maxEligibleVoyagerBonus)
    ),
    bonusPersonalizedLessons: clampInteger(
      rawBonusLessons,
      0,
      maxEligibleLessonsBonus,
      Math.min(baseBonuses.bonusPersonalizedLessons, maxEligibleLessonsBonus)
    ),
    bonusGroupTeacherHours: clampInteger(
      rawBonusGroup,
      0,
      maxEligibleGroupBonus,
      Math.min(baseBonuses.bonusGroupTeacherHours, maxEligibleGroupBonus)
    ),
    bonusPrivateTeacherHours: clampInteger(
      rawBonusPrivate,
      0,
      maxEligiblePrivateBonus,
      Math.min(baseBonuses.bonusPrivateTeacherHours, maxEligiblePrivateBonus)
    ),
    bonusElectives: sanitizeElectivesList(
      rawBonusElectives,
      caps.maxBonusElectives,
      baseBonuses.bonusElectives
    ),
  };

  return {
    voyagerHours,
    personalizedLessons,
    groupTeacherHours,
    privateTeacherHours,
    billingCycle,
    currency: currencySpec.code,
    authorizedBonuses,
  };
}

function roundMoney(amount: number, decimals: 0 | 2): number {
  const factor = decimals === 0 ? 1 : 100;
  return Math.round((amount + Number.EPSILON) * factor) / factor;
}

export function formatCurrencyAmount(amount: number, currency: MembershipCurrencySpec): string {
  const safeAmount = Math.max(0, roundMoney(amount, currency.decimals));
  const formattedNumber = safeAmount.toLocaleString('en-US', {
    minimumFractionDigits: currency.decimals,
    maximumFractionDigits: currency.decimals,
  });
  return `${currency.symbol}${formattedNumber}`;
}

export function calculateCustomMembershipPrice(
  input: Partial<CustomMembershipSelection>,
  config: MembershipAdminPricingConfig = MEMBERSHIP_ADMIN_PRICING_CONFIG
): CustomMembershipPriceBreakdown {
  const selection = sanitizeCustomMembershipSelection(input, DEFAULT_CUSTOM_MEMBERSHIP_SELECTION, config);
  const currency = resolveMembershipCurrency(selection.currency, config);
  const appliedBonuses: CustomMembershipAuthorizedBonuses = selection.authorizedBonuses || {
    ...EMPTY_AUTHORIZED_BONUSES,
    bonusElectives: [],
  };

  const freeHours = config.freeIncludedBenefits.monthlyVoyagerHours;
  const billableVoyagerHours = Math.max(
    0,
    selection.voyagerHours - freeHours - appliedBonuses.bonusVoyagerHours
  );
  const billablePersonalizedLessons = Math.max(
    0,
    selection.personalizedLessons - appliedBonuses.bonusPersonalizedLessons
  );
  const billableGroupTeacherHours = Math.max(
    0,
    selection.groupTeacherHours - appliedBonuses.bonusGroupTeacherHours
  );
  const billablePrivateTeacherHours = Math.max(
    0,
    selection.privateTeacherHours - appliedBonuses.bonusPrivateTeacherHours
  );

  const voyagerHoursUsd = roundMoney(billableVoyagerHours * config.unitRatesUsd.additionalVoyagerHour, 2);
  const personalizedLessonsUsd = roundMoney(
    billablePersonalizedLessons * config.unitRatesUsd.personalizedLesson,
    2
  );
  const groupTeacherHoursUsd = roundMoney(
    billableGroupTeacherHours * config.unitRatesUsd.groupTeacherHour,
    2
  );
  const privateTeacherHoursUsd = roundMoney(
    billablePrivateTeacherHours * config.unitRatesUsd.privateTeacherHour,
    2
  );

  const complimentaryValueUsd = roundMoney(
    appliedBonuses.bonusVoyagerHours * config.unitRatesUsd.additionalVoyagerHour +
      appliedBonuses.bonusPersonalizedLessons * config.unitRatesUsd.personalizedLesson +
      appliedBonuses.bonusGroupTeacherHours * config.unitRatesUsd.groupTeacherHour +
      appliedBonuses.bonusPrivateTeacherHours * config.unitRatesUsd.privateTeacherHour,
    2
  );

  const monthlyUsd = roundMoney(
    voyagerHoursUsd + personalizedLessonsUsd + groupTeacherHoursUsd + privateTeacherHoursUsd,
    2
  );

  // Semiannual (6 months)
  const semiannualSubtotalUsd = roundMoney(monthlyUsd * 6, 2);
  const semiannualDiscountUsd = roundMoney(semiannualSubtotalUsd * config.semiannualDiscountRate, 2);
  const semiannualTotalUsd = roundMoney(semiannualSubtotalUsd - semiannualDiscountUsd, 2);
  const semiannualMonthlyEquivalentUsd = roundMoney(semiannualTotalUsd / 6, 2);

  // Annual (12 months)
  const annualSubtotalUsd = roundMoney(monthlyUsd * 12, 2);
  const annualDiscountUsd = roundMoney(annualSubtotalUsd * config.annualDiscountRate, 2);
  const annualTotalUsd = roundMoney(annualSubtotalUsd - annualDiscountUsd, 2);
  const annualMonthlyEquivalentUsd = roundMoney(annualTotalUsd / 12, 2);

  const periodMonths: 1 | 6 | 12 =
    selection.billingCycle === 'annual' ? 12 : selection.billingCycle === 'semiannual' ? 6 : 1;

  const activeRegularAmountUsd =
    selection.billingCycle === 'annual'
      ? annualSubtotalUsd
      : selection.billingCycle === 'semiannual'
        ? semiannualSubtotalUsd
        : monthlyUsd;

  const activeDiscountRate =
    selection.billingCycle === 'annual'
      ? config.annualDiscountRate
      : selection.billingCycle === 'semiannual'
        ? config.semiannualDiscountRate
        : 0;

  const activeSavingsUsd =
    selection.billingCycle === 'annual'
      ? annualDiscountUsd
      : selection.billingCycle === 'semiannual'
        ? semiannualDiscountUsd
        : 0;

  const activeAmountUsd =
    selection.billingCycle === 'annual'
      ? annualTotalUsd
      : selection.billingCycle === 'semiannual'
        ? semiannualTotalUsd
        : monthlyUsd;

  const activeMonthlyEquivalentUsd =
    selection.billingCycle === 'annual'
      ? annualMonthlyEquivalentUsd
      : selection.billingCycle === 'semiannual'
        ? semiannualMonthlyEquivalentUsd
        : monthlyUsd;

  const activeAmountConverted = roundMoney(activeAmountUsd * currency.rateFromUsd, currency.decimals);
  const activeRegularConverted = roundMoney(activeRegularAmountUsd * currency.rateFromUsd, currency.decimals);
  const activeSavingsConverted = roundMoney(activeSavingsUsd * currency.rateFromUsd, currency.decimals);
  const activeMonthlyEqConverted = roundMoney(activeMonthlyEquivalentUsd * currency.rateFromUsd, currency.decimals);
  const complimentaryConverted = roundMoney(complimentaryValueUsd * currency.rateFromUsd, currency.decimals);

  const monthlyConverted = roundMoney(monthlyUsd * currency.rateFromUsd, currency.decimals);
  const semiannualRegularConverted = roundMoney(semiannualSubtotalUsd * currency.rateFromUsd, currency.decimals);
  const semiannualTotalConverted = roundMoney(semiannualTotalUsd * currency.rateFromUsd, currency.decimals);
  const semiannualSavingsConverted = roundMoney(semiannualDiscountUsd * currency.rateFromUsd, currency.decimals);
  const semiannualMonthlyEqConverted = roundMoney(semiannualMonthlyEquivalentUsd * currency.rateFromUsd, currency.decimals);

  const annualRegularConverted = roundMoney(annualSubtotalUsd * currency.rateFromUsd, currency.decimals);
  const annualTotalConverted = roundMoney(annualTotalUsd * currency.rateFromUsd, currency.decimals);
  const annualSavingsConverted = roundMoney(annualDiscountUsd * currency.rateFromUsd, currency.decimals);
  const annualMonthlyEqConverted = roundMoney(annualMonthlyEquivalentUsd * currency.rateFromUsd, currency.decimals);

  return {
    isProvisionalDemoPricing: config.isProvisionalDemoPricing,
    selection,
    billableVoyagerHours,
    billablePersonalizedLessons,
    billableGroupTeacherHours,
    billablePrivateTeacherHours,
    appliedBonuses,
    complimentaryValueUsd,
    lineItemsUsd: {
      voyagerHoursUsd,
      personalizedLessonsUsd,
      groupTeacherHoursUsd,
      privateTeacherHoursUsd,
    },
    periodMonths,
    monthlyUsd,
    semiannualSubtotalUsd,
    semiannualDiscountRate: config.semiannualDiscountRate,
    semiannualDiscountUsd,
    semiannualTotalUsd,
    semiannualMonthlyEquivalentUsd,
    annualSubtotalUsd,
    annualDiscountRate: config.annualDiscountRate,
    annualDiscountUsd,
    annualTotalUsd,
    annualMonthlyEquivalentUsd,
    activeRegularAmountUsd,
    activeDiscountRate,
    activeDiscountPercent: Math.round(activeDiscountRate * 100),
    activeSavingsUsd,
    activeMonthlyEquivalentUsd,
    activeAmountUsd,
    currency,
    activeAmountConverted,
    formattedPrice: formatCurrencyAmount(activeAmountConverted, currency),
    formattedRegularPrice: formatCurrencyAmount(activeRegularConverted, currency),
    formattedSavingsAmount: formatCurrencyAmount(activeSavingsConverted, currency),
    formattedMonthlyEquivalent: formatCurrencyAmount(activeMonthlyEqConverted, currency),
    formattedComplimentaryValue: formatCurrencyAmount(complimentaryConverted, currency),
    formattedMonthlyPrice: formatCurrencyAmount(monthlyConverted, currency),
    formattedSemiannualRegularPrice: formatCurrencyAmount(semiannualRegularConverted, currency),
    formattedSemiannualTotalPrice: formatCurrencyAmount(semiannualTotalConverted, currency),
    formattedSemiannualSavingsAmount: formatCurrencyAmount(semiannualSavingsConverted, currency),
    formattedSemiannualMonthlyEquivalent: formatCurrencyAmount(semiannualMonthlyEqConverted, currency),
    formattedAnnualRegularPrice: formatCurrencyAmount(annualRegularConverted, currency),
    formattedAnnualTotalPrice: formatCurrencyAmount(annualTotalConverted, currency),
    formattedAnnualSavingsAmount: formatCurrencyAmount(annualSavingsConverted, currency),
    formattedAnnualMonthlyEquivalent: formatCurrencyAmount(annualMonthlyEqConverted, currency),
    isFreeTier: monthlyUsd <= 0,
  };
}

/**
 * Calculates immediate payable breakdown for a Partial Sale where unconfirmed
 * human teacher hours are excluded from billing until the teacher confirms availability.
 */
export function calculatePartialSaleAutonomousBreakdown(
  input: Partial<CustomMembershipSelection>,
  config: MembershipAdminPricingConfig = MEMBERSHIP_ADMIN_PRICING_CONFIG
): CustomMembershipPriceBreakdown {
  const clean = sanitizeCustomMembershipSelection(input, DEFAULT_CUSTOM_MEMBERSHIP_SELECTION, config);
  return calculateCustomMembershipPrice(
    {
      ...clean,
      groupTeacherHours: 0,
      privateTeacherHours: 0,
      authorizedBonuses: {
        ...(clean.authorizedBonuses || EMPTY_AUTHORIZED_BONUSES),
        bonusGroupTeacherHours: 0,
        bonusPrivateTeacherHours: 0,
      },
    },
    config
  );
}
