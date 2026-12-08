import React, { useEffect, useMemo, useState } from 'react';
import { Volume2 } from 'lucide-react';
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

interface RequirementsAgreementsBubbleProps {
  selectedLang: 'EN' | 'ES';
  onAskVoyager?: (prompt: string) => void;
  onStopVoyagerAudio?: () => void;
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

export const RequirementsAgreementsBubble: React.FC<RequirementsAgreementsBubbleProps> = ({
  selectedLang,
  onAskVoyager,
  onStopVoyagerAudio,
}) => {
  const isEn = selectedLang === 'EN';
  const [agreements, setAgreements] = useState<CommercialRequirementsAgreements>(() =>
    readCommercialAgreements()
  );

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

  const modalityLabel =
    agreements.membershipModality === 'annual'
      ? isEn
        ? 'Annual'
        : 'Anual'
      : agreements.membershipModality === 'semiannual'
        ? isEn
          ? 'Semiannual (6 months)'
          : 'Semestral (6 meses)'
        : isEn
          ? 'Monthly'
          : 'Mensual';

  const classFormatLabel =
    agreements.classFormatPreference === 'both'
      ? isEn
        ? 'Group + private classes with teacher'
        : 'Clases grupales y privadas con docente'
      : agreements.classFormatPreference === 'private'
        ? isEn
          ? 'Private 1-on-1 classes with teacher'
          : 'Clases privadas 1 a 1 con docente'
        : agreements.classFormatPreference === 'group'
          ? isEn
            ? 'Group classes with teacher'
            : 'Clases grupales con docente'
          : agreements.classFormatPreference === 'autonomous_only'
            ? isEn
              ? 'Autonomous Voyager practice (teacher classes optional)'
              : 'Práctica autónoma con Voyager (clases con docente opcionales)'
            : isEn
              ? 'To be defined with Voyager'
              : 'Por definir con Voyager';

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

  const servicesSummary = isEn
    ? `${agreements.selectedServices.voyagerHours}h Voyager · ${agreements.selectedServices.personalizedLessons} personalized lessons · ${agreements.selectedServices.groupTeacherHours}h group teacher · ${agreements.selectedServices.privateTeacherHours}h private teacher`
    : `${agreements.selectedServices.voyagerHours} h Voyager · ${agreements.selectedServices.personalizedLessons} lecciones personalizadas · ${agreements.selectedServices.groupTeacherHours} h grupales con docente · ${agreements.selectedServices.privateTeacherHours} h privadas con docente`;

  const allInterests = [
    ...agreements.personalInterests,
    ...agreements.professionalInterests.filter(
      (p) => !agreements.personalInterests.some((i) => i.toLowerCase() === p.toLowerCase())
    ),
  ];

  const handleReviewOrModifyWithVoyager = () => {
    onStopVoyagerAudio?.();
    if (!onAskVoyager) return;
    const prompt = isEn
      ? `[AUTO_SYSTEM: REVIEW & MODIFY REQUIREMENTS AND AGREEMENTS BUBBLE]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
The client clicked on the "Requirements & Agreements" bubble below the calendar. Briefly summarize their current requirements and agreements in 2-3 natural sentences and ask what they would like to adjust or confirm. Remember: update the bubble live via \`update_commercial_agreements\` or \`configure_custom_membership\` or \`coordinate_commercial_schedule\` whenever they ask for any change. Speak aloud in your official Voyager voice only.`
      : `[AUTO_SYSTEM: REVISAR Y MODIFICAR BURBUJA DE REQUISITOS Y ACUERDOS]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
El cliente hizo clic en la burbuja «Requisitos y acuerdos» debajo del calendario. Resume brevemente en 2 o 3 oraciones naturales sus requisitos y acuerdos vigentes y pregúntale qué desea modificar, agregar o confirmar. Recuerda actualizar la burbuja en vivo con \`update_commercial_agreements\`, \`configure_custom_membership\` o \`coordinate_commercial_schedule\` ante cualquier cambio verbal. Habla en voz alta únicamente con tu voz oficial de Voyager.`;
    onAskVoyager(prompt);
  };

  const rows: Array<{ label: string; value: React.ReactNode }> = [
    {
      label: isEn ? 'Student objectives' : 'Objetivos del estudiante',
      value:
        agreements.studentObjectives ||
        (isEn ? 'Pending discovery with Voyager' : 'Por conversar con Voyager'),
    },
    {
      label: isEn ? 'Personal & professional interests' : 'Intereses personales y profesionales',
      value:
        allInterests.length > 0
          ? allInterests.join(', ')
          : isEn
            ? 'To be added during conversation'
            : 'Se completarán durante la conversación',
    },
    {
      label: isEn ? 'Available budget' : 'Presupuesto disponible',
      value:
        agreements.budgetText ||
        (typeof agreements.budgetMonthlyUsd === 'number' && agreements.budgetMonthlyUsd > 0
          ? `$${agreements.budgetMonthlyUsd}/mes`
          : isEn
            ? 'Flexible / to be defined'
            : 'Por definir'),
    },
    {
      label: isEn ? 'Membership modality' : 'Modalidad de membresía',
      value: (
        <span>
          <strong className="font-semibold text-[#162946]">{modalityLabel}</strong> ·{' '}
          <span className="font-semibold text-[#333333]">{breakdown.formattedPrice}</span>
          {breakdown.activeDiscountPercent > 0 && (
            <span className="ml-2 font-semibold text-[#059669]">
              ({isEn ? 'Saves' : 'Ahorro'} {breakdown.formattedSavingsAmount} · {breakdown.activeDiscountPercent}% ·{' '}
              {breakdown.formattedMonthlyEquivalent}/{isEn ? 'mo' : 'mes'})
            </span>
          )}
        </span>
      ),
    },
    {
      label: isEn ? 'Selected services' : 'Servicios seleccionados',
      value: servicesSummary,
    },
    {
      label: isEn ? 'Available days & times' : 'Días y horarios disponibles',
      value:
        agreements.availableDays.length > 0 || agreements.availableTimeWindows
          ? [agreements.availableDays.join(', '), agreements.availableTimeWindows].filter(Boolean).join(' · ')
          : isEn
            ? 'To be coordinated verbally with Voyager'
            : 'Por coordinar verbalmente con Voyager',
    },
    {
      label: isEn ? 'Teacher preferences' : 'Preferencias de profesores',
      value:
        agreements.teacherPreferences ||
        (isEn ? 'Lead teacher Alejandra François (or available teacher)' : 'Docente principal Alejandra François (o docente disponible)'),
    },
    {
      label: isEn ? 'Group or private classes' : 'Clases grupales o privadas',
      value: classFormatLabel,
    },
    {
      label: isEn ? 'Personalized lessons' : 'Lecciones personalizadas',
      value:
        agreements.personalizedLessonsFocus.length > 0
          ? `${agreements.selectedServices.personalizedLessons} (${agreements.personalizedLessonsFocus.join(', ')})`
          : `${agreements.selectedServices.personalizedLessons} ${isEn ? 'monthly lessons selected' : 'lecciones mensuales seleccionadas'}`,
    },
    {
      label: isEn ? 'Negotiated additional benefits' : 'Beneficios adicionales negociados',
      value:
        negotiatedBenefits.length > 0 ? (
          <span className="font-semibold text-[#059669]">{negotiatedBenefits.join(' · ')}</span>
        ) : isEn ? (
          'English diagnostic + 1 free monthly hour with Voyager'
        ) : (
          'Diagnóstico de inglés + 1 hora mensual gratuita con Voyager'
        ),
    },
  ];

  return (
    <div
      id="voyager-requirements-agreements-bubble"
      data-testid="requirements-agreements-bubble"
      className="relative mt-6 w-full text-left font-sans"
    >
      {/* Subtle conversation-bubble tail pointing upward toward calendar */}
      <div
        aria-hidden="true"
        className="ml-8 w-3.5 h-3.5 bg-white border-l border-t border-[#D3DAE6] rotate-45 -mb-[8px] relative z-10"
      />

      <div className="relative bg-white border border-[#D3DAE6] rounded-[20px] rounded-tl-[8px] px-5 sm:px-6 py-5 text-left">
        {/* Bubble Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-[#E5EAF2]">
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
                {isEn ? 'Requirements & agreements' : 'Requisitos y acuerdos'}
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
            <div>
              {agreements.availabilitySource === 'google_calendar_live'
                ? isEn
                  ? 'Google Calendar live'
                  : 'Google Calendar en vivo'
                : isEn
                  ? 'Demo availability simulation'
                  : 'Simulación de disponibilidad (Demo)'}
            </div>
          </div>
        </div>

        {/* Organized Requirements & Agreements Grid */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3 text-left">
          {rows.map((row) => (
            <div key={row.label} className="min-w-0 text-left">
              <div className="text-[11.5px] font-bold uppercase tracking-[0.03em] text-[#595959]">
                {row.label}
              </div>
              <div className="mt-0.5 text-[13.5px] font-normal text-[#222222] leading-snug">
                {row.value}
              </div>
            </div>
          ))}
        </div>

        {/* Agreed Schedules (Color-coded: Green #059669 / Yellow / Red) */}
        <div className="mt-4 pt-3.5 border-t border-[#E5EAF2] space-y-2 text-left">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] font-bold uppercase tracking-[0.03em] text-[#595959]">
              {isEn ? 'Agreed schedules' : 'Horarios acordados'}
            </span>
            <span className="flex flex-wrap items-center gap-3 text-[11.5px] text-[#595959]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#059669]" />
                {isEn ? 'Confirmed' : 'Confirmado'}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#D97706]" />
                {isEn ? 'Pending' : 'Pendiente'}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#DC2626]" />
                {isEn ? 'Conflict' : 'Conflicto'}
              </span>
            </span>
          </div>

          {agreements.agreedSchedules.length === 0 ? (
            <p className="text-[13px] font-normal text-[#595959]">
              {isEn
                ? 'No sessions scheduled yet. Tell Voyager your preferred days and times to check availability.'
                : 'Aún no hay horarios coordinados. Cuéntale a Voyager tus días y horas disponibles para consultar agenda.'}
            </p>
          ) : (
            <div className="space-y-1.5">
              {agreements.agreedSchedules.map((slot) => {
                const vis = getStatusVisual(slot.status, isEn);
                return (
                  <div
                    key={slot.id}
                    className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px] text-[#222222]"
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 translate-y-[-1px] ${vis.dotClass}`} />
                    <span className="font-semibold text-[#162946]">{slot.title}</span>
                    <span className="text-[#595959]">
                      {slot.dateKey} · {slot.startTime} ({slot.durationMinutes} min
                      {slot.recurrence === 'weekly' ? (isEn ? ', weekly' : ', semanal') : ''})
                    </span>
                    <span className={`font-semibold text-[12px] ${vis.textClass}`}>— {vis.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 15-Minute Free Intro Consultation, Special Requests & Pending Confirmations */}
        {(agreements.introConsultation ||
          agreements.specialRequests.length > 0 ||
          agreements.pendingConfirmations.length > 0 ||
          agreements.pendingObjections.length > 0) && (
          <div className="mt-4 pt-3.5 border-t border-[#E5EAF2] space-y-2.5 text-left">
            {agreements.introConsultation && (
              <div className="text-[13px] text-[#222222]">
                <span className="font-bold text-[#059669]">
                  {isEn ? 'Free 15-min teacher intro: ' : 'Consulta introductoria gratuita (15 min): '}
                </span>
                <span>
                  {agreements.introConsultation.teacherName} · {agreements.introConsultation.dateKey}{' '}
                  {agreements.introConsultation.startTime} (
                  {getStatusVisual(agreements.introConsultation.status, isEn).label})
                </span>
              </div>
            )}

            {agreements.specialRequests.length > 0 && (
              <div>
                <div className="text-[11.5px] font-bold uppercase tracking-[0.03em] text-[#595959]">
                  {isEn ? 'Special requests' : 'Solicitudes especiales'}
                </div>
                <ul className="mt-1 space-y-1 text-[13px] text-[#222222] list-disc pl-4">
                  {agreements.specialRequests.map((req) => (
                    <li key={req.id}>
                      <span className="font-semibold text-[#DC2626]">
                        {req.requestedDayLabel} {req.requestedTime} ({req.teacherName}):
                      </span>{' '}
                      {req.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {agreements.pendingConfirmations.length > 0 && (
              <div>
                <div className="text-[11.5px] font-bold uppercase tracking-[0.03em] text-[#B45309]">
                  {isEn ? 'Pending confirmations' : 'Acuerdos pendientes de confirmación'}
                </div>
                <ul className="mt-1 space-y-0.5 text-[13px] text-[#333333] list-disc pl-4">
                  {agreements.pendingConfirmations.map((item, idx) => (
                    <li key={`${item}-${idx}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {agreements.pendingObjections.length > 0 && (
              <div>
                <div className="text-[11.5px] font-bold uppercase tracking-[0.03em] text-[#595959]">
                  {isEn ? 'Points to resolve with teacher' : 'Puntos por resolver con docente'}
                </div>
                <ul className="mt-1 space-y-0.5 text-[13px] text-[#333333] list-disc pl-4">
                  {agreements.pendingObjections.map((item, idx) => (
                    <li key={`${item}-${idx}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default RequirementsAgreementsBubble;
