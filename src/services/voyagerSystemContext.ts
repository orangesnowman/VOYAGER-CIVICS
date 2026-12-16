import { getMonthlyAccessUsage, MONTHLY_ACCESS_MINUTES_BY_PLAN } from './voyagerAccessTracker';
import { getPrivateLessonRequests, PRIVATE_REQUEST_STATUS_LABELS } from './privateLessonsService';
import {
  computeWeeklyScheduleMetrics,
  formatDurationShort,
  StudentScheduleWindow,
} from '../domain/WeeklyTimeManagement';
import {
  calculateCustomMembershipPrice,
  DEFAULT_CUSTOM_MEMBERSHIP_SELECTION,
  sanitizeCustomMembershipSelection,
} from '../config/membershipPricingConfig';
import { getLocalProfileCache } from './userProfileService';
import { sanitizeVerifiedName } from './userIdentityService';

export type NormalizedPlanId = 'FREE' | 'BASIC' | 'PRO';

export interface MembershipPlanSpec {
  id: NormalizedPlanId;
  labelEn: string;
  labelEs: string;
  monthlyVoyagerHours: number;
  monthlyVoyagerMinutes: number;
  maxActiveVoyagerLessons: number;
  groupTeacherHoursPerMonth: number;
  priceUsd: number;
}

export const UNIFIED_PLAN_SPECS: Record<NormalizedPlanId, MembershipPlanSpec> = {
  FREE: {
    id: 'FREE',
    labelEn: 'Free',
    labelEs: 'Gratis',
    monthlyVoyagerHours: 1,
    monthlyVoyagerMinutes: MONTHLY_ACCESS_MINUTES_BY_PLAN.FREE,
    maxActiveVoyagerLessons: 0,
    groupTeacherHoursPerMonth: 0,
    priceUsd: 0,
  },
  BASIC: {
    id: 'BASIC',
    labelEn: 'Basic',
    labelEs: 'Básico',
    monthlyVoyagerHours: 4,
    monthlyVoyagerMinutes: MONTHLY_ACCESS_MINUTES_BY_PLAN.BASIC,
    maxActiveVoyagerLessons: 3,
    groupTeacherHoursPerMonth: 1,
    priceUsd: 19,
  },
  PRO: {
    id: 'PRO',
    labelEn: 'Pro',
    labelEs: 'Pro',
    monthlyVoyagerHours: 8,
    monthlyVoyagerMinutes: MONTHLY_ACCESS_MINUTES_BY_PLAN.PRO,
    maxActiveVoyagerLessons: 6,
    groupTeacherHoursPerMonth: 2,
    priceUsd: 49,
  },
};

export function normalizeMembershipPlan(rawPlan?: string | null): NormalizedPlanId {
  const cleaned = String(rawPlan || '').trim().toUpperCase();
  if (cleaned === 'FREE' || cleaned === 'GRATIS' || cleaned === 'NORMAL') {
    return 'FREE';
  }
  if (
    cleaned === 'BASIC' ||
    cleaned === 'BÁSICO' ||
    cleaned === 'BASICO' ||
    cleaned === 'INTERMEDIO' ||
    cleaned === 'INTERMEDIATE'
  ) {
    return 'BASIC';
  }
  if (cleaned === 'PRO' || cleaned === 'AVANZADO' || cleaned === 'PREMIUM') {
    return 'PRO';
  }
  return 'FREE';
}

export function getMembershipPlanSpec(rawPlan?: string | null): MembershipPlanSpec {
  return UNIFIED_PLAN_SPECS[normalizeMembershipPlan(rawPlan)];
}

export function getStoredStudentAccount(): Record<string, any> {
  if (typeof window === 'undefined') return {};
  return getLocalProfileCache() || {};
}

export type VoyagerEcosystemEventKind =
  | 'plan_changed'
  | 'profile_updated'
  | 'lesson_accepted'
  | 'lesson_started'
  | 'lesson_completed'
  | 'lesson_purchased'
  | 'custom_class_created'
  | 'private_request_updated'
  | 'calendar_task_updated'
  | 'index_card_explored';

export interface VoyagerEcosystemEventDetail {
  kind: VoyagerEcosystemEventKind;
  sourceCard: string;
  summaryEn: string;
  summaryEs: string;
  plan?: NormalizedPlanId;
  previousPlan?: NormalizedPlanId;
  lessonTitle?: string;
  timestamp: string;
}

export const VOYAGER_ECOSYSTEM_EVENT = 'voyager_ecosystem_state_changed';
const ECOSYSTEM_LAST_EVENT_KEY = 'voyager_last_ecosystem_event';

export function emitVoyagerEcosystemEvent(
  event: Omit<VoyagerEcosystemEventDetail, 'timestamp'>
): void {
  if (typeof window === 'undefined') return;
  const detail: VoyagerEcosystemEventDetail = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  try {
    localStorage.setItem(ECOSYSTEM_LAST_EVENT_KEY, JSON.stringify(detail));
  } catch {
    // ignore quota errors
  }
  window.dispatchEvent(new CustomEvent<VoyagerEcosystemEventDetail>(VOYAGER_ECOSYSTEM_EVENT, { detail }));
}

/**
 * Clears temporary calculator/negotiation chatter from the cached last ecosystem event
 * while preserving finalized plan activations (`plan_changed`) and non-commercial events.
 */
export function clearTemporaryCommercialEcosystemEvent(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(ECOSYSTEM_LAST_EVENT_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<VoyagerEcosystemEventDetail> | null;
    if (
      parsed &&
      (parsed.sourceCard === 'custom_membership' || parsed.sourceCard === 'commercial_negotiation') &&
      parsed.kind !== 'plan_changed'
    ) {
      localStorage.removeItem(ECOSYSTEM_LAST_EVENT_KEY);
    }
  } catch {
    // ignore storage access issues
  }
}

export interface LiveScoresInput {
  pronunciation?: number;
  fluency?: number;
  naturalness?: number;
  vocabulary?: number;
  grammar?: number;
  confidence?: number;
}

export interface LessonCircleMetric {
  label: string;
  pct: number;
  caption: string;
}

function normalizeScorePct(val: number | undefined, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val) || val <= 0) return fallback;
  if (val <= 5) return Math.min(100, Math.round(val * 20));
  return Math.min(100, Math.round(val));
}

export function computeLessonCircleMetrics(params: {
  title: string;
  category?: string;
  lessonId?: string;
  scores?: LiveScoresInput;
  selectedLang: 'EN' | 'ES';
  isFreeFoundational?: boolean;
  isPrivateTeacherService?: boolean;
}): {
  whyHeading: string;
  whyText: string;
  circleGraphs: [LessonCircleMetric, LessonCircleMetric, LessonCircleMetric];
} {
  const { title, category = '', lessonId = '', scores, selectedLang, isFreeFoundational, isPrivateTeacherService } = params;
  const isEn = selectedLang === 'EN';

  const pron = normalizeScorePct(scores?.pronunciation, 82);
  const flu = normalizeScorePct(scores?.fluency ?? scores?.naturalness, 74);
  const vocab = normalizeScorePct(scores?.vocabulary ?? scores?.grammar, 88);
  const conf = normalizeScorePct(scores?.confidence, 68);

  const combined = `${lessonId} ${title} ${category}`.toLowerCase();

  if (isFreeFoundational && combined.includes('discover')) {
    return {
      whyHeading: isEn ? 'Why This Lesson Is Essential' : 'Por Qué Esta Clase Es Para Ti',
      whyText: isEn
        ? `This walkthrough connects all your Index Cards—Profile (${conf}% confidence), Analysis, Lessons, and Calendar—so Voyager tailors every session to your exact pace.`
        : `Este recorrido conecta todas tus fichas—Perfil (Confianza ${conf}%), Análisis, Lecciones y Calendario—para que Voyager adapte cada sesión a tu ritmo.`,
      circleGraphs: [
        { label: isEn ? 'Confidence' : 'Confianza', pct: conf, caption: isEn ? 'Current level' : 'Nivel actual' },
        { label: isEn ? 'Fluency' : 'Fluidez', pct: flu, caption: isEn ? 'Linked skill' : 'Área vinculada' },
        { label: isEn ? 'Target' : 'Meta', pct: Math.min(96, conf + 16), caption: isEn ? 'Suggested goal' : 'Objetivo sugerido' },
      ],
    };
  }

  if (isFreeFoundational && (combined.includes('placement') || combined.includes('diagnóst') || combined.includes('diagnost'))) {
    return {
      whyHeading: isEn ? 'Why This Assessment Matters' : 'Por Qué Este Diagnóstico Es Para Ti',
      whyText: isEn
        ? `Measures your current CEFR proficiency across listening, speaking, pronunciation (${pron}%), fluency (${flu}%), and vocabulary (${vocab}%) so your Lessons, Suggestions, and Certificates update automatically.`
        : `Evalúa tu nivel MCER actual en comprensión auditiva, expresión oral, pronunciación (${pron}%), fluidez (${flu}%) y vocabulario (${vocab}%) para actualizar automáticamente tus Lecciones, Sugerencias y Certificados.`,
      circleGraphs: [
        { label: isEn ? 'Pronunciation' : 'Pronunciación', pct: pron, caption: isEn ? 'Current level' : 'Nivel actual' },
        { label: isEn ? 'Vocabulary' : 'Vocabulario', pct: vocab, caption: isEn ? 'Linked skill' : 'Área vinculada' },
        { label: isEn ? 'Target' : 'Meta', pct: Math.min(98, Math.round((pron + flu + vocab + conf) / 4) + 12), caption: isEn ? 'Suggested goal' : 'Objetivo sugerido' },
      ],
    };
  }

  if (isPrivateTeacherService) {
    return {
      whyHeading: isEn ? 'Why Combine a Human Teacher with Voyager' : 'Por Qué Combinar un Docente con Voyager',
      whyText: isEn
        ? `Your Lesson Analysis shows Confidence at ${conf}% and Fluency at ${flu}%. Pairing live 1-on-1 coaching with daily Voyager practice accelerates real-world readiness for interviews, presentations, and deadlines.`
        : `Tu Análisis de Lecciones muestra Confianza en ${conf}% y Fluidez en ${flu}%. Combinar sesiones 1 a 1 con un docente humano y práctica diaria con Voyager acelera tus resultados para entrevistas, presentaciones o fechas clave.`,
      circleGraphs: [
        { label: isEn ? 'Confidence' : 'Confianza', pct: conf, caption: isEn ? 'Current level' : 'Nivel actual' },
        { label: isEn ? 'Fluency' : 'Fluidez', pct: flu, caption: isEn ? 'Linked skill' : 'Área vinculada' },
        { label: isEn ? 'Target' : 'Meta', pct: Math.min(96, conf + 18), caption: isEn ? 'Suggested goal' : 'Objetivo sugerido' },
      ],
    };
  }

  if (combined.includes('pronun') || combined.includes('phonet') || combined.includes('accent') || combined.includes('sound') || combined.includes('speech')) {
    const target = Math.min(97, pron + 10);
    return {
      whyHeading: isEn ? 'Why This Lesson Fits Your Analysis' : 'Por Qué Esta Clase Es Para Ti',
      whyText: isEn
        ? `Your Lesson Analysis places Pronunciation at ${pron}% and Fluency at ${flu}%. Focusing on clear American articulation and rhythm will help elevate your spoken clarity toward a target of ${target}%.`
        : `Tu Análisis de Lecciones muestra Pronunciación en ${pron}% y Fluidez en ${flu}%. Reforzar tu articulación y ritmo americano elevará tu claridad oral hacia una meta de ${target}%.`,
      circleGraphs: [
        { label: isEn ? 'Pronunciation' : 'Pronunciación', pct: pron, caption: isEn ? 'Current level' : 'Nivel actual' },
        { label: isEn ? 'Fluency' : 'Fluidez', pct: flu, caption: isEn ? 'Linked skill' : 'Área vinculada' },
        { label: isEn ? 'Target' : 'Meta', pct: target, caption: isEn ? 'Suggested goal' : 'Objetivo sugerido' },
      ],
    };
  }

  if (combined.includes('vocab') || combined.includes('idiom') || combined.includes('business') || combined.includes('career') || combined.includes('negocio') || combined.includes('financ')) {
    const target = Math.min(98, vocab + 8);
    return {
      whyHeading: isEn ? 'Why This Lesson Fits Your Analysis' : 'Por Qué Esta Clase Es Para Ti',
      whyText: isEn
        ? `With Vocabulary currently at ${vocab}%, applying high-impact expressions in real dialogues connects directly with your Confidence (${conf}%) and helps you communicate with precision toward ${target}%.`
        : `Con tu Vocabulario actual en ${vocab}%, aplicar expresiones precisas en diálogos reales impulsa tu Confianza (${conf}%) y proyecta tu dominio hacia una meta de ${target}%.`,
      circleGraphs: [
        { label: isEn ? 'Vocabulary' : 'Vocabulario', pct: vocab, caption: isEn ? 'Current level' : 'Nivel actual' },
        { label: isEn ? 'Confidence' : 'Confianza', pct: conf, caption: isEn ? 'Linked skill' : 'Área vinculada' },
        { label: isEn ? 'Target' : 'Meta', pct: target, caption: isEn ? 'Suggested goal' : 'Objetivo sugerido' },
      ],
    };
  }

  if (combined.includes('fluen') || combined.includes('fluid') || combined.includes('flow') || combined.includes('travel') || combined.includes('viaje') || combined.includes('daily') || combined.includes('diaria')) {
    const target = Math.min(95, flu + 12);
    return {
      whyHeading: isEn ? 'Why This Lesson Fits Your Analysis' : 'Por Qué Esta Clase Es Para Ti',
      whyText: isEn
        ? `Your Lesson Analysis shows Fluency at ${flu}%. Practicing smooth transitions alongside Pronunciation (${pron}%) reduces pauses and moves your conversational flow toward a target of ${target}%.`
        : `Tu Análisis de Lecciones muestra Fluidez en ${flu}%. Practicar transiciones naturales junto con Pronunciación (${pron}%) reducirá las pausas y llevará tu ritmo conversacional hacia una meta de ${target}%.`,
      circleGraphs: [
        { label: isEn ? 'Fluency' : 'Fluidez', pct: flu, caption: isEn ? 'Current level' : 'Nivel actual' },
        { label: isEn ? 'Pronunciation' : 'Pronunciación', pct: pron, caption: isEn ? 'Linked skill' : 'Área vinculada' },
        { label: isEn ? 'Target' : 'Meta', pct: target, caption: isEn ? 'Suggested goal' : 'Objetivo sugerido' },
      ],
    };
  }

  // Default: target the student's biggest opportunity area (Confidence)
  const target = Math.min(95, conf + 16);
  return {
    whyHeading: isEn ? 'Why This Lesson Fits Your Analysis' : 'Por Qué Esta Clase Es Para Ti',
    whyText: isEn
      ? `Your Lesson Analysis shows Confidence at ${conf}%, your highest growth opportunity. Strengthening vocal rhythm alongside Fluency (${flu}%) will raise your spoken security toward a target of ${target}%.`
      : `Tu Análisis de Lecciones muestra Confianza en ${conf}%, tu mayor oportunidad de mejora. Reforzar tu ritmo vocal junto con Fluidez (${flu}%) elevará tu seguridad hablada hacia una meta de ${target}%.`,
    circleGraphs: [
      { label: isEn ? 'Confidence' : 'Confianza', pct: conf, caption: isEn ? 'Current level' : 'Nivel actual' },
      { label: isEn ? 'Fluency' : 'Fluidez', pct: flu, caption: isEn ? 'Linked skill' : 'Área vinculada' },
      { label: isEn ? 'Target' : 'Meta', pct: target, caption: isEn ? 'Suggested goal' : 'Objetivo sugerido' },
    ],
  };
}

export function buildVoyagerLiveSystemSnapshot(params?: {
  selectedLang?: 'EN' | 'ES';
  scores?: LiveScoresInput;
  activeTab?: string;
  includeCommercialContext?: boolean;
}): string {
  const commercialTabs = new Set(['membership', 'payments', 'shopping']);
  const allowCommercialSnapshot =
    typeof params?.includeCommercialContext === 'boolean'
      ? params.includeCommercialContext
      : Boolean(params?.activeTab && commercialTabs.has(params.activeTab));
  const account = getStoredStudentAccount();
  const planSpec = getMembershipPlanSpec(account.plan);
  const usage = getMonthlyAccessUsage();
  const usedMinutes = Math.round(usage.activeEducationalSeconds / 60);
  const remainingMinutes = Math.max(0, planSpec.monthlyVoyagerMinutes - usedMinutes);

  let activeLessonsCount = 0;
  let completedLessonsCount = 0;
  let preservedInProgressTitles: string[] = [];
  try {
    const rawActive = localStorage.getItem('voyager_active_lessons');
    if (rawActive) {
      const list = JSON.parse(rawActive);
      if (Array.isArray(list)) {
        const inProgress = list.filter((l: any) => l && l.status !== 'completed' && (l.progressPercentage ?? 0) < 100);
        activeLessonsCount = inProgress.length;
        completedLessonsCount = list.filter((l: any) => l && (l.status === 'completed' || (l.progressPercentage ?? 0) >= 100)).length;
        preservedInProgressTitles = inProgress
          .slice(0, 3)
          .map((l: any) => `${l.title || l.lessonId || 'Lesson'} (${Math.round(Number(l.progressPercentage) || 0)}%)`);
      }
    }
  } catch {
    // ignore
  }

  let pendingCalendarTasks = 0;
  try {
    const rawTasks = localStorage.getItem('voyager_student_personal_tasks');
    if (rawTasks) {
      const tasks = JSON.parse(rawTasks);
      if (Array.isArray(tasks)) {
        pendingCalendarTasks = tasks.filter((t: any) => !t.completed).length;
      }
    }
  } catch {
    // ignore
  }

  const privateRequests = getPrivateLessonRequests();
  const latestPrivate = privateRequests[0];
  const privateStatusText = latestPrivate
    ? `${latestPrivate.teacherName} (${PRIVATE_REQUEST_STATUS_LABELS[latestPrivate.status].ES})`
    : 'Ninguna solicitud activa';

  const hasObservedScores = Boolean(
    params?.scores &&
      (typeof params.scores.pronunciation === 'number' ||
        typeof params.scores.fluency === 'number' ||
        typeof params.scores.naturalness === 'number' ||
        typeof params.scores.vocabulary === 'number' ||
        typeof params.scores.grammar === 'number' ||
        typeof params.scores.confidence === 'number')
  );
  const pron = hasObservedScores ? normalizeScorePct(params?.scores?.pronunciation, 0) : null;
  const flu = hasObservedScores ? normalizeScorePct(params?.scores?.fluency ?? params?.scores?.naturalness, 0) : null;
  const vocab = hasObservedScores ? normalizeScorePct(params?.scores?.vocabulary ?? params?.scores?.grammar, 0) : null;
  const conf = hasObservedScores ? normalizeScorePct(params?.scores?.confidence, 0) : null;
  const scoresSummaryText = hasObservedScores
    ? `Pronunciation ${pron ?? 'Unassessed'}%, Fluency ${flu ?? 'Unassessed'}%, Vocabulary ${vocab ?? 'Unassessed'}%, Confidence ${conf ?? 'Unassessed'}% (observable practice/assessment evidence; no raw acoustic sensor attached)`
    : 'Unassessed / Provisional (no verified diagnostic scores recorded yet — NEVER invent scores or infer mastery from time alone)';

  const studentName = sanitizeVerifiedName(account.name || account.firstName) || 'Not verified (use neutral greeting)';
  const cefrLevel = account.cefrLevel || account.englishLevel || account.levelEstimate || 'Unassessed';
  const interests = account.interests || 'No especificados';
  const goal = account.goal || account.learningGoal || 'Conversación práctica';

  // Live Weekly Availability & Study Goal Summary (synchronized across all screens)
  let weeklyAvailabilitySummary = `Weekly goal: ${account.timePerWeek || '5 hr/wk'} (schedule not customized yet)`;
  try {
    if (typeof window !== 'undefined') {
      const parsedGoalMatch = String(account.timePerWeek || '5').match(/\d+/);
      const goalHours = parsedGoalMatch ? Math.max(1, Math.min(40, parseInt(parsedGoalMatch[0], 10))) : 5;
      const storageKeyBase = (account.email || account.name || 'student').toLowerCase().replace(/[^a-z0-9@._-]+/g, '_');
      const safeKey = `voyager_student_availability_${storageKeyBase}`;
      const weeksKey = `${safeKey}_weeks`;

      let activeWindows: StudentScheduleWindow[] = [];
      const today = new Date();
      const dow = today.getDay();
      const diffToMonday = dow === 0 ? -6 : 1 - dow;
      const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diffToMonday);
      const weekKey = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;

      const rawWeeks = localStorage.getItem(weeksKey);
      if (rawWeeks) {
        const parsedWeeks = JSON.parse(rawWeeks);
        if (parsedWeeks && Array.isArray(parsedWeeks[weekKey])) {
          activeWindows = parsedWeeks[weekKey];
        }
      }
      if (activeWindows.length === 0) {
        const rawBase = localStorage.getItem(safeKey);
        if (rawBase) {
          const parsedBase = JSON.parse(rawBase);
          if (Array.isArray(parsedBase)) activeWindows = parsedBase;
        }
      }

      if (activeWindows.length > 0) {
        const metrics = computeWeeklyScheduleMetrics(activeWindows, goalHours);
        const dayNames: Record<number, string> = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 0: 'Sun' };
        const enabledSummary = activeWindows
          .filter((w) => w.enabled)
          .map((w) => `${dayNames[w.dayOfWeek] || w.dayOfWeek} ${w.startTime}-${w.endTime}`)
          .join(', ');
        weeklyAvailabilitySummary = `Goal ${metrics.weeklyGoalHours}h/wk | Scheduled ${formatDurationShort(metrics.scheduledMinutes)} (${metrics.percentage}%${metrics.isOverGoal ? `, over by ${formatDurationShort(metrics.excessMinutes)}` : ''}) | Available: ${enabledSummary || 'None'}`;
      } else {
        weeklyAvailabilitySummary = `Goal ${goalHours}h/wk | No specific weekly hours saved yet`;
      }
    }
  } catch {
    // ignore storage errors
  }

  let customMembershipSummary = 'Default draft: 1h Voyager (1h free included), 0 personalized lessons, 0h group teacher, 0h private teacher (monthly, $0 demo)';
  try {
    if (typeof window !== 'undefined') {
      const rawDraft = localStorage.getItem('voyager_custom_membership_draft');
      const selection = rawDraft
        ? sanitizeCustomMembershipSelection(JSON.parse(rawDraft), DEFAULT_CUSTOM_MEMBERSHIP_SELECTION)
        : DEFAULT_CUSTOM_MEMBERSHIP_SELECTION;
      const calc = calculateCustomMembershipPrice(selection);
      const b = calc.appliedBonuses;
      const bonusItems: string[] = [];
      if (b.bonusVoyagerHours > 0) bonusItems.push(`+${b.bonusVoyagerHours}h Voyager free`);
      if (b.bonusPersonalizedLessons > 0) bonusItems.push(`+${b.bonusPersonalizedLessons} lessons free`);
      if (b.bonusGroupTeacherHours > 0) bonusItems.push(`+${b.bonusGroupTeacherHours}h group teacher free`);
      if (b.bonusPrivateTeacherHours > 0) bonusItems.push(`+${b.bonusPrivateTeacherHours}h private teacher free`);
      if (b.bonusElectives.length > 0) bonusItems.push(`electives: ${b.bonusElectives.join(', ')}`);
      const bonusText = bonusItems.length > 0 ? ` | Complimentary Pilot Bonuses ($0 extra): ${bonusItems.join('; ')}` : '';
      customMembershipSummary = `${selection.voyagerHours}h Voyager (1h free included), ${selection.personalizedLessons} personalized lessons, ${selection.groupTeacherHours}h group teacher, ${selection.privateTeacherHours}h private teacher | Modality: ${selection.billingCycle} | Currency: ${selection.currency} | Preferential Demo Price: ${calc.formattedPrice} (Regular: ${calc.formattedRegularPrice}, Savings: ${calc.formattedSavingsAmount} / ${calc.activeDiscountPercent}%, Monthly Eq: ${calc.formattedMonthlyEquivalent}/mo)${bonusText}`;
    }
  } catch {
    // ignore
  }

  let commercialAgreementsSummary = 'No commercial requirements recorded yet.';
  try {
    if (typeof window !== 'undefined') {
      const rawAgr = localStorage.getItem('voyager_commercial_agreements_v1');
      if (rawAgr) {
        const agr = JSON.parse(rawAgr);
        if (agr && typeof agr === 'object') {
          const schedCount = Array.isArray(agr.agreedSchedules) ? agr.agreedSchedules.length : 0;
          const reorgCount = Array.isArray(agr.specialRequests) ? agr.specialRequests.length : 0;
          const introText = agr.introConsultation
            ? ` | 15-min Intro: ${agr.introConsultation.dateKey} ${agr.introConsultation.startTime} (${agr.introConsultation.status})`
            : '';
          commercialAgreementsSummary = `Mode: ${agr.closingMode || 'full_sale'} | Availability Source: ${agr.availabilitySource || 'demo_simulation'} | Budget: ${agr.budgetText || 'TBD'} | Schedules: ${schedCount} | Reorganization Requests: ${reorgCount}${introText}`;
        }
      }
    }
  } catch {
    // ignore
  }

  if (allowCommercialSnapshot) {
    return `[LIVE_VOYAGER_ECOSYSTEM_STATE — SYNCHRONIZED COMMERCIAL CONTEXT:
- Student: ${studentName} | CEFR/Level: ${cefrLevel} | Goal: ${goal} | Interests: ${interests}
- Weekly Study Goal & Availability: ${weeklyAvailabilitySummary}
- Custom Membership Calculator (Live Provisional Demo — Monthly / Semiannual 10% / Annual 20%): ${customMembershipSummary}
- Requirements & Agreements Bubble: ${commercialAgreementsSummary}
- Active Membership Record: ${planSpec.labelEs} (${planSpec.id})
- Monthly Voyager Access: ${usedMinutes}/${planSpec.monthlyVoyagerMinutes} min used (${remainingMinutes} min remaining out of ${planSpec.monthlyVoyagerHours}h plan total)
- Current UI Section: ${params?.activeTab || 'membership'}
COMMERCIAL AWARENESS RULE: Server-side adult eligibility governs commercial tool execution. Be transparent when teacher availability is Demo simulation vs live Google Calendar, never pressure a client who declines, and never engage minors in commercial sales or commitments.]`;
  }

  const passiveInProgressLine =
    preservedInProgressTitles.length > 0
      ? `\n- Preserved In-Progress Lessons (PASSIVE MEMORY ONLY — NEVER mention unprompted or auto-resume; retrieve ONLY if the user explicitly selects or asks to resume one): ${preservedInProgressTitles.join(', ')}`
      : '';

  return `[LIVE_VOYAGER_ECOSYSTEM_STATE — EDUCATIONAL CONTEXT:
- Student: ${studentName} | CEFR/Level: ${cefrLevel} (provisional until verified by diagnostic evidence) | Goal: ${goal} | Interests: ${interests}
- Weekly Study Goal & Availability: ${weeklyAvailabilitySummary}
- Lesson Analysis Scores: ${scoresSummaryText}
- Lessons & Calendar State: ${activeLessonsCount} in-progress lessons, ${completedLessonsCount} completed lessons, ${pendingCalendarTasks} pending calendar tasks${passiveInProgressLine}
- Private Teacher Lessons: ${privateStatusText}
- Current UI Section: ${params?.activeTab || 'home'}
EDUCATIONAL & CONTEXTUAL FOCUS RULE: Stay strictly focused on learning, assessments, study guidance, and platform navigation. Match the user's current UI section and expressed intention—NEVER assume they want to resume a previous lesson when entering the main landing page or another section. Do not initiate sales pitches, pricing negotiations, or commercial offers during educational sessions. Never invent scores, equate accent differences with errors, or claim mastery from time spent alone.]`;
}
