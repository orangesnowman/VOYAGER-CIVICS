import { db, auth } from '../services/firebaseAuth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { withTimeout, isFirestoreQuotaExceeded, handleFirestoreWriteError } from '../services/userProfileService';
import {
  MAX_PEDAGOGICAL_HISTORY_ENTRIES,
  sanitizePedagogicalSummary,
} from '../constitution/phase4EducationalIntelligence';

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

export class ConversationMemory {
  private id: string;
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
          localStorage.removeItem('voyager_conversation_memory');
        } else {
          const stored = localStorage.getItem('voyager_conversation_memory');
          if (stored) {
            const parsed = JSON.parse(stored);
            if (!parsed || parsed.uid !== nextUid) {
              localStorage.removeItem('voyager_conversation_memory');
            } else {
              this.loadFromStorage(nextUid);
            }
          }
        }
      } catch {
        try { localStorage.removeItem('voyager_conversation_memory'); } catch {}
      }
    }
  }

  private setupAuthListener() {
    if (typeof window === 'undefined') return;
    auth.onAuthStateChanged(async user => {
      const nextUid = user?.uid || null;
      if (nextUid !== this.userUid) {
        this.resetForAccountBoundary(nextUid);
      }
      if (user) {
        await this.syncFromFirestore(user.uid);
      }
    });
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
          this.goals = remote.goals || [];
          this.interests = remote.interests || [];
          this.preferences = remote.preferences || [];
          this.previousConversations = remote.previousConversations || [];
          // Never allow legacy/unverified ASR-extracted userName inside conversation memory
          // to override or compete with the verified Auth + Firestore user profile.
          const remotePersonalCtx = { ...(remote.personalContext || {}) };
          delete remotePersonalCtx.userName;
          this.personalContext = remotePersonalCtx;
          this.demonstratedMastery = Array.isArray(remote.demonstratedMastery) ? remote.demonstratedMastery : [];
          this.recurringDifficulties = Array.isArray(remote.recurringDifficulties) ? remote.recurringDifficulties : [];
          this.effectiveMethodologies = Array.isArray(remote.effectiveMethodologies) ? remote.effectiveMethodologies : [];
          this.achievements = Array.isArray(remote.achievements) ? remote.achievements : [];
          this.pedagogicalHistory = Array.isArray(remote.pedagogicalHistory) ? remote.pedagogicalHistory : [];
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
        goals: this.goals.slice(-20),
        interests: this.interests.slice(-20),
        preferences: this.preferences.slice(-20),
        previousConversations: this.previousConversations.slice(-20),
        personalContext: this.personalContext,
        demonstratedMastery: this.demonstratedMastery.slice(-30),
        recurringDifficulties: this.recurringDifficulties.slice(-30),
        effectiveMethodologies: this.effectiveMethodologies.slice(-20),
        achievements: this.achievements.slice(-30),
        pedagogicalHistory: this.pedagogicalHistory.slice(-MAX_PEDAGOGICAL_HISTORY_ENTRIES),
        updatedAt: new Date().toISOString()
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

  getGoals(): string[] {
    return [...this.goals];
  }

  getInterests(): string[] {
    return [...this.interests];
  }

  getPreferences(): string[] {
    return [...this.preferences];
  }

  getPreviousConversations(): PreviousConversation[] {
    return [...this.previousConversations];
  }

  getPersonalContext(): PersonalContext {
    return { ...this.personalContext };
  }

  addGoal(goal: string): void {
    const trimmed = goal.trim();
    if (trimmed && !this.goals.includes(trimmed)) {
      this.goals.push(trimmed);
      this.saveToStorage();
    }
  }

  addInterest(interest: string): void {
    const trimmed = interest.trim();
    if (trimmed && !this.interests.includes(trimmed)) {
      this.interests.push(trimmed);
      this.saveToStorage();
    }
  }

  addPreference(preference: string): void {
    const trimmed = preference.trim();
    if (trimmed && !this.preferences.includes(trimmed)) {
      this.preferences.push(trimmed);
      this.saveToStorage();
    }
  }

  getContinuityOwner(): 'STUDENT' {
    return this.continuityOwner;
  }

  getDemonstratedMastery(): string[] {
    return [...this.demonstratedMastery];
  }

  getRecurringDifficulties(): string[] {
    return [...this.recurringDifficulties];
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
    const clean = item.trim();
    if (clean && !this.demonstratedMastery.includes(clean)) {
      this.demonstratedMastery = [...this.demonstratedMastery, clean].slice(-30);
      this.saveToStorage();
    }
  }

  recordRecurringDifficulty(item: string): void {
    const clean = item.trim();
    if (clean && !this.recurringDifficulties.includes(clean)) {
      this.recurringDifficulties = [...this.recurringDifficulties, clean].slice(-30);
      this.saveToStorage();
    }
  }

  recordEffectiveMethodology(strategy: string): void {
    const clean = strategy.trim();
    if (clean && !this.effectiveMethodologies.includes(clean)) {
      this.effectiveMethodologies = [...this.effectiveMethodologies, clean].slice(-20);
      this.saveToStorage();
    }
  }

  recordAchievement(achievement: string): void {
    const clean = achievement.trim();
    if (clean && !this.achievements.includes(clean)) {
      this.achievements = [...this.achievements, clean].slice(-30);
      this.saveToStorage();
    }
  }

  /**
   * Phase 4.2: Stores a bounded pedagogical summary and rejects indiscriminate raw transcripts.
   */
  addConversationSummary(summary: string, teacherId?: string | null): boolean {
    const check = sanitizePedagogicalSummary(summary);
    if (!check.accepted) {
      return false;
    }
    this.previousConversations.push({
      timestamp: Date.now(),
      summary: check.summary,
    });
    this.pedagogicalHistory = [
      ...this.pedagogicalHistory,
      {
        date: new Date().toISOString(),
        summary: check.summary,
        teacherId: teacherId ?? null,
      },
    ].slice(-MAX_PEDAGOGICAL_HISTORY_ENTRIES);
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
    if (category === 'goals') this.goals = [];
    else if (category === 'interests') this.interests = [];
    else if (category === 'preferences') this.preferences = [];
    else if (category === 'previousConversations') this.previousConversations = [];
    else if (category === 'demonstratedMastery') this.demonstratedMastery = [];
    else if (category === 'recurringDifficulties') this.recurringDifficulties = [];
    else if (category === 'effectiveMethodologies') this.effectiveMethodologies = [];
    else if (category === 'achievements') this.achievements = [];
    else if (category === 'pedagogicalHistory') this.pedagogicalHistory = [];
    this.saveToStorage();
  }

  /** Phase 4.2: Student privacy right to clear stored educational memory cleanly. */
  clearEducationalMemory(): void {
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
      ...safeContext
    };
    this.saveToStorage();
  }

  /**
   * Scans user text for specific keywords or trigger phrases indicating goals, interests, or preferences.
   * NOTE: Intentionally does NOT extract or mutate personal names from ASR/chat text to prevent
   * roleplay sentences or speech-recognition errors from hijacking verified user identity.
   */
  extractLearnerContext(userText: string): void {
    if (!userText) return;

    const lowerText = userText.toLowerCase().trim();

    // 1.5 Age extraction heuristics
    if (
      lowerText.includes("years old") ||
      lowerText.includes("años") ||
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

    // 2. Goal extraction heuristics
    if (
      lowerText.includes("i want to learn") || 
      lowerText.includes("my goal is") || 
      lowerText.includes("quiero aprender") || 
      lowerText.includes("mi meta es") ||
      lowerText.includes("i'm practicing to")
    ) {
      const goalMatch = userText.match(/(?:i want to learn|my goal is|quiero aprender|mi meta es|i'm practicing to)\s+([^.,?!]+)/i);
      if (goalMatch && goalMatch[1]) {
        this.addGoal(goalMatch[1].trim());
      }
    }

    // 3. Interest extraction heuristics
    if (
      lowerText.includes("i am interested in") || 
      lowerText.includes("i like") || 
      lowerText.includes("me gusta") || 
      lowerText.includes("me interesa") ||
      lowerText.includes("i love")
    ) {
      const interestMatch = userText.match(/(?:i am interested in|i like|me gusta|me interesa|i love)\s+([^.,?!]+)/i);
      if (interestMatch && interestMatch[1]) {
        this.addInterest(interestMatch[1].trim());
      }
    }
  }

  /**
   * Serializes human relationship fields into a helpful background context block for the model.
   * This enhances conversation quality by providing real personal memory.
   */
  getMemoryPayloadForPrompt(): string {
    const goals = this.getGoals();
    const interests = this.getInterests();
    const preferences = this.getPreferences();
    const prevConvs = this.getPreviousConversations();
    const ctx = this.getPersonalContext();

    let memoryContext = "\n\n[USER RELATIONSHIP & PERSONAL CONTEXT]\n";
    let hasMemory = false;

    // Personal name is supplied strictly by the verified Auth + Firestore identity layer,
    // never from mutable conversational memory.
    if (ctx.age) {
      memoryContext += `- Learner's Age: ${ctx.age} years old\n`;
      hasMemory = true;
    }
    if (goals.length > 0) {
      memoryContext += `- Goals & Practice Motivations: ${goals.join(', ')}\n`;
      hasMemory = true;
    }
    if (interests.length > 0) {
      memoryContext += `- Personal Interests: ${interests.join(', ')}\n`;
      hasMemory = true;
    }
    if (preferences.length > 0) {
      memoryContext += `- Learning Preferences: ${preferences.join(', ')}\n`;
      hasMemory = true;
    }
    if (this.demonstratedMastery.length > 0) {
      memoryContext += `- Demonstrated Mastery: ${this.demonstratedMastery.slice(-5).join(', ')}\n`;
      hasMemory = true;
    }
    if (this.recurringDifficulties.length > 0) {
      memoryContext += `- Recurring Difficulties to Reinforce: ${this.recurringDifficulties.slice(-5).join(', ')}\n`;
      hasMemory = true;
    }
    if (this.effectiveMethodologies.length > 0) {
      memoryContext += `- Observed Effective Strategies: ${this.effectiveMethodologies.slice(-4).join(', ')}\n`;
      hasMemory = true;
    }
    if (prevConvs.length > 0) {
      memoryContext += `- Preserved history of past sessions (PASSIVE BACKGROUND MEMORY ONLY — DO NOT AUTO-RESUME):\n`;
      prevConvs.slice(-3).forEach((conv, index) => {
        memoryContext += `  * Past Session ${index + 1}: ${conv.summary}\n`;
      });
      hasMemory = true;
    }
    
    if (!hasMemory) {
      return "";
    }

    return (
      memoryContext +
      "CONTEXTUAL MEMORY RULE: Preserve this educational memory for continuity, but NEVER automatically resume a previous lesson or assume the last activity is the user's current objective. Only retrieve and continue a past lesson or topic when the user explicitly selects it or asks to resume it. When greeting on the main landing page or open chat, keep your welcome warm and open-ended."
    );
  }

  /**
   * Cleans transcript text by stripping backticks and metadata tags
   */
  static cleanStreamingTags(text: string): string {
    if (!text) return "";
    return text
      .replace(/\[\s*(GRAMMAR_CORRECTION|NEW_WORD|ACCENT_PATTERN|LEARNING_STATE)[^\]]*\]/gi, "")
      .replace(/```json[\s\S]*?```/gi, "")
      .trim();
  }

  private saveToStorage(markDirty: boolean = true): void {
    try {
      if (this.previousConversations.length > 20) {
        this.previousConversations = this.previousConversations.slice(-20);
      }
      const data = {
        uid: this.userUid,
        id: this.id,
        continuityOwner: this.continuityOwner,
        goals: this.goals.slice(-20),
        interests: this.interests.slice(-20),
        preferences: this.preferences.slice(-20),
        previousConversations: this.previousConversations,
        personalContext: this.personalContext,
        demonstratedMastery: this.demonstratedMastery.slice(-30),
        recurringDifficulties: this.recurringDifficulties.slice(-30),
        effectiveMethodologies: this.effectiveMethodologies.slice(-20),
        achievements: this.achievements.slice(-30),
        pedagogicalHistory: this.pedagogicalHistory.slice(-MAX_PEDAGOGICAL_HISTORY_ENTRIES),
      };
      if (typeof localStorage !== 'undefined' && this.userUid) {
        localStorage.setItem('voyager_conversation_memory', JSON.stringify(data));
      }
    } catch (e) {
      console.warn('Storage quota limit reached for conversation memory, pruning old logs...');
      try {
        this.previousConversations = this.previousConversations.slice(-5);
        const trimmedData = {
          uid: this.userUid,
          id: this.id,
          continuityOwner: this.continuityOwner,
          goals: this.goals.slice(-10),
          interests: this.interests.slice(-10),
          preferences: this.preferences.slice(-10),
          previousConversations: this.previousConversations,
          personalContext: this.personalContext,
          demonstratedMastery: this.demonstratedMastery.slice(-10),
          recurringDifficulties: this.recurringDifficulties.slice(-10),
          effectiveMethodologies: this.effectiveMethodologies.slice(-10),
          achievements: this.achievements.slice(-10),
          pedagogicalHistory: this.pedagogicalHistory.slice(-10),
        };
        if (typeof localStorage !== 'undefined' && this.userUid) {
          localStorage.setItem('voyager_conversation_memory', JSON.stringify(trimmedData));
        }
      } catch (innerErr) {
        // Silently ignore if browser storage quota is completely full
      }
    }
    if (markDirty) {
      this.isDirty = true;
      this.scheduleDebouncedFlush();
    }
  }

  private loadFromStorage(expectedUid?: string | null): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const targetUid = expectedUid !== undefined ? expectedUid : (this.userUid || auth.currentUser?.uid || null);
      if (!targetUid) return;
      const stored = localStorage.getItem('voyager_conversation_memory');
      if (stored) {
        const parsed = JSON.parse(stored);
        // Fail closed: never hydrate memory belonging to another UID or unscoped legacy storage
        if (!parsed || parsed.uid !== targetUid) return;
        this.id = parsed.id || this.id;
        this.goals = parsed.goals || [];
        this.interests = parsed.interests || [];
        this.preferences = parsed.preferences || [];
        this.previousConversations = parsed.previousConversations || [];
        const loadedPersonalCtx = { ...(parsed.personalContext || {}) };
        delete loadedPersonalCtx.userName;
        this.personalContext = loadedPersonalCtx;
        this.demonstratedMastery = parsed.demonstratedMastery || [];
        this.recurringDifficulties = parsed.recurringDifficulties || [];
        this.effectiveMethodologies = parsed.effectiveMethodologies || [];
        this.achievements = parsed.achievements || [];
        this.pedagogicalHistory = parsed.pedagogicalHistory || [];
      }
    } catch (e) {
      console.error('Failed to load conversation memory from storage:', e);
    }
  }
}

export const conversationMemory = new ConversationMemory();
