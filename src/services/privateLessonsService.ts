import {
  collection,
  doc,
  getDocs,
  setDoc,
  query,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebaseAuth';
import {
  CalendarBusyInterval,
  WeeklyAvailabilityWindow,
  ProposedSessionSlot,
  AvailabilityEvaluationResult,
  evaluateProposedSessionsAvailability,
  fetchTeacherFreeBusy,
} from './googleCalendarService';

// ─────────────────────────────────────────────────────────────────────────────
// 1. MULTI-TEACHER CONFIGURABLE PROFILE ARCHITECTURE
// ─────────────────────────────────────────────────────────────────────────────

export interface TeacherProfileConfig {
  id: string;
  name: string;
  email: string;
  roleTitleEn: string;
  roleTitleEs: string;
  hourlyRateUsd: number; // Editable in teacher profile — NEVER hardcoded in UI/quotations
  currency: 'USD';
  timeZone: string;
  qualificationsEn: string;
  qualificationsEs: string;
  specialtiesEn: string[];
  specialtiesEs: string[];
  bioEn: string;
  bioEs: string;
  weeklyAvailability: WeeklyAvailabilityWindow[];
  /** If true, Voyager may auto-confirm open slots inside weeklyAvailability; otherwise slots remain pending teacher confirmation */
  autoConfirmAuthorizedSlots?: boolean;
  googleCalendarConnected: boolean;
  googleCalendarLastSyncAt?: string;
  // Privacy rule: ONLY anonymous busy timestamps are stored, never event titles/details
  cachedBusyIntervals?: CalendarBusyInterval[];
  updatedAt: string;
}

export const ALEJANDRA_TEACHER_ID = 'teacher-alejandra-francois';

export const DEFAULT_WEEKLY_AVAILABILITY: WeeklyAvailabilityWindow[] = [
  { dayOfWeek: 0, enabled: false, startTime: '10:00', endTime: '13:00' }, // Sun
  { dayOfWeek: 1, enabled: true, startTime: '09:00', endTime: '20:30' },  // Mon
  { dayOfWeek: 2, enabled: true, startTime: '09:00', endTime: '20:00' },  // Tue
  { dayOfWeek: 3, enabled: true, startTime: '09:00', endTime: '20:00' },  // Wed
  { dayOfWeek: 4, enabled: true, startTime: '09:00', endTime: '20:00' },  // Thu
  { dayOfWeek: 5, enabled: true, startTime: '09:00', endTime: '17:00' },  // Fri
  { dayOfWeek: 6, enabled: true, startTime: '10:00', endTime: '14:00' },  // Sat
];

export const INITIAL_TEACHER_PROFILES: TeacherProfileConfig[] = [
  {
    id: ALEJANDRA_TEACHER_ID,
    name: 'Alejandra François',
    email: 'alejandra@usavoyager.com',
    roleTitleEn: 'Lead English & Pronunciation Coach',
    roleTitleEs: 'Docente Principal de Inglés y Pronunciación',
    hourlyRateUsd: 35,
    currency: 'USD',
    timeZone: 'America/New_York',
    qualificationsEn:
      'Certified English Coach specializing in American pronunciation, executive interviews, and real-world communication for Spanish speakers.',
    qualificationsEs:
      'Docente certificada de inglés especializada en pronunciación americana, entrevistas laborales y comunicación real para hispanohablantes.',
    specialtiesEn: [
      'Job Interviews & Career English',
      'American Pronunciation & Fluency',
      'Business Presentations',
      'US Citizenship & Daily Life',
    ],
    specialtiesEs: [
      'Entrevistas laborales e inglés profesional',
      'Pronunciación americana y fluidez',
      'Presentaciones de negocios',
      'Ciudadanía de EE. UU. y vida diaria',
    ],
    bioEn:
      'Works hand-in-hand with Voyager to design realistic, mission-driven learning programs tailored to each student’s schedule, goals, and English level.',
    bioEs:
      'Trabaja junto a Voyager para diseñar programas realistas y enfocados en metas, adaptados al horario, nivel y objetivos de cada estudiante.',
    weeklyAvailability: DEFAULT_WEEKLY_AVAILABILITY,
    googleCalendarConnected: false,
    cachedBusyIntervals: [],
    updatedAt: new Date().toISOString(),
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// 2. REQUEST STATUSES & DATA MODELS
// ─────────────────────────────────────────────────────────────────────────────

export type PrivateLessonRequestStatus =
  | 'REQUEST_RECEIVED'
  | 'IN_TEACHER_REVIEW'
  | 'PROPOSAL_AVAILABLE'
  | 'IN_NEGOTIATION'
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'DECLINED'
  | 'CANCELLED';

export const PRIVATE_REQUEST_STATUS_LABELS: Record<
  PrivateLessonRequestStatus,
  { EN: string; ES: string }
> = {
  REQUEST_RECEIVED: { EN: 'Request received', ES: 'Solicitud recibida' },
  IN_TEACHER_REVIEW: { EN: 'In teacher review', ES: 'En revisión por el docente' },
  PROPOSAL_AVAILABLE: { EN: 'Proposal available', ES: 'Propuesta disponible' },
  IN_NEGOTIATION: { EN: 'In negotiation', ES: 'En negociación' },
  PENDING_PAYMENT: { EN: 'Pending payment', ES: 'Pendiente de pago' },
  CONFIRMED: { EN: 'Confirmed', ES: 'Confirmada' },
  COMPLETED: { EN: 'Completed', ES: 'Completada' },
  DECLINED: { EN: 'Declined', ES: 'Rechazada' },
  CANCELLED: { EN: 'Cancelled', ES: 'Cancelada' },
};

export interface StudentProfileSnapshot {
  studentId: string;
  studentName: string;
  studentEmail: string;
  membershipPlan: 'FREE' | 'BASIC' | 'PRO';
  estimatedCefrLevel: string;
  placementTestDate?: string;
  learningGoal?: string;
  personalInterests?: string;
  professionalInterests?: string;
  assignedTopics?: string[];
  scores?: {
    pronunciation?: number;
    fluency?: number;
    grammar?: number;
    confidence?: number;
  };
}

export interface PrivateLessonQuestionnaireData {
  // Academic
  mission: string;
  reasonForImprovement: string;
  targetSituations: string;
  skillsToImprove: string[];
  currentProficiency: string;
  expectedOutcome: string;
  // Logistical
  hasDeadline: boolean;
  deadlineDate?: string; // YYYY-MM-DD
  availableDays: number[]; // 0-6
  preferredStartTime: string; // "19:00"
  timeZone: string;
  scheduleFlexibility: 'strict' | 'moderate' | 'flexible';
  preferredFrequency: string; // e.g. "1 lesson/week"
  weeklyIndependentPracticeHours: number;
  // Commercial
  budgetUsd?: number | null;
  hasApplicableMembershipBenefits: boolean;
  applicablePrivateCreditsHours: number;
}

export interface PrivateLessonQuotation {
  teacherHourlyRateUsd: number;
  currency: 'USD';
  lessonCount: number;
  lessonDurationMinutes: number;
  totalPrivateHours: number;
  includedPrivateHours: number;
  additionalPaidHours: number;
  additionalInvestmentUsd: number;
  membershipBenefitNoteEn: string;
  membershipBenefitNoteEs: string;
  voyagerPracticeHoursRecommended: number;
  isPreliminary: boolean;
}

export interface IndependentPracticeRecommendation {
  id: string;
  titleEn: string;
  titleEs: string;
  descriptionEn: string;
  descriptionEs: string;
}

export interface PrivateProgramProposal {
  programDurationLabelEn: string;
  programDurationLabelEs: string;
  lessonCount: number;
  lessonDurationMinutes: number;
  frequencyLabelEn: string;
  frequencyLabelEs: string;
  learningObjectivesEn: string[];
  learningObjectivesEs: string[];
  proposedSessions: ProposedSessionSlot[];
  independentPracticeRecommendations: IndependentPracticeRecommendation[];
  teacherAcademicNotes?: string;
  quotation: PrivateLessonQuotation;
  availabilityCheck: AvailabilityEvaluationResult;
}

export interface ProposalHistoryEntry {
  id: string;
  timestamp: string;
  actor: 'student' | 'teacher' | 'voyager';
  actorName: string;
  action: string;
  statusAfter: PrivateLessonRequestStatus;
  note?: string;
}

export interface PrivateLessonRequest {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  teacherId: string;
  teacherName: string;
  status: PrivateLessonRequestStatus;
  studentSnapshot: StudentProfileSnapshot;
  questionnaire: PrivateLessonQuestionnaireData;
  preliminaryProgram: PrivateProgramProposal;
  activeProposal: PrivateProgramProposal; // Initially equals preliminaryProgram, updated by teacher
  studentModificationNote?: string;
  teacherApprovedAt?: string;
  studentAcceptedAt?: string;
  paymentTransactionId?: string;
  paidAmountUsd?: number;
  googleCalendarEventIds?: string[];
  calendarSyncStatus?: 'not_synced' | 'synced' | 'requires_manual_calendar_sync';
  calendarSyncMessage?: string;
  history: ProposalHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

const TEACHER_PROFILES_STORAGE_KEY = 'voyager_teacher_profiles_v1';
const PRIVATE_REQUESTS_STORAGE_KEY = 'voyager_private_lesson_requests_v1';

// ─────────────────────────────────────────────────────────────────────────────
// 3. TEACHER PROFILE STORAGE & FIRESTORE SYNC
// ─────────────────────────────────────────────────────────────────────────────

export function getTeacherProfiles(): TeacherProfileConfig[] {
  try {
    const raw = localStorage.getItem(TEACHER_PROFILES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Ensure Alejandra François is always present without duplicating
        const hasAlejandra = parsed.some((t: any) => t?.id === ALEJANDRA_TEACHER_ID);
        return hasAlejandra ? parsed : [INITIAL_TEACHER_PROFILES[0], ...parsed];
      }
    }
  } catch (e) {}
  return INITIAL_TEACHER_PROFILES;
}

export function getTeacherProfileById(teacherId: string = ALEJANDRA_TEACHER_ID): TeacherProfileConfig {
  const all = getTeacherProfiles();
  return all.find((t) => t.id === teacherId) || all[0] || INITIAL_TEACHER_PROFILES[0];
}

export async function syncTeacherProfilesFromFirestore(): Promise<TeacherProfileConfig[]> {
  const local = getTeacherProfiles();
  if (!auth.currentUser) return local;
  try {
    const snap = await getDocs(collection(db, 'teacherProfiles'));
    if (snap.empty) return local;
    const remote: TeacherProfileConfig[] = snap.docs.map((d) => d.data() as TeacherProfileConfig);
    const mergedMap = new Map<string, TeacherProfileConfig>();
    local.forEach((t) => mergedMap.set(t.id, t));
    remote.forEach((t) => mergedMap.set(t.id, t));
    const merged = Array.from(mergedMap.values());
    try {
      localStorage.setItem(TEACHER_PROFILES_STORAGE_KEY, JSON.stringify(merged));
    } catch (e) {}
    return merged;
  } catch (err) {
    console.warn('Firestore teacherProfiles sync fallback to local cache:', err);
    return local;
  }
}

export async function saveTeacherProfile(
  updated: TeacherProfileConfig
): Promise<TeacherProfileConfig> {
  const sanitizedRate = Number.isFinite(updated.hourlyRateUsd) && updated.hourlyRateUsd > 0
    ? Number(updated.hourlyRateUsd.toFixed(2))
    : 35;

  const cleanProfile: TeacherProfileConfig = {
    ...updated,
    hourlyRateUsd: sanitizedRate,
    updatedAt: new Date().toISOString(),
  };

  const existing = getTeacherProfiles();
  const next = existing.some((t) => t.id === cleanProfile.id)
    ? existing.map((t) => (t.id === cleanProfile.id ? cleanProfile : t))
    : [...existing, cleanProfile];

  try {
    localStorage.setItem(TEACHER_PROFILES_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('voyager_teacher_profiles_updated', { detail: cleanProfile }));
  } catch (e) {}

  if (auth.currentUser) {
    const path = `teacherProfiles/${cleanProfile.id}`;
    try {
      await setDoc(doc(db, 'teacherProfiles', cleanProfile.id), cleanProfile, { merge: true });
    } catch (err) {
      // Log structured error info cleanly without breaking local edit experience if user is not admin/teacher in Firestore rules
      try {
        handleFirestoreError(err, OperationType.WRITE, path);
      } catch (loggedErr) {
        console.warn('Saved teacher profile locally; Firestore sync note:', loggedErr);
      }
    }
  }

  return cleanProfile;
}

/**
 * Refreshes a teacher's anonymous Google Calendar busy intervals for the next 60 days
 * and persists the updated sync state to their profile.
 */
export async function syncTeacherGoogleCalendarBusyWindows(
  teacherId: string = ALEJANDRA_TEACHER_ID
): Promise<{
  profile: TeacherProfileConfig;
  verified: boolean;
  error?: string;
}> {
  const teacher = getTeacherProfileById(teacherId);
  const now = new Date();
  const horizon = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);
  const freeBusy = await fetchTeacherFreeBusy(now.toISOString(), horizon.toISOString());

  if (!freeBusy.verified) {
    const updated = await saveTeacherProfile({
      ...teacher,
      googleCalendarConnected: freeBusy.connected,
    });
    return { profile: updated, verified: false, error: freeBusy.error };
  }

  const updated = await saveTeacherProfile({
    ...teacher,
    googleCalendarConnected: true,
    googleCalendarLastSyncAt: freeBusy.syncedAt,
    cachedBusyIntervals: freeBusy.busyIntervals,
  });

  return { profile: updated, verified: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. QUOTATION & PRELIMINARY PROGRAM GENERATION
// ─────────────────────────────────────────────────────────────────────────────

export function calculatePrivateLessonQuotation(params: {
  teacherHourlyRateUsd: number;
  lessonCount: number;
  lessonDurationMinutes: number;
  membershipPlan: 'FREE' | 'BASIC' | 'PRO';
  applicablePrivateCreditsHours?: number;
  voyagerPracticeHoursRecommended: number;
  isPreliminary: boolean;
}): PrivateLessonQuotation {
  const safeRate = params.teacherHourlyRateUsd > 0 ? params.teacherHourlyRateUsd : 35;
  const safeCount = Math.max(1, Math.round(params.lessonCount));
  const safeDuration = Math.max(30, Math.round(params.lessonDurationMinutes));
  const totalPrivateHours = Number(((safeCount * safeDuration) / 60).toFixed(2));

  // Existing Basic (1h) & Pro (2h) memberships include GROUP teacher hours, not 1-on-1 private hours.
  // Only apply explicit private teacher lesson credits so we neither double-charge nor misapply group hours.
  const includedPrivateHours = Math.min(
    totalPrivateHours,
    Math.max(0, Number(params.applicablePrivateCreditsHours || 0))
  );
  const additionalPaidHours = Number(Math.max(0, totalPrivateHours - includedPrivateHours).toFixed(2));
  const additionalInvestmentUsd = Number((additionalPaidHours * safeRate).toFixed(2));

  const membershipBenefitNoteEn =
    includedPrivateHours > 0
      ? `${includedPrivateHours}h covered by available private teacher credits. Your ${params.membershipPlan} membership also includes monthly Voyager independent practice.`
      : params.membershipPlan === 'PRO'
      ? 'Pro includes 8 monthly hours of Voyager AI practice and 2 group teacher hours (1-on-1 private hours are quoted separately).'
      : params.membershipPlan === 'BASIC'
      ? 'Basic includes 4 monthly hours of Voyager AI practice and 1 group teacher hour (1-on-1 private hours are quoted separately).'
      : 'Free plan includes 1 monthly hour of Voyager AI practice; private teacher lessons can be booked without a subscription.';

  const membershipBenefitNoteEs =
    includedPrivateHours > 0
      ? `${includedPrivateHours}h cubiertas por créditos disponibles de clases privadas. Tu membresía ${params.membershipPlan} también incluye práctica mensual independiente con Voyager.`
      : params.membershipPlan === 'PRO'
      ? 'El plan Pro incluye 8 horas mensuales de acceso a Voyager y 2 horas grupales con docente (las clases privadas 1-a-1 se cotizan aparte).'
      : params.membershipPlan === 'BASIC'
      ? 'El plan Básico incluye 4 horas mensuales de acceso a Voyager y 1 hora grupal con docente (las clases privadas 1-a-1 se cotizan aparte).'
      : 'El plan Gratis incluye 1 hora mensual de acceso a Voyager; puedes contratar clases privadas sin suscripción.';

  return {
    teacherHourlyRateUsd: safeRate,
    currency: 'USD',
    lessonCount: safeCount,
    lessonDurationMinutes: safeDuration,
    totalPrivateHours,
    includedPrivateHours,
    additionalPaidHours,
    additionalInvestmentUsd,
    membershipBenefitNoteEn,
    membershipBenefitNoteEs,
    voyagerPracticeHoursRecommended: params.voyagerPracticeHoursRecommended,
    isPreliminary: params.isPreliminary,
  };
}

function buildIndependentPracticePlan(mission: string): IndependentPracticeRecommendation[] {
  const m = mission.toLowerCase();
  if (m.includes('interview') || m.includes('entrevista') || m.includes('job') || m.includes('trabajo')) {
    return [
      {
        id: 'ind-interview-sim',
        titleEn: 'Simulated job interviews with Voyager',
        titleEs: 'Simulaciones de entrevista laboral con Voyager',
        descriptionEn: 'Practice realistic behavioral and role-specific interview turns using the STAR method.',
        descriptionEs: 'Practica entrevistas realistas conductuales y del puesto usando el método STAR.',
      },
      {
        id: 'ind-prof-vocab',
        titleEn: 'Professional vocabulary & common interview questions',
        titleEs: 'Vocabulario profesional y preguntas frecuentes de entrevista',
        descriptionEn: 'Build precise answers for strengths, challenges, leadership, and career goals.',
        descriptionEs: 'Prepara respuestas claras sobre fortalezas, logros, retos y objetivos profesionales.',
      },
      {
        id: 'ind-pron-listen',
        titleEn: 'Pronunciation, listening comprehension & confidence',
        titleEs: 'Pronunciación, comprensión auditiva y conversaciones de confianza',
        descriptionEn: 'Short daily speaking drills between teacher sessions to reduce hesitation and sharpen clarity.',
        descriptionEs: 'Prácticas orales breves entre sesiones con la docente para reducir pausas y ganar seguridad.',
      },
    ];
  }

  return [
    {
      id: 'ind-roleplay',
      titleEn: 'Targeted real-world roleplays with Voyager',
      titleEs: 'Simulaciones de situaciones reales con Voyager',
      descriptionEn: 'Rehearse key conversations tied directly to your mission between live teacher sessions.',
      descriptionEs: 'Ensaya conversaciones clave relacionadas con tu misión entre cada sesión con tu docente.',
    },
    {
      id: 'ind-vocab-pron',
      titleEn: 'Vocabulary & pronunciation reinforcement',
      titleEs: 'Refuerzo de vocabulario y pronunciación americana',
      descriptionEn: 'Targeted oral drills focused on clarity, natural phrasing, and active listening.',
      descriptionEs: 'Ejercicios orales enfocados en claridad, naturalidad y comprensión auditiva.',
    },
    {
      id: 'ind-confidence',
      titleEn: 'Confidence-building warmups',
      titleEs: 'Conversaciones guiadas para ganar confianza',
      descriptionEn: '10–15 minute voice check-ins with Voyager before each private session.',
      descriptionEs: 'Sesiones breves de 10–15 minutos con Voyager antes de cada clase privada.',
    },
  ];
}

/**
 * Generates concrete upcoming dates matching the student's selected weekdays before the deadline.
 */
export function computeProposedSessionDates(params: {
  availableDays: number[];
  preferredStartTime: string;
  deadlineDate?: string;
  desiredLessonCount: number;
  durationMinutes: number;
  timeZone: string;
}): Array<{
  dateISO: string;
  startTime: string;
  durationMinutes: number;
  timeZone: string;
}> {
  const days = params.availableDays.length > 0 ? params.availableDays : [1]; // Default Monday
  const sessions: Array<{
    dateISO: string;
    startTime: string;
    durationMinutes: number;
    timeZone: string;
  }> = [];

  const startDate = new Date();
  startDate.setDate(startDate.getDate() + 2); // Start at least 48h out for teacher review
  const deadlineLimit = params.deadlineDate
    ? new Date(`${params.deadlineDate}T23:59:59`)
    : new Date(Date.now() + 56 * 24 * 60 * 60 * 1000);

  const cursor = new Date(startDate);
  let safetyCounter = 0;
  while (
    sessions.length < params.desiredLessonCount &&
    cursor <= deadlineLimit &&
    safetyCounter < 180
  ) {
    if (days.includes(cursor.getDay())) {
      const y = cursor.getFullYear();
      const mo = String(cursor.getMonth() + 1).padStart(2, '0');
      const da = String(cursor.getDate()).padStart(2, '0');
      sessions.push({
        dateISO: `${y}-${mo}-${da}`,
        startTime: params.preferredStartTime || '19:00',
        durationMinutes: params.durationMinutes,
        timeZone: params.timeZone,
      });
    }
    cursor.setDate(cursor.getDate() + 1);
    safetyCounter += 1;
  }

  // Fallback if deadline was very tight and fewer dates matched
  if (sessions.length === 0) {
    const fallback = new Date(startDate);
    while (!days.includes(fallback.getDay())) {
      fallback.setDate(fallback.getDate() + 1);
    }
    const y = fallback.getFullYear();
    const mo = String(fallback.getMonth() + 1).padStart(2, '0');
    const da = String(fallback.getDate()).padStart(2, '0');
    sessions.push({
      dateISO: `${y}-${mo}-${da}`,
      startTime: params.preferredStartTime || '19:00',
      durationMinutes: params.durationMinutes,
      timeZone: params.timeZone,
    });
  }

  return sessions;
}

export function getConfirmedBookingsForTeacher(teacherId: string): CalendarBusyInterval[] {
  const all = getPrivateLessonRequests();
  const busy: CalendarBusyInterval[] = [];
  all
    .filter((r) => r.teacherId === teacherId && (r.status === 'CONFIRMED' || r.status === 'PENDING_PAYMENT'))
    .forEach((r) => {
      (r.activeProposal?.proposedSessions || []).forEach((s) => {
        if (s.startISO && s.endISO) {
          busy.push({ start: s.startISO, end: s.endISO });
        }
      });
    });
  return busy;
}

export function generatePreliminaryPrivateProgram(params: {
  questionnaire: PrivateLessonQuestionnaireData;
  studentSnapshot: StudentProfileSnapshot;
  teacher: TeacherProfileConfig;
  requestedLessonCount?: number;
  requestedDurationMinutes?: number;
}): PrivateProgramProposal {
  const { questionnaire, studentSnapshot, teacher } = params;

  // Estimate realistic lesson count based on deadline & frequency (defaults to 4 sessions for ~1 month)
  const durationMinutes = params.requestedDurationMinutes || 60;
  let lessonCount = params.requestedLessonCount || 4;
  if (!params.requestedLessonCount && questionnaire.hasDeadline && questionnaire.deadlineDate) {
    const daysUntil = Math.max(
      7,
      Math.ceil((new Date(questionnaire.deadlineDate).getTime() - Date.now()) / (24 * 60 * 60 * 1000))
    );
    const weeksUntil = Math.max(1, Math.min(12, Math.floor(daysUntil / 7)));
    const perWeek = Math.max(1, Math.min(2, questionnaire.availableDays.length || 1));
    lessonCount = Math.max(2, Math.min(12, weeksUntil * (questionnaire.scheduleFlexibility === 'strict' ? 1 : perWeek)));
  }

  // Respect budget ceiling if provided
  if (
    !params.requestedLessonCount &&
    questionnaire.budgetUsd &&
    questionnaire.budgetUsd >= teacher.hourlyRateUsd
  ) {
    const maxAffordable = Math.floor(questionnaire.budgetUsd / (teacher.hourlyRateUsd * (durationMinutes / 60)));
    if (maxAffordable >= 1 && maxAffordable < lessonCount) {
      lessonCount = maxAffordable;
    }
  }

  const rawSlots = computeProposedSessionDates({
    availableDays: questionnaire.availableDays,
    preferredStartTime: questionnaire.preferredStartTime,
    deadlineDate: questionnaire.hasDeadline ? questionnaire.deadlineDate : undefined,
    desiredLessonCount: lessonCount,
    durationMinutes,
    timeZone: questionnaire.timeZone || teacher.timeZone,
  });

  const effectiveLessonCount = Math.max(1, rawSlots.length);
  const existingConfirmed = getConfirmedBookingsForTeacher(teacher.id);

  const availabilityCheck = evaluateProposedSessionsAvailability({
    proposedSessions: rawSlots,
    weeklyAvailability: teacher.weeklyAvailability,
    teacherTimeZone: teacher.timeZone,
    existingConfirmedSlots: existingConfirmed,
    googleCalendarBusyIntervals: teacher.cachedBusyIntervals || [],
    googleCalendarVerified: Boolean(teacher.googleCalendarConnected && teacher.googleCalendarLastSyncAt),
    deadlineDateISO: questionnaire.hasDeadline ? questionnaire.deadlineDate : undefined,
  });

  const weeksSpan = Math.max(1, Math.ceil(effectiveLessonCount / Math.max(1, questionnaire.availableDays.length || 1)));
  const voyagerPracticeHoursRecommended = Math.max(
    1,
    Math.round((questionnaire.weeklyIndependentPracticeHours || 2) * weeksSpan)
  );

  const quotation = calculatePrivateLessonQuotation({
    teacherHourlyRateUsd: teacher.hourlyRateUsd,
    lessonCount: effectiveLessonCount,
    lessonDurationMinutes: durationMinutes,
    membershipPlan: studentSnapshot.membershipPlan,
    applicablePrivateCreditsHours: questionnaire.applicablePrivateCreditsHours || 0,
    voyagerPracticeHoursRecommended,
    isPreliminary: true,
  });

  const skillsList = questionnaire.skillsToImprove.length > 0
    ? questionnaire.skillsToImprove.join(', ')
    : 'Speaking, listening comprehension & clarity';

  return {
    programDurationLabelEn: `${weeksSpan} ${weeksSpan === 1 ? 'week' : 'weeks'} (${effectiveLessonCount} private sessions)`,
    programDurationLabelEs: `${weeksSpan} ${weeksSpan === 1 ? 'semana' : 'semanas'} (${effectiveLessonCount} sesiones privadas)`,
    lessonCount: effectiveLessonCount,
    lessonDurationMinutes: durationMinutes,
    frequencyLabelEn: questionnaire.preferredFrequency || '1 session per week',
    frequencyLabelEs: questionnaire.preferredFrequency || '1 sesión por semana',
    learningObjectivesEn: [
      `Prepare directly for: ${questionnaire.mission}`,
      `Strengthen target skills: ${skillsList}`,
      `Build practical readiness for: ${questionnaire.targetSituations || questionnaire.expectedOutcome || 'real-world English communication'}`,
    ],
    learningObjectivesEs: [
      `Preparación directa para: ${questionnaire.mission}`,
      `Fortalecer habilidades clave: ${skillsList}`,
      `Desarrollar preparación práctica para: ${questionnaire.targetSituations || questionnaire.expectedOutcome || 'comunicación real en inglés'}`,
    ],
    proposedSessions: availabilityCheck.sessions,
    independentPracticeRecommendations: buildIndependentPracticePlan(questionnaire.mission),
    quotation,
    availabilityCheck,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. REQUEST PERSISTENCE, DUPLICATE PREVENTION & STATE TRANSITIONS
// ─────────────────────────────────────────────────────────────────────────────

export function getPrivateLessonRequests(): PrivateLessonRequest[] {
  try {
    const raw = localStorage.getItem(PRIVATE_REQUESTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}
  return [];
}

function saveRequestsLocal(requests: PrivateLessonRequest[]) {
  try {
    localStorage.setItem(PRIVATE_REQUESTS_STORAGE_KEY, JSON.stringify(requests));
    window.dispatchEvent(new CustomEvent('voyager_private_requests_updated', { detail: requests }));
  } catch (e) {}
}

async function persistRequestToFirestore(reqItem: PrivateLessonRequest): Promise<void> {
  if (!auth.currentUser) return;
  const path = `privateLessonRequests/${reqItem.id}`;
  try {
    await setDoc(doc(db, 'privateLessonRequests', reqItem.id), reqItem, { merge: true });
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, path);
    } catch (loggedErr) {
      console.warn('Saved private lesson request locally; Firestore sync note:', loggedErr);
    }
  }
}

export async function syncPrivateLessonRequestsFromFirestore(params?: {
  studentId?: string;
  teacherId?: string;
  isAdmin?: boolean;
}): Promise<PrivateLessonRequest[]> {
  const local = getPrivateLessonRequests();
  if (!auth.currentUser) return local;

  try {
    const colRef = collection(db, 'privateLessonRequests');
    let snap;
    if (params?.isAdmin) {
      snap = await getDocs(colRef);
    } else if (params?.teacherId) {
      snap = await getDocs(query(colRef, where('teacherId', '==', params.teacherId)));
    } else if (params?.studentId) {
      snap = await getDocs(query(colRef, where('studentId', '==', params.studentId)));
    } else {
      snap = await getDocs(query(colRef, where('studentId', '==', auth.currentUser.uid)));
    }

    const mergedMap = new Map<string, PrivateLessonRequest>();
    local.forEach((r) => mergedMap.set(r.id, r));
    snap.docs.forEach((d) => {
      const data = d.data() as PrivateLessonRequest;
      const existing = mergedMap.get(data.id);
      if (!existing || new Date(data.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
        mergedMap.set(data.id, data);
      }
    });

    const merged = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    saveRequestsLocal(merged);
    return merged;
  } catch (err) {
    console.warn('Firestore privateLessonRequests sync fallback to local cache:', err);
    return local;
  }
}

export async function createPrivateLessonRequest(params: {
  studentSnapshot: StudentProfileSnapshot;
  teacher: TeacherProfileConfig;
  questionnaire: PrivateLessonQuestionnaireData;
  preliminaryProgram: PrivateProgramProposal;
}): Promise<PrivateLessonRequest> {
  const now = new Date().toISOString();
  const id = `plr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const reqItem: PrivateLessonRequest = {
    id,
    studentId: params.studentSnapshot.studentId,
    studentName: params.studentSnapshot.studentName,
    studentEmail: params.studentSnapshot.studentEmail,
    teacherId: params.teacher.id,
    teacherName: params.teacher.name,
    status: 'IN_TEACHER_REVIEW',
    studentSnapshot: params.studentSnapshot,
    questionnaire: params.questionnaire,
    preliminaryProgram: params.preliminaryProgram,
    activeProposal: params.preliminaryProgram,
    calendarSyncStatus: 'not_synced',
    history: [
      {
        id: `hist-${Date.now()}-1`,
        timestamp: now,
        actor: 'student',
        actorName: params.studentSnapshot.studentName,
        action: 'Submitted private lesson request',
        statusAfter: 'REQUEST_RECEIVED',
        note: params.questionnaire.mission,
      },
      {
        id: `hist-${Date.now()}-2`,
        timestamp: now,
        actor: 'voyager',
        actorName: 'USA Voyager',
        action: `Sent academic & logistical briefing to ${params.teacher.name} for review`,
        statusAfter: 'IN_TEACHER_REVIEW',
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  const all = [reqItem, ...getPrivateLessonRequests()];
  saveRequestsLocal(all);
  await persistRequestToFirestore(reqItem);
  return reqItem;
}

export async function teacherUpdateAndSendProposal(params: {
  requestId: string;
  teacherName: string;
  updatedProposal: PrivateProgramProposal;
  decision: 'APPROVE_PROPOSAL' | 'SUGGEST_CHANGES' | 'DECLINE';
  teacherNote?: string;
}): Promise<PrivateLessonRequest | null> {
  const all = getPrivateLessonRequests();
  const idx = all.findIndex((r) => r.id === params.requestId);
  if (idx === -1) return null;

  const existing = all[idx];
  const now = new Date().toISOString();
  const nextStatus: PrivateLessonRequestStatus =
    params.decision === 'APPROVE_PROPOSAL'
      ? 'PROPOSAL_AVAILABLE'
      : params.decision === 'SUGGEST_CHANGES'
      ? 'IN_NEGOTIATION'
      : 'DECLINED';

  const finalizedProposal: PrivateProgramProposal = {
    ...params.updatedProposal,
    teacherAcademicNotes: params.teacherNote ?? params.updatedProposal.teacherAcademicNotes,
    quotation: {
      ...params.updatedProposal.quotation,
      isPreliminary: params.decision !== 'APPROVE_PROPOSAL',
    },
  };

  const updated: PrivateLessonRequest = {
    ...existing,
    status: nextStatus,
    activeProposal: finalizedProposal,
    teacherApprovedAt: params.decision === 'APPROVE_PROPOSAL' ? now : existing.teacherApprovedAt,
    history: [
      ...existing.history,
      {
        id: `hist-${Date.now()}`,
        timestamp: now,
        actor: 'teacher',
        actorName: params.teacherName,
        action:
          params.decision === 'APPROVE_PROPOSAL'
            ? 'Teacher approved personalized program & quotation'
            : params.decision === 'SUGGEST_CHANGES'
            ? 'Teacher proposed schedule/program adjustments'
            : 'Teacher declined request',
        statusAfter: nextStatus,
        note: params.teacherNote,
      },
    ],
    updatedAt: now,
  };

  const nextAll = [...all];
  nextAll[idx] = updated;
  saveRequestsLocal(nextAll);
  await persistRequestToFirestore(updated);
  return updated;
}

export async function studentRespondToProposal(params: {
  requestId: string;
  studentName: string;
  action: 'ACCEPT' | 'REQUEST_MODIFICATIONS' | 'DECLINE';
  note?: string;
}): Promise<{
  request: PrivateLessonRequest | null;
  availabilityReverified?: AvailabilityEvaluationResult;
  blockedReason?: string;
}> {
  const all = getPrivateLessonRequests();
  const idx = all.findIndex((r) => r.id === params.requestId);
  if (idx === -1) return { request: null };

  const existing = all[idx];
  const now = new Date().toISOString();

  // Prevent duplicate payment or duplicate confirmation
  if (params.action === 'ACCEPT' && (existing.status === 'CONFIRMED' || existing.paymentTransactionId)) {
    return {
      request: existing,
      blockedReason: 'This proposal is already confirmed and paid.',
    };
  }

  let availabilityReverified: AvailabilityEvaluationResult | undefined;
  if (params.action === 'ACCEPT') {
    const teacher = getTeacherProfileById(existing.teacherId);
    const otherBookings = getPrivateLessonRequests()
      .filter(
        (r) =>
          r.id !== existing.id &&
          r.teacherId === existing.teacherId &&
          (r.status === 'CONFIRMED' || r.status === 'PENDING_PAYMENT')
      )
      .flatMap((r) =>
        (r.activeProposal?.proposedSessions || []).map((s) => ({ start: s.startISO, end: s.endISO }))
      );

    availabilityReverified = evaluateProposedSessionsAvailability({
      proposedSessions: existing.activeProposal.proposedSessions.map((s) => ({
        id: s.id,
        dateISO: s.dateISO,
        startTime: s.startTime,
        durationMinutes: existing.activeProposal.lessonDurationMinutes,
        timeZone: s.timeZone,
      })),
      weeklyAvailability: teacher.weeklyAvailability,
      teacherTimeZone: teacher.timeZone,
      existingConfirmedSlots: otherBookings,
      googleCalendarBusyIntervals: teacher.cachedBusyIntervals || [],
      googleCalendarVerified: Boolean(teacher.googleCalendarConnected && teacher.googleCalendarLastSyncAt),
      deadlineDateISO: existing.questionnaire.deadlineDate,
    });

    if (availabilityReverified.hasConflicts) {
      return {
        request: existing,
        availabilityReverified,
        blockedReason:
          'One or more proposed dates now conflict with updated teacher availability. Please request schedule modifications.',
      };
    }
  }

  const nextStatus: PrivateLessonRequestStatus =
    params.action === 'ACCEPT'
      ? existing.activeProposal.quotation.additionalInvestmentUsd > 0
        ? 'PENDING_PAYMENT'
        : 'CONFIRMED'
      : params.action === 'REQUEST_MODIFICATIONS'
      ? 'IN_NEGOTIATION'
      : 'DECLINED';

  const updated: PrivateLessonRequest = {
    ...existing,
    status: nextStatus,
    studentAcceptedAt: params.action === 'ACCEPT' ? now : existing.studentAcceptedAt,
    studentModificationNote: params.action === 'REQUEST_MODIFICATIONS' ? params.note : existing.studentModificationNote,
    activeProposal: availabilityReverified
      ? {
          ...existing.activeProposal,
          availabilityCheck: availabilityReverified,
          proposedSessions: availabilityReverified.sessions,
        }
      : existing.activeProposal,
    history: [
      ...existing.history,
      {
        id: `hist-${Date.now()}`,
        timestamp: now,
        actor: 'student',
        actorName: params.studentName,
        action:
          params.action === 'ACCEPT'
            ? nextStatus === 'PENDING_PAYMENT'
              ? 'Student accepted proposal — awaiting payment'
              : 'Student accepted proposal — confirmed with credits'
            : params.action === 'REQUEST_MODIFICATIONS'
            ? 'Student requested modifications'
            : 'Student declined proposal',
        statusAfter: nextStatus,
        note: params.note,
      },
    ],
    updatedAt: now,
  };

  const nextAll = [...all];
  nextAll[idx] = updated;
  saveRequestsLocal(nextAll);
  await persistRequestToFirestore(updated);
  return { request: updated, availabilityReverified };
}

export async function finalizePrivateLessonPaymentAndStatus(params: {
  requestId: string;
  paymentTransactionId: string;
  paidAmountUsd: number;
  calendarSyncStatus: 'not_synced' | 'synced' | 'requires_manual_calendar_sync';
  calendarSyncMessage?: string;
  googleCalendarEventIds?: string[];
}): Promise<PrivateLessonRequest | null> {
  const all = getPrivateLessonRequests();
  const idx = all.findIndex((r) => r.id === params.requestId);
  if (idx === -1) return null;

  const existing = all[idx];
  // Guard against duplicate charge/confirmation
  if (existing.paymentTransactionId && existing.status === 'CONFIRMED') {
    return existing;
  }

  const now = new Date().toISOString();
  const updated: PrivateLessonRequest = {
    ...existing,
    status: 'CONFIRMED',
    paymentTransactionId: params.paymentTransactionId,
    paidAmountUsd: params.paidAmountUsd,
    calendarSyncStatus: params.calendarSyncStatus,
    calendarSyncMessage: params.calendarSyncMessage,
    googleCalendarEventIds: params.googleCalendarEventIds || existing.googleCalendarEventIds,
    history: [
      ...existing.history,
      {
        id: `hist-${Date.now()}`,
        timestamp: now,
        actor: 'student',
        actorName: existing.studentName,
        action: `Payment authorized ($${params.paidAmountUsd.toFixed(2)} USD · ${params.paymentTransactionId}) — reservation confirmed`,
        statusAfter: 'CONFIRMED',
        note: params.calendarSyncMessage,
      },
    ],
    updatedAt: now,
  };

  const nextAll = [...all];
  nextAll[idx] = updated;
  saveRequestsLocal(nextAll);
  await persistRequestToFirestore(updated);
  return updated;
}

export async function updatePrivateLessonStatus(params: {
  requestId: string;
  nextStatus: PrivateLessonRequestStatus;
  actor: 'student' | 'teacher';
  actorName: string;
  note?: string;
}): Promise<PrivateLessonRequest | null> {
  const all = getPrivateLessonRequests();
  const idx = all.findIndex((r) => r.id === params.requestId);
  if (idx === -1) return null;

  const existing = all[idx];
  const now = new Date().toISOString();
  const updated: PrivateLessonRequest = {
    ...existing,
    status: params.nextStatus,
    history: [
      ...existing.history,
      {
        id: `hist-${Date.now()}`,
        timestamp: now,
        actor: params.actor,
        actorName: params.actorName,
        action: `Status updated to ${PRIVATE_REQUEST_STATUS_LABELS[params.nextStatus].EN}`,
        statusAfter: params.nextStatus,
        note: params.note,
      },
    ],
    updatedAt: now,
  };

  const nextAll = [...all];
  nextAll[idx] = updated;
  saveRequestsLocal(nextAll);
  await persistRequestToFirestore(updated);
  return updated;
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. NON-BILLABLE CONVERSATIONAL VOICE PROMPT BUILDERS
// ─────────────────────────────────────────────────────────────────────────────

export function buildPrivateLessonsIntroPrompt(
  teacher: TeacherProfileConfig,
  lang: 'EN' | 'ES'
): string {
  if (lang === 'EN') {
    return `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[LESSON_INTRODUCTION: private-teacher-lessons]
[PRIVATE_LESSON_COORDINATION: INTRO]
As USA Voyager, give a brief, warm 20–30 second spoken introduction to "Private Lessons with a Teacher".
Do NOT read bullet points mechanically. Explain naturally:
- Voyager helps students accomplish real missions (like job interviews, presentations, or fluency goals) by combining human teacher instruction with AI-assisted independent practice.
- Our initial lead teacher is ${teacher.name} (configured rate: $${teacher.hourlyRateUsd} USD per hour).
- Clicking "Start" begins a relaxed, one-question-at-a-time consultation so Voyager can design a realistic personalized program, check availability, calculate a preliminary quotation, and send it to ${teacher.name} for approval.
- Exploring or planning private lessons NEVER deducts monthly Voyager learning minutes and NEVER commits a charge until both teacher and student approve.
Invite the student to ask any questions about ${teacher.name}, pricing, or how the program works.
MANDATORY: Speak aloud in your official Voyager voice only.`;
  }

  return `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[LESSON_INTRODUCTION: private-teacher-lessons]
[PRIVATE_LESSON_COORDINATION: INTRO]
Como USA Voyager, ofrece una introducción hablada breve y cálida (20 a 30 segundos) sobre "Clases privadas con un docente".
NO leas mecánicamente una lista. Explica de forma natural:
- Voyager ayuda a los estudiantes a cumplir misiones concretas (como una entrevista laboral, una presentación o mejorar su fluidez) combinando la guía personalizada de un docente humano con práctica independiente junto a Voyager.
- Nuestra docente inicial es ${teacher.name} (tarifa configurada: $${teacher.hourlyRateUsd} USD por hora).
- Al iniciar, conversaremos paso a paso (una pregunta a la vez) para diseñar un programa realista a su medida, verificar disponibilidad, preparar una cotización preliminar y enviarla a ${teacher.name} para su revisión y aprobación.
- Explorar, cotizar o coordinar clases privadas NUNCA descuenta minutos mensuales de Voyager ni realiza cobros hasta que tanto la docente como el estudiante aprueben la propuesta.
Invita amablemente al estudiante a hacer cualquier pregunta sobre ${teacher.name}, tarifas o cómo funciona el proceso.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;
}

export function buildPrivateQuestionnaireStepPrompt(params: {
  step: 'academic' | 'logistical' | 'commercial' | 'review';
  studentSnapshot: StudentProfileSnapshot;
  teacher: TeacherProfileConfig;
  lang: 'EN' | 'ES';
  currentMission?: string;
}): string {
  const { step, studentSnapshot, teacher, lang, currentMission } = params;
  const knownSummary = `${studentSnapshot.studentName}, CEFR ${studentSnapshot.estimatedCefrLevel}, plan ${studentSnapshot.membershipPlan}${studentSnapshot.learningGoal ? `, goal: ${studentSnapshot.learningGoal}` : ''}`;

  if (lang === 'EN') {
    const stepGuide =
      step === 'academic'
        ? 'Ask ONE natural opening question to understand their primary mission (e.g., job interview, presentation, or specific situation they need to prepare for) and what outcome they hope to achieve. Acknowledge what we already know from their profile without making them repeat it.'
        : step === 'logistical'
        ? `Great — now ask ONE concise logistical question about their deadline, preferred days/hours, time zone, and schedule flexibility for meeting with ${teacher.name}.`
        : step === 'commercial'
        ? `Now ask ONE clear, zero-pressure question about whether they have a target budget in mind, reminding them that ${teacher.name}'s configured rate is $${teacher.hourlyRateUsd} USD/hour and every quotation stays preliminary until ${teacher.name} reviews and approves it.`
        : `Briefly summarize the preliminary personalized learning program we prepared for "${currentMission || 'their mission'}" with ${teacher.name}, clearly noting that Voyager never guarantees a specific CEFR level within a fixed window and that ${teacher.name} has final approval over schedule and quotation. Invite any follow-up questions.`;

    return `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[PRIVATE_TEACHER_QUESTIONNAIRE: ${step.toUpperCase()}]
As USA Voyager, guide the student warmly through step "${step}" of designing a personalized private learning program with ${teacher.name}.
Existing student profile context (do not ask them to repeat unless confirming): ${knownSummary}.
Task: ${stepGuide}
Keep it natural, concise (2–3 sentences), ask only ONE question at a time, and let them ask follow-up questions freely without losing their place.
MANDATORY: Speak aloud in your official Voyager voice only.`;
  }

  const stepGuideEs =
    step === 'academic'
      ? 'Haz UNA sola pregunta natural para entender su misión principal (por ejemplo, una entrevista laboral en inglés, una presentación o una situación concreta) y qué resultado espera lograr. Reconoce brevemente lo que ya sabemos de su perfil para no hacerlo repetir información.'
      : step === 'logistical'
      ? `Ahora haz UNA pregunta clara sobre logística: si tiene una fecha límite específica, qué días y horarios le convienen, su zona horaria y qué flexibilidad tiene para reunirse con ${teacher.name}.`
      : step === 'commercial'
      ? `Ahora haz UNA pregunta amable y sin presión sobre si tiene un presupuesto en mente, recordándole que la tarifa configurada de ${teacher.name} es de $${teacher.hourlyRateUsd} USD por hora y que toda cotización es preliminar hasta que ${teacher.name} la revise y apruebe.`
      : `Resume brevemente el programa preliminar personalizado que preparamos para "${currentMission || 'su misión'}" junto a ${teacher.name}, aclarando con honestidad que no se garantiza un nivel específico en un plazo fijo y que ${teacher.name} tiene la aprobación final del programa, horario y cotización. Invítalo a hacer cualquier pregunta.`;

  return `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[PRIVATE_TEACHER_QUESTIONNAIRE: ${step.toUpperCase()}]
Como USA Voyager, guía al estudiante con calidez en la etapa "${step}" para diseñar un programa personalizado de clases privadas con ${teacher.name}.
Contexto ya disponible en el perfil (no le pidas repetirlo salvo para confirmar): ${knownSummary}.
Instrucción: ${stepGuideEs}
Mantén una conversación natural y breve (2 a 3 oraciones), haz UNA sola pregunta a la vez y permite preguntas de seguimiento en cualquier momento sin reiniciar el proceso.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;
}

export function buildProposalReviewVoicePrompt(
  reqItem: PrivateLessonRequest,
  lang: 'EN' | 'ES'
): string {
  const q = reqItem.activeProposal.quotation;
  const sessionsText = reqItem.activeProposal.proposedSessions
    .map((s) => `${s.dateISO} ${s.startTime} (${s.timeZone})`)
    .join(', ');

  if (lang === 'EN') {
    return `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[PRIVATE_LESSON_COORDINATION: PROPOSAL_REVIEW]
As USA Voyager, explain "Your Personalized Proposal" ("Tu propuesta personalizada") from ${reqItem.teacherName} clearly and warmly:
- Mission: ${reqItem.questionnaire.mission}
- Program: ${q.lessonCount} private lessons of ${q.lessonDurationMinutes} minutes (${q.totalPrivateHours} hours total).
- Proposed schedule: ${sessionsText || 'Pending schedule selection'}.
- Quotation: ${q.includedPrivateHours}h included credits, ${q.additionalPaidHours}h additional paid at $${q.teacherHourlyRateUsd} USD/hr = $${q.additionalInvestmentUsd} USD total additional investment.
- Teacher notes: ${reqItem.activeProposal.teacherAcademicNotes || 'Standard personalized preparation'}.
Remind them they can Accept the proposal, Request modifications, or Decline, and invite any follow-up questions. Never commit the teacher to new dates or discounts independently.
MANDATORY: Speak aloud in your official Voyager voice only.`;
  }

  return `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[PRIVATE_LESSON_COORDINATION: PROPOSAL_REVIEW]
Como USA Voyager, explica con claridad y calidez "Tu propuesta personalizada" preparada por ${reqItem.teacherName}:
- Misión: ${reqItem.questionnaire.mission}
- Programa: ${q.lessonCount} clases privadas de ${q.lessonDurationMinutes} minutos (${q.totalPrivateHours} horas en total).
- Horarios propuestos: ${sessionsText || 'Pendiente de confirmar fechas'}.
- Cotización: ${q.includedPrivateHours}h cubiertas por créditos, ${q.additionalPaidHours}h adicionales a $${q.teacherHourlyRateUsd} USD/hora = $${q.additionalInvestmentUsd} USD de inversión adicional.
- Notas de la docente: ${reqItem.activeProposal.teacherAcademicNotes || 'Preparación personalizada combinada con práctica en Voyager'}.
Recuérdale que puede Aceptar propuesta, Solicitar modificaciones o Rechazar propuesta, e invítalo a hacer cualquier pregunta. Nunca comprometas a la docente a cambios de horario o descuentos sin su aprobación.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;
}
