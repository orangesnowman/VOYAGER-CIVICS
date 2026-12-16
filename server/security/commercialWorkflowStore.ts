/**
 * Server-Side Commercial Workflow, Scheduling Lock, Subscription Lifecycle & CRM Store
 * Enforces Phase 5 (§5.1–§5.7 + Section 3) fail-closed on the server:
 *  - Proposal vs. Binding Agreement separation
 *  - Mandatory §5.6 Availability Validation & atomic concurrent double-booking prevention
 *  - Strict idempotency preventing duplicate payments, invoices, activations, calendar events & notifications
 *  - Auditable recurring membership lifecycle (authorize, renew, modify, pause, resume, cancel, material-change reauth)
 *  - CRM objection & definitive-refusal ledger
 *  - Role-authorized Commercial & Strategic Intelligence reporting with strict institutional isolation
 */

import fs from 'fs';
import path from 'path';
import type { CallerAuthority, UiLanguage } from '../../src/constitution/types.js';
import {
  applyMembershipLifecycleAction,
  authorizeRecurringMembership,
  classifyAndHandleCommercialObjection,
  createCommercialProposal,
  evaluateAutomaticRenewal,
  generateCommercialIntelligenceReport,
  reserveSlotsAtomically,
  transitionProposalToAgreement,
  validateMandatorySchedulingAvailability,
  verifyPaymentAndFulfillAgreement,
  type AvailabilityValidationResult,
  type CalendarRegistrationEvent,
  type CommercialAgreementRecord,
  type CommercialInvoiceRecord,
  type CommercialProposalRecord,
  type CommercialReportDecision,
  type CrmObjectionRecord,
  type GroupSessionCapacityRecord,
  type MembershipLifecycleActionInput,
  type MembershipSubscriptionRecord,
  type PostPaymentFulfillmentPackage,
  type ProposedScheduleSlot,
  type RoleScopedNotification,
  type ServerPaymentVerificationSource,
  type ServiceSelectionDraft,
  type SlotReservationLock,
  type TeacherAvailabilityRecord,
} from '../../src/constitution/phase5CommercialPolicy.js';

export interface CommercialWorkflowLedgerState {
  proposals: CommercialProposalRecord[];
  agreements: CommercialAgreementRecord[];
  availabilityValidations: Record<string, AvailabilityValidationResult>;
  slotLocks: SlotReservationLock[];
  subscriptions: Record<string, MembershipSubscriptionRecord>;
  invoices: CommercialInvoiceRecord[];
  notifications: RoleScopedNotification[];
  calendarEvents: CalendarRegistrationEvent[];
  objections: CrmObjectionRecord[];
  processedIdempotencyKeys: string[];
}

function createEmptyState(): CommercialWorkflowLedgerState {
  return {
    proposals: [],
    agreements: [],
    availabilityValidations: {},
    slotLocks: [],
    subscriptions: {},
    invoices: [],
    notifications: [],
    calendarEvents: [],
    objections: [],
    processedIdempotencyKeys: [],
  };
}

export class CommercialWorkflowStore {
  private readonly filePath: string | null;
  private state: CommercialWorkflowLedgerState;

  constructor(filePath: string | null = path.join(process.cwd(), '.voyager_commercial_workflow.json')) {
    this.filePath = filePath;
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): CommercialWorkflowLedgerState {
    if (!this.filePath) return createEmptyState();
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
            agreements: Array.isArray(parsed.agreements) ? parsed.agreements : [],
            availabilityValidations:
              parsed.availabilityValidations && typeof parsed.availabilityValidations === 'object'
                ? parsed.availabilityValidations
                : {},
            slotLocks: Array.isArray(parsed.slotLocks) ? parsed.slotLocks : [],
            subscriptions:
              parsed.subscriptions && typeof parsed.subscriptions === 'object'
                ? parsed.subscriptions
                : {},
            invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
            notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
            calendarEvents: Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : [],
            objections: Array.isArray(parsed.objections) ? parsed.objections : [],
            processedIdempotencyKeys: Array.isArray(parsed.processedIdempotencyKeys)
              ? parsed.processedIdempotencyKeys
              : [],
          };
        }
      }
    } catch {
      // Fall back safely to empty state if file is unreadable/corrupt
    }
    return createEmptyState();
  }

  private persist(): void {
    if (!this.filePath) return;
    try {
      const payload = JSON.stringify(this.state, null, 2);
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, payload, { mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Non-fatal in ephemeral/read-only test containers
    }
  }

  getSnapshot(): CommercialWorkflowLedgerState {
    return this.state;
  }

  hasProcessedIdempotencyKey(key: string): boolean {
    return this.state.processedIdempotencyKeys.includes(key);
  }

  isCustomerFollowUpBlocked(customerUid: string): boolean {
    const relevant = this.state.objections.filter((o) => o.customerUid === customerUid);
    if (relevant.length === 0) return false;
    return relevant[relevant.length - 1].followUpBlocked === true;
  }

  /**
   * Stage 3 (§5.6): Validates scheduling availability against verified Google Calendar busy
   * intervals, group capacities, and active concurrent locks, acquiring atomic holds on success.
   */
  validateAndReserveSchedule(params: {
    customerUid: string;
    proposalId: string;
    proposedSlots: ProposedScheduleSlot[];
    teacherAvailabilityById: Record<string, TeacherAvailabilityRecord>;
    groupCapacities?: Record<string, GroupSessionCapacityRecord>;
    acquireHolds?: boolean;
    nowIso?: string;
  }): {
    validation: AvailabilityValidationResult;
    acquiredLocks: SlotReservationLock[];
    lockError?: string;
  } {
    const validation = validateMandatorySchedulingAvailability({
      proposedSlots: params.proposedSlots,
      teacherAvailabilityById: params.teacherAvailabilityById,
      activeReservations: this.state.slotLocks,
      groupCapacities: params.groupCapacities,
      customerUid: params.customerUid,
      nowIso: params.nowIso,
    });

    this.state.availabilityValidations[validation.validationId] = validation;

    if (!validation.canProceedToAgreement || params.acquireHolds === false) {
      this.persist();
      return { validation, acquiredLocks: [] };
    }

    const holdResult = reserveSlotsAtomically({
      existingLocks: this.state.slotLocks,
      proposedSlots: validation.confirmedSlots,
      customerUid: params.customerUid,
      proposalId: params.proposalId,
      nowIso: params.nowIso,
    });

    if (!holdResult.ok) {
      const blockedValidation: AvailabilityValidationResult = {
        ...validation,
        status: 'CONFLICT_DETECTED',
        canProceedToAgreement: false,
        canProceedToPayment: false,
        blockingReason: holdResult.conflictReason || 'CONCURRENT_DOUBLE_BOOKING_BLOCKED',
      };
      this.state.availabilityValidations[validation.validationId] = blockedValidation;
      this.persist();
      return {
        validation: blockedValidation,
        acquiredLocks: [],
        lockError: holdResult.conflictReason,
      };
    }

    this.state.slotLocks = holdResult.nextLocks;
    this.persist();
    return {
      validation,
      acquiredLocks: holdResult.acquiredLocks,
    };
  }

  /**
   * Stage 2 (§5.5): Creates a non-binding commercial Proposal.
   */
  createProposal(params: {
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
    const res = createCommercialProposal(params);
    if (!res.ok) return res;
    this.state.proposals.push(res.proposal);
    this.persist();
    return res;
  }

  markProposalUnsuccessful(proposalId: string, status: 'DECLINED' | 'EXPIRED', reason: string): boolean {
    const prop = this.state.proposals.find((p) => p.proposalId === proposalId);
    if (!prop) return false;
    prop.status = status;
    prop.unsuccessfulReason = reason;
    this.persist();
    return true;
  }

  /**
   * Stage 4 (§5.5 + §5.6): Transitions an existing Proposal into a binding Commercial Agreement
   * ONLY after explicit customer acceptance and passing §5.6 Availability Validation.
   */
  createAgreement(params: {
    proposalId: string;
    caller: CallerAuthority;
    explicitCustomerAcceptance: boolean;
    explicitRecurringPaymentAuthorized: boolean;
    guardianConsentVerified?: boolean;
    availabilityValidationId?: string | null;
    nowIso?: string;
  }): { ok: true; agreement: CommercialAgreementRecord } | { ok: false; errorCode: string; reason: string } {
    const proposal = this.state.proposals.find((p) => p.proposalId === params.proposalId);
    if (!proposal) {
      return {
        ok: false,
        errorCode: 'PROPOSAL_NOT_FOUND',
        reason: 'Referenced proposal does not exist.',
      };
    }
    if (proposal.customerUid !== params.caller.uid && !params.caller.isSuperAdmin) {
      return {
        ok: false,
        errorCode: 'PROPOSAL_OWNERSHIP_MISMATCH',
        reason: 'Only the proposal customer or Super Administrator may accept this proposal.',
      };
    }

    const validation = params.availabilityValidationId
      ? this.state.availabilityValidations[params.availabilityValidationId] ?? null
      : null;

    const res = transitionProposalToAgreement({
      proposal,
      caller: params.caller,
      explicitCustomerAcceptance: params.explicitCustomerAcceptance,
      explicitRecurringPaymentAuthorized: params.explicitRecurringPaymentAuthorized,
      guardianConsentVerified: params.guardianConsentVerified,
      availabilityValidation: validation,
      nowIso: params.nowIso,
    });
    if (!res.ok) return res;

    proposal.status = 'CONVERTED_TO_AGREEMENT';
    this.state.agreements.push(res.agreement);
    this.persist();
    return res;
  }

  /**
   * Stages 5, 6 & 7 (§5.5): Verifies server-authoritative payment, revalidates schedule if supplied,
   * activates entitlements, generates formal invoice, confirms slot reservations, registers calendar
   * events, and stores role-appropriate notifications idempotently.
   */
  fulfillAgreement(params: {
    agreementId: string;
    paymentVerificationSource: ServerPaymentVerificationSource;
    verifiedPaymentId: string;
    serverVerifiedAmountCents: number;
    idempotencyKey: string;
    preCommitmentAvailabilityRevalidation?: AvailabilityValidationResult | null;
    nowIso?: string;
  }):
    | { ok: true; replayed: boolean; fulfillment: PostPaymentFulfillmentPackage | null }
    | { ok: false; errorCode: string; reason: string } {
    const agreementIndex = this.state.agreements.findIndex(
      (a) => a.agreementId === params.agreementId
    );
    if (agreementIndex === -1) {
      return {
        ok: false,
        errorCode: 'AGREEMENT_NOT_FOUND',
        reason: 'Referenced binding Agreement was not found.',
      };
    }

    const processedSet = new Set(this.state.processedIdempotencyKeys);
    const result = verifyPaymentAndFulfillAgreement({
      agreement: this.state.agreements[agreementIndex],
      paymentVerificationSource: params.paymentVerificationSource,
      verifiedPaymentId: params.verifiedPaymentId,
      serverVerifiedAmountCents: params.serverVerifiedAmountCents,
      idempotencyKey: params.idempotencyKey,
      processedIdempotencyKeys: processedSet,
      preCommitmentAvailabilityRevalidation: params.preCommitmentAvailabilityRevalidation,
      nowIso: params.nowIso,
    });

    if (!result.ok) return result;
    if (result.replayed || !result.fulfillment) return result;

    const pkg = result.fulfillment;
    this.state.agreements[agreementIndex] = pkg.agreement;
    this.state.invoices.push(pkg.invoice);
    this.state.notifications.push(...pkg.notifications);
    this.state.calendarEvents.push(...pkg.calendarEvents);
    this.state.processedIdempotencyKeys.push(params.idempotencyKey);

    // Promote HELD locks for this proposal to CONFIRMED
    const propId = pkg.agreement.proposalId;
    this.state.slotLocks = this.state.slotLocks.map((lock) =>
      lock.proposalId === propId && lock.customerUid === pkg.agreement.customerUid
        ? { ...lock, status: 'CONFIRMED' }
        : lock
    );

    this.persist();
    return result;
  }

  /**
   * §5.3: Authorizes recurring membership or applies modify/pause/resume/cancel/material-change
   * actions with immutable audit history.
   */
  authorizeSubscription(params: {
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
    const subscriptionId = `sub_${params.customerUid}`;
    const res = authorizeRecurringMembership({
      subscriptionId,
      ...params,
    });
    if (!res.ok) return res;
    this.state.subscriptions[params.customerUid] = res.subscription;
    this.persist();
    return res;
  }

  getSubscription(customerUid: string): MembershipSubscriptionRecord | null {
    return this.state.subscriptions[customerUid] ?? null;
  }

  mutateSubscription(params: {
    customerUid: string;
    caller: CallerAuthority;
    action: MembershipLifecycleActionInput;
    nowIso?: string;
  }): { ok: true; subscription: MembershipSubscriptionRecord } | { ok: false; errorCode: string; reason: string } {
    const existing = this.state.subscriptions[params.customerUid];
    if (!existing) {
      return {
        ok: false,
        errorCode: 'SUBSCRIPTION_NOT_FOUND',
        reason: 'No membership subscription record exists for this customer.',
      };
    }
    const res = applyMembershipLifecycleAction({
      subscription: existing,
      caller: params.caller,
      action: params.action,
      nowIso: params.nowIso,
    });
    if (!res.ok) return res;
    this.state.subscriptions[params.customerUid] = res.subscription;
    this.persist();
    return res;
  }

  processRenewalCycle(params: {
    customerUid: string;
    renewalIdempotencyKey: string;
    nowIso?: string;
  }) {
    const existing = this.state.subscriptions[params.customerUid];
    if (!existing) {
      return {
        ok: false as const,
        reason: 'SUBSCRIPTION_NOT_FOUND',
      };
    }
    const evaluation = evaluateAutomaticRenewal({
      subscription: existing,
      renewalIdempotencyKey: params.renewalIdempotencyKey,
      nowIso: params.nowIso,
    });
    this.state.subscriptions[params.customerUid] = evaluation.updatedSubscription;
    this.persist();
    return { ok: true as const, ...evaluation };
  }

  /**
   * §5.7: Classifies, handles, and persists customer objections & definitive refusals.
   */
  recordObjection(params: {
    customerUid: string;
    institutionId?: string | null;
    message: string;
    selectedLang?: UiLanguage;
    nowIso?: string;
  }): CrmObjectionRecord {
    const record = classifyAndHandleCommercialObjection(params);
    this.state.objections.push(record);
    this.persist();
    return record;
  }

  /**
   * Section 3: Role-authorized, institution-isolated Commercial & Strategic Intelligence Report.
   */
  generateIntelligenceReport(params: {
    caller: CallerAuthority;
    requestedInstitutionId?: string | null;
    nowIso?: string;
  }): CommercialReportDecision {
    return generateCommercialIntelligenceReport({
      caller: params.caller,
      requestedInstitutionId: params.requestedInstitutionId,
      nowIso: params.nowIso,
      dataset: {
        proposals: this.state.proposals,
        agreements: this.state.agreements,
        invoices: this.state.invoices,
        subscriptions: Object.values(this.state.subscriptions),
        objections: this.state.objections,
      },
    });
  }
}

export const serverCommercialWorkflowStore = new CommercialWorkflowStore();
