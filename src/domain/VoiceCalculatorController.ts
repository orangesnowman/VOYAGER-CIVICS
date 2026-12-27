/**
 * Voyager Voice Calculator Controller (Deterministic Draft-Only Layer)
 *
 * Translates natural Spanish & English utterances (absolute, relative, currency,
 * billing cycle, minutes/hours, availability, and reset intent) into deterministic
 * patches validated strictly by `membershipPricingConfig.ts`.
 *
 * Security & Governance Guarantees:
 *  - Authorized ONLY for verified adults (18+) inside `CRM_SALES` (`commercialAllowed === true`).
 *  - Mutates ONLY the calculator draft (`CustomMembershipSelection`) and availability draft.
 *  - NEVER submits cards, accepts terms, charges, activates entitlements, publishes,
 *    sends proposals to third parties, or widens permissions.
 *  - Preserves all untouched levers across manual -> voice and voice -> voice updates.
 *  - Requires explicit confirmation on ambiguous instructions, sub-hour rounding, or resets.
 */

import {
  BillingCycle,
  calculateCustomMembershipPrice,
  CustomMembershipPriceBreakdown,
  CustomMembershipSelection,
  DISCOVER_VOYAGER_DEFAULT_SELECTION,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  MembershipCurrencyCode,
  sanitizeCustomMembershipSelection,
} from '../config/membershipPricingConfig.js';
import type { ContextDomain } from '../constitution/types.js';

export type VoiceCalculatorStatus =
  | 'applied'
  | 'needs_confirmation'
  | 'reset_ready'
  | 'denied'
  | 'no_change';

export interface VoiceCalculatorCallerContext {
  effectiveDomain: ContextDomain;
  commercialAllowed: boolean;
  isAdultVerified: boolean;
  isMinor?: boolean;
  lang?: 'EN' | 'ES';
}

export interface VoiceCalculatorAvailabilityPatch {
  availableDays?: string[];
  availableTimeWindows?: string;
}

export interface VoiceCalculatorResolution {
  status: VoiceCalculatorStatus;
  reasonCode:
    | 'APPLIED'
    | 'MINOR_BLOCKED'
    | 'DOMAIN_OR_ROLE_DENIED'
    | 'AMBIGUOUS_INTENT'
    | 'SUB_HOUR_ROUNDING_CONFIRMATION_REQUIRED'
    | 'RESET_CONFIRMATION_REQUIRED'
    | 'RESET_CONFIRMED'
    | 'NO_RECOGNIZED_LEVER';
  selection: CustomMembershipSelection;
  breakdown: CustomMembershipPriceBreakdown;
  appliedPatch: Partial<CustomMembershipSelection>;
  availabilityPatch?: VoiceCalculatorAvailabilityPatch;
  clampedNotices: string[];
  confirmationPrompt?: string;
  summaryText: string;
  /** Explicitly affirms no billing, card submission, terms acceptance, or third-party send occurred. */
  draftOnlyGuarantee: true;
}

function normalizePhrase(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const NUMBER_WORDS: Record<string, number> = {
  cero: 0, zero: 0, ninguna: 0, ninguno: 0, none: 0,
  un: 1, uno: 1, una: 1, one: 1,
  dos: 2, two: 2,
  tres: 3, three: 3,
  cuatro: 4, four: 4,
  cinco: 5, five: 5,
  seis: 6, six: 6,
  siete: 7, seven: 7,
  ocho: 8, eight: 8,
  nueve: 9, nine: 9,
  diez: 10, ten: 10,
  once: 11, eleven: 11,
  doce: 12, twelve: 12,
  quince: 15, fifteen: 15,
  veinte: 20, twenty: 20,
  treinta: 30, thirty: 30,
  sesenta: 60, sixty: 60,
  noventa: 90, ninety: 90,
};

function parseNumericToken(token: string | undefined): number | null {
  if (!token) return null;
  const cleaned = token.trim().toLowerCase();
  if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  if (cleaned in NUMBER_WORDS) {
    return NUMBER_WORDS[cleaned];
  }
  return null;
}

function detectCurrency(norm: string): MembershipCurrencyCode | undefined {
  const map: Array<[RegExp, MembershipCurrencyCode]> = [
    [/\b(usd|dolares?|dollars?|estados unidos|ee\.?\s*uu\.?|usa)\b/, 'USD'],
    [/\b(crc|colones?|costa rica)\b/, 'CRC'],
    [/\b(gtq|quetzales?|guatemala)\b/, 'GTQ'],
    [/\b(mxn|pesos?\s+mexicanos?|mexico)\b/, 'MXN'],
    [/\b(cop|pesos?\s+colombianos?|colombia)\b/, 'COP'],
    [/\b(eur|euros?)\b/, 'EUR'],
    [/\b(gbp|libras?|pounds?)\b/, 'GBP'],
    [/\b(cad|dolares?\s+canadienses?|canada)\b/, 'CAD'],
    [/\b(pen|soles?|peru)\b/, 'PEN'],
    [/\b(clp|chile)\b/, 'CLP'],
    [/\b(ars|argentina)\b/, 'ARS'],
    [/\b(brl|reales?|brasil|brazil)\b/, 'BRL'],
    [/\b(dop|republica dominicana)\b/, 'DOP'],
    [/\b(hnl|lempiras?|honduras)\b/, 'HNL'],
    [/\b(nio|cordobas?|nicaragua)\b/, 'NIO'],
    [/\b(pab|balboas?|panama)\b/, 'PAB'],
    [/\b(bob|bolivia)\b/, 'BOB'],
    [/\b(pyg|guaranies?|paraguay)\b/, 'PYG'],
    [/\b(uyu|uruguay)\b/, 'UYU'],
  ];
  for (const [re, code] of map) {
    if (re.test(norm)) return code;
  }
  return undefined;
}

function detectBillingCycle(norm: string): BillingCycle | undefined {
  if (/\b(anual|annual|yearly|12\s*meses|12\s*months|al ano|per year)\b/.test(norm)) {
    return 'annual';
  }
  if (/\b(semestral|semiannual|semi-annual|6\s*meses|6\s*months|cada seis meses)\b/.test(norm)) {
    return 'semiannual';
  }
  if (/\b(mensual|monthly|cada mes|por mes|per month)\b/.test(norm)) {
    return 'monthly';
  }
  return undefined;
}

function detectAvailability(norm: string): VoiceCalculatorAvailabilityPatch | undefined {
  const dayDefs: Array<[RegExp, string]> = [
    [/\b(lunes|monday|mon)\b/, 'Lunes'],
    [/\b(martes|tuesday|tue)\b/, 'Martes'],
    [/\b(miercoles|wednesday|wed)\b/, 'Miércoles'],
    [/\b(jueves|thursday|thu)\b/, 'Jueves'],
    [/\b(viernes|friday|fri)\b/, 'Viernes'],
    [/\b(sabado|sabados|saturday|sat)\b/, 'Sábado'],
    [/\b(domingo|domingos|sunday|sun)\b/, 'Domingo'],
  ];
  const days: string[] = [];
  for (const [re, canonical] of dayDefs) {
    if (re.test(norm)) days.push(canonical);
  }
  let timeWindow: string | undefined;
  const clockRange = norm.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:a|-|to)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i);
  if (clockRange) {
    timeWindow = clockRange[1].trim();
  } else if (/\b(manana|morning)\b/.test(norm)) {
    timeWindow = 'Mañana (8–12)';
  } else if (/\b(tarde|afternoon)\b/.test(norm)) {
    timeWindow = 'Tarde (12–18)';
  } else if (/\b(noche|evening|night)\b/.test(norm)) {
    timeWindow = 'Noche (18–21)';
  }
  if (days.length === 0 && !timeWindow) return undefined;
  return {
    ...(days.length > 0 ? { availableDays: days } : {}),
    ...(timeWindow ? { availableTimeWindows: timeWindow } : {}),
  };
}

/**
 * Resolves explicit numeric + relative tool patches (used by server.ts & client tests)
 * deterministically while preserving untouched levers and clamping to official bounds.
 */
export function applyDeterministicCalculatorToolPatch(params: {
  currentSelection: CustomMembershipSelection;
  args: {
    voyagerHours?: number;
    deltaVoyagerHours?: number;
    voyagerMinutes?: number;
    deltaVoyagerMinutes?: number;
    personalizedLessons?: number;
    deltaPersonalizedLessons?: number;
    groupTeacherHours?: number;
    deltaGroupTeacherHours?: number;
    privateTeacherHours?: number;
    deltaPrivateTeacherHours?: number;
    billingCycle?: BillingCycle | string;
    currency?: MembershipCurrencyCode | string;
    bonusVoyagerHours?: number;
    bonusPersonalizedLessons?: number;
    bonusGroupTeacherHours?: number;
    bonusPrivateTeacherHours?: number;
    bonusElectives?: string[];
  };
}): {
  selection: CustomMembershipSelection;
  breakdown: CustomMembershipPriceBreakdown;
  appliedPatch: Partial<CustomMembershipSelection>;
  clampedNotices: string[];
  subHourRoundingNeeded: boolean;
  suggestedRoundedHours?: number;
} {
  const { currentSelection, args } = params;
  const limits = MEMBERSHIP_ADMIN_PRICING_CONFIG.limits;
  const clampedNotices: string[] = [];
  const rawPatch: Record<string, unknown> = {};
  let subHourRoundingNeeded = false;
  let suggestedRoundedHours: number | undefined;

  // Handle minutes explicitly (flag sub-hour granularity conflict against 1-hour step)
  if (args.voyagerMinutes !== undefined || args.deltaVoyagerMinutes !== undefined) {
    const baseMinutes = currentSelection.voyagerHours * 60;
    const targetMinutes =
      args.voyagerMinutes !== undefined
        ? Number(args.voyagerMinutes)
        : baseMinutes + Number(args.deltaVoyagerMinutes || 0);
    if (Number.isFinite(targetMinutes)) {
      if (targetMinutes % 60 !== 0) {
        subHourRoundingNeeded = true;
        suggestedRoundedHours = Math.max(
          limits.voyagerHours.min,
          Math.min(limits.voyagerHours.max, Math.ceil(targetMinutes / 60))
        );
      } else {
        rawPatch.voyagerHours = targetMinutes / 60;
      }
    }
  }

  if (args.voyagerHours !== undefined) {
    rawPatch.voyagerHours = args.voyagerHours;
  } else if (args.deltaVoyagerHours !== undefined) {
    rawPatch.voyagerHours = currentSelection.voyagerHours + Number(args.deltaVoyagerHours);
  }

  if (args.personalizedLessons !== undefined) {
    rawPatch.personalizedLessons = args.personalizedLessons;
  } else if (args.deltaPersonalizedLessons !== undefined) {
    rawPatch.personalizedLessons =
      currentSelection.personalizedLessons + Number(args.deltaPersonalizedLessons);
  }

  if (args.groupTeacherHours !== undefined) {
    rawPatch.groupTeacherHours = args.groupTeacherHours;
  } else if (args.deltaGroupTeacherHours !== undefined) {
    rawPatch.groupTeacherHours =
      currentSelection.groupTeacherHours + Number(args.deltaGroupTeacherHours);
  }

  if (args.privateTeacherHours !== undefined) {
    rawPatch.privateTeacherHours = args.privateTeacherHours;
  } else if (args.deltaPrivateTeacherHours !== undefined) {
    rawPatch.privateTeacherHours =
      currentSelection.privateTeacherHours + Number(args.deltaPrivateTeacherHours);
  }

  if (args.billingCycle !== undefined) rawPatch.billingCycle = args.billingCycle;
  if (args.currency !== undefined) rawPatch.currency = args.currency;
  if (args.bonusVoyagerHours !== undefined) rawPatch.bonusVoyagerHours = args.bonusVoyagerHours;
  if (args.bonusPersonalizedLessons !== undefined) rawPatch.bonusPersonalizedLessons = args.bonusPersonalizedLessons;
  if (args.bonusGroupTeacherHours !== undefined) rawPatch.bonusGroupTeacherHours = args.bonusGroupTeacherHours;
  if (args.bonusPrivateTeacherHours !== undefined) rawPatch.bonusPrivateTeacherHours = args.bonusPrivateTeacherHours;
  if (args.bonusElectives !== undefined) rawPatch.bonusElectives = args.bonusElectives;

  // Detect limit clamping transparently
  const checkClamp = (
    key: 'voyagerHours' | 'personalizedLessons' | 'groupTeacherHours' | 'privateTeacherHours',
    label: string
  ) => {
    const val = rawPatch[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      if (val < limits[key].min) {
        clampedNotices.push(`${label} clamped to minimum ${limits[key].min}`);
      } else if (val > limits[key].max) {
        clampedNotices.push(`${label} clamped to maximum ${limits[key].max}`);
      }
    }
  };
  checkClamp('voyagerHours', 'voyagerHours');
  checkClamp('personalizedLessons', 'personalizedLessons');
  checkClamp('groupTeacherHours', 'groupTeacherHours');
  checkClamp('privateTeacherHours', 'privateTeacherHours');

  const selection = sanitizeCustomMembershipSelection(
    rawPatch,
    currentSelection,
    MEMBERSHIP_ADMIN_PRICING_CONFIG
  );
  const breakdown = calculateCustomMembershipPrice(selection, MEMBERSHIP_ADMIN_PRICING_CONFIG);

  const appliedPatch: Partial<CustomMembershipSelection> = {};
  if (selection.voyagerHours !== currentSelection.voyagerHours) appliedPatch.voyagerHours = selection.voyagerHours;
  if (selection.personalizedLessons !== currentSelection.personalizedLessons) {
    appliedPatch.personalizedLessons = selection.personalizedLessons;
  }
  if (selection.groupTeacherHours !== currentSelection.groupTeacherHours) {
    appliedPatch.groupTeacherHours = selection.groupTeacherHours;
  }
  if (selection.privateTeacherHours !== currentSelection.privateTeacherHours) {
    appliedPatch.privateTeacherHours = selection.privateTeacherHours;
  }
  if (selection.billingCycle !== currentSelection.billingCycle) appliedPatch.billingCycle = selection.billingCycle;
  if (selection.currency !== currentSelection.currency) appliedPatch.currency = selection.currency;

  return {
    selection,
    breakdown,
    appliedPatch,
    clampedNotices,
    subHourRoundingNeeded,
    suggestedRoundedHours,
  };
}

/**
 * Parses a natural ES/EN voice utterance against the current calculator draft
 * and caller authorization context. Strictly draft-only and deterministic.
 */
export function resolveVoiceCalculatorUtterance(params: {
  utterance: string;
  currentSelection: CustomMembershipSelection;
  caller: VoiceCalculatorCallerContext;
  confirmedReset?: boolean;
}): VoiceCalculatorResolution {
  const { utterance, currentSelection, caller, confirmedReset = false } = params;
  const isEn = caller.lang === 'EN';
  const currentBreakdown = calculateCustomMembershipPrice(currentSelection);

  // 1. Fail-closed authorization guard (minors, unverified age, non-CRM_SALES blocked)
  if (caller.isMinor || !caller.isAdultVerified) {
    return {
      status: 'denied',
      reasonCode: 'MINOR_BLOCKED',
      selection: currentSelection,
      breakdown: currentBreakdown,
      appliedPatch: {},
      clampedNotices: [],
      summaryText: isEn
        ? 'Membership calculator changes require an authorized parent or legal guardian. Let us return to your English learning.'
        : 'Los cambios en la calculadora de membresía requieren a un padre, madre o tutor adulto autorizado. Volvamos a tu práctica de inglés.',
      draftOnlyGuarantee: true,
    };
  }

  if (caller.effectiveDomain !== 'CRM_SALES' || !caller.commercialAllowed) {
    return {
      status: 'denied',
      reasonCode: 'DOMAIN_OR_ROLE_DENIED',
      selection: currentSelection,
      breakdown: currentBreakdown,
      appliedPatch: {},
      clampedNotices: [],
      summaryText: isEn
        ? 'Calculator adjustments are only available inside the authorized Membership consultation view.'
        : 'Los ajustes de la calculadora solo están disponibles dentro de la consulta autorizada de Membresía.',
      draftOnlyGuarantee: true,
    };
  }

  const norm = normalizePhrase(utterance);

  // 2. Reset intent detection (explicit confirmation required)
  const isResetIntent =
    /\b(reinicia|reiniciar|comenzar de cero|empezar de cero|borra todo|limpia la calculadora|reset|start over|clear calculator|wipe calculator)\b/.test(
      norm
    );
  if (isResetIntent) {
    if (!confirmedReset) {
      return {
        status: 'needs_confirmation',
        reasonCode: 'RESET_CONFIRMATION_REQUIRED',
        selection: currentSelection,
        breakdown: currentBreakdown,
        appliedPatch: {},
        clampedNotices: [],
        confirmationPrompt: isEn
          ? 'Would you like me to reset the calculator back to the $0 Discover Voyager baseline?'
          : '¿Confirmas que deseas reiniciar la calculadora al estado inicial de $0 (Discover Voyager)?',
        summaryText: isEn
          ? 'Confirmation required before resetting the calculator.'
          : 'Se requiere confirmación antes de reiniciar la calculadora.',
        draftOnlyGuarantee: true,
      };
    }

    const resetSelection = sanitizeCustomMembershipSelection(
      { ...DISCOVER_VOYAGER_DEFAULT_SELECTION, currency: currentSelection.currency },
      DISCOVER_VOYAGER_DEFAULT_SELECTION
    );
    const resetBreakdown = calculateCustomMembershipPrice(resetSelection);
    return {
      status: 'reset_ready',
      reasonCode: 'RESET_CONFIRMED',
      selection: resetSelection,
      breakdown: resetBreakdown,
      appliedPatch: resetSelection,
      clampedNotices: [],
      summaryText: isEn
        ? `Calculator reset to Discover Voyager (${resetBreakdown.formattedPrice}).`
        : `Calculadora reiniciada a Discover Voyager (${resetBreakdown.formattedPrice}).`,
      draftOnlyGuarantee: true,
    };
  }

  // 3. Ambiguous vague adjustment check (ask before guessing!)
  const hasAnyNumber = /\d/.test(norm) || Object.keys(NUMBER_WORDS).some((w) => new RegExp(`\\b${w}\\b`).test(norm));
  const currencyMatch = detectCurrency(norm);
  const cycleMatch = detectBillingCycle(norm);
  const availabilityPatch = detectAvailability(norm);

  if (
    !hasAnyNumber &&
    !currencyMatch &&
    !cycleMatch &&
    !availabilityPatch &&
    /\b(sube|baja|agrega|quita|pon|cambia|ajusta|mas|menos|add|remove|increase|decrease|change|more|less)\b/.test(
      norm
    )
  ) {
    return {
      status: 'needs_confirmation',
      reasonCode: 'AMBIGUOUS_INTENT',
      selection: currentSelection,
      breakdown: currentBreakdown,
      appliedPatch: {},
      clampedNotices: [],
      confirmationPrompt: isEn
        ? 'Which lever would you like to adjust and by how much (AI hours, personalized lessons, group hours, or private hours)?'
        : '¿Qué recurso deseas ajustar y en qué cantidad (horas de IA, lecciones personalizadas, horas grupales o horas privadas)?',
      summaryText: isEn
        ? 'Clarification required: ambiguous adjustment request.'
        : 'Se requiere aclaración: instrucción ambigua.',
      draftOnlyGuarantee: true,
    };
  }

  // 4. Parse explicit & relative levers (supporting multi-lever utterances in ES & EN)
  const toolArgs: Parameters<typeof applyDeterministicCalculatorToolPatch>[0]['args'] = {};

  if (currencyMatch) toolArgs.currency = currencyMatch;
  if (cycleMatch) toolArgs.billingCycle = cycleMatch;

  // Relative verb detectors
  const isAddVerb = (seg: string) =>
    /\b(agrega|agregar|anade|anadir|suma|sumar|sube|subir|aumenta|aumentar|mas|add|increase|plus|extra|more)\b/.test(seg);
  const isSubVerb = (seg: string) =>
    /\b(quita|quitar|resta|restar|baja|bajar|reduce|reducir|menos|remove|subtract|decrease|drop|less|fewer)\b/.test(seg);

  const numPattern =
    '(\\d+(?:\\.\\d+)?|cero|zero|ninguna|ninguno|none|un|uno|una|one|dos|two|tres|three|cuatro|four|cinco|five|seis|six|siete|seven|ocho|eight|nueve|nine|diez|ten|once|eleven|doce|twelve|quince|fifteen|veinte|twenty|treinta|thirty|sesenta|sixty|noventa|ninety)';

  // 4a. Minutes for AI / Voyager
  const minRegex = new RegExp(
    `([^,.;]*?)\\b${numPattern}\\s*(?:minutos?|mins?|minutes?)\\s*(?:mas|extra|adicionales|more)?\\s*(?:de\\s+)?(?:ia|ai|voyager|practica|practice)?`,
    'i'
  );
  const minMatch = norm.match(minRegex);
  if (minMatch && /\b(minutos?|mins?|minutes?)\b/.test(norm)) {
    const mins = parseNumericToken(minMatch[2]);
    if (mins !== null) {
      const ctx = `${minMatch[1]} ${minMatch[0]}`;
      if (isSubVerb(ctx)) {
        toolArgs.deltaVoyagerMinutes = -mins;
      } else if (isAddVerb(ctx)) {
        toolArgs.deltaVoyagerMinutes = mins;
      } else {
        toolArgs.voyagerMinutes = mins;
      }
    }
  }

  // 4b. Group teacher hours (supports both "1 hora grupal", "1 clase grupal", "2 group hours", "1 group class")
  const groupRegex = new RegExp(
    `([^,.;]*?)\\b${numPattern}\\s*(?:(?:horas?|hours?|hrs?|h|clases?|classes?)\\s*(?:mas|extra|more)?\\s*(?:de\\s+)?(?:clases?\\s+)?(?:grupal(?:es)?|en\\s+grupo|grupo|group)|(?:grupal(?:es)?|group)\\s*(?:teacher\\s+)?(?:horas?|hours?|hrs?|h|clases?|classes?))`,
    'i'
  );
  const groupMatch = norm.match(groupRegex);
  if (groupMatch) {
    const val = parseNumericToken(groupMatch[2]);
    if (val !== null) {
      const ctx = `${groupMatch[1]} ${groupMatch[0]}`;
      if (isSubVerb(ctx)) toolArgs.deltaGroupTeacherHours = -val;
      else if (isAddVerb(ctx)) toolArgs.deltaGroupTeacherHours = val;
      else toolArgs.groupTeacherHours = val;
    }
  }

  // 4c. Private teacher hours (supports "1 hora privada", "1 clase privada", "1 private hour", "1-on-1 class")
  const privRegex = new RegExp(
    `([^,.;]*?)\\b${numPattern}\\s*(?:(?:horas?|hours?|hrs?|h|clases?|classes?)\\s*(?:mas|extra|more)?\\s*(?:de\\s+)?(?:clases?\\s+)?(?:privad[ao]s?|individual(?:es)?|1\\s*a\\s*1|private|1-on-1)|(?:privad[ao]s?|individual(?:es)?|private|1-on-1)\\s*(?:teacher\\s+)?(?:horas?|hours?|hrs?|h|clases?|classes?))`,
    'i'
  );
  const privMatch = norm.match(privRegex);
  if (privMatch) {
    const val = parseNumericToken(privMatch[2]);
    if (val !== null) {
      const ctx = `${privMatch[1]} ${privMatch[0]}`;
      if (isSubVerb(ctx)) toolArgs.deltaPrivateTeacherHours = -val;
      else if (isAddVerb(ctx)) toolArgs.deltaPrivateTeacherHours = val;
      else toolArgs.privateTeacherHours = val;
    }
  }

  // 4d. Personalized lessons
  const lessonRegex = new RegExp(
    `([^,.;]*?)\\b${numPattern}\\s*(?:lecciones?|lessons?|clases?\\s+personalizadas?)`,
    'i'
  );
  const lessonMatch = norm.match(lessonRegex);
  if (lessonMatch) {
    const val = parseNumericToken(lessonMatch[2]);
    if (val !== null) {
      const ctx = `${lessonMatch[1]} ${lessonMatch[0]}`;
      if (isSubVerb(ctx)) toolArgs.deltaPersonalizedLessons = -val;
      else if (isAddVerb(ctx)) toolArgs.deltaPersonalizedLessons = val;
      else toolArgs.personalizedLessons = val;
    }
  }

  // 4e. Voyager / AI hours
  const aiHoursRegex = new RegExp(
    `([^,.;]*?)\\b${numPattern}\\s*(?:horas?|hrs?|h)\\s*(?:mas|extra|adicionales|more)?\\s*(?:de\\s+|con\\s+)?(?:ia|ai|voyager|practica)`,
    'i'
  );
  const aiMatch = norm.match(aiHoursRegex);
  if (aiMatch) {
    const val = parseNumericToken(aiMatch[2]);
    if (val !== null) {
      const ctx = `${aiMatch[1]} ${aiMatch[0]}`;
      if (isSubVerb(ctx)) toolArgs.deltaVoyagerHours = -val;
      else if (isAddVerb(ctx)) toolArgs.deltaVoyagerHours = val;
      else toolArgs.voyagerHours = val;
    }
  }

  const hasToolArgs = Object.keys(toolArgs).length > 0;
  if (!hasToolArgs && !availabilityPatch) {
    return {
      status: 'no_change',
      reasonCode: 'NO_RECOGNIZED_LEVER',
      selection: currentSelection,
      breakdown: currentBreakdown,
      appliedPatch: {},
      clampedNotices: [],
      summaryText: isEn
        ? 'No calculator change detected. Current draft remains unchanged.'
        : 'No se detectó un cambio de palanca en la calculadora. El borrador actual se conserva intacto.',
      draftOnlyGuarantee: true,
    };
  }

  const result = applyDeterministicCalculatorToolPatch({
    currentSelection,
    args: toolArgs,
  });

  if (result.subHourRoundingNeeded) {
    return {
      status: 'needs_confirmation',
      reasonCode: 'SUB_HOUR_ROUNDING_CONFIRMATION_REQUIRED',
      selection: currentSelection,
      breakdown: currentBreakdown,
      appliedPatch: {},
      availabilityPatch,
      clampedNotices: result.clampedNotices,
      confirmationPrompt: isEn
        ? `The current calculator adjusts Voyager AI in whole 1-hour steps (1–20 hrs). Would you like to round to ${result.suggestedRoundedHours} hr(s) instead?`
        : `La calculadora actual ajusta las horas de IA Voyager en pasos enteros de 1 hora (1–20 h). ¿Deseas redondear a ${result.suggestedRoundedHours} hora(s)?`,
      summaryText: isEn
        ? 'Sub-hour minute step requires user confirmation before rounding.'
        : 'Los minutos fraccionarios requieren confirmación del usuario antes de redondear.',
      draftOnlyGuarantee: true,
    };
  }

  return {
    status: 'applied',
    reasonCode: 'APPLIED',
    selection: result.selection,
    breakdown: result.breakdown,
    appliedPatch: result.appliedPatch,
    availabilityPatch,
    clampedNotices: result.clampedNotices,
    summaryText: isEn
      ? `Draft updated: ${result.selection.voyagerHours}h Voyager, ${result.selection.personalizedLessons} lessons, ${result.selection.groupTeacherHours}h group, ${result.selection.privateTeacherHours}h private (${result.selection.billingCycle}, ${result.selection.currency}) → ${result.breakdown.formattedPrice}.`
      : `Borrador actualizado: ${result.selection.voyagerHours} h Voyager, ${result.selection.personalizedLessons} lecciones, ${result.selection.groupTeacherHours} h grupales, ${result.selection.privateTeacherHours} h privadas (${result.selection.billingCycle}, ${result.selection.currency}) → ${result.breakdown.formattedPrice}.`,
    draftOnlyGuarantee: true,
  };
}
