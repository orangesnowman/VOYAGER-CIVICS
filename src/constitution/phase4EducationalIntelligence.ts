/**
 * VOYAGER CONSTITUTION — Phase 4: Educational Intelligence (Revision v0.4)
 * Ratified: December 11, 2026 by Federico Sandoval (Owner of USA Voyager)
 *
 * Pure, deterministic, server-safe educational intelligence module (zero Vite asset imports).
 * Covers Sections 4.1 through 4.7 and Visual Educational Resource Restrictions:
 *  - 4.1 Continuous Multidimensional Proficiency Profile (CEFR A1-C2, 4 independent skills,
 *        grammar/vocabulary/pronunciation difficulty tracking, zero fabricated scores)
 *  - 4.2 Educational Memory and Continuity (student-owned across teacher changes, privacy,
 *        retention caps, deletion rights, anti-indiscriminate-transcript-dump safeguard)
 *  - 4.3 Dynamic Adaptive Study Plans (advancement on mastery, reinforcement on persistent
 *        difficulty, strict protection of teacher-assigned activities and objectives)
 *  - 4.4 Intelligent Educational Content Generation (5-dimension personalization, immutable
 *        pedagogical objective, progressive difficulty calibration)
 *  - 4.5 Intelligent Assessment and Examinations (Diagnostic, Formative, Summative; transparent
 *        criteria; mistake explanations; reinforcement; teacher criteria & revision history;
 *        zero fabricated scores)
 *  - 4.6 Motivation and Study Habits (achievement recognition, attainable goals, consistent
 *        habits, supportive response to low confidence, zero guilt/manipulation; maximize
 *        learning, not consumption of hours)
 *  - 4.7 Continuous Methodological Adaptation (strategy effectiveness tracking, automatic
 *        pivots across explanations/examples/analogies/exercises/simulations, zero fixed
 *        learning-style labels — "Voyager adapts to the student, not the student to Voyager")
 *  - Visual Educational Resource Restrictions (preserve lesson thumbnails; support authorized
 *        human-teacher supplementary materials; defer AI instructional visual generation)
 */

import type {
  AgeTier,
  CallerAuthority,
  CefrLevel,
  ContextDomain,
  SkillModality,
  UiLanguage,
} from './types.js';
import {
  authorizeTeacherPedagogicalAction,
  normalizeFunctionalRole,
  type ActivityOriginCategory,
  type PersonalizedActivityItem,
} from './phase3Authority.js';

// ─────────────────────────────────────────────────────────────────────────────
// 4.1 — CONTINUOUS MULTIDIMENSIONAL PROFICIENCY PROFILE
// ─────────────────────────────────────────────────────────────────────────────

export type SkillEstimateStatus = 'verified' | 'provisional' | 'unassessed';

export interface ModalityProficiencyEvidence {
  modality: SkillModality;
  status: SkillEstimateStatus;
  cefr: CefrLevel | null;
  score: number | null; // 0-100 ONLY when demonstrated; null when unassessed
  observationsCount: number;
  lastUpdatedAt: string | null;
}

export interface SpecificLanguageDifficulties {
  grammar: string[];
  vocabulary: string[];
  pronunciation: string[];
}

export interface MultidimensionalProficiencyProfile {
  studentId: string;
  overallCefr: CefrLevel | 'unassessed';
  hasDemonstratedEvidence: boolean;
  skills: Record<SkillModality, ModalityProficiencyEvidence>;
  difficulties: SpecificLanguageDifficulties;
  updatedAt: string;
}

export interface DemonstratedSkillObservation {
  modality: SkillModality;
  score: number; // 0-100 observed score
  cefr?: CefrLevel;
  grammarDifficulties?: string[];
  vocabularyDifficulties?: string[];
  pronunciationDifficulties?: string[];
  /** Number of substantive learner turns/items backing this observation. */
  substantiveEvidenceCount: number;
}

const CEFR_ORDER: readonly CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

export function scoreToEstimatedCefr(score: number, currentCefr?: CefrLevel | null): CefrLevel {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  if (currentCefr) {
    const idx = CEFR_ORDER.indexOf(currentCefr);
    if (clamped >= 90 && idx < CEFR_ORDER.length - 1) return CEFR_ORDER[idx + 1];
    if (clamped < 55 && idx > 0) return CEFR_ORDER[idx - 1];
    return currentCefr;
  }
  if (clamped >= 92) return 'C1';
  if (clamped >= 80) return 'B2';
  if (clamped >= 68) return 'B1';
  if (clamped >= 50) return 'A2';
  return 'A1';
}

export function createEmptyMultidimensionalProfile(studentId: string): MultidimensionalProficiencyProfile {
  const emptyModality = (modality: SkillModality): ModalityProficiencyEvidence => ({
    modality,
    status: 'unassessed',
    cefr: null,
    score: null,
    observationsCount: 0,
    lastUpdatedAt: null,
  });

  return {
    studentId,
    overallCefr: 'unassessed',
    hasDemonstratedEvidence: false,
    skills: {
      listening: emptyModality('listening'),
      speaking: emptyModality('speaking'),
      reading: emptyModality('reading'),
      writing: emptyModality('writing'),
    },
    difficulties: {
      grammar: [],
      vocabulary: [],
      pronunciation: [],
    },
    updatedAt: new Date().toISOString(),
  };
}

function mergeUniqueStrings(existing: readonly string[], incoming: readonly string[] = [], limit = 25): string[] {
  const seen = new Set(existing.map((s) => s.trim()).filter(Boolean));
  for (const item of incoming) {
    const clean = item.trim();
    if (clean && clean.length <= 160) {
      seen.add(clean);
    }
  }
  return Array.from(seen).slice(-limit);
}

/**
 * Section 4.1: Updates the multidimensional CEFR A1-C2 profile strictly from demonstrated
 * performance. Rejects zero-evidence updates so scores or CEFR estimates are NEVER fabricated.
 */
export function updateMultidimensionalProfileFromPerformance(
  profile: MultidimensionalProficiencyProfile,
  observation: DemonstratedSkillObservation
): { updated: boolean; reason: string; profile: MultidimensionalProficiencyProfile } {
  if (
    !Number.isFinite(observation.substantiveEvidenceCount) ||
    observation.substantiveEvidenceCount <= 0
  ) {
    return {
      updated: false,
      reason: 'INSUFFICIENT_OBSERVABLE_EVIDENCE_NO_FABRICATION',
      profile,
    };
  }
  if (!Number.isFinite(observation.score) || observation.score < 0 || observation.score > 100) {
    return {
      updated: false,
      reason: 'INVALID_OBSERVED_SCORE',
      profile,
    };
  }

  const now = new Date().toISOString();
  const prevSkill = profile.skills[observation.modality];
  const roundedScore = Math.round(observation.score);
  const totalObs = prevSkill.observationsCount + observation.substantiveEvidenceCount;
  const blendedScore =
    prevSkill.score !== null && prevSkill.observationsCount > 0
      ? Math.round(prevSkill.score * 0.4 + roundedScore * 0.6)
      : roundedScore;
  const resolvedCefr = observation.cefr ?? scoreToEstimatedCefr(blendedScore, prevSkill.cefr);
  const nextStatus: SkillEstimateStatus = totalObs >= 3 ? 'verified' : 'provisional';

  const nextSkills: Record<SkillModality, ModalityProficiencyEvidence> = {
    ...profile.skills,
    [observation.modality]: {
      modality: observation.modality,
      status: nextStatus,
      cefr: resolvedCefr,
      score: blendedScore,
      observationsCount: totalObs,
      lastUpdatedAt: now,
    },
  };

  // Compute overall CEFR ONLY from modalities that actually have observed CEFR estimates
  const observedCefrs = (Object.values(nextSkills) as ModalityProficiencyEvidence[])
    .map((s) => s.cefr)
    .filter((c): c is CefrLevel => c !== null);

  let overallCefr: CefrLevel | 'unassessed' = 'unassessed';
  if (observedCefrs.length > 0) {
    const avgIdx = Math.round(
      observedCefrs.reduce((sum, c) => sum + CEFR_ORDER.indexOf(c), 0) / observedCefrs.length
    );
    overallCefr = CEFR_ORDER[Math.max(0, Math.min(CEFR_ORDER.length - 1, avgIdx))];
  }

  return {
    updated: true,
    reason: 'PROFILE_UPDATED_FROM_DEMONSTRATED_PERFORMANCE',
    profile: {
      ...profile,
      overallCefr,
      hasDemonstratedEvidence: true,
      skills: nextSkills,
      difficulties: {
        grammar: mergeUniqueStrings(profile.difficulties.grammar, observation.grammarDifficulties),
        vocabulary: mergeUniqueStrings(
          profile.difficulties.vocabulary,
          observation.vocabularyDifficulties
        ),
        pronunciation: mergeUniqueStrings(
          profile.difficulties.pronunciation,
          observation.pronunciationDifficulties
        ),
      },
      updatedAt: now,
    },
  };
}

export function recommendNextFocusFromProfile(
  profile: MultidimensionalProficiencyProfile
): {
  unassessedModalities: SkillModality[];
  prioritySkill: SkillModality | null;
  recommendations: string[];
} {
  const modalities: SkillModality[] = ['listening', 'speaking', 'reading', 'writing'];
  const unassessedModalities = modalities.filter((m) => profile.skills[m].status === 'unassessed');
  const assessed = modalities
    .map((m) => profile.skills[m])
    .filter((s) => s.status !== 'unassessed' && s.score !== null)
    .sort((a, b) => (a.score ?? 100) - (b.score ?? 100));

  const prioritySkill = assessed.length > 0 ? assessed[0].modality : unassessedModalities[0] ?? null;
  const recommendations: string[] = [];

  if (unassessedModalities.length > 0) {
    recommendations.push(
      `Collect diagnostic baseline evidence for unassessed skills: ${unassessedModalities.join(', ')}.`
    );
  }
  if (assessed.length > 0 && assessed[0].score !== null && assessed[0].score < 75) {
    recommendations.push(
      `Reinforce ${assessed[0].modality} (${assessed[0].score}% observed) with scaffolded practical exercises.`
    );
  }
  if (profile.difficulties.grammar.length > 0) {
    recommendations.push(`Target grammar focus: ${profile.difficulties.grammar.slice(0, 2).join('; ')}.`);
  }
  if (profile.difficulties.vocabulary.length > 0) {
    recommendations.push(
      `Revisit active vocabulary through spaced retrieval: ${profile.difficulties.vocabulary.slice(0, 3).join(', ')}.`
    );
  }
  if (profile.difficulties.pronunciation.length > 0) {
    recommendations.push(
      `Practice intelligibility & clarity drills: ${profile.difficulties.pronunciation.slice(0, 2).join('; ')}.`
    );
  }
  if (recommendations.length === 0) {
    recommendations.push('Continue balanced voice-first communication practice aligned with learner goals.');
  }

  return { unassessedModalities, prioritySkill, recommendations };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4.2 — EDUCATIONAL MEMORY AND CONTINUITY (STUDENT-OWNED, PRIVACY-BOUND)
// ─────────────────────────────────────────────────────────────────────────────

export interface StructuredEducationalMemory {
  studentId: string;
  /** Phase 4.2: Continuity always follows the student across teacher changes. */
  continuityOwner: 'STUDENT';
  demonstratedMastery: string[];
  recurringDifficulties: string[];
  effectiveMethodologies: string[];
  personalAndProfessionalInterests: string[];
  educationalObjectives: string[];
  learningPreferences: string[];
  assessmentHighlights: Array<{
    assessmentId: string;
    category: AssessmentCategory;
    summary: string;
    date: string;
  }>;
  achievements: string[];
  pedagogicalHistory: Array<{
    date: string;
    summary: string;
    teacherId?: string | null;
  }>;
  retentionPolicy: {
    maxHistorySummaries: number;
    rawTranscriptsStored: false;
  };
  updatedAt: string;
}

export const MAX_PEDAGOGICAL_SUMMARY_CHARS = 320;
export const MAX_PEDAGOGICAL_HISTORY_ENTRIES = 25;

export function createEmptyEducationalMemory(studentId: string): StructuredEducationalMemory {
  return {
    studentId,
    continuityOwner: 'STUDENT',
    demonstratedMastery: [],
    recurringDifficulties: [],
    effectiveMethodologies: [],
    personalAndProfessionalInterests: [],
    educationalObjectives: [],
    learningPreferences: [],
    assessmentHighlights: [],
    achievements: [],
    pedagogicalHistory: [],
    retentionPolicy: {
      maxHistorySummaries: MAX_PEDAGOGICAL_HISTORY_ENTRIES,
      rawTranscriptsStored: false,
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Section 4.2: Sanitizes a pedagogical summary so educational memory NEVER becomes
 * indiscriminate raw conversation transcript storage.
 */
export function sanitizePedagogicalSummary(rawText: string): { accepted: boolean; summary: string; reason: string } {
  const cleaned = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length < 6) {
    return { accepted: false, summary: '', reason: 'EMPTY_SUMMARY' };
  }
  // Reject multi-turn raw conversation transcript dumps (e.g. "User: ... Assistant: ... User: ...")
  const transcriptTurnMatches = cleaned.match(/\b(user|student|voyager|assistant|tutor)\s*:/gi);
  if (transcriptTurnMatches && transcriptTurnMatches.length >= 3) {
    return {
      accepted: false,
      summary: '',
      reason: 'INDISCRIMINATE_RAW_TRANSCRIPT_REJECTED',
    };
  }
  const bounded =
    cleaned.length > MAX_PEDAGOGICAL_SUMMARY_CHARS
      ? `${cleaned.slice(0, MAX_PEDAGOGICAL_SUMMARY_CHARS - 1).trim()}…`
      : cleaned;
  return { accepted: true, summary: bounded, reason: 'PEDAGOGICAL_SUMMARY_ACCEPTED' };
}

/**
 * Section 4.2: Enforces student ownership & authorized read/delete access to educational memory
 * while preserving full continuity when a student switches teachers.
 */
export function authorizeEducationalMemoryAccess(params: {
  caller: CallerAuthority;
  targetStudentId: string;
  action: 'read' | 'update' | 'delete';
  assignedStudentIds?: readonly string[];
  targetInstitutionId?: string | null;
}): { allowed: boolean; reason: string } {
  const { caller, targetStudentId, action, assignedStudentIds = [], targetInstitutionId = null } = params;
  const role = normalizeFunctionalRole(caller);
  if (caller.isGuest || !caller.uid) {
    return { allowed: false, reason: 'AUTHENTICATION_REQUIRED' };
  }
  // Student always holds full read/update/deletion rights over their own educational memory
  if (caller.uid === targetStudentId) {
    return { allowed: true, reason: 'STUDENT_OWN_MEMORY_AUTHORIZED' };
  }
  if (role === 'SUPER_ADMIN') {
    return { allowed: true, reason: 'SUPER_ADMIN_MEMORY_AUTHORIZED' };
  }
  // Only student or Super Admin may permanently delete a student's educational memory
  if (action === 'delete') {
    return { allowed: false, reason: 'DELETION_RESTRICTED_TO_STUDENT_OR_SUPER_ADMIN' };
  }
  if (role === 'INSTITUTIONAL_ADMIN') {
    if (caller.institutionId && targetInstitutionId && caller.institutionId === targetInstitutionId) {
      return { allowed: true, reason: 'INSTITUTIONAL_ADMIN_MEMORY_AUTHORIZED' };
    }
    return { allowed: false, reason: 'CROSS_INSTITUTION_MEMORY_DENIED' };
  }
  if (role === 'TEACHER') {
    const merged = new Set([...assignedStudentIds, ...(caller.assignedStudentIds ?? [])]);
    if (merged.has(targetStudentId)) {
      return { allowed: true, reason: 'ASSIGNED_TEACHER_MEMORY_AUTHORIZED' };
    }
    return { allowed: false, reason: 'UNASSIGNED_TEACHER_MEMORY_DENIED' };
  }
  return { allowed: false, reason: 'UNAUTHORIZED_MEMORY_ACCESS' };
}

/**
 * Section 4.2: Demonstrates that transferring a student from Teacher A to Teacher B
 * preserves 100% of student-owned educational memory without losing pedagogical continuity.
 */
export function transferStudentTeacherContinuity(
  memory: StructuredEducationalMemory,
  previousTeacherId: string | null,
  newTeacherId: string
): StructuredEducationalMemory {
  const note = previousTeacherId
    ? `Teacher continuity transition: assigned instructor updated (${previousTeacherId} -> ${newTeacherId}); student educational record preserved intact.`
    : `Teacher assigned (${newTeacherId}); student educational record linked with continuity preserved.`;
  return {
    ...memory,
    continuityOwner: 'STUDENT',
    pedagogicalHistory: [
      ...memory.pedagogicalHistory,
      { date: new Date().toISOString(), summary: note, teacherId: newTeacherId },
    ].slice(-MAX_PEDAGOGICAL_HISTORY_ENTRIES),
    updatedAt: new Date().toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4.3 — DYNAMIC ADAPTIVE STUDY PLANS (WITH TEACHER ASSIGNMENT PROTECTION)
// ─────────────────────────────────────────────────────────────────────────────

export type StudyPlanAdaptationDecision = 'ADVANCE' | 'REINFORCE' | 'MAINTAIN_AND_CALIBRATE';

export interface AdaptiveStudyPlanUpdate {
  decision: StudyPlanAdaptationDecision;
  recommendedTargetCefr: CefrLevel;
  preservedTeacherActivities: PersonalizedActivityItem[];
  adaptedIndependentActivities: PersonalizedActivityItem[];
  teacherPlanProposals: string[];
  rationale: string;
}

/**
 * Section 4.3: Dynamically adapts a study plan from demonstrated performance:
 * - Advances when consistent mastery (>= 85% across >= 2 verified assessments) is shown
 * - Recommends reinforcement when difficulties persist (< 70% or recurring difficulties)
 * - NEVER unilaterally removes or replaces teacher-assigned activities or objectives
 * - Preserves student choice and proposes optional adjustments to teacher-directed plans
 */
export function adaptStudyPlanWithTeacherProtection(params: {
  currentCefr: CefrLevel;
  existingActivities: readonly PersonalizedActivityItem[];
  recentVerifiedScores: readonly number[];
  recurringDifficulties: readonly string[];
  studentInterests: readonly string[];
}): AdaptiveStudyPlanUpdate {
  const { currentCefr, existingActivities, recentVerifiedScores, recurringDifficulties, studentInterests } =
    params;

  // Strictly preserve ALL teacher-assigned activities and their original educational objectives
  const preservedTeacherActivities = existingActivities
    .filter((a) => a.category === 'teacher_assigned')
    .map((a) => ({ ...a, educationalObjective: a.educationalObjective }));

  const independentActivities = existingActivities.filter(
    (a) => a.category !== 'teacher_assigned'
  );

  const validScores = recentVerifiedScores.filter((s) => Number.isFinite(s) && s >= 0 && s <= 100);
  const avgScore =
    validScores.length > 0
      ? Math.round(validScores.reduce((acc, s) => acc + s, 0) / validScores.length)
      : null;

  const currentIdx = CEFR_ORDER.indexOf(currentCefr);
  let decision: StudyPlanAdaptationDecision = 'MAINTAIN_AND_CALIBRATE';
  let recommendedTargetCefr: CefrLevel = currentCefr;
  const teacherPlanProposals: string[] = [];
  let rationale = '';

  if (avgScore !== null && validScores.length >= 2 && avgScore >= 85 && recurringDifficulties.length === 0) {
    decision = 'ADVANCE';
    recommendedTargetCefr =
      currentIdx < CEFR_ORDER.length - 1 ? CEFR_ORDER[currentIdx + 1] : currentCefr;
    rationale = `Consistent mastery demonstrated (${avgScore}% average across ${validScores.length} verified assessments). Ready to advance toward CEFR ${recommendedTargetCefr}.`;
    if (preservedTeacherActivities.length > 0) {
      teacherPlanProposals.push(
        `Proposal for teacher review: Student averaged ${avgScore}% — consider unlocking CEFR ${recommendedTargetCefr} challenge extensions alongside current assignments.`
      );
    }
  } else if ((avgScore !== null && avgScore < 70) || recurringDifficulties.length >= 2) {
    decision = 'REINFORCE';
    recommendedTargetCefr = currentCefr;
    rationale = `Reinforcement recommended based on ${
      avgScore !== null ? `observed average (${avgScore}%)` : 'persistent difficulties'
    }${recurringDifficulties.length > 0 ? ` in: ${recurringDifficulties.slice(0, 3).join('; ')}` : ''}.`;
    if (preservedTeacherActivities.length > 0) {
      teacherPlanProposals.push(
        `Proposal for teacher review: Add scaffolded reinforcement before advancing past CEFR ${currentCefr}; all existing teacher assignments remain untouched.`
      );
    }
  } else {
    rationale = `Steady progress at CEFR ${currentCefr}. Continue personalized independent practice while preserving student choice and teacher assignments.`;
  }

  const primaryInterest = studentInterests.find((i) => i.trim().length > 0)?.trim();
  const adaptedIndependentActivities = independentActivities.map((act) => ({
    ...act,
    personalizedTheme: act.personalizedTheme || primaryInterest || act.personalizedTheme,
  }));

  return {
    decision,
    recommendedTargetCefr,
    preservedTeacherActivities,
    adaptedIndependentActivities,
    teacherPlanProposals,
    rationale,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4.4 — INTELLIGENT EDUCATIONAL CONTENT GENERATION
// ─────────────────────────────────────────────────────────────────────────────

export type GeneratedContentKind = 'lesson' | 'exercise' | 'conversation' | 'simulation';
export type DifficultyCalibration = 'scaffolded_step_down' | 'calibrated_optimal' | 'progressive_step_up';

export interface PersonalizedContentRequest {
  kind: GeneratedContentKind;
  pedagogicalObjective: string;
  cefrLevel: CefrLevel;
  ageTier: AgeTier;
  interests: string[];
  specificDifficulties: string[];
  learningGoal: string;
  recentSuccessRate?: number | null; // 0-100
}

export interface PersonalizedContentBlueprint {
  kind: GeneratedContentKind;
  /** Strictly preserved from the original request (Phase 4.4). */
  pedagogicalObjective: string;
  targetCefr: CefrLevel;
  ageAppropriateRegister: string;
  difficultyCalibration: DifficultyCalibration;
  personalizedContext: string;
  targetedDifficulties: string[];
  alignedLearningGoal: string;
  antiFrustrationOrBoredomRule: string;
}

/**
 * Section 4.4: Produces a deterministic personalized educational content blueprint across
 * all 5 dimensions while strictly preserving the original pedagogical objective and
 * progressively calibrating difficulty to avoid frustration or boredom.
 */
export function buildPersonalizedContentBlueprint(
  req: PersonalizedContentRequest
): PersonalizedContentBlueprint {
  let difficultyCalibration: DifficultyCalibration = 'calibrated_optimal';
  let antiFrustrationOrBoredomRule =
    'Keep challenge right inside the learner’s achievable growth zone with clear modeling.';

  if (typeof req.recentSuccessRate === 'number' && Number.isFinite(req.recentSuccessRate)) {
    if (req.recentSuccessRate < 65) {
      difficultyCalibration = 'scaffolded_step_down';
      antiFrustrationOrBoredomRule =
        'Reduce friction with shorter prompts, concrete sentence frames, and encouraging scaffolding to prevent frustration.';
    } else if (req.recentSuccessRate >= 88) {
      difficultyCalibration = 'progressive_step_up';
      antiFrustrationOrBoredomRule =
        'Introduce natural follow-ups, richer nuance, and spontaneous phrasing to prevent boredom.';
    }
  }

  const ageRegisterMap: Record<AgeTier, string> = {
    CHILD: 'Playful, clear, encouraging child-friendly vocabulary and imaginative real-life situations',
    TEEN: 'Relatable, respectful teen-appropriate tone with practical everyday or school contexts',
    ADULT: 'Natural, practical adult professional or everyday editorial register',
    UNKNOWN: 'Neutral, respectful, minor-safe educational register',
  };

  const contextTheme =
    req.interests.filter((i) => i.trim()).slice(0, 2).join(' & ') || 'everyday American life';

  return {
    kind: req.kind,
    pedagogicalObjective: req.pedagogicalObjective.trim(),
    targetCefr: req.cefrLevel,
    ageAppropriateRegister: ageRegisterMap[req.ageTier],
    difficultyCalibration,
    personalizedContext: `Contextualized around learner interests (${contextTheme}) while preserving the exact pedagogical objective.`,
    targetedDifficulties: req.specificDifficulties.filter(Boolean).slice(0, 4),
    alignedLearningGoal: req.learningGoal.trim() || 'Practical American English communication',
    antiFrustrationOrBoredomRule,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4.5 — INTELLIGENT ASSESSMENT AND EXAMINATIONS
// ─────────────────────────────────────────────────────────────────────────────

export type AssessmentCategory = 'diagnostic' | 'formative' | 'summative';

export const CANONICAL_ASSESSMENT_CATEGORIES: readonly AssessmentCategory[] = [
  'diagnostic',
  'formative',
  'summative',
] as const;

export interface AssessmentCriterion {
  id: string;
  label: string;
  weightPercent: number; // Sum must equal 100
  definedBy: 'voyager_default' | 'teacher_custom';
}

export interface PersonalizedExamSpecification {
  examId: string;
  category: AssessmentCategory;
  targetCefr: CefrLevel;
  studentId: string;
  title: string;
  pedagogicalObjective: string;
  criteria: AssessmentCriterion[];
  teacherDefinedCriteria: boolean;
  minimumObservableResponses: number;
  zeroFabricationPolicy: 'STRICT_EVIDENCE_ONLY';
}

export function buildPersonalizedExamSpecification(params: {
  studentId: string;
  category: AssessmentCategory;
  targetCefr: CefrLevel;
  title: string;
  pedagogicalObjective: string;
  customCriteria?: AssessmentCriterion[];
  criteriaAuthorCaller?: CallerAuthority;
  assignedStudentIds?: readonly string[];
}): { allowed: boolean; reason: string; exam: PersonalizedExamSpecification | null } {
  let criteria: AssessmentCriterion[] = [
    { id: 'objective', label: 'Objective Completion', weightPercent: 25, definedBy: 'voyager_default' },
    { id: 'fluency', label: 'Fluency & Clarity', weightPercent: 20, definedBy: 'voyager_default' },
    { id: 'grammar', label: 'Grammar Accuracy', weightPercent: 20, definedBy: 'voyager_default' },
    { id: 'vocabulary', label: 'Vocabulary Range', weightPercent: 15, definedBy: 'voyager_default' },
    { id: 'comprehension', label: 'Comprehension', weightPercent: 15, definedBy: 'voyager_default' },
    { id: 'pronunciation', label: 'Intelligibility & Pronunciation', weightPercent: 5, definedBy: 'voyager_default' },
  ];
  let teacherDefinedCriteria = false;

  if (params.customCriteria && params.customCriteria.length > 0) {
    if (!params.criteriaAuthorCaller) {
      return { allowed: false, reason: 'TEACHER_AUTHORIZATION_REQUIRED_FOR_CUSTOM_CRITERIA', exam: null };
    }
    const auth = authorizeTeacherPedagogicalAction({
      caller: params.criteriaAuthorCaller,
      capability: 'exam',
      targetStudentId: params.studentId,
      assignedStudentIds: params.assignedStudentIds,
    });
    if (!auth.allowed) {
      return { allowed: false, reason: auth.reason, exam: null };
    }
    const weightSum = params.customCriteria.reduce((acc, c) => acc + c.weightPercent, 0);
    if (Math.round(weightSum) !== 100) {
      return { allowed: false, reason: 'CRITERIA_WEIGHTS_MUST_SUM_TO_100', exam: null };
    }
    criteria = params.customCriteria.map((c) => ({ ...c, definedBy: 'teacher_custom' }));
    teacherDefinedCriteria = true;
  }

  return {
    allowed: true,
    reason: 'EXAM_SPECIFICATION_READY',
    exam: {
      examId: `exam_${params.category}_${Date.now()}`,
      category: params.category,
      targetCefr: params.targetCefr,
      studentId: params.studentId,
      title: params.title.trim(),
      pedagogicalObjective: params.pedagogicalObjective.trim(),
      criteria,
      teacherDefinedCriteria,
      minimumObservableResponses: params.category === 'summative' ? 4 : 3,
      zeroFabricationPolicy: 'STRICT_EVIDENCE_ONLY',
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4.6 — MOTIVATION AND STUDY HABITS (ANTI-GUILT & ANTI-MANIPULATION GUARD)
// ─────────────────────────────────────────────────────────────────────────────

export const MOTIVATION_CORE_PRINCIPLE =
  'The objective is to maximize learning, not the consumption of hours.' as const;

const MANIPULATIVE_OR_GUILT_PATTERNS: readonly RegExp[] = [
  /you('re| are) going to lose your streak/i,
  /don't disappoint/i,
  /shame on|you should feel guilty|feel bad for skipping/i,
  /if you don't practice now you'll fail/i,
  /vas a perder tu racha si no/i,
  /qué decepción|deberías sentirte mal|culpa por no estudiar/i,
  /buy more hours now|consume more hours/i,
] as const;

export function validateMotivationalMessage(message: string): {
  compliant: boolean;
  violations: string[];
} {
  const violations: string[] = [];
  for (const pattern of MANIPULATIVE_OR_GUILT_PATTERNS) {
    if (pattern.test(message)) {
      violations.push(`Matched prohibited guilt/pressure pattern: ${pattern.source}`);
    }
  }
  return {
    compliant: violations.length === 0,
    violations,
  };
}

export function buildSupportiveHabitGuidance(params: {
  recentAchievements: string[];
  lowConfidenceDetected?: boolean;
  daysSinceLastPractice?: number;
  selectedLang: UiLanguage;
}): { message: string; recommendedNextStep: string; compliant: boolean } {
  const isEn = params.selectedLang === 'EN';
  const achievement = params.recentAchievements[0];
  let message = '';
  let recommendedNextStep = '';

  if (params.lowConfidenceDetected) {
    message = isEn
      ? `Making steady progress takes patience, and every attempt builds real fluency.${achievement ? ` Remember your recent win: ${achievement}.` : ''} Let's take one relaxed, attainable step together at your pace.`
      : `Avanzar con solidez toma paciencia y cada intento construye fluidez real.${achievement ? ` Recuerda tu logro reciente: ${achievement}.` : ''} Demos un paso tranquilo y alcanzable juntos, a tu propio ritmo.`;
    recommendedNextStep = isEn
      ? 'Start with a short 5-minute guided warm-up on a familiar interest.'
      : 'Comienza con un breve calentamiento guiado de 5 minutos sobre un tema de tu interés.';
  } else if ((params.daysSinceLastPractice ?? 0) >= 3) {
    message = isEn
      ? `Welcome back! Whenever you are ready, a focused short review helps lock in what you already learned—quality practice matters far more than long hours.`
      : `¡Qué gusto tenerte de vuelta! Cuando estés listo, un repaso corto y enfocado ayuda a afianzar lo aprendido: la calidad del aprendizaje importa mucho más que acumular horas.`;
    recommendedNextStep = isEn
      ? 'Revisit 3 spaced-retrieval vocabulary items from your last session.'
      : 'Repasa 3 palabras de recuperación espaciada de tu última sesión.';
  } else {
    message = isEn
      ? `${achievement ? `Great milestone: ${achievement}! ` : ''}Your consistent study habit is building lasting confidence. Let's focus on one clear, attainable objective today.`
      : `${achievement ? `¡Excelente logro: ${achievement}! ` : ''}Tu constancia está construyendo confianza duradera. Enfoquémonos hoy en un objetivo claro y alcanzable.`;
    recommendedNextStep = isEn
      ? 'Complete one targeted 10-minute speaking practice and quick review.'
      : 'Completa una práctica oral enfocada de 10 minutos con un repaso breve.';
  }

  const check = validateMotivationalMessage(message);
  return { message, recommendedNextStep, compliant: check.compliant };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4.7 — CONTINUOUS METHODOLOGICAL ADAPTATION (NO FIXED LEARNING-STYLE LABELS)
// ─────────────────────────────────────────────────────────────────────────────

export type TeachingStrategyKind =
  | 'direct_explanation'
  | 'concrete_examples'
  | 'relatable_analogy'
  | 'guided_practical_exercise'
  | 'real_world_simulation';

export const CANONICAL_TEACHING_STRATEGIES: readonly TeachingStrategyKind[] = [
  'direct_explanation',
  'concrete_examples',
  'relatable_analogy',
  'guided_practical_exercise',
  'real_world_simulation',
] as const;

export const METHODOLOGICAL_ADAPTATION_PRINCIPLE =
  'Voyager adapts to the student, not the student to Voyager.' as const;

export interface StrategyOutcomeRecord {
  strategy: TeachingStrategyKind;
  outcome: 'effective' | 'neutral' | 'ineffective';
  topic: string;
  recordedAt: string;
}

/**
 * Section 4.7: Selects the next teaching strategy dynamically from observed effectiveness
 * without ever classifying learners into fixed learning-style labels.
 * When the current strategy is ineffective, pivots immediately to an untried alternative.
 */
export function selectNextTeachingStrategy(
  history: readonly StrategyOutcomeRecord[],
  currentStrategy: TeachingStrategyKind
): {
  nextStrategy: TeachingStrategyKind;
  pivoted: boolean;
  rationale: string;
} {
  const recentForCurrent = [...history]
    .reverse()
    .find((h) => h.strategy === currentStrategy);

  if (!recentForCurrent || recentForCurrent.outcome === 'effective') {
    return {
      nextStrategy: currentStrategy,
      pivoted: false,
      rationale: `Strategy "${currentStrategy}" remains effective based on observed results.`,
    };
  }

  // Prefer previously proven effective strategies for this student, otherwise rotate to next alternative
  const provenEffective = [...history]
    .reverse()
    .find((h) => h.outcome === 'effective' && h.strategy !== currentStrategy)?.strategy;

  if (provenEffective) {
    return {
      nextStrategy: provenEffective,
      pivoted: true,
      rationale: `Pivoting from "${currentStrategy}" (${recentForCurrent.outcome}) to previously effective strategy "${provenEffective}".`,
    };
  }

  const ineffectiveSet = new Set(
    history.filter((h) => h.outcome === 'ineffective').map((h) => h.strategy)
  );
  const nextUntried =
    CANONICAL_TEACHING_STRATEGIES.find((s) => s !== currentStrategy && !ineffectiveSet.has(s)) ??
    CANONICAL_TEACHING_STRATEGIES[
      (CANONICAL_TEACHING_STRATEGIES.indexOf(currentStrategy) + 1) %
        CANONICAL_TEACHING_STRATEGIES.length
    ];

  return {
    nextStrategy: nextUntried,
    pivoted: true,
    rationale: `Pivoting from "${currentStrategy}" (${recentForCurrent.outcome}) to alternative strategy "${nextUntried}" — ${METHODOLOGICAL_ADAPTATION_PRINCIPLE}`,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// VISUAL EDUCATIONAL RESOURCES — EXPLICIT SCOPE RESTRICTION
// ─────────────────────────────────────────────────────────────────────────────

export type TeacherSupplementaryMaterialKind =
  | 'photograph'
  | 'illustration'
  | 'video'
  | 'diagram'
  | 'document'
  | 'other_educational_resource';

export interface TeacherSupplementaryMaterial {
  id: string;
  kind: TeacherSupplementaryMaterialKind;
  title: string;
  urlOrRef: string;
  mimeType?: string;
  uploadedByTeacherUid: string;
  uploadedAt: string;
  notes?: string;
}

export const VISUAL_EDUCATIONAL_RESOURCE_POLICY = {
  lessonThumbnailsPreserved: true,
  lessonThumbnailsDistinctFromInstructionalVisuals: true,
  humanTeacherSupplementaryMaterialsAllowed: true,
  allowedTeacherMaterialKinds: [
    'photograph',
    'illustration',
    'video',
    'diagram',
    'document',
    'other_educational_resource',
  ] as readonly TeacherSupplementaryMaterialKind[],
  aiInstructionalVisualGenerationStatus: 'DEFERRED_BY_OWNER' as const,
  aiInstructionalVisualGenerationAllowed: false as const,
} as const;

const SAFE_MATERIAL_URL_REGEX = /^(https:\/\/|\/assets\/|gs:\/\/)/i;

/**
 * Validates that a human-teacher supplementary material attachment is authorized,
 * uses a safe scheme (no javascript:/data: HTML injection), and is cleanly typed.
 */
export function validateTeacherSupplementaryMaterial(params: {
  caller: CallerAuthority;
  targetStudentId: string;
  assignedStudentIds?: readonly string[];
  material: Omit<TeacherSupplementaryMaterial, 'id' | 'uploadedAt' | 'uploadedByTeacherUid'>;
}): { allowed: boolean; reason: string; material: TeacherSupplementaryMaterial | null } {
  const auth = authorizeTeacherPedagogicalAction({
    caller: params.caller,
    capability: 'generate_materials',
    targetStudentId: params.targetStudentId,
    assignedStudentIds: params.assignedStudentIds,
  });
  if (!auth.allowed) {
    return { allowed: false, reason: auth.reason, material: null };
  }
  const title = String(params.material.title || '').trim();
  const urlOrRef = String(params.material.urlOrRef || '').trim();
  if (!title || title.length > 160) {
    return { allowed: false, reason: 'INVALID_MATERIAL_TITLE', material: null };
  }
  if (!SAFE_MATERIAL_URL_REGEX.test(urlOrRef)) {
    return { allowed: false, reason: 'UNSAFE_MATERIAL_URL_SCHEME', material: null };
  }
  if (
    !VISUAL_EDUCATIONAL_RESOURCE_POLICY.allowedTeacherMaterialKinds.includes(params.material.kind)
  ) {
    return { allowed: false, reason: 'UNSUPPORTED_MATERIAL_KIND', material: null };
  }

  return {
    allowed: true,
    reason: 'TEACHER_SUPPLEMENTARY_MATERIAL_VALIDATED',
    material: {
      id: `mat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      kind: params.material.kind,
      title,
      urlOrRef,
      mimeType: params.material.mimeType,
      uploadedByTeacherUid: params.caller.uid!,
      uploadedAt: new Date().toISOString(),
      notes: params.material.notes?.trim(),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPILED SYSTEM PROMPT INTEGRATION (PHASE 4 DIRECTIVES)
// ─────────────────────────────────────────────────────────────────────────────

export function buildPhase4EducationalIntelligenceInstruction(params: {
  effectiveDomain: ContextDomain;
  selectedLang: UiLanguage;
}): string {
  const { effectiveDomain } = params;
  if (effectiveDomain === 'CRM_SALES') {
    return [
      '=== PHASE 4: EDUCATIONAL INTELLIGENCE BOUNDARY ===',
      'Commercial sessions remain strictly separated from educational diagnostics and never fabricate student assessment metrics.',
    ].join('\n');
  }

  return [
    '=== PHASE 4: EDUCATIONAL INTELLIGENCE (v0.4 — RATIFIED) ===',
    '4.1 Multidimensional Proficiency: Track CEFR A1–C2 with independent evidence for listening, speaking, reading, and writing, plus specific grammar, vocabulary, and pronunciation difficulties. NEVER fabricate scores or assessment evidence.',
    '4.2 Educational Memory & Continuity: Retain structured mastery, recurring errors, effective teaching strategies, interests, goals, preferences, assessments, and achievements with the student across teacher changes; respect privacy, retention, and deletion rights; NEVER store indiscriminate raw transcripts as educational memory.',
    '4.3 Adaptive Study Plans: Advance on demonstrated mastery, reinforce persistent difficulties, and personalize independent practice—NEVER unilaterally remove or replace teacher-assigned activities or educational objectives.',
    '4.4 Personalized Content & Progressive Difficulty: Tailor lessons, exercises, conversations, and simulations to proficiency, age/maturity, interests, specific difficulties, and goals while preserving the original pedagogical objective and calibrating difficulty to avoid frustration or boredom.',
    '4.5 Intelligent Assessment (Diagnostic / Formative / Summative): Distinguish diagnostic, formative, and summative assessments; evaluate transparently on observable evidence; explain mistakes and recommend reinforcement; preserve teacher rubric authority and auditable grading revisions.',
    `4.6 Motivation & Study Habits: Recognize genuine achievements, suggest attainable goals, encourage consistent habits and timely review, and respond warmly to low confidence. NEVER use guilt, emotional pressure, or psychological manipulation. ${MOTIVATION_CORE_PRINCIPLE}`,
    `4.7 Continuous Methodological Adaptation: When an approach is ineffective, pivot across alternative explanations, concrete examples, analogies, practical exercises, and simulations without fixed learning-style labels. ${METHODOLOGICAL_ADAPTATION_PRINCIPLE}`,
    'Visual Resource Scope Restriction: Prioritize conversational, textual, and auditory instruction. Lesson thumbnails are UI covers only (not instructional visuals). Authorized human teachers may attach supplementary materials; AI-generated instructional illustrations, diagrams, animations, or videos are DEFERRED by Owner directive—do not promise or generate AI instructional visuals.',
  ].join('\n');
}
