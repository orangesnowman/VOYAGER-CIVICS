/**
 * Voyager Voice Personal Assistant — App-Wide Action Handlers
 *
 * Pure domain + client persistence layer enabling USA Voyager to act as a
 * voice-first personal assistant across the entire application:
 *  - Update personal profile details, goals, CEFR level, weekly hours & interests
 *  - Create custom student lessons (and optionally start practicing immediately)
 *  - Schedule personal study tasks & reminders on the student's calendar
 *  - Navigate smoothly between app sections & tabs on voice command
 */

import { auth } from '../services/firebaseAuth';
import { saveUserProfile } from '../services/userProfileService';
import { assignHomeworkToStudent } from '../services/teacherStudentService';
import { emitVoyagerEcosystemEvent } from '../services/voyagerSystemContext';
import {
  StudentScheduleWindow,
  VoiceDayAvailabilityPatch,
  calculateWindowDurationMinutes,
  formatDurationShort,
} from './WeeklyTimeManagement';

export const VOYAGER_ASSISTANT_NAVIGATE_EVENT = 'voyager:assistant-navigate';
export const VOYAGER_ASSISTANT_START_LESSON_EVENT = 'voyager:assistant-start-lesson';
export const VOYAGER_PERSONAL_TASKS_UPDATED_EVENT = 'voyager_personal_tasks_updated';

export type VoiceAssistantSection =
  | 'personal'
  | 'interests'
  | 'time'
  | 'availability'
  | 'payments'
  | 'certificates'
  | 'analysis'
  | 'lessons'
  | 'calendar'
  | 'messaging'
  | 'chat'
  | 'conversations';

export interface VoiceProfileUpdatePayload {
  firstName?: string;
  lastName?: string;
  age?: number;
  country?: string;
  city?: string;
  usState?: string;
  education?: string;
  goal?: string;
  level?: string;
  phone?: string;
  weeklyGoalHours?: number;
  addInterests?: string[];
  removeInterests?: string[];
  replaceInterests?: string[];
}

export interface VoiceCreateCustomLessonPayload {
  title: string;
  objective?: string;
  instructions?: string;
  level?: string;
  estimatedMinutes?: number;
  category?: string;
  dueDate?: string;
  startImmediately?: boolean;
}

export interface VoiceCreateCalendarTaskItem {
  title: string;
  dateKey?: string; // YYYY-MM-DD
  time?: string; // Optional HH:MM display prefix
  startTime?: string; // Optional HH:MM start time
  endTime?: string; // Optional HH:MM end time
  interval?: 'once' | 'daily' | 'weekly' | 'biweekly' | 'monthly';
  category?: 'task' | 'reminder' | 'interest' | 'goal' | 'event';
  notes?: string;
}

export interface VoiceCreateCalendarTaskPayload extends Partial<VoiceCreateCalendarTaskItem> {
  /** Optional batch of multiple study sessions/tasks to register in one call */
  tasks?: VoiceCreateCalendarTaskItem[];
}

export interface VoiceNavigationPayload {
  section: VoiceAssistantSection;
}

export type VoiceAssistantAction =
  | { type: 'update_student_profile'; payload: VoiceProfileUpdatePayload }
  | { type: 'create_custom_lesson'; payload: VoiceCreateCustomLessonPayload }
  | { type: 'create_calendar_task'; payload: VoiceCreateCalendarTaskPayload }
  | { type: 'navigate_app_section'; payload: VoiceNavigationPayload };

function formatLocalDateKey(date: Date = new Date()): string {
  const yr = date.getFullYear();
  const mo = String(date.getMonth() + 1).padStart(2, '0');
  const dy = String(date.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
}

export function sanitizeDateKey(raw?: string): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
  }
  return formatLocalDateKey(new Date());
}

/**
 * Pure helper to merge interest updates (replace / add / remove) case-insensitively
 * into Voyager's comma-separated interests string.
 */
export function mergeInterestList(
  currentRaw: string | undefined,
  ops: {
    replaceInterests?: string[];
    addInterests?: string[];
    removeInterests?: string[];
  }
): string {
  let list = (currentRaw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (Array.isArray(ops.replaceInterests)) {
    const seen = new Set<string>();
    list = [];
    for (const item of ops.replaceInterests) {
      const cleaned = String(item || '').trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(cleaned);
      }
    }
  }

  if (Array.isArray(ops.addInterests) && ops.addInterests.length > 0) {
    for (const item of ops.addInterests) {
      const cleaned = String(item || '').trim();
      if (!cleaned) continue;
      if (!list.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) {
        list.push(cleaned);
      }
    }
  }

  if (Array.isArray(ops.removeInterests) && ops.removeInterests.length > 0) {
    const removeSet = new Set(
      ops.removeInterests.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean)
    );
    list = list.filter((existing) => !removeSet.has(existing.toLowerCase()));
  }

  return list.join(', ');
}

function readStoredAccount(): Record<string, any> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem('voyager_user_account');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

/**
 * Applies voice-requested student profile and/or interest updates to localStorage,
 * Firestore, and live Voyager UI listeners.
 */
export async function applyVoiceProfileUpdate(
  payload: VoiceProfileUpdatePayload
): Promise<{ success: boolean; updatedFields: string[]; profile: Record<string, any> }> {
  const existing = readStoredAccount();
  const updated: Record<string, any> = { ...existing };
  const updatedFields: string[] = [];

  if (typeof payload.firstName === 'string' && payload.firstName.trim()) {
    updated.firstName = payload.firstName.trim();
    updatedFields.push('firstName');
  }
  if (typeof payload.lastName === 'string' && payload.lastName.trim()) {
    updated.lastName = payload.lastName.trim();
    updatedFields.push('lastName');
  }
  if (updatedFields.includes('firstName') || updatedFields.includes('lastName')) {
    const fullName = `${updated.firstName || ''} ${updated.lastName || ''}`.trim();
    if (fullName) updated.name = fullName;
  }
  if (typeof payload.age === 'number' && Number.isFinite(payload.age)) {
    const clampedAge = Math.max(5, Math.min(120, Math.round(payload.age)));
    updated.age = clampedAge;
    updatedFields.push('age');
  }
  if (typeof payload.country === 'string' && payload.country.trim()) {
    updated.country = payload.country.trim();
    updatedFields.push('country');
  }
  if (typeof payload.city === 'string' && payload.city.trim()) {
    updated.city = payload.city.trim();
    updatedFields.push('city');
  }
  if (typeof payload.usState === 'string' && payload.usState.trim()) {
    updated.usState = payload.usState.trim();
    updated.state = payload.usState.trim();
    updatedFields.push('usState');
  }
  if (typeof payload.education === 'string' && payload.education.trim()) {
    updated.education = payload.education.trim();
    updatedFields.push('education');
  }
  if (typeof payload.goal === 'string' && payload.goal.trim()) {
    updated.goal = payload.goal.trim();
    updated.learningGoal = payload.goal.trim();
    updatedFields.push('goal');
  }
  if (typeof payload.level === 'string' && payload.level.trim()) {
    const cleanedLevel = payload.level.trim();
    updated.levelEstimate = cleanedLevel;
    updated.englishLevel = cleanedLevel;
    updated.cefrLevel = cleanedLevel;
    updatedFields.push('level');
  }
  if (typeof payload.phone === 'string' && payload.phone.trim()) {
    updated.phone = payload.phone.trim();
    updatedFields.push('phone');
  }
  if (typeof payload.weeklyGoalHours === 'number' && Number.isFinite(payload.weeklyGoalHours)) {
    const clamped = Math.max(1, Math.min(40, Math.round(payload.weeklyGoalHours)));
    updated.timePerWeek = `${clamped} hr/wk`;
    updatedFields.push('timePerWeek');
  }

  const hasInterestChange =
    Array.isArray(payload.replaceInterests) ||
    (Array.isArray(payload.addInterests) && payload.addInterests.length > 0) ||
    (Array.isArray(payload.removeInterests) && payload.removeInterests.length > 0);

  if (hasInterestChange) {
    updated.interests = mergeInterestList(updated.interests, {
      replaceInterests: payload.replaceInterests,
      addInterests: payload.addInterests,
      removeInterests: payload.removeInterests,
    });
    updatedFields.push('interests');
  }

  if (typeof window !== 'undefined' && updatedFields.length > 0) {
    try {
      localStorage.setItem('voyager_user_account', JSON.stringify(updated));
    } catch {
      // ignore quota errors
    }
    window.dispatchEvent(new Event('voyager_profile_updated'));
    emitVoyagerEcosystemEvent({
      kind: 'profile_updated',
      sourceCard: 'Información Personal',
      summaryEn: `Profile updated via Voyager voice (${updatedFields.join(', ')}).`,
      summaryEs: `Perfil actualizado por voz con Voyager (${updatedFields.join(', ')}).`,
    });

    try {
      const uid = auth?.currentUser?.uid || '';
      await saveUserProfile(uid, updated);
    } catch {
      // Keep local update even if offline
    }
  }

  return { success: updatedFields.length > 0, updatedFields, profile: updated };
}

/**
 * Creates a real custom student lesson saved into the unified student assignments
 * store (origin: 'student'), updates Lessons & Calendar live, and optionally launches
 * guided voice practice immediately.
 */
export async function applyVoiceCreateCustomLesson(
  payload: VoiceCreateCustomLessonPayload
): Promise<{ success: boolean; assignment?: Record<string, any> }> {
  const title = String(payload.title || '').trim();
  if (!title) return { success: false };

  const account = readStoredAccount();
  const studentId = account.id || account.uid || account.studentId || 'STU-001';
  const defaultLevel = account.cefrLevel || account.englishLevel || account.levelEstimate || 'B1';
  const level = String(payload.level || defaultLevel).trim().toUpperCase().slice(0, 12) || 'B1';
  const estimatedMinutes =
    typeof payload.estimatedMinutes === 'number' && Number.isFinite(payload.estimatedMinutes)
      ? Math.max(10, Math.min(120, Math.round(payload.estimatedMinutes)))
      : 20;
  const objective =
    String(payload.objective || '').trim() ||
    `Practicar conversación práctica en inglés enfocada en: ${title}.`;
  const instructions =
    String(payload.instructions || '').trim() ||
    `Práctica guiada por voz con USA Voyager sobre "${title}". Enfócate en respuestas claras, vocabulario natural y pronunciación en contexto real.`;
  const category = String(payload.category || 'Custom').trim() || 'Custom';
  const dueDate = payload.dueDate ? sanitizeDateKey(payload.dueDate) : undefined;
  const lessonId = `custom-voice-lesson-${Date.now()}`;

  const created = await assignHomeworkToStudent({
    studentId,
    lessonId,
    title,
    instructions,
    objective,
    category,
    level,
    estimatedMinutes,
    dueDate,
    origin: 'student',
  });

  const launchableLesson = {
    ...created,
    id: created.id || lessonId,
    lessonId,
    title,
    objective,
    instructions,
    category,
    level,
    estimatedMinutes,
    dueDate,
    origin: 'student' as const,
    status: 'assigned' as const,
  };

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('voyager_assignments_updated'));
    emitVoyagerEcosystemEvent({
      kind: 'custom_class_created',
      sourceCard: 'Lecciones',
      summaryEn: `Custom lesson created via voice: "${title}" (${level}, ${estimatedMinutes} min).`,
      summaryEs: `Lección personalizada creada por voz: "${title}" (${level}, ${estimatedMinutes} min).`,
    });

    if (payload.startImmediately) {
      window.dispatchEvent(
        new CustomEvent(VOYAGER_ASSISTANT_START_LESSON_EVENT, {
          detail: { lesson: launchableLesson, assignment: launchableLesson },
        })
      );
    }
  }

  return { success: true, assignment: launchableLesson };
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

/** Computes the next local YYYY-MM-DD occurrence (including today) for a weekday (0=Sun..6=Sat). */
export function getNextDateKeyForWeekday(dayOfWeek: number, referenceDate: Date = new Date()): string {
  const safeDow = ((Math.round(dayOfWeek) % 7) + 7) % 7;
  const offset = (safeDow - referenceDate.getDay() + 7) % 7;
  const target = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + offset
  );
  return formatLocalDateKey(target);
}

/**
 * Pure helper that reconciles an existing personal task list with voice-updated
 * weekly availability windows so every scheduled study day appears as a saved task
 * in the Voyager Calendar without duplicating or erasing manual tasks.
 */
export function mergeAvailabilityScheduleIntoCalendarTasks(
  existingTasks: ReadonlyArray<Record<string, any>>,
  mergedWindows: ReadonlyArray<StudentScheduleWindow>,
  options: {
    studentId: string;
    explicitDays?: ReadonlyArray<VoiceDayAvailabilityPatch>;
    replaceAllDays?: boolean;
    referenceDate?: Date;
    selectedLang?: 'EN' | 'ES';
  }
): Record<string, any>[] {
  const isEn = options.selectedLang === 'EN';
  const refDate = options.referenceDate || new Date();
  const explicitDaySet =
    !options.replaceAllDays && Array.isArray(options.explicitDays) && options.explicitDays.length > 0
      ? new Set(options.explicitDays.map((d) => Number(d.dayOfWeek)))
      : null;

  const targetWindows = explicitDaySet
    ? mergedWindows.filter((w) => explicitDaySet.has(w.dayOfWeek))
    : mergedWindows;

  const idsToReplace = new Set<string>();
  if (options.replaceAllDays) {
    for (let dow = 0; dow <= 6; dow++) {
      idsToReplace.add(`avail_study_dow_${dow}`);
    }
  } else {
    for (const w of targetWindows) {
      idsToReplace.add(`avail_study_dow_${w.dayOfWeek}`);
    }
  }

  const preservedTasks = existingTasks.filter((t) => !idsToReplace.has(String(t?.id || '')));
  const nextScheduleTasks: Record<string, any>[] = [];

  for (const w of targetWindows) {
    if (!w.enabled) continue;
    const mins = calculateWindowDurationMinutes(w.startTime, w.endTime, true);
    const durLabel = formatDurationShort(mins);
    const dayName = isEn
      ? WEEKDAY_NAMES_EN[w.dayOfWeek] || String(w.dayOfWeek)
      : WEEKDAY_NAMES_ES[w.dayOfWeek] || String(w.dayOfWeek);
    const dateKey = getNextDateKeyForWeekday(w.dayOfWeek, refDate);
    const interval = w.repeats === false ? 'once' : 'weekly';

    nextScheduleTasks.push({
      id: `avail_study_dow_${w.dayOfWeek}`,
      studentId: options.studentId,
      dateKey,
      interval,
      title: isEn
        ? `Study session (${w.startTime} – ${w.endTime})`
        : `Sesión de estudio (${w.startTime} – ${w.endTime})`,
      objective: isEn
        ? `Scheduled study availability: ${dayName} ${w.startTime}–${w.endTime} (${durLabel}).`
        : `Horario de estudio programado: ${dayName} de ${w.startTime} a ${w.endTime} (${durLabel}).`,
      category: 'task',
      completed: false,
      createdAt: new Date().toISOString(),
    });
  }

  return [...nextScheduleTasks, ...preservedTasks];
}

/**
 * Persists study tasks derived from voice-updated weekly availability windows
 * directly into 'voyager_student_personal_tasks' and refreshes live Calendar views.
 */
export function syncAvailabilityScheduleToCalendarTasks(
  mergedWindows: ReadonlyArray<StudentScheduleWindow>,
  options?: {
    explicitDays?: ReadonlyArray<VoiceDayAvailabilityPatch>;
    replaceAllDays?: boolean;
    selectedLang?: 'EN' | 'ES';
  }
): { success: boolean; syncedCount: number } {
  if (typeof window === 'undefined') return { success: false, syncedCount: 0 };

  const account = readStoredAccount();
  const studentId = account.id || account.uid || account.studentId || 'STU-001';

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

  const updatedTasks = mergeAvailabilityScheduleIntoCalendarTasks(currentTasks, mergedWindows, {
    studentId,
    explicitDays: options?.explicitDays,
    replaceAllDays: options?.replaceAllDays,
    selectedLang: options?.selectedLang,
  });

  try {
    localStorage.setItem('voyager_student_personal_tasks', JSON.stringify(updatedTasks));
  } catch {
    // ignore
  }

  const syncedCount = updatedTasks.filter((t) => String(t.id || '').startsWith('avail_study_dow_')).length;
  window.dispatchEvent(new Event(VOYAGER_PERSONAL_TASKS_UPDATED_EVENT));
  emitVoyagerEcosystemEvent({
    kind: 'calendar_task_updated',
    sourceCard: 'Calendario',
    summaryEn: `Study schedule synced to Voyager Calendar (${syncedCount} scheduled study tasks).`,
    summaryEs: `Horario de estudio registrado en el Calendario de Voyager (${syncedCount} sesiones programadas).`,
  });

  return { success: true, syncedCount };
}

function buildCalendarTaskRecord(
  item: VoiceCreateCalendarTaskItem,
  studentId: string,
  index: number
): Record<string, any> | null {
  const rawTitle = String(item.title || '').trim();
  if (!rawTitle) return null;

  const dateKey = sanitizeDateKey(item.dateKey);
  const allowedIntervals = new Set(['once', 'daily', 'weekly', 'biweekly', 'monthly']);
  const interval = allowedIntervals.has(String(item.interval || 'once'))
    ? (item.interval as 'once' | 'daily' | 'weekly' | 'biweekly' | 'monthly')
    : 'once';
  const allowedCategories = new Set(['task', 'reminder', 'interest', 'goal', 'event']);
  const category = allowedCategories.has(String(item.category || 'task'))
    ? (item.category as 'task' | 'reminder' | 'interest' | 'goal' | 'event')
    : 'task';

  const start = typeof item.startTime === 'string' && item.startTime.trim() ? item.startTime.trim() : '';
  const end = typeof item.endTime === 'string' && item.endTime.trim() ? item.endTime.trim() : '';
  const singleTime = typeof item.time === 'string' && item.time.trim() ? item.time.trim() : '';
  const timeRange = start && end ? `${start} – ${end}` : start || singleTime;

  const hasTimeInTitle = timeRange && rawTitle.includes(start || singleTime);
  const title = timeRange && !hasTimeInTitle ? `${rawTitle} (${timeRange})` : rawTitle;

  const noteParts: string[] = [];
  if (timeRange) noteParts.push(timeRange);
  if (typeof item.notes === 'string' && item.notes.trim()) {
    noteParts.push(item.notes.trim());
  }

  return {
    id: `voice_task_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    studentId,
    dateKey,
    interval,
    title,
    objective: noteParts.length > 0 ? noteParts.join(' — ') : undefined,
    category,
    completed: false,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Adds one or more student-owned personal study tasks or reminders to the Calendar
 * ('voyager_student_personal_tasks') and refreshes live Calendar views.
 */
export function applyVoiceCreateCalendarTask(
  payload: VoiceCreateCalendarTaskPayload
): { success: boolean; task?: Record<string, any>; tasks?: Record<string, any>[] } {
  const account = readStoredAccount();
  const studentId = account.id || account.uid || account.studentId || 'STU-001';

  const incomingItems: VoiceCreateCalendarTaskItem[] =
    Array.isArray(payload?.tasks) && payload.tasks.length > 0
      ? payload.tasks
      : payload?.title
        ? [payload as VoiceCreateCalendarTaskItem]
        : [];

  const createdRecords = incomingItems
    .map((item, idx) => buildCalendarTaskRecord(item, studentId, idx))
    .filter(Boolean) as Record<string, any>[];

  if (createdRecords.length === 0) return { success: false };

  if (typeof window !== 'undefined') {
    let currentTasks: any[] = [];
    try {
      const raw = localStorage.getItem('voyager_student_personal_tasks');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) currentTasks = parsed;
      }
    } catch {
      // ignore
    }

    // Deduplicate identical (dateKey + lowercase title) entries so re-confirming doesn't double-add
    const newKeys = new Set(
      createdRecords.map((r) => `${r.dateKey}::${String(r.title).toLowerCase()}`)
    );
    const dedupedExisting = currentTasks.filter(
      (t) => !newKeys.has(`${t?.dateKey}::${String(t?.title || '').toLowerCase()}`)
    );
    const updatedTasks = [...createdRecords, ...dedupedExisting];
    try {
      localStorage.setItem('voyager_student_personal_tasks', JSON.stringify(updatedTasks));
    } catch {
      // ignore
    }

    window.dispatchEvent(new Event(VOYAGER_PERSONAL_TASKS_UPDATED_EVENT));
    const summaryTitles = createdRecords.map((r) => `"${r.title}" (${r.dateKey})`).join(', ');
    emitVoyagerEcosystemEvent({
      kind: 'calendar_task_updated',
      sourceCard: 'Calendario',
      summaryEn: `Calendar study task(s) saved via voice: ${summaryTitles}.`,
      summaryEs: `Tarea(s) de estudio guardada(s) por voz en el Calendario: ${summaryTitles}.`,
    });
  }

  return { success: true, task: createdRecords[0], tasks: createdRecords };
}

/**
 * Dispatches a smooth app-wide navigation request to open the requested
 * Voyager section or profile tab.
 */
export function dispatchVoiceNavigation(payload: VoiceNavigationPayload): void {
  if (typeof window === 'undefined' || !payload?.section) return;
  window.dispatchEvent(
    new CustomEvent(VOYAGER_ASSISTANT_NAVIGATE_EVENT, {
      detail: { section: payload.section },
    })
  );
}

/**
 * Unified dispatcher called by useConversationEngine when server.ts forwards a
 * personal-assistant tool call from Gemini Live.
 */
export async function executeVoiceAssistantAction(action: VoiceAssistantAction): Promise<void> {
  if (!action || typeof action !== 'object') return;
  switch (action.type) {
    case 'update_student_profile':
      await applyVoiceProfileUpdate(action.payload || {});
      return;
    case 'create_custom_lesson':
      await applyVoiceCreateCustomLesson(action.payload);
      return;
    case 'create_calendar_task':
      applyVoiceCreateCalendarTask(action.payload);
      return;
    case 'navigate_app_section':
      dispatchVoiceNavigation(action.payload);
      return;
  }
}
