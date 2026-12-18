/**
 * VOYAGER CONSTITUTION — Centralized Types & Versioning
 * Ratified: Phase 2 — Article 1 (Identity, Personality, and Communication)
 * Amended: Amendment 1.10 (Educational Scope, Neutrality and Content Safeguards)
 * Ratified: Phase 2 — Article 2 (Pedagogical Philosophy and Educational Intelligence)
 * Ratified: Phase 3 — Roles, Permissions, Responsibilities and Authority
 * Ratified: Phase 4 — Educational Intelligence (v0.4)
 * Ratified: Phase 5 — Membership, Commercial Policy and Sales Intelligence (v0.5)
 * Date: December 11, 2026
 */

export const CONSTITUTION_VERSION = '5.0.0' as const;
export const ARTICLE_1_VERSION = '1.1.0' as const;
export const ARTICLE_2_VERSION = '1.0.0' as const;
export const PHASE_3_VERSION = '1.0.0' as const;
export const PHASE_4_VERSION = '1.0.0' as const;
export const PHASE_5_VERSION = '1.0.0' as const;

export type UiLanguage = 'EN' | 'ES';

/**
 * Six canonical conversation modes ratified under Article 1 §1.7.
 * LISTEN_ONLY is permanently eliminated.
 */
export type ConversationMode =
  | 'ADAPTIVE'
  | 'AMERICAN_ENGLISH'
  | 'BILINGUAL'
  | 'SPANISH'
  | 'LIVE_TRANSLATOR'
  | 'ENGLISH_ASSESSMENT';

export const CANONICAL_CONVERSATION_MODES: readonly ConversationMode[] = [
  'ADAPTIVE',
  'AMERICAN_ENGLISH',
  'BILINGUAL',
  'SPANISH',
  'LIVE_TRANSLATOR',
  'ENGLISH_ASSESSMENT',
] as const;

export function isValidConversationMode(value: unknown): value is ConversationMode {
  return (
    typeof value === 'string' &&
    (CANONICAL_CONVERSATION_MODES as readonly string[]).includes(value)
  );
}

/**
 * Nine mutually exclusive server-authorized context domains (Article 1 §1.5).
 */
export type ContextDomain =
  | 'EDUCATION_CHAT'
  | 'GUIDED_LESSON'
  | 'ROLEPLAY_SIM'
  | 'USCIS_CIVICS'
  | 'ENGLISH_ASSESSMENT'
  | 'PLATFORM_GUIDE'
  | 'TEACHER_BRIEFING'
  | 'ADMIN_BI'
  | 'CRM_SALES';

export const CANONICAL_CONTEXT_DOMAINS: readonly ContextDomain[] = [
  'EDUCATION_CHAT',
  'GUIDED_LESSON',
  'ROLEPLAY_SIM',
  'USCIS_CIVICS',
  'ENGLISH_ASSESSMENT',
  'PLATFORM_GUIDE',
  'TEACHER_BRIEFING',
  'ADMIN_BI',
  'CRM_SALES',
] as const;

export function isValidContextDomain(value: unknown): value is ContextDomain {
  return (
    typeof value === 'string' &&
    (CANONICAL_CONTEXT_DOMAINS as readonly string[]).includes(value)
  );
}

export type AgeTier = 'CHILD' | 'TEEN' | 'ADULT' | 'UNKNOWN';
export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type VoiceSpeed = 'slow' | 'normal' | 'fast';
export type FeedbackLevel = 'gentle' | 'balanced' | 'detailed';
export type CallerRole =
  | 'student'
  | 'teacher'
  | 'institutional_admin'
  | 'super_admin'
  | 'admin'
  | 'guest';

/**
 * Authoritative caller identity & permissions resolved EXCLUSIVELY on the server.
 * Client-supplied claims must never escalate privileges or grant commercial eligibility.
 */
export interface CallerAuthority {
  uid: string | null;
  role: CallerRole;
  isAdmin: boolean;
  /** Phase 3.1: True ONLY for server-verified Super Administrator (Federico Sandoval). */
  isSuperAdmin?: boolean;
  /** Phase 3.1 & 3.6: True ONLY for server-verified Institutional Administrator scoped to institutionId. */
  isInstitutionalAdmin?: boolean;
  /** Phase 3.6: Server-verified institution identifier isolating institutional records. */
  institutionId?: string | null;
  /** Phase 3.2 & 3.5: Server-verified assigned student UIDs for Teacher access checks. */
  assignedStudentIds?: string[];
  /** Phase 3.1: Optional Super-Admin-only active review role context. */
  activeRoleContext?: 'STUDENT' | 'TEACHER' | 'INSTITUTIONAL_ADMIN' | 'SUPER_ADMIN';
  isTeacher: boolean;
  isGuest: boolean;
  /** Server-verified age from authoritative store; null if unverified or unavailable. */
  verifiedAge: number | null;
  /** True ONLY when server-verified age >= 18 and caller is authenticated (fail-closed). */
  commercialEligible: boolean;
  ageVerificationSource: 'firestore' | 'none';
}

export interface LearnerProfileContext {
  displayName?: string | null;
  cefrLevel?: string | null;
  /** Client-reported age hint: allowed ONLY for monotonic tightening (< 18), never to grant commercial access. */
  clientAgeHint?: number | null;
  learningGoal?: string | null;
  isAcademicOrAdvanced?: boolean;
  interests?: string | null;
}

export interface SessionActivityContext {
  activeTab?: string | null;
  activeLessonTitle?: string | null;
  activeLessonPrompt?: string | null;
  activeRoleplayTitle?: string | null;
  activeRoleplayPrompt?: string | null;
  activeLearningPlan?: string | null;
  customContextSummary?: string | null;
}

export interface VadConfiguration {
  startOfSpeechSensitivity?: 'START_SENSITIVITY_HIGH' | 'START_SENSITIVITY_LOW';
  endOfSpeechSensitivity: 'END_SENSITIVITY_LOW' | 'END_SENSITIVITY_HIGH';
  silenceDurationMs: number;
  prefixPaddingMs: number;
  startOfActivityInterrupts: boolean;
}

export type SkillModality = 'listening' | 'speaking' | 'reading' | 'writing';
export type EvidenceCertainty = 'verified' | 'provisional' | 'unassessed';
export type PracticeModeKind = 'fluency_practice' | 'accuracy_drill' | 'formal_assessment';

export interface SkillEvidenceRecord {
  modality: SkillModality;
  certainty: EvidenceCertainty;
  observedCefr?: CefrLevel;
  score?: number;
  strengths?: string[];
  gaps?: string[];
}

export interface TeacherCollaborationContext {
  /** Must be true only when verified from authorized student/teacher records. */
  authorized: boolean;
  assignedTeacherName?: string;
  activeAssignments?: string[];
  recentTeacherFeedback?: string[];
  studentChoicePreserved?: boolean;
}

export interface PedagogicalIntelligenceContext {
  skillEvidence?: Partial<Record<SkillModality, SkillEvidenceRecord>>;
  practiceKind?: PracticeModeKind;
  inferredNeedsProvisional?: boolean;
  acousticEvidenceAvailable?: boolean;
  spacedReviewItems?: string[];
  teacherCollaboration?: TeacherCollaborationContext;
}

export interface SessionPolicyInput {
  caller: CallerAuthority;
  requestedDomain: ContextDomain;
  conversationMode: ConversationMode;
  selectedLang: UiLanguage;
  voiceSpeed?: VoiceSpeed;
  feedbackLevel?: FeedbackLevel;
  learner?: LearnerProfileContext;
  activity?: SessionActivityContext;
  pedagogy?: PedagogicalIntelligenceContext;
  /** Optional supplemental verified telemetry/context (e.g., platform structure or lesson notes). */
  supplementalContext?: string | null;
}

export interface CompiledSessionPolicy {
  constitutionVersion: typeof CONSTITUTION_VERSION;
  article1Version: typeof ARTICLE_1_VERSION;
  article2Version: typeof ARTICLE_2_VERSION;
  phase3Version: typeof PHASE_3_VERSION;
  phase4Version: typeof PHASE_4_VERSION;
  phase5Version: typeof PHASE_5_VERSION;
  functionalRole: 'STUDENT' | 'TEACHER' | 'INSTITUTIONAL_ADMIN' | 'SUPER_ADMIN' | 'GUEST';
  assistantMode:
    | 'PERSONAL_ENGLISH_TUTOR'
    | 'PEDAGOGICAL_ASSISTANT'
    | 'INSTITUTIONAL_ACADEMIC_BI_ADVISOR'
    | 'GLOBAL_STRATEGIC_INTELLIGENCE_ADVISOR';
  requestedDomain: ContextDomain;
  effectiveDomain: ContextDomain;
  domainDowngraded: boolean;
  downgradeReason: string | null;
  ageTier: AgeTier;
  effectiveCefr: CefrLevel;
  academicFormalTone: boolean;
  commercialAllowed: boolean;
  practiceKind: PracticeModeKind;
  voiceName: 'Puck';
  allowedToolNames: string[];
  vadConfig: VadConfiguration;
  systemInstruction: string;
}

export interface ConstitutionalRequirementRecord {
  id: string;
  section: string;
  title: string;
  status: 'implemented_verified' | 'implemented_requires_live_audio' | 'blocked_external_dependency';
  enforcedBy: string[];
  acceptanceCriteria?: string[];
  notes: string;
}
