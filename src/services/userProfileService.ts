import { doc, getDoc, setDoc, disableNetwork } from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, auth } from './firebaseAuth';
import {
  clearAllUserScopedClientStorage,
  extractVerifiedNameParts,
  sanitizeVerifiedName,
  writeUidScopedStorage,
} from './userIdentityService';

let isQuotaExceeded = false;
try {
  if (typeof localStorage !== 'undefined' && localStorage.getItem('voyager_firestore_quota_exceeded') === 'true') {
    isQuotaExceeded = true;
    if (db) {
      disableNetwork(db).catch(() => {});
    }
  }
} catch (e) {}

export function isFirestoreQuotaExceeded(): boolean {
  return isQuotaExceeded;
}

export function handleFirestoreWriteError(err: any, contextName: string) {
  const msg = err?.message || String(err);
  if (msg.includes('resource-exhausted') || msg.includes('Quota limit exceeded') || err?.code === 'resource-exhausted') {
    if (!isQuotaExceeded) {
      isQuotaExceeded = true;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('voyager_firestore_quota_exceeded', 'true');
        }
      } catch (e) {}
      if (db) {
        disableNetwork(db).catch(() => {});
      }
      console.warn(`[Firestore Quota Warning] ${contextName}: Free daily write quota reached. App falling back seamlessly to local storage cache.`);
    }
  } else {
    console.warn(`Could not save ${contextName} to Firestore (offline/error):`, msg);
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Firestore operation timed out (${ms}ms)`));
    }, ms);
    promise
      .then(res => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch(err => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export interface UserProfileData {
  uid?: string;
  studentId?: string;
  role?: 'STUDENT' | 'TEACHER' | 'ADMIN' | string;
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  photoURL?: string;
  provider?: 'Google' | 'Apple' | 'Email' | 'Guest' | string;
  category?: string;
  education?: string;
  goal?: string;
  levelEstimate?: string;
  timePerWeek?: string;
  interests?: string;
  country?: string;
  usState?: string;
  state?: string;
  age?: number;
  completedDays?: number[];
  plan?: 'FREE' | 'PRO' | string;
  avatarUrl?: string;
  avatarType?: string;
  onboardingCompleted?: boolean;
  welcomeQuestionnaireCompleted?: boolean;
  accountActivated?: boolean;
  parentalConsentVerified?: boolean;
  parentalAuthorizationStatus?:
    | 'NOT_REQUIRED'
    | 'AWAITING_ADULT_PRESENCE'
    | 'PAUSED_AWAITING_ADULT'
    | 'ADULT_FORM'
    | 'PENDING_VERIFICATION'
    | 'VERIFIED';
  freePlanAccessGranted?: boolean;
  educationalFeaturesGranted?: boolean;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

const LOCAL_STORAGE_KEY = 'voyager_user_account';

const FORBIDDEN_PROFILE_KEYS = new Set([
  'password',
  'pass',
  'isAdmin',
  'adminId',
  'cardNumber',
  'cardCvc',
  'cvc',
  'cvv',
  'securityCode',
]);

/**
 * Strips sensitive/privileged fields that must never be persisted client-side
 * to localStorage or written from client profile payloads.
 */
export function sanitizeProfileForPersistence<T extends Record<string, any>>(data: T): T {
  const sanitized: Record<string, any> = {};
  Object.keys(data || {}).forEach((key) => {
    if (FORBIDDEN_PROFILE_KEYS.has(key)) return;
    if (data[key] !== undefined) {
      sanitized[key] = data[key];
    }
  });
  return sanitized as T;
}

/**
 * One-time localStorage hygiene pass: strips legacy plaintext passwords and
 * untrusted client admin flags without deleting legitimate student/profile records.
 */
export function sanitizeLegacySensitiveLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('voyager_admin_logged_in');
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        let mutated = false;
        for (const forbiddenKey of FORBIDDEN_PROFILE_KEYS) {
          if (forbiddenKey in parsed) {
            delete parsed[forbiddenKey];
            mutated = true;
          }
        }
        if (mutated) {
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(parsed));
        }
      }
    }
  } catch {
    // ignore storage access errors
  }
}

if (typeof window !== 'undefined') {
  sanitizeLegacySensitiveLocalStorage();
}

/**
 * Gets cached profile from localStorage strictly validated against the active UID.
 * Fails closed:
 * - When an authenticated UID is active (or explicitly expected), rejects any cached
 *   profile that lacks a matching `uid` (prevents Account A cache leaking to Account B).
 * - When unauthenticated (guest), rejects any cached profile belonging to a real `uid`.
 */
export function getLocalProfileCache(expectedUid?: string | null): UserProfileData | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!saved) return null;
    const parsed = sanitizeProfileForPersistence(JSON.parse(saved)) as UserProfileData;
    const targetUid = expectedUid !== undefined ? expectedUid : (auth.currentUser?.uid || null);
    const cachedUid = typeof parsed.uid === 'string' && parsed.uid.trim().length > 0 ? parsed.uid.trim() : null;

    if (targetUid) {
      if (!cachedUid || cachedUid !== targetUid) {
        return null;
      }
      return parsed;
    }

    // Guest / unauthenticated session must never read a previously authenticated user's profile
    if (cachedUid) {
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

/**
 * Saves profile to localStorage cache and triggers sync event
 */
export function setLocalProfileCache(profile: UserProfileData): void {
  if (typeof window === 'undefined') return;
  try {
    const safeProfile = sanitizeProfileForPersistence(profile);
    const prevRaw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (prevRaw) {
      try {
        const parsedPrev = JSON.parse(prevRaw);
        // Compare keys excluding updatedAt timestamp to avoid infinite ping-pong loops
        const { updatedAt: _prevUp, ...restPrev } = parsedPrev;
        const { updatedAt: _nextUp, ...restNext } = safeProfile as any;
        if (JSON.stringify(restPrev) === JSON.stringify(restNext)) {
          return;
        }
      } catch (e) {}
    }
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(safeProfile));
    window.dispatchEvent(new Event('voyager_profile_updated'));
  } catch (e) {}
}

/**
 * Fetches user profile document directly from Firestore: users/{uid}
 */
export async function getFirestoreProfile(uid: string): Promise<UserProfileData | null> {
  if (!uid) return null;
  if (isQuotaExceeded) return getLocalProfileCache(uid);
  try {
    const docRef = doc(db, 'users', uid);
    const docSnap = await withTimeout(getDoc(docRef), 3000);
    if (docSnap.exists()) {
      return { ...(docSnap.data() as UserProfileData), uid };
    }
    return null;
  } catch (err: any) {
    handleFirestoreWriteError(err, 'fetch profile');
    const isOffline = err?.message?.includes('offline') || err?.code === 'unavailable' || err?.message?.includes('timed out');
    if (isOffline) {
      console.warn('Firestore is offline/slow, returning UID-matched local profile cache for uid:', uid);
    } else if (!isQuotaExceeded) {
      console.warn('Could not fetch Firestore profile for uid:', uid, err?.message || err);
    }
    return getLocalProfileCache(uid);
  }
}

/**
 * Merges existing Firestore data with new or local data safely.
 * Rule: Never overwrite valid/non-empty Firestore data with blank/incomplete local data.
 */
export function mergeProfiles(
  existing: UserProfileData,
  incoming: Partial<UserProfileData>
): UserProfileData {
  const merged: UserProfileData = { ...existing };

  Object.keys(incoming).forEach(key => {
    const val = incoming[key];
    if (val !== undefined && val !== null && val !== '') {
      merged[key] = val;
    } else if (merged[key] === undefined || merged[key] === null || merged[key] === '') {
      if (val !== undefined && val !== null) {
        merged[key] = val;
      }
    }
  });

  return merged;
}

/**
 * Saves user profile to Firestore users/{uid} and updates localStorage cache.
 * Uses merge: true so existing subcollections or fields are preserved.
 */
export async function saveUserProfile(
  uid: string,
  dataToSave: Partial<UserProfileData>
): Promise<UserProfileData> {
  const now = new Date().toISOString();

  // Strip undefined and sensitive/privileged keys (never persist passwords or forged admin flags)
  const cleanedData: Record<string, any> = sanitizeProfileForPersistence(dataToSave as Record<string, any>);
  // Never allow client profile saves to write elevated roles directly to Firestore
  const requestedRole = String(cleanedData.role || '').toUpperCase();
  if (requestedRole === 'ADMIN' || requestedRole === 'SUPER_ADMIN' || requestedRole === 'TEACHER') {
    delete cleanedData.role;
  }

  const currentUid = uid || auth.currentUser?.uid || '';
  const payload: Partial<UserProfileData> = {
    ...cleanedData,
    ...(currentUid ? { uid: currentUid } : {}),
    updatedAt: now
  };

  if (!payload.createdAt) {
    payload.createdAt = now;
  }

  const localCache = currentUid ? (getLocalProfileCache(currentUid) || {}) : (getLocalProfileCache(null) || {});
  const mergedWithCache = sanitizeProfileForPersistence(mergeProfiles(localCache, payload));

  // Save to Firestore if uid is available or current authenticated user exists
  if (currentUid && !isQuotaExceeded) {
    try {
      const docRef = doc(db, 'users', currentUid);
      await setDoc(docRef, payload, { merge: true });
    } catch (err: any) {
      handleFirestoreWriteError(err, 'user profile');
    }
  }

  setLocalProfileCache(mergedWithCache);
  return mergedWithCache;
}

/**
 * Specifically saves onboarding answers to Firestore users/{uid}
 */
export async function saveOnboardingToFirestore(
  onboardingData: Partial<UserProfileData>
): Promise<UserProfileData> {
  const currentUser = auth.currentUser;
  const localCache = getLocalProfileCache() || {};
  const merged = mergeProfiles(localCache, onboardingData);
  merged.onboardingCompleted = true;

  if (currentUser?.uid) {
    return await saveUserProfile(currentUser.uid, {
      ...merged,
      onboardingCompleted: true
    });
  } else {
    // Save to local cache until authenticated
    setLocalProfileCache(merged);
    return merged;
  }
}

/**
 * Synchronizes user profile upon login or auth state change:
 * 1. Checks Firestore users/{uid}
 * 2. If present in Firestore:
 *    - Preserves photoURL from Google user if available.
 *    - Merges local non-empty fields into Firestore only if Firestore field is missing/empty.
 *    - Updates local cache from Firestore.
 * 3. If NOT present in Firestore:
 *    - Migrates local cached profile (voyager_user_account) to users/{uid} in Firestore.
 *    - If no local cached profile, initializes default user document in users/{uid}.
 */
export async function syncOrMigrateUserOnAuth(firebaseUser: User): Promise<UserProfileData> {
  const uid = firebaseUser.uid;
  const now = new Date().toISOString();

  // Fail-closed cross-user boundary check: if localStorage holds a profile from a DIFFERENT UID,
  // purge all user-scoped client storage immediately before reading or writing anything.
  if (typeof window !== 'undefined') {
    try {
      const rawStored = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (rawStored) {
        const parsedRaw = JSON.parse(rawStored);
        if (parsedRaw && typeof parsedRaw.uid === 'string' && parsedRaw.uid && parsedRaw.uid !== uid) {
          clearAllUserScopedClientStorage();
        }
      }
    } catch {
      // ignore malformed cache
    }
  }

  // Only ever consult a local cache strictly bound to THIS exact UID.
  const localCache = getLocalProfileCache(uid) || {};
  const authNameParts = extractVerifiedNameParts(firebaseUser.displayName);

  // Try fetching authoritative Firestore profile for this UID
  let firestoreProfile = await getFirestoreProfile(uid);

  if (firestoreProfile) {
    // Firestore document EXISTS for this UID
    let needsUpdate = false;
    const updatePayload: Partial<UserProfileData> = {};

    // Preserve photoURL from Firebase Auth if available
    if (firebaseUser?.photoURL && firestoreProfile?.photoURL !== firebaseUser.photoURL) {
      updatePayload.photoURL = firebaseUser.photoURL;
      if (!firestoreProfile?.avatarUrl || firestoreProfile?.avatarType === 'user') {
        updatePayload.avatarUrl = firebaseUser.photoURL;
        updatePayload.avatarType = 'custom';
      }
      needsUpdate = true;
    }

    if (firestoreProfile?.uid !== uid) {
      updatePayload.uid = uid;
      needsUpdate = true;
    }

    if (firebaseUser?.email && (!firestoreProfile?.email || firestoreProfile?.email === 'learner@usavoyager.com')) {
      updatePayload.email = firebaseUser.email;
      needsUpdate = true;
    }

    // Merge non-empty non-privileged fields ONLY from a UID-matched localCache when Firestore is missing them
    if (localCache.uid === uid) {
      const checkFields: (keyof UserProfileData)[] = [
        'name', 'firstName', 'lastName', 'age', 'country', 'usState', 'state', 'category', 'education',
        'goal', 'levelEstimate', 'timePerWeek', 'interests', 'avatarType', 'avatarUrl', 'onboardingCompleted', 'onboardingResponses'
      ];

      checkFields.forEach(field => {
        const localVal = localCache?.[field];
        const firestoreVal = firestoreProfile?.[field];
        if (
          (firestoreVal === undefined || firestoreVal === null || firestoreVal === '') &&
          localVal !== undefined && localVal !== null && localVal !== ''
        ) {
          if (field === 'name' || field === 'firstName' || field === 'lastName') {
            const safeVal = sanitizeVerifiedName(String(localVal));
            if (safeVal) {
              updatePayload[field] = safeVal;
              needsUpdate = true;
            }
          } else {
            updatePayload[field] = localVal;
            needsUpdate = true;
          }
        }
      });
    }

    // Backfill missing/placeholder name fields strictly from verified Firestore name or Firebase Auth displayName
    // (NEVER hardcode any individual's name).
    const existingSafeFull = sanitizeVerifiedName(firestoreProfile.name);
    const existingSafeFirst = sanitizeVerifiedName(firestoreProfile.firstName);
    const existingSafeLast = sanitizeVerifiedName(firestoreProfile.lastName);

    if (!existingSafeFull) {
      const candidateFull =
        existingSafeFirst && existingSafeLast
          ? `${existingSafeFirst} ${existingSafeLast}`
          : (existingSafeFirst || authNameParts.fullName);
      if (candidateFull) {
        updatePayload.name = candidateFull;
        needsUpdate = true;
      }
    }

    if (!existingSafeFirst) {
      const derivedParts = extractVerifiedNameParts(existingSafeFull || authNameParts.fullName);
      if (derivedParts.firstName) {
        updatePayload.firstName = derivedParts.firstName;
        if (!existingSafeLast && derivedParts.lastName) {
          updatePayload.lastName = derivedParts.lastName;
        }
        needsUpdate = true;
      }
    }

    if (firestoreProfile?.onboardingCompleted === undefined) {
      updatePayload.onboardingCompleted = true;
      needsUpdate = true;
    }

    if (needsUpdate) {
      updatePayload.updatedAt = now;
      if (!isQuotaExceeded) {
        try {
          const docRef = doc(db, 'users', uid);
          await setDoc(docRef, updatePayload, { merge: true });
        } catch (err: any) {
          handleFirestoreWriteError(err, 'sync profile');
        }
      }
      firestoreProfile = { ...firestoreProfile, ...updatePayload, uid };
    } else {
      firestoreProfile = { ...firestoreProfile, uid };
    }

    setLocalProfileCache(firestoreProfile);
    return firestoreProfile;
  } else {
    // Firestore document DOES NOT EXIST -> Initialize clean new profile strictly from verified Auth fields.
    // Never copy another user's localStorage cache and never hardcode any personal name/age/plan.
    const verifiedFullName = authNameParts.fullName || '';
    const verifiedFirstName = authNameParts.firstName || '';
    const verifiedLastName = authNameParts.lastName || '';
    const photoURL = firebaseUser?.photoURL || '';
    const derivedRole = 'STUDENT';

    const initialProfile: UserProfileData = sanitizeProfileForPersistence({
      uid,
      role: derivedRole,
      name: verifiedFullName,
      firstName: verifiedFirstName,
      lastName: verifiedLastName,
      email: firebaseUser.email || '',
      photoURL,
      provider: firebaseUser.providerData?.[0]?.providerId === 'google.com' ? 'Google' : 'Email',
      completedDays: [],
      plan: 'FREE',
      avatarUrl: photoURL,
      avatarType: photoURL ? 'custom' : 'user',
      onboardingCompleted: false,
      welcomeQuestionnaireCompleted: false,
      createdAt: now,
      updatedAt: now
    });

    if (!isQuotaExceeded) {
      try {
        const docRef = doc(db, 'users', uid);
        await setDoc(docRef, initialProfile, { merge: true });
      } catch (err: any) {
        handleFirestoreWriteError(err, 'create initial profile');
      }
    }
    setLocalProfileCache(initialProfile);
    return initialProfile;
  }
}

/**
 * Saves bookmarked/saved chats to Firestore under users/{uid}/savedChats/data
 */
export async function saveSavedChatsToFirestore(uid: string, chats: any[]): Promise<void> {
  if (!uid) return;
  if (isQuotaExceeded) return;
  try {
    const docRef = doc(db, 'users', uid, 'savedChats', 'data');
    await setDoc(docRef, {
      chats,
      updatedAt: new Date().toISOString()
    }, { merge: true });
  } catch (e) {
    handleFirestoreWriteError(e, 'save saved chats');
  }
}

/**
 * Loads bookmarked/saved chats from Firestore under users/{uid}/savedChats/data
 */
export async function getSavedChatsFromFirestore(uid: string): Promise<any[] | null> {
  if (!uid || isQuotaExceeded) return null;
  try {
    const docRef = doc(db, 'users', uid, 'savedChats', 'data');
    const snap = await withTimeout(getDoc(docRef), 3000);
    if (snap.exists()) {
      const data = snap.data();
      return Array.isArray(data.chats) ? data.chats : [];
    }
  } catch (e) {
    handleFirestoreWriteError(e, 'fetch saved chats');
  }
  return null;
}

export interface NavigationStateData {
  lastTab?: string;
  lastScenarioId?: string;
  citizenshipMode?: string;
  selectedLang?: 'EN' | 'ES';
  updatedAt?: string;
}

let navStateTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Saves last navigation state (tab, scenario, language, mode) to Firestore
 */
export async function saveNavigationStateToFirestore(uid: string, navData: NavigationStateData): Promise<void> {
  if (!uid) return;
  
  if (isQuotaExceeded) return;

  if (navStateTimer) clearTimeout(navStateTimer);
  navStateTimer = setTimeout(async () => {
    try {
      const docRef = doc(db, 'users', uid, 'navigationState', 'data');
      await withTimeout(setDoc(docRef, {
        ...navData,
        updatedAt: new Date().toISOString()
      }, { merge: true }), 3000);
    } catch (e) {
      handleFirestoreWriteError(e, 'navigation state');
    }
  }, 5000);
}

/**
 * Loads navigation state from Firestore
 */
export async function getNavigationStateFromFirestore(uid: string): Promise<NavigationStateData | null> {
  if (!uid || isQuotaExceeded) return null;
  try {
    const docRef = doc(db, 'users', uid, 'navigationState', 'data');
    const snap = await withTimeout(getDoc(docRef), 3000);
    if (snap.exists()) {
      return snap.data() as NavigationStateData;
    }
  } catch (e) {
    handleFirestoreWriteError(e, 'fetch navigation state');
  }
  return null;
}

let chatHistoryTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Saves recent chat history transcript to Firestore (Debounced by 10 seconds)
 */
export async function saveChatHistoryToFirestore(uid: string, messages: any[]): Promise<void> {
  if (!uid || !messages || messages.length === 0) return;
  
  // UID-scoped local storage cache updated immediately (never readable by another UID)
  writeUidScopedStorage('voyager_chat_history', uid, messages.slice(-50));

  if (isQuotaExceeded) return;

  if (chatHistoryTimer) clearTimeout(chatHistoryTimer);
  chatHistoryTimer = setTimeout(async () => {
    try {
      const docRef = doc(db, 'users', uid, 'chatHistory', 'data');
      const recentMessages = messages.slice(-50);
      await withTimeout(setDoc(docRef, {
        messages: recentMessages,
        updatedAt: new Date().toISOString()
      }, { merge: true }), 3000);
    } catch (e) {
      handleFirestoreWriteError(e, 'chat history');
    }
  }, 10000);
}

/**
 * Loads recent chat history transcript from Firestore
 */
export async function getChatHistoryFromFirestore(uid: string): Promise<any[] | null> {
  if (!uid || isQuotaExceeded) return null;
  try {
    const docRef = doc(db, 'users', uid, 'chatHistory', 'data');
    const snap = await withTimeout(getDoc(docRef), 3000);
    if (snap.exists()) {
      const data = snap.data();
      return data.messages || [];
    }
  } catch (e) {
    handleFirestoreWriteError(e, 'fetch chat history');
  }
  return null;
}

/**
 * Clears all user-scoped local caches across account boundaries and triggers sync event
 */
export function clearLocalProfileCache(): void {
  if (typeof window === 'undefined') return;
  try {
    clearAllUserScopedClientStorage();
    window.dispatchEvent(new Event('voyager_profile_updated'));
  } catch (e) {}
}

/**
 * Flushes all pending dirty user domain state to Firestore in a single consolidated batch operation.
 */
export async function flushAllPendingUserData(): Promise<void> {
  if (isQuotaExceeded) return;
  try {
    const { learningProfile } = await import('../domain/LearningProfile');
    const { conversationMemory } = await import('../domain/ConversationMemory');
    const { CivicsProgressTracker } = await import('../domain/CivicsProgressTracker');

    await Promise.allSettled([
      learningProfile.flushToFirestore(),
      conversationMemory.flushToFirestore(),
      CivicsProgressTracker.flushToFirestore()
    ]);
  } catch (e) {
    console.warn('Error flushing user data to Firestore:', e);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    flushAllPendingUserData();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushAllPendingUserData();
    }
  });
}
