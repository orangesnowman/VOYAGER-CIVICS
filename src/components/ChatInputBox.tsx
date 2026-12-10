import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Pause, Play, Send, ChevronDown, Mic, MicOff, Zap, RotateCw, Languages, X, Plus, Bookmark, BookmarkCheck, FolderOpen, Check } from 'lucide-react';

interface ChatInputBoxProps {
  selectedLang: 'EN' | 'ES';
  isConnected: boolean;
  isPaused?: boolean;
  pause?: () => void;
  resume?: () => void;
  onSubmitText: (text: string) => void;
  value?: string;
  onChangeValue?: (text: string) => void;
  placeholderText?: string;
  onOpenProfile?: () => void;
  isSpanishOnlyMode?: boolean;
  setIsSpanishOnlyMode?: (v: boolean) => void;
  isAdaptiveMode?: boolean;
  setIsAdaptiveMode?: (v: boolean) => void;
  isBilingualMode?: boolean;
  setIsBilingualMode?: (v: boolean) => void;
  isEnglishOnlyMode?: boolean;
  setIsEnglishOnlyMode?: (v: boolean) => void;
  isTranslateMode?: boolean;
  setIsTranslateMode?: (v: boolean) => void;
  isListenOnly?: boolean;
  setIsListenOnly?: (v: boolean) => void;
  isLiveVoiceActive?: boolean;
  onToggleLiveVoice?: () => void;
  isDarkMode?: boolean;
  currentMode?: string;
  onSelectMode?: (modeId: string) => void;
  onNewChat?: () => void;
  onSaveChat?: () => void;
  onOpenSavedChats?: () => void;
  savedChatsCount?: number;
  isCurrentChatSaved?: boolean;
  variant?: 'default' | 'passportGold';
  aboveModeContent?: React.ReactNode;
}

export const ChatInputBox: React.FC<ChatInputBoxProps> = ({
  selectedLang,
  isConnected,
  isPaused = false,
  pause,
  resume,
  onSubmitText,
  value,
  onChangeValue,
  placeholderText,
  isSpanishOnlyMode,
  setIsSpanishOnlyMode,
  isAdaptiveMode,
  setIsAdaptiveMode,
  isBilingualMode,
  setIsBilingualMode,
  isEnglishOnlyMode,
  setIsEnglishOnlyMode,
  isTranslateMode,
  setIsTranslateMode,
  isLiveVoiceActive = false,
  onToggleLiveVoice,
  isDarkMode = true,
  currentMode,
  onSelectMode,
  onNewChat,
  onSaveChat,
  onOpenSavedChats,
  savedChatsCount = 0,
  isCurrentChatSaved = false,
  variant = 'default',
  aboveModeContent,
}) => {
  const isPassportGold = variant === 'passportGold';
  const [internalText, setInternalText] = useState('');
  const [isDictating, setIsDictating] = useState(false);
  const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const recognitionRef = useRef<any>(null);
  const initialTextRef = useRef<string>('');
  const modeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [pullDownPos, setPullDownPos] = useState<{ top: number; left: number } | null>(null);

  const currentText = value !== undefined ? value : internalText;
  const isArrowActive = isInputFocused || Boolean(currentText.trim());

  // Clean up recognition on unmount
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (e) {}
        recognitionRef.current = null;
      }
    };
  }, []);

  // Position passportGold pull-down menu directly below ADAPTIVO and handle Escape / resize
  useEffect(() => {
    if (!isModeMenuOpen || !isPassportGold) {
      setPullDownPos(null);
      return;
    }

    const updatePosition = () => {
      const btn = modeTriggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuHeight = 204;
      const top = Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - menuHeight - 12));
      setPullDownPos({
        top,
        left: rect.left + rect.width / 2,
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsModeMenuOpen(false);
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isModeMenuOpen, isPassportGold]);

  const updateText = (newText: string) => {
    if (onChangeValue) {
      onChangeValue(newText);
    } else {
      setInternalText(newText);
    }
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    updateText(e.target.value);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = currentText.trim();
    if (!trimmed) return;
    onSubmitText(trimmed);
    updateText('');
    if (isDictating && recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch (e) {}
      setIsDictating(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handlePauseToggle = () => {
    if (isPaused) {
      if (typeof resume === 'function') resume();
    } else {
      if (typeof pause === 'function') pause();
    }
  };

  const handleSelectModeOption = (modeId: string) => {
    if (onSelectMode) {
      onSelectMode(modeId);
    } else {
      if (modeId === 'SPANISH') {
        setIsSpanishOnlyMode?.(true);
        setIsBilingualMode?.(false);
        setIsEnglishOnlyMode?.(false);
        setIsTranslateMode?.(false);
      } else if (modeId === 'BILINGUAL') {
        setIsSpanishOnlyMode?.(false);
        setIsBilingualMode?.(true);
        setIsEnglishOnlyMode?.(false);
        setIsTranslateMode?.(false);
      } else if (modeId === 'AMERICAN_ENGLISH') {
        setIsSpanishOnlyMode?.(false);
        setIsBilingualMode?.(false);
        setIsEnglishOnlyMode?.(true);
        setIsTranslateMode?.(false);
      } else if (modeId === 'LIVE_TRANSLATOR') {
        setIsSpanishOnlyMode?.(false);
        setIsBilingualMode?.(false);
        setIsEnglishOnlyMode?.(false);
        setIsTranslateMode?.(true);
      }
    }
  };

  const handleDictationToggle = () => {
    if (onToggleLiveVoice) {
      onToggleLiveVoice();
      return;
    }

    if (isDictating) {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (e) {}
        recognitionRef.current = null;
      }
      setIsDictating(false);
      return;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert(selectedLang === 'EN' ? 'Speech recognition is not supported in this browser.' : 'El reconocimiento de voz no está soportado en este navegador.');
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = selectedLang === 'EN' ? 'en-US' : 'es-US';
      initialTextRef.current = currentText;

      recognition.onresult = (event: any) => {
        let accumulatedFinal = '';
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const trans = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            accumulatedFinal += trans;
          } else {
            interim += trans;
          }
        }
        const fullSpeech = (accumulatedFinal + interim).trim();
        const base = initialTextRef.current;
        const separator = base && !base.endsWith(' ') && fullSpeech && !fullSpeech.startsWith(' ') ? ' ' : '';
        const transcribed = base + (fullSpeech ? separator + fullSpeech : '');
        updateText(transcribed);
      };

      recognition.onerror = (err: any) => {
        console.warn('Dictation speech recognition error:', err);
        setIsDictating(false);
      };

      recognition.onend = () => {
        setIsDictating(false);
      };

      recognition.start();
      recognitionRef.current = recognition;
      setIsDictating(true);
    } catch (e) {
      console.warn('Dictation start error:', e);
      setIsDictating(false);
    }
  };

  const placeholder = placeholderText || (selectedLang === 'EN' ? 'Write your message...' : 'Escribe tu mensaje...');
  const isListening = isDictating || isLiveVoiceActive;

  const modesList = [
    {
      id: 'ADAPTIVE',
      nameEs: 'Adaptivo',
      nameEn: 'Adaptive',
      icon: <Zap className="w-4 h-4 text-current" />,
    },
    {
      id: 'SPANISH',
      nameEs: 'Español',
      nameEn: 'Spanish',
      icon: <span className="font-bold text-xs tracking-tight">ES</span>,
    },
    {
      id: 'BILINGUAL',
      nameEs: 'Bilingüe',
      nameEn: 'Bilingual',
      icon: <RotateCw className="w-4 h-4 text-current" />,
    },
    {
      id: 'AMERICAN_ENGLISH',
      nameEs: 'Inglés',
      nameEn: 'English',
      icon: <span className="font-bold text-xs tracking-tight">EN</span>,
    },
    {
      id: 'LIVE_TRANSLATOR',
      nameEs: 'Traductor',
      nameEn: 'Translator',
      icon: <Languages className="w-4 h-4 text-current" />,
    },
  ];

  // Active mode display text
  const getDisplayBadgeText = () => {
    const matchedMode = modesList.find(m => m.id === currentMode);
    if (matchedMode) {
      return selectedLang === 'EN' ? matchedMode.nameEn : matchedMode.nameEs;
    }
    if (currentMode === 'ADAPTIVE' || isAdaptiveMode) return selectedLang === 'EN' ? 'Adaptive' : 'Adaptivo';
    if (currentMode === 'SPANISH' || isSpanishOnlyMode) return selectedLang === 'EN' ? 'Spanish' : 'Español';
    if (currentMode === 'BILINGUAL' || isBilingualMode) return selectedLang === 'EN' ? 'Bilingual' : 'Bilingüe';
    if (currentMode === 'AMERICAN_ENGLISH' || isEnglishOnlyMode) return selectedLang === 'EN' ? 'English' : 'Inglés';
    if (currentMode === 'LIVE_TRANSLATOR' || isTranslateMode) return selectedLang === 'EN' ? 'Translator' : 'Traductor';
    return selectedLang === 'EN' ? 'Adaptive' : 'Adaptivo';
  };

  return (
    <div className={`w-full ${isPassportGold ? 'mx-auto flex flex-col items-center justify-center gap-1 pt-0 pb-0 px-0' : 'max-w-sm sm:max-w-md mx-auto flex flex-col items-center justify-center gap-1.5 pt-2 sm:pt-3 pb-1 px-2'} select-none relative ${isModeMenuOpen ? 'z-50' : 'z-30'}`}>
      {/* Top Voice Mic Slot + Mode Indicator & Chevron Trigger (horizontally centered on same axis) */}
      <div className={`relative flex flex-col items-center justify-center ${isPassportGold ? 'gap-3.5 mt-0 mb-5 sm:mb-6' : 'mb-2 sm:mb-3'}`}>
        {aboveModeContent}
        <button
          ref={modeTriggerRef}
          type="button"
          onClick={() => setIsModeMenuOpen(prev => !prev)}
          aria-haspopup="listbox"
          aria-expanded={isModeMenuOpen}
          className={`flex flex-col items-center justify-center transition-all cursor-pointer active:scale-95 group ${
            isPassportGold
              ? isModeMenuOpen
                ? 'text-[#F5C842]'
                : 'text-[#E8B931] hover:text-[#F5C842]'
              : 'text-slate-300 hover:text-[#FFD700]'
          }`}
          title={selectedLang === 'EN' ? 'Mode of Interaction' : 'Modo de Interactuar'}
        >
          <span
            style={isPassportGold ? { fontFamily: '"Cinzel", Georgia, serif', letterSpacing: '0.16em' } : undefined}
            className={`text-xs sm:text-sm uppercase transition-colors duration-200 ${
              isPassportGold
                ? isModeMenuOpen
                  ? 'font-semibold text-[#F5C842]'
                  : 'font-semibold text-[#E8B931] group-hover:text-[#F5C842]'
                : 'font-normal tracking-wider text-slate-300 group-hover:text-[#FFD700]'
            }`}
          >
            {getDisplayBadgeText()}
          </span>
          <ChevronDown
            strokeWidth={isPassportGold ? 2.75 : 2}
            className={`transition-all duration-200 -mt-0.5 ${
              isPassportGold
                ? isModeMenuOpen
                  ? 'w-4 h-4 text-[#F5C842]'
                  : 'w-4 h-4 text-[#E8B931] group-hover:text-[#F5C842]'
                : 'w-3.5 h-3.5 text-slate-300 group-hover:text-[#FFD700]'
            } ${
              isModeMenuOpen ? 'rotate-180 text-[#F5C842]' : 'group-hover:translate-y-0.5'
            }`}
          />
        </button>

        {/* MI PERFIL Passport Pull-Down Menu (opens downward without dimmed popup backdrop) */}
        {isModeMenuOpen && isPassportGold && pullDownPos && typeof document !== 'undefined' && createPortal(
          <>
            <div
              className="fixed inset-0 z-[9998] bg-transparent"
              onClick={() => setIsModeMenuOpen(false)}
            />
            <div
              role="listbox"
              aria-label={selectedLang === 'EN' ? 'Mode of Interaction' : 'Modo de Interactuar'}
              style={{ top: `${pullDownPos.top}px`, left: `${pullDownPos.left}px` }}
              className="fixed z-[9999] -translate-x-1/2 w-48 bg-[var(--passport-surface)] border border-[#8C6D1F]/80 rounded-xl py-1.5 shadow-lg animate-fade-in flex flex-col text-left select-none transition-colors duration-300"
            >
              {modesList.map((mode) => {
                const isSelected = !isPaused && (
                  currentMode ? currentMode === mode.id :
                  (mode.id === 'ADAPTIVE' && isAdaptiveMode) ||
                  (mode.id === 'SPANISH' && isSpanishOnlyMode) ||
                  (mode.id === 'BILINGUAL' && isBilingualMode) ||
                  (mode.id === 'AMERICAN_ENGLISH' && isEnglishOnlyMode) ||
                  (mode.id === 'LIVE_TRANSLATOR' && isTranslateMode)
                );

                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      if (isPaused && typeof resume === 'function') {
                        resume();
                      }
                      handleSelectModeOption(mode.id);
                      setIsModeMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#E8B931]/15 text-[#F5C842] font-semibold'
                        : 'text-[#E8B931]/85 hover:bg-[#E8B931]/10 hover:text-[#F5C842] font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="w-4 h-4 flex items-center justify-center shrink-0 text-current">
                        {mode.icon}
                      </span>
                      <span
                        style={{ fontFamily: '"Cinzel", Georgia, serif', letterSpacing: '0.1em' }}
                        className="truncate uppercase"
                      >
                        {selectedLang === 'EN' ? mode.nameEn : mode.nameEs}
                      </span>
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#F5C842] shrink-0" strokeWidth={2.5} />}
                  </button>
                );
              })}
            </div>
          </>,
          document.body
        )}

        {/* Default Modo de Interactuar Modal Popover (non-MI PERFIL variants) */}
        {isModeMenuOpen && !isPassportGold && (
          <>
            <div
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]"
              onClick={() => setIsModeMenuOpen(false)}
            />
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 z-50 w-64 sm:w-72 bg-[#0B172E] border border-slate-700/80 rounded-2xl p-3.5 shadow-[0_20px_60px_rgba(0,0,0,0.95)] animate-fade-in flex flex-col text-white text-left ring-1 ring-slate-800">
              {/* Header Title */}
              <div className="px-1 pb-2 mb-1.5 flex items-center justify-between border-b border-slate-800">
                <span className="text-sm font-bold text-white tracking-wide">
                  {selectedLang === 'EN' ? 'Mode of Interaction' : 'Modo de Interactuar'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsModeMenuOpen(false)}
                  className="text-slate-400 hover:text-white transition-colors cursor-pointer p-0.5 rounded-lg hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Interaction Modes Options */}
              <div className="flex flex-col gap-1">
                {modesList.map((mode) => {
                  const isSelected = !isPaused && (
                    currentMode ? currentMode === mode.id :
                    (mode.id === 'ADAPTIVE' && isAdaptiveMode) ||
                    (mode.id === 'SPANISH' && isSpanishOnlyMode) ||
                    (mode.id === 'BILINGUAL' && isBilingualMode) ||
                    (mode.id === 'AMERICAN_ENGLISH' && isEnglishOnlyMode) ||
                    (mode.id === 'LIVE_TRANSLATOR' && isTranslateMode)
                  );

                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        if (isPaused && typeof resume === 'function') {
                          resume();
                        }
                        handleSelectModeOption(mode.id);
                        setIsModeMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all cursor-pointer font-medium ${
                        isSelected
                          ? 'text-[#FFD700] font-bold bg-amber-400/10 border border-amber-400/30'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
                      }`}
                    >
                      <div className={`w-5 h-5 flex items-center justify-center shrink-0 ${isSelected ? 'text-[#FFD700]' : 'text-slate-300'}`}>
                        {mode.icon}
                      </div>
                      <span className="truncate">{selectedLang === 'EN' ? mode.nameEn : mode.nameEs}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Bottom Control Row (Input Pill + Circular Mic Button) */}
      <form
        onSubmit={handleSubmit}
        data-testid={isPassportGold ? 'passport-chat-input-form' : 'chat-input-form'}
        className={`${isPassportGold ? 'w-[85%] mx-auto' : 'w-full'} flex items-center gap-2 sm:gap-2.5`}
      >
        {/* Input Pill - Layout and behavior matching input B */}
        <div className={`flex-1 rounded-full flex items-center gap-2.5 transition-all ${
          isPassportGold
            ? 'min-h-[46px] sm:min-h-[48px] px-4.5 sm:px-5 py-2.5 border-2 border-[#CBD4E6]/[0.07] hover:border-[#CBD4E6]/25 focus-within:border-[#CBD4E6]/50 bg-transparent text-[#B4BAC4] shadow-none'
            : isDarkMode
              ? 'px-4 sm:px-4.5 py-2 border border-slate-500/50 hover:border-slate-400/80 focus-within:border-slate-300 bg-[#081530]/80 backdrop-blur-md text-white shadow-xl'
              : 'px-4 sm:px-4.5 py-2 border border-slate-300 hover:border-slate-400 focus-within:border-slate-500 bg-slate-100 backdrop-blur-md text-slate-900 shadow-sm'
        }`}>
          <input
            type="text"
            value={currentText}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            onFocus={() => setIsInputFocused(true)}
            onBlur={() => setIsInputFocused(false)}
            placeholder={placeholder}
            style={isPassportGold ? { fontFamily: '"Merriweather", Georgia, serif' } : undefined}
            className={`bg-transparent outline-none flex-1 min-w-0 py-0.5 leading-snug ${
              isPassportGold
                ? 'text-[13.5px] sm:text-[14.5px] font-medium text-[#B4BAC4] placeholder-[#9CA3AF] caret-[#B4BAC4]'
                : isDarkMode
                  ? 'text-xs sm:text-sm font-normal text-white placeholder-slate-400/90'
                  : 'text-xs sm:text-sm font-medium text-slate-900 placeholder-slate-500'
            }`}
          />

          <button
            type="submit"
            disabled={!currentText.trim()}
            className={`group/send transition-all duration-200 shrink-0 p-0.5 flex items-center justify-center active:scale-95 ${
              !currentText.trim() ? 'cursor-default' : 'cursor-pointer hover:scale-105'
            } ${isPassportGold ? 'text-[#9CA3AF] hover:text-[#E8B931]' : ''}`}
            title={selectedLang === 'EN' ? 'Send message' : 'Enviar mensaje'}
            aria-label={selectedLang === 'EN' ? 'Send message' : 'Enviar mensaje'}
          >
            <Send
              className={`shrink-0 transition-colors duration-200 ${
                isPassportGold
                  ? 'w-[17px] h-[17px] text-current'
                  : `w-[14.5px] h-[14.5px] sm:w-[15px] sm:h-[15px] ${isArrowActive ? 'text-white' : 'text-[#9CA3AF]'}`
              }`}
              strokeWidth={isPassportGold ? 2.4 : 2}
            />
          </button>
        </div>

        {/* Circular Microphone Button (omitted on Passport where gold voice mic sits above mode selector) */}
        {!isPassportGold && (
          <button
            type="button"
            onClick={handleDictationToggle}
            className={`rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-95 shrink-0 group w-9 h-9 sm:w-10 sm:h-10 ${
              isListening
                ? 'border-[1.5px] border-red-500/80 bg-red-950/80 text-red-400 animate-pulse shadow-xl'
                : isDarkMode
                  ? 'border border-slate-500/50 hover:border-slate-300 bg-[#081530]/80 text-gray-400 hover:text-white shadow-xl'
                  : 'border border-slate-300 hover:border-slate-400 bg-slate-100 text-slate-700 hover:text-slate-900 shadow-sm'
            }`}
            title={
              isListening
                ? (selectedLang === 'EN' ? 'Mic Listening (Click to stop)' : 'Micrófono Escuchando (Clic para detener)')
                : (selectedLang === 'EN' ? 'Microphone Dictation' : 'Dictado por Micrófono')
            }
          >
            {isListening ? (
              <MicOff className="w-4 h-4 text-red-400" strokeWidth={2} />
            ) : (
              <Mic
                strokeWidth={2}
                className={`transition-colors w-4 h-4 ${
                  isDarkMode
                    ? 'text-gray-400 group-hover:text-white'
                    : 'text-slate-600 group-hover:text-slate-900'
                }`}
              />
            )}
          </button>
        )}
      </form>
    </div>
  );
};

export default ChatInputBox;
