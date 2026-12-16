/**
 * Weekly Time Management — Scheduled Study Time vs. Weekly Goal
 *
 * Pure calculation layer strictly separated from actual completed study time.
 * Designed for future integration with lesson durations and learning activities.
 */

export interface ScheduledStudyWindow {
  dayOfWeek: number;
  enabled: boolean;
  startTime: string;
  endTime: string;
}

export interface WeeklyGoalGaugeSegments {
  /** Percentage of bar width filled yellow (scheduled hours within weekly goal) */
  yellowWidthPct: number;
  /** Percentage of bar width filled red (scheduled hours exceeding weekly goal) */
  redWidthPct: number;
  /** Percentage of bar width remaining gray (remaining hours needed to reach weekly goal) */
  grayWidthPct: number;
}

export interface WeeklyScheduleMetrics {
  weeklyGoalHours: number;
  weeklyGoalMinutes: number;
  scheduledMinutes: number;
  remainingMinutes: number;
  excessMinutes: number;
  /** Scheduled time as a percentage of weekly goal (not capped at 100%) */
  percentage: number;
  isOverGoal: boolean;
  dailyMinutesByDay: Record<number, number>;
  gaugeSegments: WeeklyGoalGaugeSegments;
  /** Spanish warning shown when scheduled time exceeds weekly goal, or null */
  overGoalWarningEs: string | null;
}

/** Parses an "HH:MM" time string into minutes from midnight. */
export function parseTimeToMinutes(timeStr: string): number {
  const [hStr, mStr] = String(timeStr || '00:00').split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  return (Number.isNaN(h) ? 0 : h) * 60 + (Number.isNaN(m) ? 0 : m);
}

/** Returns duration in minutes for a single day window (0 if disabled or invalid). */
export function calculateWindowDurationMinutes(
  startTime: string,
  endTime: string,
  enabled: boolean
): number {
  if (!enabled) return 0;
  return Math.max(0, parseTimeToMinutes(endTime) - parseTimeToMinutes(startTime));
}

/** Formats minutes into a compact table/gauge label (e.g., "0h", "30m", "11h", "11h 30m"). */
export function formatDurationShort(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  if (safe <= 0) return '0h';
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  if (hrs === 0) return `${rem}m`;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

/** Formats minutes into natural Spanish wording (e.g., "11 horas", "5 horas", "1 hora y 30 minutos"). */
export function formatHoursSpanishPhrase(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;

  if (hrs === 0) {
    return rem === 1 ? '1 minuto' : `${rem} minutos`;
  }
  const hourWord = hrs === 1 ? '1 hora' : `${hrs} horas`;
  if (rem === 0) {
    return hourWord;
  }
  const minWord = rem === 1 ? '1 minuto' : `${rem} minutos`;
  return `${hourWord} y ${minWord}`;
}

/**
 * Computes weekly scheduled total, per-day durations, gauge segments,
 * percentage, and over-goal Spanish warning from active schedule windows.
 * Disabled days are excluded from all totals.
 */
export function computeWeeklyScheduleMetrics(
  windows: ReadonlyArray<ScheduledStudyWindow>,
  weeklyGoalHoursInput: number
): WeeklyScheduleMetrics {
  const weeklyGoalHours = Math.max(1, Math.min(40, Math.round(weeklyGoalHoursInput || 5)));
  const weeklyGoalMinutes = weeklyGoalHours * 60;

  const dailyMinutesByDay: Record<number, number> = {};
  let scheduledMinutes = 0;

  for (const w of windows) {
    const mins = calculateWindowDurationMinutes(w.startTime, w.endTime, Boolean(w.enabled));
    dailyMinutesByDay[w.dayOfWeek] = (dailyMinutesByDay[w.dayOfWeek] || 0) + mins;
    if (w.enabled) {
      scheduledMinutes += mins;
    }
  }

  const remainingMinutes = Math.max(0, weeklyGoalMinutes - scheduledMinutes);
  const excessMinutes = Math.max(0, scheduledMinutes - weeklyGoalMinutes);
  const isOverGoal = scheduledMinutes > weeklyGoalMinutes;
  const percentage =
    weeklyGoalMinutes > 0 ? Math.round((scheduledMinutes / weeklyGoalMinutes) * 100) : 0;

  let yellowWidthPct: number;
  let redWidthPct: number;
  let grayWidthPct: number;

  if (!isOverGoal) {
    yellowWidthPct =
      weeklyGoalMinutes > 0 ? Math.min(100, (scheduledMinutes / weeklyGoalMinutes) * 100) : 0;
    redWidthPct = 0;
    grayWidthPct = Math.max(0, 100 - yellowWidthPct);
  } else {
    // Proportional bar showing within-goal hours (yellow) + excess hours (red)
    yellowWidthPct = Math.max(4, Math.min(96, (weeklyGoalMinutes / scheduledMinutes) * 100));
    redWidthPct = Math.max(0, 100 - yellowWidthPct);
    grayWidthPct = 0;
  }

  const overGoalWarningEs = isOverGoal
    ? `⚠️ Has programado ${formatHoursSpanishPhrase(scheduledMinutes)} de estudio. Tu meta semanal es de ${formatHoursSpanishPhrase(weeklyGoalMinutes)}. Has excedido tu meta por ${formatHoursSpanishPhrase(excessMinutes)}.`
    : null;

  return {
    weeklyGoalHours,
    weeklyGoalMinutes,
    scheduledMinutes,
    remainingMinutes,
    excessMinutes,
    percentage,
    isOverGoal,
    dailyMinutesByDay,
    gaugeSegments: {
      yellowWidthPct,
      redWidthPct,
      grayWidthPct,
    },
    overGoalWarningEs,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Voice-Guided Weekly Availability & Goal Update Helpers
// ─────────────────────────────────────────────────────────────────────────────

export const VOYAGER_VOICE_AVAILABILITY_EVENT = 'voyager:availability-voice-update';

export interface VoiceDayAvailabilityPatch {
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  enabled: boolean;
  startTime?: string; // HH:MM (24h)
  endTime?: string;   // HH:MM (24h)
  repeats?: boolean;
}

export interface VoiceAvailabilityUpdatePayload {
  weeklyGoalHours?: number;
  replaceAllDays?: boolean;
  days?: VoiceDayAvailabilityPatch[];
  /** Internal flag set by the mounted Disponibilidad tab when it handles the update directly */
  _handledByLiveTab?: boolean;
  /** Internal merged 7-day schedule returned by the mounted Disponibilidad tab for calendar task sync */
  _mergedWindows?: StudentScheduleWindow[];
}

export interface StudentScheduleWindow extends ScheduledStudyWindow {
  repeats?: boolean;
}

const ALL_WEEKDAYS_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Normalizes a time string like "9:00" or "18:30" into zero-padded 24h "HH:MM". */
export function normalizeTimeHHMM(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,2})(?::(\d{1,2}))?\s*(am|pm)?$/i);
  if (!match) return fallback;
  let h = parseInt(match[1], 10);
  let m = match[2] !== undefined ? parseInt(match[2], 10) : 0;
  const meridiem = match[3]?.toLowerCase();
  if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
  if (meridiem === 'pm' && h < 12) h += 12;
  if (meridiem === 'am' && h === 12) h = 0;
  if (h < 0 || h > 23 || m < 0 || m > 59) return fallback;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Merges a voice availability payload into an existing 7-day student schedule. */
export function mergeVoiceAvailabilityWindows(
  current: ReadonlyArray<StudentScheduleWindow>,
  payload: VoiceAvailabilityUpdatePayload
): StudentScheduleWindow[] {
  const byDay = new Map<number, StudentScheduleWindow>();
  for (const dow of ALL_WEEKDAYS_ORDER) {
    const existing = current.find((w) => w.dayOfWeek === dow);
    byDay.set(
      dow,
      existing
        ? { ...existing }
        : {
            dayOfWeek: dow,
            enabled: false,
            startTime: '09:00',
            endTime: '17:00',
            repeats: true,
          }
    );
  }

  const incomingDays = Array.isArray(payload.days) ? payload.days : [];
  if (payload.replaceAllDays) {
    for (const dow of ALL_WEEKDAYS_ORDER) {
      const prev = byDay.get(dow)!;
      byDay.set(dow, { ...prev, enabled: false });
    }
  }

  for (const patch of incomingDays) {
    const dow = Number(patch.dayOfWeek);
    if (!Number.isInteger(dow) || dow < 0 || dow > 6) continue;
    const prev = byDay.get(dow)!;
    const enabled = Boolean(patch.enabled);
    const startTime = normalizeTimeHHMM(patch.startTime, prev.startTime || '09:00');
    let endTime = normalizeTimeHHMM(patch.endTime, prev.endTime || '17:00');
    if (enabled && parseTimeToMinutes(endTime) <= parseTimeToMinutes(startTime)) {
      const bumpedMins = Math.min(23 * 60 + 30, parseTimeToMinutes(startTime) + 60);
      endTime = `${String(Math.floor(bumpedMins / 60)).padStart(2, '0')}:${String(bumpedMins % 60).padStart(2, '0')}`;
    }
    const repeats =
      typeof patch.repeats === 'boolean'
        ? patch.repeats
        : enabled
          ? (prev.repeats !== undefined ? prev.repeats : true)
          : prev.repeats ?? false;

    byDay.set(dow, {
      dayOfWeek: dow,
      enabled,
      startTime,
      endTime,
      repeats,
    });
  }

  return ALL_WEEKDAYS_ORDER.map((dow) => byDay.get(dow)!);
}

/**
 * Normalizes a list of schedule blocks while preserving different times per day
 * AND multiple blocks on the same day.
 */
export function buildMultiBlockScheduleWindows(
  blocks: ReadonlyArray<VoiceDayAvailabilityPatch>
): StudentScheduleWindow[] {
  const validBlocks: StudentScheduleWindow[] = [];
  const seen = new Set<string>();

  for (const patch of blocks) {
    if (!patch || patch.enabled === false) continue;
    const dow = Number(patch.dayOfWeek);
    if (!Number.isInteger(dow) || dow < 0 || dow > 6) continue;
    const startTime = normalizeTimeHHMM(patch.startTime, '18:00');
    let endTime = normalizeTimeHHMM(patch.endTime, '19:00');
    if (parseTimeToMinutes(endTime) <= parseTimeToMinutes(startTime)) {
      const bumpedMins = Math.min(23 * 60 + 30, parseTimeToMinutes(startTime) + 60);
      endTime = `${String(Math.floor(bumpedMins / 60)).padStart(2, '0')}:${String(bumpedMins % 60).padStart(2, '0')}`;
    }
    const dedupeKey = `${dow}|${startTime}|${endTime}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    validBlocks.push({
      dayOfWeek: dow,
      enabled: true,
      startTime,
      endTime,
      repeats: patch.repeats !== false,
    });
  }

  // Sort deterministically Mon..Sun, then chronologically by startTime
  validBlocks.sort((a, b) => {
    const orderA = ALL_WEEKDAYS_ORDER.indexOf(a.dayOfWeek);
    const orderB = ALL_WEEKDAYS_ORDER.indexOf(b.dayOfWeek);
    if (orderA !== orderB) return orderA - orderB;
    return parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime);
  });

  return validBlocks;
}

/** Sums total enabled study minutes across all schedule blocks (including multiple blocks per day). */
export function calculateWeeklyScheduleMinutes(
  windows: ReadonlyArray<ScheduledStudyWindow> | null | undefined
): number {
  if (!Array.isArray(windows)) return 0;
  let total = 0;
  for (const w of windows) {
    if (!w || !w.enabled) continue;
    total += calculateWindowDurationMinutes(w.startTime, w.endTime, true);
  }
  return total;
}

/**
 * Fallback persistence when a voice availability update arrives while the
 * Disponibilidad tab is not mounted (e.g., speaking from the Chat screen).
 */
export function applyVoiceAvailabilityToLocalStorage(
  studentStorageKey: string,
  payload: VoiceAvailabilityUpdatePayload
): StudentScheduleWindow[] | null {
  try {
    if (typeof payload.weeklyGoalHours === 'number' && Number.isFinite(payload.weeklyGoalHours)) {
      const clamped = Math.max(1, Math.min(40, Math.round(payload.weeklyGoalHours)));
      const rawAccount = localStorage.getItem('voyager_user_account');
      if (rawAccount) {
        const parsed = JSON.parse(rawAccount);
        if (parsed && typeof parsed === 'object') {
          parsed.timePerWeek = `${clamped} hr/wk`;
          localStorage.setItem('voyager_user_account', JSON.stringify(parsed));
          window.dispatchEvent(new Event('voyager_profile_updated'));
        }
      }
    }

    if ((Array.isArray(payload.days) && payload.days.length > 0) || payload.replaceAllDays) {
      const safeKey = `voyager_student_availability_${(studentStorageKey || 'default').toLowerCase().replace(/[^a-z0-9@._-]+/g, '_')}`;
      const weeksKey = `${safeKey}_weeks`;
      let base: StudentScheduleWindow[] = [];
      try {
        const rawBase = localStorage.getItem(safeKey);
        if (rawBase) {
          const parsedBase = JSON.parse(rawBase);
          if (Array.isArray(parsedBase)) base = parsedBase;
        }
      } catch {
        // ignore
      }

      const today = new Date();
      const dow = today.getDay();
      const diffToMonday = dow === 0 ? -6 : 1 - dow;
      const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diffToMonday);
      const weekKey = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;

      let overrides: Record<string, StudentScheduleWindow[]> = {};
      try {
        const rawWeeks = localStorage.getItem(weeksKey);
        if (rawWeeks) {
          const parsedWeeks = JSON.parse(rawWeeks);
          if (parsedWeeks && typeof parsedWeeks === 'object' && !Array.isArray(parsedWeeks)) {
            overrides = parsedWeeks;
          }
        }
      } catch {
        // ignore
      }

      const activeList = overrides[weekKey] || base;
      const merged = mergeVoiceAvailabilityWindows(activeList, payload);
      overrides[weekKey] = merged;
      localStorage.setItem(safeKey, JSON.stringify(merged));
      localStorage.setItem(weeksKey, JSON.stringify(overrides));
      return merged;
    }
  } catch {
    // Ignore localStorage quota/parse issues
  }
  return null;
}

