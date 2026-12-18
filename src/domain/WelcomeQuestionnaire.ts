/**
 * Conversational Welcome Questionnaire Domain — Integrated into CHARLA
 *
 * Pure, deterministic state machine and profile mapping for Voyager's
 * in-chat onboarding experience:
 *  - Typed name capture (never silently overwritten by voice recognition)
 *  - Early age capture for active tone/vocabulary/topic/example/style adaptation
 *  - Exactly three active user tracks: Student (ESTUDIO), Teacher (DOCENTES), Professional (PROFESSIONAL)
 *  - Preserves all existing questions, branching, options, and backward-compatible saved data (including legacy VIAJANTE & DOCENTES IDs)
 *  - Explicit user approval before registering answers into the user's Datos profile
 */

import type { UserProfileData } from '../services/userProfileService';
import {
  StudentScheduleWindow,
  buildMultiBlockScheduleWindows,
  calculateWeeklyScheduleMinutes,
  normalizeTimeHHMM,
} from './WeeklyTimeManagement';

export type WelcomeTrackId = 'ESTUDIO' | 'PROFESSIONAL' | 'VIAJANTE' | 'DOCENTES';

export type WelcomeQuestionnaireStep =
  | 'name'
  | 'age'
  | 'parental_authorization'
  | 'country_of_residence'
  | 'track'
  | 'student_school_level'
  | 'student_goal'
  | 'traveler_goal'
  | 'prof_goal'
  | 'prof_interest'
  | 'teacher_org'
  | 'teacher_modality'
  | 'personal_interests'
  | 'student_weekly_time'
  | 'student_schedule'
  | 'english_level'
  | 'teacher_referral'
  | 'review_approval'
  | 'completed';

export type ParentalAuthorizationPhase =
  | 'NOT_REQUIRED'
  | 'AWAITING_ADULT_PRESENCE'
  | 'PAUSED_AWAITING_ADULT'
  | 'ADULT_FORM'
  | 'PENDING_VERIFICATION'
  | 'VERIFIED';

export interface ParentalAuthorizationData {
  phase: ParentalAuthorizationPhase;
  guardianFullName: string;
  guardianFirstName?: string;
  guardianLastName?: string;
  guardianRelationship: string;
  guardianPhone: string;
  guardianEmail: string;
  completedPersonallyByAdult: boolean;
  reviewedPrivacyPolicy: boolean;
  reviewedTermsOfService: boolean;
  reviewedFreePlanBenefits: boolean;
  explicitConsentGiven: boolean;
  creditCardRequired: false;
  physicalPresenceAloneInsufficient: true;
  /** Physical presence & contact details alone NEVER constitute verified parental consent. */
  consentVerified: false;
  verificationMechanismStatus: 'PENDING_LEGAL_REVIEW';
  pausedAt?: string | null;
  submittedAt?: string | null;
}

export interface ParentalAuthorizationSubmissionInput {
  guardianFullName?: string;
  guardianFirstName?: string;
  guardianLastName?: string;
  guardianRelationship: string;
  guardianPhone: string;
  guardianEmail: string;
  completedPersonallyByAdult: boolean;
  reviewedPrivacyPolicy: boolean;
  reviewedTermsOfService: boolean;
  reviewedFreePlanBenefits: boolean;
  explicitConsentGiven: boolean;
}

export type ParentalMissingFieldKey =
  | 'guardianFirstName'
  | 'guardianLastName'
  | 'guardianRelationship'
  | 'guardianPhone'
  | 'guardianEmail'
  | 'acceptance';

export const GUARDIAN_RELATIONSHIP_OPTIONS: readonly QuestionnaireOption[] = [
  { id: 'Madre', labelES: 'Madre', labelEN: 'Mother' },
  { id: 'Padre', labelES: 'Padre', labelEN: 'Father' },
  { id: 'Tutor legal', labelES: 'Tutor legal', labelEN: 'Legal Guardian' },
];

export function createEmptyParentalAuthorization(
  phase: ParentalAuthorizationPhase = 'NOT_REQUIRED'
): ParentalAuthorizationData {
  return {
    phase,
    guardianFullName: '',
    guardianFirstName: '',
    guardianLastName: '',
    guardianRelationship: '',
    guardianPhone: '',
    guardianEmail: '',
    completedPersonallyByAdult: false,
    reviewedPrivacyPolicy: false,
    reviewedTermsOfService: false,
    reviewedFreePlanBenefits: false,
    explicitConsentGiven: false,
    creditCardRequired: false,
    physicalPresenceAloneInsufficient: true,
    consentVerified: false,
    verificationMechanismStatus: 'PENDING_LEGAL_REVIEW',
    pausedAt: null,
    submittedAt: null,
  };
}

export function validateParentalAuthorizationSubmission(
  input: ParentalAuthorizationSubmissionInput,
  lang: 'ES' | 'EN' = 'ES'
): {
  valid: boolean;
  error?: string;
  missingRequirements?: string[];
  missingFields?: ParentalMissingFieldKey[];
  normalized?: {
    guardianFirstName: string;
    guardianLastName: string;
    guardianFullName: string;
    guardianRelationship: string;
    guardianPhone: string;
    guardianEmail: string;
  };
} {
  const hasExplicitParts =
    input.guardianFirstName !== undefined || input.guardianLastName !== undefined;
  let firstName = String(input.guardianFirstName || '').trim().replace(/\s+/g, ' ');
  let lastName = String(input.guardianLastName || '').trim().replace(/\s+/g, ' ');

  if (!hasExplicitParts) {
    const rawFull = String(input.guardianFullName || '').trim().replace(/\s+/g, ' ');
    const parts = rawFull ? rawFull.split(' ') : [];
    firstName = parts[0] || '';
    lastName = parts.slice(1).join(' ').trim();
  }

  const fullName = [firstName, lastName].filter(Boolean).join(' ').trim();
  const relationship = String(input.guardianRelationship || '').trim();
  const phone = String(input.guardianPhone || '').trim();
  const email = String(input.guardianEmail || '').trim().toLowerCase();

  const missingRequirements: string[] = [];
  const missingFields: ParentalMissingFieldKey[] = [];

  if (firstName.length < 2) {
    missingFields.push('guardianFirstName');
    missingRequirements.push(lang === 'ES' ? 'Nombre' : 'First name');
  }
  if (lastName.length < 2) {
    missingFields.push('guardianLastName');
    missingRequirements.push(lang === 'ES' ? 'Apellido' : 'Last name');
  }
  if (!relationship) {
    missingFields.push('guardianRelationship');
    missingRequirements.push(
      lang === 'ES' ? 'Relación con el estudiante' : 'Relationship to student'
    );
  }
  const phoneDigits = phone.replace(/\D/g, '');
  if (phoneDigits.length < 7 || phoneDigits.length > 15) {
    missingFields.push('guardianPhone');
    missingRequirements.push(
      lang === 'ES' ? 'Número de teléfono válido' : 'Valid phone number'
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    missingFields.push('guardianEmail');
    missingRequirements.push(
      lang === 'ES' ? 'Correo electrónico válido' : 'Valid email address'
    );
  }
  const allAccepted = Boolean(
    input.completedPersonallyByAdult &&
      input.reviewedPrivacyPolicy &&
      input.reviewedTermsOfService &&
      input.reviewedFreePlanBenefits &&
      input.explicitConsentGiven
  );
  if (!allAccepted) {
    missingFields.push('acceptance');
    missingRequirements.push(
      lang === 'ES'
        ? 'Confirmación y aceptación de términos y consentimiento parental'
        : 'Parental terms acceptance and explicit consent checkbox'
    );
  }

  if (missingRequirements.length > 0) {
    return {
      valid: false,
      missingRequirements,
      missingFields,
      error:
        lang === 'ES'
          ? `Faltan los siguientes requisitos: ${missingRequirements.join(', ')}.`
          : `Missing required information: ${missingRequirements.join(', ')}.`,
    };
  }

  return {
    valid: true,
    normalized: {
      guardianFirstName: firstName,
      guardianLastName: lastName,
      guardianFullName: fullName,
      guardianRelationship: relationship,
      guardianPhone: phone,
      guardianEmail: email,
    },
  };
}

export type TeacherReferralStatus =
  | 'NONE'
  | 'PENDING_VERIFICATION'
  | 'PENDING_AUTHORIZATION'
  | 'PENDING_PARENTAL_CONSENT'
  | 'ASSOCIATED';

export interface TeacherReferralAnswerValue {
  referredByTeacher: boolean;
  referringTeacherName: string;
  referringTeacherId?: string | null;
  referringTeacherRegistered?: boolean | null;
  referralAuthorizationGranted?: boolean;
  referralStatus?: TeacherReferralStatus;
}

export interface QuestionnaireOption {
  id: string;
  labelES: string;
  labelEN: string;
  descriptionES?: string;
  descriptionEN?: string;
}

export interface WelcomeQuestionnaireAnswers {
  firstName: string;
  lastName: string;
  nameConfirmedByTyping: boolean;
  age: number | null;
  ageApproved: boolean;
  parentalAuthorization: ParentalAuthorizationData;
  countryOfResidence: string | null;
  countryApproved: boolean;
  track: WelcomeTrackId | null;
  schoolLevel: string | null;
  academicGoal: string | null;
  travelerGoal: string | null;
  personalInterests: string[];
  studentWeeklyHours: number | null;
  studentSchedule: StudentScheduleWindow[] | null;
  profSubGoal: string | null;
  profInterest: string | null;
  teacherOrg: string | null;
  teacherModality: string | null;
  englishLevel: string | null;
  referredByTeacher: boolean | null;
  referringTeacherName: string;
  referringTeacherId: string | null;
  referringTeacherRegistered: boolean | null;
  referralAuthorizationGranted: boolean;
  referralStatus: TeacherReferralStatus;
  invitedByTeacherName?: string | null;
  invitedByTeacherId?: string | null;
}

export interface WelcomeQuestionnaireScheduleDayInput {
  dayOfWeek: number;
  enabled?: boolean;
  startTime?: string;
  endTime?: string;
}

export interface StudentOnboardingAnswerInput {
  age?: number;
  countryOfResidence?: string;
  track?: WelcomeTrackId;
  schoolLevel?: string;
  academicGoal?: string;
  travelerGoal?: string;
  personalInterests?: string[];
  weeklyHours?: number;
  scheduleDays?: WelcomeQuestionnaireScheduleDayInput[];
  profSubGoal?: string;
  profInterest?: string;
  teacherOrg?: string;
  teacherModality?: string;
  englishLevel?: string;
  referredByTeacher?: boolean;
  referringTeacherName?: string;
  referralAuthorizationGranted?: boolean;
  confirmDraft?: boolean;
  approveAll?: boolean;
}

export interface WelcomeQuestionnaireState {
  active: boolean;
  step: WelcomeQuestionnaireStep;
  answers: WelcomeQuestionnaireAnswers;
  /** Value explicitly provided by the student (via voice/text) populating the active field until confirmed via the existing confirmation button or verbal confirmation */
  studentProvidedDraft: {
    step: WelcomeQuestionnaireStep;
    value: string | number | string[] | StudentScheduleWindow[] | TeacherReferralAnswerValue;
  } | null;
  /** True when user explicitly declined saving at the review step (keeps profile untouched) */
  reviewRejected?: boolean;
  /** True when Super Admin is running a non-destructive Onboarding Demo inside CHARLA */
  isDemoMode?: boolean;
  /** Preview of Datos fields generated on approval in Demo Mode (never written to real profile) */
  demoSavedPreview?: Partial<UserProfileData> | null;
  savedAt?: string;
}

export const TRACK_OPTIONS: readonly QuestionnaireOption[] = [
  {
    id: 'ESTUDIO',
    labelES: 'Estudiante',
    labelEN: 'Student',
    descriptionES: 'Escuela, colegio o universidad',
    descriptionEN: 'School, high school, or university',
  },
  {
    id: 'PROFESSIONAL',
    labelES: 'Profesional',
    labelEN: 'Professional',
    descriptionES: 'Carrera, negocios y comunicación laboral',
    descriptionEN: 'Career, business, and workplace communication',
  },
  {
    id: 'VIAJANTE',
    labelES: 'Viajero',
    labelEN: 'Traveler',
    descriptionES: 'Viajes y comunicación cotidiana',
    descriptionEN: 'Travel and everyday communication',
  },
  {
    id: 'DOCENTES',
    labelES: 'Docente',
    labelEN: 'Teacher',
    descriptionES: 'Enseñanza independiente, academia o institución',
    descriptionEN: 'Independent teaching, academy, or institution',
  },
];

export const TRAVELER_GOAL_OPTIONS: readonly QuestionnaireOption[] = [
  { id: 'EXPLORAR', labelES: 'Explorar', labelEN: 'Explore' },
  { id: 'AMISTAD', labelES: 'Amistad', labelEN: 'Friendship' },
  { id: 'CULTURA', labelES: 'Cultura', labelEN: 'Culture' },
];

/**
 * Mandatory age-based onboarding rules (enforced deterministically in application logic):
 *  - <= 12 years old: Automatically assign Student (ESTUDIO) and skip track selection.
 *  - 13–17 years old: Only Student (ESTUDIO) and Traveler (VIAJANTE).
 *  - 18+ years old:   Student (ESTUDIO), Professional (PROFESSIONAL), Traveler (VIAJANTE), Teacher (DOCENTES).
 */
export function shouldAutoAssignStudentForAge(age: number | null | undefined): boolean {
  return typeof age === 'number' && Number.isFinite(age) && age > 0 && Math.floor(age) <= 12;
}

export function getAllowedTracksForAge(age: number | null | undefined): readonly WelcomeTrackId[] {
  if (typeof age !== 'number' || !Number.isFinite(age) || age <= 0) {
    return ['ESTUDIO', 'PROFESSIONAL', 'VIAJANTE', 'DOCENTES'];
  }
  const normalizedAge = Math.floor(age);
  if (normalizedAge <= 12) {
    return ['ESTUDIO'];
  }
  if (normalizedAge <= 17) {
    return ['ESTUDIO', 'VIAJANTE'];
  }
  return ['ESTUDIO', 'PROFESSIONAL', 'VIAJANTE', 'DOCENTES'];
}

export function isTrackAllowedForAge(
  track: string | null | undefined,
  age: number | null | undefined
): track is WelcomeTrackId {
  if (!track) return false;
  return (getAllowedTracksForAge(age) as readonly string[]).includes(track);
}

export const STUDENT_SCHOOL_LEVEL_OPTIONS: readonly QuestionnaireOption[] = [
  { id: 'ELEMENTARY_SCHOOL', labelES: 'Primaria', labelEN: 'Elementary' },
  { id: 'HIGH_SCHOOL', labelES: 'Secundaria', labelEN: 'High School' },
  { id: 'COLLEGE_UNIVERSITY', labelES: 'Universidad', labelEN: 'College / University' },
];

export const STUDENT_GOAL_OPTIONS: readonly QuestionnaireOption[] = [
  { id: 'ACADEMIC_SUCCESS', labelES: 'Mejores calificaciones', labelEN: 'Better Grades' },
  { id: 'STUDY_ABROAD', labelES: 'Estudiar en el Extranjero', labelEN: 'Study Abroad' },
  { id: 'IMPROVE_CONVERSATION', labelES: 'Mejorar Conversación', labelEN: 'Improve Conversation' },
  { id: 'GENERAL_KNOWLEDGE', labelES: 'Cultura general', labelEN: 'General Culture' },
];

export const STUDENT_WEEKLY_TIME_OPTIONS: readonly QuestionnaireOption[] = [
  {
    id: 'HOURS_2',
    labelES: '2 horas / semana',
    labelEN: '2 hours / week',
    descriptionES: 'Ritmo ligero (~20–30 min, 3–4 días)',
    descriptionEN: 'Light pace (~20–30 min, 3–4 days)',
  },
  {
    id: 'HOURS_4',
    labelES: '4 horas / semana',
    labelEN: '4 hours / week',
    descriptionES: 'Ritmo constante (~45 min, 5 días)',
    descriptionEN: 'Steady pace (~45 min, 5 days)',
  },
  {
    id: 'HOURS_6',
    labelES: '6 horas / semana',
    labelEN: '6 hours / week',
    descriptionES: 'Ritmo sólido (~1 hora, 6 días)',
    descriptionEN: 'Strong pace (~1 hour, 6 days)',
  },
  {
    id: 'HOURS_10',
    labelES: '10+ horas / semana',
    labelEN: '10+ hours / week',
    descriptionES: 'Ritmo intensivo (práctica diaria)',
    descriptionEN: 'Intensive pace (daily practice)',
  },
];

export function parseWeeklyHoursValue(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const rounded = Math.round(raw);
    return rounded >= 1 && rounded <= 40 ? rounded : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();
  if (trimmed === 'HOURS_2') return 2;
  if (trimmed === 'HOURS_4') return 4;
  if (trimmed === 'HOURS_6') return 6;
  if (trimmed === 'HOURS_10') return 10;

  // Support ranges such as "3-5", "3–5", "3 a 5 horas", "entre 4 y 6", "3 to 5", "between 3 and 5"
  const rangeMatch = trimmed.match(/\b(\d{1,2})\s*(?:-|–|—|A|TO|Y|AND)\s*(\d{1,2})\b/);
  if (rangeMatch) {
    const first = Number(rangeMatch[1]);
    const second = Number(rangeMatch[2]);
    if (Number.isFinite(first) && Number.isFinite(second)) {
      const avg = Math.round((first + second) / 2);
      if (avg >= 1 && avg <= 40) return avg;
    }
  }

  const match = trimmed.match(/\b(\d{1,2})\b/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num >= 1 && num <= 40 ? Math.round(num) : null;
}

export function formatWeeklyHoursLabel(hours: number | null | undefined, lang: 'ES' | 'EN'): string {
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0) return '';
  const rounded = Math.round(hours);
  if (lang === 'ES') {
    return rounded === 1 ? '1 hora por semana' : `${rounded} horas por semana`;
  }
  return rounded === 1 ? '1 hour per week' : `${rounded} hours per week`;
}

export function formatWeeklyMinutesSummary(totalMinutes: number, lang: 'ES' | 'EN'): string {
  const safeMins = Math.max(0, Math.round(totalMinutes));
  const hrs = Math.floor(safeMins / 60);
  const rem = safeMins % 60;
  if (hrs === 0) {
    return `${rem} min`;
  }
  if (rem === 0) {
    if (lang === 'ES') return hrs === 1 ? '1 hora' : `${hrs} horas`;
    return hrs === 1 ? '1 hour' : `${hrs} hours`;
  }
  return `${hrs} h ${rem} min`;
}

export function formatStudentScheduleSummary(
  windows: ReadonlyArray<StudentScheduleWindow> | null | undefined,
  lang: 'ES' | 'EN'
): string {
  if (!Array.isArray(windows)) return '';
  const enabled = windows.filter((w) => w && w.enabled);
  if (enabled.length === 0) return '';
  const dayNamesES: Record<number, string> = {
    1: 'Lun',
    2: 'Mar',
    3: 'Mié',
    4: 'Jue',
    5: 'Vie',
    6: 'Sáb',
    0: 'Dom',
  };
  const dayNamesEN: Record<number, string> = {
    1: 'Mon',
    2: 'Tue',
    3: 'Wed',
    4: 'Thu',
    5: 'Fri',
    6: 'Sat',
    0: 'Sun',
  };
  const namesMap = lang === 'ES' ? dayNamesES : dayNamesEN;
  const order = [1, 2, 3, 4, 5, 6, 0];

  // Collect all chronological blocks per day (supports multiple blocks on the same day)
  const blocksByDay = new Map<number, string[]>();
  for (const dow of order) {
    const dayBlocks = enabled
      .filter((w) => w.dayOfWeek === dow)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((w) => `${w.startTime}–${w.endTime}`);
    if (dayBlocks.length > 0) {
      blocksByDay.set(dow, dayBlocks);
    }
  }

  // Group days that share the exact same block signature for a clean, readable weekly summary
  const bySignature = new Map<string, string[]>();
  for (const [dow, blocks] of blocksByDay.entries()) {
    const signature = blocks.join(', ');
    const label = namesMap[dow] || String(dow);
    const list = bySignature.get(signature) || [];
    list.push(label);
    bySignature.set(signature, list);
  }
  return Array.from(bySignature.entries())
    .map(([signature, days]) => `${days.join(', ')} (${signature})`)
    .join(' · ');
}

export type OnboardingInterestAgeBand =
  | 'AGE_5_7'
  | 'AGE_8_10'
  | 'AGE_11_13'
  | 'AGE_14_17'
  | 'AGE_18_25'
  | 'AGE_26_59'
  | 'AGE_60_PLUS';

export function resolveOnboardingInterestAgeBand(
  age: number | null | undefined
): OnboardingInterestAgeBand {
  if (typeof age !== 'number' || !Number.isFinite(age) || age <= 0) {
    return 'AGE_26_59';
  }
  const normalized = Math.floor(age);
  if (normalized <= 7) return 'AGE_5_7';
  if (normalized <= 10) return 'AGE_8_10';
  if (normalized <= 13) return 'AGE_11_13';
  if (normalized <= 17) return 'AGE_14_17';
  if (normalized <= 25) return 'AGE_18_25';
  if (normalized <= 59) return 'AGE_26_59';
  return 'AGE_60_PLUS';
}

export const AGE_BASELINE_INTEREST_PRESETS: Record<
  OnboardingInterestAgeBand,
  readonly QuestionnaireOption[]
> = {
  AGE_5_7: [
    { id: 'ANIMALES_NATURALEZA', labelES: 'Animales y naturaleza', labelEN: 'Animals & Nature' },
    { id: 'DIBUJOS_ANIMADOS', labelES: 'Dibujos animados', labelEN: 'Cartoons' },
    { id: 'JUGUETES_JUEGOS', labelES: 'Juguetes y juegos', labelEN: 'Toys & Games' },
    { id: 'CUENTOS_AVENTURAS', labelES: 'Cuentos y aventuras', labelEN: 'Stories & Adventures' },
    { id: 'MUSICA_BAILE', labelES: 'Música y baile', labelEN: 'Music & Dance' },
    { id: 'DIBUJOS_MANUALIDADES', labelES: 'Dibujos y manualidades', labelEN: 'Drawing & Crafts' },
  ],
  AGE_8_10: [
    { id: 'DEPORTES_JUEGOS', labelES: 'Deportes y juegos', labelEN: 'Sports & Games' },
    { id: 'VIDEOJUEGOS', labelES: 'Videojuegos', labelEN: 'Video Games' },
    { id: 'DINOSAURIOS_ANIMALES', labelES: 'Dinosaurios y animales', labelEN: 'Dinosaurs & Animals' },
    { id: 'CIENCIA_EXPERIMENTOS', labelES: 'Ciencia y experimentos', labelEN: 'Science & Experiments' },
    { id: 'ARTE_MANUALIDADES', labelES: 'Arte y manualidades', labelEN: 'Art & Crafts' },
    { id: 'AVENTURAS_EXPLORACION', labelES: 'Aventuras y exploración', labelEN: 'Adventures & Exploration' },
  ],
  AGE_11_13: [
    { id: 'DEPORTES_COMPETENCIAS', labelES: 'Deportes', labelEN: 'Sports' },
    { id: 'VIDEOJUEGOS_TECNOLOGIA', labelES: 'Videojuegos', labelEN: 'Video Games' },
    { id: 'MUSICA_ENTRETENIMIENTO', labelES: 'Música', labelEN: 'Music' },
    { id: 'CIENCIA_DESCUBRIMIENTOS', labelES: 'Ciencia', labelEN: 'Science' },
    { id: 'ARTE_CREATIVIDAD', labelES: 'Arte', labelEN: 'Art' },
    { id: 'AMIGOS_AVENTURAS', labelES: 'Mundo de Aventuras', labelEN: 'World of Adventures' },
  ],
  AGE_14_17: [
    { id: 'DEPORTES_ACTIVIDAD_FISICA', labelES: 'Deportes y actividad física', labelEN: 'Sports & Fitness' },
    { id: 'MUSICA_ENTRETENIMIENTO_14_17', labelES: 'Música y entretenimiento', labelEN: 'Music & Entertainment' },
    { id: 'TECNOLOGIA_REDES', labelES: 'Tecnología y redes sociales', labelEN: 'Technology & Social Media' },
    { id: 'MODA_CREATIVIDAD', labelES: 'Moda y creatividad', labelEN: 'Fashion & Creativity' },
    { id: 'VIAJES_CULTURAS_14_17', labelES: 'Viajes y culturas', labelEN: 'Travel & Cultures' },
    { id: 'ESTUDIOS_FUTURO_PRO', labelES: 'Estudios y futuro profesional', labelEN: 'Studies & Career Future' },
  ],
  AGE_18_25: [
    { id: 'DEPORTES_ENTRETENIMIENTO', labelES: 'Deportes y entretenimiento', labelEN: 'Sports & Entertainment' },
    { id: 'TECNOLOGIA_INNOVACION_18_25', labelES: 'Tecnología e innovación', labelEN: 'Technology & Innovation' },
    { id: 'ESTUDIOS_DESARROLLO_PRO', labelES: 'Estudios y desarrollo profesional', labelEN: 'Studies & Career Growth' },
    { id: 'EMPRENDIMIENTO_NEGOCIOS', labelES: 'Emprendimiento y negocios', labelEN: 'Entrepreneurship & Business' },
    { id: 'VIAJES_CULTURAS_18_25', labelES: 'Viajes y culturas', labelEN: 'Travel & Cultures' },
    { id: 'MUSICA_VIDA_SOCIAL', labelES: 'Música y vida social', labelEN: 'Music & Social Life' },
  ],
  AGE_26_59: [
    { id: 'NEGOCIOS_DESARROLLO_PRO', labelES: 'Negocios y desarrollo profesional', labelEN: 'Business & Career Growth' },
    { id: 'TECNOLOGIA_INNOVACION_26_59', labelES: 'Tecnología e innovación', labelEN: 'Technology & Innovation' },
    { id: 'DEPORTES_BIENESTAR_26_59', labelES: 'Deportes y bienestar', labelEN: 'Sports & Wellness' },
    { id: 'VIAJES_GASTRONOMIA', labelES: 'Viajes y gastronomía', labelEN: 'Travel & Gastronomy' },
    { id: 'ARTE_CULTURA', labelES: 'Arte y cultura', labelEN: 'Art & Culture' },
    { id: 'FINANZAS_DESARROLLO_PERSONAL', labelES: 'Finanzas y desarrollo personal', labelEN: 'Finance & Personal Growth' },
  ],
  AGE_60_PLUS: [
    { id: 'VIAJES_CULTURAS_60', labelES: 'Viajes y culturas', labelEN: 'Travel & Cultures' },
    { id: 'HISTORIA_ARTE', labelES: 'Historia y arte', labelEN: 'History & Art' },
    { id: 'DEPORTES_BIENESTAR_60', labelES: 'Deportes y bienestar', labelEN: 'Sports & Wellness' },
    { id: 'TECNOLOGIA_INNOVACION_60', labelES: 'Tecnología e innovación', labelEN: 'Technology & Innovation' },
    { id: 'MUSICA_ENTRETENIMIENTO_60', labelES: 'Música y entretenimiento', labelEN: 'Music & Entertainment' },
    { id: 'NATURALEZA_PASATIEMPOS', labelES: 'Naturaleza y pasatiempos', labelEN: 'Nature & Hobbies' },
  ],
};

export interface InterestPersonalizationContext {
  age?: number | null;
  track?: WelcomeTrackId | null;
  schoolLevel?: string | null;
}

/**
 * Returns EXACTLY 6 age-appropriate, engaging interest suggestions using the user's
 * age baseline and refining subtly for onboarding profile (track) and educational level
 * when applicable — without stereotypes or extra onboarding questions.
 */
export function getAgeAdaptiveInterestPresets(
  ctx: InterestPersonalizationContext
): readonly QuestionnaireOption[] {
  const band = resolveOnboardingInterestAgeBand(ctx.age);
  const items: QuestionnaireOption[] = AGE_BASELINE_INTEREST_PRESETS[band].map((opt) => ({ ...opt }));
  const track = ctx.track || null;
  const schoolLevel = ctx.schoolLevel || null;

  if (band === 'AGE_11_13') {
    if (track === 'VIAJANTE') {
      items[5] = { id: 'VIAJES_CULTURAS_13', labelES: 'Viajes y culturas', labelEN: 'Travel & Cultures' };
    }
  } else if (band === 'AGE_14_17') {
    if (track === 'VIAJANTE') {
      items[5] = { id: 'GASTRONOMIA_COSTUMBRES', labelES: 'Gastronomía y costumbres', labelEN: 'Food & Local Culture' };
    } else if (track === 'ESTUDIO' && schoolLevel === 'COLLEGE_UNIVERSITY') {
      items[5] = {
        id: 'UNIVERSIDAD_FUTURO_PRO',
        labelES: 'Universidad y futuro profesional',
        labelEN: 'University & Career Future',
      };
    }
  } else if (band === 'AGE_18_25') {
    if (track === 'DOCENTES') {
      items[3] = { id: 'EDUCACION_ENSENANZA_18_25', labelES: 'Educación y enseñanza', labelEN: 'Education & Teaching' };
    } else if (track === 'VIAJANTE') {
      items[3] = { id: 'GASTRONOMIA_COSTUMBRES_18_25', labelES: 'Gastronomía y costumbres', labelEN: 'Food & Local Culture' };
    } else if (track === 'ESTUDIO' && schoolLevel === 'COLLEGE_UNIVERSITY') {
      items[2] = {
        id: 'UNIVERSIDAD_DESARROLLO_PRO',
        labelES: 'Universidad y desarrollo profesional',
        labelEN: 'University & Career Growth',
      };
    }
  } else if (band === 'AGE_26_59') {
    if (track === 'DOCENTES') {
      items[5] = { id: 'EDUCACION_ENSENANZA_26_59', labelES: 'Educación y enseñanza', labelEN: 'Education & Teaching' };
    } else if (track === 'ESTUDIO') {
      items[0] = {
        id: 'ESTUDIOS_DESARROLLO_26_59',
        labelES: 'Estudios y desarrollo profesional',
        labelEN: 'Studies & Career Growth',
      };
    } else if (track === 'VIAJANTE') {
      items[5] = { id: 'HISTORIA_CULTURAS_26_59', labelES: 'Historia y culturas locales', labelEN: 'History & Local Cultures' };
    }
  } else if (band === 'AGE_60_PLUS') {
    if (track === 'DOCENTES') {
      items[5] = { id: 'EDUCACION_MENTORIA_60', labelES: 'Educación y mentoría', labelEN: 'Education & Mentoring' };
    } else if (track === 'PROFESSIONAL') {
      items[5] = {
        id: 'NEGOCIOS_DESARROLLO_60',
        labelES: 'Negocios y desarrollo profesional',
        labelEN: 'Business & Career Growth',
      };
    } else if (track === 'ESTUDIO') {
      items[5] = {
        id: 'ESTUDIOS_APRENDIZAJE_60',
        labelES: 'Estudios y aprendizaje continuo',
        labelEN: 'Studies & Lifelong Learning',
      };
    }
  }

  return items.slice(0, 6);
}

/**
 * Returns an age-adapted inline placeholder for the custom interest field (no external label needed).
 */
export function getAgeAdaptiveInterestPlaceholder(
  age: number | null | undefined,
  lang: 'ES' | 'EN' = 'ES'
): string {
  const band = resolveOnboardingInterestAgeBand(age);
  if (lang === 'EN') {
    switch (band) {
      case 'AGE_5_7':
        return 'Add your own (e.g. Drawing, pets)';
      case 'AGE_8_10':
        return 'Add your own (e.g. Soccer, robotics)';
      case 'AGE_11_13':
        return 'Add your own (e.g. Soccer, music, skating)';
      case 'AGE_14_17':
        return 'Add your own (e.g. Photography, guitar, film)';
      case 'AGE_18_25':
        return 'Add your own (e.g. Design, podcasts, cinema)';
      case 'AGE_26_59':
        return 'Add your own (e.g. Cooking, photography, reading)';
      case 'AGE_60_PLUS':
        return 'Add your own (e.g. Gardening, reading, cinema)';
    }
  }
  switch (band) {
    case 'AGE_5_7':
      return 'Agrega uno propio (ej. Dibujar, mascotas)';
    case 'AGE_8_10':
      return 'Agrega uno propio (ej. Fútbol, robótica)';
    case 'AGE_11_13':
      return 'Agrega uno propio (ej. Fútbol, música, patinaje)';
    case 'AGE_14_17':
      return 'Agrega uno propio (ej. Fotografía, guitarra, cine)';
    case 'AGE_18_25':
      return 'Agrega uno propio (ej. Diseño, fotografía, podcasts)';
    case 'AGE_26_59':
      return 'Agrega uno propio (ej. Cocina, fotografía, lectura)';
    case 'AGE_60_PLUS':
      return 'Agrega uno propio (ej. Jardinería, lectura, cine)';
  }
}

export const PERSONAL_INTEREST_PRESETS_BY_TRACK: Record<
  WelcomeTrackId,
  readonly QuestionnaireOption[]
> = {
  ESTUDIO: AGE_BASELINE_INTEREST_PRESETS.AGE_14_17,
  PROFESSIONAL: AGE_BASELINE_INTEREST_PRESETS.AGE_26_59,
  VIAJANTE: AGE_BASELINE_INTEREST_PRESETS.AGE_60_PLUS,
  DOCENTES: getAgeAdaptiveInterestPresets({ age: 35, track: 'DOCENTES' }),
};

export function getPersonalInterestPresetsForTrack(
  track: WelcomeTrackId | null,
  age?: number | null,
  schoolLevel?: string | null
): readonly QuestionnaireOption[] {
  if (typeof age === 'number' && Number.isFinite(age) && age > 0) {
    return getAgeAdaptiveInterestPresets({ age, track, schoolLevel });
  }
  if (track && PERSONAL_INTEREST_PRESETS_BY_TRACK[track]) {
    return PERSONAL_INTEREST_PRESETS_BY_TRACK[track];
  }
  return AGE_BASELINE_INTEREST_PRESETS.AGE_26_59;
}

export function sanitizePersonalInterests(
  items: ReadonlyArray<string> | null | undefined,
  maxItems = 4
): string[] {
  if (!Array.isArray(items)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw.trim().replace(/\s+/g, ' ').split(' ').slice(0, 4).join(' ').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= maxItems) break;
  }
  return result;
}

export const PROF_GOAL_OPTIONS: readonly QuestionnaireOption[] = [
  { id: 'CONSEGUIR_EMPLEO', labelES: 'Conseguir Empleo', labelEN: 'Get a Job' },
  { id: 'COMUNICARME_TRABAJO', labelES: 'Mejorar Comunicación', labelEN: 'Improve Communication' },
  { id: 'CRECER_PROFESIONAL', labelES: 'Mejorar Salario', labelEN: 'Increase Salary' },
];

export const PROF_INTEREST_OPTIONS: readonly QuestionnaireOption[] = [
  { id: 'EMPRENDEDOR', labelES: 'Emprendedor', labelEN: 'Entrepreneur' },
  { id: 'GERENCIA', labelES: 'Gerencia', labelEN: 'Management' },
  { id: 'MERCADEO', labelES: 'Mercadeo', labelEN: 'Marketing' },
  { id: 'VENTAS', labelES: 'Ventas', labelEN: 'Sales' },
];

export const TEACHER_ORG_OPTIONS: readonly QuestionnaireOption[] = [
  { id: 'INDEPENDIENTE', labelES: 'Independiente', labelEN: 'Independent' },
  { id: 'ACADEMIA', labelES: 'Academia de Idiomas', labelEN: 'Language Academy' },
  { id: 'ESCUELA', labelES: 'Escuela, colegio, universidad', labelEN: 'School, college, university' },
  { id: 'EMPRESA', labelES: 'Empresa', labelEN: 'Company' },
];

export const TEACHER_MODALITY_OPTIONS: readonly QuestionnaireOption[] = [
  { id: 'PERSONALMENTE', labelES: 'Personalmente', labelEN: 'In Person' },
  { id: 'EN_LINEA', labelES: 'En línea', labelEN: 'Online' },
  { id: 'HIBRIDO', labelES: 'Sistema híbrido', labelEN: 'Hybrid System' },
];

export const COUNTRY_OF_RESIDENCE_OPTIONS: readonly QuestionnaireOption[] = [
  { id: 'Argentina', labelES: 'Argentina', labelEN: 'Argentina' },
  { id: 'Bolivia', labelES: 'Bolivia', labelEN: 'Bolivia' },
  { id: 'Brasil', labelES: 'Brasil', labelEN: 'Brazil' },
  { id: 'Canadá', labelES: 'Canadá', labelEN: 'Canada' },
  { id: 'Chile', labelES: 'Chile', labelEN: 'Chile' },
  { id: 'Colombia', labelES: 'Colombia', labelEN: 'Colombia' },
  { id: 'Costa Rica', labelES: 'Costa Rica', labelEN: 'Costa Rica' },
  { id: 'Cuba', labelES: 'Cuba', labelEN: 'Cuba' },
  { id: 'Ecuador', labelES: 'Ecuador', labelEN: 'Ecuador' },
  { id: 'El Salvador', labelES: 'El Salvador', labelEN: 'El Salvador' },
  { id: 'España', labelES: 'España', labelEN: 'Spain' },
  { id: 'Estados Unidos', labelES: 'Estados Unidos', labelEN: 'United States' },
  { id: 'Guatemala', labelES: 'Guatemala', labelEN: 'Guatemala' },
  { id: 'Honduras', labelES: 'Honduras', labelEN: 'Honduras' },
  { id: 'México', labelES: 'México', labelEN: 'Mexico' },
  { id: 'Nicaragua', labelES: 'Nicaragua', labelEN: 'Nicaragua' },
  { id: 'Panamá', labelES: 'Panamá', labelEN: 'Panama' },
  { id: 'Paraguay', labelES: 'Paraguay', labelEN: 'Paraguay' },
  { id: 'Perú', labelES: 'Perú', labelEN: 'Peru' },
  { id: 'Puerto Rico', labelES: 'Puerto Rico', labelEN: 'Puerto Rico' },
  { id: 'República Dominicana', labelES: 'República Dominicana', labelEN: 'Dominican Republic' },
  { id: 'Uruguay', labelES: 'Uruguay', labelEN: 'Uruguay' },
  { id: 'Venezuela', labelES: 'Venezuela', labelEN: 'Venezuela' },
  { id: 'Alemania', labelES: 'Alemania', labelEN: 'Germany' },
  { id: 'Australia', labelES: 'Australia', labelEN: 'Australia' },
  { id: 'Francia', labelES: 'Francia', labelEN: 'France' },
  { id: 'Italia', labelES: 'Italia', labelEN: 'Italy' },
  { id: 'Japón', labelES: 'Japón', labelEN: 'Japan' },
  { id: 'Portugal', labelES: 'Portugal', labelEN: 'Portugal' },
  { id: 'Reino Unido', labelES: 'Reino Unido', labelEN: 'United Kingdom' },
  { id: 'Otro país', labelES: 'Otro país', labelEN: 'Other country' },
];

const COUNTRY_RESIDENCE_ALIASES: Record<string, string> = {
  usa: 'Estados Unidos',
  'u.s.a.': 'Estados Unidos',
  'u.s.': 'Estados Unidos',
  us: 'Estados Unidos',
  eeuu: 'Estados Unidos',
  'ee.uu.': 'Estados Unidos',
  'estados unidos': 'Estados Unidos',
  'united states': 'Estados Unidos',
  'united states of america': 'Estados Unidos',
  mexico: 'México',
  colombia: 'Colombia',
  argentina: 'Argentina',
  peru: 'Perú',
  chile: 'Chile',
  ecuador: 'Ecuador',
  venezuela: 'Venezuela',
  bolivia: 'Bolivia',
  paraguay: 'Paraguay',
  uruguay: 'Uruguay',
  brasil: 'Brasil',
  brazil: 'Brasil',
  espana: 'España',
  spain: 'España',
  canada: 'Canadá',
  guatemala: 'Guatemala',
  honduras: 'Honduras',
  nicaragua: 'Nicaragua',
  'el salvador': 'El Salvador',
  'costa rica': 'Costa Rica',
  panama: 'Panamá',
  cuba: 'Cuba',
  'puerto rico': 'Puerto Rico',
  'republica dominicana': 'República Dominicana',
  'dominican republic': 'República Dominicana',
  alemania: 'Alemania',
  germany: 'Alemania',
  francia: 'Francia',
  france: 'Francia',
  italia: 'Italia',
  italy: 'Italia',
  portugal: 'Portugal',
  'reino unido': 'Reino Unido',
  'united kingdom': 'Reino Unido',
  uk: 'Reino Unido',
  inglaterra: 'Reino Unido',
  england: 'Reino Unido',
  australia: 'Australia',
  japon: 'Japón',
  japan: 'Japón',
};

/**
 * Matches a country of residence explicitly spoken or typed by the student.
 * NEVER assumes a default country and NEVER infers a timezone.
 */
export function matchCountryOfResidenceFromText(rawText: string): string | null {
  const normalized = (rawText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return null;

  if (COUNTRY_RESIDENCE_ALIASES[normalized]) {
    return COUNTRY_RESIDENCE_ALIASES[normalized];
  }

  for (const opt of COUNTRY_OF_RESIDENCE_OPTIONS) {
    if (opt.id === 'Otro país') continue;
    const normEs = opt.labelES
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const normEn = opt.labelEN
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const reEs = new RegExp(`\\b${normEs.replace(/\s+/g, '\\s+')}\\b`, 'i');
    const reEn = new RegExp(`\\b${normEn.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (reEs.test(normalized) || reEn.test(normalized)) {
      return opt.id;
    }
  }

  for (const [alias, canonical] of Object.entries(COUNTRY_RESIDENCE_ALIASES)) {
    if (alias.length < 3) continue;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(normalized)) {
      return canonical;
    }
  }

  return null;
}

export const ENGLISH_LEVEL_OPTIONS: readonly QuestionnaireOption[] = [
  {
    id: 'STARTING_OUT',
    labelES: 'Estoy comenzando',
    labelEN: 'Estoy comenzando',
  },
  {
    id: 'PHRASES_AND_WORDS',
    labelES: 'Frases y palabras',
    labelEN: 'Frases y palabras',
  },
  {
    id: 'EVERYDAY_CONVERSATIONS',
    labelES: 'Conversaciones cotidianas',
    labelEN: 'Conversaciones cotidianas',
  },
  {
    id: 'CAN_HOLD_CONVERSATIONS',
    labelES: 'Converso con facilidad',
    labelEN: 'Converso con facilidad',
  },
];

export function isUniversityAllowedForAge(age: number | null | undefined): boolean {
  return typeof age !== 'number' || !Number.isFinite(age) || age >= 16;
}

export function getOptionsForStep(
  step: WelcomeQuestionnaireStep,
  age?: number | null
): readonly QuestionnaireOption[] {
  switch (step) {
    case 'country_of_residence':
      return COUNTRY_OF_RESIDENCE_OPTIONS;
    case 'track': {
      if (shouldAutoAssignStudentForAge(age)) {
        return [];
      }
      const allowed = getAllowedTracksForAge(age);
      return TRACK_OPTIONS.filter((opt) => (allowed as readonly string[]).includes(opt.id));
    }
    case 'student_school_level':
      return isUniversityAllowedForAge(age)
        ? STUDENT_SCHOOL_LEVEL_OPTIONS
        : STUDENT_SCHOOL_LEVEL_OPTIONS.filter((opt) => opt.id !== 'COLLEGE_UNIVERSITY');
    case 'student_goal':
      return STUDENT_GOAL_OPTIONS;
    case 'traveler_goal':
      return TRAVELER_GOAL_OPTIONS;
    case 'student_weekly_time':
      return [];
    case 'prof_goal':
      return PROF_GOAL_OPTIONS;
    case 'prof_interest':
      return PROF_INTEREST_OPTIONS;
    case 'teacher_org':
      return TEACHER_ORG_OPTIONS;
    case 'teacher_modality':
      return TEACHER_MODALITY_OPTIONS;
    case 'english_level':
      return ENGLISH_LEVEL_OPTIONS;
    default:
      return [];
  }
}

export function getOptionLabel(
  step: WelcomeQuestionnaireStep,
  id: string | null | undefined,
  lang: 'ES' | 'EN'
): string {
  if (!id) return '';
  const options = getOptionsForStep(step);
  const found = options.find((opt) => opt.id === id);
  if (found) return lang === 'ES' ? found.labelES : found.labelEN;

  // Backward-compatible labels for previously saved legacy records
  const legacyMap: Record<string, { ES: string; EN: string }> = {
    VIAJANTE: { ES: 'Viajero', EN: 'Traveler' },
    PROFESOR_INGLES: { ES: 'Profesor de Inglés', EN: 'English Teacher' },
    TUTOR_PRIVADO: { ES: 'Tutor Privado', EN: 'Private Tutor' },
    COORDINADOR_ACADEMICO: { ES: 'Coordinador Académico', EN: 'Academic Coordinator' },
    BEGINNER: { ES: 'Estoy comenzando', EN: 'Estoy comenzando' },
    INTERMEDIATE: { ES: 'Conversaciones cotidianas', EN: 'Conversaciones cotidianas' },
    ADVANCED: { ES: 'Converso con facilidad', EN: 'Converso con facilidad' },
    NOT_SURE: { ES: 'Estoy comenzando', EN: 'Estoy comenzando' },
  };
  const legacy = legacyMap[id];
  if (legacy) return lang === 'ES' ? legacy.ES : legacy.EN;
  return id;
}

/**
 * Determines whether the in-chat Welcome Questionnaire should launch automatically
 * for an authenticated user.
 *
 * Preserves existing users completely:
 *  - If welcomeQuestionnaireCompleted === true -> never auto-launch
 *  - If an existing profile already has onboardingCompleted === true AND already has
 *    either a saved age OR saved category/goal -> treat as already onboarded
 *  - Brand-new accounts (onboardingCompleted === false) -> auto-launch in CHARLA
 */
export function shouldStartWelcomeQuestionnaire(
  profile: Partial<UserProfileData> | null | undefined
): boolean {
  if (!profile) return false;
  if (profile.parentalAuthorizationStatus === 'PAUSED_AWAITING_ADULT') return true;
  if (profile.welcomeQuestionnaireCompleted === true) return false;
  if (profile.onboardingCompleted === false) return true;

  const hasSavedAge =
    typeof profile.age === 'number' && Number.isFinite(profile.age) && profile.age > 0;
  const hasSavedTrackOrGoal = Boolean(
    (typeof profile.category === 'string' && profile.category.trim()) ||
      (typeof profile.goal === 'string' && profile.goal.trim())
  );

  // Existing accounts that already have profile data stay untouched;
  // only brand-new or completely blank profiles trigger the questionnaire.
  return !hasSavedAge && !hasSavedTrackOrGoal && profile.onboardingCompleted !== true;
}

export function createInitialQuestionnaireState(
  profile?: Partial<UserProfileData> | null,
  active = false
): WelcomeQuestionnaireState {
  const existingResponses = (profile?.onboardingResponses as Record<string, any> | undefined) || {};
  const firstName = typeof profile?.firstName === 'string' ? profile.firstName.trim() : '';
  const lastName = typeof profile?.lastName === 'string' ? profile.lastName.trim() : '';
  const validAge =
    typeof profile?.age === 'number' && Number.isFinite(profile.age) && profile.age >= 5 && profile.age <= 120
      ? Math.floor(profile.age)
      : null;

  const rawTrack = existingResponses.track;
  const candidateTrack: WelcomeTrackId | null =
    rawTrack === 'ESTUDIO' ||
    rawTrack === 'PROFESSIONAL' ||
    rawTrack === 'VIAJANTE' ||
    rawTrack === 'DOCENTES'
      ? rawTrack
      : null;
  const validTrack: WelcomeTrackId | null = shouldAutoAssignStudentForAge(validAge)
    ? 'ESTUDIO'
    : candidateTrack && isTrackAllowedForAge(candidateTrack, validAge)
      ? candidateTrack
      : null;

  const savedCountry =
    typeof existingResponses.countryOfResidence === 'string' && existingResponses.countryOfResidence.trim()
      ? existingResponses.countryOfResidence.trim()
      : typeof profile?.country === 'string' && profile.country.trim()
        ? profile.country.trim()
        : null;

  const existingReferral =
    existingResponses.teacherReferral && typeof existingResponses.teacherReferral === 'object'
      ? existingResponses.teacherReferral
      : null;

  const existingParental =
    existingResponses.parentalAuthorization && typeof existingResponses.parentalAuthorization === 'object'
      ? existingResponses.parentalAuthorization
      : null;
  const isPausedPendingParent =
    profile?.parentalAuthorizationStatus === 'PAUSED_AWAITING_ADULT' ||
    existingResponses.parentalAuthorizationPaused === true;
  const initialParentalAuth: ParentalAuthorizationData = existingParental
    ? {
        ...createEmptyParentalAuthorization(
          (existingParental.phase as ParentalAuthorizationPhase) ||
            (isMinorAge(validAge) ? 'AWAITING_ADULT_PRESENCE' : 'NOT_REQUIRED')
        ),
        guardianFullName: typeof existingParental.guardianFullName === 'string' ? existingParental.guardianFullName : '',
        guardianRelationship:
          typeof existingParental.guardianRelationship === 'string' ? existingParental.guardianRelationship : '',
        guardianPhone: typeof existingParental.guardianPhone === 'string' ? existingParental.guardianPhone : '',
        guardianEmail: typeof existingParental.guardianEmail === 'string' ? existingParental.guardianEmail : '',
        completedPersonallyByAdult: Boolean(existingParental.completedPersonallyByAdult),
        reviewedPrivacyPolicy: Boolean(existingParental.reviewedPrivacyPolicy),
        reviewedTermsOfService: Boolean(existingParental.reviewedTermsOfService),
        reviewedFreePlanBenefits: Boolean(existingParental.reviewedFreePlanBenefits),
        explicitConsentGiven: Boolean(existingParental.explicitConsentGiven),
        pausedAt: typeof existingParental.pausedAt === 'string' ? existingParental.pausedAt : null,
        submittedAt: typeof existingParental.submittedAt === 'string' ? existingParental.submittedAt : null,
      }
    : createEmptyParentalAuthorization(
        isPausedPendingParent
          ? 'PAUSED_AWAITING_ADULT'
          : isMinorAge(validAge)
            ? 'AWAITING_ADULT_PRESENCE'
            : 'NOT_REQUIRED'
      );

  const answers: WelcomeQuestionnaireAnswers = {
    firstName,
    lastName,
    nameConfirmedByTyping: isPausedPendingParent && firstName.length > 0,
    age: validAge,
    ageApproved: isPausedPendingParent && validAge !== null,
    parentalAuthorization: initialParentalAuth,
    countryOfResidence: savedCountry,
    countryApproved: false,
    track: validTrack,
    schoolLevel: typeof existingResponses.schoolLevel === 'string' ? existingResponses.schoolLevel : null,
    academicGoal: typeof existingResponses.academicGoal === 'string' ? existingResponses.academicGoal : null,
    travelerGoal: typeof existingResponses.travelerGoal === 'string' ? existingResponses.travelerGoal : null,
    personalInterests: sanitizePersonalInterests(
      Array.isArray(existingResponses.personalInterests)
        ? existingResponses.personalInterests
        : typeof profile?.interests === 'string' && profile.interests.trim()
          ? profile.interests.split(',')
          : []
    ),
    studentWeeklyHours:
      typeof existingResponses.studentWeeklyHours === 'number' && Number.isFinite(existingResponses.studentWeeklyHours)
        ? Math.round(existingResponses.studentWeeklyHours)
        : null,
    studentSchedule: Array.isArray(existingResponses.studentSchedule) ? existingResponses.studentSchedule : null,
    profSubGoal: typeof existingResponses.profSubGoal === 'string' ? existingResponses.profSubGoal : null,
    profInterest: typeof existingResponses.profInterest === 'string' ? existingResponses.profInterest : null,
    teacherOrg: typeof existingResponses.teacherOrg === 'string' ? existingResponses.teacherOrg : null,
    teacherModality:
      typeof existingResponses.teacherModality === 'string' ? existingResponses.teacherModality : null,
    englishLevel: typeof existingResponses.englishLevel === 'string' ? existingResponses.englishLevel : null,
    referredByTeacher:
      typeof existingReferral?.referredByTeacher === 'boolean' ? existingReferral.referredByTeacher : null,
    referringTeacherName:
      typeof existingReferral?.referringTeacherName === 'string' ? existingReferral.referringTeacherName : '',
    referringTeacherId:
      typeof existingReferral?.referringTeacherId === 'string' ? existingReferral.referringTeacherId : null,
    referringTeacherRegistered:
      typeof existingReferral?.referringTeacherRegistered === 'boolean'
        ? existingReferral.referringTeacherRegistered
        : null,
    referralAuthorizationGranted: Boolean(existingReferral?.referralAuthorizationGranted),
    referralStatus:
      typeof existingReferral?.status === 'string'
        ? (existingReferral.status as TeacherReferralStatus)
        : 'NONE',
    invitedByTeacherName: null,
    invitedByTeacherId: null,
  };

  return {
    active,
    step: isPausedPendingParent && isMinorAge(validAge) ? 'parental_authorization' : 'name',
    answers,
    studentProvidedDraft: null,
    isDemoMode: false,
    demoSavedPreview: null,
  };
}

/**
 * Creates a clean, non-destructive Demo Onboarding session in CHARLA so the
 * Super Administrator can experience and test every track, minor protection,
 * approval, and rejection without altering their real account profile.
 */
export function createDemoOnboardingState(inviteContext?: {
  invitedByTeacherName?: string | null;
  invitedByTeacherId?: string | null;
}): WelcomeQuestionnaireState {
  return {
    active: true,
    step: 'name',
    answers: {
      firstName: '',
      lastName: '',
      nameConfirmedByTyping: false,
      age: null,
      ageApproved: false,
      parentalAuthorization: createEmptyParentalAuthorization('NOT_REQUIRED'),
      countryOfResidence: null,
      countryApproved: false,
      track: null,
      schoolLevel: null,
      academicGoal: null,
      travelerGoal: null,
      personalInterests: [],
      studentWeeklyHours: null,
      studentSchedule: null,
      profSubGoal: null,
      profInterest: null,
      teacherOrg: null,
      teacherModality: null,
      englishLevel: null,
      referredByTeacher: null,
      referringTeacherName: '',
      referringTeacherId: null,
      referringTeacherRegistered: null,
      referralAuthorizationGranted: false,
      referralStatus: 'NONE',
      invitedByTeacherName: inviteContext?.invitedByTeacherName || null,
      invitedByTeacherId: inviteContext?.invitedByTeacherId || null,
    },
    studentProvidedDraft: null,
    reviewRejected: false,
    isDemoMode: true,
    demoSavedPreview: null,
  };
}

export function getNextQuestionnaireStep(answers: WelcomeQuestionnaireAnswers): WelcomeQuestionnaireStep {
  if (!answers.nameConfirmedByTyping || !answers.firstName.trim()) {
    return 'name';
  }
  if (!answers.ageApproved || answers.age === null) {
    return 'age';
  }
  if (
    isMinorAge(answers.age) &&
    answers.parentalAuthorization?.phase !== 'PENDING_VERIFICATION' &&
    answers.parentalAuthorization?.phase !== 'VERIFIED'
  ) {
    return 'parental_authorization';
  }
  if (!answers.countryApproved || !answers.countryOfResidence) {
    return 'country_of_residence';
  }
  const autoStudent = shouldAutoAssignStudentForAge(answers.age);
  const effectiveTrack: WelcomeTrackId | null = autoStudent
    ? 'ESTUDIO'
    : answers.track && isTrackAllowedForAge(answers.track, answers.age)
      ? answers.track
      : null;

  if (!autoStudent && !effectiveTrack) {
    return 'track';
  }
  if (effectiveTrack === 'ESTUDIO') {
    if (!answers.schoolLevel) return 'student_school_level';
    if (!answers.academicGoal) return 'student_goal';
  } else if (effectiveTrack === 'VIAJANTE') {
    if (!answers.travelerGoal) return 'traveler_goal';
  } else if (effectiveTrack === 'PROFESSIONAL') {
    if (!answers.profSubGoal) return 'prof_goal';
    if (!answers.profInterest) return 'prof_interest';
  } else if (effectiveTrack === 'DOCENTES') {
    if (!answers.teacherOrg) return 'teacher_org';
    if (!answers.teacherModality) return 'teacher_modality';
  }
  if (!Array.isArray(answers.personalInterests) || answers.personalInterests.length === 0) {
    return 'personal_interests';
  }
  if (answers.studentWeeklyHours === null) {
    return 'student_weekly_time';
  }
  if (!answers.studentSchedule || !answers.studentSchedule.some((w) => w.enabled)) {
    return 'student_schedule';
  }
  // Teachers do not need to be asked their English level or student teacher-referral
  if (effectiveTrack !== 'DOCENTES' && !answers.englishLevel) {
    return 'english_level';
  }
  if (effectiveTrack !== 'DOCENTES' && answers.referredByTeacher === null) {
    return 'teacher_referral';
  }
  return 'review_approval';
}

export function getQuestionnaireStepOrder(
  track: WelcomeTrackId | null,
  age?: number | null
): WelcomeQuestionnaireStep[] {
  const minorActive = isMinorAge(age);
  const autoStudent = shouldAutoAssignStudentForAge(age);
  if (autoStudent) {
    return [
      'name',
      'age',
      'parental_authorization',
      'country_of_residence',
      'student_school_level',
      'student_goal',
      'personal_interests',
      'student_weekly_time',
      'student_schedule',
      'english_level',
      'teacher_referral',
      'review_approval',
    ];
  }

  const effectiveTrack =
    track && isTrackAllowedForAge(track, age) ? track : null;
  const base: WelcomeQuestionnaireStep[] = minorActive
    ? ['name', 'age', 'parental_authorization', 'country_of_residence', 'track']
    : ['name', 'age', 'country_of_residence', 'track'];
  if (effectiveTrack === 'ESTUDIO') {
    base.push('student_school_level', 'student_goal');
  } else if (effectiveTrack === 'VIAJANTE') {
    base.push('traveler_goal');
  } else if (effectiveTrack === 'PROFESSIONAL') {
    base.push('prof_goal', 'prof_interest');
  } else if (effectiveTrack === 'DOCENTES') {
    base.push(
      'teacher_org',
      'teacher_modality',
      'personal_interests',
      'student_weekly_time',
      'student_schedule',
      'review_approval'
    );
    return base;
  }
  base.push(
    'personal_interests',
    'student_weekly_time',
    'student_schedule',
    'english_level',
    'teacher_referral',
    'review_approval'
  );
  return base;
}

export const PARENTAL_PRESENCE_REQUEST_ES =
  'Para continuar, necesito que tu mamá, papá o tutor legal esté contigo.\n\nPor favor, llámale y cuéntale que quieres aprender inglés con Voyager.\n\nNecesito su autorización para que podamos continuar.';

export const PARENTAL_PRESENCE_REQUEST_EN =
  'To continue, I need your mom, dad, or legal guardian to be with you.\n\nPlease call them and tell them that you want to learn English with Voyager.\n\nI need their authorization so we can continue.';

export const PARENTAL_ADULT_GREETING_ES =
  'Bienvenido a Voyager. Para autorizar el acceso del menor a nuestra plataforma educativa, necesitamos que usted complete personalmente la siguiente información.';

export const PARENTAL_ADULT_GREETING_EN =
  'Welcome to Voyager. To authorize the minor’s access to our educational platform, we need you to personally complete the following information.';

export const PARENTAL_ADULT_SPOKEN_EXPLANATION_ES =
  'Bienvenido a Voyager. Para autorizar el acceso del menor a nuestra plataforma educativa, necesitamos que usted complete personalmente la siguiente información. No se requiere tarjeta de crédito para autorizar el plan gratuito Discover Voyager, que incluye evaluación diagnóstica gratuita y una hora mensual de práctica educativa sin obligación de compra. Tenga en cuenta que la presencia física y sus datos de contacto por sí solos no constituyen consentimiento parental verificado, por lo que la cuenta del menor permanecerá sin activar hasta completar la verificación parental correspondiente. Puede revisar nuestra Política de Privacidad, los Términos de Servicio y los beneficios del plan gratuito mediante los enlaces en pantalla, y marcar la casilla única de aceptación cuando esté listo para confirmar.';

export const PARENTAL_ADULT_SPOKEN_EXPLANATION_EN =
  'Welcome to Voyager. To authorize the minor’s access to our educational platform, we need you to personally complete the following information. No credit card is required to authorize the Discover Voyager free plan, which includes a free diagnostic assessment and one monthly hour of educational practice with no obligation to buy. Please note that physical presence and contact details alone do not constitute verified parental consent, so the minor’s account will remain inactive until parental verification is completed. You may review our Privacy Policy, Terms of Service, and free-plan benefits via the links on screen, and check the single acceptance box when ready to confirm.';

export const OFFICIAL_WELCOME_MESSAGE_ES =
  'Yo soy USA Voyager, tu pasaporte al inglés americano. Para comenzar, por favor, escribe tu nombre completo en las casillas de abajo. Luego, pulsa el botón que confirma tu nombre y así podremos continuar nuestra conversación.';

export const OFFICIAL_WELCOME_MESSAGE_EN =
  'I am USA Voyager, your passport to American English. To get started, please write your full name in the boxes below. Then, press the button that confirms your name so we can continue our conversation.';

export const FRIENDLY_PAUSE_MESSAGE_ES =
  '¿Sigues ahí? Como llevamos un ratito sin conversar, voy a ponerme en pausa. Cuando regreses, pulsa ‘Continúa conversación’ y seguimos donde nos quedamos.';

export const FRIENDLY_PAUSE_MESSAGE_EN =
  'Are you still there? Since we have been quiet for a little while, I am going to pause. When you come back, press ‘Continue conversation’ and we will pick up right where we left off.';

export function buildFriendlyInactivityPauseMessage(
  firstName: string | null | undefined,
  lang: 'ES' | 'EN' = 'ES'
): string {
  const cleanName = typeof firstName === 'string' ? firstName.trim().split(/\s+/)[0] || '' : '';
  if (lang === 'EN') {
    return cleanName
      ? `${cleanName}, are you still there? Since we have been quiet for a little while, I am going to pause. When you come back, press ‘Continue conversation’ and we will pick up right where we left off.`
      : FRIENDLY_PAUSE_MESSAGE_EN;
  }
  return cleanName
    ? `${cleanName}, ¿sigues ahí? Como llevamos un ratito sin conversar, voy a ponerme en pausa. Cuando regreses, pulsa ‘Continúa conversación’ y seguimos donde nos quedamos.`
    : FRIENDLY_PAUSE_MESSAGE_ES;
}

export function buildAvailabilityFlexibilityMessage(
  weeklyStudyGoalHours: number | null | undefined,
  lang: 'ES' | 'EN' = 'ES'
): string {
  const hasGoal =
    typeof weeklyStudyGoalHours === 'number' &&
    Number.isFinite(weeklyStudyGoalHours) &&
    weeklyStudyGoalHours > 0;
  if (lang === 'EN') {
    if (hasGoal) {
      const hrs = Math.round(weeklyStudyGoalHours!);
      return `Great! With the availability you shared, we can organize your ${hrs} weekly study ${hrs === 1 ? 'hour' : 'hours'} with greater flexibility.`;
    }
    return 'Great! Your weekly availability is saved.';
  }
  if (hasGoal) {
    const hrs = Math.round(weeklyStudyGoalHours!);
    return hrs === 1
      ? '¡Muy bien! Con la disponibilidad que me has dado, podremos organizar tu hora semanal de estudio con mayor flexibilidad.'
      : `¡Muy bien! Con la disponibilidad que me has dado, podremos organizar tus ${hrs} horas semanales de estudio con mayor flexibilidad.`;
  }
  return '¡Muy bien! Ya guardé tu disponibilidad semanal.';
}

export const RESUME_CONVERSATION_LABEL_ES = 'Continúa conversación';
export const RESUME_CONVERSATION_LABEL_EN = 'Continue conversation';

export const AGE_VALIDATION_PROMPT_ES = '¿Es esta tu edad?';
export const AGE_VALIDATION_PROMPT_EN = 'Is this your age?';
export const AGE_CONFIRM_BUTTON_ES = '¿Es esta tu edad?';
export const AGE_CONFIRM_BUTTON_EN = 'Is this your age?';
export const FINAL_SAVE_BUTTON_ES = 'Guarda mis datos';
export const FINAL_SAVE_BUTTON_EN = 'Save my information';

export function buildQuestionnaireStepPrompt(
  step: WelcomeQuestionnaireStep,
  answers: WelcomeQuestionnaireAnswers,
  lang: 'ES' | 'EN'
): string {
  const first = answers.firstName.trim();
  const greetName = first ? `, ${first}` : '';

  switch (step) {
    case 'name':
      return lang === 'ES' ? OFFICIAL_WELCOME_MESSAGE_ES : OFFICIAL_WELCOME_MESSAGE_EN;
    case 'age':
      return lang === 'ES'
        ? `¡Mucho gusto${greetName}! ¿Cuántos años tienes? Puedes decírmelo o escribirlo en la casilla.`
        : `Nice to meet you${greetName}! How old are you? You can tell me or type it in the box.`;
    case 'parental_authorization': {
      const phase = answers.parentalAuthorization?.phase || 'AWAITING_ADULT_PRESENCE';
      if (phase === 'ADULT_FORM') {
        return lang === 'ES' ? PARENTAL_ADULT_GREETING_ES : PARENTAL_ADULT_GREETING_EN;
      }
      if (phase === 'PAUSED_AWAITING_ADULT') {
        return lang === 'ES'
          ? 'He pausado tu registro por ahora. Cuando tu mamá, papá o tutor legal esté contigo, vuelve y continuamos aquí mismo.'
          : 'I have paused your registration for now. When your parent or legal guardian is with you, come back and we will continue right here.';
      }
      return lang === 'ES' ? PARENTAL_PRESENCE_REQUEST_ES : PARENTAL_PRESENCE_REQUEST_EN;
    }
    case 'country_of_residence':
      return lang === 'ES'
        ? '¿En qué país vives actualmente? Puedes seleccionarlo de la lista o decírmelo directamente.'
        : 'Which country do you currently live in? You can select it from the list or tell me directly.';
    case 'track': {
      const allowedOpts = getOptionsForStep('track', answers.age);
      if (allowedOpts.length === 2) {
        return lang === 'ES'
          ? '¿Con cuál de estos dos perfiles te identificas mejor? Estudiante o Viajero. Puedes elegirlo en la pantalla o decírmelo.'
          : 'Which of these two profiles fits you best? Student or Traveler. You can choose it on screen or tell me.';
      }
      return lang === 'ES'
        ? '¿Con cuál de estos perfiles te identificas mejor? Puedes elegir una opción de la pantalla o decírmelo.'
        : 'Which of these profiles fits you best? You can choose an option on screen or tell me.';
    }
    case 'student_school_level': {
      const allowUni = isUniversityAllowedForAge(answers.age);
      if (lang === 'ES') {
        return allowUni
          ? '¿En qué nivel estás? Puede ser Primaria, Secundaria o Universidad.'
          : '¿En qué nivel estás? Puede ser Primaria o Secundaria.';
      }
      return allowUni
        ? 'What school level are you in? Elementary, High School, or College / University.'
        : 'What school level are you in? Elementary or High School.';
    }
    case 'student_goal':
      return lang === 'ES'
        ? '¿Por qué quieres estudiar inglés? Puedes elegir una opción de la pantalla o decírmelo.'
        : 'Why do you want to study English? You can choose an option on screen or tell me.';
    case 'traveler_goal':
      return lang === 'ES'
        ? '¿Cuál es tu enfoque principal al viajar? Puedes elegir una opción de la pantalla o decírmelo.'
        : 'What is your main focus as a traveler? You can choose an option on screen or tell me.';
    case 'personal_interests':
      return lang === 'ES'
        ? `Muy bien${greetName}. ¿Qué cosas te gustan? Puedes elegir hasta cuatro opciones de la pantalla o contarme tus propios intereses.`
        : `Great${greetName}. What things do you like? You can choose up to four options on screen or tell me your own interests.`;
    case 'student_weekly_time':
      return lang === 'ES'
        ? '¿Cuántas horas a la semana quieres estudiar inglés?'
        : 'How many hours per week would you like to study English?';
    case 'student_schedule':
      return lang === 'ES'
        ? '¿Qué días y en qué horarios tienes disponibilidad para estudiar?'
        : 'Which days and times are you available to study?';
    case 'prof_goal':
      return lang === 'ES'
        ? '¿Cuál es tu meta profesional principal? Puedes elegir una opción de la pantalla o decírmelo.'
        : 'What is your main professional goal? You can choose an option on screen or tell me.';
    case 'prof_interest':
      return lang === 'ES'
        ? '¿Cuál es tu área de interés profesional? Puedes elegir una opción de la pantalla o decírmelo.'
        : 'What is your area of professional interest? You can choose an option on screen or tell me.';
    case 'teacher_org':
      return lang === 'ES'
        ? '¿A qué tipo de organización perteneces? Puedes elegir una opción de la pantalla o decírmelo.'
        : 'What type of organization do you belong to? You can choose an option on screen or tell me.';
    case 'teacher_modality':
      return lang === 'ES'
        ? '¿Cómo das tus clases? Puedes elegir una opción de la pantalla o decírmelo.'
        : 'How do you teach your classes? You can choose an option on screen or tell me.';
    case 'english_level':
      return lang === 'ES'
        ? '¿Cómo dominas el inglés? Puedes elegir una opción de la pantalla o decírmelo directamente.'
        : 'How well do you know English? You can choose an option on screen or tell me directly.';
    case 'teacher_referral': {
      const invitedName = (answers.invitedByTeacherName || '').trim();
      if (invitedName) {
        return lang === 'ES'
          ? `Veo que llegaste con la invitación de ${invitedName}. ¿Confirmas que te recomendó usar Voyager?`
          : `I see you arrived via an invitation from ${invitedName}. Do you confirm they recommended Voyager to you?`;
      }
      return lang === 'ES'
        ? '¿Algún profesor o profesora te recomendó usar Voyager?'
        : 'Did a teacher recommend Voyager to you?';
    }
    case 'review_approval':
      return lang === 'ES'
        ? `Muy bien${greetName}. Revisa tus datos. Si quieres cambiar alguno, pulsa el lapicito correspondiente. Si todo está correcto, pulsa “Guarda mis datos”.`
        : `Great${greetName}. Review your information. If you want to change anything, tap the pencil icon next to it. If everything is correct, press “Save my information”.`;
    case 'completed':
      if (isMinorAge(answers.age)) {
        return lang === 'ES'
          ? `Gracias${greetName ? `, ${first}` : ''}. Registramos la información y la solicitud de autorización parental como pendiente de verificación. No se requiere tarjeta de crédito para el plan gratuito. La cuenta y el acceso a las funciones educativas se activarán una vez que el consentimiento parental sea verificado.`
          : `Thank you${greetName ? `, ${first}` : ''}. We recorded the information and parental authorization request as pending verification. No credit card is required for the free plan. The account and access to educational features will be activated once parental consent is verified.`;
      }
      return lang === 'ES'
        ? `¡Listo${greetName}! Tus datos quedaron guardados y ya organicé tu calendario.`
        : `All set${greetName}! Your information is saved and your calendar is ready.`;
  }
}

/**
 * Converts Spanish or English number words (0–120) inside a student's spoken/typed utterance
 * into numeric values so server-side grounding verifies the student actually stated the number.
 */
function parseSpokenIntegerWords(text: string): number[] {
  const normalized = (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return [];

  const found: number[] = [];

  // 1. Explicit digits (e.g., "14", "25", "3")
  const digitMatches = normalized.match(/\b\d{1,3}\b/g);
  if (digitMatches) {
    for (const d of digitMatches) {
      const n = Number(d);
      if (Number.isFinite(n)) found.push(n);
    }
  }

  // 2. Single-token Spanish & English numbers (1–30, tens, hundred)
  const unitsMap: Record<string, number> = {
    uno: 1, una: 1, un: 1, one: 1,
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
    trece: 13, thirteen: 13,
    catorce: 14, fourteen: 14,
    quince: 15, fifteen: 15,
    dieciseis: 16, sixteen: 16,
    diecisiete: 17, seventeen: 17,
    dieciocho: 18, eighteen: 18,
    diecinueve: 19, nineteen: 19,
    veinte: 20, twenty: 20,
    veintiuno: 21, veintiun: 21,
    veintidos: 22,
    veintitres: 23,
    veinticuatro: 24,
    veinticinco: 25,
    veintiseis: 26,
    veintisiete: 27,
    veintiocho: 28,
    veintinueve: 29,
  };
  const tensMap: Record<string, number> = {
    veinte: 20, twenty: 20,
    treinta: 30, thirty: 30,
    cuarenta: 40, forty: 40,
    cincuenta: 50, fifty: 50,
    sesenta: 60, sixty: 60,
    setenta: 70, seventy: 70,
    ochenta: 80, eighty: 80,
    noventa: 90, ninety: 90,
  };

  const tokens = normalized.split(' ');
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === 'cien' || tok === 'ciento' || (tok === 'one' && tokens[i + 1] === 'hundred') || tok === 'hundred') {
      let base = 100;
      let nextIdx = tok === 'one' && tokens[i + 1] === 'hundred' ? i + 2 : i + 1;
      if (tokens[nextIdx] === 'and') nextIdx++;
      const nextTok = tokens[nextIdx];
      if (nextTok && nextTok in unitsMap) {
        base += unitsMap[nextTok];
        i = nextIdx;
      } else if (nextTok && nextTok in tensMap) {
        base += tensMap[nextTok];
        i = nextIdx;
      }
      found.push(base);
      continue;
    }

    if (tok in tensMap) {
      const tensVal = tensMap[tok];
      const nextTok = tokens[i + 1];
      const afterY = nextTok === 'y' ? tokens[i + 2] : nextTok;
      if (afterY && afterY in unitsMap && unitsMap[afterY] >= 1 && unitsMap[afterY] <= 9) {
        found.push(tensVal + unitsMap[afterY]);
        i = nextTok === 'y' ? i + 2 : i + 1;
        continue;
      }
      found.push(tensVal);
      continue;
    }

    if (tok in unitsMap) {
      found.push(unitsMap[tok]);
    }
  }

  return found;
}

/**
 * Extracts a realistic learner age (5–120) explicitly stated by the student
 * in digits OR spoken Spanish/English number words. Returns null if unclear or absent.
 */
export function extractExplicitAgeFromUtterance(text: string): number | null {
  const candidates = parseSpokenIntegerWords(text).filter((n) => n >= 5 && n <= 120);
  if (candidates.length === 0) return null;
  return Math.floor(candidates[candidates.length - 1]);
}

/**
 * Extracts explicit weekly study hours (1–40) stated by the student in digits,
 * ranges, or spoken Spanish/English number words. Returns null if unclear or absent.
 */
export function extractExplicitWeeklyHoursFromUtterance(text: string): number | null {
  const direct = parseWeeklyHoursValue(text);
  if (direct !== null) return direct;
  const candidates = parseSpokenIntegerWords(text).filter((n) => n >= 1 && n <= 40);
  if (candidates.length === 0) return null;
  return Math.round(candidates[candidates.length - 1]);
}

/**
 * Extracts a realistic learner age (5–120) from a natural-language chat message.
 */
export function parseAgeFromText(text: string): number | null {
  return extractExplicitAgeFromUtterance(text);
}

/**
 * Attempts to match a user's typed chat response against the current multiple-choice step.
 * Respects mandatory age-based track eligibility so disallowed options can never be matched.
 */
export function matchOptionFromText(
  step: WelcomeQuestionnaireStep,
  text: string,
  age?: number | null
): QuestionnaireOption | null {
  const options = getOptionsForStep(step, age);
  if (options.length === 0) return null;

  const normalize = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const normInput = normalize(text);
  if (!normInput) return null;

  for (const opt of options) {
    const es = normalize(opt.labelES);
    const en = normalize(opt.labelEN);
    if (normInput === es || normInput === en || normInput.includes(es) || normInput.includes(en)) {
      return opt;
    }
  }

  // Helpful keyword aliases for natural chat responses (strictly filtered by age-allowed options)
  if (step === 'track') {
    const findAllowed = (id: WelcomeTrackId) => options.find((opt) => opt.id === id) || null;
    if (/\b(estudi|student|escuela|universidad|colegio)/.test(normInput)) {
      return findAllowed('ESTUDIO');
    }
    if (/\b(viaj|travel|turis)/.test(normInput)) {
      return findAllowed('VIAJANTE');
    }
    if (/\b(profesional|professional|trabajo|carrera|negocio|empresa|work)/.test(normInput)) {
      return findAllowed('PROFESSIONAL');
    }
    if (/\b(docent|profesor|profe\b|teacher|maestr|ensen)/.test(normInput)) {
      return findAllowed('DOCENTES');
    }
  }
  if (step === 'english_level') {
    if (/\b(comenzando|empezando|cero|nada|principiante|starting|beginner)/.test(normInput)) {
      return ENGLISH_LEVEL_OPTIONS[0];
    }
    if (/\b(frases|palabras|poquito|basico|algunas|phrases|words)/.test(normInput)) {
      return ENGLISH_LEVEL_OPTIONS[1];
    }
    if (/\b(cotidianas|diarias|intermedio|everyday|daily)/.test(normInput)) {
      return ENGLISH_LEVEL_OPTIONS[2];
    }
    if (/\b(converso con facilidad|facilidad|puedo tener|conversaciones|fluido|avanzado|hold conversations|fluent)/.test(normInput)) {
      return ENGLISH_LEVEL_OPTIONS[3];
    }
  }

  return null;
}

/**
 * Applies a verified student-provided onboarding answer onto the questionnaire state:
 *  - NEVER allows voice to overwrite or bypass the typed 'name' step
 *  - NEVER generates Voyager proposals or approval banners
 *  - Strictly populates ONLY the currently active step with what the student explicitly stated
 */
export function applyStudentOnboardingAnswerToState(
  prev: WelcomeQuestionnaireState,
  answerInput: StudentOnboardingAnswerInput
): {
  nextState: WelcomeQuestionnaireState;
  shouldConfirmDraft: boolean;
  shouldFinalizeAll: boolean;
} {
  if (!prev.active) {
    return { nextState: prev, shouldConfirmDraft: false, shouldFinalizeAll: false };
  }

  // Never allow voice to advance or overwrite the typed 'name' step or adult-only 'parental_authorization' step
  if (prev.step === 'name' || prev.step === 'parental_authorization') {
    return { nextState: prev, shouldConfirmDraft: false, shouldFinalizeAll: false };
  }

  if (answerInput.approveAll === true && prev.step === 'review_approval') {
    return { nextState: prev, shouldConfirmDraft: false, shouldFinalizeAll: true };
  }

  if (answerInput.confirmDraft === true && prev.studentProvidedDraft) {
    const isReplacingAge =
      prev.studentProvidedDraft.step === 'age' &&
      typeof answerInput.age === 'number' &&
      Number.isFinite(answerInput.age) &&
      Math.max(5, Math.min(120, Math.round(answerInput.age))) !== prev.studentProvidedDraft.value;
    const isReplacingSchedule =
      prev.studentProvidedDraft.step === 'student_schedule' &&
      Array.isArray(answerInput.scheduleDays) &&
      answerInput.scheduleDays.length > 0;
    if (!isReplacingAge && !isReplacingSchedule) {
      return { nextState: prev, shouldConfirmDraft: true, shouldFinalizeAll: false };
    }
  }

  // Handle teacher_referral step explicitly (can receive referredByTeacher=false or referringTeacherName)
  if (prev.step === 'teacher_referral') {
    if (answerInput.referredByTeacher === false) {
      return {
        nextState: {
          ...prev,
          step: 'teacher_referral',
          studentProvidedDraft: {
            step: 'teacher_referral',
            value: {
              referredByTeacher: false,
              referringTeacherName: '',
              referralStatus: 'NONE',
            },
          },
        },
        shouldConfirmDraft: answerInput.confirmDraft !== false,
        shouldFinalizeAll: false,
      };
    }
    if (
      typeof answerInput.referringTeacherName === 'string' &&
      answerInput.referringTeacherName.trim().length > 0
    ) {
      return {
        nextState: {
          ...prev,
          step: 'teacher_referral',
          studentProvidedDraft: {
            step: 'teacher_referral',
            value: {
              referredByTeacher: true,
              referringTeacherName: answerInput.referringTeacherName.trim(),
              referralAuthorizationGranted: Boolean(answerInput.referralAuthorizationGranted),
            },
          },
        },
        shouldConfirmDraft: false,
        shouldFinalizeAll: false,
      };
    }
    if (answerInput.referredByTeacher === true) {
      return {
        nextState: {
          ...prev,
          step: 'teacher_referral',
          studentProvidedDraft: {
            step: 'teacher_referral',
            value: {
              referredByTeacher: true,
              referringTeacherName: prev.answers.invitedByTeacherName || '',
              referringTeacherId: prev.answers.invitedByTeacherId || null,
            },
          },
        },
        shouldConfirmDraft: false,
        shouldFinalizeAll: false,
      };
    }
    return { nextState: prev, shouldConfirmDraft: false, shouldFinalizeAll: false };
  }

  // Strictly match ONLY the current active step so no unrelated personal field is ever populated
  const stepFieldMap: Array<{
    step: WelcomeQuestionnaireStep;
    key: keyof StudentOnboardingAnswerInput;
  }> = [
    { step: 'age', key: 'age' },
    { step: 'country_of_residence', key: 'countryOfResidence' },
    { step: 'track', key: 'track' },
    { step: 'student_school_level', key: 'schoolLevel' },
    { step: 'student_goal', key: 'academicGoal' },
    { step: 'traveler_goal', key: 'travelerGoal' },
    { step: 'prof_goal', key: 'profSubGoal' },
    { step: 'prof_interest', key: 'profInterest' },
    { step: 'teacher_org', key: 'teacherOrg' },
    { step: 'teacher_modality', key: 'teacherModality' },
    { step: 'personal_interests', key: 'personalInterests' },
    { step: 'student_weekly_time', key: 'weeklyHours' },
    { step: 'student_schedule', key: 'scheduleDays' },
    { step: 'english_level', key: 'englishLevel' },
  ];

  const currentStepItem = stepFieldMap.find((m) => m.step === prev.step);
  const orderedMatches = currentStepItem ? [currentStepItem] : [];

  for (const item of orderedMatches) {
    const val = answerInput[item.key];
    if (val === undefined || val === null || val === '') continue;

    if (item.step === 'age' && typeof val === 'number' && Number.isFinite(val)) {
      const clamped = Math.max(5, Math.min(120, Math.round(val)));
      return {
        nextState: {
          ...prev,
          step: 'age',
          studentProvidedDraft: {
            step: 'age',
            value: clamped,
          },
        },
        shouldConfirmDraft: false,
        shouldFinalizeAll: false,
      };
    }

    if (item.step === 'country_of_residence' && typeof val === 'string' && val.trim()) {
      const matchedCountry = matchCountryOfResidenceFromText(val) || val.trim();
      return {
        nextState: {
          ...prev,
          step: 'country_of_residence',
          studentProvidedDraft: {
            step: 'country_of_residence',
            value: matchedCountry,
          },
        },
        shouldConfirmDraft: answerInput.confirmDraft !== false,
        shouldFinalizeAll: false,
      };
    }

    if (item.step === 'personal_interests' && Array.isArray(val) && val.length > 0) {
      const cleaned = sanitizePersonalInterests(val as string[], 4);
      if (cleaned.length > 0) {
        return {
          nextState: {
            ...prev,
            step: 'personal_interests',
            studentProvidedDraft: {
              step: 'personal_interests',
              value: cleaned,
            },
          },
          shouldConfirmDraft: false,
          shouldFinalizeAll: false,
        };
      }
    }

    if (item.step === 'student_weekly_time' && (typeof val === 'number' || typeof val === 'string')) {
      const parsedHours = parseWeeklyHoursValue(val);
      if (parsedHours !== null) {
        return {
          nextState: {
            ...prev,
            step: 'student_weekly_time',
            studentProvidedDraft: {
              step: 'student_weekly_time',
              value: parsedHours,
            },
          },
          shouldConfirmDraft: false,
          shouldFinalizeAll: false,
        };
      }
    }

    if (item.step === 'student_schedule' && Array.isArray(val) && val.length > 0) {
      const scheduleInputs = val.filter(
        (d): d is WelcomeQuestionnaireScheduleDayInput =>
          Boolean(d) && typeof d === 'object' && 'dayOfWeek' in d
      );
      const normalizedPatches = scheduleInputs
        .filter((d) => Number.isInteger(Number(d.dayOfWeek)) && Number(d.dayOfWeek) >= 0 && Number(d.dayOfWeek) <= 6)
        .map((d) => ({
          dayOfWeek: Number(d.dayOfWeek),
          enabled: d.enabled !== false,
          startTime: normalizeTimeHHMM(d.startTime, '18:00'),
          endTime: normalizeTimeHHMM(d.endTime, '19:00'),
          repeats: true,
        }));
      const multiBlock = buildMultiBlockScheduleWindows(normalizedPatches);
      if (multiBlock.length > 0) {
        return {
          nextState: {
            ...prev,
            step: 'student_schedule',
            studentProvidedDraft: {
              step: 'student_schedule',
              value: multiBlock,
            },
          },
          shouldConfirmDraft: false,
          shouldFinalizeAll: false,
        };
      }
    }

    if (typeof val === 'string') {
      if (item.step === 'track' && shouldAutoAssignStudentForAge(prev.answers.age)) {
        continue;
      }
      const options = getOptionsForStep(item.step, prev.answers.age);
      const matched = options.find((opt) => opt.id === val);
      if (matched) {
        return {
          nextState: {
            ...prev,
            step: item.step,
            studentProvidedDraft: {
              step: item.step,
              value: matched.id,
            },
          },
          shouldConfirmDraft: false,
          shouldFinalizeAll: false,
        };
      }
    }
  }

  return { nextState: prev, shouldConfirmDraft: false, shouldFinalizeAll: false };
}

/**
 * Commits an explicitly approved answer for a step and advances to the next step.
 * Deterministically enforces mandatory age-based track rules in application logic.
 */
export function commitApprovedStepAnswer(
  prev: WelcomeQuestionnaireState,
  step: WelcomeQuestionnaireStep,
  value:
    | string
    | number
    | string[]
    | { firstName: string; lastName: string }
    | StudentScheduleWindow[]
    | TeacherReferralAnswerValue
): WelcomeQuestionnaireState {
  const answers: WelcomeQuestionnaireAnswers = { ...prev.answers };

  const resetBranchFields = () => {
    answers.schoolLevel = null;
    answers.academicGoal = null;
    answers.travelerGoal = null;
    answers.personalInterests = [];
    answers.studentWeeklyHours = null;
    answers.studentSchedule = null;
    answers.profSubGoal = null;
    answers.profInterest = null;
    answers.teacherOrg = null;
    answers.teacherModality = null;
  };

  if (step === 'name' && typeof value === 'object' && value !== null && !Array.isArray(value) && 'firstName' in value) {
    answers.firstName = value.firstName.trim();
    answers.lastName = value.lastName.trim();
    answers.nameConfirmedByTyping = answers.firstName.length > 0;
  } else if (step === 'age' && typeof value === 'number' && Number.isFinite(value)) {
    const clamped = Math.max(5, Math.min(120, Math.round(value)));
    answers.age = clamped;
    answers.ageApproved = true;

    if (isMinorAge(clamped)) {
      const prevPhase = answers.parentalAuthorization?.phase || 'NOT_REQUIRED';
      if (prevPhase === 'NOT_REQUIRED') {
        answers.parentalAuthorization = createEmptyParentalAuthorization('AWAITING_ADULT_PRESENCE');
      }
    } else {
      answers.parentalAuthorization = createEmptyParentalAuthorization('NOT_REQUIRED');
    }

    if (shouldAutoAssignStudentForAge(clamped)) {
      if (answers.track !== 'ESTUDIO') {
        resetBranchFields();
      }
      answers.track = 'ESTUDIO';
    } else if (answers.track && !isTrackAllowedForAge(answers.track, clamped)) {
      answers.track = null;
      resetBranchFields();
    }
  } else if (step === 'country_of_residence' && typeof value === 'string') {
    const cleanedCountry = value.trim();
    if (cleanedCountry) {
      answers.countryOfResidence = cleanedCountry;
      answers.countryApproved = true;
    }
  } else if (step === 'track' && typeof value === 'string') {
    if (shouldAutoAssignStudentForAge(answers.age)) {
      if (answers.track !== 'ESTUDIO') {
        resetBranchFields();
      }
      answers.track = 'ESTUDIO';
    } else if (isTrackAllowedForAge(value, answers.age)) {
      if (answers.track !== value) {
        resetBranchFields();
      }
      answers.track = value;
    } else {
      return {
        ...prev,
        studentProvidedDraft: null,
      };
    }
  } else if (step === 'student_school_level' && typeof value === 'string') {
    answers.schoolLevel = value;
  } else if (step === 'student_goal' && typeof value === 'string') {
    answers.academicGoal = value;
  } else if (step === 'traveler_goal' && typeof value === 'string') {
    answers.travelerGoal = value;
  } else if (step === 'personal_interests' && Array.isArray(value)) {
    const cleaned = sanitizePersonalInterests(value as string[], 4);
    if (cleaned.length > 0) {
      answers.personalInterests = cleaned;
    }
  } else if (step === 'student_weekly_time' && (typeof value === 'number' || typeof value === 'string')) {
    const parsedHours = parseWeeklyHoursValue(value);
    if (parsedHours !== null) {
      answers.studentWeeklyHours = parsedHours;
    }
  } else if (step === 'student_schedule' && Array.isArray(value)) {
    const windows = value as StudentScheduleWindow[];
    const hasAnyEnabled = windows.some((w) => w && w.enabled);
    if (hasAnyEnabled) {
      answers.studentSchedule = windows;
    }
  } else if (step === 'prof_goal' && typeof value === 'string') {
    answers.profSubGoal = value;
  } else if (step === 'prof_interest' && typeof value === 'string') {
    answers.profInterest = value;
  } else if (step === 'teacher_org' && typeof value === 'string') {
    answers.teacherOrg = value;
  } else if (step === 'teacher_modality' && typeof value === 'string') {
    answers.teacherModality = value;
  } else if (step === 'english_level' && typeof value === 'string') {
    answers.englishLevel = value;
  } else if (
    step === 'teacher_referral' &&
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'referredByTeacher' in value
  ) {
    const refVal = value as TeacherReferralAnswerValue;
    answers.referredByTeacher = Boolean(refVal.referredByTeacher);
    if (!refVal.referredByTeacher) {
      answers.referringTeacherName = '';
      answers.referringTeacherId = null;
      answers.referringTeacherRegistered = null;
      answers.referralAuthorizationGranted = false;
      answers.referralStatus = 'NONE';
    } else {
      const cleanTeacherName = (refVal.referringTeacherName || '').trim();
      answers.referringTeacherName = cleanTeacherName;
      answers.referringTeacherId = refVal.referringTeacherId || null;
      answers.referringTeacherRegistered =
        typeof refVal.referringTeacherRegistered === 'boolean'
          ? refVal.referringTeacherRegistered
          : null;
      answers.referralAuthorizationGranted = Boolean(refVal.referralAuthorizationGranted);
      const minorActive = isMinorAge(answers.age);
      if (refVal.referralStatus) {
        answers.referralStatus = refVal.referralStatus;
      } else if (answers.referringTeacherRegistered === false) {
        answers.referralStatus = 'PENDING_VERIFICATION';
      } else if (answers.referringTeacherRegistered === true) {
        if (minorActive) {
          answers.referralStatus = 'PENDING_PARENTAL_CONSENT';
        } else if (answers.referralAuthorizationGranted) {
          answers.referralStatus = 'ASSOCIATED';
        } else {
          answers.referralStatus = 'PENDING_AUTHORIZATION';
        }
      } else {
        answers.referralStatus = 'PENDING_VERIFICATION';
      }
    }
  }

  const nextStep = getNextQuestionnaireStep(answers);
  return {
    ...prev,
    step: nextStep,
    answers,
    studentProvidedDraft: null,
    reviewRejected: false,
  };
}

/**
 * Explicitly rejects saving at the review step without writing anything to Firestore/Datos.
 * Preserves the user's answers in memory so they can edit any field or approve later.
 */
export function rejectQuestionnaireReview(
  prev: WelcomeQuestionnaireState
): WelcomeQuestionnaireState {
  return {
    ...prev,
    active: true,
    step: 'review_approval',
    studentProvidedDraft: null,
    reviewRejected: true,
  };
}

/**
 * Transitions the minor parental authorization stage from requesting the adult's presence
 * (or paused state) to the adult-only authorization form.
 */
export function markParentalAdultPresent(
  prev: WelcomeQuestionnaireState
): WelcomeQuestionnaireState {
  if (!isMinorAge(prev.answers.age)) return prev;
  return {
    ...prev,
    active: true,
    step: 'parental_authorization',
    studentProvidedDraft: null,
    answers: {
      ...prev.answers,
      parentalAuthorization: {
        ...(prev.answers.parentalAuthorization || createEmptyParentalAuthorization('ADULT_FORM')),
        phase: 'ADULT_FORM',
        creditCardRequired: false,
        physicalPresenceAloneInsufficient: true,
        consentVerified: false,
        verificationMechanismStatus: 'PENDING_LEGAL_REVIEW',
      },
    },
  };
}

/**
 * Pauses minor onboarding when no parent or legal guardian is available.
 * Preserves only permitted early fields (name + age + paused status) and never grants platform access.
 */
export function pauseOnboardingAwaitingParent(
  prev: WelcomeQuestionnaireState
): WelcomeQuestionnaireState {
  if (!isMinorAge(prev.answers.age)) return prev;
  const nowIso = new Date().toISOString();
  return {
    ...prev,
    active: true,
    step: 'parental_authorization',
    studentProvidedDraft: null,
    answers: {
      ...prev.answers,
      parentalAuthorization: {
        ...createEmptyParentalAuthorization('PAUSED_AWAITING_ADULT'),
        pausedAt: nowIso,
      },
    },
  };
}

/**
 * Validates and records the adult-completed parental authorization form.
 * Explicitly keeps consentVerified=false (physical presence & contact details alone are NOT verified consent)
 * and advances to the next onboarding step so the adult & minor can complete profile preferences
 * while the account remains unactivated until parental verification is completed.
 */
export function submitParentalAuthorizationForm(
  prev: WelcomeQuestionnaireState,
  input: ParentalAuthorizationSubmissionInput,
  lang: 'ES' | 'EN' = 'ES'
): {
  valid: boolean;
  error?: string;
  missingRequirements?: string[];
  missingFields?: ParentalMissingFieldKey[];
  nextState: WelcomeQuestionnaireState;
} {
  const check = validateParentalAuthorizationSubmission(input, lang);
  if (!check.valid || !check.normalized) {
    return {
      valid: false,
      error: check.error,
      missingRequirements: check.missingRequirements,
      missingFields: check.missingFields,
      nextState: prev,
    };
  }
  const nowIso = new Date().toISOString();
  const updatedAnswers: WelcomeQuestionnaireAnswers = {
    ...prev.answers,
    parentalAuthorization: {
      phase: 'PENDING_VERIFICATION',
      guardianFirstName: check.normalized.guardianFirstName,
      guardianLastName: check.normalized.guardianLastName,
      guardianFullName: check.normalized.guardianFullName,
      guardianRelationship: check.normalized.guardianRelationship,
      guardianPhone: check.normalized.guardianPhone,
      guardianEmail: check.normalized.guardianEmail,
      completedPersonallyByAdult: true,
      reviewedPrivacyPolicy: true,
      reviewedTermsOfService: true,
      reviewedFreePlanBenefits: true,
      explicitConsentGiven: true,
      creditCardRequired: false,
      physicalPresenceAloneInsufficient: true,
      consentVerified: false,
      verificationMechanismStatus: 'PENDING_LEGAL_REVIEW',
      pausedAt: null,
      submittedAt: nowIso,
    },
  };
  const nextStep = getNextQuestionnaireStep(updatedAnswers);
  return {
    valid: true,
    nextState: {
      ...prev,
      step: nextStep,
      answers: updatedAnswers,
      studentProvidedDraft: null,
      reviewRejected: false,
    },
  };
}

/**
 * Builds the minimal, permitted Firestore payload when minor onboarding is paused
 * awaiting a parent or legal guardian. NEVER activates the account or grants free-plan/educational access.
 */
export function buildPausedMinorProfilePayload(
  answers: WelcomeQuestionnaireAnswers,
  existingProfile?: Partial<UserProfileData> | null
): Partial<UserProfileData> {
  const firstName = answers.firstName.trim() || existingProfile?.firstName || '';
  const lastName = answers.lastName.trim();
  const fullName = [firstName, lastName].filter(Boolean).join(' ').trim();
  const nowIso = new Date().toISOString();

  return {
    ...(firstName ? { firstName } : {}),
    lastName,
    ...(fullName ? { name: fullName } : {}),
    ...(answers.age !== null ? { age: answers.age } : {}),
    onboardingCompleted: false,
    welcomeQuestionnaireCompleted: false,
    accountActivated: false,
    parentalConsentVerified: false,
    parentalAuthorizationStatus: 'PAUSED_AWAITING_ADULT',
    freePlanAccessGranted: false,
    educationalFeaturesGranted: false,
    onboardingResponses: {
      ...(existingProfile?.onboardingResponses || {}),
      age: answers.age,
      minorProtectionActive: true,
      parentalConsentRequired: true,
      parentalAuthorizationPaused: true,
      parentalAuthorization: {
        phase: 'PAUSED_AWAITING_ADULT',
        creditCardRequired: false,
        physicalPresenceAloneInsufficient: true,
        consentVerified: false,
        verificationMechanismStatus: 'PENDING_LEGAL_REVIEW',
        pausedAt: nowIso,
      },
    },
    updatedAt: nowIso,
  };
}

/**
 * Returns true when a minor's profile is awaiting verified parental consent and MUST NOT
 * be granted access to the free plan or educational features.
 */
export function isMinorAccountPendingParentalVerification(
  profile: Partial<UserProfileData> | null | undefined
): boolean {
  if (!profile) return false;
  if (!isMinorAge(profile.age)) return false;
  if (profile.parentalConsentVerified === true && profile.accountActivated === true) {
    return false;
  }
  const status = profile.parentalAuthorizationStatus;
  if (
    status === 'PENDING_VERIFICATION' ||
    status === 'PAUSED_AWAITING_ADULT' ||
    status === 'AWAITING_ADULT_PRESENCE' ||
    profile.accountActivated === false ||
    profile.freePlanAccessGranted === false ||
    profile.educationalFeaturesGranted === false
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true if an approved numeric age falls under minor protection (< 18).
 */
export function isMinorAge(age: number | null | undefined): boolean {
  return typeof age === 'number' && Number.isFinite(age) && age > 0 && age < 18;
}

/**
 * Builds the safe, owner-writable Firestore profile payload (NEVER includes `role`
 * or privileged admin fields) preserving backward-compatible field shapes used in Datos.
 * NEVER assumes a timezone from the student's country of residence.
 */
export function buildQuestionnaireProfilePayload(
  answers: WelcomeQuestionnaireAnswers,
  existingProfile: Partial<UserProfileData> | null | undefined,
  lang: 'ES' | 'EN'
): Partial<UserProfileData> {
  const firstName = answers.firstName.trim() || existingProfile?.firstName || '';
  const lastName = answers.lastName.trim();
  const fullName = [firstName, lastName].filter(Boolean).join(' ').trim();

  const effectiveTrack: WelcomeTrackId | null = shouldAutoAssignStudentForAge(answers.age)
    ? 'ESTUDIO'
    : answers.track && isTrackAllowedForAge(answers.track, answers.age)
      ? answers.track
      : null;

  let categoryText = existingProfile?.category || '';
  let educationText = existingProfile?.education || '';
  let goalText = existingProfile?.goal || '';

  if (effectiveTrack === 'ESTUDIO') {
    categoryText = lang === 'ES' ? 'Estudiante' : 'Student';
    if (answers.schoolLevel) {
      educationText = getOptionLabel('student_school_level', answers.schoolLevel, lang);
    }
    if (answers.academicGoal) {
      goalText = getOptionLabel('student_goal', answers.academicGoal, lang);
    }
  } else if (effectiveTrack === 'VIAJANTE') {
    categoryText = lang === 'ES' ? 'Viajero' : 'Traveler';
    if (answers.travelerGoal) {
      goalText = getOptionLabel('traveler_goal', answers.travelerGoal, lang);
    }
  } else if (effectiveTrack === 'PROFESSIONAL') {
    categoryText = lang === 'ES' ? 'Profesional' : 'Professional';
    const parts = [
      answers.profSubGoal ? getOptionLabel('prof_goal', answers.profSubGoal, lang) : '',
      answers.profInterest ? getOptionLabel('prof_interest', answers.profInterest, lang) : '',
    ].filter(Boolean);
    if (parts.length > 0) {
      goalText = parts.join(' — ');
    }
  } else if (effectiveTrack === 'DOCENTES') {
    categoryText = lang === 'ES' ? 'Docente' : 'Teacher';
    const orgLabel = answers.teacherOrg ? getOptionLabel('teacher_org', answers.teacherOrg, lang) : '';
    const modLabel = answers.teacherModality
      ? getOptionLabel('teacher_modality', answers.teacherModality, lang)
      : '';
    if (orgLabel) {
      educationText = orgLabel;
    }
    const parts = [orgLabel, modLabel].filter(Boolean);
    if (parts.length > 0) {
      goalText = parts.join(' — ');
    }
  }

  let levelEstimate = existingProfile?.levelEstimate || '';
  if (effectiveTrack !== 'DOCENTES' && answers.englishLevel) {
    levelEstimate = getOptionLabel('english_level', answers.englishLevel, lang);
  }

  const nowIso = new Date().toISOString();
  const timePerWeekText =
    answers.studentWeeklyHours !== null
      ? `${answers.studentWeeklyHours} hr/wk`
      : existingProfile?.timePerWeek || '';
  const cleanedInterests = sanitizePersonalInterests(answers.personalInterests, 4);
  const interestsText =
    cleanedInterests.length > 0
      ? cleanedInterests.join(', ')
      : existingProfile?.interests || '';
  const minorActive = isMinorAge(answers.age);
  const cleanedCountry =
    typeof answers.countryOfResidence === 'string' && answers.countryOfResidence.trim()
      ? answers.countryOfResidence.trim()
      : undefined;

  const teacherReferralRecord =
    answers.referredByTeacher === true
      ? {
          referredByTeacher: true,
          referringTeacherName: answers.referringTeacherName.trim(),
          referringTeacherId: answers.referringTeacherId || null,
          referringTeacherRegistered: answers.referringTeacherRegistered,
          referralAuthorizationGranted: Boolean(answers.referralAuthorizationGranted) && !minorActive,
          parentalConsentRequired: minorActive,
          status: answers.referralStatus,
          referralType: 'ACADEMIC_RECOGNITION' as const,
          financialCommission: false as const,
          personalInfoShared: false as const,
          recordedAt: nowIso,
        }
      : {
          referredByTeacher: false,
          referringTeacherName: '',
          referringTeacherId: null,
          referringTeacherRegistered: null,
          referralAuthorizationGranted: false,
          parentalConsentRequired: false,
          status: 'NONE' as const,
          referralType: 'ACADEMIC_RECOGNITION' as const,
          financialCommission: false as const,
          personalInfoShared: false as const,
        };

  const parentalAuthRecord = minorActive
    ? {
        phase: 'PENDING_VERIFICATION' as const,
        guardianFullName: answers.parentalAuthorization?.guardianFullName || '',
        guardianRelationship: answers.parentalAuthorization?.guardianRelationship || '',
        guardianPhone: answers.parentalAuthorization?.guardianPhone || '',
        guardianEmail: answers.parentalAuthorization?.guardianEmail || '',
        completedPersonallyByAdult: Boolean(answers.parentalAuthorization?.completedPersonallyByAdult),
        reviewedPrivacyPolicy: Boolean(answers.parentalAuthorization?.reviewedPrivacyPolicy),
        reviewedTermsOfService: Boolean(answers.parentalAuthorization?.reviewedTermsOfService),
        reviewedFreePlanBenefits: Boolean(answers.parentalAuthorization?.reviewedFreePlanBenefits),
        explicitConsentGiven: Boolean(answers.parentalAuthorization?.explicitConsentGiven),
        creditCardRequired: false as const,
        physicalPresenceAloneInsufficient: true as const,
        consentVerified: false as const,
        verificationMechanismStatus: 'PENDING_LEGAL_REVIEW' as const,
        submittedAt: answers.parentalAuthorization?.submittedAt || nowIso,
      }
    : undefined;

  const payload: Partial<UserProfileData> = {
    ...(firstName ? { firstName } : {}),
    lastName,
    ...(fullName ? { name: fullName } : {}),
    ...(answers.age !== null ? { age: answers.age } : {}),
    ...(cleanedCountry ? { country: cleanedCountry } : {}),
    ...(categoryText ? { category: categoryText } : {}),
    ...(educationText ? { education: educationText } : {}),
    ...(goalText ? { goal: goalText } : {}),
    ...(levelEstimate ? { levelEstimate } : {}),
    ...(timePerWeekText ? { timePerWeek: timePerWeekText } : {}),
    ...(interestsText ? { interests: interestsText } : {}),
    onboardingCompleted: true,
    welcomeQuestionnaireCompleted: true,
    accountActivated: !minorActive,
    parentalConsentVerified: false,
    parentalAuthorizationStatus: minorActive ? 'PENDING_VERIFICATION' : 'NOT_REQUIRED',
    freePlanAccessGranted: !minorActive,
    educationalFeaturesGranted: !minorActive,
    onboardingResponses: {
      ...(existingProfile?.onboardingResponses || {}),
      countryOfResidence: cleanedCountry || null,
      timezoneAssumedFromCountry: false,
      track: effectiveTrack,
      schoolLevel: answers.schoolLevel,
      academicGoal: answers.academicGoal,
      travelerGoal: answers.travelerGoal,
      personalInterests: cleanedInterests,
      studentWeeklyHours: answers.studentWeeklyHours,
      weeklyStudyGoalHours: answers.studentWeeklyHours,
      studentSchedule: answers.studentSchedule,
      weeklyAvailabilityWindows: answers.studentSchedule,
      profSubGoal: answers.profSubGoal,
      profInterest: answers.profInterest,
      teacherOrg: answers.teacherOrg,
      teacherModality: answers.teacherModality,
      englishLevel: answers.englishLevel,
      teacherReferral: teacherReferralRecord,
      ...(parentalAuthRecord ? { parentalAuthorization: parentalAuthRecord, parentalAuthorizationPaused: false } : {}),
      ...(effectiveTrack !== 'DOCENTES' && levelEstimate
        ? {
            selfReportedEnglishLevel: levelEstimate,
            englishLevelAssessmentPending: true,
          }
        : {}),
      age: answers.age,
      minorProtectionActive: minorActive,
      parentalConsentRequired: minorActive,
      completedAt: nowIso,
      completedInCharla: true,
    },
    updatedAt: nowIso,
  };

  return payload;
}

/**
 * Builds a concise context summary string sent to server.ts so Voyager knows
 * which Welcome Questionnaire step is active in CHARLA right now.
 */
export function buildQuestionnaireLiveContextSummary(
  state: WelcomeQuestionnaireState,
  lang: 'ES' | 'EN'
): string {
  if (!state.active || state.step === 'completed') return '';
  const options = getOptionsForStep(state.step, state.answers.age);
  const optList = options
    .map((o) => `${o.id} ("${lang === 'ES' ? o.labelES : o.labelEN}")`)
    .join(', ');

  const confirmedParts: string[] = [];
  if (state.answers.nameConfirmedByTyping && state.answers.firstName) {
    confirmedParts.push(`Name="${[state.answers.firstName, state.answers.lastName].filter(Boolean).join(' ')}"`);
  }
  if (state.answers.ageApproved && state.answers.age !== null) {
    confirmedParts.push(`Age=${state.answers.age}`);
  }
  if (
    isMinorAge(state.answers.age) &&
    state.answers.parentalAuthorization?.phase === 'PENDING_VERIFICATION' &&
    state.answers.parentalAuthorization?.guardianFullName
  ) {
    confirmedParts.push(
      `ParentalAuthorizationSubmitted(Guardian="${state.answers.parentalAuthorization.guardianFullName}", Status=PENDING_VERIFICATION)`
    );
  }
  if (state.answers.countryApproved && state.answers.countryOfResidence) {
    confirmedParts.push(`CountryOfResidence="${state.answers.countryOfResidence}"`);
  }
  if (state.answers.track) {
    confirmedParts.push(`Track=${state.answers.track}`);
  }
  if (state.answers.schoolLevel) confirmedParts.push(`SchoolLevel=${state.answers.schoolLevel}`);
  if (state.answers.academicGoal) confirmedParts.push(`AcademicGoal=${state.answers.academicGoal}`);
  if (state.answers.travelerGoal) confirmedParts.push(`TravelerGoal=${state.answers.travelerGoal}`);
  if (state.answers.profSubGoal) confirmedParts.push(`ProfGoal=${state.answers.profSubGoal}`);
  if (state.answers.profInterest) confirmedParts.push(`ProfInterest=${state.answers.profInterest}`);
  if (state.answers.teacherOrg) confirmedParts.push(`TeacherOrg=${state.answers.teacherOrg}`);
  if (state.answers.teacherModality) confirmedParts.push(`TeacherModality=${state.answers.teacherModality}`);
  if (Array.isArray(state.answers.personalInterests) && state.answers.personalInterests.length > 0) {
    confirmedParts.push(`PersonalInterests="${state.answers.personalInterests.join(', ')}"`);
  }
  if (state.answers.studentWeeklyHours !== null) confirmedParts.push(`WeeklyStudyGoalHours=${state.answers.studentWeeklyHours}`);
  if (state.answers.studentSchedule && state.answers.studentSchedule.some((w) => w.enabled)) {
    confirmedParts.push(`WeeklyAvailability="${formatStudentScheduleSummary(state.answers.studentSchedule, lang)}"`);
  }
  if (state.answers.englishLevel) confirmedParts.push(`EnglishLevel=${state.answers.englishLevel}`);
  if (state.answers.referredByTeacher !== null) {
    confirmedParts.push(
      state.answers.referredByTeacher
        ? `TeacherReferral="${state.answers.referringTeacherName || 'Pending'}"`
        : 'TeacherReferral=None'
    );
  }
  const confirmedSummary =
    confirmedParts.length > 0
      ? ` CONFIRMED SO FAR (DO NOT ASK AGAIN OR RESTART): ${confirmedParts.join(', ')}.`
      : '';

  const strictProfileBoundary =
    'PROFILE-CREATION-ONLY MODE (NOT TEACHING YET): Speak in warm, natural, age-appropriate Spanish (avoid exaggerated compliments, unnecessary explanations, and corporate/administrative language). Ask each question ONLY ONCE and wait patiently without repeating yourself during silence. NEVER mention options that are not displayed on screen, NEVER reference buttons that are not yet visible, and NEVER request a final review before the review_approval stage. STRICT PERSONAL INFORMATION POLICY: NEVER propose, assume, estimate, infer, or invent personal information (name, age, country, occupation, nationality, timezone, or schedule). NEVER assume the student has a teacher if none has been assigned. Wait for the student\'s actual response before calling record_student_onboarding_answer. Always write "USA Voyager" and pronounce it in crisp General American English ("yoo-ess-AY VOY-uh-jer").';

  if (state.step === 'name') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Stage 1: FIRST & LAST NAME (VOICE INPUT DISABLED). Deliver ONLY this exact official greeting verbatim once: "${lang === 'ES' ? OFFICIAL_WELCOME_MESSAGE_ES : OFFICIAL_WELCOME_MESSAGE_EN}". NEVER repeat it twice or move to Stage 2 until the typed name is confirmed.`;
  }
  if (state.step === 'age') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Stage 2: AGE. Ask warmly: "${buildQuestionnaireStepPrompt('age', state.answers, lang)}" and WAIT silently. NEVER guess or propose an age. ONLY AFTER the student explicitly states their age, call record_student_onboarding_answer({ age }) to populate the field, then ask naturally "${AGE_VALIDATION_PROMPT_ES}" (they can press "${AGE_CONFIRM_BUTTON_ES}" or say yes; then call { confirmDraft: true }).`;
  }
  if (state.step === 'parental_authorization') {
    const phase = state.answers.parentalAuthorization?.phase || 'AWAITING_ADULT_PRESENCE';
    if (phase === 'ADULT_FORM') {
      return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — MANDATORY PARENTAL AUTHORIZATION (ADULT PRESENT — FORM ONLY, VOICE INPUT DISABLED). Address the parent or legal guardian directly and respectfully using "usted". Speak this greeting and concise explanation aloud clearly once (the text is NOT written in a card box—YOU explain it verbally): "${lang === 'ES' ? PARENTAL_ADULT_SPOKEN_EXPLANATION_ES : PARENTAL_ADULT_SPOKEN_EXPLANATION_EN}". NEVER ask the minor to provide the parent's information and NEVER call record_student_onboarding_answer during this step.`;
    }
    if (phase === 'PAUSED_AWAITING_ADULT') {
      return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — MANDATORY PARENTAL AUTHORIZATION (PAUSED). Reassure the student warmly that onboarding is paused until their parent or legal guardian is present, and do NOT proceed with onboarding or grant access to lessons or the free plan.`;
    }
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — MANDATORY PARENTAL AUTHORIZATION (MINOR UNDER 18 DETECTED — VOICE FORM FILL DISABLED). Speak this exact message aloud clearly once (it is spoken by Voyager, not written in the card): "${lang === 'ES' ? PARENTAL_PRESENCE_REQUEST_ES : PARENTAL_PRESENCE_REQUEST_EN}". NEVER ask the minor for parent contact details on behalf of the adult, NEVER bypass this stage, and WAIT until the adult presses the button indicating they are present or pauses onboarding.`;
  }
  if (state.step === 'country_of_residence') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Stage: COUNTRY OF RESIDENCE (NOT nationality, NEVER assume country or timezone). Ask warmly: "${buildQuestionnaireStepPrompt('country_of_residence', state.answers, lang)}" and WAIT. NEVER assume or guess a country. ONLY AFTER the student explicitly states their country of residence, call record_student_onboarding_answer({ countryOfResidence: "<Country>", confirmDraft: true }).`;
  }
  if (state.step === 'student_school_level') {
    const allowUni = isUniversityAllowedForAge(state.answers.age);
    const noUniRule = allowUni ? '' : ' NEVER mention Universidad for this age.';
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Current Step: student_school_level. Ask: "${buildQuestionnaireStepPrompt('student_school_level', state.answers, lang)}" Valid on-screen options: ${optList}.${noUniRule} Wait for the student's actual answer; ONLY AFTER they answer, call record_student_onboarding_answer({ schoolLevel: <ID>, confirmDraft: true }).`;
  }
  if (state.step === 'personal_interests') {
    const presets = getAgeAdaptiveInterestPresets({
      age: state.answers.age,
      track: state.answers.track,
      schoolLevel: state.answers.schoolLevel,
    })
      .map((o) => `"${lang === 'ES' ? o.labelES : o.labelEN}"`)
      .join(', ');
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Step: PERSONAL INTERESTS. On-screen options ONLY: ${presets}. Say naturally: "${buildQuestionnaireStepPrompt('personal_interests', state.answers, lang)}" NEVER suggest options that are not displayed on screen, avoid exaggerated compliments, and wait patiently. ONLY AFTER they answer, call record_student_onboarding_answer({ personalInterests: [...], confirmDraft: true }).`;
  }
  if (state.step === 'student_weekly_time') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Step: WEEKLY STUDY GOAL (independent from weekly availability). Ask simply: "${buildQuestionnaireStepPrompt('student_weekly_time', state.answers, lang)}" Wait for a number (NEVER guess). ONLY AFTER they answer, call record_student_onboarding_answer({ weeklyHours: <number>, confirmDraft: true }).`;
  }
  if (state.step === 'student_schedule') {
    const goalHint =
      state.answers.studentWeeklyHours !== null
        ? ` The student's weekly study goal is ${state.answers.studentWeeklyHours} hours/week. Weekly availability and weekly study goals are TWO INDEPENDENT VALUES: greater availability is a FLEXIBILITY ADVANTAGE, NEVER an inconsistency. NEVER pressure them to reduce availability to match their study goal.`
        : '';
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Step: WEEKLY AVAILABILITY.${goalHint} Ask: "${buildQuestionnaireStepPrompt('student_schedule', state.answers, lang)}" Clarify ambiguous time ranges before registering them. NEVER invent days or times. ONLY AFTER they state clear days and times, call record_student_onboarding_answer({ scheduleDays: [...] }) WITHOUT confirmDraft first, then confirm warmly with flexibility (e.g. "${buildAvailabilityFlexibilityMessage(state.answers.studentWeeklyHours, lang)}") and wait for confirmation.`;
  }
  if (state.step === 'english_level') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Step: ENGLISH PROFICIENCY. Ask ONLY: "${buildQuestionnaireStepPrompt('english_level', state.answers, lang)}" Do NOT read every option aloud unless the student asks for help (the 4 options are visible on screen: ${optList}). NEVER mention A1–C2. Wait patiently; ONLY AFTER they answer, call record_student_onboarding_answer({ englishLevel: <ID>, confirmDraft: true }).`;
  }
  if (state.step === 'teacher_referral') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Stage: TEACHER REFERRAL (BEFORE final review — do NOT mention final review or "Guarda mis datos" yet!). Ask: "${buildQuestionnaireStepPrompt('teacher_referral', state.answers, lang)}" If no, call record_student_onboarding_answer({ referredByTeacher: false, confirmDraft: true }). If yes, ask for the teacher's name, wait for their answer, then call record_student_onboarding_answer({ referredByTeacher: true, referringTeacherName: "<Name>" }).`;
  }
  if (state.step === 'review_approval') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Final Stage (Review): Say warmly: "${buildQuestionnaireStepPrompt('review_approval', state.answers, lang)}" Only call record_student_onboarding_answer({ approveAll: true }) after they explicitly approve.`;
  }

  return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE — Current Step: ${state.step}. Valid on-screen options ONLY: ${optList}. Ask naturally without reading unnecessary lists or inventing off-screen options, wait patiently, and ONLY AFTER they answer call record_student_onboarding_answer with the matching ID and confirmDraft: true.`;
}
