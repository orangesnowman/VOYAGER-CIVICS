import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Info,
  Maximize2,
  Printer,
  Volume2,
} from 'lucide-react';
import {
  calculateCustomMembershipPrice,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
} from '../config/membershipPricingConfig';
import {
  CustomMembershipUpdateDetail,
  VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT,
} from '../services/customMembershipStore';
import {
  acceptCommercialProposal,
  CommercialRequirementsAgreements,
  CommercialScheduleStatus,
  evaluateAndRecordCommercialSchedule,
  formatNegotiatedBenefitsList,
  getApproverRoleLabel,
  getTeacherWeeklySlotPreview,
  hasActiveProposalCondition,
  MembershipCalculatorResetDetail,
  ProposalApproverRole,
  readCommercialAgreements,
  saveProposalPendingApproval,
  ScheduleCoordinationOutcome,
  syncSelectionIntoCommercialAgreements,
  TeacherWeeklySlotPreview,
  VOYAGER_COMMERCIAL_AGREEMENTS_EVENT,
  VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT,
} from '../services/commercialNegotiationService';
import { GRADE_SKILL_COLORS } from './GradeBreakdownDonutChart';

interface RequirementsAgreementsBubbleProps {
  selectedLang: 'EN' | 'ES';
  onAskVoyager?: (prompt: string) => void;
  onStopVoyagerAudio?: () => void;
  embeddedInTab?: boolean;
  standaloneLetterhead?: boolean;
  onProceedToPayment?: () => void;
}

interface AgreementChartSegment {
  id: 'voyager' | 'private' | 'group' | 'lessons';
  label: string;
  valueText: string;
  fullTitle: string;
  count: number;
  color: string;
}

function stripTrailingZeroDecimals(formatted: string): string {
  return formatted.replace(/\.00\b/g, '');
}

function formatHrs(count: number): string {
  return `${count} ${count === 1 ? 'hr' : 'hrs'}`;
}

function formatShortDate(isoDate: string | undefined, isEn: boolean): string {
  const d = isoDate ? new Date(isoDate) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(isEn ? 'en-US' : 'es-MX', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatExpiryDate(isoDate: string | undefined, isEn: boolean): string {
  const d = isoDate ? new Date(isoDate) : new Date();
  const base = Number.isNaN(d.getTime()) ? new Date() : d;
  const expiry = new Date(base.getTime() + 14 * 24 * 60 * 60 * 1000);
  return expiry.toLocaleDateString(isEn ? 'en-US' : 'es-MX', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getStatusVisual(status: CommercialScheduleStatus, isEn: boolean): {
  dotClass: string;
  textClass: string;
  label: string;
} {
  if (status === 'confirmed') {
    return {
      dotClass: 'bg-[#059669]',
      textClass: 'text-[#059669]',
      label: isEn ? 'Confirmed' : 'Confirmado',
    };
  }
  if (status === 'conflict_attention') {
    return {
      dotClass: 'bg-[#DC2626]',
      textClass: 'text-[#DC2626]',
      label: isEn ? 'Conflict' : 'Conflicto',
    };
  }
  return {
    dotClass: 'bg-[#D97706]',
    textClass: 'text-[#B45309]',
    label: isEn ? 'Pending' : 'Pendiente',
  };
}

function buildDonutArcPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startDeg: number,
  endDeg: number
): string {
  const degToRad = (deg: number) => (deg * Math.PI) / 180;
  const startRad = degToRad(startDeg);
  const endRad = degToRad(endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;

  const x1 = cx + outerR * Math.cos(startRad);
  const y1 = cy + outerR * Math.sin(startRad);
  const x2 = cx + outerR * Math.cos(endRad);
  const y2 = cy + outerR * Math.sin(endRad);

  const x3 = cx + innerR * Math.cos(endRad);
  const y3 = cy + innerR * Math.sin(endRad);
  const x4 = cx + innerR * Math.cos(startRad);
  const y4 = cy + innerR * Math.sin(startRad);

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const RequirementsAgreementsBubble: React.FC<RequirementsAgreementsBubbleProps> = ({
  selectedLang,
  onAskVoyager,
  onStopVoyagerAudio,
  embeddedInTab = false,
  standaloneLetterhead = false,
  onProceedToPayment,
}) => {
  const isEn = selectedLang === 'EN';
  const [agreements, setAgreements] = useState<CommercialRequirementsAgreements>(() =>
    readCommercialAgreements()
  );
  const [activeSliceId, setActiveSliceId] = useState<AgreementChartSegment['id']>('lessons');

  // Tiny Teacher Calendar state
  const [checkingSlotId, setCheckingSlotId] = useState<string | null>(null);
  const [lastScheduleOutcome, setLastScheduleOutcome] = useState<ScheduleCoordinationOutcome | null>(
    null
  );
  const [calendarFeedback, setCalendarFeedback] = useState<{
    kind: 'confirmed' | 'conflict' | 'pending';
    message: string;
    alternatives?: string[];
  } | null>(null);

  // Saved Proposal (Minor / Boss / Partner approval) state
  const [isApprovalFormOpen, setIsApprovalFormOpen] = useState(false);
  const [approverRole, setApproverRole] = useState<ProposalApproverRole>(
    () => agreements.approvalContext?.approverRole || 'partner_spouse'
  );
  const [approverNote, setApproverNote] = useState<string>(
    () => agreements.approvalContext?.approverNote || ''
  );
  const [contactEmail, setContactEmail] = useState<string>(
    () => agreements.followUpConsent?.contactEmail || agreements.studentEmail || ''
  );
  const [reminderEmailAuthorized, setReminderEmailAuthorized] = useState<boolean>(
    () => agreements.followUpConsent?.reminderEmailAuthorized ?? true
  );
  const [freeAcademicMaterialAuthorized, setFreeAcademicMaterialAuthorized] = useState<boolean>(
    () => agreements.followUpConsent?.freeAcademicMaterialAuthorized ?? true
  );
  const [proposalSavedBanner, setProposalSavedBanner] = useState<string>('');

  // Legal disclosure details expansion (always printed in full)
  const [legalExpanded, setLegalExpanded] = useState<boolean>(standaloneLetterhead);

  useEffect(() => {
    const handleAgreementsUpdated = (evt: Event) => {
      const customEvt = evt as CustomEvent<CommercialRequirementsAgreements>;
      if (customEvt.detail) {
        setAgreements(customEvt.detail);
      } else {
        setAgreements(readCommercialAgreements());
      }
    };

    const handleMembershipUpdated = (evt: Event) => {
      const customEvt = evt as CustomEvent<CustomMembershipUpdateDetail>;
      if (customEvt.detail?.selection) {
        const synced = syncSelectionIntoCommercialAgreements(
          customEvt.detail.selection,
          customEvt.detail.source === 'user' ? 'user' : 'voyager'
        );
        setAgreements(synced);
      }
    };

    const handleStorage = (evt: StorageEvent) => {
      if (
        evt.key === 'voyager_commercial_agreements_v1' ||
        evt.key === 'voyager_custom_membership_draft_v1'
      ) {
        setAgreements(readCommercialAgreements());
      }
    };

    const handleCalculatorReset = (evt: Event) => {
      const detail = (evt as CustomEvent<MembershipCalculatorResetDetail>).detail;
      setAgreements(detail?.agreements || readCommercialAgreements());
      setCalendarFeedback(null);
      setLastScheduleOutcome(null);
      setIsApprovalFormOpen(false);
      setProposalSavedBanner('');
      setApproverNote('');
    };

    window.addEventListener(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, handleAgreementsUpdated);
    window.addEventListener(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, handleMembershipUpdated);
    window.addEventListener(VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT, handleCalculatorReset);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, handleAgreementsUpdated);
      window.removeEventListener(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, handleMembershipUpdated);
      window.removeEventListener(VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT, handleCalculatorReset);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Auto-open approval form if redirected from Membresía "Save as proposal" link
  useEffect(() => {
    try {
      if (sessionStorage.getItem('voyager_open_proposal_approval_form') === '1') {
        sessionStorage.removeItem('voyager_open_proposal_approval_form');
        setIsApprovalFormOpen(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const breakdown = useMemo(
    () => calculateCustomMembershipPrice(agreements.selectedServices, MEMBERSHIP_ADMIN_PRICING_CONFIG),
    [agreements.selectedServices]
  );

  const negotiatedBenefits = useMemo(
    () => formatNegotiatedBenefitsList(agreements.selectedServices, selectedLang),
    [agreements.selectedServices, selectedLang]
  );

  const teacherCalendar = useMemo(() => getTeacherWeeklySlotPreview(agreements), [agreements]);

  const planTitle = useMemo(() => {
    if (agreements.membershipModality === 'annual') {
      return isEn ? 'Annual membership' : 'Membresía anual';
    }
    if (agreements.membershipModality === 'semiannual') {
      return isEn ? 'Semiannual membership' : 'Membresía semestral';
    }
    return isEn ? 'Monthly membership' : 'Membresía mensual';
  }, [agreements.membershipModality, isEn]);

  const { voyagerHours, privateTeacherHours, groupTeacherHours, personalizedLessons } =
    agreements.selectedServices;

  const totalStudyHours = voyagerHours + privateTeacherHours + groupTeacherHours;

  const isProposal = useMemo(() => hasActiveProposalCondition(agreements), [agreements]);

  // Integrated 4-service exploded donut segments (numbers rendered inside slices, no "hrs")
  const activeSegments: AgreementChartSegment[] = useMemo(() => {
    const all: AgreementChartSegment[] = [
      {
        id: 'voyager',
        label: isEn ? 'With Voyager' : 'Con Voyager',
        valueText: `${voyagerHours}`,
        fullTitle: isEn
          ? `With Voyager: ${formatHrs(voyagerHours)}`
          : `Con Voyager: ${formatHrs(voyagerHours)}`,
        count: voyagerHours,
        color: GRADE_SKILL_COLORS.vocab, // Indigo #5B5EA6
      },
      {
        id: 'private',
        label: isEn ? 'Private' : 'Privadas',
        valueText: `${privateTeacherHours}`,
        fullTitle: isEn
          ? `Private classes with teacher: ${formatHrs(privateTeacherHours)}`
          : `Clases privadas con docente: ${formatHrs(privateTeacherHours)}`,
        count: privateTeacherHours,
        color: '#F59E0B', // Vibrant Amber
      },
      {
        id: 'group',
        label: isEn ? 'Group' : 'Grupales',
        valueText: `${groupTeacherHours}`,
        fullTitle: isEn
          ? `Group classes with teacher: ${formatHrs(groupTeacherHours)}`
          : `Clases grupales con docente: ${formatHrs(groupTeacherHours)}`,
        count: groupTeacherHours,
        color: GRADE_SKILL_COLORS.flu, // Coral #F06A67
      },
      {
        id: 'lessons',
        label: isEn ? 'Personalized' : 'Personalizadas',
        valueText: `${personalizedLessons}`,
        fullTitle: isEn
          ? `${personalizedLessons} personalized ${personalizedLessons === 1 ? 'lesson' : 'lessons'}`
          : `${personalizedLessons} ${personalizedLessons === 1 ? 'lección personalizada' : 'lecciones personalizadas'}`,
        count: personalizedLessons,
        color: GRADE_SKILL_COLORS.pron, // Teal #20B8AE
      },
    ];
    return all.filter((seg) => seg.count > 0);
  }, [voyagerHours, privateTeacherHours, groupTeacherHours, personalizedLessons, isEn]);

  const resolvedActiveSliceId = useMemo(() => {
    if (activeSegments.some((s) => s.id === activeSliceId)) {
      return activeSliceId;
    }
    return activeSegments[activeSegments.length - 1]?.id ?? 'voyager';
  }, [activeSegments, activeSliceId]);

  // Expanded Full-Width Top Hero Donut Chart dimensions (+50% scale)
  const viewWidth = 580;
  const viewHeight = 316;
  const cx = viewWidth / 2;
  const cy = viewHeight / 2;
  const outerR = 129;
  const innerR = 78;
  const explodeOffset = 10;

  const computedSlices = useMemo(() => {
    if (activeSegments.length === 0) return [];
    const degToRad = (deg: number) => (deg * Math.PI) / 180;

    const totalCount = activeSegments.reduce((sum, s) => sum + s.count, 0);
    const minSweep = activeSegments.length > 1 ? 38 : 360;
    const rawSweeps = activeSegments.map((s) => (s.count / totalCount) * 360);
    const floored = rawSweeps.map((sw) => Math.max(minSweep, sw));
    const flooredSum = floored.reduce((a, b) => a + b, 0);
    const sweeps = floored.map((sw) => (sw / flooredSum) * 360);

    let runningAngle = -90;
    const baseSlices = activeSegments.map((seg, idx) => {
      const sweep = sweeps[idx];
      const startAngle = runningAngle;
      const endAngle = runningAngle + sweep;
      const midAngle = startAngle + sweep / 2;
      runningAngle = endAngle;

      const isExploded = activeSegments.length > 1 && resolvedActiveSliceId === seg.id;
      const midRad = degToRad(midAngle);
      const dx = isExploded ? explodeOffset * Math.cos(midRad) : 0;
      const dy = isExploded ? explodeOffset * Math.sin(midRad) : 0;

      const scx = cx + dx;
      const scy = cy + dy;
      const pathD =
        activeSegments.length === 1
          ? null
          : buildDonutArcPath(scx, scy, outerR, innerR, startAngle, endAngle);

      const cosA = Math.cos(midRad);
      const sinA = Math.sin(midRad);
      const isRightSide = activeSegments.length === 1 ? true : cosA >= 0;

      const midR = (innerR + outerR) / 2;
      const labelX = activeSegments.length === 1 ? cx : scx + midR * cosA;
      const labelY = activeSegments.length === 1 ? cy - midR : scy + midR * sinA;

      const p0x = activeSegments.length === 1 ? scx + outerR : scx + outerR * cosA;
      const p0y = activeSegments.length === 1 ? scy : scy + outerR * sinA;
      const elbowR = outerR + 14;
      const p1x = activeSegments.length === 1 ? scx + elbowR : scx + elbowR * cosA;
      const p1y = activeSegments.length === 1 ? scy : scy + elbowR * sinA;
      const tailLen = 14;
      const p2x = p1x + (isRightSide ? tailLen : -tailLen);
      const p2y = p1y;

      return {
        ...seg,
        pathD,
        isExploded,
        isRightSide,
        labelX,
        labelY,
        p0x,
        p0y,
        p1x,
        p1y,
        p2x,
        p2y,
        textX: p2x + (isRightSide ? 7 : -7),
        textY: p2y,
      };
    });

    const adjustSide = (side: typeof baseSlices) => {
      const minGap = 44;
      const minY = 24;
      const maxY = viewHeight - 24;
      side.sort((a, b) => a.textY - b.textY);
      for (let i = 1; i < side.length; i++) {
        if (side[i].textY - side[i - 1].textY < minGap) {
          side[i].textY = side[i - 1].textY + minGap;
        }
      }
      if (side.length > 0 && side[side.length - 1].textY > maxY) {
        const overflow = side[side.length - 1].textY - maxY;
        side[side.length - 1].textY -= overflow;
        for (let i = side.length - 2; i >= 0; i--) {
          if (side[i + 1].textY - side[i].textY < minGap) {
            side[i].textY = Math.max(minY, side[i + 1].textY - minGap);
          }
        }
      }
      for (const item of side) {
        item.textY = Math.max(minY, Math.min(maxY, item.textY));
        item.p1y = item.textY;
        item.p2y = item.textY;
      }
    };

    adjustSide(baseSlices.filter((s) => s.isRightSide));
    adjustSide(baseSlices.filter((s) => !s.isRightSide));

    return baseSlices;
  }, [activeSegments, resolvedActiveSliceId, cx, cy]);

  const allInterests = useMemo(
    () => [
      ...agreements.personalInterests,
      ...agreements.professionalInterests.filter(
        (p) => !agreements.personalInterests.some((i) => i.toLowerCase() === p.toLowerCase())
      ),
    ],
    [agreements.personalInterests, agreements.professionalInterests]
  );

  // Conflicts are resolved BEFORE entering the contract — never surface unresolved conflicts here
  const contractSchedules = useMemo(
    () => agreements.agreedSchedules.filter((slot) => slot.status !== 'conflict_attention'),
    [agreements.agreedSchedules]
  );

  // Split confirmed vs pending schedules: everything pending a decision lives under the warning description
  const confirmedSchedules = useMemo(
    () => contractSchedules.filter((slot) => slot.status === 'confirmed'),
    [contractSchedules]
  );

  const pendingSchedules = useMemo(
    () => contractSchedules.filter((slot) => slot.status === 'pending_confirmation'),
    [contractSchedules]
  );

  const hasAvailableOrConfirmedSchedules =
    confirmedSchedules.length > 0 ||
    agreements.availableDays.length > 0 ||
    Boolean(agreements.availableTimeWindows?.trim());

  const hasAnySchedules = hasAvailableOrConfirmedSchedules || pendingSchedules.length > 0;

  const pendingItems = useMemo(() => {
    const items: string[] = [];
    for (const item of agreements.pendingConfirmations) {
      const clean = item.trim();
      if (clean && !/conflicto|conflict/i.test(clean)) items.push(clean);
    }
    for (const slot of pendingSchedules) {
      const slotSummary = `${slot.title} (${slot.dateKey} · ${slot.startTime})`;
      const alreadyMentioned = items.some((existing) => {
        const low = existing.toLowerCase();
        return low.includes(slot.dateKey.toLowerCase()) && low.includes(slot.startTime.toLowerCase());
      });
      if (!alreadyMentioned) {
        items.push(slotSummary);
      }
    }
    for (const obj of agreements.pendingObjections) {
      const clean = obj.trim();
      if (
        clean &&
        !/conflicto|conflict/i.test(clean) &&
        !items.some((x) => x.toLowerCase() === clean.toLowerCase())
      ) {
        items.push(clean);
      }
    }
    for (const req of agreements.specialRequests) {
      if (req.status === 'resolved' || req.status === 'declined') continue;
      const summary = `${req.requestedDayLabel} ${req.requestedTime} (${req.teacherName}): ${req.reason}`;
      if (
        !/conflicto|conflict/i.test(summary) &&
        !items.some((x) => x.toLowerCase() === summary.toLowerCase())
      ) {
        items.push(summary);
      }
    }
    if (agreements.proposalStatus === 'saved_pending_approval' && agreements.approvalContext) {
      const approverLabel = getApproverRoleLabel(agreements.approvalContext.approverRole, isEn);
      const approvalLine = isEn
        ? `Awaiting approval (${approverLabel})${agreements.approvalContext.approverNote ? `: ${agreements.approvalContext.approverNote}` : ''}`
        : `Pendiente de aprobación (${approverLabel})${agreements.approvalContext.approverNote ? `: ${agreements.approvalContext.approverNote}` : ''}`;
      if (!items.some((x) => x.toLowerCase().includes(approverLabel.toLowerCase()))) {
        items.push(approvalLine);
      }
    }
    if (!hasAnySchedules && agreements.proposalStatus !== 'accepted') {
      items.push(isEn ? 'schedules to be coordinated' : 'horarios por coordinar');
    }
    return items;
  }, [
    agreements.pendingConfirmations,
    agreements.pendingObjections,
    agreements.specialRequests,
    agreements.proposalStatus,
    agreements.approvalContext,
    pendingSchedules,
    hasAnySchedules,
    isEn,
  ]);

  const handleAcceptProposalOrProceed = () => {
    if (isProposal) {
      const accepted = acceptCommercialProposal();
      setAgreements(accepted);
    }
    onProceedToPayment?.();
  };

  const handlePrintLetterhead = () => {
    if (typeof window === 'undefined') return;
    if (!standaloneLetterhead) {
      document.body.classList.add('voyager-printing-proposal');
      const cleanup = () => {
        document.body.classList.remove('voyager-printing-proposal');
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      window.print();
      window.setTimeout(cleanup, 1200);
    } else {
      window.print();
    }
  };

  const handleSlotClick = async (slot: TeacherWeeklySlotPreview) => {
    setCheckingSlotId(slot.id);
    setCalendarFeedback(null);
    try {
      const outcome = await evaluateAndRecordCommercialSchedule({
        sessionKind: slot.kind,
        title:
          slot.kind === 'group_teacher'
            ? isEn
              ? `Group class (${slot.teacherName})`
              : `Clase grupal (${slot.teacherName})`
            : isEn
              ? `Private class (${slot.teacherName})`
              : `Clase privada (${slot.teacherName})`,
        teacherId: slot.teacherId,
        dayOfWeek: slot.dayOfWeek,
        dayName: isEn ? slot.dayLabelEn : slot.dayLabelEs,
        dateKey: slot.dateKey,
        startTime: slot.startTime,
        durationMinutes: 60,
        recurrence: 'weekly',
        recurringWeeks: 4,
      });

      setAgreements(outcome.agreements);
      setLastScheduleOutcome(outcome);

      if (outcome.hasConflict) {
        const altSummary = outcome.alternativeSlotsSameTeacher.slice(0, 3);
        setCalendarFeedback({
          kind: 'conflict',
          message: isEn
            ? `Time conflict on ${slot.dayLabelEn} at ${slot.startTime} in ${slot.teacherName}'s calendar. Voyager can help find an alternative time.`
            : `Conflicto de horario el ${slot.dayLabelEs} a las ${slot.startTime} en la agenda de ${slot.teacherName}. Voyager puede ayudarte a elegir otro horario.`,
          alternatives: altSummary,
        });

        // Ask Voyager to proactively suggest / ask the student for alternative times
        if (onAskVoyager) {
          onStopVoyagerAudio?.();
          const altListText = altSummary.join(', ');
          const conflictPrompt = isEn
            ? `[AUTO_SYSTEM: TEACHER CALENDAR CONFLICT DETECTED]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
The student clicked ${slot.dayLabelEn} at ${slot.startTime} in the proposal's class availability calendar, which conflicts with ${slot.teacherName}'s schedule (${outcome.conflictReason || 'teacher already booked'}).
Available alternative times with ${slot.teacherName}: ${altListText || 'Tuesday 10:00, Wednesday 10:00, Friday 10:00'}.
Politely let the student know in 2 short, warm sentences that ${slot.teacherName} has a conflict at that time, share one or two open options, and ask which alternative day or time works best for them. Speak aloud in your official Voyager voice only.`
            : `[AUTO_SYSTEM: CONFLICTO DETECTADO EN AGENDA DEL DOCENTE]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
El estudiante seleccionó el ${slot.dayLabelEs} a las ${slot.startTime} en el calendario de disponibilidad de la propuesta, pero existe un conflicto en la agenda de ${slot.teacherName} (${outcome.conflictReason || 'docente con clase ocupada'}).
Horarios alternativos disponibles con ${slot.teacherName}: ${altListText || 'Martes 10:00, Miércoles 10:00, Viernes 10:00'}.
Informa al estudiante con calidez en 2 oraciones breves que ${slot.teacherName} tiene un conflicto en ese horario, menciona una o dos opciones abiertas y pregúntale qué día u horario alternativo le funciona mejor. Habla en voz alta únicamente con tu voz oficial de Voyager.`;
          onAskVoyager(conflictPrompt);
        }
      } else if (outcome.scheduleItem.status === 'confirmed') {
        setCalendarFeedback({
          kind: 'confirmed',
          message: isEn
            ? `Available & reserved: ${slot.dayLabelEn} ${slot.startTime} with ${slot.teacherName}.`
            : `Disponible y reservado: ${slot.dayLabelEs} ${slot.startTime} con ${slot.teacherName}.`,
        });
      } else {
        setCalendarFeedback({
          kind: 'pending',
          message: isEn
            ? `Added as pending teacher confirmation: ${slot.dayLabelEn} ${slot.startTime}.`
            : `Registrado pendiente de confirmación docente: ${slot.dayLabelEs} ${slot.startTime}.`,
        });
      }
    } finally {
      setCheckingSlotId(null);
    }
  };

  const handleSaveProposalForApproval = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = saveProposalPendingApproval({
      approverRole,
      approverNote,
      reminderEmailAuthorized,
      freeAcademicMaterialAuthorized,
      contactEmail,
      selectedLang,
    });
    setAgreements(updated);
    setIsApprovalFormOpen(false);
    setProposalSavedBanner(
      isEn
        ? `Proposal #${updated.proposalFolio} saved pending approval.`
        : `Propuesta #${updated.proposalFolio} guardada en espera de aprobación.`
    );

    if (onAskVoyager) {
      onStopVoyagerAudio?.();
      const roleLabel = getApproverRoleLabel(approverRole, isEn);
      const consentSummary = isEn
        ? `Reminder email: ${reminderEmailAuthorized ? 'authorized' : 'not authorized'}; Free academic material: ${freeAcademicMaterialAuthorized ? 'authorized' : 'not authorized'}.`
        : `Correo recordatorio: ${reminderEmailAuthorized ? 'autorizado' : 'no autorizado'}; Material académico gratuito: ${freeAcademicMaterialAuthorized ? 'autorizado' : 'no autorizado'}.`;
      const prompt = isEn
        ? `[AUTO_SYSTEM: PROPOSAL SAVED FOR THIRD-PARTY APPROVAL]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
The student just saved this membership plan as an official Proposal (#${updated.proposalFolio}) awaiting approval from: ${roleLabel}. ${consentSummary}
Acknowledge warmly in 2 concise sentences that their proposal is saved safely, confirm their contact permissions (${reminderEmailAuthorized ? 'reminder email' : 'no reminder'}${freeAcademicMaterialAuthorized ? ' and free academic English material' : ''}), and if either permission was not yet granted, gently ask if they would like permission to receive a reminder email or free academic English material to keep USA Voyager in mind. Never pressure. Speak aloud in your official Voyager voice only.`
        : `[AUTO_SYSTEM: PROPUESTA GUARDADA EN ESPERA DE APROBACIÓN]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
El estudiante acaba de guardar este plan como Propuesta oficial (#${updated.proposalFolio}) en espera de aprobación de: ${roleLabel}. ${consentSummary}
Confírmale con calidez en 2 oraciones breves que su propuesta quedó guardada sin compromiso, valida sus permisos de contacto (${reminderEmailAuthorized ? 'correo recordatorio' : 'sin recordatorio'}${freeAcademicMaterialAuthorized ? ' y material académico gratuito de inglés' : ''}) y, si alguno quedó sin autorizar, pregúntale amablemente si nos da permiso de contactarlo para enviarle un recordatorio o material académico gratuito de inglés. Sin presionar. Habla en voz alta únicamente con tu voz oficial de Voyager.`;
      onAskVoyager(prompt);
    }
  };

  const handleReviewOrModifyWithVoyager = () => {
    onStopVoyagerAudio?.();
    if (!onAskVoyager) return;
    const prompt = isEn
      ? `[AUTO_SYSTEM: REVIEW & MODIFY MEMBERSHIP PROPOSAL]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
The client clicked on their Membership Proposal. Briefly summarize their current plan, teacher schedule, and pending items in 2-3 natural sentences and ask what they would like to adjust or confirm. Remember: update live via \`update_commercial_agreements\`, \`configure_custom_membership\`, or \`coordinate_commercial_schedule\`. If they are a minor or need approval from a boss or partner, save it as a proposal and ask permission to send a reminder email and free academic material. Speak aloud in your official Voyager voice only.`
      : `[AUTO_SYSTEM: REVISAR Y MODIFICAR PROPUESTA DE MEMBRESÍA]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
El cliente hizo clic en su Propuesta de Membresía. Resume brevemente en 2 o 3 oraciones naturales su plan vigente, horarios con docente y pendientes, y pregúntale qué desea ajustar o confirmar. Actualiza en vivo con \`update_commercial_agreements\`, \`configure_custom_membership\` o \`coordinate_commercial_schedule\`. Si es menor de edad o necesita aprobación de su jefe o pareja, guárdalo como propuesta y pide permiso para enviar un correo recordatorio y material académico gratuito. Habla en voz alta únicamente con tu voz oficial de Voyager.`;
    onAskVoyager(prompt);
  };

  const folioNumber = agreements.proposalFolio || `VOY-${new Date().getFullYear()}-1042`;
  const issuedDateText = formatShortDate(agreements.proposalIssuedAt || agreements.updatedAt, isEn);
  const validUntilText = formatExpiryDate(agreements.proposalIssuedAt || agreements.updatedAt, isEn);
  const isSavedPendingApproval = agreements.proposalStatus === 'saved_pending_approval';

  const daysGrouped = useMemo(() => {
    const map = new Map<
      number,
      { dayShort: string; dayLabel: string; dateKey: string; slots: TeacherWeeklySlotPreview[] }
    >();
    for (const slot of teacherCalendar.slots) {
      if (!map.has(slot.dayOfWeek)) {
        map.set(slot.dayOfWeek, {
          dayShort: isEn ? slot.dayShortEn : slot.dayShortEs,
          dayLabel: isEn ? slot.dayLabelEn : slot.dayLabelEs,
          dateKey: slot.dateKey,
          slots: [],
        });
      }
      map.get(slot.dayOfWeek)!.slots.push(slot);
    }
    return Array.from(map.entries()).map(([dayOfWeek, group]) => ({
      dayOfWeek,
      ...group,
    }));
  }, [teacherCalendar.slots, isEn]);

  const showLetterhead = embeddedInTab || standaloneLetterhead;

  return (
    <div
      id="voyager-requirements-agreements-bubble"
      data-testid="requirements-agreements-bubble"
      className={`relative ${showLetterhead ? 'mt-0' : 'mt-6'} w-full text-left font-sans`}
    >
      {/* Subtle conversation-bubble tail (only when rendered standalone under calendar) */}
      {!showLetterhead && (
        <div
          aria-hidden="true"
          className="ml-8 w-3.5 h-3.5 bg-white border-l border-t border-[#D3DAE6] rotate-45 -mb-[8px] relative z-10"
        />
      )}

      {/* Official US Letter Stationery Sheet */}
      <div
        data-testid="agreements-letterhead-sheet"
        className={
          standaloneLetterhead
            ? 'voyager-letterhead-sheet relative bg-white w-full max-w-[8.5in] min-h-[11in] mx-auto px-9 sm:px-12 py-9 sm:py-11 border border-[#D8E0EC] shadow-sm text-left flex flex-col justify-between'
            : embeddedInTab
              ? 'voyager-letterhead-sheet relative bg-white rounded-[12px] sm:rounded-[14px] border border-[#DCE3EE] px-6 sm:px-8 py-6 sm:py-7 text-left min-h-[760px] flex flex-col justify-between'
              : 'voyager-letterhead-sheet relative bg-white border border-[#D3DAE6] rounded-[20px] rounded-tl-[8px] px-5 sm:px-6 py-5 text-left'
        }
      >
        <div>
          {/* 1. OFFICIAL COMPANY LETTERHEAD MASTHEAD */}
          {showLetterhead ? (
            <header
              data-testid="agreements-letterhead-header"
              className="mb-4"
            >
              {/* Top Masthead Box — Light Grey Background, No Divider Lines */}
              <div
                data-testid="agreements-letterhead-masthead-box"
                className="bg-[#F1F3F5] rounded-[10px] px-4 sm:px-5 py-3.5 sm:py-4 flex items-start justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-2 h-5 bg-[#0D224A] shrink-0" aria-hidden="true" />
                    <div className="text-[13px] sm:text-[14px] font-bold tracking-[0.14em] uppercase text-[#0D224A] leading-none">
                      USA VOYAGER™
                    </div>
                  </div>
                  <div
                    data-testid="agreements-letterhead-subtitle"
                    className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-[#595959] leading-[1.4]"
                  >
                    <div>
                      {isProposal
                        ? isEn
                          ? 'Membership Proposal'
                          : 'Propuesta de Membresía'
                        : isEn
                          ? 'Membership Agreement'
                          : 'Acuerdo de Membresía'}
                    </div>
                    <div>
                      {isProposal
                        ? isEn
                          ? 'Awaiting Acceptance'
                          : 'Pendiente de Aceptación'
                        : isEn
                          ? 'Accepted · Active Contract'
                          : 'Aceptado · Contrato Vigente'}
                    </div>
                  </div>
                </div>

                {/* Top-Right Stationery Actions: Print & Expand to Own Browser Tab (embedded mode) */}
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  {!standaloneLetterhead && (
                    <div className="voyager-print-hide flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="proposal-print-btn"
                        onClick={handlePrintLetterhead}
                        title={isEn ? 'Print letterhead proposal' : 'Imprimir propuesta membretada'}
                        aria-label={isEn ? 'Print letterhead proposal' : 'Imprimir propuesta membretada'}
                        className="w-8 h-8 rounded-lg border border-[#D8E0EC] bg-white hover:bg-[#F4F7FB] text-[#0D224A] inline-flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Printer className="w-[15px] h-[15px]" strokeWidth={2} />
                      </button>

                      <a
                        href="#/membership-proposal"
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="proposal-expand-tab-link"
                        title={
                          isEn
                            ? 'Open letterhead in a new browser tab'
                            : 'Expandir hoja membretada en una pestaña nueva'
                        }
                        aria-label={
                          isEn
                            ? 'Open letterhead in a new browser tab'
                            : 'Expandir hoja membretada en una pestaña nueva'
                        }
                        className="w-8 h-8 rounded-lg border border-[#D8E0EC] bg-white hover:bg-[#F4F7FB] text-[#0D224A] inline-flex items-center justify-center transition-colors"
                      >
                        <Maximize2 className="w-[15px] h-[15px]" strokeWidth={2} />
                      </a>
                    </div>
                  )}

                  <div className="text-right text-[11px] text-[#595959] leading-tight [font-variant-numeric:lining-nums_tabular-nums]">
                    <div>
                      <span className="font-semibold text-[#0D224A]">
                        {isEn ? 'Proposal' : 'Folio'}:
                      </span>{' '}
                      <span>#{folioNumber}</span>
                    </div>
                    <div className="mt-0.5">
                      {issuedDateText} · {isEn ? 'Valid until' : 'Vigente hasta'} {validUntilText}
                    </div>
                  </div>
                </div>
              </div>

              {/* Prepared-For Line (No horizontal divider lines above or below) */}
              <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12px] text-[#374151]">
                <div>
                  <span className="font-semibold text-[#0D224A]">
                    {isEn ? 'Prepared for:' : 'Preparada para:'}
                  </span>{' '}
                  <span>{agreements.studentName}</span>
                  {agreements.studentEmail ? (
                    <span className="text-[#6B7280]"> · {agreements.studentEmail}</span>
                  ) : null}
                </div>
                <div
                  data-testid="proposal-status-text"
                  className="text-[11.5px] font-bold text-[#DC2626]"
                >
                  {isSavedPendingApproval
                    ? isEn
                      ? 'Status: Saved Proposal (Pending Approval)'
                      : 'Estado: Propuesta Guardada (En Espera de Aprobación)'
                    : isProposal
                      ? isEn
                        ? 'Status: Open Proposal · Ready for Acceptance'
                        : 'Estado: Propuesta Abierta · Lista para Aceptación'
                      : isEn
                        ? 'Status: Accepted Agreement · Active Contract'
                        : 'Estado: Acuerdo Aceptado · Contrato Vigente'}
                </div>
              </div>
            </header>
          ) : (
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 mb-5 border-b border-[#E5EAF2]">
              <div className="flex items-start gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={handleReviewOrModifyWithVoyager}
                  title={
                    isEn
                      ? 'Talk with Voyager to review or modify your proposal'
                      : 'Habla con Voyager para revisar o modificar tu propuesta'
                  }
                  aria-label={
                    isEn
                      ? 'Talk with Voyager to review or modify your proposal'
                      : 'Habla con Voyager para revisar o modificar tu propuesta'
                  }
                  className="mt-0.5 p-0 bg-transparent border-0 text-[#162946] hover:opacity-75 transition-opacity cursor-pointer shrink-0"
                >
                  <Volume2 className="w-[18px] h-[18px]" strokeWidth={1.9} />
                </button>
                <div className="min-w-0">
                  <h4 className="text-[15.5px] sm:text-[16.5px] font-bold text-[#162946] leading-snug text-left">
                    {isEn ? 'Membership Proposal (Demo)' : 'Propuesta de Membresía (Demo)'}
                  </h4>
                  <p className="mt-0.5 text-[12.5px] font-normal text-[#595959] leading-snug text-left">
                    {isEn
                      ? 'Updated automatically as you talk with Voyager. Ask verbally to change any detail.'
                      : 'Actualizada automáticamente mientras conversas con Voyager. Pide verbalmente cualquier ajuste.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* 3. ASIGNACIÓN DE LECCIONES + EXPANDED FULL-WIDTH TOP HERO DONUT CHART */}
          <div
            data-testid="agreements-top-band"
            className="w-full pt-2 pb-1 sm:pb-2 flex flex-col items-center justify-center"
          >
            <h4
              data-testid="agreements-chart-heading"
              className="mb-1.5 text-[19px] sm:text-[19.5px] font-bold uppercase tracking-[0.08em] text-[#0D224A] text-center"
            >
              {isEn ? 'LESSON ALLOCATION' : 'ASIGNACIÓN DE LECCIONES'}
            </h4>

            <div
              data-testid="agreements-study-hours-donut"
              className="w-full flex items-center justify-center select-none min-w-0"
            >
              <svg
                viewBox={`0 0 ${viewWidth} ${viewHeight}`}
                role="img"
                aria-label={
                  isEn
                    ? `${totalStudyHours} study hours and services breakdown`
                    : `Desglose de ${totalStudyHours} horas de estudio y servicios`
                }
                className="w-full max-w-[580px] h-auto overflow-visible"
              >
                {activeSegments.length === 0 ? (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={(outerR + innerR) / 2}
                    fill="none"
                    stroke="#E5E7EB"
                    strokeWidth={outerR - innerR}
                  />
                ) : (
                  computedSlices.map((slice) => (
                    <g
                      key={slice.id}
                      data-testid={`agreements-donut-slice-${slice.id}`}
                      onMouseEnter={() => setActiveSliceId(slice.id)}
                      onFocus={() => setActiveSliceId(slice.id)}
                      onClick={() => setActiveSliceId(slice.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setActiveSliceId(slice.id);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      <title>{slice.fullTitle}</title>

                      {slice.pathD ? (
                        <path
                          d={slice.pathD}
                          fill={slice.color}
                          stroke="#FFFFFF"
                          strokeWidth="3.5"
                          strokeLinejoin="round"
                          className="transition-all duration-300 ease-out hover:brightness-105"
                        />
                      ) : (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={(outerR + innerR) / 2}
                          fill="none"
                          stroke={slice.color}
                          strokeWidth={outerR - innerR}
                        />
                      )}

                      {/* Numeric Count Inside Each Donut Slice (White, No "hrs") */}
                      <text
                        data-testid={`agreements-donut-value-${slice.id}`}
                        x={slice.labelX}
                        y={slice.labelY}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#FFFFFF"
                        fontSize="16"
                        fontWeight="700"
                        className="font-sans pointer-events-none select-none"
                        style={{ fontVariantNumeric: 'lining-nums tabular-nums' }}
                      >
                        {slice.count}
                      </text>

                      {/* Bent Callout Leader Line */}
                      <polyline
                        points={`${slice.p0x.toFixed(1)},${slice.p0y.toFixed(1)} ${slice.p1x.toFixed(1)},${slice.p1y.toFixed(1)} ${slice.p2x.toFixed(1)},${slice.p2y.toFixed(1)}`}
                        fill="none"
                        stroke="#6B7280"
                        strokeWidth="2.2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        className="pointer-events-none transition-all duration-300"
                      />

                      {/* Single-Line Short Callout Legend Label */}
                      <text
                        data-testid={`agreements-donut-callout-${slice.id}`}
                        x={slice.textX}
                        y={slice.textY}
                        textAnchor={slice.isRightSide ? 'start' : 'end'}
                        dominantBaseline="central"
                        fill="#374151"
                        fontSize="13"
                        fontWeight="600"
                        className="font-sans"
                      >
                        {slice.label}
                      </text>
                    </g>
                  ))
                )}

                {/* Center Total Study Hours (Number Only — "Horas de estudio" sits below in demibold) */}
                <text
                  x={cx}
                  y={cy - 16}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#0D1E4A"
                  data-testid="agreements-donut-total-hours"
                  fontSize="36"
                  fontWeight="700"
                  className="font-sans select-none"
                  style={{ fontVariantNumeric: 'lining-nums' }}
                >
                  {totalStudyHours}
                </text>
                <text
                  data-testid="agreements-donut-center-label-line1"
                  x={cx}
                  y={cy + 14}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#4B5563"
                  fontSize="14"
                  fontWeight="600"
                  className="font-sans select-none"
                >
                  {isEn ? 'Study' : 'Horas de'}
                </text>
                <text
                  data-testid="agreements-donut-center-label-line2"
                  x={cx}
                  y={cy + 31}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#4B5563"
                  fontSize="14"
                  fontWeight="600"
                  className="font-sans select-none"
                >
                  {isEn ? 'hours' : 'estudio'}
                </text>
              </svg>
            </div>
          </div>

          {/* 2 & 3. TRANSPOSED TWO-COLUMN BODY
              Left Column (less info): Membresía anual + price + savings on TOP, Free benefits, Flat beige Pending box, Save Proposal for Approval, Pago CTA
              Right Column: Objetivo, Intereses, Docente, Enfoque de lecciones, Tiny Teacher-Checked Class Availability Calendar */}
          <div
            data-testid="agreements-bottom-band"
            className="mt-5 grid grid-cols-1 md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] gap-6 md:gap-8 items-start text-left"
          >
            {/* LEFT COLUMN: Pricing (top) + Benefits + Beige Pending Box + Approval Save + CTA */}
            <div
              data-testid="agreements-left-column"
              className="flex flex-col items-start space-y-5 min-w-0 text-left"
            >
              {/* 3. Membresía anual moved on top of the first column */}
              <div
                data-testid="agreements-pricing-summary"
                className="flex flex-col items-start min-w-0 text-left"
              >
                <div
                  data-testid="agreements-plan-heading"
                  className="text-[15.5px] sm:text-[16.5px] font-bold text-[#0D224A] leading-snug text-left"
                >
                  {planTitle}
                </div>

                <div
                  data-testid="agreements-price-row"
                  className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-left [font-variant-numeric:lining-nums_tabular-nums]"
                >
                  <span
                    data-testid="agreements-total-price"
                    className="text-[34px] sm:text-[38px] font-bold leading-none tracking-[-0.02em] text-[#595959]"
                  >
                    {stripTrailingZeroDecimals(breakdown.formattedPrice)}
                  </span>
                  {!breakdown.isFreeTier && breakdown.activeDiscountPercent > 0 && (
                    <span
                      data-testid="agreements-regular-price"
                      className="text-[18px] sm:text-[19px] font-medium leading-none text-[#8C8C8C] line-through"
                    >
                      {stripTrailingZeroDecimals(breakdown.formattedRegularPrice)}
                    </span>
                  )}
                </div>

                {/* Savings Line (Red) + Monthly Equivalent (Black Text) */}
                {!breakdown.isFreeTier && breakdown.activeDiscountPercent > 0 && (
                  <div
                    data-testid="agreements-savings-line"
                    className="mt-2 text-[13px] sm:text-[13.5px] leading-snug [font-variant-numeric:lining-nums_tabular-nums] text-left"
                  >
                    <div className="font-semibold text-[#DC2626]">
                      {isEn
                        ? `Save ${stripTrailingZeroDecimals(breakdown.formattedSavingsAmount)} (${breakdown.activeDiscountPercent}%)`
                        : `Ahorras ${stripTrailingZeroDecimals(breakdown.formattedSavingsAmount)} (${breakdown.activeDiscountPercent}%)`}
                    </div>
                    <div
                      data-testid="agreements-monthly-equivalent"
                      className="mt-0.5 font-normal text-black"
                    >
                      {isEn
                        ? `${stripTrailingZeroDecimals(breakdown.formattedMonthlyEquivalent)}/mo`
                        : `${stripTrailingZeroDecimals(breakdown.formattedMonthlyEquivalent)} al mes`}
                    </div>
                  </div>
                )}
              </div>

              {/* Included Free & Negotiated Benefits (Roman weight) */}
              <div
                data-testid="agreements-benefits-section"
                className="text-[13.5px] sm:text-[14px] font-normal text-[#222222] leading-snug w-full"
              >
                <div className="font-bold text-[#0D224A]">
                  {isEn ? 'Included benefits:' : 'Beneficios gratuitos:'}
                </div>
                <ul className="mt-1 space-y-1 list-none p-0 m-0 font-normal">
                  <li className="flex items-start gap-2 font-normal">
                    <span
                      aria-hidden="true"
                      className="w-[5px] h-[5px] rounded-full bg-[#0D224A] mt-[7px] shrink-0"
                    />
                    <span className="font-normal">{isEn ? 'English diagnostic' : 'Diagnóstico de inglés'}</span>
                  </li>
                  <li className="flex items-start gap-2 font-normal">
                    <span
                      aria-hidden="true"
                      className="w-[5px] h-[5px] rounded-full bg-[#0D224A] mt-[7px] shrink-0"
                    />
                    <span className="font-normal">
                      {isEn
                        ? '+1 free monthly hr'
                        : '+1 hr mensual gratuita'}
                    </span>
                  </li>
                  {negotiatedBenefits.map((benefit, idx) => (
                    <li key={`${benefit}-${idx}`} className="flex items-start gap-2 font-normal">
                      <span
                        aria-hidden="true"
                        className="w-[5px] h-[5px] rounded-full bg-[#DC2626] mt-[7px] shrink-0"
                      />
                      <span className="font-normal text-[#DC2626]">{benefit}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* 4. Consolidated Pending Warning Description (NO pill/background box) */}
              {pendingItems.length > 0 ? (
                <div
                  data-testid="agreements-pending-callout"
                  className="w-full bg-transparent border-0 shadow-none p-0 text-[13px] font-normal text-[#222222] leading-snug text-left flex items-start gap-2"
                >
                  <AlertTriangle
                    data-testid="agreements-pending-icon"
                    className="w-[17px] h-[17px] text-[#B45309] shrink-0 mt-[1px]"
                    strokeWidth={2.2}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 font-normal">
                    <strong className="font-bold text-[#0D224A]">
                      {isEn ? 'Pending:' : 'Pendiente:'}
                    </strong>{' '}
                    <span className="font-normal">{pendingItems.join('; ')}.</span>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="agreements-ready-callout"
                  className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#DC2626]"
                >
                  <Check className="w-4 h-4 shrink-0 text-[#DC2626]" strokeWidth={2.8} aria-hidden="true" />
                  <span>
                    {isEn
                      ? 'All details confirmed and ready for payment.'
                      : 'Todos los detalles están confirmados para continuar al pago.'}
                  </span>
                </div>
              )}

              {/* 6. Approval-Pending Saved Proposal (Minor / Boss / Partner) + Follow-Up Consent */}
              {(isSavedPendingApproval || isApprovalFormOpen || Boolean(proposalSavedBanner)) && (
              <div
                data-testid="agreements-proposal-approval-section"
                className="w-full text-left text-[12.5px] leading-snug"
              >
                {isSavedPendingApproval && agreements.approvalContext && !isApprovalFormOpen && (
                  <div
                    data-testid="proposal-saved-approval-summary"
                    className="bg-[#FAF7F2] rounded-[10px] px-3.5 py-2.5 text-[#374151] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0D224A]">
                        {isEn ? 'Saved as proposal' : 'Guardada como propuesta'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsApprovalFormOpen(true)}
                        className="voyager-print-hide text-[11.5px] font-semibold text-[#0D224A] underline hover:opacity-75 cursor-pointer bg-transparent border-0 p-0"
                      >
                        {isEn ? 'Edit' : 'Editar'}
                      </button>
                    </div>
                    <div>
                      <span className="font-semibold text-[#0D224A]">
                        {isEn ? 'Approval needed from:' : 'Requiere aprobación de:'}
                      </span>{' '}
                      {getApproverRoleLabel(agreements.approvalContext.approverRole, isEn)}
                    </div>
                    <div className="text-[11.5px] text-[#595959]">
                      {isEn ? 'Contact permissions:' : 'Permisos de contacto:'}{' '}
                      {agreements.followUpConsent?.reminderEmailAuthorized
                        ? isEn
                          ? 'Reminder email authorized'
                          : 'Correo recordatorio autorizado'
                        : isEn
                          ? 'No reminder email'
                          : 'Sin correo recordatorio'}
                      {' · '}
                      {agreements.followUpConsent?.freeAcademicMaterialAuthorized
                        ? isEn
                          ? 'Free academic material authorized'
                          : 'Material académico gratuito autorizado'
                        : isEn
                          ? 'No free material'
                          : 'Sin material gratuito'}
                    </div>
                  </div>
                )}

                {proposalSavedBanner && !isApprovalFormOpen && (
                  <div className="voyager-print-hide mt-1.5 text-[12px] font-semibold text-[#059669]">
                    {proposalSavedBanner}
                  </div>
                )}

                {isApprovalFormOpen && (
                  <form
                    data-testid="proposal-approval-form"
                    onSubmit={handleSaveProposalForApproval}
                    className="voyager-print-hide bg-[#FAF7F2] rounded-[12px] p-3.5 space-y-2.5 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-[#0D224A] text-[12.5px]">
                        {isEn
                          ? 'Save as proposal awaiting approval'
                          : 'Guardar propuesta en espera de aprobación'}
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsApprovalFormOpen(false)}
                        className="text-[11.5px] font-semibold text-[#595959] hover:text-[#0D224A] cursor-pointer bg-transparent border-0 p-0"
                      >
                        {isEn ? 'Cancel' : 'Cancelar'}
                      </button>
                    </div>

                    <div>
                      <label className="block text-[11.5px] font-semibold text-[#0D224A] mb-1">
                        {isEn ? 'Who needs to approve?' : '¿Quién necesita aprobar?'}
                      </label>
                      <select
                        data-testid="proposal-approver-role-select"
                        value={approverRole}
                        onChange={(e) => setApproverRole(e.target.value as ProposalApproverRole)}
                        className="w-full h-[34px] px-2.5 rounded-lg border border-[#D3DAE6] bg-white text-[12.5px] text-[#0D224A] focus:outline-none focus:border-[#0D224A]"
                      >
                        <option value="parent_guardian">
                          {isEn ? 'Parent / legal guardian (minor)' : 'Padre, madre o tutor (menor de edad)'}
                        </option>
                        <option value="boss_company">
                          {isEn ? 'Boss / company sponsor' : 'Jefe o empresa'}
                        </option>
                        <option value="partner_spouse">
                          {isEn ? 'Partner / spouse' : 'Pareja o cónyuge'}
                        </option>
                        <option value="other">
                          {isEn ? 'Other decision maker' : 'Otra persona'}
                        </option>
                      </select>
                    </div>

                    <div>
                      <input
                        type="text"
                        data-testid="proposal-approver-note-input"
                        value={approverNote}
                        onChange={(e) => setApproverNote(e.target.value)}
                        placeholder={
                          isEn
                            ? 'Optional note (e.g., Review with partner tonight)'
                            : 'Nota opcional (ej. Revisar con mi pareja hoy a las 9 PM)'
                        }
                        className="w-full h-[34px] px-2.5 rounded-lg border border-[#D3DAE6] bg-white text-[12.5px] text-[#222222] focus:outline-none focus:border-[#0D224A]"
                      />
                    </div>

                    <div>
                      <input
                        type="email"
                        data-testid="proposal-contact-email-input"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        placeholder={isEn ? 'Email for follow-up' : 'Correo para seguimiento'}
                        className="w-full h-[34px] px-2.5 rounded-lg border border-[#D3DAE6] bg-white text-[12.5px] text-[#222222] focus:outline-none focus:border-[#0D224A]"
                      />
                    </div>

                    <div className="space-y-1.5 pt-0.5">
                      <div className="text-[11.5px] font-semibold text-[#0D224A]">
                        {isEn
                          ? 'Permission to stay in touch:'
                          : 'Permiso para mantenernos en contacto:'}
                      </div>
                      <label className="flex items-start gap-2 cursor-pointer text-[12px] text-[#374151]">
                        <input
                          type="checkbox"
                          data-testid="proposal-consent-reminder-email"
                          checked={reminderEmailAuthorized}
                          onChange={(e) => setReminderEmailAuthorized(e.target.checked)}
                          className="mt-0.5 accent-[#0D224A]"
                        />
                        <span>
                          {isEn
                            ? 'Send me a friendly reminder email about this proposal'
                            : 'Enviarme un correo recordatorio amable sobre esta propuesta'}
                        </span>
                      </label>
                      <label className="flex items-start gap-2 cursor-pointer text-[12px] text-[#374151]">
                        <input
                          type="checkbox"
                          data-testid="proposal-consent-free-material"
                          checked={freeAcademicMaterialAuthorized}
                          onChange={(e) => setFreeAcademicMaterialAuthorized(e.target.checked)}
                          className="mt-0.5 accent-[#0D224A]"
                        />
                        <span>
                          {isEn
                            ? 'Send me free academic English material to keep practicing'
                            : 'Enviarme material académico gratuito de inglés para seguir practicando'}
                        </span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      data-testid="proposal-save-approval-submit-btn"
                      className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg bg-[#0D224A] hover:bg-[#163366] text-white text-[12px] font-semibold transition-colors cursor-pointer"
                    >
                      {isEn ? 'Save proposal' : 'Guardar propuesta'}
                    </button>
                  </form>
                )}
              </div>
              )}

              {/* 4. Acceptance / Next-Step CTA: Red Circular Arrow + "Acepto Propuesta" (when proposal) or "Pago" */}
              {onProceedToPayment && (
                <div className="voyager-print-hide pt-1 flex items-center justify-start">
                  <button
                    type="button"
                    data-testid="agreements-continue-to-payment"
                    onClick={handleAcceptProposalOrProceed}
                    className="group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left text-[#0D224A] hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]/40 rounded"
                  >
                    <span className="w-[28px] h-[28px] rounded-full bg-[#DC2626] group-hover:bg-[#B91C1C] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                      <ArrowRight className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                    </span>
                    <span className="text-[14.5px] sm:text-[15px] font-semibold text-[#0D224A] leading-tight whitespace-nowrap">
                      {isProposal
                        ? isEn
                          ? 'Accept Proposal'
                          : 'Acepto Propuesta'
                        : isEn
                          ? 'Payment'
                          : 'Pago'}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: Student Profile + Conflict-Free Agreed Schedules */}
            <div
              data-testid="agreements-profile-summary"
              className="space-y-3 text-[13.5px] sm:text-[14px] text-[#222222] leading-snug min-w-0 text-left"
            >
              <div data-testid="agreement-field-goal">
                <div className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#0D224A]">
                  {isEn ? 'GOAL:' : 'OBJETIVO:'}
                </div>
                <div className="mt-0.5 font-normal text-[#222222]">
                  {agreements.studentObjectives ||
                    (isEn ? 'Pending discovery with Voyager' : 'Por conversar con Voyager')}
                </div>
              </div>

              {allInterests.length > 0 && (
                <div data-testid="agreement-field-interests">
                  <div className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#0D224A]">
                    {isEn ? 'INTERESTS:' : 'INTERESES:'}
                  </div>
                  <div className="mt-0.5 font-normal text-[#222222]">{allInterests.join(', ')}</div>
                </div>
              )}

              <div data-testid="agreement-field-teacher">
                <div className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#0D224A]">
                  {isEn ? 'TEACHER:' : 'DOCENTE:'}
                </div>
                <div className="mt-0.5 font-normal text-[#222222]">
                  {agreements.teacherPreferences ||
                    (isEn
                      ? 'Alejandra François (or available teacher)'
                      : 'Alejandra François (o docente disponible)')}
                </div>
              </div>

              {agreements.personalizedLessonsFocus.length > 0 && (
                <div data-testid="agreement-field-lessons-focus">
                  <div className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#0D224A]">
                    {isEn ? 'LESSON FOCUS:' : 'ENFOQUE DE LECCIONES:'}
                  </div>
                  <div className="mt-0.5 font-normal text-[#222222]">
                    {agreements.personalizedLessonsFocus.join(', ')}
                  </div>
                </div>
              )}

              {/* 4. AVAILABLE / CONFIRMED SCHEDULES (pending items live under the Pending warning description) */}
              {hasAvailableOrConfirmedSchedules && (
                <div
                  data-testid="agreements-tiny-calendar"
                  className="space-y-1.5"
                >
                  <div className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#0D224A]">
                    {isEn ? 'AVAILABLE SCHEDULES:' : 'HORARIOS DISPONIBLES:'}
                  </div>

                  {confirmedSchedules.length > 0 && (
                    <div data-testid="agreement-field-schedules" className="space-y-1">
                      {confirmedSchedules.slice(0, 4).map((slot) => {
                        const vis = getStatusVisual(slot.status, isEn);
                        return (
                          <div
                            key={slot.id}
                            className="flex flex-wrap items-baseline gap-x-1.5 text-[12.5px] font-normal text-[#333333]"
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 translate-y-[-1px] ${vis.dotClass}`}
                            />
                            <span className="font-normal text-[#222222]">{slot.title}</span>
                            <span className="font-normal text-[#595959]">
                              {slot.dateKey} · {slot.startTime}
                            </span>
                            <span className={`text-[11px] font-normal ${vis.textClass}`}>
                              — {vis.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {(agreements.availableDays.length > 0 || Boolean(agreements.availableTimeWindows?.trim())) && (
                    <div
                      data-testid="agreement-field-availability"
                      className="text-[13.5px] sm:text-[14px] font-normal text-[#222222]"
                    >
                      {[
                        agreements.availableDays.length > 0 ? agreements.availableDays.join(', ') : '',
                        agreements.availableTimeWindows?.trim() || '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {agreements.introConsultation && (
                <div className="text-[12.5px]">
                  <div className="font-bold text-[#059669]">
                    {isEn ? 'Free 15-min teacher intro:' : 'Consulta gratuita (15 min):'}
                  </div>
                  <div className="mt-0.5 text-[#222222]">
                    {agreements.introConsultation.teacherName} ·{' '}
                    {agreements.introConsultation.dateKey} {agreements.introConsultation.startTime}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 5. PRINT-ONLY STATIONERY LEGAL DISCLOSURES & ACCEPTANCE SIGNATURE FOOTER */}
        <footer
          data-testid="agreements-legal-footer"
          className="hidden voyager-print-only mt-7 pt-3.5 border-t border-[#E2E8F0] text-left space-y-2.5"
        >
          {/* Print-Only Formal Acceptance Signature Block */}
          <div className="hidden voyager-print-only pb-3 mb-2 border-b border-[#E2E8F0]">
            <div className="grid grid-cols-2 gap-8 pt-4 text-[11px] text-[#374151]">
              <div>
                <div className="border-b border-[#94A3B8] h-6" />
                <div className="mt-1 font-semibold text-[#0D224A]">
                  {isEn ? 'Accepted by (Student / Parent / Sponsor)' : 'Aceptado por (Estudiante / Padre o Tutor / Empresa)'}
                </div>
              </div>
              <div>
                <div className="border-b border-[#94A3B8] h-6" />
                <div className="mt-1 font-semibold text-[#0D224A]">
                  {isEn ? 'Date of Acceptance' : 'Fecha de Aceptación'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 text-[11px] text-[#595959] leading-relaxed">
            <button
              type="button"
              data-testid="proposal-legal-info-icon"
              onClick={() => setLegalExpanded((prev) => !prev)}
              aria-expanded={legalExpanded}
              title={isEn ? 'Legal disclosures & terms' : 'Avisos legales y condiciones'}
              className="mt-[1px] p-0 bg-transparent border-0 text-[#0D224A] hover:opacity-75 transition-opacity cursor-pointer shrink-0"
            >
              <Info className="w-[15px] h-[15px]" strokeWidth={2} />
            </button>

            <div className="min-w-0 space-y-1">
              <p className="m-0">
                <strong className="font-semibold text-[#0D224A]">
                  {isEn ? 'Legal Notice & Proposal Terms:' : 'Aviso Legal y Condiciones de la Propuesta:'}
                </strong>{' '}
                {isEn
                  ? `This official proposal (#${folioNumber}) issued by USA VOYAGER™ is valid for 14 calendar days (until ${validUntilText}). It is non-binding and creates no automatic charge until formally accepted and completed in Payment.`
                  : `Esta propuesta oficial (#${folioNumber}) emitida por USA VOYAGER™ tiene una vigencia de 14 días naturales (hasta el ${validUntilText}). Es informativa y no genera ningún cobro automático hasta su aceptación formal en la etapa de Pago.`}
              </p>

              <p className={`m-0 ${legalExpanded ? 'block' : 'hidden voyager-print-only'}`}>
                {isEn
                  ? 'Live teacher class times are cross-checked against each teacher’s calendar and remain subject to final scheduling confirmation. Rescheduling requires 24 hours’ notice; unconfirmed human-class hours remain protected under USA Voyager’s refund and credit policy. For minors or sponsored plans, guardian or company authorization is required prior to billing. Reminder emails and complimentary academic materials are sent exclusively with explicit consent and may be unsubscribed at any time.'
                  : 'Los horarios con docente se verifican contra la agenda de cada profesor y quedan sujetos a confirmación final. Las reprogramaciones requieren 24 horas de anticipación; las horas con docente no confirmadas quedan protegidas por la política de reembolso y saldo a favor de USA Voyager. En menores de edad o planes patrocinados se requiere autorización del tutor o empresa antes del cobro. Los correos recordatorios y el material académico gratuito se envían únicamente con permiso explícito y pueden cancelarse en cualquier momento.'}
              </p>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};

export default RequirementsAgreementsBubble;
