import { useState, useEffect, useRef, useCallback } from 'react';
import { AudioCapture, AudioPlayback, VoiceActivityDetector } from '../domain/AudioSystem';
import { ConversationModePolicy } from '../domain/ConversationModePolicy';
import { ConversationMemory } from '../domain/ConversationMemory';
import { getLocalProfileCache, flushAllPendingUserData } from '../services/userProfileService';
import { sanitizeVerifiedName } from '../services/userIdentityService';
import { ALL_CIVICS_128_QUESTIONS } from '../data/civics128Data';
import { playStateSwitchBing } from '../services/audioUtils';
import { auth, getAuthHeaders } from '../services/firebaseAuth';
import {
  recordActiveEducationalSeconds,
  recordNonBillableInformationalSeconds,
} from '../services/voyagerAccessTracker';
import { buildVoyagerLiveSystemSnapshot } from '../services/voyagerSystemContext';
import {
  loadUserPreferences,
  subscribeUserPreferences,
} from '../services/userPreferencesService';
import {
  resolveContextDomainForLocation,
  resolveVoyagerInteractionContext,
} from '../services/voyagerContextAwareness';
import {
  OFFICIAL_WELCOME_MESSAGE_ES,
  buildFriendlyInactivityPauseMessage,
} from '../domain/WelcomeQuestionnaire';
import type { ContextDomain, ConversationMode, FeedbackLevel, UiLanguage, VoiceSpeed } from '../constitution/types';

export type DisconnectReason = 'manual' | 'inactivity_pause' | 'unexpected' | 'quota' | 'goaway';

export interface SessionContextUpdatePayload {
  domain?: ContextDomain;
  mode?: ConversationMode;
  selectedLang?: UiLanguage;
  voiceSpeed?: VoiceSpeed;
  feedbackLevel?: FeedbackLevel;
  clientAgeHint?: number | null;
  userGoal?: string;
  userLevel?: string;
  academicTone?: boolean;
  activeTab?: string;
  customContextSummary?: string;
  verifiedDisplayName?: string | null;
  resetMembershipCalculator?: boolean;
  activeLessonTitle?: string | null;
  activeLessonId?: string | null;
  activeLessonLevel?: string | null;
  activeLessonObjective?: string | null;
  activeLessonInstructions?: string | null;
  clearActiveLesson?: boolean;
}

function resolveDomainForActiveTab(activeTab?: string, hasActiveLesson?: boolean): ContextDomain {
  return resolveContextDomainForLocation({
    activeTab,
    hasExplicitActiveLesson: Boolean(activeTab === 'chat' && hasActiveLesson),
  });
}

interface UseConversationSessionConfig {
  selectedLang: 'EN' | 'ES';
  isAdaptiveMode?: boolean;
  isBilingualMode: boolean;
  isTranslateMode: boolean;
  isSpanishOnlyMode: boolean;
  isEnglishOnlyMode: boolean;
  onUserTranscription: (text: string) => void;
  onTextResponse: (text: string, showForm: boolean) => void;
  onOpen: () => void;
  onMessageReceived: (msg: any) => void;
  onError: (error: string) => void;
  onClose: (reason?: DisconnectReason) => void;
  onAutoPause?: (reason: 'inactivity') => void;
  memory?: ConversationMemory;
  hasInteracted: boolean;
  userName?: string;
  userEmail?: string;
  userAge?: string;
  userCountry?: string;
  usState?: string;
  userGoal?: string;
  userLevel?: string;
  userRole?: string;
  activeTab?: string;
  activeGuidedLesson?: any;
  isSpeakingOrTtsActive?: boolean;
  isUserTyping?: boolean;
  isNonBillableSession?: boolean;
  isMicDisabled?: boolean;
  inactivityUserFirstName?: string;
}

export function useConversationSession(config: UseConversationSessionConfig) {
  const {
    selectedLang,
    isAdaptiveMode,
    isBilingualMode,
    isTranslateMode,
    isSpanishOnlyMode,
    isEnglishOnlyMode,
    onUserTranscription,
    onTextResponse,
    onOpen,
    onMessageReceived,
    onError,
    onClose,
    onAutoPause,
    memory,
    hasInteracted,
    userName,
    userEmail,
    userAge,
    userCountry,
    usState,
    userGoal,
    userLevel,
    userRole,
    activeTab,
    activeGuidedLesson,
    isSpeakingOrTtsActive,
    isUserTyping,
    isNonBillableSession = false,
    isMicDisabled = false,
    inactivityUserFirstName,
  } = config;

  const [isConnected, setIsConnected] = useState(false);
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [framesSent, setFramesSent] = useState(0);
  const [chunksReceived, setChunksReceived] = useState(0);
  const [lastUserTranscriptionState, setLastUserTranscriptionState] = useState('');
  const [lastModelResponseState, setLastModelResponseState] = useState('');
  const [statusText, setStatusText] = useState('Disconnected');
  const [error, setError] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [volume, setVolume] = useState(0);

  // Modular Audio Subsystems & Domain objects
  const captureRef = useRef<AudioCapture | null>(null);
  const playbackRef = useRef<AudioPlayback | null>(null);
  const vadRef = useRef<VoiceActivityDetector>(new VoiceActivityDetector());
  const wsRef = useRef<WebSocket | null>(null);

  const isPausedRef = useRef(false);
  const isMicDisabledRef = useRef(Boolean(isMicDisabled));
  const isSessionActiveRef = useRef(false);
  const isModelTurnActiveRef = useRef(false);
  const inactivityUserFirstNameRef = useRef<string | undefined>(inactivityUserFirstName || userName);
  inactivityUserFirstNameRef.current = inactivityUserFirstName || userName;
  const autoPlayAudioRef = useRef<boolean>(loadUserPreferences().autoPlayAudio);
  const isNonBillableSessionRef = useRef(isNonBillableSession);
  const onUserTranscriptionRef = useRef(onUserTranscription);
  const onTextResponseRef = useRef(onTextResponse);
  const onOpenRef = useRef(onOpen);
  const onMessageReceivedRef = useRef(onMessageReceived);
  const onErrorRef = useRef(onError);
  const onCloseRef = useRef(onClose);
  const onAutoPauseRef = useRef(onAutoPause);

  const isAnnouncingPauseRef = useRef<boolean>(false);
  const announcementTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isDeliveringInactivityPauseRef = useRef<boolean>(false);
  const inactivityDisconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inactivityFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearInactivityPauseTimers = useCallback(() => {
    if (inactivityDisconnectTimerRef.current) {
      clearTimeout(inactivityDisconnectTimerRef.current);
      inactivityDisconnectTimerRef.current = null;
    }
    if (inactivityFallbackTimerRef.current) {
      clearTimeout(inactivityFallbackTimerRef.current);
      inactivityFallbackTimerRef.current = null;
    }
    isDeliveringInactivityPauseRef.current = false;
  }, []);

  const startMicStream = useCallback(async () => {
    if (!captureRef.current) {
      captureRef.current = new AudioCapture();
    }
    if (captureRef.current.hasActiveStream()) {
      await captureRef.current.resume(false).catch(() => {});
      return;
    }
    let sentFrames = 0;
    await captureRef.current.start((base64Data) => {
      if (
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN &&
        !isPausedRef.current &&
        !isMicDisabledRef.current &&
        !isDeliveringInactivityPauseRef.current &&
        isSessionActiveRef.current
      ) {
        sentFrames++;
        setFramesSent(prev => prev + 1);
        wsRef.current.send(JSON.stringify({ audio: base64Data }));
        if (sentFrames === 1 || sentFrames % 50 === 0) {
          console.log(`[Client Session] Sent audio frame #${sentFrames} to WS server`);
        }
      }
    });
  }, []);

  const enableVoiceInput = useCallback(async () => {
    isMicDisabledRef.current = false;
    if (!isSessionActiveRef.current || isPausedRef.current || isDeliveringInactivityPauseRef.current) {
      return;
    }
    try {
      await startMicStream();
    } catch (err) {
      console.warn('Could not enable microphone capture:', err);
    }
  }, [startMicStream]);

  // Keep references updated to avoid closure stale-state issues
  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    const disabled = Boolean(isMicDisabled);
    isMicDisabledRef.current = disabled;
    if (!disabled && isSessionActiveRef.current && !isPausedRef.current && !isDeliveringInactivityPauseRef.current) {
      startMicStream().catch(() => {});
    }
  }, [isMicDisabled, startMicStream]);

  // Subscribe live to SettingsPanel preference changes (voiceSpeed, feedbackLevel, autoPlayAudio)
  useEffect(() => {
    return subscribeUserPreferences((prefs) => {
      autoPlayAudioRef.current = prefs.autoPlayAudio;
      if (!prefs.autoPlayAudio && playbackRef.current) {
        playbackRef.current.stop();
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              contextUpdate: {
                voiceSpeed: prefs.voiceSpeed,
                feedbackLevel: prefs.feedbackLevel,
              },
            })
          );
        } catch {}
      }
    });
  }, []);

  useEffect(() => {
    if (isNonBillableSession && lastActiveStartTimestampRef.current) {
      // Freeze active educational accumulator before entering a non-billable informational session
      activeAccumulatedMsRef.current += Math.max(0, Date.now() - lastActiveStartTimestampRef.current);
      lastActiveStartTimestampRef.current = null;
    } else if (!isNonBillableSession && isConnected && !isPausedRef.current && !isTimerPausedRef.current && !lastActiveStartTimestampRef.current) {
      lastActiveStartTimestampRef.current = Date.now();
    }
    isNonBillableSessionRef.current = isNonBillableSession;
  }, [isNonBillableSession, isConnected]);

  useEffect(() => {
    onUserTranscriptionRef.current = onUserTranscription;
    onTextResponseRef.current = onTextResponse;
    onOpenRef.current = onOpen;
    onMessageReceivedRef.current = onMessageReceived;
    onErrorRef.current = onError;
    onCloseRef.current = onClose;
    onAutoPauseRef.current = onAutoPause;
  });

  const recordInteraction = useCallback(() => {
    if (isDeliveringInactivityPauseRef.current) return;
    lastGenuineActivityTimestampRef.current = Date.now();
    vadRef.current.recordActivity();
    if (isTimerPausedRef.current && isSessionActiveRef.current && !isPausedRef.current) {
      lastActiveStartTimestampRef.current = Date.now();
      setIsTimerPaused(false);
      isTimerPausedRef.current = false;
    }
  }, []);

  const ensureAudioContexts = useCallback(() => {
    if (!captureRef.current) {
      captureRef.current = new AudioCapture();
    }
    if (!playbackRef.current) {
      playbackRef.current = new AudioPlayback();
    }
    playbackRef.current.init();
  }, []);

  // Update volume hook using clean domain-level properties
  useEffect(() => {
    let animationFrameId: number;
    const updateVolume = () => {
      let captureVol = 0;
      let playbackVol = 0;

      if (isConnected) {
        if (captureRef.current && !isMicDisabledRef.current) {
          captureVol = captureRef.current.getVolume();
        }
        if (playbackRef.current) {
          playbackVol = playbackRef.current.getVolume();
        }
      }
      
      const combinedVol = Math.max(captureVol, playbackVol);
      setVolume(combinedVol);
      animationFrameId = requestAnimationFrame(updateVolume);
    };
    updateVolume();
    return () => cancelAnimationFrame(animationFrameId);
  }, [isConnected]);

  const [isTimerPaused, setIsTimerPaused] = useState(false);
  const isTimerPausedRef = useRef(false);

  // Timestamp-based active session timer
  const activeAccumulatedMsRef = useRef<number>(0);
  const lastActiveStartTimestampRef = useRef<number | null>(null);
  const lastGenuineActivityTimestampRef = useRef<number>(Date.now());

  const recordGenuineActivity = useCallback(() => {
    lastGenuineActivityTimestampRef.current = Date.now();
    vadRef.current.recordActivity();
    if (isTimerPausedRef.current) {
      lastActiveStartTimestampRef.current = Date.now();
      setIsTimerPaused(false);
      isTimerPausedRef.current = false;
    }
  }, []);

  const pauseTimer = useCallback((isDueToInactivity: boolean = false) => {
    if (lastActiveStartTimestampRef.current) {
      if (isDueToInactivity && lastGenuineActivityTimestampRef.current) {
        // Exclude the 30 seconds of inactivity: only credit time up to the last genuine activity
        const genuineElapsedMs = Math.max(0, lastGenuineActivityTimestampRef.current - lastActiveStartTimestampRef.current);
        activeAccumulatedMsRef.current += genuineElapsedMs;
      } else {
        // Manual pause: credit active time up to the exact moment pause was triggered
        activeAccumulatedMsRef.current += Math.max(0, Date.now() - lastActiveStartTimestampRef.current);
      }
      lastActiveStartTimestampRef.current = null;
    }
    const currentSeconds = Math.floor(activeAccumulatedMsRef.current / 1000);
    setSecondsElapsed(currentSeconds);
    setIsTimerPaused(true);
    isTimerPausedRef.current = true;
  }, []);

  const resumeTimer = useCallback(() => {
    lastActiveStartTimestampRef.current = Date.now();
    lastGenuineActivityTimestampRef.current = Date.now();
    setIsTimerPaused(false);
    isTimerPausedRef.current = false;
    vadRef.current.recordActivity();
  }, []);

  const setSecondsElapsedWithSync = useCallback((valOrUpdater: React.SetStateAction<number>) => {
    setSecondsElapsed(prev => {
      const next = typeof valOrUpdater === 'function' ? valOrUpdater(prev) : valOrUpdater;
      activeAccumulatedMsRef.current = next * 1000;
      if (!isTimerPausedRef.current && lastActiveStartTimestampRef.current) {
        lastActiveStartTimestampRef.current = Date.now();
      }
      return next;
    });
  }, []);

  // Session timer using local timestamps (Date.now())
  useEffect(() => {
    if (!isConnected && !activeGuidedLesson) {
      setSecondsElapsed(0);
      setIsTimerPaused(false);
      isTimerPausedRef.current = false;
      activeAccumulatedMsRef.current = 0;
      lastActiveStartTimestampRef.current = null;
      return;
    }
    if (isPaused || isTimerPaused) {
      return;
    }

    if (!lastActiveStartTimestampRef.current && !isNonBillableSessionRef.current) {
      lastActiveStartTimestampRef.current = Date.now();
    }

    const interval = setInterval(() => {
      if (isPausedRef.current || isTimerPausedRef.current) {
        return;
      }
      if (isNonBillableSessionRef.current) {
        // Informational, introductory, or initial diagnostic interaction: never deduct monthly access minutes
        recordNonBillableInformationalSeconds(1);
        return;
      }
      if (!lastActiveStartTimestampRef.current) {
        lastActiveStartTimestampRef.current = Date.now();
      }
      const currentActiveMs = activeAccumulatedMsRef.current + (Date.now() - lastActiveStartTimestampRef.current);
      setSecondsElapsed(Math.floor(currentActiveMs / 1000));
      recordActiveEducationalSeconds(1);
    }, 1000);

    return () => clearInterval(interval);
  }, [isConnected, isPaused, isTimerPaused, activeGuidedLesson, isNonBillableSession]);

  // Clean WebSocket and media resources using domain abstractions
  const disconnect = useCallback((reason: DisconnectReason = 'manual') => {
    clearInactivityPauseTimers();
    // Flush accumulated dirty state to Firestore upon ending session
    flushAllPendingUserData().catch(() => {});

    setIsConnected(false);
    setIsSessionActive(false);
    setStatusText(reason === 'inactivity_pause' ? 'Paused' : 'Disconnected');
    setVolume(0);
    setIsPaused(false);
    isPausedRef.current = false;
    isSessionActiveRef.current = false;

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;

      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch (e) {
          console.error('Error closing WebSocket:', e);
        }
      }
    }

    if (captureRef.current) {
      captureRef.current.stop();
      captureRef.current = null;
    }

    if (playbackRef.current) {
      playbackRef.current.stop();
      playbackRef.current = null;
    }

    onCloseRef.current(reason);
  }, [clearInactivityPauseTimers]);

  // Connect to the Live API session proxy on server.ts
  const connect = useCallback(async (initialPrompt?: string, isVoiceConnection: boolean = false, langOverride?: 'EN' | 'ES') => {
    clearInactivityPauseTimers();
    setError(null);
    setIsPaused(false);
    isPausedRef.current = false;
    setIsTimerPaused(false);
    isTimerPausedRef.current = false;
    lastGenuineActivityTimestampRef.current = Date.now();
    setIsSessionActive(false);
    isSessionActiveRef.current = false;
    vadRef.current.reset();
    ensureAudioContexts();
    setFramesSent(0);
    setChunksReceived(0);
    setLastUserTranscriptionState('');
    setLastModelResponseState('');

    try {
      setStatusText('Connecting...');
      
      if (!captureRef.current) {
        captureRef.current = new AudioCapture();
      }
      if (!playbackRef.current) {
        playbackRef.current = new AudioPlayback();
      }
      playbackRef.current.init();

      // Only request microphone capture when explicitly initiating a voice connection,
      // or if microphone permission has already been granted by the user.
      let shouldStartMic = Boolean(isVoiceConnection);
      if (!shouldStartMic && typeof navigator !== 'undefined' && navigator.permissions?.query) {
        try {
          const permStatus = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          if (permStatus.state === 'granted') {
            shouldStartMic = true;
          }
        } catch {
          // Permissions API not supported for microphone in Safari/WebKit; keep false for background connect
        }
      }

      if (shouldStartMic) {
        try {
          await startMicStream();
        } catch (captureErr: any) {
          console.warn('Audio capture failed to start immediately:', captureErr);
          if (isVoiceConnection) {
            const errStr = String(captureErr?.message || captureErr || '').toLowerCase();
            const errName = String(captureErr?.name || '');
            const isPermissionDenied = errName === 'NotAllowedError' || 
              errName === 'PermissionDeniedError' || 
              errStr.includes('permission') || 
              errStr.includes('denied');

            const userErrMsg = isPermissionDenied 
              ? (selectedLang === 'EN' 
                  ? 'Microphone permission denied. Voice mode is disabled, but you can continue using text chat.' 
                  : 'Permiso de micrófono denegado. El modo de voz está desactivado, pero puedes continuar usando el chat de texto.')
              : (selectedLang === 'EN'
                  ? 'Microphone initialization failed. You can continue using text chat.'
                  : 'No se pudo iniciar el micrófono. Puedes continuar usando el chat de texto.');

            onErrorRef.current(userErrMsg);
          }
        }
      }

      // Request a signed single-use WebSocket ticket from the backend before opening /api/live
      let wsTicket = '';
      try {
        const hasSignedInUser = Boolean(auth.currentUser);
        const ticketEndpoint = hasSignedInUser ? '/api/auth/ws-ticket' : '/api/auth/guest-ws-ticket';
        const ticketHeaders = hasSignedInUser
          ? await getAuthHeaders({ 'Content-Type': 'application/json' })
          : { 'Content-Type': 'application/json' };
        const ticketRes = await fetch(ticketEndpoint, {
          method: 'POST',
          headers: ticketHeaders,
          body: JSON.stringify({}),
          signal: AbortSignal.timeout(8000),
        });
        if (!ticketRes.ok) {
          const errPayload = await ticketRes.json().catch(() => ({}));
          throw new Error(errPayload?.error || `WebSocket authorization failed (${ticketRes.status})`);
        }
        const ticketData = await ticketRes.json();
        wsTicket = String(ticketData?.ticket || '');
      } catch (ticketErr: any) {
        console.error('Failed to acquire signed WebSocket ticket:', ticketErr);
        setStatusText('Auth Error');
        onErrorRef.current(
          ticketErr?.message ||
            (selectedLang === 'EN'
              ? 'Could not authorize live voice session. Please sign in and try again.'
              : 'No se pudo autorizar la sesión de voz en vivo. Inicia sesión e intenta nuevamente.')
        );
        return;
      }

      const activeLang = langOverride || selectedLang;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ticketParam = `ticket=${encodeURIComponent(wsTicket)}`;
      const activeAuthUid = auth.currentUser?.uid || null;
      const verifiedNameForWs = activeAuthUid ? sanitizeVerifiedName(userName) : null;
      const nameParam = verifiedNameForWs ? `&userName=${encodeURIComponent(verifiedNameForWs)}` : '';
      const levelParam = activeAuthUid && userLevel ? `&userLevel=${encodeURIComponent(userLevel)}` : '';
      const goalParam = activeAuthUid && userGoal ? `&userGoal=${encodeURIComponent(userGoal)}` : '';
      
      // Topic D: ONLY attach an active guided lesson when the user is explicitly inside `chat`
      // with an active selected lesson — NEVER attach stale localStorage lessons on `home` or other sections.
      const locationContext = resolveVoyagerInteractionContext({
        activeTab,
        activeGuidedLesson,
        hasActiveSimulation: activeTab === 'simulations',
      });

      let lessonParam = '';
      if (activeAuthUid && locationContext.shouldAttachActiveLesson && activeGuidedLesson?.title) {
        lessonParam = `&lessonTitle=${encodeURIComponent(activeGuidedLesson.title)}&lessonId=${encodeURIComponent(activeGuidedLesson.id || '')}&lessonLevel=${encodeURIComponent(activeGuidedLesson.level || '')}&lessonObjective=${encodeURIComponent(activeGuidedLesson.objective || '')}&lessonInstructions=${encodeURIComponent(activeGuidedLesson.instructions || '')}`;
      }

      let planParam = '';
      if (activeAuthUid) {
        try {
          const rawPlan = localStorage.getItem(`voyager_student_study_plan_${activeAuthUid}`);
          if (rawPlan) {
            const parsedPlan = JSON.parse(rawPlan);
            if (parsedPlan?.primaryFocus) {
              const reviewWords = (parsedPlan.vocabularyReviewList || []).slice(0, 5).join(',');
              planParam = `&planFocus=${encodeURIComponent(parsedPlan.primaryFocus)}&reviewWords=${encodeURIComponent(reviewWords)}`;
            }
          }
        } catch (e) {}
      }

      let simParam = '';
      if (activeAuthUid && locationContext.shouldAttachActiveSimulation) {
        try {
          const rawSim = localStorage.getItem('voyager_active_simulation_session');
          if (rawSim) {
            const parsedSim = JSON.parse(rawSim);
            if (parsedSim && parsedSim.title && parsedSim.status === 'ACTIVE') {
              simParam = `&simType=${encodeURIComponent(parsedSim.type)}&simId=${encodeURIComponent(parsedSim.scenarioId)}&simTitle=${encodeURIComponent(parsedSim.title)}&simLevel=${encodeURIComponent(parsedSim.cefrLevel)}&simStep=${parsedSim.currentCheckpointIndex + 1}&simTotal=${parsedSim.totalCheckpoints}`;
            }
          }
        } catch (e) {}
      }

      const prefs = loadUserPreferences();
      const initialMode: ConversationMode = isAdaptiveMode
        ? 'ADAPTIVE'
        : isBilingualMode
          ? 'BILINGUAL'
          : isTranslateMode
            ? 'LIVE_TRANSLATOR'
            : isSpanishOnlyMode
              ? 'SPANISH'
              : isEnglishOnlyMode
                ? 'AMERICAN_ENGLISH'
                : prefs.activeMode;
      const initialDomain = resolveDomainForActiveTab(
        activeTab,
        Boolean(locationContext.shouldAttachActiveLesson && lessonParam)
      );
      const isCleanOnboardingDemo = Boolean(
        initialPrompt &&
          (initialPrompt.includes('PROFILE-CREATION-ONLY') ||
            initialPrompt.includes('WELCOME QUESTIONNAIRE DEMO') ||
            initialPrompt.includes('DEMO DEL CUESTIONARIO DE BIENVENIDA'))
      );

      const parsedAgeHint = userAge ? Number(userAge) : NaN;
      const ageHintParam =
        !isCleanOnboardingDemo && Number.isFinite(parsedAgeHint) && parsedAgeHint > 0 && parsedAgeHint <= 120
          ? `&userAge=${Math.floor(parsedAgeHint)}`
          : '';
      const activeTabParam = activeTab ? `&activeTab=${encodeURIComponent(activeTab)}` : '&activeTab=home';

      const wsUrl = isCleanOnboardingDemo
        ? `${protocol}//${window.location.host}/api/live?${ticketParam}&lang=${activeLang}&domain=EDUCATION_CHAT&mode=SPANISH&voiceSpeed=${encodeURIComponent(prefs.voiceSpeed)}&feedbackLevel=${encodeURIComponent(prefs.feedbackLevel)}&cleanProfileDemo=1${activeTabParam}`
        : `${protocol}//${window.location.host}/api/live?${ticketParam}&lang=${activeLang}&domain=${encodeURIComponent(initialDomain)}&mode=${encodeURIComponent(initialMode)}&voiceSpeed=${encodeURIComponent(prefs.voiceSpeed)}&feedbackLevel=${encodeURIComponent(prefs.feedbackLevel)}${ageHintParam}${activeTabParam}${nameParam}${levelParam}${goalParam}${lessonParam}${planParam}${simParam}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = async () => {
        setIsConnected(true);
        setStatusText('Connected');
        setIsPaused(false);
        isPausedRef.current = false;
        console.log('WebSocket connection to server established');
        
        onOpenRef.current();
        if (captureRef.current && captureRef.current.hasActiveStream()) {
          await captureRef.current.resume(false);
        }
      };

      ws.onmessage = async (event) => {
        try {
          vadRef.current.recordActivity();
          const msg = JSON.parse(event.data);
          
          // Relay all specific custom server payloads up
          onMessageReceivedRef.current(msg);

          if (msg.status === 'connected') {
            setIsSessionActive(true);
            isSessionActiveRef.current = true;
            console.log('Gemini session active on backend. Mapping mode instructions via ConversationModePolicy.');
            if (msg.reconnected) {
              console.log('Seamless reconnection complete. Session active.');
              if (captureRef.current?.hasActiveStream() && !isPausedRef.current && !isMicDisabledRef.current) {
                captureRef.current.resume(false).catch(() => {});
              }
              return;
            }

            // Clean Profile Demo / Welcome Questionnaire ALWAYS sends ONLY its clean initialPrompt —
            // never falls through to hasExistingProfile/localCache (which would leak the logged-in admin's name & goal).
            if (isCleanOnboardingDemo) {
              if (initialPrompt && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ text: initialPrompt }));
              }
              return;
            }
            
            // Map state variables back to a typed Mode for ConversationModePolicy
            const currentMode: ConversationMode = isAdaptiveMode ? 'ADAPTIVE'
                              : isBilingualMode ? 'BILINGUAL'
                              : isTranslateMode ? 'LIVE_TRANSLATOR'
                              : isSpanishOnlyMode ? 'SPANISH'
                              : isEnglishOnlyMode ? 'AMERICAN_ENGLISH'
                              : 'ADAPTIVE';

            if (hasInteracted) {
              let greetingPrompt = "";
              const isOralTest = initialPrompt && (
                initialPrompt.includes('OFFICIAL USCIS') ||
                initialPrompt.includes('CIVICS TEST') ||
                initialPrompt.includes('NATURALIZATION CIVICS')
              );

              if (isOralTest) {
                greetingPrompt = initialPrompt || '';
              } else {
                // Strictly attach activeLesson ONLY when explicitly selected in `chat`
                const activeLessonForSession = activeTab === 'chat' ? (activeGuidedLesson || null) : null;
                const currentAuthUid = auth.currentUser?.uid || null;
                const safeSessionUserName = currentAuthUid ? (sanitizeVerifiedName(userName) || undefined) : undefined;
                greetingPrompt = ConversationModePolicy.getSystemInstructionsForMode(currentMode, {
                  initialPrompt,
                  selectedLang,
                  userName: safeSessionUserName,
                  userAge,
                  userCountry,
                  usState,
                  userGoal,
                  userLevel,
                  userRole,
                  activeTab,
                  activeLesson: activeLessonForSession
                });

                if (activeTab === 'civics') {
                  let savedIdx = 0;
                  let screenIdx = 1;
                  let totalQs = ALL_CIVICS_128_QUESTIONS.length;
                  let activeSubTab: 'guide' | 'bilingual' | 'english' | 'exam' = 'bilingual';
                  try {
                    const rawIdx = localStorage.getItem('voyager_civics_flashcard_index');
                    if (rawIdx !== null) savedIdx = parseInt(rawIdx, 10) || 0;
                    const rawScreenIdx = localStorage.getItem('voyager_civics_card_screen_index');
                    if (rawScreenIdx !== null) screenIdx = parseInt(rawScreenIdx, 10) || (savedIdx + 1);
                    const rawTotal = localStorage.getItem('voyager_civics_card_total_questions');
                    if (rawTotal !== null) totalQs = parseInt(rawTotal, 10) || ALL_CIVICS_128_QUESTIONS.length;
                    const rawSub = localStorage.getItem('voyager_last_active_subtab') as any;
                    if (rawSub) activeSubTab = rawSub;
                  } catch (e) {}

                  const activeQ = ALL_CIVICS_128_QUESTIONS.find(q => q.id === (savedIdx + 1)) || ALL_CIVICS_128_QUESTIONS[savedIdx % ALL_CIVICS_128_QUESTIONS.length];
                  greetingPrompt += '\n\n' + ConversationModePolicy.getCivicsSystemInstructions(selectedLang, activeSubTab, activeQ ? {
                    id: activeQ.id,
                    questionEn: activeQ.questionEn,
                    questionEs: activeQ.questionEs,
                    indexOnScreen: screenIdx,
                    totalQuestions: totalQs
                  } : undefined);
                }

                if (memory && currentAuthUid) {
                  // Only inject the compact, learner-scoped summary (never full chatHistory or savedChats)
                  greetingPrompt += memory.getMemoryPayloadForPrompt(currentAuthUid);
                }
                if (!greetingPrompt.includes('[LIVE_VOYAGER_ECOSYSTEM_STATE')) {
                  greetingPrompt += '\n\n' + buildVoyagerLiveSystemSnapshot({ selectedLang, activeTab });
                }
              }
              
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ text: greetingPrompt }));
              }
            } else {
              const currentAuthUid = auth.currentUser?.uid || null;
              const localCache = currentAuthUid ? getLocalProfileCache(currentAuthUid) : null;
              const safeSessionUserName = currentAuthUid
                ? (sanitizeVerifiedName(userName) || sanitizeVerifiedName(localCache?.name) || undefined)
                : undefined;
              const hasExistingProfile = Boolean(
                currentAuthUid &&
                (
                  localCache?.onboardingCompleted ||
                  localCache?.country ||
                  localCache?.usState ||
                  localCache?.state ||
                  localCache?.goal ||
                  localCache?.role ||
                  safeSessionUserName
                )
              );

              // Topic D: NEVER auto-attach a stale localStorage lesson when arriving on `home` or non-chat tabs.
              const activeLessonData =
                currentAuthUid && activeTab === 'chat' ? (activeGuidedLesson || null) : null;

              if (hasExistingProfile) {
                let greetingPrompt = ConversationModePolicy.getSystemInstructionsForMode(currentMode, {
                  initialPrompt,
                  selectedLang,
                  userName: safeSessionUserName,
                  userAge: userAge || (localCache?.age ? String(localCache.age) : undefined),
                  userCountry: userCountry || localCache?.country,
                  usState: usState || localCache?.usState || localCache?.state,
                  userGoal: userGoal || localCache?.goal,
                  userLevel: userLevel || localCache?.levelEstimate,
                  userRole: userRole || localCache?.role,
                  activeTab,
                  activeLesson: activeLessonData
                });

                if (activeTab === 'civics') {
                  let savedIdx = 0;
                  let screenIdx = 1;
                  let totalQs = ALL_CIVICS_128_QUESTIONS.length;
                  let activeSubTab: 'guide' | 'bilingual' | 'english' | 'exam' = 'bilingual';
                  try {
                    const rawIdx = localStorage.getItem('voyager_civics_flashcard_index');
                    if (rawIdx !== null) savedIdx = parseInt(rawIdx, 10) || 0;
                    const rawScreenIdx = localStorage.getItem('voyager_civics_card_screen_index');
                    if (rawScreenIdx !== null) screenIdx = parseInt(rawScreenIdx, 10) || (savedIdx + 1);
                    const rawTotal = localStorage.getItem('voyager_civics_card_total_questions');
                    if (rawTotal !== null) totalQs = parseInt(rawTotal, 10) || ALL_CIVICS_128_QUESTIONS.length;
                    const rawSub = localStorage.getItem('voyager_last_active_subtab') as any;
                    if (rawSub) activeSubTab = rawSub;
                  } catch (e) {}

                  const activeQ = ALL_CIVICS_128_QUESTIONS.find(q => q.id === (savedIdx + 1)) || ALL_CIVICS_128_QUESTIONS[savedIdx % ALL_CIVICS_128_QUESTIONS.length];
                  greetingPrompt += '\n\n' + ConversationModePolicy.getCivicsSystemInstructions(selectedLang, activeSubTab, activeQ ? {
                    id: activeQ.id,
                    questionEn: activeQ.questionEn,
                    questionEs: activeQ.questionEs,
                    indexOnScreen: screenIdx,
                    totalQuestions: totalQs
                  } : undefined);
                }

                if (memory && currentAuthUid) {
                  // Only inject the compact, learner-scoped summary (never full chatHistory or savedChats)
                  greetingPrompt += memory.getMemoryPayloadForPrompt(currentAuthUid);
                }
                if (!greetingPrompt.includes('[LIVE_VOYAGER_ECOSYSTEM_STATE')) {
                  greetingPrompt += '\n\n' + buildVoyagerLiveSystemSnapshot({ selectedLang, activeTab });
                }

                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({ text: greetingPrompt }));
                }
              } else {
                const isLessonsTab = activeTab === 'lessons';
                const isGuestHomepage = !currentAuthUid && activeTab === 'home';
                const welcomeSpeech = isLessonsTab
                  ? (selectedLang === 'EN'
                      ? "Welcome to your Lesson Index! Here you can explore your lessons and learning materials. If you need any help, just ask me."
                      : "¡Te doy la bienvenida a tu Índice de lecciones! Aquí puedes explorar tus clases y materiales de aprendizaje. Si necesitas algo, solo pregúntame.")
                  : isGuestHomepage
                  ? OFFICIAL_WELCOME_MESSAGE_ES
                  : activeLessonData && activeLessonData.title
                  ? (selectedLang === 'EN'
                      ? `Welcome! I am USA Voyager, your American English tutor. We are working on your lesson: "${activeLessonData.title}". Let's begin!`
                      : `¡Bienvenido! Yo soy USA Voyager, tu tutor de Inglés Americano. Estamos trabajando en tu lección: "${activeLessonData.title}". ¡Vamos a comenzar!`)
                  : (selectedLang === 'EN'
                      ? "Hello! I am USA Voyager, your American English tutor."
                      : "Yo soy USA Voyager, tu pasaporte al inglés americano.");
                const brandSpeechCue = `[MANDATORY SPEECH-ONLY DELIVERY — APPLY SILENTLY: Speak natural Spanish for "Yo soy", then make a clean phonological switch into pure General American English for the full brand name "USA Voyager" — the American English letters "U-S-A", followed by NASA's "Voyager" articulated cleanly in THREE distinct American English syllables (same 3-syllable rhythm as "passenger"): (1) stressed "VOY" starting with crisp English labiodental V as in "voice", (2) distinct short unstressed middle vowel "uh", (3) crisp English J as in "job" + natural American English R. Write strictly "USA Voyager" with zero phonetic notation.]`;
                const welcomePrompt = isLessonsTab
                  ? `[INSTRUCCIÓN CRÍTICA DE SISTEMA — ASISTENTE CONTEXTUAL USA VOYAGER:
El usuario ha ingresado al ÍNDICE DE LECCIONES (Lesson Index).
Tu rol es de asistente de ayuda contextual, NO de profesor de inglés. NO enseñes inglés por defecto ni propongas ejercicios.
${brandSpeechCue} Usa saludo singular ("Bienvenido"/"Bienvenida"/"Te doy la bienvenida").
Pronuncia en voz alta con tu voz natural de USA Voyager la siguiente bienvenida: "${welcomeSpeech}". Luego guarda completo silencio hasta que el estudiante te pregunte algo.]`
                  : isGuestHomepage
                  ? `[PROFILE-CREATION-ONLY — DEMO DEL CUESTIONARIO DE BIENVENIDA EN CHARLA:
Habla en español natural y cercano con tu voz de USA Voyager. ${brandSpeechCue}
En este momento NO estás enseñando inglés y NO pidas que haga clic en el logo de Google; estamos practicando el onboarding de un nuevo cliente.
Di EXACTAMENTE y SOLO esta bienvenida oficial palabra por palabra una sola vez (NUNCA reemplaces "tu pasaporte al inglés americano" por "tu tutor de inglés", NO agregues texto antes ni después): "${welcomeSpeech}". Espera a que el usuario escriba su nombre y apellido.]`
                  : activeLessonData && activeLessonData.title
                  ? `[INSTRUCCIÓN DE SISTEMA MANDATORIA: Saluda al estudiante en voz alta diciendo: "${welcomeSpeech}". ${brandSpeechCue} Usa saludo singular ("Bienvenido"/"Bienvenida"). Conduce la lección "${activeLessonData.title}", explica brevemente el objetivo y formula una sola pregunta o ejercicio breve de práctica. NO preguntes de qué le gustaría hablar.]`
                  : `[INSTRUCCIÓN DE SISTEMA MANDATORIA: Preséntate y saluda al usuario en voz alta con tu voz natural de USA Voyager diciendo: "${welcomeSpeech}". ${brandSpeechCue} Usa saludo singular ("Bienvenido"/"Bienvenida"). Luego escucha atentamente la respuesta del usuario y conversa naturalmente en voz alta con frases cortas y una sola pregunta a la vez.]`;

                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({ text: welcomePrompt }));
                }
              }
            }
            return;
          }
          
          if (msg.sessionEnded) {
            console.log('Session ended gracefully by server:', msg.info);
            const isQuota = Boolean(msg.isQuotaNotice || (msg.info && (msg.info.includes('spending cap') || msg.info.includes('límite de gasto'))));
            if (isQuota) {
              const quotaNotice = msg.info || (selectedLang === 'EN'
                ? 'Gemini API monthly spending cap reached. Voice session paused.'
                : 'Se ha alcanzado el límite de gasto mensual de Gemini API. Sesión de voz pausada.');
              setError(quotaNotice);
              if (onErrorRef.current) onErrorRef.current(quotaNotice);
              setStatusText(selectedLang === 'EN' ? 'Quota Exceeded' : 'Límite de Cuota');
            }
            disconnect(isQuota ? 'quota' : 'goaway');
            return;
          }

          if (msg.error) {
             const isGoAwayOrAborted = typeof msg.error === 'string' && (
               msg.error.includes("GoAway") || 
               msg.error.includes("aborted") || 
               msg.error.includes("session duration") ||
               msg.error.includes("GoAway signal")
             );
             if (isGoAwayOrAborted) {
               console.log('Session ended due to timeout or GoAway signal:', msg.error);
               disconnect('goaway');
               return;
             }
             const isQuotaOrSpendCap = msg.isQuotaError || (typeof msg.error === 'string' && (
               msg.error.includes("spending cap") ||
               msg.error.includes("límite de gasto") ||
               msg.error.includes("cuota") ||
               msg.error.includes("RESOURCE_EXHAUSTED")
             ));
             if (isQuotaOrSpendCap) {
               console.warn('Voice session quota notice:', msg.error);
               const quotaErrText = typeof msg.error === 'string' ? msg.error : (
                 selectedLang === 'EN'
                   ? 'Gemini API monthly spending cap reached. Manage API quota at https://ai.studio/spend.'
                   : 'Se ha alcanzado el límite de gasto mensual de Gemini API. Administra tu cuota en https://ai.studio/spend.'
               );
               setError(quotaErrText);
               if (onErrorRef.current) onErrorRef.current(quotaErrText);
               setStatusText(selectedLang === 'EN' ? 'Quota Exceeded' : 'Límite de Cuota');
               disconnect('quota');
               return;
             }
             console.warn('Server session notice:', msg.error);
             const errText = typeof msg.error === 'string' ? msg.error : JSON.stringify(msg.error);
             setError(errText);
             if (onErrorRef.current) onErrorRef.current(errText);
             disconnect('unexpected');
             return;
          }

          // Article 1 §1.9 Immediate Barge-In: cease audio playback the instant user interrupts and keep listening
          if (msg.interrupted) {
            isModelTurnActiveRef.current = false;
            lastGenuineActivityTimestampRef.current = Date.now();
            if (playbackRef.current) {
              playbackRef.current.stop();
            }
            if (captureRef.current?.hasActiveStream() && !isPausedRef.current && !isMicDisabledRef.current && !isDeliveringInactivityPauseRef.current) {
              captureRef.current.resume(false).catch(() => {});
            }
          }

          // After Voyager finishes speaking a turn, flush any short buffered tail and start inactivity clock only AFTER playback finishes
          if (msg.turnComplete) {
            isModelTurnActiveRef.current = false;
            if (playbackRef.current) {
              playbackRef.current.flush();
            }
            const remainingPlaybackMs = playbackRef.current ? playbackRef.current.getRemainingPlaybackMs() : 0;
            if (!isDeliveringInactivityPauseRef.current) {
              // Exclude Voyager's speaking and buffered audio playback time from student inactivity
              lastGenuineActivityTimestampRef.current = Math.max(
                lastGenuineActivityTimestampRef.current || 0,
                Date.now() + remainingPlaybackMs
              );
            }
            if (isDeliveringInactivityPauseRef.current) {
              if (inactivityFallbackTimerRef.current) {
                clearTimeout(inactivityFallbackTimerRef.current);
                inactivityFallbackTimerRef.current = null;
              }
              const closeDelayMs = Math.min(8000, Math.max(250, remainingPlaybackMs + 200));
              if (inactivityDisconnectTimerRef.current) {
                clearTimeout(inactivityDisconnectTimerRef.current);
              }
              inactivityDisconnectTimerRef.current = setTimeout(() => {
                if (isDeliveringInactivityPauseRef.current) {
                  disconnect('inactivity_pause');
                }
              }, closeDelayMs);
            } else if (captureRef.current?.hasActiveStream() && !isPausedRef.current && !isMicDisabledRef.current) {
              captureRef.current.resume(false).catch(() => {});
            }
          }

          if (msg.userTranscription && !isPausedRef.current && !isDeliveringInactivityPauseRef.current) {
            console.log('[Client Session] User transcription received from server:', msg.userTranscription);
            lastGenuineActivityTimestampRef.current = Date.now();
            vadRef.current.recordActivity();
            setLastUserTranscriptionState(msg.userTranscription);
            onUserTranscriptionRef.current(msg.userTranscription);
          }

          if (msg.text && !isPausedRef.current && !isDeliveringInactivityPauseRef.current) {
            isModelTurnActiveRef.current = true;
            lastGenuineActivityTimestampRef.current = Date.now();
            console.log('[Client Session] Text response received from server:', msg.text);
            setLastModelResponseState(msg.text);
            onTextResponseRef.current(msg.text, !!msg.showForm);
          }

          if (msg.audio && autoPlayAudioRef.current && !isPausedRef.current) {
            isModelTurnActiveRef.current = true;
            if (!isDeliveringInactivityPauseRef.current) {
              lastGenuineActivityTimestampRef.current = Date.now();
            }
            setChunksReceived(prev => prev + 1);
            if (!playbackRef.current) {
              playbackRef.current = new AudioPlayback();
              playbackRef.current.init();
            }
            console.log('[Client Session] Playing raw PCM audio chunk (len:', msg.audio.length, ')');
            playbackRef.current.playRawPCM(msg.audio);
          }
        } catch (e) {
          console.error('Error reading message:', e);
        }
      };

      ws.onclose = () => {
         isModelTurnActiveRef.current = false;
         if (!isDeliveringInactivityPauseRef.current) {
           console.log('WebSocket connection closed');
         }
         disconnect(isDeliveringInactivityPauseRef.current ? 'inactivity_pause' : 'unexpected');
      };

      ws.onerror = (err) => {
         isModelTurnActiveRef.current = false;
         console.warn('WebSocket notification:', err);
         disconnect(isDeliveringInactivityPauseRef.current ? 'inactivity_pause' : 'unexpected');
      };

    } catch (err: any) {
        console.warn('Connection notice:', err);
        setError(err.message || 'Error connecting or accessing microphone. Please ensure microphone permissions are granted.');
        setStatusText('Disconnected');
    }
  }, [
    selectedLang,
    isAdaptiveMode,
    isBilingualMode,
    isTranslateMode,
    isSpanishOnlyMode,
    isEnglishOnlyMode,
    activeTab,
    userAge,
    ensureAudioContexts,
    disconnect
  ]);

  const stopPlayback = useCallback(() => {
    if (playbackRef.current) {
      playbackRef.current.stop();
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }
  }, []);

  const sendText = useCallback((text: string) => {
    vadRef.current.recordActivity();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ text }));
        return true;
      } catch (e) {
        console.warn('sendText exception:', e);
        return false;
      }
    }
    return false;
  }, []);

  const sendContextUpdate = useCallback((contextUpdate: SessionContextUpdatePayload) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ contextUpdate }));
        return true;
      } catch (e) {
        console.warn('sendContextUpdate exception:', e);
        return false;
      }
    }
    return false;
  }, []);

  const pause = useCallback(() => {
    // Freeze timestamp accumulation cleanly
    if (lastActiveStartTimestampRef.current) {
      activeAccumulatedMsRef.current += (Date.now() - lastActiveStartTimestampRef.current);
      lastActiveStartTimestampRef.current = null;
    }
    setSecondsElapsed(Math.floor(activeAccumulatedMsRef.current / 1000));

    setIsPaused(true);
    isPausedRef.current = true;
    isAnnouncingPauseRef.current = false;
    if (announcementTimerRef.current) {
      clearTimeout(announcementTimerRef.current);
      announcementTimerRef.current = null;
    }
    setVolume(0);
    if (captureRef.current) {
      captureRef.current.pause();
    }
    if (playbackRef.current) {
      playbackRef.current.stop();
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    playStateSwitchBing('pause');
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ pause: true }));
      } catch (e) {}
    }
  }, []);

  const resume = useCallback(() => {
    setIsPaused(false);
    isPausedRef.current = false;
    isAnnouncingPauseRef.current = false;
    lastActiveStartTimestampRef.current = Date.now();
    if (announcementTimerRef.current) {
      clearTimeout(announcementTimerRef.current);
      announcementTimerRef.current = null;
    }
    if (captureRef.current) {
      if (captureRef.current.hasActiveStream()) {
        captureRef.current.resume(false).catch(() => {});
      } else {
        let sentFrames = 0;
        captureRef.current.start((base64Data) => {
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && !isPausedRef.current && !isMicDisabledRef.current && isSessionActiveRef.current) {
            sentFrames++;
            setFramesSent(prev => prev + 1);
            wsRef.current.send(JSON.stringify({ audio: base64Data }));
          }
        }).catch(() => {});
      }
    }
    if (playbackRef.current) {
      playbackRef.current.init();
    }
    lastGenuineActivityTimestampRef.current = Date.now();
    vadRef.current.recordActivity();
    playStateSwitchBing('resume');
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ resume: true }));
      } catch (e) {}
    }
  }, []);

  // Inactivity auto-pause with 30s genuine student inactivity threshold (excludes Voyager speaking, student speech, typing & UI interaction)
  useEffect(() => {
    if (!isConnected && !activeGuidedLesson) return;

    const interval = setInterval(() => {
      // Safeguards:
      // 1. Never count Voyager's own speaking or buffered audio playback time as student inactivity
      const remainingPlaybackMs =
        typeof playbackRef.current?.getRemainingPlaybackMs === 'function'
          ? playbackRef.current.getRemainingPlaybackMs()
          : 0;
      const isModelSpeaking =
        isModelTurnActiveRef.current ||
        remainingPlaybackMs > 150 ||
        (typeof playbackRef.current?.isPlaying === 'function' && playbackRef.current.isPlaying()) ||
        Boolean(isSpeakingOrTtsActive);
      // 2. Never count active student microphone speech as inactivity
      const isStudentSpeaking = volume > 0.05;
      // 3. Never count active student typing or writing in chat as inactivity
      const isStudentTyping = Boolean(isUserTyping);

      if (isModelSpeaking || isStudentSpeaking || isStudentTyping) {
        lastGenuineActivityTimestampRef.current = Math.max(
          lastGenuineActivityTimestampRef.current || 0,
          Date.now() + (isModelSpeaking ? remainingPlaybackMs : 0)
        );
        return;
      }

      if (isPausedRef.current || isTimerPausedRef.current || isDeliveringInactivityPauseRef.current) {
        return;
      }

      const inactiveMs = Date.now() - (lastGenuineActivityTimestampRef.current || Date.now());
      if (inactiveMs >= 30000) {
        // Pause learning timer and exclude the 30-second inactive interval
        pauseTimer(true);
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          isDeliveringInactivityPauseRef.current = true;
          // Immediately pause mic so zero audio frames or tokens are consumed while delivering pause notice
          if (captureRef.current) {
            captureRef.current.pause();
          }
          if (onAutoPauseRef.current) onAutoPauseRef.current('inactivity');
          const friendlyPauseLine = buildFriendlyInactivityPauseMessage(
            inactivityUserFirstNameRef.current,
            selectedLang
          );
          const pauseSpeechCue = `[SYSTEM INSTRUCTION — INTENTIONAL INACTIVITY PAUSE (SPEAK ONCE VERBATIM): Speak ONLY this exact warm message aloud once and nothing else: "${friendlyPauseLine}"]`;
          try {
            wsRef.current.send(JSON.stringify({ text: pauseSpeechCue }));
          } catch {
            disconnect('inactivity_pause');
            return;
          }
          inactivityFallbackTimerRef.current = setTimeout(() => {
            if (isDeliveringInactivityPauseRef.current) {
              disconnect('inactivity_pause');
            }
          }, 11000);
        } else {
          if (onAutoPauseRef.current) onAutoPauseRef.current('inactivity');
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isConnected, activeGuidedLesson, isSpeakingOrTtsActive, isUserTyping, volume, selectedLang, pauseTimer, disconnect]);

  return {
    isConnected,
    isSessionActive,
    statusText,
    error,
    isPaused,
    isTimerPaused,
    secondsElapsed,
    setSecondsElapsed: setSecondsElapsedWithSync,
    volume,
    framesSent,
    chunksReceived,
    lastUserTranscription: lastUserTranscriptionState,
    lastModelResponse: lastModelResponseState,
    connect,
    disconnect,
    enableVoiceInput,
    sendText,
    sendContextUpdate,
    stopPlayback,
    pause,
    resume,
    pauseTimer,
    resumeTimer,
    recordGenuineActivity,
    recordInteraction,
    wsRef
  };
}

export default useConversationSession;
