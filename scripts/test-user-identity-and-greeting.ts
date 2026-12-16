/**
 * USA VOYAGER — User Identity, First Greeting & Cross-User Isolation Test Suite
 * Verifies all 11 mandatory scenarios plus ASR memory hijack & server/prompt hardening.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Polyfill browser localStorage/sessionStorage/window BEFORE importing modules that inspect them
class MemoryStorage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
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

const mockLocalStorage = new MemoryStorage();
const mockSessionStorage = new MemoryStorage();
(globalThis as any).localStorage = mockLocalStorage;
(globalThis as any).sessionStorage = mockSessionStorage;
(globalThis as any).window = {
  localStorage: mockLocalStorage,
  sessionStorage: mockSessionStorage,
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};
(globalThis as any).Event = class MockEvent {
  type: string;
  constructor(type: string) {
    this.type = type;
  }
};

import {
  buildSafeFirstGreeting,
  clearAllUserScopedClientStorage,
  extractVerifiedFirstName,
  readUidScopedArrayStorage,
  readUidScopedStorage,
  resolveVerifiedUserIdentity,
  sanitizeVerifiedName,
  writeUidScopedStorage,
} from '../src/services/userIdentityService.js';
import { compileSystemPrompt } from '../src/constitution/compileSystemPrompt.js';
import { ConversationModePolicy } from '../src/domain/ConversationModePolicy.js';
import { resolveRoleExperience, resolvePassportRole } from '../src/services/adminRoleSimProvider.js';
import { getLocalProfileCache, setLocalProfileCache } from '../src/services/userProfileService.js';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function runTest(name: string, fn: () => void) {
  try {
    mockLocalStorage.clear();
    mockSessionStorage.clear();
    fn();
    results.push({ name, passed: true });
    console.log(`PASS: ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, error: err?.message || String(err) });
    console.error(`FAIL: ${name}\n  -> ${err?.message || err}`);
  }
}

// Scenario 1: First-time registration (with name and without name)
runTest('1. First-time registration — verified name & neutral fallback when omitted', () => {
  const withName = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_new_1', email: 'maria@example.com', displayName: 'María López' },
    profile: { uid: 'uid_new_1', email: 'maria@example.com', name: 'María López', firstName: 'María', lastName: 'López' },
    authReady: true,
    profileLoadedForUid: 'uid_new_1',
  });
  assert.equal(withName.status, 'verified');
  assert.equal(withName.firstName, 'María');
  assert.equal(withName.fullName, 'María López');
  assert.equal(withName.source, 'firestore_profile');

  const greetingWithName = buildSafeFirstGreeting({ identity: withName, selectedLang: 'ES', role: 'student' });
  assert.ok(greetingWithName.includes('¡Hola, María!'), `Expected María greeting, got: ${greetingWithName}`);

  const withoutName = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_new_2', email: 'noname@example.com', displayName: null },
    profile: { uid: 'uid_new_2', email: 'noname@example.com', name: '', firstName: '' },
    authReady: true,
    profileLoadedForUid: 'uid_new_2',
  });
  assert.equal(withoutName.status, 'verified');
  assert.equal(withoutName.firstName, null);
  assert.equal(withoutName.source, 'none');

  const neutralGreeting = buildSafeFirstGreeting({ identity: withoutName, selectedLang: 'ES', role: 'student' });
  assert.equal(neutralGreeting, '¡Hola! Te doy la bienvenida a USA Voyager. ¿En qué te puedo ayudar hoy?');
  assert.ok(!/federico|felipe|learner|voyager user/i.test(neutralGreeting));
});

// Scenario 2: First login — blocks personalized greeting until profile validated for current UID
runTest('2. First login — First Interaction Protocol waits for UID profile validation', () => {
  const beforeProfileLoaded = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_fed_1', email: 'owner@example.com', displayName: 'Federico Sandoval' },
    profile: null,
    authReady: true,
    profileLoadedForUid: null,
  });
  assert.equal(beforeProfileLoaded.status, 'loading');
  assert.equal(beforeProfileLoaded.isProfileReady, false);
  assert.equal(beforeProfileLoaded.firstName, null);

  // Even if called while loading, greeting MUST stay neutral
  const prematureGreeting = buildSafeFirstGreeting({ identity: beforeProfileLoaded, selectedLang: 'ES' });
  assert.ok(!prematureGreeting.includes('Federico'));
  assert.ok(!prematureGreeting.includes('Felipe'));

  // Once validated for current UID:
  const validated = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_fed_1', email: 'owner@example.com', displayName: 'Federico Sandoval' },
    profile: { uid: 'uid_fed_1', firstName: 'Federico', lastName: 'Sandoval', name: 'Federico Sandoval' },
    authReady: true,
    profileLoadedForUid: 'uid_fed_1',
  });
  assert.equal(validated.status, 'verified');
  assert.equal(validated.isProfileReady, true);
  assert.equal(validated.firstName, 'Federico');
  const firstGreeting = buildSafeFirstGreeting({ identity: validated, selectedLang: 'ES' });
  assert.ok(firstGreeting.includes('¡Hola, Federico!'));
  assert.ok(!firstGreeting.includes('Felipe'));
});

// Scenario 3: Returning users — strips role suffixes & prefers verified Firestore profile
runTest('3. Returning user — exact verified profile name, strips (Admin) suffix, rejects placeholders', () => {
  const returning = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_fed_1', email: 'theorangesnowman@gmail.com', displayName: 'Federico Sandoval (Admin)' },
    profile: { uid: 'uid_fed_1', name: 'Federico Sandoval (Admin)', firstName: 'Federico', lastName: 'Sandoval' },
    authReady: true,
    profileLoadedForUid: 'uid_fed_1',
  });
  assert.equal(returning.fullName, 'Federico Sandoval');
  assert.equal(returning.firstName, 'Federico');
  assert.equal(returning.lastName, 'Sandoval');
  assert.equal(sanitizeVerifiedName('Voyager User'), null);
  assert.equal(sanitizeVerifiedName('Guest Voyager'), null);
  assert.equal(sanitizeVerifiedName('Invitado'), null);
  assert.equal(sanitizeVerifiedName('Learner'), null);
  assert.equal(sanitizeVerifiedName('user@example.com'), null);
});

// Scenario 4: Logout followed by login with a different account — zero cross-user contamination
runTest('4. Logout + login with different account — zero cross-user cache or memory bleed', () => {
  // User A populates local caches
  setLocalProfileCache({ uid: 'uid_A', name: 'Federico Sandoval', firstName: 'Federico', email: 'a@example.com' });
  writeUidScopedStorage('voyager_chat_history', 'uid_A', [{ id: 'm1', text: 'Private A message' }]);
  writeUidScopedStorage('voyager_saved_chats', 'uid_A', [{ id: 'c1', title: 'Private A chat' }]);
  mockLocalStorage.setItem('voyager_conversation_memory', JSON.stringify({ uid: 'uid_A', goals: ['Private goal A'] }));
  mockLocalStorage.setItem('voyager_learning_profile', JSON.stringify({ uid: 'uid_A', learnedWords: ['secretA'] }));
  mockLocalStorage.setItem('voyager_student_study_plan_uid_A', JSON.stringify({ primaryFocus: 'Fluency' }));

  // Even BEFORE logout purge, reading with User B's UID MUST fail closed (null)!
  assert.equal(getLocalProfileCache('uid_B'), null);
  assert.equal(readUidScopedStorage('voyager_chat_history', 'uid_B'), null);
  assert.equal(readUidScopedStorage('voyager_saved_chats', 'uid_B'), null);

  // Even if someone passes User A's profile object while User B is authenticated, UID check rejects it!
  const crossAttempt = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_B', email: 'b@example.com', displayName: 'Elena Morales' },
    profile: { uid: 'uid_A', name: 'Federico Sandoval', firstName: 'Federico' },
    authReady: true,
    profileLoadedForUid: 'uid_B',
  });
  assert.equal(crossAttempt.firstName, 'Elena');
  assert.equal(crossAttempt.source, 'firebase_auth');
  assert.ok(!crossAttempt.fullName?.includes('Federico'));

  // Logout wipes ALL user-scoped client storage
  clearAllUserScopedClientStorage();
  assert.equal(mockLocalStorage.getItem('voyager_user_account'), null);
  assert.equal(mockLocalStorage.getItem('voyager_chat_history'), null);
  assert.equal(mockLocalStorage.getItem('voyager_saved_chats'), null);
  assert.equal(mockLocalStorage.getItem('voyager_conversation_memory'), null);
  assert.equal(mockLocalStorage.getItem('voyager_learning_profile'), null);
  assert.equal(mockLocalStorage.getItem('voyager_student_study_plan_uid_A'), null);
});

// Scenario 5: Role switching — personal identity stays identical across Student/Teacher/Admin
runTest('5. Role switching — personal identity invariant across Student, Teacher, and Administrator', () => {
  const identity = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_owner', email: 'owner@usavoyager.com', displayName: 'Federico Sandoval' },
    profile: { uid: 'uid_owner', name: 'Federico Sandoval', firstName: 'Federico', lastName: 'Sandoval' },
    authReady: true,
    profileLoadedForUid: 'uid_owner',
  });

  for (const role of ['student', 'teacher', 'admin'] as const) {
    assert.equal(resolvePassportRole(role), role);
    const roleExp = resolveRoleExperience(role, 'ES', identity.firstName || '');
    assert.ok(roleExp.greetingSpeech.includes('Federico'), `Role ${role} greeting missing verified name`);
    assert.ok(!roleExp.greetingSpeech.includes('Felipe'));
    const safeGreeting = buildSafeFirstGreeting({ identity, selectedLang: 'ES', role });
    assert.ok(safeGreeting.includes('Federico'), `Safe greeting for ${role} missing verified name`);
  }
});

// Scenario 6: Membership changes — personal identity unaffected by FREE/BASIC/PRO changes
runTest('6. Membership changes — personal identity unaffected by Discover/Basic/Pro tier changes', () => {
  for (const plan of ['FREE', 'BASIC', 'PRO'] as const) {
    const identity = resolveVerifiedUserIdentity({
      authUser: { uid: 'uid_mem', email: 'carlos@example.com', displayName: 'Carlos Rivera' },
      profile: { uid: 'uid_mem', name: 'Carlos Rivera', firstName: 'Carlos', lastName: 'Rivera', ...( { plan } as any ) },
      authReady: true,
      profileLoadedForUid: 'uid_mem',
    });
    assert.equal(identity.firstName, 'Carlos');
    assert.equal(identity.fullName, 'Carlos Rivera');
  }
});

// Scenario 7: Page refresh — UID-matched cache works for same UID, never leaks to guest on refresh
runTest('7. Page refresh — UID-matched cache preserved for same user, blocked for guest', () => {
  setLocalProfileCache({ uid: 'uid_refresh', name: 'Sofía Méndez', firstName: 'Sofía' });
  assert.equal(getLocalProfileCache('uid_refresh')?.firstName, 'Sofía');
  // Guest refresh (expectedUid = null) MUST NOT read previously logged-in user's cache
  assert.equal(getLocalProfileCache(null), null);
});

// Scenario 8: Multiple devices — fresh device with empty localStorage resolves purely from Firestore profile
runTest('8. Multiple devices — clean device with empty localStorage resolves from Firestore profile', () => {
  assert.equal(mockLocalStorage.length, 0);
  const device2Identity = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_multi', email: 'ana@example.com', displayName: null },
    profile: { uid: 'uid_multi', preferredName: 'Ana', name: 'Ana Castillo' },
    authReady: true,
    profileLoadedForUid: 'uid_multi',
  });
  assert.equal(device2Identity.status, 'verified');
  assert.equal(device2Identity.firstName, 'Ana');
  assert.equal(device2Identity.source, 'firestore_profile');
});

// Scenario 9: Slow profile loading — stays in loading state until UID matches, never uses stale cache
runTest('9. Slow profile loading — blocks personalized greeting while loading and rejects stale cache', () => {
  const slowIdentity = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_slow', email: 'slow@example.com', displayName: 'Diego Pérez' },
    profile: { uid: 'uid_previous', name: 'Wrong Person', firstName: 'Wrong' },
    authReady: true,
    profileLoadedForUid: 'uid_previous',
  });
  assert.equal(slowIdentity.status, 'loading');
  assert.equal(slowIdentity.isProfileReady, false);
  assert.equal(slowIdentity.firstName, null);
  const greeting = buildSafeFirstGreeting({ identity: slowIdentity, selectedLang: 'EN' });
  assert.equal(greeting, 'Hello! Welcome to USA Voyager. How can I help you today?');
});

// Scenario 10: Missing profile info — neutral greeting, never fabricates or substitutes a name
runTest('10. Missing profile info — friendly neutral greeting with zero invented names', () => {
  const missing = resolveVerifiedUserIdentity({
    authUser: { uid: 'uid_empty', email: 'newuser@example.com', displayName: '' },
    profile: { uid: 'uid_empty', name: '', firstName: '', lastName: '' },
    authReady: true,
    profileLoadedForUid: 'uid_empty',
  });
  assert.equal(missing.status, 'verified');
  assert.equal(missing.firstName, null);
  const en = buildSafeFirstGreeting({ identity: missing, selectedLang: 'EN' });
  const es = buildSafeFirstGreeting({ identity: missing, selectedLang: 'ES' });
  assert.equal(en, 'Hello! Welcome to USA Voyager. How can I help you today?');
  assert.equal(es, '¡Hola! Te doy la bienvenida a USA Voyager. ¿En qué te puedo ayudar hoy?');
});

// Scenario 11: Expired sessions — reverts cleanly to guest, neutral greeting, zero stale identity
runTest('11. Expired session — drops to guest status and neutral greeting', () => {
  const expired = resolveVerifiedUserIdentity({
    authUser: null,
    profile: { uid: 'uid_expired', name: 'Federico Sandoval', firstName: 'Federico' },
    authReady: true,
    profileLoadedForUid: 'uid_expired',
  });
  assert.equal(expired.status, 'guest');
  assert.equal(expired.uid, null);
  assert.equal(expired.firstName, null);
  assert.equal(expired.fullName, null);
  const greeting = buildSafeFirstGreeting({ identity: expired, selectedLang: 'ES' });
  assert.equal(greeting, '¡Hola! Te doy la bienvenida a USA Voyager. ¿En qué te puedo ayudar hoy?');
});

// Scenario 12: System prompt compiler & ConversationModePolicy hardening
runTest('12. Prompt compiler & ConversationModePolicy reject placeholders and prohibit name invention', () => {
  const compiledValid = compileSystemPrompt({
    caller: {
      uid: 'uid_fed',
      email: 'theorangesnowman@gmail.com',
      role: 'SUPER_ADMIN',
      isSuperAdmin: true,
      isAdmin: true,
      isTeacher: true,
      isGuest: false,
      ageTier: 'ADULT_18_PLUS',
      commercialEligible: true,
    },
    requestedDomain: 'EDUCATION_CHAT',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'ES',
    learner: { displayName: 'Federico Sandoval' },
  });
  assert.ok(compiledValid.systemInstruction.includes('Verified User Name: Federico Sandoval (verified first name: Federico)'));
  assert.ok(compiledValid.systemInstruction.includes('NEVER invent, guess, substitute, or pronounce a different personal name'));

  const compiledPlaceholder = compileSystemPrompt({
    caller: {
      uid: 'guest_1',
      email: '',
      role: 'GUEST',
      isSuperAdmin: false,
      isAdmin: false,
      isTeacher: false,
      isGuest: true,
      ageTier: 'UNKNOWN',
      commercialEligible: false,
    },
    requestedDomain: 'EDUCATION_CHAT',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'ES',
    learner: { displayName: 'Voyager User' },
  });
  assert.ok(compiledPlaceholder.systemInstruction.includes('Verified User Name: Not available'));
  assert.ok(!compiledPlaceholder.systemInstruction.includes('Voyager User'));

  const modePrompt = ConversationModePolicy.getSystemInstructionsForMode('ADAPTIVE', {
    selectedLang: 'ES',
    userName: 'Voyager User',
  });
  assert.ok(!modePrompt.includes('¡Hola, Voyager!'));
  assert.ok(!modePrompt.includes('Federico'));
});

// Scenario 13: Static security & anti-regression audit across modified runtime files
runTest('13. Static audit — zero hardcoded Federico fallbacks, ASR name hijack removed, passport colors preserved', () => {
  const root = process.cwd();
  const memorySrc = fs.readFileSync(path.join(root, 'src/domain/ConversationMemory.ts'), 'utf8');
  assert.ok(!memorySrc.includes('my name is|me llamo|mi nombre es|soy'), 'ASR name-hijack regex must be removed');
  assert.ok(!memorySrc.includes("Learner's Name: ${ctx.userName}"), 'Memory prompt must not inject unverified userName');
  assert.ok(memorySrc.includes('resetForAccountBoundary'), 'ConversationMemory must expose resetForAccountBoundary');

  const learningSrc = fs.readFileSync(path.join(root, 'src/domain/LearningProfile.ts'), 'utf8');
  assert.ok(learningSrc.includes('resetForAccountBoundary'), 'LearningProfile must expose resetForAccountBoundary');

  const profileSvcSrc = fs.readFileSync(path.join(root, 'src/services/userProfileService.ts'), 'utf8');
  assert.ok(!profileSvcSrc.includes("'Federico Sandoval'"), 'userProfileService must not hardcode Federico Sandoval');
  assert.ok(!profileSvcSrc.includes("'Federico'"), 'userProfileService must not hardcode Federico');

  const liveAgentSrc = fs.readFileSync(path.join(root, 'src/components/LiveAgent.tsx'), 'utf8');
  assert.ok(!liveAgentSrc.includes("'Federico Sandoval (Admin)'"), 'LiveAgent must not hardcode Federico Sandoval (Admin)');
  assert.ok(!liveAgentSrc.includes("if (!first) first = 'FEDERICO'"), 'LiveAgent must not hardcode FEDERICO fallback');
  assert.ok(!liveAgentSrc.includes("|| 'FEDERICO SANDOVAL'"), 'LiveAgent must not hardcode FEDERICO SANDOVAL fallback');

  const serverAuthSrc = fs.readFileSync(path.join(root, 'server/security/auth.ts'), 'utf8');
  assert.ok(!serverAuthSrc.includes('|| "Voyager User"'), 'server/security/auth.ts must not fabricate Voyager User');

  const serverSrc = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
  assert.ok(serverSrc.includes('let sessionUserName: string | null = caller.isGuest\n      ? null'), 'server.ts must enforce null sessionUserName for guests');

  // Verify approved passport colors untouched
  const cssSrc = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
  assert.ok(cssSrc.includes('#0D1E4A'), 'Student approved blue #0D1E4A must remain intact');
  assert.ok(cssSrc.includes('#2C0C14'), 'Teacher approved burgundy #2C0C14 must remain intact');
  assert.ok(cssSrc.includes('#03291B'), 'Administrator approved forest green #03291B must remain intact');
});

// Scenario 14: UID-scoped savedChats envelope always unwraps to an array (never throws savedChats.filter is not a function)
runTest('14. UID-scoped savedChats envelope safely unwraps to array and blocks cross-UID leakage', () => {
  const chats = [
    { id: 'c1', title: 'Interview Prep', isDeliberatelySaved: true },
    { id: 'c2', title: 'Auto Session', isDeliberatelySaved: false },
  ];
  writeUidScopedStorage('voyager_saved_chats', 'uid_A', chats);

  // Matching UID unwraps to array and supports .filter()
  const unwrappedMatching = readUidScopedArrayStorage<any>('voyager_saved_chats', 'uid_A');
  assert.equal(Array.isArray(unwrappedMatching), true);
  assert.equal(unwrappedMatching.length, 2);
  assert.equal(unwrappedMatching.filter((c) => c.isDeliberatelySaved !== false).length, 1);

  // Initial mount before authUser resolves (expectedUid undefined) still unwraps to array, never envelope object
  const unwrappedPreAuth = readUidScopedArrayStorage<any>('voyager_saved_chats', undefined);
  assert.equal(Array.isArray(unwrappedPreAuth), true);
  assert.equal(unwrappedPreAuth.length, 2);

  // Different UID rejects envelope and returns empty array
  const unwrappedWrongUid = readUidScopedArrayStorage<any>('voyager_saved_chats', 'uid_B');
  assert.deepEqual(unwrappedWrongUid, []);

  // Legacy plain array format remains compatible
  mockLocalStorage.setItem('voyager_saved_chats', JSON.stringify(chats));
  const legacyArray = readUidScopedArrayStorage<any>('voyager_saved_chats', 'uid_A');
  assert.equal(Array.isArray(legacyArray), true);
  assert.equal(legacyArray.length, 2);

  // Corrupted non-array object or invalid JSON safely falls back to []
  mockLocalStorage.setItem('voyager_saved_chats', JSON.stringify({ unexpected: true }));
  assert.deepEqual(readUidScopedArrayStorage<any>('voyager_saved_chats', 'uid_A'), []);
  mockLocalStorage.setItem('voyager_saved_chats', '{broken json');
  assert.deepEqual(readUidScopedArrayStorage<any>('voyager_saved_chats', 'uid_A'), []);
});

const passedCount = results.filter((r) => r.passed).length;
console.log(`\nSummary: ${passedCount}/${results.length} tests passed.`);
if (passedCount !== results.length) {
  process.exit(1);
}
