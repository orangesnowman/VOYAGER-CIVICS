/**
 * USA Voyager — CRM, Retention Cadence & Consent Governance Module (Offline Simulation Only)
 *
 * GOVERNANCE NOTICE:
 *  - NO email provider integration, NO outbound emails, NO live automation, NO billing,
 *    NO credential changes, and ZERO PII stored in traceability logs.
 *  - Audits existing consent model (`FollowUpConsentPreferences` in commercialNegotiationService.ts)
 *    and provides a deterministic offline retention/cadence simulator for Owner review.
 */

export type CrmLifecycleSegment =
  | 'visitor'
  | 'demo'
  | 'registered'
  | 'trial'
  | 'subscribed'
  | 'abandoned'
  | 'inactive';

export interface GranularConsentRecord {
  /** Separate explicit opt-in for educational / interest-based emails */
  educationalEmailsOptIn: boolean;
  /** Separate explicit opt-in for trial reminders (welcome, mid-trial, pre-charge notice) */
  trialRemindersOptIn: boolean;
  /** Separate explicit opt-in for commercial follow-up */
  commercialFollowUpOptIn: boolean;
  /** Explicit adult verification (18+ or verified guardian). Minors NEVER receive direct marketing. */
  isVerifiedAdult: boolean;
  isMinor?: boolean;
  /** If set, ALL email cadences halt immediately and permanently until fresh explicit opt-in */
  unsubscribedAtIso?: string | null;
  consentUpdatedAtIso: string;
}

export interface CrmContactSimulationState {
  /** Opaque non-PII identifier (never email, name, or phone) */
  opaqueContactId: string;
  segment: CrmLifecycleSegment;
  primaryInterestTopic: string;
  consent: GranularConsentRecord;
  daysSinceSignup: number;
  engagementScore: 'high' | 'medium' | 'low';
  /** Trial metadata ONLY present after explicit adult choice & acceptance (NEVER set by onboarding) */
  trialState?: {
    explicitlyChosenByAdult: boolean;
    termsAcceptedByAdult: boolean;
    dayOfTrial: number; // 1..7
    firstChargeDateIso: string;
    firstChargeAmountFormatted: string;
  } | null;
  /** Deduplication ledger of step IDs already emitted */
  sentStepIds: string[];
}

export interface RetentionCadenceStep {
  stepId: string;
  segment: CrmLifecycleSegment;
  channel: 'email_simulated_offline';
  contentSource: 'reusable_self_guided_library';
  billableAiGeneration: false;
  subjectSummaryEs: string;
  subjectSummaryEn: string;
  includesUnsubscribeLink: true;
  firstChargeDisclosure?: {
    dateIso: string;
    amountFormatted: string;
  };
}

export interface RetentionEvaluationResult {
  action: 'emit_step' | 'skip_duplicate' | 'blocked_no_consent' | 'blocked_minor' | 'stopped_unsubscribed' | 'stopped_state_change' | 'no_step_due';
  step?: RetentionCadenceStep;
  recommendedFrequencyDays?: number;
  /** Anonymous non-PII traceability record */
  traceRecord: {
    opaqueContactId: string;
    segment: CrmLifecycleSegment;
    action: string;
    stepId: string | null;
    containsPii: false;
    evaluatedAtIso: string;
  };
}

/**
 * Audit summary of existing CRM / lead capture & consent fields in the codebase.
 */
export const EXISTING_CRM_AND_CONSENT_AUDIT = {
  existingFilesAudited: [
    'src/services/commercialNegotiationService.ts (FollowUpConsentPreferences)',
    'src/constitution/phase5CommercialPolicy.ts (commercial continuity & objection handling)',
    'src/services/customMembershipStore.ts (draft/confirmed demo membership)',
    'src/services/membershipPaymentNotifications.ts (demo post-checkout notices)',
  ],
  existingConsentFieldsFound: [
    'authorized (boolean)',
    'preferredChannel (in_app | email | whatsapp | none)',
    'declinedFurtherContact (boolean)',
    'reminderEmailAuthorized (boolean)',
    'freeAcademicMaterialAuthorized (boolean)',
    'contactEmail (string — currently stored in localStorage agreements)',
  ],
  identifiedGaps: [
    'No separate lifecycle segment state machine (visitor/demo/registered/trial/subscribed/abandoned/inactive).',
    'No cadence deduplication ledger or automated stop-on-state-change guard.',
    'No dedicated non-PII traceability schema separating analytics/conversion tracking from contact email.',
    'No explicit trial pre-charge reminder disclosure record (exact date + amount).',
    'No email provider connected (intentionally kept offline per Federico’s instruction).',
  ],
  onboardingTrialInvariant:
    'Onboarding NEVER activates a 7-day trial automatically; trial requires explicit adult choice and explicit acceptance inside the Membership calculator.',
} as const;

/**
 * Pure deterministic offline simulator evaluating whether a retention message is permitted,
 * deduplicated, adaptive to engagement, compliant with minor protection, and zero-PII traced.
 */
export function evaluateOfflineRetentionCadence(
  contact: CrmContactSimulationState,
  nowIso: string = new Date().toISOString()
): RetentionEvaluationResult {
  const makeTrace = (action: RetentionEvaluationResult['action'], stepId: string | null) => ({
    opaqueContactId: contact.opaqueContactId,
    segment: contact.segment,
    action,
    stepId,
    containsPii: false as const,
    evaluatedAtIso: nowIso,
  });

  // 1. Strict Minor Protection: NEVER send marketing or pricing emails to minors
  if (contact.consent.isMinor || !contact.consent.isVerifiedAdult) {
    return {
      action: 'blocked_minor',
      traceRecord: makeTrace('blocked_minor', null),
    };
  }

  // 2. Immediate halt on unsubscribe
  if (contact.consent.unsubscribedAtIso) {
    return {
      action: 'stopped_unsubscribed',
      traceRecord: makeTrace('stopped_unsubscribed', null),
    };
  }

  // 3. Subscribed users stop all acquisition/trial conversion cadences automatically
  if (contact.segment === 'subscribed') {
    return {
      action: 'stopped_state_change',
      traceRecord: makeTrace('stopped_state_change', null),
    };
  }

  // 4. Active 7-day Trial cadence (ONLY if explicitly chosen & accepted by adult)
  if (contact.segment === 'trial') {
    if (!contact.trialState?.explicitlyChosenByAdult || !contact.trialState?.termsAcceptedByAdult) {
      return {
        action: 'blocked_no_consent',
        traceRecord: makeTrace('blocked_no_consent', null),
      };
    }
    if (!contact.consent.trialRemindersOptIn) {
      return {
        action: 'blocked_no_consent',
        traceRecord: makeTrace('blocked_no_consent', null),
      };
    }

    const day = contact.trialState.dayOfTrial;
    let step: RetentionCadenceStep | null = null;
    if (day === 1) {
      step = {
        stepId: 'trial_day1_welcome_tour',
        segment: 'trial',
        channel: 'email_simulated_offline',
        contentSource: 'reusable_self_guided_library',
        billableAiGeneration: false,
        subjectSummaryEs: 'Bienvenida a tu prueba de 7 días + invitación al recorrido opcional y sesión grupal de 20 min',
        subjectSummaryEn: 'Welcome to your 7-day trial + optional tour and 20-min intro group session',
        includesUnsubscribeLink: true,
      };
    } else if (day === 3 || day === 4) {
      step = {
        stepId: 'trial_mid_personalized_suggestion',
        segment: 'trial',
        channel: 'email_simulated_offline',
        contentSource: 'reusable_self_guided_library',
        billableAiGeneration: false,
        subjectSummaryEs: `Sugerencia práctica autoguiada a mitad de prueba sobre: ${contact.primaryInterestTopic}`,
        subjectSummaryEn: `Mid-trial self-guided practice suggestion on: ${contact.primaryInterestTopic}`,
        includesUnsubscribeLink: true,
      };
    } else if (day === 5 || day === 6) {
      step = {
        stepId: 'trial_pre_charge_reminder',
        segment: 'trial',
        channel: 'email_simulated_offline',
        contentSource: 'reusable_self_guided_library',
        billableAiGeneration: false,
        subjectSummaryEs: `Recordatorio claro antes de tu primer cobro: ${contact.trialState.firstChargeAmountFormatted} el ${contact.trialState.firstChargeDateIso} (cancela o ajusta fácil)`,
        subjectSummaryEn: `Clear reminder before your first charge: ${contact.trialState.firstChargeAmountFormatted} on ${contact.trialState.firstChargeDateIso} (easy cancel or adjust)`,
        includesUnsubscribeLink: true,
        firstChargeDisclosure: {
          dateIso: contact.trialState.firstChargeDateIso,
          amountFormatted: contact.trialState.firstChargeAmountFormatted,
        },
      };
    }

    if (!step) {
      return { action: 'no_step_due', traceRecord: makeTrace('no_step_due', null) };
    }
    if (contact.sentStepIds.includes(step.stepId)) {
      return { action: 'skip_duplicate', traceRecord: makeTrace('skip_duplicate', step.stepId) };
    }
    return {
      action: 'emit_step',
      step,
      traceRecord: makeTrace('emit_step', step.stepId),
    };
  }

  // 5. Pre-trial educational & conversion cadence (visitor/demo/registered/abandoned/inactive)
  if (!contact.consent.educationalEmailsOptIn) {
    return {
      action: 'blocked_no_consent',
      traceRecord: makeTrace('blocked_no_consent', null),
    };
  }

  const d = contact.daysSinceSignup;
  const adaptiveWeeklyInterval =
    contact.engagementScore === 'high' ? 7 : contact.engagementScore === 'medium' ? 10 : 14;

  let step: RetentionCadenceStep | null = null;
  if (d === 1) {
    step = {
      stepId: 'pre_day1_free_interest_lesson',
      segment: contact.segment,
      channel: 'email_simulated_offline',
      contentSource: 'reusable_self_guided_library',
      billableAiGeneration: false,
      subjectSummaryEs: `Día 1: Lección gratuita autoguiada sobre ${contact.primaryInterestTopic}`,
      subjectSummaryEn: `Day 1: Free self-guided lesson on ${contact.primaryInterestTopic}`,
      includesUnsubscribeLink: true,
    };
  } else if (d === 3) {
    step = {
      stepId: 'pre_day3_demo_practice_invite',
      segment: contact.segment,
      channel: 'email_simulated_offline',
      contentSource: 'reusable_self_guided_library',
      billableAiGeneration: false,
      subjectSummaryEs: 'Día 3: Invitación a practicar 5 minutos en la demo gratuita sin tarjeta',
      subjectSummaryEn: 'Day 3: Invite to try the free 5-minute no-card demo',
      includesUnsubscribeLink: true,
    };
  } else if (d === 7) {
    if (!contact.consent.commercialFollowUpOptIn) {
      return {
        action: 'blocked_no_consent',
        traceRecord: makeTrace('blocked_no_consent', 'pre_day7_trial_invite'),
      };
    }
    step = {
      stepId: 'pre_day7_trial_invite',
      segment: contact.segment,
      channel: 'email_simulated_offline',
      contentSource: 'reusable_self_guided_library',
      billableAiGeneration: false,
      subjectSummaryEs: 'Día 7: Invitación opcional a la prueba de 7 días con sesión grupal de 20 min',
      subjectSummaryEn: 'Day 7: Optional invite to the 7-day trial with 20-min live intro group session',
      includesUnsubscribeLink: true,
    };
  } else if (d > 7 && (d - 7) % adaptiveWeeklyInterval === 0) {
    const weekIdx = Math.floor((d - 7) / adaptiveWeeklyInterval);
    step = {
      stepId: `pre_weekly_educational_${weekIdx}`,
      segment: contact.segment,
      channel: 'email_simulated_offline',
      contentSource: 'reusable_self_guided_library',
      billableAiGeneration: false,
      subjectSummaryEs: `Lección educativa reutilizable #${weekIdx} (${contact.primaryInterestTopic})`,
      subjectSummaryEn: `Reusable educational lesson #${weekIdx} (${contact.primaryInterestTopic})`,
      includesUnsubscribeLink: true,
    };
  }

  if (!step) {
    return {
      action: 'no_step_due',
      recommendedFrequencyDays: adaptiveWeeklyInterval,
      traceRecord: makeTrace('no_step_due', null),
    };
  }

  if (contact.sentStepIds.includes(step.stepId)) {
    return {
      action: 'skip_duplicate',
      recommendedFrequencyDays: adaptiveWeeklyInterval,
      traceRecord: makeTrace('skip_duplicate', step.stepId),
    };
  }

  return {
    action: 'emit_step',
    step,
    recommendedFrequencyDays: adaptiveWeeklyInterval,
    traceRecord: makeTrace('emit_step', step.stepId),
  };
}
