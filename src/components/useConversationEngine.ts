import { useState, useEffect, useRef, useCallback } from 'react';
import { ChatMessage, Lead, TravelDestination, PronunciationFeedbackEvent, ConversationEvent } from './LiveAgentTypes';
import { useConversationSession } from './useConversationSession';
import { useConversationTranscript } from './useConversationTranscript';
import { useConversationLearning } from './useConversationLearning';
import { useConversationModes } from './useConversationModes';
import { ConversationMode } from './ConversationModes';
import { ConversationModePolicy } from '../domain/ConversationModePolicy';
import { getLocalProfileCache } from '../services/userProfileService';
import {
  VOYAGER_VOICE_AVAILABILITY_EVENT,
  VoiceAvailabilityUpdatePayload,
  applyVoiceAvailabilityToLocalStorage,
} from '../domain/WeeklyTimeManagement';
import {
  executeVoiceAssistantAction,
  syncAvailabilityScheduleToCalendarTasks,
} from '../domain/VoyagerVoiceAssistant';

export function useConversationEngine(
  activeTab: string = 'chat',
  onUserVoiceTranscription?: (text: string) => void,
  userIdentity?: { name?: string; email?: string },
  sessionExtras?: {
    activeGuidedLesson?: any;
    isSpeakingOrTtsActive?: boolean;
    isUserTyping?: boolean;
    onAutoPause?: (reason: 'inactivity') => void;
    isNonBillableSession?: boolean;
  }
) {
  const [selectedLang, setSelectedLang] = useState<'EN' | 'ES'>('ES');

  // Use the extracted conversation mode manager
  const {
    activeMode,
    switchMode,
    isTransitionLocked,

    isBilingualMode,
    isTranslateMode,
    isListenOnly,
    isSpanishOnlyMode,
    isEnglishOnlyMode,
    isAdaptiveMode,

    setIsBilingualMode,
    setIsTranslateMode,
    setIsListenOnly,
    setIsSpanishOnlyMode,
    setIsEnglishOnlyMode,
    setIsAdaptiveMode
  } = useConversationModes('ADAPTIVE');

  // Use the extracted learning/metrics manager
  const {
    scores,
    setScores,
    learnedWords,
    setLearnedWords,
    accentPatterns,
    setAccentPatterns,
    pronunciationEvents,
    setPronunciationEvents,
    createPronunciationEvent,
    updateLearningState,
    profile,
    memory
  } = useConversationLearning();

  const [error, setError] = useState<string | null>(null);
  const [hasInteracted, setHasInteracted] = useState<boolean>(false);

  // Use the transcript manager
  const {
    chatMessages,
    setChatMessages,
    parseImmersionTags,
    addSystemMessage,
    addUserMessage,
    addSplashMessage,
    updateUserVoiceTranscription,
    updateAssistantResponse
  } = useConversationTranscript(activeTab);

  // Initialize the session hook
  const session = useConversationSession({
    selectedLang,
    isAdaptiveMode,
    isBilingualMode,
    isTranslateMode,
    isListenOnly,
    isSpanishOnlyMode,
    isEnglishOnlyMode,
    memory,
    hasInteracted,
    userName: userIdentity?.name || profile?.name || getLocalProfileCache()?.name,
    userEmail: userIdentity?.email || getLocalProfileCache()?.email,
    userAge: profile?.age ? String(profile.age) : (getLocalProfileCache()?.age ? String(getLocalProfileCache()?.age) : undefined),
    userCountry: profile?.country || getLocalProfileCache()?.country,
    usState: profile?.usState || getLocalProfileCache()?.usState || getLocalProfileCache()?.state,
    userGoal: profile?.goal || getLocalProfileCache()?.goal,
    userLevel: profile?.levelEstimate || getLocalProfileCache()?.levelEstimate,
    userRole: profile?.role || getLocalProfileCache()?.role,
    activeTab,
    activeGuidedLesson: sessionExtras?.activeGuidedLesson,
    isSpeakingOrTtsActive: sessionExtras?.isSpeakingOrTtsActive,
    isUserTyping: sessionExtras?.isUserTyping,
    isNonBillableSession: sessionExtras?.isNonBillableSession,
    onUserTranscription: (text) => {
      updateUserVoiceTranscription(text);
      if (onUserVoiceTranscription) {
        onUserVoiceTranscription(text);
      }
      memory.extractLearnerContext(text);
    },
    onTextResponse: (text, showForm) => {
      updateAssistantResponse(text, showForm, (parsed) => {
        updateLearningState(parsed, activeMode);
      });
    },
    onOpen: () => {
      addSystemMessage(
        selectedLang === 'EN'
          ? '🟢 Connected! Speaking is active with VOYAGER.'
          : '🟢 ¡Conectado! La voz está activa con VOYAGER.',
        `msg_sys_open_${Date.now()}`
      );
    },
    onMessageReceived: (msg) => {
      if (msg.meetingBooked) {
         console.log("Meeting booked successfully.");
         return;
      }

      if (msg.languageSwitch) {
        setSelectedLang(msg.languageSwitch);
      }

      if (msg.progressUpdate) {
        console.log("Received progress update from tool:", msg.progressUpdate);
        const { scores: pScores, learnedWords: pLearnedWords, accentTips } = msg.progressUpdate;
        
        if (pScores) {
          const norm = (v: number, fallback: number) => {
            if (!v || v <= 0) return fallback;
            if (v <= 5) return Math.min(100, Math.round(v * 20));
            return Math.min(100, Math.round(v));
          };
          setScores({
            grammar: norm(pScores.grammar, 88),
            pronunciation: norm(pScores.pronunciation, 82),
            confidence: norm(pScores.confidence, 68),
            naturalness: norm(pScores.naturalness, 74),
            fluency: norm(pScores.fluency || pScores.naturalness, 74),
            vocabulary: norm(pScores.vocabulary || pScores.grammar, 86)
          });
        }
        
        if (pLearnedWords && pLearnedWords.length > 0) {
          setLearnedWords(prev => {
            const updated = [...prev];
            pLearnedWords.forEach((w: string) => {
              if (!updated.includes(w)) updated.push(w);
            });
            return updated;
          });
        }
        
        if (accentTips) {
          setAccentPatterns(prev => {
            if (!prev.includes(accentTips)) {
              createPronunciationEvent(accentTips);
              return [...prev, accentTips];
            }
            return prev;
          });
        }
      }

      if (msg.mapAction) {
        console.log("Received mapAction (deferred in Phase 1):", msg.mapAction, msg.data);
      }

      if (msg.availabilityUpdate) {
        const detail: VoiceAvailabilityUpdatePayload = {
          ...msg.availabilityUpdate,
          _handledByLiveTab: false,
        };
        window.dispatchEvent(new CustomEvent(VOYAGER_VOICE_AVAILABILITY_EVENT, { detail }));
        let mergedWindows = detail._mergedWindows || null;
        if (!detail._handledByLiveTab) {
          const storageKey = userIdentity?.email || userIdentity?.name || 'student';
          mergedWindows = applyVoiceAvailabilityToLocalStorage(storageKey, detail);
        }
        if (
          mergedWindows &&
          ((Array.isArray(detail.days) && detail.days.length > 0) || detail.replaceAllDays)
        ) {
          syncAvailabilityScheduleToCalendarTasks(mergedWindows, {
            explicitDays: detail.days,
            replaceAllDays: detail.replaceAllDays,
            selectedLang,
          });
        }
      }

      if (msg.voiceAssistantAction) {
        void executeVoiceAssistantAction(msg.voiceAssistantAction);
      }
    },
    onError: (errMsg) => {
      setError(errMsg);
      addSystemMessage(
        `⚠️ ${errMsg}`,
        `msg_sys_err_${Date.now()}`
      );
    },
    onClose: () => {
      addSystemMessage(
        selectedLang === 'EN'
          ? '🔴 Disconnected from VOYAGER Voice Agent.'
          : '🔴 Desconectado del agente de voz VOYAGER.',
        `msg_sys_close_${Date.now()}`
      );
    },
    onAutoPause: () => {
      if (sessionExtras?.onAutoPause) {
        sessionExtras.onAutoPause('inactivity');
      }
      addSystemMessage(
        selectedLang === 'EN'
          ? 'ℹ️ Session paused. Type a message below to resume.'
          : 'ℹ️ Sesión en pausa. Escribe un mensaje en el campo de texto de abajo para reanudar la sesión.',
        `msg_sys_pause_${Date.now()}`
      );
    }
  });

  const wsRef = session.wsRef;

  // Handle WebSocket updates for session error propagation
  useEffect(() => {
    if (session.error) {
      setError(session.error);
    }
  }, [session.error]);

  const previousModeRef = useRef<ConversationMode>('BILINGUAL');

  // Centralized tracking and coordination of dynamic mode transitions
  useEffect(() => {
    const prevMode = previousModeRef.current;
    if (prevMode !== activeMode) {
      previousModeRef.current = activeMode;

      // Coordinate mode prompt switch with Gemini over WebSocket
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        const baseModePrompt = ConversationModePolicy.getDynamicModeSwitchPrompt(activeMode);
        const lessonAnchor = (activeTab === 'chat' && sessionExtras?.activeGuidedLesson)
          ? `\n\n${ConversationModePolicy.getLessonSystemInstructions(sessionExtras.activeGuidedLesson, selectedLang)}`
          : '';
        const msgText = baseModePrompt ? `${baseModePrompt}${lessonAnchor}` : '';
        if (msgText) {
          wsRef.current.send(JSON.stringify({ text: msgText }));
        }
      }

      // Add clean status system banner to the chat log
      let chatText = "";
      if (selectedLang === 'EN') {
        switch (activeMode) {
          case 'LISTEN_ONLY':
            chatText = 'ℹ️ Monitor Mode active: VOYAGER is listening only and will not speak. Feedback will be provided via text.';
            break;
          case 'LIVE_TRANSLATOR':
            chatText = 'ℹ️ Instant Translation Mode active: VOYAGER will translate what you say immediately.';
            break;
          case 'BILINGUAL':
            chatText = 'ℹ️ Bilingual Mode active: VOYAGER will respond in Spanish and repeat in English.';
            break;
          case 'SPANISH':
            chatText = 'ℹ️ Spanish Only Mode active: VOYAGER will converse with you strictly in Spanish.';
            break;
          case 'AMERICAN_ENGLISH':
            chatText = 'ℹ️ English Only Mode active: VOYAGER will speak strictly in English for advanced practice.';
            break;
        }
      } else {
        switch (activeMode) {
          case 'LISTEN_ONLY':
            chatText = 'ℹ️ Modo Monitor activo: VOYAGER está únicamente escuchando y no hablará. Las correcciones se mostrarán por texto.';
            break;
          case 'LIVE_TRANSLATOR':
            chatText = 'ℹ️ Modo Traducción Instantánea activo: VOYAGER traducirá lo que digas de inmediato.';
            break;
          case 'BILINGUAL':
            chatText = 'ℹ️ Modo Bilingüe activo: VOYAGER responderá en español y lo repetirá en inglés.';
            break;
          case 'SPANISH':
            chatText = 'ℹ️ Modo Solo Español activo: VOYAGER conversará contigo estrictamente en español.';
            break;
          case 'AMERICAN_ENGLISH':
            chatText = 'ℹ️ Modo Solo Inglés activo: VOYAGER hablará estrictamente en inglés para práctica avanzada.';
            break;
        }
      }

      if (chatText) {
        setChatMessages(prev => [
          ...prev,
          {
            id: `msg_sys_mode_${activeMode}_${Date.now()}`,
            sender: 'system',
            text: chatText,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            timeMs: Date.now()
          }
        ]);
      }
    }
  }, [activeMode, selectedLang, wsRef, setChatMessages]);

  const connectToGemini = useCallback((initialPrompt?: string, isVoiceConnection: boolean = false, langOverride?: 'EN' | 'ES') => {
    return session.connect(initialPrompt, isVoiceConnection, langOverride);
  }, [session]);

  const disconnectSession = useCallback(() => {
    session.disconnect();
  }, [session]);

  return {
    // Session states
    isConnected: session.isConnected,
    isSessionActive: session.isSessionActive,
    statusText: session.statusText,
    isPaused: session.isPaused,
    isTimerPaused: session.isTimerPaused,
    secondsElapsed: session.secondsElapsed,
    volume: session.volume,
    error,
    setError,

    // Language & Mode states
    activeMode,
    switchMode,
    selectedLang,
    setSelectedLang,
    isListenOnly,
    setIsListenOnly,
    isTranslateMode,
    setIsTranslateMode,
    isBilingualMode,
    setIsBilingualMode,
    isSpanishOnlyMode,
    setIsSpanishOnlyMode,
    isEnglishOnlyMode,
    setIsEnglishOnlyMode,
    isAdaptiveMode,
    setIsAdaptiveMode,

    // Memory & Learning metrics
    scores,
    setScores,
    learnedWords,
    setLearnedWords,
    accentPatterns,
    setAccentPatterns,
    pronunciationEvents,
    setPronunciationEvents,
    createPronunciationEvent,
    updateLearningState,
    profile,
    memory,

    // Transcript
    chatMessages,
    setChatMessages,
    addSystemMessage,
    addUserMessage,
    addSplashMessage,
    updateUserVoiceTranscription,
    updateAssistantResponse,

    // Interaction states
    hasInteracted,
    setHasInteracted,

    // Telemetry & session states
    framesSent: session.framesSent,
    chunksReceived: session.chunksReceived,
    lastUserTranscription: session.lastUserTranscription,
    lastModelResponse: session.lastModelResponse,

    // Proxy actions
    connect: connectToGemini,
    disconnect: disconnectSession,
    sendText: session.sendText,
    stopPlayback: session.stopPlayback,
    pause: session.pause,
    resume: session.resume,
    pauseTimer: session.pauseTimer,
    resumeTimer: session.resumeTimer,
    recordGenuineActivity: session.recordGenuineActivity,
    recordInteraction: session.recordInteraction,
    setSecondsElapsed: session.setSecondsElapsed,
    wsRef
  };
}

export default useConversationEngine;
