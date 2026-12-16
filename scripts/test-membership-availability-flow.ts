/**
 * USA VOYAGER — Membership Available Hours -> Calendar-After-Checkout Test Suite
 *
 * Verifies:
 *  1. Told available hours appear FIRST in Membership ("Horario disponible") without writing to Calendar.
 *  2. Schedule coordination during negotiation does NOT write to Calendar before checkout.
 *  3. Time window parsing handles EN/ES clock ranges and preset windows accurately.
 *  4. Resetting the calculator ("Comenzar de cero") clears draft hours without polluting Calendar.
 *  5. ONLY AFTER membership checkout goes through (`commitMembershipAvailabilityToCalendar`),
 *     available hours and agreed schedules are recorded onto the student's Calendar.
 *  6. Static wiring check across CustomMembershipBuilder, MembershipPanel, useConversationEngine, and server.ts.
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  load(url, context, nextLoad) {
    if (/\.(png|jpe?g|webp|gif|svg|css)$/i.test(url)) {
      return { format: 'module', shortCircuit: true, source: 'export default "";' };
    }
    return nextLoad(url, context);
  },
});

// Lightweight browser global shim for Node test execution
function installBrowserShim() {
  const store = new Map<string, string>();
  const listeners = new Map<string, Set<Function>>();
  const localStorageMock = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    get length() {
      return store.size;
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    _dump: () => Object.fromEntries(store.entries()),
  };
  const windowMock: any = {
    localStorage: localStorageMock,
    addEventListener: (type: string, fn: Function) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: Function) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (evt: any) => {
      const fns = listeners.get(evt?.type);
      if (fns) {
        for (const fn of fns) fn(evt);
      }
      return true;
    },
  };
  if (typeof (globalThis as any).CustomEvent === 'undefined') {
    (globalThis as any).CustomEvent = class CustomEvent {
      type: string;
      detail: any;
      constructor(type: string, init?: { detail?: any }) {
        this.type = type;
        this.detail = init?.detail;
      }
    };
  }
  if (typeof (globalThis as any).Event === 'undefined') {
    (globalThis as any).Event = class Event {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    };
  }
  (globalThis as any).window = windowMock;
  (globalThis as any).localStorage = localStorageMock;
  (globalThis as any).document = {
    visibilityState: 'visible',
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return { store, localStorageMock };
}

const { localStorageMock } = installBrowserShim();

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL: ${name}\n    -> ${err?.message || err}`);
  }
}

console.log('\n=== USA VOYAGER — Membership Available Hours -> Calendar-After-Checkout Tests ===\n');

(async () => {
  const {
    commitMembershipAvailabilityToCalendar,
    evaluateAndRecordCommercialSchedule,
    parseMembershipAvailabilityToCalendarPayload,
    parseMembershipTimeWindowToRange,
    readCommercialAgreements,
    resetMembershipCalculator,
    saveCommercialAgreements,
  } = await import('../src/services/commercialNegotiationService.js');
  await runTest('1. Telling available hours during Membership stores them in Membership first and writes ZERO records to Calendar', () => {
    localStorageMock.clear();
    localStorageMock.setItem(
      'voyager_user_account',
      JSON.stringify({ name: 'Federico Sandoval', email: 'federico@usavoyager.com', studentId: 'STU-FED' })
    );

    const updated = saveCommercialAgreements(
      {
        availableDays: ['Lunes', 'Miércoles'],
        availableTimeWindows: '6:00 PM - 8:00 PM',
      },
      { updatedBy: 'voyager' }
    );

    assert.deepEqual(updated.availableDays, ['Lunes', 'Miércoles']);
    assert.equal(updated.availableTimeWindows, '6:00 PM - 8:00 PM');
    assert.equal(updated.activatedAt, undefined);

    // Calendar availability and Calendar tasks must STILL be completely empty
    assert.equal(localStorageMock.getItem('voyager_student_availability_federico@usavoyager.com'), null);
    assert.equal(localStorageMock.getItem('voyager_student_personal_tasks'), null);
  });

  await runTest('2. Coordinating a proposed class schedule during negotiation does NOT write to Calendar before checkout', async () => {
    const coord = await evaluateAndRecordCommercialSchedule({
      sessionKind: 'private_teacher',
      title: 'Clase privada 1 a 1',
      dayName: 'Viernes',
      startTime: '19:00',
      durationMinutes: 60,
      recurrence: 'weekly',
    });

    assert.ok(coord.agreements.agreedSchedules.length >= 1, 'Proposed schedule recorded in Membership agreements');
    assert.ok(
      coord.agreements.availableDays.some((d) => d.toLowerCase() === 'viernes'),
      'Proposed weekday reflected in Membership Horario disponible'
    );
    // Calendar MUST remain untouched prior to checkout!
    assert.equal(localStorageMock.getItem('voyager_student_personal_tasks'), null);
    assert.equal(localStorageMock.getItem('voyager_student_availability_federico@usavoyager.com'), null);
  });

  await runTest('3. Time window parser accurately converts EN/ES clock ranges and presets to 24h Calendar ranges', () => {
    assert.deepEqual(parseMembershipTimeWindowToRange('6:00 PM - 8:00 PM'), { startTime: '18:00', endTime: '20:00' });
    assert.deepEqual(parseMembershipTimeWindowToRange('de 6 a 8 pm'), { startTime: '18:00', endTime: '20:00' });
    assert.deepEqual(parseMembershipTimeWindowToRange('18:00 - 20:00'), { startTime: '18:00', endTime: '20:00' });
    assert.deepEqual(parseMembershipTimeWindowToRange('9am - 11am'), { startTime: '09:00', endTime: '11:00' });
    assert.deepEqual(parseMembershipTimeWindowToRange('Mañana (8–12)'), { startTime: '08:00', endTime: '12:00' });
    assert.deepEqual(parseMembershipTimeWindowToRange('Tarde (12–18), Noche (18–21)'), {
      startTime: '12:00',
      endTime: '21:00',
    });

    const payload = parseMembershipAvailabilityToCalendarPayload({
      availableDays: ['Lunes', 'Wednesday'],
      availableTimeWindows: '6:00 PM - 8:00 PM',
      agreedSchedules: [],
    });
    assert.ok(payload && payload.days && payload.days.length === 2);
    assert.deepEqual(
      payload!.days!.map((d) => [d.dayOfWeek, d.startTime, d.endTime]),
      [
        [1, '18:00', '20:00'],
        [3, '18:00', '20:00'],
      ]
    );
  });

  await runTest('4. Resetting calculator ("Comenzar de cero") before checkout clears draft hours without touching Calendar', () => {
    const res = resetMembershipCalculator({ source: 'manual', reason: 'test_reset' });
    assert.deepEqual(res.agreements.availableDays, []);
    assert.equal(res.agreements.availableTimeWindows, '');
    assert.equal(localStorageMock.getItem('voyager_student_personal_tasks'), null);
    assert.equal(localStorageMock.getItem('voyager_student_availability_federico@usavoyager.com'), null);
  });

  await runTest('5. ONLY AFTER membership checkout goes through does commitMembershipAvailabilityToCalendar record hours & schedule onto Calendar', async () => {
    // Re-enter available hours + proposed class during Membership
    saveCommercialAgreements(
      {
        availableDays: ['Lunes', 'Miércoles'],
        availableTimeWindows: '6:00 PM - 8:00 PM',
      },
      { updatedBy: 'voyager' }
    );
    await evaluateAndRecordCommercialSchedule({
      sessionKind: 'private_teacher',
      title: 'Clase privada 1 a 1',
      dayName: 'Lunes',
      startTime: '18:00',
      durationMinutes: 60,
      recurrence: 'weekly',
    });

    // Confirm Calendar is STILL empty before checkout
    assert.equal(localStorageMock.getItem('voyager_student_availability_federico@usavoyager.com'), null);
    assert.equal(localStorageMock.getItem('voyager_student_personal_tasks'), null);

    // Membership payment goes through!
    const committed = commitMembershipAvailabilityToCalendar({
      selectedLang: 'ES',
      studentStorageKey: 'federico@usavoyager.com',
      confirmationId: 'VOY-2026-1214',
    });

    assert.equal(committed.availabilityRecorded, true);
    assert.equal(committed.daysRecorded, 2);
    assert.ok(committed.scheduleTasksRecorded >= 3, 'Should record both study availability blocks and agreed class schedule');
    assert.ok(committed.agreements.activatedAt, 'Agreements should be marked activated after checkout');
    assert.equal(committed.agreements.proposalStatus, 'accepted');

    // Verify Calendar availability storage now has Monday & Wednesday 18:00-20:00
    const rawAvail = localStorageMock.getItem('voyager_student_availability_federico@usavoyager.com');
    assert.ok(rawAvail, 'Calendar weekly availability must now be persisted');
    const parsedAvail = JSON.parse(rawAvail!);
    const mon = parsedAvail.find((w: any) => w.dayOfWeek === 1);
    const wed = parsedAvail.find((w: any) => w.dayOfWeek === 3);
    assert.ok(mon?.enabled && mon.startTime === '18:00' && mon.endTime === '20:00');
    assert.ok(wed?.enabled && wed.startTime === '18:00' && wed.endTime === '20:00');

    // Verify Calendar tasks now include both recurring availability study sessions and the agreed class
    const rawTasks = localStorageMock.getItem('voyager_student_personal_tasks');
    assert.ok(rawTasks, 'Calendar tasks must now be persisted after checkout');
    const parsedTasks = JSON.parse(rawTasks!);
    assert.ok(parsedTasks.some((t: any) => t.id === 'avail-study-dow-1'));
    assert.ok(parsedTasks.some((t: any) => t.id === 'avail-study-dow-3'));
    assert.ok(parsedTasks.some((t: any) => String(t.id).startsWith('commercial-')));

    // Verify agreements state persisted cleanly
    const finalAgreements = readCommercialAgreements();
    assert.equal(finalAgreements.lastConfirmationId, 'VOY-2026-1214');
  });

  await runTest('6. Static wiring check across UI, hook, and server', () => {
    const builderSrc = fs.readFileSync(path.resolve('src/components/CustomMembershipBuilder.tsx'), 'utf8');
    const panelSrc = fs.readFileSync(path.resolve('src/components/MembershipPanel.tsx'), 'utf8');
    const engineSrc = fs.readFileSync(path.resolve('src/components/useConversationEngine.ts'), 'utf8');
    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');

    assert.ok(
      builderSrc.includes('hasToldAvailability') &&
        builderSrc.includes('membership-stated-availability-summary') &&
        builderSrc.includes('membership-schedule-calendar-sync-note'),
      'CustomMembershipBuilder must show told available hours immediately under Horario disponible'
    );
    assert.ok(
      panelSrc.includes('commitMembershipAvailabilityToCalendar({'),
      'MembershipPanel must commit Membership availability to Calendar only after payment goes through'
    );
    assert.ok(
      engineSrc.includes("const isMembershipDraftTab = activeTab === 'membership' || activeTab === 'payments'"),
      'useConversationEngine must route Membership-tab availability updates to Membership draft instead of Calendar'
    );
    assert.ok(
      serverSrc.includes('AVAILABLE HOURS FIRST IN MEMBERSHIP, CALENDAR ONLY AFTER CHECKOUT'),
      'server.ts CRM_SALES guidance must enforce Membership-first availability behavior'
    );
  });

  console.log(`\nSummary: ${passed}/${passed + failed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
})();
