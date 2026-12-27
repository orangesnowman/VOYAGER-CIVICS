/**
 * USA Voyager — Consultative Sales Playbook, Proposed Strategy & Cost Audit
 *
 * GOVERNANCE NOTICE:
 *  - Every commercial strategy, trial design, regional scenario, and margin analysis
 *    in this module is explicitly labeled as PROPOSED / STUDY REFERENCE ONLY.
 *  - Nothing in this file activates live billing, modifies MEMBERSHIP_ADMIN_PRICING_CONFIG,
 *    grants entitlements, accepts terms automatically, or changes Firestore/security rules.
 *  - All consultative selling applies EXCLUSIVELY to server-verified adults (18+) inside
 *    CRM_SALES. Minors (<18 or unverified age) are NEVER marketed to or sold to directly.
 */

import {
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  type MembershipCurrencyCode,
} from '../config/membershipPricingConfig.js';

export type ProposalGovernanceStatus = 'PROPOSED_NOT_ACTIVATED';

/**
 * Audit report capturing explicit pricing vs. cost and slider granularity conflicts
 * discovered against MEMBERSHIP_ADMIN_PRICING_CONFIG (2026.12-demo-v2).
 * Reported transparently; NO tariffs, discounts, bonuses, or billing rules are modified.
 */
export const PRICING_AND_COST_AUDIT_CONFLICTS = {
  configVersionAudited: MEMBERSHIP_ADMIN_PRICING_CONFIG.version,
  currentDemoTariffsUsd: {
    freeMonthlyVoyagerHours: MEMBERSHIP_ADMIN_PRICING_CONFIG.freeIncludedBenefits.monthlyVoyagerHours,
    additionalVoyagerHourUsd: MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.additionalVoyagerHour,
    personalizedLessonUsd: MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.personalizedLesson,
    groupTeacherHourUsd: MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.groupTeacherHour,
    privateTeacherHourUsd: MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.privateTeacherHour,
    semiannualDiscountRate: MEMBERSHIP_ADMIN_PRICING_CONFIG.semiannualDiscountRate,
    annualDiscountRate: MEMBERSHIP_ADMIN_PRICING_CONFIG.annualDiscountRate,
  },
  pilotCostHypothesis: {
    aiVoiceHourCostUsd: 3.0,
    isFinalPrice: false,
    status: 'HYPOTHESIS_PENDING_PILOT_VALIDATION' as const,
    noteEs:
      'El costo supuesto de $3.00/h de IA de voz es una hipótesis operativa pendiente de validación en piloto real, NO un precio final de venta.',
    noteEn:
      'The assumed $3.00/hr AI voice cost is an operational pilot hypothesis pending real validation, NOT a final retail price.',
  },
  conflicts: [
    {
      id: 'CONFLICT_AI_TARIFF_BELOW_COST_HYPOTHESIS',
      severity: 'HIGH' as const,
      currentDemoRateUsd: MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.additionalVoyagerHour,
      assumedPilotCostUsd: 3.0,
      grossMarginDeltaPerHourUsd:
        MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.additionalVoyagerHour - 3.0,
      summaryEs:
        'La tarifa demo actual de $2.00/h por hora adicional de IA (2026.12-demo-v2) está $1.00/h por debajo del supuesto de costo IA de $3.00/h (y aún más baja tras descuentos demo 10%/20% y bonos). No se activan tarifas, descuentos ni bonos hasta validar costos reales en piloto.',
      summaryEn:
        'Current demo rate of $2.00/hr for extra AI hours (2026.12-demo-v2) sits $1.00/hr below the $3.00/hr AI cost hypothesis (further compressed by 10%/20% demo discounts and bonuses). No tariffs, discounts, or bonuses are activated until pilot costs are validated.',
    },
    {
      id: 'CONFLICT_MICROSESSION_GRANULARITY',
      severity: 'MEDIUM' as const,
      currentSliderStepHours: MEMBERSHIP_ADMIN_PRICING_CONFIG.limits.voyagerHours.step,
      summaryEs:
        'La calculadora actual (Fase 5 §5.2) exige pasos enteros de 1 hora (1–20 h) para Voyager. Peticiones de microsesiones (p. ej., 15 o 30 minutos) requieren redondeo/confirmación explícita y no pueden facturarse en fracciones sin aprobación previa de reglas y fórmula.',
      summaryEn:
        'The current calculator (Phase 5 §5.2) enforces integer 1-hour steps (1–20 hrs) for Voyager. Micro-session requests (e.g. 15 or 30 minutes) require explicit rounding confirmation and cannot be billed fractionally without prior rule/formula approval.',
    },
    {
      id: 'CONFLICT_INDIVIDUAL_70_30_SCENARIO_NOT_APPROVED_TARIFF',
      severity: 'INFO' as const,
      summaryEs:
        'El reparto 70/30 en atención individual (70% docente / 30% plataforma) es un escenario de referencia para análisis de costos vs. precio de venta, NO una tarifa aprobada ni activa en facturación.',
      summaryEn:
        'The 70/30 individual split (70% teacher / 30% platform) is an analytical cost-vs-retail scenario, NOT an approved or active billing tariff.',
    },
  ],
} as const;

/**
 * Approved commercial strategy strictly formatted as a PROPOSAL (not auto-activated).
 */
export const PROPOSED_COMMERCIAL_STRATEGY = {
  status: 'PROPOSED_NOT_ACTIVATED' as ProposalGovernanceStatus,
  doesNotAutoActivateEntitlementsOrTerms: true,
  mottoEs: 'Voyager se adapta a ti',
  mottoEn: 'Voyager adapts to you',
  activeLanguageDirection: {
    source: 'ES',
    target: 'EN',
    multilingualFutureOnly: true,
    multilingualImplementedNow: false,
  },
  entryFunnelProposal: {
    freeDemo: {
      durationMinutes: 5,
      requiresCard: false,
      includesTeacherVideos: true,
      noteEs: 'Demo breve de 5 minutos sin tarjeta + videos cortos de presentación docente.',
      noteEn: '5-minute live demo with no credit card + short teacher intro videos.',
    },
    paidTrialProposal: {
      durationDays: 7,
      requiresCard: true,
      autoActivatedOnOnboarding: false,
      requiresExplicitAdultChoiceAndAcceptance: true,
      includesIntroGroupSession: {
        durationMinutes: 20,
        maxStudents: 10,
        purposeEs: 'Bienvenida en vivo, breve práctica guiada y explicación clara del programa.',
        purposeEn: 'Live welcome, brief guided practice, and clear program explanation.',
      },
      transparentRenewalAndCancellation: true,
    },
    ongoingProgramProposal: {
      flexibleByBudgetTimeAndGuidance: true,
      rigidThreeTierPackages: false,
      paidGroupMaxStudents: 5,
      optionalFlexibleIndividualAttention: true,
      humanAiCollaborationEs:
        'La IA propone ejercicios y borradores; el docente humano interpreta y adapta por edad, nivel, metas, intereses y horario.',
      humanAiCollaborationEn:
        'AI proposes practice and drafts; the human teacher interprets and adapts by age, level, goals, interests, and schedule.',
      audiences: ['children', 'teens', 'adults', 'professionals'] as const,
      minorProtectionRuleEs:
        'Sigue el flujo existente de edad y autorización parental con el tutor personalmente: si es menor y sin autorización adulta verificada, pausar; nunca hacer marketing ni ventas directas a menores.',
      minorProtectionRuleEn:
        'Follow the existing age and in-person parental authorization flow: if minor without verified adult guardian authorization, pause immediately; NEVER market or sell directly to minors.',
      proposedGuaranteeEs:
        'Garantía propuesta de ajuste conjunto: revisar y ajustar juntos el programa (horario, ritmo, enfoque o acompañamiento) si no encaja con tus metas; nunca prometer superioridad absoluta ni resultados milagrosos.',
      proposedGuaranteeEn:
        'Proposed joint-adjustment commitment: review and adjust the program together (schedule, pace, focus, or support) if it does not fit your goals; never promise absolute superiority or guaranteed fluency.',
    },
  },
} as const;

export interface CompetitiveReferenceEntry {
  competitor: string;
  priceReference: string;
  marketAndChannel: string;
  studyReferenceDate: string;
  featuresAndLimitsEs: string;
  featuresAndLimitsEn: string;
  comparisonNoteEs: string;
  comparisonNoteEn: string;
}

/**
 * Dated competitive reference study for honest consultative comparison.
 * NEVER claim Voyager is always cheaper or universally superior.
 */
export const COMPETITIVE_REFERENCE_STUDY: readonly CompetitiveReferenceEntry[] = [
  {
    competitor: 'Speak (Premium Plus)',
    priceReference: '$29.99–$39.99/mo (USD)',
    marketAndChannel: 'iOS U.S. consumer app',
    studyReferenceDate: '2026-12',
    featuresAndLimitsEs:
      'Práctica con IA (promedio habitual 8–10 min/día); no incluye docente humano en vivo en la suscripción base.',
    featuresAndLimitsEn:
      'AI speaking practice (typical 8–10 min/day usage); does not include a live human teacher in base subscription.',
    comparisonNoteEs:
      'Buena referencia de práctica móvil solo con IA; la propuesta de Voyager combina flexibilidad de calculadora con acompañamiento docente humano cuando el alumno lo desea.',
    comparisonNoteEn:
      'Strong AI-only mobile benchmark; Voyager proposes flexible calculator configuration plus optional human teacher guidance.',
  },
  {
    competitor: 'Open English',
    priceReference: 'From ~$39/mo (annual commitment)',
    marketAndChannel: 'LATAM / U.S. Hispanic annual plans',
    studyReferenceDate: '2026-12',
    featuresAndLimitsEs:
      'Combina plataforma/IA con clases con docentes en vivo, usualmente bajo contratos anuales o paquetes estructurados.',
    featuresAndLimitsEn:
      'Combines platform/AI with live teacher classes, typically structured under annual commitments or bundled packages.',
    comparisonNoteEs:
      'Comparar siempre permanencia, tamaño de grupo y flexibilidad mensual frente a armar cada recurso en la calculadora.',
    comparisonNoteEn:
      'Always compare commitment length, group size, and monthly flexibility versus building each resource in the calculator.',
  },
  {
    competitor: 'Lingoda',
    priceReference: '€59.99 / 4 weeks (5 group classes)',
    marketAndChannel: 'Europe / global adults-only',
    studyReferenceDate: '2026-12',
    featuresAndLimitsEs:
      '5 clases grupales de 3–5 alumnos cada 4 semanas, prueba de 7 días; orientado exclusivamente a adultos.',
    featuresAndLimitsEn:
      '5 group classes of 3–5 learners per 4 weeks, 7-day trial; adults-only.',
    comparisonNoteEs:
      'Referencia sólida de grupos reducidos para adultos; Voyager contempla también niños y adolescentes con autorización parental y acompañamiento IA entre clases.',
    comparisonNoteEn:
      'Strong small-group benchmark for adults; Voyager also supports children and teens (with parental authorization) plus AI practice between live classes.',
  },
  {
    competitor: 'EF English Live / Voxy',
    priceReference: 'Custom quote',
    marketAndChannel: 'Corporate / institutional & tailored programs',
    studyReferenceDate: '2026-12',
    featuresAndLimitsEs:
      'Programas corporativos o institucionales cotizados a medida según volumen y alcance.',
    featuresAndLimitsEn:
      'Corporate or institutional programs quoted individually by seat volume and scope.',
    comparisonNoteEs:
      'Precios sujetos a cotización directa; nunca inventar tarifas exactas ni afirmar ahorro automático.',
    comparisonNoteEn:
      'Quote-based pricing; never invent exact prices or claim automatic savings.',
  },
  {
    competitor: 'Preply',
    priceReference: 'Approx. $17/hr average tutor rate (USD)',
    marketAndChannel: 'Global 1-on-1 tutor marketplace',
    studyReferenceDate: '2026-12',
    featuresAndLimitsEs:
      'Clases individuales 1 a 1 con tutores independientes (tarifa variable según tutor); sin currículo integrado IA+docente unificado.',
    featuresAndLimitsEn:
      '1-on-1 marketplace with independent tutors (rate varies by tutor); no unified AI+teacher curriculum continuity.',
    comparisonNoteEs:
      'Ideal para comparar el costo por hora individual; la propuesta de Voyager suma práctica guiada entre sesiones y plan adaptado por el docente.',
    comparisonNoteEn:
      'Useful benchmark for 1-on-1 hourly rates; Voyager proposes guided AI practice between sessions plus a teacher-adapted plan.',
  },
] as const;

export interface RegionalScenario {
  countryCode: 'US' | 'CR' | 'GT';
  countryEs: string;
  countryEn: string;
  supportedCurrencies: readonly MembershipCurrencyCode[];
  suggestedMonthlyBudgetRangeUsd: { min: number; max: number };
  minimumTargetMarginRatioNote: string;
  teacherPlatformSplitScenario: {
    teacherShare: 0.7;
    platformShare: 0.3;
    isApprovedTariff: false;
    noteEs: string;
    noteEn: string;
  };
}

/**
 * Regional consultative planning scenarios (user chooses country & currency freely).
 * Strictly distinguishes operational cost hypotheses from retail selling prices.
 */
export const REGIONAL_COMMERCIAL_SCENARIOS: Record<'US' | 'CR' | 'GT', RegionalScenario> = {
  US: {
    countryCode: 'US',
    countryEs: 'Estados Unidos',
    countryEn: 'United States',
    supportedCurrencies: ['USD'],
    suggestedMonthlyBudgetRangeUsd: { min: 25, max: 95 },
    minimumTargetMarginRatioNote:
      'Evaluate retail price against pilot AI cost hypothesis ($3/hr) + teacher payout before activating final prices.',
    teacherPlatformSplitScenario: {
      teacherShare: 0.7,
      platformShare: 0.3,
      isApprovedTariff: false,
      noteEs: 'Escenario de análisis 70/30 (docente/plataforma) para atención individual; no es tarifa aprobada.',
      noteEn: '70/30 (teacher/platform) analytical scenario for 1-on-1 classes; not an approved tariff.',
    },
  },
  CR: {
    countryCode: 'CR',
    countryEs: 'Costa Rica',
    countryEn: 'Costa Rica',
    supportedCurrencies: ['CRC', 'USD'],
    suggestedMonthlyBudgetRangeUsd: { min: 18, max: 65 },
    minimumTargetMarginRatioNote:
      'Allow user to view CRC or USD; verify AI + live class unit cost floor before approving localized rates.',
    teacherPlatformSplitScenario: {
      teacherShare: 0.7,
      platformShare: 0.3,
      isApprovedTariff: false,
      noteEs: 'Escenario de análisis 70/30 (docente/plataforma) para atención individual; no es tarifa aprobada.',
      noteEn: '70/30 (teacher/platform) analytical scenario for 1-on-1 classes; not an approved tariff.',
    },
  },
  GT: {
    countryCode: 'GT',
    countryEs: 'Guatemala',
    countryEn: 'Guatemala',
    supportedCurrencies: ['GTQ', 'USD'],
    suggestedMonthlyBudgetRangeUsd: { min: 15, max: 50 },
    minimumTargetMarginRatioNote:
      'Display GTQ when selected by the user; prioritize sustainable cost-controlled combinations (group + guided practice).',
    teacherPlatformSplitScenario: {
      teacherShare: 0.7,
      platformShare: 0.3,
      isApprovedTariff: false,
      noteEs: 'Escenario de análisis 70/30 (docente/plataforma) para atención individual; no es tarifa aprobada.',
      noteEn: '70/30 (teacher/platform) analytical scenario for 1-on-1 classes; not an approved tariff.',
    },
  },
};

export interface ScenarioUnitEconomicsEstimate {
  isAnalyticalEstimateOnly: true;
  isApprovedPricing: false;
  retailMonthlyUsd: number;
  estimatedAiCostUsd: number;
  estimatedTeacherCostUsd: number;
  estimatedTotalDirectCostUsd: number;
  estimatedGrossMarginUsd: number;
  belowZeroMarginWarning: boolean;
  warningEs?: string;
  warningEn?: string;
}

/**
 * Pure analytical helper distinguishing retail demo price vs. pilot cost hypothesis ($3/hr AI)
 * and 70/30 individual teacher-share scenario. Never used for billing.
 */
export function evaluateScenarioCostVsRetail(params: {
  voyagerHours: number;
  personalizedLessons: number;
  groupTeacherHours: number;
  privateTeacherHours: number;
  retailMonthlyUsd: number;
  aiCostHypothesisPerHourUsd?: number;
}): ScenarioUnitEconomicsEstimate {
  const aiRate = params.aiCostHypothesisPerHourUsd ?? PRICING_AND_COST_AUDIT_CONFLICTS.pilotCostHypothesis.aiVoiceHourCostUsd;
  const estimatedAiCostUsd = Math.round(Math.max(0, params.voyagerHours) * aiRate * 100) / 100;
  // Individual 70/30 analytical scenario (teacher 70% of $25/hr demo rate = $17.50/hr); group prorated conservatively at $4/student-hr estimate (max 5 learners)
  const estimatedPrivateTeacherCost =
    Math.max(0, params.privateTeacherHours) *
    MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.privateTeacherHour *
    0.7;
  const estimatedGroupTeacherCost = Math.max(0, params.groupTeacherHours) * 4.0;
  const estimatedTeacherCostUsd =
    Math.round((estimatedPrivateTeacherCost + estimatedGroupTeacherCost) * 100) / 100;
  const estimatedTotalDirectCostUsd =
    Math.round((estimatedAiCostUsd + estimatedTeacherCostUsd) * 100) / 100;
  const estimatedGrossMarginUsd =
    Math.round((params.retailMonthlyUsd - estimatedTotalDirectCostUsd) * 100) / 100;
  const belowZeroMarginWarning = estimatedGrossMarginUsd < 0;

  return {
    isAnalyticalEstimateOnly: true,
    isApprovedPricing: false,
    retailMonthlyUsd: params.retailMonthlyUsd,
    estimatedAiCostUsd,
    estimatedTeacherCostUsd,
    estimatedTotalDirectCostUsd,
    estimatedGrossMarginUsd,
    belowZeroMarginWarning,
    ...(belowZeroMarginWarning
      ? {
          warningEs:
            'Escenario analítico con margen bruto negativo bajo la hipótesis de costo IA $3/h; no activar sin validación de costos del piloto.',
          warningEn:
            'Analytical scenario shows negative gross margin under the $3/hr AI cost hypothesis; do not activate before pilot cost validation.',
        }
      : {}),
  };
}

export const CONSULTATIVE_SALES_STAGES = [
  'discover',
  'diagnose',
  'educate',
  'personalize',
  'demonstrate',
  'recommend',
  'handle_objections',
  'close',
  'support',
] as const;

export type ConsultativeSalesStage = (typeof CONSULTATIVE_SALES_STAGES)[number];

/**
 * Compiles the concise consultative sales training block for authorized adult CRM_SALES sessions.
 * Strictly respects Article 1, Amendment 1.10, Phase 5, and non-activation of proposed tariffs.
 */
export function buildConsultativeSalesTrainingPrompt(lang: 'EN' | 'ES'): string {
  if (lang === 'EN') {
    return [
      'CONSULTATIVE SALES TRAINING (VERIFIED ADULTS IN CRM_SALES ONLY — PROPOSED STRATEGY, ZERO AUTO-BILLING):',
      '- Core motto: "Voyager adapts to you." Current language scope: Spanish-to-English only (do not promise unimplemented languages).',
      '- 9-Step Consultative Flow: Discover -> Diagnose -> Educate -> Personalize -> Demonstrate -> Recommend -> Handle Objections -> Close -> Support. Practice active listening with situation & impact questions (one question per turn), proof of value, and zero pressure or concealment.',
      '- Proposed Funnel (clearly labeled as proposal — never auto-activate entitlements or accept terms): (1) 5-min free demo without card + teacher videos; (2) optional 7-day trial with card + one live 20-min introductory group session (max 10 learners: welcome, brief practice, explanation) with explicit first-charge date & amount and easy cancellation; (3) flexible custom calculator plan by budget, time, and guidance (NOT 3 rigid tiers), paid groups max 5 learners, optional flexible 1-on-1 teacher support. AI proposes; human teacher interprets & adapts by age, level, goals, interests, and schedule.',
      '- Proposed Guarantee: Offer to review and adjust the program together if anything does not fit—NEVER promise absolute superiority or guaranteed outcomes.',
      '- Real Urgency Only: Only reference real trial-end dates and exact first-charge price/date when explaining a trial—NEVER invent fake countdowns or scarcity.',
      '- Dated Competitive Evidence (Dec 2026 reference — compare features, limits, market, and date fairly; NEVER claim Voyager is always cheaper or superior): Speak Premium Plus ($29.99–$39.99/mo iOS U.S., ~8–10 min AI avg, no live teacher); Open English (from ~$39/mo annual, AI + teachers); Lingoda (€59.99/4 wks, 5 group classes of 3–5, 7-day trial, adults only); EF & Voxy (custom quote); Preply (~$17/hr tutor average). Highlight Voyager’s hybrid AI+human guidance, calculator flexibility, teacher attention, cultural grounding, and human adaptation.',
      '- Regional & Currency Awareness: Respect user-chosen country & currency (U.S. USD, Costa Rica CRC/USD, Guatemala GTQ, etc.). Always distinguish internal cost hypotheses from displayed provisional demo prices; never alter official calculator rates or invent cash discounts.',
      '- Voice Calculator Precision: Adjust ONLY authorized draft levers (AI hours/minutes, lessons, group/private hours, cycle, currency, availability) while preserving all untouched levers. Ask for confirmation before resetting or when a voice command or sub-hour minute rounding is ambiguous. Never submit cards, accept terms, charge, or send proposals to third parties.',
      '- Minor Protection: If user is under 18 or age is unverified without in-person parental/guardian authorization, pause commercial discussion immediately—zero direct sales or marketing to minors.',
    ].join('\n');
  }

  return [
    'ENTRENAMIENTO DE VENDEDOR CONSULTIVO (SOLO ADULTOS VERIFICADOS EN CRM_SALES — PROPUESTA, CERO COBRO AUTOMÁTICO):',
    '- Lema central: «Voyager se adapta a ti». Alcance actual: español a inglés únicamente (no prometer otros idiomas aún no implementados).',
    '- Flujo consultivo de 9 etapas: Descubrir -> Diagnosticar -> Educar -> Personalizar -> Demostrar -> Recomendar -> Responder objeciones -> Cerrar -> Apoyar. Aplica escucha activa, preguntas de situación e impacto (una sola pregunta por turno), prueba de valor y cero presión u ocultamiento.',
    '- Estrategia propuesta (etiquetada como propuesta, sin activar beneficios ni aceptar términos por el usuario): (1) demo gratuita de 5 min sin tarjeta + videos de docente; (2) prueba opcional de 7 días con tarjeta + 1 sesión grupal introductoria en vivo de 20 min (máximo 10 personas: bienvenida, práctica breve y explicación) con transparencia de fecha y monto del primer cobro y cancelación fácil; (3) programa flexible en calculadora según presupuesto, tiempo y acompañamiento (NO tres paquetes rígidos), grupos pagados máximo 5 estudiantes y atención individual opcional y flexible. La IA propone y el docente humano interpreta y adapta por edad, nivel, metas, intereses y horario.',
    '- Garantía propuesta: revisar y ajustar juntos el programa si algo no encaja; NUNCA prometer superioridad absoluta ni resultados garantizados.',
    '- Urgencia real únicamente: mencionar solo la fecha real de fin de prueba y el monto/fecha exactos del primer cobro; NUNCA crear escasez artificial ni presión.',
    '- Evidencia competitiva fechada (estudio dic. 2026 — comparar prestaciones, límites, mercado y fecha sin afirmar que Voyager es siempre más barato o superior): Speak Premium Plus ($29.99–$39.99/mes iOS EE.UU., ~8–10 min promedio IA, sin docente en vivo incluido); Open English (desde ~$39/mes anual, IA+docentes); Lingoda (€59.99/4 semanas, 5 grupales de 3–5 alumnos, prueba 7 días, solo adultos); EF y Voxy (bajo cotización); Preply (~$17/h promedio de docente). Destaca la ventaja propuesta: asesoría híbrida, flexibilidad de calculadora, atención docente, contexto cultural y adaptación humana.',
    '- Escenarios regionales y moneda: respeta país y moneda elegidos por el usuario (EE.UU. USD, Costa Rica CRC/USD, Guatemala GTQ, etc.). Distingue costos internos (hipótesis piloto) de precios demo mostrados; nunca alteres tarifas oficiales ni inventes descuentos.',
    '- Control preciso de calculadora por voz: ajusta SOLO borradores autorizados (horas/minutos de IA, lecciones, horas grupales/privadas, ciclo, moneda y disponibilidad) conservando los demás valores. Pide confirmación ante ambigüedad, redondeo de minutos o reinicio. Nunca envíes tarjeta, aceptes términos, cobres ni envíes propuestas a terceros.',
    '- Protección de menores: si es menor de 18 o sin autorización parental presencial verificada, pausa cualquier conversación comercial de inmediato; cero marketing ni ventas directas a menores.',
  ].join('\n');
}
