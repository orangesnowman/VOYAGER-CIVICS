import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
  load(url, context, nextLoad) {
    if (/\.(png|jpe?g|webp|gif|svg|css)$/i.test(url)) {
      return { format: 'module', shortCircuit: true, source: 'export default "";' };
    }
    return nextLoad(url, context);
  },
});

// Minimal deterministic browser storage & window shim for Node tsx execution
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

const localStorageShim = new MemoryStorage();
const sessionStorageShim = new MemoryStorage();
const dispatchedEvents: Array<{ type: string; detail?: any }> = [];

class CustomEventShim<T = any> {
  type: string;
  detail: T;
  constructor(type: string, init?: { detail?: T }) {
    this.type = type;
    this.detail = init?.detail as T;
  }
}

class EventShim {
  type: string;
  constructor(type: string) {
    this.type = type;
  }
}

(globalThis as any).localStorage = localStorageShim;
(globalThis as any).sessionStorage = sessionStorageShim;
(globalThis as any).CustomEvent = CustomEventShim;
(globalThis as any).Event = EventShim;
(globalThis as any).document = {
  visibilityState: 'visible',
  addEventListener() {},
  removeEventListener() {},
};
(globalThis as any).window = {
  localStorage: localStorageShim,
  sessionStorage: sessionStorageShim,
  dispatchEvent(evt: any) {
    dispatchedEvents.push({ type: evt?.type, detail: evt?.detail });
    return true;
  },
  addEventListener() {},
  removeEventListener() {},
};

const {
  calculateCustomMembershipPrice,
  DISCOVER_VOYAGER_DEFAULT_SELECTION,
} = await import('../src/config/membershipPricingConfig');
const {
  readConfirmedDemoMembership,
  readCustomMembershipDraft,
  saveCustomMembershipDraft,
  confirmCustomMembershipDemo,
} = await import('../src/services/customMembershipStore');
const {
  acceptCommercialProposal,
  hasActiveProposalCondition,
  readCommercialAgreements,
  readCommercialOpportunities,
  readFinalizedCommercialAgreements,
  resetMembershipCalculator,
  saveCommercialAgreements,
  saveProposalPendingApproval,
  stripUndefinedDeep,
  upsertCommercialOpportunity,
  upsertCommercialTasksToCalendar,
  VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT,
} = await import('../src/services/commercialNegotiationService');
const {
  applyVoiceResetMembershipCalculator,
  executeVoiceAssistantAction,
} = await import('../src/domain/VoyagerVoiceAssistant');
const {
  buildVoyagerLiveSystemSnapshot,
  emitVoyagerEcosystemEvent,
} = await import('../src/services/voyagerSystemContext');
const {
  isToolAuthorizedForSession,
  resolveAllowedToolNames,
} = await import('../src/constitution/toolPermissions');

let passed = 0;
function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`PASS [${passed}]: ${name}`);
    })
    .catch((err) => {
      console.error(`FAIL: ${name}`);
      console.error(err);
      process.exit(1);
    });
}

function seedProtectedAndDirtyState() {
  localStorageShim.clear();
  sessionStorageShim.clear();
  dispatchedEvents.length = 0;

  // Protected user personal profile + active membership + finalized commercial record
  const protectedAccount = {
    uid: 'uid-federico-001',
    studentId: 'STU-001',
    name: 'Federico Sandoval',
    email: 'theorangesnowman@gmail.com',
    plan: 'PRO',
    purchasedHours: 12,
    goal: 'Executive English fluency',
    interests: 'Aviation, History',
    commercialRecord: {
      confirmationId: 'CONF-FINAL-9001',
      closingMode: 'full_sale',
      activatedAt: '2026-10-01T12:00:00.000Z',
      agreements: {
        id: 'agr-final-9001',
        proposalFolio: 'VOY-2026-9001',
        proposalStatus: 'accepted',
        agreedSchedules: [
          {
            id: 'finalized-slot-1',
            kind: 'private_teacher',
            title: 'Clase privada finalizada',
            dateKey: '2026-10-10',
            startTime: '18:00',
            durationMinutes: 60,
            recurrence: 'weekly',
            status: 'confirmed',
            availabilitySource: 'demo_simulation',
          },
        ],
      },
      isDemo: true,
    },
  };
  localStorageShim.setItem('voyager_user_account', JSON.stringify(protectedAccount));

  // Protected active confirmed membership
  confirmCustomMembershipDemo(
    {
      voyagerHours: 8,
      personalizedLessons: 4,
      groupTeacherHours: 2,
      privateTeacherHours: 1,
      billingCycle: 'annual',
      currency: 'USD',
    },
    'CONF-ACTIVE-777'
  );

  // Protected credit cards & completed invoices
  const protectedCards = [
    {
      id: 'card-4242',
      brand: 'Visa',
      last4: '4242',
      expiry: '08/29',
      cardholderName: 'Federico Sandoval',
      billingEmail: 'theorangesnowman@gmail.com',
      zipCode: '10001',
    },
  ];
  localStorageShim.setItem('voyager_saved_payment_method', JSON.stringify(protectedCards[0]));
  localStorageShim.setItem('voyager_saved_payment_methods', JSON.stringify(protectedCards));

  const protectedBills = [
    {
      id: 'bill-2026-11',
      invoiceNumber: 'VOY-2026-1101',
      amount: 49,
      status: 'paid',
      cardLabel: 'Visa •••• 4242',
      billingEmail: 'theorangesnowman@gmail.com',
    },
  ];
  localStorageShim.setItem('voyager_monthly_bills', JSON.stringify(protectedBills));

  // Protected personal + finalized calendar tasks
  localStorageShim.setItem(
    'voyager_student_personal_tasks',
    JSON.stringify([
      {
        id: 'personal-study-1',
        title: 'Mi repaso personal',
        dateKey: '2026-12-15',
        completed: false,
      },
      {
        id: 'commercial-finalized-slot-1',
        title: '18:00 · Clase privada finalizada',
        dateKey: '2026-10-10',
        commercialStatus: 'confirmed',
      },
    ])
  );

  // Protected finalized opportunity
  upsertCommercialOpportunity({
    id: 'opp-final-1',
    teacherId: 'teacher-alejandra',
    teacherName: 'Alejandra François',
    outcome: 'full_sale',
    closingMode: 'full_sale',
    agreements: readCommercialAgreements(),
    proposalSnapshot: {
      voyagerHours: 8,
      personalizedLessons: 4,
      groupTeacherHours: 2,
      privateTeacherHours: 1,
      billingCycle: 'annual',
      currency: 'USD',
    },
    pricingBreakdown: calculateCustomMembershipPrice({
      voyagerHours: 8,
      personalizedLessons: 4,
      groupTeacherHours: 2,
      privateTeacherHours: 1,
      billingCycle: 'annual',
      currency: 'USD',
    }),
  });

  // NOW add DIRTY temporary calculator + negotiation + schedule + objection + warning state
  const dirtyDraft = saveCustomMembershipDraft(
    {
      voyagerHours: 10,
      personalizedLessons: 6,
      groupTeacherHours: 3,
      privateTeacherHours: 2,
      billingCycle: 'annual',
      currency: 'MXN',
      bonusVoyagerHours: 2,
      bonusPersonalizedLessons: 1,
      bonusElectives: ['Business'],
    },
    { source: 'voyager', rationale: 'Temporary negotiation draft' }
  );

  saveCommercialAgreements(
    {
      selectedServices: dirtyDraft.selection,
      membershipModality: 'annual',
      budgetText: '$65/mes máximo',
      budgetMonthlyUsd: 65,
      availableDays: ['Lunes', 'Miércoles', 'Viernes'],
      availableTimeWindows: 'Tarde (12–18), Noche (18–21)',
      teacherPreferences: 'Alejandra François',
      personalizedLessonsFocus: ['Negociación ejecutiva'],
      pendingConfirmations: ['Confirmar lunes 19:00 con docente'],
      pendingObjections: ['El presupuesto anual es demasiado alto hoy'],
      closingMode: 'assisted_sale',
      agreedSchedules: [
        {
          id: 'temp-conflict-1',
          kind: 'private_teacher',
          title: 'Clase privada (conflicto)',
          teacherId: 'teacher-alejandra',
          teacherName: 'Alejandra François',
          dayOfWeek: 1,
          dateKey: '2026-12-21',
          startTime: '19:00',
          durationMinutes: 60,
          recurrence: 'weekly',
          status: 'conflict_attention',
          statusReason: 'Horario ocupado',
          availabilitySource: 'demo_simulation',
        },
        {
          id: 'temp-pending-2',
          kind: 'group_teacher',
          title: 'Clase grupal tentativa',
          teacherId: 'teacher-alejandra',
          teacherName: 'Alejandra François',
          dayOfWeek: 2,
          dateKey: '2026-12-22',
          startTime: '18:00',
          durationMinutes: 60,
          recurrence: 'weekly',
          status: 'pending_confirmation',
          availabilitySource: 'demo_simulation',
        },
      ],
      specialRequests: [
        {
          id: 'reorg-temp-1',
          requestedDayLabel: 'Lunes',
          requestedTime: '19:00',
          teacherId: 'teacher-alejandra',
          teacherName: 'Alejandra François',
          reason: 'Solo disponible lunes noche',
          status: 'pending_teacher_review',
          alternativesSuggested: ['Martes 18:00'],
          neverModifyWithoutConsent: true,
          createdAt: new Date().toISOString(),
        },
      ],
      introConsultation: {
        id: 'intro-temp-1',
        teacherId: 'teacher-alejandra',
        teacherName: 'Alejandra François',
        dateKey: '2026-12-23',
        startTime: '17:00',
        durationMinutes: 15,
        status: 'pending_confirmation',
        availabilitySource: 'demo_simulation',
        createdAt: new Date().toISOString(),
        outcome: 'scheduled',
      },
    },
    { updatedBy: 'voyager', skipSyncToSelection: true }
  );

  saveProposalPendingApproval({
    approverRole: 'partner_spouse',
    approverNote: 'Revisar en casa',
    reminderEmailAuthorized: true,
    freeAcademicMaterialAuthorized: true,
    contactEmail: 'theorangesnowman@gmail.com',
    selectedLang: 'ES',
  });

  upsertCommercialTasksToCalendar(readCommercialAgreements().agreedSchedules);

  upsertCommercialOpportunity({
    id: 'opp-temp-negotiating',
    teacherId: 'teacher-alejandra',
    teacherName: 'Alejandra François',
    outcome: 'assisted_handoff',
    closingMode: 'assisted_sale',
    handoffReason: 'Pending budget objection',
    agreements: readCommercialAgreements(),
    proposalSnapshot: dirtyDraft.selection,
    pricingBreakdown: dirtyDraft.breakdown,
  });

  sessionStorageShim.setItem('voyager_open_proposal_approval_form', '1');
  sessionStorageShim.setItem('voyager_membership_plan_tab_created', '1');
  emitVoyagerEcosystemEvent({
    kind: 'index_card_explored',
    sourceCard: 'custom_membership',
    summaryEn: 'Voyager adjusted sliders to 10h Voyager',
    summaryEs: 'Voyager ajustó los deslizadores a 10h Voyager',
  });
}

await test('Manual reset clears all temporary calculator/schedule/objection/warning/negotiation state and restores $0 Discover Voyager baseline', () => {
  seedProtectedAndDirtyState();

  // Confirm dirty state triggers warning indicators before reset
  const beforeAgreements = readCommercialAgreements();
  assert.equal(hasActiveProposalCondition(beforeAgreements), true);
  assert.equal(beforeAgreements.agreedSchedules.length, 2);
  assert.equal(beforeAgreements.pendingObjections.length, 1);

  const result = resetMembershipCalculator({
    source: 'manual',
    reason: 'user_clicked_reset_button',
  });

  const draft = readCustomMembershipDraft();
  assert.equal(draft.voyagerHours, DISCOVER_VOYAGER_DEFAULT_SELECTION.voyagerHours); // 1 free Voyager hour
  assert.equal(draft.personalizedLessons, 0);
  assert.equal(draft.groupTeacherHours, 0);
  assert.equal(draft.privateTeacherHours, 0);
  assert.equal(draft.billingCycle, 'monthly');
  assert.equal(draft.currency, 'USD');
  assert.equal(draft.authorizedBonuses?.bonusVoyagerHours, 0);
  assert.equal(draft.authorizedBonuses?.bonusPersonalizedLessons, 0);
  assert.equal(draft.authorizedBonuses?.bonusGroupTeacherHours, 0);
  assert.equal(draft.authorizedBonuses?.bonusPrivateTeacherHours, 0);
  assert.deepEqual(draft.authorizedBonuses?.bonusElectives, []);
  assert.equal(result.draftDetail.breakdown.isFreeTier, true);
  assert.equal(result.draftDetail.breakdown.activeAmountUsd, 0);

  // Temporary schedules, availability, objections, warnings, pending negotiations all cleared
  const afterAgreements = readCommercialAgreements();
  assert.deepEqual(afterAgreements.availableDays, []);
  assert.equal(afterAgreements.availableTimeWindows, '');
  assert.deepEqual(afterAgreements.agreedSchedules, []);
  assert.deepEqual(afterAgreements.pendingObjections, []);
  assert.deepEqual(afterAgreements.pendingConfirmations, []);
  assert.deepEqual(afterAgreements.specialRequests, []);
  assert.equal(afterAgreements.introConsultation, null);
  assert.equal(afterAgreements.approvalContext, null);
  assert.equal(afterAgreements.proposalStatus, 'draft');
  assert.equal(afterAgreements.closingMode, 'full_sale');
  assert.equal(afterAgreements.budgetText, '');
  assert.equal(hasActiveProposalCondition(afterAgreements), false);

  // Temporary session flags and temporary cached ecosystem event cleared
  assert.equal(sessionStorageShim.getItem('voyager_open_proposal_approval_form'), null);
  assert.equal(sessionStorageShim.getItem('voyager_membership_plan_tab_created'), null);
  assert.equal(localStorageShim.getItem('voyager_last_ecosystem_event'), null);

  // Reset event emitted with manual source
  const resetEvent = dispatchedEvents.find((e) => e.type === VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT);
  assert.ok(resetEvent, 'Expected VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT to fire');
  assert.equal(resetEvent.detail.source, 'manual');
});

await test('Data protection: personal profile, active membership, purchased hours, cards, invoices, finalized agreements & personal tasks stay 100% intact', () => {
  const account = JSON.parse(localStorageShim.getItem('voyager_user_account') || '{}');
  assert.equal(account.name, 'Federico Sandoval');
  assert.equal(account.email, 'theorangesnowman@gmail.com');
  assert.equal(account.plan, 'PRO');
  assert.equal(account.purchasedHours, 12);
  assert.equal(account.commercialRecord?.confirmationId, 'CONF-FINAL-9001');

  const confirmed = readConfirmedDemoMembership();
  assert.ok(confirmed);
  assert.equal(confirmed.confirmationId, 'CONF-ACTIVE-777');
  assert.equal(confirmed.selection.voyagerHours, 8);
  assert.equal(confirmed.selection.privateTeacherHours, 1);

  const cards = JSON.parse(localStorageShim.getItem('voyager_saved_payment_methods') || '[]');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].last4, '4242');

  const bills = JSON.parse(localStorageShim.getItem('voyager_monthly_bills') || '[]');
  assert.equal(bills.length, 1);
  assert.equal(bills[0].invoiceNumber, 'VOY-2026-1101');
  assert.equal(bills[0].status, 'paid');

  // Temporary commercial tasks removed; personal & finalized tasks preserved
  const tasks = JSON.parse(localStorageShim.getItem('voyager_student_personal_tasks') || '[]');
  const taskIds = tasks.map((t: any) => t.id);
  assert.ok(taskIds.includes('personal-study-1'), 'Personal calendar task must be preserved');
  assert.ok(taskIds.includes('commercial-finalized-slot-1'), 'Finalized schedule task must be preserved');
  assert.ok(!taskIds.includes('commercial-temp-conflict-1'), 'Temporary conflict task must be removed');
  assert.ok(!taskIds.includes('commercial-temp-pending-2'), 'Temporary pending task must be removed');

  // Pending negotiating opportunity removed; finalized full_sale opportunity preserved
  const opps = readCommercialOpportunities();
  assert.ok(
    !opps.some((o) => o.outcome === 'assisted_handoff' || o.outcome === 'negotiating'),
    'Pending negotiating opportunity should be cleared'
  );
  // Note: upsertCommercialOpportunity updates by studentId, so test dedicated finalized archive next!
});

await test('Accepted/finalized agreement in active slot is automatically archived into finalized agreements before reset clears working draft', () => {
  seedProtectedAndDirtyState();
  const accepted = acceptCommercialProposal();
  assert.equal(accepted.proposalStatus, 'accepted');

  resetMembershipCalculator({ source: 'manual' });

  const finalized = readFinalizedCommercialAgreements();
  assert.ok(finalized.length >= 1, 'Finalized agreement must be durably archived');
  assert.equal(finalized[0].proposalStatus, 'accepted');
  assert.equal(finalized[0].selectedServices.voyagerHours, 10);

  // Working calculator draft is clean $0 after reset
  const draft = readCustomMembershipDraft();
  assert.equal(draft.voyagerHours, 1);
  assert.equal(draft.personalizedLessons, 0);
  const working = readCommercialAgreements();
  assert.equal(working.proposalStatus, 'draft');
  assert.deepEqual(working.agreedSchedules, []);
});

await test('Conversational voice reset: ambiguous/unconfirmed request (confirmedByUser=false) is blocked fail-closed', async () => {
  seedProtectedAndDirtyState();

  const blocked = applyVoiceResetMembershipCalculator({
    confirmedByUser: false,
    reason: 'ambiguous_user_expression',
  });
  assert.equal(blocked, null);

  await executeVoiceAssistantAction({
    type: 'reset_membership_calculator',
    payload: { confirmedByUser: false, reason: 'proactive_suggestion_unconfirmed' },
  });

  // Dirty calculator selections and objections must STILL be intact until user confirms
  const draft = readCustomMembershipDraft();
  assert.equal(draft.voyagerHours, 10);
  assert.equal(draft.personalizedLessons, 6);
  const agreements = readCommercialAgreements();
  assert.equal(agreements.pendingObjections.length, 1);
  assert.equal(hasActiveProposalCondition(agreements), true);
});

await test('Conversational voice reset: confirmed natural-language intent (confirmedByUser=true) executes the EXACT same shared reset function and clears live snapshot context', async () => {
  seedProtectedAndDirtyState();

  await executeVoiceAssistantAction({
    type: 'reset_membership_calculator',
    payload: { confirmedByUser: true, reason: 'clear_user_intent' },
  });

  const draft = readCustomMembershipDraft();
  assert.equal(draft.voyagerHours, 1);
  assert.equal(draft.personalizedLessons, 0);
  assert.equal(draft.groupTeacherHours, 0);
  assert.equal(draft.privateTeacherHours, 0);
  assert.equal(draft.billingCycle, 'monthly');
  assert.equal(draft.currency, 'USD');

  const agreements = readCommercialAgreements();
  assert.deepEqual(agreements.availableDays, []);
  assert.equal(agreements.availableTimeWindows, '');
  assert.deepEqual(agreements.agreedSchedules, []);
  assert.deepEqual(agreements.pendingObjections, []);
  assert.equal(hasActiveProposalCondition(agreements), false);

  const resetEvent = dispatchedEvents.find((e) => e.type === VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT);
  assert.ok(resetEvent);
  assert.equal(resetEvent.detail.source, 'voice');

  // Verify live snapshot no longer carries discarded selections or negotiations
  const snapshot = buildVoyagerLiveSystemSnapshot({
    activeTab: 'membership',
    allowCommercialSnapshot: true,
  });
  assert.ok(snapshot.includes('1h Voyager (1h free included), 0 personalized lessons, 0h group teacher, 0h private teacher'));
  assert.ok(snapshot.includes('Budget: TBD'));
  assert.ok(snapshot.includes('Schedules: 0'));
  assert.ok(!snapshot.includes('10h Voyager'));
  assert.ok(!snapshot.includes('$65/mes'));
});

await test('Constitutional tool firewall: reset_membership_calculator allowed ONLY in adult CRM_SALES, blocked for minors & educational domains', () => {
  const adultSalesTools = resolveAllowedToolNames('CRM_SALES', true);
  assert.ok(adultSalesTools.includes('reset_membership_calculator'));
  assert.equal(
    isToolAuthorizedForSession({
      toolName: 'reset_membership_calculator',
      effectiveDomain: 'CRM_SALES',
      commercialAllowed: true,
    }).authorized,
    true
  );

  // Blocked for minors
  assert.equal(
    isToolAuthorizedForSession({
      toolName: 'reset_membership_calculator',
      effectiveDomain: 'CRM_SALES',
      commercialAllowed: false,
    }).authorized,
    false
  );
  // Blocked in educational/other domains
  assert.equal(
    isToolAuthorizedForSession({
      toolName: 'reset_membership_calculator',
      effectiveDomain: 'EDUCATION_CHAT',
      commercialAllowed: true,
    }).authorized,
    false
  );
  assert.equal(
    isToolAuthorizedForSession({
      toolName: 'reset_membership_calculator',
      effectiveDomain: 'GUIDED_LESSON',
      commercialAllowed: true,
    }).authorized,
    false
  );
  assert.equal(
    isToolAuthorizedForSession({
      toolName: 'reset_membership_calculator',
      effectiveDomain: 'USCIS_CIVICS',
      commercialAllowed: true,
    }).authorized,
    false
  );
});

await test('Static UI placement & server integration: "Comenzar de cero" button with RotateCcw icon sits below calculator controls and immediately above untouched Agreements button, NOT inside Agreements', () => {
  const builderSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/CustomMembershipBuilder.tsx'),
    'utf8'
  );
  const agreementsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/RequirementsAgreementsBubble.tsx'),
    'utf8'
  );
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');

  // Button exists with exact Spanish label "Comenzar de cero" and RotateCcw icon
  assert.ok(builderSrc.includes('Comenzar de cero'));
  assert.ok(builderSrc.includes('<RotateCcw'));
  assert.ok(builderSrc.includes('data-testid="membership-reset-calculator-btn"'));

  // Placement strictly after sliders column and immediately before Agreements navigation button
  const slidersIdx = builderSrc.indexOf('data-testid="membership-sliders-column"');
  const resetBtnIdx = builderSrc.indexOf('data-testid="membership-reset-calculator-btn"');
  const agreementsBtnIdx = builderSrc.indexOf('data-testid="membership-next-step-btn"');
  assert.ok(slidersIdx > 0 && resetBtnIdx > slidersIdx && agreementsBtnIdx > resetBtnIdx);

  // NOT placed inside Agreements section
  assert.ok(!agreementsSrc.includes('Comenzar de cero'));
  assert.ok(!agreementsSrc.includes('membership-reset-calculator-btn'));

  // Old duplicate Reiniciar ($0) button removed
  assert.ok(!builderSrc.includes('membership-reset-draft-btn'));

  // Server declaration, fail-closed guard, and manual reset context sync present
  assert.ok(serverSrc.includes('name: "reset_membership_calculator"'));
  assert.ok(serverSrc.includes('requiresConfirmation: true'));
  assert.ok(serverSrc.includes('cu.resetMembershipCalculator === true'));
  assert.ok(serverSrc.includes('[MEMBERSHIP_CALCULATOR_RESET_COMPLETE]'));

  // Approved passport colors remain intact
  const passportSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  assert.ok(passportSrc.includes('#0D1E4A'));
  assert.ok(passportSrc.includes('#2C0C14'));
  assert.ok(passportSrc.includes('#03291B'));
});

await test('Firestore safety: resetMembershipCalculator and stripUndefinedDeep emit zero undefined fields at any depth', () => {
  const findUndefinedPaths = (val: unknown, currentPath = ''): string[] => {
    if (val === undefined) return [currentPath || '<root>'];
    if (val === null || typeof val !== 'object') return [];
    if (Array.isArray(val)) {
      return val.flatMap((item, idx) => findUndefinedPaths(item, `${currentPath}[${idx}]`));
    }
    const found: string[] = [];
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const nextPath = currentPath ? `${currentPath}.${k}` : k;
      if (v === undefined) {
        found.push(nextPath);
      } else {
        found.push(...findUndefinedPaths(v, nextPath));
      }
    }
    return found;
  };

  seedProtectedAndDirtyState();
  const result = resetMembershipCalculator({ source: 'manual', reason: 'firestore_safety_check' });

  assert.equal('lastConfirmationId' in result.agreements, false);
  assert.equal('activatedAt' in result.agreements, false);
  assert.deepEqual(findUndefinedPaths(result.agreements), []);
  assert.deepEqual(findUndefinedPaths(readCommercialAgreements()), []);

  const sanitized = stripUndefinedDeep({
    id: 'agr-1',
    lastConfirmationId: undefined,
    activatedAt: undefined,
    budgetMonthlyUsd: null,
    approvalContext: {
      requiresApproval: true,
      approverNote: undefined,
    },
    agreedSchedules: [
      { id: 'slot-1', statusReason: undefined, status: 'confirmed' },
      undefined,
    ],
  });
  assert.deepEqual(findUndefinedPaths(sanitized), []);
  assert.equal('lastConfirmationId' in sanitized, false);
  assert.equal('activatedAt' in sanitized, false);
  assert.equal(sanitized.budgetMonthlyUsd, null);
  assert.equal('approverNote' in sanitized.approvalContext, false);
  assert.equal(sanitized.agreedSchedules.length, 1);
  assert.equal('statusReason' in sanitized.agreedSchedules[0]!, false);
});

console.log(`\nALL ${passed} MEMBERSHIP CALCULATOR RESET TESTS PASSED!`);
