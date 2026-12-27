import { db, auth, getCachedServerAuthContext } from './firebaseAuth';
import { collection, query, where, getDocs, addDoc, doc, updateDoc, deleteDoc, serverTimestamp, getDoc } from 'firebase/firestore';
import { isFirestoreQuotaExceeded, handleFirestoreWriteError } from './userProfileService';
import type {
  ActivityOriginCategory,
  StudentTeacherAssignment,
  TeacherProfessionalProfile,
} from '../constitution/phase3Authority';
import {
  validateTeacherSupplementaryMaterial,
  type TeacherSupplementaryMaterial,
} from '../constitution/phase4EducationalIntelligence';

export type {
  ActivityOriginCategory,
  StudentTeacherAssignment,
  TeacherProfessionalProfile,
  TeacherSupplementaryMaterial,
};
export { validateTeacherSupplementaryMaterial };

export interface StudentSummary {
  id: string;
  name: string;
  email: string;
  cefrLevel?: string;
  levelEstimate?: string;
  goal?: string;
  timePerWeek?: string;
  education?: string;
  category?: string;
  interests?: string;
  /** Phase 3.2 & 3.6: Institution identifier when student belongs to a partner institution; null if independent. */
  institutionId?: string | null;
  /** Phase 3.2: Supports simultaneous multiple teachers per student by specialization. */
  assignedTeacherIds?: string[];
  /** Phase 3.2: Optional specialization map keyed by teacherId. */
  teacherSpecializations?: Record<string, string>;
  scores?: {
    pronunciation?: number;
    grammar?: number;
    naturalness?: number;
    confidence?: number;
    fluency?: number;
    vocabulary?: number;
  };
  [key: string]: any;
}

export interface HomeworkItem {
  id: string;
  studentId: string;
  title: string;
  description?: string;
  /** Phase 3.4: Distinguishes teacher_assigned, voyager_recommended, and student_elective activities. */
  activityCategory?: ActivityOriginCategory;
  /** Phase 3.4: Immutable educational objective preserved when personalizing by student interest. */
  educationalObjective?: string;
  /** Phase 4 Visual Resource Policy: Optional supplementary materials uploaded by an authorized human teacher. */
  supplementaryMaterials?: TeacherSupplementaryMaterial[];
  status?: 'PENDING' | 'SUBMITTED' | 'GRADED' | string;
  dueDate?: string;
  assignedBy?: string;
  createdAt?: string;
  grade?: string;
  feedback?: string;
  [key: string]: any;
}

export interface TeacherFeedbackItem {
  id: string;
  studentId: string;
  text: string;
  teacherName?: string;
  createdAt?: string;
  category?: string;
  [key: string]: any;
}

const DEFAULT_DEMO_STUDENTS: StudentSummary[] = [
  {
    id: 'STU-001',
    name: 'Federico Sandoval',
    email: 'theorangesnowman@gmail.com',
    cefrLevel: 'B2',
    levelEstimate: 'Intermediate',
    goal: 'Travel & Academic Success',
    timePerWeek: '5 hr/wk',
    education: 'University',
    category: 'Administrator',
    interests: 'Travel, technology, music',
    scores: {
      pronunciation: 82,
      grammar: 88,
      naturalness: 74,
      confidence: 68
    }
  },
  {
    id: 'STU-002',
    name: 'María García',
    email: 'mgarcia@example.com',
    cefrLevel: 'B1',
    levelEstimate: 'Intermediate',
    goal: 'Business Conversation',
    timePerWeek: '3 hr/wk',
    education: 'University',
    category: 'Student',
    interests: 'Finance, business',
    scores: {
      pronunciation: 85,
      grammar: 90,
      naturalness: 80,
      confidence: 88
    }
  },
  {
    id: 'STU-003',
    name: 'Carlos Rodríguez',
    email: 'crodriguez@example.com',
    cefrLevel: 'A2',
    levelEstimate: 'Beginner',
    goal: 'US Citizenship Interview',
    timePerWeek: '4 hr/wk',
    education: 'High School',
    category: 'Student',
    interests: 'Civics, history',
    scores: {
      pronunciation: 75,
      grammar: 70,
      naturalness: 72,
      confidence: 80
    }
  }
];

export async function fetchAssignedStudents(teacherUid?: string, _teacherEmail?: string): Promise<StudentSummary[]> {
  const currentUser = auth.currentUser;
  const serverAuth = getCachedServerAuthContext();

  // Fail closed: deny guests, anonymous, student-only, or unverified sessions
  if (
    !currentUser ||
    currentUser.isAnonymous ||
    !serverAuth?.authenticated ||
    serverAuth.uid !== currentUser.uid
  ) {
    return [];
  }

  const isAuthorizedTeacherContext = Boolean(
    serverAuth.isTeacher ||
      serverAuth.role === 'TEACHER' ||
      serverAuth.isSuperAdmin ||
      serverAuth.role === 'SUPER_ADMIN'
  );
  if (!isAuthorizedTeacherContext) {
    return [];
  }

  const effectiveTeacherUid = (teacherUid || currentUser.uid || '').trim();
  if (!effectiveTeacherUid) {
    return [];
  }

  // Non-Super-Admin teachers may only query their own assigned students
  if (!serverAuth.isSuperAdmin && effectiveTeacherUid !== currentUser.uid) {
    return [];
  }

  try {
    if (db && !isFirestoreQuotaExceeded()) {
      const usersRef = collection(db, 'users');
      // Strictly scoped query: never execute a broad unfiltered /users collection scan
      const scopedQuery = query(
        usersRef,
        where('assignedTeacherIds', 'array-contains', effectiveTeacherUid)
      );
      const snapshot = await getDocs(scopedQuery);
      if (!snapshot.empty) {
        const firestoreStudents: StudentSummary[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          // Enforce institutional isolation when caller belongs to an institution
          if (
            serverAuth.institutionId &&
            !serverAuth.isSuperAdmin &&
            data.institutionId &&
            data.institutionId !== serverAuth.institutionId
          ) {
            return;
          }
          if (data.email || data.name || data.firstName) {
            firestoreStudents.push({
              id: docSnap.id,
              name:
                data.name ||
                `${data.firstName || ''} ${data.lastName || ''}`.trim() ||
                'Estudiante',
              email: data.email || '',
              cefrLevel: data.cefrLevel || data.levelEstimate || undefined,
              levelEstimate: data.levelEstimate || undefined,
              goal: data.goal || '',
              timePerWeek: data.timePerWeek || '',
              education: data.education || '',
              category: data.category || 'Student',
              interests: data.interests || '',
              institutionId: typeof data.institutionId === 'string' ? data.institutionId : null,
              assignedTeacherIds: Array.isArray(data.assignedTeacherIds)
                ? data.assignedTeacherIds
                : [effectiveTeacherUid],
              scores: data.scores && typeof data.scores === 'object' ? data.scores : undefined,
            });
          }
        });
        return firestoreStudents;
      }
    }
  } catch (err) {
    handleFirestoreWriteError(err, 'fetch assigned students');
    console.warn('Scoped assigned students fetch unavailable:', err);
  }

  // Honest empty roster — never fabricate demo students in production UI
  return [];
}

export async function fetchStudentHomework(studentId: string): Promise<HomeworkItem[]> {
  try {
    if (db && auth.currentUser && !isFirestoreQuotaExceeded()) {
      const hwRef = collection(db, 'homework');
      const q = query(hwRef, where('studentId', '==', studentId));
      const snapshot = await getDocs(q);
      if (!snapshot.empty) {
        const items: HomeworkItem[] = [];
        snapshot.forEach(docSnap => {
          items.push({ id: docSnap.id, ...docSnap.data() } as HomeworkItem);
        });
        const { items: consolidated } = consolidateUnifiedAssignments(
          items.map(a => ({
            id: a.id,
            studentId: a.studentId || studentId,
            teacherName: (a as any).teacherName || a.assignedBy || 'Voyager Tutor',
            lessonId: (a as any).lessonId || '',
            title: a.title,
            instructions: (a as any).instructions || a.description || '',
            objective: (a as any).objective || a.description || '',
            category: (a as any).category || 'General',
            level: (a as any).level || 'B1',
            estimatedMinutes: Number((a as any).estimatedMinutes) || 15,
            assignedDate: (a as any).assignedDate || a.createdAt || '',
            dueDate: a.dueDate || '',
            status: (a.status as any) || 'PENDING',
            progressPercentage: typeof (a as any).progressPercentage === 'number'
              ? (a as any).progressPercentage
              : (a.status === 'COMPLETED' ? 100 : 0),
            grade: a.grade,
            feedback: a.feedback,
            origin: (a as any).origin,
          }))
        );
        return consolidated.map(a => ({
          id: a.id,
          studentId: a.studentId,
          title: a.title,
          description: a.instructions || a.objective,
          objective: a.objective,
          level: a.level,
          status: a.status,
          dueDate: a.dueDate,
          assignedBy: a.teacherName,
          teacherName: a.teacherName,
          progressPercentage: a.progressPercentage,
          grade: a.grade,
          feedback: a.feedback,
          createdAt: a.assignedDate || new Date().toLocaleDateString()
        }));
      }
    }
  } catch (err) {
    handleFirestoreWriteError(err, 'fetch student homework');
    console.warn('Firestore homework fetch fallback:', err);
  }

  // Load from local unified demo assignment state so student and teacher view stay synchronized
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('voyager_demo_assignments_state');
      const rawList: UnifiedAssignment[] = cached ? JSON.parse(cached) : DEMO_ASSIGNMENTS;
      const { items: list, changed } = consolidateUnifiedAssignments(rawList);
      if (changed && cached) {
        localStorage.setItem('voyager_demo_assignments_state', JSON.stringify(list));
      }
      const filtered = list.filter(a => !studentId || a.studentId === studentId || studentId === 'STU-001');
      if (filtered.length > 0) {
        return filtered.map(a => ({
          id: a.id,
          studentId: a.studentId || studentId,
          title: a.title,
          description: a.instructions || a.objective,
          objective: a.objective,
          level: a.level,
          status: a.status,
          dueDate: a.dueDate,
          assignedBy: a.teacherName,
          teacherName: a.teacherName,
          progressPercentage: a.progressPercentage || (a.status === 'COMPLETED' ? 100 : a.status === 'IN_PROGRESS' ? 50 : 0),
          grade: a.grade,
          feedback: a.feedback,
          createdAt: a.assignedDate || a.createdAt || new Date().toLocaleDateString()
        }));
      }
    } catch (e) {}
  }

  return [
    {
      id: 'HW-101',
      studentId,
      title: 'STAR Method Interview',
      description: 'Practice answering 3 situational interview questions using the STAR framework.',
      objective: 'Structure professional responses clearly in English using STAR framework.',
      level: 'B2',
      status: 'PENDING',
      progressPercentage: 0,
      dueDate: '31/10/2026',
      createdAt: new Date().toLocaleDateString()
    }
  ];
}

export async function fetchStudentFeedback(studentId: string): Promise<TeacherFeedbackItem[]> {
  try {
    if (db && auth.currentUser && !isFirestoreQuotaExceeded()) {
      const fbRef = collection(db, 'feedback');
      const q = query(fbRef, where('studentId', '==', studentId));
      const snapshot = await getDocs(q);
      if (!snapshot.empty) {
        const items: TeacherFeedbackItem[] = [];
        snapshot.forEach(docSnap => {
          items.push({ id: docSnap.id, ...docSnap.data() } as TeacherFeedbackItem);
        });
        return items;
      }
    }
  } catch (err) {
    handleFirestoreWriteError(err, 'fetch student feedback');
    console.warn('Firestore feedback fetch fallback:', err);
  }
  return [
    {
      id: 'FB-201',
      studentId,
      text: 'Excellent pronunciation and natural phrasing on civic history vocabulary. Keep building fluency!',
      teacherName: 'Voyager Tutor',
      createdAt: new Date().toLocaleDateString(),
      category: 'Fluency & Pronunciation'
    }
  ];
}

export async function assignHomeworkToStudent(item: Omit<HomeworkItem, 'id'>): Promise<HomeworkItem> {
  const newItem: HomeworkItem = {
    studentId: item.studentId || 'STU-001',
    title: item.title || 'Practice Task',
    description: item.description || '',
    objective: (item as any).objective || item.description || '',
    level: (item as any).level || 'B2',
    dueDate: item.dueDate || '',
    teacherName: item.teacherName || 'Voyager Tutor',
    ...item,
    id: `HW-${Date.now()}`,
    createdAt: new Date().toLocaleDateString(),
    status: item.status || 'PENDING',
    progressPercentage: item.progressPercentage || 0
  };

  // 1. Save to Firestore if available
  try {
    if (db && !isFirestoreQuotaExceeded()) {
      const ref = await addDoc(collection(db, 'homework'), {
        ...newItem,
        createdAt: serverTimestamp()
      });
      newItem.id = ref.id;
    }
  } catch (err) {
    handleFirestoreWriteError(err, 'assign homework');
  }

  // 2. Also save to local unified assignments state so student immediately sees it in ASIGNADOS
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('voyager_demo_assignments_state');
      const currentList: UnifiedAssignment[] = cached ? JSON.parse(cached) : [...DEMO_ASSIGNMENTS];
      const newUnified: UnifiedAssignment = {
        id: newItem.id,
        studentId: newItem.studentId,
        teacherName: newItem.teacherName || 'Voyager Tutor',
        lessonId: (item as any).lessonId || `lesson-${Date.now()}`,
        title: newItem.title,
        instructions: newItem.description || (item as any).instructions || '',
        objective: (item as any).objective || newItem.description || '',
        category: (item as any).category || 'Teacher Assignment',
        level: (item as any).level || 'B2',
        estimatedMinutes: Number((item as any).estimatedMinutes) || 20,
        assignedDate: new Date().toLocaleDateString(),
        dueDate: newItem.dueDate || 'Próxima Sesión',
        status: 'PENDING',
        progressPercentage: 0,
        isDemo: true,
        origin: (item as any).origin || 'teacher'
      };
      if (isDeletedLegacyDuplicateAssignment(newUnified)) {
        return newItem;
      }
      const newCanonicalKey = getCanonicalAssignmentKey(newUnified);
      const alreadyExists = currentList.some(
        a =>
          (a.lessonId && a.lessonId === newUnified.lessonId) ||
          getCanonicalAssignmentKey(a) === newCanonicalKey
      );
      const { items: nextList } = consolidateUnifiedAssignments(
        alreadyExists ? currentList : [newUnified, ...currentList]
      );
      localStorage.setItem('voyager_demo_assignments_state', JSON.stringify(nextList));
      window.dispatchEvent(new Event('voyager_assignments_updated'));
    } catch (e) {}
  }

  return newItem;
}

export async function addTeacherFeedback(item: Omit<TeacherFeedbackItem, 'id'>): Promise<TeacherFeedbackItem> {
  const newItem: TeacherFeedbackItem = {
    studentId: item.studentId || '',
    text: item.text || '',
    teacherName: item.teacherName || 'Voyager Tutor',
    category: item.category || 'General Feedback',
    ...item,
    id: `FB-${Date.now()}`,
    createdAt: new Date().toLocaleDateString()
  };
  try {
    if (db && !isFirestoreQuotaExceeded()) {
      const ref = await addDoc(collection(db, 'feedback'), {
        ...newItem,
        createdAt: serverTimestamp()
      });
      newItem.id = ref.id;
    }
  } catch (err) {
    handleFirestoreWriteError(err, 'add feedback');
  }
  return newItem;
}

export async function linkStudentToTeacher(studentEmail: string, teacherUid: string): Promise<boolean> {
  try {
    if (db && !isFirestoreQuotaExceeded()) {
      const usersRef = collection(db, 'users');
      const q = query(usersRef, where('email', '==', studentEmail.toLowerCase().trim()));
      const snapshot = await getDocs(q);
      if (!snapshot.empty) {
        const docSnap = snapshot.docs[0];
        await updateDoc(doc(db, 'users', docSnap.id), {
          teacherUid,
          updatedAt: serverTimestamp()
        });
        return true;
      }
    }
  } catch (err) {
    handleFirestoreWriteError(err, 'link student');
  }
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// UNIFIED ASSIGNMENT ARCHITECTURE (STUDENT EXPERIENCE FIRST)
// Supports seamless transition between Demonstration Mode and Production Mode.
// ─────────────────────────────────────────────────────────────────────────────

export interface UnifiedAssignment {
  id: string;
  studentId: string;
  teacherName: string;
  lessonId: string;
  title: string;
  instructions: string;
  objective: string;
  category: string;
  level: string; // Authentic CEFR level: A1-A2, B1, B2, C1
  estimatedMinutes: number;
  assignedDate: string;
  dueDate: string;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'GRADED';
  progressPercentage?: number;
  grade?: string;
  feedback?: string;
  isDemo?: boolean;
  origin?: 'teacher' | 'voyager' | 'student';
  createdAt?: string;
  completedAt?: string;
}

export interface FetchAssignmentsResult {
  assignments: UnifiedAssignment[];
  source: 'production' | 'demo' | 'empty';
  isDemoMode: boolean;
  error?: string;
}

/**
 * Normalizes any assignment date format (DD/MM/YYYY, DD/MM/YY, YYYY-MM-DD, ISO string)
 * into a standardized YYYY-MM-DD calendar key.
 */
export function parseDateToKey(dateStr?: string): string | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  // Check YYYY-MM-DD or ISO
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  // Check DD/MM/YYYY
  const matchFull = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (matchFull) {
    const day = matchFull[1].padStart(2, '0');
    const month = matchFull[2].padStart(2, '0');
    const year = matchFull[3];
    return `${year}-${month}-${day}`;
  }
  // Check DD/MM/YY
  const matchShort = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})/);
  if (matchShort) {
    const day = matchShort[1].padStart(2, '0');
    const month = matchShort[2].padStart(2, '0');
    const year = `20${matchShort[3]}`;
    return `${year}-${month}-${day}`;
  }
  return null;
}

function normalizeAssignmentText(value?: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isDeletedLegacyDuplicateAssignment(item: { title?: string }): boolean {
  const norm = normalizeAssignmentText(item.title);
  return norm === 'call center interview practice 2' || norm === 'call center interview 2';
}

export function getCanonicalAssignmentKey(item: {
  id?: string;
  lessonId?: string;
  title?: string;
}): string {
  const normTitle = normalizeAssignmentText(item.title);
  if (
    normTitle.includes('call center') &&
    (normTitle.includes('interview') || normTitle.includes('entrevista'))
  ) {
    return 'canonical-call-center-interview';
  }
  const lid = (item.lessonId || '').trim().toLowerCase();
  if (
    lid &&
    !lid.startsWith('custom-') &&
    !lid.startsWith('lesson-') &&
    !lid.startsWith('hw-')
  ) {
    return lid;
  }
  if (normTitle) {
    return `title:${normTitle}`;
  }
  return (item.id || '').trim().toLowerCase();
}

function getAssignmentStatusRank(status?: string): number {
  const s = (status || '').toUpperCase();
  if (s === 'COMPLETED' || s === 'GRADED') return 3;
  if (s === 'IN_PROGRESS') return 2;
  return 1;
}

function isBoilerplateVoiceInstruction(text?: string): boolean {
  const norm = normalizeAssignmentText(text);
  return (
    !norm ||
    norm.startsWith('practica guiada por voz con usa voyager sobre') ||
    norm.startsWith('practicar conversacion practica en ingles enfocada en')
  );
}

export function consolidateUnifiedAssignments(
  rawItems: ReadonlyArray<UnifiedAssignment>
): { items: UnifiedAssignment[]; changed: boolean } {
  let changed = false;
  const result: UnifiedAssignment[] = [];
  const keyToIndex = new Map<string, number>();

  for (const item of rawItems) {
    if (!item || isDeletedLegacyDuplicateAssignment(item)) {
      changed = true;
      continue;
    }

    const canonicalKey = getCanonicalAssignmentKey(item);
    const existingIdx = canonicalKey ? keyToIndex.get(canonicalKey) : undefined;

    if (existingIdx === undefined) {
      if (canonicalKey) {
        keyToIndex.set(canonicalKey, result.length);
      }
      result.push(item);
      continue;
    }

    changed = true;
    const existing = result[existingIdx];
    const existingRank = getAssignmentStatusRank(existing.status);
    const incomingRank = getAssignmentStatusRank(item.status);
    const mergedProgress = Math.max(
      existing.progressPercentage ?? 0,
      item.progressPercentage ?? 0,
      existingRank === 3 || incomingRank === 3 ? 100 : 0
    );

    const existingIsBoilerplate = isBoilerplateVoiceInstruction(existing.instructions);
    const incomingIsBoilerplate = isBoilerplateVoiceInstruction(item.instructions);

    // Prefer the richer primary class metadata (e.g. 'Call Center Interview' over generic voice wrapper)
    const preferIncoming =
      (existingIsBoilerplate && !incomingIsBoilerplate) ||
      (existingIsBoilerplate === incomingIsBoilerplate &&
        (incomingRank > existingRank ||
          (incomingRank === existingRank &&
            (item.progressPercentage ?? 0) > (existing.progressPercentage ?? 0))));

    const primary = preferIncoming ? item : existing;
    const secondary = preferIncoming ? existing : item;

    result[existingIdx] = {
      ...secondary,
      ...primary,
      status:
        mergedProgress >= 100
          ? 'COMPLETED'
          : Math.max(existingRank, incomingRank) >= 2 || mergedProgress > 0
            ? 'IN_PROGRESS'
            : primary.status,
      progressPercentage: mergedProgress,
      instructions: !isBoilerplateVoiceInstruction(primary.instructions)
        ? primary.instructions
        : secondary.instructions,
      objective: !isBoilerplateVoiceInstruction(primary.objective)
        ? primary.objective
        : secondary.objective,
      grade: primary.grade || secondary.grade,
      feedback: primary.feedback || secondary.feedback,
      dueDate: primary.dueDate || secondary.dueDate,
      origin: primary.origin || secondary.origin,
    };
  }

  return { items: result, changed };
}

function cleanLegacyActiveLessonsInStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem('voyager_active_lessons');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    let changed = false;
    const seenKeys = new Set<string>();
    const cleaned: any[] = [];
    for (const entry of parsed) {
      if (!entry || isDeletedLegacyDuplicateAssignment(entry)) {
        changed = true;
        continue;
      }
      const key = getCanonicalAssignmentKey(entry);
      if (key && seenKeys.has(key)) {
        changed = true;
        continue;
      }
      if (key) seenKeys.add(key);
      cleaned.push(entry);
    }
    if (changed) {
      localStorage.setItem('voyager_active_lessons', JSON.stringify(cleaned));
      window.dispatchEvent(new Event('voyager_active_lessons_updated'));
    }
  } catch {
    // ignore storage errors
  }
}

export const DEMO_ASSIGNMENTS: UnifiedAssignment[] = [
  {
    id: 'demo-assign-1',
    studentId: 'STU-001',
    teacherName: 'Profesor García',
    lessonId: 'cat-job-interview',
    title: 'STAR Method Interview',
    instructions: 'Practice answering 3 situational interview questions using the STAR framework. Quantify your actions and maintain clear enunciation.',
    objective: 'Structure professional responses clearly in English using Situation, Task, Action, and Result.',
    category: 'Career & Business',
    level: 'B2',
    estimatedMinutes: 20,
    assignedDate: '26/10/2026',
    dueDate: '31/10/2026',
    status: 'PENDING',
    progressPercentage: 0,
    feedback: 'Excellent opening on the Situation phase. In your next practice, add specific metric results to your final sentence.',
    isDemo: true
  },
  {
    id: 'demo-assign-2',
    studentId: 'STU-001',
    teacherName: 'Prof. Sarah Jenkins',
    lessonId: 'cat-civics-128',
    title: 'USCIS Civics 128: Judicial',
    instructions: 'Review civics questions 37-57. Practice natural oral responses with Voyager without hesitation.',
    objective: 'Master spoken accuracy for official USCIS naturalization questions on rights and judicial checks.',
    category: 'Civics & Rights',
    level: 'B1-B2',
    estimatedMinutes: 20,
    assignedDate: '27/10/2026',
    dueDate: '02/11/2026',
    status: 'IN_PROGRESS',
    progressPercentage: 35,
    isDemo: true
  },
  {
    id: 'demo-assign-3',
    studentId: 'STU-001',
    teacherName: 'Profesor García',
    lessonId: 'cat-doctor-pharmacy',
    title: 'Healthcare & Prescription',
    instructions: 'Simulate a medical consultation: describe sudden symptoms, clarify medication dosages, and ask about side effects.',
    objective: 'Communicate essential medical needs accurately and understand healthcare instructions.',
    category: 'Health & Living',
    level: 'B1',
    estimatedMinutes: 15,
    assignedDate: '20/10/2026',
    dueDate: '25/10/2026',
    status: 'COMPLETED',
    progressPercentage: 100,
    grade: 'A',
    feedback: 'Outstanding medical vocabulary and clear pronunciation of medication frequency terms.',
    isDemo: true
  },
  {
    id: 'demo-assign-4',
    studentId: 'STU-001',
    teacherName: 'Prof. Sarah Jenkins',
    lessonId: 'cat-salary-negotiation',
    title: 'Salary & Compensation Discussion',
    instructions: 'Engage in a professional discussion around salary expectations and benefits package.',
    objective: 'Practice polite assertion, comparative grammar, and salary negotiation terms.',
    category: 'Career & Business',
    level: 'B2-C1',
    estimatedMinutes: 25,
    assignedDate: '28/10/2026',
    dueDate: '05/11/2026',
    status: 'IN_PROGRESS',
    progressPercentage: 50,
    isDemo: true
  },
  {
    id: 'demo-assign-5',
    studentId: 'STU-001',
    teacherName: 'Prof. Michael Chang',
    lessonId: 'cat-airport-tsa',
    title: 'Airport TSA & Customs Inspection',
    instructions: 'Practice answering immigration and customs officer questions smoothly without long pauses.',
    objective: 'Confidently navigate airport security checkpoints and express travel details clearly.',
    category: 'Travel & Transit',
    level: 'A2-B1',
    estimatedMinutes: 15,
    assignedDate: '29/10/2026',
    dueDate: '06/11/2026',
    status: 'PENDING',
    progressPercentage: 0,
    isDemo: true
  },
  {
    id: 'demo-assign-6',
    studentId: 'STU-001',
    teacherName: 'Prof. Sarah Jenkins',
    lessonId: 'cat-constitution-branches',
    title: 'US Constitution & Bill of Rights',
    instructions: 'Explain the three branches of the US government and the core individual rights protected by the First Amendment.',
    objective: 'Understand and articulate fundamental principles of American democratic governance.',
    category: 'Civics & Rights',
    level: 'B1-B2',
    estimatedMinutes: 20,
    assignedDate: '18/10/2026',
    dueDate: '24/10/2026',
    status: 'COMPLETED',
    progressPercentage: 100,
    grade: 'A+',
    feedback: 'Flawless distinction between Executive, Legislative, and Judicial duties.',
    isDemo: true
  },
  {
    id: 'demo-assign-7',
    studentId: 'STU-001',
    teacherName: 'Profesor García',
    lessonId: 'cat-urgent-care',
    title: 'Urgent Care & ER Triage',
    instructions: 'Communicate pain levels, acute allergy reactions, and current medications to a triage nurse.',
    objective: 'Use urgent medical vocabulary and describe immediate physical conditions accurately.',
    category: 'Health & Living',
    level: 'B1',
    estimatedMinutes: 18,
    assignedDate: '30/10/2026',
    dueDate: '08/11/2026',
    status: 'IN_PROGRESS',
    progressPercentage: 20,
    isDemo: true
  },
  {
    id: 'demo-assign-8',
    studentId: 'STU-001',
    teacherName: 'Prof. Elena Torres',
    lessonId: 'cat-housing-lease',
    title: 'Apartment Lease & Repairs Request',
    instructions: 'Request urgent maintenance from a property manager and discuss lease renewal conditions.',
    objective: 'Master formal spoken English for housing agreements and domestic service issues.',
    category: 'Daily Life & Living',
    level: 'A2-B1',
    estimatedMinutes: 15,
    assignedDate: '01/11/2026',
    dueDate: '10/11/2026',
    status: 'PENDING',
    progressPercentage: 0,
    isDemo: true
  },
  {
    id: 'demo-assign-9',
    studentId: 'STU-001',
    teacherName: 'Prof. Michael Chang',
    lessonId: 'cat-banking-credit',
    title: 'US Banking & Credit Score Basics',
    instructions: 'Inquire about opening a checking account, managing credit limits, and reporting a fraudulent charge.',
    objective: 'Navigate American financial terms, routing numbers, and consumer protection phrases.',
    category: 'Finance & Banking',
    level: 'B1-B2',
    estimatedMinutes: 20,
    assignedDate: '02/11/2026',
    dueDate: '12/11/2026',
    status: 'IN_PROGRESS',
    progressPercentage: 65,
    isDemo: true
  },
  {
    id: 'demo-assign-10',
    studentId: 'STU-001',
    teacherName: 'Prof. Sarah Jenkins',
    lessonId: 'cat-n400-interview',
    title: 'Naturalization Oral Interview N-400',
    instructions: 'Practice answering personal eligibility, travel history, and oath requirements from Form N-400.',
    objective: 'Respond clearly and confidently under simulated USCIS oral examination conditions.',
    category: 'Civics & Rights',
    level: 'B1',
    estimatedMinutes: 25,
    assignedDate: '03/11/2026',
    dueDate: '14/11/2026',
    status: 'PENDING',
    progressPercentage: 0,
    isDemo: true
  },
  {
    id: 'demo-assign-11',
    studentId: 'STU-001',
    teacherName: 'Profesor García',
    lessonId: 'cat-team-presentation',
    title: 'Quarterly Team Presentation',
    instructions: 'Present quarterly project results, field peer questions, and summarize executive action items.',
    objective: 'Use confident transition phrases, graph descriptions, and persuasive rhetoric.',
    category: 'Career & Business',
    level: 'B2',
    estimatedMinutes: 20,
    assignedDate: '15/10/2026',
    dueDate: '22/10/2026',
    status: 'COMPLETED',
    progressPercentage: 100,
    grade: 'A',
    feedback: 'Excellent vocal modulation and command of corporate presentation transition phrases.',
    isDemo: true
  },
  {
    id: 'demo-assign-12',
    studentId: 'STU-001',
    teacherName: 'Prof. Elena Torres',
    lessonId: 'cat-school-conference',
    title: 'Parent-Teacher School Conference',
    instructions: 'Discuss academic progress, extracurricular interests, and behavioral milestones with an American schoolteacher.',
    objective: 'Express educational support, ask clarifying questions, and establish school partnerships.',
    category: 'Daily Life & Living',
    level: 'A2-B1',
    estimatedMinutes: 15,
    assignedDate: '04/11/2026',
    dueDate: '15/11/2026',
    status: 'PENDING',
    progressPercentage: 0,
    isDemo: true,
    origin: 'teacher'
  },
  // ── VOYAGER DEMO CLASSES (origin: 'voyager') ──
  {
    id: 'demo-voyager-1',
    studentId: 'STU-001',
    teacherName: 'USA Voyager',
    lessonId: 'cat-confidence-drills',
    title: 'Speaking Confidence & Impromptu Flow',
    instructions: 'Voyager detected hesitation pauses in your recent practice. Complete 3 spontaneous speaking prompts without long fillers.',
    objective: 'Build instant vocal projection and rapid idea formulation under light conversational pressure.',
    category: 'Confidence',
    level: 'B1-B2',
    estimatedMinutes: 15,
    assignedDate: '22/11/2026',
    dueDate: '26/11/2026',
    status: 'IN_PROGRESS',
    progressPercentage: 45,
    isDemo: true,
    origin: 'voyager'
  },
  {
    id: 'demo-voyager-2',
    studentId: 'STU-001',
    teacherName: 'USA Voyager',
    lessonId: 'cat-phonetics-th-v',
    title: 'American Accent: TH & Flap-T Mastery',
    instructions: 'Targeted acoustic drill generated by Voyager to sharpen voiced /th/ and natural American flap-T rhythm in everyday words.',
    objective: 'Refine tongue placement and rhythm for crystal-clear American English pronunciation.',
    category: 'Pronunciation',
    level: 'B1-B2',
    estimatedMinutes: 12,
    assignedDate: '23/11/2026',
    dueDate: '28/11/2026',
    status: 'PENDING',
    progressPercentage: 0,
    isDemo: true,
    origin: 'voyager'
  },
  {
    id: 'demo-voyager-3',
    studentId: 'STU-001',
    teacherName: 'USA Voyager',
    lessonId: 'cat-connectors-flow',
    title: 'Natural Speech Cadence & Connectors',
    instructions: 'Practice linking multi-clause ideas smoothly using natural transition phrases like "furthermore" and "on that note".',
    objective: 'Eliminate abrupt pauses and maintain fluid spoken cadence across extended responses.',
    category: 'Speech Flow',
    level: 'B2',
    estimatedMinutes: 15,
    assignedDate: '19/11/2026',
    dueDate: '21/11/2026',
    status: 'COMPLETED',
    progressPercentage: 100,
    grade: 'A',
    feedback: 'Smooth transitions and steady cadence throughout the dialogue.',
    isDemo: true,
    origin: 'voyager'
  },
  // ── STUDENT DEMO CLASSES (origin: 'student') ──
  {
    id: 'demo-student-1',
    studentId: 'STU-001',
    teacherName: 'Student',
    lessonId: 'cat-tech-debate',
    title: 'AI & Startup Strategy Roundtable',
    instructions: 'Self-created class from your Technology interest: discuss AI product launches, ethics, and startup trade-offs in English.',
    objective: 'Articulate nuanced technical viewpoints and structured business arguments fluently.',
    category: 'Technology',
    level: 'B2-C1',
    estimatedMinutes: 20,
    assignedDate: '24/11/2026',
    dueDate: '29/11/2026',
    status: 'IN_PROGRESS',
    progressPercentage: 60,
    isDemo: true,
    origin: 'student'
  },
  {
    id: 'demo-student-2',
    studentId: 'STU-001',
    teacherName: 'Student',
    lessonId: 'cat-flight-rebooking',
    title: 'Travel & Flight Rebooking Practice',
    instructions: 'Self-created class from your Travel interest: resolve a missed connection, ask about hotel vouchers, and confirm gate changes.',
    objective: 'Advocate politely and clearly during unexpected airline and airport disruptions.',
    category: 'Travel & Transit',
    level: 'B1',
    estimatedMinutes: 15,
    assignedDate: '24/11/2026',
    dueDate: '30/11/2026',
    status: 'PENDING',
    progressPercentage: 0,
    isDemo: true,
    origin: 'student'
  },
  {
    id: 'demo-student-3',
    studentId: 'STU-001',
    teacherName: 'Student',
    lessonId: 'cat-restaurant-dining',
    title: 'Live Music & Classic Diner Night',
    instructions: 'Self-created class from your Music interest: chat casually about live concerts while ordering at a classic American diner.',
    objective: 'Hold relaxed social conversations and handle restaurant ordering naturally.',
    category: 'Daily Life',
    level: 'B1',
    estimatedMinutes: 12,
    assignedDate: '18/11/2026',
    dueDate: '20/11/2026',
    status: 'COMPLETED',
    progressPercentage: 100,
    grade: 'A',
    feedback: 'Effortless small talk about live music and natural hospitality phrasing.',
    isDemo: true,
    origin: 'student'
  }
];

export async function fetchUnifiedStudentAssignments(
  studentId?: string,
  studentEmail?: string,
  options?: { forceDemo?: boolean }
): Promise<FetchAssignmentsResult> {
  const normEmail = (studentEmail || '').toLowerCase().trim();
  const isDemoAccount = options?.forceDemo || normEmail === 'theorangesnowman@gmail.com' || studentId === 'STU-001' || !studentId;

  // If real Firestore is available, user is authenticated, and this is NOT a demo account:
  if (db && auth.currentUser && !isFirestoreQuotaExceeded() && !options?.forceDemo && normEmail !== 'theorangesnowman@gmail.com') {
    try {
      const hwRef = collection(db, 'homework');
      let q = query(hwRef, where('studentId', '==', studentId || ''));
      let snapshot = await getDocs(q);

      if (snapshot.empty && normEmail) {
        q = query(hwRef, where('studentEmail', '==', normEmail));
        snapshot = await getDocs(q);
      }

      if (!snapshot.empty) {
        const prodItems: UnifiedAssignment[] = [];
        snapshot.forEach(docSnap => {
          const data = docSnap.data();
          prodItems.push({
            id: docSnap.id,
            studentId: data.studentId || studentId || '',
            teacherName: data.teacherName || data.assignedBy || 'Voyager Tutor',
            lessonId: data.lessonId || data.activityId || '',
            title: data.title || 'Assigned Lesson',
            instructions: data.instructions || data.description || '',
            objective: data.objective || data.pedagogicalObjective || '',
            category: data.category || 'General',
            level: data.level || 'B1',
            estimatedMinutes: Number(data.estimatedMinutes) || 15,
            assignedDate: data.assignedDate || data.createdAt || '',
            dueDate: data.dueDate || '',
            status: (data.status as any) || 'PENDING',
            progressPercentage: typeof data.progressPercentage === 'number' 
              ? data.progressPercentage 
              : (data.status === 'COMPLETED' ? 100 : 0),
            grade: data.grade,
            feedback: data.feedback,
            isDemo: false
          });
        });
        const { items: consolidatedProd } = consolidateUnifiedAssignments(prodItems);
        cleanLegacyActiveLessonsInStorage();
        return {
          assignments: consolidatedProd,
          source: 'production',
          isDemoMode: false
        };
      } else {
        // Authentic student has 0 assignments in Firestore -> Clean Empty State!
        return {
          assignments: [],
          source: 'empty',
          isDemoMode: false
        };
      }
    } catch (err: any) {
      handleFirestoreWriteError(err, 'fetch unified assignments');
      console.warn('Firestore assignments fetch error:', err);
      return {
        assignments: [],
        source: 'empty',
        isDemoMode: false,
        error: err?.message || 'Error fetching assignments'
      };
    }
  }

  // Demonstration Mode: load local edits if user modified demo items, else default demo list
  if (typeof window !== 'undefined') {
    try {
      cleanLegacyActiveLessonsInStorage();
      const cached = localStorage.getItem('voyager_demo_assignments_state');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const { items: consolidatedInitial, changed: consolidatedChanged } =
            consolidateUnifiedAssignments(parsed);
          let hydrated: UnifiedAssignment[] = [...consolidatedInitial];
          let didMutate = consolidatedChanged;

          if (hydrated.length < 4) {
            const existingIds = new Set(hydrated.map((a: any) => a.id));
            const existingLessonIds = new Set(hydrated.map((a: any) => a.lessonId).filter(Boolean));
            const extraDemo = DEMO_ASSIGNMENTS.filter(
              d => (!d.origin || d.origin === 'teacher') && !existingIds.has(d.id) && (!d.lessonId || !existingLessonIds.has(d.lessonId))
            );
            const fourthLesson = extraDemo.find(d => d.lessonId === 'cat-airport-tsa') || extraDemo[0];
            if (fourthLesson) {
              hydrated = [...hydrated, fourthLesson];
              didMutate = true;
            }
          }

          // Ensure demo classes from Voyager and Student are always present in demo state
          const hydratedIds = new Set(hydrated.map((a: any) => a.id));
          const missingOriginDemos = DEMO_ASSIGNMENTS.filter(
            d => (d.origin === 'voyager' || d.origin === 'student') && !hydratedIds.has(d.id)
          );
          if (missingOriginDemos.length > 0) {
            hydrated = [...hydrated, ...missingOriginDemos];
            didMutate = true;
          }

          if (didMutate) {
            localStorage.setItem('voyager_demo_assignments_state', JSON.stringify(hydrated));
          }

          return {
            assignments: hydrated,
            source: 'demo',
            isDemoMode: true
          };
        }
      }
    } catch (e) {}
  }

  return {
    assignments: DEMO_ASSIGNMENTS,
    source: 'demo',
    isDemoMode: true
  };
}

export async function updateUnifiedAssignmentStatus(
  assignment: UnifiedAssignment,
  newStatus: UnifiedAssignment['status'],
  progressPercentage?: number,
  feedback?: string
): Promise<boolean> {
  const updatedPct = typeof progressPercentage === 'number'
    ? progressPercentage
    : (newStatus === 'COMPLETED' ? 100 : newStatus === 'IN_PROGRESS' ? 50 : 0);

  // 1. Always update local storage state for instant UI reactivity and persistence across reloads
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('voyager_demo_assignments_state');
      const currentList: UnifiedAssignment[] = cached ? JSON.parse(cached) : [...DEMO_ASSIGNMENTS];
      const updated = currentList.map(a => {
        if (a.id === assignment.id || (a.lessonId && a.lessonId === assignment.lessonId)) {
          return {
            ...a,
            status: newStatus,
            progressPercentage: updatedPct,
            feedback: feedback || a.feedback,
            completedAt: newStatus === 'COMPLETED' ? new Date().toISOString() : a.completedAt
          };
        }
        return a;
      });
      localStorage.setItem('voyager_demo_assignments_state', JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to update local assignment state:', e);
    }
  }

  // 2. Also update Firestore if available
  if (db && !isFirestoreQuotaExceeded() && assignment.id && !assignment.id.startsWith('demo-')) {
    try {
      const docRef = doc(db, 'homework', assignment.id);
      await updateDoc(docRef, {
        status: newStatus,
        progressPercentage: updatedPct,
        ...(feedback ? { feedback } : {}),
        ...(newStatus === 'COMPLETED' ? { completedAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreWriteError(err, 'update assignment status');
    }
  }

  // 3. Dispatch global event so student and teacher views update immediately
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('voyager_assignments_updated'));
  }

  return true;
}

export async function updateUnifiedAssignmentTitle(
  assignment: UnifiedAssignment,
  newTitle: string
): Promise<boolean> {
  const cleanedTitle = newTitle.trim();
  if (!cleanedTitle) return false;

  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('voyager_demo_assignments_state');
      const currentList: UnifiedAssignment[] = cached ? JSON.parse(cached) : [...DEMO_ASSIGNMENTS];
      const updated = currentList.map((a) =>
        a.id === assignment.id ? { ...a, title: cleanedTitle } : a
      );
      localStorage.setItem('voyager_demo_assignments_state', JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to rename local assignment:', e);
    }
  }

  if (db && !isFirestoreQuotaExceeded() && assignment.id && !assignment.id.startsWith('demo-')) {
    try {
      const docRef = doc(db, 'homework', assignment.id);
      await updateDoc(docRef, {
        title: cleanedTitle,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreWriteError(err, 'rename assignment');
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('voyager_assignments_updated'));
  }

  return true;
}

export async function deleteUnifiedAssignment(
  assignment: UnifiedAssignment
): Promise<boolean> {
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('voyager_demo_assignments_state');
      const currentList: UnifiedAssignment[] = cached ? JSON.parse(cached) : [...DEMO_ASSIGNMENTS];
      const targetKey = getCanonicalAssignmentKey(assignment);
      const updated = currentList.filter(
        (a) => a.id !== assignment.id && (!targetKey || getCanonicalAssignmentKey(a) !== targetKey)
      );
      localStorage.setItem('voyager_demo_assignments_state', JSON.stringify(updated));

      const activeRaw = localStorage.getItem('voyager_active_lessons');
      if (activeRaw) {
        const activeParsed = JSON.parse(activeRaw);
        if (Array.isArray(activeParsed)) {
          const nextActive = activeParsed.filter(
            (l: any) =>
              l.id !== assignment.id &&
              l.lessonId !== assignment.lessonId &&
              (!targetKey || getCanonicalAssignmentKey(l) !== targetKey)
          );
          localStorage.setItem('voyager_active_lessons', JSON.stringify(nextActive));
          window.dispatchEvent(new Event('voyager_active_lessons_updated'));
        }
      }
    } catch (e) {
      console.error('Failed to delete local assignment:', e);
    }
  }

  if (db && auth.currentUser && !isFirestoreQuotaExceeded() && assignment.id && !assignment.id.startsWith('demo-')) {
    try {
      await deleteDoc(doc(db, 'homework', assignment.id));
    } catch (err) {
      handleFirestoreWriteError(err, 'delete assignment');
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('voyager_assignments_updated'));
  }

  return true;
}

