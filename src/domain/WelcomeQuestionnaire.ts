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
  | 'review_approval'
  | 'completed';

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
}

export interface WelcomeQuestionnaireScheduleDayInput {
  dayOfWeek: number;
  enabled?: boolean;
  startTime?: string;
  endTime?: string;
}

export interface WelcomeQuestionnaireProposal {
  age?: number;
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
  approvePending?: boolean;
  approveAll?: boolean;
}

export interface WelcomeQuestionnaireState {
  active: boolean;
  step: WelcomeQuestionnaireStep;
  answers: WelcomeQuestionnaireAnswers;
  /** Answer proposed by Voyager (from voice/chat) awaiting explicit user approval */
  pendingProposal: {
    step: WelcomeQuestionnaireStep;
    value: string | number | string[] | StudentScheduleWindow[];
    labelES: string;
    labelEN: string;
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

  // Support ranges such as "3-5", "3–5", "3 a 5 horas", "entre 4 y 6", "3 to 5"
  const rangeMatch = trimmed.match(/\b(\d{1,2})\s*(?:-|–|—|A|TO|Y)\s*(\d{1,2})\b/);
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
    { id: 'DEPORTES_COMPETENCIAS', labelES: 'Deportes y competencias', labelEN: 'Sports & Competitions' },
    { id: 'VIDEOJUEGOS_TECNOLOGIA', labelES: 'Videojuegos y tecnología', labelEN: 'Gaming & Technology' },
    { id: 'MUSICA_ENTRETENIMIENTO', labelES: 'Música y entretenimiento', labelEN: 'Music & Entertainment' },
    { id: 'CIENCIA_DESCUBRIMIENTOS', labelES: 'Ciencia y descubrimientos', labelEN: 'Science & Discoveries' },
    { id: 'ARTE_CREATIVIDAD', labelES: 'Arte y creatividad', labelEN: 'Art & Creativity' },
    { id: 'AMIGOS_AVENTURAS', labelES: 'Amigos y aventuras', labelEN: 'Friends & Adventures' },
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
    labelES: 'Puedo tener conversaciones',
    labelEN: 'Puedo tener conversaciones',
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
    ADVANCED: { ES: 'Puedo tener conversaciones', EN: 'Puedo tener conversaciones' },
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

  const answers: WelcomeQuestionnaireAnswers = {
    firstName,
    lastName,
    nameConfirmedByTyping: false,
    age: validAge,
    ageApproved: false,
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
  };

  return {
    active,
    step: 'name',
    answers,
    pendingProposal: null,
    isDemoMode: false,
    demoSavedPreview: null,
  };
}

/**
 * Creates a clean, non-destructive Demo Onboarding session in CHARLA so the
 * Super Administrator can experience and test every track, minor protection,
 * approval, and rejection without altering their real account profile.
 */
export function createDemoOnboardingState(): WelcomeQuestionnaireState {
  return {
    active: true,
    step: 'name',
    answers: {
      firstName: '',
      lastName: '',
      nameConfirmedByTyping: false,
      age: null,
      ageApproved: false,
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
    },
    pendingProposal: null,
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
  // Teachers do not need to be asked their English level
  if (effectiveTrack === 'DOCENTES') {
    return 'review_approval';
  }
  if (!answers.englishLevel) {
    return 'english_level';
  }
  return 'review_approval';
}

export function getQuestionnaireStepOrder(
  track: WelcomeTrackId | null,
  age?: number | null
): WelcomeQuestionnaireStep[] {
  const autoStudent = shouldAutoAssignStudentForAge(age);
  if (autoStudent) {
    return [
      'name',
      'age',
      'student_school_level',
      'student_goal',
      'personal_interests',
      'student_weekly_time',
      'student_schedule',
      'english_level',
      'review_approval',
    ];
  }

  const effectiveTrack =
    track && isTrackAllowedForAge(track, age) ? track : null;
  const base: WelcomeQuestionnaireStep[] = ['name', 'age', 'track'];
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
  base.push('personal_interests', 'student_weekly_time', 'student_schedule', 'english_level', 'review_approval');
  return base;
}

export function buildQuestionnaireStepPrompt(
  step: WelcomeQuestionnaireStep,
  answers: WelcomeQuestionnaireAnswers,
  lang: 'ES' | 'EN'
): string {
  const first = answers.firstName.trim();
  const greetName = first ? `, ${first}` : '';

  switch (step) {
    case 'name':
      return lang === 'ES'
        ? 'Soy Voyager, tu tutor de inglés. Puedes hablarme o escribir. Por favor pon tu nombre completo para que quede correcto.'
        : 'I am Voyager, your English tutor. You can speak or type to me. Please enter your full name so it is spelled correctly.';
    case 'age':
      return lang === 'ES'
        ? `¡Mucho gusto${greetName}! ¿Cuántos años tienes? Solo dímelo en voz alta y yo lo anoto por ti (tu edad me ayuda a adaptar mi tono, vocabulario y ejemplos).`
        : `Nice to meet you${greetName}! How old are you? Just tell me out loud and I will fill it in for you (your age helps me adapt my tone, vocabulary, and examples).`;
    case 'track': {
      const allowedOpts = getOptionsForStep('track', answers.age);
      if (allowedOpts.length === 2) {
        return lang === 'ES'
          ? '¿Con cuál de estos dos perfiles te identificas mejor? Estudiante (escuela, colegio o universidad) o Viajero (viajes y comunicación cotidiana). Dímelo y yo lo marco por ti.'
          : 'Which of these two profiles fits you best? Student (school, high school, or university) or Traveler (travel and everyday communication). Tell me and I will mark it for you.';
      }
      return lang === 'ES'
        ? '¿Con cuál de estos cuatro perfiles te identificas mejor? Estudiante, Profesional, Viajero o Docente. Dímelo y yo lo marco por ti.'
        : 'Which of these four profiles fits you best? Student, Professional, Traveler, or Teacher. Tell me and I will mark it for you.';
    }
    case 'student_school_level': {
      const allowUni = isUniversityAllowedForAge(answers.age);
      if (lang === 'ES') {
        return allowUni
          ? '¿En qué nivel estás? Puede ser Primaria, Secundaria o Universidad. Solo dímelo y yo lo marco por ti.'
          : '¿En qué nivel estás? Puede ser Primaria o Secundaria. Solo dímelo y yo lo marco por ti.';
      }
      return allowUni
        ? 'What school level are you in? It can be Elementary, High School, or College / University. Just tell me and I will pick it for you.'
        : 'What school level are you in? It can be Elementary or High School. Just tell me and I will pick it for you.';
    }
    case 'student_goal':
      return lang === 'ES'
        ? '¿Por qué quieres estudiar inglés? Puedes elegir entre: Mejores calificaciones, Estudiar en el Extranjero, Mejorar Conversación o Cultura General. Dime cuál prefieres y la selecciono por ti.'
        : 'Why do you want to study English? You can choose from: Better Grades, Study Abroad, Improve Conversation, or General Culture. Tell me which one you prefer and I will select it for you.';
    case 'traveler_goal':
      return lang === 'ES'
        ? '¿Cuál es tu enfoque principal al viajar? Puedes elegir entre: Explorar, Amistad o Cultura. Dime cuál prefieres y la marco por ti.'
        : 'What is your main focus as a traveler? You can choose from: Explore, Friendship, or Culture. Tell me which one you prefer and I will pick it for you.';
    case 'personal_interests': {
      const presets = getAgeAdaptiveInterestPresets({
        age: answers.age,
        track: answers.track,
        schoolLevel: answers.schoolLevel,
      });
      const listES = presets.map((p) => p.labelES).join(', ');
      const listEN = presets.map((p) => p.labelEN).join(', ');
      return lang === 'ES'
        ? `Elige hasta 4 intereses que te llamen la atención (o dime los tuyos en voz alta). En pantalla tienes estas 6 opciones pensadas para ti: ${listES}.`
        : `Pick up to 4 interests you enjoy (or tell me your own out loud). On screen you have these 6 tailored options: ${listEN}.`;
    }
    case 'student_weekly_time':
      return lang === 'ES'
        ? '¿Cuántas horas a la semana tienes disponibles para estudiar inglés?'
        : 'How many hours per week do you have available to study English?';
    case 'student_schedule':
      return lang === 'ES'
        ? '¿Qué días y en qué horarios podrías estudiar?'
        : 'Which days and at what times could you study?';
    case 'prof_goal':
      return lang === 'ES'
        ? '¿Cuál es tu meta profesional principal? Las opciones son: Conseguir Empleo, Mejorar Comunicación o Mejorar Salario. Dímelo y yo la marco por ti.'
        : 'What is your main professional goal? The options are: Get a Job, Improve Communication, or Increase Salary. Tell me and I will mark it for you.';
    case 'prof_interest':
      return lang === 'ES'
        ? '¿Cuál es tu área de interés profesional? Puedes elegir entre: Emprendedor, Gerencia, Mercadeo o Ventas. Solo dímelo y la marco por ti.'
        : 'What is your area of professional interest? You can choose from: Entrepreneur, Management, Marketing, or Sales. Just tell me and I will pick it for you.';
    case 'teacher_org':
      return lang === 'ES'
        ? '¿A qué tipo de organización perteneces? Las opciones son: Docente Independiente, Academia de Idiomas, Escuela o Universidad, o Empresa / Organización. Dímelo y lo selecciono por ti.'
        : 'What type of organization do you belong to? The options are: Independent Teacher, Language Academy, School or University, or Company / Organization. Tell me and I will select it for you.';
    case 'teacher_modality':
      return lang === 'ES'
        ? '¿Cómo das tus clases? Las opciones son: Personalmente, En línea o Sistema híbrido. Dime cuál usas y la marco por ti.'
        : 'How do you teach your classes? The options are: In Person, Online, or Hybrid System. Tell me which one you use and I will select it for you.';
    case 'english_level':
      return '¿Cómo dominas el inglés?';
    case 'review_approval':
      return lang === 'ES'
        ? `¡Excelente${greetName}! Revisa el resumen de tu perfil aquí abajo. Si todo está bien, dímelo o toca Aprobar para guardarlo; también puedes cambiar cualquier dato.`
        : `Awesome${greetName}! Please review your profile summary below. If everything looks right, let me know or tap Approve to save it; you can also edit any answer.`;
    case 'completed':
      return lang === 'ES'
        ? `¡Listo${greetName}! Tu perfil ha quedado configurado.`
        : `All set${greetName}! Your profile is ready.`;
  }
}

/**
 * Extracts a realistic learner age (5–120) from a natural-language chat message.
 */
export function parseAgeFromText(text: string): number | null {
  const cleaned = (text || '').trim();
  if (!cleaned) return null;
  const match = cleaned.match(/\b(\d{1,3})\b/);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num < 5 || num > 120) return null;
  return Math.floor(num);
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
    if (/\b(puedo tener|conversaciones|fluido|avanzado|hold conversations|fluent)/.test(normInput)) {
      return ENGLISH_LEVEL_OPTIONS[3];
    }
  }

  return null;
}

/**
 * Applies a Voyager tool proposal onto the questionnaire state WITHOUT auto-saving
 * and NEVER allowing voice to overwrite the user's typed name.
 */
export function applyVoyagerProposalToState(
  prev: WelcomeQuestionnaireState,
  proposal: WelcomeQuestionnaireProposal
): {
  nextState: WelcomeQuestionnaireState;
  shouldConfirmPending: boolean;
  shouldFinalizeAll: boolean;
} {
  if (!prev.active) {
    return { nextState: prev, shouldConfirmPending: false, shouldFinalizeAll: false };
  }

  // Never allow voice to advance or overwrite the typed 'name' step
  if (prev.step === 'name') {
    return { nextState: prev, shouldConfirmPending: false, shouldFinalizeAll: false };
  }

  if (proposal.approveAll === true && prev.step === 'review_approval') {
    return { nextState: prev, shouldConfirmPending: false, shouldFinalizeAll: true };
  }

  if (proposal.approvePending === true && prev.pendingProposal) {
    // For age, only confirm if no DIFFERENT age is being newly proposed
    const isReplacingAge =
      prev.pendingProposal.step === 'age' &&
      typeof proposal.age === 'number' &&
      Number.isFinite(proposal.age) &&
      Math.max(5, Math.min(120, Math.round(proposal.age))) !== prev.pendingProposal.value;
    // For schedule, only confirm if no NEW scheduleDays list is replacing the pending schedule
    const isReplacingSchedule =
      prev.pendingProposal.step === 'student_schedule' &&
      Array.isArray(proposal.scheduleDays) &&
      proposal.scheduleDays.length > 0;
    if (!isReplacingAge && !isReplacingSchedule) {
      return { nextState: prev, shouldConfirmPending: true, shouldFinalizeAll: false };
    }
  }

  // Check if proposal provides a value for the current step (or any upcoming field)
  const stepFieldMap: Array<{
    step: WelcomeQuestionnaireStep;
    key: keyof WelcomeQuestionnaireProposal;
  }> = [
    { step: 'age', key: 'age' },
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

  // Prioritize the current step first
  const orderedMatches = [
    ...stepFieldMap.filter((m) => m.step === prev.step),
    ...stepFieldMap.filter((m) => m.step !== prev.step),
  ];

  for (const item of orderedMatches) {
    const val = proposal[item.key];
    if (val === undefined || val === null || val === '') continue;

    if (item.step === 'age' && typeof val === 'number' && Number.isFinite(val)) {
      const clamped = Math.max(5, Math.min(120, Math.round(val)));
      return {
        nextState: {
          ...prev,
          step: 'age',
          pendingProposal: {
            step: 'age',
            value: clamped,
            labelES: `${clamped} años`,
            labelEN: `${clamped} years old`,
          },
        },
        shouldConfirmPending: false,
        shouldFinalizeAll: false,
      };
    }

    if (item.step === 'personal_interests' && Array.isArray(val) && val.length > 0) {
      const cleaned = sanitizePersonalInterests(val as string[], 4);
      if (cleaned.length > 0) {
        const joined = cleaned.join(', ');
        return {
          nextState: {
            ...prev,
            step: 'personal_interests',
            pendingProposal: {
              step: 'personal_interests',
              value: cleaned,
              labelES: joined,
              labelEN: joined,
            },
          },
          shouldConfirmPending: false,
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
            pendingProposal: {
              step: 'student_weekly_time',
              value: parsedHours,
              labelES: formatWeeklyHoursLabel(parsedHours, 'ES'),
              labelEN: formatWeeklyHoursLabel(parsedHours, 'EN'),
            },
          },
          shouldConfirmPending: false,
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
        const totalMins = calculateWeeklyScheduleMinutes(multiBlock);
        const totalES = formatWeeklyMinutesSummary(totalMins, 'ES');
        const totalEN = formatWeeklyMinutesSummary(totalMins, 'EN');
        return {
          nextState: {
            ...prev,
            step: 'student_schedule',
            pendingProposal: {
              step: 'student_schedule',
              value: multiBlock,
              labelES: `${formatStudentScheduleSummary(multiBlock, 'ES')} (Total: ${totalES}/sem)`,
              labelEN: `${formatStudentScheduleSummary(multiBlock, 'EN')} (Total: ${totalEN}/wk)`,
            },
          },
          shouldConfirmPending: false,
          shouldFinalizeAll: false,
        };
      }
    }

    if (typeof val === 'string') {
      // Hard enforcement: <=12 automatically skips the track step entirely; 13-17 only allows ESTUDIO & VIAJANTE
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
            pendingProposal: {
              step: item.step,
              value: matched.id,
              labelES: matched.labelES,
              labelEN: matched.labelEN,
            },
          },
          shouldConfirmPending: false,
          shouldFinalizeAll: false,
        };
      }
    }
  }

  return { nextState: prev, shouldConfirmPending: false, shouldFinalizeAll: false };
}

/**
 * Commits an explicitly approved answer for a step and advances to the next step.
 * Deterministically enforces mandatory age-based track rules in application logic.
 */
export function commitApprovedStepAnswer(
  prev: WelcomeQuestionnaireState,
  step: WelcomeQuestionnaireStep,
  value: string | number | string[] | { firstName: string; lastName: string } | StudentScheduleWindow[]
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

  if (step === 'name' && typeof value === 'object' && value !== null && !Array.isArray(value)) {
    answers.firstName = value.firstName.trim();
    answers.lastName = value.lastName.trim();
    answers.nameConfirmedByTyping = answers.firstName.length > 0;
  } else if (step === 'age' && typeof value === 'number' && Number.isFinite(value)) {
    const clamped = Math.max(5, Math.min(120, Math.round(value)));
    answers.age = clamped;
    answers.ageApproved = true;

    if (shouldAutoAssignStudentForAge(clamped)) {
      // Mandatory rule: <= 12 automatically assigns Student and skips profile selection completely
      if (answers.track !== 'ESTUDIO') {
        resetBranchFields();
      }
      answers.track = 'ESTUDIO';
    } else if (answers.track && !isTrackAllowedForAge(answers.track, clamped)) {
      // Mandatory rule: if a previously selected track is disallowed for the updated age (e.g. Teacher/Professional for 13-17), reset it
      answers.track = null;
      resetBranchFields();
    }
  } else if (step === 'track' && typeof value === 'string') {
    if (shouldAutoAssignStudentForAge(answers.age)) {
      // Hard lock: age <= 12 is always Student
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
      // Reject disallowed track for this age without altering state
      return {
        ...prev,
        pendingProposal: null,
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
  }

  const nextStep = getNextQuestionnaireStep(answers);
  return {
    ...prev,
    step: nextStep,
    answers,
    pendingProposal: null,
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
    pendingProposal: null,
    reviewRejected: true,
  };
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
 */
export function buildQuestionnaireProfilePayload(
  answers: WelcomeQuestionnaireAnswers,
  existingProfile: Partial<UserProfileData> | null | undefined,
  lang: 'ES' | 'EN'
): Partial<UserProfileData> {
  const firstName = answers.firstName.trim() || existingProfile?.firstName || '';
  const lastName = answers.lastName.trim();
  const fullName = [firstName, lastName].filter(Boolean).join(' ').trim();

  // Map track & sub-options to Datos fields (enforcing mandatory age rules)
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

  const payload: Partial<UserProfileData> = {
    ...(firstName ? { firstName } : {}),
    lastName,
    ...(fullName ? { name: fullName } : {}),
    ...(answers.age !== null ? { age: answers.age } : {}),
    ...(categoryText ? { category: categoryText } : {}),
    ...(educationText ? { education: educationText } : {}),
    ...(goalText ? { goal: goalText } : {}),
    ...(levelEstimate ? { levelEstimate } : {}),
    ...(timePerWeekText ? { timePerWeek: timePerWeekText } : {}),
    ...(interestsText ? { interests: interestsText } : {}),
    onboardingCompleted: true,
    welcomeQuestionnaireCompleted: true,
    onboardingResponses: {
      ...(existingProfile?.onboardingResponses || {}),
      track: effectiveTrack,
      schoolLevel: answers.schoolLevel,
      academicGoal: answers.academicGoal,
      travelerGoal: answers.travelerGoal,
      personalInterests: cleanedInterests,
      studentWeeklyHours: answers.studentWeeklyHours,
      studentSchedule: answers.studentSchedule,
      profSubGoal: answers.profSubGoal,
      profInterest: answers.profInterest,
      teacherOrg: answers.teacherOrg,
      teacherModality: answers.teacherModality,
      englishLevel: answers.englishLevel,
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
  const pendingNote = state.pendingProposal
    ? ` Pending unapproved proposal: ${state.pendingProposal.labelES} — ask the user to confirm/approve.`
    : '';

  const confirmedParts: string[] = [];
  if (state.answers.nameConfirmedByTyping && state.answers.firstName) {
    confirmedParts.push(`Name="${[state.answers.firstName, state.answers.lastName].filter(Boolean).join(' ')}"`);
  }
  if (state.answers.ageApproved && state.answers.age !== null) {
    confirmedParts.push(`Age=${state.answers.age}`);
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
  if (state.answers.studentWeeklyHours !== null) confirmedParts.push(`WeeklyHours=${state.answers.studentWeeklyHours}`);
  if (state.answers.studentSchedule && state.answers.studentSchedule.some((w) => w.enabled)) {
    confirmedParts.push(`Schedule="${formatStudentScheduleSummary(state.answers.studentSchedule, lang)}"`);
  }
  if (state.answers.englishLevel) confirmedParts.push(`EnglishLevel=${state.answers.englishLevel}`);
  const confirmedSummary =
    confirmedParts.length > 0
      ? ` CONFIRMED SO FAR (DO NOT ASK AGAIN OR RESTART): ${confirmedParts.join(', ')}.`
      : '';

  const strictProfileBoundary =
    'PROFILE-CREATION-ONLY MODE (NOT TEACHING YET): You are NOT teaching English right now and do NOT ask the user to click Google. ALWAYS pronounce "Voyager" in crisp American English ("VOY-uh-jer", /ˈvɔɪ.ə.dʒər/), NEVER with Spanish phonetics ("bo-ya-her" / "vo-ya-her"). Your ONLY job is to create the user profile step by step in 1–2 short sentences per turn.';

  if (state.step === 'name') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE IN CHARLA — Step 1: FIRST & LAST NAME (VOICE INPUT IS DISABLED FOR THIS STEP). Ask the user to TYPE both their first name and last name in the card below and press Confirmar nombre (so there are no spelling mistakes). NEVER say "La voz se activará automáticamente para las demás preguntas" or mention voice activating automatically. NEVER ask "¿Cómo te llamas?" or "What is your name?", NEVER say "¡Perfecto, anotado!", and NEVER move to Step 2 (Age) until the system confirms their typed name.`;
  }
  if (state.step === 'age') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE IN CHARLA — Step 2: AGE (MUST REPEAT TO CONFIRM). Ask ONLY how old they are (they can say it out loud). As soon as they tell you their age, call propose_welcome_questionnaire_answer({ age }) WITHOUT approvePending, then ALWAYS repeat the exact age back aloud to confirm (e.g. "¿Escuché bien, 12 años? ¿Es correcto?"). Wait for their confirmation before moving on; as soon as they confirm yes, call propose_welcome_questionnaire_answer({ approvePending: true }). MANDATORY AGE BRANCHING: age <= 12 auto-assigns Student and SKIPS Track to ask "¿En qué nivel estás?" (Primaria o Secundaria ONLY — NEVER mention Universidad); age 13–17 offers ONLY Student & Traveler; age 18+ offers Student, Professional, Traveler, Teacher.${pendingNote}`;
  }
  if (state.step === 'student_school_level') {
    const allowUni = isUniversityAllowedForAge(state.answers.age);
    const noUniRule = allowUni ? '' : ' NEVER mention Universidad for this age.';
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE IN CHARLA — Current Step: student_school_level. Ask EXACTLY: "${lang === 'ES' ? '¿En qué nivel estás?' : 'What school level are you in?'}" Valid options: ${optList}.${noUniRule} NEVER ask if they are a teacher, professional, or traveler. As soon as they answer, call propose_welcome_questionnaire_answer({ schoolLevel: <ID>, approvePending: true }) and ALWAYS confirm their selection aloud in Voyager's voice.${pendingNote}`;
  }
  if (state.step === 'personal_interests') {
    const presets = getAgeAdaptiveInterestPresets({
      age: state.answers.age,
      track: state.answers.track,
      schoolLevel: state.answers.schoolLevel,
    })
      .map((o) => `"${lang === 'ES' ? o.labelES : o.labelEN}"`)
      .join(', ');
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE IN CHARLA — Step: PERSONAL INTERESTS (EXACTLY 6 AGE-ADAPTIVE SUGGESTIONS ON SCREEN: ${presets}). Ask the user to pick up to 4 general interests from these 6 on-screen options or mention their own (do NOT ask follow-up sub-questions about favorite teams/artists during onboarding—keep it quick and general). As soon as they answer, call propose_welcome_questionnaire_answer({ personalInterests: [...], approvePending: true }) immediately and confirm their chosen interests aloud.${pendingNote}`;
  }
  if (state.step === 'student_weekly_time') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE IN CHARLA — Step: AVAILABILITY (WEEKLY HOURS ONLY). Ask ONLY this exact simple question: "${lang === 'ES' ? '¿Cuántas horas a la semana tienes disponibles para estudiar inglés?' : 'How many hours per week do you have available to study English?'}" Expect a simple number (e.g. 3 or 5). Do NOT list preset hour cards and do NOT ask for specific days or times in this step. When they answer, call propose_welcome_questionnaire_answer({ weeklyHours: <number>, approvePending: true }), confirm the total hours aloud, and remind them they can change it later.${pendingNote}`;
  }
  if (state.step === 'student_schedule') {
    const goalHint =
      state.answers.studentWeeklyHours !== null
        ? ` Their stated weekly availability is ${state.answers.studentWeeklyHours} hours/week.`
        : '';
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE IN CHARLA — Step: WEEKLY SCHEDULE.${goalHint} Ask ONLY this single question: "${lang === 'ES' ? '¿Qué días y en qué horarios podrías estudiar?' : 'Which days and at what times could you study?'}" Allow different times per day and multiple blocks on the same day if needed. If the student is unsure (especially children), offer gentle child-friendly follow-ups (e.g., after school or weekends? afternoon or evening?). When they answer, call propose_welcome_questionnaire_answer({ scheduleDays: [{ dayOfWeek: 0..6 (0=Sun,1=Mon..6=Sat), enabled: true, startTime: "HH:MM", endTime: "HH:MM" }] }) WITHOUT approvePending first so it displays as a clear weekly schedule with total weekly hours for confirmation; prompt them to confirm it matches their availability before saving, and end by saying they can change it later. Once they confirm yes, call propose_welcome_questionnaire_answer({ approvePending: true }).${pendingNote}`;
  }
  if (state.step === 'english_level') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE IN CHARLA — Step: PRELIMINARY ENGLISH LEVEL. Ask ONLY: "«¿Cómo dominas el inglés?»" Valid options (EXACTLY these 4, NEVER mention A1–C2 or "No estoy seguro", NO extra explanations): ${optList}. As soon as they answer, call propose_welcome_questionnaire_answer({ englishLevel: <ID>, approvePending: true }) immediately.${pendingNote}`;
  }
  if (state.step === 'review_approval') {
    return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE IN CHARLA — Final Step: REVIEW & APPROVAL. Briefly invite the user to review their profile summary on screen and confirm ("Ok, guarda mis datos") so we can save it. Only call propose_welcome_questionnaire_answer({ approveAll: true }) after they explicitly approve.`;
  }

  return `${strictProfileBoundary}${confirmedSummary} ACTIVE WELCOME QUESTIONNAIRE IN CHARLA — Current Step: ${state.step}. Valid options (ONLY mention these): ${optList}. Briefly describe ONLY these allowed options aloud and tell the user they can say which one fits best and you will choose it for them. As soon as they answer, call propose_welcome_questionnaire_answer with the matching option ID AND approvePending: true.${pendingNote}`;
}
