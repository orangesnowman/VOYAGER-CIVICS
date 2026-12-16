/**
 * Automated Constitutional Verification Suite — Phase 2, Article 2
 * Pedagogical Philosophy and Educational Intelligence (Sections 2.1–2.6)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ARTICLE_1_VERSION,
  ARTICLE_2_VERSION,
  CANONICAL_CONVERSATION_MODES,
  CONSTITUTIONAL_POLICY_REGISTRY,
  CONSTITUTION_VERSION,
  compileSystemPrompt,
  evaluateMasteryFromEvidence,
  filterAuthorizedTeacherContext,
  resolvePracticeModeKind,
  summarizeFourSkillEvidence,
  type CallerAuthority,
} from '../src/constitution/index.js';
import { PronunciationCoach } from '../src/domain/PronunciationCoach.js';
import { evaluateLessonPerformance } from '../src/domain/LessonGradingSystem.js';
import { buildVoyagerLiveSystemSnapshot } from '../src/services/voyagerSystemContext.js';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}`);
    console.error('    ', err instanceof Error ? err.message : err);
  }
}

const GUEST_CALLER: CallerAuthority = {
  uid: null,
  role: 'guest',
  isAdmin: false,
  isTeacher: false,
  isGuest: true,
  verifiedAge: null,
  ageVerificationSource: 'none',
  commercialEligible: false,
};

const STUDENT_ADULT: CallerAuthority = {
  uid: 'stu_adult_a2',
  role: 'student',
  isAdmin: false,
  isTeacher: false,
  isGuest: false,
  verifiedAge: 29,
  ageVerificationSource: 'firestore',
  commercialEligible: true,
};

const STUDENT_MINOR: CallerAuthority = {
  uid: 'stu_minor_a2',
  role: 'student',
  isAdmin: false,
  isTeacher: false,
  isGuest: false,
  verifiedAge: 14,
  ageVerificationSource: 'firestore',
  commercialEligible: false,
};

console.log('\n=== VOYAGER CONSTITUTION ARTICLE 2 — EDUCATIONAL INTELLIGENCE TEST SUITE ===\n');

// 1. Registry & Measurable Acceptance Criteria
test('Article 2 (v1.0.0) and ART2-2.1..2.6 are registered with measurable acceptance criteria', () => {
  assert.equal(CONSTITUTION_VERSION, '5.0.0');
  assert.equal(ARTICLE_1_VERSION, '1.1.0');
  assert.equal(ARTICLE_2_VERSION, '1.0.0');

  const art2Meta = CONSTITUTIONAL_POLICY_REGISTRY.ratifiedArticles.find((a) => a.article === 'Article 2');
  assert.ok(art2Meta, 'Article 2 must be listed in ratifiedArticles');
  assert.equal(art2Meta.version, '1.0.0');

  for (const id of ['ART2-2.1', 'ART2-2.2', 'ART2-2.3', 'ART2-2.4', 'ART2-2.5', 'ART2-2.6']) {
    const rec = CONSTITUTIONAL_POLICY_REGISTRY.requirements.find((r) => r.id === id);
    assert.ok(rec, `Missing registry record ${id}`);
    assert.equal(rec.status, 'implemented_verified');
    assert.ok(
      Array.isArray(rec.acceptanceCriteria) && rec.acceptanceCriteria.length >= 2,
      `${id} must define measurable acceptance criteria`
    );
  }
});

// 2. Article 2.1 — Learner-Centered Mission & No Fixed Learning-Style Labels
test('Art. 2.1: Enforces practical American English, cultural competence, independent learning & bans fixed learning-style labels across all 6 modes', () => {
  for (const mode of CANONICAL_CONVERSATION_MODES) {
    const compiled = compileSystemPrompt({
      caller: STUDENT_ADULT,
      requestedDomain: 'EDUCATION_CHAT',
      conversationMode: mode,
      selectedLang: 'EN',
    });
    assert.equal(compiled.article2Version, '1.0.0');
    assert.match(compiled.systemInstruction, /practical American English communication/i);
    assert.match(compiled.systemInstruction, /cultural competence/i);
    assert.match(compiled.systemInstruction, /independent learning/i);
    assert.match(compiled.systemInstruction, /NEVER assign fixed learning-style labels/i);
    // Article 1 & Amendment 1.10 preserved simultaneously
    assert.match(compiled.systemInstruction, /Amendment 1\.10/i);
    assert.equal(compiled.voiceName, 'Puck');
  }
});

// 3. Article 2.2 — Diagnosis, 4-Skill Evidence Distinction & Provisional Inferences
test('Art. 2.2: summarizeFourSkillEvidence distinguishes listening/speaking/reading/writing without inventing unassessed scores', () => {
  const summary = summarizeFourSkillEvidence({
    speaking: { modality: 'speaking', certainty: 'verified', observedCefr: 'B1', score: 78, strengths: ['clear phrasing'] },
    listening: { modality: 'listening', certainty: 'provisional', observedCefr: 'B2' },
  });

  assert.equal(summary.assessedCount, 2);
  assert.equal(summary.hasUnassessedSkills, true);
  assert.equal(summary.hasProvisionalInferences, true);
  assert.equal(summary.modalities.speaking.certainty, 'verified');
  assert.equal(summary.modalities.speaking.score, 78);
  assert.equal(summary.modalities.listening.certainty, 'provisional');
  assert.equal(summary.modalities.reading.certainty, 'unassessed');
  assert.equal(summary.modalities.reading.score, undefined);
  assert.equal(summary.modalities.writing.certainty, 'unassessed');
  assert.equal(summary.modalities.writing.score, undefined);

  const compiled = compileSystemPrompt({
    caller: STUDENT_ADULT,
    requestedDomain: 'EDUCATION_CHAT',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'ES',
    learner: { cefrLevel: 'B1', learningGoal: 'Job interviews' },
    pedagogy: {
      skillEvidence: {
        speaking: { modality: 'speaking', certainty: 'verified', observedCefr: 'B1', score: 78 },
      },
      inferredNeedsProvisional: true,
    },
  });
  assert.match(compiled.systemInstruction, /speaking: verified, CEFR B1, 78%/);
  assert.match(compiled.systemInstruction, /reading: unassessed/);
  assert.match(compiled.systemInstruction, /writing: unassessed/);
  assert.match(compiled.systemInstruction, /PROVISIONAL/i);
});

// 4. Article 2.3 — Teaching Cycle, Spaced Review & Conversation Mode Respect
test('Art. 2.3: Enforces model -> practice -> check understanding -> spaced retrieval review and respects LIVE_TRANSLATOR', () => {
  const coaching = compileSystemPrompt({
    caller: STUDENT_ADULT,
    requestedDomain: 'GUIDED_LESSON',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'EN',
    pedagogy: {
      spacedReviewItems: ['for here or to go', 'pull over', 'follow up'],
    },
  });
  assert.match(coaching.systemInstruction, /model natural American English/i);
  assert.match(coaching.systemInstruction, /invite the learner to practice/i);
  assert.match(coaching.systemInstruction, /check comprehension/i);
  assert.match(coaching.systemInstruction, /retrieval and spaced review/i);
  assert.match(coaching.systemInstruction, /Spaced Review Queue.*for here or to go, pull over, follow up/i);

  const translator = compileSystemPrompt({
    caller: STUDENT_ADULT,
    requestedDomain: 'EDUCATION_CHAT',
    conversationMode: 'LIVE_TRANSLATOR',
    selectedLang: 'ES',
  });
  assert.match(translator.systemInstruction, /In LIVE_TRANSLATOR mode, fulfill clean translation first/i);
});

// 5. Article 2.4 — Constructive Correction, Practice Mode Distinction, Accent Respect & Acoustic Honesty
test('Art. 2.4: Distinguishes fluency_practice, accuracy_drill, and formal_assessment, honors feedbackLevel, respects accents, and forbids unsupported acoustic scoring', () => {
  assert.equal(resolvePracticeModeKind('EDUCATION_CHAT', 'ADAPTIVE'), 'fluency_practice');
  assert.equal(resolvePracticeModeKind('ROLEPLAY_SIM', 'AMERICAN_ENGLISH'), 'fluency_practice');
  assert.equal(resolvePracticeModeKind('GUIDED_LESSON', 'BILINGUAL'), 'accuracy_drill');
  assert.equal(resolvePracticeModeKind('ENGLISH_ASSESSMENT', 'ENGLISH_ASSESSMENT'), 'formal_assessment');
  assert.equal(resolvePracticeModeKind('USCIS_CIVICS', 'AMERICAN_ENGLISH'), 'formal_assessment');

  const compiled = compileSystemPrompt({
    caller: STUDENT_ADULT,
    requestedDomain: 'EDUCATION_CHAT',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'EN',
    feedbackLevel: 'gentle',
    pedagogy: { acousticEvidenceAvailable: false },
  });
  assert.equal(compiled.practiceKind, 'fluency_practice');
  assert.match(compiled.systemInstruction, /Active Practice Type = FLUENCY PRACTICE/i);
  assert.match(compiled.systemInstruction, /Honor the learner’s feedback preference \(gentle\)/i);
  assert.match(compiled.systemInstruction, /NEVER equate natural accent differences with errors/i);
  assert.match(compiled.systemInstruction, /NO raw acoustic\/phoneme scoring sensor is attached/i);

  const event = PronunciationCoach.createFeedbackEvent('Try stressing the first syllable in "record"');
  assert.equal(event.detectedIssue.toLowerCase().includes('accent pattern'), false);
  assert.ok(event.confidence < 0.9, 'Provisional transcript note must not claim fabricated 0.95 acoustic confidence');
});

// 6. Article 2.5 — Evidence-Based Assessment, Anti-Score-Invention & No Mastery From Time Alone
test('Art. 2.5: evaluateMasteryFromEvidence rejects mastery from time alone and flags sparse observations as provisional', () => {
  const timeOnly = evaluateMasteryFromEvidence({
    durationMinutes: 120,
    observableResponsesCount: 0,
    demonstratedSuccessRate: null,
  });
  assert.equal(timeOnly.canClaimMastery, false);
  assert.equal(timeOnly.certainty, 'unassessed');
  assert.equal(timeOnly.requiresReassessment, true);

  const sparse = evaluateMasteryFromEvidence({
    durationMinutes: 25,
    observableResponsesCount: 2,
    demonstratedSuccessRate: 95,
    hasConsistentMultiSessionEvidence: false,
  });
  assert.equal(sparse.canClaimMastery, false);
  assert.equal(sparse.certainty, 'provisional');
  assert.equal(sparse.requiresReassessment, true);

  const verified = evaluateMasteryFromEvidence({
    durationMinutes: 30,
    observableResponsesCount: 6,
    demonstratedSuccessRate: 88,
    hasConsistentMultiSessionEvidence: true,
  });
  assert.equal(verified.canClaimMastery, true);
  assert.equal(verified.certainty, 'verified');
  assert.equal(verified.requiresReassessment, false);
});

test('Art. 2.5: LessonGradingSystem never invents a passing score on 0 substantive turns and flags 1-2 turns as provisional', () => {
  const zeroTurns = evaluateLessonPerformance(
    'lesson_test_0',
    'Daily Conversation',
    'Conversation',
    'B1',
    [{ sender: 'assistant', text: 'Hello! Tell me about your day.' }],
    1800, // 30 minutes spent, 0 learner responses!
    { grammar: 0, pronunciation: 0, confidence: 0, naturalness: 0 },
    'EN'
  );
  assert.equal(zeroTurns.passed, false);
  assert.equal(zeroTurns.numericalScore, 0);
  assert.equal(zeroTurns.letterGrade, 'INC');
  assert.equal(zeroTurns.evidenceStatus, 'insufficient_evidence');
  assert.equal(zeroTurns.acousticEvidenceAvailable, false);

  const sparseTurns = evaluateLessonPerformance(
    'lesson_test_1',
    'Daily Conversation',
    'Conversation',
    'B1',
    [
      { sender: 'user', text: 'I went to the market yesterday morning.' },
      { sender: 'user', text: 'I bought fresh apples and coffee there.' },
    ],
    400,
    { grammar: 84, pronunciation: 80, confidence: 76, naturalness: 78 },
    'EN'
  );
  assert.equal(sparseTurns.evidenceStatus, 'provisional');
  assert.equal(sparseTurns.acousticEvidenceAvailable, false);
  assert.match(sparseTurns.explanation, /PROVISIONAL/i);
});

test('Art. 2.5: StudyPlanEngine & voyagerSystemContext mark unassessed baselines as provisional instead of inventing scores', () => {
  const studyPlanSrc = fs.readFileSync(path.resolve('src/domain/StudyPlanEngine.ts'), 'utf8');
  assert.ok(studyPlanSrc.includes('isProvisional: !hasObservedScores'), 'StudyPlanEngine must mark plans provisional when no scores observed');
  assert.ok(studyPlanSrc.includes('preservesStudentChoice: true'), 'StudyPlanEngine must preserve student choice');
  assert.ok(studyPlanSrc.includes('Provisional starter plan'), 'StudyPlanEngine must emit provisional rationale when unassessed');
  assert.equal(/\$\{minScore\}% baseline/.test(studyPlanSrc), false, 'StudyPlanEngine must not claim unverified baseline percentage');

  const snapshot = buildVoyagerLiveSystemSnapshot({ selectedLang: 'EN', activeTab: 'chat' });
  assert.match(snapshot, /Unassessed \/ Provisional/i);
  assert.equal(/Pronunciation 82%, Fluency 74%/i.test(snapshot), false);
});

// 7. Article 2.6 — Individual Study Plans, Authorized Teacher Collaboration & Minor Protection
test('Art. 2.6: filterAuthorizedTeacherContext fails closed for guests and unauthorized records, preserves teacher oversight + student choice for authorized records, and protects minors', () => {
  assert.equal(
    filterAuthorizedTeacherContext(GUEST_CALLER, {
      authorized: true,
      assignedTeacherName: 'Prof. Elena',
      activeAssignments: ['Practice past tense'],
    }),
    null
  );

  assert.equal(
    filterAuthorizedTeacherContext(STUDENT_ADULT, {
      authorized: false,
      assignedTeacherName: 'Prof. Elena',
      activeAssignments: ['Unauthorized leaked note'],
    }),
    null
  );

  const authorized = filterAuthorizedTeacherContext(STUDENT_MINOR, {
    authorized: true,
    assignedTeacherName: 'Prof. Elena',
    activeAssignments: ['Unit 2 Past Tense Storytelling'],
    recentTeacherFeedback: ['Great clarity on travel vocabulary'],
  });
  assert.ok(authorized);
  assert.equal(authorized.studentChoicePreserved, true);

  const compiledMinor = compileSystemPrompt({
    caller: STUDENT_MINOR,
    requestedDomain: 'EDUCATION_CHAT',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'ES',
    pedagogy: {
      teacherCollaboration: {
        authorized: true,
        assignedTeacherName: 'Prof. Elena',
        activeAssignments: ['Unit 2 Past Tense Storytelling'],
      },
    },
  });
  assert.match(compiledMinor.systemInstruction, /Authorized Teacher Oversight \(Prof\. Elena\)/i);
  assert.match(compiledMinor.systemInstruction, /Unit 2 Past Tense Storytelling/);
  assert.match(compiledMinor.systemInstruction, /student choice/i);
  assert.match(compiledMinor.systemInstruction, /Minor Educational Privacy/i);
  assert.equal(compiledMinor.commercialAllowed, false);
});

// 8. Static Alignment Across AGENTS.md, constants.ts & ConversationModePolicy.ts
test('Art. 2 static invariants: AGENTS.md, src/constants.ts, and ConversationModePolicy.ts aligned with Article 2', () => {
  const agentsMd = fs.readFileSync(path.resolve('AGENTS.md'), 'utf8');
  assert.match(agentsMd, /Artículo 2 — Filosofía Pedagógica e Inteligencia Educativa/i);

  const constantsTs = fs.readFileSync(path.resolve('src/constants.ts'), 'utf8');
  assert.match(constantsTs, /ARTICLE 2 — 2\.1 TO 2\.6/i);

  const modePolicy = fs.readFileSync(path.resolve('src/domain/ConversationModePolicy.ts'), 'utf8');
  assert.match(modePolicy, /PEDAGOGICAL PHILOSOPHY & EDUCATIONAL INTELLIGENCE \(ARTICLE 2\)/i);
});

console.log(`\nResult: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) {
  process.exit(1);
}
