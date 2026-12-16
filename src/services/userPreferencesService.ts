/**
 * Persisted Learner Preferences Service (Article 1 §1.7 & §1.8)
 * Wires SettingsPanel preferences (voiceSpeed, feedbackLevel, autoPlayAudio,
 * dailyGoalMinutes, activeMode) to persistent storage and broadcasts live updates
 * so active voice sessions and UI stay synchronized without reload.
 */

import {
  type ConversationMode,
  type FeedbackLevel,
  type VoiceSpeed,
  isValidConversationMode,
} from '../constitution/types.js';

export interface VoyagerUserPreferences {
  voiceSpeed: VoiceSpeed;
  feedbackLevel: FeedbackLevel;
  autoPlayAudio: boolean;
  dailyGoalMinutes: number;
  activeMode: ConversationMode;
}

const STORAGE_KEY = 'voyager_user_preferences_v1';
const CHANGE_EVENT = 'voyager:preferences-changed';

export const DEFAULT_USER_PREFERENCES: VoyagerUserPreferences = {
  voiceSpeed: 'normal',
  feedbackLevel: 'balanced',
  autoPlayAudio: true,
  dailyGoalMinutes: 15,
  activeMode: 'ADAPTIVE',
};

function sanitizePreferences(raw: unknown): VoyagerUserPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_USER_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  const voiceSpeed: VoiceSpeed =
    obj.voiceSpeed === 'slow' || obj.voiceSpeed === 'normal' || obj.voiceSpeed === 'fast'
      ? obj.voiceSpeed
      : DEFAULT_USER_PREFERENCES.voiceSpeed;

  const feedbackLevel: FeedbackLevel =
    obj.feedbackLevel === 'gentle' ||
    obj.feedbackLevel === 'balanced' ||
    obj.feedbackLevel === 'detailed'
      ? obj.feedbackLevel
      : DEFAULT_USER_PREFERENCES.feedbackLevel;

  const autoPlayAudio =
    typeof obj.autoPlayAudio === 'boolean'
      ? obj.autoPlayAudio
      : DEFAULT_USER_PREFERENCES.autoPlayAudio;

  const rawGoal = Number(obj.dailyGoalMinutes);
  const dailyGoalMinutes =
    Number.isFinite(rawGoal) && rawGoal >= 5 && rawGoal <= 180
      ? Math.round(rawGoal)
      : DEFAULT_USER_PREFERENCES.dailyGoalMinutes;

  const activeMode: ConversationMode = isValidConversationMode(obj.activeMode)
    ? obj.activeMode
    : DEFAULT_USER_PREFERENCES.activeMode;

  return {
    voiceSpeed,
    feedbackLevel,
    autoPlayAudio,
    dailyGoalMinutes,
    activeMode,
  };
}

export function loadUserPreferences(): VoyagerUserPreferences {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_USER_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_PREFERENCES };
    return sanitizePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function saveUserPreferences(
  patch: Partial<VoyagerUserPreferences>
): VoyagerUserPreferences {
  const current = loadUserPreferences();
  const next = sanitizePreferences({ ...current, ...patch });
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent<VoyagerUserPreferences>(CHANGE_EVENT, { detail: next }));
    } catch {
      // Ignore storage quota errors in restricted iframe environments
    }
  }
  return next;
}

export function subscribeUserPreferences(
  listener: (prefs: VoyagerUserPreferences) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<VoyagerUserPreferences>;
    listener(custom.detail ? sanitizePreferences(custom.detail) : loadUserPreferences());
  };
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}
