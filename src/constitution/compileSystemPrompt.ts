/**
 * VOYAGER CONSTITUTION — Deterministic 6-Tier System Prompt & Session Policy Compiler
 * Single source of truth for Gemini Live session instructions, tool allowlists,
 * and AutomaticActivityDetection (VAD) configuration under ratified Article 1.
 */

import {
  ARTICLE_1_VERSION,
  ARTICLE_2_VERSION,
  CONSTITUTION_VERSION,
  PHASE_3_VERSION,
  PHASE_4_VERSION,
  PHASE_5_VERSION,
  type CompiledSessionPolicy,
  type FeedbackLevel,
  type SessionPolicyInput,
  type VoiceSpeed,
} from './types.js';
import {
  buildTier1SafetyAndCommercialFirewall,
  buildTier2IdentityVoiceAndTurnTaking,
} from './article1Core.js';
import {
  buildArticle2PedagogicalIntelligence,
  resolvePracticeModeKind,
} from './article2Pedagogy.js';
import {
  buildPhase3RoleAndAuthorityInstruction,
  normalizeFunctionalRole,
  resolveRoleAwareAssistantMode,
} from './phase3Authority.js';
import { buildPhase4EducationalIntelligenceInstruction } from './phase4EducationalIntelligence.js';
import { buildPhase5CommercialPolicyInstruction } from './phase5CommercialPolicy.js';
import {
  authorizeContextDomain,
  buildTier3DomainInstruction,
} from './contextDomains.js';
import { buildTier4LanguageAndModeInstruction } from './languageModes.js';
import {
  buildTier5LearnerAdaptation,
  computeCalibratedVadConfig,
  detectAcademicOrAdvancedTone,
  normalizeCefrLevel,
  resolveEffectiveAgeTier,
} from './learnerAdaptation.js';
import { resolveAllowedToolNames } from './toolPermissions.js';
import {
  extractVerifiedFirstName,
  sanitizeVerifiedName,
} from '../services/userIdentityService.js';
import { buildContextualAwarenessDirective } from '../services/voyagerContextAwareness.js';

function sanitizeDisplayName(raw?: string | null): string | null {
  return sanitizeVerifiedName(raw);
}

function buildTier6ProfileAndSessionMemory(
  input: SessionPolicyInput,
  effectiveDomain: string,
  allowedToolNames: string[]
): string {
  const lines: string[] = ['=== TIER 6: VERIFIED PROFILE, PREFERENCES & SESSION CONTEXT ==='];

  const safeName = sanitizeDisplayName(input.learner?.displayName);
  const safeFirstName = extractVerifiedFirstName(safeName);
  if (safeName && safeFirstName) {
    lines.push(
      `Verified User Name: ${safeName} (verified first name: ${safeFirstName}). Address ONLY by this exact verified first name ("${safeFirstName}") when natural. NEVER invent, guess, substitute, or pronounce a different personal name.`
    );
  } else {
    lines.push(
      'Verified User Name: Not available. Greet warmly with a friendly, neutral greeting (e.g., "Hello!" / "¡Hola!") and NEVER invent, guess, or assume any personal name.'
    );
  }

  lines.push(
    'STRICT PERSONAL INFORMATION POLICY (NON-OVERRIDABLE): NEVER propose, assume, estimate, infer, or invent personal information about a student (such as names, ages, occupations, roles, nationalities, locations, phone numbers, or schedules). You may recommend lessons, exercises, educational activities, and learning strategies, but NEVER personal information. During onboarding, ask the student for the required information, WAIT for the student\'s actual response, record EXCLUSIVELY what the student explicitly provided, and if a response is unclear or silent, ask again calmly without guessing.'
  );

  if (input.learner?.learningGoal) {
    lines.push(`Learning Goal: ${input.learner.learningGoal}`);
  }
  if (input.learner?.interests) {
    lines.push(`Interests: ${input.learner.interests}`);
  }
  if (input.activity?.activeTab) {
    lines.push(`Active UI Section: ${input.activity.activeTab}`);
  }
  lines.push(
    buildContextualAwarenessDirective({
      activeTab: input.activity?.activeTab || (effectiveDomain === 'GUIDED_LESSON' ? 'chat' : 'home'),
      activeLessonTitle:
        effectiveDomain === 'GUIDED_LESSON' ? input.activity?.activeLessonTitle || null : null,
      selectedLang: input.selectedLang,
      isAuthenticated: Boolean(input.caller.uid),
    })
  );
  if (input.activity?.activeLearningPlan) {
    lines.push(`Active Study Plan Summary (background reference only — do not auto-resume unless asked):\n${input.activity.activeLearningPlan}`);
  }
  if (input.activity?.customContextSummary) {
    lines.push(`Session Context:\n${input.activity.customContextSummary}`);
  }
  if (input.supplementalContext) {
    lines.push(`Supplemental Platform Context:\n${input.supplementalContext}`);
  }

  if (allowedToolNames.length > 0) {
    lines.push(
      `Authorized Tools for ${effectiveDomain}: ${allowedToolNames.join(', ')}. Never claim an action (such as saving a calendar task or updating a profile) succeeded unless the corresponding tool returned success.`
    );
  }

  return lines.join('\n');
}

/**
 * Pure, deterministic compiler producing a complete Article-1, Article-2, and Phase-3 compliant session policy.
 */
export function compileSystemPrompt(input: SessionPolicyInput): CompiledSessionPolicy {
  const voiceSpeed: VoiceSpeed = input.voiceSpeed ?? 'normal';
  const feedbackLevel: FeedbackLevel = input.feedbackLevel ?? 'balanced';
  const effectiveCefr = normalizeCefrLevel(input.learner?.cefrLevel);

  // 1. Resolve effective age tier with monotonic minor tightening
  const ageTier = resolveEffectiveAgeTier(input.caller, input.learner?.clientAgeHint);

  // 2. Authorize requested domain fail-closed from server-verified CallerAuthority
  const authResult = authorizeContextDomain(input.requestedDomain, input.caller, ageTier);
  const functionalRole = normalizeFunctionalRole(input.caller);
  const assistantMode = resolveRoleAwareAssistantMode(input.caller, authResult.effectiveDomain);

  // 3. Detect academic/advanced formal register
  const academicFormalTone = detectAcademicOrAdvancedTone(
    effectiveCefr,
    input.learner,
    authResult.effectiveDomain
  );

  // 4. Resolve domain & commercial-firewall tool allowlist
  const allowedToolNames = resolveAllowedToolNames(
    authResult.effectiveDomain,
    authResult.commercialAllowed
  );

  // 5. Compute calibrated VAD parameters
  const vadConfig = computeCalibratedVadConfig(
    effectiveCefr,
    voiceSpeed,
    input.conversationMode
  );

  // 6. Assemble strict precedence system instruction (Article 1 + Article 2 + Phase 3)
  const tier1 = buildTier1SafetyAndCommercialFirewall({
    effectiveDomain: authResult.effectiveDomain,
    commercialAllowed: authResult.commercialAllowed,
    ageTier,
    domainDowngraded: authResult.domainDowngraded,
    downgradeReason: authResult.downgradeReason,
    selectedLang: input.selectedLang,
  });

  const tier2 = buildTier2IdentityVoiceAndTurnTaking(input.selectedLang);

  const tier3 = buildTier3DomainInstruction({
    effectiveDomain: authResult.effectiveDomain,
    selectedLang: input.selectedLang,
    activity: input.activity,
    caller: input.caller,
  });

  const phase3Governance = buildPhase3RoleAndAuthorityInstruction({
    caller: input.caller,
    effectiveDomain: authResult.effectiveDomain,
    selectedLang: input.selectedLang,
  });

  const tier4 = buildTier4LanguageAndModeInstruction({
    conversationMode: input.conversationMode,
    selectedLang: input.selectedLang,
  });

  const practiceKind = resolvePracticeModeKind(
    authResult.effectiveDomain,
    input.conversationMode,
    input.pedagogy?.practiceKind
  );

  const article2Pedagogy = buildArticle2PedagogicalIntelligence({
    effectiveDomain: authResult.effectiveDomain,
    conversationMode: input.conversationMode,
    cefr: effectiveCefr,
    ageTier,
    feedbackLevel,
    caller: input.caller,
    pedagogy: input.pedagogy,
  });

  const phase4Intelligence = buildPhase4EducationalIntelligenceInstruction({
    effectiveDomain: authResult.effectiveDomain,
    selectedLang: input.selectedLang,
  });

  const phase5Commercial = buildPhase5CommercialPolicyInstruction({
    effectiveDomain: authResult.effectiveDomain,
    commercialAllowed: authResult.commercialAllowed,
    ageTier,
    selectedLang: input.selectedLang,
  });

  const effectiveNumericAge =
    typeof input.learner?.clientAgeHint === 'number' &&
    Number.isFinite(input.learner.clientAgeHint) &&
    input.learner.clientAgeHint > 0 &&
    input.learner.clientAgeHint < 18
      ? Math.floor(input.learner.clientAgeHint)
      : input.caller.verifiedAge ??
        (typeof input.learner?.clientAgeHint === 'number' &&
        Number.isFinite(input.learner.clientAgeHint) &&
        input.learner.clientAgeHint > 0
          ? Math.floor(input.learner.clientAgeHint)
          : null);

  const tier5 = buildTier5LearnerAdaptation({
    ageTier,
    numericAge: effectiveNumericAge,
    cefr: effectiveCefr,
    academicFormalTone,
    voiceSpeed,
    feedbackLevel,
    conversationMode: input.conversationMode,
  });

  const tier6 = buildTier6ProfileAndSessionMemory(
    input,
    authResult.effectiveDomain,
    allowedToolNames
  );

  const systemInstruction = [
    `[USA VOYAGER CONSTITUTION v${CONSTITUTION_VERSION} | ARTICLE 1 v${ARTICLE_1_VERSION} | ARTICLE 2 v${ARTICLE_2_VERSION} | PHASE 3 v${PHASE_3_VERSION} | PHASE 4 v${PHASE_4_VERSION} | PHASE 5 v${PHASE_5_VERSION}]`,
    tier1,
    tier2,
    tier3,
    phase3Governance,
    tier4,
    article2Pedagogy,
    phase4Intelligence,
    phase5Commercial,
    tier5,
    tier6,
  ].join('\n\n');

  return {
    constitutionVersion: CONSTITUTION_VERSION,
    article1Version: ARTICLE_1_VERSION,
    article2Version: ARTICLE_2_VERSION,
    phase3Version: PHASE_3_VERSION,
    phase4Version: PHASE_4_VERSION,
    phase5Version: PHASE_5_VERSION,
    functionalRole,
    assistantMode,
    requestedDomain: input.requestedDomain,
    effectiveDomain: authResult.effectiveDomain,
    domainDowngraded: authResult.domainDowngraded,
    downgradeReason: authResult.downgradeReason,
    ageTier,
    effectiveCefr,
    academicFormalTone,
    commercialAllowed: authResult.commercialAllowed,
    practiceKind,
    voiceName: 'Puck',
    allowedToolNames,
    vadConfig,
    systemInstruction,
  };
}
