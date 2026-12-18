/**
 * Teacher Referral & Academic Association Service
 *
 * Handles verification of referring teachers during onboarding, privacy-preserving
 * academic associations, academic referral recognition (NEVER financial commission),
 * and non-PII teacher notifications.
 *
 * Privacy & Minor Protection Rules:
 *  - NEVER automatically grant a teacher access to a student's personal information.
 *  - For minors (< 18): require parental/guardian authorization before academic association
 *    (status = 'PENDING_PARENTAL_CONSENT', personalInfoShared = false).
 *  - For adults (18+): establish academic association ONLY after explicit authorization.
 *  - For unregistered teachers: retain referral as 'PENDING_VERIFICATION'.
 *  - Referral credit is strictly ACADEMIC RECOGNITION (financialCommission = false).
 */

import { collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { auth, db } from './firebaseAuth';
import { getTeacherProfiles, INITIAL_TEACHER_PROFILES, TeacherProfileConfig } from './privateLessonsService';
import type { TeacherReferralStatus } from '../domain/WelcomeQuestionnaire';

export interface TeacherLookupResult {
  registered: boolean;
  teacherId: string | null;
  teacherName: string | null;
  source: 'firestore' | 'directory' | 'unregistered';
}

export interface AcademicTeacherReferralRecord {
  id: string;
  studentId: string;
  studentDisplayLabel: string; // First name only — NEVER exposes private email/phone/age automatically
  studentIsMinor: boolean;
  referredByTeacher: boolean;
  referringTeacherName: string;
  referringTeacherId: string | null;
  referringTeacherRegistered: boolean;
  authorizationGranted: boolean;
  parentalConsentRequired: boolean;
  status: TeacherReferralStatus;
  referralType: 'ACADEMIC_RECOGNITION';
  financialCommission: false;
  personalInfoShared: false;
  teacherNotified: boolean;
  createdAt: string;
}

export interface TeacherReferralNotification {
  id: string;
  teacherId: string;
  referralId: string;
  type: 'ACADEMIC_REFERRAL_RECOGNITION';
  messageEs: string;
  messageEn: string;
  status: TeacherReferralStatus;
  personalInfoShared: false;
  read: boolean;
  createdAt: string;
}

const REFERRALS_STORAGE_KEY = 'voyager_academic_teacher_referrals_v1';
const TEACHER_NOTIFICATIONS_STORAGE_KEY = 'voyager_teacher_referral_notifications_v1';

function normalizeSearchToken(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function doesTeacherMatchQuery(teacher: Pick<TeacherProfileConfig, 'id' | 'name'>, query: string): boolean {
  const normQuery = normalizeSearchToken(query);
  if (!normQuery || normQuery.length < 2) return false;
  const normId = normalizeSearchToken(teacher.id);
  const normName = normalizeSearchToken(teacher.name);
  if (!normName) return false;
  if (normQuery === normId || normQuery === normName) return true;
  if (normName.includes(normQuery) && normQuery.length >= 4) return true;
  const queryParts = normQuery.split(' ').filter((p) => p.length >= 3);
  if (queryParts.length >= 2 && queryParts.every((p) => normName.includes(p))) {
    return true;
  }
  return false;
}

/**
 * Pure matching helper used for both live verification and automated tests.
 */
export function matchRegisteredTeacherInDirectory(
  queryNameOrId: string,
  directory: ReadonlyArray<Pick<TeacherProfileConfig, 'id' | 'name'>>
): TeacherLookupResult {
  const trimmed = (queryNameOrId || '').trim();
  if (!trimmed) {
    return { registered: false, teacherId: null, teacherName: null, source: 'unregistered' };
  }
  const found = directory.find((t) => doesTeacherMatchQuery(t, trimmed));
  if (found) {
    return {
      registered: true,
      teacherId: found.id,
      teacherName: found.name,
      source: 'directory',
    };
  }
  return { registered: false, teacherId: null, teacherName: null, source: 'unregistered' };
}

/**
 * Checks whether a referring teacher is registered in Voyager (queries Firestore
 * `teacherProfiles` when signed in, falling back to local configured teacher profiles).
 * Never fabricates registration for unknown teachers.
 */
export async function lookupRegisteredTeacher(queryNameOrId: string): Promise<TeacherLookupResult> {
  const trimmed = (queryNameOrId || '').trim();
  if (!trimmed) {
    return { registered: false, teacherId: null, teacherName: null, source: 'unregistered' };
  }

  // 1. Query Firestore teacherProfiles when signed in
  if (auth?.currentUser) {
    try {
      const snap = await getDocs(collection(db, 'teacherProfiles'));
      const firestoreTeachers: Array<Pick<TeacherProfileConfig, 'id' | 'name'>> = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as Record<string, any>;
        if (typeof data?.name === 'string' && data.name.trim()) {
          firestoreTeachers.push({ id: docSnap.id, name: data.name.trim() });
        }
      });
      const firestoreMatch = matchRegisteredTeacherInDirectory(trimmed, firestoreTeachers);
      if (firestoreMatch.registered) {
        return { ...firestoreMatch, source: 'firestore' };
      }
    } catch {
      // Fall back gracefully to local teacher directory if offline
    }
  }

  // 2. Check configured Voyager teacher profiles directory
  const localProfiles =
    typeof window !== 'undefined' ? getTeacherProfiles() : INITIAL_TEACHER_PROFILES;
  return matchRegisteredTeacherInDirectory(trimmed, localProfiles);
}

/**
 * Detects whether the student arrived via a teacher invitation URL parameter
 * (e.g., ?ref=teacher-alejandra-francois or ?teacher=Alejandra%20Fran%C3%A7ois).
 */
export function extractTeacherInviteFromLocation(): {
  invitedByTeacherName: string | null;
  invitedByTeacherId: string | null;
} {
  if (typeof window === 'undefined') {
    return { invitedByTeacherName: null, invitedByTeacherId: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const refParam = (params.get('ref') || params.get('teacherRef') || params.get('teacher') || '').trim();
    if (!refParam) {
      return { invitedByTeacherName: null, invitedByTeacherId: null };
    }
    const localMatch = matchRegisteredTeacherInDirectory(refParam, getTeacherProfiles());
    if (localMatch.registered) {
      return {
        invitedByTeacherName: localMatch.teacherName,
        invitedByTeacherId: localMatch.teacherId,
      };
    }
    return {
      invitedByTeacherName: refParam,
      invitedByTeacherId: null,
    };
  } catch {
    return { invitedByTeacherName: null, invitedByTeacherId: null };
  }
}

/**
 * Pure builder for the academic teacher referral record & optional teacher notification.
 */
export function buildAcademicTeacherReferralOutcome(params: {
  studentId: string;
  studentFirstName: string;
  studentAge: number | null;
  referredByTeacher: boolean;
  referringTeacherName: string;
  lookupResult: TeacherLookupResult;
  authorizationGranted: boolean;
}): {
  record: AcademicTeacherReferralRecord | null;
  notification: TeacherReferralNotification | null;
} {
  if (!params.referredByTeacher || !params.referringTeacherName.trim()) {
    return { record: null, notification: null };
  }

  const nowIso = new Date().toISOString();
  const isMinor =
    typeof params.studentAge === 'number' &&
    Number.isFinite(params.studentAge) &&
    params.studentAge > 0 &&
    params.studentAge < 18;

  let status: TeacherReferralStatus;
  if (!params.lookupResult.registered) {
    status = 'PENDING_VERIFICATION';
  } else if (isMinor) {
    // Minors require verified parental/guardian authorization before academic association
    status = 'PENDING_PARENTAL_CONSENT';
  } else if (params.authorizationGranted) {
    status = 'ASSOCIATED';
  } else {
    status = 'PENDING_AUTHORIZATION';
  }

  const cleanFirstName = (params.studentFirstName || '').trim().split(/\s+/)[0] || 'Nuevo estudiante';
  const id = `ref_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const teacherNotified =
    params.lookupResult.registered &&
    Boolean(params.lookupResult.teacherId) &&
    status === 'ASSOCIATED';

  const record: AcademicTeacherReferralRecord = {
    id,
    studentId: params.studentId,
    studentDisplayLabel: cleanFirstName,
    studentIsMinor: isMinor,
    referredByTeacher: true,
    referringTeacherName: params.lookupResult.teacherName || params.referringTeacherName.trim(),
    referringTeacherId: params.lookupResult.teacherId,
    referringTeacherRegistered: params.lookupResult.registered,
    authorizationGranted: Boolean(params.authorizationGranted) && !isMinor,
    parentalConsentRequired: isMinor,
    status,
    referralType: 'ACADEMIC_RECOGNITION',
    financialCommission: false,
    personalInfoShared: false,
    teacherNotified,
    createdAt: nowIso,
  };

  const notification: TeacherReferralNotification | null = teacherNotified
    ? {
        id: `tnotif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        teacherId: params.lookupResult.teacherId!,
        referralId: id,
        type: 'ACADEMIC_REFERRAL_RECOGNITION',
        messageEs: `${cleanFirstName} indicó que le recomendaste USA Voyager y autorizó su asociación académica (reconocimiento académico; sin compartir datos personales).`,
        messageEn: `${cleanFirstName} indicated you recommended USA Voyager and authorized academic association (academic recognition; no personal information shared automatically).`,
        status,
        personalInfoShared: false,
        read: false,
        createdAt: nowIso,
      }
    : null;

  return { record, notification };
}

/**
 * Persists a student's academic teacher referral record (and teacher notification when authorized)
 * safely without exposing personal information or modifying privileged role fields.
 */
export async function saveOnboardingTeacherReferral(params: {
  studentUid: string | null;
  studentId: string;
  studentFirstName: string;
  studentAge: number | null;
  referredByTeacher: boolean;
  referringTeacherName: string;
  lookupResult: TeacherLookupResult;
  authorizationGranted: boolean;
  isDemoMode?: boolean;
}): Promise<{
  record: AcademicTeacherReferralRecord | null;
  notification: TeacherReferralNotification | null;
}> {
  const outcome = buildAcademicTeacherReferralOutcome({
    studentId: params.studentId,
    studentFirstName: params.studentFirstName,
    studentAge: params.studentAge,
    referredByTeacher: params.referredByTeacher,
    referringTeacherName: params.referringTeacherName,
    lookupResult: params.lookupResult,
    authorizationGranted: params.authorizationGranted,
  });

  if (!outcome.record || params.isDemoMode) {
    return outcome;
  }

  if (typeof window !== 'undefined') {
    try {
      const existingRaw = localStorage.getItem(REFERRALS_STORAGE_KEY);
      const existing: AcademicTeacherReferralRecord[] = existingRaw ? JSON.parse(existingRaw) : [];
      localStorage.setItem(REFERRALS_STORAGE_KEY, JSON.stringify([outcome.record, ...existing].slice(0, 50)));
    } catch {
      // ignore storage errors
    }

    if (outcome.notification) {
      try {
        const notifRaw = localStorage.getItem(TEACHER_NOTIFICATIONS_STORAGE_KEY);
        const existingNotifs: TeacherReferralNotification[] = notifRaw ? JSON.parse(notifRaw) : [];
        localStorage.setItem(
          TEACHER_NOTIFICATIONS_STORAGE_KEY,
          JSON.stringify([outcome.notification, ...existingNotifs].slice(0, 50))
        );
      } catch {
        // ignore storage errors
      }
    }
  }

  // Persist inside the student's own private subcollection (strictly owner-scoped under existing Firestore rules)
  if (params.studentUid && auth?.currentUser && auth.currentUser.uid === params.studentUid) {
    try {
      await setDoc(
        doc(db, 'users', params.studentUid, 'referrals', outcome.record.id),
        outcome.record
      );
    } catch {
      // Keep local record gracefully if offline
    }
  }

  return outcome;
}
