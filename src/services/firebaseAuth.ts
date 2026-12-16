import { initializeApp } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, updateProfile, User } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { syncOrMigrateUserOnAuth } from './userProfileService';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = (firebaseConfig as any).firestoreDatabaseId 
  ? getFirestore(app, (firebaseConfig as any).firestoreDatabaseId)
  : getFirestore(app);

// Startup Firestore connectivity check (catches misconfiguration / offline client early)
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
if (typeof window !== 'undefined') {
  void testConnection();
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const provider = new GoogleAuthProvider();
provider.setCustomParameters({
  prompt: 'select_account',
  include_granted_scopes: 'true',
});
// Request Google Workspace scopes (Tasks, Docs, Calendar List, Free/Busy & Events)
provider.addScope('https://www.googleapis.com/auth/tasks');
provider.addScope('https://www.googleapis.com/auth/tasks.readonly');
provider.addScope('https://www.googleapis.com/auth/documents');
provider.addScope('https://www.googleapis.com/auth/calendar.freebusy');
provider.addScope('https://www.googleapis.com/auth/calendar.events');
provider.addScope('https://www.googleapis.com/auth/calendar.calendarlist.readonly');

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Cache the access token in memory.
let cachedAccessToken: string | null = null;

export type VoyagerServerRole =
  | 'SUPER_ADMIN'
  | 'INSTITUTIONAL_ADMIN'
  | 'ADMIN'
  | 'TEACHER'
  | 'STUDENT'
  | 'GUEST';

export interface ServerAuthContext {
  authenticated: boolean;
  uid: string;
  email: string;
  emailVerified: boolean;
  role: VoyagerServerRole;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isInstitutionalAdmin: boolean;
  institutionId: string | null;
  isTeacher: boolean;
  fetchedAt: number;
}

let cachedServerAuth: ServerAuthContext | null = null;
const serverAuthListeners = new Set<(ctx: ServerAuthContext | null) => void>();

function notifyServerAuthListeners(ctx: ServerAuthContext | null) {
  cachedServerAuth = ctx;
  serverAuthListeners.forEach((listener) => {
    try {
      listener(ctx);
    } catch {
      // ignore listener errors
    }
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('voyager_server_auth_updated', { detail: ctx }));
  }
}

export const getCachedServerAuthContext = (): ServerAuthContext | null => {
  if (!auth.currentUser) return null;
  if (cachedServerAuth && cachedServerAuth.uid !== auth.currentUser.uid) {
    return null;
  }
  return cachedServerAuth;
};

export const clearServerAuthContext = () => {
  notifyServerAuthListeners(null);
};

export const subscribeServerAuthContext = (
  listener: (ctx: ServerAuthContext | null) => void
): (() => void) => {
  serverAuthListeners.add(listener);
  return () => {
    serverAuthListeners.delete(listener);
  };
};

export const getFirebaseIdToken = async (forceRefresh = false): Promise<string | null> => {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch (err) {
    console.warn('Failed to retrieve Firebase ID token:', err);
    return null;
  }
};

export const getAuthHeaders = async (
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, string>> => {
  const headers: Record<string, string> = { ...extraHeaders };
  const token = await getFirebaseIdToken(false);
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
};

export const fetchServerAuthContext = async (
  userOverride?: User | null,
  forceRefreshToken = false
): Promise<ServerAuthContext | null> => {
  const user = userOverride ?? auth.currentUser;
  if (!user) {
    clearServerAuthContext();
    return null;
  }
  try {
    const idToken = await user.getIdToken(forceRefreshToken);
    if (!idToken) {
      clearServerAuthContext();
      return null;
    }
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) {
      clearServerAuthContext();
      return null;
    }
    const data = await res.json();
    if (!data?.authenticated || data?.uid !== user.uid) {
      clearServerAuthContext();
      return null;
    }
    const ctx: ServerAuthContext = {
      authenticated: true,
      uid: String(data.uid),
      email: String(data.email || user.email || ''),
      emailVerified: Boolean(data.emailVerified),
      role: (data.role || 'STUDENT') as VoyagerServerRole,
      isAdmin: Boolean(data.isAdmin),
      isSuperAdmin: Boolean(data.isSuperAdmin),
      isInstitutionalAdmin: Boolean(data.isInstitutionalAdmin),
      institutionId: typeof data.institutionId === 'string' ? data.institutionId : null,
      isTeacher: Boolean(data.isTeacher),
      fetchedAt: Date.now(),
    };
    notifyServerAuthListeners(ctx);
    return ctx;
  } catch (err) {
    console.warn('Could not fetch server auth context:', err);
    return cachedServerAuth && cachedServerAuth.uid === user.uid ? cachedServerAuth : null;
  }
};

// Keep in-memory server-verified role synchronized with live Firebase Auth state
if (typeof window !== 'undefined') {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      void fetchServerAuthContext(user);
    } else {
      clearServerAuthContext();
    }
  });
}

// Initialize auth state listener. Call this on app load.
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      void fetchServerAuthContext(user);
      try {
        await syncOrMigrateUserOnAuth(user);
      } catch (err) {
        console.warn('Profile sync note on auth state change:', err);
      }
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      clearServerAuthContext();
      if (onAuthFailure) onAuthFailure();
    }
  });
};

// Must be called from a button click or user interaction
export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get access token from Firebase Auth');
    }

    cachedAccessToken = credential.accessToken;
    void fetchServerAuthContext(result.user, true);
    try {
      await syncOrMigrateUserOnAuth(result.user);
    } catch (err) {
      console.error('Error syncing profile on Google sign-in:', err);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('voyager_google_auth_changed', {
          detail: { connected: true, email: result.user?.email || null },
        })
      );
    }
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    console.error('Sign in error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const logout = async () => {
  await auth.signOut();
  cachedAccessToken = null;
  clearServerAuthContext();
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem('voyager_admin_logged_in');
    } catch {}
    window.dispatchEvent(
      new CustomEvent('voyager_google_auth_changed', {
        detail: { connected: false, email: null },
      })
    );
  }
};

export const emailSignUp = async (emailInput: string, passwordInput: string, displayName?: string): Promise<User> => {
  let email = emailInput.trim();
  if (!email.includes('@')) {
    email = email.toLowerCase().replace(/[^a-z0-9]/g, "") + "@usavoyager.com";
  }
  if (!passwordInput || passwordInput.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, passwordInput);
    if (displayName && userCredential.user) {
      try {
        await updateProfile(userCredential.user, { displayName });
      } catch (pErr) {}
    }
    if (userCredential.user && userCredential.user.email && userCredential.user.email.includes('@')) {
      try {
        await sendEmailVerification(userCredential.user);
      } catch (vErr) {
        console.warn('sendEmailVerification note:', vErr);
      }
    }
    void fetchServerAuthContext(userCredential.user, true);
    try {
      await syncOrMigrateUserOnAuth(userCredential.user);
    } catch (sErr) {}
    return userCredential.user;
  } catch (error: any) {
    if (error?.code === 'auth/email-already-in-use') {
      return emailSignIn(emailInput, passwordInput);
    }
    throw error;
  }
};

export const emailSignIn = async (emailInput: string, passwordInput: string): Promise<User> => {
  let email = emailInput.trim();
  if (!email.includes('@')) {
    email = email.toLowerCase().replace(/[^a-z0-9]/g, "") + "@usavoyager.com";
  }
  if (!passwordInput || passwordInput.length < 6) {
    throw new Error('Invalid email or password.');
  }
  const userCredential = await signInWithEmailAndPassword(auth, email, passwordInput);
  void fetchServerAuthContext(userCredential.user, true);
  try {
    await syncOrMigrateUserOnAuth(userCredential.user);
  } catch (sErr) {}
  return userCredential.user;
};
