import React, { useState, useEffect, useRef } from 'react';
import {
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  DollarSign,
  Plus,
  Check,
  Pencil,
  Volume2,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  MessageSquare,
} from 'lucide-react';
import {
  TeacherProfileConfig,
  PrivateLessonRequest,
  PRIVATE_REQUEST_STATUS_LABELS,
  ALEJANDRA_TEACHER_ID,
  DEFAULT_WEEKLY_AVAILABILITY,
  getTeacherProfiles,
  syncTeacherProfilesFromFirestore,
  saveTeacherProfile,
  syncTeacherGoogleCalendarBusyWindows,
  getPrivateLessonRequests,
  syncPrivateLessonRequestsFromFirestore,
  calculatePrivateLessonQuotation,
  teacherUpdateAndSendProposal,
  updatePrivateLessonStatus,
} from '../../services/privateLessonsService';
import {
  connectGoogleCalendarInteractive,
  createPrivateLessonCalendarEvent,
  isGoogleCalendarConnected,
  WeeklyAvailabilityWindow,
} from '../../services/googleCalendarService';
import {
  VOYAGER_VOICE_AVAILABILITY_EVENT,
  VoiceAvailabilityUpdatePayload,
  calculateWindowDurationMinutes,
  computeWeeklyScheduleMetrics,
  formatDurationShort,
  formatHoursSpanishPhrase,
  mergeVoiceAvailabilityWindows,
} from '../../domain/WeeklyTimeManagement';

export interface TeacherPrivateServicesTabProps {
  selectedLang: 'EN' | 'ES';
  mode: 'proposals' | 'tiempo';
  isAdminOrTeacher?: boolean;
  /** When true (e.g. inside MI PERFIL -> Tiempo), renders the student weekly availability card with edit toggle and keeps Teacher Profile/Rate & Add Teacher exclusively in the DOCENTE section */
  scheduleOnly?: boolean;
  /** Optional key to persist student availability separately from teacher availability */
  studentStorageKey?: string;
  /** Optional weekly study target hours (1-40) editable inline in the DISPONIBILIDAD header */
  weeklyStudyHours?: number;
  /** Optional practiced minutes completed toward the selected weekly study target */
  weeklyPracticedMinutes?: number;
  /** Callback invoked when the student changes their weekly study target hours */
  onChangeWeeklyStudyHours?: (hours: number) => void;
  /** Optional callback to trigger Voyager's voice explanation */
  onAskVoyager?: (prompt: string) => void;
  /** When true (brand-new member or temporary demo profile), default to an empty 0h schedule instead of prefilled Mon-Fri 09:00-20:30 when nothing is saved */
  isNewOrEmptyStudent?: boolean;
}

interface StudentAvailabilityWindow extends WeeklyAvailabilityWindow {
  repeats?: boolean;
}

const WEEKDAY_NAMES: Array<{ dayOfWeek: number; en: string; es: string }> = [
  { dayOfWeek: 1, en: 'Monday', es: 'Lunes' },
  { dayOfWeek: 2, en: 'Tuesday', es: 'Martes' },
  { dayOfWeek: 3, en: 'Wednesday', es: 'Miércoles' },
  { dayOfWeek: 4, en: 'Thursday', es: 'Jueves' },
  { dayOfWeek: 5, en: 'Friday', es: 'Viernes' },
  { dayOfWeek: 6, en: 'Saturday', es: 'Sábado' },
  { dayOfWeek: 0, en: 'Sunday', es: 'Domingo' },
];

const TIME_SLOT_OPTIONS: string[] = Array.from({ length: 48 }, (_, idx) => {
  const hours = String(Math.floor(idx / 2)).padStart(2, '0');
  const mins = idx % 2 === 0 ? '00' : '30';
  return `${hours}:${mins}`;
});

const MONTH_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_SHORT_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MONTH_FULL_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_FULL_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MINI_CAL_DAYS_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MINI_CAL_DAYS_ES = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

function getStudentWeekPeriod(weekOffset: number, isEn: boolean): { weekKey: string; label: string; monday: Date; sunday: Date } {
  const today = new Date();
  const dow = today.getDay();
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diffToMonday + weekOffset * 7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);

  const weekKey = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const months = isEn ? MONTH_SHORT_EN : MONTH_SHORT_ES;
  const startMonth = months[monday.getMonth()];
  const endMonth = months[sunday.getMonth()];
  const currentYear = today.getFullYear();
  const yearSuffix = sunday.getFullYear() !== currentYear ? ` ${sunday.getFullYear()}` : '';

  const label = isEn
    ? `${startMonth} ${monday.getDate()} – ${endMonth} ${sunday.getDate()}${yearSuffix}`
    : `${monday.getDate()} ${startMonth} – ${sunday.getDate()} ${endMonth}${yearSuffix}`;

  return { weekKey, label, monday, sunday };
}

export const TeacherPrivateServicesTab: React.FC<TeacherPrivateServicesTabProps> = ({
  selectedLang,
  mode,
  isAdminOrTeacher = true,
  scheduleOnly = false,
  studentStorageKey,
  weeklyStudyHours,
  weeklyPracticedMinutes = 0,
  onChangeWeeklyStudyHours,
  onAskVoyager,
  isNewOrEmptyStudent = false,
}) => {
  const isEn = selectedLang === 'EN';
  const [studyHoursInput, setStudyHoursInput] = useState<string>(() => String(weeklyStudyHours ?? 5));

  useEffect(() => {
    if (typeof weeklyStudyHours === 'number' && Number.isFinite(weeklyStudyHours)) {
      setStudyHoursInput(String(weeklyStudyHours));
    }
  }, [weeklyStudyHours]);

  const commitStudyHours = (nextHours: number) => {
    const clamped = Math.max(1, Math.min(40, Math.round(nextHours)));
    setStudyHoursInput(String(clamped));
    if (typeof onChangeWeeklyStudyHours === 'function' && clamped !== weeklyStudyHours) {
      onChangeWeeklyStudyHours(clamped);
    }
  };

  const [teachers, setTeachers] = useState<TeacherProfileConfig[]>(() => getTeacherProfiles());
  const [activeTeacherId, setActiveTeacherId] = useState<string>(ALEJANDRA_TEACHER_ID);
  const [requests, setRequests] = useState<PrivateLessonRequest[]>(() => getPrivateLessonRequests());
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(
    () => getPrivateLessonRequests()[0]?.id || null
  );

  // Editable Teacher Profile State
  const activeTeacher =
    teachers.find((t) => t.id === activeTeacherId) || teachers[0];

  const [rateInput, setRateInput] = useState<string>(() => String(activeTeacher?.hourlyRateUsd ?? 35));
  const [tzInput, setTzInput] = useState<string>(() => activeTeacher?.timeZone || 'America/New_York');
  const [qualInput, setQualInput] = useState<string>(
    () => (isEn ? activeTeacher?.qualificationsEn : activeTeacher?.qualificationsEs) || ''
  );
  const [weeklyAvail, setWeeklyAvail] = useState<WeeklyAvailabilityWindow[]>(
    () => activeTeacher?.weeklyAvailability || DEFAULT_WEEKLY_AVAILABILITY
  );

  // Student-scoped Weekly Availability State (used when scheduleOnly === true in MI PERFIL -> Tiempo)
  const resolvedStudentAvailKey = `voyager_student_availability_${(studentStorageKey || 'default').toLowerCase().replace(/[^a-z0-9@._-]+/g, '_')}`;
  const resolvedStudentWeeksKey = `${resolvedStudentAvailKey}_weeks`;

  const loadStudentAvailability = (): StudentAvailabilityWindow[] => {
    try {
      const raw = localStorage.getItem(resolvedStudentAvailKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Fallback to default availability
    }
    if (isNewOrEmptyStudent || studentStorageKey === 'demo_temp_profile') {
      return WEEKDAY_NAMES.map(({ dayOfWeek }) => ({
        dayOfWeek,
        enabled: false,
        repeats: false,
        startTime: '18:00',
        endTime: '19:00',
      }));
    }
    return DEFAULT_WEEKLY_AVAILABILITY.map((w) => ({ ...w, repeats: w.enabled }));
  };

  const loadStudentWeekOverrides = (): Record<string, StudentAvailabilityWindow[]> => {
    try {
      const raw = localStorage.getItem(resolvedStudentWeeksKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch {
      // Fallback to empty overrides
    }
    return {};
  };

  const [studentAvail, setStudentAvail] = useState<StudentAvailabilityWindow[]>(loadStudentAvailability);
  const [studentWeekOverrides, setStudentWeekOverrides] = useState<Record<string, StudentAvailabilityWindow[]>>(loadStudentWeekOverrides);
  const [studentWeekOffset, setStudentWeekOffset] = useState<number>(0);

  const resolveWeekAvailability = (
    offset: number,
    overrides: Record<string, StudentAvailabilityWindow[]>,
    base: StudentAvailabilityWindow[]
  ): StudentAvailabilityWindow[] => {
    const period = getStudentWeekPeriod(offset, isEn);
    if (overrides[period.weekKey]) {
      return overrides[period.weekKey];
    }
    if (offset === 0) {
      return base;
    }
    return base.map((w) =>
      w.enabled && w.repeats === false
        ? { ...w, enabled: false, repeats: false }
        : w
    );
  };

  const currentWeekPeriod = getStudentWeekPeriod(studentWeekOffset, isEn);
  const currentWeekStudentAvail = resolveWeekAvailability(studentWeekOffset, studentWeekOverrides, studentAvail);

  const [studentAvailDraft, setStudentAvailDraft] = useState<StudentAvailabilityWindow[]>(() => currentWeekStudentAvail);
  const [isEditingStudentAvail, setIsEditingStudentAvail] = useState(false);
  const [editingRowDay, setEditingRowDay] = useState<number | null>(null);
  const [isMiniCalendarOpen, setIsMiniCalendarOpen] = useState(false);
  const [miniCalMonth, setMiniCalMonth] = useState<Date>(() => new Date(currentWeekPeriod.monday.getFullYear(), currentWeekPeriod.monday.getMonth(), 1));
  const miniCalContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isMiniCalendarOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (miniCalContainerRef.current && !miniCalContainerRef.current.contains(e.target as Node)) {
        setIsMiniCalendarOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMiniCalendarOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isMiniCalendarOpen]);

  useEffect(() => {
    if (!scheduleOnly) return;
    const loadedBase = loadStudentAvailability();
    const loadedOverrides = loadStudentWeekOverrides();
    const initialWeek = getStudentWeekPeriod(0, isEn);
    setStudentAvail(loadedBase);
    setStudentWeekOverrides(loadedOverrides);
    setStudentWeekOffset(0);
    setStudentAvailDraft(loadedOverrides[initialWeek.weekKey] || loadedBase);
    setIsEditingStudentAvail(false);
    setEditingRowDay(null);
  }, [resolvedStudentAvailKey, resolvedStudentWeeksKey, isNewOrEmptyStudent, scheduleOnly]);

  const handleChangeStudentWeek = (nextOffset: number) => {
    const clamped = Math.max(0, nextOffset);
    const nextPeriod = getStudentWeekPeriod(clamped, isEn);
    setStudentWeekOffset(clamped);
    setMiniCalMonth(new Date(nextPeriod.monday.getFullYear(), nextPeriod.monday.getMonth(), 1));
    setStudentAvailDraft(resolveWeekAvailability(clamped, studentWeekOverrides, studentAvail));
    setIsEditingStudentAvail(false);
    setEditingRowDay(null);
    setStatusNotice(null);
  };

  const persistStudentWeekList = (nextList: StudentAvailabilityWindow[], showNotice: boolean) => {
    const nextOverrides: Record<string, StudentAvailabilityWindow[]> = {
      ...studentWeekOverrides,
      [currentWeekPeriod.weekKey]: nextList,
    };
    try {
      localStorage.setItem(resolvedStudentWeeksKey, JSON.stringify(nextOverrides));
      if (studentWeekOffset === 0) {
        localStorage.setItem(resolvedStudentAvailKey, JSON.stringify(nextList));
      }
    } catch {
      // Ignore storage quota errors
    }
    setStudentWeekOverrides(nextOverrides);
    if (studentWeekOffset === 0) {
      setStudentAvail(nextList);
    }
    setStudentAvailDraft(nextList);
    if (showNotice) {
      setStatusNotice({
        type: 'success',
        text: isEn
          ? `Your availability for ${currentWeekPeriod.label} has been updated.`
          : `Tu disponibilidad para ${currentWeekPeriod.label} se ha actualizado.`,
      });
    }
  };

  const handleSaveStudentAvailability = () => {
    persistStudentWeekList(studentAvailDraft, true);
    setIsEditingStudentAvail(false);
    setEditingRowDay(null);
  };

  // Ref holding latest schedule state & callbacks so voice tool events never read stale closures
  const voiceAvailHandlerRef = useRef<{
    currentWeekStudentAvail: StudentAvailabilityWindow[];
    persistStudentWeekList: (nextList: StudentAvailabilityWindow[], showNotice: boolean) => void;
    commitStudyHours: (val: number) => void;
  }>({
    currentWeekStudentAvail,
    persistStudentWeekList,
    commitStudyHours,
  });
  voiceAvailHandlerRef.current = {
    currentWeekStudentAvail,
    persistStudentWeekList,
    commitStudyHours,
  };

  useEffect(() => {
    if (!scheduleOnly) return;
    const handleVoiceAvailabilityUpdate = (ev: Event) => {
      const customEv = ev as CustomEvent<VoiceAvailabilityUpdatePayload>;
      const detail = customEv.detail;
      if (!detail || typeof detail !== 'object') return;
      detail._handledByLiveTab = true;

      if (typeof detail.weeklyGoalHours === 'number' && Number.isFinite(detail.weeklyGoalHours)) {
        voiceAvailHandlerRef.current.commitStudyHours(detail.weeklyGoalHours);
      }

      if ((Array.isArray(detail.days) && detail.days.length > 0) || detail.replaceAllDays) {
        const merged = mergeVoiceAvailabilityWindows(
          voiceAvailHandlerRef.current.currentWeekStudentAvail,
          detail
        );
        detail._mergedWindows = merged;
        voiceAvailHandlerRef.current.persistStudentWeekList(merged, true);
        setIsEditingStudentAvail(false);
        setEditingRowDay(null);
      }
    };

    window.addEventListener(VOYAGER_VOICE_AVAILABILITY_EVENT, handleVoiceAvailabilityUpdate);
    return () => {
      window.removeEventListener(VOYAGER_VOICE_AVAILABILITY_EVENT, handleVoiceAvailabilityUpdate);
    };
  }, [scheduleOnly]);

  // Add future teacher inline state
  const [isAddingTeacher, setIsAddingTeacher] = useState(false);
  const [newTeacherName, setNewTeacherName] = useState('');
  const [newTeacherEmail, setNewTeacherEmail] = useState('');
  const [newTeacherRate, setNewTeacherRate] = useState('35');

  // Proposal editing controls for the selected request
  const selectedRequest =
    requests.find((r) => r.id === selectedRequestId) || requests[0] || null;
  const [editLessonCount, setEditLessonCount] = useState<number>(4);
  const [editDurationMinutes, setEditDurationMinutes] = useState<number>(60);
  const [editRateOverride, setEditRateOverride] = useState<number>(35);
  const [editTeacherNote, setEditTeacherNote] = useState<string>('');
  const [editSessions, setEditSessions] = useState<
    Array<{ id: string; dateISO: string; startTime: string; endTime: string; timeZone: string }>
  >([]);

  const [statusNotice, setStatusNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [isSyncingCalendar, setIsSyncingCalendar] = useState(false);
  const [confirmCalendarPushReq, setConfirmCalendarPushReq] = useState<PrivateLessonRequest | null>(null);

  useEffect(() => {
    if (!statusNotice || statusNotice.type !== 'success') return;
    const timer = window.setTimeout(() => setStatusNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  useEffect(() => {
    let mounted = true;
    const refresh = async () => {
      const [tList, rList] = await Promise.all([
        syncTeacherProfilesFromFirestore(),
        syncPrivateLessonRequestsFromFirestore({ isAdmin: isAdminOrTeacher }),
      ]);
      if (!mounted) return;
      setTeachers(tList);
      setRequests(rList);
    };
    void refresh();

    const onTUpdate = () => setTeachers(getTeacherProfiles());
    const onRUpdate = () => setRequests(getPrivateLessonRequests());
    window.addEventListener('voyager_teacher_profiles_updated', onTUpdate);
    window.addEventListener('voyager_private_requests_updated', onRUpdate);
    return () => {
      mounted = false;
      window.removeEventListener('voyager_teacher_profiles_updated', onTUpdate);
      window.removeEventListener('voyager_private_requests_updated', onRUpdate);
    };
  }, [isAdminOrTeacher]);

  useEffect(() => {
    if (!activeTeacher) return;
    setRateInput(String(activeTeacher.hourlyRateUsd));
    setTzInput(activeTeacher.timeZone);
    setQualInput(isEn ? activeTeacher.qualificationsEn : activeTeacher.qualificationsEs);
    setWeeklyAvail(activeTeacher.weeklyAvailability || DEFAULT_WEEKLY_AVAILABILITY);
  }, [activeTeacher?.id, activeTeacher?.updatedAt, isEn]);

  useEffect(() => {
    if (!selectedRequest) return;
    setEditLessonCount(selectedRequest.activeProposal.lessonCount);
    setEditDurationMinutes(selectedRequest.activeProposal.lessonDurationMinutes);
    setEditRateOverride(selectedRequest.activeProposal.quotation.teacherHourlyRateUsd);
    setEditTeacherNote(selectedRequest.activeProposal.teacherAcademicNotes || '');
    setEditSessions(
      selectedRequest.activeProposal.proposedSessions.map((s) => ({
        id: s.id,
        dateISO: s.dateISO,
        startTime: s.startTime,
        endTime: s.endTime,
        timeZone: s.timeZone,
      }))
    );
  }, [selectedRequest?.id, selectedRequest?.updatedAt]);

  const handleSaveTeacherConfig = async () => {
    if (!activeTeacher) return;
    const parsedRate = Number(rateInput);
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setStatusNotice({
        type: 'error',
        text: isEn ? 'Please enter a valid hourly rate in USD.' : 'Ingresa una tarifa por hora válida en USD.',
      });
      return;
    }

    await saveTeacherProfile({
      ...activeTeacher,
      hourlyRateUsd: parsedRate,
      timeZone: tzInput.trim() || 'America/New_York',
      qualificationsEn: isEn ? qualInput.trim() || activeTeacher.qualificationsEn : activeTeacher.qualificationsEn,
      qualificationsEs: !isEn ? qualInput.trim() || activeTeacher.qualificationsEs : activeTeacher.qualificationsEs,
      weeklyAvailability: weeklyAvail,
    });

    setTeachers(getTeacherProfiles());
    setStatusNotice({
      type: 'success',
      text: isEn
        ? `Saved ${activeTeacher.name}'s profile, $${parsedRate} USD/hr rate, and weekly Tiempo availability.`
        : `Se guardó el perfil de ${activeTeacher.name}, tarifa de $${parsedRate} USD/hora y disponibilidad semanal en Tiempo.`,
    });
  };

  const handleConnectAndSyncGoogleCalendar = async () => {
    if (!activeTeacher) return;
    setIsSyncingCalendar(true);
    setStatusNotice(null);
    try {
      const alreadyConnected = await isGoogleCalendarConnected();
      if (!alreadyConnected) {
        const authRes = await connectGoogleCalendarInteractive();
        if (!authRes.connected) {
          setStatusNotice({
            type: 'error',
            text:
              authRes.error ||
              (isEn
                ? 'Google Calendar connection was not completed. Manual teacher confirmation remains required.'
                : 'No se completó la conexión con Google Calendar. Se mantiene confirmación manual del docente.'),
          });
          return;
        }
      }

      const syncRes = await syncTeacherGoogleCalendarBusyWindows(activeTeacher.id);
      setTeachers(getTeacherProfiles());
      if (syncRes.verified) {
        setStatusNotice({
          type: 'success',
          text: isEn
            ? `Google Calendar free/busy synced (${syncRes.profile.cachedBusyIntervals?.length || 0} busy window(s) detected; private event details are never exposed to students).`
            : `Disponibilidad de Google Calendar sincronizada (${syncRes.profile.cachedBusyIntervals?.length || 0} bloque(s) ocupado(s); nunca se exponen detalles privados a estudiantes).`,
        });
      } else {
        setStatusNotice({
          type: 'error',
          text:
            syncRes.error ||
            (isEn
              ? 'Could not verify Google Calendar availability. Manual teacher confirmation is required.'
              : 'No se pudo verificar disponibilidad en Google Calendar. Se requiere confirmación manual.'),
        });
      }
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  const handleAddTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeacherName.trim()) return;
    const id = `teacher-${newTeacherName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${Date.now().toString(36)}`;
    const rate = Math.max(10, Number(newTeacherRate) || 35);
    const created = await saveTeacherProfile({
      id,
      name: newTeacherName.trim(),
      email: newTeacherEmail.trim() || `${id}@usavoyager.com`,
      roleTitleEn: 'English Teacher',
      roleTitleEs: 'Docente de Inglés',
      hourlyRateUsd: rate,
      currency: 'USD',
      timeZone: 'America/New_York',
      qualificationsEn: 'Certified English instructor on USA Voyager.',
      qualificationsEs: 'Docente certificado de inglés en USA Voyager.',
      specialtiesEn: ['Conversational English', 'Career English'],
      specialtiesEs: ['Inglés conversacional', 'Inglés profesional'],
      bioEn: 'Personalized private instruction integrated with USA Voyager.',
      bioEs: 'Clases privadas personalizadas integradas con USA Voyager.',
      weeklyAvailability: DEFAULT_WEEKLY_AVAILABILITY,
      googleCalendarConnected: false,
      cachedBusyIntervals: [],
      updatedAt: new Date().toISOString(),
    });
    setTeachers(getTeacherProfiles());
    setActiveTeacherId(created.id);
    setNewTeacherName('');
    setNewTeacherEmail('');
    setNewTeacherRate('35');
    setIsAddingTeacher(false);
    setStatusNotice({
      type: 'success',
      text: isEn ? `Added teacher ${created.name} ($${rate} USD/hr).` : `Se agregó a ${created.name} ($${rate} USD/hora).`,
    });
  };

  const handleTeacherDecision = async (decision: 'APPROVE_PROPOSAL' | 'SUGGEST_CHANGES' | 'DECLINE') => {
    if (!selectedRequest) return;
    const updatedQuotation = calculatePrivateLessonQuotation({
      teacherHourlyRateUsd: editRateOverride,
      lessonCount: editLessonCount,
      lessonDurationMinutes: editDurationMinutes,
      membershipPlan: selectedRequest.studentSnapshot.membershipPlan,
      applicablePrivateCreditsHours: selectedRequest.questionnaire.applicablePrivateCreditsHours,
      voyagerPracticeHoursRecommended: selectedRequest.activeProposal.quotation.voyagerPracticeHoursRecommended,
      isPreliminary: decision !== 'APPROVE_PROPOSAL',
    });

    const updatedSessions = editSessions.slice(0, editLessonCount).map((s) => {
      const startDateObj = new Date(`${s.dateISO}T${s.startTime}:00`);
      const endDateObj = new Date(startDateObj.getTime() + editDurationMinutes * 60000);
      const endHHMM = `${String(endDateObj.getHours()).padStart(2, '0')}:${String(endDateObj.getMinutes()).padStart(2, '0')}`;
      return {
        ...s,
        endTime: endHHMM,
        startISO: isNaN(startDateObj.getTime()) ? new Date().toISOString() : startDateObj.toISOString(),
        endISO: isNaN(endDateObj.getTime()) ? new Date().toISOString() : endDateObj.toISOString(),
        availabilityStatus: 'available_verified' as const,
      };
    });

    await teacherUpdateAndSendProposal({
      requestId: selectedRequest.id,
      teacherName: activeTeacher?.name || selectedRequest.teacherName,
      decision,
      teacherNote: editTeacherNote,
      updatedProposal: {
        ...selectedRequest.activeProposal,
        lessonCount: editLessonCount,
        lessonDurationMinutes: editDurationMinutes,
        proposedSessions: updatedSessions,
        quotation: updatedQuotation,
      },
    });

    setRequests(getPrivateLessonRequests());
    setStatusNotice({
      type: 'success',
      text:
        decision === 'APPROVE_PROPOSAL'
          ? (isEn
              ? `Approved and sent "Your Personalized Proposal" ($${updatedQuotation.additionalInvestmentUsd.toFixed(2)} USD) to ${selectedRequest.studentName}.`
              : `Propuesta aprobada y enviada ($${updatedQuotation.additionalInvestmentUsd.toFixed(2)} USD) a ${selectedRequest.studentName}.`)
          : decision === 'SUGGEST_CHANGES'
          ? (isEn
              ? `Sent alternative schedule/program adjustments to ${selectedRequest.studentName}.`
              : `Se enviaron ajustes de programa/horario a ${selectedRequest.studentName}.`)
          : (isEn ? 'Request declined.' : 'Solicitud rechazada.'),
    });
  };

  const handleTeacherSyncConfirmedToGoogleCalendar = async () => {
    if (!confirmCalendarPushReq) return;
    setIsSyncingCalendar(true);
    try {
      const createdIds: string[] = [];
      let failReason = '';
      for (let i = 0; i < confirmCalendarPushReq.activeProposal.proposedSessions.length; i += 1) {
        const s = confirmCalendarPushReq.activeProposal.proposedSessions[i];
        const res = await createPrivateLessonCalendarEvent({
          summary: `Voyager Private Lesson (${i + 1}/${confirmCalendarPushReq.activeProposal.proposedSessions.length}) — ${confirmCalendarPushReq.studentName}`,
          description: `Mission: ${confirmCalendarPushReq.questionnaire.mission}\nCEFR: ${confirmCalendarPushReq.studentSnapshot.estimatedCefrLevel}`,
          startISO: s.startISO,
          endISO: s.endISO,
          timeZone: s.timeZone,
          attendeeEmail: confirmCalendarPushReq.studentEmail,
        });
        if (res.success && res.eventId) {
          createdIds.push(res.eventId);
        } else {
          failReason = res.reason || 'Google Calendar not connected.';
        }
      }

      setConfirmCalendarPushReq(null);
      if (createdIds.length > 0 && !failReason) {
        setStatusNotice({
          type: 'success',
          text: isEn
            ? `Created ${createdIds.length} event(s) on your Google Calendar.`
            : `Se crearon ${createdIds.length} evento(s) en tu Google Calendar.`,
        });
      } else {
        setStatusNotice({
          type: 'error',
          text: failReason || (isEn ? 'Google Calendar sync unavailable.' : 'Sincronización con Google Calendar no disponible.'),
        });
      }
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  // ───────────────────────────────────────────────────────────────────────────
  // MODE: TIEMPO (TEACHER PROFILE, CONFIGURABLE RATE & GOOGLE CALENDAR)
  // ───────────────────────────────────────────────────────────────────────────
  if (mode === 'tiempo') {
    return (
      <div className="space-y-4 text-left font-sans">
        {statusNotice && (
          <div
            className={`p-3 rounded-xl text-[11pt] flex items-center ${
              statusNotice.type === 'success'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                : statusNotice.type === 'error'
                ? 'bg-rose-50 border border-rose-200 text-rose-900'
                : 'bg-amber-50 border border-amber-200 text-amber-950'
            }`}
          >
            <span>{statusNotice.text}</span>
          </div>
        )}

        {/* Teacher Selector & Add Additional Teacher (DOCENTE section only) */}
        {!scheduleOnly && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              {teachers.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTeacherId(t.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    t.id === activeTeacher?.id
                      ? 'bg-white text-black'
                      : 'bg-white/60 text-neutral-700 hover:bg-white hover:text-black'
                  }`}
                >
                  {t.name} · ${t.hourlyRateUsd}/hr
                </button>
              ))}
            </div>
            {isAdminOrTeacher && (
              <button
                type="button"
                onClick={() => setIsAddingTeacher((prev) => !prev)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold bg-white border border-neutral-300 hover:border-neutral-700 text-neutral-900 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{isEn ? 'Add Teacher' : 'Agregar Docente'}</span>
              </button>
            )}
          </div>
        )}

        {!scheduleOnly && isAddingTeacher && (
          <form onSubmit={handleAddTeacher} className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">{isEn ? 'Teacher Name' : 'Nombre del docente'}</label>
              <input
                type="text"
                required
                value={newTeacherName}
                onChange={(e) => setNewTeacherName(e.target.value)}
                placeholder="e.g., Prof. Daniel Rivera"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">{isEn ? 'Email' : 'Correo'}</label>
              <input
                type="email"
                value={newTeacherEmail}
                onChange={(e) => setNewTeacherEmail(e.target.value)}
                placeholder="teacher@usavoyager.com"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">{isEn ? 'Hourly Rate (USD)' : 'Tarifa por hora (USD)'}</label>
              <input
                type="number"
                min={10}
                value={newTeacherRate}
                onChange={(e) => setNewTeacherRate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="h-8 px-4 rounded-full text-xs font-bold bg-amber-400 hover:bg-amber-300 text-black cursor-pointer"
            >
              {isEn ? 'Save Teacher' : 'Guardar'}
            </button>
          </form>
        )}

        {(scheduleOnly || activeTeacher) && (
          <div className={scheduleOnly ? 'w-full' : 'grid grid-cols-1 lg:grid-cols-12 gap-4'}>
            {/* Rate, Time Zone & Qualifications (DOCENTE section only) */}
            {!scheduleOnly && activeTeacher && (
            <div className="lg:col-span-5 p-4 rounded-2xl bg-white border border-neutral-200 space-y-3">
              <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wider text-neutral-900 font-mono">
                <DollarSign className="w-4 h-4 text-amber-600" />
                <span>{isEn ? 'Rate & Teacher Profile' : 'Tarifa y Perfil Docente'}</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    {isEn ? 'Private Rate (USD/hr)' : 'Tarifa privada (USD/h)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={rateInput}
                    onChange={(e) => setRateInput(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm font-bold bg-white border border-neutral-300 rounded-lg text-neutral-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    {isEn ? 'Time Zone' : 'Zona Horaria'}
                  </label>
                  <input
                    type="text"
                    value={tzInput}
                    onChange={(e) => setTzInput(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-medium bg-white border border-neutral-300 rounded-lg text-neutral-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                  {isEn ? 'Qualifications & Teaching Focus' : 'Credenciales y Enfoque Docente'}
                </label>
                <textarea
                  rows={3}
                  value={qualInput}
                  onChange={(e) => setQualInput(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900"
                />
              </div>

              {/* Google Calendar Free/Busy Integration Card */}
              <div className="p-3 rounded-xl bg-[#FEF9EE] border border-[#EADBB3] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-900">
                    <Calendar className="w-4 h-4 text-[#0D224A]" />
                    <span>Google Calendar</span>
                  </div>
                  <span
                    className={`text-[11px] font-semibold ${
                      activeTeacher.googleCalendarConnected ? 'text-emerald-700' : 'text-amber-800'
                    }`}
                  >
                    {activeTeacher.googleCalendarConnected
                      ? (isEn ? 'Connected' : 'Conectado')
                      : (isEn ? 'Not connected' : 'No conectado')}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-700 leading-relaxed">
                  {isEn
                    ? 'Voyager checks only anonymous free/busy intervals from your Google Calendar and never exposes private event titles or details to students.'
                    : 'Voyager consulta únicamente bloques anónimos de ocupación en tu Google Calendar y nunca expone títulos ni detalles privados a los estudiantes.'}
                </p>
                {activeTeacher.googleCalendarLastSyncAt && (
                  <p className="text-[10px] text-neutral-600">
                    {isEn ? 'Last verified:' : 'Última verificación:'}{' '}
                    {new Date(activeTeacher.googleCalendarLastSyncAt).toLocaleString()}
                  </p>
                )}
                <button
                  type="button"
                  disabled={isSyncingCalendar}
                  onClick={handleConnectAndSyncGoogleCalendar}
                  className="h-8 px-4 rounded-full text-xs font-bold bg-[#1F1A14] hover:bg-neutral-800 text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCalendar ? 'animate-spin' : ''}`} />
                  <span>
                    {activeTeacher.googleCalendarConnected
                      ? (isEn ? 'Sync Availability Now' : 'Sincronizar disponibilidad')
                      : (isEn ? 'Connect Google Calendar' : 'Conectar Google Calendar')}
                  </span>
                </button>
              </div>
            </div>
            )}

            {/* Weekly Availability Schedule */}
            <div className={`${scheduleOnly ? 'w-full' : 'lg:col-span-7'} p-4 sm:p-5 rounded-2xl bg-white border border-neutral-200 space-y-3`}>
              {scheduleOnly ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h4 className="text-[15.5px] sm:text-[17px] font-bold tracking-tight text-neutral-900 font-sans leading-snug">
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof onAskVoyager === 'function') {
                              const enabledDays = currentWeekStudentAvail
                                .filter((w) => w.enabled)
                                .map((w) => {
                                  const dayMeta = WEEKDAY_NAMES.find((d) => d.dayOfWeek === w.dayOfWeek);
                                  return `${isEn ? dayMeta?.en : dayMeta?.es} (${w.startTime}–${w.endTime})`;
                                });
                              const liveMetrics = computeWeeklyScheduleMetrics(
                                currentWeekStudentAvail,
                                weeklyStudyHours ?? 5
                              );
                              const totalScheduledStr = formatDurationShort(liveMetrics.scheduledMinutes);
                              const prompt = isEn
                                ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly and warmly to the student in English using your official Voyager voice.
The student clicked the voice icon next to "Weekly hours availability" in their Profile.
Current weekly goal: ${liveMetrics.weeklyGoalHours} hours/week. Currently scheduled for ${currentWeekPeriod.label}: ${totalScheduledStr} (${enabledDays.length > 0 ? enabledDays.join(', ') : 'no days selected yet'}).
In 2 to 3 concise sentences, briefly mention their current goal and scheduled time, and actively ask them how many hours per week they want to study and which days and hours they are available so you can configure it for them by voice right now.
When the student answers with their desired goal or available days/hours, IMMEDIATELY call the \`update_weekly_availability\` tool to update their schedule live on screen.
MANDATORY: Speak aloud in your official Voyager voice only.`
                                : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente y con calidez al estudiante en español usando tu voz oficial de Voyager.
El estudiante hizo clic en el ícono de voz junto a "Disponibilidad de horas por semana" en su Perfil.
Meta semanal actual: ${liveMetrics.weeklyGoalHours} horas/semana. Tiempo programado para ${currentWeekPeriod.label}: ${totalScheduledStr} (${enabledDays.length > 0 ? enabledDays.join(', ') : 'sin días seleccionados todavía'}).
En 2 a 3 oraciones claras y amables, menciona brevemente su meta y horario actual, y pregúntale activamente cuántas horas a la semana desea estudiar y qué días y horarios tiene disponibles para que tú se lo configures automáticamente por voz ahora mismo.
Cuando el estudiante responda con su meta o sus días y horarios disponibles, llama INMEDIATAMENTE a la herramienta \`update_weekly_availability\` para actualizar su horario en vivo en pantalla.
OBLIGATORIO: Habla en voz alta únicamente con tu voz oficial de Voyager.`;
                              onAskVoyager(prompt);
                            }
                          }}
                          title={
                            isEn
                              ? 'Click to hear Voyager explain Weekly hours availability'
                              : 'Haz clic para escuchar a Voyager explicar Disponibilidad de horas por semana'
                          }
                          aria-label={
                            isEn
                              ? 'Click to hear Voyager explain Weekly hours availability'
                              : 'Haz clic para escuchar a Voyager explicar Disponibilidad de horas por semana'
                          }
                          className="group inline-flex items-center gap-2 text-left cursor-pointer transition-colors hover:text-amber-600 focus:outline-hidden"
                        >
                          <Volume2 className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 text-current" />
                          <span>{isEn ? 'Weekly hours availability' : 'Disponibilidad de horas por semana'}</span>
                        </button>
                      </h4>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {studentWeekOffset > 0 && (
                        <button
                          type="button"
                          onClick={() => handleChangeStudentWeek(studentWeekOffset - 1)}
                          className="w-[28px] h-[28px] sm:w-[30px] sm:h-[30px] rounded-full border-[1.5px] border-black bg-white text-black hover:bg-amber-400 hover:text-black flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none shrink-0"
                          title={isEn ? 'Previous week' : 'Semana anterior'}
                          aria-label={isEn ? 'Previous week' : 'Semana anterior'}
                        >
                          <ChevronLeft className="w-[15px] h-[15px] sm:w-[16px] sm:h-[16px] text-current stroke-[2.4]" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleChangeStudentWeek(studentWeekOffset + 1)}
                        className="w-[28px] h-[28px] sm:w-[30px] sm:h-[30px] rounded-full border-[1.5px] border-black bg-white text-black hover:bg-amber-400 hover:text-black flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none shrink-0"
                        title={isEn ? 'Next week' : 'Siguiente semana'}
                        aria-label={isEn ? 'Next week' : 'Siguiente semana'}
                      >
                        <ChevronRight className="w-[15px] h-[15px] sm:w-[16px] sm:h-[16px] text-current stroke-[2.4]" />
                      </button>
                    </div>
                  </div>
                  <p className="text-[11.5pt] font-normal not-italic text-neutral-700 font-sans leading-relaxed text-left">
                    {isEn
                      ? 'Review your weekly study goal and let us know when you are available to practice and schedule your lessons.'
                      : 'Revisa tu meta semanal de estudio e indica cuándo estás disponible para practicar y programar tus clases.'}
                  </p>
                  {(() => {
                    const parsedInputHours = parseInt(studyHoursInput, 10);
                    const effectiveTargetHours = Math.max(
                      1,
                      Math.min(
                        40,
                        !Number.isNaN(parsedInputHours) && parsedInputHours > 0
                          ? parsedInputHours
                          : (weeklyStudyHours ?? 5)
                      )
                    );
                    const liveStudentSchedule = isEditingStudentAvail
                      ? studentAvailDraft
                      : currentWeekStudentAvail;
                    const scheduleMetrics = computeWeeklyScheduleMetrics(
                      liveStudentSchedule,
                      effectiveTargetHours
                    );
                    const scheduledLabel = formatDurationShort(scheduleMetrics.scheduledMinutes);
                    const goalLabel = `${scheduleMetrics.weeklyGoalHours}h`;
                    const gaugeAriaLabel = `Tiempo programado: ${scheduledLabel} de ${goalLabel} (${scheduleMetrics.percentage}%)`;

                    const ringRadius = 40;
                    const ringStroke = 9.5;
                    const ringCircumference = 2 * Math.PI * ringRadius;
                    const yellowLen =
                      (scheduleMetrics.gaugeSegments.yellowWidthPct / 100) * ringCircumference;
                    const redLen =
                      (scheduleMetrics.gaugeSegments.redWidthPct / 100) * ringCircumference;
                    const pctFontSize =
                      scheduleMetrics.percentage >= 1000
                        ? 'text-[18px] sm:text-[20px]'
                        : scheduleMetrics.percentage >= 100
                          ? 'text-[20px] sm:text-[22px]'
                          : 'text-[22px] sm:text-[24px]';

                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5 items-center py-2 w-full">
                        {/* Left 2-Column Span: Harmonious Circle Graph + Integrated Goal Hours */}
                        <div className="flex flex-col items-center justify-center w-full">
                          <div
                            className="relative w-[156px] h-[156px] sm:w-[168px] sm:h-[168px] flex items-center justify-center shrink-0"
                            role="progressbar"
                            aria-valuenow={scheduleMetrics.percentage}
                            aria-valuemin={0}
                            aria-valuemax={Math.max(100, scheduleMetrics.percentage)}
                            aria-label={gaugeAriaLabel}
                            title={gaugeAriaLabel}
                          >
                            <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                              <circle
                                cx="50"
                                cy="50"
                                r={ringRadius}
                                fill="transparent"
                                stroke="#000000"
                                strokeWidth={ringStroke}
                              />
                              {yellowLen > 0 && (
                                <circle
                                  cx="50"
                                  cy="50"
                                  r={ringRadius}
                                  fill="transparent"
                                  stroke="#F5C518"
                                  strokeWidth={ringStroke}
                                  strokeDasharray={`${yellowLen} ${ringCircumference}`}
                                  strokeDashoffset={0}
                                  strokeLinecap="butt"
                                  className="transition-all duration-300"
                                />
                              )}
                              {redLen > 0 && (
                                <circle
                                  cx="50"
                                  cy="50"
                                  r={ringRadius}
                                  fill="transparent"
                                  stroke="#EF4444"
                                  strokeWidth={ringStroke}
                                  strokeDasharray={`${redLen} ${ringCircumference}`}
                                  strokeDashoffset={-yellowLen}
                                  strokeLinecap="butt"
                                  className="transition-all duration-300"
                                />
                              )}
                            </svg>

                            {/* Centered Percentage & Scheduled Hours inside Graph */}
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center">
                              <span
                                className={`${pctFontSize} font-bold font-sans tracking-tight leading-none tabular-nums ${
                                  scheduleMetrics.isOverGoal ? 'text-red-600' : 'text-neutral-900'
                                }`}
                              >
                                {scheduleMetrics.percentage}%
                              </span>
                              <span
                                className={`text-[12px] font-semibold font-sans leading-none tabular-nums ${
                                  scheduleMetrics.isOverGoal ? 'text-red-600' : 'text-neutral-700'
                                }`}
                              >
                                {scheduledLabel}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Right 2-Column Span: Week Range Selector + Goal Hours Stat at Top + Status */}
                        <div className="flex flex-col justify-center items-start space-y-2.5 min-w-0 text-left">
                          <div className="flex flex-wrap items-center justify-start gap-2.5 sm:gap-3">
                            <div className="flex items-center justify-start relative" ref={miniCalContainerRef}>
                            <button
                              type="button"
                              onClick={() => {
                                setIsMiniCalendarOpen((prev) => {
                                  const next = !prev;
                                  if (next) {
                                    setMiniCalMonth(
                                      new Date(currentWeekPeriod.monday.getFullYear(), currentWeekPeriod.monday.getMonth(), 1)
                                    );
                                  }
                                  return next;
                                });
                              }}
                              aria-expanded={isMiniCalendarOpen}
                              title={
                                isEn
                                  ? `Show ${currentWeekPeriod.label} in mini calendar`
                                  : `Ver ${currentWeekPeriod.label} en el minicalendario`
                              }
                              aria-label={
                                isEn
                                  ? `Show ${currentWeekPeriod.label} in mini calendar`
                                  : `Ver ${currentWeekPeriod.label} en el minicalendario`
                              }
                              className={`h-[26px] sm:h-[28px] inline-flex items-center justify-center px-3.5 rounded-full border-[1.5px] border-black text-[11.5px] sm:text-[12.5px] font-semibold whitespace-nowrap tabular-nums leading-none transition-all duration-200 active:scale-95 cursor-pointer ${
                                isMiniCalendarOpen
                                  ? 'bg-amber-400 text-black'
                                  : 'bg-white hover:bg-amber-400 text-neutral-900 hover:text-black'
                              }`}
                            >
                              {currentWeekPeriod.label}
                            </button>

                            {isMiniCalendarOpen && (() => {
                              const viewYear = miniCalMonth.getFullYear();
                              const viewMonth = miniCalMonth.getMonth();
                              const firstOfMonth = new Date(viewYear, viewMonth, 1);
                              const startDow = firstOfMonth.getDay();
                              const diffToGridMonday = startDow === 0 ? -6 : 1 - startDow;
                              const gridStart = new Date(viewYear, viewMonth, 1 + diffToGridMonday);
                              const days: Date[] = Array.from({ length: 42 }, (_, i) => {
                                const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
                                return d;
                              });
                              const basePeriod = getStudentWeekPeriod(0, isEn);
                              const baseMondayMs = new Date(
                                basePeriod.monday.getFullYear(),
                                basePeriod.monday.getMonth(),
                                basePeriod.monday.getDate()
                              ).getTime();
                              const selStartMs = new Date(
                                currentWeekPeriod.monday.getFullYear(),
                                currentWeekPeriod.monday.getMonth(),
                                currentWeekPeriod.monday.getDate()
                              ).getTime();
                              const selEndMs = new Date(
                                currentWeekPeriod.sunday.getFullYear(),
                                currentWeekPeriod.sunday.getMonth(),
                                currentWeekPeriod.sunday.getDate()
                              ).getTime();
                              const todayNow = new Date();
                              const todayMs = new Date(todayNow.getFullYear(), todayNow.getMonth(), todayNow.getDate()).getTime();
                              const monthLabel = `${(isEn ? MONTH_FULL_EN : MONTH_FULL_ES)[viewMonth]} ${viewYear}`;
                              const dayHeaders = isEn ? MINI_CAL_DAYS_EN : MINI_CAL_DAYS_ES;

                              return (
                                <div
                                  role="dialog"
                                  aria-label={isEn ? 'Select week mini calendar' : 'Minicalendario de semana'}
                                  className="absolute top-full mt-2 left-0 sm:right-0 sm:left-auto z-40 w-[252px] sm:w-[268px] rounded-2xl bg-white border-[1.5px] border-black shadow-lg p-3 animate-fade-in select-none"
                                >
                                  {/* Month Navigation */}
                                  <div className="flex items-center justify-between gap-2 mb-2.5">
                                    <button
                                      type="button"
                                      onClick={() => setMiniCalMonth(new Date(viewYear, viewMonth - 1, 1))}
                                      className="w-6 h-6 rounded-full border border-black/25 hover:border-black hover:bg-amber-400 text-black flex items-center justify-center transition-colors cursor-pointer"
                                      aria-label={isEn ? 'Previous month' : 'Mes anterior'}
                                    >
                                      <ChevronLeft className="w-3.5 h-3.5 stroke-[2.3]" />
                                    </button>
                                    <span className="text-xs font-bold text-neutral-900 font-sans tracking-tight">
                                      {monthLabel}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setMiniCalMonth(new Date(viewYear, viewMonth + 1, 1))}
                                      className="w-6 h-6 rounded-full border border-black/25 hover:border-black hover:bg-amber-400 text-black flex items-center justify-center transition-colors cursor-pointer"
                                      aria-label={isEn ? 'Next month' : 'Mes siguiente'}
                                    >
                                      <ChevronRight className="w-3.5 h-3.5 stroke-[2.3]" />
                                    </button>
                                  </div>

                                  {/* Weekday Header (Mon–Sun) */}
                                  <div className="grid grid-cols-7 mb-1">
                                    {dayHeaders.map((lbl, i) => (
                                      <span
                                        key={`${lbl}-${i}`}
                                        className="text-center text-[10px] font-bold text-neutral-500 py-0.5"
                                      >
                                        {lbl}
                                      </span>
                                    ))}
                                  </div>

                                  {/* 6x7 Calendar Days Grid with highlighted active week range */}
                                  <div className="grid grid-cols-7 gap-y-0.5">
                                    {days.map((d, i) => {
                                      const dayMs = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
                                      const inCurrentMonth = d.getMonth() === viewMonth;
                                      const isInSelectedWeek = dayMs >= selStartMs && dayMs <= selEndMs;
                                      const isWeekStart = dayMs === selStartMs;
                                      const isWeekEnd = dayMs === selEndMs;
                                      const isTodayCell = dayMs === todayMs;
                                      const dayDow = d.getDay();
                                      const diffMon = dayDow === 0 ? -6 : 1 - dayDow;
                                      const rowMondayMs = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffMon).getTime();
                                      const targetOffset = Math.round((rowMondayMs - baseMondayMs) / (7 * 24 * 60 * 60 * 1000));
                                      const isSelectable = targetOffset >= 0;

                                      return (
                                        <button
                                          key={`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${i}`}
                                          type="button"
                                          disabled={!isSelectable}
                                          onClick={() => {
                                            if (!isSelectable) return;
                                            handleChangeStudentWeek(targetOffset);
                                          }}
                                          className={`h-7 w-full text-[11px] font-sans tabular-nums flex items-center justify-center transition-colors ${
                                            isInSelectedWeek
                                              ? isWeekStart
                                                ? 'bg-amber-400 text-black font-bold rounded-l-full'
                                                : isWeekEnd
                                                  ? 'bg-amber-400 text-black font-bold rounded-r-full'
                                                  : 'bg-[#F8ECC0] text-black font-semibold'
                                              : isSelectable
                                                ? inCurrentMonth
                                                  ? 'text-neutral-900 hover:bg-neutral-100 rounded-full cursor-pointer'
                                                  : 'text-neutral-400 hover:bg-neutral-100 rounded-full cursor-pointer'
                                                : 'text-neutral-300 cursor-not-allowed'
                                          } ${isTodayCell && !isInSelectedWeek ? 'ring-1 ring-inset ring-black font-bold' : ''}`}
                                        >
                                          {d.getDate()}
                                        </button>
                                      );
                                    })}
                                  </div>

                                  {/* Selected Week Footer */}
                                  <div className="mt-2 pt-2 border-t border-neutral-200 flex items-center justify-between gap-2 text-[11px] text-neutral-700">
                                    <span className="font-semibold text-neutral-900 tabular-nums">
                                      {currentWeekPeriod.label}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setIsMiniCalendarOpen(false)}
                                      className="text-[11px] font-semibold text-neutral-700 hover:text-black underline underline-offset-2 cursor-pointer"
                                    >
                                      {isEn ? 'Close' : 'Cerrar'}
                                    </button>
                                  </div>
                                </div>
                              );
                            })()}
                            </div>

                            {/* Weekly Study Goal Stat moved alongside Date Range */}
                            <div className="inline-flex items-center gap-1.5 shrink-0">
                              <span className="text-[11.5px] sm:text-[12.5px] font-medium text-neutral-700 leading-none">
                                {isEn ? 'Goal' : 'Meta'}
                              </span>
                              {typeof onChangeWeeklyStudyHours === 'function' ? (
                                <div className="w-[26px] h-[26px] sm:w-[28px] sm:h-[28px] rounded-full border-[1.5px] border-black bg-white hover:bg-amber-50 focus-within:bg-amber-50 focus-within:ring-2 focus-within:ring-amber-400/70 flex items-center justify-center transition-colors shrink-0">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    pattern="[0-9]*"
                                    maxLength={2}
                                    value={studyHoursInput}
                                    onChange={(e) => {
                                      const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                                      setStudyHoursInput(digitsOnly);
                                      const parsed = parseInt(digitsOnly, 10);
                                      if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 40) {
                                        onChangeWeeklyStudyHours(parsed);
                                      }
                                    }}
                                    onBlur={() => {
                                      const parsed = parseInt(studyHoursInput, 10);
                                      const fallback = weeklyStudyHours ?? 5;
                                      commitStudyHours(Number.isNaN(parsed) ? fallback : parsed);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        (e.currentTarget as HTMLInputElement).blur();
                                      }
                                    }}
                                    title={
                                      isEn
                                        ? 'Weekly study hours (1–40)'
                                        : 'Horas de estudio por semana (1–40)'
                                    }
                                    aria-label={isEn ? 'Weekly study hours' : 'Horas de estudio por semana'}
                                    className="w-full bg-transparent border-0 p-0 m-0 text-center text-[12px] sm:text-[13px] font-bold text-neutral-900 font-sans [font-variant-numeric:lining-nums_tabular-nums] leading-none focus:outline-none"
                                  />
                                </div>
                              ) : (
                                <span className="text-[12px] sm:text-[13px] font-bold text-neutral-900 tabular-nums leading-none">
                                  {scheduleMetrics.weeklyGoalHours}
                                </span>
                              )}
                              <span className="text-[11.5px] sm:text-[12.5px] font-medium text-neutral-700 leading-none">
                                hrs
                              </span>
                            </div>
                          </div>

                          {scheduleMetrics.overGoalWarningEs ? (
                            <p
                              role="alert"
                              className="text-[10.5pt] font-medium not-italic text-red-700 font-sans leading-snug text-left"
                            >
                              {scheduleMetrics.overGoalWarningEs}
                            </p>
                          ) : scheduleMetrics.remainingMinutes > 0 ? (
                            <p className="text-[10.5pt] font-semibold not-italic text-neutral-600 font-sans leading-snug text-left">
                              Faltan {formatHoursSpanishPhrase(scheduleMetrics.remainingMinutes)} para alcanzar tu meta semanal.
                            </p>
                          ) : (
                            <p className="text-[10.5pt] font-medium not-italic text-neutral-800 font-sans leading-snug text-left">
                              Has cubierto tu meta semanal de estudio.
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wider text-neutral-900 font-mono">
                    <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>{isEn ? 'Tiempo — Weekly Teaching Availability' : 'Tiempo — Disponibilidad Semanal Docente'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveTeacherConfig}
                    className="h-8 px-4 rounded-full text-xs font-bold uppercase tracking-wide whitespace-nowrap shrink-0 bg-amber-400 hover:bg-amber-300 text-black cursor-pointer inline-flex items-center justify-center"
                  >
                    {isEn ? 'Save' : 'Guardar'}
                  </button>
                </div>
              )}

              {(() => {
                const isRowEditable = !scheduleOnly || isEditingStudentAvail;
                const activeScheduleList: StudentAvailabilityWindow[] = scheduleOnly
                  ? (isEditingStudentAvail ? studentAvailDraft : currentWeekStudentAvail)
                  : weeklyAvail;

                const applyPatchToList = (
                  prev: StudentAvailabilityWindow[],
                  dayOfWeek: number,
                  patch: Partial<StudentAvailabilityWindow>
                ): StudentAvailabilityWindow[] => {
                  const exists = prev.some((w) => w.dayOfWeek === dayOfWeek);
                  if (exists) {
                    return prev.map((w) => (w.dayOfWeek === dayOfWeek ? { ...w, ...patch } : w));
                  }
                  return [
                    ...prev,
                    {
                      dayOfWeek,
                      enabled: false,
                      startTime: '09:00',
                      endTime: '17:00',
                      repeats: true,
                      ...patch,
                    },
                  ];
                };

                const updateDayRow = (dayOfWeek: number, patch: Partial<StudentAvailabilityWindow>) => {
                  if (scheduleOnly) {
                    if (isEditingStudentAvail) {
                      setStudentAvailDraft((prev) => applyPatchToList(prev, dayOfWeek, patch));
                    } else {
                      const nextList = applyPatchToList(currentWeekStudentAvail, dayOfWeek, patch);
                      persistStudentWeekList(nextList, false);
                    }
                  } else {
                    setWeeklyAvail((prev) => applyPatchToList(prev, dayOfWeek, patch));
                  }
                };

                return (
                  <div>
                    {WEEKDAY_NAMES.map(({ dayOfWeek, en, es }, idx) => {
                      const row: StudentAvailabilityWindow = activeScheduleList.find((w) => w.dayOfWeek === dayOfWeek) || {
                        dayOfWeek,
                        enabled: false,
                        startTime: '09:00',
                        endTime: '17:00',
                        repeats: true,
                      };
                      const isRepeating = row.repeats !== false;
                      const startOptions = TIME_SLOT_OPTIONS.includes(row.startTime)
                        ? TIME_SLOT_OPTIONS
                        : [...TIME_SLOT_OPTIONS, row.startTime].sort();
                      const endOptions = TIME_SLOT_OPTIONS.includes(row.endTime)
                        ? TIME_SLOT_OPTIONS
                        : [...TIME_SLOT_OPTIONS, row.endTime].sort();

                      if (scheduleOnly) {
                        const isThisRowEditing = isEditingStudentAvail && editingRowDay === dayOfWeek;
                        const durationMins = calculateWindowDurationMinutes(
                          row.startTime,
                          row.endTime,
                          row.enabled
                        );
                        const durationLabel = formatDurationShort(durationMins);

                        return (
                          <div
                            key={dayOfWeek}
                            onClick={() => {
                              if (!isEditingStudentAvail) {
                                setStudentAvailDraft(currentWeekStudentAvail);
                                setIsEditingStudentAvail(true);
                                setStatusNotice(null);
                              }
                              setEditingRowDay(dayOfWeek);
                              if (row.enabled) {
                                requestAnimationFrame(() => {
                                  const sel = document.querySelector(
                                    `[data-avail-start="${dayOfWeek}"]`
                                  ) as HTMLSelectElement | null;
                                  sel?.focus();
                                });
                              }
                            }}
                            title={
                              !isThisRowEditing
                                ? (isEn ? 'Click row to edit time range' : 'Haz clic en la fila para editar horario')
                                : undefined
                            }
                            className={`grid grid-cols-[minmax(92px,1fr)_minmax(96px,1fr)_minmax(118px,1fr)_minmax(56px,0.65fr)] items-center gap-2 sm:gap-3 px-2.5 py-2.5 text-[11pt] ring-[1.5px] ring-inset ring-transparent hover:ring-black transition-shadow cursor-pointer ${
                              idx % 2 === 0 ? 'bg-neutral-100' : 'bg-white'
                            }`}
                          >
                            {/* Column 1: Availability square tick box + Weekday */}
                            <label
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-2.5 min-w-0 font-semibold text-neutral-900 cursor-pointer select-none leading-none"
                            >
                              <input
                                type="checkbox"
                                checked={row.enabled}
                                onChange={(e) =>
                                  updateDayRow(dayOfWeek, {
                                    enabled: e.target.checked,
                                    ...(e.target.checked && row.repeats === undefined ? { repeats: true } : {}),
                                  })
                                }
                                aria-label={
                                  isEn
                                    ? `Toggle ${en} availability`
                                    : `Activar o desactivar disponibilidad de ${es}`
                                }
                                className="sr-only"
                              />
                              <span
                                aria-hidden="true"
                                className="w-[17px] h-[17px] rounded-[3px] border-[1.5px] border-black bg-white inline-flex items-center justify-center shrink-0 transition-colors"
                              >
                                {row.enabled && <Check className="w-3.5 h-3.5 stroke-[2.8] text-black" />}
                              </span>
                              <span className="truncate">{isEn ? en : es}</span>
                            </label>

                            {/* Column 2: Se repite tick box (when available) OR No disponible (aligned with column) */}
                            {row.enabled ? (
                              <label
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-2 min-w-0 text-neutral-900 font-normal cursor-pointer select-none leading-none"
                              >
                                <input
                                  type="checkbox"
                                  checked={isRepeating}
                                  onChange={(e) => updateDayRow(dayOfWeek, { repeats: e.target.checked })}
                                  aria-label={
                                    isEn
                                      ? `Repeat ${en} weekly`
                                      : `Repetir ${es} semanalmente`
                                  }
                                  className="sr-only"
                                />
                                <span
                                  aria-hidden="true"
                                  className="w-[17px] h-[17px] rounded-[3px] border-[1.5px] border-black bg-white inline-flex items-center justify-center shrink-0 transition-colors"
                                >
                                  {isRepeating && <Check className="w-3.5 h-3.5 stroke-[2.8] text-black" />}
                                </span>
                                <span className="whitespace-nowrap">{isEn ? 'Repeats' : 'Se repite'}</span>
                              </label>
                            ) : (
                              <span className="text-black font-normal leading-none whitespace-nowrap">
                                {isEn ? 'Unavailable' : 'No disponible'}
                              </span>
                            )}

                            {/* Column 3 (flush left): Time range or empty placeholder */}
                            {row.enabled ? (
                              isThisRowEditing ? (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center justify-start justify-self-start gap-1.5 shrink-0 text-amber-600"
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      const container = e.currentTarget.parentElement;
                                      const firstSelect = container?.querySelector('select') as HTMLSelectElement | null;
                                      if (firstSelect) {
                                        firstSelect.focus();
                                      }
                                    }}
                                    title={isEn ? 'Edit time range' : 'Editar horario'}
                                    aria-label={isEn ? 'Edit time range' : 'Editar horario'}
                                    className="inline-flex items-center justify-center text-amber-500 hover:text-amber-600 transition-colors cursor-pointer shrink-0"
                                  >
                                    <Clock className="w-4 h-4 stroke-[2]" />
                                  </button>
                                  <select
                                    data-avail-start={dayOfWeek}
                                    value={row.startTime}
                                    onChange={(e) => updateDayRow(dayOfWeek, { startTime: e.target.value })}
                                    aria-label={isEn ? `${en} start time` : `Hora de inicio ${es}`}
                                    className="appearance-none bg-transparent border-0 focus:outline-none px-0.5 py-0 font-bold text-amber-600 cursor-pointer tabular-nums leading-normal text-center"
                                  >
                                    {startOptions.map((t) => (
                                      <option key={t} value={t} className="text-neutral-900">
                                        {t}
                                      </option>
                                    ))}
                                  </select>
                                  <span className="text-amber-600 font-bold leading-none">–</span>
                                  <select
                                    value={row.endTime}
                                    onChange={(e) => updateDayRow(dayOfWeek, { endTime: e.target.value })}
                                    aria-label={isEn ? `${en} end time` : `Hora de fin ${es}`}
                                    className="appearance-none bg-transparent border-0 focus:outline-none px-0.5 py-0 font-bold text-amber-600 cursor-pointer tabular-nums leading-normal text-center"
                                  >
                                    {endOptions.map((t) => (
                                      <option key={t} value={t} className="text-neutral-900">
                                        {t}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              ) : (
                                <div className="inline-flex items-center justify-start justify-self-start gap-1.5 shrink-0 text-neutral-900 font-medium tabular-nums leading-none">
                                  <Clock className="w-4 h-4 stroke-[2] text-neutral-800 shrink-0" />
                                  <span>{row.startTime}</span>
                                  <span className="text-neutral-500">–</span>
                                  <span>{row.endTime}</span>
                                </div>
                              )
                            ) : (
                              <div aria-hidden="true" />
                            )}

                            {/* Column 4: Duration of available window */}
                            {row.enabled ? (
                              <span
                                className={`justify-self-end text-right tabular-nums whitespace-nowrap leading-none ${
                                  isThisRowEditing
                                    ? 'font-bold text-amber-600'
                                    : 'font-medium text-neutral-700'
                                }`}
                                title={
                                  isEn
                                    ? `Total available time: ${durationLabel}`
                                    : `Tiempo disponible total: ${durationLabel}`
                                }
                              >
                                {durationLabel}
                              </span>
                            ) : (
                              <div aria-hidden="true" />
                            )}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={dayOfWeek}
                          className={`flex items-center justify-between gap-3 px-2.5 py-2.5 text-xs transition-colors hover:bg-[#FBF6E6] ${
                            idx % 2 === 0 ? 'bg-neutral-100' : 'bg-white'
                          }`}
                        >
                          <label className="flex items-center gap-2.5 min-w-[112px] shrink-0 font-semibold text-neutral-900 cursor-pointer select-none leading-none">
                            <input
                              type="checkbox"
                              checked={row.enabled}
                              onChange={(e) => updateDayRow(dayOfWeek, { enabled: e.target.checked })}
                              className="sr-only"
                            />
                            <span
                              aria-hidden="true"
                              className={`w-[19px] h-[19px] inline-flex items-center justify-center shrink-0 transition-colors ${
                                row.enabled
                                  ? 'bg-transparent text-black'
                                  : 'rounded-full bg-transparent border-[1pt] border-black text-transparent'
                              }`}
                            >
                              {row.enabled && <Check className="w-4 h-4 stroke-[2.75]" />}
                            </span>
                            <span>{isEn ? en : es}</span>
                          </label>

                          {row.enabled ? (
                            <div className="inline-flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  const container = e.currentTarget.parentElement;
                                  const firstSelect = container?.querySelector('select') as HTMLSelectElement | null;
                                  if (firstSelect) {
                                    firstSelect.focus();
                                  }
                                }}
                                title={isEn ? 'Edit time range' : 'Editar horario'}
                                aria-label={isEn ? 'Edit time range' : 'Editar horario'}
                                className="inline-flex items-center justify-center text-neutral-800 hover:text-amber-600 transition-colors cursor-pointer shrink-0"
                              >
                                <Clock className="w-4 h-4 stroke-[2]" />
                              </button>
                              <select
                                data-avail-start={dayOfWeek}
                                value={row.startTime}
                                onChange={(e) => updateDayRow(dayOfWeek, { startTime: e.target.value })}
                                aria-label={isEn ? `${en} start time` : `Hora de inicio ${es}`}
                                className="appearance-none bg-transparent border-0 border-b border-black/40 hover:border-amber-500 focus:border-amber-500 focus:outline-none px-0.5 py-0 font-medium text-neutral-900 hover:text-amber-600 focus:text-amber-600 cursor-pointer tabular-nums leading-normal text-center"
                              >
                                {startOptions.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                              <span className="text-neutral-500 leading-none">–</span>
                              <select
                                value={row.endTime}
                                onChange={(e) => updateDayRow(dayOfWeek, { endTime: e.target.value })}
                                aria-label={isEn ? `${en} end time` : `Hora de fin ${es}`}
                                className="appearance-none bg-transparent border-0 border-b border-black/40 hover:border-amber-500 focus:border-amber-500 focus:outline-none px-0.5 py-0 font-medium text-neutral-900 hover:text-amber-600 focus:text-amber-600 cursor-pointer tabular-nums leading-normal text-center"
                              >
                                {endOptions.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <span className="text-black leading-none">
                              {isEn ? 'Unavailable' : 'No disponible'}
                            </span>
                          )}
                        </div>
                      );
                    })}
                    {scheduleOnly && (() => {
                      const parsedInputHours = parseInt(studyHoursInput, 10);
                      const effectiveTargetHours = Math.max(
                        1,
                        Math.min(
                          40,
                          !Number.isNaN(parsedInputHours) && parsedInputHours > 0
                            ? parsedInputHours
                            : (weeklyStudyHours ?? 5)
                        )
                      );
                      const footerMetrics = computeWeeklyScheduleMetrics(
                        activeScheduleList,
                        effectiveTargetHours
                      );
                      const totalLabel = formatDurationShort(footerMetrics.scheduledMinutes);
                      return (
                        <div className="grid grid-cols-[minmax(92px,1fr)_minmax(96px,1fr)_minmax(118px,1fr)_minmax(56px,0.65fr)] items-center gap-2 sm:gap-3 px-2.5 py-2.5 text-[11pt] border-t border-neutral-300 bg-neutral-50">
                          <span className="col-span-3 font-bold uppercase tracking-wide text-[10.5pt] text-neutral-900 leading-none">
                            TOTAL SEMANAL
                          </span>
                          <span
                            className={`justify-self-end text-right font-bold tabular-nums whitespace-nowrap leading-none ${
                              footerMetrics.isOverGoal ? 'text-red-600' : 'text-neutral-900'
                            }`}
                            title={`Total semanal programado: ${totalLabel}`}
                          >
                            {totalLabel}
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                );
              })()}

              {scheduleOnly && isEditingStudentAvail && (
                <div className="flex items-center justify-start gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleSaveStudentAvailability}
                    className="px-6 py-2 bg-amber-400 hover:bg-[#081545] text-black hover:text-white font-bold rounded-full text-[10pt] transition-colors duration-200 cursor-pointer active:scale-95"
                  >
                    {isEn ? 'Save' : 'Guardar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudentAvailDraft(currentWeekStudentAvail);
                      setIsEditingStudentAvail(false);
                      setEditingRowDay(null);
                    }}
                    className="px-5 py-2 bg-white hover:bg-neutral-100 border-[1pt] border-black text-black font-semibold rounded-full text-[10pt] transition-colors duration-200 cursor-pointer"
                  >
                    {isEn ? 'Cancel' : 'Cancelar'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // MODE: PROPOSALS (TEACHER REVIEW, ADJUSTMENT, APPROVAL & NEGOTIATION)
  // ───────────────────────────────────────────────────────────────────────────
  const livePreviewQuotation = selectedRequest
    ? calculatePrivateLessonQuotation({
        teacherHourlyRateUsd: editRateOverride,
        lessonCount: editLessonCount,
        lessonDurationMinutes: editDurationMinutes,
        membershipPlan: selectedRequest.studentSnapshot.membershipPlan,
        applicablePrivateCreditsHours: selectedRequest.questionnaire.applicablePrivateCreditsHours,
        voyagerPracticeHoursRecommended: selectedRequest.activeProposal.quotation.voyagerPracticeHoursRecommended,
        isPreliminary: false,
      })
    : null;

  return (
    <div className="space-y-4 text-left font-sans">
      {statusNotice && (
        <div
          className={`p-3 rounded-xl text-[11pt] flex items-center ${
            statusNotice.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              : statusNotice.type === 'error'
              ? 'bg-rose-50 border border-rose-200 text-rose-900'
              : 'bg-amber-50 border border-amber-200 text-amber-950'
          }`}
        >
          <span>{statusNotice.text}</span>
        </div>
      )}

      {requests.length === 0 ? (
        <div className="p-8 rounded-2xl bg-neutral-50 border border-dashed border-neutral-300 text-center space-y-2">
          <Calendar className="w-8 h-8 text-neutral-400 mx-auto" />
          <h4 className="text-sm font-bold text-neutral-900">
            {isEn ? 'No Private Lesson Requests Yet' : 'Aún no hay solicitudes de clases privadas'}
          </h4>
          <p className="text-xs text-neutral-600 max-w-md mx-auto">
            {isEn
              ? 'When a student submits a personalized private lesson consultation via Voyager, their complete academic and logistical briefing will appear here for your review and approval.'
              : 'Cuando un estudiante envíe su cuestionario de clases privadas con Voyager, recibirás aquí su informe académico y logístico completo para revisar, ajustar y aprobar.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Request Queue */}
          <div className="lg:col-span-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-neutral-500 font-mono">
              {isEn ? `Student Requests (${requests.length})` : `Solicitudes de Estudiantes (${requests.length})`}
            </div>
            {requests.map((r) => {
              const isSelected = r.id === selectedRequest?.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRequestId(r.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                    isSelected
                      ? 'bg-[#FEF9EE] border-amber-500'
                      : 'bg-white border-neutral-200 hover:border-neutral-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-neutral-900 truncate">{r.studentName}</span>
                    <span className="text-[10px] font-semibold text-[#0D224A] shrink-0">
                      {PRIVATE_REQUEST_STATUS_LABELS[r.status][selectedLang]}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-700 line-clamp-2">{r.questionnaire.mission}</p>
                  <div className="text-[10px] text-neutral-500 flex items-center justify-between">
                    <span>CEFR {r.studentSnapshot.estimatedCefrLevel} · {r.activeProposal.lessonCount}h</span>
                    <span>${r.activeProposal.quotation.additionalInvestmentUsd.toFixed(0)} USD</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Request Academic & Logistical Briefing + Teacher Proposal Editor */}
          {selectedRequest && livePreviewQuotation && (
            <div className="lg:col-span-8 p-4 sm:p-5 rounded-2xl bg-white border border-neutral-200 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-neutral-200">
                <div>
                  <h4 className="text-base font-bold text-neutral-900">{selectedRequest.studentName}</h4>
                  <p className="text-xs text-neutral-600">
                    {selectedRequest.studentEmail} · CEFR {selectedRequest.studentSnapshot.estimatedCefrLevel} · Plan{' '}
                    {selectedRequest.studentSnapshot.membershipPlan}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#FEF9EE] border border-[#EADBB3] text-[#0D224A]">
                  {PRIVATE_REQUEST_STATUS_LABELS[selectedRequest.status][selectedLang]}
                </span>
              </div>

              {/* Briefing Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-neutral-50 p-3.5 rounded-xl border border-neutral-200">
                <div>
                  <span className="text-neutral-500 block">{isEn ? 'Student Mission' : 'Misión del estudiante'}</span>
                  <strong className="text-neutral-900">{selectedRequest.questionnaire.mission}</strong>
                </div>
                <div>
                  <span className="text-neutral-500 block">{isEn ? 'Deadline & Time Zone' : 'Fecha límite y zona horaria'}</span>
                  <strong className="text-neutral-900">
                    {selectedRequest.questionnaire.deadlineDate || (isEn ? 'Flexible' : 'Flexible')} ·{' '}
                    {selectedRequest.questionnaire.timeZone}
                  </strong>
                </div>
                <div>
                  <span className="text-neutral-500 block">{isEn ? 'Target Situations / Outcome' : 'Situaciones y resultado esperado'}</span>
                  <span className="text-neutral-800">
                    {selectedRequest.questionnaire.targetSituations || selectedRequest.questionnaire.expectedOutcome || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-500 block">{isEn ? 'Student Budget & Flexibility' : 'Presupuesto y flexibilidad'}</span>
                  <span className="text-neutral-800">
                    {selectedRequest.questionnaire.budgetUsd
                      ? `$${selectedRequest.questionnaire.budgetUsd} USD`
                      : (isEn ? 'Not specified' : 'No especificado')}{' '}
                    · {selectedRequest.questionnaire.scheduleFlexibility}
                  </span>
                </div>
              </div>

              {selectedRequest.studentModificationNote && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
                  <strong>{isEn ? 'Student modification request:' : 'Modificación solicitada por el estudiante:'}</strong>{' '}
                  "{selectedRequest.studentModificationNote}"
                </div>
              )}

              {/* Teacher Program & Quotation Editor */}
              <div className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-neutral-800 font-mono">
                  {isEn ? 'Adjust Program, Schedule & Quotation' : 'Ajustar programa, horario y cotización'}
                </div>

                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                      {isEn ? 'Lessons' : 'N.° de clases'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={editLessonCount}
                      onChange={(e) => setEditLessonCount(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                      {isEn ? 'Minutes / Lesson' : 'Duración (min)'}
                    </label>
                    <select
                      value={editDurationMinutes}
                      onChange={(e) => setEditDurationMinutes(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg font-semibold bg-white"
                    >
                      <option value={30}>30 min</option>
                      <option value={45}>45 min</option>
                      <option value={60}>60 min</option>
                      <option value={90}>90 min</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                      {isEn ? 'Rate (USD/hr)' : 'Tarifa (USD/h)'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={editRateOverride}
                      onChange={(e) => setEditRateOverride(Math.max(1, Number(e.target.value) || 35))}
                      className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg font-semibold"
                    />
                  </div>
                </div>

                {/* Editable Proposed Dates/Times */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-neutral-600">
                      {isEn ? 'Proposed Dates & Times' : 'Fechas y horarios propuestos'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const last = editSessions[editSessions.length - 1];
                        const nextDate = last ? new Date(`${last.dateISO}T12:00:00`) : new Date();
                        nextDate.setDate(nextDate.getDate() + 7);
                        const iso = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(nextDate.getDate()).padStart(2, '0')}`;
                        setEditSessions((prev) => [
                          ...prev,
                          {
                            id: `slot-add-${Date.now()}`,
                            dateISO: iso,
                            startTime: last?.startTime || '19:00',
                            endTime: last?.endTime || '20:00',
                            timeZone: last?.timeZone || activeTeacher?.timeZone || 'America/New_York',
                          },
                        ]);
                        setEditLessonCount((c) => Math.max(c, editSessions.length + 1));
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0D224A] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{isEn ? 'Add Date' : 'Agregar fecha'}</span>
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {editSessions.slice(0, editLessonCount).map((s, idx) => (
                      <div key={s.id} className="grid grid-cols-12 gap-2 items-center text-xs">
                        <span className="col-span-1 font-mono font-bold text-neutral-500">#{idx + 1}</span>
                        <input
                          type="date"
                          value={s.dateISO}
                          onChange={(e) =>
                            setEditSessions((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, dateISO: e.target.value } : item))
                            )
                          }
                          className="col-span-5 px-2 py-1 border border-neutral-300 rounded-lg"
                        />
                        <input
                          type="time"
                          value={s.startTime}
                          onChange={(e) =>
                            setEditSessions((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, startTime: e.target.value } : item))
                            )
                          }
                          className="col-span-3 px-2 py-1 border border-neutral-300 rounded-lg"
                        />
                        <span className="col-span-3 text-[11px] text-neutral-500 truncate">{s.timeZone}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Teacher Academic Notes */}
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    {isEn ? 'Academic Recommendations & Notes for Student' : 'Recomendaciones académicas y notas para el estudiante'}
                  </label>
                  <textarea
                    rows={2}
                    value={editTeacherNote}
                    onChange={(e) => setEditTeacherNote(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Add personalized preparation guidance or schedule notes...'
                        : 'Agrega recomendaciones académicas o comentarios sobre el horario...'
                    }
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>

                {/* Live Calculated Quotation Summary */}
                <div className="p-3 rounded-xl bg-[#FEF9EE] border border-[#EADBB3] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>
                    <strong>{livePreviewQuotation.totalPrivateHours}h</strong> ({livePreviewQuotation.includedPrivateHours}h{' '}
                    {isEn ? 'credits' : 'créditos'} + {livePreviewQuotation.additionalPaidHours}h × ${livePreviewQuotation.teacherHourlyRateUsd})
                  </span>
                  <strong className="text-sm text-neutral-900">
                    {isEn ? 'Quotation Total:' : 'Cotización Total:'} ${livePreviewQuotation.additionalInvestmentUsd.toFixed(2)} USD
                  </strong>
                </div>

                {/* Teacher Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {selectedRequest.status !== 'CONFIRMED' && selectedRequest.status !== 'COMPLETED' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleTeacherDecision('APPROVE_PROPOSAL')}
                        className="h-9 px-4 rounded-full text-xs font-bold uppercase tracking-wide bg-amber-400 hover:bg-amber-300 text-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Approve & Send Proposal' : 'Aprobar y enviar propuesta'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTeacherDecision('SUGGEST_CHANGES')}
                        className="h-9 px-4 rounded-full text-xs font-bold uppercase tracking-wide bg-white border border-neutral-300 hover:bg-neutral-100 text-neutral-900 cursor-pointer"
                      >
                        {isEn ? 'Propose Alternatives' : 'Proponer cambios'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTeacherDecision('DECLINE')}
                        className="h-9 px-3 rounded-full text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        {isEn ? 'Decline' : 'Rechazar'}
                      </button>
                    </>
                  )}

                  {selectedRequest.status === 'CONFIRMED' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setConfirmCalendarPushReq(selectedRequest)}
                        className="h-9 px-4 rounded-full text-xs font-bold bg-[#1F1A14] hover:bg-neutral-800 text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Sync to Google Calendar' : 'Sincronizar con Google Calendar'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await updatePrivateLessonStatus({
                            requestId: selectedRequest.id,
                            nextStatus: 'COMPLETED',
                            actor: 'teacher',
                            actorName: activeTeacher?.name || selectedRequest.teacherName,
                            note: isEn ? 'Program completed.' : 'Programa completado.',
                          });
                          setRequests(getPrivateLessonRequests());
                        }}
                        className="h-9 px-4 rounded-full text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                      >
                        {isEn ? 'Mark Completed' : 'Marcar como completada'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Audit History */}
              <div className="pt-2 border-t border-neutral-200 space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 font-mono flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{isEn ? 'History' : 'Historial'}</span>
                </div>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {selectedRequest.history.map((h) => (
                    <div key={h.id} className="text-[11px] text-neutral-700 flex justify-between gap-2">
                      <span>
                        <strong>{h.actorName}:</strong> {h.action}
                        {h.note ? ` — "${h.note}"` : ''}
                      </span>
                      <span className="text-[10px] text-neutral-400 shrink-0">
                        {new Date(h.timestamp).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mandatory User Confirmation Dialog before Teacher pushes Confirmed Lessons to Google Calendar */}
      {confirmCalendarPushReq && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-md w-full space-y-3 text-left shadow-2xl border border-neutral-200">
            <h4 className="text-sm font-bold text-neutral-900 uppercase tracking-wider font-mono">
              {isEn ? 'Confirm Google Calendar Sync' : 'Confirmar sincronización en Google Calendar'}
            </h4>
            <p className="text-xs text-neutral-700 leading-relaxed">
              {isEn
                ? `Create ${confirmCalendarPushReq.activeProposal.proposedSessions.length} confirmed lesson event(s) with ${confirmCalendarPushReq.studentName} on your Google Calendar?`
                : `¿Crear ${confirmCalendarPushReq.activeProposal.proposedSessions.length} evento(s) de clase confirmada con ${confirmCalendarPushReq.studentName} en tu Google Calendar?`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSyncingCalendar}
                onClick={() => setConfirmCalendarPushReq(null)}
                className="h-8 px-4 rounded-full text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-900 cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Cancelar'}
              </button>
              <button
                type="button"
                disabled={isSyncingCalendar}
                onClick={handleTeacherSyncConfirmedToGoogleCalendar}
                className="h-8 px-4 rounded-full text-xs font-bold bg-amber-400 hover:bg-amber-300 text-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isSyncingCalendar && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isEn ? 'Confirm & Create' : 'Confirmar y crear'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
