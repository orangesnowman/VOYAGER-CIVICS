/**
 * Shared Custom Membership Store
 *
 * Keeps the interactive CustomMembershipBuilder UI, Voyager Live Voice Assistant,
 * and Student Profile ecosystem synchronized in real time.
 */

import {
  calculateCustomMembershipPrice,
  CustomMembershipPriceBreakdown,
  CustomMembershipSelection,
  DEFAULT_CUSTOM_MEMBERSHIP_SELECTION,
  DISCOVER_VOYAGER_DEFAULT_SELECTION,
  EMPTY_AUTHORIZED_BONUSES,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  sanitizeCustomMembershipSelection,
} from '../config/membershipPricingConfig';
import {
  resolveServiceBasedEntitlements,
  type ServiceBasedEntitlements,
  type StandaloneServicePurchase,
} from '../constitution/phase5CommercialPolicy';
import { emitVoyagerEcosystemEvent, NormalizedPlanId } from './voyagerSystemContext';
import { getAuthHeaders } from './firebaseAuth';

export const VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT = 'voyager:custom-membership-updated';
const DRAFT_STORAGE_KEY = 'voyager_custom_membership_draft';
const CONFIRMED_STORAGE_KEY = 'voyager_custom_membership_confirmed';

export type MembershipUpdateSource = 'user' | 'voyager' | 'system';

export interface CustomMembershipUpdateDetail {
  selection: CustomMembershipSelection;
  breakdown: CustomMembershipPriceBreakdown;
  source: MembershipUpdateSource;
  rationale?: string;
  updatedAt: string;
}

export interface ConfirmedDemoMembershipRecord {
  selection: CustomMembershipSelection;
  breakdown: CustomMembershipPriceBreakdown;
  confirmedAt: string;
  isDemo: true;
  confirmationId: string;
}

export function readCustomMembershipDraft(): CustomMembershipSelection {
  if (typeof window === 'undefined') return { ...DEFAULT_CUSTOM_MEMBERSHIP_SELECTION };
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return sanitizeCustomMembershipSelection(parsed, DEFAULT_CUSTOM_MEMBERSHIP_SELECTION);
    }
    const savedCurrency = localStorage.getItem('voyager_membership_currency');
    if (savedCurrency) {
      return sanitizeCustomMembershipSelection(
        { currency: savedCurrency as any },
        DEFAULT_CUSTOM_MEMBERSHIP_SELECTION
      );
    }
  } catch {
    // ignore storage access issues
  }
  return { ...DEFAULT_CUSTOM_MEMBERSHIP_SELECTION };
}

export function readConfirmedDemoMembership(): ConfirmedDemoMembershipRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CONFIRMED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.selection && parsed.confirmedAt) {
        const cleanSelection = sanitizeCustomMembershipSelection(parsed.selection);
        return {
          selection: cleanSelection,
          breakdown: calculateCustomMembershipPrice(cleanSelection),
          confirmedAt: String(parsed.confirmedAt),
          isDemo: true,
          confirmationId: String(parsed.confirmationId || 'DEMO-CUSTOM'),
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveCustomMembershipDraft(
  patch: Partial<CustomMembershipSelection> & {
    bonusVoyagerHours?: number;
    bonusPersonalizedLessons?: number;
    bonusGroupTeacherHours?: number;
    bonusPrivateTeacherHours?: number;
    bonusElectives?: string[];
  },
  options?: { source?: MembershipUpdateSource; rationale?: string }
): CustomMembershipUpdateDetail {
  const current = readCustomMembershipDraft();
  const merged = sanitizeCustomMembershipSelection(patch, current, MEMBERSHIP_ADMIN_PRICING_CONFIG);
  const breakdown = calculateCustomMembershipPrice(merged, MEMBERSHIP_ADMIN_PRICING_CONFIG);
  const source: MembershipUpdateSource = options?.source || 'user';

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(merged));
      localStorage.setItem('voyager_membership_currency', merged.currency);
    } catch {
      // ignore storage quota errors
    }

    const detail: CustomMembershipUpdateDetail = {
      selection: merged,
      breakdown,
      source,
      rationale: options?.rationale,
      updatedAt: new Date().toISOString(),
    };

    window.dispatchEvent(
      new CustomEvent<CustomMembershipUpdateDetail>(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, {
        detail,
      })
    );

    return detail;
  }

  return {
    selection: merged,
    breakdown,
    source,
    rationale: options?.rationale,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Phase 5 §5.2: Resets the Personalized Membership Calculator draft back to
 * the $0 Discover Voyager baseline (1 free monthly Voyager hour + free diagnostic, 0 paid add-ons)
 * while preserving the user's preferred display currency.
 */
export function resetCustomMembershipDraft(options?: {
  source?: MembershipUpdateSource;
  preserveCurrency?: boolean;
}): CustomMembershipUpdateDetail {
  const current = readCustomMembershipDraft();
  const resetSelection: CustomMembershipSelection = {
    ...DISCOVER_VOYAGER_DEFAULT_SELECTION,
    currency: options?.preserveCurrency === false ? 'USD' : current.currency,
    authorizedBonuses: { ...EMPTY_AUTHORIZED_BONUSES, bonusElectives: [] },
  };
  const breakdown = calculateCustomMembershipPrice(resetSelection, MEMBERSHIP_ADMIN_PRICING_CONFIG);
  const source: MembershipUpdateSource = options?.source || 'user';
  const updatedAt = new Date().toISOString();

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(resetSelection));
      if (options?.preserveCurrency === false) {
        localStorage.setItem('voyager_membership_currency', resetSelection.currency);
      }
    } catch {
      // ignore storage quota errors
    }

    const detail: CustomMembershipUpdateDetail = {
      selection: resetSelection,
      breakdown,
      source,
      rationale: 'Reset membership draft to Discover Voyager ($0 baseline).',
      updatedAt,
    };
    window.dispatchEvent(
      new CustomEvent<CustomMembershipUpdateDetail>(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, {
        detail,
      })
    );
    return detail;
  }

  return {
    selection: resetSelection,
    breakdown,
    source,
    rationale: 'Reset membership draft to Discover Voyager ($0 baseline).',
    updatedAt,
  };
}

/**
 * Phase 5 §5.2: Resolves active service-based entitlements from the confirmed custom
 * membership + standalone purchases while preserving legacy customer metadata without
 * relying on obsolete Free/Basic/Pro access gates.
 */
export function getActiveServiceEntitlements(params?: {
  standalonePurchases?: StandaloneServicePurchase[];
  preservedLegacyPlanMetadata?: string | null;
  preservedLegacyBenefits?: string[];
}): ServiceBasedEntitlements {
  const confirmed = readConfirmedDemoMembership();
  const activeSelection = confirmed?.selection ?? DISCOVER_VOYAGER_DEFAULT_SELECTION;
  return resolveServiceBasedEntitlements({
    activeSelection,
    standalonePurchases: params?.standalonePurchases,
    preservedLegacyPlanMetadata: params?.preservedLegacyPlanMetadata,
    preservedLegacyBenefits: params?.preservedLegacyBenefits,
  });
}

/**
 * Maps a confirmed custom membership selection to the closest legacy capability
 * tier (`FREE` | `BASIC` | `PRO`) so existing ecosystem checks remain backward-compatible.
 */
export function deriveLegacyPlanFromCustomSelection(
  selection: CustomMembershipSelection
): NormalizedPlanId {
  const breakdown = calculateCustomMembershipPrice(selection);
  if (breakdown.isFreeTier) return 'FREE';
  if (
    selection.voyagerHours >= 7 ||
    selection.personalizedLessons >= 5 ||
    selection.groupTeacherHours >= 2 ||
    selection.privateTeacherHours >= 1
  ) {
    return 'PRO';
  }
  return 'BASIC';
}

export function confirmCustomMembershipDemo(
  selection: CustomMembershipSelection,
  confirmationId?: string
): ConfirmedDemoMembershipRecord {
  const cleanSelection = sanitizeCustomMembershipSelection(selection);
  const breakdown = calculateCustomMembershipPrice(cleanSelection);
  const record: ConfirmedDemoMembershipRecord = {
    selection: cleanSelection,
    breakdown,
    confirmedAt: new Date().toISOString(),
    isDemo: true,
    confirmationId:
      confirmationId || `DEMO-${Date.now().toString(36).toUpperCase().slice(-6)}`,
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CONFIRMED_STORAGE_KEY, JSON.stringify(record));
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(cleanSelection));
      localStorage.setItem('voyager_membership_currency', cleanSelection.currency);

      // Sync lightweight compatibility metadata into voyager_user_account
      const rawAccount = localStorage.getItem('voyager_user_account');
      if (rawAccount) {
        const parsed = JSON.parse(rawAccount);
        if (parsed && typeof parsed === 'object') {
          parsed.plan = deriveLegacyPlanFromCustomSelection(cleanSelection);
          parsed.customMembership = {
            ...cleanSelection,
            monthlyUsd: breakdown.monthlyUsd,
            activeAmountUsd: breakdown.activeAmountUsd,
            confirmedAt: record.confirmedAt,
            isDemo: true,
          };
          localStorage.setItem('voyager_user_account', JSON.stringify(parsed));
          window.dispatchEvent(new Event('voyager_profile_updated'));
        }
      }
    } catch {
      // ignore storage errors
    }

    const legacyPlan = deriveLegacyPlanFromCustomSelection(cleanSelection);
    const b = breakdown.appliedBonuses;
    const bonusNotes = [
      b.bonusVoyagerHours > 0 ? `+${b.bonusVoyagerHours}h Voyager` : '',
      b.bonusPersonalizedLessons > 0 ? `+${b.bonusPersonalizedLessons} lessons` : '',
      b.bonusGroupTeacherHours > 0 ? `+${b.bonusGroupTeacherHours}h group` : '',
      b.bonusPrivateTeacherHours > 0 ? `+${b.bonusPrivateTeacherHours}h private` : '',
      b.bonusElectives.length > 0 ? `electives: ${b.bonusElectives.join(', ')}` : '',
    ].filter(Boolean);
    const bonusSuffix = bonusNotes.length > 0 ? `; pilot bonuses: ${bonusNotes.join(', ')}` : '';
    emitVoyagerEcosystemEvent({
      kind: 'plan_changed',
      sourceCard: 'custom_membership',
      plan: legacyPlan,
      summaryEn: `Student confirmed a custom demo membership (${cleanSelection.voyagerHours}h Voyager, ${cleanSelection.personalizedLessons} personalized lessons, ${cleanSelection.groupTeacherHours}h group teacher, ${cleanSelection.privateTeacherHours}h private teacher; ${cleanSelection.billingCycle}, ${breakdown.formattedPrice}${bonusSuffix}).`,
      summaryEs: `El estudiante confirmó su membresía personalizada en modo demo (${cleanSelection.voyagerHours} h Voyager, ${cleanSelection.personalizedLessons} lecciones personalizadas, ${cleanSelection.groupTeacherHours} h grupales con docente, ${cleanSelection.privateTeacherHours} h privadas con docente; ${cleanSelection.billingCycle === 'annual' ? 'anual' : cleanSelection.billingCycle === 'semiannual' ? 'semestral' : 'mensual'}, ${breakdown.formattedPrice}${bonusSuffix}).`,
    });
  }

  return record;
}

export async function validateCustomMembershipOnBackend(
  selection: CustomMembershipSelection
): Promise<CustomMembershipPriceBreakdown | null> {
  try {
    const res = await fetch('/api/membership/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.validated && data?.pricing) {
      return data.pricing as CustomMembershipPriceBreakdown;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveDemoMembershipOnBackend(
  selection: CustomMembershipSelection,
  confirmedByUser: boolean
): Promise<{
  success: boolean;
  confirmationId?: string;
  pricing?: CustomMembershipPriceBreakdown;
  error?: string;
}> {
  if (!confirmedByUser) {
    return { success: false, error: 'Explicit user confirmation is required.' };
  }
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/membership/save-demo-selection', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...selection, confirmedByUser: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { success: false, error: data?.error || 'Validation failed.' };
    }
    return {
      success: true,
      confirmationId: data.confirmationId,
      pricing: data.pricing,
    };
  } catch {
    return { success: false, error: 'Network error contacting backend.' };
  }
}
