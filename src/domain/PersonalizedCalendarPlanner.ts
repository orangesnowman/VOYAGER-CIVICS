/**
 * Personalized Calendar & Availability Planner
 *
 * Deterministically populates a student's personalized study calendar immediately
 * after onboarding using ONLY their actual responses:
 *  1. Student availability ('availability')
 *  2. Scheduled individual study sessions ('individual_study') distributed within
 *     available time slots to fulfill the student's independent weekly study goal
 *  3. Pending teacher-led classes ('pending_teacher_class') — NEVER fabricated
 *  4. Confirmed teacher-led classes ('confirmed_teacher_class') — NEVER fabricated
 *
 * Weekly availability and weekly study goals are strictly independent:
 * greater availability is treated as scheduling flexibility, never a warning or conflict.
 */

import {
  StudentScheduleWindow,
  calculateWindowDurationMinutes,
  formatDurationShort,
  parseTimeToMinutes,
} from './WeeklyTimeManagement';

const VOYAGER_PERSONAL_TASKS_UPDATED_EVENT = 'voyager_personal_tasks_updated';
const VOYAGER_ECOSYSTEM_EVENT_NAME = 'voyager_ecosystem_state_changed';

function getNextDateKeyForWeekday(targetDayOfWeek: number, fromDate: Date = new Date()): string {
  const base = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const delta = (targetDayOfWeek - base.getDay() + 7) % 7;
  base.setDate(base.getDate() + delta);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export type CalendarScheduleCategory =
  | 'availability'
  | 'individual_study'
  | 'pending_teacher_class'
  | 'confirmed_teacher_class';

export const CALENDAR_CATEGORY_LABELS: Record<
  CalendarScheduleCategory,
  { ES: string; EN: string }
> = {
  availability: {
    ES: 'Disponibilidad',
    EN: 'Availability',
  },
  individual_study: {
    ES: 'Estudio individual',
    EN: 'Individual study',
  },
  pending_teacher_class: {
    ES: 'Clase con profesor (pendiente)',
    EN: 'Teacher class (pending)',
  },
  confirmed_teacher_class: {
    ES: 'Clase con profesor (confirmada)',
    EN: 'Teacher class (confirmed)',
  },
};

export interface CalendarScheduleBlock {
  id: string;
  category: CalendarScheduleCategory;
  dayOfWeek: number; // 0=Sun..6=Sat
  dateKey: string; // Next occurrence YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  durationMinutes: number;
  repeatsWeekly: boolean;
  titleEs: string;
  titleEn: string;
  isFictional: false;
}

export interface PersonalizedCalendarPlan {
  studentKey: string;
  weeklyStudyGoalHours: number;
  totalAvailableMinutes: number;
  totalScheduledStudyMinutes: number;
  hasExtraAvailabilityFlexibility: boolean;
  availabilityBlocks: CalendarScheduleBlock[];
  individualStudySessions: CalendarScheduleBlock[];
  pendingTeacherClasses: CalendarScheduleBlock[];
  confirmedTeacherClasses: CalendarScheduleBlock[];
  generatedAt: string;
}

const WEEKDAY_NAMES_ES: Record<number, string> = {
  0: 'Domingo',
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
};

const WEEKDAY_NAMES_EN: Record<number, string> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hrs = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/**
 * Pure, deterministic planner that transforms a student's real availability windows
 * and weekly study goal into a structured 4-category calendar plan.
 *
 * Guarantees:
 *  - Every individual study session sits strictly inside a real availability window.
 *  - Total individual study minutes never exceed either total available minutes or the weekly study goal.
 *  - Pending and confirmed teacher-led class arrays are ALWAYS empty unless real external records exist.
 *  - NEVER invents classes, teacher assignments, or confirmed appointments.
 */
export function generatePersonalizedCalendarPlan(params: {
  studentKey: string;
  availabilityWindows: ReadonlyArray<StudentScheduleWindow>;
  weeklyStudyGoalHours: number | null | undefined;
  referenceDate?: Date;
}): PersonalizedCalendarPlan {
  const refDate = params.referenceDate || new Date();
  const enabledWindows = (params.availabilityWindows || [])
    .filter((w) => w && w.enabled && calculateWindowDurationMinutes(w.startTime, w.endTime, true) > 0)
    .map((w, idx) => ({
      ...w,
      _idx: idx,
      _startMins: parseTimeToMinutes(w.startTime),
      _durationMins: calculateWindowDurationMinutes(w.startTime, w.endTime, true),
    }))
    .sort((a, b) => {
      // Sort Mon(1)..Sat(6), Sun(0) last, then by start time
      const dowA = a.dayOfWeek === 0 ? 7 : a.dayOfWeek;
      const dowB = b.dayOfWeek === 0 ? 7 : b.dayOfWeek;
      if (dowA !== dowB) return dowA - dowB;
      return a._startMins - b._startMins;
    });

  const totalAvailableMinutes = enabledWindows.reduce((sum, w) => sum + w._durationMins, 0);
  const rawGoalHours =
    typeof params.weeklyStudyGoalHours === 'number' &&
    Number.isFinite(params.weeklyStudyGoalHours) &&
    params.weeklyStudyGoalHours > 0
      ? Math.max(1, Math.min(40, Math.round(params.weeklyStudyGoalHours)))
      : Math.max(1, Math.round(totalAvailableMinutes / 60));
  const goalMinutes = rawGoalHours * 60;
  const targetStudyMinutes = Math.min(goalMinutes, totalAvailableMinutes);

  // 1. Build Student Availability blocks (exact windows stated by the student)
  const availabilityBlocks: CalendarScheduleBlock[] = enabledWindows.map((w, i) => ({
    id: `onboarding_avail_${w.dayOfWeek}_${i}`,
    category: 'availability',
    dayOfWeek: w.dayOfWeek,
    dateKey: getNextDateKeyForWeekday(w.dayOfWeek, refDate),
    startTime: w.startTime,
    endTime: w.endTime,
    durationMinutes: w._durationMins,
    repeatsWeekly: w.repeats !== false,
    titleEs: `Disponibilidad (${w.startTime} – ${w.endTime})`,
    titleEn: `Availability (${w.startTime} – ${w.endTime})`,
    isFictional: false,
  }));

  // 2. Distribute Individual Study Sessions evenly across available windows (in 15-min increments)
  const allocatedByWindow: number[] = enabledWindows.map(() => 0);
  let remaining = targetStudyMinutes;

  // Round-robin 30-min (or remaining) chunks across available slots so sessions spread evenly across the week
  const stepChunk = 30;
  let safetyCounter = 0;
  while (remaining > 0 && enabledWindows.length > 0 && safetyCounter < 500) {
    safetyCounter++;
    let madeProgress = false;
    for (let i = 0; i < enabledWindows.length && remaining > 0; i++) {
      const cap = enabledWindows[i]._durationMins - allocatedByWindow[i];
      if (cap <= 0) continue;
      const grant = Math.min(stepChunk, cap, remaining);
      allocatedByWindow[i] += grant;
      remaining -= grant;
      madeProgress = true;
    }
    if (!madeProgress) break;
  }

  const individualStudySessions: CalendarScheduleBlock[] = [];
  for (let i = 0; i < enabledWindows.length; i++) {
    const studyMins = allocatedByWindow[i];
    if (studyMins <= 0) continue;
    const w = enabledWindows[i];
    const endStudyMins = w._startMins + studyMins;
    const endTime = formatMinutesToHHMM(endStudyMins);
    individualStudySessions.push({
      id: `onboarding_study_${w.dayOfWeek}_${i}`,
      category: 'individual_study',
      dayOfWeek: w.dayOfWeek,
      dateKey: getNextDateKeyForWeekday(w.dayOfWeek, refDate),
      startTime: w.startTime,
      endTime,
      durationMinutes: studyMins,
      repeatsWeekly: w.repeats !== false,
      titleEs: 'Estudio individual de inglés',
      titleEn: 'Individual English study session',
      isFictional: false,
    });
  }

  const totalScheduledStudyMinutes = individualStudySessions.reduce(
    (sum, s) => sum + s.durationMinutes,
    0
  );

  return {
    studentKey: params.studentKey,
    weeklyStudyGoalHours: rawGoalHours,
    totalAvailableMinutes,
    totalScheduledStudyMinutes,
    hasExtraAvailabilityFlexibility: totalAvailableMinutes > goalMinutes,
    availabilityBlocks,
    individualStudySessions,
    // Strictly empty — NEVER fabricate teacher-led classes or confirmed appointments
    pendingTeacherClasses: [],
    confirmedTeacherClasses: [],
    generatedAt: new Date().toISOString(),
  };
}

export const PERSONALIZED_CALENDAR_PLAN_STORAGE_KEY = 'voyager_personalized_calendar_plan_v1';

export function loadPersonalizedCalendarPlan(studentKey?: string): PersonalizedCalendarPlan | null {
  if (typeof window === 'undefined') return null;
  try {
    const key = studentKey
      ? `${PERSONALIZED_CALENDAR_PLAN_STORAGE_KEY}_${studentKey.toLowerCase().replace(/[^a-z0-9]/g, '_')}`
      : PERSONALIZED_CALENDAR_PLAN_STORAGE_KEY;
    const raw = localStorage.getItem(key) || localStorage.getItem(PERSONALIZED_CALENDAR_PLAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.availabilityBlocks)) {
      return parsed as PersonalizedCalendarPlan;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

/**
 * Converts the personalized plan into Calendar personal-task records with explicit
 * `scheduleCategory` metadata (`availability` vs `individual_study`) while preserving
 * any non-onboarding manual tasks and never generating fictional teacher classes.
 */
export function mergePersonalizedPlanIntoPersonalTasks(
  existingTasks: ReadonlyArray<Record<string, any>>,
  plan: PersonalizedCalendarPlan,
  options: {
    studentId: string;
    selectedLang?: 'EN' | 'ES';
  }
): Record<string, any>[] {
  const isEn = options.selectedLang === 'EN';
  // Replace previous onboarding-generated availability/study items without touching manual tasks
  const preserved = existingTasks.filter((t) => {
    const id = String(t?.id || '');
    return (
      !id.startsWith('onboarding_study_') &&
      !id.startsWith('onboarding_avail_') &&
      !id.startsWith('avail_study_dow_')
    );
  });

  const studyRecords = plan.individualStudySessions.map((block) => {
    const dayName = isEn
      ? WEEKDAY_NAMES_EN[block.dayOfWeek] || String(block.dayOfWeek)
      : WEEKDAY_NAMES_ES[block.dayOfWeek] || String(block.dayOfWeek);
    const durLabel = formatDurationShort(block.durationMinutes);
    return {
      id: block.id,
      studentId: options.studentId,
      dateKey: block.dateKey,
      interval: block.repeatsWeekly ? 'weekly' : 'once',
      title: isEn ? block.titleEn : block.titleEs,
      objective: `${block.startTime} – ${block.endTime} · ${dayName} (${durLabel})`,
      category: 'task',
      scheduleCategory: 'individual_study' as CalendarScheduleCategory,
      commercialKind: 'autonomous_voyager' as const,
      completed: false,
      createdAt: plan.generatedAt,
    };
  });

  return [...studyRecords, ...preserved];
}

/**
 * Generates and persists the personalized calendar plan after onboarding save,
 * updating localStorage and emitting live Calendar refresh events.
 */
export function applyOnboardingPersonalizedCalendar(params: {
  studentKey: string;
  studentId: string;
  availabilityWindows: ReadonlyArray<StudentScheduleWindow>;
  weeklyStudyGoalHours: number | null | undefined;
  selectedLang?: 'EN' | 'ES';
  isDemoMode?: boolean;
}): PersonalizedCalendarPlan {
  const plan = generatePersonalizedCalendarPlan({
    studentKey: params.studentKey,
    availabilityWindows: params.availabilityWindows,
    weeklyStudyGoalHours: params.weeklyStudyGoalHours,
  });

  if (typeof window === 'undefined') return plan;

  const scopedStorageKey = `${PERSONALIZED_CALENDAR_PLAN_STORAGE_KEY}_${params.studentKey
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')}`;

  try {
    localStorage.setItem(scopedStorageKey, JSON.stringify(plan));
    if (!params.isDemoMode) {
      localStorage.setItem(PERSONALIZED_CALENDAR_PLAN_STORAGE_KEY, JSON.stringify(plan));
    }
  } catch {
    // ignore quota errors
  }

  if (!params.isDemoMode) {
    let currentTasks: Record<string, any>[] = [];
    try {
      const raw = localStorage.getItem('voyager_student_personal_tasks');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) currentTasks = parsed;
      }
    } catch {
      // ignore
    }

    const updatedTasks = mergePersonalizedPlanIntoPersonalTasks(currentTasks, plan, {
      studentId: params.studentId,
      selectedLang: params.selectedLang,
    });

    try {
      localStorage.setItem('voyager_student_personal_tasks', JSON.stringify(updatedTasks));
    } catch {
      // ignore
    }

    window.dispatchEvent(new Event(VOYAGER_PERSONAL_TASKS_UPDATED_EVENT));
    window.dispatchEvent(
      new CustomEvent(VOYAGER_ECOSYSTEM_EVENT_NAME, {
        detail: {
          kind: 'calendar_task_updated',
          sourceCard: 'Calendario',
          summaryEn: `Personalized calendar updated with ${plan.availabilityBlocks.length} availability block(s) and ${plan.individualStudySessions.length} individual study session(s).`,
          summaryEs: `Calendario personalizado actualizado con ${plan.availabilityBlocks.length} bloque(s) de disponibilidad y ${plan.individualStudySessions.length} sesión(es) de estudio individual.`,
          timestampMs: Date.now(),
        },
      })
    );
  }

  return plan;
}
