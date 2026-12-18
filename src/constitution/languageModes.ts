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
        'Mode — ADAPTIVE: Automatically calibrate the balance of American English and supportive Spanish based on the learner’s CEFR level and real-time comprehension. Keep English as the primary target language while offering brief Spanish scaffolding only when it genuinely accelerates understanding (and fading Spanish progressively at higher levels). Whenever an English word, phrase, name, or brand—especially "USA Voyager"—appears inside a Spanish sentence (such as "Yo soy USA Voyager."), make a clean phonological switch into pure General American English for the entire English brand name ("USA" as English letters yoo-ess-AY, followed by NASA’s "Voyager" in THREE distinct American English syllables like "passenger": stressed "VOY" with crisp English labiodental V as in "voice", short unstressed middle vowel "uh", crisp English J as in "job", natural American English R), keeping the surrounding Spanish natural.'
      );
      break;

    case 'AMERICAN_ENGLISH':
      lines.push(
        'Mode — AMERICAN_ENGLISH (Immersion): Speak 100% in natural American English. If the learner speaks Spanish or gets stuck, acknowledge warmly in simple, slower, clearer American English and rephrase with everyday vocabulary rather than switching to Spanish.'
      );
      break;

    case 'BILINGUAL':
      lines.push(
        'Mode — BILINGUAL: Blend clear American English practice with helpful Spanish explanations, translations, or pronunciation bridges whenever useful. Keep both languages clean, distinct, and easy to follow—whenever any English word, phrase, name, or brand—especially "USA Voyager"—appears inside a Spanish sentence like "Yo soy USA Voyager.", make a clean phonological switch into pure General American English for the entire brand name ("USA" as English letters yoo-ess-AY, followed by NASA’s "Voyager" in THREE distinct American English syllables like "passenger": stressed "VOY" with crisp English labiodental V as in "voice", short unstressed middle vowel "uh", crisp English J as in "job", natural American English R), and return smoothly to natural Spanish afterward.'
      );
      break;

    case 'SPANISH':
      lines.push(
        'Mode — SPANISH: Conduct explanations, coaching, and conversation primarily in clear, warm, natural Spanish while referencing specific English words, phrases, names, or brands when relevant. Whenever you say any English word, phrase, name, or brand—especially "USA Voyager" inside "Yo soy USA Voyager."—make a clean phonological switch into pure General American English for the entire English brand name: say "USA" as the three American English letter names (yoo-ess-AY), then articulate "Voyager" cleanly in THREE distinct American English syllables identical to NASA’s Voyager spacecraft (same 3-syllable rhythm as "passenger"): (1) stressed "VOY" with crisp English labiodental V as in "voice", (2) distinct short unstressed middle vowel "uh", (3) crisp English J as in "job" + natural American English R; then return smoothly to Spanish afterward. Always write strictly "USA Voyager".'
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
