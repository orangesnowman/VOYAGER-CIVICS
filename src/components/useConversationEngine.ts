import { useState, useEffect, useRef, useCallback } from 'react';
import { ChatMessage, Lead, TravelDestination, PronunciationFeedbackEvent, ConversationEvent } from './LiveAgentTypes';
import { useConversationSession } from './useConversationSession';
import { useConversationTranscript } from './useConversationTranscript';
import { useConversationLearning } from './useConversationLearning';
import { useConversationModes } from './useConversationModes';
import { ConversationMode } from './ConversationModes';
import { ConversationModePolicy } from '../domain/ConversationModePolicy';
import { getLocalProfileCache } from '../services/userProfileService';
import { sanitizeVerifiedName } from '../services/userIdentityService';
import {
  VOYAGER_VOICE_AVAILABILITY_EVENT,
  VoiceAvailabilityUpdatePayload,
  applyVoiceAvailabilityToLocalStorage,
} from '../domain/WeeklyTimeManagement';
import {
  executeVoiceAssistantAction,
  syncAvailabilityScheduleToCalendarTasks,
} from '../domain/VoyagerVoiceAssistant';
import {
  MembershipCalculatorResetDetail,
  readCommercialAgreements,
  saveCommercialAgreements,
  VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT,
} from '../services/commercialNegotiationService';

export function useConversationEngine(
  activeTab: string = 'chat',
  onUserVoiceTranscription?: (text: string) => void,
  userIdentity?: { uid?: string | null; name?: string | null; email?: string | null },
  sessionExtras?: {
    activeGuidedLesson?: any;
    isSpeakingOrTtsActive?: boolean;
    isUserTyping?: boolean;
    onAutoPause?: (reason: 'inactivity') => void;
    isNonBillableSession?: boolean;
    isMicDisabled?: boolean;
    userAge?: string;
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
    isSpanishOnlyMode,
    isEnglishOnlyMode,
    isAdaptiveMode,

    setIsBilingualMode,
    setIsTranslateMode,
    setIsSpanishOnlyMode,
    setIsEnglishOnlyMode,
    setIsAdaptiveMode
  } = useConversationModes();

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

  // Strictly UID-scoped profile lookup: guests NEVER inherit cached profile metadata
  const verifiedUid = userIdentity?.uid || null;
  const scopedCache = verifiedUid ? getLocalProfileCache(verifiedUid) : null;
  const resolvedVerifiedName = verifiedUid
    ? (sanitizeVerifiedName(userIdentity?.name) || sanitizeVerifiedName(scopedCache?.name) || undefined)
    : undefined;

  // Initialize the session hook
  const session = useConversationSession({
    selectedLang,
    isAdaptiveMode,
    isBilingualMode,
    isTranslateMode,
    isSpanishOnlyMode,
    isEnglishOnlyMode,
    memory,
    hasInteracted,
    userName: resolvedVerifiedName,
    userEmail: verifiedUid ? (userIdentity?.email || scopedCache?.email || undefined) : undefined,
    userAge: verifiedUid
      ? (sessionExtras?.userAge || (scopedCache?.age ? String(scopedCache.age) : undefined))
      : undefined,
    userCountry: verifiedUid ? (scopedCache?.country || undefined) : undefined,
    usState: verifiedUid ? (scopedCache?.usState || scopedCache?.state || undefined) : undefined,
    userGoal: verifiedUid ? (scopedCache?.goal || undefined) : undefined,
    userLevel: verifiedUid ? (scopedCache?.levelEstimate || undefined) : undefined,
    userRole: verifiedUid ? (scopedCache?.role || undefined) : undefined,
    activeTab,
    activeGuidedLesson: sessionExtras?.activeGuidedLesson,
    isSpeakingOrTtsActive: sessionExtras?.isSpeakingOrTtsActive,
    isUserTyping: sessionExtras?.isUserTyping,
    isNonBillableSession: sessionExtras?.isNonBillableSession,
    isMicDisabled: sessionExtras?.isMicDisabled,
    onUserTranscription: (text) => {
      updateUserVoiceTranscription(text);
      if (onUserVoiceTranscription) {
        onUserVoiceTranscription(text);
      }
      memory.extractLearnerContext(text, verifiedUid);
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

        if (verifiedUid) {
          const progressItems: string[] = [];
          if (Array.isArray(pLearnedWords) && pLearnedWords.length > 0) {
            progressItems.push(`Practiced vocabulary: ${pLearnedWords.slice(0, 4).join(', ')}`);
          }
          const practiceItems: string[] = [];
          if (typeof accentTips === 'string' && accentTips.trim()) {
            practiceItems.push(accentTips.trim());
          }
          if (progressItems.length > 0 || practiceItems.length > 0) {
            memory.updateLearnerSummary(
              {
                ...(progressItems.length > 0 ? { currentProgress: progressItems } : {}),
                ...(practiceItems.length > 0 ? { areasToPractice: practiceItems } : {}),
              },
              { expectedUid: verifiedUid }
            );
          }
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
        const isMembershipDraftTab = activeTab === 'membership' || activeTab === 'payments';
        if (isMembershipDraftTab) {
          // On Membership/Payment, told available hours appear FIRST in Membership ("Horario disponible")
          // and are recorded on the Calendar ONLY AFTER the membership goes through.
          const DAY_NAMES_ES: Record<number, string> = {
            0: 'Domingo',
            1: 'Lunes',
            2: 'Martes',
            3: 'Miércoles',
            4: 'Jueves',
            5: 'Viernes',
            6: 'Sábado',
          };
          const currentAgreements = readCommercialAgreements();
          const enabledDays = Array.isArray(detail.days)
            ? detail.days.filter((d) => d && d.enabled !== false && typeof d.dayOfWeek === 'number')
            : [];
          const incomingDayLabels = enabledDays
            .map((d) => DAY_NAMES_ES[d.dayOfWeek])
            .filter(Boolean);
          const nextDays = detail.replaceAllDays
            ? incomingDayLabels
            : Array.from(new Set([...(currentAgreements.availableDays || []), ...incomingDayLabels]));
          const firstTimed = enabledDays.find((d) => d.startTime);
          const nextWindowText = firstTimed
            ? firstTimed.endTime
              ? `${firstTimed.startTime} - ${firstTimed.endTime}`
              : `${firstTimed.startTime}`
            : currentAgreements.availableTimeWindows;
          saveCommercialAgreements(
            {
              availableDays: nextDays,
              ...(nextWindowText ? { availableTimeWindows: nextWindowText } : {}),
            },
            { updatedBy: 'voyager', skipSyncToSelection: true }
          );
        } else {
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

  const previousModeRef = useRef<ConversationMode>(activeMode);

  // Sync UI language sovereignty changes to server context without auto-mutating client state
  useEffect(() => {
    session.sendContextUpdate({ selectedLang });
  }, [selectedLang, session.sendContextUpdate]);

  // Sync manual Membership Calculator resets ("Comenzar de cero") to server WS session & Gemini Live context
  useEffect(() => {
    const handleCalculatorReset = (evt: Event) => {
      const detail = (evt as CustomEvent<MembershipCalculatorResetDetail>).detail;
      if (detail?.source === 'manual') {
        session.sendContextUpdate({ resetMembershipCalculator: true });
      }
    };
    window.addEventListener(VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT, handleCalculatorReset);
    return () => {
      window.removeEventListener(VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT, handleCalculatorReset);
    };
  }, [session.sendContextUpdate]);

  // Centralized tracking and coordination of dynamic mode transitions
  useEffect(() => {
    const prevMode = previousModeRef.current;
    if (prevMode !== activeMode) {
      previousModeRef.current = activeMode;

      // Dispatch structured context update to backend policy compiler
      session.sendContextUpdate({
        mode: activeMode,
        selectedLang,
        domain: activeMode === 'ENGLISH_ASSESSMENT' ? 'ENGLISH_ASSESSMENT' : undefined,
      });

      // Add clean status system banner to the chat log
      let chatText = "";
      if (selectedLang === 'EN') {
        switch (activeMode) {
          case 'ADAPTIVE':
            chatText = '⚡ Adaptive Mode active: VOYAGER dynamically balances American English and Spanish support for your level.';
            break;
          case 'LIVE_TRANSLATOR':
            chatText = 'ℹ️ Instant Translation Mode active: VOYAGER will translate what you say immediately.';
            break;
          case 'BILINGUAL':
            chatText = 'ℹ️ Bilingual Mode active: VOYAGER blends American English practice with helpful Spanish explanations.';
            break;
          case 'SPANISH':
            chatText = 'ℹ️ Spanish Only Mode active: VOYAGER will converse with you strictly in Spanish.';
            break;
          case 'AMERICAN_ENGLISH':
            chatText = 'ℹ️ English Only Mode active: VOYAGER will speak strictly in English for full immersion.';
            break;
          case 'ENGLISH_ASSESSMENT':
            chatText = '🎯 English Assessment Mode active: VOYAGER will evaluate your spoken English (A1–C2) and share constructive spoken results.';
            break;
        }
      } else {
        switch (activeMode) {
          case 'ADAPTIVE':
            chatText = '⚡ Modo Adaptivo activo: VOYAGER equilibra dinámicamente inglés estadounidense y apoyo en español según tu nivel.';
            break;
          case 'LIVE_TRANSLATOR':
            chatText = 'ℹ️ Modo Traducción Instantánea activo: VOYAGER traducirá lo que digas de inmediato.';
            break;
          case 'BILINGUAL':
            chatText = 'ℹ️ Modo Bilingüe activo: VOYAGER combina práctica de inglés americano con explicaciones claras en español.';
            break;
          case 'SPANISH':
            chatText = 'ℹ️ Modo Solo Español activo: VOYAGER conversará contigo estrictamente en español.';
            break;
          case 'AMERICAN_ENGLISH':
            chatText = 'ℹ️ Modo Solo Inglés activo: VOYAGER hablará estrictamente en inglés para inmersión total.';
            break;
          case 'ENGLISH_ASSESSMENT':
            chatText = '🎯 Modo Evaluación de Inglés activo: VOYAGER evaluará tu inglés hablado (A1–C2) y compartirá tus resultados constructivos en voz alta.';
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
  }, [activeMode, selectedLang, session.sendContextUpdate, setChatMessages]);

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
    sendContextUpdate: session.sendContextUpdate,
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
