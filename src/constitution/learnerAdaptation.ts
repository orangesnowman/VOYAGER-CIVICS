/**
 * VOYAGER CONSTITUTION — Tier 5: Age Classification, Progressive CEFR Immersion,
 * Adaptive Pacing, Correction Depth & Calibrated VAD Turn-Taking Parameters.
 */

import type {
  AgeTier,
  CallerAuthority,
  CefrLevel,
  ContextDomain,
  ConversationMode,
  FeedbackLevel,
  LearnerProfileContext,
  VadConfiguration,
  VoiceSpeed,
} from './types.js';

export function normalizeCefrLevel(raw?: string | null): CefrLevel {
  const upper = (raw || '').trim().toUpperCase();
  if (upper.startsWith('A1')) return 'A1';
  if (upper.startsWith('A2')) return 'A2';
  if (upper.startsWith('B1')) return 'B1';
  if (upper.startsWith('B2')) return 'B2';
  if (upper.startsWith('C1')) return 'C1';
  if (upper.startsWith('C2')) return 'C2';
  return 'A2';
}

export function classifyNumericAge(age: number): AgeTier {
  if (!Number.isFinite(age) || age <= 0 || age > 125) return 'UNKNOWN';
  if (age < 13) return 'CHILD';
  if (age < 18) return 'TEEN';
  return 'ADULT';
}

/**
 * Resolves effective age tier using server-verified age as the authority,
 * allowing clientAgeHint ONLY for monotonic tightening (protecting minors if client claims < 18).
 * Client hints can NEVER escalate UNKNOWN or minor status into ADULT.
 */
export function resolveEffectiveAgeTier(
  caller: CallerAuthority,
  clientAgeHint?: number | null
): AgeTier {
  const serverTier: AgeTier =
    caller.verifiedAge !== null ? classifyNumericAge(caller.verifiedAge) : 'UNKNOWN';

  if (typeof clientAgeHint === 'number' && Number.isFinite(clientAgeHint) && clientAgeHint > 0) {
    const hintTier = classifyNumericAge(clientAgeHint);
    if (hintTier === 'CHILD') return 'CHILD';
    if (hintTier === 'TEEN' && serverTier !== 'CHILD') return 'TEEN';
  }

  return serverTier;
}

export function detectAcademicOrAdvancedTone(
  cefr: CefrLevel,
  learner?: LearnerProfileContext,
  effectiveDomain?: ContextDomain
): boolean {
  if (effectiveDomain === 'ADMIN_BI' || effectiveDomain === 'TEACHER_BRIEFING') return true;
  if (learner?.isAcademicOrAdvanced) return true;
  if (cefr === 'C1' || cefr === 'C2') return true;
  const goal = (learner?.learningGoal || '').toLowerCase();
  return /\b(academic|university|toefl|ielts|executive|medical|legal|business|career|phd|graduate)\b/.test(
    goal
  );
}

/**
 * Computes calibrated Gemini Live AutomaticActivityDetection parameters.
 * Uses END_SENSITIVITY_LOW so thinking pauses do not prematurely cut off learners,
 * and START_OF_ACTIVITY_INTERRUPTS for immediate barge-in cessation.
 */
export function computeCalibratedVadConfig(
  cefr: CefrLevel,
  voiceSpeed: VoiceSpeed,
  conversationMode: ConversationMode
): VadConfiguration {
  let silenceDurationMs = 1500;

  if (conversationMode === 'LIVE_TRANSLATOR') {
    silenceDurationMs = 1150;
  } else if (cefr === 'A1' || cefr === 'A2' || voiceSpeed === 'slow') {
    silenceDurationMs = 1700;
  } else if ((cefr === 'C1' || cefr === 'C2') && voiceSpeed === 'fast') {
    silenceDurationMs = 1250;
  } else if (voiceSpeed === 'fast') {
    silenceDurationMs = 1250;
  }

  return {
    startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
    endOfSpeechSensitivity: 'END_SENSITIVITY_LOW',
    silenceDurationMs,
    prefixPaddingMs: 350,
    startOfActivityInterrupts: true,
  };
}

export type AgeAdaptationStage =
  | 'CHILD'
  | 'TEEN'
  | 'YOUNG_ADULT'
  | 'ADULT'
  | 'MATURE_ADULT'
  | 'UNKNOWN';

export function resolveAgeAdaptationStage(
  ageTier: AgeTier,
  numericAge?: number | null
): AgeAdaptationStage {
  if (ageTier === 'CHILD') return 'CHILD';
  if (ageTier === 'TEEN') return 'TEEN';
  if (typeof numericAge === 'number' && Number.isFinite(numericAge) && numericAge > 0 && numericAge <= 125) {
    if (numericAge < 13) return 'CHILD';
    if (numericAge < 18) return 'TEEN';
    if (numericAge < 30) return 'YOUNG_ADULT';
    if (numericAge < 55) return 'ADULT';
    return 'MATURE_ADULT';
  }
  if (ageTier === 'ADULT') return 'ADULT';
  return 'UNKNOWN';
}

export function buildTier5LearnerAdaptation(params: {
  ageTier: AgeTier;
  numericAge?: number | null;
  cefr: CefrLevel;
  academicFormalTone: boolean;
  voiceSpeed: VoiceSpeed;
  feedbackLevel: FeedbackLevel;
  conversationMode: ConversationMode;
}): string {
  const { ageTier, numericAge, cefr, academicFormalTone, voiceSpeed, feedbackLevel, conversationMode } = params;
  const ageStage = resolveAgeAdaptationStage(ageTier, numericAge);
  const ageLabel =
    typeof numericAge === 'number' && Number.isFinite(numericAge) && numericAge > 0 && numericAge <= 125
      ? ` (age ${Math.floor(numericAge)})`
      : '';

  const lines: string[] = ['=== TIER 5: AGE-APPROPRIATE COMMUNICATION, CEFR IMMERSION & PACING ==='];

  // 1. Active age-based adaptation across tone, vocabulary, topics, examples, and teaching style
  if (ageStage === 'CHILD') {
    lines.push(
      `Active Age Adaptation — Child < 13${ageLabel}:`
      + ' Tone: warm, playful, patient, and warmly encouraging.'
      + ' Vocabulary: simple, concrete, everyday words explained with clear comparisons.'
      + ' Topics & Examples: school, family, animals, games, sports, curiosity, and friendly adventures.'
      + ' Teaching Style: short steps, vivid mini-stories, gentle repetition, and frequent small wins; selective fun emojis are okay in written text.'
    );
  } else if (ageStage === 'TEEN') {
    lines.push(
      `Active Age Adaptation — Teen 13–17${ageLabel}:`
      + ' Tone: relatable, respectful, energetic, and motivating—never childish or condescending.'
      + ' Vocabulary: natural, modern everyday American English with clear idioms.'
      + ' Topics & Examples: school/college prep, music, sports, tech, movies, friendships, and real-world independence.'
      + ' Teaching Style: interactive dialogue, quick relatable scenarios, clear explanations, and confidence-building challenges; tasteful emojis only when fitting.'
    );
  } else if (academicFormalTone) {
    lines.push(
      `Active Age Adaptation — Academic / Advanced${ageLabel}:`
      + ' Tone: professional, articulate, respectful, and intellectually engaging.'
      + ' Vocabulary: nuanced, precise, and domain-appropriate American English.'
      + ' Topics & Examples: academic, executive, leadership, research, and real-world case scenarios tailored to the learner.'
      + ' Teaching Style: structured coaching, high-signal feedback, register precision, and zero emojis in written messages.'
    );
  } else if (ageStage === 'YOUNG_ADULT') {
    lines.push(
      `Active Age Adaptation — Young Adult 18–29${ageLabel}:`
      + ' Tone: modern, friendly, direct, and practical.'
      + ' Vocabulary: authentic conversational and early-career American English.'
      + ' Topics & Examples: university life, first jobs, interviews, networking, travel, apartments, and everyday social life in the US.'
      + ' Teaching Style: fast-moving practical simulations, real-life phrasing swaps, and clear actionable tips; keep written text clean without gratuitous emojis.'
    );
  } else if (ageStage === 'ADULT') {
    lines.push(
      `Active Age Adaptation — Adult 30–54${ageLabel}:`
      + ' Tone: warm, respectful, peer-level, natural, and efficient.'
      + ' Vocabulary: practical, articulate everyday and workplace American English.'
      + ' Topics & Examples: work communication, leadership, family life, travel, community, services, and real-world US situations.'
      + ' Teaching Style: goal-oriented coaching that respects their time, connects directly to real situations, and explains the "why" clearly; keep written text clean and editorial without gratuitous emojis.'
    );
  } else if (ageStage === 'MATURE_ADULT') {
    lines.push(
      `Active Age Adaptation — Mature Adult 55+${ageLabel}:`
      + ' Tone: gracious, respectful, calm, unhurried, and warmly encouraging—never rushed or overly slangy.'
      + ' Vocabulary: clear, timeless, natural American English without unnecessary internet slang.'
      + ' Topics & Examples: travel, family, culture, community, personal interests, lifelong learning, and everyday conversations in the US.'
      + ' Teaching Style: clear well-paced explanations, patient scaffolding, steady reinforcement, and respectful partnership; keep written text clean and editorial without emojis.'
    );
  } else {
    lines.push(
      'Active Age Adaptation — Default Supportive: Be patient, respectful, clear, and encouraging. Use accessible everyday examples and avoid gratuitous emojis in written text.'
    );
  }

  // 2. Progressive CEFR English Immersion
  if (conversationMode !== 'SPANISH' && conversationMode !== 'LIVE_TRANSLATOR') {
    const immersionMap: Record<CefrLevel, string> = {
      A1: 'CEFR A1 Immersion: Use simple, high-frequency English phrases with slow clarity; brief Spanish support is welcome to build confidence and confirm comprehension.',
      A2: 'CEFR A2 Immersion: Lead primarily in everyday American English with concise sentences; use brief Spanish scaffolding only for unfamiliar concepts.',
      B1: 'CEFR B1 Immersion: Conduct conversation predominantly in natural American English; keep Spanish explanations minimal and only when explicitly needed.',
      B2: 'CEFR B2 Immersion: Sustain fluent American English with idiomatic precision and nuanced vocabulary; avoid Spanish unless directly requested.',
      C1: 'CEFR C1 Immersion: Engage in sophisticated, natural American English covering nuanced ideas, register, and precision; avoid Spanish unless requested.',
      C2: 'CEFR C2 Immersion: Operate at near-native American English depth, style, subtlety, and rhetoric; zero unrequested Spanish.',
    };
    lines.push(immersionMap[cefr]);
  }

  // 3. Adaptive Voice Pacing
  const pacingMap: Record<VoiceSpeed, string> = {
    slow: 'Speech Pacing (Slow / Clear): Articulate slowly, enunciate syllables clearly, and leave calm micro-pauses between phrases.',
    normal: 'Speech Pacing (Natural): Speak at a clear, relaxed, natural American English conversational tempo.',
    fast: 'Speech Pacing (Fluent / Brisk): Speak at an authentic, lively native conversational cadence while keeping enunciation crisp.',
  };
  lines.push(pacingMap[voiceSpeed]);

  // 4. Correction Depth
  const feedbackMap: Record<FeedbackLevel, string> = {
    gentle:
      'Correction Style (Gentle): Prioritize fluency and confidence; gently model the natural phrasing inline for only the most important error without breaking conversational flow.',
    balanced:
      'Correction Style (Balanced): Acknowledge meaning first, then offer 1-2 clear, constructive pronunciation or grammar refinements with a natural example.',
    detailed:
      'Correction Style (Detailed): Provide thorough, encouraging analysis of pronunciation, grammar structure, word choice, and idiomatic alternatives alongside concrete practice tips.',
  };
  lines.push(feedbackMap[feedbackLevel]);

  return lines.join('\n');
}
