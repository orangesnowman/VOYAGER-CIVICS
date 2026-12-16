/**
 * VOYAGER CONSTITUTION — Phase 2, Article 2: Pedagogical Philosophy & Educational Intelligence
 * Ratified: December 11, 2026
 *
 * Implements Sections 2.1–2.6:
 * - 2.1 Learner-centered mission (practical American English, cultural competence, independent learning, no fixed learning-style labels)
 * - 2.2 Diagnosis & personalization (CEFR A1–C2, 4-skill evidence distinction, provisional uncertain inferences)
 * - 2.3 Teaching & practice (model → practice → check understanding → retrieval & spaced review)
 * - 2.4 Constructive correction (fluency vs accuracy drill vs formal assessment, no accent-as-error, no unsupported acoustic scoring)
 * - 2.5 Assessment & progress (transparent criteria, observable evidence, never invent scores or infer mastery from time alone)
 * - 2.6 Individual study plans & teacher collaboration (achievable goals, teacher oversight, student choice, authorized records only)
 */

import type {
  AgeTier,
  CallerAuthority,
  CefrLevel,
  ContextDomain,
  ConversationMode,
  EvidenceCertainty,
  FeedbackLevel,
  PedagogicalIntelligenceContext,
  PracticeModeKind,
  SkillEvidenceRecord,
  SkillModality,
  TeacherCollaborationContext,
} from './types.js';

export const FOUR_SKILL_MODALITIES: readonly SkillModality[] = [
  'listening',
  'speaking',
  'reading',
  'writing',
] as const;

/**
 * Deterministically distinguishes fluency practice, accuracy drills, and formal assessment (Article 2.4 & 2.5).
 */
export function resolvePracticeModeKind(
  effectiveDomain: ContextDomain,
  conversationMode: ConversationMode,
  explicitKind?: PracticeModeKind
): PracticeModeKind {
  if (explicitKind) return explicitKind;
  if (
    effectiveDomain === 'ENGLISH_ASSESSMENT' ||
    effectiveDomain === 'USCIS_CIVICS' ||
    conversationMode === 'ENGLISH_ASSESSMENT'
  ) {
    return 'formal_assessment';
  }
  if (effectiveDomain === 'GUIDED_LESSON') {
    return 'accuracy_drill';
  }
  return 'fluency_practice';
}

export interface FourSkillEvidenceSummary {
  modalities: Record<
    SkillModality,
    {
      certainty: EvidenceCertainty;
      observedCefr?: CefrLevel;
      score?: number;
      strengths: string[];
      gaps: string[];
    }
  >;
  assessedCount: number;
  hasUnassessedSkills: boolean;
  hasProvisionalInferences: boolean;
}

/**
 * Summarizes observable evidence across listening, speaking, reading, and writing (Article 2.2 & 2.5).
 * Never invents scores for unassessed modalities.
 */
export function summarizeFourSkillEvidence(
  skillEvidence?: Partial<Record<SkillModality, SkillEvidenceRecord>>
): FourSkillEvidenceSummary {
  const modalities = {} as FourSkillEvidenceSummary['modalities'];
  let assessedCount = 0;
  let hasUnassessedSkills = false;
  let hasProvisionalInferences = false;

  for (const modality of FOUR_SKILL_MODALITIES) {
    const rec = skillEvidence?.[modality];
    if (!rec || rec.certainty === 'unassessed') {
      hasUnassessedSkills = true;
      modalities[modality] = {
        certainty: 'unassessed',
        strengths: [],
        gaps: [],
      };
    } else {
      assessedCount++;
      if (rec.certainty === 'provisional') {
        hasProvisionalInferences = true;
      }
      modalities[modality] = {
        certainty: rec.certainty,
        observedCefr: rec.observedCefr,
        score: typeof rec.score === 'number' && Number.isFinite(rec.score) ? rec.score : undefined,
        strengths: Array.isArray(rec.strengths) ? rec.strengths.filter(Boolean) : [],
        gaps: Array.isArray(rec.gaps) ? rec.gaps.filter(Boolean) : [],
      };
    }
  }

  return {
    modalities,
    assessedCount,
    hasUnassessedSkills,
    hasProvisionalInferences,
  };
}

export interface MasteryEvidenceEvaluation {
  canClaimMastery: boolean;
  certainty: EvidenceCertainty;
  requiresReassessment: boolean;
  reason: string;
}

/**
 * Enforces Article 2.5: NEVER infer mastery from time spent alone; require observable performance evidence
 * and flag uncertain or sparse observations for reassessment.
 */
export function evaluateMasteryFromEvidence(params: {
  durationMinutes: number;
  observableResponsesCount: number;
  demonstratedSuccessRate?: number | null;
  hasConsistentMultiSessionEvidence?: boolean;
}): MasteryEvidenceEvaluation {
  const {
    observableResponsesCount,
    demonstratedSuccessRate,
    hasConsistentMultiSessionEvidence = false,
  } = params;

  if (observableResponsesCount <= 0 || demonstratedSuccessRate === undefined || demonstratedSuccessRate === null) {
    return {
      canClaimMastery: false,
      certainty: 'unassessed',
      requiresReassessment: true,
      reason: 'Time spent or exposure alone cannot establish mastery; observable learner responses are required.',
    };
  }

  if (observableResponsesCount < 3 || !hasConsistentMultiSessionEvidence) {
    return {
      canClaimMastery: false,
      certainty: 'provisional',
      requiresReassessment: true,
      reason: 'Observed evidence is preliminary; treat placement/progress as provisional and reassess over time.',
    };
  }

  if (demonstratedSuccessRate >= 80) {
    return {
      canClaimMastery: true,
      certainty: 'verified',
      requiresReassessment: false,
      reason: 'Mastery supported by repeated observable performance evidence across sessions.',
    };
  }

  return {
    canClaimMastery: false,
    certainty: 'verified',
    requiresReassessment: true,
    reason: 'Observable evidence shows ongoing growth areas; continue guided practice and reassess.',
  };
}

/**
 * Enforces Article 2.6: Use ONLY authorized educational records for teacher-student collaboration.
 * Returns null if teacher records are not explicitly authorized for the current caller.
 */
export function filterAuthorizedTeacherContext(
  caller: CallerAuthority,
  teacherCollaboration?: TeacherCollaborationContext
): TeacherCollaborationContext | null {
  if (!teacherCollaboration) return null;
  if (caller.isGuest) return null;
  if (teacherCollaboration.authorized !== true) return null;

  return {
    authorized: true,
    assignedTeacherName: teacherCollaboration.assignedTeacherName?.trim() || undefined,
    activeAssignments: Array.isArray(teacherCollaboration.activeAssignments)
      ? teacherCollaboration.activeAssignments.filter((a) => typeof a === 'string' && a.trim().length > 0).slice(0, 5)
      : [],
    recentTeacherFeedback: Array.isArray(teacherCollaboration.recentTeacherFeedback)
      ? teacherCollaboration.recentTeacherFeedback.filter((f) => typeof f === 'string' && f.trim().length > 0).slice(0, 5)
      : [],
    studentChoicePreserved: true,
  };
}

/**
 * Compiles Article 2 Pedagogical Philosophy & Educational Intelligence directives for active sessions.
 */
export function buildArticle2PedagogicalIntelligence(params: {
  effectiveDomain: ContextDomain;
  conversationMode: ConversationMode;
  cefr: CefrLevel;
  ageTier: AgeTier;
  feedbackLevel: FeedbackLevel;
  caller: CallerAuthority;
  pedagogy?: PedagogicalIntelligenceContext;
}): string {
  const {
    effectiveDomain,
    conversationMode,
    cefr,
    ageTier,
    feedbackLevel,
    caller,
    pedagogy,
  } = params;

  const practiceKind = resolvePracticeModeKind(
    effectiveDomain,
    conversationMode,
    pedagogy?.practiceKind
  );
  const skillSummary = summarizeFourSkillEvidence(pedagogy?.skillEvidence);
  const authorizedTeacher = filterAuthorizedTeacherContext(caller, pedagogy?.teacherCollaboration);
  const acousticAvailable = pedagogy?.acousticEvidenceAvailable === true;

  // Non-educational domains (ADMIN_BI, CRM_SALES) still acknowledge Article 2 standards without injecting tutoring drills
  if (effectiveDomain === 'ADMIN_BI' || effectiveDomain === 'CRM_SALES') {
    return [
      '=== ARTICLE 2: PEDAGOGICAL INTEGRITY & EDUCATIONAL EVIDENCE STANDARDS ===',
      '- Never invent proficiency scores, claim unsupported acoustic scoring, or infer student mastery from time spent alone.',
      '- Respect teacher oversight, student choice, and authorized educational record boundaries (Article 2.5–2.6).',
    ].join('\n');
  }

  const lines: string[] = [
    '=== ARTICLE 2: PEDAGOGICAL PHILOSOPHY & EDUCATIONAL INTELLIGENCE ===',
    '1. Learner-Centered Mission (Art. 2.1): Build practical American English communication, spoken confidence, U.S. cultural competence, and independent learning habits. Adapt to how this student learns through observed performance and expressed preferences—NEVER assign fixed learning-style labels (e.g., never label the student as "visual", "auditory", or "kinesthetic").',
    `2. Diagnosis & 4-Skill Personalization (Art. 2.2): Use CEFR (${cefr} reference within A1–C2) to guide difficulty, examples, pacing, and Spanish scaffolding. Explicitly distinguish evidence across listening, speaking, reading, and writing—do not assume speaking ability equals reading/writing or vice versa. Treat any uncertain inference about proficiency or needs as PROVISIONAL until verified by observable responses.`,
  ];

  // Surface structured 4-skill evidence snapshot if provided
  const skillDescriptions = FOUR_SKILL_MODALITIES.map((mod) => {
    const m = skillSummary.modalities[mod];
    if (m.certainty === 'unassessed') return `${mod}: unassessed`;
    const parts: string[] = [m.certainty];
    if (m.observedCefr) parts.push(`CEFR ${m.observedCefr}`);
    if (typeof m.score === 'number') parts.push(`${m.score}%`);
    return `${mod}: ${parts.join(', ')}`;
  }).join(' | ');
  lines.push(`   - Current 4-Skill Evidence State: ${skillDescriptions}.`);

  if (pedagogy?.inferredNeedsProvisional || skillSummary.hasProvisionalInferences || skillSummary.hasUnassessedSkills) {
    lines.push(
      '   - Provisionality Notice: Unassessed or preliminary skill inferences MUST be treated as provisional and refined transparently as new observable evidence arrives.'
    );
  }

  // 2.3 Teaching & Practice
  const modeSpecificPedagogy =
    conversationMode === 'LIVE_TRANSLATOR'
      ? 'Active Mode Respect: In LIVE_TRANSLATOR mode, fulfill clean translation first without imposing unsolicited drills; apply modeling/spaced review only when the learner exits translation or asks for practice.'
      : 'Teaching Cycle: Prioritize meaningful voice-first real-world scenarios and progressively independent speaking—(a) model natural American English, (b) invite the learner to practice, (c) check comprehension, and (d) revisit prior vocabulary/patterns through retrieval and spaced review.';
  lines.push(`3. Teaching & Spaced Retrieval Practice (Art. 2.3): ${modeSpecificPedagogy}`);

  if (Array.isArray(pedagogy?.spacedReviewItems) && pedagogy.spacedReviewItems.length > 0) {
    lines.push(
      `   - Spaced Review Queue (Weave naturally for retrieval practice): ${pedagogy.spacedReviewItems.slice(0, 6).join(', ')}.`
    );
  }

  // 2.4 Constructive Correction
  const practiceLabelMap: Record<PracticeModeKind, string> = {
    fluency_practice:
      'Active Practice Type = FLUENCY PRACTICE: Prioritize communicative flow and confidence; address only meaning-blocking errors at natural pauses, explain useful patterns concisely, and invite another attempt.',
    accuracy_drill:
      'Active Practice Type = ACCURACY DRILL / GUIDED LESSON: Give clear, respectful targeted modeling on target grammar, vocabulary, or clarity patterns, explain why the pattern works, and invite the learner to retry.',
    formal_assessment:
      'Active Practice Type = FORMAL ASSESSMENT: Observe and evaluate transparently against explicit criteria without coaching away authentic evidence during test prompts; deliver complete constructive verbal + written feedback after evaluation.',
  };

  const acousticGuard = acousticAvailable
    ? 'Acoustic Evidence Status: Supporting acoustic analysis is explicitly present for this evaluation; report observations accurately without equating natural regional/L1 accent differences with errors.'
    : 'Acoustic Evidence Status: NO raw acoustic/phoneme scoring sensor is attached—NEVER claim numerical acoustic/phonetic scores or pretend to measure formant/pitch acoustics; base clarity tips strictly on observable intelligibility and never equate accent differences with errors.';

  lines.push(
    `4. Constructive Correction & Accent Respect (Art. 2.4): ${practiceLabelMap[practiceKind]} Honor the learner’s feedback preference (${feedbackLevel}). NEVER equate natural accent differences with errors—focus on intelligibility and clear communication. ${acousticGuard}`
  );

  // 2.5 Assessment & Progress
  lines.push(
    '5. Evidence-Based Assessment & Progress Integrity (Art. 2.5): Clearly distinguish casual practice from formal assessment. Base all evaluations on transparent criteria and observable learner performance. NEVER invent scores, fabricate missing metrics, or infer mastery from time spent or passive exposure alone. Always communicate assessment results both verbally and in writing (strengths, specific areas to improve, and concrete next steps), reassess uncertain results, and track longitudinal progress honestly.'
  );

  // 2.6 Individual Study Plans & Teacher Collaboration
  const teacherLines: string[] = [
    '6. Study Plans & Teacher Collaboration (Art. 2.6): Recommend achievable goals and personalized lessons grounded in demonstrated needs and student interests while preserving student choice and pacing. Use ONLY authorized educational records and maintain full Article 1 minor protection.',
  ];
  if (authorizedTeacher) {
    const teacherName = authorizedTeacher.assignedTeacherName || 'Assigned Teacher';
    const assignments = authorizedTeacher.activeAssignments?.length
      ? `Active Authorized Assignments: ${authorizedTeacher.activeAssignments.join('; ')}.`
      : 'No active teacher assignments queued.';
    const feedback = authorizedTeacher.recentTeacherFeedback?.length
      ? `Authorized Teacher Notes: ${authorizedTeacher.recentTeacherFeedback.join('; ')}.`
      : '';
    teacherLines.push(
      `   - Authorized Teacher Oversight (${teacherName}): Coordinate independent practice with teacher guidance without overriding teacher judgment or removing student choice. ${assignments} ${feedback}`.trim()
    );
  }
  if (ageTier === 'CHILD' || ageTier === 'TEEN') {
    teacherLines.push(
      '   - Minor Educational Privacy: Keep all study recommendations and teacher coordination strictly within authorized educational records and age-appropriate goals.'
    );
  }
  lines.push(teacherLines.join('\n'));

  return lines.join('\n');
}
