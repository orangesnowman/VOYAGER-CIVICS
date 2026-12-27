import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowRight, Calendar, Check, ChevronDown, RotateCcw, Volume2, X } from 'lucide-react';
import {
  BillingCycle,
  calculateCustomMembershipPrice,
  calculatePartialSaleAutonomousBreakdown,
  CustomMembershipPriceBreakdown,
  CustomMembershipSelection,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  MembershipCurrencyCode,
  resolveMembershipCurrency,
} from '../config/membershipPricingConfig';
import {
  ConfirmedDemoMembershipRecord,
  CustomMembershipUpdateDetail,
  readConfirmedDemoMembership,
  readCustomMembershipDraft,
  saveCustomMembershipDraft,
  validateCustomMembershipOnBackend,
  VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT,
} from '../services/customMembershipStore';
import {
  activateCommercialProgramOnStart,
  ActivationSummaryResult,
  CommercialClosingMode,
  CommercialRequirementsAgreements,
  formatNegotiatedBenefitsList,
  getApproverRoleLabel,
  hasActiveProposalCondition,
  MembershipCalculatorResetDetail,
  readCommercialAgreements,
  resetMembershipCalculator,
  saveCommercialAgreements,
  scheduleIntroConsultationOrHandoff,
  syncSelectionIntoCommercialAgreements,
  VOYAGER_COMMERCIAL_AGREEMENTS_EVENT,
  VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT,
} from '../services/commercialNegotiationService';
import { buildConsultativeSalesTrainingPrompt } from '../domain/ConsultativeSalesPlaybook';

interface CustomMembershipBuilderProps {
  selectedLang: 'EN' | 'ES';
  onAskVoyager: (prompt: string) => void;
  onStopVoyagerAudio?: () => void;
  embeddedInFolder?: boolean;
  hideHeader?: boolean;
  onStartPlan?: () => void;
}

interface SliderItemConfig {
  key: 'voyagerHours' | 'personalizedLessons' | 'groupTeacherHours' | 'privateTeacherHours';
  min: number;
  max: number;
  step: number;
  value: number;
  label: string;
  unitLabel: string;
}

function formatSliderUnit(
  key: SliderItemConfig['key'],
  value: number,
  lang: 'EN' | 'ES'
): string {
  if (lang === 'EN') {
    switch (key) {
      case 'voyagerHours':
        return `${value === 1 ? 'hr' : 'hrs'} with Voyager`;
      case 'personalizedLessons':
        return `${value === 1 ? 'personalized lesson' : 'personalized lessons'}`;
      case 'groupTeacherHours':
        return `${value === 1 ? 'group hr' : 'group hrs'} with teacher`;
      case 'privateTeacherHours':
        return `${value === 1 ? 'private hr' : 'private hrs'} with teacher`;
    }
  }
  switch (key) {
    case 'voyagerHours':
      return `${value === 1 ? 'hr' : 'hrs'} con Voyager`;
    case 'personalizedLessons':
      return `${value === 1 ? 'lección personalizada' : 'lecciones personalizadas'}`;
    case 'groupTeacherHours':
      return `${value === 1 ? 'hr grupal' : 'hrs grupales'} con docente`;
    case 'privateTeacherHours':
      return `${value === 1 ? 'hr privada' : 'hrs privadas'} con docente`;
  }
}

function formatSliderTitle(
  key: SliderItemConfig['key'],
  value: number,
  lang: 'EN' | 'ES'
): string {
  return `${value} ${formatSliderUnit(key, value, lang)}`;
}

function stripTrailingZeroDecimals(formatted: string): string {
  return formatted.replace(/\.00\b/g, '');
}

const STUDY_DAYS_OPTIONS = [
  { id: 'Lunes', shortEs: 'L', shortEn: 'M', fullEs: 'Lunes', fullEn: 'Monday', aliases: ['lunes', 'lun', 'monday', 'mon'] },
  { id: 'Martes', shortEs: 'M', shortEn: 'T', fullEs: 'Martes', fullEn: 'Tuesday', aliases: ['martes', 'mar', 'tuesday', 'tue'] },
  { id: 'Miércoles', shortEs: 'Mi', shortEn: 'W', fullEs: 'Miércoles', fullEn: 'Wednesday', aliases: ['miércoles', 'miercoles', 'mié', 'mie', 'wednesday', 'wed'] },
  { id: 'Jueves', shortEs: 'J', shortEn: 'Th', fullEs: 'Jueves', fullEn: 'Thursday', aliases: ['jueves', 'jue', 'thursday', 'thu'] },
  { id: 'Viernes', shortEs: 'V', shortEn: 'F', fullEs: 'Viernes', fullEn: 'Friday', aliases: ['viernes', 'vie', 'friday', 'fri'] },
  { id: 'Sábado', shortEs: 'S', shortEn: 'Sa', fullEs: 'Sábado', fullEn: 'Saturday', aliases: ['sábado', 'sabado', 'sáb', 'sab', 'saturday', 'sat'] },
  { id: 'Domingo', shortEs: 'D', shortEn: 'Su', fullEs: 'Domingo', fullEn: 'Sunday', aliases: ['domingo', 'dom', 'sunday', 'sun'] },
] as const;

const STUDY_TIME_WINDOWS = [
  { id: 'morning', labelEs: 'Mañana', labelEn: 'Morning', range: '8–12', tokenEs: 'Mañana (8–12)', tokenEn: 'Morning (8–12)', aliases: ['mañana', 'manana', 'morning', '8–12', '8-12'] },
  { id: 'afternoon', labelEs: 'Tarde', labelEn: 'Afternoon', range: '12–18', tokenEs: 'Tarde (12–18)', tokenEn: 'Afternoon (12–18)', aliases: ['tarde', 'afternoon', '12–18', '12-18'] },
  { id: 'evening', labelEs: 'Noche', labelEn: 'Evening', range: '18–21', tokenEs: 'Noche (18–21)', tokenEn: 'Evening (18–21)', aliases: ['noche', 'evening', '18–21', '18-21'] },
] as const;

function matchesStudyDay(availableDays: string[], dayOption: (typeof STUDY_DAYS_OPTIONS)[number]): boolean {
  return availableDays.some((raw) => {
    const normalized = raw.trim().toLowerCase();
    return dayOption.aliases.some((alias) => normalized === alias || normalized.startsWith(alias));
  });
}

function matchesTimeWindow(timeWindowsText: string, slot: (typeof STUDY_TIME_WINDOWS)[number]): boolean {
  const normalized = (timeWindowsText || '').toLowerCase();
  if (!normalized) return false;
  if (slot.aliases.some((alias) => normalized.includes(alias))) return true;

  // Also match explicit clock hours (e.g. "6:00 PM - 8:00 PM", "18:00 - 20:00", "9am - 11am")
  const clockMatches = Array.from(
    normalized.matchAll(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/gi)
  );
  const hours24: number[] = [];
  for (let i = 0; i < clockMatches.length; i++) {
    const m = clockMatches[i];
    let h = parseInt(m[1], 10);
    if (!Number.isFinite(h) || h > 23) continue;
    const mer = (m[3] || '').toLowerCase();
    // Inherit trailing am/pm from next token in range patterns like "6 - 8 pm" / "6 a 8 pm"
    const nextMer = !mer && clockMatches[i + 1] ? (clockMatches[i + 1][3] || '').toLowerCase() : '';
    const effectiveMer = mer || (h <= 12 ? nextMer : '');
    if (effectiveMer === 'pm' && h < 12) h += 12;
    if (effectiveMer === 'am' && h === 12) h = 0;
    hours24.push(h);
  }
  if (hours24.length === 0) return false;
  const startH = hours24[0];
  if (slot.id === 'morning') return startH >= 5 && startH < 12;
  if (slot.id === 'afternoon') return startH >= 12 && startH < 18;
  if (slot.id === 'evening') return startH >= 18 && startH <= 23;
  return false;
}

export function buildCustomMembershipConsultationPrompt(
  selection: CustomMembershipSelection,
  activeBreakdown: CustomMembershipPriceBreakdown,
  selectedLang: 'EN' | 'ES'
): string {
  const cfg = MEMBERSHIP_ADMIN_PRICING_CONFIG;
  const caps = cfg.authorizedDemoBonusCaps;
  const bonuses = activeBreakdown.appliedBonuses;
  const cycleLabel =
    selection.billingCycle === 'annual'
      ? selectedLang === 'EN'
        ? 'Annual (20% savings)'
        : 'Anual (20% de ahorro)'
      : selection.billingCycle === 'semiannual'
        ? selectedLang === 'EN'
          ? 'Semiannual (10% savings)'
          : 'Semestral (10% de ahorro)'
        : selectedLang === 'EN'
          ? 'Monthly'
          : 'Mensual';

  const bonusSummaryLine = [
    bonuses.bonusVoyagerHours > 0 ? `+${bonuses.bonusVoyagerHours} free Voyager hr(s)` : '',
    bonuses.bonusPersonalizedLessons > 0 ? `+${bonuses.bonusPersonalizedLessons} free personalized lesson(s)` : '',
    bonuses.bonusGroupTeacherHours > 0 ? `+${bonuses.bonusGroupTeacherHours} free group teacher hr` : '',
    bonuses.bonusPrivateTeacherHours > 0 ? `+${bonuses.bonusPrivateTeacherHours} free private teacher hr` : '',
    bonuses.bonusElectives.length > 0 ? `electives: ${bonuses.bonusElectives.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');

  return selectedLang === 'EN'
    ? `[AUTO_SYSTEM: VOYAGER COMMERCIAL NEGOTIATION, ACADEMIC PLANNING & HUMAN HANDOFF CONSULTATION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
The client clicked the speaker icon on the Custom Membership calculator to talk with you and design their membership plan.
Current live calculator state:
- ${selection.voyagerHours} hour(s) with Voyager (includes 1 free monthly hour + English diagnostic)
- ${selection.personalizedLessons} personalized lesson(s)
- ${selection.groupTeacherHours} group hour(s) with human teacher
- ${selection.privateTeacherHours} private hour(s) with human teacher
- Billing modality: ${cycleLabel} | Currency: ${selection.currency} | Preferential total: ${activeBreakdown.formattedPrice} (Regular: ${activeBreakdown.formattedRegularPrice}, Savings: ${activeBreakdown.formattedSavingsAmount}, Monthly eq: ${activeBreakdown.formattedMonthlyEquivalent}/mo)${bonusSummaryLine ? `\n- Active negotiated complimentary bonuses ($0 extra): ${bonusSummaryLine}` : ''}

COMMERCIAL & ACADEMIC ADVISOR PLAYBOOK (INTERNAL — NEVER SOUND SCRIPTED):
- Be warm, witty, empathetic, spontaneous, and persuasive. Listen more than you talk. Never pressure or insist if the client clearly says they do not want to continue.
- Start now with a warm 2-sentence welcome and ONLY ONE engaging opening question about their main English goal right now.
- Automatically update the Membership "Available schedule" ("Horario disponible") and "Agreements" via \`update_commercial_agreements\` (passing \`availableDays\` and \`availableTimeWindows\`) IMMEDIATELY whenever the client mentions their available days or hours. Those available hours appear FIRST in Membership ("Available schedule") and are ONLY recorded onto the student's Calendar AFTER the membership goes through—never claim they were already added to the Calendar before checkout.
- Keep all 3 modalities (Monthly, Semiannual 10% off, Annual 20% off), preferentially recommending Annual using established rates (never invent monetary discounts). Add value with authorized complimentary pilot bonuses (+${caps.maxBonusVoyagerHours}h Voyager, +${caps.maxBonusPersonalizedLessons} lessons, ${caps.maxBonusElectives} electives, +${caps.maxBonusGroupTeacherHours}h group or +${caps.maxBonusPrivateTeacherHours}h private) reflected at $0 extra inside \`configure_custom_membership\`.
- Prioritize combining Voyager with a human teacher. Use \`coordinate_commercial_schedule\` to check teacher availability against the teacher's calendar (clearly stating when it is Demo simulation vs live Google Calendar), verify recurring slots, and whenever there is a time conflict, politely ask the student for alternative times and suggest compatible group classes or open slots.
- STRICT MINOR PROTECTION (ARTICLE 1 §1.5): NEVER negotiate with, quote pricing to, create commercial proposals for, or request contact/reminder-email permission from a minor (< 18). If a minor asks about memberships or pricing, politely explain in one sentence that membership decisions require a parent or legal guardian, stop all sales activity immediately, and return focus to learning. Only a server-verified adult (18+) may discuss or save a proposal—if an adult needs approval from a boss or partner, they may save their own adult proposal in "Agreements".
- If you hit negotiation limits (budget, schedule conflict, trust, wanting to meet the teacher, or requests beyond limits), offer a FREE 15-minute introductory conversation with a human teacher and call \`schedule_intro_consultation_or_handoff\` (Assisted Sale — never treat as lost!).
- NATURAL RESET: Understand any natural-language expression of wanting to start over or wipe the calculator clean without requiring specific commands. Call \`reset_membership_calculator(confirmedByUser: true)\` when intent is clear. If intent is ambiguous, or if you proactively suggest starting over, ask for confirmation FIRST before resetting. Never reintroduce discarded selections or negotiations after a reset.
- When satisfied, summarize benefits, schedules, and price and warmly invite them to review the proposal in "Agreements". Pilot demo only—never confirm or charge automatically.
${buildConsultativeSalesTrainingPrompt('EN')}
MANDATORY: Speak aloud in your official Voyager voice only.`
    : `[AUTO_SYSTEM: CONSULTA COMERCIAL, PLANIFICACIÓN ACADÉMICA E INTERVENCIÓN HUMANA VOYAGER]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
El cliente hizo clic en el icono de bocina de la calculadora de membresía para conversar contigo y diseñar su plan ideal.
Estado actual de la calculadora en pantalla:
- ${selection.voyagerHours} ${selection.voyagerHours === 1 ? 'hora' : 'horas'} con Voyager (incluye 1 hora mensual gratuita + diagnóstico de inglés)
- ${selection.personalizedLessons} ${selection.personalizedLessons === 1 ? 'lección personalizada' : 'lecciones personalizadas'}
- ${selection.groupTeacherHours} ${selection.groupTeacherHours === 1 ? 'hora grupal' : 'horas grupales'} con docente humano
- ${selection.privateTeacherHours} ${selection.privateTeacherHours === 1 ? 'hora privada' : 'horas privadas'} con docente humano
- Modalidad: ${cycleLabel} | Moneda: ${selection.currency} | Precio preferencial: ${activeBreakdown.formattedPrice} (Regular: ${activeBreakdown.formattedRegularPrice}, Ahorro: ${activeBreakdown.formattedSavingsAmount}, Equiv. mensual: ${activeBreakdown.formattedMonthlyEquivalent}/mes)${bonusSummaryLine ? `\n- Beneficios adicionales negociados ($0 extra): ${bonusSummaryLine}` : ''}

GUÍA COMERCIAL Y ACADÉMICA (INTERNA — NUNCA SUENES COMO GUION):
- Sé cálido, espontáneo, ingenioso, empático y convincente. Escucha más de lo que hablas. Nunca presiones ni insistas si el cliente manifiesta claramente que no desea continuar.
- Abre ahora en 2 oraciones breves y cálidas con UNA SOLA pregunta natural para conocer su meta principal con el inglés.
- Actualiza INMEDIATAMENTE «Horario disponible» en la calculadora de Membresía y la propuesta en «Acuerdos» con \`update_commercial_agreements\` (pasando \`availableDays\` y \`availableTimeWindows\`) en cuanto el cliente te diga sus días u horas disponibles. Esas horas aparecen PRIMERO aquí en Membresía y SOLO se registran en el Calendario del estudiante DESPUÉS de que la membresía se concrete y confirme el pago; nunca digas que ya quedaron registradas en el Calendario antes de concretar la membresía.
- Mantén las 3 modalidades (Mensual, Semestral 10% ahorro, Anual 20% ahorro), promoviendo preferentemente la Anual con las tarifas establecidas (nunca inventes descuentos monetarios). Negocia sumando valor con beneficios piloto autorizados (+${caps.maxBonusVoyagerHours} h Voyager, +${caps.maxBonusPersonalizedLessons} lecciones, ${caps.maxBonusElectives} electivas, +${caps.maxBonusGroupTeacherHours} h grupal o +${caps.maxBonusPrivateTeacherHours} h privada) reflejados a $0 extra dentro de \`configure_custom_membership\`.
- Prioriza combinar Voyager con docentes humanos. Usa \`coordinate_commercial_schedule\` para consultar la agenda del docente (indicando con transparencia si es simulación demo o Google Calendar en vivo), comprobar recurrencia y, si hay conflicto de horarios, pedir al estudiante horarios alternativos y sugerir opciones abiertas o clases grupales.
- PROTECCIÓN ESTRICTA DE MENORES (ARTÍCULO 1 §1.5): NUNCA negocies, cotices precios, generes propuestas comerciales ni pidas permiso para enviar correos recordatorios a un menor de 18 años. Si un menor consulta sobre membresías o precios, indica amablemente en una sola oración que las compras y membresías requieren a un padre, madre o tutor legal adulto, detén inmediatamente toda actividad comercial y vuelve al aprendizaje. Solo un adulto verificado (18+) puede revisar o guardar propuestas comerciales.
- Cuando alcances tus límites de negociación (presupuesto, conflicto de horario, dudas, deseo de conocer a la profesora o solicitudes fuera de límites), ofrece una conversación gratuita de 15 minutos con una docente humana mediante \`schedule_intro_consultation_or_handoff\` (Venta asistida, nunca venta perdida).
- REINICIO NATURAL: Comprende cualquier expresión natural del usuario para comenzar de cero o reiniciar la calculadora sin exigir comandos exactos. Ejecuta \`reset_membership_calculator(confirmedByUser: true)\` cuando la intención sea clara. Si la intención es ambigua o si tú sugieres comenzar de cero, pide confirmación ANTES de reiniciar. Tras un reinicio, descarta por completo selecciones, horarios temporales, objeciones y negociaciones previas sin volver a traerlos.
- Cuando el cliente esté satisfecho, resume los beneficios, horarios y precio acordado e invítalo amablemente a revisar su propuesta en «Acuerdos». Etapa demo provisional: nunca cobres ni confirmes por el cliente.
${buildConsultativeSalesTrainingPrompt('ES')}
MANDATORIO: Habla en voz alta únicamente con tu voz oficial de Voyager.`;
}

export const CustomMembershipBuilder: React.FC<CustomMembershipBuilderProps> = ({
  selectedLang,
  onAskVoyager,
  onStopVoyagerAudio,
  embeddedInFolder = false,
  hideHeader = false,
  onStartPlan,
}) => {
  const [selection, setSelection] = useState<CustomMembershipSelection>(() =>
    readCustomMembershipDraft()
  );
  const [serverBreakdown, setServerBreakdown] = useState<CustomMembershipPriceBreakdown | null>(
    null
  );
  const [currencyMenuOpen, setCurrencyMenuOpen] = useState(false);
  const [isVoiceConsulting, setIsVoiceConsulting] = useState(false);

  // Explicit student confirmation dialog (provisional demo mode, no real charges)
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isSubmittingDemo, setIsSubmittingDemo] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [confirmedRecord, setConfirmedRecord] = useState<ConfirmedDemoMembershipRecord | null>(() =>
    readConfirmedDemoMembership()
  );
  const [justConfirmedRecord, setJustConfirmedRecord] =
    useState<ConfirmedDemoMembershipRecord | null>(null);
  const [activationResult, setActivationResult] = useState<ActivationSummaryResult | null>(null);
  const [agreements, setAgreements] = useState<CommercialRequirementsAgreements>(() =>
    readCommercialAgreements()
  );
  const [selectedClosingMode, setSelectedClosingMode] = useState<CommercialClosingMode>('full_sale');
  const [acceptRefundPolicy, setAcceptRefundPolicy] = useState<boolean>(false);
  const [introBookedNotice, setIntroBookedNotice] = useState<string>('');

  const currencyDropdownRef = useRef<HTMLDivElement | null>(null);
  const voicePulseTimerRef = useRef<number | null>(null);

  // Instant synchronous calculation from centralized administrative config
  const localBreakdown = useMemo(
    () => calculateCustomMembershipPrice(selection, MEMBERSHIP_ADMIN_PRICING_CONFIG),
    [selection]
  );

  // Use backend-validated breakdown when it matches the active selection (including bonuses), else instant local breakdown
  const activeBreakdown = useMemo(() => {
    const selB = selection.authorizedBonuses;
    const srvB = serverBreakdown?.selection.authorizedBonuses;
    const bonusesMatch =
      (selB?.bonusVoyagerHours || 0) === (srvB?.bonusVoyagerHours || 0) &&
      (selB?.bonusPersonalizedLessons || 0) === (srvB?.bonusPersonalizedLessons || 0) &&
      (selB?.bonusGroupTeacherHours || 0) === (srvB?.bonusGroupTeacherHours || 0) &&
      (selB?.bonusPrivateTeacherHours || 0) === (srvB?.bonusPrivateTeacherHours || 0) &&
      JSON.stringify(selB?.bonusElectives || []) === JSON.stringify(srvB?.bonusElectives || []);

    if (
      serverBreakdown &&
      bonusesMatch &&
      serverBreakdown.selection.voyagerHours === selection.voyagerHours &&
      serverBreakdown.selection.personalizedLessons === selection.personalizedLessons &&
      serverBreakdown.selection.groupTeacherHours === selection.groupTeacherHours &&
      serverBreakdown.selection.privateTeacherHours === selection.privateTeacherHours &&
      serverBreakdown.selection.billingCycle === selection.billingCycle &&
      serverBreakdown.selection.currency === selection.currency
    ) {
      return serverBreakdown;
    }
    return localBreakdown;
  }, [localBreakdown, selection, serverBreakdown]);

  const activeCurrencySpec = useMemo(
    () => resolveMembershipCurrency(selection.currency, MEMBERSHIP_ADMIN_PRICING_CONFIG),
    [selection.currency]
  );

  // Debounced backend authoritative price validation
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      validateCustomMembershipOnBackend(selection).then((validated) => {
        if (!cancelled && validated) {
          setServerBreakdown(validated);
        }
      });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selection]);

  // Listen to live updates triggered by Voyager's conversational voice tool
  useEffect(() => {
    const handleExternalUpdate = (evt: Event) => {
      const customEvt = evt as CustomEvent<CustomMembershipUpdateDetail>;
      const detail = customEvt.detail;
      if (!detail?.selection) return;
      setSelection((prev) => {
        const next = detail.selection;
        if (JSON.stringify(prev) === JSON.stringify(next)) {
          return prev;
        }
        return next;
      });
    };

    window.addEventListener(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, handleExternalUpdate);
    const handleAgreementsUpdate = (evt: Event) => {
      const customEvt = evt as CustomEvent<CommercialRequirementsAgreements>;
      if (customEvt.detail) {
        setAgreements(customEvt.detail);
      } else {
        setAgreements(readCommercialAgreements());
      }
    };
    window.addEventListener(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, handleAgreementsUpdate);
    const handleCalculatorReset = (evt: Event) => {
      const detail = (evt as CustomEvent<MembershipCalculatorResetDetail>).detail;
      if (detail?.draftDetail?.selection) {
        setSelection(detail.draftDetail.selection);
      } else {
        setSelection(readCustomMembershipDraft());
      }
      if (detail?.agreements) {
        setAgreements(detail.agreements);
      } else {
        setAgreements(readCommercialAgreements());
      }
      setServerBreakdown(null);
      setCurrencyMenuOpen(false);
      setIsConfirmModalOpen(false);
      setConfirmError('');
      setIntroBookedNotice('');
      setSelectedClosingMode('full_sale');
      setAcceptRefundPolicy(false);
    };
    window.addEventListener(VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT, handleCalculatorReset);
    return () => {
      window.removeEventListener(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, handleExternalUpdate);
      window.removeEventListener(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, handleAgreementsUpdate);
      window.removeEventListener(VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT, handleCalculatorReset);
    };
  }, []);

  // Close currency menu on outside click or Escape
  useEffect(() => {
    if (!currencyMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        currencyDropdownRef.current &&
        !currencyDropdownRef.current.contains(e.target as Node)
      ) {
        setCurrencyMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCurrencyMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [currencyMenuOpen]);

  // Close confirmation modal on Escape
  useEffect(() => {
    if (!isConfirmModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmittingDemo) {
        setIsConfirmModalOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isConfirmModalOpen, isSubmittingDemo]);

  useEffect(() => {
    return () => {
      if (voicePulseTimerRef.current) {
        window.clearTimeout(voicePulseTimerRef.current);
      }
    };
  }, []);

  const updateSelection = useCallback((patch: Partial<CustomMembershipSelection>) => {
    const detail = saveCustomMembershipDraft(patch, { source: 'user' });
    setSelection(detail.selection);
    setAgreements(syncSelectionIntoCommercialAgreements(detail.selection, 'user'));
  }, []);

  const handleResetCalculator = useCallback(() => {
    const result = resetMembershipCalculator({
      source: 'manual',
      reason: 'user_clicked_reset_button',
    });
    setSelection(result.draftDetail.selection);
    setServerBreakdown(null);
    setAgreements(result.agreements);
    setCurrencyMenuOpen(false);
    setIsConfirmModalOpen(false);
    setConfirmError('');
    setIntroBookedNotice('');
    setSelectedClosingMode('full_sale');
    setAcceptRefundPolicy(false);
  }, []);

  const handleBillingChange = useCallback(
    (cycle: BillingCycle) => {
      if (selection.billingCycle === cycle) return;
      updateSelection({ billingCycle: cycle });
    },
    [selection.billingCycle, updateSelection]
  );

  const handleCurrencyChange = useCallback(
    (code: MembershipCurrencyCode) => {
      updateSelection({ currency: code });
      setCurrencyMenuOpen(false);
    },
    [updateSelection]
  );

  const handleToggleStudyDay = useCallback(
    (dayOption: (typeof STUDY_DAYS_OPTIONS)[number]) => {
      const current = readCommercialAgreements();
      const exists = matchesStudyDay(current.availableDays, dayOption);
      const nextDays = exists
        ? current.availableDays.filter((raw) => {
            const normalized = raw.trim().toLowerCase();
            return !dayOption.aliases.some(
              (alias) => normalized === alias || normalized.startsWith(alias)
            );
          })
        : [...current.availableDays, dayOption.id];
      const updated = saveCommercialAgreements(
        { availableDays: nextDays },
        { updatedBy: 'student', skipSyncToSelection: true }
      );
      setAgreements(updated);
    },
    []
  );

  const handleToggleStudyTimeWindow = useCallback(
    (slot: (typeof STUDY_TIME_WINDOWS)[number]) => {
      const current = readCommercialAgreements();
      const activeSlots = STUDY_TIME_WINDOWS.filter((opt) =>
        matchesTimeWindow(current.availableTimeWindows, opt)
      );
      const isSelected = activeSlots.some((opt) => opt.id === slot.id);
      const nextSlots = isSelected
        ? activeSlots.filter((opt) => opt.id !== slot.id)
        : [...activeSlots, slot];
      const orderedNext = STUDY_TIME_WINDOWS.filter((opt) =>
        nextSlots.some((sel) => sel.id === opt.id)
      );
      const nextWindowText = orderedNext
        .map((opt) => (selectedLang === 'EN' ? opt.tokenEn : opt.tokenEs))
        .join(', ');
      const updated = saveCommercialAgreements(
        { availableTimeWindows: nextWindowText },
        { updatedBy: 'student', skipSyncToSelection: true }
      );
      setAgreements(updated);
    },
    [selectedLang]
  );

  const handleStartVoiceConsultation = useCallback(() => {
    if (isVoiceConsulting) {
      setIsVoiceConsulting(false);
      onStopVoyagerAudio?.();
      return;
    }

    setIsVoiceConsulting(true);
    if (voicePulseTimerRef.current) {
      window.clearTimeout(voicePulseTimerRef.current);
    }
    voicePulseTimerRef.current = window.setTimeout(() => {
      setIsVoiceConsulting(false);
    }, 9000);

    const prompt = buildCustomMembershipConsultationPrompt(selection, activeBreakdown, selectedLang);
    onAskVoyager(prompt);
  }, [activeBreakdown, isVoiceConsulting, onAskVoyager, onStopVoyagerAudio, selectedLang, selection]);

  const handleOpenStartModal = useCallback(() => {
    const latestAgreements = readCommercialAgreements();
    setAgreements(latestAgreements);
    setConfirmError('');
    setIntroBookedNotice('');
    setJustConfirmedRecord(null);
    setActivationResult(null);
    setAcceptRefundPolicy(false);

    const hasHumanHours = selection.groupTeacherHours > 0 || selection.privateTeacherHours > 0;
    const hasConfirmedHuman = latestAgreements.agreedSchedules.some(
      (s) => (s.kind === 'group_teacher' || s.kind === 'private_teacher') && s.status === 'confirmed'
    );
    const hasConflict = latestAgreements.agreedSchedules.some((s) => s.status === 'conflict_attention');

    if (latestAgreements.closingMode === 'assisted_sale') {
      setSelectedClosingMode('assisted_sale');
    } else if (hasHumanHours && (!hasConfirmedHuman || hasConflict)) {
      setSelectedClosingMode('partial_sale');
    } else {
      setSelectedClosingMode('full_sale');
    }

    setIsConfirmModalOpen(true);
  }, [selection.groupTeacherHours, selection.privateTeacherHours]);

  const handleConfirmDemoSelection = useCallback(async () => {
    setIsSubmittingDemo(true);
    setConfirmError('');
    const result = await activateCommercialProgramOnStart({
      selection,
      closingMode: selectedClosingMode,
      refundPolicyAcceptedForUnconfirmed: acceptRefundPolicy,
      selectedLang,
    });
    setIsSubmittingDemo(false);

    if (!result.success) {
      setConfirmError(
        result.error ||
          (selectedLang === 'EN'
            ? 'Could not validate your demo selection. Please try again.'
            : 'No pudimos validar tu selección de prueba. Intenta de nuevo.')
      );
      return;
    }

    setActivationResult(result);
    if (result.agreements) {
      setAgreements(result.agreements);
    }
    const latestConfirmed = readConfirmedDemoMembership();
    if (latestConfirmed) {
      setConfirmedRecord(latestConfirmed);
      setJustConfirmedRecord(latestConfirmed);
    }
  }, [acceptRefundPolicy, selectedClosingMode, selectedLang, selection]);

  const handleBook15MinTeacherIntro = useCallback(async () => {
    setIsSubmittingDemo(true);
    setConfirmError('');
    try {
      const res = await scheduleIntroConsultationOrHandoff({
        mode: 'intro_consultation_15min',
        handoffReason:
          selectedLang === 'EN'
            ? 'Client requested a free 15-minute introductory conversation with a human teacher from the membership summary.'
            : 'El cliente solicitó una conversación introductoria gratuita de 15 minutos con una docente desde la calculadora de membresía.',
        followUpAuthorized: true,
      });
      setAgreements(res.agreements);
      setSelectedClosingMode('assisted_sale');
      setIntroBookedNotice(
        selectedLang === 'EN'
          ? `Free 15-min consultation scheduled (${res.introConsultation?.dateKey} at ${res.introConsultation?.startTime}). Your requirements and calculator settings were shared with ${res.opportunity.teacherName}.`
          : `Consulta gratuita de 15 min registrada (${res.introConsultation?.dateKey} a las ${res.introConsultation?.startTime}). Compartimos tus requisitos y configuración de calculadora con ${res.opportunity.teacherName}.`
      );
    } catch {
      setConfirmError(
        selectedLang === 'EN'
          ? 'Could not register the 15-minute consultation. Please try again.'
          : 'No pudimos registrar la consulta de 15 minutos. Intenta de nuevo.'
      );
    } finally {
      setIsSubmittingDemo(false);
    }
  }, [selectedLang]);

  const sliders: SliderItemConfig[] = useMemo(() => {
    const limits = MEMBERSHIP_ADMIN_PRICING_CONFIG.limits;
    return [
      {
        key: 'voyagerHours',
        min: limits.voyagerHours.min,
        max: limits.voyagerHours.max,
        step: limits.voyagerHours.step,
        value: selection.voyagerHours,
        label: formatSliderTitle('voyagerHours', selection.voyagerHours, selectedLang),
        unitLabel: formatSliderUnit('voyagerHours', selection.voyagerHours, selectedLang),
      },
      {
        key: 'personalizedLessons',
        min: limits.personalizedLessons.min,
        max: limits.personalizedLessons.max,
        step: limits.personalizedLessons.step,
        value: selection.personalizedLessons,
        label: formatSliderTitle('personalizedLessons', selection.personalizedLessons, selectedLang),
        unitLabel: formatSliderUnit('personalizedLessons', selection.personalizedLessons, selectedLang),
      },
      {
        key: 'groupTeacherHours',
        min: limits.groupTeacherHours.min,
        max: limits.groupTeacherHours.max,
        step: limits.groupTeacherHours.step,
        value: selection.groupTeacherHours,
        label: formatSliderTitle('groupTeacherHours', selection.groupTeacherHours, selectedLang),
        unitLabel: formatSliderUnit('groupTeacherHours', selection.groupTeacherHours, selectedLang),
      },
      {
        key: 'privateTeacherHours',
        min: limits.privateTeacherHours.min,
        max: limits.privateTeacherHours.max,
        step: limits.privateTeacherHours.step,
        value: selection.privateTeacherHours,
        label: formatSliderTitle('privateTeacherHours', selection.privateTeacherHours, selectedLang),
        unitLabel: formatSliderUnit('privateTeacherHours', selection.privateTeacherHours, selectedLang),
      },
    ];
  }, [selectedLang, selection]);

  const isMonthly = selection.billingCycle === 'monthly';
  const isSemiannual = selection.billingCycle === 'semiannual';
  const isAnnual = selection.billingCycle === 'annual';
  const negotiatedBenefitsList = useMemo(
    () => formatNegotiatedBenefitsList(selection, selectedLang),
    [selection, selectedLang]
  );
  const partialAutonomousBreakdown = useMemo(
    () => calculatePartialSaleAutonomousBreakdown(selection, MEMBERSHIP_ADMIN_PRICING_CONFIG),
    [selection]
  );

  return (
    <section
      aria-label={selectedLang === 'EN' ? 'Custom Membership' : 'Membresía personalizada'}
      className="w-full min-w-0 font-sans text-left"
    >
      {/* Standalone single top-left folder tab (omitted when embedded inside MembershipPanel 3-tab folder) */}
      {!embeddedInFolder && (
        <div className="flex items-end justify-start">
          <div
            role="tab"
            aria-selected="true"
            className="inline-flex items-center bg-[#D3DAE6] rounded-t-[16px] px-6 sm:px-7 pt-3.5 pb-3 text-[15.5px] sm:text-[16.5px] font-semibold text-[#162946] leading-none select-none"
          >
            {selectedLang === 'EN' ? 'Membership' : 'Membresía'}
          </div>
        </div>
      )}

      {/* Main Folder Body (#D3DAE6, flat minimalist, zero shadows or gradients) */}
      <div
        className={
          embeddedInFolder
            ? 'w-full'
            : 'w-full bg-[#D3DAE6] rounded-b-[18px] sm:rounded-b-[20px] rounded-tr-[18px] sm:rounded-tr-[20px] rounded-tl-none px-5 sm:px-7 pt-5 sm:pt-6 pb-6 sm:pb-7'
        }
      >
        {/* Header Strip: Left (speaker icon + title + subtitle) | Right (white currency capsule) */}
        {!hideHeader && (
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-5 sm:mb-6">
          <div className="flex items-start gap-2.5 min-w-0 text-left">
            <button
              type="button"
              onClick={handleStartVoiceConsultation}
              title={
                selectedLang === 'EN'
                  ? 'Talk with Voyager to customize your membership plan'
                  : 'Habla con Voyager para personalizar tu plan de membresía'
              }
              aria-label={
                selectedLang === 'EN'
                  ? 'Talk with Voyager to customize your membership plan'
                  : 'Habla con Voyager para personalizar tu plan de membresía'
              }
              aria-pressed={isVoiceConsulting}
              className="mt-[3px] p-0 bg-transparent border-0 text-[#162946] hover:opacity-75 transition-opacity cursor-pointer shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-[#162946]/40 rounded"
            >
              <Volume2
                className={`w-[20px] h-[20px] sm:w-[22px] sm:h-[22px] ${
                  isVoiceConsulting ? 'animate-pulse' : ''
                }`}
                strokeWidth={1.85}
              />
            </button>

            <div className="min-w-0 text-left">
              <h3 className="text-[19px] sm:text-[21px] font-bold text-[#162946] leading-snug tracking-[-0.01em] text-left">
                <button
                  type="button"
                  onClick={handleStartVoiceConsultation}
                  className="bg-transparent border-0 p-0 m-0 text-left font-bold text-[#162946] hover:opacity-80 transition-opacity cursor-pointer outline-none"
                >
                  {selectedLang === 'EN'
                    ? 'Customize your membership plan'
                    : 'Personaliza tu plan de membresía'}
                </button>
              </h3>
              <p className="mt-1.5 text-[13.5px] sm:text-[14.5px] font-normal text-[#1E2E47] leading-relaxed text-left">
                {selectedLang === 'EN'
                  ? 'Talk with Voyager and build a plan that fits your budget, your time, and your goals.'
                  : 'Habla con Voyager y crea un plan que se ajuste a tu presupuesto, tu tiempo y tus metas.'}
              </p>
            </div>
          </div>

          {/* Right: Borderless inline currency selector */}
          <div ref={currencyDropdownRef} className="relative shrink-0 self-start">
            <button
              type="button"
              onClick={() => setCurrencyMenuOpen((prev) => !prev)}
              aria-haspopup="listbox"
              aria-expanded={currencyMenuOpen}
              aria-label={selectedLang === 'EN' ? 'Select currency' : 'Seleccionar moneda'}
              className="inline-flex items-center justify-between gap-1.5 bg-transparent border-0 p-1 text-[14.5px] sm:text-[15px] font-semibold text-[#162946] hover:opacity-75 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#162946]/35 rounded whitespace-nowrap"
            >
              <span>
                {activeCurrencySpec.code} ({activeCurrencySpec.symbol})
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[#162946] transition-transform duration-150 ${
                  currencyMenuOpen ? 'rotate-180' : ''
                }`}
                strokeWidth={2}
              />
            </button>

            {currencyMenuOpen && (
              <div
                role="listbox"
                aria-label={selectedLang === 'EN' ? 'Available currencies' : 'Monedas disponibles'}
                className="absolute right-0 mt-2 w-[235px] max-h-[260px] overflow-y-auto bg-white rounded-[14px] border border-[#D3DAE6] py-1.5 z-30"
              >
                {MEMBERSHIP_ADMIN_PRICING_CONFIG.currencies.map((curr) => {
                  const isSelected = curr.code === selection.currency;
                  return (
                    <button
                      key={curr.code}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleCurrencyChange(curr.code)}
                      className={`w-full px-4 py-2 text-left text-[13.5px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#D3DAE6]/45 text-[#162946] font-semibold'
                          : 'text-[#333333] font-normal hover:bg-[#D3DAE6]/25'
                      }`}
                    >
                      <span className="truncate">
                        {selectedLang === 'EN' ? curr.labelEn : curr.labelEs}
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[#162946] shrink-0" strokeWidth={2.8} />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        )}

        {/* Inner White Card (~50% / 50% two-column layout, flat, rounded corners, zero shadows) */}
        <div className="w-full bg-white rounded-[16px] sm:rounded-[18px] p-6 sm:p-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-10 items-stretch">
            {/* LEFT COLUMN: Time ranges on top, currency, price (no .00), struck-through price, brief combined savings, Next step CTA */}
            <div className="flex flex-col items-start text-left min-w-0">
              {/* All 3 Time Period Options at the VERY TOP in ONE single row */}
              <div
                role="radiogroup"
                data-testid="billing-options-single-row"
                aria-label={selectedLang === 'EN' ? 'Billing frequency' : 'Frecuencia de facturación'}
                className="mb-3 flex flex-nowrap items-center gap-1.5 text-left whitespace-nowrap max-w-full"
              >
                {(['monthly', 'semiannual', 'annual'] as const).map((cycle) => {
                  const isSelected = selection.billingCycle === cycle;
                  const label =
                    cycle === 'monthly'
                      ? selectedLang === 'EN'
                        ? 'MONTHLY'
                        : 'MENSUAL'
                      : cycle === 'semiannual'
                        ? selectedLang === 'EN'
                          ? 'SEMIANNUAL'
                          : 'SEMESTRAL'
                        : selectedLang === 'EN'
                          ? 'ANNUAL'
                          : 'ANUAL';
                  return (
                    <button
                      key={cycle}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      data-testid={
                        isSelected
                          ? 'custom-membership-active-period-pill'
                          : `billing-option-pill-${cycle}`
                      }
                      onClick={() => handleBillingChange(cycle)}
                      className={`inline-flex items-center justify-center uppercase tracking-[0.01em] text-[10px] sm:text-[10.5px] py-1 px-2.5 rounded-full border-0 whitespace-nowrap shrink-0 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]/40 ${
                        isSelected
                          ? 'bg-[#DC2626] text-white font-bold'
                          : 'bg-[#595959]/60 text-white hover:bg-[#DC2626] font-semibold'
                      }`}
                    >
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Currency selector directly on top of price (borderless inline dropdown) */}
              <div
                ref={currencyDropdownRef}
                data-testid="custom-membership-currency-selector"
                className="relative mb-1 self-start"
              >
                <button
                  type="button"
                  onClick={() => setCurrencyMenuOpen((prev) => !prev)}
                  aria-haspopup="listbox"
                  aria-expanded={currencyMenuOpen}
                  aria-label={selectedLang === 'EN' ? 'Select currency' : 'Seleccionar moneda'}
                  className="inline-flex items-center gap-1 bg-transparent border-0 p-0 text-[13px] sm:text-[13.5px] font-semibold text-[#162946] hover:opacity-75 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#162946]/35 rounded whitespace-nowrap"
                >
                  <span>
                    {activeCurrencySpec.code} ({activeCurrencySpec.symbol})
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#162946] transition-transform duration-150 ${
                      currencyMenuOpen ? 'rotate-180' : ''
                    }`}
                    strokeWidth={2}
                  />
                </button>

                {currencyMenuOpen && (
                  <div
                    role="listbox"
                    aria-label={selectedLang === 'EN' ? 'Available currencies' : 'Monedas disponibles'}
                    className="absolute left-0 mt-1.5 w-[235px] max-h-[260px] overflow-y-auto bg-white rounded-[14px] border border-[#D3DAE6] py-1.5 z-40"
                  >
                    {MEMBERSHIP_ADMIN_PRICING_CONFIG.currencies.map((curr) => {
                      const isSelected = curr.code === selection.currency;
                      return (
                        <button
                          key={curr.code}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => handleCurrencyChange(curr.code)}
                          className={`w-full px-4 py-2 text-left text-[13.5px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#D3DAE6]/45 text-[#162946] font-semibold'
                              : 'text-[#333333] font-normal hover:bg-[#D3DAE6]/25'
                          }`}
                        >
                          <span className="truncate">
                            {selectedLang === 'EN' ? curr.labelEn : curr.labelEs}
                          </span>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[#162946] shrink-0" strokeWidth={2.8} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Prominent Bold Total Price in 65% black grey (#595959) with struck-through regular price inline next to it */}
              <div
                data-testid="custom-membership-price-row"
                className="flex flex-wrap items-baseline gap-2.5 text-left [font-variant-numeric:lining-nums_tabular-nums]"
              >
                <div
                  data-testid="custom-membership-price"
                  aria-live="polite"
                  className="text-[32px] sm:text-[38px] font-bold leading-none tracking-[-0.02em] text-[#595959] text-left"
                >
                  {stripTrailingZeroDecimals(activeBreakdown.formattedPrice)}
                </div>

                {!activeBreakdown.isFreeTier && activeBreakdown.activeDiscountPercent > 0 && (
                  <span
                    data-testid="custom-membership-regular-price"
                    className="text-[19px] sm:text-[20px] font-medium leading-none text-[#8C8C8C] line-through text-left"
                  >
                    {stripTrailingZeroDecimals(activeBreakdown.formattedRegularPrice)}
                  </span>
                )}
              </div>

              {activeBreakdown.isFreeTier && (
                <div
                  data-testid="custom-membership-free-label"
                  className="mt-1 text-[13px] sm:text-[14px] font-bold uppercase tracking-[0.08em] text-[#0D224A] text-left"
                >
                  {selectedLang === 'EN' ? 'FREE' : 'GRATIS'}
                </div>
              )}

              {/* Combined brief savings message in Roman, 2 lines, next level only when on Monthly */}
              {!activeBreakdown.isFreeTier && (
                <div
                  data-testid="custom-membership-savings"
                  className="mt-2 space-y-0.5 text-left [font-variant-numeric:lining-nums_tabular-nums]"
                >
                  {isMonthly ? (
                    <div
                      data-testid="higher-period-savings-semiannual"
                      className="text-[12.5px] sm:text-[13px] font-normal text-[#1F1A14] leading-snug"
                    >
                      <div>
                        <span className="font-semibold">
                          {selectedLang === 'EN' ? 'Semiannual:' : 'Semestral:'}
                        </span>{' '}
                        {selectedLang === 'EN'
                          ? `save ${stripTrailingZeroDecimals(activeBreakdown.formattedSemiannualSavingsAmount)} (${Math.round(activeBreakdown.semiannualDiscountRate * 100)}%)`
                          : `ahorra ${stripTrailingZeroDecimals(activeBreakdown.formattedSemiannualSavingsAmount)} (${Math.round(activeBreakdown.semiannualDiscountRate * 100)}%)`}
                      </div>
                      <div>
                        {selectedLang === 'EN'
                          ? `${stripTrailingZeroDecimals(activeBreakdown.formattedSemiannualMonthlyEquivalent)}/mo`
                          : `${stripTrailingZeroDecimals(activeBreakdown.formattedSemiannualMonthlyEquivalent)} al mes`}
                      </div>
                    </div>
                  ) : (
                    <div
                      data-testid="combined-brief-savings-line"
                      className="text-[13px] sm:text-[13.5px] font-normal text-[#1F1A14] leading-snug text-left"
                    >
                      <div>
                        {selectedLang === 'EN'
                          ? `Save ${stripTrailingZeroDecimals(activeBreakdown.formattedSavingsAmount)} (${activeBreakdown.activeDiscountPercent}%)`
                          : `Ahorras ${stripTrailingZeroDecimals(activeBreakdown.formattedSavingsAmount)} (${activeBreakdown.activeDiscountPercent}%)`}
                      </div>
                      <div>
                        {selectedLang === 'EN'
                          ? `${stripTrailingZeroDecimals(activeBreakdown.formattedMonthlyEquivalent)}/mo`
                          : `${stripTrailingZeroDecimals(activeBreakdown.formattedMonthlyEquivalent)} al mes`}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {negotiatedBenefitsList.length > 0 && (
                <div
                  data-testid="custom-membership-negotiated-bonuses"
                  className="mt-2.5 text-left text-[12.5px] sm:text-[13px] text-[#DC2626] leading-snug"
                >
                  <span className="font-bold">
                    {selectedLang === 'EN' ? 'Negotiated benefits ($0 extra): ' : 'Beneficios negociados ($0 extra): '}
                  </span>
                  <span className="font-normal">{negotiatedBenefitsList.join(' · ')}</span>
                </div>
              )}

              {/* Included Free Benefits Copy (only shown inside card when standalone; integrated into top header when embeddedInFolder) */}
              {!embeddedInFolder && (
                <p className="mt-4 text-[13.5px] sm:text-[14.5px] font-normal text-[#595959] leading-[1.55] max-w-[330px] text-left">
                  {selectedLang === 'EN'
                    ? 'Includes an English assessment and one free monthly hour with Voyager.'
                    : 'Incluye un diagnóstico de inglés y una hora mensual gratuita con Voyager.'}
                </p>
              )}

              {/* 2. Available Schedule — shows immediately when user shares available hours or a plan is suggested; recorded to Calendar only after membership goes through */}
              {(() => {
                const hasToldAvailability =
                  agreements.availableDays.length > 0 ||
                  Boolean(agreements.availableTimeWindows?.trim());
                const hasSuggestedPlan =
                  hasToldAvailability ||
                  !activeBreakdown.isFreeTier ||
                  agreements.agreedSchedules.length > 0 ||
                  agreements.proposalStatus === 'saved_pending_approval' ||
                  agreements.proposalStatus === 'accepted';
                const formattedDaysLabel = STUDY_DAYS_OPTIONS.filter((day) =>
                  matchesStudyDay(agreements.availableDays, day)
                )
                  .map((day) => (selectedLang === 'EN' ? day.fullEn : day.fullEs))
                  .join(', ');
                const statedScheduleLine = [
                  formattedDaysLabel || agreements.availableDays.join(', '),
                  agreements.availableTimeWindows?.trim() || '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                const isRecordedInCalendar = Boolean(agreements.activatedAt);

                return (
                  <div
                    data-testid="membership-student-study-schedule"
                    className="mt-3.5 w-full max-w-[320px] text-left"
                  >
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#0D224A] leading-tight">
                      <Calendar className="w-3.5 h-3.5 text-[#0D224A] shrink-0" strokeWidth={2.1} aria-hidden="true" />
                      <span>
                        {selectedLang === 'EN'
                          ? 'Available schedule'
                          : 'Horario disponible'}
                      </span>
                    </div>

                    {hasSuggestedPlan ? (
                      <>
                        {/* 7 compact day toggles — 1pt black outline, black type, never dark-filled */}
                        <div
                          role="group"
                          aria-label={
                            selectedLang === 'EN' ? 'Available schedule days' : 'Días de horario disponible'
                          }
                          className="mt-2 flex flex-nowrap items-center gap-1"
                        >
                          {STUDY_DAYS_OPTIONS.map((day) => {
                            const isSelected = matchesStudyDay(agreements.availableDays, day);
                            return (
                              <button
                                key={day.id}
                                type="button"
                                aria-pressed={isSelected}
                                data-testid={`study-day-btn-${day.id}`}
                                title={selectedLang === 'EN' ? day.fullEn : day.fullEs}
                                onClick={() => handleToggleStudyDay(day)}
                                className={`w-[29px] h-[26px] rounded-[6px] border-[1pt] border-black bg-white text-black text-[11px] leading-none inline-flex items-center justify-center transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-black/35 ${
                                  isSelected ? 'font-bold' : 'font-normal hover:opacity-75'
                                }`}
                              >
                                {selectedLang === 'EN' ? day.shortEn : day.shortEs}
                              </button>
                            );
                          })}
                        </div>

                        {/* 1. Hours of availability directly underneath the weekday boxes (1pt black outline, black type) */}
                        <div
                          role="group"
                          data-testid="membership-availability-hours"
                          aria-label={
                            selectedLang === 'EN' ? 'Hours of availability' : 'Horas de disponibilidad'
                          }
                          className="mt-1.5 flex flex-wrap items-center gap-1"
                        >
                          {STUDY_TIME_WINDOWS.map((slot) => {
                            const isSelected = matchesTimeWindow(agreements.availableTimeWindows, slot);
                            return (
                              <button
                                key={slot.id}
                                type="button"
                                aria-pressed={isSelected}
                                data-testid={`study-time-window-btn-${slot.id}`}
                                title={selectedLang === 'EN' ? slot.tokenEn : slot.tokenEs}
                                onClick={() => handleToggleStudyTimeWindow(slot)}
                                className={`px-2 h-[26px] rounded-[6px] border-[1pt] border-black bg-white text-black text-[10.5px] leading-none inline-flex items-center justify-center whitespace-nowrap transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-black/35 [font-variant-numeric:lining-nums] ${
                                  isSelected ? 'font-bold' : 'font-normal hover:opacity-75'
                                }`}
                              >
                                {selectedLang === 'EN' ? `${slot.labelEn} ${slot.range}` : `${slot.labelEs} ${slot.range}`}
                              </button>
                            );
                          })}
                        </div>

                        {statedScheduleLine && (
                          <p
                            data-testid="membership-stated-availability-summary"
                            className="mt-2 text-[12px] font-normal text-[#162946] leading-snug [font-variant-numeric:lining-nums]"
                          >
                            {statedScheduleLine}
                          </p>
                        )}
                        {hasToldAvailability && (
                          <p
                            data-testid="membership-schedule-calendar-sync-note"
                            className="mt-1 text-[11px] font-normal text-[#595959] leading-snug"
                          >
                            {isRecordedInCalendar
                              ? selectedLang === 'EN'
                                ? 'Recorded on your Calendar.'
                                : 'Registrado en tu Calendario.'
                              : selectedLang === 'EN'
                                ? 'Recorded on your Calendar once your membership goes through.'
                                : 'Se registrará en tu Calendario al confirmar tu membresía.'}
                          </p>
                        )}
                      </>
                    ) : (
                      <p
                        data-testid="membership-schedule-empty"
                        className="mt-1.5 text-[12px] font-normal text-[#595959] leading-snug"
                      >
                        {selectedLang === 'EN'
                          ? 'Available once a plan is suggested.'
                          : 'Disponible al sugerir un plan.'}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* RIGHT COLUMN: 4 horizontal sliders */}
            <div
              data-testid="membership-sliders-column"
              className="flex flex-col justify-start gap-5 w-full text-left"
            >
              <div className="flex flex-col gap-3.5 sm:gap-4 w-full text-left">
                {sliders.map((slider) => {
                  const span = Math.max(1, slider.max - slider.min);
                  const pct = ((slider.value - slider.min) / span) * 100;
                  const inputId = `voyager-membership-slider-${slider.key}`;

                  return (
                    <div key={slider.key} className="w-full text-left">
                      {/* Quantity highlighted with underscore (bold); unit text after number in Roman (font-normal) */}
                      <label
                        htmlFor={inputId}
                        className="block text-[14.5px] sm:text-[15.5px] font-normal text-[#333333] [font-variant-numeric:lining-nums] leading-tight text-left cursor-pointer"
                      >
                        <span
                          data-testid={`slider-value-underline-${slider.key}`}
                          className="inline-block font-bold text-[#0D224A] underline decoration-[2px] underline-offset-[3px] decoration-[#0D224A] mr-1.5"
                        >
                          {slider.value}
                        </span>
                        <span
                          data-testid={`slider-unit-roman-${slider.key}`}
                          className="font-normal text-[#333333]"
                        >
                          {slider.unitLabel}
                        </span>
                      </label>

                      {/* 25% thicker bar (9px): used portion yellow (#E5B936), unused portion light grey (#E5E7EB), red dot */}
                      <div className="relative w-full h-[20px] flex items-center mt-1 select-none">
                        <div
                          aria-hidden="true"
                          data-testid={`slider-track-${slider.key}`}
                          className="relative w-full h-[9px] rounded-full bg-[#E5E7EB] overflow-hidden"
                        >
                          <div
                            data-testid={`slider-fill-${slider.key}`}
                            style={{ width: `${pct}%` }}
                            className="h-full bg-[#E5B936] rounded-l-full transition-[width] duration-200 ease-out"
                          />
                        </div>
                        <input
                          id={inputId}
                          type="range"
                          min={slider.min}
                          max={slider.max}
                          step={slider.step}
                          value={slider.value}
                          aria-label={slider.label}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            updateSelection({ [slider.key]: nextVal });
                          }}
                          className="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer m-0"
                        />
                        <div
                          aria-hidden="true"
                          data-testid={`slider-dot-${slider.key}`}
                          style={{
                            left: `calc(${pct}% - ${(pct / 100) * 18}px)`,
                          }}
                          className="absolute top-1/2 -translate-y-1/2 w-[18px] h-[18px] rounded-full bg-[#DC2626] pointer-events-none transition-[left] duration-200 ease-out peer-focus-visible:ring-2 peer-focus-visible:ring-[#DC2626]/55 peer-focus-visible:ring-offset-2"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Small reset button below calculator controls and immediately above the Agreements navigation button */}
          <div className="mt-5 flex items-center justify-start">
            <button
              type="button"
              data-testid="membership-reset-calculator-btn"
              onClick={handleResetCalculator}
              className="inline-flex items-center gap-1.5 bg-transparent border-0 p-0 text-[12.5px] font-medium text-[#595959] hover:text-[#0D224A] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#0D224A]/30 rounded"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{selectedLang === 'EN' ? 'Start over' : 'Comenzar de cero'}</span>
            </button>
          </div>

          {/* 4. Full-width horizontal divider holding Acuerdos (left) and Saved-Proposal / Approval link (right) together */}
          <div
            data-testid="membership-card-footer-divider"
            className="mt-4 pt-5 border-t border-[#E2E8F0] grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-10 items-center"
          >
            {/* Left: Non-pill horizontal CTA: red circular arrow + Acuerdos */}
            <div className="flex items-center justify-start gap-4">
              <button
                type="button"
                data-testid="membership-next-step-btn"
                onClick={() => {
                  syncSelectionIntoCommercialAgreements(selection, 'user');
                  if (onStartPlan) {
                    onStartPlan();
                  } else {
                    handleOpenStartModal();
                  }
                }}
                className="group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left text-[#0D224A] hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]/40 rounded"
              >
                <span
                  data-testid="membership-next-step-arrow-circle"
                  className="w-[28px] h-[28px] rounded-full bg-[#DC2626] group-hover:bg-[#B91C1C] text-white inline-flex items-center justify-center shrink-0 transition-colors"
                >
                  <ArrowRight className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                </span>
                <span
                  data-testid="membership-next-step-label-line"
                  className="text-[14.5px] sm:text-[15px] font-semibold text-[#0D224A] leading-tight whitespace-nowrap"
                >
                  {hasActiveProposalCondition(agreements)
                    ? selectedLang === 'EN'
                      ? 'Proposal'
                      : 'Propuesta'
                    : selectedLang === 'EN'
                      ? 'Agreements'
                      : 'Acuerdos'}
                </span>
              </button>
            </div>

            {/* Right: Saved-Proposal / Needs-Approval Alert — shown ONLY when there are obstacles to closing a deal */}
            {(hasActiveProposalCondition(agreements) ||
              agreements.closingMode === 'assisted_sale' ||
              agreements.agreedSchedules.some((slot) => slot.status === 'conflict_attention')) && (
              <div
                data-testid="membership-proposal-approval-alert"
                className="text-left"
              >
                <button
                  type="button"
                  data-testid="membership-save-proposal-link"
                  onClick={() => {
                    syncSelectionIntoCommercialAgreements(selection, 'user');
                    try {
                      if (agreements.proposalStatus !== 'saved_pending_approval') {
                        sessionStorage.setItem('voyager_open_proposal_approval_form', '1');
                      }
                    } catch {
                      // ignore
                    }
                    if (agreements.proposalStatus === 'accepted') {
                      const reopened = saveCommercialAgreements(
                        { proposalStatus: 'draft' },
                        { updatedBy: 'student', skipSyncToSelection: true }
                      );
                      setAgreements(reopened);
                    }
                    if (onStartPlan) {
                      onStartPlan();
                    } else {
                      handleOpenStartModal();
                    }
                  }}
                  className="inline-flex items-start gap-1.5 bg-transparent border-0 p-0 text-left text-[12px] sm:text-[12.5px] leading-snug text-[#595959] hover:text-[#0D224A] transition-colors cursor-pointer"
                >
                  <AlertTriangle
                    data-testid="membership-proposal-warning-icon"
                    className="w-[14px] h-[14px] text-[#B45309] shrink-0 mt-[2px]"
                    strokeWidth={2.2}
                    aria-hidden="true"
                  />
                  {agreements.proposalStatus === 'saved_pending_approval' && agreements.approvalContext ? (
                    <span>
                      <strong className="font-semibold text-[#0D224A]">
                        {selectedLang === 'EN' ? 'Proposal saved' : 'Propuesta guardada'}
                      </strong>{' '}
                      ·{' '}
                      {selectedLang === 'EN'
                        ? `Pending approval (${getApproverRoleLabel(agreements.approvalContext.approverRole, true)})`
                        : `Pendiente de aprobación (${getApproverRoleLabel(agreements.approvalContext.approverRole, false)})`}
                    </span>
                  ) : (
                    <span>
                      {selectedLang === 'EN'
                        ? 'Minor or need approval? Save as proposal'
                        : '¿Menor de edad o requieres aprobación? Guardar como propuesta'}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Student Confirmation Dialog (Demo Mode — Provisional Rates, No Real Charges) */}
      {isConfirmModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] bg-[#162946]/40 flex items-center justify-center p-4 font-sans"
            role="dialog"
            aria-modal="true"
            aria-label={
              selectedLang === 'EN'
                ? 'Confirm custom membership selection'
                : 'Confirmar selección de membresía personalizada'
            }
            onClick={(e) => {
              if (e.target === e.currentTarget && !isSubmittingDemo) {
                setIsConfirmModalOpen(false);
              }
            }}
          >
            <div className="w-full max-w-[520px] max-h-[90vh] overflow-y-auto bg-white rounded-[18px] p-6 sm:p-7 text-left border border-[#D3DAE6]">
              <div className="flex items-start justify-between gap-4">
                <h4 className="text-[18px] sm:text-[19px] font-bold text-[#162946] leading-snug">
                  {activationResult
                    ? selectedLang === 'EN'
                      ? 'Demo program activated'
                      : 'Programa demo activado'
                    : selectedLang === 'EN'
                      ? 'Confirm your custom plan'
                      : 'Confirma tu plan personalizado'}
                </h4>
                <button
                  type="button"
                  disabled={isSubmittingDemo}
                  onClick={() => setIsConfirmModalOpen(false)}
                  aria-label={selectedLang === 'EN' ? 'Close' : 'Cerrar'}
                  className="p-1 text-[#595959] hover:text-[#162946] bg-transparent border-0 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-4 space-y-1.5 text-[14px] text-[#333333]">
                {sliders.map((item) => (
                  <p key={item.key} className="font-semibold text-[#333333] [font-variant-numeric:lining-nums]">
                    {item.label}
                  </p>
                ))}
                {negotiatedBenefitsList.length > 0 && (
                  <p className="pt-1 text-[13.5px] font-semibold text-[#059669]">
                    {selectedLang === 'EN' ? 'Negotiated benefits ($0 extra): ' : 'Beneficios negociados ($0 extra): '}
                    <span className="font-normal">{negotiatedBenefitsList.join(' · ')}</span>
                  </p>
                )}
                <p className="pt-1 text-[13px] font-normal text-[#595959]">
                  {selectedLang === 'EN'
                    ? 'Includes an English assessment and one free monthly hour with Voyager.'
                    : 'Incluye un diagnóstico de inglés y una hora mensual gratuita con Voyager.'}
                </p>
              </div>

              {/* Commercial closing mode selector (Full / Partial / Assisted) */}
              {!activationResult && (
                <div className="mt-4 pt-3.5 border-t border-[#D3DAE6] space-y-2">
                  <p className="text-[12.5px] font-bold uppercase tracking-[0.03em] text-[#162946]">
                    {selectedLang === 'EN' ? 'Activation mode' : 'Modalidad de activación'}
                  </p>
                  <div className="space-y-1.5 text-[13px]">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="closingMode"
                        checked={selectedClosingMode === 'full_sale'}
                        onChange={() => setSelectedClosingMode('full_sale')}
                        className="mt-0.5 accent-[#162946]"
                      />
                      <span>
                        <strong className="font-semibold text-[#162946]">
                          {selectedLang === 'EN' ? 'Complete activation' : 'Venta completa'}:
                        </strong>{' '}
                        <span className="text-[#595959]">
                          {selectedLang === 'EN'
                            ? 'Activate membership and all agreed services.'
                            : 'Activa la membresía y todos los servicios acordados.'}
                        </span>
                      </span>
                    </label>
                    {(selection.groupTeacherHours > 0 || selection.privateTeacherHours > 0) && (
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="closingMode"
                          checked={selectedClosingMode === 'partial_sale'}
                          onChange={() => setSelectedClosingMode('partial_sale')}
                          className="mt-0.5 accent-[#162946]"
                        />
                        <span>
                          <strong className="font-semibold text-[#162946]">
                            {selectedLang === 'EN' ? 'Partial activation (recommended while teacher confirms)' : 'Venta parcial (sin cobrar clases humanas por confirmar)'}:
                          </strong>{' '}
                          <span className="text-[#595959]">
                            {selectedLang === 'EN'
                              ? `Activate Voyager services now (${partialAutonomousBreakdown.formattedPrice}) and keep human classes pending teacher confirmation at $0 due today.`
                              : `Activa Voyager hoy (${partialAutonomousBreakdown.formattedPrice}) y deja las clases con docente pendientes de confirmación sin cobro anticipado.`}
                          </span>
                        </span>
                      </label>
                    )}
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="closingMode"
                        checked={selectedClosingMode === 'assisted_sale'}
                        onChange={() => setSelectedClosingMode('assisted_sale')}
                        className="mt-0.5 accent-[#162946]"
                      />
                      <span>
                        <strong className="font-semibold text-[#162946]">
                          {selectedLang === 'EN' ? 'Assisted handoff to teacher' : 'Venta asistida con docente'}:
                        </strong>{' '}
                        <span className="text-[#595959]">
                          {selectedLang === 'EN'
                            ? 'Preserve your full plan & agreements so a human teacher continues personally.'
                            : 'Conserva tu plan y acuerdos completos para continuar personalmente con la docente.'}
                        </span>
                      </span>
                    </label>
                  </div>

                  {selectedClosingMode === 'full_sale' &&
                    (selection.groupTeacherHours > 0 || selection.privateTeacherHours > 0) &&
                    !agreements.agreedSchedules.some(
                      (s) =>
                        (s.kind === 'group_teacher' || s.kind === 'private_teacher') &&
                        s.status === 'confirmed'
                    ) && (
                      <label className="mt-2 flex items-start gap-2 text-[12px] text-[#595959] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={acceptRefundPolicy}
                          onChange={(e) => setAcceptRefundPolicy(e.target.checked)}
                          className="mt-0.5 accent-[#162946]"
                        />
                        <span>
                          {selectedLang === 'EN'
                            ? 'I acknowledge teacher schedules are pending confirmation and accept the demo provisional refund/reassignment policy.'
                            : 'Entiendo que los horarios docentes están pendientes de confirmación y acepto las condiciones provisionales de reembolso o reasignación demo.'}
                        </span>
                      </label>
                    )}
                </div>
              )}

              {/* Scheduled sessions color-coded summary (Green / Yellow / Red) */}
              {agreements.agreedSchedules.length > 0 && (
                <div className="mt-3.5 pt-3 border-t border-[#D3DAE6] space-y-1.5">
                  <p className="text-[12px] font-bold uppercase tracking-[0.03em] text-[#595959]">
                    {selectedLang === 'EN' ? 'Coordinated schedule status' : 'Estado de horarios coordinados'}
                  </p>
                  {agreements.agreedSchedules.slice(0, 5).map((item) => {
                    const dotColor =
                      item.status === 'confirmed'
                        ? 'bg-[#059669]'
                        : item.status === 'conflict_attention'
                          ? 'bg-[#DC2626]'
                          : 'bg-[#D97706]';
                    const statusText =
                      item.status === 'confirmed'
                        ? selectedLang === 'EN'
                          ? 'Confirmed'
                          : 'Confirmado'
                        : item.status === 'conflict_attention'
                          ? selectedLang === 'EN'
                            ? 'Conflict'
                            : 'Conflicto'
                          : selectedLang === 'EN'
                            ? 'Pending'
                            : 'Pendiente';
                    return (
                      <div key={item.id} className="flex items-center gap-2 text-[12.5px] text-[#333333]">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                        <span className="font-semibold">{item.title}</span>
                        <span className="text-[#595959]">
                          ({item.dateKey} {item.startTime} · {statusText})
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-4 pt-3.5 border-t border-[#D3DAE6] flex items-baseline justify-between gap-3">
                <div>
                  <span className="block text-[13px] font-semibold uppercase tracking-[0.02em] text-[#595959]">
                    {selectedClosingMode === 'partial_sale' && !acceptRefundPolicy
                      ? selectedLang === 'EN'
                        ? 'Immediate demo total (autonomous)'
                        : 'Total demo inmediato (autónomo)'
                      : isAnnual
                        ? selectedLang === 'EN'
                          ? 'Annual preferential total'
                          : 'Total anual preferencial'
                        : isSemiannual
                          ? selectedLang === 'EN'
                            ? 'Semiannual preferential total'
                            : 'Total semestral preferencial'
                          : selectedLang === 'EN'
                            ? 'Monthly total'
                            : 'Total mensual'}
                  </span>
                  {activeBreakdown.activeDiscountPercent > 0 && (
                    <span className="block text-[12px] font-semibold text-[#059669]">
                      {selectedLang === 'EN'
                        ? `Saves ${activeBreakdown.formattedSavingsAmount} (${activeBreakdown.activeDiscountPercent}%) · ${activeBreakdown.formattedMonthlyEquivalent}/mo`
                        : `Ahorras ${activeBreakdown.formattedSavingsAmount} (${activeBreakdown.activeDiscountPercent}%) · ${activeBreakdown.formattedMonthlyEquivalent}/mes`}
                    </span>
                  )}
                </div>
                <span className="text-[28px] font-bold text-[#595959] [font-variant-numeric:lining-nums_tabular-nums]">
                  {selectedClosingMode === 'partial_sale' && !acceptRefundPolicy
                    ? partialAutonomousBreakdown.formattedPrice
                    : activeBreakdown.formattedPrice}
                </span>
              </div>

              <p className="mt-2.5 text-[12px] font-normal text-[#595959] leading-relaxed">
                {selectedLang === 'EN'
                  ? 'Demo mode: provisional rates and simulated teacher notifications. No real charge will be processed.'
                  : 'Modo demo: tarifas provisionales y notificaciones docentes simuladas. No se realizará ningún cobro real.'}
              </p>

              {introBookedNotice && (
                <p className="mt-3 text-[13px] font-semibold text-[#059669]">{introBookedNotice}</p>
              )}

              {activationResult && (
                <div className="mt-3 space-y-1 text-[13px] text-[#162946]">
                  <p className="font-bold text-[#059669]">
                    {selectedLang === 'EN'
                      ? `Plan demo saved (${activationResult.confirmationId}).`
                      : `Plan demo guardado (${activationResult.confirmationId}).`}
                  </p>
                  <p className="text-[12.5px] text-[#333333]">
                    {selectedLang === 'EN'
                      ? `Calendar populated (${activationResult.autonomousTasksCreated} autonomous activities, ${activationResult.confirmedHumanClassesCount} confirmed, ${activationResult.pendingHumanClassesCount} pending, ${activationResult.conflictsCount} conflicts). Agreements attached to student record and teacher notified.`
                      : `Calendario actualizado (${activationResult.autonomousTasksCreated} actividades autónomas, ${activationResult.confirmedHumanClassesCount} confirmadas, ${activationResult.pendingHumanClassesCount} pendientes, ${activationResult.conflictsCount} conflictos). Requisitos incorporados a tu expediente y docente notificada.`}
                  </p>
                </div>
              )}

              {!activationResult && confirmedRecord && (
                <p className="mt-2 text-[12px] font-normal text-[#595959]">
                  {selectedLang === 'EN'
                    ? `Last saved demo selection: ${confirmedRecord.confirmationId}`
                    : `Última selección demo guardada: ${confirmedRecord.confirmationId}`}
                </p>
              )}

              {confirmError && (
                <p className="mt-3 text-[13px] font-semibold text-red-700">{confirmError}</p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                {activationResult ? (
                  <button
                    type="button"
                    onClick={() => setIsConfirmModalOpen(false)}
                    className="inline-flex items-center justify-center bg-[#162946] text-white border-[1.5px] border-[#162946] rounded-full px-7 py-2.5 text-[14.5px] font-semibold cursor-pointer"
                  >
                    {selectedLang === 'EN' ? 'Done' : 'Listo'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isSubmittingDemo}
                      onClick={handleConfirmDemoSelection}
                      className="inline-flex items-center justify-center bg-[#162946] text-white border-[1.5px] border-[#162946] hover:opacity-90 transition-opacity rounded-full px-7 py-2.5 text-[14.5px] font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {isSubmittingDemo
                        ? selectedLang === 'EN'
                          ? 'Activating...'
                          : 'Activando...'
                        : selectedLang === 'EN'
                          ? 'Confirm selection'
                          : 'Confirmar selección'}
                    </button>
                    <button
                      type="button"
                      disabled={isSubmittingDemo}
                      onClick={handleBook15MinTeacherIntro}
                      className="inline-flex items-center justify-center bg-white text-[#059669] border-[1.5px] border-[#059669] hover:bg-[#059669] hover:text-white transition-colors rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
                    >
                      {selectedLang === 'EN' ? 'Free 15-min teacher chat' : 'Cita gratis 15 min con docente'}
                    </button>
                    <button
                      type="button"
                      disabled={isSubmittingDemo}
                      onClick={() => setIsConfirmModalOpen(false)}
                      className="inline-flex items-center justify-center bg-white text-[#162946] border-[1.5px] border-[#162946] hover:bg-[#D3DAE6]/30 transition-colors rounded-full px-5 py-2 text-[13.5px] font-semibold cursor-pointer"
                    >
                      {selectedLang === 'EN' ? 'Keep adjusting' : 'Seguir ajustando'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
};

export default CustomMembershipBuilder;
