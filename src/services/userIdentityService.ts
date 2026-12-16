/**
 * USA VOYAGER — Verified User Identity Single Source of Truth
 *
 * Ensures personal identity (preferred/first/full name, email, photo) is derived
 * exclusively from the verified Firebase Auth + Firestore profile bound to the
 * currently authenticated UID (`auth.currentUser.uid`).
 *
 * Guarantees:
 * - Never invents, guesses, or hardcodes any user's name.
 * - Rejects placeholder labels ("Guest", "Invitado", "Learner", "Voyager User", etc.).
 * - Fails closed on UID mismatch so cached data from Account A can never bleed into Account B.
 * - Remains invariant across organizational roles (Student/Teacher/Admin), membership tiers,
 *   passport colors, UI languages, dashboards, and devices.
 */

export const PLACEHOLDER_USER_NAMES: ReadonlySet<string> = new Set([
  'guest',
  'invitado',
  'invitado voyager',
  'guest voyager',
  'learner',
  'estudiante',
  'voyager user',
  'google learner',
  'user',
  'usuario',
  'tu nombre',
  'your name',
  'admin',
  'administrador',
  'administrator',
  'student',
  'teacher',
  'docente',
  'anonymous',
  'anonimo',
  'anónimo',
  'unknown',
  'desconocido',
  'no especificado',
  'not specified',
  'n/a',
  'none',
  'null',
  'undefined',
]);

export type IdentityResolutionStatus = 'guest' | 'loading' | 'verified';
export type IdentitySource = 'firestore_profile' | 'firebase_auth' | 'none';

export interface AuthUserIdentityInput {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
}

export interface ProfileIdentityInput {
  uid?: string | null;
  email?: string | null;
  preferredName?: string | null;
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  avatarUrl?: string | null;
}

export interface VerifiedUserIdentity {
  uid: string | null;
  email: string;
  fullName: string | null;
  firstName: string | null;
  lastName: string | null;
  photoURL: string | null;
  status: IdentityResolutionStatus;
  source: IdentitySource;
  isProfileReady: boolean;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function deduplicateAdjacentWords(value: string): string {
  const words = value.split(/\s+/).filter(Boolean);
  const result: string[] = [];
  for (const word of words) {
    if (result.length === 0 || result[result.length - 1].toLowerCase() !== word.toLowerCase()) {
      result.push(word);
    }
  }
  return result.join(' ');
}

/**
 * Sanitizes a candidate personal name. Strips role suffixes like "(Admin)",
 * control characters, emails, and placeholder strings. Returns null if no
 * verified personal name remains.
 */
export function sanitizeVerifiedName(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;

  const cleaned = deduplicateAdjacentWords(
    raw
      .replace(/[\r\n\0\t]+/g, ' ')
      .replace(/\s*\([^)]*\)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );

  if (!cleaned || cleaned.length > 80) return null;
  if (EMAIL_PATTERN.test(cleaned)) return null;

  const lower = cleaned.toLowerCase();
  if (PLACEHOLDER_USER_NAMES.has(lower)) return null;
  if (lower.startsWith('guest_') || lower.startsWith('anon_')) return null;

  // Must contain at least one letter (supports Latin accents & Unicode letters)
  if (!/\p{L}/u.test(cleaned)) return null;

  return cleaned;
}

/**
 * Extracts a verified first name suitable for natural spoken or written greeting.
 */
export function extractVerifiedFirstName(raw?: string | null): string | null {
  const sanitized = sanitizeVerifiedName(raw);
  if (!sanitized) return null;
  const firstToken = sanitized.split(/\s+/)[0]?.trim() || '';
  if (!firstToken) return null;
  if (PLACEHOLDER_USER_NAMES.has(firstToken.toLowerCase())) return null;
  if (!/\p{L}/u.test(firstToken)) return null;
  return firstToken;
}

/**
 * Splits a verified name into firstName, lastName, and fullName.
 */
export function extractVerifiedNameParts(raw?: string | null): {
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
} {
  const fullName = sanitizeVerifiedName(raw);
  if (!fullName) {
    return { firstName: null, lastName: null, fullName: null };
  }
  const parts = fullName.split(/\s+/).filter(Boolean);
  const firstName = extractVerifiedFirstName(parts[0] || null);
  const lastNameCandidate = parts.slice(1).join(' ');
  const lastName = lastNameCandidate ? sanitizeVerifiedName(lastNameCandidate) : null;
  return {
    firstName,
    lastName,
    fullName: firstName ? (lastName ? `${firstName} ${lastName}` : firstName) : fullName,
  };
}

/**
 * Resolves the single-source-of-truth user identity strictly bound to `authUser.uid`.
 *
 * Fail-closed guarantees:
 * - While auth is initializing (`!authReady`), returns `status: 'loading'`, `isProfileReady: false`.
 * - While Firestore profile for `authUser.uid` has not finished loading/validating
 *   (`profileLoadedForUid !== authUser.uid`), returns `status: 'loading'`, `isProfileReady: false`
 *   with `firstName: null` so no premature or unverified personalized greeting can fire.
 * - Rejects any `profile` object whose `profile.uid !== authUser.uid` (prevents cross-user bleed).
 * - When verified profile & auth displayName both lack a valid personal name, returns
 *   `status: 'verified'`, `source: 'none'`, `firstName: null` (neutral greeting, never guessed).
 */
export function resolveVerifiedUserIdentity(params: {
  authUser: AuthUserIdentityInput | null | undefined;
  profile?: ProfileIdentityInput | null;
  authReady: boolean;
  profileLoadedForUid: string | null;
}): VerifiedUserIdentity {
  const { authUser, profile, authReady, profileLoadedForUid } = params;

  if (!authReady) {
    return {
      uid: null,
      email: '',
      fullName: null,
      firstName: null,
      lastName: null,
      photoURL: null,
      status: 'loading',
      source: 'none',
      isProfileReady: false,
    };
  }

  if (!authUser || !authUser.uid) {
    return {
      uid: null,
      email: '',
      fullName: null,
      firstName: null,
      lastName: null,
      photoURL: null,
      status: 'guest',
      source: 'none',
      isProfileReady: true,
    };
  }

  const uid = authUser.uid;
  const normalizedAuthEmail = String(authUser.email || '').trim().toLowerCase();

  // Fail-closed UID match: never consume a profile belonging to another UID or lacking a UID
  const isProfileBoundToCurrentUid = Boolean(
    profile &&
      typeof profile.uid === 'string' &&
      profile.uid.trim().length > 0 &&
      profile.uid === uid
  );
  const trustedProfile = isProfileBoundToCurrentUid ? profile : null;

  const photoURL =
    trustedProfile?.photoURL ||
    trustedProfile?.avatarUrl ||
    authUser.photoURL ||
    null;

  if (profileLoadedForUid !== uid) {
    return {
      uid,
      email: normalizedAuthEmail,
      fullName: null,
      firstName: null,
      lastName: null,
      photoURL,
      status: 'loading',
      source: 'none',
      isProfileReady: false,
    };
  }

  // Priority 1: Verified Firestore profile bound to current UID
  if (trustedProfile) {
    const preferredFirst = extractVerifiedFirstName(trustedProfile.preferredName);
    const profileFirst = extractVerifiedFirstName(trustedProfile.firstName);
    const profileLast = sanitizeVerifiedName(trustedProfile.lastName);
    const fullFromParts =
      profileFirst && profileLast
        ? deduplicateAdjacentWords(`${profileFirst} ${profileLast}`)
        : null;
    const profileNameParts = extractVerifiedNameParts(
      trustedProfile.name || trustedProfile.displayName || null
    );

    const chosenFirst = preferredFirst || profileFirst || profileNameParts.firstName;
    const chosenLast = profileLast || profileNameParts.lastName;
    const chosenFull =
      fullFromParts ||
      profileNameParts.fullName ||
      (chosenFirst && chosenLast ? `${chosenFirst} ${chosenLast}` : chosenFirst);

    if (chosenFirst || chosenFull) {
      return {
        uid,
        email: String(trustedProfile.email || normalizedAuthEmail).trim().toLowerCase(),
        fullName: chosenFull,
        firstName: chosenFirst || extractVerifiedFirstName(chosenFull),
        lastName: chosenLast,
        photoURL,
        status: 'verified',
        source: 'firestore_profile',
        isProfileReady: true,
      };
    }
  }

  // Priority 2: Firebase Auth displayName for current UID
  const authNameParts = extractVerifiedNameParts(authUser.displayName);
  if (authNameParts.firstName || authNameParts.fullName) {
    return {
      uid,
      email: normalizedAuthEmail,
      fullName: authNameParts.fullName,
      firstName: authNameParts.firstName,
      lastName: authNameParts.lastName,
      photoURL,
      status: 'verified',
      source: 'firebase_auth',
      isProfileReady: true,
    };
  }

  // Priority 3: Verified session with missing personal name -> neutral greeting (NEVER guess)
  return {
    uid,
    email: normalizedAuthEmail,
    fullName: null,
    firstName: null,
    lastName: null,
    photoURL,
    status: 'verified',
    source: 'none',
    isProfileReady: true,
  };
}

/**
 * Generates a safe, verified first greeting.
 * - Uses the user's verified first name ONLY when identity is verified for the current UID.
 * - Falls back to a friendly, neutral greeting when guest, loading, or name is missing.
 */
export function buildSafeFirstGreeting(params: {
  identity: VerifiedUserIdentity;
  selectedLang: 'EN' | 'ES';
  role?: 'student' | 'teacher' | 'admin';
  isReturningUser?: boolean;
}): string {
  const { identity, selectedLang, role = 'student', isReturningUser = false } = params;
  const verifiedFirst =
    identity.status === 'verified' && identity.isProfileReady && identity.firstName
      ? identity.firstName
      : null;

  if (role === 'teacher') {
    if (selectedLang === 'EN') {
      return verifiedFirst
        ? `Hello, ${verifiedFirst}! You are in the Teacher experience. Here you can review student progress, coordinate classes, and prepare targeted instruction. How can I assist you today?`
        : 'Hello! You are in the Teacher experience. Here you can review student progress, coordinate classes, and prepare targeted instruction. How can I assist you today?';
    }
    return verifiedFirst
      ? `¡Hola, ${verifiedFirst}! Estás en la experiencia de Docente. Aquí puedes revisar el avance de tus estudiantes, coordinar clases y preparar cada sesión con mayor enfoque. ¿Cómo puedo apoyarte hoy?`
      : '¡Hola! Estás en la experiencia de Docente. Aquí puedes revisar el avance de tus estudiantes, coordinar clases y preparar cada sesión con mayor enfoque. ¿Cómo puedo apoyarte hoy?';
  }

  if (role === 'admin') {
    if (selectedLang === 'EN') {
      return verifiedFirst
        ? `Hello, ${verifiedFirst}! You are in the Administrator experience. I am ready to help you review platform metrics, student and teacher operations, and administrative reports. What would you like to focus on?`
        : 'Hello! You are in the Administrator experience. I am ready to help you review platform metrics, student and teacher operations, and administrative reports. What would you like to focus on?';
    }
    return verifiedFirst
      ? `¡Hola, ${verifiedFirst}! Estás en la experiencia de Administrador. Estoy listo para ayudarte a revisar métricas de la plataforma, la operación de estudiantes y docentes, y los reportes administrativos. ¿En qué deseas enfocarte?`
      : '¡Hola! Estás en la experiencia de Administrador. Estoy listo para ayudarte a revisar métricas de la plataforma, la operación de estudiantes y docentes, y los reportes administrativos. ¿En qué deseas enfocarte?';
  }

  if (isReturningUser) {
    if (selectedLang === 'EN') {
      return verifiedFirst
        ? `Hello, ${verifiedFirst}! Welcome back to Voyager. What would you like to work on today?`
        : 'Hello! Welcome back to Voyager. What would you like to work on today?';
    }
    return verifiedFirst
      ? `¡Hola, ${verifiedFirst}! Te doy la bienvenida de nuevo a Voyager. ¿En qué te gustaría trabajar hoy?`
      : '¡Hola! Te doy la bienvenida de nuevo a Voyager. ¿En qué te gustaría trabajar hoy?';
  }

  if (selectedLang === 'EN') {
    return verifiedFirst
      ? `Hello, ${verifiedFirst}! Welcome to USA Voyager. How can I help you today?`
      : 'Hello! Welcome to USA Voyager. How can I help you today?';
  }
  return verifiedFirst
    ? `¡Hola, ${verifiedFirst}! Te doy la bienvenida a USA Voyager. ¿En qué te puedo ayudar hoy?`
    : '¡Hola! Te doy la bienvenida a USA Voyager. ¿En qué te puedo ayudar hoy?';
}

export const USER_SCOPED_LOCAL_STORAGE_KEYS: readonly string[] = [
  'voyager_user_account',
  'voyager_chat_history',
  'voyager_saved_chats',
  'voyager_conversation_memory',
  'voyager_learning_profile',
  'voyager_current_guided_lesson',
  'voyager_active_simulation_session',
  'voyager_admin_photo_url',
  'voyager_admin_logged_in',
  'voyager_onboarding_completed',
  'voyager_temp_active_session',
  'voyager_civics_progress',
  'voyager_streak_data',
  'voyager_english_assessment',
  'voyager_lesson_progress_map',
  'voyager_has_visited_chat',
  'voyager_plan_explicitly_set',
  'voyager_last_ecosystem_event',
  'voyager_civics_flashcard_index',
  'voyager_civics_card_screen_index',
  'voyager_civics_card_total_questions',
  'voyager_last_active_subtab',
];

const USER_SCOPED_DYNAMIC_PREFIXES: readonly string[] = [
  'voyager_student_study_plan_',
  'voyager_chat_history_',
  'voyager_saved_chats_',
];

/**
 * Purges all user-scoped client caches from localStorage and sessionStorage
 * across account boundaries (logout, session expiry, or UID change).
 */
export function clearAllUserScopedClientStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of USER_SCOPED_LOCAL_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (USER_SCOPED_DYNAMIC_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }

  try {
    sessionStorage.removeItem('voyager_temp_active_session');
  } catch {
    // ignore storage errors
  }
}

export interface UidScopedEnvelope<T> {
  uid: string;
  updatedAt: number;
  data: T;
}

/**
 * Reads a UID-scoped envelope from localStorage. Fails closed (returns null)
 * if the stored payload is unscoped or belongs to a different UID.
 */
export function readUidScopedStorage<T>(key: string, expectedUid: string | null | undefined): T | null {
  if (typeof localStorage === 'undefined' || !expectedUid) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.uid === 'string' &&
      parsed.uid === expectedUid &&
      'data' in parsed
    ) {
      return parsed.data as T;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Writes a UID-scoped envelope to localStorage.
 */
export function writeUidScopedStorage<T>(key: string, uid: string | null | undefined, data: T): void {
  if (typeof localStorage === 'undefined' || !uid) return;
  try {
    const envelope: UidScopedEnvelope<T> = {
      uid,
      updatedAt: Date.now(),
      data,
    };
    localStorage.setItem(key, JSON.stringify(envelope));
  } catch {
    // ignore storage errors
  }
}

/**
 * Safely reads an array payload from a localStorage key that may hold either
 * a UID-scoped envelope (`{ uid, updatedAt, data: T[] }`) or a legacy plain array (`T[]`).
 * When `expectedUid` is supplied, envelopes belonging to a different UID are rejected.
 * Always returns an array (never throws or returns a wrapper object).
 */
export function readUidScopedArrayStorage<T = any>(
  key: string,
  expectedUid?: string | null
): T[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed as T[];
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      'data' in parsed &&
      Array.isArray((parsed as { data?: unknown }).data)
    ) {
      const envelopeUid =
        typeof (parsed as { uid?: unknown }).uid === 'string'
          ? (parsed as { uid: string }).uid
          : null;
      if (expectedUid && envelopeUid && envelopeUid !== expectedUid) {
        return [];
      }
      return (parsed as { data: T[] }).data;
    }
    return [];
  } catch {
    return [];
  }
}

