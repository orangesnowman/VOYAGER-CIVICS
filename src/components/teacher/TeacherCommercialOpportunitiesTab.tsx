import React, { useEffect, useState } from 'react';
import {
  BillingCycle,
  calculateCustomMembershipPrice,
  CustomMembershipSelection,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
} from '../../config/membershipPricingConfig';
import {
  CommercialOpportunityOutcome,
  CommercialOpportunityRecord,
  formatNegotiatedBenefitsList,
  readCommercialOpportunities,
  syncCommercialOpportunitiesFromBackend,
  teacherUpdateOpportunityProposal,
  VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT,
} from '../../services/commercialNegotiationService';

interface TeacherCommercialOpportunitiesTabProps {
  selectedLang: 'EN' | 'ES';
}

const OUTCOME_LABELS: Record<CommercialOpportunityOutcome, { EN: string; ES: string }> = {
  negotiating: { EN: 'Negotiating', ES: 'En negociación' },
  intro_scheduled: { EN: '15-min Intro Scheduled', ES: 'Consulta 15 min agendada' },
  assisted_handoff: { EN: 'Assisted Sale (Handoff)', ES: 'Venta asistida (Transferida)' },
  partial_sale: { EN: 'Partial Sale', ES: 'Venta parcial' },
  full_sale: { EN: 'Complete Sale', ES: 'Venta completa' },
  follow_up_paused: { EN: 'Follow-up Paused', ES: 'Seguimiento en pausa' },
  closed_no_purchase: { EN: 'Closed — No Purchase', ES: 'Cerrada sin compra' },
};

export const TeacherCommercialOpportunitiesTab: React.FC<TeacherCommercialOpportunitiesTabProps> = ({
  selectedLang,
}) => {
  const isEn = selectedLang === 'EN';
  const [opportunities, setOpportunities] = useState<CommercialOpportunityRecord[]>(() =>
    readCommercialOpportunities()
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    () => readCommercialOpportunities()[0]?.id || null
  );

  // Teacher live proposal edit draft
  const [draftSelection, setDraftSelection] = useState<CustomMembershipSelection | null>(null);
  const [draftOutcome, setDraftOutcome] = useState<CommercialOpportunityOutcome>('negotiating');
  const [teacherNotes, setTeacherNotes] = useState<string>('');
  const [saveFeedback, setSaveFeedback] = useState<string>('');

  useEffect(() => {
    syncCommercialOpportunitiesFromBackend().then((synced) => {
      setOpportunities(synced);
      if (synced.length > 0 && !selectedId) {
        setSelectedId(synced[0].id);
      }
    });

    const handleRefresh = () => {
      const latest = readCommercialOpportunities();
      setOpportunities(latest);
      if (latest.length > 0 && !selectedId) {
        setSelectedId(latest[0].id);
      }
    };
    window.addEventListener(VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT, handleRefresh);
    return () => {
      window.removeEventListener(VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT, handleRefresh);
    };
  }, [selectedId]);

  const selectedOpp = opportunities.find((o) => o.id === selectedId) || opportunities[0] || null;

  useEffect(() => {
    if (!selectedOpp) {
      setDraftSelection(null);
      return;
    }
    setDraftSelection({ ...selectedOpp.proposalSnapshot });
    setDraftOutcome(selectedOpp.outcome);
    setTeacherNotes(selectedOpp.teacherNotes || '');
    setSaveFeedback('');
  }, [selectedOpp?.id, selectedOpp?.updatedAt]);

  const liveBreakdown = draftSelection
    ? calculateCustomMembershipPrice(draftSelection, MEMBERSHIP_ADMIN_PRICING_CONFIG)
    : null;

  const handleSaveTeacherProposal = (confirmPending: boolean = false) => {
    if (!selectedOpp || !draftSelection) return;
    const updated = teacherUpdateOpportunityProposal({
      opportunityId: selectedOpp.id,
      updatedSelection: draftSelection,
      teacherNotes,
      outcome: draftOutcome,
      confirmAllPendingSchedules: confirmPending,
    });
    if (updated) {
      setOpportunities(readCommercialOpportunities());
      setSaveFeedback(
        confirmPending
          ? isEn
            ? 'Proposal updated and pending schedules confirmed (#059669). Synced to student calculator and Requirements bubble.'
            : 'Propuesta actualizada y horarios pendientes confirmados (#059669). Sincronizado con la calculadora y la burbuja del estudiante.'
          : isEn
            ? 'Updated proposal saved and synced to student calculator and Requirements bubble.'
            : 'Propuesta actualizada guardada y sincronizada con la calculadora y la burbuja del estudiante.'
      );
    }
  };

  const handleResolveReorg = (reorgId: string, status: 'resolved' | 'alternative_proposed' | 'declined') => {
    if (!selectedOpp || !draftSelection) return;
    const updated = teacherUpdateOpportunityProposal({
      opportunityId: selectedOpp.id,
      updatedSelection: draftSelection,
      teacherNotes,
      resolveReorganizationId: reorgId,
      reorganizationStatus: status,
      reorganizationNote:
        status === 'resolved'
          ? 'Reorganización voluntaria confirmada con consentimiento de las partes.'
          : status === 'alternative_proposed'
            ? 'Docente propuso un horario alternativo compatible.'
            : 'No fue posible reorganizar la clase existente; se mantienen alternativas.',
    });
    if (updated) {
      setOpportunities(readCommercialOpportunities());
      setSaveFeedback(
        isEn
          ? 'Schedule reorganization status updated.'
          : 'Estado de solicitud de reorganización actualizado.'
      );
    }
  };

  return (
    <div
      data-testid="teacher-commercial-opportunities-panel"
      className="w-full text-left font-sans space-y-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3 pb-3 border-b border-neutral-200">
        <div>
          <h2 className="text-[17px] font-bold text-[#162946]">
            {isEn ? 'Commercial Follow-up & Assisted Sales' : 'Seguimiento Comercial y Ventas Asistidas'}
          </h2>
          <p className="mt-0.5 text-[13px] text-neutral-600">
            {isEn
              ? 'Review client requirements, 15-minute intro consultations, schedule reorganization requests, and resume commercial negotiation directly.'
              : 'Consulta perfiles de clientes, consultas introductorias de 15 min, solicitudes de reorganización y retoma la negociación modificando la propuesta comercial.'}
          </p>
        </div>
        <span className="text-[12px] font-semibold text-neutral-500">
          {isEn ? 'Demo pilot registry · No real billing' : 'Registro piloto demo · Sin cobros reales'}
        </span>
      </div>

      {opportunities.length === 0 ? (
        <div className="p-6 bg-white border border-neutral-200 rounded-2xl text-left">
          <p className="text-[14px] font-semibold text-[#162946]">
            {isEn ? 'No active commercial opportunities yet.' : 'Aún no hay oportunidades comerciales registradas.'}
          </p>
          <p className="mt-1 text-[13px] text-neutral-600">
            {isEn
              ? 'When Voyager transfers a negotiation, schedules a free 15-minute intro consultation, or a student clicks Start in Membership, the complete dossier will appear here automatically.'
              : 'Cuando Voyager transfiera una negociación, agende una consulta gratuita de 15 minutos o un estudiante presione «Empieza» en Membresía, su expediente comercial completo aparecerá aquí automáticamente.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left list of opportunities */}
          <div className="lg:col-span-4 space-y-2.5">
            {opportunities.map((opp) => {
              const isSelected = selectedOpp?.id === opp.id;
              const hasConflict = opp.agreements.agreedSchedules.some((s) => s.status === 'conflict_attention');
              const hasPending = opp.agreements.agreedSchedules.some((s) => s.status === 'pending_confirmation');
              const dotClass = hasConflict
                ? 'bg-[#DC2626]'
                : hasPending || opp.outcome === 'intro_scheduled' || opp.outcome === 'assisted_handoff'
                  ? 'bg-[#D97706]'
                  : 'bg-[#059669]';
              return (
                <button
                  key={opp.id}
                  type="button"
                  onClick={() => setSelectedId(opp.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#F8FAFC] border-[#162946]'
                      : 'bg-white border-neutral-200 hover:border-neutral-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[14px] text-[#162946] truncate">
                      {opp.studentName}
                    </span>
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotClass}`} />
                  </div>
                  <div className="mt-1 text-[12.5px] font-semibold text-neutral-700">
                    {OUTCOME_LABELS[opp.outcome][selectedLang]} · {opp.pricingBreakdown.formattedPrice}
                  </div>
                  {opp.agreements.introConsultation && (
                    <div className="mt-1 text-[12px] font-semibold text-[#059669]">
                      {isEn ? '15-min intro: ' : 'Consulta 15 min: '}
                      {opp.agreements.introConsultation.dateKey} {opp.agreements.introConsultation.startTime}
                    </div>
                  )}
                  {opp.handoffReason && (
                    <p className="mt-1 text-[12px] text-neutral-500 line-clamp-2">{opp.handoffReason}</p>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right detail & proposal negotiation workspace */}
          {selectedOpp && draftSelection && liveBreakdown && (
            <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-2xl p-5 sm:p-6 space-y-5">
              {/* Client profile & status summary */}
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-neutral-200">
                <div>
                  <h3 className="text-[16.5px] font-bold text-[#162946]">{selectedOpp.studentName}</h3>
                  <p className="text-[12.5px] text-neutral-600">
                    {selectedOpp.studentEmail || selectedOpp.studentId} ·{' '}
                    {isEn ? 'Follow-up consent:' : 'Autorización de seguimiento:'}{' '}
                    <strong className="font-semibold text-[#162946]">
                      {selectedOpp.agreements.followUpConsent.declinedFurtherContact ||
                      !selectedOpp.agreements.followUpConsent.authorized
                        ? isEn
                          ? 'Do not contact'
                          : 'No contactar (respetar preferencia)'
                        : isEn
                          ? `Authorized (${selectedOpp.agreements.followUpConsent.preferredChannel || 'in-app'})`
                          : `Autorizado (${selectedOpp.agreements.followUpConsent.preferredChannel || 'en app'})`}
                    </strong>
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <div className="text-[22px] font-bold text-[#595959] leading-none">
                    {liveBreakdown.formattedPrice}
                  </div>
                  {liveBreakdown.activeDiscountPercent > 0 && (
                    <div className="mt-1 text-[12px] font-semibold text-[#059669]">
                      {isEn
                        ? `Saves ${liveBreakdown.formattedSavingsAmount} (${liveBreakdown.activeDiscountPercent}%) · ${liveBreakdown.formattedMonthlyEquivalent}/mo`
                        : `Ahorra ${liveBreakdown.formattedSavingsAmount} (${liveBreakdown.activeDiscountPercent}%) · ${liveBreakdown.formattedMonthlyEquivalent}/mes`}
                    </div>
                  )}
                </div>
              </div>

              {/* Client Dossier Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                    {isEn ? 'Objectives & Interests' : 'Objetivos e intereses'}
                  </div>
                  <p className="mt-0.5 text-neutral-800">
                    {selectedOpp.agreements.studentObjectives || '—'}
                  </p>
                  {selectedOpp.agreements.personalInterests.length > 0 && (
                    <p className="mt-0.5 text-neutral-600 text-[12.5px]">
                      {selectedOpp.agreements.personalInterests.join(', ')}
                    </p>
                  )}
                </div>
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                    {isEn ? 'Budget & Availability' : 'Presupuesto y disponibilidad'}
                  </div>
                  <p className="mt-0.5 text-neutral-800">
                    {selectedOpp.agreements.budgetText || (isEn ? 'Not specified' : 'No especificado')}
                  </p>
                  <p className="mt-0.5 text-neutral-600 text-[12.5px]">
                    {[
                      selectedOpp.agreements.availableDays.join(', '),
                      selectedOpp.agreements.availableTimeWindows,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </p>
                </div>
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                    {isEn ? 'Pending Objections / Handoff Reason' : 'Objeciones y motivo de transferencia'}
                  </div>
                  <p className="mt-0.5 text-neutral-800">
                    {selectedOpp.handoffReason ||
                      (selectedOpp.agreements.pendingObjections.length > 0
                        ? selectedOpp.agreements.pendingObjections.join('; ')
                        : isEn
                          ? 'None recorded'
                          : 'Sin objeciones pendientes')}
                  </p>
                </div>
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                    {isEn ? 'Negotiated Benefits' : 'Beneficios negociados'}
                  </div>
                  <p className="mt-0.5 text-[#059669] font-semibold">
                    {formatNegotiatedBenefitsList(draftSelection, selectedLang).join(' · ') ||
                      (isEn ? 'Standard free diagnostic + 1h Voyager' : 'Diagnóstico + 1 h Voyager incluidos')}
                  </p>
                </div>
              </div>

              {/* 15-Minute Intro Consultation & Schedule Reorganization Requests */}
              {(selectedOpp.agreements.introConsultation ||
                selectedOpp.agreements.specialRequests.length > 0 ||
                selectedOpp.agreements.agreedSchedules.length > 0) && (
                <div className="pt-4 border-t border-neutral-200 space-y-3 text-[13px]">
                  {selectedOpp.agreements.introConsultation && (
                    <div>
                      <span className="font-bold text-[#059669]">
                        {isEn ? 'Free 15-min intro consultation: ' : 'Consulta introductoria gratuita (15 min): '}
                      </span>
                      <span>
                        {selectedOpp.agreements.introConsultation.dateKey} ·{' '}
                        {selectedOpp.agreements.introConsultation.startTime} (
                        {selectedOpp.agreements.introConsultation.status})
                      </span>
                    </div>
                  )}

                  {selectedOpp.agreements.agreedSchedules.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                        {isEn ? 'Coordinated schedules' : 'Horarios coordinados'}
                      </div>
                      {selectedOpp.agreements.agreedSchedules.map((s) => (
                        <div key={s.id} className="flex items-center gap-2 text-[12.5px]">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              s.status === 'confirmed'
                                ? 'bg-[#059669]'
                                : s.status === 'conflict_attention'
                                  ? 'bg-[#DC2626]'
                                  : 'bg-[#D97706]'
                            }`}
                          />
                          <span className="font-semibold text-[#162946]">{s.title}</span>
                          <span className="text-neutral-600">
                            {s.dateKey} {s.startTime}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedOpp.agreements.specialRequests.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#DC2626]">
                        {isEn ? 'Schedule Reorganization Requests' : 'Solicitudes de reorganización de horarios'}
                      </div>
                      {selectedOpp.agreements.specialRequests.map((req) => (
                        <div
                          key={req.id}
                          className="p-3 rounded-xl border border-neutral-200 bg-neutral-50 space-y-2"
                        >
                          <div className="text-[12.5px] text-neutral-800">
                            <strong>
                              {req.requestedDayLabel} {req.requestedTime}:
                            </strong>{' '}
                            {req.reason}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleResolveReorg(req.id, 'resolved')}
                              className="px-3 py-1 rounded-full bg-[#059669] text-white text-[12px] font-semibold cursor-pointer"
                            >
                              {isEn ? 'Approve after student consent' : 'Aprobar tras consentimiento'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResolveReorg(req.id, 'alternative_proposed')}
                              className="px-3 py-1 rounded-full bg-white border border-[#162946] text-[#162946] text-[12px] font-semibold cursor-pointer"
                            >
                              {isEn ? 'Propose alternative slot' : 'Proponer horario alternativo'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Teacher Live Proposal Editor */}
              <div className="pt-4 border-t border-neutral-200 space-y-3">
                <div className="text-[12px] font-bold uppercase tracking-wider text-[#162946]">
                  {isEn ? 'Resume Negotiation & Edit Proposal' : 'Retomar negociación y modificar propuesta'}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[12.5px]">
                  <label className="space-y-1">
                    <span className="block font-semibold text-neutral-700">
                      {isEn ? 'Modality' : 'Modalidad'}
                    </span>
                    <select
                      value={draftSelection.billingCycle}
                      onChange={(e) =>
                        setDraftSelection({
                          ...draftSelection,
                          billingCycle: e.target.value as BillingCycle,
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white text-neutral-900"
                    >
                      <option value="monthly">{isEn ? 'Monthly' : 'Mensual'}</option>
                      <option value="semiannual">{isEn ? 'Semiannual (10% off)' : 'Semestral (10% ahorro)'}</option>
                      <option value="annual">{isEn ? 'Annual (20% off)' : 'Anual (20% ahorro)'}</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block font-semibold text-neutral-700">
                      {isEn ? 'Voyager hrs' : 'Horas Voyager'}
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={draftSelection.voyagerHours}
                      onChange={(e) =>
                        setDraftSelection({
                          ...draftSelection,
                          voyagerHours: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block font-semibold text-neutral-700">
                      {isEn ? 'Personalized lessons' : 'Lecciones pers.'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={12}
                      value={draftSelection.personalizedLessons}
                      onChange={(e) =>
                        setDraftSelection({
                          ...draftSelection,
                          personalizedLessons: Math.max(0, Math.min(12, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block font-semibold text-neutral-700">
                      {isEn ? 'Group hrs' : 'Horas grupales'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={8}
                      value={draftSelection.groupTeacherHours}
                      onChange={(e) =>
                        setDraftSelection({
                          ...draftSelection,
                          groupTeacherHours: Math.max(0, Math.min(8, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block font-semibold text-neutral-700">
                      {isEn ? 'Private hrs' : 'Horas privadas'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={8}
                      value={draftSelection.privateTeacherHours}
                      onChange={(e) =>
                        setDraftSelection({
                          ...draftSelection,
                          privateTeacherHours: Math.max(0, Math.min(8, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block font-semibold text-neutral-700">
                      {isEn ? 'Negotiation outcome' : 'Resultado'}
                    </span>
                    <select
                      value={draftOutcome}
                      onChange={(e) => setDraftOutcome(e.target.value as CommercialOpportunityOutcome)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white text-neutral-900"
                    >
                      {(Object.keys(OUTCOME_LABELS) as CommercialOpportunityOutcome[]).map((k) => (
                        <option key={k} value={k}>
                          {OUTCOME_LABELS[k][selectedLang]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1 text-[12.5px]">
                  <span className="block font-semibold text-neutral-700">
                    {isEn ? 'Teacher negotiation notes' : 'Notas comerciales del docente'}
                  </span>
                  <textarea
                    rows={2}
                    value={teacherNotes}
                    onChange={(e) => setTeacherNotes(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Add personalized notes, confirmed schedule details, or follow-up plan...'
                        : 'Agrega acuerdos personales, horarios confirmados o próximos pasos...'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-neutral-300 bg-white text-[13px]"
                  />
                </label>

                {saveFeedback && (
                  <p className="text-[12.5px] font-semibold text-[#059669]">{saveFeedback}</p>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => handleSaveTeacherProposal(false)}
                    className="px-4 py-2 rounded-full bg-[#162946] text-white text-[13px] font-semibold cursor-pointer hover:opacity-90"
                  >
                    {isEn ? 'Update & sync proposal' : 'Guardar y sincronizar propuesta'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveTeacherProposal(true)}
                    className="px-4 py-2 rounded-full bg-[#059669] text-white text-[13px] font-semibold cursor-pointer hover:opacity-90"
                  >
                    {isEn ? 'Confirm pending schedules & sync' : 'Confirmar horarios pendientes'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default TeacherCommercialOpportunitiesTab;
