/**
 * VOYAGER CONSTITUTION — PHASE 3 AUTOMATED VERIFICATION SUITE
 * Verifies Phase 3: Roles, Permissions, Responsibilities and Authority (Sections 3.1–3.10)
 * Ratified: December 11, 2026 by Federico Sandoval
 *
 * Run with: npx tsx scripts/test-constitution-phase3.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { DecodedIdToken } from '../server/security/auth';
import {
  ACTIVITY_PERSONALIZATION_PRINCIPLE,
  ARTICLE_1_VERSION,
  ARTICLE_2_VERSION,
  CANONICAL_ACTIVITY_CATEGORIES,
  CANONICAL_FUNCTIONAL_ROLES,
  CONSTITUTION_VERSION,
  CONSTITUTIONAL_POLICY_REGISTRY,
  PHASE_3_VERSION,
  VOYAGER_CONSTITUTION_PHASES,
  applyStudentActivityAction,
  assignMultipleTeachersToStudent,
  authorizeIntelligenceAccess,
  authorizeRoleContextSwitch,
  authorizeTeacherAssignmentAction,
  authorizeTeacherPedagogicalAction,
  compileSystemPrompt,
  createAuditedAssessmentRevision,
  filterRecordsByInstitutionAuthority,
  generateTeacherStudentReport,
  getActiveTeachersForStudent,
  normalizeFunctionalRole,
  type CallerAuthority,
  type PersonalizedActivityItem,
  type StudentTeacherAssignment,
  type TeacherProfessionalProfile,
} from '../src/constitution/index.js';
import {
  authorizeServerSuperAdminRoleSwitch,
  buildCallerFromDecodedToken,
  resolveAuthoritativeRole,
  sanitizeInstitutionId,
} from '../server/security/auth.js';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err?.message || err}`);
  }
}

const SUPER_ADMIN: CallerAuthority = {
  uid: 'owner_federico',
  role: 'super_admin',
  isAdmin: true,
  isSuperAdmin: true,
  isInstitutionalAdmin: false,
  institutionId: null,
  isTeacher: true,
  isGuest: false,
  verifiedAge: 42,
  ageVerificationSource: 'firestore',
  commercialEligible: true,
};

const INST_ADMIN_A: CallerAuthority = {
  uid: 'inst_admin_alpha',
  role: 'institutional_admin',
  isAdmin: true,
  isSuperAdmin: false,
  isInstitutionalAdmin: true,
  institutionId: 'inst_alpha',
  isTeacher: true,
  isGuest: false,
  verifiedAge: 38,
  ageVerificationSource: 'firestore',
  commercialEligible: true,
};

const INST_ADMIN_NO_ID: CallerAuthority = {
  uid: 'inst_admin_unscoped',
  role: 'institutional_admin',
  isAdmin: true,
  isSuperAdmin: false,
  isInstitutionalAdmin: true,
  institutionId: null,
  isTeacher: true,
  isGuest: false,
  verifiedAge: 35,
  ageVerificationSource: 'firestore',
  commercialEligible: true,
};

const TEACHER_ASSIGNED: CallerAuthority = {
  uid: 'teacher_alejandra',
  role: 'teacher',
  isAdmin: false,
  isSuperAdmin: false,
  isInstitutionalAdmin: false,
  institutionId: 'inst_alpha',
  assignedStudentIds: ['stu_001'],
  isTeacher: true,
  isGuest: false,
  verifiedAge: 33,
  ageVerificationSource: 'firestore',
  commercialEligible: true,
};

const TEACHER_UNASSIGNED: CallerAuthority = {
  uid: 'teacher_other',
  role: 'teacher',
  isAdmin: false,
  isSuperAdmin: false,
  isInstitutionalAdmin: false,
  institutionId: 'inst_beta',
  assignedStudentIds: ['stu_999'],
  isTeacher: true,
  isGuest: false,
  verifiedAge: 31,
  ageVerificationSource: 'firestore',
  commercialEligible: true,
};

const STUDENT_ADULT: CallerAuthority = {
  uid: 'stu_001',
  role: 'student',
  isAdmin: false,
  isSuperAdmin: false,
  isInstitutionalAdmin: false,
  institutionId: null,
  isTeacher: false,
  isGuest: false,
  verifiedAge: 25,
  ageVerificationSource: 'firestore',
  commercialEligible: true,
};

const GUEST_CALLER: CallerAuthority = {
  uid: null,
  role: 'guest',
  isAdmin: false,
  isSuperAdmin: false,
  isInstitutionalAdmin: false,
  institutionId: null,
  isTeacher: false,
  isGuest: true,
  verifiedAge: null,
  ageVerificationSource: 'none',
  commercialEligible: false,
};

console.log('\n=== VOYAGER CONSTITUTION PHASE 3 — ROLES, PERMISSIONS & AUTHORITY TEST SUITE ===\n');

// 1. Registry & 8-Phase Roadmap (3.10)
test('Registry registers Phase 3 (v1.0.0), Constitution v5.0.0, PH3-3.1..3.10 & 8-phase roadmap', () => {
  assert.equal(CONSTITUTION_VERSION, '5.0.0');
  assert.equal(ARTICLE_1_VERSION, '1.1.0');
  assert.equal(ARTICLE_2_VERSION, '1.0.0');
  assert.equal(PHASE_3_VERSION, '1.0.0');

  assert.equal(CANONICAL_FUNCTIONAL_ROLES.length, 4);
  assert.deepEqual([...CANONICAL_FUNCTIONAL_ROLES], [
    'STUDENT',
    'TEACHER',
    'INSTITUTIONAL_ADMIN',
    'SUPER_ADMIN',
  ]);

  assert.equal(VOYAGER_CONSTITUTION_PHASES.length, 8);
  assert.equal(VOYAGER_CONSTITUTION_PHASES[2].title, 'Roles, Permissions, Responsibilities and Authority');
  assert.equal(VOYAGER_CONSTITUTION_PHASES[4].title, 'Membership, Commercial Policy and Sales Intelligence');
  assert.equal(VOYAGER_CONSTITUTION_PHASES[7].title, 'UI/UX, Design System and Target Audiences');
  assert.equal(VOYAGER_CONSTITUTION_PHASES[7].status, 'owner_review_required');

  for (let i = 1; i <= 10; i++) {
    const id = `PH3-3.${i}`;
    const rec = CONSTITUTIONAL_POLICY_REGISTRY.requirements.find((r) => r.id === id);
    assert.ok(rec, `Missing registry record ${id}`);
    assert.equal(rec.status, 'implemented_verified');
    assert.ok(
      Array.isArray(rec.acceptanceCriteria) && rec.acceptanceCriteria.length >= 2,
      `${id} must define measurable acceptance criteria`
    );
  }
});

// 2. Section 3.1 — Role Context Switching Strictly Restricted to SUPER_ADMIN
test('3.1: Only server-verified SUPER_ADMIN may switch role contexts; all others denied fail-closed with audit trail', () => {
  for (const target of CANONICAL_FUNCTIONAL_ROLES) {
    const ok = authorizeRoleContextSwitch(SUPER_ADMIN, target);
    assert.equal(ok.allowed, true);
    assert.equal(ok.auditEntry.decision, 'ALLOW');
    assert.equal(ok.auditEntry.action, 'ROLE_CONTEXT_SWITCH');
  }

  for (const nonSuper of [INST_ADMIN_A, TEACHER_ASSIGNED, STUDENT_ADULT, GUEST_CALLER]) {
    const denied = authorizeRoleContextSwitch(nonSuper, 'STUDENT');
    assert.equal(denied.allowed, false, `${normalizeFunctionalRole(nonSuper)} must NOT switch role context`);
    assert.equal(denied.reason, 'ROLE_CONTEXT_SWITCH_RESTRICTED_TO_SUPER_ADMIN');
    assert.equal(denied.auditEntry.decision, 'DENY');
  }

  // Server helper parity check
  const serverDenied = authorizeServerSuperAdminRoleSwitch(
    {
      uid: 'inst_admin_alpha',
      email: 'director@alpha.edu',
      emailVerified: true,
      name: 'Director Alpha',
      role: 'INSTITUTIONAL_ADMIN',
      isAdmin: true,
      isSuperAdmin: false,
      isInstitutionalAdmin: true,
      institutionId: 'inst_alpha',
      isTeacher: true,
      isGuest: false,
    },
    'STUDENT',
    '127.0.0.1'
  );
  assert.equal(serverDenied.allowed, false);
  assert.equal(serverDenied.reason, 'ROLE_CONTEXT_SWITCH_RESTRICTED_TO_SUPER_ADMIN');
});

// 3. Section 3.2 — Independent & Institutional Teachers + Multi-Teacher Support
test('3.2: Supports independent & institutional teacher profiles, simultaneous multi-teacher assignments & assignment authority', () => {
  const independentTeacher: TeacherProfessionalProfile = {
    teacherId: 'teacher_alejandra',
    displayName: 'Alejandra',
    affiliationType: 'independent',
    institutionId: null,
    specialties: ['Pronunciation', 'Interview Coaching'],
    experienceYears: 8,
    certifications: ['TESOL'],
    availabilitySummary: 'Mon-Fri 9:00-17:00 CST',
    googleCalendarAuthorized: true,
  };

  const alphaTeacher: TeacherProfessionalProfile = {
    teacherId: 'teacher_alpha_1',
    displayName: 'Prof. Rivera',
    affiliationType: 'institutional',
    institutionId: 'inst_alpha',
    specialties: ['USCIS Civics'],
    experienceYears: 10,
    certifications: ['MA TESOL'],
    availabilitySummary: 'Tue/Thu 14:00-18:00 EST',
  };

  // Institutional Admin A can assign within inst_alpha, NOT inst_beta
  assert.equal(
    authorizeTeacherAssignmentAction(INST_ADMIN_A, {
      studentId: 'stu_001',
      teacherProfile: alphaTeacher,
      targetInstitutionId: 'inst_alpha',
      studentIsIndependent: false,
      studentConsentVerified: true,
    }).allowed,
    true
  );

  const crossInstAssign = authorizeTeacherAssignmentAction(INST_ADMIN_A, {
    studentId: 'stu_001',
    teacherProfile: alphaTeacher,
    targetInstitutionId: 'inst_beta',
    studentIsIndependent: false,
    studentConsentVerified: true,
  });
  assert.equal(crossInstAssign.allowed, false);
  assert.equal(crossInstAssign.reason, 'CROSS_INSTITUTION_ASSIGNMENT_DENIED');

  // Independent teacher onboarding consented adult student succeeds; unconsented minor blocked
  assert.equal(
    authorizeTeacherAssignmentAction(TEACHER_ASSIGNED, {
      studentId: 'stu_001',
      teacherProfile: independentTeacher,
      targetInstitutionId: null,
      studentIsIndependent: true,
      studentConsentVerified: true,
    }).allowed,
    true
  );

  const minorNoParentalConsent = authorizeTeacherAssignmentAction(TEACHER_ASSIGNED, {
    studentId: 'stu_minor_1',
    teacherProfile: independentTeacher,
    targetInstitutionId: null,
    studentIsIndependent: true,
    studentIsMinor: true,
    studentConsentVerified: true,
    parentalConsentVerified: false,
  });
  assert.equal(minorNoParentalConsent.allowed, false);
  assert.equal(minorNoParentalConsent.reason, 'MINOR_PARENTAL_CONSENT_REQUIRED');

  // Independent student self-selection succeeds for own account, blocked for another student
  assert.equal(
    authorizeTeacherAssignmentAction(STUDENT_ADULT, {
      studentId: 'stu_001',
      teacherProfile: independentTeacher,
      targetInstitutionId: null,
      studentIsIndependent: true,
      studentConsentVerified: true,
    }).allowed,
    true
  );
  assert.equal(
    authorizeTeacherAssignmentAction(STUDENT_ADULT, {
      studentId: 'stu_other',
      teacherProfile: independentTeacher,
      targetInstitutionId: null,
      studentIsIndependent: true,
      studentConsentVerified: true,
    }).allowed,
    false
  );

  // Simultaneous multi-teacher support by specialization
  let assignments: StudentTeacherAssignment[] = [];
  assignments = assignMultipleTeachersToStudent(assignments, {
    assignmentId: 'asg_1',
    studentId: 'stu_001',
    teacherId: 'teacher_alejandra',
    specialization: 'Pronunciation',
    affiliationType: 'independent',
    institutionId: null,
    assignedByUid: 'stu_001',
    assignedByRole: 'STUDENT',
    assignedAt: new Date().toISOString(),
    consentVerified: true,
    active: true,
  });
  assignments = assignMultipleTeachersToStudent(assignments, {
    assignmentId: 'asg_2',
    studentId: 'stu_001',
    teacherId: 'teacher_alpha_1',
    specialization: 'USCIS Civics',
    affiliationType: 'institutional',
    institutionId: 'inst_alpha',
    assignedByUid: 'owner_federico',
    assignedByRole: 'SUPER_ADMIN',
    assignedAt: new Date().toISOString(),
    consentVerified: true,
    active: true,
  });
  const active = getActiveTeachersForStudent(assignments, 'stu_001');
  assert.equal(active.length, 2, 'Student must support multiple simultaneous teachers by specialization');
});

// 4. Section 3.3 — Teacher Authority & Auditable Assessment Revision History
test('3.3: Assigned teacher can override Voyager assessment with immutable audit trail; unassigned teacher & student blocked', () => {
  const studentBlocked = authorizeTeacherPedagogicalAction({
    caller: STUDENT_ADULT,
    capability: 'assessment_override',
    targetStudentId: 'stu_001',
  });
  assert.equal(studentBlocked.allowed, false);

  const unassignedBlocked = createAuditedAssessmentRevision({
    caller: TEACHER_UNASSIGNED,
    reviewerName: 'Other Teacher',
    targetStudentId: 'stu_001',
    previousScore: 76,
    newScore: 88,
    previousLetterGrade: 'C',
    newLetterGrade: 'B+',
    reason: 'Corrected oral rubric score after manual review.',
  });
  assert.equal(unassignedBlocked.allowed, false);
  assert.equal(unassignedBlocked.reason, 'TEACHER_NOT_ASSIGNED_TO_STUDENT');
  assert.equal(unassignedBlocked.revisionEntry, null);

  const missingReason = createAuditedAssessmentRevision({
    caller: TEACHER_ASSIGNED,
    reviewerName: 'Prof. Alejandra',
    targetStudentId: 'stu_001',
    previousScore: 76,
    newScore: 88,
    previousLetterGrade: 'C',
    newLetterGrade: 'B+',
    reason: 'ok',
  });
  assert.equal(missingReason.allowed, false);
  assert.equal(missingReason.reason, 'REVISION_REASON_REQUIRED');

  const validRevision = createAuditedAssessmentRevision({
    caller: TEACHER_ASSIGNED,
    reviewerName: 'Prof. Alejandra',
    targetStudentId: 'stu_001',
    previousScore: 76,
    newScore: 88,
    previousLetterGrade: 'C',
    newLetterGrade: 'B+',
    reason: 'Student demonstrated clear past-tense fluency in live check-in.',
  });
  assert.equal(validRevision.allowed, true);
  assert.ok(validRevision.revisionEntry);
  assert.equal(validRevision.revisionEntry.previousScore, 76);
  assert.equal(validRevision.revisionEntry.newScore, 88);
  assert.equal(validRevision.revisionEntry.reviewerUid, 'teacher_alejandra');
  assert.equal(validRevision.revisionEntry.verifiedByHumanTeacher, true);
  assert.equal(validRevision.auditEntry.decision, 'ALLOW');
});

// 5. Section 3.4 — Three Coordinated Activity Categories & Core Learning Principle
test('3.4: Coordinates teacher_assigned, voyager_recommended & student_elective while preserving immutable educational objectives', () => {
  assert.deepEqual([...CANONICAL_ACTIVITY_CATEGORIES], [
    'teacher_assigned',
    'voyager_recommended',
    'student_elective',
  ]);
  assert.equal(
    ACTIVITY_PERSONALIZATION_PRINCIPLE,
    'The educational objective determines what must be learned. Individual interests personalize how it is learned.'
  );

  const recommended: PersonalizedActivityItem = {
    id: 'act_rec_1',
    category: 'voyager_recommended',
    title: 'Ordering at a Cafe',
    educationalObjective: 'Use polite conditional requests (Could I / I would like)',
    personalizedTheme: 'Coffee shop',
    status: 'recommended',
  };

  const edited = applyStudentActivityAction(recommended, 'edit', {
    personalizedTheme: 'Formula 1 hospitality lounge',
    personalizedScenario: 'Ordering espresso with race engineers',
  });
  assert.equal(edited.allowed, true);
  assert.equal(edited.updatedActivity.status, 'edited');
  assert.equal(edited.updatedActivity.educationalObjective, recommended.educationalObjective);
  assert.equal(edited.updatedActivity.personalizedTheme, 'Formula 1 hospitality lounge');

  const rejected = applyStudentActivityAction(recommended, 'reject');
  assert.equal(rejected.allowed, true);
  assert.equal(rejected.updatedActivity.status, 'rejected');

  const teacherAssigned: PersonalizedActivityItem = {
    id: 'act_t_1',
    category: 'teacher_assigned',
    title: 'Past Tense STAR Story',
    educationalObjective: 'Narrate past workplace results accurately using simple past tense',
    status: 'assigned',
    teacherAssignedBy: 'teacher_alejandra',
  };
  const studentRejectTeacher = applyStudentActivityAction(teacherAssigned, 'reject');
  assert.equal(studentRejectTeacher.allowed, false);
  assert.equal(studentRejectTeacher.reason, 'TEACHER_ASSIGNED_ACTIVITY_CANNOT_BE_REJECTED_BY_STUDENT');
});

// 6. Section 3.5 — Automated Academic Intelligence (Evidence-Only Teacher Student Reports)
test('3.5: Teacher student report enforces assignment/institution authorization and NEVER fabricates missing metrics', () => {
  const sparseSnapshot = {
    studentId: 'stu_001',
    studentName: 'Elena Ruiz',
    institutionId: 'inst_alpha',
    assignedTeacherIds: ['teacher_alejandra'],
    verifiedCefr: null,
    skillScores: { speaking: 82 }, // listening, reading, writing unassessed
    strengths: ['Clear conversational pacing'],
    recurringDifficulties: ['Past-tense irregular verbs'],
    assessmentResults: [],
    assignments: [],
    recommendedAndElectiveActivities: [
      { title: 'Travel Hotel Check-In', category: 'student_elective' as const, status: 'accepted' },
    ],
  };

  // Unassigned teacher & student denied fail-closed
  const deniedUnassigned = generateTeacherStudentReport(TEACHER_UNASSIGNED, sparseSnapshot);
  assert.equal(deniedUnassigned.authorized, false);
  assert.equal(deniedUnassigned.report, null);
  assert.equal(deniedUnassigned.auditEntry.decision, 'DENY');

  const deniedStudent = generateTeacherStudentReport(STUDENT_ADULT, sparseSnapshot);
  assert.equal(deniedStudent.authorized, false);
  assert.equal(deniedStudent.report, null);

  // Assigned teacher gets evidence-only report with explicit missing-data disclosures
  const allowedTeacher = generateTeacherStudentReport(TEACHER_ASSIGNED, sparseSnapshot);
  assert.equal(allowedTeacher.authorized, true);
  assert.ok(allowedTeacher.report);
  assert.equal(allowedTeacher.report.evidenceIntegrityGuarantee, 'VERIFIED_EVIDENCE_ONLY_NO_FABRICATED_DATA');
  assert.equal(allowedTeacher.report.proficiency.verifiedCefr, 'unassessed');
  assert.equal(allowedTeacher.report.proficiency.bySkill.speaking, 82);
  assert.equal(allowedTeacher.report.proficiency.bySkill.listening, 'unassessed');
  assert.equal(allowedTeacher.report.proficiency.bySkill.reading, 'unassessed');
  assert.equal(allowedTeacher.report.proficiency.bySkill.writing, 'unassessed');
  assert.equal(allowedTeacher.report.assessmentSummary.averageVerifiedScore, null);
  assert.equal(allowedTeacher.report.assignmentCompletion.completionRatePercent, null);
  assert.ok(allowedTeacher.report.missingDataDisclosures.length >= 3);
  assert.ok(allowedTeacher.report.pedagogicalRecommendations.length >= 1);
});

// 7. Sections 3.6 & 3.7 — Institutional Isolation Firewall & Global Strategic Super Admin Scope
test('3.6 & 3.7: Institutional Admin strictly isolated to own institutionId; Global Strategic Intelligence exclusive to SUPER_ADMIN', () => {
  // Own institution allowed
  const ownAccess = authorizeIntelligenceAccess(INST_ADMIN_A, 'INSTITUTIONAL', 'inst_alpha');
  assert.equal(ownAccess.allowed, true);
  assert.equal(ownAccess.authorizedInstitutionId, 'inst_alpha');
  assert.equal(ownAccess.allowedDimensions.includes('institutional_comparison'), false);

  // Cross-institution blocked fail-closed
  const crossAccess = authorizeIntelligenceAccess(INST_ADMIN_A, 'INSTITUTIONAL', 'inst_beta');
  assert.equal(crossAccess.allowed, false);
  assert.equal(crossAccess.reason, 'CROSS_INSTITUTION_ACCESS_DENIED');
  assert.equal(crossAccess.auditEntry.decision, 'DENY');

  // Unscoped institutional admin (missing institutionId) blocked fail-closed
  const missingInstId = authorizeIntelligenceAccess(INST_ADMIN_NO_ID, 'INSTITUTIONAL', 'inst_alpha');
  assert.equal(missingInstId.allowed, false);
  assert.equal(missingInstId.reason, 'INSTITUTION_ID_REQUIRED_FAIL_CLOSED');

  // Global Strategic Intelligence blocked for Institutional Admin, Teacher, Student; allowed ONLY for SUPER_ADMIN
  for (const caller of [INST_ADMIN_A, TEACHER_ASSIGNED, STUDENT_ADULT, GUEST_CALLER]) {
    const res = authorizeIntelligenceAccess(caller, 'GLOBAL_STRATEGIC');
    assert.equal(res.allowed, false);
    assert.equal(res.auditEntry.decision, 'DENY');
  }
  const superGlobal = authorizeIntelligenceAccess(SUPER_ADMIN, 'GLOBAL_STRATEGIC');
  assert.equal(superGlobal.allowed, true);
  assert.equal(superGlobal.authorizedInstitutionId, 'ALL_INSTITUTIONS');
  assert.ok(superGlobal.allowedDimensions.includes('institutional_comparison'));

  // Tenant record filtering prevents cross-institution leakage
  const multiTenantRecords = [
    { institutionId: 'inst_alpha', revenueUsd: 12000 },
    { institutionId: 'inst_beta', revenueUsd: 45000 },
  ];
  const filteredAlpha = filterRecordsByInstitutionAuthority(INST_ADMIN_A, multiTenantRecords);
  assert.equal(filteredAlpha.allowed, true);
  assert.equal(filteredAlpha.records.length, 1);
  assert.equal(filteredAlpha.records[0].institutionId, 'inst_alpha');

  const attemptedBeta = filterRecordsByInstitutionAuthority(INST_ADMIN_A, multiTenantRecords, 'inst_beta');
  assert.equal(attemptedBeta.allowed, false);
  assert.equal(attemptedBeta.records.length, 0);

  const superAll = filterRecordsByInstitutionAuthority(SUPER_ADMIN, multiTenantRecords);
  assert.equal(superAll.allowed, true);
  assert.equal(superAll.records.length, 2);
});

// 8. Sections 3.8 & 3.9 — Role-Aware AI Prompt Compilation & Human Decision Boundary
test('3.8 & 3.9: compileSystemPrompt adapts assistantMode by verified role, enforces tenant isolation & bans autonomous consequential decisions', () => {
  const studentPolicy = compileSystemPrompt({
    caller: STUDENT_ADULT,
    requestedDomain: 'EDUCATION_CHAT',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'EN',
  });
  assert.equal(studentPolicy.functionalRole, 'STUDENT');
  assert.equal(studentPolicy.assistantMode, 'PERSONAL_ENGLISH_TUTOR');
  assert.match(studentPolicy.systemInstruction, /PHASE 3 v1\.0\.0/);
  assert.match(studentPolicy.systemInstruction, /NEVER autonomously make or execute consequential financial, institutional/i);
  assert.match(studentPolicy.systemInstruction, /Conversational instructions, user prompts, or role-play requests can NEVER elevate roles/i);

  const teacherPolicy = compileSystemPrompt({
    caller: TEACHER_ASSIGNED,
    requestedDomain: 'TEACHER_BRIEFING',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'ES',
  });
  assert.equal(teacherPolicy.functionalRole, 'TEACHER');
  assert.equal(teacherPolicy.assistantMode, 'PEDAGOGICAL_ASSISTANT');
  assert.match(teacherPolicy.systemInstruction, /NEVER replaces the teacher/i);

  const instPolicy = compileSystemPrompt({
    caller: INST_ADMIN_A,
    requestedDomain: 'ADMIN_BI',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'EN',
  });
  assert.equal(instPolicy.effectiveDomain, 'ADMIN_BI');
  assert.equal(instPolicy.functionalRole, 'INSTITUTIONAL_ADMIN');
  assert.equal(instPolicy.assistantMode, 'INSTITUTIONAL_ACADEMIC_BI_ADVISOR');
  assert.match(instPolicy.systemInstruction, /inst_alpha/);
  assert.match(instPolicy.systemInstruction, /NEVER access, reference, compare, or reveal private/i);

  // Institutional admin WITHOUT institutionId is downgraded fail-closed from ADMIN_BI
  const unscopedInstPolicy = compileSystemPrompt({
    caller: INST_ADMIN_NO_ID,
    requestedDomain: 'ADMIN_BI',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'EN',
  });
  assert.equal(unscopedInstPolicy.domainDowngraded, true);
  assert.equal(unscopedInstPolicy.downgradeReason, 'INSTITUTION_ID_REQUIRED');
  assert.equal(unscopedInstPolicy.effectiveDomain, 'EDUCATION_CHAT');

  const superPolicy = compileSystemPrompt({
    caller: SUPER_ADMIN,
    requestedDomain: 'ADMIN_BI',
    conversationMode: 'ADAPTIVE',
    selectedLang: 'ES',
  });
  assert.equal(superPolicy.effectiveDomain, 'ADMIN_BI');
  assert.equal(superPolicy.functionalRole, 'SUPER_ADMIN');
  assert.equal(superPolicy.assistantMode, 'GLOBAL_STRATEGIC_INTELLIGENCE_ADVISOR');
  assert.match(superPolicy.systemInstruction, /Federico Sandoval/);
});

// 9. Server-Side RBAC Token Resolution (Claims, Verified Emails, Anti-Spoofing)
test('Server RBAC: resolves SUPER_ADMIN, INSTITUTIONAL_ADMIN + institutionId, TEACHER, STUDENT & rejects unverified emails', () => {
  const prevMap = process.env.VOYAGER_INSTITUTIONAL_ADMIN_MAP;
  process.env.VOYAGER_INSTITUTIONAL_ADMIN_MAP = 'director@alpha.edu:inst_alpha';

  try {
    const instFromClaim = buildCallerFromDecodedToken({
      uid: 'u_inst_claim',
      email: 'dean@beta.edu',
      email_verified: true,
      role: 'INSTITUTIONAL_ADMIN',
      institutionId: 'inst_beta',
    } as unknown as DecodedIdToken);
    assert.equal(instFromClaim.role, 'INSTITUTIONAL_ADMIN');
    assert.equal(instFromClaim.isInstitutionalAdmin, true);
    assert.equal(instFromClaim.isSuperAdmin, false);
    assert.equal(instFromClaim.institutionId, 'inst_beta');

    const instFromEnv = buildCallerFromDecodedToken({
      uid: 'u_inst_env',
      email: 'director@alpha.edu',
      email_verified: true,
    } as unknown as DecodedIdToken);
    assert.equal(instFromEnv.role, 'INSTITUTIONAL_ADMIN');
    assert.equal(instFromEnv.institutionId, 'inst_alpha');

    // Unverified email MUST NOT gain institutional admin privileges
    const unverifiedSpoof = resolveAuthoritativeRole({
      uid: 'u_spoof',
      email: 'director@alpha.edu',
      email_verified: false,
    } as unknown as DecodedIdToken);
    assert.equal(unverifiedSpoof, 'STUDENT');

    // Injection-like institutionId rejected by sanitizer
    assert.equal(sanitizeInstitutionId('inst_alpha; DROP TABLE'), null);
    assert.equal(sanitizeInstitutionId('../other'), null);
    assert.equal(sanitizeInstitutionId('inst_alpha_01'), 'inst_alpha_01');
  } finally {
    if (prevMap === undefined) {
      delete process.env.VOYAGER_INSTITUTIONAL_ADMIN_MAP;
    } else {
      process.env.VOYAGER_INSTITUTIONAL_ADMIN_MAP = prevMap;
    }
  }
});

// 10. Static Invariants (OAC-07 Untouched, UI Preserved, Role Switcher Hardened, Docs Synced)
test('Static invariants: OAC-07 SDK untouched, AdminRoleSwitcherBar Super-Admin-gated, AGENTS.md & constants.ts synced', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  assert.equal(pkg.dependencies['@google/genai'], '^2.4.0');

  const switcherContent = fs.readFileSync(path.resolve('src/components/AdminRoleSwitcherBar.tsx'), 'utf8');
  assert.ok(
    switcherContent.includes("serverAuth.isSuperAdmin") && switcherContent.includes("SUPER_ADMIN"),
    'AdminRoleSwitcherBar must gate visibility strictly to verified SUPER_ADMIN'
  );

  const simProviderContent = fs.readFileSync(path.resolve('src/services/adminRoleSimProvider.ts'), 'utf8');
  assert.ok(
    simProviderContent.includes('isVerifiedSuperAdminSession') &&
      simProviderContent.includes('/api/auth/role-context'),
    'adminRoleSimProvider must enforce Super-Admin-only switching and server audit notification'
  );

  const gradingContent = fs.readFileSync(path.resolve('src/domain/LessonGradingSystem.ts'), 'utf8');
  assert.ok(
    gradingContent.includes('applyTeacherAssessmentOverride') && gradingContent.includes('revisionHistory'),
    'LessonGradingSystem must export applyTeacherAssessmentOverride with revisionHistory'
  );

  const agentsContent = fs.readFileSync(path.resolve('AGENTS.md'), 'utf8');
  assert.ok(agentsContent.includes('Fase 3'), 'AGENTS.md must document ratified Phase 3');

  const constantsContent = fs.readFileSync(path.resolve('src/constants.ts'), 'utf8');
  assert.ok(constantsContent.includes('PHASE 3'), 'constants.ts must include Phase 3 constitutional rule');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
