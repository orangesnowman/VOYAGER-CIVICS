/**
 * USA VOYAGER — Topic D: Welcome Greeting and Contextual Awareness Test Suite
 *
 * Verifies all 9 required scenarios:
 *  1. Initial login (verified first-time user & neutral unverified fallback)
 *  2. Returning to Voyager after completing a lesson (open-ended welcome, no auto-resume)
 *  3. Returning after leaving an unfinished lesson (progress preserved, no auto-resume on home)
 *  4. Navigating back to the main landing page (exits active lesson cleanly, preserves progress)
 *  5. Selecting a new lesson (enters GUIDED_LESSON with explicit lesson context)
 *  6. Explicitly requesting to resume a previous lesson (resuming_lesson context + passive memory access)
 *  7. Navigating to Membership or other non-educational sections (section-specific context, no lesson lock)
 *  8. Switching organizational roles (identity preserved, approved passport colors intact, lesson cleared)
 *  9. English and Spanish interactions (greetings, system prompts, and directives in EN & ES)
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

import {
  resolveVoyagerInteractionContext,
  resolveContextDomainForLocation,
  isReturningVoyagerUser,
  buildContextualAwarenessDirective,
} from '../src/services/voyagerContextAwareness.js';
import {
  buildSafeFirstGreeting,
  resolveVerifiedUserIdentity,
} from '../src/services/userIdentityService.js';
import { ConversationModePolicy } from '../src/domain/ConversationModePolicy.js';
import { compileSystemPrompt } from '../src/constitution/compileSystemPrompt.js';
import { buildVoyagerLiveSystemSnapshot } from '../src/services/voyagerSystemContext.js';
import { SECTION_REGISTRY } from '../src/services/platformState.js';
import { APPROVED_PASSPORT_ROLE_HEX } from '../src/services/adminRoleSimProvider.js';
import { ConversationMemory } from '../src/domain/ConversationMemory.js';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function runTest(name: string, fn: () => void) {
  try {
    fn();
    results.push({ name, passed: true });
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, error: err?.message || String(err) });
    console.error(`  FAIL: ${name}\n    -> ${err?.message || err}`);
  }
}

function createMockStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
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
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
  };
}

console.log('\n=== USA VOYAGER — Topic D: Welcome Greeting & Contextual Awareness Tests ===\n');

// ---------------------------------------------------------------------------
// SCENARIO 1: Initial login
// ---------------------------------------------------------------------------
runTest('1a. Initial login (first-time verified user) gets personalized, open-ended EN/ES welcome without assuming a lesson', () => {
  const identity = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid-sofia-001', displayName: 'Sofia Martinez', email: 'sofia@example.com' },
    profile: { firstName: 'Sofia', lastName: 'Martinez', displayName: 'Sofia Martinez' },
    authReady: true,
    profileLoadedForUid: 'uid-sofia-001',
  });

  assert.equal(identity.status, 'verified');
  assert.equal(identity.firstName, 'Sofia');

  const isReturning = isReturningVoyagerUser({
    isAuthenticated: true,
    profile: {},
    savedChatsCount: 0,
    previousConversationsCount: 0,
    hasLessonHistory: false,
  });
  assert.equal(isReturning, false);

  const esGreeting = buildSafeFirstGreeting({
    identity,
    role: 'student',
    selectedLang: 'ES',
    isReturningUser: isReturning,
  });
  const enGreeting = buildSafeFirstGreeting({
    identity,
    role: 'student',
    selectedLang: 'EN',
    isReturningUser: isReturning,
  });

  assert.ok(esGreeting.includes('Sofia'), 'ES initial greeting must include verified name');
  assert.ok(!esGreeting.includes('Federico'), 'Greeting must never hardcode Federico');
  assert.ok(!/continuar|retomar|lección anterior/i.test(esGreeting), 'Initial greeting must not assume a prior lesson');

  assert.ok(enGreeting.includes('Sofia'), 'EN initial greeting must include verified name');
  assert.ok(!/continue your|resume your|previous lesson/i.test(enGreeting), 'EN initial greeting must not assume a prior lesson');
});

runTest('1b. Initial login without verified name falls back neutrally without inventing names', () => {
  const guest = resolveVerifiedUserIdentity({
    authUser: null,
    profile: null,
    authReady: true,
    profileLoadedForUid: null,
  });
  const esGuest = buildSafeFirstGreeting({ identity: guest, role: 'student', selectedLang: 'ES', isReturningUser: false });
  const enGuest = buildSafeFirstGreeting({ identity: guest, role: 'student', selectedLang: 'EN', isReturningUser: false });

  assert.ok(!/Felipe|Federico|Invitado/i.test(esGuest));
  assert.ok(!/Felipe|Federico|Guest/i.test(enGuest));
});

// ---------------------------------------------------------------------------
// SCENARIO 2: Returning to Voyager after completing a lesson
// ---------------------------------------------------------------------------
runTest('2. Returning after completing a lesson gives warm open-ended welcome-back greeting and does NOT auto-resume', () => {
  const identity = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid-fed-001', displayName: 'Federico Sandoval', email: 'federico@usavoyager.com' },
    profile: {
      firstName: 'Federico',
      lastName: 'Sandoval',
      displayName: 'Federico Sandoval',
    },
    authReady: true,
    profileLoadedForUid: 'uid-fed-001',
  });

  const isReturning = isReturningVoyagerUser({
    isAuthenticated: true,
    profile: { onboardingCompleted: true },
    savedChatsCount: 2,
    hasLessonHistory: true,
  });
  assert.equal(isReturning, true);

  const esGreeting = buildSafeFirstGreeting({ identity, role: 'student', selectedLang: 'ES', isReturningUser: true });
  const enGreeting = buildSafeFirstGreeting({ identity, role: 'student', selectedLang: 'EN', isReturningUser: true });

  assert.ok(esGreeting.includes('Federico'), 'ES returning greeting includes verified user name');
  assert.ok(/de nuevo|bienvenid/i.test(esGreeting), 'ES returning greeting welcomes the user back');
  assert.ok(/trabajar hoy|ayudar/i.test(esGreeting), 'ES returning greeting is open-ended');
  assert.ok(!/continuar la lección|retomar|donde lo dejamos/i.test(esGreeting), 'ES returning greeting must NOT assume continuing a lesson');

  assert.ok(enGreeting.includes('Federico'), 'EN returning greeting includes verified user name');
  assert.ok(/welcome back/i.test(enGreeting), 'EN returning greeting welcomes the user back');
  assert.ok(/work on today/i.test(enGreeting), 'EN returning greeting is open-ended');
  assert.ok(!/pick up where|continue your last/i.test(enGreeting), 'EN returning greeting must NOT assume continuing a lesson');

  // Even if a completed lesson was left in activeGuidedLesson object, `home` must NEVER attach it
  const homeCtx = resolveVoyagerInteractionContext({
    activeTab: 'home',
    activeGuidedLesson: { id: 'lesson-call-center', title: 'Call Center Interview', progressPercentage: 100 },
  });
  assert.equal(homeCtx.interactionContext, 'landing_home');
  assert.equal(homeCtx.shouldAttachActiveLesson, false);
  assert.equal(
    resolveContextDomainForLocation({ activeTab: 'home', hasExplicitActiveLesson: true }),
    'EDUCATION_CHAT'
  );
});

// ---------------------------------------------------------------------------
// SCENARIO 3: Returning after leaving an unfinished lesson
// ---------------------------------------------------------------------------
runTest('3. Returning after leaving an unfinished lesson preserves progress in memory without auto-resuming on Home', () => {
  const unfinishedLesson = {
    id: 'lesson-star-interview',
    title: 'STAR Method Interview Simulation',
    level: 'B1',
    objective: 'Answer 3 situational interview questions using the STAR method.',
    progressPercentage: 45,
    accumulatedActiveSeconds: 1200,
  };

  // Location resolution on home strictly ignores unfinished lesson
  const homeCtx = resolveVoyagerInteractionContext({
    activeTab: 'home',
    activeGuidedLesson: unfinishedLesson,
  });
  assert.equal(homeCtx.interactionContext, 'landing_home');
  assert.equal(homeCtx.shouldAttachActiveLesson, false);

  // ConversationModePolicy on home MUST ignore activeLesson and keep open-ended landing greeting
  const policyOnHomeEs = ConversationModePolicy.getSystemInstructionsForMode('ADAPTIVE', {
    selectedLang: 'ES',
    activeTab: 'home',
    userName: 'Federico',
    activeLesson: unfinishedLesson,
    initialPrompt: '¡Hola, Federico! Te doy la bienvenida de nuevo a Voyager. ¿En qué te gustaría trabajar hoy?',
  });
  assert.ok(
    policyOnHomeEs.includes('MAIN LANDING PAGE') || policyOnHomeEs.includes('NO asumas ni propongas continuar'),
    'Home policy prompt must include landing page non-auto-resume boundary'
  );
  assert.ok(
    !policyOnHomeEs.includes('MODO DE LECCIÓN GUIADA ACTIVA'),
    'Home policy prompt must NOT activate Guided Lesson mode for an unfinished lesson'
  );
  assert.ok(
    !policyOnHomeEs.includes('NO preguntes de qué le gustaría hablar'),
    'Home policy prompt must NOT suppress open-ended greeting'
  );

  // Server compiler Tier 6 on home includes non-auto-resume directive
  const compiledHome = compileSystemPrompt({
    caller: {
      uid: 'uid-fed-001',
      role: 'student',
      isAdmin: false,
      isTeacher: false,
      isGuest: false,
      verifiedAge: 35,
      commercialEligible: true,
      ageVerificationSource: 'firestore',
    },
    requestedDomain: 'EDUCATION_CHAT',
    selectedLang: 'ES',
    conversationMode: 'ADAPTIVE',
    learner: {
      displayName: 'Federico Sandoval',
    },
    activity: {
      activeTab: 'home',
      activeLearningPlan: 'STAR Method Interview Simulation (45%)',
    },
  });
  assert.ok(
    compiledHome.systemInstruction.includes('STRICT NO-AUTO-RESUME RULE'),
    'Compiled prompt on home must enforce STRICT NO-AUTO-RESUME RULE'
  );
  assert.ok(
    compiledHome.systemInstruction.includes('background reference only'),
    'Compiled prompt must mark study plan memory as background reference only'
  );

  // Conversation memory preserves previous session data while forbidding auto-resume
  (globalThis as any).localStorage = createMockStorage({
    voyager_conversation_memory: JSON.stringify({
      uid: 'uid-fed-001',
      id: 'mem-fed-001',
      goals: ['Job interview readiness'],
      interests: ['Aviation'],
      preferences: [],
      previousConversations: [
        {
          timestamp: Date.now() - 86_400_000,
          summary: 'Practiced STAR Method Interview Simulation up to 45%.',
        },
      ],
      personalContext: {},
      demonstratedMastery: ['Clear introductions'],
      recurringDifficulties: ['Past tense irregular verbs'],
      effectiveMethodologies: [],
      achievements: ['Completed Call Center Interview'],
      pedagogicalHistory: [],
    }),
    voyager_active_lessons: JSON.stringify([
      {
        id: 'active-lesson-star-interview',
        lessonId: 'lesson-star-interview',
        title: 'STAR Method Interview Simulation',
        level: 'B1',
        status: 'in_progress',
        progressPercentage: 45,
        accumulatedActiveSeconds: 1200,
      },
    ]),
  });

  const mem = new ConversationMemory();
  mem.resetForAccountBoundary('uid-fed-001');
  const memoryPayload = mem.getMemoryPayloadForPrompt();
  assert.ok(memoryPayload.includes('STAR Method Interview Simulation'), 'Educational memory must be preserved');
  assert.ok(
    memoryPayload.includes('PASSIVE BACKGROUND MEMORY ONLY') && memoryPayload.includes('DO NOT AUTO-RESUME'),
    'Conversation memory payload must prohibit auto-resumption'
  );

  const snapshot = buildVoyagerLiveSystemSnapshot({ selectedLang: 'ES', activeTab: 'home' });
  assert.ok(
    snapshot.includes('STAR Method Interview Simulation (45%)'),
    'Passive system snapshot must retain unfinished lesson progress'
  );
  assert.ok(
    snapshot.includes('PASSIVE MEMORY ONLY') && snapshot.includes('NEVER mention unprompted or auto-resume'),
    'Passive system snapshot must forbid mentioning or resuming unfinished lessons unprompted'
  );
});

// ---------------------------------------------------------------------------
// SCENARIO 4: Navigating back to the main landing page
// ---------------------------------------------------------------------------
runTest('4. Navigating back to the main landing page cleanly exits active lesson, preserves progress, and syncs server', () => {
  const liveAgentSource = fs.readFileSync(path.resolve('src/components/LiveAgent.tsx'), 'utf8');
  const serverSource = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  const sessionHookSource = fs.readFileSync(path.resolve('src/components/useConversationSession.ts'), 'utf8');

  // Verify LiveAgent no longer auto-hydrates stale voyager_current_guided_lesson on mount
  assert.ok(
    !liveAgentSource.includes("const saved = localStorage.getItem('voyager_current_guided_lesson');\n      if (saved) return JSON.parse(saved);"),
    'LiveAgent must not auto-hydrate stale activeGuidedLesson from localStorage on landing'
  );

  // Verify leaving chat (including returning to home) saves progress via persistPerLessonProgress before clearing activeGuidedLesson
  assert.ok(
    liveAgentSource.includes("rightPanelTab !== 'chat'") &&
      liveAgentSource.includes('persistPerLessonProgress(outgoing.id, lessonElapsedSeconds, pct)') &&
      liveAgentSource.includes('setActiveGuidedLesson(null)'),
    'LiveAgent must preserve lesson progress and clear activeGuidedLesson when navigating back to home or leaving chat'
  );

  // Verify LiveAgent sends clearActiveLesson: !hasExplicitLessonInChat to server
  assert.ok(
    liveAgentSource.includes("const hasExplicitLessonInChat = rightPanelTab === 'chat' && Boolean(activeGuidedLesson)") &&
      liveAgentSource.includes('clearActiveLesson: !hasExplicitLessonInChat'),
    'LiveAgent must sync clearActiveLesson to server on tab transitions'
  );

  // Verify server.ts clears mutable sessionLesson* vars when clearActiveLesson is true or tab !== 'chat'
  assert.ok(
    serverSource.includes('let sessionLessonTitle') &&
      serverSource.includes('cu.clearActiveLesson === true || (sessionActiveTab && sessionActiveTab !== "chat")'),
    'server.ts must support clearing active lesson state dynamically on contextUpdate'
  );

  // Verify useConversationSession.ts gates lessonParam strictly on shouldAttachActiveLesson
  assert.ok(
    sessionHookSource.includes('locationContext.shouldAttachActiveLesson') &&
      !sessionHookSource.includes("const savedLessonRaw = localStorage.getItem('voyager_current_guided_lesson')"),
    'useConversationSession must never auto-read stale voyager_current_guided_lesson from localStorage'
  );
});

// ---------------------------------------------------------------------------
// SCENARIO 5: Selecting a new lesson
// ---------------------------------------------------------------------------
runTest('5. Explicitly selecting a new lesson (0% progress) enters GUIDED_LESSON with new_lesson context', () => {
  const newLesson = {
    id: 'lesson-hotel-checkin',
    title: 'Hotel Check-In Essentials',
    level: 'A2',
    objective: 'Practice checking into a hotel and confirming room details.',
    progressPercentage: 0,
    accumulatedActiveSeconds: 0,
  };

  const ctx = resolveVoyagerInteractionContext({
    activeTab: 'chat',
    activeGuidedLesson: newLesson,
  });
  assert.equal(ctx.interactionContext, 'new_lesson');
  assert.equal(ctx.shouldAttachActiveLesson, true);
  assert.equal(
    resolveContextDomainForLocation({ activeTab: 'chat', hasExplicitActiveLesson: true }),
    'GUIDED_LESSON'
  );

  const policyPrompt = ConversationModePolicy.getSystemInstructionsForMode('ADAPTIVE', {
    selectedLang: 'EN',
    activeTab: 'chat',
    activeLesson: newLesson,
  });
  assert.ok(policyPrompt.includes('Hotel Check-In Essentials'), 'Explicitly selected new lesson must load its title');
  assert.ok(
    policyPrompt.includes('sticking strictly to the basics') || policyPrompt.includes('stick strictly to the basics'),
    'Explicitly selected new lesson must enter focused active lesson introduction'
  );

  const directive = buildContextualAwarenessDirective({
    activeTab: 'chat',
    activeLessonTitle: newLesson.title,
    selectedLang: 'EN',
  });
  assert.ok(directive.includes('ACTIVE LESSON SELECTED ("Hotel Check-In Essentials")'));
});

// ---------------------------------------------------------------------------
// SCENARIO 6: Explicitly requesting to resume a previous lesson
// ---------------------------------------------------------------------------
runTest('6. Explicitly resuming a previous lesson (>0% progress) resolves to resuming_lesson and active_learning_session', () => {
  const priorLesson = {
    id: 'lesson-call-center',
    title: 'Call Center Interview',
    level: 'B1',
    objective: 'Master English interview skills for a call center role.',
    progressPercentage: 75,
    accumulatedActiveSeconds: 3107,
  };

  const resumeCtx = resolveVoyagerInteractionContext({
    activeTab: 'chat',
    activeGuidedLesson: priorLesson,
    isOngoingSessionTurn: false,
  });
  assert.equal(resumeCtx.interactionContext, 'resuming_lesson');
  assert.equal(resumeCtx.shouldAttachActiveLesson, true);
  assert.equal(
    resolveContextDomainForLocation({ activeTab: 'chat', hasExplicitActiveLesson: true }),
    'GUIDED_LESSON'
  );

  const ongoingCtx = resolveVoyagerInteractionContext({
    activeTab: 'chat',
    activeGuidedLesson: priorLesson,
    isOngoingSessionTurn: true,
  });
  assert.equal(ongoingCtx.interactionContext, 'active_learning_session');
  assert.equal(ongoingCtx.shouldAttachActiveLesson, true);

  // Open chat without selecting a lesson stays open_chat (NOT resuming_lesson)
  const openChatCtx = resolveVoyagerInteractionContext({
    activeTab: 'chat',
    activeGuidedLesson: null,
  });
  assert.equal(openChatCtx.interactionContext, 'open_chat');
  assert.equal(openChatCtx.shouldAttachActiveLesson, false);
  assert.equal(
    resolveContextDomainForLocation({ activeTab: 'chat', hasExplicitActiveLesson: false }),
    'EDUCATION_CHAT'
  );

  // Verify open chat welcome copy in platformState does NOT force "Let's continue practicing"
  assert.ok(!/Let's continue/i.test(SECTION_REGISTRY.chat.welcomeMessage.EN));
  assert.ok(!/Sigamos practicando/i.test(SECTION_REGISTRY.chat.welcomeMessage.ES));
});

// ---------------------------------------------------------------------------
// SCENARIO 7: Navigating to Membership or other non-educational sections
// ---------------------------------------------------------------------------
runTest('7. Navigating to Membership and other non-educational sections resolves correct domains without lesson lock', () => {
  const staleLesson = { id: 'lesson-star', title: 'STAR Method', progressPercentage: 35 };

  const expectedMap: Array<{ tab: string; domain: string }> = [
    { tab: 'membership', domain: 'CRM_SALES' },
    { tab: 'payments', domain: 'CRM_SALES' },
    { tab: 'shopping', domain: 'CRM_SALES' },
    { tab: 'profile', domain: 'PLATFORM_GUIDE' },
    { tab: 'roadmap', domain: 'PLATFORM_GUIDE' },
    { tab: 'lessons', domain: 'PLATFORM_GUIDE' },
    { tab: 'settings', domain: 'PLATFORM_GUIDE' },
    { tab: 'teachers', domain: 'TEACHER_BRIEFING' },
    { tab: 'admin', domain: 'ADMIN_BI' },
    { tab: 'civics', domain: 'USCIS_CIVICS' },
  ];

  for (const { tab, domain } of expectedMap) {
    const loc = resolveVoyagerInteractionContext({ activeTab: tab, activeGuidedLesson: staleLesson });
    assert.equal(loc.interactionContext, 'section_navigation', `Tab ${tab} must resolve to section_navigation`);
    assert.equal(loc.shouldAttachActiveLesson, false, `Tab ${tab} must never attach a stale active lesson`);
    assert.equal(
      resolveContextDomainForLocation({ activeTab: tab, hasExplicitActiveLesson: true }),
      domain,
      `Tab ${tab} must map to domain ${domain}`
    );

    const directive = buildContextualAwarenessDirective({
      activeTab: tab,
      activeLessonTitle: staleLesson.title,
      selectedLang: 'ES',
    });
    assert.ok(
      directive.includes('SPECIFIC SECTION') && directive.includes('NOT an active English lesson'),
      `Section ${tab} directive must indicate section context, not an active lesson`
    );
  }
});

// ---------------------------------------------------------------------------
// SCENARIO 8: Switching organizational roles
// ---------------------------------------------------------------------------
runTest('8. Switching organizational roles preserves verified identity, approved passport colors, and clears lesson lock', () => {
  // Approved passport colors must remain completely unchanged
  assert.equal(APPROVED_PASSPORT_ROLE_HEX.student, '#0D1E4A');
  assert.equal(APPROVED_PASSPORT_ROLE_HEX.teacher, '#2C0C14');
  assert.equal(APPROVED_PASSPORT_ROLE_HEX.admin, '#03291B');

  const identity = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid-owner', displayName: 'Elena Vargas', email: 'elena@usavoyager.com' },
    profile: { firstName: 'Elena', lastName: 'Vargas', displayName: 'Elena Vargas' },
    authReady: true,
    profileLoadedForUid: 'uid-owner',
  });

  for (const role of ['student', 'teacher', 'admin'] as const) {
    const es = buildSafeFirstGreeting({ identity, role, selectedLang: 'ES', isReturningUser: true });
    const en = buildSafeFirstGreeting({ identity, role, selectedLang: 'EN', isReturningUser: true });
    assert.ok(es.includes('Elena'), `Role ${role} ES greeting must preserve verified name`);
    assert.ok(en.includes('Elena'), `Role ${role} EN greeting must preserve verified name`);
    assert.ok(!/Felipe|Federico/i.test(es), `Role ${role} ES greeting must never leak another user's name`);
    assert.ok(!/Felipe|Federico/i.test(en), `Role ${role} EN greeting must never leak another user's name`);
  }

  // Static check: LiveAgent role-switch clears activeGuidedLesson and sends clearActiveLesson: true
  const liveAgentSource = fs.readFileSync(path.resolve('src/components/LiveAgent.tsx'), 'utf8');
  assert.ok(
    liveAgentSource.includes('roleExp.contextDomain') &&
      liveAgentSource.includes('clearActiveLesson: true'),
    'LiveAgent role-switch transition must clear active lesson lock on server'
  );
});

// ---------------------------------------------------------------------------
// SCENARIO 9: English and Spanish interactions
// ---------------------------------------------------------------------------
runTest('9. English and Spanish interactions produce natural, context-appropriate prompts and greetings', () => {
  const identity = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid-carlos', displayName: 'Carlos Rivera', email: 'carlos@example.com' },
    profile: { firstName: 'Carlos', lastName: 'Rivera', displayName: 'Carlos Rivera' },
    authReady: true,
    profileLoadedForUid: 'uid-carlos',
  });

  const carlosCaller = {
    uid: 'uid-carlos',
    role: 'student' as const,
    isAdmin: false,
    isTeacher: false,
    isGuest: false,
    verifiedAge: 28,
    commercialEligible: true,
    ageVerificationSource: 'firestore' as const,
  };

  // Spanish returning greeting + compiled prompt
  const esHomeGreeting = buildSafeFirstGreeting({ identity, role: 'student', selectedLang: 'ES', isReturningUser: true });
  assert.ok(esHomeGreeting.startsWith('¡Hola, Carlos!'), 'ES returning greeting should start naturally in Spanish');
  assert.ok(esHomeGreeting.includes('¿En qué te gustaría trabajar hoy?'), 'ES returning greeting should be open-ended');

  const esCompiled = compileSystemPrompt({
    caller: carlosCaller,
    requestedDomain: 'EDUCATION_CHAT',
    selectedLang: 'ES',
    conversationMode: 'ADAPTIVE',
    learner: { displayName: 'Carlos Rivera' },
    activity: { activeTab: 'home' },
  });
  assert.ok(esCompiled.systemInstruction.includes('CONTEXTUAL AWARENESS — MAIN LANDING PAGE (HOME)'));
  assert.ok(esCompiled.systemInstruction.includes('ES') || esCompiled.systemInstruction.includes('Spanish'));

  // English returning greeting + compiled prompt
  const enHomeGreeting = buildSafeFirstGreeting({ identity, role: 'student', selectedLang: 'EN', isReturningUser: true });
  assert.ok(enHomeGreeting.startsWith('Hello, Carlos!'), 'EN returning greeting should start naturally in English');
  assert.ok(enHomeGreeting.includes('Welcome back to Voyager'), 'EN returning greeting should welcome the user back');
  assert.ok(enHomeGreeting.includes('What would you like to work on today?'), 'EN returning greeting should be open-ended');

  const enCompiled = compileSystemPrompt({
    caller: carlosCaller,
    requestedDomain: 'EDUCATION_CHAT',
    selectedLang: 'EN',
    conversationMode: 'ADAPTIVE',
    learner: { displayName: 'Carlos Rivera' },
    activity: { activeTab: 'home' },
  });
  assert.ok(enCompiled.systemInstruction.includes('CONTEXTUAL AWARENESS — MAIN LANDING PAGE (HOME)'));
  assert.ok(enCompiled.systemInstruction.includes('EN') || enCompiled.systemInstruction.includes('English'));

  // ConversationModePolicy respects EN & ES on home
  const enHomePolicy = ConversationModePolicy.getSystemInstructionsForMode('ADAPTIVE', {
    selectedLang: 'EN',
    activeTab: 'home',
    userName: 'Carlos',
    initialPrompt: enHomeGreeting,
  });
  const esHomePolicy = ConversationModePolicy.getSystemInstructionsForMode('ADAPTIVE', {
    selectedLang: 'ES',
    activeTab: 'home',
    userName: 'Carlos',
    initialPrompt: esHomeGreeting,
  });
  assert.ok(enHomePolicy.includes('MAIN LANDING PAGE') && enHomePolicy.includes('without assuming'));
  assert.ok(esHomePolicy.includes('MAIN LANDING PAGE') && esHomePolicy.includes('without assuming'));
});

// Summary
const passedCount = results.filter((r) => r.passed).length;
const failedCount = results.length - passedCount;
console.log(`\nSummary: ${passedCount}/${results.length} passed, ${failedCount} failed.\n`);
if (failedCount > 0) {
  process.exit(1);
}
