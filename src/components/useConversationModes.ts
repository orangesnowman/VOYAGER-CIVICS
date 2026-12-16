import { useState, useCallback, useRef, useEffect } from 'react';
import { ConversationMode } from './ConversationModes';
import { ConversationEvent } from './LiveAgentTypes';
import { loadUserPreferences, saveUserPreferences } from '../services/userPreferencesService';

export function useConversationModes(initialMode?: ConversationMode) {
  const [activeMode, setActiveModeState] = useState<ConversationMode>(
    () => initialMode ?? loadUserPreferences().activeMode
  );
  const [isTransitionLocked, setIsTransitionLocked] = useState(false);
  const modeLockTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Computed derived properties for UI compatibility
  const isBilingualMode = activeMode === 'BILINGUAL';
  const isTranslateMode = activeMode === 'LIVE_TRANSLATOR';
  const isSpanishOnlyMode = activeMode === 'SPANISH';
  const isEnglishOnlyMode = activeMode === 'AMERICAN_ENGLISH';
  const isAdaptiveMode = activeMode === 'ADAPTIVE';

  const activeModeRef = useRef<ConversationMode>(activeMode);
  useEffect(() => {
    activeModeRef.current = activeMode;
  }, [activeMode]);

  // Clean up timeouts on unmount
  useEffect(() => {
    return () => {
      if (modeLockTimeoutRef.current) {
        clearTimeout(modeLockTimeoutRef.current);
      }
    };
  }, []);

  /**
   * Safely switches the active conversation mode.
   * Handles transition locks, mutual exclusion validation, and dispatches structured events.
   * Respects UI Language Sovereignty (Article 1 §1.7): does not autonomously mutate UI language.
   */
  const switchMode = useCallback((newMode: ConversationMode, _selectedLang: 'EN' | 'ES', _onLangChange?: (lang: 'EN' | 'ES') => void): ConversationEvent | null => {
    if (newMode === activeModeRef.current) {
      return null;
    }

    if (isTransitionLocked) {
      console.warn(`[Mode Switch] Transition is locked. Please wait for the current mode change to settle.`);
      return null;
    }

    const previousMode = activeModeRef.current;

    setIsTransitionLocked(true);
    modeLockTimeoutRef.current = setTimeout(() => {
      setIsTransitionLocked(false);
    }, 800);

    setActiveModeState(newMode);
    saveUserPreferences({ activeMode: newMode });

    const sessionId = `session_${Date.now()}`;
    const modeChangeEvent: ConversationEvent = {
      type: 'MODE_CHANGE',
      timestamp: Date.now(),
      sessionId,
      data: {
        type: "conversation.mode.changed",
        mode: newMode,
        previousMode,
        timestamp: new Date().toISOString()
      }
    };

    return modeChangeEvent;
  }, [isTransitionLocked]);

  // Compatibility setters
  const setIsBilingualMode = useCallback((val: boolean) => {
    if (val) {
      switchMode('BILINGUAL', 'ES');
    } else if (activeModeRef.current === 'BILINGUAL') {
      switchMode('ADAPTIVE', 'ES');
    }
  }, [switchMode]);

  const setIsTranslateMode = useCallback((val: boolean) => {
    if (val) {
      switchMode('LIVE_TRANSLATOR', 'ES');
    } else if (activeModeRef.current === 'LIVE_TRANSLATOR') {
      switchMode('ADAPTIVE', 'ES');
    }
  }, [switchMode]);

  const setIsSpanishOnlyMode = useCallback((val: boolean) => {
    if (val) {
      switchMode('SPANISH', 'ES');
    } else if (activeModeRef.current === 'SPANISH') {
      switchMode('ADAPTIVE', 'ES');
    }
  }, [switchMode]);

  const setIsEnglishOnlyMode = useCallback((val: boolean) => {
    if (val) {
      switchMode('AMERICAN_ENGLISH', 'EN');
    } else if (activeModeRef.current === 'AMERICAN_ENGLISH') {
      switchMode('ADAPTIVE', 'EN');
    }
  }, [switchMode]);

  const setIsAdaptiveMode = useCallback((val: boolean) => {
    if (val) {
      switchMode('ADAPTIVE', 'ES');
    } else if (activeModeRef.current === 'ADAPTIVE') {
      switchMode('BILINGUAL', 'ES');
    }
  }, [switchMode]);

  return {
    activeMode,
    switchMode,
    isTransitionLocked,

    // UI/Session Compatibility Fields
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
  };
}

export default useConversationModes;
