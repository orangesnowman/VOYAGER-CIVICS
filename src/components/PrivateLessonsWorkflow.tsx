import React, { useState, useEffect, useMemo } from 'react';
import {
  ChevronLeft,
  Check,
  Calendar,
  Clock,
  GraduationCap,
  Volume2,
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import {
  TeacherProfileConfig,
  StudentProfileSnapshot,
  PrivateLessonQuestionnaireData,
  PrivateProgramProposal,
  PrivateLessonRequest,
  PRIVATE_REQUEST_STATUS_LABELS,
  getTeacherProfiles,
  syncTeacherProfilesFromFirestore,
  getPrivateLessonRequests,
  syncPrivateLessonRequestsFromFirestore,
  generatePreliminaryPrivateProgram,
  createPrivateLessonRequest,
  studentRespondToProposal,
  finalizePrivateLessonPaymentAndStatus,
  buildPrivateQuestionnaireStepPrompt,
  buildProposalReviewVoicePrompt,
} from '../services/privateLessonsService';
import {
  createPrivateLessonCalendarEvent,
  isGoogleCalendarConnected,
} from '../services/googleCalendarService';
import { StripePaymentModal } from './StripePaymentModal';

export interface PrivateLessonsWorkflowProps {
  selectedLang: 'EN' | 'ES';
  studentSnapshot: StudentProfileSnapshot;
  onClose?: () => void;
  onAskVoyager?: (prompt: string) => void;
  onStopVoyagerAudio?: () => void;
  compactEmbedded?: boolean;
}

const WEEKDAY_OPTIONS: Array<{ value: number; en: string; es: string }> = [
  { value: 1, en: 'Mon', es: 'Lun' },
  { value: 2, en: 'Tue', es: 'Mar' },
  { value: 3, en: 'Wed', es: 'Mié' },
  { value: 4, en: 'Thu', es: 'Jue' },
  { value: 5, en: 'Fri', es: 'Vie' },
  { value: 6, en: 'Sat', es: 'Sáb' },
  { value: 0, en: 'Sun', es: 'Dom' },
];

const SKILL_OPTIONS: Array<{ id: string; en: string; es: string }> = [
  { id: 'speaking', en: 'Speaking & fluency', es: 'Expresión oral y fluidez' },
  { id: 'pronunciation', en: 'American pronunciation', es: 'Pronunciación americana' },
  { id: 'listening', en: 'Listening comprehension', es: 'Comprensión auditiva' },
  { id: 'vocabulary', en: 'Professional vocabulary', es: 'Vocabulario profesional' },
  { id: 'interviews', en: 'Job interviews & Q&A', es: 'Entrevistas y preguntas clave' },
  { id: 'confidence', en: 'Confidence & clarity', es: 'Confianza y claridad' },
];

export const PrivateLessonsWorkflow: React.FC<PrivateLessonsWorkflowProps> = ({
  selectedLang,
  studentSnapshot,
  onClose,
  onAskVoyager,
  onStopVoyagerAudio,
  compactEmbedded = false,
}) => {
  const isEn = selectedLang === 'EN';

  const [teachers, setTeachers] = useState<TeacherProfileConfig[]>(() => getTeacherProfiles());
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(() => getTeacherProfiles()[0]?.id || 'teacher-alejandra-francois');
  const [requests, setRequests] = useState<PrivateLessonRequest[]>(() => getPrivateLessonRequests());

  // Sub-views: 'requests' (existing proposals/status) or 'questionnaire' (new mission)
  const [viewMode, setViewMode] = useState<'requests' | 'questionnaire'>(() => {
    const existing = getPrivateLessonRequests().filter(
      (r) => r.studentId === studentSnapshot.studentId || r.studentEmail === studentSnapshot.studentEmail
    );
    return existing.length > 0 ? 'requests' : 'questionnaire';
  });

  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(() => {
    const existing = getPrivateLessonRequests().filter(
      (r) => r.studentId === studentSnapshot.studentId || r.studentEmail === studentSnapshot.studentEmail
    );
    return existing[0]?.id || null;
  });

  // Step-by-step conversational questionnaire (one category/question focus at a time)
  const [questionStep, setQuestionStep] = useState<0 | 1 | 2 | 3>(0); // 0=Academic, 1=Logistical, 2=Commercial, 3=Preliminary Program Preview
  const [isVoiceSpeaking, setIsVoiceSpeaking] = useState(false);

  const detectedTimeZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
    } catch {
      return 'America/New_York';
    }
  }, []);

  const defaultDeadlineISO = useMemo(() => {
    const d = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const [formData, setFormData] = useState<PrivateLessonQuestionnaireData>({
    mission: studentSnapshot.learningGoal || '',
    reasonForImprovement: '',
    targetSituations: '',
    skillsToImprove: ['speaking', 'pronunciation'],
    currentProficiency: studentSnapshot.estimatedCefrLevel || 'B1',
    expectedOutcome: '',
    hasDeadline: true,
    deadlineDate: defaultDeadlineISO,
    availableDays: [1],
    preferredStartTime: '19:00',
    timeZone: detectedTimeZone,
    scheduleFlexibility: 'moderate',
    preferredFrequency: isEn ? '1 lesson per week' : '1 clase por semana',
    weeklyIndependentPracticeHours: 2,
    budgetUsd: null,
    hasApplicableMembershipBenefits: studentSnapshot.membershipPlan !== 'FREE',
    applicablePrivateCreditsHours: 0,
  });

  const [preliminaryProgram, setPreliminaryProgram] = useState<PrivateProgramProposal | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);

  // Proposal negotiation & payment modals
  const [isRequestingModifications, setIsRequestingModifications] = useState(false);
  const [modificationText, setModificationText] = useState('');
  const [payingRequest, setPayingRequest] = useState<PrivateLessonRequest | null>(null);
  const [pendingCalendarConfirm, setPendingCalendarConfirm] = useState<{
    request: PrivateLessonRequest;
    paymentTxId: string;
    paidAmountUsd: number;
  } | null>(null);
  const [isSyncingCalendar, setIsSyncingCalendar] = useState(false);

  const selectedTeacher = useMemo(
    () => teachers.find((t) => t.id === selectedTeacherId) || teachers[0],
    [teachers, selectedTeacherId]
  );

  // Sync teachers and student requests live across dashboards
  useEffect(() => {
    let active = true;
    const refreshAll = async () => {
      const [syncedTeachers, syncedReqs] = await Promise.all([
        syncTeacherProfilesFromFirestore(),
        syncPrivateLessonRequestsFromFirestore({ studentId: studentSnapshot.studentId }),
      ]);
      if (!active) return;
      setTeachers(syncedTeachers);
      setRequests(syncedReqs);
    };
    void refreshAll();

    const handleTeacherUpdate = () => setTeachers(getTeacherProfiles());
    const handleRequestUpdate = () => setRequests(getPrivateLessonRequests());

    window.addEventListener('voyager_teacher_profiles_updated', handleTeacherUpdate);
    window.addEventListener('voyager_private_requests_updated', handleRequestUpdate);
    return () => {
      active = false;
      window.removeEventListener('voyager_teacher_profiles_updated', handleTeacherUpdate);
      window.removeEventListener('voyager_private_requests_updated', handleRequestUpdate);
    };
  }, [studentSnapshot.studentId]);

  const myRequests = useMemo(() => {
    return requests.filter(
      (r) =>
        r.studentId === studentSnapshot.studentId ||
        (studentSnapshot.studentEmail && r.studentEmail === studentSnapshot.studentEmail)
    );
  }, [requests, studentSnapshot.studentId, studentSnapshot.studentEmail]);

  const activeRequest = useMemo(() => {
    if (!myRequests.length) return null;
    return myRequests.find((r) => r.id === selectedRequestId) || myRequests[0];
  }, [myRequests, selectedRequestId]);

  const speakNonBillable = (prompt: string) => {
    onStopVoyagerAudio?.();
    if (typeof onAskVoyager === 'function') {
      setIsVoiceSpeaking(true);
      onAskVoyager(prompt);
    }
  };

  const handleStopVoice = () => {
    onStopVoyagerAudio?.();
    setIsVoiceSpeaking(false);
  };

  const handleOpenStepVoice = (step: 'academic' | 'logistical' | 'commercial' | 'review') => {
    if (!selectedTeacher) return;
    speakNonBillable(
      buildPrivateQuestionnaireStepPrompt({
        step,
        studentSnapshot,
        teacher: selectedTeacher,
        lang: selectedLang,
        currentMission: formData.mission,
      })
    );
  };

  const handleAdvanceToPreview = () => {
    if (!selectedTeacher) return;
    const normalizedMission =
      formData.mission.trim() ||
      (isEn ? 'Prepare for an important English milestone' : 'Prepararme para una meta importante en inglés');

    const normalizedForm: PrivateLessonQuestionnaireData = {
      ...formData,
      mission: normalizedMission,
    };
    setFormData(normalizedForm);

    const generated = generatePreliminaryPrivateProgram({
      questionnaire: normalizedForm,
      studentSnapshot,
      teacher: selectedTeacher,
    });
    setPreliminaryProgram(generated);
    setQuestionStep(3);
    speakNonBillable(
      buildPrivateQuestionnaireStepPrompt({
        step: 'review',
        studentSnapshot,
        teacher: selectedTeacher,
        lang: selectedLang,
        currentMission: normalizedMission,
      })
    );
  };

  const handleSubmitRequestToTeacher = async () => {
    if (!selectedTeacher || !preliminaryProgram || isSubmitting) return;
    setIsSubmitting(true);
    setFeedbackBanner(null);
    try {
      const created = await createPrivateLessonRequest({
        studentSnapshot,
        teacher: selectedTeacher,
        questionnaire: formData,
        preliminaryProgram,
      });
      setRequests(getPrivateLessonRequests());
      setSelectedRequestId(created.id);
      setViewMode('requests');
      setFeedbackBanner({
        type: 'success',
        text: isEn
          ? `Your preliminary learning program was sent to ${selectedTeacher.name} for review. No charge has been made.`
          : `Tu programa preliminar se envió a ${selectedTeacher.name} para su revisión. No se ha realizado ningún cobro.`,
      });
    } catch (err: any) {
      setFeedbackBanner({
        type: 'error',
        text: err?.message || (isEn ? 'Could not submit request.' : 'No se pudo enviar la solicitud.'),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAcceptProposal = async (reqItem: PrivateLessonRequest) => {
    setFeedbackBanner(null);
    const result = await studentRespondToProposal({
      requestId: reqItem.id,
      studentName: studentSnapshot.studentName,
      action: 'ACCEPT',
    });

    if (result.blockedReason) {
      setFeedbackBanner({ type: 'error', text: result.blockedReason });
      return;
    }

    if (!result.request) return;
    setRequests(getPrivateLessonRequests());

    if (result.request.status === 'PENDING_PAYMENT') {
      setPayingRequest(result.request);
    } else {
      // Zero additional investment (covered by credits)
      const gcalConnected = await isGoogleCalendarConnected();
      if (gcalConnected) {
        setPendingCalendarConfirm({
          request: result.request,
          paymentTxId: 'CREDITS-APPLIED',
          paidAmountUsd: 0,
        });
      } else {
        setFeedbackBanner({
          type: 'success',
          text: isEn
            ? 'Proposal confirmed using your credits. Google Calendar is not connected in this session, so teacher manual calendar confirmation applies.'
            : 'Propuesta confirmada usando tus créditos. Google Calendar no está conectado en esta sesión; se requiere confirmación manual de agenda por la docente.',
        });
      }
    }
  };

  const handleRequestModificationsSubmit = async (reqItem: PrivateLessonRequest) => {
    if (!modificationText.trim()) return;
    const res = await studentRespondToProposal({
      requestId: reqItem.id,
      studentName: studentSnapshot.studentName,
      action: 'REQUEST_MODIFICATIONS',
      note: modificationText.trim(),
    });
    if (res.request) {
      setRequests(getPrivateLessonRequests());
      setIsRequestingModifications(false);
      setModificationText('');
      setFeedbackBanner({
        type: 'info',
        text: isEn
          ? `Your modification request was sent to ${reqItem.teacherName}. Status updated to "In negotiation".`
          : `Tu solicitud de modificaciones fue enviada a ${reqItem.teacherName}. Estado actualizado a "En negociación".`,
      });
    }
  };

  const handleDeclineProposal = async (reqItem: PrivateLessonRequest) => {
    const res = await studentRespondToProposal({
      requestId: reqItem.id,
      studentName: studentSnapshot.studentName,
      action: 'DECLINE',
      note: isEn ? 'Declined by student.' : 'Rechazada por el estudiante.',
    });
    if (res.request) {
      setRequests(getPrivateLessonRequests());
      setFeedbackBanner({
        type: 'info',
        text: isEn
          ? 'Proposal declined. You can start a new personalized request anytime.'
          : 'Propuesta rechazada. Puedes iniciar una nueva solicitud personalizada cuando lo desees.',
      });
    }
  };

  const handlePaymentSuccess = async (receipt: any) => {
    if (!payingRequest) return;
    const txId = receipt?.receiptId || receipt?.transactionId || `VOY-PRIV-${Date.now().toString(36).toUpperCase()}`;
    const paidUsd = payingRequest.activeProposal.quotation.additionalInvestmentUsd;
    const reqTarget = payingRequest;
    setPayingRequest(null);

    const gcalConnected = await isGoogleCalendarConnected();
    if (gcalConnected) {
      // Workspace skill rule: explicit user confirmation dialog BEFORE mutating Google Calendar!
      setPendingCalendarConfirm({
        request: reqTarget,
        paymentTxId: txId,
        paidAmountUsd: paidUsd,
      });
    } else {
      await finalizePrivateLessonPaymentAndStatus({
        requestId: reqTarget.id,
        paymentTransactionId: txId,
        paidAmountUsd: paidUsd,
        calendarSyncStatus: 'requires_manual_calendar_sync',
        calendarSyncMessage: isEn
          ? 'Google Calendar is not connected in this browser session. Teacher will confirm calendar invites directly.'
          : 'Google Calendar no está conectado en esta sesión. La docente confirmará las invitaciones de calendario directamente.',
      });
      setRequests(getPrivateLessonRequests());
      setFeedbackBanner({
        type: 'success',
        text: isEn
          ? `Payment authorized ($${paidUsd.toFixed(2)} USD). Reservation confirmed; Google Calendar sync requires teacher connection.`
          : `Pago autorizado ($${paidUsd.toFixed(2)} USD). Reserva confirmada; la sincronización con Google Calendar requiere conexión docente.`,
      });
    }
  };

  const handleConfirmCalendarSyncMutation = async (shouldCreateGoogleEvents: boolean) => {
    if (!pendingCalendarConfirm) return;
    const { request: reqTarget, paymentTxId, paidAmountUsd } = pendingCalendarConfirm;
    setIsSyncingCalendar(true);
    try {
      const createdEventIds: string[] = [];
      let allSynced = false;
      let syncMsg = '';

      if (shouldCreateGoogleEvents) {
        let failures = 0;
        for (let i = 0; i < reqTarget.activeProposal.proposedSessions.length; i += 1) {
          const slot = reqTarget.activeProposal.proposedSessions[i];
          const ev = await createPrivateLessonCalendarEvent({
            summary: `USA Voyager Private Lesson (${i + 1}/${reqTarget.activeProposal.proposedSessions.length}) — ${reqTarget.teacherName}`,
            description: `Mission: ${reqTarget.questionnaire.mission}\nStudent: ${reqTarget.studentName}`,
            startISO: slot.startISO,
            endISO: slot.endISO,
            timeZone: slot.timeZone,
            attendeeEmail: reqTarget.studentEmail,
            preferredCalendarSummary: 'Voyager Student',
          });
          if (ev.success && ev.eventId) {
            createdEventIds.push(ev.eventId);
          } else {
            failures += 1;
            syncMsg = ev.reason || '';
          }
        }
        allSynced = failures === 0 && createdEventIds.length > 0;
        if (allSynced) {
          syncMsg = isEn
            ? `Synced ${createdEventIds.length} session(s) to Google Calendar.`
            : `Se sincronizaron ${createdEventIds.length} sesión(es) en Google Calendar.`;
        }
      } else {
        syncMsg = isEn
          ? 'Skipped Google Calendar creation by user choice. Reservation recorded in Voyager.'
          : 'Creación en Google Calendar omitida por decisión del usuario. Reserva registrada en Voyager.';
      }

      await finalizePrivateLessonPaymentAndStatus({
        requestId: reqTarget.id,
        paymentTransactionId: paymentTxId,
        paidAmountUsd,
        calendarSyncStatus: allSynced ? 'synced' : 'requires_manual_calendar_sync',
        calendarSyncMessage: syncMsg,
        googleCalendarEventIds: createdEventIds,
      });

      setRequests(getPrivateLessonRequests());
      setPendingCalendarConfirm(null);
      setFeedbackBanner({
        type: 'success',
        text: isEn
          ? `Reservation confirmed. ${syncMsg}`
          : `Reserva confirmada. ${syncMsg}`,
      });
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  const toggleDay = (dayVal: number) => {
    setFormData((prev) => {
      const exists = prev.availableDays.includes(dayVal);
      const next = exists
        ? prev.availableDays.filter((d) => d !== dayVal)
        : [...prev.availableDays, dayVal].sort((a, b) => a - b);
      return { ...prev, availableDays: next.length > 0 ? next : [dayVal] };
    });
  };

  const toggleSkill = (skillId: string) => {
    setFormData((prev) => {
      const exists = prev.skillsToImprove.includes(skillId);
      return {
        ...prev,
        skillsToImprove: exists
          ? prev.skillsToImprove.filter((s) => s !== skillId)
          : [...prev.skillsToImprove, skillId],
      };
    });
  };

  const formatWeekdayList = (days: number[]) =>
    days
      .map((d) => {
        const found = WEEKDAY_OPTIONS.find((w) => w.value === d);
        return found ? (isEn ? found.en : found.es) : '';
      })
      .filter(Boolean)
      .join(', ');

  return (
    <div className={`w-full text-left font-sans space-y-4 ${compactEmbedded ? '' : 'bg-white rounded-2xl p-4 sm:p-5'}`}>
      {/* Top Header & Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-dotted border-neutral-300">
        <div className="flex items-center gap-2.5 min-w-0">
          {onClose && (
            <button
              type="button"
              onClick={() => {
                handleStopVoice();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-800 hover:text-black font-mono cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2]" />
              <span>{isEn ? 'Back' : 'Volver'}</span>
            </button>
          )}
          <div className="min-w-0">
            <h4 className="text-sm sm:text-[15px] font-bold tracking-wider text-neutral-900 font-mono uppercase">
              {isEn ? 'Private Lessons with a Teacher' : 'Clases privadas con un docente'}
            </h4>
            <p className="text-xs text-neutral-600 font-normal">
              {isEn
                ? 'Accomplish your English mission combining human teacher guidance and independent Voyager practice.'
                : 'Alcanza tus objetivos con un programa personalizado que combina guía docente y práctica independiente con Voyager.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isVoiceSpeaking && (
            <button
              type="button"
              onClick={handleStopVoice}
              className="text-xs font-semibold text-[#0D224A] hover:underline underline-offset-2 cursor-pointer"
            >
              {isEn ? 'Stop audio' : 'Detener audio'}
            </button>
          )}
          {myRequests.length > 0 && (
            <div className="inline-flex items-center rounded-full bg-neutral-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('requests')}
                className={`px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                  viewMode === 'requests' ? 'bg-[#00FFFF] text-[#0D1E4A]' : 'text-neutral-700 hover:text-black'
                }`}
              >
                {isEn ? `My Proposals (${myRequests.length})` : `Mis Propuestas (${myRequests.length})`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('questionnaire');
                  setQuestionStep(0);
                }}
                className={`px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                  viewMode === 'questionnaire' ? 'bg-[#00FFFF] text-[#0D1E4A]' : 'text-neutral-700 hover:text-black'
                }`}
              >
                {isEn ? 'New Request' : 'Nueva Solicitud'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedbackBanner && (
        <div
          className={`p-3 rounded-xl text-xs flex items-start justify-between gap-2 ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              : feedbackBanner.type === 'error'
              ? 'bg-rose-50 border border-rose-200 text-rose-900'
              : 'bg-amber-50 border border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-neutral-500 hover:text-black font-bold cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Non-billable Reassurance */}
      <p className="text-[11px] text-neutral-600 font-normal">
        {isEn
          ? 'Exploring private lessons, completing this questionnaire, discussing quotations, and coordinating schedules never consume your monthly Voyager practice minutes.'
          : 'Explorar clases privadas, completar este cuestionario, revisar cotizaciones y coordinar horarios nunca consume tus minutos mensuales de práctica con Voyager.'}
      </p>

      {/* ───────────────────────────────────────────────────────────────────── */}
      {/* MODE A: INTERACTIVE STEP-BY-STEP QUESTIONNAIRE & PRELIMINARY PROGRAM  */}
      {/* ───────────────────────────────────────────────────────────────────── */}
      {viewMode === 'questionnaire' && selectedTeacher && (
        <div className="space-y-4">
          {/* Teacher Selector Card (Live Configurable Rate — Multi-teacher ready) */}
          <div className="p-3.5 rounded-xl bg-[#FEF9EE] border border-[#EADBB3] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-[#0D224A]" />
                <span className="text-xs font-bold uppercase tracking-wider text-neutral-900 font-mono">
                  {isEn ? 'Assigned Teacher' : 'Docente'}
                </span>
              </div>
              {teachers.length > 1 ? (
                <select
                  value={selectedTeacher.id}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  className="text-xs font-semibold bg-white border border-neutral-300 rounded-lg px-2.5 py-1 text-neutral-900 cursor-pointer"
                >
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} — ${t.hourlyRateUsd} USD/hr
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs font-semibold text-neutral-900">
                  {selectedTeacher.name} · ${selectedTeacher.hourlyRateUsd} USD/{isEn ? 'hr' : 'hora'}
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-700 leading-relaxed">
              {isEn ? selectedTeacher.qualificationsEn : selectedTeacher.qualificationsEs}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-600">
              <span>
                {isEn ? 'Time zone:' : 'Zona horaria:'} <strong>{selectedTeacher.timeZone}</strong> ·{' '}
                {selectedTeacher.googleCalendarConnected
                  ? (isEn ? 'Google Calendar availability connected' : 'Disponibilidad conectada con Google Calendar')
                  : (isEn ? 'Google Calendar not connected (teacher confirmation required)' : 'Google Calendar no conectado (requiere confirmación docente)')}
              </span>
              <button
                type="button"
                onClick={() =>
                  speakNonBillable(
                    isEn
                      ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]\n[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]\n[PRIVATE_LESSON_COORDINATION: TEACHER_INFO]\nBriefly tell the student about teacher ${selectedTeacher.name}: ${selectedTeacher.qualificationsEn}. Her configured private lesson rate is $${selectedTeacher.hourlyRateUsd} USD per hour, and her specialties include ${selectedTeacher.specialtiesEn.join(', ')}. Invite any follow-up questions without restarting their questionnaire.`
                      : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]\n[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]\n[PRIVATE_LESSON_COORDINATION: TEACHER_INFO]\nExplica brevemente al estudiante quién es la docente ${selectedTeacher.name}: ${selectedTeacher.qualificationsEs}. Su tarifa configurada es de $${selectedTeacher.hourlyRateUsd} USD por hora y sus especialidades incluyen ${selectedTeacher.specialtiesEs.join(', ')}. Invita a hacer preguntas de seguimiento sin reiniciar el cuestionario.`
                  )
                }
                className="inline-flex items-center gap-1 font-semibold text-[#0D224A] hover:underline underline-offset-2 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{isEn ? 'Ask Voyager about teacher' : 'Escuchar sobre la docente'}</span>
              </button>
            </div>
          </div>

          {/* Reused Student Profile Context (never ask student to repeat what Voyager already knows) */}
          <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 text-xs space-y-1">
            <div className="font-semibold text-neutral-900">
              {isEn ? 'Information already loaded from your Voyager profile:' : 'Información ya cargada de tu perfil Voyager:'}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-neutral-700">
              <span>{isEn ? 'Student:' : 'Estudiante:'} <strong>{studentSnapshot.studentName}</strong></span>
              <span>{isEn ? 'Estimated CEFR:' : 'Nivel estimado CEFR:'} <strong>{studentSnapshot.estimatedCefrLevel}</strong></span>
              <span>{isEn ? 'Membership:' : 'Membresía:'} <strong>{studentSnapshot.membershipPlan}</strong></span>
              {studentSnapshot.personalInterests && (
                <span>{isEn ? 'Interests:' : 'Intereses:'} <strong>{studentSnapshot.personalInterests}</strong></span>
              )}
            </div>
          </div>

          {/* Step Indicator */}
          <div className="flex items-center gap-2 text-xs font-semibold border-b border-neutral-200 pb-2">
            {[
              { idx: 0 as const, en: '1. Academic Mission', es: '1. Misión Académica' },
              { idx: 1 as const, en: '2. Schedule & Logistics', es: '2. Horarios y Logística' },
              { idx: 2 as const, en: '3. Budget & Benefits', es: '3. Presupuesto y Beneficios' },
              { idx: 3 as const, en: '4. Preliminary Program', es: '4. Programa Preliminar' },
            ].map((st) => (
              <button
                key={st.idx}
                type="button"
                onClick={() => {
                  if (st.idx === 3) {
                    handleAdvanceToPreview();
                  } else {
                    setQuestionStep(st.idx);
                  }
                }}
                className={`pb-1 border-b-2 transition-colors cursor-pointer ${
                  questionStep === st.idx
                    ? 'border-[#0D224A] text-[#0D224A]'
                    : 'border-transparent text-neutral-500 hover:text-neutral-800'
                }`}
              >
                {isEn ? st.en : st.es}
              </button>
            ))}
          </div>

          {/* STEP 0: ACADEMIC INFORMATION */}
          {questionStep === 0 && (
            <div className="space-y-3 animate-fade-in">
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-neutral-900 font-mono">
                  {isEn ? 'Academic Information' : 'Información Académica'}
                </h5>
                <button
                  type="button"
                  onClick={() => handleOpenStepVoice('academic')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D224A] hover:underline underline-offset-2 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Guide me by voice' : 'Guiarme por voz'}</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-800 mb-1">
                  {isEn
                    ? 'What is your primary mission? (e.g., job interview in English in one month)'
                    : '¿Cuál es tu misión principal? (ej. entrevista de trabajo en inglés en un mes)'}
                </label>
                <input
                  type="text"
                  value={formData.mission}
                  onChange={(e) => setFormData((prev) => ({ ...prev, mission: e.target.value }))}
                  placeholder={
                    isEn
                      ? 'e.g., Job interview in English in 1 month for a project manager role'
                      : 'ej., Entrevista de trabajo en inglés en aproximadamente un mes'
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:border-neutral-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 mb-1">
                    {isEn ? 'Why do you need to improve your English now?' : '¿Por qué necesitas mejorar tu inglés ahora?'}
                  </label>
                  <input
                    type="text"
                    value={formData.reasonForImprovement}
                    onChange={(e) => setFormData((prev) => ({ ...prev, reasonForImprovement: e.target.value }))}
                    placeholder={isEn ? 'Career growth, promotion, relocation...' : 'Oportunidad laboral, ascenso, mudanza...'}
                    className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:border-neutral-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 mb-1">
                    {isEn ? 'Specific situations to prepare for' : 'Situaciones específicas que debes preparar'}
                  </label>
                  <input
                    type="text"
                    value={formData.targetSituations}
                    onChange={(e) => setFormData((prev) => ({ ...prev, targetSituations: e.target.value }))}
                    placeholder={isEn ? 'Behavioral questions, technical Q&A...' : 'Preguntas técnicas, presentación personal...'}
                    className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:border-neutral-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-800 mb-1.5">
                  {isEn ? 'Skills to focus on:' : 'Habilidades a fortalecer:'}
                </label>
                <div className="flex flex-wrap gap-2">
                  {SKILL_OPTIONS.map((sk) => {
                    const active = formData.skillsToImprove.includes(sk.id);
                    return (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() => toggleSkill(sk.id)}
                        className={`px-3 py-1 rounded-full text-xs border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1F1A14] text-white border-[#1F1A14] font-semibold'
                            : 'bg-white text-neutral-800 border-neutral-300 hover:border-neutral-600'
                        }`}
                      >
                        {isEn ? sk.en : sk.es}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-800 mb-1">
                  {isEn ? 'What realistic outcome do you hope to achieve?' : '¿Qué resultado esperas lograr?'}
                </label>
                <input
                  type="text"
                  value={formData.expectedOutcome}
                  onChange={(e) => setFormData((prev) => ({ ...prev, expectedOutcome: e.target.value }))}
                  placeholder={
                    isEn
                      ? 'Answer interview questions clearly and confidently'
                      : 'Responder preguntas de entrevista con seguridad y claridad'
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:border-neutral-700"
                />
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setQuestionStep(1);
                    handleOpenStepVoice('logistical');
                  }}
                  className="h-8 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-[#FFFF00] hover:bg-[#E6E600] text-black transition-colors cursor-pointer"
                >
                  {isEn ? 'Next: Schedule' : 'Siguiente: Horarios'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 1: LOGISTICAL INFORMATION */}
          {questionStep === 1 && (
            <div className="space-y-3 animate-fade-in">
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-neutral-900 font-mono">
                  {isEn ? 'Logistical Information' : 'Información Logística'}
                </h5>
                <button
                  type="button"
                  onClick={() => handleOpenStepVoice('logistical')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D224A] hover:underline underline-offset-2 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Guide me by voice' : 'Guiarme por voz'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-neutral-800 mb-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.hasDeadline}
                      onChange={(e) => setFormData((prev) => ({ ...prev, hasDeadline: e.target.checked }))}
                    />
                    <span>{isEn ? 'I have a specific target date / deadline' : 'Tengo una fecha límite específica'}</span>
                  </label>
                  {formData.hasDeadline && (
                    <input
                      type="date"
                      value={formData.deadlineDate || ''}
                      onChange={(e) => setFormData((prev) => ({ ...prev, deadlineDate: e.target.value }))}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-800 mb-1">
                    {isEn ? 'Your Time Zone' : 'Tu Zona Horaria'}
                  </label>
                  <input
                    type="text"
                    value={formData.timeZone}
                    onChange={(e) => setFormData((prev) => ({ ...prev, timeZone: e.target.value }))}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-800 mb-1.5">
                  {isEn ? 'Days you are available:' : 'Días en que tienes disponibilidad:'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAY_OPTIONS.map((day) => {
                    const active = formData.availableDays.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() => toggleDay(day.value)}
                        className={`px-3 py-1.5 rounded-lg text-xs border font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#00FFFF] text-[#0D1E4A] border-[#0D1E4A]'
                            : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-600'
                        }`}
                      >
                        {isEn ? day.en : day.es}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 mb-1">
                    {isEn ? 'Preferred Start Time' : 'Hora preferida'}
                  </label>
                  <input
                    type="time"
                    value={formData.preferredStartTime}
                    onChange={(e) => setFormData((prev) => ({ ...prev, preferredStartTime: e.target.value }))}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-800 mb-1">
                    {isEn ? 'Schedule Flexibility' : 'Flexibilidad de horario'}
                  </label>
                  <select
                    value={formData.scheduleFlexibility}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        scheduleFlexibility: e.target.value as 'strict' | 'moderate' | 'flexible',
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900 cursor-pointer"
                  >
                    <option value="strict">{isEn ? 'Fixed day/time only' : 'Solo ese día y horario'}</option>
                    <option value="moderate">{isEn ? 'Some flexibility' : 'Flexibilidad moderada'}</option>
                    <option value="flexible">{isEn ? 'Very flexible' : 'Muy flexible'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-800 mb-1">
                    {isEn ? 'Independent Voyager practice (hrs/wk)' : 'Práctica independiente Voyager (h/sem)'}
                  </label>
                  <select
                    value={formData.weeklyIndependentPracticeHours}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, weeklyIndependentPracticeHours: Number(e.target.value) }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900 cursor-pointer"
                  >
                    <option value={1}>1 {isEn ? 'hr/week' : 'h/sem'}</option>
                    <option value={2}>2 {isEn ? 'hrs/week' : 'h/sem'}</option>
                    <option value={3}>3 {isEn ? 'hrs/week' : 'h/sem'}</option>
                    <option value={5}>5 {isEn ? 'hrs/week' : 'h/sem'}</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setQuestionStep(0)}
                  className="h-8 px-4 rounded-full text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-900 cursor-pointer"
                >
                  {isEn ? 'Back' : 'Atrás'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuestionStep(2);
                    handleOpenStepVoice('commercial');
                  }}
                  className="h-8 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-amber-400 hover:bg-amber-300 text-black transition-colors cursor-pointer"
                >
                  {isEn ? 'Next: Budget & Benefits' : 'Siguiente: Presupuesto'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: COMMERCIAL INFORMATION */}
          {questionStep === 2 && (
            <div className="space-y-3 animate-fade-in">
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-neutral-900 font-mono">
                  {isEn ? 'Commercial & Membership Benefits' : 'Presupuesto y Beneficios de Membresía'}
                </h5>
                <button
                  type="button"
                  onClick={() => handleOpenStepVoice('commercial')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D224A] hover:underline underline-offset-2 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Guide me by voice' : 'Guiarme por voz'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 mb-1">
                    {isEn ? 'Target Budget (USD, optional)' : 'Presupuesto estimado (USD, opcional)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={5}
                    value={formData.budgetUsd ?? ''}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        budgetUsd: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    placeholder={isEn ? 'e.g., 140' : 'ej., 140'}
                    className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-800 mb-1">
                    {isEn ? 'Available Private Teacher Credits (hours)' : 'Créditos de horas privadas disponibles'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={1}
                    value={formData.applicablePrivateCreditsHours}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        applicablePrivateCreditsHours: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-900"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 text-xs text-neutral-700 space-y-1">
                <div>
                  <strong>{selectedTeacher.name}</strong>: ${selectedTeacher.hourlyRateUsd} USD/{isEn ? 'hour' : 'hora'} ({isEn ? 'configured teacher rate' : 'tarifa configurada por la docente'}).
                </div>
                <div>
                  {isEn
                    ? `Current membership: ${studentSnapshot.membershipPlan}. Monthly Voyager practice minutes are separate from 1-on-1 private teacher hours; included private credits are never double-charged.`
                    : `Membresía actual: ${studentSnapshot.membershipPlan}. Los minutos mensuales de Voyager son independientes de las horas privadas 1-a-1; nunca se cobra dos veces por beneficios incluidos.`}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setQuestionStep(1)}
                  className="h-8 px-4 rounded-full text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-900 cursor-pointer"
                >
                  {isEn ? 'Back' : 'Atrás'}
                </button>
                <button
                  type="button"
                  onClick={handleAdvanceToPreview}
                  className="h-8 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-amber-400 hover:bg-amber-300 text-black transition-colors cursor-pointer"
                >
                  {isEn ? 'Generate Preliminary Program' : 'Generar Programa Preliminar'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: PRELIMINARY PERSONALIZED PROGRAM & QUOTATION */}
          {questionStep === 3 && preliminaryProgram && (
            <div className="space-y-4 animate-fade-in">
              <div className="p-4 rounded-xl bg-[#FEF9EE] border border-[#EADBB3] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-sm font-bold text-neutral-900 font-mono uppercase tracking-wider">
                    {isEn ? 'Preliminary Personalized Program' : 'Programa Personalizado Preliminar'}
                  </h5>
                  <span className="text-[11px] font-semibold text-amber-900">
                    {isEn ? 'Preliminary until teacher approval' : 'Preliminar hasta aprobación docente'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-neutral-500 block">{isEn ? 'Mission' : 'Misión'}</span>
                    <strong className="text-neutral-900">{formData.mission}</strong>
                  </div>
                  <div>
                    <span className="text-neutral-500 block">{isEn ? 'Estimated Level / Deadline' : 'Nivel estimado / Fecha límite'}</span>
                    <strong className="text-neutral-900">
                      {studentSnapshot.estimatedCefrLevel} ·{' '}
                      {formData.hasDeadline && formData.deadlineDate ? formData.deadlineDate : (isEn ? 'Flexible' : 'Flexible')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-neutral-500 block">{isEn ? 'Recommended Private Lessons' : 'Clases privadas recomendadas'}</span>
                    <strong className="text-neutral-900">
                      {preliminaryProgram.lessonCount} × {preliminaryProgram.lessonDurationMinutes} min ({preliminaryProgram.quotation.totalPrivateHours}h)
                    </strong>
                  </div>
                  <div>
                    <span className="text-neutral-500 block">{isEn ? 'Teacher & Availability' : 'Docente y disponibilidad'}</span>
                    <strong className="text-neutral-900">{selectedTeacher.name}</strong>
                    <span className="block text-[11px] text-neutral-600">
                      {preliminaryProgram.availabilityCheck.verifiedViaGoogleCalendar
                        ? (isEn ? 'Checked against Google Calendar free/busy' : 'Verificado con disponibilidad de Google Calendar')
                        : (isEn ? 'Google Calendar not connected — teacher confirmation required' : 'Google Calendar no conectado — requiere confirmación docente')}
                    </span>
                  </div>
                </div>

                {/* Proposed Dates */}
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-neutral-900">
                    {isEn ? 'Proposed Dates & Times' : 'Fechas y horarios propuestos'} ({formatWeekdayList(formData.availableDays)} · {formData.timeZone})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {preliminaryProgram.proposedSessions.map((slot, idx) => {
                      const isConflict = slot.availabilityStatus.startsWith('conflict_');
                      return (
                        <div
                          key={slot.id}
                          className={`px-3 py-2 rounded-lg text-xs border flex items-center justify-between gap-2 ${
                            isConflict ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-white border-neutral-200 text-neutral-900'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                            <span>
                              #{idx + 1}: <strong>{slot.dateISO}</strong> · {slot.startTime}–{slot.endTime}
                            </span>
                          </div>
                          <span className="text-[10px] font-semibold">
                            {isConflict
                              ? (isEn ? 'Needs adjustment' : 'Requiere ajuste')
                              : slot.availabilityStatus === 'available_verified'
                              ? (isEn ? 'Open (Calendar)' : 'Disponible')
                              : (isEn ? 'Pending teacher' : 'Confirmar docente')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {preliminaryProgram.availabilityCheck.suggestedAlternatives.length > 0 && (
                    <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                      <strong>{isEn ? 'Suggested open alternatives:' : 'Alternativas disponibles sugeridas:'}</strong>{' '}
                      {preliminaryProgram.availabilityCheck.suggestedAlternatives
                        .map((a) => `${a.dateISO} ${a.startTime} (${a.timeZone})`)
                        .join(' · ')}
                    </div>
                  )}
                </div>

                {/* Independent Practice with Voyager */}
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-neutral-900">
                    {isEn ? 'Recommended Independent Practice with Voyager' : 'Práctica independiente recomendada con Voyager'} ({preliminaryProgram.quotation.voyagerPracticeHoursRecommended}h)
                  </div>
                  <ul className="space-y-1 text-xs text-neutral-800">
                    {preliminaryProgram.independentPracticeRecommendations.map((rec) => (
                      <li key={rec.id} className="flex items-start gap-1.5">
                        <Check className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                        <span>
                          <strong>{isEn ? rec.titleEn : rec.titleEs}:</strong>{' '}
                          {isEn ? rec.descriptionEn : rec.descriptionEs}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Clear Preliminary Quotation Breakdown */}
                <div className="p-3 rounded-xl bg-white border border-neutral-200 text-xs space-y-1.5">
                  <div className="font-bold text-neutral-900 uppercase tracking-wider font-mono text-[11px]">
                    {isEn ? 'Preliminary Quotation Breakdown' : 'Desglose de Cotización Preliminar'}
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-600">{isEn ? 'Included private lesson credits:' : 'Horas privadas incluidas (créditos):'}</span>
                    <span className="font-semibold text-neutral-900">{preliminaryProgram.quotation.includedPrivateHours}h</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-600">
                      {isEn ? 'Additional paid private hours:' : 'Horas privadas adicionales:'} ({preliminaryProgram.quotation.additionalPaidHours}h × ${preliminaryProgram.quotation.teacherHourlyRateUsd} USD)
                    </span>
                    <span className="font-semibold text-neutral-900">${preliminaryProgram.quotation.additionalInvestmentUsd.toFixed(2)} USD</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-600">{isEn ? 'Independent practice with Voyager:' : 'Práctica independiente con Voyager:'}</span>
                    <span className="font-semibold text-neutral-900">
                      {preliminaryProgram.quotation.voyagerPracticeHoursRecommended}h ({isEn ? 'via membership' : 'según tu membresía'})
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-dotted border-neutral-300 flex justify-between text-sm font-bold text-neutral-900">
                    <span>{isEn ? 'Estimated Total Additional Investment:' : 'Inversión adicional total estimada:'}</span>
                    <span>${preliminaryProgram.quotation.additionalInvestmentUsd.toFixed(2)} USD</span>
                  </div>
                  <p className="text-[11px] text-neutral-600 pt-1">
                    {isEn ? preliminaryProgram.quotation.membershipBenefitNoteEn : preliminaryProgram.quotation.membershipBenefitNoteEs}
                  </p>
                </div>

                <p className="text-[11px] text-neutral-600">
                  {isEn
                    ? 'Note: Voyager designs realistic preparation programs tailored to your mission, schedule, and budget, without guaranteeing a specific CEFR level within a fixed timeframe. Final schedule and quotation require teacher approval.'
                    : 'Nota: Voyager diseña programas realistas adaptados a tu misión, tiempo y presupuesto, sin garantizar un nivel específico en un plazo determinado. El horario y la cotización final requieren aprobación de la docente.'}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setQuestionStep(2)}
                  className="h-8 px-4 rounded-full text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-900 cursor-pointer"
                >
                  {isEn ? 'Adjust Answers' : 'Ajustar Respuestas'}
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleSubmitRequestToTeacher}
                  className="h-9 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-black transition-colors cursor-pointer"
                >
                  {isSubmitting
                    ? (isEn ? 'Sending...' : 'Enviando...')
                    : (isEn ? `Submit to ${selectedTeacher.name}` : `Enviar a ${selectedTeacher.name}`)}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────────────── */}
      {/* MODE B: SYNCHRONIZED REQUESTS & "TU PROPUESTA PERSONALIZADA" VIEW     */}
      {/* ───────────────────────────────────────────────────────────────────── */}
      {viewMode === 'requests' && activeRequest && (
        <div className="space-y-4 animate-fade-in">
          {myRequests.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {myRequests.map((reqItem) => (
                <button
                  key={reqItem.id}
                  type="button"
                  onClick={() => setSelectedRequestId(reqItem.id)}
                  className={`px-3 py-1 rounded-full text-xs border transition-colors cursor-pointer ${
                    reqItem.id === activeRequest.id
                      ? 'bg-[#1F1A14] text-white border-[#1F1A14] font-semibold'
                      : 'bg-white text-neutral-800 border-neutral-300 hover:border-neutral-600'
                  }`}
                >
                  {reqItem.questionnaire.mission.slice(0, 32)} ·{' '}
                  {PRIVATE_REQUEST_STATUS_LABELS[reqItem.status][selectedLang]}
                </button>
              ))}
            </div>
          )}

          {/* Main "Tu propuesta personalizada" Container */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#FEF9EE] border border-[#EADBB3] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-dotted border-neutral-400">
              <div>
                <h5 className="text-sm sm:text-base font-bold text-neutral-900 font-mono uppercase tracking-wider">
                  {isEn ? 'Your Personalized Proposal' : 'Tu propuesta personalizada'}
                </h5>
                <div className="text-xs text-neutral-700 mt-0.5">
                  {isEn ? 'Teacher:' : 'Docente:'} <strong>{activeRequest.teacherName}</strong> ·{' '}
                  {isEn ? 'Status:' : 'Estado:'}{' '}
                  <strong className="text-[#0D224A]">
                    {PRIVATE_REQUEST_STATUS_LABELS[activeRequest.status][selectedLang]}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                onClick={() => speakNonBillable(buildProposalReviewVoicePrompt(activeRequest, selectedLang))}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D224A] hover:underline underline-offset-2 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{isEn ? 'Hear Voyager explain proposal' : 'Escuchar explicación de Voyager'}</span>
              </button>
            </div>

            {/* Required Proposal Fields (Req 15) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-neutral-500 block">{isEn ? 'Student Mission' : 'Misión del estudiante'}</span>
                <strong className="text-neutral-900">{activeRequest.questionnaire.mission}</strong>
              </div>
              <div>
                <span className="text-neutral-500 block">{isEn ? 'Program Duration' : 'Duración del programa'}</span>
                <strong className="text-neutral-900">
                  {isEn
                    ? activeRequest.activeProposal.programDurationLabelEn
                    : activeRequest.activeProposal.programDurationLabelEs}
                </strong>
              </div>
              <div>
                <span className="text-neutral-500 block">{isEn ? 'Private Lessons' : 'Clases privadas'}</span>
                <strong className="text-neutral-900">
                  {activeRequest.activeProposal.lessonCount}{' '}
                  {isEn ? 'lessons' : 'clases'} × {activeRequest.activeProposal.lessonDurationMinutes} min (
                  {activeRequest.activeProposal.quotation.totalPrivateHours}h)
                </strong>
              </div>
              <div>
                <span className="text-neutral-500 block">{isEn ? 'Total Additional Investment' : 'Inversión adicional total'}</span>
                <strong className="text-neutral-900 text-sm">
                  ${activeRequest.activeProposal.quotation.additionalInvestmentUsd.toFixed(2)} USD
                </strong>
                {activeRequest.activeProposal.quotation.isPreliminary && (
                  <span className="block text-[11px] text-amber-800">
                    {isEn ? '(Preliminary — awaiting teacher approval)' : '(Preliminar — en espera de aprobación docente)'}
                  </span>
                )}
              </div>
            </div>

            {/* Learning Objectives */}
            <div className="space-y-1 text-xs">
              <div className="font-bold text-neutral-900">{isEn ? 'Learning Objectives' : 'Objetivos de aprendizaje'}</div>
              <ul className="space-y-1 text-neutral-800">
                {(isEn
                  ? activeRequest.activeProposal.learningObjectivesEn
                  : activeRequest.activeProposal.learningObjectivesEs
                ).map((obj, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                    <span>{obj}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Proposed Dates & Times */}
            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-neutral-900">
                {isEn ? 'Proposed Dates & Times' : 'Fechas y horarios propuestos'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeRequest.activeProposal.proposedSessions.map((slot, idx) => (
                  <div
                    key={slot.id}
                    className="px-3 py-2 rounded-lg bg-white border border-neutral-200 flex items-center justify-between gap-2"
                  >
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-neutral-500" />
                      <strong>#{idx + 1}</strong> {slot.dateISO} · {slot.startTime}–{slot.endTime} ({slot.timeZone})
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Independent Practice Recommendations */}
            <div className="space-y-1 text-xs">
              <div className="font-bold text-neutral-900">
                {isEn ? 'Independent Practice Recommendations with Voyager' : 'Recomendaciones de práctica independiente con Voyager'}
              </div>
              <ul className="space-y-1 text-neutral-800">
                {activeRequest.activeProposal.independentPracticeRecommendations.map((rec) => (
                  <li key={rec.id}>
                    • <strong>{isEn ? rec.titleEn : rec.titleEs}:</strong>{' '}
                    {isEn ? rec.descriptionEn : rec.descriptionEs}
                  </li>
                ))}
              </ul>
            </div>

            {/* Membership Benefits & Teacher Academic Notes */}
            <div className="p-3 rounded-xl bg-white border border-neutral-200 text-xs space-y-1">
              <div>
                <strong>{isEn ? 'Applicable Membership Benefits:' : 'Beneficios de membresía aplicables:'}</strong>{' '}
                {isEn
                  ? activeRequest.activeProposal.quotation.membershipBenefitNoteEn
                  : activeRequest.activeProposal.quotation.membershipBenefitNoteEs}
              </div>
              {activeRequest.activeProposal.teacherAcademicNotes && (
                <div>
                  <strong>{isEn ? `Notes from ${activeRequest.teacherName}:` : `Notas de ${activeRequest.teacherName}:`}</strong>{' '}
                  {activeRequest.activeProposal.teacherAcademicNotes}
                </div>
              )}
              {activeRequest.calendarSyncMessage && (
                <div className="text-neutral-600 pt-1">
                  <strong>{isEn ? 'Calendar Status:' : 'Estado de calendario:'}</strong> {activeRequest.calendarSyncMessage}
                </div>
              )}
            </div>

            {/* Exact 3 Student Proposal Actions (only enabled when teacher proposal is available or in negotiation) */}
            {(activeRequest.status === 'PROPOSAL_AVAILABLE' || activeRequest.status === 'IN_NEGOTIATION') && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleAcceptProposal(activeRequest)}
                    className="h-9 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-amber-400 hover:bg-amber-300 text-black transition-colors cursor-pointer"
                  >
                    {isEn ? 'Accept proposal' : 'Aceptar propuesta'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsRequestingModifications((prev) => !prev)}
                    className="h-9 px-4 rounded-full text-xs font-bold uppercase tracking-wide bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-900 transition-colors cursor-pointer"
                  >
                    {isEn ? 'Request modifications' : 'Solicitar modificaciones'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeclineProposal(activeRequest)}
                    className="h-9 px-4 rounded-full text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    {isEn ? 'Decline proposal' : 'Rechazar propuesta'}
                  </button>
                </div>

                {isRequestingModifications && (
                  <div className="p-3 rounded-xl bg-white border border-neutral-300 space-y-2 animate-fade-in">
                    <label className="block text-xs font-semibold text-neutral-800">
                      {isEn
                        ? `What adjustments would you like to propose to ${activeRequest.teacherName}?`
                        : `¿Qué modificaciones deseas solicitar a ${activeRequest.teacherName}?`}
                    </label>
                    <textarea
                      rows={2}
                      value={modificationText}
                      onChange={(e) => setModificationText(e.target.value)}
                      placeholder={
                        isEn
                          ? 'e.g., Could we move the third Monday session to Tuesday at 7:00 PM?'
                          : 'ej., ¿Podríamos mover la tercera sesión del lunes al martes a las 7:00 PM?'
                      }
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg text-neutral-900"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRequestModificationsSubmit(activeRequest)}
                        className="h-8 px-4 rounded-full text-xs font-bold bg-[#1F1A14] text-white cursor-pointer"
                      >
                        {isEn ? 'Send Modification Request' : 'Enviar solicitud'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsRequestingModifications(false)}
                        className="h-8 px-3 text-xs text-neutral-600 cursor-pointer"
                      >
                        {isEn ? 'Cancel' : 'Cancelar'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeRequest.status === 'PENDING_PAYMENT' && !activeRequest.paymentTransactionId && (
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPayingRequest(activeRequest)}
                  className="h-9 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-amber-400 hover:bg-amber-300 text-black transition-colors cursor-pointer"
                >
                  {isEn
                    ? `Proceed to Payment ($${activeRequest.activeProposal.quotation.additionalInvestmentUsd.toFixed(2)} USD)`
                    : `Completar pago ($${activeRequest.activeProposal.quotation.additionalInvestmentUsd.toFixed(2)} USD)`}
                </button>
              </div>
            )}

            {activeRequest.status === 'IN_TEACHER_REVIEW' && (
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                {isEn
                  ? `Your briefing is currently under review by ${activeRequest.teacherName}. Once approved, you will be able to accept, negotiate, or decline the final proposal here.`
                  : `Tu solicitud está actualmente en revisión por ${activeRequest.teacherName}. En cuanto la apruebe o ajuste, podrás aceptar, negociar o rechazar la propuesta aquí.`}
              </p>
            )}

            {/* Preserved Proposal & Negotiation History */}
            <div className="pt-2 border-t border-dotted border-neutral-300 space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-600 font-mono flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{isEn ? 'Proposal & Approval History' : 'Historial de propuestas y aprobaciones'}</span>
              </div>
              <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                {activeRequest.history.map((h) => (
                  <div key={h.id} className="text-[11px] text-neutral-700 flex items-start justify-between gap-2">
                    <span>
                      <strong>{h.actorName}:</strong> {h.action}
                      {h.note ? ` — "${h.note}"` : ''}
                    </span>
                    <span className="text-[10px] text-neutral-500 shrink-0">
                      {new Date(h.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Existing Stripe Payment Modal Reused for Approved Private Proposals */}
      {payingRequest && (
        <StripePaymentModal
          isOpen={true}
          onClose={() => setPayingRequest(null)}
          selectedLang={selectedLang}
          itemType="private_program"
          customItem={{
            title: isEn
              ? `Private Program with ${payingRequest.teacherName} (${payingRequest.activeProposal.lessonCount} lessons)`
              : `Programa Privado con ${payingRequest.teacherName} (${payingRequest.activeProposal.lessonCount} clases)`,
            description: payingRequest.questionnaire.mission,
            priceAmountUsd: payingRequest.activeProposal.quotation.additionalInvestmentUsd,
          }}
          currentPlan={studentSnapshot.membershipPlan}
          initialName={studentSnapshot.studentName}
          initialEmail={studentSnapshot.studentEmail}
          initialDate={payingRequest.activeProposal.proposedSessions[0]?.dateISO || ''}
          initialTime={payingRequest.activeProposal.proposedSessions[0]?.startTime || '19:00'}
          onPaymentSuccess={handlePaymentSuccess}
        />
      )}

      {/* Mandatory User Confirmation Dialog before Google Calendar Event Creation */}
      {pendingCalendarConfirm && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-md w-full space-y-3 text-left shadow-2xl border border-neutral-200">
            <h4 className="text-sm font-bold text-neutral-900 uppercase tracking-wider font-mono">
              {isEn ? 'Confirm Google Calendar Reservations' : 'Confirmar eventos en Google Calendar'}
            </h4>
            <p className="text-xs text-neutral-700 leading-relaxed">
              {isEn
                ? `Do you want Voyager to add ${pendingCalendarConfirm.request.activeProposal.proposedSessions.length} confirmed private lesson event(s) with ${pendingCalendarConfirm.request.teacherName} to your Google Calendar?`
                : `¿Deseas que Voyager agregue ${pendingCalendarConfirm.request.activeProposal.proposedSessions.length} evento(s) de clase privada confirmada con ${pendingCalendarConfirm.request.teacherName} a tu Google Calendar?`}
            </p>
            <ul className="text-xs text-neutral-800 space-y-1 bg-neutral-50 p-2.5 rounded-lg border border-neutral-200">
              {pendingCalendarConfirm.request.activeProposal.proposedSessions.map((s, idx) => (
                <li key={s.id}>
                  #{idx + 1}: {s.dateISO} · {s.startTime}–{s.endTime} ({s.timeZone})
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSyncingCalendar}
                onClick={() => handleConfirmCalendarSyncMutation(false)}
                className="h-8 px-4 rounded-full text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-900 cursor-pointer"
              >
                {isEn ? 'Skip Calendar' : 'Omitir calendario'}
              </button>
              <button
                type="button"
                disabled={isSyncingCalendar}
                onClick={() => handleConfirmCalendarSyncMutation(true)}
                className="h-8 px-4 rounded-full text-xs font-bold bg-[#FFFF00] hover:bg-[#E6E600] text-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isSyncingCalendar && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isEn ? 'Confirm & Add Events' : 'Confirmar y agregar'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
