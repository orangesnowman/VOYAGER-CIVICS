/**
 * USA Voyager — Optional Guided First Tour Engine (Student, Teacher, Institutional Admin)
 * + Offline Teacher-Student Scheduling Prototype Fixtures & Alejandra Readiness Checklist
 *
 * Governance Guarantees:
 *  - Optional, calm, interruptible tour offered after authorized onboarding in Charla.
 *  - NEVER repeats automatically once completed or skipped unless explicitly requested
 *    (e.g. "dame un recorrido de Voyager" / "give me a tour of Voyager").
 *  - Adapts strictly to age, parental consent, and verified server role:
 *    - Student minor or non-commercial learner: omits Membership/Calculator stop completely.
 *    - Teacher tour: covers teacher-only workspace (never admin/global screens).
 *    - Institutional Admin tour: strictly scoped to own institution (zero global/cross-tenant access).
 *  - Resets cleanly on logout or account/role switch.
 *  - NEVER activates purchases, trials, billing, OAuth events, emails, or real accounts.
 */

import type { ExtendedVoiceSection, NavigationRole } from './VoyagerSemanticNavigation.js';

export interface GuidedTourStop {
  id: string;
  section: ExtendedVoiceSection;
  titleEs: string;
  titleEn: string;
  actionExplanationEs: string;
  actionExplanationEn: string;
  inviteQuestionEs: string;
  inviteQuestionEn: string;
}

export interface GuidedTourCallerContext {
  accountId: string;
  role: NavigationRole;
  isAdultVerified: boolean;
  isMinor?: boolean;
  inCommercialContext?: boolean;
  institutionId?: string | null;
  lang?: 'EN' | 'ES';
}

export type GuidedTourStatus = 'idle' | 'active' | 'paused' | 'completed' | 'skipped';

export interface GuidedTourState {
  accountId: string;
  role: NavigationRole;
  status: GuidedTourStatus;
  currentIndex: number;
  stops: readonly GuidedTourStop[];
  lastQuestionText?: string;
  completedOrSkippedAccounts: Record<string, 'completed' | 'skipped'>;
}

const STUDENT_CORE_STOPS: readonly GuidedTourStop[] = [
  {
    id: 'student-profile',
    section: 'personal',
    titleEs: 'Tu Perfil y Datos',
    titleEn: 'Your Profile & Details',
    actionExplanationEs:
      'Aquí ves tu información personal, intereses y disponibilidad. Puedes tocar el icono de editar en cualquier momento para actualizar tus metas.',
    actionExplanationEn:
      'Here you can see your personal details, interests, and availability. Tap the edit icon anytime to update your goals.',
    inviteQuestionEs: '¿Tienes alguna pregunta sobre tu perfil o pasamos al siguiente punto?',
    inviteQuestionEn: 'Do you have any question about your profile, or shall we continue?',
  },
  {
    id: 'student-analysis',
    section: 'analysis_suggestions',
    titleEs: 'Análisis y Sugerencias',
    titleEn: 'Analysis & Suggestions',
    actionExplanationEs:
      'En Análisis y Sugerencias revisas tu avance real y encuentras prácticas recomendadas según tus intereses.',
    actionExplanationEn:
      'In Analysis & Suggestions you review real progress and find recommended practice matched to your interests.',
    inviteQuestionEs: '¿Quieres preguntarme algo aquí o continuamos?',
    inviteQuestionEn: 'Would you like to ask anything here, or continue?',
  },
  {
    id: 'student-lessons',
    section: 'lessons_assigned',
    titleEs: 'Tus Lecciones',
    titleEn: 'Your Lessons',
    actionExplanationEs:
      'Aquí se organizan tus lecciones Asignadas, En proceso y Completadas. Con un clic abres cualquiera para practicar conmigo.',
    actionExplanationEn:
      'Here your Assigned, In Progress, and Completed lessons stay organized. Click any card to practice with me.',
    inviteQuestionEs: '¿Alguna duda sobre cómo abrir una lección?',
    inviteQuestionEn: 'Any question about starting a lesson?',
  },
  {
    id: 'student-certificates',
    section: 'certificates',
    titleEs: 'Certificados',
    titleEn: 'Certificates',
    actionExplanationEs:
      'En Certificados ves cuánto avanzas en cada meta y podrás descargar tus constancias al completarlas.',
    actionExplanationEn:
      'In Certificates you track progress toward each milestone and download certificates as you complete them.',
    inviteQuestionEs: '¿Seguimos al calendario?',
    inviteQuestionEn: 'Shall we check the calendar next?',
  },
  {
    id: 'student-calendar',
    section: 'calendar',
    titleEs: 'Calendario',
    titleEn: 'Calendar',
    actionExplanationEs:
      'Tu Calendario muestra tus actividades, clases y recordatorios para mantener un ritmo cómodo sin presión.',
    actionExplanationEn:
      'Your Calendar shows your activities, classes, and study reminders to keep a steady, pressure-free rhythm.',
    inviteQuestionEs: '¿Quieres ver cómo funciona la Charla en vivo?',
    inviteQuestionEn: 'Ready to see how live Charla works?',
  },
  {
    id: 'student-chat',
    section: 'chat',
    titleEs: 'Charla con Voyager',
    titleEn: 'Live Chat with Voyager',
    actionExplanationEs:
      'Aquí en Charla practicamos inglés juntos por texto o voz cuando tú decidas iniciar, siempre a tu ritmo.',
    actionExplanationEn:
      'Here in Charla we practice English together by text or voice whenever you choose, always at your pace.',
    inviteQuestionEs: '¿Tienes alguna pregunta para cerrar este recorrido?',
    inviteQuestionEn: 'Do you have any question as we wrap up this tour?',
  },
];

const STUDENT_ADULT_COMMERCIAL_STOP: GuidedTourStop = {
  id: 'student-membership',
  section: 'payments',
  titleEs: 'Membresía Flexible (Solo Adulto)',
  titleEn: 'Flexible Membership (Adults Only)',
  actionExplanationEs:
    'Como adulto autorizado, aquí puedes explorar la calculadora flexible según tu tiempo y presupuesto; nada se cobra ni activa sin tu confirmación expresa.',
  actionExplanationEn:
    'As an authorized adult, here you can explore the flexible calculator based on your time and budget; nothing is charged or activated without your explicit confirmation.',
  inviteQuestionEs: '¿Tienes alguna duda sobre las palancas o damos por terminado el recorrido?',
  inviteQuestionEn: 'Any question about the levers, or shall we finish the tour?',
};

const TEACHER_TOUR_STOPS: readonly GuidedTourStop[] = [
  {
    id: 'teacher-profile',
    section: 'teacher_profile',
    titleEs: 'Perfil y Especialidades',
    titleEn: 'Profile & Specialties',
    actionExplanationEs:
      'Aquí configuras tu perfil profesional y especialidades para que los estudiantes conozcan tu enfoque.',
    actionExplanationEn:
      'Here you maintain your professional profile and specialties so learners know your teaching focus.',
    inviteQuestionEs: '¿Alguna pregunta sobre tu perfil docente?',
    inviteQuestionEn: 'Any question about your teacher profile?',
  },
  {
    id: 'teacher-availability',
    section: 'teacher_availability',
    titleEs: 'Horarios y Disponibilidad',
    titleEn: 'Schedule & Availability',
    actionExplanationEs:
      'Aquí defines tus ventanas reales de disponibilidad para clases grupales e individuales sin dobles reservas.',
    actionExplanationEn:
      'Here you set your real availability windows for group and private classes without double booking.',
    inviteQuestionEs: '¿Pasamos a tus estudiantes asignados?',
    inviteQuestionEn: 'Shall we check your assigned students next?',
  },
  {
    id: 'teacher-students',
    section: 'teacher_students',
    titleEs: 'Estudiantes Asignados',
    titleEn: 'Assigned Students',
    actionExplanationEs:
      'Aquí ves exclusivamente a los alumnos asignados a ti, respetando privacidad total.',
    actionExplanationEn:
      'Here you see exclusively learners assigned to you, preserving strict privacy.',
    inviteQuestionEs: '¿Quieres revisar cómo asignar lecciones y tareas?',
    inviteQuestionEn: 'Ready to inspect lessons and homework?',
  },
  {
    id: 'teacher-homework',
    section: 'teacher_student_homework',
    titleEs: 'Lecciones y Tareas',
    titleEn: 'Lessons & Homework',
    actionExplanationEs:
      'Desde el expediente asignas lecciones o revisas actividades pendientes del estudiante.',
    actionExplanationEn:
      'From the student record you assign lessons or review pending activities.',
    inviteQuestionEs: '¿Continuamos a evaluación y progreso?',
    inviteQuestionEn: 'Continue to assessment and progress?',
  },
  {
    id: 'teacher-metrics',
    section: 'teacher_student_metrics',
    titleEs: 'Evaluación y Progreso',
    titleEn: 'Assessment & Progress',
    actionExplanationEs:
      'Aquí evalúas evidencia real por habilidad y cualquier ajuste docente queda registrado de forma auditable.',
    actionExplanationEn:
      'Here you evaluate real per-skill evidence and every teacher adjustment keeps an auditable history.',
    inviteQuestionEs: '¿Revisamos las recomendaciones de IA?',
    inviteQuestionEn: 'Shall we look at AI recommendations next?',
  },
  {
    id: 'teacher-ai-recs',
    section: 'teacher_student_plan',
    titleEs: 'Recomendaciones IA',
    titleEn: 'AI Recommendations',
    actionExplanationEs:
      'Voyager propone borradores de práctica y tú decides qué adaptar según edad, nivel, metas e intereses.',
    actionExplanationEn:
      'Voyager proposes practice drafts and you decide how to adapt them by age, level, goals, and interests.',
    inviteQuestionEs: '¿Vemos Mensajes y Calendario?',
    inviteQuestionEn: 'Shall we view Messages and Calendar?',
  },
  {
    id: 'teacher-messaging',
    section: 'messaging',
    titleEs: 'Mensajes',
    titleEn: 'Messages',
    actionExplanationEs:
      'En Mensajes coordinas dudas y propuestas de horario directamente con tus estudiantes.',
    actionExplanationEn:
      'In Messages you coordinate questions and schedule proposals directly with your students.',
    inviteQuestionEs: '¿Pasamos al Calendario para cerrar?',
    inviteQuestionEn: 'Shall we open the Calendar to wrap up?',
  },
  {
    id: 'teacher-calendar',
    section: 'calendar',
    titleEs: 'Calendario',
    titleEn: 'Calendar',
    actionExplanationEs:
      'Tu Calendario reúne las clases confirmadas y propuestas pendientes de tu confirmación docente.',
    actionExplanationEn:
      'Your Calendar brings together confirmed classes and proposals waiting for your teacher confirmation.',
    inviteQuestionEs: '¿Tienes alguna pregunta final sobre el portal docente?',
    inviteQuestionEn: 'Any final question about the teacher portal?',
  },
];

const INSTITUTIONAL_ADMIN_TOUR_STOPS: readonly GuidedTourStop[] = [
  {
    id: 'admin-institution',
    section: 'admin_overview',
    titleEs: 'Tu Institución',
    titleEn: 'Your Institution',
    actionExplanationEs:
      'Esta vista muestra únicamente el panorama de tu institución asignada, con aislamiento estricto frente a datos globales o ajenos.',
    actionExplanationEn:
      'This view shows strictly your assigned institution’s overview, isolated from global or other institutions’ data.',
    inviteQuestionEs: '¿Pasamos a las métricas e infografías?',
    inviteQuestionEn: 'Shall we view metrics and infographics next?',
  },
  {
    id: 'admin-metrics',
    section: 'admin_infographics',
    titleEs: 'Métricas e Infografías Autorizadas',
    titleEn: 'Authorized Metrics & Infographics',
    actionExplanationEs:
      'Aquí exploras los 7 gráficos circulares de tu institución (procedencia, modalidades, género y edades) o su vista demo.',
    actionExplanationEn:
      'Here you explore your institution’s 7 circular infographics (origin, modalities, gender, and ages) or their demo preview.',
    inviteQuestionEs: '¿Revisamos el equipo docente?',
    inviteQuestionEn: 'Shall we check the teaching team next?',
  },
  {
    id: 'admin-team',
    section: 'admin_teachers',
    titleEs: 'Equipo Docente',
    titleEn: 'Teaching Team',
    actionExplanationEs:
      'Aquí supervisas al equipo docente autorizado dentro de tu institución.',
    actionExplanationEn:
      'Here you oversee the authorized teaching team inside your institution.',
    inviteQuestionEs: '¿Vemos clases y operaciones?',
    inviteQuestionEn: 'Shall we check classes and operations?',
  },
  {
    id: 'admin-ops',
    section: 'admin_classes',
    titleEs: 'Operaciones y Clases',
    titleEn: 'Operations & Classes',
    actionExplanationEs:
      'En Clases y Operaciones revisas las actividades autorizadas de tu institución sin afectar ni consultar otras organizaciones.',
    actionExplanationEn:
      'In Classes & Operations you monitor your institution’s authorized activities without affecting or viewing other organizations.',
    inviteQuestionEs: '¿Tienes alguna pregunta final sobre tu panel institucional?',
    inviteQuestionEn: 'Any final question about your institutional dashboard?',
  },
];

export function buildTourStopsForCaller(caller: GuidedTourCallerContext): readonly GuidedTourStop[] {
  if (caller.role === 'teacher') return TEACHER_TOUR_STOPS;
  if (caller.role === 'admin' || caller.role === 'owner') return INSTITUTIONAL_ADMIN_TOUR_STOPS;

  const includeCommercialStop =
    caller.isAdultVerified === true &&
    caller.isMinor !== true &&
    caller.inCommercialContext === true;

  return includeCommercialStop
    ? [...STUDENT_CORE_STOPS, STUDENT_ADULT_COMMERCIAL_STOP]
    : STUDENT_CORE_STOPS;
}

export function isExplicitTourReopenRequest(utterance: string): boolean {
  const norm = String(utterance || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  return /\b(dame un recorrido|recorrido de voyager|tour de voyager|enseñame voyager|ensename voyager|give me a tour|voyager tour|guided tour|show me around)\b/.test(
    norm
  );
}

export class VoyagerGuidedTourController {
  private state: GuidedTourState;

  constructor(caller: GuidedTourCallerContext) {
    this.state = {
      accountId: caller.accountId,
      role: caller.role,
      status: 'idle',
      currentIndex: 0,
      stops: buildTourStopsForCaller(caller),
      completedOrSkippedAccounts: {},
    };
  }

  private scopeKey(accountId: string, role: NavigationRole): string {
    return `${accountId}::${role}`;
  }

  getState(): Readonly<GuidedTourState> {
    return { ...this.state };
  }

  getCurrentStop(): GuidedTourStop | null {
    if (this.state.status !== 'active' && this.state.status !== 'paused') return null;
    return this.state.stops[this.state.currentIndex] ?? null;
  }

  /**
   * Offer the optional first tour right after authorized onboarding ONLY if this
   * account+role has not already completed or skipped it.
   */
  shouldOfferInitialTour(caller: GuidedTourCallerContext): boolean {
    const key = this.scopeKey(caller.accountId, caller.role);
    return !this.state.completedOrSkippedAccounts[key];
  }

  start(caller: GuidedTourCallerContext, options?: { explicitReopen?: boolean }): GuidedTourStop | null {
    const key = this.scopeKey(caller.accountId, caller.role);
    if (!options?.explicitReopen && this.state.completedOrSkippedAccounts[key]) {
      return null;
    }
    const stops = buildTourStopsForCaller(caller);
    this.state = {
      ...this.state,
      accountId: caller.accountId,
      role: caller.role,
      status: 'active',
      currentIndex: 0,
      stops,
      lastQuestionText: undefined,
    };
    return this.getCurrentStop();
  }

  pauseForQuestion(questionText: string): GuidedTourStop | null {
    if (this.state.status !== 'active') return this.getCurrentStop();
    this.state = {
      ...this.state,
      status: 'paused',
      lastQuestionText: questionText,
    };
    return this.getCurrentStop();
  }

  resume(): GuidedTourStop | null {
    if (this.state.status !== 'paused') return this.getCurrentStop();
    this.state = { ...this.state, status: 'active' };
    return this.getCurrentStop();
  }

  next(): GuidedTourStop | null {
    if (this.state.status !== 'active' && this.state.status !== 'paused') return null;
    if (this.state.currentIndex + 1 >= this.state.stops.length) {
      this.finish();
      return null;
    }
    this.state = {
      ...this.state,
      status: 'active',
      currentIndex: this.state.currentIndex + 1,
    };
    return this.getCurrentStop();
  }

  back(): GuidedTourStop | null {
    if (this.state.status !== 'active' && this.state.status !== 'paused') return null;
    this.state = {
      ...this.state,
      status: 'active',
      currentIndex: Math.max(0, this.state.currentIndex - 1),
    };
    return this.getCurrentStop();
  }

  skip(): void {
    const key = this.scopeKey(this.state.accountId, this.state.role);
    this.state = {
      ...this.state,
      status: 'skipped',
      completedOrSkippedAccounts: {
        ...this.state.completedOrSkippedAccounts,
        [key]: 'skipped',
      },
    };
  }

  finish(): void {
    const key = this.scopeKey(this.state.accountId, this.state.role);
    this.state = {
      ...this.state,
      status: 'completed',
      completedOrSkippedAccounts: {
        ...this.state.completedOrSkippedAccounts,
        [key]: 'completed',
      },
    };
  }

  /**
   * Cleanly resets active tour state on logout or account/role switch without leaking
   * stops or progress across accounts or roles.
   */
  handleAccountOrRoleSwitch(nextCaller: GuidedTourCallerContext | null): void {
    if (!nextCaller) {
      this.state = {
        ...this.state,
        accountId: '',
        role: 'student',
        status: 'idle',
        currentIndex: 0,
        stops: [],
        lastQuestionText: undefined,
      };
      return;
    }
    this.state = {
      ...this.state,
      accountId: nextCaller.accountId,
      role: nextCaller.role,
      status: 'idle',
      currentIndex: 0,
      stops: buildTourStopsForCaller(nextCaller),
      lastQuestionText: undefined,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ITEM 8: OFFLINE PROTOTYPE SCHEDULING FIXTURES & ALEJANDRA PREPARATION CHECKLIST
// (Zero OAuth, zero calendar writes, zero emails, zero account/permission creation)
// ─────────────────────────────────────────────────────────────────────────────

export interface PrototypeScheduleProposal {
  id: string;
  isOfflinePrototypeOnly: true;
  studentAlias: string;
  teacherAlias: string;
  requestedWindow: { day: string; startTime: string; endTime: string };
  teacherAvailabilityMatched: boolean;
  proposedSlot: { dateKey: string; startTime: string; durationMinutes: number; modality: 'group_max_5' | 'private_1on1' };
  status: 'requested_by_student' | 'proposed_by_teacher' | 'confirmed_by_teacher' | 'declined';
  requiresOAuthOrLiveCalendar: false;
  sendsEmailOrNotification: false;
}

export function runOfflineSchedulingPrototypeTransition(
  initial: PrototypeScheduleProposal,
  action: 'teacher_propose_slot' | 'teacher_confirm' | 'teacher_decline',
  proposedSlotOverride?: PrototypeScheduleProposal['proposedSlot']
): PrototypeScheduleProposal {
  if (action === 'teacher_propose_slot') {
    return {
      ...initial,
      proposedSlot: proposedSlotOverride ?? initial.proposedSlot,
      status: 'proposed_by_teacher',
    };
  }
  if (action === 'teacher_confirm') {
    return {
      ...initial,
      status: 'confirmed_by_teacher',
    };
  }
  return {
    ...initial,
    status: 'declined',
  };
}

/**
 * Preparation checklist for onboarding the first teacher (Alejandra) AFTER security validation.
 * Pure documentation/configuration artifact: creates ZERO accounts, grants ZERO permissions, sends ZERO invitations.
 */
export const ALEJANDRA_FIRST_TEACHER_READINESS = {
  teacherName: 'Alejandra François',
  existingLocalFixtureId: 'teacher-alejandra-francois',
  accountCreatedAutomatically: false,
  permissionsGrantedAutomatically: false,
  invitationSentAutomatically: false,
  recommendedRoleScope: 'TEACHER (personal minimum scope — assigned students only, zero admin/global access)',
  requiredPreActivationGates: [
    '1. Owner Federico verifies security audit & Firestore rules on personal teacher scope.',
    '2. Owner Federico manually creates/provisions Alejandra’s personal account & teacher claim on server.',
    '3. Verify Alejandra sees ONLY her own profile, availability, and explicitly assigned students.',
    '4. Optional Google Calendar OAuth connection initiated solely by Alejandra herself when ready.',
    '5. Run guided Teacher Tour on first login to verify availability, requests, and messaging.',
  ],
} as const;
