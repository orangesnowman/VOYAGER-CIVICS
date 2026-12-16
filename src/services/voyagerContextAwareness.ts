/**
 * USA VOYAGER — Topic D: Contextual Awareness & Location-Based Activity Resolution
 *
 * Single source of truth distinguishing:
 *  - Entering the main landing page (`home`)
 *  - Navigating to a specific section (`membership`, `lessons`, `roadmap`, `teachers`, `admin`, etc.)
 *  - Open conversation (`chat` / `conversations` with no selected lesson)
 *  - Starting a new lesson (`chat` + explicitly selected lesson with 0% prior progress)
 *  - Resuming a previous lesson (`chat` + explicitly selected lesson with >0% prior progress)
 *  - Participating in an active learning session
 *
 * Core invariant:
 * Remembering a previous lesson or unfinished activity NEVER authorizes Voyager to
 * automatically resume it when the user enters the main landing page or another section.
 */

import type { ContextDomain, UiLanguage } from '../constitution/types.js';

export type VoyagerInteractionContext =
  | 'landing_home'
  | 'section_navigation'
  | 'open_chat'
  | 'new_lesson'
  | 'resuming_lesson'
  | 'active_learning_session';

export interface ActiveLessonSummaryLike {
  id?: string | null;
  title?: string | null;
  progressPercentage?: number | null;
  accumulatedActiveSeconds?: number | null;
}

export interface VoyagerLocationResolution {
  activeTab: string;
  interactionContext: VoyagerInteractionContext;
  isMainLandingPage: boolean;
  shouldAttachActiveLesson: boolean;
  shouldAttachActiveSimulation: boolean;
  locationLabelEn: string;
  locationLabelEs: string;
}

const NON_LESSON_SECTION_LABELS: Record<string, { EN: string; ES: string }> = {
  home: { EN: 'Main Landing Page', ES: 'Página Principal' },
  roadmap: { EN: 'My Profile & Learning Journey', ES: 'Mi Perfil y Trayectoria' },
  profile: { EN: 'My Profile', ES: 'Mi Perfil' },
  lessons: { EN: 'Lesson Index', ES: 'Índice de Lecciones' },
  membership: { EN: 'Membership', ES: 'Membresía' },
  payments: { EN: 'Membership & Payments', ES: 'Membresía y Pagos' },
  shopping: { EN: 'Voyager Store', ES: 'La Tienda' },
  teachers: { EN: 'Teachers', ES: 'Docentes' },
  teacher: { EN: 'Teachers', ES: 'Docentes' },
  teacher_insights: { EN: 'Teacher Insights', ES: 'Panel Docente' },
  settings: { EN: 'Settings', ES: 'Configuración' },
  admin: { EN: 'Administrator Portal', ES: 'Portal de Administración' },
  civics: { EN: 'USCIS Civics 128', ES: 'Ciudadanía 128 USCIS' },
  citizenship: { EN: 'USCIS Civics 128', ES: 'Ciudadanía 128 USCIS' },
  simulations: { EN: 'Interactive Simulations', ES: 'Simulaciones Interactivas' },
  certificates: { EN: 'Certificates', ES: 'Certificados' },
  progress: { EN: 'Progress Dashboard', ES: 'Panel de Progreso' },
  conversations: { EN: 'Conversations', ES: 'Conversaciones' },
  chat: { EN: 'Open Conversation', ES: 'Charla Abierta' },
};

/**
 * Resolves the user's true contextual location and whether a guided lesson or simulation
 * may be attached to the live session.
 *
 * Strictly prevents stale lessons from being attached on the main landing page (`home`)
 * or any non-chat section.
 */
export function resolveVoyagerInteractionContext(params: {
  activeTab?: string | null;
  activeGuidedLesson?: ActiveLessonSummaryLike | null;
  hasActiveSimulation?: boolean;
  isOngoingSessionTurn?: boolean;
}): VoyagerLocationResolution {
  const normalizedTab = String(params.activeTab || 'home').trim().toLowerCase() || 'home';
  const hasExplicitLesson = Boolean(
    normalizedTab === 'chat' &&
      params.activeGuidedLesson &&
      (params.activeGuidedLesson.id || params.activeGuidedLesson.title)
  );
  const hasExplicitSim = Boolean(normalizedTab === 'simulations' && params.hasActiveSimulation);
  const labels = NON_LESSON_SECTION_LABELS[normalizedTab] || {
    EN: normalizedTab,
    ES: normalizedTab,
  };

  if (normalizedTab === 'home') {
    return {
      activeTab: 'home',
      interactionContext: 'landing_home',
      isMainLandingPage: true,
      shouldAttachActiveLesson: false,
      shouldAttachActiveSimulation: false,
      locationLabelEn: labels.EN,
      locationLabelEs: labels.ES,
    };
  }

  if (normalizedTab === 'chat') {
    if (hasExplicitLesson) {
      const pct = Number(params.activeGuidedLesson?.progressPercentage || 0);
      const secs = Number(params.activeGuidedLesson?.accumulatedActiveSeconds || 0);
      const interactionContext: VoyagerInteractionContext = params.isOngoingSessionTurn
        ? 'active_learning_session'
        : pct > 0 || secs > 0
          ? 'resuming_lesson'
          : 'new_lesson';
      return {
        activeTab: 'chat',
        interactionContext,
        isMainLandingPage: false,
        shouldAttachActiveLesson: true,
        shouldAttachActiveSimulation: false,
        locationLabelEn:
          interactionContext === 'resuming_lesson'
            ? 'Resuming Selected Lesson'
            : interactionContext === 'new_lesson'
              ? 'Starting New Lesson'
              : 'Active Learning Session',
        locationLabelEs:
          interactionContext === 'resuming_lesson'
            ? 'Retomando Lección Seleccionada'
            : interactionContext === 'new_lesson'
              ? 'Iniciando Nueva Lección'
              : 'Sesión de Aprendizaje Activa',
      };
    }

    return {
      activeTab: 'chat',
      interactionContext: 'open_chat',
      isMainLandingPage: false,
      shouldAttachActiveLesson: false,
      shouldAttachActiveSimulation: false,
      locationLabelEn: labels.EN,
      locationLabelEs: labels.ES,
    };
  }

  if (normalizedTab === 'conversations') {
    return {
      activeTab: 'conversations',
      interactionContext: 'open_chat',
      isMainLandingPage: false,
      shouldAttachActiveLesson: false,
      shouldAttachActiveSimulation: false,
      locationLabelEn: labels.EN,
      locationLabelEs: labels.ES,
    };
  }

  return {
    activeTab: normalizedTab,
    interactionContext: 'section_navigation',
    isMainLandingPage: false,
    shouldAttachActiveLesson: false,
    shouldAttachActiveSimulation: hasExplicitSim,
    locationLabelEn: labels.EN,
    locationLabelEs: labels.ES,
  };
}

/**
 * Authoritative tab/location-to-ContextDomain mapper shared across client and tests.
 * Guarantees that `home` (Main Landing Page) NEVER resolves to `GUIDED_LESSON`.
 */
export function resolveContextDomainForLocation(params: {
  activeTab?: string | null;
  hasExplicitActiveLesson?: boolean;
  hasExplicitActiveSimulation?: boolean;
}): ContextDomain {
  const normalizedTab = String(params.activeTab || 'home').trim().toLowerCase() || 'home';

  if (normalizedTab === 'civics' || normalizedTab === 'citizenship') return 'USCIS_CIVICS';
  if (normalizedTab === 'simulations') return 'ROLEPLAY_SIM';
  if (normalizedTab === 'membership' || normalizedTab === 'payments' || normalizedTab === 'shopping') {
    return 'CRM_SALES';
  }
  if (normalizedTab === 'admin') return 'ADMIN_BI';
  if (normalizedTab === 'teachers' || normalizedTab === 'teacher' || normalizedTab === 'teacher_insights') {
    return 'TEACHER_BRIEFING';
  }
  if (
    normalizedTab === 'profile' ||
    normalizedTab === 'roadmap' ||
    normalizedTab === 'settings' ||
    normalizedTab === 'lessons'
  ) {
    return 'PLATFORM_GUIDE';
  }
  if (normalizedTab === 'home') {
    // Main landing page is ALWAYS open, non-commercial, and NEVER locked into a prior lesson.
    return 'EDUCATION_CHAT';
  }
  if (normalizedTab === 'chat' && params.hasExplicitActiveLesson) {
    return 'GUIDED_LESSON';
  }
  return 'EDUCATION_CHAT';
}

/**
 * Determines whether an authenticated user is a returning user (for warm "Welcome back" phrasing)
 * without fabricating identity or assuming they want to resume any prior lesson.
 */
export function isReturningVoyagerUser(params: {
  isAuthenticated: boolean;
  profile?: {
    onboardingCompleted?: boolean;
    createdAt?: unknown;
    updatedAt?: unknown;
    lastLoginAt?: unknown;
    country?: string | null;
    goal?: string | null;
    learningGoal?: string | null;
  } | null;
  savedChatsCount?: number;
  previousConversationsCount?: number;
  hasLessonHistory?: boolean;
}): boolean {
  if (!params.isAuthenticated) return false;
  if ((params.savedChatsCount ?? 0) > 0) return true;
  if ((params.previousConversationsCount ?? 0) > 0) return true;
  if (params.hasLessonHistory) return true;
  if (params.profile) {
    if (params.profile.onboardingCompleted) return true;
    if (params.profile.lastLoginAt || params.profile.updatedAt || params.profile.createdAt) return true;
    if (params.profile.country || params.profile.goal || params.profile.learningGoal) return true;
  }
  return false;
}

/**
 * Produces a concise contextual-awareness directive injected into Tier 6 / live session context
 * so Voyager respects the user's current screen and NEVER auto-resumes prior lessons.
 */
export function buildContextualAwarenessDirective(params: {
  activeTab?: string | null;
  activeLessonTitle?: string | null;
  selectedLang: UiLanguage;
  isAuthenticated?: boolean;
}): string {
  const normalizedTab = String(params.activeTab || 'home').trim().toLowerCase() || 'home';
  const hasExplicitLesson = normalizedTab === 'chat' && Boolean(params.activeLessonTitle);

  if (normalizedTab === 'home') {
    if (params.isAuthenticated === false) {
      return [
        'CONTEXTUAL AWARENESS — UNAUTHENTICATED GUEST HOMEPAGE (DEMO CHARLA):',
        '- The visitor is on the public Voyager homepage and has NOT signed in yet.',
        '- You ALREADY KNOW their intent: they are here to learn or improve American English and see a live demo of what Voyager can do.',
        '- NEVER ask generic questions like "What would you like to work on today?" or "¿En qué te gustaría trabajar hoy?".',
        '- Identify yourself briefly as Voyager, state your purpose, invite them to tap the Google logo on the passport (assuring them their info stays private), and respond live in this demo CHARLA so they experience Voyager firsthand.',
      ].join('\n');
    }

    return [
      'CONTEXTUAL AWARENESS — MAIN LANDING PAGE (HOME):',
      '- The user is on the Main Landing Page and has NOT selected a lesson or requested to resume a previous session.',
      '- Provide a warm, personalized, open-ended welcome (e.g., asking what they would like to work on today) using ONLY their verified name.',
      '- STRICT NO-AUTO-RESUME RULE: Educational memory of previous lessons, unfinished classes, assignments, and progress is preserved in the background, but DO NOT assume the user wants to continue their last lesson or bring it up unprompted.',
      '- Only retrieve and resume a previous lesson if the user explicitly selects that lesson or asks to continue it.',
    ].join('\n');
  }

  if (hasExplicitLesson) {
    return [
      `CONTEXTUAL AWARENESS — ACTIVE LESSON SELECTED ("${params.activeLessonTitle}"):`,
      '- The user explicitly selected or resumed this lesson. Focus cleanly on its learning objective and exercises without unrelated marketing pitches or profile summaries.',
    ].join('\n');
  }

  if (normalizedTab === 'chat' || normalizedTab === 'conversations') {
    return [
      'CONTEXTUAL AWARENESS — OPEN CONVERSATION (NO LESSON SELECTED):',
      '- The user is in open conversation without a specific guided lesson active.',
      '- Follow the user’s expressed topic or question naturally. Do NOT automatically resume a previous lesson unless the user explicitly asks to continue it.',
    ].join('\n');
  }

  const labels = NON_LESSON_SECTION_LABELS[normalizedTab] || { EN: normalizedTab, ES: normalizedTab };
  return [
    `CONTEXTUAL AWARENESS — SPECIFIC SECTION (${labels.EN} / ${labels.ES}):`,
    `- The user is currently viewing "${labels.EN}" (tab: ${normalizedTab}), NOT an active English lesson.`,
    '- Tailor your assistance strictly to this section and the user’s expressed intention. Do NOT assume they want to resume a previous lesson.',
  ].join('\n');
}
