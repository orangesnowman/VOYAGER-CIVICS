import { useState, useCallback } from 'react';
import { ChatMessage } from './LiveAgentTypes';

export function useConversationTranscript(activeTab: string = 'chat') {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const parseImmersionTags = useCallback((text: string) => {
    let cleaned = text;
    let newScores = null;
    let newLearnedWords: string[] = [];
    let newAccentPattern = null;
    let newCompletedMission = null;

    // 1. Scores
    const scoresMatch = cleaned.match(/\[SCORES:\s*grammar=(\d+),\s*pronunciation=(\d+),\s*confidence=(\d+),\s*naturalness=(\d+)\]/i);
    if (scoresMatch) {
      newScores = {
        grammar: parseInt(scoresMatch[1], 10),
        pronunciation: parseInt(scoresMatch[2], 10),
        confidence: parseInt(scoresMatch[3], 10),
        naturalness: parseInt(scoresMatch[4], 10)
      };
      cleaned = cleaned.replace(scoresMatch[0], "");
    }

    // 2. Learned Words
    const learnedMatch = cleaned.match(/\[LEARNED_WORDS:\s*([^\]]+)\]/i);
    if (learnedMatch) {
      newLearnedWords = learnedMatch[1].split(',').map(w => w.trim()).filter(Boolean);
      cleaned = cleaned.replace(learnedMatch[0], "");
    }

    // 3. Accent
    const accentMatch = cleaned.match(/\[ACCENT:\s*([^\]]+)\]/i);
    if (accentMatch) {
      newAccentPattern = accentMatch[1].trim();
      cleaned = cleaned.replace(accentMatch[0], "");
    }

    // 4. Mission
    const missionMatch = cleaned.match(/\[MISSION_COMPLETE:\s*([^\]]+)\]/i);
    if (missionMatch) {
      newCompletedMission = missionMatch[1].trim();
      cleaned = cleaned.replace(missionMatch[0], "");
    }

    // 5. Lesson Evaluation Trigger
    let shouldEvaluateLesson = false;
    const evalMatch = cleaned.match(/\[EVALUATE_LESSON_NOW\]/i);
    if (evalMatch) {
      shouldEvaluateLesson = true;
      cleaned = cleaned.replace(evalMatch[0], "").trim();
    }

    // 6. Strip non-Spanish/non-English foreign script characters (CJK ideographs, Katakana, Hiragana, Hangul)
    cleaned = cleaned.replace(/[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]+/g, '');

    return { cleaned, newScores, newLearnedWords, newAccentPattern, newCompletedMission, shouldEvaluateLesson };
  }, []);

  const addSystemMessage = useCallback((text: string, customId?: string) => {
    const id = customId || `msg_sys_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    setChatMessages(prev => [
      ...prev,
      {
        id,
        sender: 'system',
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        timeMs: Date.now(),
        tab: activeTab
      }
    ]);
  }, [activeTab]);

  const addUserMessage = useCallback((text: string, customId?: string) => {
    const id = customId || `msg_text_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    setChatMessages(prev => [
      ...prev,
      {
        id,
        sender: 'user',
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        timeMs: Date.now(),
        tab: activeTab
      }
    ]);
  }, [activeTab]);

  const addSplashMessage = useCallback((text: string, customId?: string) => {
    const id = customId || `msg_splash_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    setChatMessages(prev => [
      ...prev,
      {
        id,
        sender: 'splash',
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        timeMs: Date.now(),
        tab: activeTab
      }
    ]);
  }, [activeTab]);

  const filterForeignScripts = useCallback((text: string) => {
    if (!text) return '';
    return text.replace(/[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]+/g, '').trim();
  }, []);

  const updateUserVoiceTranscription = useCallback((transcriptionText: string) => {
    const cleanTranscription = filterForeignScripts(transcriptionText);
    if (!cleanTranscription) return;

    setChatMessages(prev => {
      const last = prev[prev.length - 1];
      if (last && last.sender === 'user' && (Date.now() - last.timeMs < 8000)) {
         const updated = [...prev];
         const separator = last.text && !last.text.endsWith(' ') && !cleanTranscription.startsWith(' ') ? ' ' : '';
         const combined = filterForeignScripts(last.text + separator + cleanTranscription);
         if (!combined) {
           return prev.slice(0, -1);
         }
         updated[updated.length - 1] = {
            ...last,
            text: combined,
            timeMs: Date.now()
         };
         return updated;
      } else {
         return [...prev, {
            id: `msg_voice_trans_${Date.now()}`,
            sender: 'user',
            text: cleanTranscription,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            timeMs: Date.now(),
            tab: activeTab
         }];
      }
    });
  }, [activeTab, filterForeignScripts]);

  const updateAssistantResponse = useCallback((
    text: string,
    showForm: boolean,
    onParsedTags: (parsed: any) => void
  ) => {
    setChatMessages(prev => {
      // If we are in the shopping tab, ignore any model responses until the user has sent a message
      if (activeTab === 'shopping') {
        const hasUserMessagedInStore = prev.some(m => m.sender === 'user' && m.tab === 'shopping');
        if (!hasUserMessagedInStore) {
          return prev;
        }
      }

      // Whenever a live Voyager response arrives on the home tab, remove any static seeded
      // `welcome_home` message (even if a system connection message was inserted in between)
      // so two opening greetings can NEVER appear together.
      const basePrev =
        activeTab === 'home'
          ? prev.filter(m => !(m.id === 'welcome_home' && m.tab === 'home'))
          : prev;

      const last = basePrev[basePrev.length - 1];

      // Keep guided-lesson opening introductions clean and focused on class basics:
      // ignore stale welcome/profile transcripts or duplicate spoken readouts until the student replies.
      const hasUserReplied = basePrev.some(m => m.sender === 'user');
      const isInitialGuidedIntroOnly =
        !hasUserReplied &&
        Boolean(last) &&
        (last.id.startsWith('msg_guided_start_') ||
          last.id === 'msg_guided_star_welcome' ||
          last.id.startsWith('msg_repeat_'));
      if (isInitialGuidedIntroOnly) {
        return basePrev;
      }

      const formPattern = /\[SHOW[-_ ]FORM\]|\(SHOW[-_ ]FORM\)/gi;
      const isLastVoyager = Boolean(
        last &&
        last.sender !== 'user' &&
        last.sender !== 'system' &&
        !last.isEvaluation &&
        (!last.tab || last.tab === activeTab)
      );
      if (isLastVoyager && last) {
         const updated = [...basePrev];
         const isInitialWelcome = last.id.startsWith('welcome_');
         const isNewParagraphGap = !isInitialWelcome && (Date.now() - last.timeMs >= 4000) && /[.!?…"”'\u{1F300}-\u{1FAFF}]$/u.test((last.text || '').trim());
         
         const separator = isNewParagraphGap
           ? '\n\n'
           : (!isInitialWelcome && last.text && 
             !last.text.endsWith(' ') && 
             !last.text.endsWith('\n') && 
             !text.startsWith(' ') && 
             !text.startsWith('.') && 
             !text.startsWith(',') && 
             !text.startsWith('!') && 
             !text.startsWith('?') &&
             !text.startsWith(':') &&
             !text.startsWith(';')
           ) ? ' ' : '';

         const normForGreet = (s: string) =>
           s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
         const normLast = normForGreet(last.text || '');
         const normIncoming = normForGreet(text || '');
         const isDuplicateInitialGreeting =
           !hasUserReplied &&
           isNewParagraphGap &&
           (normLast.startsWith('soy voyager') || normLast.startsWith('hola soy voyager')) &&
           (normIncoming.startsWith('soy voyager') || normIncoming.startsWith('hola soy voyager'));

         const combinedText =
           isInitialWelcome || isDuplicateInitialGreeting ? text : (last.text + separator + text);
         
         const parsed = parseImmersionTags(combinedText);
         onParsedTags(parsed);

         const hasFormTag = formPattern.test(parsed.cleaned) || last.showForm || showForm;
         const cleanedText = parsed.cleaned.replace(formPattern, "");
         updated[updated.length - 1] = {
            ...last,
            id: isInitialWelcome ? `msg_${Date.now()}_${Math.random().toString(36).substr(2, 5)}` : last.id,
            text: cleanedText,
            showForm: hasFormTag,
            timeMs: Date.now()
         };
         return updated;
      } else {
         const parsed = parseImmersionTags(text);
         onParsedTags(parsed);

         const hasFormTag = formPattern.test(parsed.cleaned) || showForm;
         const cleanedText = parsed.cleaned.replace(formPattern, "");

         // Ignore duplicate welcome question text to avoid messy communication
         const isWelcomeDup = cleanedText.trim().replace(/[¿?¡!]/g, '').toLowerCase() === "en que te puedo ayudar hoy" || 
                              cleanedText.trim().replace(/[?]/g, '').toLowerCase() === "how can i help you today";
         if (isWelcomeDup && basePrev.some(m => m.id === 'welcome_store')) {
           return basePrev;
         }

         return [...basePrev, {
            id: `msg_${Date.now()}_${Math.random()}`,
            sender: 'splash',
            text: cleanedText,
            showForm: hasFormTag,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            timeMs: Date.now(),
            tab: activeTab
         }];
      }
    });
  }, [parseImmersionTags, activeTab]);

  return {
    chatMessages,
    setChatMessages,
    parseImmersionTags,
    addSystemMessage,
    addUserMessage,
    addSplashMessage,
    updateUserVoiceTranscription,
    updateAssistantResponse
  };
}
export default useConversationTranscript;
