import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Play, X, Clock, Plus, Trash2, Check, CheckCircle2, Maximize, Minimize, GraduationCap, User, Users, Bot, RefreshCw, Pencil, ExternalLink, CalendarCheck, MapPin, ArrowRight } from 'lucide-react';
import { FourDotsGridIcon } from './FourDotsGridIcon';
import { SavedChatSession } from './SavedChatsModal';
import { UnifiedAssignment, fetchUnifiedStudentAssignments, updateUnifiedAssignmentStatus, parseDateToKey, assignHomeworkToStudent } from '../services/teacherStudentService';
import { emitVoyagerEcosystemEvent, VOYAGER_ECOSYSTEM_EVENT } from '../services/voyagerSystemContext';
import { getMasterLessons } from '../data/masterLessonsData';
import { WarningExclamationIcon } from './WarningExclamationIcon';
import { VOYAGER_PERSONAL_TASKS_UPDATED_EVENT } from '../domain/VoyagerVoiceAssistant';
import {
  CALENDAR_CATEGORY_LABELS,
  loadPersonalizedCalendarPlan,
  type PersonalizedCalendarPlan,
} from '../domain/PersonalizedCalendarPlanner';
import { initAuth, auth } from '../services/firebaseAuth';
import {
  GoogleCalendarEventItem,
  GoogleCalendarListEntry,
  isGoogleCalendarConnected,
  connectGoogleCalendarInteractive,
  fetchUserGoogleCalendars,
  fetchGoogleCalendarEvents,
  createGoogleCalendarEvent,
  updateGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
} from '../services/googleCalendarService';

const CalendarPlusInsideIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M8 2v4" />
    <path d="M16 2v4" />
    <rect width="18" height="18" x="3" y="4" rx="2" />
    <path d="M3 10h18" />
    <path d="M12 13.5v5" />
    <path d="M9.5 16h5" />
  </svg>
);

export type PersonalTaskInterval = 'once' | 'daily' | 'weekly' | 'biweekly' | 'monthly';

export interface StudentPersonalTask {
  id: string;
  studentId: string;
  dateKey: string; // YYYY-MM-DD
  interval?: PersonalTaskInterval;
  title: string;
  objective?: string;
  category: 'task' | 'reminder' | 'interest' | 'goal' | 'event';
  completed: boolean;
  createdAt: string;
  commercialStatus?: 'confirmed' | 'pending_confirmation' | 'conflict_attention';
  commercialKind?: 'autonomous_voyager' | 'group_teacher' | 'private_teacher' | 'intro_consultation';
  isDemoSimulation?: boolean;
}

/** Pure check for whether a recurring or one-time personal task occurs on targetDateKey (YYYY-MM-DD). */
export function checkPersonalTaskOccursOnDate(task: Pick<StudentPersonalTask, 'dateKey' | 'interval'>, targetDateKey: string): boolean {
  if (task.dateKey === targetDateKey) return true;
  const interval = task.interval || 'once';
  if (interval === 'once') return false;
  const startParts = task.dateKey.split('-').map(Number);
  const targetParts = targetDateKey.split('-').map(Number);
  if (startParts.length !== 3 || targetParts.length !== 3) return false;
  const startUtc = Date.UTC(startParts[0], startParts[1] - 1, startParts[2]);
  const targetUtc = Date.UTC(targetParts[0], targetParts[1] - 1, targetParts[2]);
  if (targetUtc < startUtc) return false;
  const diffDays = Math.round((targetUtc - startUtc) / 86400000);
  if (interval === 'daily') return true;
  if (interval === 'weekly') return diffDays % 7 === 0;
  if (interval === 'biweekly') return diffDays % 14 === 0;
  if (interval === 'monthly') return targetParts[2] === startParts[2];
  return false;
}

/**
 * Pure determination for Voyager's Intelligent Calendar Default View:
 * Returns 'day' if there is at least one pending (incomplete) activity scheduled for targetDateKey,
 * otherwise 'month'.
 */
export function resolveIntelligentCalendarDefaultView(params: {
  todayKey: string;
  personalTasks: ReadonlyArray<Pick<StudentPersonalTask, 'dateKey' | 'interval' | 'completed'>>;
  todayAssignments: ReadonlyArray<Pick<UnifiedAssignment, 'status' | 'progressPercentage'>>;
  hasPendingMockupToday?: boolean;
}): 'day' | 'month' {
  const hasPendingPersonal = params.personalTasks.some(
    (t) => !t.completed && checkPersonalTaskOccursOnDate(t, params.todayKey)
  );
  if (hasPendingPersonal) return 'day';

  const hasPendingAssignment = params.todayAssignments.some(
    (a) => !(a.status === 'COMPLETED' || a.status === 'GRADED' || (a.progressPercentage || 0) >= 100)
  );
  if (hasPendingAssignment) return 'day';

  if (params.hasPendingMockupToday) return 'day';
  return 'month';
}

/** Strips redundant trailing parenthetical time ranges like "(17:00 – 18:00)" when objective already shows the time. */
export function getCleanPersonalTaskTitle(title: string, objective?: string): string {
  const safeTitle = String(title || '').trim();
  if (!objective || !objective.trim()) return safeTitle;
  const hasTimeInObjective = /\b\d{1,2}:\d{2}\b/.test(objective);
  if (!hasTimeInObjective) return safeTitle;
  const stripped = safeTitle
    .replace(/\s*\(\s*\d{1,2}:\d{2}(?:\s*[–-]\s*\d{1,2}:\d{2})?\s*\)\s*$/, '')
    .trim();
  return stripped || safeTitle;
}

interface ActivityCalendarProps {
  selectedLang: 'EN' | 'ES';
  savedChats: SavedChatSession[];
  targetGoalMinutes?: number;
  onLoadChat?: (chat: SavedChatSession) => void;
  onAskVoyager?: (prompt: string) => void;
  onStartLesson?: (lesson: any, assignment?: UnifiedAssignment) => void;
  user?: any;
  isBrandNewOrGuest?: boolean;
  isFullPage?: boolean;
  onFullPageChange?: (next: boolean) => void;
  hideInlineFullPageToggle?: boolean;
}

export const ActivityCalendar: React.FC<ActivityCalendarProps> = ({
  selectedLang,
  savedChats,
  targetGoalMinutes = 20,
  onLoadChat,
  onAskVoyager,
  onStartLesson,
  user,
  isBrandNewOrGuest = false,
  isFullPage: controlledIsFullPage,
  onFullPageChange,
  hideInlineFullPageToggle = false,
}) => {
  // Helper to format a Date into user's local YYYY-MM-DD
  const formatLocalDateKey = (d: Date) => {
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const dy = String(d.getDate()).padStart(2, '0');
    return `${yr}-${mo}-${dy}`;
  };

  // Automatic current local date detection using device time zone
  const [todayKey, setTodayKey] = useState<string>(() => formatLocalDateKey(new Date()));
  const [currentMonth, setCurrentMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day' | 'tasks'>(() => {
    if (typeof window === 'undefined') return 'month';
    try {
      const initTodayKey = formatLocalDateKey(new Date());
      const raw = localStorage.getItem('voyager_student_personal_tasks');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return resolveIntelligentCalendarDefaultView({
            todayKey: initTodayKey,
            personalTasks: parsed,
            todayAssignments: [],
          });
        }
      }
    } catch {
      // ignore
    }
    return 'month';
  });
  const userManuallyChangedViewRef = useRef<boolean>(false);
  const hasEvaluatedEntryDefaultRef = useRef<boolean>(false);
  const [hasLoadedInitialAssignments, setHasLoadedInitialAssignments] = useState<boolean>(false);
  const [taskFilter, setTaskFilter] = useState<'all' | 'assigned' | 'personal' | 'completed'>('all');
  const [tasksPage, setTasksPage] = useState<number>(1);
  const [personalTasksPage, setPersonalTasksPage] = useState<number>(1);
  const [completedTasksPage, setCompletedTasksPage] = useState<number>(1);
  const [selectedDay, setSelectedDay] = useState<string>(() => formatLocalDateKey(new Date()));
  const [assignments, setAssignments] = useState<UnifiedAssignment[]>([]);
  const [isLoadingAssignments, setIsLoadingAssignments] = useState<boolean>(false);
  const [isAddingTask, setIsAddingTask] = useState<boolean>(false);
  const [newTaskTitle, setNewTaskTitle] = useState<string>('');
  const [newTaskObjective, setNewTaskObjective] = useState<string>('');
  const [newTaskCategory, setNewTaskCategory] = useState<'task' | 'reminder' | 'interest' | 'goal' | 'event'>('task');
  const [newTaskDateKey, setNewTaskDateKey] = useState<string>(() => formatLocalDateKey(new Date()));
  const [newTaskInterval, setNewTaskInterval] = useState<PersonalTaskInterval>('once');
  const [isSavingTask, setIsSavingTask] = useState<boolean>(false);
  const [internalIsFullPage, setInternalIsFullPage] = useState<boolean>(false);
  const isFullPage = controlledIsFullPage !== undefined ? controlledIsFullPage : internalIsFullPage;
  const setIsFullPage = useCallback(
    (updater: boolean | ((prev: boolean) => boolean)) => {
      const nextValue = typeof updater === 'function' ? updater(isFullPage) : updater;
      if (controlledIsFullPage === undefined) {
        setInternalIsFullPage(nextValue);
      }
      onFullPageChange?.(nextValue);
    },
    [controlledIsFullPage, isFullPage, onFullPageChange]
  );

  // Google Calendar integration state
  const [isGoogleIntegrationModalOpen, setIsGoogleIntegrationModalOpen] = useState<boolean>(false);
  const [isGoogleConnected, setIsGoogleConnected] = useState<boolean>(false);
  const [googleAccountEmail, setGoogleAccountEmail] = useState<string | null>(null);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState<boolean>(false);
  const [isLoadingGoogleCalendars, setIsLoadingGoogleCalendars] = useState<boolean>(false);
  const [googleCalendars, setGoogleCalendars] = useState<GoogleCalendarListEntry[]>([]);
  const [selectedGoogleCalendar, setSelectedGoogleCalendar] = useState<GoogleCalendarListEntry | null>(null);
  const [googleCalendarMatchState, setGoogleCalendarMatchState] = useState<
    'idle' | 'matched' | 'multiple' | 'not_found' | 'manual'
  >('idle');
  const [showCalendarPicker, setShowCalendarPicker] = useState<boolean>(false);
  const [isSyncingGoogle, setIsSyncingGoogle] = useState<boolean>(false);
  const [googleEvents, setGoogleEvents] = useState<GoogleCalendarEventItem[]>([]);
  const [googleLastSyncedAt, setGoogleLastSyncedAt] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleStatusMessage, setGoogleStatusMessage] = useState<string | null>(null);

  const voyagerStudentMatches = useMemo(
    () => googleCalendars.filter((cal) => cal.summary.trim().toLowerCase() === 'voyager student'),
    [googleCalendars]
  );

  const canWriteSelectedCalendar = Boolean(
    selectedGoogleCalendar &&
      (selectedGoogleCalendar.accessRole === 'owner' || selectedGoogleCalendar.accessRole === 'writer')
  );

  // Optional Google Calendar fields in the "New Task or Reminder" inline form
  const [newTaskSyncToGoogle, setNewTaskSyncToGoogle] = useState<boolean>(false);
  const [newTaskAllDay, setNewTaskAllDay] = useState<boolean>(false);
  const [newTaskStartTime, setNewTaskStartTime] = useState<string>('09:00');
  const [newTaskEndTime, setNewTaskEndTime] = useState<string>('10:00');

  // Google Calendar Create / Edit Event Modal
  const [googleEventModal, setGoogleEventModal] = useState<{
    mode: 'create' | 'edit';
    eventId?: string;
    summary: string;
    dateKey: string;
    isAllDay: boolean;
    startTime: string;
    endTime: string;
    location: string;
    description: string;
    originalSummary?: string;
    originalDateKey?: string;
    originalTimeLabel?: string;
  } | null>(null);
  const [isSubmittingGoogleModal, setIsSubmittingGoogleModal] = useState<boolean>(false);

  // Mandatory explicit user confirmation modal for updating or deleting Google Calendar events
  const [pendingGoogleMutation, setPendingGoogleMutation] = useState<
    | {
        type: 'update';
        payload: {
          eventId: string;
          summary: string;
          dateKey: string;
          isAllDay: boolean;
          startTime: string;
          endTime: string;
          location: string;
          description: string;
          originalSummary?: string;
          originalDateKey?: string;
          originalTimeLabel?: string;
        };
      }
    | {
        type: 'delete';
        event: GoogleCalendarEventItem;
      }
    | null
  >(null);
  const [isExecutingGoogleMutation, setIsExecutingGoogleMutation] = useState<boolean>(false);

  // Batch export modal for exporting Voyager personal tasks & eligible assignments to "Voyager Student"
  type GoogleExportCandidate = {
    uid: string;
    kind: 'personal' | 'assignment';
    title: string;
    ownerLabel: string;
    description: string;
    originalDateKey: string;
    targetDateKey: string;
    isAllDay: boolean;
    startTime: string;
    endTime: string;
    selected: boolean;
    alreadyInCalendar: boolean;
  };
  const [googleExportModal, setGoogleExportModal] = useState<{
    items: GoogleExportCandidate[];
    existingEventsSnapshot: GoogleCalendarEventItem[];
    rescheduledPastItems: boolean;
  } | null>(null);
  const [isOpeningExportModal, setIsOpeningExportModal] = useState<boolean>(false);
  const [isExecutingGoogleExport, setIsExecutingGoogleExport] = useState<boolean>(false);
  const isInteractiveConnectingRef = useRef<boolean>(false);

  const handleManualViewModeChange = useCallback((nextMode: 'month' | 'week' | 'day' | 'tasks') => {
    userManuallyChangedViewRef.current = true;
    hasEvaluatedEntryDefaultRef.current = true;
    setViewMode(nextMode);
  }, []);

  useEffect(() => {
    if (!isFullPage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullPage(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullPage]);



  // Additional student-scheduled practice dates for teacher assignments
  const [extraPracticeDates, setExtraPracticeDates] = useState<Record<string, string[]>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = localStorage.getItem('voyager_assignment_extra_dates');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch (e) {}
    return {};
  });

  const handleAddPracticeDateToAssignment = (assignmentId: string, dateKey: string) => {
    if (!dateKey) return;
    setExtraPracticeDates(prev => {
      const existing = prev[assignmentId] || [];
      if (existing.includes(dateKey)) return prev;
      const updated = { ...prev, [assignmentId]: [...existing, dateKey] };
      try {
        localStorage.setItem('voyager_assignment_extra_dates', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  };

  // Student-owned personal tasks & reminders (persisted locally, strictly separate from teacher assignments)
  const [personalTasks, setPersonalTasks] = useState<StudentPersonalTask[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem('voyager_student_personal_tasks');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });

  const savePersonalTasks = (updated: StudentPersonalTask[]) => {
    setPersonalTasks(updated);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('voyager_student_personal_tasks', JSON.stringify(updated));
      } catch (e) {}
      const pendingCount = updated.filter((t) => !t.completed).length;
      emitVoyagerEcosystemEvent({
        kind: 'calendar_task_updated',
        sourceCard: 'Calendario',
        summaryEn: `Calendar study tasks updated (${pendingCount} pending).`,
        summaryEs: `Tareas de estudio del Calendario actualizadas (${pendingCount} pendientes).`,
      });
    }
  };

  // Automatically update the detected current date when the date changes
  useEffect(() => {
    const syncCurrentDate = () => {
      const key = formatLocalDateKey(new Date());
      setTodayKey(prev => (prev !== key ? key : prev));
    };

    const interval = setInterval(syncCurrentDate, 60000);
    const handleVisibility = () => {
      if (!document.hidden) syncCurrentDate();
    };
    window.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', syncCurrentDate);

    return () => {
      clearInterval(interval);
      window.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', syncCurrentDate);
    };
  }, []);

  const loadCalendarAssignments = useCallback(async () => {
    if (isBrandNewOrGuest) {
      setAssignments([]);
      setIsLoadingAssignments(false);
      setHasLoadedInitialAssignments(true);
      return;
    }
    setIsLoadingAssignments(true);
    try {
      const studentId = user?.id || user?.studentId || 'STU-001';
      const studentEmail = user?.email || 'theorangesnowman@gmail.com';
      const result = await fetchUnifiedStudentAssignments(studentId, studentEmail);
      setAssignments(result.assignments || []);
    } catch (e) {
      console.error('Failed to load calendar assignments:', e);
    } finally {
      setIsLoadingAssignments(false);
      setHasLoadedInitialAssignments(true);
    }
  }, [isBrandNewOrGuest, user?.id, user?.studentId, user?.email]);

  const activeCalendarPlanKey = user?.email || user?.name || (isBrandNewOrGuest ? 'demo_temp_profile' : 'student');
  const [personalizedPlan, setPersonalizedPlan] = useState<PersonalizedCalendarPlan | null>(() =>
    loadPersonalizedCalendarPlan(activeCalendarPlanKey)
  );
  const suppressMockups = Boolean(isBrandNewOrGuest || personalizedPlan);

  useEffect(() => {
    loadCalendarAssignments();

    const reloadPersonalizedPlan = () => {
      setPersonalizedPlan(loadPersonalizedCalendarPlan(activeCalendarPlanKey));
    };

    const reloadPersonalTasks = () => {
      try {
        const raw = localStorage.getItem('voyager_student_personal_tasks');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setPersonalTasks(parsed);
          }
        }
      } catch {
        // ignore
      }
      reloadPersonalizedPlan();
    };

    const handleUpdate = () => {
      loadCalendarAssignments();
      reloadPersonalTasks();
    };

    reloadPersonalizedPlan();
    window.addEventListener('voyager_assignments_updated', handleUpdate);
    window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, handleUpdate);
    window.addEventListener('voyager_profile_updated', handleUpdate);
    window.addEventListener('voyager_active_lessons_updated', handleUpdate);
    window.addEventListener('voyager_private_requests_updated', handleUpdate);
    window.addEventListener(VOYAGER_PERSONAL_TASKS_UPDATED_EVENT, reloadPersonalTasks);
    window.addEventListener('voyager:personal-tasks-updated', reloadPersonalTasks);
    return () => {
      window.removeEventListener('voyager_assignments_updated', handleUpdate);
      window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, handleUpdate);
      window.removeEventListener('voyager_profile_updated', handleUpdate);
      window.removeEventListener('voyager_active_lessons_updated', handleUpdate);
      window.removeEventListener('voyager_private_requests_updated', handleUpdate);
      window.removeEventListener(VOYAGER_PERSONAL_TASKS_UPDATED_EVENT, reloadPersonalTasks);
      window.removeEventListener('voyager:personal-tasks-updated', reloadPersonalTasks);
    };
  }, [activeCalendarPlanKey, loadCalendarAssignments]);

  const doesPersonalTaskOccurOnDate = (task: StudentPersonalTask, targetDateKey: string): boolean => {
    return checkPersonalTaskOccursOnDate(task, targetDateKey);
  };

  const getPersonalTaskIntervalLabel = (interval?: PersonalTaskInterval): string | null => {
    if (!interval || interval === 'once') return null;
    if (interval === 'daily') return selectedLang === 'EN' ? 'Daily' : 'Diario';
    if (interval === 'weekly') return selectedLang === 'EN' ? 'Weekly' : 'Semanal';
    if (interval === 'biweekly') return selectedLang === 'EN' ? 'Every 2 weeks' : 'Cada 2 semanas';
    if (interval === 'monthly') return selectedLang === 'EN' ? 'Monthly' : 'Mensual';
    return null;
  };

  const handleCreateStudentPersonalTask = async (fallbackDayKey?: string) => {
    const finalDate = newTaskDateKey || fallbackDayKey || selectedDay;
    if (!finalDate || !newTaskTitle.trim()) return;
    setIsSavingTask(true);
    try {
      const studentId = user?.id || user?.studentId || 'STU-001';
      const trimmedTitle = newTaskTitle.trim();
      const trimmedObjective = newTaskObjective.trim() || undefined;
      const newTask: StudentPersonalTask = {
        id: `ptask-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        studentId,
        dateKey: finalDate,
        interval: newTaskInterval,
        title: trimmedTitle,
        objective: trimmedObjective,
        category: newTaskCategory,
        completed: false,
        createdAt: new Date().toISOString()
      };
      const updated = [newTask, ...personalTasks];
      savePersonalTasks(updated);

      if (newTaskSyncToGoogle && isGoogleConnected && selectedGoogleCalendar?.id && canWriteSelectedCalendar) {
        const gcalRes = await createGoogleCalendarEvent({
          calendarId: selectedGoogleCalendar.id,
          summary: trimmedTitle,
          description: trimmedObjective,
          dateKey: finalDate,
          isAllDay: newTaskAllDay,
          startTime: newTaskStartTime,
          endTime: newTaskEndTime,
        });
        if (gcalRes.unauthorized) {
          setIsGoogleConnected(false);
          setGoogleCalendars([]);
          setSelectedGoogleCalendar(null);
          setGoogleCalendarMatchState('idle');
          setGoogleEvents([]);
          setGoogleError(
            selectedLang === 'EN'
              ? 'Google Calendar session expired. Task saved locally; sign in with Google to sync.'
              : 'La sesión de Google Calendar expiró. Tarea guardada localmente; conecta Google para sincronizar.'
          );
        } else if (!gcalRes.success) {
          setGoogleError(gcalRes.error || (selectedLang === 'EN' ? 'Could not add event to Google Calendar.' : 'No se pudo agregar el evento a Google Calendar.'));
        } else {
          setGoogleStatusMessage(
            selectedLang === 'EN'
              ? `Added "${trimmedTitle}" to "${selectedGoogleCalendar.summary}".`
              : `Se agregó "${trimmedTitle}" a "${selectedGoogleCalendar.summary}".`
          );
          void syncGoogleCalendarEventsRef.current(selectedGoogleCalendar);
        }
      }

      setNewTaskTitle('');
      setNewTaskObjective('');
      setNewTaskInterval('once');
      setNewTaskSyncToGoogle(false);
      setIsAddingTask(false);
    } catch (err) {
      console.error('Failed to create personal task:', err);
    } finally {
      setIsSavingTask(false);
    }
  };

  const handleTogglePersonalTask = (taskId: string) => {
    const updated = personalTasks.map(t => t.id === taskId ? { ...t, completed: !t.completed } : t);
    savePersonalTasks(updated);
  };

  const handleDeletePersonalTask = (taskId: string) => {
    const updated = personalTasks.filter(t => t.id !== taskId);
    savePersonalTasks(updated);
  };

  const handleViewTaskInCalendar = (rawDate?: string, fallbackKey?: string) => {
    let targetKey: string | null = null;
    if (rawDate) {
      const trimmed = rawDate.trim();
      const dmyMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (dmyMatch) {
        const dd = dmyMatch[1].padStart(2, '0');
        const mm = dmyMatch[2].padStart(2, '0');
        const yyyy = dmyMatch[3];
        targetKey = `${yyyy}-${mm}-${dd}`;
      } else {
        targetKey = parseDateToKey(trimmed) || null;
      }
    }
    const finalKey = targetKey || fallbackKey || selectedDay || todayKey;
    const parts = finalKey.split('-').map(Number);
    if (parts.length === 3 && !parts.some(Number.isNaN)) {
      setSelectedDay(finalKey);
      setCurrentMonth(new Date(parts[0], parts[1] - 1, 1));
    }
    setIsAddingTask(false);
    handleManualViewModeChange('month');
  };

  const formatShortDateLabel = (rawDate?: string) => {
    if (!rawDate) return '';
    const trimmed = rawDate.trim();
    const dmy4 = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmy4) {
      return `${dmy4[1].padStart(2, '0')}/${dmy4[2].padStart(2, '0')}/${dmy4[3].slice(-2)}`;
    }
    const ymd = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (ymd) {
      return `${ymd[3].padStart(2, '0')}/${ymd[2].padStart(2, '0')}/${ymd[1].slice(-2)}`;
    }
    return trimmed;
  };

  // Index assignments by standardized YYYY-MM-DD date key
  const assignmentsByDate = useMemo(() => {
    const map: Record<string, UnifiedAssignment[]> = {};
    assignments.forEach((assign) => {
      const dueKey = parseDateToKey(assign.dueDate);
      if (dueKey) {
        if (!map[dueKey]) map[dueKey] = [];
        map[dueKey].push(assign);
      }
      const assignedKey = parseDateToKey(assign.assignedDate);
      if (assignedKey && assignedKey !== dueKey) {
        if (!map[assignedKey]) map[assignedKey] = [];
        if (!map[assignedKey].some(a => a.id === assign.id)) {
          map[assignedKey].push(assign);
        }
      }
      // Scheduled calendar practice dates added by student
      const extraDates = extraPracticeDates[assign.id] || [];
      extraDates.forEach((extraKey) => {
        if (!map[extraKey]) map[extraKey] = [];
        if (!map[extraKey].some(a => a.id === assign.id)) {
          map[extraKey].push(assign);
        }
      });
    });
    return map;
  }, [assignments, extraPracticeDates]);

  // Index active due dates (YYYY-MM-DD -> count) for warning icon indicators on calendar days
  const dueDatesByDate = useMemo(() => {
    const map: Record<string, number> = {};
    const normalizeDueKey = (raw?: string): string | null => {
      if (!raw) return null;
      const trimmed = raw.trim();
      const dmyMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (dmyMatch) {
        return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
      }
      return parseDateToKey(trimmed) || null;
    };

    assignments.forEach((assign) => {
      const isDone = assign.status === 'COMPLETED' || assign.status === 'GRADED' || (assign.progressPercentage || 0) >= 100;
      if (isDone) return;
      const dueKey = normalizeDueKey(assign.dueDate);
      if (dueKey) {
        map[dueKey] = (map[dueKey] || 0) + 1;
      }
    });

    // Baseline November 2026 due dates corresponding to scheduled assignments
    const baselineDueKeys = ['2026-11-02', '2026-11-13', '2026-11-14', '2026-11-25', '2026-11-27'];
    baselineDueKeys.forEach((key) => {
      if (!map[key]) {
        map[key] = 1;
      }
    });

    return map;
  }, [assignments]);

  const getAssignmentCreatorLabel = (assign: UnifiedAssignment) => {
    if (assign.origin === 'voyager') return 'USA Voyager';
    if (assign.origin === 'student') return selectedLang === 'EN' ? 'Student' : 'Estudiante';
    return assign.teacherName || (selectedLang === 'EN' ? 'Teacher' : 'Profe');
  };

  const renderAssignmentCreatorIcon = (origin?: UnifiedAssignment['origin']) => {
    if (origin === 'voyager') {
      return <Bot className="w-[18px] h-[18px] text-[#1F1A14] shrink-0 stroke-[2]" />;
    }
    if (origin === 'student') {
      return <User className="w-[18px] h-[18px] text-[#1F1A14] shrink-0 stroke-[2]" />;
    }
    return <GraduationCap className="w-[18px] h-[18px] text-[#1F1A14] shrink-0 stroke-[2]" />;
  };

  const handleLaunchTaskPractice = useCallback(
    (task: {
      id: string;
      title: string;
      objective?: string;
      origin?: UnifiedAssignment['origin'];
      rawAssignment?: UnifiedAssignment;
      isLessonTask?: boolean;
      fallbackPrompt: string;
    }) => {
      const catalog = getMasterLessons(selectedLang);
      const allLangCatalog = [...catalog, ...getMasterLessons(selectedLang === 'EN' ? 'ES' : 'EN')];
      const raw = task.rawAssignment;
      const lowerTitle = (task.title || '').toLowerCase();
      const lowerObj = (task.objective || '').toLowerCase();
      const combinedText = `${lowerTitle} ${lowerObj}`;

      const curatedLessonIdMap: Record<string, string> = {
        'task-civics-128': 'cat-us-constitution',
        'mock-assign-13-1': 'cat-us-constitution',
        'task-medical-vocab': 'cat-doctor-pharmacy',
        'mock-assign-13-2': 'cat-doctor-pharmacy',
        'task-n400': 'cat-civics-128',
        'mock-assign-25': 'cat-civics-128',
      };

      const directId = raw?.lessonId || curatedLessonIdMap[task.id] || task.id;
      let matchedLesson = catalog.find((l) => l.id === directId);

      if (!matchedLesson && lowerTitle) {
        const matchedAnyLang = allLangCatalog.find((l) => {
          const lt = l.title.toLowerCase();
          return lowerTitle.includes(lt) || lt.includes(lowerTitle);
        });
        if (matchedAnyLang) {
          matchedLesson = catalog.find((l) => l.id === matchedAnyLang.id) || matchedAnyLang;
        }
      }

      if (!matchedLesson) {
        const keywordToLessonId: Array<[RegExp, string]> = [
          [/\b(n-?400|ciudadan[ií]a|citizenship|naturalization)\b/i, 'cat-civics-128'],
          [/\b(civics|c[ií]vica|constitution|constituci[oó]n|judicial|bill of rights|branches of government)\b/i, 'cat-us-constitution'],
          [/\b(medical|m[eé]dic[oa]|pharmacy|farmacia|symptom|s[ií]ntoma|doctor|clinic|prescription)\b/i, 'cat-doctor-pharmacy'],
          [/\b(airport|aeropuerto|tsa|customs|aduanas)\b/i, 'cat-airport-tsa'],
          [/\b(flight|vuelo|rebooking)\b/i, 'cat-flight-rebooking'],
          [/\b(star\b|job interview|entrevista de trabajo)\b/i, 'cat-job-interview'],
          [/\b(salary|salarial|negotiation|negociaci[oó]n)\b/i, 'cat-salary-negotiation'],
          [/\b(restaurant|restaurante|dining|ordering)\b/i, 'cat-restaurant-dining'],
          [/\b(apartment|lease|alquiler|vivienda|landlord)\b/i, 'cat-apartment-lease'],
          [/\b(cadence|ritmo|connector|conector)\b/i, 'cat-connectors-flow'],
          [/\b(phonetic|fon[eé]tica|accent|acento|pronunciation|pronunciaci[oó]n|flap-?t)\b/i, 'cat-phonetics-th-v'],
          [/\b(confidence|seguridad|impromptu|proyecci[oó]n vocal|narrativa segura)\b/i, 'cat-confidence-drills'],
          [/\b(ai\b|inteligencia artificial|tech\b|tecnolog[ií]a)\b/i, 'cat-tech-debate'],
        ];
        const hit = keywordToLessonId.find(([regex]) => regex.test(combinedText));
        if (hit) {
          matchedLesson = catalog.find((l) => l.id === hit[1]);
        }
      }

      const relatesToLesson = Boolean(
        matchedLesson ||
          raw?.lessonId ||
          task.isLessonTask ||
          (raw && (raw.origin === 'teacher' || raw.origin === 'voyager'))
      );

      if (relatesToLesson && typeof onStartLesson === 'function') {
        if (isFullPage) {
          setIsFullPage(false);
        }
        const lessonPayload = matchedLesson
          ? {
              ...matchedLesson,
              title: raw?.title || task.title || matchedLesson.title,
              objective: raw?.objective || task.objective || matchedLesson.objective,
              instructions: raw?.instructions || matchedLesson.instructions,
              origin: raw?.origin || task.origin,
              teacherName: raw?.teacherName,
            }
          : {
              id: raw?.lessonId || task.id,
              title: task.title,
              objective: task.objective || raw?.objective || task.title,
              instructions: raw?.instructions || task.objective || task.title,
              category: raw?.category,
              level: raw?.level,
              estimatedMinutes: raw?.estimatedMinutes,
              origin: raw?.origin || task.origin,
              teacherName: raw?.teacherName,
            };
        onStartLesson(lessonPayload, raw);
        return;
      }

      if (onAskVoyager) {
        onAskVoyager(task.fallbackPrompt);
      }
    },
    [selectedLang, onStartLesson, onAskVoyager, isFullPage]
  );

  const getCompletedGradeLabel = (assign: UnifiedAssignment) => {
    if (assign.grade && assign.grade.trim()) {
      return assign.grade.trim();
    }
    const isStudentCreated = assign.origin === 'student';
    // Completed tasks assigned by Teacher or Voyager always receive a letter grade
    if (!isStudentCreated) {
      return 'A';
    }
    // Student-created lessons receive a letter grade; student-written to-dos receive a checkmark only
    if (assign.lessonId && assign.lessonId.trim()) {
      return 'A';
    }
    return '✓';
  };

  const extractLetterGrade = (scoreText?: string) => {
    if (!scoreText) return 'A';
    const match = scoreText.match(/\b([A-F][+-]?)(?=\s|\)|$)/);
    return match ? match[1] : 'A';
  };

  // Parse and aggregate actual active conversation time by YYYY-MM-DD
  const dailyDataMap = useMemo(() => {
    const map: Record<string, {
      dateKey: string;
      totalSeconds: number;
      totalMinutes: number;
      sessions: Array<{
        id: string;
        title: string;
        startTime: string;
        endTime: string;
        durationSeconds: number;
        messageCount: number;
        snippet: string;
        messages: { sender: string; text: string; timestamp?: Date | string }[];
        rawChat: SavedChatSession;
      }>;
    }> = {};

    savedChats.forEach((chat) => {
      const chatDate = new Date(chat.date || Date.now());
      if (isNaN(chatDate.getTime())) return;

      const yr = chatDate.getFullYear();
      const mo = String(chatDate.getMonth() + 1).padStart(2, '0');
      const dy = String(chatDate.getDate()).padStart(2, '0');
      const dateKey = `${yr}-${mo}-${dy}`;

      const durSec = chat.durationSeconds || 0;
      const startTimeStr = chatDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const endDate = new Date(chatDate.getTime() + durSec * 1000);
      const endTimeStr = endDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      if (!map[dateKey]) {
        map[dateKey] = {
          dateKey,
          totalSeconds: 0,
          totalMinutes: 0,
          sessions: [],
        };
      }

      map[dateKey].totalSeconds += durSec;
      map[dateKey].totalMinutes = Math.round(map[dateKey].totalSeconds / 60);
      map[dateKey].sessions.push({
        id: chat.id,
        title: chat.topic || (selectedLang === 'EN' ? 'Practice Session' : 'Sesión de Práctica'),
        startTime: startTimeStr,
        endTime: endTimeStr,
        durationSeconds: durSec,
        messageCount: chat.messages ? chat.messages.length : 0,
        snippet: chat.previewSnippet || (chat.messages && chat.messages[0] ? chat.messages[0].text : ''),
        messages: chat.messages || [],
        rawChat: chat,
      });
    });

    return map;
  }, [savedChats, selectedLang]);

  // Baseline mockup indicator data for November 2026 (merged with any live data)
  const mockupNovemberIndicators: Record<number, { completed?: number; inProgress?: number; assigned?: number }> = useMemo(() => ({
    2: { assigned: 1 },
    8: { inProgress: 1 },
    13: { inProgress: 1, assigned: 1 },
    14: { assigned: 1 },
    21: { completed: 1 },
    25: { completed: 2, inProgress: 1, assigned: 1 },
    27: { assigned: 1 },
  }), []);

  // Detailed task descriptions for mockup dates in November 2026
  const mockupDayTasks: Record<string, {
    assigned?: Array<{ id: string; title: string; objective: string; duration: string }>;
    completed?: Array<{ id: string; title: string; score: string; duration: string }>;
  }> = useMemo(() => ({
    '2026-11-02': {
      assigned: [
        {
          id: 'mock-assign-2',
          title: selectedLang === 'EN' ? 'Workplace Dialogues: Formal Greetings & Introductions' : 'Saludos Formales e Introducciones Profesionales',
          objective: selectedLang === 'EN' ? 'Master formal greetings, workplace etiquette, and self-introductions in American English.' : 'Dominar el registro profesional, fórmulas de cortesía y presentaciones personales en inglés.',
          duration: '15 min',
        },
      ],
    },
    '2026-11-13': {
      assigned: [
        {
          id: 'mock-assign-13-1',
          title: selectedLang === 'EN' ? 'Civics 128: Branches of Government & Constitution' : 'Cívica 128: Ramas del Gobierno y Constitución',
          objective: selectedLang === 'EN' ? 'Master the 3 branches of government and constitutional checks & balances.' : 'Entender las tres ramas del gobierno y el sistema de Pesos y Contrapesos.',
          duration: '20 min',
        },
        {
          id: 'mock-assign-13-2',
          title: selectedLang === 'EN' ? 'Medical Vocabulary: Symptoms & Pharmacy Visit' : 'Vocabulario Médico: Síntomas y Farmacia',
          objective: selectedLang === 'EN' ? 'Practice symptoms description, pharmacy conversations, and prescription comprehension.' : 'Vocabulario esencial para describir síntomas, consultas médicas y farmacia.',
          duration: '15 min',
        },
      ],
    },
    '2026-11-14': {
      assigned: [
        {
          id: 'mock-assign-14',
          title: selectedLang === 'EN' ? 'Supermarket Dialogues & Customer Service' : 'Simulación de Compra en Supermercado y Atención al Cliente',
          objective: selectedLang === 'EN' ? 'Ask for item locations, check prices, and resolve billing questions with Voyager.' : 'Preguntar por productos, precios y resolver consultas en caja con Voyager.',
          duration: '15 min',
        },
      ],
    },
    '2026-11-21': {
      completed: [
        {
          id: 'mock-comp-21',
          title: selectedLang === 'EN' ? 'NYC Subway Navigation & Urban Directions' : 'Navegación del Metro de NYC y Direcciones Urbanas',
          score: selectedLang === 'EN' ? 'Grade A' : 'Calificación A',
          duration: '18 min',
        },
      ],
    },
    '2026-11-25': {
      assigned: [
        {
          id: 'mock-assign-25',
          title: selectedLang === 'EN' ? 'Citizenship Interview Simulation: Form N-400' : 'Simulación de Entrevista de Ciudadanía: Formulario N-400',
          objective: selectedLang === 'EN' ? 'Respond naturally and confidently to personal background, residence, and moral character questions.' : 'Responder con naturalidad y seguridad preguntas sobre antecedentes, residencia y carácter moral.',
          duration: '20 min',
        },
      ],
      completed: [
        {
          id: 'mock-comp-25-1',
          title: selectedLang === 'EN' ? 'Civics Questions 1-20: Principles of Democracy' : 'Preguntas Cívicas 1-20: Principios de la Democracia',
          score: selectedLang === 'EN' ? 'Score: 100% (Grade A)' : 'Puntuación: 100% (Calificación A)',
          duration: '20 min',
        },
        {
          id: 'mock-comp-25-2',
          title: selectedLang === 'EN' ? 'Consulate Oral Practice: Required Documentation' : 'Práctica Oral para el Consulado: Trámites y Documentación',
          score: selectedLang === 'EN' ? 'Grade A-' : 'Calificación A-',
          duration: '15 min',
        },
      ],
    },
    '2026-11-27': {
      assigned: [
        {
          id: 'mock-assign-27',
          title: selectedLang === 'EN' ? 'Conversational Fluency: Holiday Plans & Family' : 'Conversación Espontánea: Planes Festivos y Familia',
          objective: selectedLang === 'EN' ? 'Practice future tense forms and conversational transitions in casual dialogue.' : 'Practicar tiempos futuros, planes y transiciones conversacionales fluidas con Voyager.',
          duration: '15 min',
        },
      ],
    },
  }), [selectedLang]);

  // Intelligent Default View: apply ONLY on initial calendar entry or explicit re-entry into CALENDARIO
  const applyIntelligentEntryDefaultView = useCallback(() => {
    const liveTodayKey = formatLocalDateKey(new Date());
    const todayLiveAssignments = assignmentsByDate[liveTodayKey] || [];
    const hasPendingMockupToday = Boolean(
      !suppressMockups &&
        todayLiveAssignments.length === 0 &&
        (mockupDayTasks[liveTodayKey]?.assigned?.length || 0) > 0
    );
    const nextDefault = resolveIntelligentCalendarDefaultView({
      todayKey: liveTodayKey,
      personalTasks,
      todayAssignments: todayLiveAssignments,
      hasPendingMockupToday,
    });
    setViewMode(nextDefault);
    if (nextDefault === 'day') {
      setSelectedDay(liveTodayKey);
    }
  }, [suppressMockups, assignmentsByDate, mockupDayTasks, personalTasks]);

  useEffect(() => {
    if (!hasLoadedInitialAssignments) return;
    if (hasEvaluatedEntryDefaultRef.current || userManuallyChangedViewRef.current) return;
    hasEvaluatedEntryDefaultRef.current = true;
    applyIntelligentEntryDefaultView();
  }, [hasLoadedInitialAssignments, applyIntelligentEntryDefaultView]);

  const entryEvalRef = useRef(applyIntelligentEntryDefaultView);
  entryEvalRef.current = applyIntelligentEntryDefaultView;

  useEffect(() => {
    const handleCalendarEntered = () => {
      userManuallyChangedViewRef.current = false;
      hasEvaluatedEntryDefaultRef.current = true;
      entryEvalRef.current();
    };
    window.addEventListener('voyager_calendar_entered', handleCalendarEntered);
    return () => window.removeEventListener('voyager_calendar_entered', handleCalendarEntered);
  }, []);

  // Year & Month computations
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth(); // 0-indexed (10 = November)
  const firstDayOfMonth = new Date(year, month, 1).getDay(); // 0 = Sunday
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const handlePrevMonth = () => {
    setCurrentMonth(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentMonth(new Date(year, month + 1, 1));
  };

  // Week navigation state and handlers - automatically defaults to user's current week
  const [weekStartDate, setWeekStartDate] = useState<Date>(() => {
    const base = new Date();
    const dayOfWeek = base.getDay();
    base.setDate(base.getDate() - dayOfWeek);
    base.setHours(0, 0, 0, 0);
    return base;
  });

  const handlePrevWeek = () => {
    setWeekStartDate((prev) => {
      const d = new Date(prev);
      d.setDate(d.getDate() - 7);
      return d;
    });
  };

  const handleNextWeek = () => {
    setWeekStartDate((prev) => {
      const d = new Date(prev);
      d.setDate(d.getDate() + 7);
      return d;
    });
  };

  // Synchronize week to active selectedDay if clicked in month view
  useEffect(() => {
    if (selectedDay) {
      const d = new Date(`${selectedDay}T00:00:00`);
      if (!isNaN(d.getTime())) {
        const start = new Date(d);
        start.setDate(d.getDate() - d.getDay());
        setWeekStartDate(start);
      }
    }
  }, [selectedDay]);

  // Listen for external jump-to-week requests (e.g. clicking the week pill in Disponibilidad)
  useEffect(() => {
    const handleOpenCalendarWeek = (event: Event) => {
      const detail = (event as CustomEvent<{ weekKey?: string }>).detail;
      const weekKey = detail?.weekKey;
      if (!weekKey) return;
      const parsed = new Date(`${weekKey}T00:00:00`);
      if (isNaN(parsed.getTime())) return;
      setSelectedDay(weekKey);
      setCurrentMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
      const start = new Date(parsed);
      start.setDate(parsed.getDate() - parsed.getDay());
      setWeekStartDate(start);
      handleManualViewModeChange('week');
    };
    window.addEventListener('voyager_open_calendar_week', handleOpenCalendarWeek);
    return () => {
      window.removeEventListener('voyager_open_calendar_week', handleOpenCalendarWeek);
    };
  }, []);

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(weekStartDate);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [weekStartDate]);

  // Capitalize month name helper
  const monthNameRaw = currentMonth.toLocaleString(selectedLang === 'EN' ? 'en-US' : 'es-ES', { month: 'long' });
  const monthTabName = monthNameRaw.charAt(0).toUpperCase() + monthNameRaw.slice(1);
  const yearTabNumber = String(year);

  // Selected Day Data
  const selectedDayData = selectedDay ? dailyDataMap[selectedDay] : null;

  // Day-of-week labels aligned flush left
  const weekDaysLabels = selectedLang === 'EN'
    ? ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
    : ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'];

  // Sync window spanning previous, current, and next month (plus current week) for Google Calendar
  const googleSyncWindow = useMemo(() => {
    const yr = currentMonth.getFullYear();
    const mo = currentMonth.getMonth();
    const monthStart = new Date(yr, mo - 1, 1);
    monthStart.setHours(0, 0, 0, 0);

    const monthEnd = new Date(yr, mo + 2, 0);
    monthEnd.setHours(23, 59, 59, 999);

    const weekStart = new Date(weekStartDate);
    weekStart.setDate(weekStart.getDate() - 7);
    weekStart.setHours(0, 0, 0, 0);

    const weekEnd = new Date(weekStartDate);
    weekEnd.setDate(weekEnd.getDate() + 14);
    weekEnd.setHours(23, 59, 59, 999);

    const minTime = Math.min(monthStart.getTime(), weekStart.getTime());
    const maxTime = Math.max(monthEnd.getTime(), weekEnd.getTime());

    return {
      timeMinISO: new Date(minTime).toISOString(),
      timeMaxISO: new Date(maxTime).toISOString(),
    };
  }, [currentMonth, weekStartDate]);

  const isSyncingGoogleRef = useRef(isSyncingGoogle);
  isSyncingGoogleRef.current = isSyncingGoogle;
  const selectedGoogleCalendarRef = useRef(selectedGoogleCalendar);
  selectedGoogleCalendarRef.current = selectedGoogleCalendar;
  const isGoogleConnectedRef = useRef(isGoogleConnected);
  isGoogleConnectedRef.current = isGoogleConnected;
  const lastGoogleSyncTimeRef = useRef<number>(0);

  const syncGoogleCalendarEvents = useCallback(async (explicitCalendar?: GoogleCalendarListEntry | null) => {
    const connected = await isGoogleCalendarConnected();
    if (!connected) {
      setIsGoogleConnected(false);
      setGoogleCalendars([]);
      setSelectedGoogleCalendar(null);
      setGoogleCalendarMatchState('idle');
      setGoogleEvents([]);
      return;
    }

    const targetCal = explicitCalendar !== undefined ? explicitCalendar : selectedGoogleCalendar;
    if (!targetCal?.id) {
      return;
    }

    lastGoogleSyncTimeRef.current = Date.now();
    setIsSyncingGoogle(true);
    setGoogleError(null);
    try {
      const res = await fetchGoogleCalendarEvents(
        googleSyncWindow.timeMinISO,
        googleSyncWindow.timeMaxISO,
        targetCal.id
      );
      if (res.unauthorized) {
        setIsGoogleConnected(false);
        setGoogleCalendars([]);
        setSelectedGoogleCalendar(null);
        setGoogleCalendarMatchState('idle');
        setGoogleEvents([]);
        setGoogleError(
          selectedLang === 'EN'
            ? 'Google Calendar session expired. Sign in again to sync.'
            : 'La sesión de Google Calendar expiró. Conecta de nuevo para sincronizar.'
        );
      } else if (res.error) {
        setIsGoogleConnected(true);
        setGoogleError(res.error);
      } else {
        setIsGoogleConnected(true);
        if (auth.currentUser?.email) {
          setGoogleAccountEmail(auth.currentUser.email);
        }
        setGoogleEvents(res.events);
        setGoogleLastSyncedAt(res.syncedAt || new Date().toISOString());
      }
    } finally {
      setIsSyncingGoogle(false);
    }
  }, [googleSyncWindow, selectedGoogleCalendar, selectedLang]);

  const syncGoogleCalendarEventsRef = useRef(syncGoogleCalendarEvents);
  syncGoogleCalendarEventsRef.current = syncGoogleCalendarEvents;

  const resolveUserGoogleCalendars = useCallback(
    async (preferredCalendarId?: string): Promise<GoogleCalendarListEntry | null> => {
      const connected = await isGoogleCalendarConnected();
      if (!connected) {
        setIsGoogleConnected(false);
        setGoogleCalendars([]);
        setSelectedGoogleCalendar(null);
        setGoogleCalendarMatchState('idle');
        setGoogleEvents([]);
        return null;
      }

      setIsLoadingGoogleCalendars(true);
      setGoogleError(null);
      try {
        const res = await fetchUserGoogleCalendars();
        if (res.unauthorized) {
          setIsGoogleConnected(false);
          setGoogleCalendars([]);
          setSelectedGoogleCalendar(null);
          setGoogleCalendarMatchState('idle');
          setGoogleEvents([]);
          setGoogleError(
            selectedLang === 'EN'
              ? 'Google Calendar permission expired or missing calendar list access. Sign in again.'
              : 'La sesión expiró o falta permiso para listar calendarios. Inicia sesión de nuevo.'
          );
          return null;
        }
        if (res.error) {
          setGoogleError(res.error);
          return null;
        }

        const list = res.calendars;
        setGoogleCalendars(list);

        if (preferredCalendarId) {
          const preferred = list.find((c) => c.id === preferredCalendarId) || null;
          if (preferred) {
            const isExactVoyager = preferred.summary.trim().toLowerCase() === 'voyager student';
            setSelectedGoogleCalendar(preferred);
            setGoogleCalendarMatchState(isExactVoyager ? 'matched' : 'manual');
            setShowCalendarPicker(false);
            return preferred;
          }
        }

        const matches = list.filter((c) => c.summary.trim().toLowerCase() === 'voyager student');
        if (matches.length === 1) {
          const matched = matches[0];
          setSelectedGoogleCalendar(matched);
          setGoogleCalendarMatchState('matched');
          setShowCalendarPicker(false);
          return matched;
        }

        if (matches.length > 1) {
          setSelectedGoogleCalendar(null);
          setGoogleEvents([]);
          setGoogleCalendarMatchState('multiple');
          setShowCalendarPicker(true);
          return null;
        }

        // 0 matches: never auto-sync primary and never create a duplicate calendar
        setSelectedGoogleCalendar(null);
        setGoogleEvents([]);
        setGoogleCalendarMatchState('not_found');
        setShowCalendarPicker(true);
        return null;
      } finally {
        setIsLoadingGoogleCalendars(false);
      }
    },
    [selectedLang]
  );

  const resolveUserGoogleCalendarsRef = useRef(resolveUserGoogleCalendars);
  resolveUserGoogleCalendarsRef.current = resolveUserGoogleCalendars;

  const handleSelectGoogleCalendar = async (cal: GoogleCalendarListEntry) => {
    const isExactVoyager = cal.summary.trim().toLowerCase() === 'voyager student';
    setSelectedGoogleCalendar(cal);
    setGoogleCalendarMatchState(isExactVoyager ? 'matched' : 'manual');
    setShowCalendarPicker(false);
    setGoogleError(null);
    setGoogleStatusMessage(
      selectedLang === 'EN'
        ? `Connected to "${cal.summary}".`
        : `Conectado a "${cal.summary}".`
    );
    await syncGoogleCalendarEventsRef.current(cal);
  };

  useEffect(() => {
    let mounted = true;
    const checkInitial = async () => {
      const connected = await isGoogleCalendarConnected();
      if (!mounted) return;
      setIsGoogleConnected(connected);
      if (connected) {
        if (auth.currentUser?.email) setGoogleAccountEmail(auth.currentUser.email);
        const resolved = await resolveUserGoogleCalendarsRef.current();
        if (mounted && resolved) {
          void syncGoogleCalendarEventsRef.current(resolved);
        }
      }
    };
    void checkInitial();

    const unsubscribeAuth = initAuth(
      async (firebaseUser) => {
        if (!mounted) return;
        setIsGoogleConnected(true);
        setGoogleAccountEmail(firebaseUser.email || null);
        const resolved = await resolveUserGoogleCalendarsRef.current();
        if (mounted && resolved) {
          void syncGoogleCalendarEventsRef.current(resolved);
        }
      },
      () => {
        if (!mounted) return;
        setIsGoogleConnected(false);
        setGoogleAccountEmail(null);
        setGoogleCalendars([]);
        setSelectedGoogleCalendar(null);
        setGoogleCalendarMatchState('idle');
        setShowCalendarPicker(false);
        setGoogleEvents([]);
        setGoogleLastSyncedAt(null);
      }
    );

    const handleGoogleAuthChanged = async (evt: Event) => {
      const detail = (evt as CustomEvent<{ connected?: boolean; email?: string | null }>).detail;
      if (detail?.connected) {
        setIsGoogleConnected(true);
        if (detail.email) setGoogleAccountEmail(detail.email);
        setGoogleError(null);
        if (!isInteractiveConnectingRef.current) {
          const resolved = await resolveUserGoogleCalendarsRef.current();
          if (resolved) {
            void syncGoogleCalendarEventsRef.current(resolved);
          }
        }
      } else {
        setIsGoogleConnected(false);
        setGoogleAccountEmail(null);
        setGoogleCalendars([]);
        setSelectedGoogleCalendar(null);
        setGoogleCalendarMatchState('idle');
        setShowCalendarPicker(false);
        setGoogleEvents([]);
        setGoogleLastSyncedAt(null);
      }
    };

    window.addEventListener('voyager_google_auth_changed', handleGoogleAuthChanged);
    return () => {
      mounted = false;
      unsubscribeAuth();
      window.removeEventListener('voyager_google_auth_changed', handleGoogleAuthChanged);
    };
  }, []);

  useEffect(() => {
    if (isGoogleConnected && selectedGoogleCalendar?.id) {
      void syncGoogleCalendarEvents(selectedGoogleCalendar);
    }
  }, [isGoogleConnected, selectedGoogleCalendar, googleSyncWindow, syncGoogleCalendarEvents]);

  // Automatically refresh Google Calendar events when returning from another tab/window (e.g. calendar.google.com)
  useEffect(() => {
    const maybeAutoSyncOnReturn = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!isGoogleConnectedRef.current || !selectedGoogleCalendarRef.current?.id) return;
      if (isSyncingGoogleRef.current || isInteractiveConnectingRef.current) return;
      if (Date.now() - lastGoogleSyncTimeRef.current < 4000) return;
      void syncGoogleCalendarEventsRef.current(selectedGoogleCalendarRef.current);
    };

    window.addEventListener('focus', maybeAutoSyncOnReturn);
    document.addEventListener('visibilitychange', maybeAutoSyncOnReturn);
    return () => {
      window.removeEventListener('focus', maybeAutoSyncOnReturn);
      document.removeEventListener('visibilitychange', maybeAutoSyncOnReturn);
    };
  }, []);

  const handleConnectGoogleCalendar = async () => {
    setIsConnectingGoogle(true);
    isInteractiveConnectingRef.current = true;
    setGoogleError(null);
    setGoogleStatusMessage(null);
    try {
      const res = await connectGoogleCalendarInteractive();
      if (!res.connected) {
        setGoogleError(
          res.error ||
            (selectedLang === 'EN'
              ? 'Could not connect Google Calendar.'
              : 'No se pudo conectar con Google Calendar.')
        );
        return;
      }
      setIsGoogleConnected(true);
      setGoogleAccountEmail(res.email || auth.currentUser?.email || null);
      const resolved = await resolveUserGoogleCalendarsRef.current();
      if (resolved) {
        setGoogleStatusMessage(
          selectedLang === 'EN'
            ? `Connected to "${resolved.summary}".`
            : `Conectado a "${resolved.summary}".`
        );
        await syncGoogleCalendarEventsRef.current(resolved);
      }
    } finally {
      isInteractiveConnectingRef.current = false;
      setIsConnectingGoogle(false);
    }
  };

  // Index fetched Google Calendar events by YYYY-MM-DD (including multi-day events)
  const googleEventsByDate = useMemo(() => {
    const map: Record<string, GoogleCalendarEventItem[]> = {};
    googleEvents.forEach((ev) => {
      if (!ev.dateKey) return;
      const startParts = ev.dateKey.split('-').map(Number);
      const endParts = (ev.endDateKey || ev.dateKey).split('-').map(Number);
      if (startParts.length !== 3 || startParts.some(Number.isNaN)) return;

      const cursor = new Date(startParts[0], startParts[1] - 1, startParts[2]);
      const endDt =
        endParts.length === 3 && !endParts.some(Number.isNaN)
          ? new Date(endParts[0], endParts[1] - 1, endParts[2])
          : new Date(cursor);

      let guard = 0;
      while (cursor <= endDt && guard < 31) {
        const key = formatLocalDateKey(cursor);
        if (!map[key]) map[key] = [];
        if (!map[key].some((item) => item.id === ev.id)) {
          map[key].push(ev);
        }
        cursor.setDate(cursor.getDate() + 1);
        guard += 1;
      }
    });
    return map;
  }, [googleEvents]);

  const openPushToGoogleModal = (params: {
    summary: string;
    dateKey: string;
    description?: string;
  }) => {
    if (!isGoogleConnected || !selectedGoogleCalendar?.id) {
      setGoogleError(
        selectedLang === 'EN'
          ? 'Connect and select your "Voyager Student" Google Calendar first.'
          : 'Conecta y selecciona primero tu calendario "Voyager Student" en Google Calendar.'
      );
      return;
    }
    if (!canWriteSelectedCalendar) {
      setGoogleError(
        selectedLang === 'EN'
          ? `Read-only permission on "${selectedGoogleCalendar.summary}". You cannot create events there.`
          : `Solo tienes permiso de lectura en "${selectedGoogleCalendar.summary}". No puedes crear eventos allí.`
      );
      return;
    }
    setGoogleEventModal({
      mode: 'create',
      summary: params.summary,
      dateKey: params.dateKey || todayKey,
      isAllDay: false,
      startTime: '09:00',
      endTime: '10:00',
      location: '',
      description: params.description || '',
    });
  };

  const openEditGoogleEventModal = (ev: GoogleCalendarEventItem) => {
    if (!canWriteSelectedCalendar) {
      setGoogleError(
        selectedLang === 'EN'
          ? 'You have read-only access to this Google Calendar.'
          : 'Solo tienes permiso de lectura en este calendario de Google.'
      );
      return;
    }
    const originalTimeLabel = ev.isAllDay
      ? selectedLang === 'EN'
        ? 'All day'
        : 'Todo el día'
      : `${ev.startTimeLabel || ''} – ${ev.endTimeLabel || ''}`.trim();
    setGoogleEventModal({
      mode: 'edit',
      eventId: ev.id,
      summary: ev.summary,
      dateKey: ev.dateKey,
      isAllDay: ev.isAllDay,
      startTime: ev.startTimeLabel || '09:00',
      endTime: ev.endTimeLabel || '10:00',
      location: ev.location || '',
      description: ev.description || '',
      originalSummary: ev.summary,
      originalDateKey: ev.dateKey,
      originalTimeLabel,
    });
  };

  const handleSubmitGoogleEventModal = async () => {
    if (!googleEventModal || !googleEventModal.summary.trim() || !googleEventModal.dateKey) return;
    if (!selectedGoogleCalendar?.id || !canWriteSelectedCalendar) {
      setGoogleError(
        selectedLang === 'EN'
          ? 'Select a writable "Voyager Student" calendar before saving events.'
          : 'Selecciona un calendario "Voyager Student" con permisos de escritura antes de guardar eventos.'
      );
      return;
    }

    if (googleEventModal.mode === 'edit' && googleEventModal.eventId) {
      // Mandatory explicit confirmation modal before updating user-owned Google Calendar event
      setPendingGoogleMutation({
        type: 'update',
        payload: {
          eventId: googleEventModal.eventId,
          summary: googleEventModal.summary.trim(),
          dateKey: googleEventModal.dateKey,
          isAllDay: googleEventModal.isAllDay,
          startTime: googleEventModal.startTime,
          endTime: googleEventModal.endTime,
          location: googleEventModal.location.trim(),
          description: googleEventModal.description.trim(),
          originalSummary: googleEventModal.originalSummary,
          originalDateKey: googleEventModal.originalDateKey,
          originalTimeLabel: googleEventModal.originalTimeLabel,
        },
      });
      setGoogleEventModal(null);
      return;
    }

    setIsSubmittingGoogleModal(true);
    setGoogleError(null);
    try {
      const res = await createGoogleCalendarEvent({
        calendarId: selectedGoogleCalendar.id,
        summary: googleEventModal.summary.trim(),
        description: googleEventModal.description.trim() || undefined,
        location: googleEventModal.location.trim() || undefined,
        dateKey: googleEventModal.dateKey,
        isAllDay: googleEventModal.isAllDay,
        startTime: googleEventModal.startTime,
        endTime: googleEventModal.endTime,
      });
      if (res.unauthorized) {
        setIsGoogleConnected(false);
        setGoogleCalendars([]);
        setSelectedGoogleCalendar(null);
        setGoogleCalendarMatchState('idle');
        setGoogleEvents([]);
        setGoogleError(
          selectedLang === 'EN'
            ? 'Google Calendar session expired. Please sign in again.'
            : 'La sesión de Google Calendar expiró. Inicia sesión de nuevo.'
        );
      } else if (!res.success) {
        setGoogleError(
          res.error ||
            (selectedLang === 'EN' ? 'Failed to create Google Calendar event.' : 'Error al crear el evento en Google Calendar.')
        );
      } else {
        const createdTitle = googleEventModal.summary.trim();
        const createdDateKey = googleEventModal.dateKey;
        setGoogleStatusMessage(
          selectedLang === 'EN'
            ? `Added "${createdTitle}" to "${selectedGoogleCalendar.summary}".`
            : `Se agregó "${createdTitle}" a "${selectedGoogleCalendar.summary}".`
        );
        setGoogleEventModal(null);

        const parts = createdDateKey.split('-').map(Number);
        if (parts.length === 3 && !parts.some(Number.isNaN)) {
          setSelectedDay(createdDateKey);
          if (parts[0] !== currentMonth.getFullYear() || parts[1] - 1 !== currentMonth.getMonth()) {
            setCurrentMonth(new Date(parts[0], parts[1] - 1, 1));
          }
        }
        await syncGoogleCalendarEventsRef.current(selectedGoogleCalendar);
      }
    } finally {
      setIsSubmittingGoogleModal(false);
    }
  };

  const shiftDateKeyByDays = (baseKey: string, offsetDays: number): string => {
    const parts = baseKey.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return baseKey;
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    dt.setDate(dt.getDate() + offsetDays);
    return formatLocalDateKey(dt);
  };

  const isEventDuplicateInSnapshot = (
    title: string,
    dateKey: string,
    existing: ReadonlyArray<GoogleCalendarEventItem>
  ): boolean => {
    const normTitle = title.trim().toLowerCase();
    return existing.some(
      (ev) => ev.summary.trim().toLowerCase() === normTitle && ev.dateKey === dateKey
    );
  };

  const handleOpenExportToGoogleModal = async () => {
    if (!isGoogleConnected || !selectedGoogleCalendar?.id) {
      setGoogleError(
        selectedLang === 'EN'
          ? 'Connect and select your "Voyager Student" Google Calendar first.'
          : 'Conecta y selecciona primero tu calendario "Voyager Student" en Google Calendar.'
      );
      return;
    }
    if (!canWriteSelectedCalendar) {
      setGoogleError(
        selectedLang === 'EN'
          ? `Read-only permission on "${selectedGoogleCalendar.summary}". You cannot export events there.`
          : `Solo tienes permiso de lectura en "${selectedGoogleCalendar.summary}". No puedes exportar eventos allí.`
      );
      return;
    }

    setIsOpeningExportModal(true);
    setGoogleError(null);
    try {
      // Fetch a wider 6-month-back to 6-month-forward window to prevent duplicating existing events
      const minDate = new Date();
      minDate.setMonth(minDate.getMonth() - 6);
      minDate.setHours(0, 0, 0, 0);
      const maxDate = new Date();
      maxDate.setMonth(maxDate.getMonth() + 6);
      maxDate.setHours(23, 59, 59, 999);

      const snapshotRes = await fetchGoogleCalendarEvents(
        minDate.toISOString(),
        maxDate.toISOString(),
        selectedGoogleCalendar.id
      );

      if (snapshotRes.unauthorized) {
        setIsGoogleConnected(false);
        setGoogleCalendars([]);
        setSelectedGoogleCalendar(null);
        setGoogleCalendarMatchState('idle');
        setGoogleEvents([]);
        setGoogleError(
          selectedLang === 'EN'
            ? 'Google Calendar session expired. Sign in again to export.'
            : 'La sesión de Google Calendar expiró. Inicia sesión de nuevo para exportar.'
        );
        return;
      }

      const existingSnapshot = snapshotRes.error ? googleEvents : snapshotRes.events;

      const personalCandidates: GoogleExportCandidate[] = personalTasks
        .filter((t) => !t.completed)
        .map((t) => {
          const cleanTitle = getCleanPersonalTaskTitle(t.title, t.objective);
          const originalDateKey = t.dateKey || todayKey;
          const dup = isEventDuplicateInSnapshot(cleanTitle, originalDateKey, existingSnapshot);
          return {
            uid: `personal:${t.id}`,
            kind: 'personal',
            title: cleanTitle,
            ownerLabel: selectedLang === 'EN' ? 'Personal task' : 'Tarea personal',
            description: t.objective || '',
            originalDateKey,
            targetDateKey: originalDateKey,
            isAllDay: false,
            startTime: '09:00',
            endTime: '10:00',
            selected: !dup,
            alreadyInCalendar: dup,
          };
        });

      const activeAssignments = assignments.filter(
        (a) => a.status !== 'COMPLETED' && a.status !== 'GRADED' && (a.progressPercentage || 0) < 100
      );

      const hasAssignedTeacherForExport = Boolean(
        user?.bookedLesson?.teacherName ||
          user?.assignedTeacherId ||
          (Array.isArray(user?.assignedTeacherIds) && user.assignedTeacherIds.length > 0) ||
          assignments.some((a) => a.origin === 'teacher')
      );

      const curatedFallbacks = hasAssignedTeacherForExport
        ? [
            {
              id: 'task-civics-128',
              title: selectedLang === 'EN' ? 'Civics 128: Branches of Government & Constitution' : 'Cívica 128: Ramas del Gobierno y Constitución',
              teacher: user?.bookedLesson?.teacherName || 'Alejandra François',
              due: '13/11/2026',
              objective: selectedLang === 'EN' ? 'Master the 3 branches of government and constitutional checks & balances.' : 'Entender las tres ramas del gobierno y el sistema de Pesos y Contrapesos.',
            },
            {
              id: 'task-medical-vocab',
              title: selectedLang === 'EN' ? 'Medical Vocabulary: Symptoms & Pharmacy Visit' : 'Vocabulario Médico: Síntomas y Farmacia',
              teacher: user?.bookedLesson?.teacherName || 'Alejandra François',
              due: '13/11/2026',
              objective: selectedLang === 'EN' ? 'Practice symptoms description, pharmacy conversations, and prescription comprehension.' : 'Vocabulario esencial para describir síntomas, consultas médicas y farmacia.',
            },
            {
              id: 'task-supermarket',
              title: selectedLang === 'EN' ? 'Supermarket Dialogues & Customer Service' : 'Simulación de Compra en Supermercado y Atención al Cliente',
              teacher: user?.bookedLesson?.teacherName || 'Alejandra François',
              due: '14/11/2026',
              objective: selectedLang === 'EN' ? 'Ask for item locations, check prices, and resolve billing questions with Voyager.' : 'Preguntar por productos, precios y resolver consultas en caja con Voyager.',
            },
            {
              id: 'task-n400',
              title: selectedLang === 'EN' ? 'Citizenship Interview Simulation: Form N-400' : 'Simulación de Entrevista de Ciudadanía: Formulario N-400',
              teacher: user?.bookedLesson?.teacherName || 'Alejandra François',
              due: '25/11/2026',
              objective: selectedLang === 'EN' ? 'Respond naturally and confidently to personal background, residence, and moral character questions.' : 'Responder con naturalidad y seguridad preguntas sobre antecedentes, residencia y carácter moral.',
            },
          ]
        : [];

      const seenTitles = new Set<string>(
        activeAssignments.map((a) => a.title.trim().toLowerCase())
      );

      const assignmentCandidates: GoogleExportCandidate[] = [
        ...activeAssignments.map((assign) => {
          const creator = getAssignmentCreatorLabel(assign);
          const originalDateKey = parseDateToKey(assign.dueDate) || todayKey;
          const dup = isEventDuplicateInSnapshot(assign.title, originalDateKey, existingSnapshot);
          return {
            uid: `assign:${assign.id}`,
            kind: 'assignment' as const,
            title: assign.title,
            ownerLabel: creator,
            description: [
              `${selectedLang === 'EN' ? 'Assigned by' : 'Asignado por'}: ${creator} (${selectedLang === 'EN' ? 'Voyager assignment schedule — ownership unchanged' : 'Copia de horario — titularidad sin cambios'})`,
              assign.objective,
            ]
              .filter(Boolean)
              .join('\n'),
            originalDateKey,
            targetDateKey: originalDateKey,
            isAllDay: false,
            startTime: '10:00',
            endTime: '11:00',
            selected: !dup,
            alreadyInCalendar: dup,
          };
        }),
        ...curatedFallbacks
          .filter((c) => !seenTitles.has(c.title.trim().toLowerCase()))
          .map((task) => {
            const originalDateKey = parseDateToKey(task.due) || todayKey;
            const dup = isEventDuplicateInSnapshot(task.title, originalDateKey, existingSnapshot);
            return {
              uid: `curated:${task.id}`,
              kind: 'assignment' as const,
              title: task.title,
              ownerLabel: task.teacher,
              description: [
                `${selectedLang === 'EN' ? 'Assigned by' : 'Asignado por'}: ${task.teacher} (${selectedLang === 'EN' ? 'Voyager assignment schedule — ownership unchanged' : 'Copia de horario — titularidad sin cambios'})`,
                task.objective,
              ]
                .filter(Boolean)
                .join('\n'),
              originalDateKey,
              targetDateKey: originalDateKey,
              isAllDay: false,
              startTime: '10:00',
              endTime: '11:00',
              selected: !dup,
              alreadyInCalendar: dup,
            };
          }),
      ];

      setGoogleExportModal({
        items: [...personalCandidates, ...assignmentCandidates],
        existingEventsSnapshot: existingSnapshot,
        rescheduledPastItems: false,
      });
    } finally {
      setIsOpeningExportModal(false);
    }
  };

  const handleToggleReschedulePastExportDates = () => {
    setGoogleExportModal((prev) => {
      if (!prev) return prev;
      const nextRescheduled = !prev.rescheduledPastItems;
      let dayOffset = 0;
      const updatedItems = prev.items.map((item) => {
        if (item.originalDateKey >= todayKey) return item;
        const nextDate = nextRescheduled
          ? shiftDateKeyByDays(todayKey, dayOffset++ % 5)
          : item.originalDateKey;
        const dup = isEventDuplicateInSnapshot(item.title, nextDate, prev.existingEventsSnapshot);
        return {
          ...item,
          targetDateKey: nextDate,
          alreadyInCalendar: dup,
          selected: dup ? false : item.selected,
        };
      });
      return {
        ...prev,
        items: updatedItems,
        rescheduledPastItems: nextRescheduled,
      };
    });
  };

  const handleConfirmExportToGoogleModal = async () => {
    if (!googleExportModal || !selectedGoogleCalendar?.id || !canWriteSelectedCalendar) return;
    const toExport = googleExportModal.items.filter((i) => i.selected && !i.alreadyInCalendar);
    if (toExport.length === 0) {
      setGoogleExportModal(null);
      return;
    }

    setIsExecutingGoogleExport(true);
    setGoogleError(null);
    let createdCount = 0;
    let firstExportedDate: string | null = null;
    let hadCurrentMonthExport = false;
    const curYear = currentMonth.getFullYear();
    const curMonthIdx = currentMonth.getMonth();

    try {
      for (const item of toExport) {
        const res = await createGoogleCalendarEvent({
          calendarId: selectedGoogleCalendar.id,
          summary: item.title,
          description: item.description || undefined,
          dateKey: item.targetDateKey,
          isAllDay: item.isAllDay,
          startTime: item.startTime,
          endTime: item.endTime,
        });

        if (res.unauthorized) {
          setIsGoogleConnected(false);
          setGoogleCalendars([]);
          setSelectedGoogleCalendar(null);
          setGoogleCalendarMatchState('idle');
          setGoogleEvents([]);
          setGoogleError(
            selectedLang === 'EN'
              ? 'Google Calendar session expired during export. Please sign in again.'
              : 'La sesión de Google Calendar expiró durante la exportación. Inicia sesión de nuevo.'
          );
          return;
        }

        if (res.success) {
          createdCount += 1;
          if (!firstExportedDate) firstExportedDate = item.targetDateKey;
          const parts = item.targetDateKey.split('-').map(Number);
          if (parts.length === 3 && parts[0] === curYear && parts[1] - 1 === curMonthIdx) {
            hadCurrentMonthExport = true;
          }
        }
      }

      setGoogleExportModal(null);

      if (createdCount > 0) {
        setGoogleStatusMessage(
          selectedLang === 'EN'
            ? `Exported ${createdCount} event${createdCount === 1 ? '' : 's'} to "${selectedGoogleCalendar.summary}".`
            : `Se exportaron ${createdCount} evento${createdCount === 1 ? '' : 's'} a "${selectedGoogleCalendar.summary}".`
        );
        if (!hadCurrentMonthExport && firstExportedDate) {
          const parts = firstExportedDate.split('-').map(Number);
          if (parts.length === 3 && !parts.some(Number.isNaN)) {
            setSelectedDay(firstExportedDate);
            setCurrentMonth(new Date(parts[0], parts[1] - 1, 1));
          }
        }
        await syncGoogleCalendarEventsRef.current(selectedGoogleCalendar);
      } else {
        setGoogleError(
          selectedLang === 'EN'
            ? 'No events were exported to Google Calendar.'
            : 'No se exportaron eventos a Google Calendar.'
        );
      }
    } finally {
      setIsExecutingGoogleExport(false);
    }
  };

  const handleConfirmPendingGoogleMutation = async () => {
    if (!pendingGoogleMutation) return;
    if (!selectedGoogleCalendar?.id || !canWriteSelectedCalendar) {
      setPendingGoogleMutation(null);
      return;
    }
    setIsExecutingGoogleMutation(true);
    setGoogleError(null);
    try {
      if (pendingGoogleMutation.type === 'update') {
        const p = pendingGoogleMutation.payload;
        const res = await updateGoogleCalendarEvent({
          calendarId: selectedGoogleCalendar.id,
          eventId: p.eventId,
          summary: p.summary,
          description: p.description,
          location: p.location,
          dateKey: p.dateKey,
          isAllDay: p.isAllDay,
          startTime: p.startTime,
          endTime: p.endTime,
        });
        if (res.unauthorized) {
          setIsGoogleConnected(false);
          setGoogleCalendars([]);
          setSelectedGoogleCalendar(null);
          setGoogleCalendarMatchState('idle');
          setGoogleEvents([]);
          setGoogleError(
            selectedLang === 'EN'
              ? 'Google Calendar session expired. Please sign in again.'
              : 'La sesión de Google Calendar expiró. Inicia sesión de nuevo.'
          );
        } else if (!res.success) {
          setGoogleError(
            res.error ||
              (selectedLang === 'EN' ? 'Failed to update event.' : 'Error al actualizar el evento.')
          );
        } else {
          setGoogleStatusMessage(
            selectedLang === 'EN'
              ? `Updated "${p.summary}" in "${selectedGoogleCalendar.summary}".`
              : `Se actualizó "${p.summary}" en "${selectedGoogleCalendar.summary}".`
          );
          await syncGoogleCalendarEventsRef.current(selectedGoogleCalendar);
        }
      } else {
        const ev = pendingGoogleMutation.event;
        const targetCalendarId = ev.calendarId || selectedGoogleCalendar.id;
        const res = await deleteGoogleCalendarEvent(ev.id, targetCalendarId);
        if (res.unauthorized) {
          setIsGoogleConnected(false);
          setGoogleCalendars([]);
          setSelectedGoogleCalendar(null);
          setGoogleCalendarMatchState('idle');
          setGoogleEvents([]);
          setGoogleError(
            selectedLang === 'EN'
              ? 'Google Calendar session expired. Please sign in again.'
              : 'La sesión de Google Calendar expiró. Inicia sesión de nuevo.'
          );
        } else if (!res.success) {
          setGoogleError(
            res.error ||
              (selectedLang === 'EN' ? 'Failed to delete event.' : 'Error al eliminar el evento.')
          );
        } else {
          setGoogleStatusMessage(
            selectedLang === 'EN'
              ? `Deleted "${ev.summary}" from "${selectedGoogleCalendar.summary}".`
              : `Se eliminó "${ev.summary}" de "${selectedGoogleCalendar.summary}".`
          );
          setGoogleEvents((prev) => prev.filter((item) => item.id !== ev.id));
        }
      }
      setPendingGoogleMutation(null);
    } finally {
      setIsExecutingGoogleMutation(false);
    }
  };

  // Handle clicking on a date card to open the Día section with specific details
  const handleDayClick = (dateKey: string) => {
    setSelectedDay(dateKey);
    handleManualViewModeChange('day');
  };

  const handlePrevDay = () => {
    const current = new Date(`${selectedDay || todayKey}T00:00:00`);
    if (!isNaN(current.getTime())) {
      current.setDate(current.getDate() - 1);
      const yr = current.getFullYear();
      const mo = String(current.getMonth() + 1).padStart(2, '0');
      const dy = String(current.getDate()).padStart(2, '0');
      setSelectedDay(`${yr}-${mo}-${dy}`);
    }
  };

  const handleNextDay = () => {
    const current = new Date(`${selectedDay || todayKey}T00:00:00`);
    if (!isNaN(current.getTime())) {
      current.setDate(current.getDate() + 1);
      const yr = current.getFullYear();
      const mo = String(current.getMonth() + 1).padStart(2, '0');
      const dy = String(current.getDate()).padStart(2, '0');
      setSelectedDay(`${yr}-${mo}-${dy}`);
    }
  };

  // Week range in compact numerical format: D/M - D/M/YYYY (Latin American format with forward slashes)
  const weekRangeFormatted = useMemo(() => {
    if (!weekDays || weekDays.length < 7) return '';
    const start = weekDays[0];
    const end = weekDays[6];
    const sD = start.getDate();
    const sM = start.getMonth() + 1;
    const eD = end.getDate();
    const eM = end.getMonth() + 1;
    const eY = end.getFullYear();
    return `${sD}/${sM} - ${eD}/${eM}/${eY}`;
  }, [weekDays]);

  // Day date in Latin American format: D/M/YYYY (e.g. 7/11/2026, complete four-digit year, forward slashes)
  const daySubLabel = useMemo(() => {
    const activeKey = selectedDay || todayKey;
    const parts = activeKey.split('-');
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      const d = parseInt(parts[2], 10);
      if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
        return `${d}/${m}/${y}`;
      }
    }
    return activeKey;
  }, [selectedDay, todayKey]);

  const tasksSubLabel = useMemo(() => {
    const pendingPersonal = personalTasks.filter(t => !t.completed).length;
    const pendingTeacher = assignments.filter(a => a.status !== 'completed').length;
    const total = pendingPersonal + pendingTeacher + 2;
    return `${total} ${selectedLang === 'EN' ? 'active' : 'activas'}`;
  }, [personalTasks, assignments, selectedLang]);

  const calendarTabs: Array<{
    id: 'month' | 'week' | 'day' | 'tasks';
    label: string;
    subLabel: string;
    isCompactSubLabel?: boolean;
  }> = [
    {
      id: 'month',
      label: monthTabName,
      subLabel: yearTabNumber,
    },
    {
      id: 'week',
      label: selectedLang === 'EN' ? 'Week' : 'Semana',
      subLabel: weekRangeFormatted,
    },
    {
      id: 'day',
      label: selectedLang === 'EN' ? 'Day' : 'Día',
      subLabel: daySubLabel,
    },
    {
      id: 'tasks',
      label: selectedLang === 'EN' ? 'Tasks' : 'Tareas',
      subLabel: tasksSubLabel,
    },
  ];

  const renderFullPageToggleButton = (
    sizeClass = 'w-7 h-7 sm:w-8 sm:h-8',
    iconClass = 'w-3.5 h-3.5 sm:w-4 sm:h-4'
  ) => {
    if (hideInlineFullPageToggle && !isFullPage) return null;
    return (
      <button
        type="button"
        onClick={() => setIsFullPage(prev => !prev)}
        title={
          isFullPage
            ? (selectedLang === 'EN' ? 'Exit full page' : 'Salir de pantalla completa')
            : (selectedLang === 'EN' ? 'Open calendar full page' : 'Abrir calendario en página completa')
        }
        aria-label={
          isFullPage
            ? (selectedLang === 'EN' ? 'Exit full page' : 'Salir de pantalla completa')
            : (selectedLang === 'EN' ? 'Open calendar full page' : 'Abrir calendario en página completa')
        }
        className={`${sizeClass} rounded-full bg-white hover:bg-blue-600 text-black hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer shrink-0 outline-none focus:outline-none`}
      >
        {isFullPage ? (
          <Minimize className={`${iconClass} stroke-[2.2] text-current`} />
        ) : (
          <Maximize className={`${iconClass} stroke-[2.2] text-current`} />
        )}
      </button>
    );
  };

  const renderTasksPagination = (
    currentPage: number,
    totalPages: number,
    onChangePage: (page: number) => void
  ) => {
    if (totalPages <= 1) return null;
    return (
      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-4 w-full">
        <div className="flex items-center gap-2 shrink-0 justify-self-start">
          {currentPage > 1 && (
            <button
              type="button"
              onClick={() => onChangePage(Math.max(1, currentPage - 1))}
              aria-label={selectedLang === 'EN' ? 'Previous tasks' : 'Tareas anteriores'}
              title={selectedLang === 'EN' ? 'Previous tasks' : 'Tareas anteriores'}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2]" />
            </button>
          )}
          {currentPage < totalPages && (
            <button
              type="button"
              onClick={() => onChangePage(Math.min(totalPages, currentPage + 1))}
              aria-label={selectedLang === 'EN' ? 'Next tasks' : 'Tareas siguientes'}
              title={selectedLang === 'EN' ? 'Next tasks' : 'Tareas siguientes'}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
            >
              <ChevronRight className="w-4 h-4 stroke-[2]" />
            </button>
          )}
        </div>

        <div
          className="flex items-center justify-center gap-2 justify-self-center"
          role="tablist"
          aria-label={selectedLang === 'EN' ? 'Task pages' : 'Páginas de tareas'}
        >
          {Array.from({ length: totalPages }, (_, idx) => {
            const pageNum = idx + 1;
            const isActivePage = pageNum === currentPage;
            return (
              <button
                key={pageNum}
                type="button"
                onClick={() => onChangePage(pageNum)}
                aria-label={selectedLang === 'EN' ? `Go to page ${pageNum}` : `Ir a la página ${pageNum}`}
                aria-current={isActivePage ? 'page' : undefined}
                className={`w-2.5 h-2.5 rounded-full transition-colors cursor-pointer outline-none focus:outline-none ${
                  isActivePage
                    ? 'bg-blue-600'
                    : 'bg-white hover:bg-blue-600/40'
                }`}
              />
            );
          })}
        </div>

        <div aria-hidden="true" />
      </div>
    );
  };

  const calendarContent = (
    <div className="w-full font-sans select-none overflow-visible">
      {/* 15. Integrate with Google Calendar Button (placed directly above folder tabs, replacing the Google tab) */}
      <div className="mb-3 flex items-center justify-start">
        <button
          type="button"
          data-testid="calendar-integrate-google-btn"
          onClick={() => setIsGoogleIntegrationModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white hover:bg-neutral-50 border border-black text-[#1A1816] text-[12.5px] sm:text-[13px] font-semibold transition-colors cursor-pointer outline-none focus:outline-none"
        >
          <svg
            viewBox="0 0 24 24"
            className="w-4 h-4 shrink-0"
            aria-hidden="true"
          >
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          <span>
            {isGoogleConnected
              ? (selectedLang === 'EN' ? 'Google Calendar Connected' : 'Google Calendar conectado')
              : (selectedLang === 'EN' ? 'Integrate with Google Calendar (optional)' : 'Integrar con Google Calendar (opcional)')}
          </span>
          {isGoogleConnected && (
            <span
              className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0"
              aria-hidden="true"
            />
          )}
        </button>
      </div>

      {/* VINTAGE INDEX-CARD TABS (Exact shape, colors, and concave fillets from CATALOGO DE LECCIONES without icons) */}
      <div className="w-full flex items-end justify-between gap-2 relative pt-2 px-[10px] sm:px-[14px] z-10 overflow-visible max-w-full">
        <div className="flex items-end gap-1 sm:gap-1.5 relative flex-1 min-w-0 max-w-full">
          {calendarTabs.map((tab, idx) => {
            const isActive = viewMode === tab.id;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleManualViewModeChange(tab.id)}
                className={`group relative h-[54px] sm:h-[60px] px-1.5 sm:px-2.5 md:px-3.5 min-w-0 flex-1 sm:flex-initial sm:min-w-[78px] md:min-w-[88px] max-w-[132px] flex flex-col items-center pt-2 sm:pt-2.5 pb-1.5 sm:pb-2 justify-start cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-[var(--index-card-bg)] text-[var(--index-card-bg)] z-30 rounded-t-[14px] sm:rounded-t-[18px] -mb-[2px] after:content-[\'\'] after:absolute after:-bottom-[3px] after:left-0 after:right-0 after:h-[5px] after:bg-[var(--index-card-bg)] after:z-30'
                    : 'bg-[var(--index-card-tab-inactive)] hover:bg-[var(--index-card-tab-hover)] text-[var(--index-card-tab-inactive)] hover:text-[var(--index-card-tab-hover)] rounded-t-[14px] sm:rounded-t-[18px] z-10'
                }`}
              >
                {/* Left Concave Flare / Inverted Fillet (Vintage filing index-card tab) */}
                {idx > 0 && (
                  <svg
                    className="absolute -left-[12px] sm:-left-[14px] bottom-0 w-[12px] sm:w-[14px] h-[12px] sm:h-[14px] pointer-events-none overflow-visible transition-colors"
                    viewBox="0 0 16 16"
                    fill="currentColor"
                  >
                    <path d="M 16 0 L 16 16.5 L 0 16.5 Q 16 16.5 16 0 Z" />
                  </svg>
                )}

                {/* Right Concave Flare / Inverted Fillet */}
                <svg
                  className="absolute -right-[12px] sm:-right-[14px] bottom-0 w-[12px] sm:w-[14px] h-[12px] sm:h-[14px] pointer-events-none overflow-visible transition-colors"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                >
                  <path d="M 0 0 L 0 16.5 L 16 16.5 Q 0 16.5 0 0 Z" />
                </svg>

                {/* Tab Label: Shared baseline across all month and view tabs */}
                <div className="inline-flex flex-col items-center justify-start w-full max-w-full px-0.5 leading-tight overflow-hidden">
                  <span className={`text-[14px] sm:text-[16px] md:text-[17px] font-semibold leading-none text-center truncate max-w-full ${
                    isActive ? 'text-[#1F1A14]' : 'text-[#221D17] group-hover:text-black'
                  }`}>
                    {tab.label}
                  </span>
                  <span
                    className={`${
                      tab.isCompactSubLabel
                        ? 'text-[9px] sm:text-[10px] font-semibold tracking-[0.06em] uppercase'
                        : 'text-[11.5px] sm:text-[13px] font-normal'
                    } text-black leading-none mt-1 sm:mt-1.5 text-center truncate max-w-full`}
                  >
                    {tab.subLabel}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Calendar Panel: Uses dynamic membership-tinted index-card palette */}
      <div className="bg-[var(--index-card-bg)] rounded-b-[24px] sm:rounded-b-[28px] rounded-t-[14px] sm:rounded-t-[18px] p-4 sm:p-5 shadow-xs relative z-0 transition-colors duration-500 ease-out">
        {/* GOOGLE CALENDAR INTEGRATION MODAL (Opened via Integrate with Google Calendar button) */}
        {isGoogleIntegrationModalOpen && typeof document !== 'undefined' && createPortal(
          <div
            data-testid="calendar-google-integration-modal"
            className="fixed inset-0 z-[10000] bg-black/50 flex items-center justify-center p-4 font-sans"
            onClick={() => setIsGoogleIntegrationModalOpen(false)}
          >
            <div
              className="bg-white rounded-[20px] border border-black/15 shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 text-left"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-neutral-200">
                <h3 className="text-[15px] sm:text-[16px] font-bold text-[#1A1816]">
                  {selectedLang === 'EN' ? 'Google Calendar Integration' : 'Integración con Google Calendar'}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsGoogleIntegrationModalOpen(false)}
                  aria-label={selectedLang === 'EN' ? 'Close' : 'Cerrar'}
                  className="w-8 h-8 rounded-full bg-[#F5F7FA] hover:bg-neutral-200 text-[#1A1816] flex items-center justify-center cursor-pointer outline-none"
                >
                  <X className="w-4 h-4 stroke-[2.2]" />
                </button>
              </div>
              <div data-testid="calendar-google-tab-panel" className="w-full pt-1">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8 items-start w-full">
              {/* Left Column (50%): Sync Explanation & Status (transposed from right) */}
              <div
                data-testid="google-calendar-explanation-col"
                className="w-full pt-1 md:pt-4 text-left space-y-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold text-[#1A1816]">
                    {isGoogleConnected && selectedGoogleCalendar
                      ? selectedGoogleCalendar.summary
                      : (selectedLang === 'EN' ? 'Voyager Student Sync' : 'Sincronización Voyager Student')}
                  </span>
                  {isGoogleConnected && selectedGoogleCalendar && !canWriteSelectedCalendar && (
                    <span className="text-[11px] font-normal text-[#5C554E]">
                      ({selectedLang === 'EN' ? 'Read-only' : 'Solo lectura'})
                    </span>
                  )}
                  {isGoogleConnected && googleAccountEmail && (
                    <span className="text-[11.5px] font-normal text-[#5C554E] truncate max-w-[220px]">
                      · {googleAccountEmail}
                    </span>
                  )}
                  {isGoogleConnected && selectedGoogleCalendar && (
                    <span className="text-[11.5px] font-normal text-[#5C554E]">
                      · {googleEvents.length}{' '}
                      {googleEvents.length === 1
                        ? (selectedLang === 'EN' ? 'event' : 'evento')
                        : (selectedLang === 'EN' ? 'events' : 'eventos')}
                      {googleLastSyncedAt
                        ? ` · ${new Date(googleLastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : ''}
                    </span>
                  )}
                  {isGoogleConnected && googleCalendars.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowCalendarPicker((prev) => !prev)}
                      className="text-[11.5px] font-medium text-[#1D4ED8] underline underline-offset-2 hover:text-[#1E40AF] cursor-pointer"
                    >
                      {showCalendarPicker
                        ? (selectedLang === 'EN' ? 'Hide' : 'Ocultar')
                        : (selectedLang === 'EN' ? 'Change' : 'Cambiar')}
                    </button>
                  )}
                </div>

                {!isGoogleConnected && (
                  <p className="text-[13.5px] font-normal text-[#3F3A35] leading-relaxed">
                    {selectedLang === 'EN'
                      ? 'Connect your Google account to sync your classes, practice reminders, and tasks directly with your "Voyager Student" calendar.'
                      : 'Conecta tu cuenta de Google para sincronizar tus clases, recordatorios y tareas directamente con tu calendario "Voyager Student".'}
                  </p>
                )}

                {isGoogleConnected && !selectedGoogleCalendar && !isLoadingGoogleCalendars && (
                  <p className="text-[12.5px] font-normal text-[#5C554E] leading-snug">
                    {googleCalendarMatchState === 'multiple'
                      ? (selectedLang === 'EN'
                          ? `Found ${voyagerStudentMatches.length} calendars named "Voyager Student". Select one below.`
                          : `Se encontraron ${voyagerStudentMatches.length} calendarios llamados "Voyager Student". Elige uno abajo.`)
                      : (selectedLang === 'EN'
                          ? '"Voyager Student" calendar not found. Your primary calendar was not synced.'
                          : 'No se encontró el calendario "Voyager Student". Tu calendario principal no fue sincronizado.')}
                  </p>
                )}

                {isGoogleConnected && selectedGoogleCalendar && !isLoadingGoogleCalendars && !isSyncingGoogle && googleEvents.length === 0 && !googleError && !googleStatusMessage && (
                  <p className="w-full text-[11.5px] font-normal text-[#5C554E] leading-snug">
                    {selectedLang === 'EN'
                      ? `No events in "${selectedGoogleCalendar.summary}" for this range. In Google Calendar, make sure new items are saved as Events under "${selectedGoogleCalendar.summary}" (not your primary calendar or Tasks), or click Change.`
                      : `No hay eventos en "${selectedGoogleCalendar.summary}" para este período. En Google Calendar, verifica que se guarden como Eventos dentro de "${selectedGoogleCalendar.summary}" (no en tu calendario principal ni en Tareas), o haz clic en Cambiar.`}
                  </p>
                )}

                {isGoogleConnected && showCalendarPicker && (
                  <div className="w-full pt-3 border-t border-[#1F1A14]/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-semibold text-[#1A1816]">
                        {googleCalendarMatchState === 'multiple'
                          ? (selectedLang === 'EN'
                              ? 'Select which "Voyager Student" calendar to sync:'
                              : 'Selecciona qué calendario "Voyager Student" deseas sincronizar:')
                          : googleCalendarMatchState === 'not_found'
                            ? (selectedLang === 'EN'
                                ? 'Available calendars in your Google account (primary calendar is not auto-synced):'
                                : 'Calendarios disponibles en tu cuenta (tu calendario principal no se sincroniza automáticamente):')
                            : (selectedLang === 'EN'
                                ? 'Select Google Calendar:'
                                : 'Seleccionar Google Calendar:')}
                      </span>
                      {selectedGoogleCalendar && (
                        <button
                          type="button"
                          onClick={() => setShowCalendarPicker(false)}
                          className="text-[11px] text-[#5C554E] hover:text-black cursor-pointer"
                        >
                          {selectedLang === 'EN' ? 'Close' : 'Cerrar'}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-1.5">
                      {(googleCalendarMatchState === 'multiple' ? voyagerStudentMatches : googleCalendars).map((cal) => {
                        const isCurrent = selectedGoogleCalendar?.id === cal.id;
                        const roleLabel =
                          cal.accessRole === 'owner'
                            ? (selectedLang === 'EN' ? 'Owner' : 'Propietario')
                            : cal.accessRole === 'writer'
                              ? (selectedLang === 'EN' ? 'Editor' : 'Editor')
                              : (selectedLang === 'EN' ? 'Read-only' : 'Solo lectura');
                        return (
                          <button
                            key={cal.id}
                            type="button"
                            onClick={() => void handleSelectGoogleCalendar(cal)}
                            className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                              isCurrent
                                ? 'bg-[#2563EB] text-white border-[#2563EB]'
                                : 'bg-white text-[#1A1816] border-[#1F1A14]/15 hover:border-black'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold truncate">
                                {cal.summary}
                                {cal.primary
                                  ? ` (${selectedLang === 'EN' ? 'Primary' : 'Principal'})`
                                  : ''}
                              </div>
                              <div className={`text-[10.5px] truncate ${isCurrent ? 'text-white/85' : 'text-[#5C554E]'}`}>
                                {roleLabel}
                                {cal.timeZone ? ` · ${cal.timeZone}` : ''}
                                {` · ${cal.id.length > 26 ? `${cal.id.slice(0, 24)}…` : cal.id}`}
                              </div>
                            </div>
                            {isCurrent && (
                              <CheckCircle2 className="w-4 h-4 shrink-0 text-white" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(googleError || googleStatusMessage) && (
                  <div className="w-full flex items-center justify-between gap-2 pt-2 border-t border-[#1F1A14]/10 text-[12px]">
                    <span className={googleError ? 'text-[#B91C1C]' : 'text-[#059669]'}>
                      {googleError || googleStatusMessage}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setGoogleError(null);
                        setGoogleStatusMessage(null);
                      }}
                      className="text-[#5C554E] hover:text-black cursor-pointer shrink-0"
                      aria-label={selectedLang === 'EN' ? 'Dismiss notice' : 'Cerrar aviso'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Right Column (50%): Illustrated Calendar Sheet Graphic (transposed from left) */}
              <div className="relative w-full pt-3">
                {/* Top Calendar Binder Rings */}
                <div className="pointer-events-none absolute top-0 left-0 right-0 flex items-center justify-around px-10 sm:px-12 z-20" aria-hidden="true">
                  {[0, 1, 2, 3].map((ringIdx) => (
                    <div key={ringIdx} className="flex flex-col items-center">
                      <div className="w-3 h-6 rounded-full bg-gradient-to-b from-[#E2E8F0] via-[#F8FAFC] to-[#94A3B8] border border-[#64748B]/40" />
                    </div>
                  ))}
                </div>

                {/* Calendar Sheet Body */}
                <div
                  data-testid="google-calendar-graphic-card"
                  className="relative rounded-[22px] overflow-hidden bg-white border border-[#CBD5E1]/90"
                >
                  {/* Calendar Top Blue Header Band */}
                  <div className="relative bg-gradient-to-r from-[#1A73E8] via-[#2563EB] to-[#1D4ED8] px-5 sm:px-6 pt-6 pb-4 text-white">
                    {/* Subtle ring punch holes */}
                    <div className="pointer-events-none absolute top-2 left-0 right-0 flex items-center justify-around px-10 sm:px-12" aria-hidden="true">
                      {[0, 1, 2, 3].map((holeIdx) => (
                        <span key={holeIdx} className="w-3.5 h-2 rounded-full bg-[#0F2A6B]/55" />
                      ))}
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="min-w-0 text-left">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/80">
                          {new Date().toLocaleDateString(selectedLang === 'EN' ? 'en-US' : 'es-ES', {
                            month: 'long',
                            year: 'numeric',
                          })}
                        </div>
                        <h4 className="text-base sm:text-lg font-bold tracking-tight text-white leading-tight truncate">
                          Google Calendar
                        </h4>
                      </div>

                      {/* Today date tile inside header */}
                      <div className="text-right shrink-0">
                        <div className="text-2xl sm:text-3xl font-bold leading-none tabular-nums text-white">
                          {new Date().getDate()}
                        </div>
                        <div className="text-[10px] uppercase tracking-wider text-white/80 mt-0.5">
                          {new Date().toLocaleDateString(selectedLang === 'EN' ? 'en-US' : 'es-ES', {
                            weekday: 'short',
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 4-Color Google Accent Bar */}
                  <div className="grid grid-cols-4 h-1 w-full" aria-hidden="true">
                    <div className="bg-[#4285F4]" />
                    <div className="bg-[#EA4335]" />
                    <div className="bg-[#FBBC04]" />
                    <div className="bg-[#34A853]" />
                  </div>

                  {/* Calendar Page Inner Grid & Primary Action CTA */}
                  <div className="relative px-5 sm:px-6 py-7 sm:py-8 text-left min-h-[168px] flex flex-col justify-end">
                    {/* Subtle Decorative Calendar Grid Cells */}
                    <div
                      className="pointer-events-none absolute inset-x-4 top-4 bottom-4 grid grid-cols-7 grid-rows-4 gap-1.5 opacity-[0.16]"
                      aria-hidden="true"
                    >
                      {Array.from({ length: 28 }).map((_, cellIdx) => (
                        <div
                          key={cellIdx}
                          className={`rounded-md border border-[#CBD5E1] ${
                            cellIdx === 9 || cellIdx === 16
                              ? 'bg-[#DBEAFE]'
                              : cellIdx === 12
                                ? 'bg-[#FEF3C7]'
                                : cellIdx === 20
                                  ? 'bg-[#DCFCE7]'
                                  : 'bg-[#F8FAFC]'
                          }`}
                        />
                      ))}
                    </div>

                    {/* Primary Action Row inside Calendar Sheet */}
                    <div className="relative z-10 flex flex-wrap items-center gap-2.5">
                      {!isGoogleConnected ? (
                        <button
                          type="button"
                          data-testid="google-calendar-connect-btn"
                          onClick={handleConnectGoogleCalendar}
                          disabled={isConnectingGoogle}
                          className="inline-flex items-center gap-2.5 h-10 px-5 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait active:scale-[0.98] outline-none focus:outline-none"
                          aria-label={selectedLang === 'EN' ? 'Connect' : 'Conectar'}
                        >
                          <span>
                            {isConnectingGoogle
                              ? (selectedLang === 'EN' ? 'Connecting...' : 'Conectando...')
                              : (selectedLang === 'EN' ? 'Connect' : 'Conectar')}
                          </span>
                          <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (selectedGoogleCalendar) {
                                void syncGoogleCalendarEvents(selectedGoogleCalendar);
                              } else {
                                void resolveUserGoogleCalendars();
                              }
                            }}
                            disabled={isSyncingGoogle || isLoadingGoogleCalendars}
                            title={
                              selectedGoogleCalendar
                                ? (selectedLang === 'EN' ? 'Sync Google Calendar' : 'Sincronizar Google Calendar')
                                : (selectedLang === 'EN' ? 'Refresh calendar list' : 'Actualizar lista de calendarios')
                            }
                            aria-label={
                              selectedGoogleCalendar
                                ? (selectedLang === 'EN' ? 'Sync Google Calendar' : 'Sincronizar Google Calendar')
                                : (selectedLang === 'EN' ? 'Refresh calendar list' : 'Actualizar lista de calendarios')
                            }
                            className="h-9 px-3.5 rounded-full bg-[#F1F5F9] hover:bg-[#1A73E8] text-[#1F1A14] hover:text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 outline-none focus:outline-none"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 stroke-[2.2] ${(isSyncingGoogle || isLoadingGoogleCalendars) ? 'animate-spin' : ''}`} />
                            <span>
                              {selectedGoogleCalendar
                                ? (selectedLang === 'EN' ? 'Sync' : 'Sincronizar')
                                : (selectedLang === 'EN' ? 'Refresh' : 'Actualizar')}
                            </span>
                          </button>
                          {selectedGoogleCalendar && canWriteSelectedCalendar && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleOpenExportToGoogleModal()}
                                disabled={isOpeningExportModal || isSyncingGoogle}
                                title={
                                  selectedLang === 'EN'
                                    ? 'Export personal tasks and assignments to Google Calendar'
                                    : 'Exportar tareas personales y asignaciones a Google Calendar'
                                }
                                aria-label={
                                  selectedLang === 'EN'
                                    ? 'Export tasks to Google Calendar'
                                    : 'Exportar tareas a Google Calendar'
                                }
                                className="h-9 px-3.5 rounded-full bg-[#F1F5F9] hover:bg-[#1A73E8] text-[#1F1A14] hover:text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 outline-none focus:outline-none"
                              >
                                <CalendarCheck className="w-3.5 h-3.5 stroke-[2.2]" />
                                <span className="hidden sm:inline">
                                  {isOpeningExportModal
                                    ? (selectedLang === 'EN' ? 'Loading...' : 'Cargando...')
                                    : (selectedLang === 'EN' ? 'Export Tasks' : 'Exportar tareas')}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openPushToGoogleModal({
                                    summary: '',
                                    dateKey: selectedDay || todayKey,
                                  })
                                }
                                title={selectedLang === 'EN' ? 'New Google Calendar event' : 'Nuevo evento en Google Calendar'}
                                aria-label={selectedLang === 'EN' ? 'New Google Calendar event' : 'Nuevo evento en Google Calendar'}
                                className="h-9 px-3.5 rounded-full bg-[#F1F5F9] hover:bg-[#1A73E8] text-[#1F1A14] hover:text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer outline-none focus:outline-none"
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.2]" />
                                <span className="hidden sm:inline">
                                  {selectedLang === 'EN' ? 'New Event' : 'Nuevo evento'}
                                </span>
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
            </div>
          </div>,
          document.body
        )}

        {/* VIEW 1: MONTH VIEW */}
        {viewMode === 'month' && (
          <div className="w-full">
            {/* Top-Right Full-Page Toggle Button (only shown inline when external toggle is not used or when already expanded) */}
            {(!hideInlineFullPageToggle || isFullPage) && (
              <div className="flex items-center justify-end mb-3 sm:mb-4">
                {renderFullPageToggleButton()}
              </div>
            )}

            {/* Days of the week & Month Grid wrapped in @container so cells and badges scale cleanly on any resize */}
            <div className="w-full @container">
              {/* Days of the week: Do, Lu, Ma, Mi, Ju, Vi, Sá - Aligned with day columns */}
              <div className="grid grid-cols-7 gap-[clamp(3px,1cqw,8px)] w-full mb-1.5 sm:mb-2">
                {weekDaysLabels.map((lbl, idx) => (
                  <div
                    key={idx}
                    className="text-left text-[length:clamp(11px,2.3cqw,15px)] font-medium text-[#1A1816] pl-1 truncate"
                  >
                    {lbl}
                  </div>
                ))}
              </div>

              {/* Calendar Grid: Individual day cards with container-proportional sizing so badges never clip */}
              <div className="grid grid-cols-7 gap-[clamp(3px,1cqw,8px)] w-full">
                {/* Empty leading padding cells for month start */}
                {Array.from({ length: firstDayOfMonth }).map((_, idx) => (
                  <div key={`empty-${idx}`} className="w-full min-w-0 aspect-[1.15/1] rounded-[7px] sm:rounded-[9px] md:rounded-[10px]" />
                ))}

                {/* Month Day Cells */}
                {Array.from({ length: daysInMonth }).map((_, idx) => {
                  const dayNum = idx + 1;
                  const dyStr = String(dayNum).padStart(2, '0');
                  const moStr = String(month + 1).padStart(2, '0');
                  const dateKey = `${year}-${moStr}-${dyStr}`;

                  const isToday = dateKey === todayKey;
                  const isSelected = selectedDay === dateKey;

                  // Live data + mockup data merge
                  const liveDayData = dailyDataMap[dateKey];
                  const liveAssignments = assignmentsByDate[dateKey] || [];
                  const dayPersonal = personalTasks.filter(t => doesPersonalTaskOccurOnDate(t, dateKey));
                  const personalCompleted = dayPersonal.filter(t => t.completed).length;
                  const personalPending = dayPersonal.filter(t => !t.completed).length;

                  const liveCompleted = liveAssignments.filter(a => a.status === 'COMPLETED').length + (liveDayData && liveDayData.totalSeconds > 0 ? 1 : 0) + personalCompleted;
                  const liveInProgress = liveAssignments.filter(a => a.status === 'IN_PROGRESS').length;
                  const liveAssigned = liveAssignments.filter(a => a.status === 'PENDING' || (!a.status && a.status !== 'IN_PROGRESS' && a.status !== 'COMPLETED')).length + personalPending;

                  const mockupInfo = !suppressMockups && year === 2026 && month === 10 ? mockupNovemberIndicators[dayNum] : null;

                  const completedCount = (mockupInfo?.completed ?? 0) + liveCompleted;
                  const inProgressCount = (mockupInfo?.inProgress ?? 0) + liveInProgress;
                  const assignedCount = (mockupInfo?.assigned ?? 0) + liveAssigned;
                  const dueDateCount = dueDatesByDate[dateKey] || 0;
                  const googleCount = (googleEventsByDate[dateKey] || []).length;
                  const hasActivity = completedCount > 0 || inProgressCount > 0 || assignedCount > 0 || dueDateCount > 0 || googleCount > 0;

                  return (
                    <button
                      key={dateKey}
                      type="button"
                      onClick={() => handleDayClick(dateKey)}
                      className={`w-full min-w-0 aspect-[1.15/1] rounded-[7px] sm:rounded-[9px] md:rounded-[10px] bg-[#FFFDF9] px-[clamp(2px,1.1cqw,10px)] py-[clamp(2.5px,1cqw,8px)] flex flex-col justify-between gap-[clamp(2px,0.6cqw,4px)] text-left transition-all cursor-pointer relative hover:shadow-2xs group border-2 sm:border-[2.5px] ${
                        isToday
                          ? 'border-[#1A1816] z-10 shadow-xs'
                          : isSelected
                            ? 'border-[#8C827A] hover:border-neutral-500 z-10'
                            : 'border-transparent hover:border-neutral-500 hover:z-10'
                      }`}
                    >
                      {/* Date Number (and top-row indicators in compact mode) */}
                      <div className="flex items-center justify-start gap-[clamp(2px,0.75cqw,6px)] w-full min-w-0">
                        <span className={`inline-flex items-center justify-start text-[length:clamp(9.5px,2.55cqw,16px)] text-[#1A1816] leading-none transition-all shrink-0 ${
                          isToday || hasActivity ? 'font-bold' : 'font-normal'
                        }`}>
                          {dayNum}
                        </span>

                        {!isFullPage && assignedCount > 0 && (
                          <svg
                            className="w-[clamp(10.5px,3.15cqw,19px)] h-[clamp(10.5px,3.15cqw,19px)] shrink-0 select-none"
                            viewBox="0 0 20 20"
                            aria-label={`${assignedCount} ${selectedLang === 'EN' ? 'assigned' : 'asignadas'}`}
                          >
                            <circle cx="10" cy="10" r="10" fill="#EF4444" />
                            <text
                              x="10"
                              y="10"
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#FFFFFF"
                              fontWeight="bold"
                              fontFamily="sans-serif"
                              fontSize="11.5"
                            >
                              {assignedCount}
                            </text>
                          </svg>
                        )}

                        {!isFullPage && dueDateCount > 0 && (
                          <span
                            className="ml-auto inline-flex items-center justify-center shrink-0 select-none"
                            title={selectedLang === 'EN' ? `Due date (${dueDateCount})` : `Fecha de entrega (${dueDateCount})`}
                            aria-label={selectedLang === 'EN' ? `Due date (${dueDateCount})` : `Fecha de entrega (${dueDateCount})`}
                          >
                            <WarningExclamationIcon className="w-[clamp(10.5px,3.05cqw,18px)] h-[clamp(10.5px,3.05cqw,18px)] shrink-0" />
                          </span>
                        )}
                      </div>

                      {/* Activity Indicators: aligned in one horizontal row when expanded */}
                      <div className={`flex items-center ${isFullPage ? 'gap-[clamp(4px,1cqw,10px)] flex-wrap' : 'gap-[clamp(2px,0.9cqw,8px)]'} mt-auto max-w-full`}>
                        {isFullPage && assignedCount > 0 && (
                          <svg
                            className="w-[clamp(10.5px,3.15cqw,19px)] h-[clamp(10.5px,3.15cqw,19px)] shrink-0 select-none"
                            viewBox="0 0 20 20"
                            aria-label={`${assignedCount} ${selectedLang === 'EN' ? 'assigned' : 'asignadas'}`}
                          >
                            <circle cx="10" cy="10" r="10" fill="#EF4444" />
                            <text
                              x="10"
                              y="10"
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#FFFFFF"
                              fontWeight="bold"
                              fontFamily="sans-serif"
                              fontSize="11.5"
                            >
                              {assignedCount}
                            </text>
                          </svg>
                        )}

                        {completedCount > 0 && (
                          <svg
                            className="w-[clamp(10.5px,3.15cqw,19px)] h-[clamp(10.5px,3.15cqw,19px)] shrink-0 select-none"
                            viewBox="0 0 20 20"
                            aria-label={`${completedCount} ${selectedLang === 'EN' ? 'completed' : 'completadas'}`}
                          >
                            <circle cx="10" cy="10" r="10" fill="#059669" />
                            <text
                              x="10"
                              y="10"
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#FFFFFF"
                              fontWeight="bold"
                              fontFamily="sans-serif"
                              fontSize="11.5"
                            >
                              {completedCount}
                            </text>
                          </svg>
                        )}

                        {inProgressCount > 0 && (
                          <svg
                            className="w-[clamp(10.5px,3.15cqw,19px)] h-[clamp(10.5px,3.15cqw,19px)] shrink-0 select-none"
                            viewBox="0 0 20 20"
                            aria-label={`${inProgressCount} ${selectedLang === 'EN' ? 'in progress' : 'en proceso'}`}
                          >
                            <circle cx="10" cy="10" r="10" fill="#FFFF00" />
                            <text
                              x="10"
                              y="10"
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#1F1A14"
                              fontWeight="bold"
                              fontFamily="sans-serif"
                              fontSize="11.5"
                            >
                              {inProgressCount}
                            </text>
                          </svg>
                        )}

                        {googleCount > 0 && (
                          <svg
                            className="w-[clamp(10.5px,3.15cqw,19px)] h-[clamp(10.5px,3.15cqw,19px)] shrink-0 select-none"
                            viewBox="0 0 20 20"
                            aria-label={`${googleCount} Google Calendar`}
                          >
                            <circle cx="10" cy="10" r="10" fill="#2563EB" />
                            <text
                              x="10"
                              y="10"
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#FFFFFF"
                              fontWeight="bold"
                              fontFamily="sans-serif"
                              fontSize="11.5"
                            >
                              {googleCount}
                            </text>
                          </svg>
                        )}

                        {isFullPage && dueDateCount > 0 && (
                          <span
                            className="inline-flex items-center justify-center shrink-0 select-none"
                            title={selectedLang === 'EN' ? `Due date (${dueDateCount})` : `Fecha de entrega (${dueDateCount})`}
                            aria-label={selectedLang === 'EN' ? `Due date (${dueDateCount})` : `Fecha de entrega (${dueDateCount})`}
                          >
                            <WarningExclamationIcon className="w-[clamp(11px,3.15cqw,19px)] h-[clamp(11px,3.15cqw,19px)] shrink-0" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom-left Prev / Next Month Navigation Buttons */}
            <div className="flex items-center justify-start gap-1.5 sm:gap-2 mt-3 sm:mt-4">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label={selectedLang === 'EN' ? 'Previous Month' : 'Mes Anterior'}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 text-black hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
              >
                <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label={selectedLang === 'EN' ? 'Next Month' : 'Mes Siguiente'}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 text-black hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
              >
                <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
              </button>
            </div>
          </div>
        )}

        {/* VIEW 2: WEEK VIEW (Unified design matching month view: tight gaps, 50% reduced radius, clean indicator badges) */}
        {viewMode === 'week' && (
          <div className="w-full @container">
            {/* Top Week Header: Clear Week Date Range (matching Día view) + Upper-right Full-Page Expand Button */}
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-[11pt] sm:text-[12pt] font-semibold text-[#1A1816]">
                {(() => {
                  const first = weekDays[0];
                  const last = weekDays[weekDays.length - 1];
                  if (!first || !last) return '';
                  const locale = selectedLang === 'EN' ? 'en-US' : 'es-ES';
                  const sameMonth = first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear();
                  const sameYear = first.getFullYear() === last.getFullYear();
                  if (selectedLang === 'EN') {
                    if (sameMonth) {
                      const monthName = first.toLocaleDateString(locale, { month: 'long' });
                      return `${monthName} ${first.getDate()} – ${last.getDate()}, ${last.getFullYear()}`;
                    }
                    if (sameYear) {
                      const startPart = first.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
                      const endPart = last.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
                      return `${startPart} – ${endPart}, ${last.getFullYear()}`;
                    }
                    const startPart = first.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
                    const endPart = last.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
                    return `${startPart} – ${endPart}`;
                  } else {
                    if (sameMonth) {
                      const monthName = first.toLocaleDateString(locale, { month: 'long' });
                      return `${first.getDate()} – ${last.getDate()} de ${monthName} de ${last.getFullYear()}`;
                    }
                    if (sameYear) {
                      const startMonth = first.toLocaleDateString(locale, { month: 'short' }).replace(/\.$/, '');
                      const endMonth = last.toLocaleDateString(locale, { month: 'short' }).replace(/\.$/, '');
                      return `${first.getDate()} ${startMonth} – ${last.getDate()} ${endMonth} de ${last.getFullYear()}`;
                    }
                    const startMonth = first.toLocaleDateString(locale, { month: 'short' }).replace(/\.$/, '');
                    const endMonth = last.toLocaleDateString(locale, { month: 'short' }).replace(/\.$/, '');
                    return `${first.getDate()} ${startMonth} ${first.getFullYear()} – ${last.getDate()} ${endMonth} ${last.getFullYear()}`;
                  }
                })()}
              </span>
              {renderFullPageToggleButton()}
            </div>

            {/* Days of the week: Do, Lu, Ma, Mi, Ju, Vi, Sá - Aligned with day columns */}
            <div className="grid grid-cols-7 gap-[clamp(3px,1cqw,8px)] w-full mb-1.5 sm:mb-2">
              {weekDaysLabels.map((lbl, idx) => (
                <div
                  key={idx}
                  className="text-left text-[length:clamp(11px,2.3cqw,15px)] font-medium text-[#1A1816] pl-1 truncate"
                >
                  {lbl}
                </div>
              ))}
            </div>

            {/* Week Day Cells */}
            <div className="grid grid-cols-7 gap-[clamp(3px,1cqw,8px)] w-full">
              {weekDays.map((d) => {
                const dayNum = d.getDate();
                const dyStr = String(dayNum).padStart(2, '0');
                const moStr = String(d.getMonth() + 1).padStart(2, '0');
                const yr = d.getFullYear();
                const dateKey = `${yr}-${moStr}-${dyStr}`;
                const isToday = dateKey === todayKey;
                const isSelected = selectedDay === dateKey;

                // Live data + mockup data merge
                const liveDayData = dailyDataMap[dateKey];
                const liveAssignments = assignmentsByDate[dateKey] || [];
                const dayPersonal = personalTasks.filter(t => doesPersonalTaskOccurOnDate(t, dateKey));
                const personalCompleted = dayPersonal.filter(t => t.completed).length;
                const personalPending = dayPersonal.filter(t => !t.completed).length;

                const liveCompleted = liveAssignments.filter(a => a.status === 'COMPLETED').length + (liveDayData && liveDayData.totalSeconds > 0 ? 1 : 0) + personalCompleted;
                const liveInProgress = liveAssignments.filter(a => a.status === 'IN_PROGRESS').length;
                const liveAssigned = liveAssignments.filter(a => a.status === 'PENDING' || (!a.status && a.status !== 'IN_PROGRESS' && a.status !== 'COMPLETED')).length + personalPending;

                const mockupInfo = !suppressMockups && yr === 2026 && d.getMonth() === 10 ? mockupNovemberIndicators[dayNum] : null;

                const completedCount = (mockupInfo?.completed ?? 0) + liveCompleted;
                const inProgressCount = (mockupInfo?.inProgress ?? 0) + liveInProgress;
                const assignedCount = (mockupInfo?.assigned ?? 0) + liveAssigned;
                const dueDateCount = dueDatesByDate[dateKey] || 0;
                const googleCount = (googleEventsByDate[dateKey] || []).length;

                const hasActivity = completedCount > 0 || inProgressCount > 0 || assignedCount > 0 || dueDateCount > 0 || googleCount > 0;

                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => handleDayClick(dateKey)}
                    className={`w-full min-w-0 aspect-[1.15/1] rounded-[7px] sm:rounded-[9px] md:rounded-[10px] bg-[#FFFDF9] px-[clamp(2px,1.1cqw,10px)] py-[clamp(2.5px,1cqw,8px)] flex flex-col justify-between gap-[clamp(2px,0.6cqw,4px)] text-left transition-all cursor-pointer relative hover:shadow-2xs border-2 sm:border-[2.5px] ${
                      isToday
                        ? 'border-[#1A1816] z-10 shadow-xs'
                        : isSelected
                          ? 'border-[#8C827A] hover:border-neutral-500 z-10'
                          : 'border-transparent hover:border-neutral-500 hover:z-10'
                    }`}
                  >
                    {/* Date Number (and top-row indicators in compact mode) */}
                    <div className="flex items-center justify-start gap-[clamp(2px,0.75cqw,6px)] w-full min-w-0">
                      <span className={`inline-flex items-center justify-start text-[length:clamp(9.5px,2.55cqw,16px)] text-[#1A1816] leading-none shrink-0 ${
                        isToday || hasActivity ? 'font-bold' : 'font-normal'
                      }`}>
                        {dayNum}
                      </span>

                      {!isFullPage && assignedCount > 0 && (
                        <svg
                          className="w-[clamp(10.5px,3.25cqw,20px)] h-[clamp(10.5px,3.25cqw,20px)] shrink-0 select-none"
                          viewBox="0 0 20 20"
                          aria-label={`${assignedCount} ${selectedLang === 'EN' ? 'assigned' : 'asignadas'}`}
                        >
                          <circle cx="10" cy="10" r="10" fill="#EF4444" />
                          <text
                            x="10"
                            y="10"
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#FFFFFF"
                            fontWeight="bold"
                            fontFamily="sans-serif"
                            fontSize="11.5"
                          >
                            {assignedCount}
                          </text>
                        </svg>
                      )}

                      {!isFullPage && dueDateCount > 0 && (
                        <span
                          className="ml-auto inline-flex items-center justify-center shrink-0 select-none"
                          title={selectedLang === 'EN' ? `Due date (${dueDateCount})` : `Fecha de entrega (${dueDateCount})`}
                          aria-label={selectedLang === 'EN' ? `Due date (${dueDateCount})` : `Fecha de entrega (${dueDateCount})`}
                        >
                          <WarningExclamationIcon className="w-[clamp(10.5px,3.15cqw,19px)] h-[clamp(10.5px,3.15cqw,19px)] shrink-0" />
                        </span>
                      )}
                    </div>

                    {/* Activity Indicators: aligned in one horizontal row when expanded */}
                    <div className={`flex items-center ${isFullPage ? 'gap-[clamp(4px,1cqw,10px)] flex-wrap' : 'gap-[clamp(2px,0.9cqw,8px)]'} mt-auto max-w-full`}>
                      {isFullPage && assignedCount > 0 && (
                        <svg
                          className="w-[clamp(10.5px,3.25cqw,20px)] h-[clamp(10.5px,3.25cqw,20px)] shrink-0 select-none"
                          viewBox="0 0 20 20"
                          aria-label={`${assignedCount} ${selectedLang === 'EN' ? 'assigned' : 'asignadas'}`}
                        >
                          <circle cx="10" cy="10" r="10" fill="#EF4444" />
                          <text
                            x="10"
                            y="10"
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#FFFFFF"
                            fontWeight="bold"
                            fontFamily="sans-serif"
                            fontSize="11.5"
                          >
                            {assignedCount}
                          </text>
                        </svg>
                      )}

                      {completedCount > 0 && (
                        <svg
                          className="w-[clamp(10.5px,3.25cqw,20px)] h-[clamp(10.5px,3.25cqw,20px)] shrink-0 select-none"
                          viewBox="0 0 20 20"
                          aria-label={`${completedCount} ${selectedLang === 'EN' ? 'completed' : 'completadas'}`}
                        >
                          <circle cx="10" cy="10" r="10" fill="#059669" />
                          <text
                            x="10"
                            y="10"
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#FFFFFF"
                            fontWeight="bold"
                            fontFamily="sans-serif"
                            fontSize="11.5"
                          >
                            {completedCount}
                          </text>
                        </svg>
                      )}

                      {inProgressCount > 0 && (
                        <svg
                          className="w-[clamp(10.5px,3.25cqw,20px)] h-[clamp(10.5px,3.25cqw,20px)] shrink-0 select-none"
                          viewBox="0 0 20 20"
                          aria-label={`${inProgressCount} ${selectedLang === 'EN' ? 'in progress' : 'en proceso'}`}
                        >
                          <circle cx="10" cy="10" r="10" fill="#FFFF00" />
                          <text
                            x="10"
                            y="10"
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#1F1A14"
                            fontWeight="bold"
                            fontFamily="sans-serif"
                            fontSize="11.5"
                          >
                            {inProgressCount}
                          </text>
                        </svg>
                      )}

                      {googleCount > 0 && (
                        <svg
                          className="w-[clamp(10.5px,3.25cqw,20px)] h-[clamp(10.5px,3.25cqw,20px)] shrink-0 select-none"
                          viewBox="0 0 20 20"
                          aria-label={`${googleCount} Google Calendar`}
                        >
                          <circle cx="10" cy="10" r="10" fill="#2563EB" />
                          <text
                            x="10"
                            y="10"
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#FFFFFF"
                            fontWeight="bold"
                            fontFamily="sans-serif"
                            fontSize="11.5"
                          >
                            {googleCount}
                          </text>
                        </svg>
                      )}

                      {isFullPage && dueDateCount > 0 && (
                        <span
                          className="inline-flex items-center justify-center shrink-0 select-none"
                          title={selectedLang === 'EN' ? `Due date (${dueDateCount})` : `Fecha de entrega (${dueDateCount})`}
                          aria-label={selectedLang === 'EN' ? `Due date (${dueDateCount})` : `Fecha de entrega (${dueDateCount})`}
                        >
                          <WarningExclamationIcon className="w-[clamp(11px,3.25cqw,20px)] h-[clamp(11px,3.25cqw,20px)] shrink-0" />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Bottom-left Navigation Arrows (< and >) */}
            <div className="flex items-center gap-2.5 mt-2.5 sm:mt-3 justify-start">
              <button
                type="button"
                onClick={handlePrevWeek}
                aria-label={selectedLang === 'EN' ? 'Previous Week' : 'Semana Anterior'}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white hover:bg-blue-600 text-black hover:text-white flex items-center justify-center shadow-xs active:scale-95 transition-colors duration-200 cursor-pointer border border-[#EAE2D7]/60 hover:border-blue-600 outline-none focus:outline-none"
              >
                <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.4] text-current" />
              </button>
              <button
                type="button"
                onClick={handleNextWeek}
                aria-label={selectedLang === 'EN' ? 'Next Week' : 'Semana Siguiente'}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white hover:bg-blue-600 text-black hover:text-white flex items-center justify-center shadow-xs active:scale-95 transition-colors duration-200 cursor-pointer border border-[#EAE2D7]/60 hover:border-blue-600 outline-none focus:outline-none"
              >
                <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.4] text-current" />
              </button>
            </div>
          </div>
        )}

        {/* VIEW 3: DAY VIEW (Exclusively shown in the "Día" tab view) */}
        {viewMode === 'day' && (
          <div>
            {(() => {
              const activeDayKey = selectedDay || todayKey;

              const dayAssignments = assignmentsByDate[activeDayKey] || [];
              const dayData = dailyDataMap[activeDayKey];
              const mockupTasks = suppressMockups ? undefined : mockupDayTasks[activeDayKey];
              const dayPersonalTasks = personalTasks.filter(t => doesPersonalTaskOccurOnDate(t, activeDayKey));
              const dayGoogleEvents = googleEventsByDate[activeDayKey] || [];
              const activeDayOfWeek = (() => {
                const [yS, mS, dS] = activeDayKey.split('-');
                const parsed = new Date(Number(yS), Number(mS) - 1, Number(dS));
                return isNaN(parsed.getTime()) ? -1 : parsed.getDay();
              })();
              const dayAvailabilitySlots = (personalizedPlan?.availabilityBlocks || []).filter(
                (slot) => slot.dayOfWeek === activeDayOfWeek
              );

              return (
                <div className="space-y-4">
                  {/* Top Day Header: Active Day Date + Top-Right Circular "+" and Full-Page Buttons */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11pt] sm:text-[12pt] font-semibold text-[#1A1816] capitalize">
                      {(() => {
                        const [yStr, mStr, dStr] = activeDayKey.split('-');
                        const parsed = new Date(Number(yStr), Number(mStr) - 1, Number(dStr));
                        if (isNaN(parsed.getTime())) return activeDayKey;
                        return parsed.toLocaleDateString(selectedLang === 'EN' ? 'en-US' : 'es-ES', {
                          weekday: 'long',
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        });
                      })()}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingTask(prev => !prev);
                        setNewTaskDateKey(activeDayKey);
                      }}
                      title={
                        isAddingTask
                          ? (selectedLang === 'EN' ? 'Cancel new task' : 'Cancelar nueva tarea')
                          : (selectedLang === 'EN' ? 'Add task' : 'Agregar tarea')
                      }
                      aria-label={
                        isAddingTask
                          ? (selectedLang === 'EN' ? 'Cancel new task' : 'Cancelar nueva tarea')
                          : (selectedLang === 'EN' ? 'Add task' : 'Agregar tarea')
                      }
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer shrink-0 outline-none focus:outline-none ${
                        isAddingTask
                          ? 'bg-blue-600 text-white'
                          : 'bg-white hover:bg-blue-600 text-black hover:text-white'
                      }`}
                    >
                      {isAddingTask ? (
                        <X className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
                      ) : (
                        <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
                      )}
                    </button>
                    {renderFullPageToggleButton()}
                    </div>
                  </div>

                  {/* Inline Student Task Creation Form */}
                  {isAddingTask && (
                    <div className="py-1 space-y-3 animate-fade-in">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#1A1816] block uppercase tracking-wide">
                          {selectedLang === 'EN' ? 'New Task or Reminder' : 'Nueva Tarea o Recordatorio'}
                        </span>
                      </div>

                      {/* Date & Interval Selector */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <div className="flex items-center gap-2">
                          <label className="text-xs font-semibold text-[#1A1816] shrink-0">
                            {selectedLang === 'EN' ? 'Date:' : 'Fecha:'}
                          </label>
                          <input
                            type="date"
                            value={newTaskDateKey}
                            onChange={(e) => setNewTaskDateKey(e.target.value)}
                            required
                            className="h-8 px-2.5 py-1 leading-normal text-xs bg-white border border-[#E4D4BE] rounded-lg text-[#1A1816] focus:outline-hidden focus:ring-1 focus:ring-[#1A1816] font-semibold"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="text-xs font-semibold text-[#1A1816] shrink-0">
                            {selectedLang === 'EN' ? 'Interval:' : 'Intervalo:'}
                          </label>
                          <select
                            value={newTaskInterval}
                            onChange={(e) => setNewTaskInterval(e.target.value as PersonalTaskInterval)}
                            className="h-8 px-2.5 py-1 leading-normal text-xs bg-white border border-[#E4D4BE] rounded-lg text-[#1A1816] focus:outline-hidden focus:ring-1 focus:ring-[#1A1816] font-semibold cursor-pointer"
                          >
                            <option value="once">{selectedLang === 'EN' ? 'Once' : 'Una vez'}</option>
                            <option value="daily">{selectedLang === 'EN' ? 'Daily' : 'Diario'}</option>
                            <option value="weekly">{selectedLang === 'EN' ? 'Weekly' : 'Semanal'}</option>
                            <option value="biweekly">{selectedLang === 'EN' ? 'Every 2 weeks' : 'Cada 2 semanas'}</option>
                            <option value="monthly">{selectedLang === 'EN' ? 'Monthly' : 'Mensual'}</option>
                          </select>
                        </div>
                      </div>

                      {/* Category selector (clean text tabs, no pills) */}
                      <div className="flex items-center gap-4 flex-wrap">
                        {[
                          { id: 'task', labelEN: 'Personal Task', labelES: 'Tarea personal' },
                          { id: 'reminder', labelEN: 'Reminder', labelES: 'Recordatorio' },
                          { id: 'interest', labelEN: 'Interest', labelES: 'Interés' },
                          { id: 'goal', labelEN: 'Goal', labelES: 'Meta' },
                          { id: 'event', labelEN: 'Event', labelES: 'Evento' },
                        ].map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setNewTaskCategory(cat.id as any)}
                            className={`pb-0.5 text-xs transition-colors cursor-pointer border-b-2 ${
                              newTaskCategory === cat.id
                                ? 'font-bold text-black border-black'
                                : 'font-normal text-[#1F1A14]/60 hover:text-black border-transparent'
                            }`}
                          >
                            {selectedLang === 'EN' ? cat.labelEN : cat.labelES}
                          </button>
                        ))}
                      </div>

                      <div className="rounded-none overflow-hidden border border-[#E4D4BE] divide-y divide-[#E4D4BE]">
                        <input
                          type="text"
                          value={newTaskTitle}
                          onChange={(e) => setNewTaskTitle(e.target.value)}
                          placeholder={selectedLang === 'EN' ? 'Task title (required)...' : 'Título de la tarea (obligatorio)...'}
                          className="block w-full h-9 px-3 py-1.5 leading-normal text-xs bg-white border-0 rounded-none text-[#1A1816] placeholder-[#A3988C] focus:outline-hidden font-medium"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleCreateStudentPersonalTask(activeDayKey);
                            }
                          }}
                        />
                        <input
                          type="text"
                          value={newTaskObjective}
                          onChange={(e) => setNewTaskObjective(e.target.value)}
                          placeholder={selectedLang === 'EN' ? 'Details or notes (optional)...' : 'Detalles o recordatorio (opcional)...'}
                          className="block w-full h-9 px-3 py-1.5 leading-normal text-xs bg-white border-0 rounded-none text-[#1A1816] placeholder-[#A3988C] focus:outline-hidden"
                        />
                      </div>

                      {isGoogleConnected && selectedGoogleCalendar && canWriteSelectedCalendar && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5">
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1A1816] cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={newTaskSyncToGoogle}
                              onChange={(e) => setNewTaskSyncToGoogle(e.target.checked)}
                              className="w-3.5 h-3.5 accent-[#2563EB] cursor-pointer"
                            />
                            <span>
                              {selectedLang === 'EN'
                                ? `Also add to Google Calendar (${selectedGoogleCalendar.summary})`
                                : `Agregar también a Google Calendar (${selectedGoogleCalendar.summary})`}
                            </span>
                          </label>
                          {newTaskSyncToGoogle && (
                            <div className="flex flex-wrap items-center gap-2.5">
                              <label className="inline-flex items-center gap-1.5 text-xs text-[#5C554E] cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={newTaskAllDay}
                                  onChange={(e) => setNewTaskAllDay(e.target.checked)}
                                  className="w-3.5 h-3.5 accent-[#2563EB] cursor-pointer"
                                />
                                <span>{selectedLang === 'EN' ? 'All day' : 'Todo el día'}</span>
                              </label>
                              {!newTaskAllDay && (
                                <>
                                  <input
                                    type="time"
                                    value={newTaskStartTime}
                                    onChange={(e) => setNewTaskStartTime(e.target.value)}
                                    aria-label={selectedLang === 'EN' ? 'Start time' : 'Hora de inicio'}
                                    className="h-7 px-2 text-xs bg-white border border-[#E4D4BE] rounded-lg text-[#1A1816]"
                                  />
                                  <span className="text-xs text-[#5C554E]">–</span>
                                  <input
                                    type="time"
                                    value={newTaskEndTime}
                                    onChange={(e) => setNewTaskEndTime(e.target.value)}
                                    aria-label={selectedLang === 'EN' ? 'End time' : 'Hora de fin'}
                                    className="h-7 px-2 text-xs bg-white border border-[#E4D4BE] rounded-lg text-[#1A1816]"
                                  />
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddingTask(false);
                            setNewTaskTitle('');
                            setNewTaskObjective('');
                            setNewTaskInterval('once');
                            setNewTaskSyncToGoogle(false);
                          }}
                          className="px-3 py-1.5 text-xs text-[#5C554E] hover:text-[#1A1816] rounded-full transition-colors cursor-pointer"
                        >
                          {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                        </button>
                        <button
                          type="button"
                          disabled={!newTaskTitle.trim() || !newTaskDateKey || isSavingTask}
                          onClick={() => handleCreateStudentPersonalTask(activeDayKey)}
                          className="px-4 py-1.5 bg-[#1A1816] text-white text-xs font-semibold rounded-full hover:bg-[#332E29] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1.5 shadow-2xs"
                        >
                          <span>{isSavingTask ? (selectedLang === 'EN' ? 'Saving...' : 'Guardando...') : (selectedLang === 'EN' ? 'Save Task' : 'Guardar Tarea')}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Tasks List: Flush zero-gap stacked sections with continuous alternating tones */}
                  {(() => {
                    const googleStartIdx = dayPersonalTasks.length;
                    const assignedStartIdx = googleStartIdx + dayGoogleEvents.length;
                    const assignedSectionCount = dayAssignments.length > 0 ? dayAssignments.length : (mockupTasks?.assigned?.length || 0);
                    const completedSectionCount = dayData?.sessions?.length
                      ? dayData.sessions.length
                      : (mockupTasks?.completed?.length || 0);
                    const completedStartIdx = assignedStartIdx + assignedSectionCount;
                    const hasNoDayEvents =
                      dayAvailabilitySlots.length === 0 &&
                      dayPersonalTasks.length === 0 &&
                      dayGoogleEvents.length === 0 &&
                      assignedSectionCount === 0 &&
                      completedSectionCount === 0;

                    if (hasNoDayEvents) {
                      return (
                        <div className="w-full rounded-2xl bg-white px-4 py-8 text-center">
                          <p className="text-[11pt] font-semibold not-italic text-neutral-900 font-sans">
                            {selectedLang === 'EN'
                              ? 'No events scheduled for this day.'
                              : 'No hay eventos programados para este día.'}
                          </p>
                        </div>
                      );
                    }

                    return (
                  <div className="rounded-none overflow-hidden">
                    {/* Personalized Calendar 4-Category Distinction Bar (only when student calendar plan exists; zero fictional classes) */}
                    {personalizedPlan && (
                      <div
                        data-testid="calendar-four-category-legend"
                        className="bg-[#F8FAFC] px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-start gap-x-4 gap-y-1.5 text-[11.5px] text-[#162946] border-b border-[#E2E8F0]"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-slate-500" aria-hidden="true" />
                          <span>
                            {selectedLang === 'EN'
                              ? `${CALENDAR_CATEGORY_LABELS.availability.EN}: ${personalizedPlan.availabilityBlocks.length}`
                              : `${CALENDAR_CATEGORY_LABELS.availability.ES}: ${personalizedPlan.availabilityBlocks.length}`}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#2563EB]" aria-hidden="true" />
                          <span>
                            {selectedLang === 'EN'
                              ? `${CALENDAR_CATEGORY_LABELS.individual_study.EN}: ${personalizedPlan.individualStudySessions.length}`
                              : `${CALENDAR_CATEGORY_LABELS.individual_study.ES}: ${personalizedPlan.individualStudySessions.length}`}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#FFFF00] border border-neutral-400" aria-hidden="true" />
                          <span>
                            {selectedLang === 'EN'
                              ? `${CALENDAR_CATEGORY_LABELS.pending_teacher_class.EN}: ${personalizedPlan.pendingTeacherClasses.length}`
                              : `${CALENDAR_CATEGORY_LABELS.pending_teacher_class.ES}: ${personalizedPlan.pendingTeacherClasses.length}`}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#059669]" aria-hidden="true" />
                          <span>
                            {selectedLang === 'EN'
                              ? `${CALENDAR_CATEGORY_LABELS.confirmed_teacher_class.EN}: ${personalizedPlan.confirmedTeacherClasses.length}`
                              : `${CALENDAR_CATEGORY_LABELS.confirmed_teacher_class.ES}: ${personalizedPlan.confirmedTeacherClasses.length}`}
                          </span>
                        </span>
                      </div>
                    )}

                    {/* Student Weekly Availability Windows for this Day */}
                    {dayAvailabilitySlots.length > 0 && (
                      <div data-testid="calendar-day-availability-section">
                        <div className="bg-white px-3.5 sm:px-4 pt-3 pb-1">
                          <span className="text-[11pt] font-semibold text-[#1A1816] block uppercase tracking-wide">
                            {selectedLang === 'EN' ? 'Availability:' : 'Disponibilidad:'}
                          </span>
                        </div>
                        {dayAvailabilitySlots.map((slot, idx) => (
                          <div
                            key={slot.id}
                            className={`px-3.5 sm:px-4 py-2.5 flex items-center justify-start gap-2.5 text-[13px] text-[#1A1816] ${
                              idx % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                            }`}
                          >
                            <span className="w-2 h-2 rounded-full bg-slate-500 shrink-0" aria-hidden="true" />
                            <span className="font-semibold [font-variant-numeric:lining-nums_tabular-nums]">
                              {slot.startTime}–{slot.endTime}
                            </span>
                            <span className="text-[#5C554E]">
                              {selectedLang === 'EN'
                                ? 'Available study window'
                                : 'Horario disponible'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Student-owned Personal Tasks & Scheduled Individual Study Sessions */}
                    {dayPersonalTasks.length > 0 && (
                      <div>
                        <div className="bg-white px-3.5 sm:px-4 pt-3 pb-1">
                          <span className="text-[11pt] font-semibold text-[#1A1816] block uppercase tracking-wide">
                            {selectedLang === 'EN' ? 'My Tasks:' : 'Mis Tareas:'}
                          </span>
                        </div>
                          {dayPersonalTasks.map((t, idx) => {
                            const displayTitle = getCleanPersonalTaskTitle(t.title, t.objective);
                            const isGroupEvent =
                              t.category === 'event' || t.commercialKind === 'group_teacher';
                            const categoryTooltip = isGroupEvent
                              ? (selectedLang === 'EN' ? 'Group Event' : 'Evento grupal')
                              : (selectedLang === 'EN' ? 'Personal Task' : 'Tarea personal');
                            return (
                            <div
                              key={t.id}
                              className={`px-3.5 sm:px-4 ${idx === 0 ? 'pt-1.5 pb-3 sm:pb-3.5' : 'py-3 sm:py-3.5'} flex items-center justify-between gap-3 transition-colors group/task ${
                                idx % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                              }`}
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={() => handleTogglePersonalTask(t.id)}
                                  className="mt-1 inline-flex items-center justify-center text-neutral-500 hover:text-black cursor-pointer shrink-0"
                                  title={t.completed ? (selectedLang === 'EN' ? 'Mark incomplete' : 'Marcar pendiente') : (selectedLang === 'EN' ? 'Mark complete' : 'Marcar completada')}
                                >
                                  {t.completed ? (
                                    <span
                                      data-testid="task-completed-check"
                                      className="w-[18px] h-[18px] rounded-full bg-[#22C55E] border-0 inline-flex items-center justify-center shrink-0"
                                    >
                                      <Check className="w-3 h-3 text-white stroke-[3.2]" />
                                    </span>
                                  ) : (
                                    <div className="w-[18px] h-[18px] rounded-full border-2 border-[#1A1816]/40 hover:border-[#1A1816]" />
                                  )}
                                </button>
                                <div className="min-w-0 flex-1">
                                  <span className={`block font-semibold text-[11pt] sm:text-[12.5pt] leading-snug tracking-tight text-[#2A241C] truncate transition-colors duration-150 group-hover/task:text-blue-600 ${t.completed ? 'line-through text-[#7A736B]' : ''}`}>
                                    {displayTitle}
                                  </span>
                                  <div className="flex items-center gap-2 flex-wrap mt-1">
                                    <span
                                      title={categoryTooltip}
                                      aria-label={categoryTooltip}
                                      data-testid={isGroupEvent ? 'task-type-group-icon' : 'task-type-personal-icon'}
                                      className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#F3F4F6] text-[#1A1816] shrink-0"
                                    >
                                      {isGroupEvent ? (
                                        <Users className="w-3.5 h-3.5 stroke-[2.2]" />
                                      ) : (
                                        <User className="w-3.5 h-3.5 stroke-[2.2]" />
                                      )}
                                    </span>
                                    {t.commercialStatus && (
                                      <span
                                        data-testid={`task-status-${t.commercialStatus}`}
                                        className={`inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.04em] shrink-0 ${
                                          t.commercialStatus === 'confirmed'
                                            ? 'text-[#059669]'
                                            : t.commercialStatus === 'conflict_attention'
                                              ? 'text-[#DC2626]'
                                              : 'text-[#2563EB]'
                                        }`}
                                      >
                                        {t.commercialStatus === 'pending_confirmation' ? (
                                          <WarningExclamationIcon className="w-4 h-4 shrink-0" />
                                        ) : t.commercialStatus === 'conflict_attention' ? (
                                          <WarningExclamationIcon
                                            data-testid="conflict-warning-icon"
                                            className="w-4 h-4 shrink-0"
                                            fill="#DC2626"
                                          />
                                        ) : (
                                          <span className="w-2 h-2 rounded-full bg-[#059669]" />
                                        )}
                                        {t.commercialStatus === 'confirmed'
                                          ? selectedLang === 'EN'
                                            ? 'Confirmed'
                                            : 'Confirmado'
                                          : t.commercialStatus === 'conflict_attention'
                                            ? selectedLang === 'EN'
                                              ? 'Conflict'
                                              : 'Conflicto'
                                            : selectedLang === 'EN'
                                              ? 'To confirm'
                                              : 'Por confirmar'}
                                      </span>
                                    )}
                                    {t.objective && (
                                      <span className="text-[11pt] font-normal text-[#5C554E] leading-snug">{t.objective}</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {isGoogleConnected && selectedGoogleCalendar && canWriteSelectedCalendar && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openPushToGoogleModal({
                                        summary: displayTitle,
                                        dateKey: activeDayKey,
                                        description: t.objective,
                                      })
                                    }
                                    title={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                                    aria-label={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                                    className="w-7 h-7 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                  >
                                    <CalendarCheck className="w-3.5 h-3.5 text-current stroke-[2]" />
                                  </button>
                                )}
                                {(onStartLesson || onAskVoyager) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const prompt = selectedLang === 'EN'
                                        ? `[VOYAGER: Student selected their task "${displayTitle}". Guide them in practice.]`
                                        : `[VOYAGER: El estudiante seleccionó su tarea "${displayTitle}". Guíale en la práctica.]`;
                                      handleLaunchTaskPractice({
                                        id: t.id,
                                        title: displayTitle,
                                        objective: t.objective,
                                        origin: 'student',
                                        isLessonTask: false,
                                        fallbackPrompt: prompt,
                                      });
                                    }}
                                    title={selectedLang === 'EN' ? 'Practice' : 'Practicar'}
                                    aria-label={selectedLang === 'EN' ? `Practice: ${displayTitle}` : `Practicar: ${displayTitle}`}
                                    className="w-7 h-7 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                  >
                                    <ArrowRight className="w-3.5 h-3.5 text-current stroke-[2.8]" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeletePersonalTask(t.id)}
                                  className="w-7 h-7 inline-flex items-center justify-center text-[#8C827A] hover:text-[#EF4444] transition-colors cursor-pointer shrink-0"
                                  title={selectedLang === 'EN' ? 'Delete task' : 'Eliminar tarea'}
                                  aria-label={selectedLang === 'EN' ? 'Delete task' : 'Eliminar tarea'}
                                >
                                  <Trash2 className="w-4 h-4 stroke-[2]" />
                                </button>
                              </div>
                            </div>
                          );
                          })}
                      </div>
                    )}

                    {/* Google Calendar Events for Selected Day */}
                    {dayGoogleEvents.length > 0 && (
                      <div>
                        <div className={`${googleStartIdx % 2 === 0 ? 'bg-white' : 'bg-neutral-100'} px-3.5 sm:px-4 pt-3 pb-1 flex items-center justify-between gap-2`}>
                          <span className="text-xs font-semibold text-[#1A1816] block uppercase tracking-wide">
                            Google Calendar:
                          </span>
                        </div>
                        {dayGoogleEvents.map((ev, idx) => (
                          <div
                            key={ev.id}
                            className={`px-3.5 sm:px-4 ${idx === 0 ? 'pt-1.5 pb-3 sm:pb-3.5' : 'py-3 sm:py-3.5'} flex items-center justify-between gap-3 transition-colors group/task ${
                              (googleStartIdx + idx) % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB] mt-1.5 shrink-0" />
                              <div className="min-w-0 flex-1">
                                <span className="block font-semibold text-[11pt] sm:text-[12pt] leading-snug tracking-tight text-[#2A241C] truncate transition-colors duration-150 group-hover/task:text-blue-600">
                                  {ev.summary}
                                </span>
                                <div className="flex items-center gap-3 flex-wrap mt-0.5 text-xs text-[#5C554E]">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      {ev.isAllDay
                                        ? (selectedLang === 'EN' ? 'All day' : 'Todo el día')
                                        : `${ev.startTimeLabel || ''} – ${ev.endTimeLabel || ''}`}
                                    </span>
                                  </span>
                                  {ev.location && (
                                    <span className="inline-flex items-center gap-1 truncate max-w-[240px]">
                                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                                      <span className="truncate">{ev.location}</span>
                                    </span>
                                  )}
                                </div>
                                {ev.description && (
                                  <span className="text-xs text-[#5C554E] block mt-0.5 truncate">
                                    {ev.description}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {ev.htmlLink && (
                                <a
                                  href={ev.htmlLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={selectedLang === 'EN' ? 'Open in Google Calendar' : 'Abrir en Google Calendar'}
                                  aria-label={selectedLang === 'EN' ? 'Open in Google Calendar' : 'Abrir en Google Calendar'}
                                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 shrink-0"
                                >
                                  <ExternalLink className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current stroke-[2]" />
                                </a>
                              )}
                              {canWriteSelectedCalendar && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditGoogleEventModal(ev)}
                                    title={selectedLang === 'EN' ? 'Edit Google Calendar event' : 'Editar evento de Google Calendar'}
                                    aria-label={selectedLang === 'EN' ? 'Edit Google Calendar event' : 'Editar evento de Google Calendar'}
                                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                  >
                                    <Pencil className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current stroke-[2]" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPendingGoogleMutation({ type: 'delete', event: ev })}
                                    title={selectedLang === 'EN' ? 'Delete from Google Calendar' : 'Eliminar de Google Calendar'}
                                    aria-label={selectedLang === 'EN' ? 'Delete from Google Calendar' : 'Eliminar de Google Calendar'}
                                    className="p-1 inline-flex items-center justify-center text-[#8C827A] hover:text-[#EF4444] transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Teacher-assigned Tasks (with "Add to Calendar" practice scheduler) */}
                    {(dayAssignments.length > 0 || (mockupTasks?.assigned && mockupTasks.assigned.length > 0)) && (
                      <div>
                        <div className={`${assignedStartIdx % 2 === 0 ? 'bg-white' : 'bg-neutral-100'} px-3.5 sm:px-4 pt-3 pb-1 flex items-center justify-between gap-2`}>
                          <span className="text-xs font-semibold text-[#1A1816] block uppercase tracking-wide">
                            {selectedLang === 'EN' ? 'Classes & Assignments:' : 'Clases y Tareas:'}
                          </span>
                        </div>
                          {dayAssignments.map((assign, idx) => (
                            <div
                              key={assign.id}
                              className={`px-3.5 sm:px-4 ${idx === 0 ? 'pt-1.5 pb-3 sm:pb-3.5' : 'py-3 sm:py-3.5'} flex items-center justify-between text-xs gap-3 transition-colors group/task ${
                                (assignedStartIdx + idx) % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                              }`}
                            >
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    title={getAssignmentCreatorLabel(assign)}
                                    className="inline-flex items-center justify-center shrink-0"
                                  >
                                    {renderAssignmentCreatorIcon(assign.origin)}
                                  </span>
                                  <span className="font-semibold text-[#2A241C] text-[10pt] sm:text-[11.5pt] leading-snug tracking-tight block truncate transition-colors duration-150 group-hover/task:text-blue-600">{assign.title}</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] leading-tight text-black font-normal">
                                  <WarningExclamationIcon className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    {selectedLang === 'EN' ? `Due: ${assign.dueDate || 'Class'}` : `Entrega: ${assign.dueDate || 'Clase'}`}
                                  </span>
                                </div>
                                <span className="text-xs text-[#5C554E] block truncate">{assign.objective}</span>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {isGoogleConnected && selectedGoogleCalendar && canWriteSelectedCalendar && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openPushToGoogleModal({
                                        summary: assign.title,
                                        dateKey: parseDateToKey(assign.dueDate) || activeDayKey,
                                        description: [
                                          `${selectedLang === 'EN' ? 'Assigned by' : 'Asignado por'}: ${getAssignmentCreatorLabel(assign)}`,
                                          assign.objective,
                                        ]
                                          .filter(Boolean)
                                          .join('\n'),
                                      })
                                    }
                                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                    title={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                                    aria-label={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                                  >
                                    <CalendarCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current stroke-[2]" />
                                  </button>
                                )}

                                {/* View in Calendar button */}
                                <button
                                  type="button"
                                  onClick={() => handleViewTaskInCalendar(assign.dueDate || assign.assignedDate, activeDayKey)}
                                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                  title={selectedLang === 'EN' ? 'View in calendar' : 'Ver en el calendario'}
                                  aria-label={selectedLang === 'EN' ? 'View in calendar' : 'Ver en el calendario'}
                                >
                                  <CalendarPlusInsideIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current" />
                                </button>

                                {(onStartLesson || onAskVoyager) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const prompt = selectedLang === 'EN'
                                        ? `[VOYAGER: Begin assignment "${assign.title}". Objective: ${assign.objective}]`
                                        : `[VOYAGER: Inicia la tarea "${assign.title}". Objetivo: ${assign.objective}]`;
                                      handleLaunchTaskPractice({
                                        id: assign.id,
                                        title: assign.title,
                                        objective: assign.objective,
                                        origin: assign.origin,
                                        rawAssignment: assign,
                                        isLessonTask: true,
                                        fallbackPrompt: prompt,
                                      });
                                    }}
                                    title={selectedLang === 'EN' ? 'Practice' : 'Practicar'}
                                    aria-label={selectedLang === 'EN' ? `Practice: ${assign.title}` : `Practicar: ${assign.title}`}
                                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                  >
                                    <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current stroke-[2]" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}

                          {dayAssignments.length === 0 && mockupTasks?.assigned?.map((task, idx) => (
                            <div
                              key={task.id}
                              className={`px-3.5 sm:px-4 ${idx === 0 ? 'pt-1.5 pb-3 sm:pb-3.5' : 'py-3 sm:py-3.5'} flex items-center justify-between text-xs gap-3 transition-colors group/task ${
                                (assignedStartIdx + idx) % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                              }`}
                            >
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-semibold text-[#2A241C] text-[10pt] sm:text-[11.5pt] leading-snug tracking-tight block truncate transition-colors duration-150 group-hover/task:text-blue-600">{task.title}</span>
                                  <span className="text-[11px] font-normal text-[#7A736B] px-2 py-0.5 rounded-full bg-white/70 border border-[#E0D19E]/40">
                                    {task.duration}
                                  </span>
                                </div>
                                <span className="text-xs text-[#5C554E] block truncate">{task.objective}</span>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {isGoogleConnected && selectedGoogleCalendar && canWriteSelectedCalendar && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openPushToGoogleModal({
                                        summary: task.title,
                                        dateKey: activeDayKey,
                                        description: task.objective,
                                      })
                                    }
                                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                    title={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                                    aria-label={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                                  >
                                    <CalendarCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current stroke-[2]" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleViewTaskInCalendar(activeDayKey, activeDayKey)}
                                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                  title={selectedLang === 'EN' ? 'View in calendar' : 'Ver en el calendario'}
                                  aria-label={selectedLang === 'EN' ? 'View in calendar' : 'Ver en el calendario'}
                                >
                                  <CalendarPlusInsideIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current" />
                                </button>
                                {(onStartLesson || onAskVoyager) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const prompt = selectedLang === 'EN'
                                        ? `[VOYAGER: Begin practice task "${task.title}". Objective: ${task.objective}]`
                                        : `[VOYAGER: Inicia la tarea de práctica "${task.title}". Objetivo: ${task.objective}]`;
                                      handleLaunchTaskPractice({
                                        id: task.id,
                                        title: task.title,
                                        objective: task.objective,
                                        origin: 'teacher',
                                        isLessonTask: true,
                                        fallbackPrompt: prompt,
                                      });
                                    }}
                                    title={selectedLang === 'EN' ? 'Practice' : 'Practicar'}
                                    aria-label={selectedLang === 'EN' ? `Practice: ${task.title}` : `Practicar: ${task.title}`}
                                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                  >
                                    <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current stroke-[2]" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                      </div>
                    )}

                    {/* Completed Sessions & Activities */}
                    {(dayData?.sessions?.length || (mockupTasks?.completed && mockupTasks.completed.length > 0)) ? (
                      <div>
                        <div className={`${completedStartIdx % 2 === 0 ? 'bg-white' : 'bg-neutral-100'} px-3.5 sm:px-4 pt-3 pb-1`}>
                          <span className="text-xs font-semibold text-[#1A1816] block uppercase tracking-wide">
                            {selectedLang === 'EN' ? 'Completed Activities:' : 'Actividades Completadas:'}
                          </span>
                        </div>
                          {dayData?.sessions?.map((s, idx) => (
                            <div
                              key={s.id}
                              onClick={onLoadChat ? () => onLoadChat(s.rawChat) : undefined}
                              title={onLoadChat ? (selectedLang === 'EN' ? 'Open transcript' : 'Abrir transcripción') : undefined}
                              className={`px-3.5 sm:px-4 ${idx === 0 ? 'pt-1.5 pb-3 sm:pb-3.5' : 'py-3 sm:py-3.5'} flex items-center justify-between text-xs gap-3 transition-colors group/task ${
                                (completedStartIdx + idx) % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                              } ${onLoadChat ? 'cursor-pointer' : ''}`}
                            >
                              <div className="flex items-start gap-2.5 min-w-0">
                                <span
                                  data-testid="completed-activity-check"
                                  className="mt-0.5 w-[18px] h-[18px] rounded-full bg-[#22C55E] inline-flex items-center justify-center shrink-0"
                                  title={selectedLang === 'EN' ? 'Completed' : 'Completada'}
                                >
                                  <Check className="w-3 h-3 text-white stroke-[3.2]" />
                                </span>
                                <div className="min-w-0">
                                  <span className="font-semibold text-[#2A241C] block text-[10pt] sm:text-[11.5pt] leading-snug tracking-tight transition-colors duration-150 group-hover/task:text-blue-600">{s.title}</span>
                                  <span className="text-xs text-[#7A736B]">{s.startTime} - {s.endTime} ({Math.round(s.durationSeconds / 60)} min)</span>
                                </div>
                              </div>
                            </div>
                          ))}

                          {!dayData?.sessions?.length && mockupTasks?.completed?.map((comp, idx) => {
                            const letterGrade = extractLetterGrade(comp.score);
                            const canReview = Boolean(onStartLesson || onAskVoyager);
                            return (
                              <div
                                key={comp.id}
                                onClick={canReview ? () => {
                                  const prompt = selectedLang === 'EN'
                                    ? `[VOYAGER: Review completed evaluation "${comp.title}" (${comp.score}). Give brief feedback and offer a quick follow-up drill.]`
                                    : `[VOYAGER: Revisa la evaluación completada "${comp.title}" (${comp.score}). Da retroalimentación breve y ofrece una práctica de refuerzo.]`;
                                  handleLaunchTaskPractice({
                                    id: comp.id,
                                    title: comp.title,
                                    origin: 'voyager',
                                    isLessonTask: true,
                                    fallbackPrompt: prompt,
                                  });
                                } : undefined}
                                className={`px-3.5 sm:px-4 ${idx === 0 ? 'pt-1.5 pb-3 sm:pb-3.5' : 'py-3 sm:py-3.5'} flex items-center justify-between text-xs gap-2 transition-colors group/task ${
                                  (completedStartIdx + idx) % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                                } ${canReview ? 'cursor-pointer' : ''}`}
                              >
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  <span
                                    data-testid="completed-activity-check"
                                    className="mt-0.5 w-[18px] h-[18px] rounded-full bg-[#22C55E] inline-flex items-center justify-center shrink-0"
                                    title={selectedLang === 'EN' ? 'Completed' : 'Completada'}
                                  >
                                    <Check className="w-3 h-3 text-white stroke-[3.2]" />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span title="USA Voyager" className="inline-flex items-center shrink-0">
                                        {renderAssignmentCreatorIcon('voyager')}
                                      </span>
                                      <span className="font-semibold text-[#2A241C] block text-[10pt] sm:text-[11.5pt] leading-snug tracking-tight truncate transition-colors duration-150 group-hover/task:text-blue-600">{comp.title}</span>
                                    </div>
                                    <div className="inline-flex items-center gap-1.5 text-xs text-[#7A736B] mt-1">
                                      <span
                                        className="w-[18px] h-[18px] rounded-full bg-[#22C55E] text-white text-[9px] font-bold inline-flex items-center justify-center shrink-0 leading-none"
                                        title={comp.score}
                                        aria-label={comp.score}
                                      >
                                        {letterGrade}
                                      </span>
                                      <span>{comp.duration} • {selectedLang === 'EN' ? 'Evaluated by Voyager' : 'Evaluado por Voyager'}</span>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    ) : null}
                  </div>
                    );
                  })()}

                  {/* Day View Footer Navigation Arrows (< and >) */}
                  <div className="flex items-center gap-2 pt-3 justify-start">
                    <button
                      type="button"
                      onClick={handlePrevDay}
                      aria-label={selectedLang === 'EN' ? 'Previous Day' : 'Día Anterior'}
                      className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 text-black hover:text-white flex items-center justify-center shadow-xs active:scale-95 transition-colors duration-200 cursor-pointer border border-[#EAE2D7]/60 hover:border-blue-600 outline-none focus:outline-none"
                    >
                      <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNextDay}
                      aria-label={selectedLang === 'EN' ? 'Next Day' : 'Día Siguiente'}
                      className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 text-black hover:text-white flex items-center justify-center shadow-xs active:scale-95 transition-colors duration-200 cursor-pointer border border-[#EAE2D7]/60 hover:border-blue-600 outline-none focus:outline-none"
                    >
                      <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* VIEW 4: TASKS VIEW (Exclusively shown in the "Tareas" tab view) */}
        {viewMode === 'tasks' && (
          <div className="space-y-4">
            {/* Top Control Bar: Category Filters (LECCIONES icon style) & "+" Add Task Action */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-[#EAE2D7]/70">
              {/* Filter Tabs — matching LECCIONES circular icon + label style */}
              <div
                role="group"
                aria-label={selectedLang === 'EN' ? 'Filter tasks' : 'Filtrar tareas'}
                className="flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-1.5 text-xs sm:text-[13px]"
              >
                {([
                  {
                    id: 'all' as const,
                    label: selectedLang === 'EN' ? 'All' : 'Todas',
                    title: selectedLang === 'EN' ? 'Show all tasks' : 'Mostrar todas las tareas',
                    Icon: FourDotsGridIcon,
                  },
                  {
                    id: 'assigned' as const,
                    label: selectedLang === 'EN' ? 'Assigned' : 'Asignadas',
                    title: selectedLang === 'EN' ? 'Show teacher assigned tasks' : 'Mostrar tareas asignadas',
                    Icon: GraduationCap,
                  },
                  {
                    id: 'personal' as const,
                    label: selectedLang === 'EN' ? 'Personal' : 'Personales',
                    title: selectedLang === 'EN' ? 'Show personal tasks' : 'Mostrar tareas personales',
                    Icon: User,
                  },
                  {
                    id: 'completed' as const,
                    label: selectedLang === 'EN' ? 'Completed' : 'Completadas',
                    title: selectedLang === 'EN' ? 'Show completed tasks' : 'Mostrar tareas completadas',
                    Icon: CheckCircle2,
                  },
                ]).map(({ id, label, title, Icon }) => {
                  const isSelected = taskFilter === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setTaskFilter(id);
                        setTasksPage(1);
                        setCompletedTasksPage(1);
                      }}
                      aria-pressed={isSelected}
                      title={title}
                      className={`group/taskfilter inline-flex items-center gap-2 cursor-pointer transition-colors leading-none text-black ${
                        isSelected ? 'font-semibold' : 'font-normal'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center shrink-0 transition-colors duration-200 ${
                          isSelected
                            ? 'bg-blue-600 text-white'
                            : 'bg-white text-[#1F1A14] group-hover/taskfilter:bg-blue-600 group-hover/taskfilter:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 stroke-[2]" />
                      </span>
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Plus Icon Action Button & Full-Page Toggle */}
              <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingTask(prev => !prev);
                    setNewTaskDateKey(todayKey);
                  }}
                  title={
                    isAddingTask
                      ? (selectedLang === 'EN' ? 'Cancel new task' : 'Cancelar nueva tarea')
                      : (selectedLang === 'EN' ? 'Add task' : 'Agregar tarea')
                  }
                  aria-label={
                    isAddingTask
                      ? (selectedLang === 'EN' ? 'Cancel new task' : 'Cancelar nueva tarea')
                      : (selectedLang === 'EN' ? 'Add task' : 'Agregar tarea')
                  }
                  className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer shrink-0 outline-none focus:outline-none ${
                    isAddingTask
                      ? 'bg-blue-600 text-white'
                      : 'bg-white hover:bg-blue-600 text-black hover:text-white'
                  }`}
                >
                  {isAddingTask ? (
                    <X className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
                  ) : (
                    <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
                  )}
                </button>
                {renderFullPageToggleButton()}
              </div>
            </div>

            {/* Inline Student Task Creation Form */}
            {isAddingTask && (
              <div className="py-1 space-y-3 animate-fade-in">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#1A1816] block uppercase tracking-wide">
                    {selectedLang === 'EN' ? 'New Task or Reminder' : 'Nueva Tarea o Recordatorio'}
                  </span>
                </div>

                {/* Date & Interval Selector */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-[#1A1816] shrink-0">
                      {selectedLang === 'EN' ? 'Date:' : 'Fecha:'}
                    </label>
                    <input
                      type="date"
                      value={newTaskDateKey}
                      onChange={(e) => setNewTaskDateKey(e.target.value)}
                      required
                      className="h-8 px-2.5 py-1 leading-normal text-xs bg-white border border-[#E4D4BE] rounded-lg text-[#1A1816] focus:outline-hidden focus:ring-1 focus:ring-[#1A1816] font-semibold"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-[#1A1816] shrink-0">
                      {selectedLang === 'EN' ? 'Interval:' : 'Intervalo:'}
                    </label>
                    <select
                      value={newTaskInterval}
                      onChange={(e) => setNewTaskInterval(e.target.value as PersonalTaskInterval)}
                      className="h-8 px-2.5 py-1 leading-normal text-xs bg-white border border-[#E4D4BE] rounded-lg text-[#1A1816] focus:outline-hidden focus:ring-1 focus:ring-[#1A1816] font-semibold cursor-pointer"
                    >
                      <option value="once">{selectedLang === 'EN' ? 'Once' : 'Una vez'}</option>
                      <option value="daily">{selectedLang === 'EN' ? 'Daily' : 'Diario'}</option>
                      <option value="weekly">{selectedLang === 'EN' ? 'Weekly' : 'Semanal'}</option>
                      <option value="biweekly">{selectedLang === 'EN' ? 'Every 2 weeks' : 'Cada 2 semanas'}</option>
                      <option value="monthly">{selectedLang === 'EN' ? 'Monthly' : 'Mensual'}</option>
                    </select>
                  </div>
                </div>

                {/* Category selector (clean text tabs, no pills) */}
                <div className="flex items-center gap-4 flex-wrap">
                  {[
                    { id: 'task', labelEN: 'Personal Task', labelES: 'Tarea personal' },
                    { id: 'reminder', labelEN: 'Reminder', labelES: 'Recordatorio' },
                    { id: 'interest', labelEN: 'Interest', labelES: 'Interés' },
                    { id: 'goal', labelEN: 'Goal', labelES: 'Meta' },
                    { id: 'event', labelEN: 'Event', labelES: 'Evento' },
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setNewTaskCategory(cat.id as any)}
                      className={`pb-0.5 text-xs transition-colors cursor-pointer border-b-2 ${
                        newTaskCategory === cat.id
                          ? 'font-bold text-black border-black'
                          : 'font-normal text-[#1F1A14]/60 hover:text-black border-transparent'
                      }`}
                    >
                      {selectedLang === 'EN' ? cat.labelEN : cat.labelES}
                    </button>
                  ))}
                </div>

                <div className="rounded-none overflow-hidden border border-[#E4D4BE] divide-y divide-[#E4D4BE]">
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder={selectedLang === 'EN' ? 'Task title (required)...' : 'Título de la tarea (obligatorio)...'}
                    className="block w-full h-9 px-3 py-1.5 leading-normal text-xs bg-white border-0 rounded-none text-[#1A1816] placeholder-[#A3988C] focus:outline-hidden font-medium"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCreateStudentPersonalTask(newTaskDateKey);
                      }
                    }}
                  />
                  <input
                    type="text"
                    value={newTaskObjective}
                    onChange={(e) => setNewTaskObjective(e.target.value)}
                    placeholder={selectedLang === 'EN' ? 'Details or notes (optional)...' : 'Detalles o recordatorio (opcional)...'}
                    className="block w-full h-9 px-3 py-1.5 leading-normal text-xs bg-white border-0 rounded-none text-[#1A1816] placeholder-[#A3988C] focus:outline-hidden"
                  />
                </div>

                {isGoogleConnected && selectedGoogleCalendar && canWriteSelectedCalendar && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1A1816] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={newTaskSyncToGoogle}
                        onChange={(e) => setNewTaskSyncToGoogle(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[#2563EB] cursor-pointer"
                      />
                      <span>
                        {selectedLang === 'EN'
                          ? `Also add to Google Calendar (${selectedGoogleCalendar.summary})`
                          : `Agregar también a Google Calendar (${selectedGoogleCalendar.summary})`}
                      </span>
                    </label>
                    {newTaskSyncToGoogle && (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#5C554E] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={newTaskAllDay}
                            onChange={(e) => setNewTaskAllDay(e.target.checked)}
                            className="w-3.5 h-3.5 accent-[#2563EB] cursor-pointer"
                          />
                          <span>{selectedLang === 'EN' ? 'All day' : 'Todo el día'}</span>
                        </label>
                        {!newTaskAllDay && (
                          <>
                            <input
                              type="time"
                              value={newTaskStartTime}
                              onChange={(e) => setNewTaskStartTime(e.target.value)}
                              aria-label={selectedLang === 'EN' ? 'Start time' : 'Hora de inicio'}
                              className="h-7 px-2 text-xs bg-white border border-[#E4D4BE] rounded-lg text-[#1A1816]"
                            />
                            <span className="text-xs text-[#5C554E]">–</span>
                            <input
                              type="time"
                              value={newTaskEndTime}
                              onChange={(e) => setNewTaskEndTime(e.target.value)}
                              aria-label={selectedLang === 'EN' ? 'End time' : 'Hora de fin'}
                              className="h-7 px-2 text-xs bg-white border border-[#E4D4BE] rounded-lg text-[#1A1816]"
                            />
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingTask(false);
                      setNewTaskTitle('');
                      setNewTaskObjective('');
                      setNewTaskInterval('once');
                      setNewTaskSyncToGoogle(false);
                    }}
                    className="px-3 py-1.5 text-xs text-[#5C554E] hover:text-[#1A1816] rounded-full transition-colors cursor-pointer"
                  >
                    {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                  </button>
                  <button
                    type="button"
                    disabled={!newTaskTitle.trim() || !newTaskDateKey || isSavingTask}
                    onClick={() => handleCreateStudentPersonalTask(newTaskDateKey)}
                    className="px-4 py-1.5 bg-[#1A1816] text-white text-xs font-semibold rounded-full hover:bg-[#332E29] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  >
                    <span>{isSavingTask ? (selectedLang === 'EN' ? 'Saving...' : 'Guardando...') : (selectedLang === 'EN' ? 'Save Task' : 'Guardar Tarea')}</span>
                  </button>
                </div>
              </div>
            )}

            {/* List of Tasks */}
            <div className="space-y-4">
              {/* SECTION A: Teacher Assignments */}
              {(taskFilter === 'all' || taskFilter === 'assigned') && (() => {
                const activeAssignments = assignments.filter(
                  a => a.status !== 'COMPLETED' && a.status !== 'GRADED' && (a.progressPercentage || 0) < 100
                );
                const hasAssignedTeacherForTasks = Boolean(
                  user?.bookedLesson?.teacherName ||
                    user?.assignedTeacherId ||
                    (Array.isArray(user?.assignedTeacherIds) && user.assignedTeacherIds.length > 0) ||
                    assignments.some((a) => a.origin === 'teacher')
                );
                const curatedBaselineTasks = hasAssignedTeacherForTasks
                  ? [
                      {
                        id: 'task-civics-128',
                        title: selectedLang === 'EN' ? 'Civics 128: Branches of Government & Constitution' : 'Cívica 128: Ramas del Gobierno y Constitución',
                        teacher: user?.bookedLesson?.teacherName || 'Alejandra François',
                        due: '13/11/2026',
                        objective: selectedLang === 'EN' ? 'Master the 3 branches of government and constitutional checks & balances.' : 'Entender las tres ramas del gobierno y el sistema de Pesos y Contrapesos.',
                      },
                      {
                        id: 'task-medical-vocab',
                        title: selectedLang === 'EN' ? 'Medical Vocabulary: Symptoms & Pharmacy Visit' : 'Vocabulario Médico: Síntomas y Farmacia',
                        teacher: user?.bookedLesson?.teacherName || 'Alejandra François',
                        due: '13/11/2026',
                        objective: selectedLang === 'EN' ? 'Practice symptoms description, pharmacy conversations, and prescription comprehension.' : 'Vocabulario esencial para describir síntomas, consultas médicas y farmacia.',
                      },
                      {
                        id: 'task-supermarket',
                        title: selectedLang === 'EN' ? 'Supermarket Dialogues & Customer Service' : 'Simulación de Compra en Supermercado y Atención al Cliente',
                        teacher: user?.bookedLesson?.teacherName || 'Alejandra François',
                        due: '14/11/2026',
                        objective: selectedLang === 'EN' ? 'Ask for item locations, check prices, and resolve billing questions with Voyager.' : 'Preguntar por productos, precios y resolver consultas en caja con Voyager.',
                      },
                      {
                        id: 'task-n400',
                        title: selectedLang === 'EN' ? 'Citizenship Interview Simulation: Form N-400' : 'Simulación de Entrevista de Ciudadanía: Formulario N-400',
                        teacher: user?.bookedLesson?.teacherName || 'Alejandra François',
                        due: '25/11/2026',
                        objective: selectedLang === 'EN' ? 'Respond naturally and confidently to personal background, residence, and moral character questions.' : 'Responder con naturalidad y seguridad preguntas sobre antecedentes, residencia y carácter moral.',
                      },
                    ]
                  : [];
                const allPlanTasks = [
                  ...activeAssignments.map((assign) => ({
                    id: assign.id,
                    title: assign.title,
                    origin: assign.origin as UnifiedAssignment['origin'],
                    creatorLabel: getAssignmentCreatorLabel(assign),
                    dueDate: assign.dueDate || (selectedLang === 'EN' ? 'Class' : 'Clase'),
                    objective: assign.objective,
                    rawAssignment: assign,
                    isLessonTask: true,
                  })),
                  ...curatedBaselineTasks.map((task) => ({
                    id: task.id,
                    title: task.title,
                    origin: 'teacher' as UnifiedAssignment['origin'],
                    creatorLabel: task.teacher,
                    dueDate: task.due,
                    objective: task.objective,
                    rawAssignment: undefined as UnifiedAssignment | undefined,
                    isLessonTask: true,
                  })),
                ];
                const TASKS_PER_PAGE = 6;
                const totalTaskPages = Math.max(1, Math.ceil(allPlanTasks.length / TASKS_PER_PAGE));
                const currentTasksPage = Math.min(tasksPage, totalTaskPages);
                const paginatedPlanTasks = allPlanTasks.slice(
                  (currentTasksPage - 1) * TASKS_PER_PAGE,
                  currentTasksPage * TASKS_PER_PAGE
                );
                return (
                <div className="space-y-2">
                  <div className="rounded-none overflow-hidden">
                    {paginatedPlanTasks.map((item, idx) => (
                      <div
                        key={item.id}
                        onClick={(onStartLesson || onAskVoyager) ? () => {
                          const prompt = selectedLang === 'EN'
                            ? `[VOYAGER: Begin assignment "${item.title}". Objective: ${item.objective}]`
                            : `[VOYAGER: Inicia la tarea "${item.title}". Objetivo: ${item.objective}]`;
                          handleLaunchTaskPractice({
                            id: item.id,
                            title: item.title,
                            objective: item.objective,
                            origin: item.origin,
                            rawAssignment: item.rawAssignment,
                            isLessonTask: item.isLessonTask,
                            fallbackPrompt: prompt,
                          });
                        } : undefined}
                        className={`px-3.5 sm:px-4 py-3 sm:py-3.5 flex items-center justify-between text-[10pt] gap-3 transition-colors group/task ${
                          idx % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                        } ${onStartLesson || onAskVoyager ? 'cursor-pointer' : ''}`}
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              title={item.creatorLabel}
                              data-testid={`task-title-icon-${item.id}`}
                              className="inline-flex items-center justify-center shrink-0"
                            >
                              {renderAssignmentCreatorIcon(item.origin)}
                            </span>
                            <span className="font-semibold text-[#2A241C] text-[10pt] sm:text-[11.5pt] leading-snug tracking-tight block truncate transition-colors duration-150 group-hover/task:text-blue-600">{item.title}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[9.25pt] leading-tight text-black">
                            <span className="inline-flex items-center justify-center shrink-0">
                              <WarningExclamationIcon className="w-3.5 h-3.5 shrink-0" />
                            </span>
                            <span className="font-normal text-black">
                              {selectedLang === 'EN' ? `Due: ${item.dueDate}` : `Entrega: ${item.dueDate}`}
                            </span>
                          </div>
                          <span className="text-[10pt] text-[#5C554E] block truncate">{item.objective}</span>
                        </div>

                        <div
                          className="flex items-center gap-2 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isGoogleConnected && selectedGoogleCalendar && canWriteSelectedCalendar && (
                            <button
                              type="button"
                              onClick={() =>
                                openPushToGoogleModal({
                                  summary: item.title,
                                  dateKey: parseDateToKey(item.dueDate) || todayKey,
                                  description: [
                                    `${selectedLang === 'EN' ? 'Assigned by' : 'Asignado por'}: ${item.creatorLabel}`,
                                    item.objective,
                                  ]
                                    .filter(Boolean)
                                    .join('\n'),
                                })
                              }
                              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                              title={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                              aria-label={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                            >
                              <CalendarCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current stroke-[2]" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleViewTaskInCalendar(item.dueDate, todayKey)}
                            className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                            title={selectedLang === 'EN' ? 'View in calendar' : 'Ver en el calendario'}
                            aria-label={selectedLang === 'EN' ? 'View in calendar' : 'Ver en el calendario'}
                          >
                            <CalendarPlusInsideIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current" />
                          </button>

                          {(onStartLesson || onAskVoyager) && (
                            <button
                              type="button"
                              onClick={() => {
                                const prompt = selectedLang === 'EN'
                                  ? `[VOYAGER: Begin assignment "${item.title}". Objective: ${item.objective}]`
                                  : `[VOYAGER: Inicia la tarea "${item.title}". Objetivo: ${item.objective}]`;
                                handleLaunchTaskPractice({
                                  id: item.id,
                                  title: item.title,
                                  objective: item.objective,
                                  origin: item.origin,
                                  rawAssignment: item.rawAssignment,
                                  isLessonTask: item.isLessonTask,
                                  fallbackPrompt: prompt,
                                });
                              }}
                              title={selectedLang === 'EN' ? 'Practice' : 'Practicar'}
                              aria-label={selectedLang === 'EN' ? `Practice: ${item.title}` : `Practicar: ${item.title}`}
                              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                            >
                              <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-current stroke-[2]" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {renderTasksPagination(currentTasksPage, totalTaskPages, setTasksPage)}
                </div>
                );
              })()}

              {/* SECTION B: Student Personal Tasks (hidden on 'completed' tab when empty) */}
              {(taskFilter === 'all' || taskFilter === 'personal' || (taskFilter === 'completed' && personalTasks.some(t => t.completed))) && (() => {
                const filteredPersonalTasks = personalTasks.filter(t =>
                  taskFilter === 'completed' ? t.completed : (taskFilter === 'personal' ? true : !t.completed)
                );
                const PERSONAL_PER_PAGE = 6;
                const totalPersonalPages = Math.max(1, Math.ceil(filteredPersonalTasks.length / PERSONAL_PER_PAGE));
                const currentPersonalPage = Math.min(personalTasksPage, totalPersonalPages);
                const paginatedPersonalTasks = filteredPersonalTasks.slice(
                  (currentPersonalPage - 1) * PERSONAL_PER_PAGE,
                  currentPersonalPage * PERSONAL_PER_PAGE
                );
                return (
                <div className="space-y-2">
                  {taskFilter === 'all' && (
                    <div className="flex items-center justify-between">
                      <span className="text-[10pt] font-bold text-[#1A1816] uppercase tracking-wide">
                        {selectedLang === 'EN' ? 'My Personal Tasks & Goals' : 'Mis Tareas Personales y Metas'}
                      </span>
                      <span className="text-[9.25pt] text-[#7A736B]">
                        {personalTasks.length} {selectedLang === 'EN' ? 'registered' : 'registradas'}
                      </span>
                    </div>
                  )}

                  {filteredPersonalTasks.length === 0 ? (
                    <div className="p-4 rounded-[14px] bg-white/70 border border-[#E4D4BE]/60 text-center text-[10pt] text-[#7A736B]">
                      {taskFilter === 'completed'
                        ? (selectedLang === 'EN' ? 'No completed personal tasks yet.' : 'Aún no tienes tareas personales completadas.')
                        : (selectedLang === 'EN' ? 'No personal tasks added. Click "+" to create one.' : 'No tienes tareas personales. Haz clic en "+" para crear una.')}
                    </div>
                  ) : (
                    <>
                    <div className="rounded-none overflow-hidden">
                      {paginatedPersonalTasks.map((t, idx) => {
                          const isGroupEvent =
                            t.category === 'event' || t.commercialKind === 'group_teacher';
                          const categoryTooltip = isGroupEvent
                            ? (selectedLang === 'EN' ? 'Group Event' : 'Evento grupal')
                            : (selectedLang === 'EN' ? 'Personal Task' : 'Tarea personal');
                          return (
                          <div
                            key={t.id}
                            className={`px-3.5 sm:px-4 py-3 sm:py-3.5 flex items-center justify-between text-[10pt] gap-3 transition-colors group/task ${
                              idx % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => handleTogglePersonalTask(t.id)}
                                className="mt-0.5 inline-flex items-center justify-center text-neutral-500 hover:text-black cursor-pointer shrink-0"
                                title={t.completed ? (selectedLang === 'EN' ? 'Mark incomplete' : 'Marcar pendiente') : (selectedLang === 'EN' ? 'Mark complete' : 'Marcar completada')}
                              >
                                {t.completed ? (
                                  <span
                                    data-testid="task-completed-check"
                                    className="w-[18px] h-[18px] rounded-full bg-[#22C55E] border-0 inline-flex items-center justify-center shrink-0"
                                  >
                                    <Check className="w-3 h-3 text-white stroke-[3.2]" />
                                  </span>
                                ) : (
                                  <div className="w-[18px] h-[18px] rounded-full border-2 border-[#1A1816]/40 hover:border-[#1A1816]" />
                                )}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    title={categoryTooltip}
                                    aria-label={categoryTooltip}
                                    className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#F3F4F6] text-[#1A1816] shrink-0"
                                  >
                                    {isGroupEvent ? (
                                      <Users className="w-3.5 h-3.5 stroke-[2.2]" />
                                    ) : (
                                      <User className="w-3.5 h-3.5 stroke-[2.2]" />
                                    )}
                                  </span>
                                  <span className={`font-semibold text-[10pt] sm:text-[11.5pt] leading-snug tracking-tight text-[#2A241C] truncate transition-colors duration-150 group-hover/task:text-blue-600 ${t.completed ? 'line-through text-[#7A736B]' : ''}`}>
                                    {t.title}
                                  </span>
                                  {t.commercialStatus === 'pending_confirmation' && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.04em] text-[#2563EB] shrink-0">
                                      <WarningExclamationIcon className="w-4 h-4 shrink-0" />
                                      {selectedLang === 'EN' ? 'To confirm' : 'Por confirmar'}
                                    </span>
                                  )}
                                  {t.commercialStatus === 'conflict_attention' && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.04em] text-[#DC2626] shrink-0">
                                      <WarningExclamationIcon className="w-4 h-4 shrink-0" fill="#DC2626" />
                                      {selectedLang === 'EN' ? 'Conflict' : 'Conflicto'}
                                    </span>
                                  )}
                                  <span className="text-[8.5pt] text-[#7A736B] font-mono">
                                    {t.dateKey}
                                    {getPersonalTaskIntervalLabel(t.interval) ? ` · ${getPersonalTaskIntervalLabel(t.interval)}` : ''}
                                  </span>
                                </div>
                                {t.objective && (
                                  <span className="text-[10pt] text-[#5C554E] block mt-0.5 truncate">{t.objective}</span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {isGoogleConnected && selectedGoogleCalendar && canWriteSelectedCalendar && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPushToGoogleModal({
                                      summary: getCleanPersonalTaskTitle(t.title, t.objective),
                                      dateKey: t.dateKey || todayKey,
                                      description: t.objective,
                                    })
                                  }
                                  className="w-7 h-7 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                  title={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                                  aria-label={selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar'}
                                >
                                  <CalendarCheck className="w-3.5 h-3.5 text-current stroke-[2]" />
                                </button>
                              )}
                              {(onStartLesson || onAskVoyager) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const prompt = selectedLang === 'EN'
                                      ? `[VOYAGER: Student selected their task "${t.title}". Guide them in practice.]`
                                      : `[VOYAGER: El estudiante seleccionó su tarea "${t.title}". Guíale en la práctica.]`;
                                    handleLaunchTaskPractice({
                                      id: t.id,
                                      title: t.title,
                                      objective: t.objective,
                                      origin: 'student',
                                      isLessonTask: false,
                                      fallbackPrompt: prompt,
                                    });
                                  }}
                                  title={selectedLang === 'EN' ? 'Practice' : 'Practicar'}
                                  aria-label={selectedLang === 'EN' ? `Practice: ${t.title}` : `Practicar: ${t.title}`}
                                  className="w-7 h-7 rounded-full bg-white hover:bg-blue-600 border-[1pt] border-black hover:border-blue-600 text-[#1A1816] hover:text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0 outline-none focus:outline-none"
                                >
                                  <ArrowRight className="w-3.5 h-3.5 text-current stroke-[2.8]" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeletePersonalTask(t.id)}
                                className="w-7 h-7 inline-flex items-center justify-center text-[#8C827A] hover:text-[#EF4444] transition-colors cursor-pointer shrink-0"
                                title={selectedLang === 'EN' ? 'Delete task' : 'Eliminar tarea'}
                                aria-label={selectedLang === 'EN' ? 'Delete task' : 'Eliminar tarea'}
                              >
                                <Trash2 className="w-4 h-4 stroke-[2]" />
                              </button>
                            </div>
                          </div>
                        );
                        })}
                    </div>
                    {renderTasksPagination(currentPersonalPage, totalPersonalPages, setPersonalTasksPage)}
                    </>
                  )}
                </div>
                );
              })()}

              {/* SECTION C: Completed Tasks & Activities */}
              {(taskFilter === 'all' || taskFilter === 'completed') && (() => {
                const completedAssignments = assignments.filter(
                  a => a.status === 'COMPLETED' || a.status === 'GRADED' || (a.progressPercentage || 0) >= 100
                );
                const curatedCompletedItems = [
                  {
                    id: 'comp-subway',
                    title: selectedLang === 'EN' ? 'NYC Subway Navigation & Urban Directions' : 'Navegación del Metro de NYC y Direcciones Urbanas',
                    creatorLabel: 'USA Voyager',
                    showCreatorPill: false,
                    grade: 'A',
                    scoreTitle: selectedLang === 'EN' ? 'Completed — Grade A' : 'Completada — Calificación A',
                    dateRaw: '21/11/2026',
                    metaText: `18 min • ${selectedLang === 'EN' ? 'Evaluated by Voyager' : 'Evaluado por Voyager'}`,
                    origin: 'voyager' as UnifiedAssignment['origin'],
                    rawAssignment: undefined as UnifiedAssignment | undefined,
                  },
                  {
                    id: 'comp-civics-1-20',
                    title: selectedLang === 'EN' ? 'Civics Questions 1-20: Principles of Democracy' : 'Preguntas Cívicas 1-20: Principios de la Democracia',
                    creatorLabel: 'USA Voyager',
                    showCreatorPill: false,
                    grade: 'A',
                    scoreTitle: selectedLang === 'EN' ? 'Completed — Score: 100% (Grade A)' : 'Completada — Puntuación: 100% (Calificación A)',
                    dateRaw: '25/11/2026',
                    metaText: `20 min • ${selectedLang === 'EN' ? 'Evaluated by Voyager' : 'Evaluado por Voyager'}`,
                    origin: 'voyager' as UnifiedAssignment['origin'],
                    rawAssignment: undefined as UnifiedAssignment | undefined,
                  },
                  {
                    id: 'comp-consulate',
                    title: selectedLang === 'EN' ? 'Consulate Oral Practice: Required Documentation' : 'Práctica Oral para el Consulado: Trámites y Documentación',
                    creatorLabel: 'USA Voyager',
                    showCreatorPill: false,
                    grade: 'A-',
                    scoreTitle: selectedLang === 'EN' ? 'Completed — Grade A-' : 'Completada — Calificación A-',
                    dateRaw: '25/11/2026',
                    metaText: `15 min • ${selectedLang === 'EN' ? 'Evaluated by Voyager' : 'Evaluado por Voyager'}`,
                    origin: 'voyager' as UnifiedAssignment['origin'],
                    rawAssignment: undefined as UnifiedAssignment | undefined,
                  },
                ];
                const allCompletedTasks = [
                  ...completedAssignments.map((assign) => {
                    const creatorLabel = getAssignmentCreatorLabel(assign);
                    const resolvedGrade = getCompletedGradeLabel(assign);
                    return {
                      id: `comp-assign-${assign.id}`,
                      title: assign.title,
                      creatorLabel,
                      showCreatorPill: true,
                      grade: resolvedGrade,
                      scoreTitle: resolvedGrade !== '✓'
                        ? (selectedLang === 'EN' ? `Completed — Grade ${resolvedGrade}` : `Completada — Calificación ${resolvedGrade}`)
                        : (selectedLang === 'EN' ? 'Completed' : 'Completada'),
                      dateRaw: assign.dueDate || assign.assignedDate || '',
                      metaText: `${assign.estimatedMinutes} min`,
                      origin: assign.origin as UnifiedAssignment['origin'],
                      rawAssignment: assign,
                    };
                  }),
                  ...curatedCompletedItems,
                ];
                const COMPLETED_PER_PAGE = 6;
                const totalCompletedPages = Math.max(1, Math.ceil(allCompletedTasks.length / COMPLETED_PER_PAGE));
                const currentCompletedPage = Math.min(completedTasksPage, totalCompletedPages);
                const paginatedCompletedTasks = allCompletedTasks.slice(
                  (currentCompletedPage - 1) * COMPLETED_PER_PAGE,
                  currentCompletedPage * COMPLETED_PER_PAGE
                );
                return (
                <div className="space-y-2">
                  {taskFilter === 'all' && (
                    <span className="text-[10pt] font-bold text-[#1A1816] uppercase tracking-wide block">
                      {selectedLang === 'EN' ? 'Completed Tasks & Evaluations' : 'Tareas y Prácticas Completadas'}
                    </span>
                  )}

                  <div className="rounded-none overflow-hidden">
                    {paginatedCompletedTasks.map((comp, idx) => {
                      const canReview = Boolean(onStartLesson || onAskVoyager);
                      const handleReviewCompleted = () => {
                        if (!canReview) return;
                        const prompt = selectedLang === 'EN'
                          ? `[VOYAGER: Review completed evaluation "${comp.title}" (${comp.scoreTitle}). Summarize strengths and offer a quick practice review.]`
                          : `[VOYAGER: Revisa la evaluación completada "${comp.title}" (${comp.scoreTitle}). Resume las fortalezas y ofrece un repaso práctico breve.]`;
                        handleLaunchTaskPractice({
                          id: comp.id,
                          title: comp.title,
                          origin: comp.origin,
                          rawAssignment: comp.rawAssignment,
                          isLessonTask: true,
                          fallbackPrompt: prompt,
                        });
                      };

                      return (
                        <div
                          key={comp.id}
                          onClick={canReview ? handleReviewCompleted : undefined}
                          className={`px-3.5 sm:px-4 py-3 sm:py-3.5 transition-colors text-left w-full group/task ${
                            idx % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                          } ${canReview ? 'cursor-pointer' : ''}`}
                        >
                          {/* Top Row: Green Done Check + Creator Icon + Title on left + Short Date on right */}
                          <div className="flex items-start justify-between gap-2 w-full">
                            <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                              <span
                                data-testid={`completed-task-check-${comp.id}`}
                                className="w-[18px] h-[18px] rounded-full bg-[#22C55E] text-white inline-flex items-center justify-center shrink-0"
                                title={comp.scoreTitle}
                                aria-label={comp.scoreTitle}
                              >
                                <Check className="w-3 h-3 text-white stroke-[3.2]" />
                              </span>
                              <span title={comp.creatorLabel} className="inline-flex items-center justify-center shrink-0">
                                {renderAssignmentCreatorIcon(comp.origin)}
                              </span>
                              <span className="text-[10pt] sm:text-[11.5pt] leading-snug tracking-tight flex-1 min-w-0 font-semibold text-[#2A241C] truncate transition-colors duration-150 group-hover/task:text-blue-600">
                                {comp.title}
                              </span>
                              {comp.showCreatorPill && (
                                <span className="text-[8.5pt] text-[#5C554E] px-2 py-0.5 rounded-full bg-[#F8ECC0]/40 border border-[#E0D19E]/60 shrink-0">
                                  {comp.creatorLabel}
                                </span>
                              )}
                            </div>
                            {comp.dateRaw && (
                              <span className="text-[9.25pt] sm:text-[10pt] font-normal font-sans text-black tabular-nums shrink-0 ml-2">
                                {formatShortDateLabel(comp.dateRaw)}
                              </span>
                            )}
                          </div>

                          {/* Second Row: Grade + Metadata on left, Rollover Actions on right */}
                          <div className="mt-1.5 flex items-center justify-between gap-2 w-full">
                            <div className="inline-flex items-center gap-1.5 text-[9.25pt] sm:text-[10pt] text-[#5C554E] min-w-0">
                              <span
                                className="w-[18px] h-[18px] rounded-full bg-[#22C55E] text-white text-[9px] font-bold inline-flex items-center justify-center shrink-0 leading-none"
                                title={comp.scoreTitle}
                                aria-label={comp.scoreTitle}
                              >
                                {comp.grade}
                              </span>
                              <span className="truncate">{comp.metaText}</span>
                            </div>

                            <div
                              className="flex items-center gap-1.5 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {comp.dateRaw && (
                                <button
                                  type="button"
                                  onClick={() => handleViewTaskInCalendar(comp.dateRaw, todayKey)}
                                  title={selectedLang === 'EN' ? 'View in calendar' : 'Ver en el calendario'}
                                  aria-label={selectedLang === 'EN' ? 'View in calendar' : 'Ver en el calendario'}
                                  className="inline-flex items-center justify-center transition-colors p-0.5 rounded cursor-pointer hover:bg-black/10 text-[#1F1A14] hover:text-blue-600 outline-none focus:outline-none"
                                >
                                  <CalendarPlusInsideIcon className="w-3.5 h-3.5 transition-transform hover:scale-110 active:scale-90 text-current" />
                                </button>
                              )}
                              {canReview && (
                                <button
                                  type="button"
                                  onClick={handleReviewCompleted}
                                  title={selectedLang === 'EN' ? 'Review & practice with Voyager' : 'Repasar y practicar con Voyager'}
                                  aria-label={selectedLang === 'EN' ? `Review: ${comp.title}` : `Repasar: ${comp.title}`}
                                  className="inline-flex items-center justify-center transition-colors p-0.5 rounded cursor-pointer hover:bg-black/10 text-[#1F1A14] hover:text-blue-600 outline-none focus:outline-none"
                                >
                                  <Play className="w-3.5 h-3.5 transition-transform hover:scale-125 active:scale-90 text-current stroke-[2.2]" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {renderTasksPagination(currentCompletedPage, totalCompletedPages, setCompletedTasksPage)}
                </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const googleCalendarModals =
    typeof document !== 'undefined'
      ? createPortal(
          <>
            {googleEventModal && (
              <div
                className="fixed inset-0 z-[10000] bg-black/50 flex items-center justify-center p-4 font-sans"
                role="dialog"
                aria-modal="true"
                aria-label={
                  googleEventModal.mode === 'edit'
                    ? (selectedLang === 'EN' ? 'Edit Google Calendar Event' : 'Editar evento de Google Calendar')
                    : (selectedLang === 'EN' ? 'New Google Calendar Event' : 'Nuevo evento en Google Calendar')
                }
              >
                <div className="bg-white rounded-2xl border border-neutral-200 shadow-xl max-w-md w-full p-5 space-y-4 text-[#1A1816]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wide">
                        {googleEventModal.mode === 'edit'
                          ? (selectedLang === 'EN' ? 'Edit Google Calendar Event' : 'Editar evento de Google Calendar')
                          : (selectedLang === 'EN' ? 'Add to Google Calendar' : 'Agregar a Google Calendar')}
                      </h3>
                      {selectedGoogleCalendar && (
                        <p className="text-[11px] font-medium text-[#2563EB] mt-0.5">
                          {selectedGoogleCalendar.summary}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setGoogleEventModal(null)}
                      className="text-neutral-500 hover:text-black cursor-pointer"
                      aria-label={selectedLang === 'EN' ? 'Close' : 'Cerrar'}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="block font-semibold mb-1">
                        {selectedLang === 'EN' ? 'Event Title' : 'Título del evento'}
                      </label>
                      <input
                        type="text"
                        value={googleEventModal.summary}
                        onChange={(e) =>
                          setGoogleEventModal((prev) => (prev ? { ...prev, summary: e.target.value } : prev))
                        }
                        placeholder={selectedLang === 'EN' ? 'Study session, lesson...' : 'Sesión de estudio, lección...'}
                        className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-[#1A1816] focus:outline-hidden focus:border-black"
                        autoFocus
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">
                          {selectedLang === 'EN' ? 'Date' : 'Fecha'}
                        </label>
                        <input
                          type="date"
                          value={googleEventModal.dateKey}
                          onChange={(e) =>
                            setGoogleEventModal((prev) => (prev ? { ...prev, dateKey: e.target.value } : prev))
                          }
                          className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-[#1A1816] focus:outline-hidden focus:border-black"
                        />
                      </div>
                      <div className="flex items-end pb-2">
                        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={googleEventModal.isAllDay}
                            onChange={(e) =>
                              setGoogleEventModal((prev) =>
                                prev ? { ...prev, isAllDay: e.target.checked } : prev
                              )
                            }
                            className="w-4 h-4 accent-[#2563EB] cursor-pointer"
                          />
                          <span className="font-medium">
                            {selectedLang === 'EN' ? 'All-day event' : 'Todo el día'}
                          </span>
                        </label>
                      </div>
                    </div>

                    {!googleEventModal.isAllDay && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block font-semibold mb-1">
                            {selectedLang === 'EN' ? 'Start Time' : 'Hora inicio'}
                          </label>
                          <input
                            type="time"
                            value={googleEventModal.startTime}
                            onChange={(e) =>
                              setGoogleEventModal((prev) =>
                                prev ? { ...prev, startTime: e.target.value } : prev
                              )
                            }
                            className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-[#1A1816]"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">
                            {selectedLang === 'EN' ? 'End Time' : 'Hora fin'}
                          </label>
                          <input
                            type="time"
                            value={googleEventModal.endTime}
                            onChange={(e) =>
                              setGoogleEventModal((prev) =>
                                prev ? { ...prev, endTime: e.target.value } : prev
                              )
                            }
                            className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-[#1A1816]"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block font-semibold mb-1">
                        {selectedLang === 'EN' ? 'Location (optional)' : 'Ubicación (opcional)'}
                      </label>
                      <input
                        type="text"
                        value={googleEventModal.location}
                        onChange={(e) =>
                          setGoogleEventModal((prev) => (prev ? { ...prev, location: e.target.value } : prev))
                        }
                        placeholder={selectedLang === 'EN' ? 'Online, classroom...' : 'En línea, aula...'}
                        className="w-full h-9 px-3 rounded-lg border border-neutral-300 bg-white text-[#1A1816]"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold mb-1">
                        {selectedLang === 'EN' ? 'Notes (optional)' : 'Notas (opcional)'}
                      </label>
                      <textarea
                        rows={2}
                        value={googleEventModal.description}
                        onChange={(e) =>
                          setGoogleEventModal((prev) =>
                            prev ? { ...prev, description: e.target.value } : prev
                          )
                        }
                        className="w-full p-2.5 rounded-lg border border-neutral-300 bg-white text-[#1A1816] resize-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setGoogleEventModal(null)}
                      className="px-4 py-2 text-xs font-medium text-neutral-600 hover:text-black rounded-full cursor-pointer"
                    >
                      {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                    </button>
                    <button
                      type="button"
                      disabled={
                        isSubmittingGoogleModal ||
                        !googleEventModal.summary.trim() ||
                        !googleEventModal.dateKey
                      }
                      onClick={handleSubmitGoogleEventModal}
                      className="px-4 py-2 rounded-full bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isSubmittingGoogleModal
                        ? (selectedLang === 'EN' ? 'Saving...' : 'Guardando...')
                        : googleEventModal.mode === 'edit'
                          ? (selectedLang === 'EN' ? 'Review Update' : 'Revisar cambios')
                          : (selectedLang === 'EN' ? 'Create Event' : 'Crear evento')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {pendingGoogleMutation && (
              <div
                className="fixed inset-0 z-[10001] bg-black/55 flex items-center justify-center p-4 font-sans"
                role="alertdialog"
                aria-modal="true"
                aria-label={
                  pendingGoogleMutation.type === 'delete'
                    ? (selectedLang === 'EN' ? 'Delete Google Calendar Event' : 'Eliminar evento de Google Calendar')
                    : (selectedLang === 'EN' ? 'Confirm Google Calendar Update' : 'Confirmar actualización en Google Calendar')
                }
              >
                <div className="bg-white rounded-2xl border border-neutral-200 shadow-xl max-w-md w-full p-5 space-y-4 text-[#1A1816]">
                  <div>
                    <h3 className="text-sm font-bold text-[#1A1816]">
                      {pendingGoogleMutation.type === 'delete'
                        ? (selectedLang === 'EN'
                            ? 'Delete event from Google Calendar?'
                            : '¿Eliminar evento de Google Calendar?')
                        : (selectedLang === 'EN'
                            ? 'Confirm Google Calendar update?'
                            : '¿Confirmar cambios en Google Calendar?')}
                    </h3>
                    {selectedGoogleCalendar && (
                      <p className="text-[11px] font-medium text-[#2563EB] mt-0.5">
                        {selectedGoogleCalendar.summary}
                      </p>
                    )}
                  </div>

                  {pendingGoogleMutation.type === 'delete' ? (
                    <div className="space-y-2 text-xs text-[#4B443C]">
                      <p>
                        {selectedLang === 'EN'
                          ? 'This will permanently delete the following event from your Google Calendar:'
                          : 'Esto eliminará permanentemente el siguiente evento de tu Google Calendar:'}
                      </p>
                      <div className="p-3 rounded-xl bg-neutral-100 space-y-1 text-[#1A1816]">
                        <p className="font-semibold">{pendingGoogleMutation.event.summary}</p>
                        <p className="text-[#5C554E]">
                          {pendingGoogleMutation.event.dateKey} ·{' '}
                          {pendingGoogleMutation.event.isAllDay
                            ? (selectedLang === 'EN' ? 'All day' : 'Todo el día')
                            : `${pendingGoogleMutation.event.startTimeLabel || ''} – ${pendingGoogleMutation.event.endTimeLabel || ''}`}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 text-xs text-[#4B443C]">
                      <p>
                        {selectedLang === 'EN'
                          ? 'You are about to update this event on your Google Calendar:'
                          : 'Estás a punto de actualizar este evento en tu Google Calendar:'}
                      </p>
                      <div className="p-3 rounded-xl bg-neutral-100 space-y-1 text-[#1A1816]">
                        <p className="font-semibold">{pendingGoogleMutation.payload.summary}</p>
                        <p className="text-[#5C554E]">
                          {pendingGoogleMutation.payload.dateKey} ·{' '}
                          {pendingGoogleMutation.payload.isAllDay
                            ? (selectedLang === 'EN' ? 'All day' : 'Todo el día')
                            : `${pendingGoogleMutation.payload.startTime} – ${pendingGoogleMutation.payload.endTime}`}
                        </p>
                        {pendingGoogleMutation.payload.location && (
                          <p className="text-[#5C554E]">{pendingGoogleMutation.payload.location}</p>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isExecutingGoogleMutation}
                      onClick={() => setPendingGoogleMutation(null)}
                      className="px-4 py-2 text-xs font-medium text-neutral-700 hover:text-black rounded-full cursor-pointer disabled:opacity-50"
                    >
                      {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                    </button>
                    <button
                      type="button"
                      disabled={isExecutingGoogleMutation}
                      onClick={handleConfirmPendingGoogleMutation}
                      className={`px-4 py-2 rounded-full text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                        pendingGoogleMutation.type === 'delete'
                          ? 'bg-[#DC2626] hover:bg-red-700'
                          : 'bg-[#2563EB] hover:bg-blue-700'
                      }`}
                    >
                      {isExecutingGoogleMutation
                        ? (selectedLang === 'EN' ? 'Processing...' : 'Procesando...')
                        : pendingGoogleMutation.type === 'delete'
                          ? (selectedLang === 'EN' ? 'Delete Event' : 'Eliminar evento')
                          : (selectedLang === 'EN' ? 'Confirm Update' : 'Confirmar actualización')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {googleExportModal && (
              <div
                className="fixed inset-0 z-[10002] bg-black/55 flex items-center justify-center p-4 font-sans"
                role="dialog"
                aria-modal="true"
                aria-label={
                  selectedLang === 'EN'
                    ? 'Export Tasks to Google Calendar'
                    : 'Exportar tareas a Google Calendar'
                }
              >
                <div className="bg-white rounded-2xl border border-neutral-200 shadow-xl max-w-2xl w-full p-5 space-y-4 text-[#1A1816] max-h-[88vh] flex flex-col">
                  <div className="flex items-start justify-between gap-2 shrink-0">
                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wide">
                        {selectedLang === 'EN'
                          ? 'Export Tasks & Assignments to Google Calendar'
                          : 'Exportar tareas y asignaciones a Google Calendar'}
                      </h3>
                      {selectedGoogleCalendar && (
                        <p className="text-[11px] font-medium text-[#2563EB] mt-0.5">
                          {selectedGoogleCalendar.summary}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isExecutingGoogleExport}
                      onClick={() => setGoogleExportModal(null)}
                      className="text-neutral-500 hover:text-black cursor-pointer disabled:opacity-50"
                      aria-label={selectedLang === 'EN' ? 'Close' : 'Cerrar'}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-[#4B443C] shrink-0 leading-relaxed">
                    {selectedLang === 'EN'
                      ? 'Select which personal tasks and eligible teacher assignments to add to your selected calendar. Existing Google Calendar events are never overwritten, and assignment ownership remains unchanged.'
                      : 'Selecciona qué tareas personales y asignaciones elegibles deseas agregar a tu calendario seleccionado. Nunca se sobrescriben eventos existentes ni cambia la titularidad de las asignaciones.'}
                  </p>

                  {googleExportModal.items.some((i) => i.originalDateKey < todayKey) && (
                    <div className="px-3 py-2.5 rounded-xl bg-neutral-100 border border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                      <span className="text-[#1A1816]">
                        {googleExportModal.rescheduledPastItems
                          ? (selectedLang === 'EN'
                              ? 'Past-due items scheduled starting today so they appear in this month.'
                              : 'Elementos con fecha pasada programados desde hoy para verse este mes.')
                          : (selectedLang === 'EN'
                              ? 'Some items have dates from earlier months and will only appear in those months unless rescheduled.'
                              : 'Algunos elementos tienen fechas de meses anteriores; reprográmalos si deseas verlos este mes.')}
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleReschedulePastExportDates}
                        className="text-xs font-semibold text-[#2563EB] hover:underline underline-offset-2 cursor-pointer shrink-0"
                      >
                        {googleExportModal.rescheduledPastItems
                          ? (selectedLang === 'EN' ? 'Restore original dates' : 'Restaurar fechas originales')
                          : (selectedLang === 'EN' ? 'Schedule past items starting today' : 'Programar desde hoy')}
                      </button>
                    </div>
                  )}

                  <div className="overflow-y-auto divide-y divide-neutral-200 border border-neutral-200 rounded-xl flex-1 min-h-0">
                    {googleExportModal.items.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#5C554E]">
                        {selectedLang === 'EN'
                          ? 'No pending personal tasks or eligible assignments found to export.'
                          : 'No hay tareas personales pendientes ni asignaciones elegibles para exportar.'}
                      </div>
                    ) : (
                      googleExportModal.items.map((item) => (
                        <div
                          key={item.uid}
                          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs bg-white"
                        >
                          <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              disabled={item.alreadyInCalendar || isExecutingGoogleExport}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setGoogleExportModal((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((x) =>
                                          x.uid === item.uid ? { ...x, selected: checked } : x
                                        ),
                                      }
                                    : prev
                                );
                              }}
                              className="mt-0.5 w-4 h-4 accent-[#2563EB] cursor-pointer shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-[#1A1816] truncate">{item.title}</div>
                              <div className="text-[11px] text-[#5C554E] flex flex-wrap items-center gap-2 mt-0.5">
                                <span>{item.ownerLabel}</span>
                                {item.alreadyInCalendar && (
                                  <span className="text-[#059669] font-medium">
                                    · {selectedLang === 'EN' ? 'Already in Google Calendar' : 'Ya está en Google Calendar'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </label>

                          <div className="flex items-center gap-1.5 shrink-0 pl-6 sm:pl-0">
                            <input
                              type="date"
                              value={item.targetDateKey}
                              disabled={isExecutingGoogleExport}
                              onChange={(e) => {
                                const nextDate = e.target.value;
                                setGoogleExportModal((prev) => {
                                  if (!prev) return prev;
                                  const dup = isEventDuplicateInSnapshot(
                                    item.title,
                                    nextDate,
                                    prev.existingEventsSnapshot
                                  );
                                  return {
                                    ...prev,
                                    items: prev.items.map((x) =>
                                      x.uid === item.uid
                                        ? {
                                            ...x,
                                            targetDateKey: nextDate,
                                            alreadyInCalendar: dup,
                                            selected: dup ? false : x.selected,
                                          }
                                        : x
                                    ),
                                  };
                                });
                              }}
                              aria-label={selectedLang === 'EN' ? 'Export date' : 'Fecha de exportación'}
                              className="h-8 px-2 text-xs bg-white border border-neutral-300 rounded-lg text-[#1A1816]"
                            />
                            <input
                              type="time"
                              value={item.startTime}
                              disabled={isExecutingGoogleExport}
                              onChange={(e) => {
                                const nextStart = e.target.value;
                                const [hh, mm] = nextStart.split(':').map((n) => parseInt(n, 10) || 0);
                                const endTotal = Math.min(23 * 60 + 59, hh * 60 + mm + 60);
                                const nextEnd = `${String(Math.floor(endTotal / 60)).padStart(2, '0')}:${String(endTotal % 60).padStart(2, '0')}`;
                                setGoogleExportModal((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((x) =>
                                          x.uid === item.uid
                                            ? { ...x, startTime: nextStart, endTime: nextEnd }
                                            : x
                                        ),
                                      }
                                    : prev
                                );
                              }}
                              aria-label={selectedLang === 'EN' ? 'Start time' : 'Hora de inicio'}
                              className="h-8 px-2 text-xs bg-white border border-neutral-300 rounded-lg text-[#1A1816]"
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {(() => {
                    const selectedCount = googleExportModal.items.filter(
                      (i) => i.selected && !i.alreadyInCalendar
                    ).length;
                    return (
                      <div className="flex items-center justify-between gap-2 pt-1 shrink-0">
                        <div className="flex items-center gap-3 text-xs">
                          <button
                            type="button"
                            disabled={isExecutingGoogleExport}
                            onClick={() =>
                              setGoogleExportModal((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      items: prev.items.map((i) => ({
                                        ...i,
                                        selected: !i.alreadyInCalendar,
                                      })),
                                    }
                                  : prev
                              )
                            }
                            className="text-[#2563EB] hover:underline cursor-pointer"
                          >
                            {selectedLang === 'EN' ? 'Select all' : 'Seleccionar todo'}
                          </button>
                          <button
                            type="button"
                            disabled={isExecutingGoogleExport}
                            onClick={() =>
                              setGoogleExportModal((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      items: prev.items.map((i) => ({ ...i, selected: false })),
                                    }
                                  : prev
                              )
                            }
                            className="text-neutral-600 hover:text-black cursor-pointer"
                          >
                            {selectedLang === 'EN' ? 'Clear' : 'Limpiar'}
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isExecutingGoogleExport}
                            onClick={() => setGoogleExportModal(null)}
                            className="px-4 py-2 text-xs font-medium text-neutral-700 hover:text-black rounded-full cursor-pointer disabled:opacity-50"
                          >
                            {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                          </button>
                          <button
                            type="button"
                            disabled={isExecutingGoogleExport || selectedCount === 0}
                            onClick={() => void handleConfirmExportToGoogleModal()}
                            className="px-4 py-2 rounded-full bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {isExecutingGoogleExport
                              ? (selectedLang === 'EN' ? 'Exporting...' : 'Exportando...')
                              : (selectedLang === 'EN'
                                  ? `Confirm Export (${selectedCount})`
                                  : `Confirmar exportación (${selectedCount})`)}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
          </>,
          document.body
        )
      : null;

  if (isFullPage && typeof document !== 'undefined') {
    return (
      <>
        {createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-white overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 md:px-12 md:py-10 font-sans"
            role="dialog"
            aria-modal="true"
            aria-label={selectedLang === 'EN' ? 'Calendar Full Page' : 'Calendario en Página Completa'}
          >
            <div className="max-w-6xl mx-auto w-full">
              <div className="mb-4 text-left">
                <h2 className="text-base sm:text-lg font-bold tracking-wider text-neutral-900 uppercase font-mono">
                  {selectedLang === 'EN' ? 'Calendar' : 'Calendario'}
                </h2>
                <p className="text-[11pt] font-normal text-neutral-700 mt-1 leading-relaxed">
                  {selectedLang === 'EN'
                    ? 'Review your assigned lessons, in-progress practices, completed sessions, and personal tasks by month, week, or day.'
                    : 'Consulta tus lecciones asignadas, prácticas en proceso, sesiones completadas y tareas personales por mes, semana o día.'}
                </p>
              </div>
              {calendarContent}
            </div>
          </div>,
          document.body
        )}
        {googleCalendarModals}
      </>
    );
  }

  return (
    <>
      {calendarContent}
      {googleCalendarModals}
    </>
  );
};
