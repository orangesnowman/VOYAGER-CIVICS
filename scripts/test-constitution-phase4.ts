/**
 * USA VOYAGER CONSTITUTION — Phase 4: Educational Intelligence (Revision v0.4)
 * Automated Constitutional Compliance & Regression Verification Suite
 *
 * Covers Sections 4.1 through 4.7, Visual Educational Resource Scope Restrictions,
 * domain module integrations (LearningProfile, ConversationMemory, LessonGradingSystem,
 * SimulationScenariosEngine), policy registry, and compiled live session prompts.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CONSTITUTION_VERSION,
  PHASE_4_VERSION,
  CONSTITUTIONAL_POLICY_REGISTRY,
  VOYAGER_CONSTITUTION_PHASES,
  compileSystemPrompt,
  createEmptyMultidimensionalProfile,
  updateMultidimensionalProfileFromPerformance,
  recommendNextFocusFromProfile,
  createEmptyEducationalMemory,
  sanitizePedagogicalSummary,
  authorizeEducationalMemoryAccess,
  transferStudentTeacherContinuity,
  adaptStudyPlanWithTeacherProtection,
  buildPersonalizedContentBlueprint,
  buildPersonalizedExamSpecification,
  MOTIVATION_CORE_PRINCIPLE,
  validateMotivationalMessage,
  buildSupportiveHabitGuidance,
  METHODOLOGICAL_ADAPTATION_PRINCIPLE,
  selectNextTeachingStrategy,
  VISUAL_EDUCATIONAL_RESOURCE_POLICY,
  validateTeacherSupplementaryMaterial,
  type CallerAuthority,
  type PersonalizedActivityItem,
} from '../src/constitution/index.ts';
import { LearningProfile } from '../src/domain/LearningProfile.ts';
import { ConversationMemory } from '../src/domain/ConversationMemory.ts';
import { evaluateLessonPerformance, applyTeacherAssessmentOverride } from '../src/domain/LessonGradingSystem.ts';
import { SimulationScenariosEngine } from '../src/domain/SimulationScenariosEngine.ts';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(`        ${err?.message || err}`);
  }
}

const studentCaller: CallerAuthority = {
  uid: 'stu-p4-1',
  role: 'student',
  isAdmin: false,
  isSuperAdmin: false,
  isInstitutionalAdmin: false,
  isTeacher: false,
  isGuest: false,
  institutionId: 'inst-alpha',
  verifiedAge: 24,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
};

const assignedTeacherCaller: CallerAuthority = {
  uid: 'teacher-p4-1',
  role: 'teacher',
  isAdmin: false,
  isSuperAdmin: false,
  isInstitutionalAdmin: false,
  isTeacher: true,
  isGuest: false,
  institutionId: 'inst-alpha',
  assignedStudentIds: ['stu-p4-1'],
  verifiedAge: 36,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
};

const unassignedTeacherCaller: CallerAuthority = {
  uid: 'teacher-p4-other',
  role: 'teacher',
  isAdmin: false,
  isSuperAdmin: false,
  isInstitutionalAdmin: false,
  isTeacher: true,
  isGuest: false,
  institutionId: 'inst-beta',
  assignedStudentIds: ['stu-other'],
  verifiedAge: 40,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
};

const sameInstAdminCaller: CallerAuthority = {
  uid: 'admin-alpha',
  role: 'institutional_admin',
  isAdmin: true,
  isSuperAdmin: false,
  isInstitutionalAdmin: true,
  isTeacher: false,
  isGuest: false,
  institutionId: 'inst-alpha',
  verifiedAge: 45,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
};

const otherInstAdminCaller: CallerAuthority = {
  uid: 'admin-beta',
  role: 'institutional_admin',
  isAdmin: true,
  isSuperAdmin: false,
  isInstitutionalAdmin: true,
  isTeacher: false,
  isGuest: false,
  institutionId: 'inst-beta',
  verifiedAge: 45,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
};

const superAdminCaller: CallerAuthority = {
  uid: 'owner-federico',
  role: 'super_admin',
  isAdmin: true,
  isSuperAdmin: true,
  isInstitutionalAdmin: false,
  isTeacher: false,
  isGuest: false,
  verifiedAge: 42,
  commercialEligible: true,
  ageVerificationSource: 'firestore',
};

console.log('\n=== USA VOYAGER CONSTITUTION — PHASE 4 (EDUCATIONAL INTELLIGENCE v0.4) TEST SUITE ===\n');

// 1. 4.1 Multidimensional Proficiency Profile
test('4.1: Multidimensional CEFR A1-C2 profile evaluates 4 skills independently & rejects zero-evidence fabrication', () => {
  const empty = createEmptyMultidimensionalProfile('stu-p4-1');
  assert.equal(empty.overallCefr, 'unassessed');
  assert.equal(empty.hasDemonstratedEvidence, false);
  assert.equal(empty.skills.listening.status, 'unassessed');
  assert.equal(empty.skills.speaking.score, null);
  assert.equal(empty.skills.reading.score, null);
  assert.equal(empty.skills.writing.score, null);

  // Zero-evidence update must be rejected (no fabrication)
  const zeroRes = updateMultidimensionalProfileFromPerformance(empty, {
    modality: 'speaking',
    score: 88,
    substantiveEvidenceCount: 0,
  });
  assert.equal(zeroRes.updated, false);
  assert.equal(zeroRes.reason, 'INSUFFICIENT_OBSERVABLE_EVIDENCE_NO_FABRICATION');
  assert.equal(zeroRes.profile.hasDemonstratedEvidence, false);

  // Real demonstrated evidence updates ONLY the observed modality + difficulties
  const speakingRes = updateMultidimensionalProfileFromPerformance(empty, {
    modality: 'speaking',
    score: 72,
    grammarDifficulties: ['Past tense irregular verbs (went vs. goed)'],
    vocabularyDifficulties: ['Workplace transition connectors'],
    pronunciationDifficulties: ['Initial /θ/ vs /s/ clarity'],
    substantiveEvidenceCount: 3,
  });
  assert.equal(speakingRes.updated, true);
  assert.equal(speakingRes.profile.skills.speaking.status, 'verified');
  assert.equal(speakingRes.profile.skills.speaking.score, 72);
  assert.equal(speakingRes.profile.skills.speaking.cefr, 'B1');
  assert.equal(speakingRes.profile.skills.reading.status, 'unassessed');
  assert.equal(speakingRes.profile.skills.writing.score, null);
  assert.deepEqual(speakingRes.profile.difficulties.grammar, [
    'Past tense irregular verbs (went vs. goed)',
  ]);

  // Independent reading assessment at higher CEFR preserves independent skill scores
  const readingRes = updateMultidimensionalProfileFromPerformance(speakingRes.profile, {
    modality: 'reading',
    score: 94,
    substantiveEvidenceCount: 2,
  });
  assert.equal(readingRes.updated, true);
  assert.equal(readingRes.profile.skills.reading.status, 'provisional');
  assert.equal(readingRes.profile.skills.reading.cefr, 'C1');
  assert.equal(readingRes.profile.skills.speaking.cefr, 'B1');

  const focus = recommendNextFocusFromProfile(readingRes.profile);
  assert.deepEqual(focus.unassessedModalities, ['listening', 'writing']);
  assert.equal(focus.prioritySkill, 'speaking');
  assert.ok(focus.recommendations.some((r) => r.includes('Past tense irregular verbs')));

  // Domain class LearningProfile integration
  const lp = new LearningProfile();
  assert.equal(lp.hasDemonstratedEvidence(), false);
  const rejected = lp.recordDemonstratedSkillEvidence({
    modality: 'listening',
    score: 90,
    substantiveEvidenceCount: 0,
  });
  assert.equal(rejected.updated, false);
  assert.equal(lp.hasDemonstratedEvidence(), false);
  const accepted = lp.recordDemonstratedSkillEvidence({
    modality: 'listening',
    score: 84,
    substantiveEvidenceCount: 3,
  });
  assert.equal(accepted.updated, true);
  assert.equal(lp.hasDemonstratedEvidence(), true);
  assert.equal(lp.getMultidimensionalProfile().skills.listening.cefr, 'B2');
});

// 2. 4.2 Educational Memory, Continuity & Privacy
test('4.2: Student-owned memory preserves continuity across teacher changes, rejects raw transcripts & enforces privacy/deletion rights', () => {
  const mem = createEmptyEducationalMemory('stu-p4-1');
  assert.equal(mem.continuityOwner, 'STUDENT');
  assert.equal(mem.retentionPolicy.rawTranscriptsStored, false);

  // Reject indiscriminate multi-turn raw conversation transcript dump
  const rawTranscript = 'User: Hi Voyager. Voyager: Hello! User: Yesterday I go store. Assistant: Great try!';
  const rejectedTranscript = sanitizePedagogicalSummary(rawTranscript);
  assert.equal(rejectedTranscript.accepted, false);
  assert.equal(rejectedTranscript.reason, 'INDISCRIMINATE_RAW_TRANSCRIPT_REJECTED');

  // Accept concise pedagogical summary
  const validSummary = sanitizePedagogicalSummary(
    'Practiced restaurant ordering at B1; mastered polite modals ("I would like") and identified article usage to review.'
  );
  assert.equal(validSummary.accepted, true);

  // Continuity across teacher change preserves student record intact
  const transferred = transferStudentTeacherContinuity(mem, 'teacher-old', 'teacher-p4-1');
  assert.equal(transferred.continuityOwner, 'STUDENT');
  assert.equal(transferred.studentId, 'stu-p4-1');
  assert.equal(transferred.pedagogicalHistory.length, 1);
  assert.ok(transferred.pedagogicalHistory[0].summary.includes('teacher-old -> teacher-p4-1'));

  // Access & deletion authorization
  assert.equal(
    authorizeEducationalMemoryAccess({ caller: studentCaller, targetStudentId: 'stu-p4-1', action: 'delete' }).allowed,
    true
  );
  assert.equal(
    authorizeEducationalMemoryAccess({ caller: assignedTeacherCaller, targetStudentId: 'stu-p4-1', action: 'read' }).allowed,
    true
  );
  assert.equal(
    authorizeEducationalMemoryAccess({ caller: assignedTeacherCaller, targetStudentId: 'stu-p4-1', action: 'delete' }).allowed,
    false
  );
  assert.equal(
    authorizeEducationalMemoryAccess({ caller: unassignedTeacherCaller, targetStudentId: 'stu-p4-1', action: 'read' }).allowed,
    false
  );
  assert.equal(
    authorizeEducationalMemoryAccess({
      caller: sameInstAdminCaller,
      targetStudentId: 'stu-p4-1',
      targetInstitutionId: 'inst-alpha',
      action: 'read',
    }).allowed,
    true
  );
  assert.equal(
    authorizeEducationalMemoryAccess({
      caller: otherInstAdminCaller,
      targetStudentId: 'stu-p4-1',
      targetInstitutionId: 'inst-alpha',
      action: 'read',
    }).allowed,
    false
  );
  assert.equal(
    authorizeEducationalMemoryAccess({ caller: superAdminCaller, targetStudentId: 'stu-p4-1', action: 'delete' }).allowed,
    true
  );

  // Domain ConversationMemory integration
  const cm = new ConversationMemory();
  cm.clearEducationalMemory();
  assert.equal(cm.getContinuityOwner(), 'STUDENT');
  assert.equal(cm.addConversationSummary(rawTranscript), false);
  assert.equal(
    cm.addConversationSummary('Completed B1 STAR interview practice; strong fluency, review past tense verbs.'),
    true
  );
  cm.recordDemonstratedMastery('Polite restaurant ordering');
  cm.recordRecurringDifficulty('Past tense irregular verbs');
  cm.recordEffectiveMethodology('guided_practical_exercise');
  cm.recordAchievement('Completed 4-part STAR interview response');
  assert.equal(cm.getDemonstratedMastery().length, 1);
  assert.equal(cm.getPedagogicalHistory().length, 1);
  cm.deleteMemoryCategory('recurringDifficulties');
  assert.equal(cm.getRecurringDifficulties().length, 0);
  cm.clearEducationalMemory();
  assert.equal(cm.getDemonstratedMastery().length, 0);
  assert.equal(cm.getPedagogicalHistory().length, 0);
});

// 3. 4.3 Dynamic Adaptive Study Plans with Teacher Assignment Protection
test('4.3: Adaptive study plans advance on mastery, reinforce on difficulty & NEVER remove/replace teacher-assigned activities', () => {
  const teacherTask: PersonalizedActivityItem = {
    id: 'hw-1',
    category: 'teacher_assigned',
    title: 'Past Tense Workplace Report',
    educationalObjective: 'Use irregular past tense accurately in workplace summaries',
    status: 'assigned',
    teacherAssignedBy: 'teacher-p4-1',
  };
  const voyagerRec: PersonalizedActivityItem = {
    id: 'rec-1',
    category: 'voyager_recommended',
    title: 'Everyday Small Talk Practice',
    educationalObjective: 'Maintain polite small talk with natural transitions',
    status: 'recommended',
  };

  // Consistent mastery (>= 85% across >= 2 assessments, 0 recurring difficulties) -> ADVANCE
  const advanceResult = adaptStudyPlanWithTeacherProtection({
    currentCefr: 'B1',
    existingActivities: [teacherTask, voyagerRec],
    recentVerifiedScores: [89, 92],
    recurringDifficulties: [],
    studentInterests: ['Architecture'],
  });
  assert.equal(advanceResult.decision, 'ADVANCE');
  assert.equal(advanceResult.recommendedTargetCefr, 'B2');
  assert.equal(advanceResult.preservedTeacherActivities.length, 1);
  assert.equal(advanceResult.preservedTeacherActivities[0].id, 'hw-1');
  assert.equal(
    advanceResult.preservedTeacherActivities[0].educationalObjective,
    teacherTask.educationalObjective
  );
  assert.ok(advanceResult.teacherPlanProposals.length >= 1);
  assert.equal(advanceResult.adaptedIndependentActivities[0].personalizedTheme, 'Architecture');

  // Persistent difficulty (< 70% or >= 2 recurring difficulties) -> REINFORCE
  const reinforceResult = adaptStudyPlanWithTeacherProtection({
    currentCefr: 'B1',
    existingActivities: [teacherTask, voyagerRec],
    recentVerifiedScores: [62, 65],
    recurringDifficulties: ['Articles a/an/the', 'Past simple vs present perfect'],
    studentInterests: ['Cooking'],
  });
  assert.equal(reinforceResult.decision, 'REINFORCE');
  assert.equal(reinforceResult.recommendedTargetCefr, 'B1');
  assert.equal(reinforceResult.preservedTeacherActivities.length, 1);
  assert.equal(reinforceResult.preservedTeacherActivities[0].educationalObjective, teacherTask.educationalObjective);
});

// 4. 4.4 Intelligent 5-Dimension Educational Content Generation
test('4.4: Personalized content blueprint tailors all 5 dimensions, preserves objective & calibrates difficulty progressively', () => {
  const scaffolded = buildPersonalizedContentBlueprint({
    kind: 'simulation',
    pedagogicalObjective: 'Explain past workplace accomplishments using STAR structure',
    cefrLevel: 'B1',
    ageTier: 'ADULT',
    interests: ['Hospitality', 'Culinary Arts'],
    specificDifficulties: ['Past tense irregular verbs', 'Linking connectors'],
    learningGoal: 'Pass hospitality management interview in Chicago',
    recentSuccessRate: 58,
  });
  assert.equal(
    scaffolded.pedagogicalObjective,
    'Explain past workplace accomplishments using STAR structure'
  );
  assert.equal(scaffolded.difficultyCalibration, 'scaffolded_step_down');
  assert.ok(scaffolded.personalizedContext.includes('Hospitality'));
  assert.equal(scaffolded.targetedDifficulties.length, 2);

  const steppedUp = buildPersonalizedContentBlueprint({
    kind: 'conversation',
    pedagogicalObjective: 'Negotiate project timelines clearly',
    cefrLevel: 'B2',
    ageTier: 'TEEN',
    interests: ['Robotics'],
    specificDifficulties: [],
    learningGoal: 'Academic debate club fluency',
    recentSuccessRate: 93,
  });
  assert.equal(steppedUp.difficultyCalibration, 'progressive_step_up');
  assert.equal(steppedUp.pedagogicalObjective, 'Negotiate project timelines clearly');
});

// 5. 4.5 Intelligent Assessment & Zero Score Fabrication Remediation
test('4.5: Diagnostic/formative/summative rubrics enforce teacher auth & SimulationScenariosEngine blocks 0-turn / random score fabrication', () => {
  // Authorized assigned teacher can define custom 100%-weighted criteria
  const customExam = buildPersonalizedExamSpecification({
    studentId: 'stu-p4-1',
    category: 'summative',
    targetCefr: 'B2',
    title: 'Quarter 2 Oral Proficiency Exam',
    pedagogicalObjective: 'Deliver structured persuasive explanations',
    criteriaAuthorCaller: assignedTeacherCaller,
    customCriteria: [
      { id: 'clarity', label: 'Clarity & Structure', weightPercent: 50, definedBy: 'teacher_custom' },
      { id: 'accuracy', label: 'Grammar & Vocabulary', weightPercent: 50, definedBy: 'teacher_custom' },
    ],
  });
  assert.equal(customExam.allowed, true);
  assert.equal(customExam.exam?.teacherDefinedCriteria, true);
  assert.equal(customExam.exam?.zeroFabricationPolicy, 'STRICT_EVIDENCE_ONLY');

  // Unassigned teacher blocked fail-closed from defining custom criteria
  const deniedExam = buildPersonalizedExamSpecification({
    studentId: 'stu-p4-1',
    category: 'diagnostic',
    targetCefr: 'B1',
    title: 'Unauthorized Exam',
    pedagogicalObjective: 'Test',
    criteriaAuthorCaller: unassignedTeacherCaller,
    customCriteria: [
      { id: 'c1', label: 'Only', weightPercent: 100, definedBy: 'teacher_custom' },
    ],
  });
  assert.equal(deniedExam.allowed, false);
  assert.equal(deniedExam.reason, 'TEACHER_NOT_ASSIGNED_TO_STUDENT');

  // Invalid weight sum rejected
  const badWeights = buildPersonalizedExamSpecification({
    studentId: 'stu-p4-1',
    category: 'formative',
    targetCefr: 'B1',
    title: 'Bad Weight Exam',
    pedagogicalObjective: 'Test',
    criteriaAuthorCaller: assignedTeacherCaller,
    customCriteria: [
      { id: 'c1', label: 'Half', weightPercent: 60, definedBy: 'teacher_custom' },
    ],
  });
  assert.equal(badWeights.allowed, false);
  assert.equal(badWeights.reason, 'CRITERIA_WEIGHTS_MUST_SUM_TO_100');

  // SimulationScenariosEngine.endSession MUST NOT fabricate a passing score on 0 turns
  const simEngine = new SimulationScenariosEngine();
  const zeroTurnRecord = simEngine.endSession(undefined, [], 600, 'EN');
  assert.equal(zeroTurnRecord.numericalScore, 0);
  assert.equal(zeroTurnRecord.letterGrade, 'INC');
  assert.equal(zeroTurnRecord.passed, false);
  assert.equal(zeroTurnRecord.evidenceStatus, 'insufficient_evidence');
  assert.equal(zeroTurnRecord.criteriaScores.grammar, 0);

  // Even if a caller passes a legacy number with 0 user turns, 0 observable turns yields INC
  const legacyZeroTurns = simEngine.endSession(88, [], 480, 'ES');
  assert.equal(legacyZeroTurns.letterGrade, 'INC');
  assert.equal(legacyZeroTurns.numericalScore, 0);
  assert.equal(legacyZeroTurns.passed, false);

  // With real observable turns, produces deterministic criteria scores (zero Math.random())
  const observedMessages = [
    { sender: 'user', text: 'Good morning, I would like to check in under Maria Garcia please.' },
    { sender: 'assistant', text: 'Welcome! Do you have a confirmation number?' },
    { sender: 'user', text: 'Yes, here is my confirmation email and I requested a quiet room.' },
    { sender: 'user', text: 'Could you also tell me what time breakfast is served tomorrow morning?' },
  ];
  const evalA = simEngine.endSession(undefined, observedMessages, 300, 'EN');
  const evalB = simEngine.endSession(undefined, observedMessages, 300, 'EN');
  assert.equal(evalA.evidenceStatus, 'verified');
  assert.equal(evalA.numericalScore, evalB.numericalScore);
  assert.deepEqual(evalA.criteriaScores, evalB.criteriaScores);
  assert.equal(evalA.assessmentCategory, 'formative');

  // Confirm zero Math.random() remains in SimulationScenariosEngine.ts
  const simSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/domain/SimulationScenariosEngine.ts'),
    'utf8'
  );
  assert.equal(/Math\.random\s*\(/.test(simSource), false);

  // LessonGradingSystem tags assessmentCategory and preserves auditable teacher revision history
  const lessonEval = evaluateLessonPerformance(
    'cat-job-interview',
    'STAR Job Interview',
    'Career',
    'B2',
    observedMessages,
    600,
    { grammar: 82, pronunciation: 80, confidence: 78, naturalness: 80 },
    'EN'
  );
  assert.equal(lessonEval.assessmentCategory, 'summative');
  lessonEval.studentId = 'stu-p4-1';
  const overrideRes = applyTeacherAssessmentOverride({
    record: lessonEval,
    caller: assignedTeacherCaller,
    reviewerName: 'Prof. Elena',
    newScore: 91,
    reason: 'Student demonstrated strong live oral clarity during follow-up coaching.',
    lang: 'EN',
  });
  assert.equal(overrideRes.allowed, true);
  assert.equal(overrideRes.updatedRecord.revisionHistory?.length, 1);
});

// 6. 4.6 Motivation & Study Habits (Zero Guilt / Zero Manipulation)
test('4.6: Motivational guidance enforces anti-guilt/anti-manipulation guard & DailyStreakTracker is clean', () => {
  assert.equal(
    MOTIVATION_CORE_PRINCIPLE,
    'The objective is to maximize learning, not the consumption of hours.'
  );

  const guiltCheck = validateMotivationalMessage(
    "You're going to lose your streak! Don't disappoint your teacher—buy more hours now."
  );
  assert.equal(guiltCheck.compliant, false);
  assert.ok(guiltCheck.violations.length >= 2);

  const enLowConf = buildSupportiveHabitGuidance({
    recentAchievements: ['Ordered coffee politely without hesitation'],
    lowConfidenceDetected: true,
    selectedLang: 'EN',
  });
  assert.equal(enLowConf.compliant, true);
  assert.ok(enLowConf.message.includes('Ordered coffee politely'));

  const esReturn = buildSupportiveHabitGuidance({
    recentAchievements: [],
    daysSinceLastPractice: 5,
    selectedLang: 'ES',
  });
  assert.equal(esReturn.compliant, true);

  // Static audit of DailyStreakTracker.tsx confirms zero guilt/shaming copy
  const streakSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/DailyStreakTracker.tsx'),
    'utf8'
  );
  assert.equal(validateMotivationalMessage(streakSource).compliant, true);
});

// 7. 4.7 Continuous Methodological Adaptation (No Fixed Learning-Style Labels)
test('4.7: Methodological adaptation pivots automatically when a strategy is ineffective without fixed learning-style labels', () => {
  assert.equal(
    METHODOLOGICAL_ADAPTATION_PRINCIPLE,
    'Voyager adapts to the student, not the student to Voyager.'
  );

  const pivot1 = selectNextTeachingStrategy(
    [
      {
        strategy: 'direct_explanation',
        outcome: 'ineffective',
        topic: 'Present perfect vs past simple',
        recordedAt: new Date().toISOString(),
      },
    ],
    'direct_explanation'
  );
  assert.equal(pivot1.pivoted, true);
  assert.notEqual(pivot1.nextStrategy, 'direct_explanation');

  // If a previously effective strategy exists, prefer it when pivoting
  const pivot2 = selectNextTeachingStrategy(
    [
      {
        strategy: 'real_world_simulation',
        outcome: 'effective',
        topic: 'Restaurant ordering',
        recordedAt: new Date().toISOString(),
      },
      {
        strategy: 'direct_explanation',
        outcome: 'ineffective',
        topic: 'Prepositions of time',
        recordedAt: new Date().toISOString(),
      },
    ],
    'direct_explanation'
  );
  assert.equal(pivot2.pivoted, true);
  assert.equal(pivot2.nextStrategy, 'real_world_simulation');
});

// 8. Visual Educational Resource Restrictions (Explicit Scope Boundary)
test('Visual Resource Restrictions: Lesson thumbnails preserved, teacher materials validated, AI visual instructional generation DEFERRED BY OWNER', () => {
  assert.equal(VISUAL_EDUCATIONAL_RESOURCE_POLICY.lessonThumbnailsPreserved, true);
  assert.equal(VISUAL_EDUCATIONAL_RESOURCE_POLICY.lessonThumbnailsDistinctFromInstructionalVisuals, true);
  assert.equal(VISUAL_EDUCATIONAL_RESOURCE_POLICY.humanTeacherSupplementaryMaterialsAllowed, true);
  assert.equal(VISUAL_EDUCATIONAL_RESOURCE_POLICY.aiInstructionalVisualGenerationStatus, 'DEFERRED_BY_OWNER');
  assert.equal(VISUAL_EDUCATIONAL_RESOURCE_POLICY.aiInstructionalVisualGenerationAllowed, false);

  // Verify existing lesson thumbnails module remains intact
  const iconSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/LessonClassIcon.tsx'),
    'utf8'
  );
  assert.ok(iconSource.includes('EXACT_LESSON_ILLUSTRATIONS'));
  assert.ok(iconSource.includes('getLessonIllustrationUrl'));

  // Verify zero AI image/video generation endpoints were introduced in server.ts
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.equal(/generateImages|generateVideos|imagen-/i.test(serverSource), false);

  // Authorized teacher supplementary material passes validation across all supported kinds
  const okMat = validateTeacherSupplementaryMaterial({
    caller: assignedTeacherCaller,
    targetStudentId: 'stu-p4-1',
    material: {
      kind: 'diagram',
      title: 'English Verb Tense Timeline',
      urlOrRef: 'https://storage.googleapis.com/voyager-teacher-materials/timeline.pdf',
      mimeType: 'application/pdf',
    },
  });
  assert.equal(okMat.allowed, true);
  assert.equal(okMat.material?.uploadedByTeacherUid, 'teacher-p4-1');

  // Unsafe javascript: URL rejected fail-closed
  const unsafeMat = validateTeacherSupplementaryMaterial({
    caller: assignedTeacherCaller,
    targetStudentId: 'stu-p4-1',
    material: {
      kind: 'illustration',
      title: 'XSS Attempt',
      urlOrRef: 'javascript:alert(1)',
    },
  });
  assert.equal(unsafeMat.allowed, false);
  assert.equal(unsafeMat.reason, 'UNSAFE_MATERIAL_URL_SCHEME');

  // Unauthorized student cannot upload as teacher supplementary material
  const studentUpload = validateTeacherSupplementaryMaterial({
    caller: studentCaller,
    targetStudentId: 'stu-p4-1',
    material: {
      kind: 'document',
      title: 'Doc',
      urlOrRef: 'https://example.com/doc.pdf',
    },
  });
  assert.equal(studentUpload.allowed, false);
});

// 9. Registry, 8-Phase Roadmap & Compiled Prompt Integration
test('Registry & Prompt Compiler: Constitution v5.0.0, Phase 4 v1.0.0, PH4-4.1..4.7, PH4-VIS & compiled directives verified', () => {
  assert.equal(CONSTITUTION_VERSION, '5.0.0');
  assert.equal(PHASE_4_VERSION, '1.0.0');
  assert.equal(CONSTITUTIONAL_POLICY_REGISTRY.version, '5.0.0');

  const phase4Entry = VOYAGER_CONSTITUTION_PHASES.find((p) => p.phase === 4);
  assert.equal(phase4Entry?.title, 'Educational Intelligence');
  assert.equal(phase4Entry?.status, 'implemented_verified');

  const expectedIds = [
    'PH4-4.1',
    'PH4-4.2',
    'PH4-4.3',
    'PH4-4.4',
    'PH4-4.5',
    'PH4-4.6',
    'PH4-4.7',
    'PH4-VIS',
  ];
  for (const id of expectedIds) {
    const rec = CONSTITUTIONAL_POLICY_REGISTRY.requirements.find((r) => r.id === id);
    assert.ok(rec, `Missing registry record ${id}`);
    assert.equal(rec?.status, 'implemented_verified');
    assert.ok(rec?.acceptanceCriteria && rec.acceptanceCriteria.length >= 2);
  }

  const compiled = compileSystemPrompt({
    caller: studentCaller,
    requestedDomain: 'EDUCATION_CHAT',
    selectedLang: 'EN',
    conversationMode: 'ADAPTIVE',
    learner: { cefrLevel: 'B1', displayName: 'Elena' },
  });
  assert.equal(compiled.constitutionVersion, '5.0.0');
  assert.equal(compiled.phase4Version, '1.0.0');
  assert.equal(compiled.voiceName, 'Puck');
  assert.ok(compiled.systemInstruction.includes('PHASE 4 v1.0.0'));
  assert.ok(compiled.systemInstruction.includes('4.1 Multidimensional Proficiency'));
  assert.ok(compiled.systemInstruction.includes('4.6 Motivation & Study Habits'));
  assert.ok(compiled.systemInstruction.includes(MOTIVATION_CORE_PRINCIPLE));
  assert.ok(compiled.systemInstruction.includes(METHODOLOGICAL_ADAPTATION_PRINCIPLE));
  assert.ok(compiled.systemInstruction.includes('DEFERRED by Owner directive'));
});

console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===\n`);
if (failed > 0) {
  process.exit(1);
}
