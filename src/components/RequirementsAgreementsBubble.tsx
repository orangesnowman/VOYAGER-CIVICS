import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Check, Volume2 } from 'lucide-react';
import {
  calculateCustomMembershipPrice,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
} from '../config/membershipPricingConfig';
import {
  CustomMembershipUpdateDetail,
  VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT,
} from '../services/customMembershipStore';
import {
  CommercialRequirementsAgreements,
  CommercialScheduleStatus,
  formatNegotiatedBenefitsList,
  readCommercialAgreements,
  syncSelectionIntoCommercialAgreements,
  VOYAGER_COMMERCIAL_AGREEMENTS_EVENT,
} from '../services/commercialNegotiationService';
import { GRADE_SKILL_COLORS } from './GradeBreakdownDonutChart';

interface RequirementsAgreementsBubbleProps {
  selectedLang: 'EN' | 'ES';
  onAskVoyager?: (prompt: string) => void;
  onStopVoyagerAudio?: () => void;
  embeddedInTab?: boolean;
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
      label: isEn ? 'Conflict — attention needed' : 'Conflicto — requiere atención',
    };
  }
  return {
    dotClass: 'bg-[#D97706]',
    textClass: 'text-[#B45309]',
    label: isEn ? 'Pending confirmation' : 'Pendiente de confirmación',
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
  onProceedToPayment,
}) => {
  const isEn = selectedLang === 'EN';
  const [agreements, setAgreements] = useState<CommercialRequirementsAgreements>(() =>
    readCommercialAgreements()
  );
  const [activeSliceId, setActiveSliceId] = useState<AgreementChartSegment['id']>('lessons');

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

    window.addEventListener(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, handleAgreementsUpdated);
    window.addEventListener(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, handleMembershipUpdated);
    return () => {
      window.removeEventListener(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, handleAgreementsUpdated);
      window.removeEventListener(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, handleMembershipUpdated);
    };
  }, []);

  const breakdown = useMemo(
    () => calculateCustomMembershipPrice(agreements.selectedServices, MEMBERSHIP_ADMIN_PRICING_CONFIG),
    [agreements.selectedServices]
  );

  const negotiatedBenefits = useMemo(
    () => formatNegotiatedBenefitsList(agreements.selectedServices, selectedLang),
    [agreements.selectedServices, selectedLang]
  );

  const planTitle = useMemo(() => {
    if (agreements.membershipModality === 'annual') {
      return isEn ? 'Annual membership' : 'Membresía anual';
    }
    if (agreements.membershipModality === 'semiannual') {
      return isEn ? 'Semiannual membership' : 'Membresía semestral';
    }
    return isEn ? 'Monthly membership' : 'Membresía mensual';
  }, [agreements.membershipModality, isEn]);

  const closingModeLabel =
    agreements.closingMode === 'assisted_sale'
      ? isEn
        ? 'Assisted handoff to teacher'
        : 'Venta asistida con docente'
      : agreements.closingMode === 'partial_sale'
        ? isEn
          ? 'Partial sale (autonomous active, human classes pending)'
          : 'Venta parcial (autónomo activo, clases humanas pendientes)'
        : isEn
          ? 'Complete plan'
          : 'Venta completa';

  const { voyagerHours, privateTeacherHours, groupTeacherHours, personalizedLessons } =
    agreements.selectedServices;

  const totalStudyHours = voyagerHours + privateTeacherHours + groupTeacherHours;

  // Integrated 4-service exploded donut segments matching GradeBreakdownDonutChart palette
  const activeSegments: AgreementChartSegment[] = useMemo(() => {
    const all: AgreementChartSegment[] = [
      {
        id: 'voyager',
        label: 'Voyager',
        valueText: formatHrs(voyagerHours),
        fullTitle: isEn ? `Voyager practice: ${formatHrs(voyagerHours)}` : `Práctica con Voyager: ${formatHrs(voyagerHours)}`,
        count: voyagerHours,
        color: GRADE_SKILL_COLORS.vocab, // Indigo #5B5EA6
      },
      {
        id: 'private',
        label: isEn ? 'Private' : 'Privadas',
        valueText: formatHrs(privateTeacherHours),
        fullTitle: isEn ? `Private classes with teacher: ${formatHrs(privateTeacherHours)}` : `Clases privadas con docente: ${formatHrs(privateTeacherHours)}`,
        count: privateTeacherHours,
        color: GRADE_SKILL_COLORS.conf, // Warm Gold #FFCA28
      },
      {
        id: 'group',
        label: isEn ? 'Group' : 'Grupales',
        valueText: formatHrs(groupTeacherHours),
        fullTitle: isEn ? `Group classes with teacher: ${formatHrs(groupTeacherHours)}` : `Clases grupales con docente: ${formatHrs(groupTeacherHours)}`,
        count: groupTeacherHours,
        color: GRADE_SKILL_COLORS.flu, // Coral #F06A67
      },
      {
        id: 'lessons',
        label: isEn ? 'Lessons' : 'Lecciones',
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

  // Ensure activeSliceId points to an active slice when available
  const resolvedActiveSliceId = useMemo(() => {
    if (activeSegments.some((s) => s.id === activeSliceId)) {
      return activeSliceId;
    }
    return activeSegments[activeSegments.length - 1]?.id ?? 'voyager';
  }, [activeSegments, activeSliceId]);

  const viewWidth = 330;
  const viewHeight = 220;
  const cx = viewWidth / 2;
  const cy = viewHeight / 2;
  const outerR = 70;
  const innerR = 42;
  const explodeOffset = 6.5;

  const computedSlices = useMemo(() => {
    if (activeSegments.length === 0) return [];
    const degToRad = (deg: number) => (deg * Math.PI) / 180;

    // Proportional angles with a clean visual floor so small slices stay readable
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

      const p0x = activeSegments.length === 1 ? scx + outerR : scx + outerR * cosA;
      const p0y = activeSegments.length === 1 ? scy : scy + outerR * sinA;
      const elbowR = outerR + 10;
      const p1x = activeSegments.length === 1 ? scx + elbowR : scx + elbowR * cosA;
      const p1y = activeSegments.length === 1 ? scy : scy + elbowR * sinA;
      const tailLen = 9;
      const p2x = p1x + (isRightSide ? tailLen : -tailLen);
      const p2y = p1y;

      return {
        ...seg,
        pathD,
        isExploded,
        isRightSide,
        p0x,
        p0y,
        p1x,
        p1y,
        p2x,
        p2y,
        textX: p2x + (isRightSide ? 5 : -5),
        textY: p2y,
      };
    });

    // Vertical collision avoidance per side so external callouts never overlap
    const adjustSide = (side: typeof baseSlices) => {
      const minGap = 34;
      const minY = 20;
      const maxY = viewHeight - 20;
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

  const hasSchedules =
    agreements.agreedSchedules.length > 0 ||
    agreements.availableDays.length > 0 ||
    Boolean(agreements.availableTimeWindows?.trim());

  // Consolidated scannable Pending items (deduplicated & human-readable)
  const pendingItems = useMemo(() => {
    const items: string[] = [];
    for (const item of agreements.pendingConfirmations) {
      const clean = item.trim();
      if (clean) items.push(clean);
    }
    for (const obj of agreements.pendingObjections) {
      const clean = obj.trim();
      if (clean && !items.some((x) => x.toLowerCase() === clean.toLowerCase())) {
        items.push(clean);
      }
    }
    for (const req of agreements.specialRequests) {
      const summary = `${req.requestedDayLabel} ${req.requestedTime} (${req.teacherName}): ${req.reason}`;
      if (!items.some((x) => x.toLowerCase() === summary.toLowerCase())) {
        items.push(summary);
      }
    }
    if (!hasSchedules) {
      items.push(isEn ? 'schedules to be coordinated' : 'horarios por coordinar');
    }
    return items;
  }, [
    agreements.pendingConfirmations,
    agreements.pendingObjections,
    agreements.specialRequests,
    hasSchedules,
    isEn,
  ]);

  const handleReviewOrModifyWithVoyager = () => {
    onStopVoyagerAudio?.();
    if (!onAskVoyager) return;
    const prompt = isEn
      ? `[AUTO_SYSTEM: REVIEW & MODIFY REQUIREMENTS AND AGREEMENTS BUBBLE]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
The client clicked on the "Requirements & Agreements" summary. Briefly summarize their current requirements and agreements in 2-3 natural sentences and ask what they would like to adjust or confirm. Remember: update the summary live via \`update_commercial_agreements\` or \`configure_custom_membership\` or \`coordinate_commercial_schedule\` whenever they ask for any change. Speak aloud in your official Voyager voice only.`
      : `[AUTO_SYSTEM: REVISAR Y MODIFICAR BURBUJA DE REQUISITOS Y ACUERDOS]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
El cliente hizo clic en «Requisitos y acuerdos». Resume brevemente en 2 o 3 oraciones naturales sus requisitos y acuerdos vigentes y pregúntale qué desea modificar, agregar o confirmar. Recuerda actualizar los acuerdos en vivo con \`update_commercial_agreements\`, \`configure_custom_membership\` o \`coordinate_commercial_schedule\` ante cualquier cambio verbal. Habla en voz alta únicamente con tu voz oficial de Voyager.`;
    onAskVoyager(prompt);
  };

  return (
    <div
      id="voyager-requirements-agreements-bubble"
      data-testid="requirements-agreements-bubble"
      className={`relative ${embeddedInTab ? 'mt-0' : 'mt-6'} w-full text-left font-sans`}
    >
      {/* Subtle conversation-bubble tail (only when rendered standalone under calendar) */}
      {!embeddedInTab && (
        <div
          aria-hidden="true"
          className="ml-8 w-3.5 h-3.5 bg-white border-l border-t border-[#D3DAE6] rotate-45 -mb-[8px] relative z-10"
        />
      )}

      <div
        className={
          embeddedInTab
            ? 'relative bg-white rounded-[16px] sm:rounded-[18px] p-6 sm:p-8 text-left'
            : 'relative bg-white border border-[#D3DAE6] rounded-[20px] rounded-tl-[8px] px-5 sm:px-6 py-5 text-left'
        }
      >
        {/* Standalone Bubble Header (omitted when embedded inside the Acuerdos tab) */}
        {!embeddedInTab && (
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 mb-5 border-b border-[#E5EAF2]">
            <div className="flex items-start gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleReviewOrModifyWithVoyager}
                title={
                  isEn
                    ? 'Talk with Voyager to review or modify your requirements and agreements'
                    : 'Habla con Voyager para revisar o modificar tus requisitos y acuerdos'
                }
                aria-label={
                  isEn
                    ? 'Talk with Voyager to review or modify your requirements and agreements'
                    : 'Habla con Voyager para revisar o modificar tus requisitos y acuerdos'
                }
                className="mt-0.5 p-0 bg-transparent border-0 text-[#162946] hover:opacity-75 transition-opacity cursor-pointer shrink-0"
              >
                <Volume2 className="w-[18px] h-[18px]" strokeWidth={1.9} />
              </button>
              <div className="min-w-0">
                <h4 className="text-[15.5px] sm:text-[16.5px] font-bold text-[#162946] leading-snug text-left">
                  {isEn ? 'Requirements & agreements (Demo)' : 'Requisitos y acuerdos (Demo)'}
                </h4>
                <p className="mt-0.5 text-[12.5px] font-normal text-[#595959] leading-snug text-left">
                  {isEn
                    ? 'Updated automatically as you talk with Voyager. Ask verbally to change any detail.'
                    : 'Actualizado automáticamente mientras conversas con Voyager. Pide verbalmente cualquier ajuste.'}
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right text-[11.5px] text-[#595959] leading-tight">
              <div className="font-semibold text-[#162946]">{closingModeLabel}</div>
            </div>
          </div>
        )}

        {/* TWO-BAND EDITORIAL LAYOUT (Zero dividers)
            Top Band: Exploded 4-color donut chart (left) | Plan & pricing summary (right)
            Bottom Band: Student profile details (left) | Free benefits & flat beige Pending box (right) */}
        <div data-testid="agreements-two-band-layout" className="w-full text-left">
          {/* TOP BAND: Chart (Left) + Plan & Pricing (Right) */}
          <div
            data-testid="agreements-top-band"
            className="grid grid-cols-1 md:grid-cols-[minmax(0,1.22fr)_minmax(0,0.78fr)] gap-6 md:gap-7 items-center text-left"
          >
            {/* TOP-LEFT: Exploded 4-Color Donut Chart with Bent Callout Leader Lines & Integrated Legend */}
            <div
              data-testid="agreements-study-hours-donut"
              className="w-full flex items-center justify-start select-none min-w-0"
            >
              <svg
                viewBox={`0 0 ${viewWidth} ${viewHeight}`}
                role="img"
                aria-label={
                  isEn
                    ? `${formatHrs(totalStudyHours)} study hours and services breakdown`
                    : `Desglose de ${formatHrs(totalStudyHours)} de estudio y servicios`
                }
                className="w-full max-w-[335px] h-auto overflow-visible"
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

                      {/* Bent Callout Leader Line */}
                      <polyline
                        points={`${slice.p0x.toFixed(1)},${slice.p0y.toFixed(1)} ${slice.p1x.toFixed(1)},${slice.p1y.toFixed(1)} ${slice.p2x.toFixed(1)},${slice.p2y.toFixed(1)}`}
                        fill="none"
                        stroke="#6B7280"
                        strokeWidth="2.1"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        className="pointer-events-none transition-all duration-300"
                      />

                      {/* Integrated Callout Legend Text (2 clean lines so it never clips) */}
                      <text
                        data-testid={`agreements-donut-callout-${slice.id}`}
                        x={slice.textX}
                        y={slice.textY - 6.5}
                        textAnchor={slice.isRightSide ? 'start' : 'end'}
                        dominantBaseline="central"
                        fill="#374151"
                        fontSize="12"
                        fontWeight="600"
                        className="font-sans"
                      >
                        {slice.label}
                      </text>
                      <text
                        x={slice.textX}
                        y={slice.textY + 8}
                        textAnchor={slice.isRightSide ? 'start' : 'end'}
                        dominantBaseline="central"
                        fill="#0D224A"
                        fontSize="12"
                        fontWeight="700"
                        className="font-sans"
                        style={{ fontVariantNumeric: 'lining-nums tabular-nums' }}
                      >
                        {slice.valueText}
                      </text>
                    </g>
                  ))
                )}

                {/* Center Total Study Hours */}
                <text
                  x={cx}
                  y={cy - 10}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#0D1E4A"
                  data-testid="agreements-donut-total-hours"
                  fontSize="21"
                  fontWeight="700"
                  className="font-sans select-none"
                  style={{ fontVariantNumeric: 'lining-nums' }}
                >
                  {formatHrs(totalStudyHours)}
                </text>
                <text
                  x={cx}
                  y={cy + 9}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#4B5563"
                  fontSize="10.5"
                  fontWeight="500"
                  className="font-sans select-none"
                >
                  {isEn ? 'Study' : 'Horas de'}
                </text>
                <text
                  x={cx}
                  y={cy + 22}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#4B5563"
                  fontSize="10.5"
                  fontWeight="500"
                  className="font-sans select-none"
                >
                  {isEn ? 'hours' : 'estudio'}
                </text>
              </svg>
            </div>

            {/* TOP-RIGHT: Plan Modality Title, Price, Regular Price & 2-Line Red Savings */}
            <div
              data-testid="agreements-pricing-summary"
              className="flex flex-col items-start justify-center min-w-0 text-left"
            >
              <div
                data-testid="agreements-plan-heading"
                className="text-[15.5px] sm:text-[16.5px] font-bold text-[#0D224A] leading-snug text-left"
              >
                {planTitle}
              </div>

              {/* Price + Inline Struck-Through Regular Price (no .00) */}
              <div
                data-testid="agreements-price-row"
                className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-left [font-variant-numeric:lining-nums_tabular-nums]"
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

              {/* 2-Line Red Savings Message (no small bullet) */}
              {!breakdown.isFreeTier && breakdown.activeDiscountPercent > 0 && (
                <div
                  data-testid="agreements-savings-line"
                  className="mt-2 text-[13px] sm:text-[13.5px] font-semibold text-[#DC2626] leading-snug [font-variant-numeric:lining-nums_tabular-nums] text-left"
                >
                  <div>
                    {isEn
                      ? `Save ${stripTrailingZeroDecimals(breakdown.formattedSavingsAmount)} (${breakdown.activeDiscountPercent}%)`
                      : `Ahorras ${stripTrailingZeroDecimals(breakdown.formattedSavingsAmount)} (${breakdown.activeDiscountPercent}%)`}
                  </div>
                  <div className="mt-0.5">
                    {isEn
                      ? `${stripTrailingZeroDecimals(breakdown.formattedMonthlyEquivalent)}/mo`
                      : `${stripTrailingZeroDecimals(breakdown.formattedMonthlyEquivalent)} al mes`}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* BOTTOM BAND: Profile Details (Left) + Free Benefits & Beige Pending Box (Right) */}
          <div
            data-testid="agreements-bottom-band"
            className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 items-start text-left"
          >
            {/* BOTTOM-LEFT: Student Profile & Preferences (line break after each label, no budget row) */}
            <div
              data-testid="agreements-profile-summary"
              className="space-y-3 text-[13.5px] sm:text-[14px] text-[#222222] leading-snug min-w-0 text-left"
            >
              <div data-testid="agreement-field-goal">
                <div className="font-bold text-[#0D224A]">
                  {isEn ? 'Goal:' : 'Objetivo:'}
                </div>
                <div className="mt-0.5 text-[#222222]">
                  {agreements.studentObjectives ||
                    (isEn ? 'Pending discovery with Voyager' : 'Por conversar con Voyager')}
                </div>
              </div>

              {allInterests.length > 0 && (
                <div data-testid="agreement-field-interests">
                  <div className="font-bold text-[#0D224A]">
                    {isEn ? 'Interests:' : 'Intereses:'}
                  </div>
                  <div className="mt-0.5 text-[#222222]">{allInterests.join(', ')}</div>
                </div>
              )}

              <div data-testid="agreement-field-teacher">
                <div className="font-bold text-[#0D224A]">
                  {isEn ? 'Teacher:' : 'Docente:'}
                </div>
                <div className="mt-0.5 text-[#222222]">
                  {agreements.teacherPreferences ||
                    (isEn
                      ? 'Alejandra François (or available teacher)'
                      : 'Alejandra François (o docente disponible)')}
                </div>
              </div>

              {agreements.personalizedLessonsFocus.length > 0 && (
                <div data-testid="agreement-field-lessons-focus">
                  <div className="font-bold text-[#0D224A]">
                    {isEn ? 'Lesson focus:' : 'Enfoque de lecciones:'}
                  </div>
                  <div className="mt-0.5 text-[#222222]">
                    {agreements.personalizedLessonsFocus.join(', ')}
                  </div>
                </div>
              )}

              {agreements.agreedSchedules.length > 0 ? (
                <div data-testid="agreement-field-schedules">
                  <div className="font-bold text-[#0D224A]">
                    {isEn ? 'Agreed schedules:' : 'Horarios acordados:'}
                  </div>
                  <div className="mt-1 space-y-1">
                    {agreements.agreedSchedules.map((slot) => {
                      const vis = getStatusVisual(slot.status, isEn);
                      return (
                        <div
                          key={slot.id}
                          className="flex flex-wrap items-baseline gap-x-1.5 text-[13px] text-[#333333]"
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 translate-y-[-1px] ${vis.dotClass}`}
                          />
                          <span className="font-semibold text-[#0D224A]">{slot.title}</span>
                          <span className="text-[#595959]">
                            {slot.dateKey} · {slot.startTime} ({slot.durationMinutes} min)
                          </span>
                          <span className={`text-[12px] font-semibold ${vis.textClass}`}>
                            — {vis.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                (agreements.availableDays.length > 0 || agreements.availableTimeWindows) && (
                  <div data-testid="agreement-field-availability">
                    <div className="font-bold text-[#0D224A]">
                      {isEn ? 'Availability:' : 'Disponibilidad:'}
                    </div>
                    <div className="mt-0.5 text-[#222222]">
                      {[agreements.availableDays.join(', '), agreements.availableTimeWindows]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                )
              )}

              {agreements.introConsultation && (
                <div className="text-[13px]">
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

            {/* BOTTOM-RIGHT: Included Free & Negotiated Benefits + Flat Beige Pending Box */}
            <div className="flex flex-col justify-between space-y-4 min-w-0 text-left">
              <div
                data-testid="agreements-benefits-section"
                className="text-[13.5px] sm:text-[14px] text-[#222222] leading-snug"
              >
                <div className="font-bold text-[#0D224A]">
                  {isEn ? 'Included benefits:' : 'Beneficios gratuitos:'}
                </div>
                <ul className="mt-1 space-y-1 list-none p-0 m-0">
                  <li className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="w-[5px] h-[5px] rounded-full bg-[#0D224A] mt-[7px] shrink-0"
                    />
                    <span>{isEn ? 'English diagnostic' : 'Diagnóstico de inglés'}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="w-[5px] h-[5px] rounded-full bg-[#0D224A] mt-[7px] shrink-0"
                    />
                    <span>
                      {isEn
                        ? '+1 free monthly hr with Voyager'
                        : '+1 hr mensual gratuita con Voyager'}
                    </span>
                  </li>
                  {negotiatedBenefits.map((benefit, idx) => (
                    <li key={`${benefit}-${idx}`} className="flex items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="w-[5px] h-[5px] rounded-full bg-[#DC2626] mt-[7px] shrink-0"
                      />
                      <span className="font-semibold text-[#DC2626]">{benefit}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Flat Beige Pending Box (no outline, no glow/shadow, warning icon) */}
              {pendingItems.length > 0 ? (
                <div
                  data-testid="agreements-pending-callout"
                  className="bg-[#F5EFE6] border-0 shadow-none rounded-[12px] px-4 py-3 text-[13px] text-[#222222] leading-snug text-left flex items-start gap-2.5"
                >
                  <AlertTriangle
                    data-testid="agreements-pending-icon"
                    className="w-[17px] h-[17px] text-[#B45309] shrink-0 mt-[1px]"
                    strokeWidth={2.2}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <strong className="font-bold text-[#0D224A]">
                      {isEn ? 'Pending:' : 'Pendiente:'}
                    </strong>{' '}
                    <span>{pendingItems.join('; ')}.</span>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="agreements-ready-callout"
                  className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#059669]"
                >
                  <Check className="w-4 h-4 shrink-0" strokeWidth={2.8} aria-hidden="true" />
                  <span>
                    {isEn
                      ? 'All details confirmed and ready for payment.'
                      : 'Todos los detalles están confirmados para continuar al pago.'}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* BOTTOM CTA: Red Circular Arrow + Pago */}
          {onProceedToPayment && (
            <div className="mt-6 flex items-center justify-start">
              <button
                type="button"
                data-testid="agreements-continue-to-payment"
                onClick={onProceedToPayment}
                className="group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left text-[#0D224A] hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]/40 rounded"
              >
                <span className="w-[28px] h-[28px] rounded-full bg-[#DC2626] group-hover:bg-[#B91C1C] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                  <ArrowRight className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                </span>
                <span className="text-[14.5px] sm:text-[15px] font-semibold text-[#0D224A] leading-tight whitespace-nowrap">
                  {isEn ? 'Payment' : 'Pago'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default RequirementsAgreementsBubble;
