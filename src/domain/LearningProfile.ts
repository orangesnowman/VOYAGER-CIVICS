import { db, auth } from '../services/firebaseAuth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { withTimeout, isFirestoreQuotaExceeded, handleFirestoreWriteError } from '../services/userProfileService';
import {
  createEmptyMultidimensionalProfile,
  recommendNextFocusFromProfile,
  updateMultidimensionalProfileFromPerformance,
  type DemonstratedSkillObservation,
  type MultidimensionalProficiencyProfile,
} from '../constitution/phase4EducationalIntelligence';

export interface PerformanceMetrics {
  grammar: number;
  pronunciation: number;
  confidence: number;
  naturalness: number;
  fluency?: number;
  vocabulary?: number;
  timestamp: number;
}

export class LearningProfile {
  private id: string;
  private currentScores: {
    grammar: number;
    pronunciation: number;
    confidence: number;
    naturalness: number;
    fluency: number;
    vocabulary: number;
  };
  private scoreHistory: PerformanceMetrics[] = [];
  private learnedWords: Set<string> = new Set();
  private accentPatterns: Set<string> = new Set();
  /** Phase 4.1: Independent 4-skill CEFR A1–C2 profile & specific difficulties (unassessed until demonstrated). */
  private multidimensionalProfile: MultidimensionalProficiencyProfile;
  private userUid: string | null = null;
  private isDirty: boolean = false;
  private debounceTimer: any = null;

  constructor() {
    this.id = `profile_${Date.now()}`;
    this.currentScores = { 
      grammar: 88, 
      pronunciation: 82, 
      confidence: 68, 
      naturalness: 74,
      fluency: 74,
      vocabulary: 86
    };
    this.multidimensionalProfile = createEmptyMultidimensionalProfile(this.id);
    this.loadFromStorage();
    this.setupAuthListener();
  }

  /**
   * Resets all in-memory learning profile data across account boundaries
   * (logout, expired session, or switching from Account A to Account B).
   */
  public resetForAccountBoundary(nextUid: string | null): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.userUid = nextUid;
    this.scoreHistory = [];
    this.learnedWords = new Set();
    this.accentPatterns = new Set();
    this.currentScores = {
      grammar: 0,
      pronunciation: 0,
      confidence: 0,
      naturalness: 0,
      fluency: 0,
      vocabulary: 0,
    };
    this.multidimensionalProfile = createEmptyMultidimensionalProfile(nextUid || this.id);
    this.isDirty = false;

    if (typeof localStorage !== 'undefined') {
      try {
        if (!nextUid) {
          localStorage.removeItem('voyager_learning_profile');
        } else {
          const stored = localStorage.getItem('voyager_learning_profile');
          if (stored) {
            const parsed = JSON.parse(stored);
            if (!parsed || parsed.uid !== nextUid) {
              localStorage.removeItem('voyager_learning_profile');
            } else {
              this.loadFromStorage(nextUid);
            }
          }
        }
      } catch {
        try { localStorage.removeItem('voyager_learning_profile'); } catch {}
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
      const docRef = doc(db, 'users', uid, 'learningProfile', 'data');
      const docSnap = await withTimeout(getDoc(docRef), 3000);
      if (this.userUid !== uid) return;
      if (docSnap.exists()) {
        const remote = docSnap.data();
        if (remote) {
          this.currentScores = remote.currentScores || this.currentScores;
          this.scoreHistory = remote.scoreHistory || [];
          this.learnedWords = Array.isArray(remote.learnedWords) ? new Set(remote.learnedWords) : new Set();
          this.accentPatterns = Array.isArray(remote.accentPatterns) ? new Set(remote.accentPatterns) : new Set();
          if (remote.multidimensionalProfile) {
            this.multidimensionalProfile = remote.multidimensionalProfile;
          }
          this.saveToStorage();
          this.isDirty = false;
        }
      } else if (this.isDirty && this.userUid === uid) {
        await this.saveToFirestore();
      }
    } catch (e) {
      console.warn('LearningProfile Firestore sync note:', e);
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
      const docRef = doc(db, 'users', uid, 'learningProfile', 'data');
      const payload = {
        id: this.id,
        currentScores: this.currentScores,
        scoreHistory: this.scoreHistory.slice(-50),
        learnedWords: this.getLearnedWords().slice(-300),
        accentPatterns: this.getAccentPatterns().slice(-100),
        multidimensionalProfile: this.multidimensionalProfile,
        updatedAt: new Date().toISOString()
      };
      await withTimeout(setDoc(docRef, payload, { merge: true }), 3000);
      this.isDirty = false;
    } catch (e) {
      handleFirestoreWriteError(e, 'learning profile');
    }
  }

  getId(): string {
    return this.id;
  }

  getCurrentScores() {
    return { ...this.currentScores };
  }

  getScoreHistory(): PerformanceMetrics[] {
    return [...this.scoreHistory];
  }

  getLearnedWords(): string[] {
    return Array.from(this.learnedWords);
  }

  getAccentPatterns(): string[] {
    return Array.from(this.accentPatterns);
  }

  /** Phase 4.1: Returns true ONLY when demonstrated performance evidence has been recorded. */
  hasDemonstratedEvidence(): boolean {
    return this.scoreHistory.length > 0 || this.multidimensionalProfile.hasDemonstratedEvidence;
  }

  /** Phase 4.1: Returns a safe clone of the independent 4-skill CEFR A1-C2 multidimensional profile. */
  getMultidimensionalProfile(): MultidimensionalProficiencyProfile {
    return {
      ...this.multidimensionalProfile,
      skills: {
        listening: { ...this.multidimensionalProfile.skills.listening },
        speaking: { ...this.multidimensionalProfile.skills.speaking },
        reading: { ...this.multidimensionalProfile.skills.reading },
        writing: { ...this.multidimensionalProfile.skills.writing },
      },
      difficulties: {
        grammar: [...this.multidimensionalProfile.difficulties.grammar],
        vocabulary: [...this.multidimensionalProfile.difficulties.vocabulary],
        pronunciation: [...this.multidimensionalProfile.difficulties.pronunciation],
      },
    };
  }

  /** Phase 4.1: Updates independent listening/speaking/reading/writing CEFR strictly from demonstrated evidence. */
  recordDemonstratedSkillEvidence(observation: DemonstratedSkillObservation): {
    updated: boolean;
    reason: string;
    profile: MultidimensionalProficiencyProfile;
  } {
    const result = updateMultidimensionalProfileFromPerformance(
      this.multidimensionalProfile,
      observation
    );
    if (result.updated) {
      this.multidimensionalProfile = result.profile;
      this.isDirty = true;
      this.saveToStorage();
      this.scheduleDebouncedFlush();
    }
    return result;
  }

  /** Phase 4.1: Generates targeted next-focus recommendations from observed multidimensional evidence. */
  getNextFocusRecommendations() {
    return recommendNextFocusFromProfile(this.multidimensionalProfile);
  }

  updateScores(
    grammar: number,
    pronunciation: number,
    confidence: number,
    naturalness: number,
    vocabulary?: number,
    fluency?: number
  ): void {
    const vocab = typeof vocabulary === 'number' ? vocabulary : (this.currentScores.vocabulary || grammar);
    const flu = typeof fluency === 'number' ? fluency : naturalness;
    this.currentScores = { grammar, pronunciation, confidence, naturalness, vocabulary: vocab, fluency: flu };
    this.scoreHistory.push({
      grammar,
      pronunciation,
      confidence,
      naturalness,
      vocabulary: vocab,
      fluency: flu,
      timestamp: Date.now()
    });
    // Cap score history to prevent uncontrolled growth
    if (this.scoreHistory.length > 50) {
      this.scoreHistory = this.scoreHistory.slice(-50);
    }
    this.isDirty = true;
    this.saveToStorage();
    this.scheduleDebouncedFlush();
  }

  addLearnedWords(words: string[]): void {
    words.forEach(w => {
      const trimmed = w.toLowerCase().trim();
      if (trimmed && trimmed.length < 100) {
        this.learnedWords.add(trimmed);
      }
    });
    // Cap learned words to max 300
    if (this.learnedWords.size > 300) {
      const arr = Array.from(this.learnedWords).slice(-300);
      this.learnedWords = new Set(arr);
    }
    this.isDirty = true;
    this.saveToStorage();
    this.scheduleDebouncedFlush();
  }

  addAccentPatterns(patterns: string[]): void {
    patterns.forEach(p => {
      const trimmed = p.trim();
      if (trimmed && trimmed.length < 200) {
        this.accentPatterns.add(trimmed);
      }
    });
    // Cap accent patterns to max 100
    if (this.accentPatterns.size > 100) {
      const arr = Array.from(this.accentPatterns).slice(-100);
      this.accentPatterns = new Set(arr);
    }
    this.isDirty = true;
    this.saveToStorage();
    this.scheduleDebouncedFlush();
  }

  private saveToStorage(): void {
    try {
      const data = {
        id: this.id,
        currentScores: this.currentScores,
        scoreHistory: this.scoreHistory.slice(-50),
        learnedWords: this.getLearnedWords().slice(-300),
        accentPatterns: this.getAccentPatterns().slice(-100),
        multidimensionalProfile: this.multidimensionalProfile,
        uid: this.userUid,
      };
      if (typeof localStorage !== 'undefined' && this.userUid) {
        localStorage.setItem('voyager_learning_profile', JSON.stringify(data));
      }
    } catch (e) {
      console.warn('Storage quota limit reached for learning profile, pruning old history...');
      try {
        // Fallback: prune heavily to fit storage quota
        this.scoreHistory = this.scoreHistory.slice(-15);
        const trimmedWords = this.getLearnedWords().slice(-50);
        this.learnedWords = new Set(trimmedWords);
        const trimmedPatterns = this.getAccentPatterns().slice(-20);
        this.accentPatterns = new Set(trimmedPatterns);

        const prunedData = {
          uid: this.userUid,
          id: this.id,
          currentScores: this.currentScores,
          scoreHistory: this.scoreHistory,
          learnedWords: trimmedWords,
          accentPatterns: trimmedPatterns,
          multidimensionalProfile: this.multidimensionalProfile,
        };
        if (typeof localStorage !== 'undefined' && this.userUid) {
          localStorage.setItem('voyager_learning_profile', JSON.stringify(prunedData));
        }
      } catch (innerErr) {
        // Silently ignore if browser storage is completely blocked or restricted
      }
    }
  }

  private loadFromStorage(expectedUid?: string | null): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const targetUid = expectedUid !== undefined ? expectedUid : (this.userUid || auth.currentUser?.uid || null);
      if (!targetUid) return;
      const stored = localStorage.getItem('voyager_learning_profile');
      if (stored) {
        const parsed = JSON.parse(stored);
        // Fail closed: never hydrate learning data belonging to another UID or unscoped storage
        if (!parsed || parsed.uid !== targetUid) return;
        this.id = parsed.id || this.id;
        if (parsed.currentScores) {
          const s = parsed.currentScores;
          this.currentScores = {
            grammar: s.grammar ?? 0,
            pronunciation: s.pronunciation ?? 0,
            confidence: s.confidence ?? 0,
            naturalness: s.naturalness ?? 0,
            fluency: s.fluency ?? s.naturalness ?? 0,
            vocabulary: s.vocabulary ?? s.grammar ?? 0
          };
        }
        this.scoreHistory = parsed.scoreHistory || [];
        this.learnedWords = new Set(parsed.learnedWords || []);
        this.accentPatterns = new Set(parsed.accentPatterns || []);
        if (parsed.multidimensionalProfile) {
          this.multidimensionalProfile = parsed.multidimensionalProfile;
        }
      }
    } catch (e) {
      console.error('Failed to load learning profile from storage:', e);
    }
  }
}

export const learningProfile = new LearningProfile();
