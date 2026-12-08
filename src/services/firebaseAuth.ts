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

// Initialize auth state listener. Call this on app load.
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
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

export const ADMIN_CREDENTIALS = {
  email: 'theorangesnowman@gmail.com',
  password: 'Lucas26!',
  name: 'Federico Sandoval',
  role: 'ADMIN',
  id: 'ADMIN-VOYAGER-001'
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const verifyAdminCredentials = (emailInput: string, passwordInput: string): boolean => {
  const normEmail = emailInput.trim().toLowerCase();
  return (normEmail === ADMIN_CREDENTIALS.email || normEmail === 'theorangesnowman') && passwordInput === ADMIN_CREDENTIALS.password;
};

export const logout = async () => {
  await auth.signOut();
  cachedAccessToken = null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('voyager_google_auth_changed', {
        detail: { connected: false, email: null },
      })
    );
  }
};

export const emailSignUp = async (emailInput: string, passwordInput: string, displayName?: string): Promise<User | null> => {
  let email = emailInput.trim();
  if (!email.includes('@')) {
    email = email.toLowerCase().replace(/[^a-z0-9]/g, "") + "@usavoyager.com";
  }
  try {
    const safePassword = passwordInput.length >= 6 ? passwordInput : passwordInput.padEnd(6, "0");
    const userCredential = await createUserWithEmailAndPassword(auth, email, safePassword);
    if (displayName && userCredential.user) {
      try {
        await updateProfile(userCredential.user, { displayName });
      } catch (pErr) {}
    }
    if (userCredential.user && userCredential.user.email && userCredential.user.email.includes('@')) {
      try {
        await sendEmailVerification(userCredential.user);
        console.log('Verification email dispatched to:', userCredential.user.email);
      } catch (vErr) {
        console.warn('sendEmailVerification note:', vErr);
      }
    }
    try {
      await syncOrMigrateUserOnAuth(userCredential.user);
    } catch (sErr) {}
    return userCredential.user;
  } catch (error: any) {
    console.warn('Email sign up note:', error?.message || error);
    if (error?.code === 'auth/email-already-in-use') {
      return emailSignIn(emailInput, passwordInput);
    }
    return null;
  }
};

export const emailSignIn = async (emailInput: string, passwordInput: string): Promise<User | null> => {
  let email = emailInput.trim();
  if (!email.includes('@')) {
    email = email.toLowerCase().replace(/[^a-z0-9]/g, "") + "@usavoyager.com";
  }
  try {
    const safePassword = passwordInput.length >= 6 ? passwordInput : passwordInput.padEnd(6, "0");
    const userCredential = await signInWithEmailAndPassword(auth, email, safePassword);
    try {
      await syncOrMigrateUserOnAuth(userCredential.user);
    } catch (sErr) {}
    return userCredential.user;
  } catch (error: any) {
    console.warn('Email sign in note:', error?.message || error);
    return null;
  }
};
