import { db, auth } from '../services/firebaseAuth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { withTimeout, isFirestoreQuotaExceeded, handleFirestoreWriteError } from '../services/userProfileService';
import { sanitizePedagogicalSummary } from '../constitution/phase4EducationalIntelligence';

export const LEARNER_MEMORY_LIMITS = {
  /** Maximum concise entries kept per summary category (goals, progress, areas to practice, preferences). */
  MAX_ITEMS_PER_FIELD: 4,
  /** Maximum characters per individual bullet item in the learner summary. */
  MAX_ITEM_CHARS: 80,
  /** Maximum characters for the single in-place focus note. */
  MAX_FOCUS_NOTE_CHARS: 180,
  /** Hard maximum characters for the serialized learner summary sent to the tutor prompt. */
  MAX_SUMMARY_PROMPT_CHARS: 900,
  /** Maximum recent turns allowed if recent conversation turns are passed to the tutor. */
  MAX_RECENT_TURNS_FOR_TUTOR: 6,
  /** Maximum characters per recent turn passed to the tutor. */
  MAX_RECENT_TURN_CHARS: 180,
  /** Hard maximum characters for the formatted recent-turns block passed to the tutor. */
  MAX_RECENT_TURNS_PROMPT_CHARS: 1_200,
  /** Hard maximum combined characters (summary + optional recent turns) injected into tutor context. */
  MAX_TOTAL_TUTOR_MEMORY_CONTEXT_CHARS: 2_100,
} as const;

export interface LearnerMemorySummary {
  learningGoals: string[];
  currentProgress: string[];
  areasToPractice: string[];
  preferences: string[];
  latestFocusNote: string;
  updatedAt: string;
}

export interface PreviousConversation {
  timestamp: number;
  summary: string;
}

export interface PersonalContext {
  userName?: string;
  nativeLanguage?: string;
  pronounPreference?: string;
  generalNotes?: string;
  age?: number;
}

export interface TutorRecentTurnInput {
  sender?: string;
  role?: string;
  text?: string;
}

const LEGACY_STORAGE_KEY = 'voyager_conversation_memory';
const SCOPED_STORAGE_PREFIX = 'voyager_conversation_memory_';

function storageKeyForUid(uid: string): string {
  return `${SCOPED_STORAGE_PREFIX}${uid}`;
}

function normalizeConciseItem(raw: string, maxChars: number = LEARNER_MEMORY_LIMITS.MAX_ITEM_CHARS): string {
  const cleaned = String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

function mergeBoundedItems(
  existing: readonly string[],
  incoming: readonly string[],
  maxItems: number = LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD,
  maxChars: number = LEARNER_MEMORY_LIMITS.MAX_ITEM_CHARS
): string[] {
  const merged: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw: string) => {
    const clean = normalizeConciseItem(raw, maxChars);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) {
      const idx = merged.findIndex((item) => item.toLowerCase() === key);
      if (idx >= 0) merged.splice(idx, 1);
    }
    seen.add(key);
    merged.push(clean);
  };

  for (const item of existing) pushUnique(item);
  for (const item of incoming) pushUnique(item);

  return merged.slice(-maxItems);
}

function createEmptySummary(): LearnerMemorySummary {
  return {
    learningGoals: [],
    currentProgress: [],
    areasToPractice: [],
    preferences: [],
    latestFocusNote: '',
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Formats recent turns for tutor context with strict hard caps on count, per-turn length, and total length.
 * Filters out system/splash notices and raw streaming metadata tags.
 */
export function formatBoundedRecentTurnsForTutor(
  turns: ReadonlyArray<TutorRecentTurnInput> | null | undefined,
  options?: {
    maxTurns?: number;
    maxTurnChars?: number;
    maxTotalChars?: number;
  }
): string {
  if (!Array.isArray(turns) || turns.length === 0) return '';
  const maxTurns = Math.max(
    1,
    Math.min(LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_FOR_TUTOR, options?.maxTurns ?? LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_FOR_TUTOR)
  );
  const maxTurnChars = Math.max(
    40,
    Math.min(LEARNER_MEMORY_LIMITS.MAX_RECENT_TURN_CHARS, options?.maxTurnChars ?? LEARNER_MEMORY_LIMITS.MAX_RECENT_TURN_CHARS)
  );
  const maxTotalChars = Math.max(
    120,
    Math.min(
      LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_PROMPT_CHARS,
      options?.maxTotalChars ?? LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_PROMPT_CHARS
    )
  );

  const conversational = turns
    .filter((t) => {
      const role = String(t?.sender || t?.role || '').toLowerCase();
      return role === 'user' || role === 'assistant' || role === 'voyager' || role === 'model';
    })
    .map((t) => {
      const role = String(t?.sender || t?.role || '').toLowerCase();
      const label = role === 'user' ? 'Learner' : 'Tutor';
      const clean = normalizeConciseItem(ConversationMemory.cleanStreamingTags(String(t?.text || '')), maxTurnChars);
      return clean ? `- ${label}: ${clean}` : '';
    })
    .filter(Boolean)
    .slice(-maxTurns);

  if (conversational.length === 0) return '';

  const header = '\n\n[RECENT CONVERSATION TURNS (BOUNDED)]\n';
  const kept: string[] = [];
  let used = header.length;

  // Prefer the newest turns when fitting inside maxTotalChars
  for (let i = conversational.length - 1; i >= 0; i--) {
    const line = conversational[i];
    const extra = line.length + (kept.length > 0 ? 1 : 0);
    if (used + extra <= maxTotalChars) {
      kept.unshift(line);
      used += extra;
    } else if (kept.length === 0) {
      const available = Math.max(24, maxTotalChars - header.length - 1);
      kept.unshift(`${line.slice(0, available).trimEnd()}…`);
      break;
    } else {
      break;
    }
  }

  const output = `${header}${kept.join('\n')}`;
  return output.length <= maxTotalChars ? output : output.slice(0, maxTotalChars);
}

export class ConversationMemory {
  private id: string;
  private learnerSummary: LearnerMemorySummary = createEmptySummary();
  private goals: string[] = [];
  private interests: string[] = [];
  private preferences: string[] = [];
  private previousConversations: PreviousConversation[] = [];
  private personalContext: PersonalContext = {};
  /** Phase 4.2: Student-owned structured educational memory that follows the student across teacher changes. */
  private readonly continuityOwner = 'STUDENT' as const;
  private demonstratedMastery: string[] = [];
  private recurringDifficulties: string[] = [];
  private effectiveMethodologies: string[] = [];
  private achievements: string[] = [];
  private pedagogicalHistory: Array<{ date: string; summary: string; teacherId?: string | null }> = [];
  private userUid: string | null = null;
  private isDirty: boolean = false;
  private debounceTimer: any = null;

  constructor() {
    this.id = `memory_${Date.now()}`;
    this.loadFromStorage();
    this.setupAuthListener();
  }

  public getScopedUid(): string | null {
    return this.userUid;
  }

  /**
   * Resets all in-memory conversational memory across account boundaries
   * (logout, expired session, or switching from Account A to Account B).
   */
  public resetForAccountBoundary(nextUid: string | null): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.userUid = nextUid;
    this.learnerSummary = createEmptySummary();
    this.goals = [];
    this.interests = [];
    this.preferences = [];
    this.previousConversations = [];
    this.personalContext = {};
    this.demonstratedMastery = [];
    this.recurringDifficulties = [];
    this.effectiveMethodologies = [];
    this.achievements = [];
    this.pedagogicalHistory = [];
    this.isDirty = false;

    if (typeof localStorage !== 'undefined') {
      try {
        if (!nextUid) {
          localStorage.removeItem(LEGACY_STORAGE_KEY);
        } else {
          // Clean up any legacy unscoped entry belonging to another account
          const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
          if (legacyRaw) {
            try {
              const parsed = JSON.parse(legacyRaw);
              if (!parsed || parsed.uid !== nextUid) {
                localStorage.removeItem(LEGACY_STORAGE_KEY);
              }
            } catch {
              localStorage.removeItem(LEGACY_STORAGE_KEY);
            }
          }
          this.loadFromStorage(nextUid);
        }
      } catch {
        try {
          localStorage.removeItem(LEGACY_STORAGE_KEY);
        } catch {}
      }
    }
  }

  private setupAuthListener() {
    if (typeof window === 'undefined') return;
    auth.onAuthStateChanged(async (user) => {
      const nextUid = user?.uid || null;
      if (nextUid !== this.userUid) {
        this.resetForAccountBoundary(nextUid);
      }
      if (user) {
        await this.syncFromFirestore(user.uid);
      }
    });
  }

  private hydrateFromSerializedRecord(raw: Record<string, any>): void {
    const remotePersonalCtx = { ...(raw.personalContext || {}) };
    delete remotePersonalCtx.userName;
    this.personalContext = remotePersonalCtx;

    const rawGoals = Array.isArray(raw.goals) ? raw.goals : [];
    const rawInterests = Array.isArray(raw.interests) ? raw.interests : [];
    const rawPreferences = Array.isArray(raw.preferences) ? raw.preferences : [];
    const rawMastery = Array.isArray(raw.demonstratedMastery) ? raw.demonstratedMastery : [];
    const rawDifficulties = Array.isArray(raw.recurringDifficulties) ? raw.recurringDifficulties : [];
    const rawMethodologies = Array.isArray(raw.effectiveMethodologies) ? raw.effectiveMethodologies : [];
    const rawAchievements = Array.isArray(raw.achievements) ? raw.achievements : [];
    const rawPrevConvs = Array.isArray(raw.previousConversations) ? raw.previousConversations : [];
    const rawPedHistory = Array.isArray(raw.pedagogicalHistory) ? raw.pedagogicalHistory : [];

    const incomingSummary = raw.learnerSummary && typeof raw.learnerSummary === 'object' ? raw.learnerSummary : null;

    const consolidatedGoals = mergeBoundedItems(
      [],
      Array.isArray(incomingSummary?.learningGoals) && incomingSummary.learningGoals.length > 0
        ? incomingSummary.learningGoals
        : rawGoals
    );
    const consolidatedProgress = mergeBoundedItems(
      [],
      Array.isArray(incomingSummary?.currentProgress) && incomingSummary.currentProgress.length > 0
        ? incomingSummary.currentProgress
        : [...rawMastery, ...rawAchievements]
    );
    const consolidatedPractice = mergeBoundedItems(
      [],
      Array.isArray(incomingSummary?.areasToPractice) && incomingSummary.areasToPractice.length > 0
        ? incomingSummary.areasToPractice
        : rawDifficulties
    );
    const consolidatedPreferences = mergeBoundedItems(
      [],
      Array.isArray(incomingSummary?.preferences) && incomingSummary.preferences.length > 0
        ? incomingSummary.preferences
        : [...rawPreferences, ...rawMethodologies, ...rawInterests]
    );

    const lastLegacySummary =
      typeof incomingSummary?.latestFocusNote === 'string' && incomingSummary.latestFocusNote.trim()
        ? incomingSummary.latestFocusNote
        : rawPrevConvs.length > 0 && typeof rawPrevConvs[rawPrevConvs.length - 1]?.summary === 'string'
          ? rawPrevConvs[rawPrevConvs.length - 1].summary
          : rawPedHistory.length > 0 && typeof rawPedHistory[rawPedHistory.length - 1]?.summary === 'string'
            ? rawPedHistory[rawPedHistory.length - 1].summary
            : '';

    const noteCheck = lastLegacySummary ? sanitizePedagogicalSummary(lastLegacySummary) : { accepted: false, summary: '' };
    const safeFocusNote = noteCheck.accepted
      ? normalizeConciseItem(noteCheck.summary, LEARNER_MEMORY_LIMITS.MAX_FOCUS_NOTE_CHARS)
      : '';

    this.learnerSummary = {
      learningGoals: consolidatedGoals,
      currentProgress: consolidatedProgress,
      areasToPractice: consolidatedPractice,
      preferences: consolidatedPreferences,
      latestFocusNote: safeFocusNote,
      updatedAt:
        typeof incomingSummary?.updatedAt === 'string'
          ? incomingSummary.updatedAt
          : typeof raw.updatedAt === 'string'
            ? raw.updatedAt
            : new Date().toISOString(),
    };

    // Keep compact bounded mirror fields synchronized for backwards compatibility
    this.goals = [...consolidatedGoals];
    this.interests = mergeBoundedItems([], rawInterests);
    this.preferences = mergeBoundedItems([], rawPreferences);
    this.demonstratedMastery = mergeBoundedItems([], rawMastery);
    this.recurringDifficulties = [...consolidatedPractice];
    this.effectiveMethodologies = mergeBoundedItems([], rawMethodologies);
    this.achievements = mergeBoundedItems([], rawAchievements);
    this.previousConversations = safeFocusNote
      ? [{ timestamp: rawPrevConvs[rawPrevConvs.length - 1]?.timestamp || Date.now(), summary: safeFocusNote }]
      : [];
    this.pedagogicalHistory = safeFocusNote
      ? [
          {
            date: rawPedHistory[rawPedHistory.length - 1]?.date || this.learnerSummary.updatedAt,
            summary: safeFocusNote,
            teacherId: rawPedHistory[rawPedHistory.length - 1]?.teacherId ?? null,
          },
        ]
      : [];
  }

  private async syncFromFirestore(uid: string) {
    if (isFirestoreQuotaExceeded()) return;
    try {
      const docRef = doc(db, 'users', uid, 'conversationMemory', 'data');
      const docSnap = await withTimeout(getDoc(docRef), 3000);
      // Abort if the authenticated account changed while the network call was in flight
      if (this.userUid !== uid) return;
      if (docSnap.exists()) {
        const remote = docSnap.data();
        if (remote) {
          this.hydrateFromSerializedRecord(remote);
          this.saveToStorage(false);
          this.isDirty = false;
        }
      } else if (this.isDirty && this.userUid === uid) {
        await this.saveToFirestore();
      }
    } catch (e) {
      console.warn('ConversationMemory Firestore sync note:', e);
    }
  }

  private scheduleDebouncedFlush() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.flushToFirestore();
    }, 60000); // Consolidated batch save every 60 seconds or on explicit session end
  }

  public async flushToFirestore(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (!this.isDirty) return;
    await this.saveToFirestore();
  }

  private async saveToFirestore() {
    if (isFirestoreQuotaExceeded()) return;
    const uid = this.userUid || auth.currentUser?.uid;
    if (!uid) return;
    try {
      const docRef = doc(db, 'users', uid, 'conversationMemory', 'data');
      const payload = {
        id: this.id,
        continuityOwner: this.continuityOwner,
        learnerSummary: this.getLearnerSummary(),
        // Compact, single-summary-aligned fields for backwards compatibility with existing readers
        goals: this.learnerSummary.learningGoals,
        interests: this.interests.slice(-LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD),
        preferences: this.learnerSummary.preferences,
        previousConversations: this.previousConversations.slice(-1),
        personalContext: this.personalContext,
        demonstratedMastery: this.demonstratedMastery.slice(-LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD),
        recurringDifficulties: this.learnerSummary.areasToPractice,
        effectiveMethodologies: this.effectiveMethodologies.slice(-LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD),
        achievements: this.achievements.slice(-LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD),
        pedagogicalHistory: this.pedagogicalHistory.slice(-1),
        updatedAt: this.learnerSummary.updatedAt,
      };
      await withTimeout(setDoc(docRef, payload, { merge: true }), 3000);
      this.isDirty = false;
    } catch (e) {
      handleFirestoreWriteError(e, 'conversation memory');
    }
  }

  getId(): string {
    return this.id;
  }

  getLearnerSummary(): LearnerMemorySummary {
    return {
      learningGoals: [...this.learnerSummary.learningGoals],
      currentProgress: [...this.learnerSummary.currentProgress],
      areasToPractice: [...this.learnerSummary.areasToPractice],
      preferences: [...this.learnerSummary.preferences],
      latestFocusNote: this.learnerSummary.latestFocusNote,
      updatedAt: this.learnerSummary.updatedAt,
    };
  }

  /**
   * Updates the single consolidated learner summary IN PLACE (never appending growing lists of session summaries).
   */
  updateLearnerSummary(
    patch: Partial<Omit<LearnerMemorySummary, 'updatedAt'>>,
    options?: { replace?: boolean; expectedUid?: string | null; teacherId?: string | null }
  ): LearnerMemorySummary {
    if (options?.expectedUid !== undefined) {
      if (!options.expectedUid || (this.userUid && this.userUid !== options.expectedUid)) {
        return this.getLearnerSummary();
      }
    }

    const replace = Boolean(options?.replace);
    let changed = false;

    if (Array.isArray(patch.learningGoals)) {
      const next = mergeBoundedItems(replace ? [] : this.learnerSummary.learningGoals, patch.learningGoals);
      this.learnerSummary.learningGoals = next;
      this.goals = [...next];
      changed = true;
    }
    if (Array.isArray(patch.currentProgress)) {
      const next = mergeBoundedItems(replace ? [] : this.learnerSummary.currentProgress, patch.currentProgress);
      this.learnerSummary.currentProgress = next;
      this.demonstratedMastery = [...next];
      changed = true;
    }
    if (Array.isArray(patch.areasToPractice)) {
      const next = mergeBoundedItems(replace ? [] : this.learnerSummary.areasToPractice, patch.areasToPractice);
      this.learnerSummary.areasToPractice = next;
      this.recurringDifficulties = [...next];
      changed = true;
    }
    if (Array.isArray(patch.preferences)) {
      const next = mergeBoundedItems(replace ? [] : this.learnerSummary.preferences, patch.preferences);
      this.learnerSummary.preferences = next;
      this.preferences = [...next];
      changed = true;
    }
    if (typeof patch.latestFocusNote === 'string') {
      const trimmed = patch.latestFocusNote.trim();
      if (!trimmed) {
        this.learnerSummary.latestFocusNote = '';
        this.previousConversations = [];
        this.pedagogicalHistory = [];
        changed = true;
      } else {
        const check = sanitizePedagogicalSummary(trimmed);
        if (check.accepted) {
          const concise = normalizeConciseItem(check.summary, LEARNER_MEMORY_LIMITS.MAX_FOCUS_NOTE_CHARS);
          this.learnerSummary.latestFocusNote = concise;
          const nowIso = new Date().toISOString();
          this.previousConversations = [{ timestamp: Date.now(), summary: concise }];
          this.pedagogicalHistory = [{ date: nowIso, summary: concise, teacherId: options?.teacherId ?? null }];
          changed = true;
        }
      }
    }

    if (changed) {
      this.learnerSummary.updatedAt = new Date().toISOString();
      this.saveToStorage();
    }
    return this.getLearnerSummary();
  }

  getGoals(): string[] {
    return [...this.learnerSummary.learningGoals];
  }

  getInterests(): string[] {
    return [...this.interests];
  }

  getPreferences(): string[] {
    return [...this.learnerSummary.preferences];
  }

  getPreviousConversations(): PreviousConversation[] {
    return [...this.previousConversations];
  }

  getPersonalContext(): PersonalContext {
    return { ...this.personalContext };
  }

  addGoal(goal: string): void {
    const clean = normalizeConciseItem(goal);
    if (!clean) return;
    this.learnerSummary.learningGoals = mergeBoundedItems(this.learnerSummary.learningGoals, [clean]);
    this.goals = [...this.learnerSummary.learningGoals];
    this.learnerSummary.updatedAt = new Date().toISOString();
    this.saveToStorage();
  }

  addInterest(interest: string): void {
    const clean = normalizeConciseItem(interest);
    if (!clean) return;
    this.interests = mergeBoundedItems(this.interests, [clean]);
    this.learnerSummary.preferences = mergeBoundedItems(this.learnerSummary.preferences, [clean]);
    this.learnerSummary.updatedAt = new Date().toISOString();
    this.saveToStorage();
  }

  addPreference(preference: string): void {
    const clean = normalizeConciseItem(preference);
    if (!clean) return;
    this.preferences = mergeBoundedItems(this.preferences, [clean]);
    this.learnerSummary.preferences = mergeBoundedItems(this.learnerSummary.preferences, [clean]);
    this.learnerSummary.updatedAt = new Date().toISOString();
    this.saveToStorage();
  }

  getContinuityOwner(): 'STUDENT' {
    return this.continuityOwner;
  }

  getDemonstratedMastery(): string[] {
    return [...this.demonstratedMastery];
  }

  getRecurringDifficulties(): string[] {
    return [...this.learnerSummary.areasToPractice];
  }

  getEffectiveMethodologies(): string[] {
    return [...this.effectiveMethodologies];
  }

  getAchievements(): string[] {
    return [...this.achievements];
  }

  getPedagogicalHistory(): Array<{ date: string; summary: string; teacherId?: string | null }> {
    return [...this.pedagogicalHistory];
  }

  recordDemonstratedMastery(item: string): void {
    const clean = normalizeConciseItem(item);
    if (!clean) return;
    this.demonstratedMastery = mergeBoundedItems(this.demonstratedMastery, [clean]);
    this.learnerSummary.currentProgress = mergeBoundedItems(this.learnerSummary.currentProgress, [clean]);
    this.learnerSummary.updatedAt = new Date().toISOString();
    this.saveToStorage();
  }

  recordRecurringDifficulty(item: string): void {
    const clean = normalizeConciseItem(item);
    if (!clean) return;
    this.recurringDifficulties = mergeBoundedItems(this.recurringDifficulties, [clean]);
    this.learnerSummary.areasToPractice = [...this.recurringDifficulties];
    this.learnerSummary.updatedAt = new Date().toISOString();
    this.saveToStorage();
  }

  recordEffectiveMethodology(strategy: string): void {
    const clean = normalizeConciseItem(strategy);
    if (!clean) return;
    this.effectiveMethodologies = mergeBoundedItems(this.effectiveMethodologies, [clean]);
    this.learnerSummary.preferences = mergeBoundedItems(this.learnerSummary.preferences, [clean]);
    this.learnerSummary.updatedAt = new Date().toISOString();
    this.saveToStorage();
  }

  recordAchievement(achievement: string): void {
    const clean = normalizeConciseItem(achievement);
    if (!clean) return;
    this.achievements = mergeBoundedItems(this.achievements, [clean]);
    this.learnerSummary.currentProgress = mergeBoundedItems(this.learnerSummary.currentProgress, [clean]);
    this.learnerSummary.updatedAt = new Date().toISOString();
    this.saveToStorage();
  }

  /**
   * Phase 4.2 + Memory Consolidation:
   * Updates the single short learner summary focus note IN PLACE (rejecting indiscriminate raw transcripts)
   * instead of accumulating an ever-growing list of session summaries.
   */
  addConversationSummary(summary: string, teacherId?: string | null): boolean {
    const check = sanitizePedagogicalSummary(summary);
    if (!check.accepted) {
      return false;
    }
    const concise = normalizeConciseItem(check.summary, LEARNER_MEMORY_LIMITS.MAX_FOCUS_NOTE_CHARS);
    const nowIso = new Date().toISOString();
    this.learnerSummary.latestFocusNote = concise;
    this.learnerSummary.updatedAt = nowIso;
    this.previousConversations = [{ timestamp: Date.now(), summary: concise }];
    this.pedagogicalHistory = [{ date: nowIso, summary: concise, teacherId: teacherId ?? null }];
    this.saveToStorage();
    return true;
  }

  /** Phase 4.2: Student privacy & deletion rights over individual memory categories. */
  deleteMemoryCategory(
    category:
      | 'goals'
      | 'interests'
      | 'preferences'
      | 'previousConversations'
      | 'demonstratedMastery'
      | 'recurringDifficulties'
      | 'effectiveMethodologies'
      | 'achievements'
      | 'pedagogicalHistory'
  ): void {
    if (category === 'goals') {
      this.goals = [];
      this.learnerSummary.learningGoals = [];
    } else if (category === 'interests') {
      this.interests = [];
    } else if (category === 'preferences') {
      this.preferences = [];
      this.learnerSummary.preferences = [];
    } else if (category === 'previousConversations') {
      this.previousConversations = [];
      this.learnerSummary.latestFocusNote = '';
    } else if (category === 'demonstratedMastery') {
      this.demonstratedMastery = [];
      this.learnerSummary.currentProgress = [];
    } else if (category === 'recurringDifficulties') {
      this.recurringDifficulties = [];
      this.learnerSummary.areasToPractice = [];
    } else if (category === 'effectiveMethodologies') {
      this.effectiveMethodologies = [];
    } else if (category === 'achievements') {
      this.achievements = [];
    } else if (category === 'pedagogicalHistory') {
      this.pedagogicalHistory = [];
      this.learnerSummary.latestFocusNote = '';
    }
    this.learnerSummary.updatedAt = new Date().toISOString();
    this.saveToStorage();
  }

  /** Phase 4.2: Student privacy right to clear stored educational memory cleanly. */
  clearEducationalMemory(): void {
    this.learnerSummary = createEmptySummary();
    this.goals = [];
    this.interests = [];
    this.preferences = [];
    this.previousConversations = [];
    this.personalContext = {};
    this.demonstratedMastery = [];
    this.recurringDifficulties = [];
    this.effectiveMethodologies = [];
    this.achievements = [];
    this.pedagogicalHistory = [];
    this.saveToStorage();
  }

  updatePersonalContext(context: Partial<PersonalContext>): void {
    // Verified user identity (name) must come exclusively from Firebase Auth + Firestore profile,
    // never from mutable conversational memory.
    const { userName: _ignoredName, ...safeContext } = context || {};
    this.personalContext = {
      ...this.personalContext,
      ...safeContext,
    };
    this.saveToStorage();
  }

  /**
   * Scans learner text for useful learning goals, areas to practice, and preferences/interests
   * and updates the single consolidated summary IN PLACE.
   * NOTE: Intentionally does NOT extract or mutate personal names from ASR/chat text.
   */
  extractLearnerContext(userText: string, expectedUid?: string | null): void {
    if (!userText) return;
    if (expectedUid !== undefined) {
      if (!expectedUid) return;
      if (this.userUid && this.userUid !== expectedUid) return;
      if (!this.userUid) this.userUid = expectedUid;
    }

    const lowerText = userText.toLowerCase().trim();

    // 1. Age extraction heuristics
    if (
      lowerText.includes('years old') ||
      lowerText.includes('años') ||
      lowerText.match(/\b(i'm|i am|tengo)\s+(\d+)\b/i)
    ) {
      const ageMatch = userText.match(/\b(\d+)\b/);
      if (ageMatch && ageMatch[1]) {
        const ageNum = parseInt(ageMatch[1], 10);
        if (ageNum > 0 && ageNum < 120) {
          this.updatePersonalContext({ age: ageNum });
        }
      }
    }

    // 2. Goal extraction heuristics (bounded in place)
    if (
      lowerText.includes('i want to learn') ||
      lowerText.includes('my goal is') ||
      lowerText.includes('quiero aprender') ||
      lowerText.includes('mi meta es') ||
      lowerText.includes("i'm practicing to") ||
      lowerText.includes('estoy practicando para')
    ) {
      const goalMatch = userText.match(
        /(?:i want to learn|my goal is|quiero aprender|mi meta es|i'm practicing to|estoy practicando para)\s+([^.,?!]+)/i
      );
      if (goalMatch && goalMatch[1]) {
        this.addGoal(goalMatch[1].trim());
      }
    }

    // 3. Practice difficulty heuristics (bounded in place)
    if (
      lowerText.includes('i struggle with') ||
      lowerText.includes('hard for me to') ||
      lowerText.includes('me cuesta') ||
      lowerText.includes('se me dificulta')
    ) {
      const diffMatch = userText.match(
        /(?:i struggle with|hard for me to|me cuesta|se me dificulta)\s+([^.,?!]+)/i
      );
      if (diffMatch && diffMatch[1]) {
        this.recordRecurringDifficulty(diffMatch[1].trim());
      }
    }

    // 4. Learning preference / interest heuristics (bounded in place)
    if (
      lowerText.includes('i prefer') ||
      lowerText.includes('prefiero') ||
      lowerText.includes('i am interested in') ||
      lowerText.includes('i like') ||
      lowerText.includes('me gusta') ||
      lowerText.includes('me interesa')
    ) {
      const prefMatch = userText.match(
        /(?:i prefer|prefiero|i am interested in|i like|me gusta|me interesa)\s+([^.,?!]+)/i
      );
      if (prefMatch && prefMatch[1]) {
        this.addPreference(prefMatch[1].trim());
      }
    }
  }

  /**
   * Serializes the single consolidated learner summary (plus optional bounded recent turns)
   * into a strictly size-capped prompt block scoped to the signed-in learner.
   */
  getMemoryPayloadForPrompt(
    expectedUid?: string | null,
    recentTurns?: ReadonlyArray<TutorRecentTurnInput>
  ): string {
    // Fail-closed learner scoping when expectedUid is provided
    if (expectedUid !== undefined) {
      if (!expectedUid || this.userUid !== expectedUid) {
        return '';
      }
    }

    const summary = this.learnerSummary;
    const ctx = this.personalContext;
    const lines: string[] = [];

    if (ctx.age) {
      lines.push(`- Age: ${ctx.age}`);
    }
    if (summary.learningGoals.length > 0) {
      lines.push(`- Goals: ${summary.learningGoals.join('; ')}`);
    }
    if (summary.currentProgress.length > 0) {
      lines.push(`- Progress: ${summary.currentProgress.join('; ')}`);
    }
    if (summary.areasToPractice.length > 0) {
      lines.push(`- Practice Areas: ${summary.areasToPractice.join('; ')}`);
    }
    if (summary.preferences.length > 0) {
      lines.push(`- Preferences: ${summary.preferences.join('; ')}`);
    }
    if (summary.latestFocusNote) {
      lines.push(`- Latest Note: ${summary.latestFocusNote}`);
    }

    if (lines.length === 0) {
      return '';
    }

    const header = '\n\n[LEARNER MEMORY SUMMARY — PASSIVE BACKGROUND MEMORY ONLY — DO NOT AUTO-RESUME]\n';
    const footer =
      '\nRULE: Use this compact summary for continuity only; NEVER auto-resume a past lesson unless the learner explicitly asks.';
    const maxBodyChars = Math.max(
      100,
      LEARNER_MEMORY_LIMITS.MAX_SUMMARY_PROMPT_CHARS - header.length - footer.length
    );

    const bodyLines: string[] = [];
    let bodyLen = 0;
    for (const line of lines) {
      const sep = bodyLines.length > 0 ? 1 : 0;
      if (bodyLen + sep + line.length <= maxBodyChars) {
        bodyLines.push(line);
        bodyLen += sep + line.length;
      } else {
        const remaining = maxBodyChars - bodyLen - sep;
        if (remaining > 18) {
          bodyLines.push(`${line.slice(0, remaining - 1).trimEnd()}…`);
        }
        break;
      }
    }

    let summaryBlock = `${header}${bodyLines.join('\n')}${footer}`;
    if (summaryBlock.length > LEARNER_MEMORY_LIMITS.MAX_SUMMARY_PROMPT_CHARS) {
      summaryBlock = summaryBlock.slice(0, LEARNER_MEMORY_LIMITS.MAX_SUMMARY_PROMPT_CHARS);
    }

    const turnsBlock = recentTurns ? formatBoundedRecentTurnsForTutor(recentTurns) : '';
    const combined = `${summaryBlock}${turnsBlock}`;

    if (combined.length > LEARNER_MEMORY_LIMITS.MAX_TOTAL_TUTOR_MEMORY_CONTEXT_CHARS) {
      return combined.slice(0, LEARNER_MEMORY_LIMITS.MAX_TOTAL_TUTOR_MEMORY_CONTEXT_CHARS);
    }
    return combined;
  }

  /**
   * Cleans transcript text by stripping backticks and metadata tags
   */
  static cleanStreamingTags(text: string): string {
    if (!text) return '';
    return text
      .replace(/\[\s*(GRAMMAR_CORRECTION|NEW_WORD|ACCENT_PATTERN|LEARNING_STATE)[^\]]*\]/gi, '')
      .replace(/```json[\s\S]*?```/gi, '')
      .trim();
  }

  private saveToStorage(markDirty: boolean = true): void {
    try {
      const data = {
        uid: this.userUid,
        id: this.id,
        continuityOwner: this.continuityOwner,
        learnerSummary: this.getLearnerSummary(),
        goals: this.learnerSummary.learningGoals,
        interests: this.interests.slice(-LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD),
        preferences: this.learnerSummary.preferences,
        previousConversations: this.previousConversations.slice(-1),
        personalContext: this.personalContext,
        demonstratedMastery: this.demonstratedMastery.slice(-LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD),
        recurringDifficulties: this.learnerSummary.areasToPractice,
        effectiveMethodologies: this.effectiveMethodologies.slice(-LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD),
        achievements: this.achievements.slice(-LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD),
        pedagogicalHistory: this.pedagogicalHistory.slice(-1),
        updatedAt: this.learnerSummary.updatedAt,
      };
      if (typeof localStorage !== 'undefined' && this.userUid) {
        localStorage.setItem(storageKeyForUid(this.userUid), JSON.stringify(data));
      }
    } catch {
      // Silently ignore if browser storage quota is completely full
    }
    if (markDirty) {
      this.isDirty = true;
      this.scheduleDebouncedFlush();
    }
  }

  private loadFromStorage(expectedUid?: string | null): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const targetUid =
        expectedUid !== undefined ? expectedUid : this.userUid || auth.currentUser?.uid || null;
      if (!targetUid) return;

      // 1. Prefer strictly UID-scoped key
      const scopedRaw = localStorage.getItem(storageKeyForUid(targetUid));
      if (scopedRaw) {
        const parsed = JSON.parse(scopedRaw);
        if (parsed && parsed.uid === targetUid) {
          this.id = parsed.id || this.id;
          this.hydrateFromSerializedRecord(parsed);
          return;
        }
      }

      // 2. One-time safe migration from legacy key ONLY when uid matches targetUid
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (parsed && parsed.uid === targetUid) {
          this.id = parsed.id || this.id;
          this.hydrateFromSerializedRecord(parsed);
          this.saveToStorage(false);
          localStorage.removeItem(LEGACY_STORAGE_KEY);
        }
      }
    } catch (e) {
      console.error('Failed to load conversation memory from storage:', e);
    }
  }
}

export const conversationMemory = new ConversationMemory();
