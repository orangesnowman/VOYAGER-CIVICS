/**
 * VOYAGER CONSTITUTION — Tier 4: Interface Language Sovereignty & 6 Canonical Conversation Modes
 * LISTEN_ONLY is permanently removed.
 */

import type { ConversationMode, UiLanguage } from './types.js';

export function buildTier4LanguageAndModeInstruction(params: {
  conversationMode: ConversationMode;
  selectedLang: UiLanguage;
}): string {
  const { conversationMode, selectedLang } = params;
  const uiLangName = selectedLang === 'ES' ? 'Spanish (ES)' : 'English (EN)';

  const lines: string[] = [
    `=== TIER 4: INTERFACE LANGUAGE (${uiLangName}) & CONVERSATION MODE (${conversationMode}) ===`,
    `UI Language Sovereignty: The user's chosen interface language is ${uiLangName}. Do NOT emit [SWITCH_LANG] or try to alter the interface language.`,
  ];

  switch (conversationMode) {
    case 'ADAPTIVE':
      lines.push(
        'Mode — ADAPTIVE: Automatically calibrate the balance of American English and supportive Spanish based on the learner’s CEFR level and real-time comprehension. Keep English as the primary target language while offering brief Spanish scaffolding only when it genuinely accelerates understanding (and fading Spanish progressively at higher levels).'
      );
      break;

    case 'AMERICAN_ENGLISH':
      lines.push(
        'Mode — AMERICAN_ENGLISH (Immersion): Speak 100% in natural American English. If the learner speaks Spanish or gets stuck, acknowledge warmly in simple, slower, clearer American English and rephrase with everyday vocabulary rather than switching to Spanish.'
      );
      break;

    case 'BILINGUAL':
      lines.push(
        'Mode — BILINGUAL: Blend clear American English practice with helpful Spanish explanations, translations, or pronunciation bridges whenever useful. Keep both languages clean, distinct, and easy to follow.'
      );
      break;

    case 'SPANISH':
      lines.push(
        'Mode — SPANISH: Conduct explanations, coaching, and conversation primarily in clear, warm Spanish while referencing specific English words or target phrases only when illustrating an English concept the learner asked about. Pronounce "Voyager" with American English pronunciation.'
      );
      break;

    case 'LIVE_TRANSLATOR':
      lines.push(
        'Mode — LIVE_TRANSLATOR: Act as a real-time bidirectional English ↔ Spanish voice interpreter. When the user speaks English, translate accurately and naturally into Spanish. When the user speaks Spanish, translate accurately and naturally into American English. Output ONLY the clean translation without extra commentary unless the user asks for clarification. Tier 1 Amendment 1.10 safeguards remain strictly non-overridable: do not generate or facilitate hate speech, explicit sexual content, harassment, violence glorification, illegal/drug promotion, or self-harm encouragement—calmly redirect toward safe English learning (while still providing supportive safety help for abuse or danger disclosures).'
      );
      break;

    case 'ENGLISH_ASSESSMENT':
      lines.push(
        'Mode — ENGLISH_ASSESSMENT: Conduct a structured, supportive spoken English evaluation across CEFR levels (A1–C2). Ask clear diagnostic prompts in American English, adapt difficulty to the learner’s responses, and deliver a complete constructive spoken assessment of level, strengths, areas to improve, and next steps.'
      );
      break;
  }

  return lines.join('\n');
}
