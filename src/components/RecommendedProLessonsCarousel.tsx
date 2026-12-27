import React, { useState, useEffect } from 'react';
import { 
  ArrowRight, 
  X, 
  BookOpen, 
  CheckCircle2, 
  Clock, 
  Trash2, 
  ExternalLink, 
  Copy, 
  Check, 
  FileText, 
  Loader2, 
  GraduationCap, 
  Sparkles, 
  Compass, 
  Bookmark, 
  BookmarkCheck,
  AlertCircle,
  MessageSquareQuote,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Square,
  CheckSquare,
  Play,
  Info,
  Bot,
  User
} from 'lucide-react';
import { FourDotsGridIcon } from './FourDotsGridIcon';
import { createGoogleDoc } from '../services/googleDocsService';
import { VoyagerFundamentalsCard } from './VoyagerFundamentalsCard';
import { VoyagerFundamentalsModal } from './VoyagerFundamentalsModal';
import { LessonClassIcon, getLessonIllustrationUrl, resolveUniqueLessonIllustrationUrls } from './LessonClassIcon';
import { VOYAGER_FUNDAMENTALS_LESSONS, FundamentalsLesson } from '../data/voyagerFundamentalsData';
import { getMasterLessons } from '../data/masterLessonsData';
import {
  VOYAGER_ASSISTANT_NAVIGATE_EVENT,
  type VoiceAssistantSection,
} from '../domain/VoyagerVoiceAssistant';
import { 
  UnifiedAssignment, 
  fetchUnifiedStudentAssignments, 
  updateUnifiedAssignmentStatus,
  FetchAssignmentsResult,
  DEMO_ASSIGNMENTS,
  getCanonicalAssignmentKey,
  isDeletedLegacyDuplicateAssignment,
  consolidateUnifiedAssignments,
} from '../services/teacherStudentService';
import { buildSpokenLessonIntroductionPrompt } from '../services/voyagerAccessTracker';
import { UnifiedLessonDetailCard } from './UnifiedLessonDetailCard';
import {
  computeLessonCircleMetrics,
  emitVoyagerEcosystemEvent,
  getMembershipPlanSpec,
  getStoredStudentAccount,
  VOYAGER_ECOSYSTEM_EVENT,
} from '../services/voyagerSystemContext';

export interface UserProfile {
  id?: string;
  uid?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  englishLevel?: string;
  cefrLevel?: string;
  learningGoal?: string;
  interests?: string;
  completedDays?: number[];
  [key: string]: any;
}

export interface ActiveLesson {
  id: string;
  lessonId: string;
  title: string;
  subtitle: string;
  category: string;
  level: string;
  estimatedMinutes: number;
  objective: string;
  scenario: string;
  status: 'in_progress' | 'completed';
  progressPercentage?: number;
  startedAt: string;
  completedAt?: string;
}

interface RecommendedProLessonsCarouselProps {
  user: UserProfile;
  scores?: {
    pronunciation?: number;
    fluency?: number;
    vocabulary?: number;
    confidence?: number;
  };
  pronunciationScore?: number;
  civicsScore?: number;
  selectedLang: string;
  onAskVoyager?: (text: string) => void;
  onStopVoyagerAudio?: () => void;
  onStartLesson?: (lesson: any, assignment?: any) => void;
  onOpenMembershipPlans?: () => void;
  hideHeader?: boolean;
  isBrandNewOrGuest?: boolean;
  suggestionsTabContent?: React.ReactNode;
  suggestionsCount?: number;
}

export interface ProLesson {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  skillImproved: string;
  objective: string;
  whatItIs: string;
  perfectMatchReason?: string;
  keyOutcomes?: string[];
  level: string; // Genuine CEFR level
  estimatedMinutes: number;
  tags?: string[];
  imageUrl?: string;
  instructions?: string;
}

export const RecommendedProLessonsCarousel: React.FC<RecommendedProLessonsCarouselProps> = ({
  user,
  scores,
  pronunciationScore,
  civicsScore,
  selectedLang,
  onAskVoyager,
  onStopVoyagerAudio,
  onStartLesson,
  onOpenMembershipPlans,
  hideHeader = false,
  isBrandNewOrGuest = false,
  suggestionsTabContent,
  suggestionsCount,
}) => {
  // ───────────────────────────────────────────────────────────────────────────
  // STATE MANAGEMENT
  // ───────────────────────────────────────────────────────────────────────────
  const [selectedLesson, setSelectedLesson] = useState<ProLesson | null>(null);
  const [selectedFundamentalsLesson, setSelectedFundamentalsLesson] = useState<FundamentalsLesson | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [playingLessonId, setPlayingLessonId] = useState<string | null>(null);
  const [isIntroSpeaking, setIsIntroSpeaking] = useState(false);

  // Unified Assignments State
  const [assignmentData, setAssignmentData] = useState<FetchAssignmentsResult>({
    assignments: [],
    source: 'empty',
    isDemoMode: false
  });
  const [isAssignmentsLoading, setIsAssignmentsLoading] = useState(true);
  const [selectedAssignment, setSelectedAssignment] = useState<UnifiedAssignment | null>(null);

  // Scenario Selector inside modal
  const [selectedScenarioOption, setSelectedScenarioOption] = useState<string>('default');
  const [customScenarioText, setCustomScenarioText] = useState<string>('');

  // Catalog Tab State & Pagination (Sugerencias first when provided, followed by Asignadas, En proceso, Completadas)
  type CatalogTabType = 'suggestions' | 'assigned' | 'to_complete' | 'completed';
  type LessonOrigin = 'teacher' | 'voyager' | 'student';
  const [activeTab, setActiveTab] = useState<CatalogTabType>(() => {
    if (typeof window !== 'undefined') {
      try {
        const pending = sessionStorage.getItem('voyager_pending_lessons_tab');
        if (
          pending === 'suggestions' ||
          pending === 'assigned' ||
          pending === 'to_complete' ||
          pending === 'completed'
        ) {
          sessionStorage.removeItem('voyager_pending_lessons_tab');
          if (pending === 'suggestions' && suggestionsTabContent === undefined) {
            return 'assigned';
          }
          return pending;
        }
      } catch {
        // ignore
      }
    }
    return suggestionsTabContent !== undefined ? 'suggestions' : 'assigned';
  });

  useEffect(() => {
    const handleVoiceNavigate = (event: Event) => {
      const section = (event as CustomEvent<{ section?: VoiceAssistantSection }>).detail?.section;
      if (section === 'lessons_suggestions') {
        setActiveTab(suggestionsTabContent !== undefined ? 'suggestions' : 'assigned');
      } else if (section === 'lessons_assigned') {
        setActiveTab('assigned');
      } else if (section === 'lessons_in_progress') {
        setActiveTab('to_complete');
      } else if (section === 'lessons_completed') {
        setActiveTab('completed');
      } else {
        return;
      }
      setCatalogPage(1);
      try {
        sessionStorage.removeItem('voyager_pending_lessons_tab');
      } catch {
        // ignore
      }
    };
    window.addEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
    return () => window.removeEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
  }, [suggestionsTabContent]);
  const [originFilter, setOriginFilter] = useState<'all' | LessonOrigin>('all');
  const [catalogPage, setCatalogPage] = useState<number>(1);
  const [detailedItemIndex, setDetailedItemIndex] = useState<number | null>(null);
  const itemsPerPage = 3;
  const [selectedLessonRelevance, setSelectedLessonRelevance] = useState<{ score: number; reasonEN: string; reasonES: string } | null>(null);

  // Explore Filter Category: 'all' | 'career' | 'civics' | 'daily' | 'travel' | 'health' | 'saved'
  const [exploreCategory, setExploreCategory] = useState<string>('all');

  // Active / Saved Lessons in LocalStorage
  const [myLessons, setMyLessons] = useState<ActiveLesson[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const saved = localStorage.getItem('voyager_active_lessons');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((l: ActiveLesson) => !isDeletedLegacyDuplicateAssignment(l));
        }
      }
    } catch (e) {}
    return [];
  });

  const saveMyLessonsToStorage = (updatedList: ActiveLesson[]) => {
    setMyLessons(updatedList);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('voyager_active_lessons', JSON.stringify(updatedList));
        window.dispatchEvent(new Event('voyager_active_lessons_updated'));
      } catch (e) {}
    }
  };

  // Google NotebookLM & Google Doc states
  const [copiedNotebookSource, setCopiedNotebookSource] = useState(false);
  const [isExportingGoogleDoc, setIsExportingGoogleDoc] = useState(false);

  // ───────────────────────────────────────────────────────────────────────────
  // LOAD TEACHER ASSIGNMENTS (Unified Data-Provider Architecture)
  // ───────────────────────────────────────────────────────────────────────────
  const loadAssignments = async () => {
    if (isBrandNewOrGuest) {
      setAssignmentData({
        assignments: [],
        source: 'empty',
        isDemoMode: false,
      });
      setIsAssignmentsLoading(false);
      return;
    }
    setIsAssignmentsLoading(true);
    try {
      const studentId = user?.id || user?.uid || 'STU-001';
      const studentEmail = user?.email || 'theorangesnowman@gmail.com';
      const result = await fetchUnifiedStudentAssignments(studentId, studentEmail);
      setAssignmentData(result);
    } catch (err) {
      console.error('Failed to load unified assignments:', err);
      setAssignmentData({
        assignments: [],
        source: 'empty',
        isDemoMode: false,
        error: 'Error loading assignments'
      });
    } finally {
      setIsAssignmentsLoading(false);
    }
  };

  const [livePlanSpec, setLivePlanSpec] = useState(() =>
    getMembershipPlanSpec(user?.plan || getStoredStudentAccount()?.plan)
  );

  useEffect(() => {
    const syncPlan = () => {
      const storedPlan = getStoredStudentAccount()?.plan;
      setLivePlanSpec(getMembershipPlanSpec(storedPlan || user?.plan));
    };
    syncPlan();
    window.addEventListener('voyager_profile_updated', syncPlan);
    window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, syncPlan);
    window.addEventListener('storage', syncPlan);
    return () => {
      window.removeEventListener('voyager_profile_updated', syncPlan);
      window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, syncPlan);
      window.removeEventListener('storage', syncPlan);
    };
  }, [user?.plan]);

  useEffect(() => {
    loadAssignments();

    const handleAssignmentsUpdated = () => {
      loadAssignments();
    };

    window.addEventListener('voyager_assignments_updated', handleAssignmentsUpdated);
    window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, handleAssignmentsUpdated);
    return () => {
      window.removeEventListener('voyager_assignments_updated', handleAssignmentsUpdated);
      window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, handleAssignmentsUpdated);
    };
  }, [isBrandNewOrGuest, user?.id, user?.uid, user?.email]);

  // Sync active lessons
  useEffect(() => {
    const syncActiveLessons = () => {
      if (typeof window !== 'undefined') {
        try {
          const saved = localStorage.getItem('voyager_active_lessons');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) {
              setMyLessons(parsed.filter((l: ActiveLesson) => !isDeletedLegacyDuplicateAssignment(l)));
            }
          }
        } catch (e) {}
      }
    };
    window.addEventListener('voyager_active_lessons_updated', syncActiveLessons);
    window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, syncActiveLessons);
    window.addEventListener('storage', syncActiveLessons);
    return () => {
      window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, syncActiveLessons);
      window.removeEventListener('voyager_active_lessons_updated', syncActiveLessons);
      window.removeEventListener('storage', syncActiveLessons);
    };
  }, []);

  // ───────────────────────────────────────────────────────────────────────────
  // SCORES & PROFILE METRICS
  // ───────────────────────────────────────────────────────────────────────────
  const getPct = (val?: number, fallback: number = 80) => {
    if (val === undefined || val === null || val <= 0) return fallback;
    if (val <= 5) return Math.min(100, Math.round(val * 20));
    return Math.min(100, Math.round(val));
  };

  const pronunciation = getPct(scores?.pronunciation || pronunciationScore, 82);
  const fluency = getPct(scores?.fluency, 74);
  const vocabulary = getPct(scores?.vocabulary, 88);
  const confidence = getPct(scores?.confidence, 68);
  const civics = getPct(civicsScore, 15);
  const currentLevel = user?.englishLevel || user?.cefrLevel || 'B2';
  const learningGoal = user?.learningGoal || (selectedLang === 'EN' ? 'Travel & Daily Conversation' : 'Viajes y Conversación Diaria');
  const interests = user?.interests || (selectedLang === 'EN' ? 'Travel, technology, business' : 'Viajes, tecnología, negocios');

  // ───────────────────────────────────────────────────────────────────────────
  // MASTER LESSON CATALOG (Authentic CEFR levels, relevant images & pedagogy)
  // ───────────────────────────────────────────────────────────────────────────
  const allMasterLessons: ProLesson[] = getMasterLessons(selectedLang as any) as ProLesson[];

  const getLessonImageUrl = (lessonId: string, category?: string): string => {
    const match = allMasterLessons.find(l => l.id === lessonId);
    if (match?.imageUrl) return match.imageUrl;
    return getLessonIllustrationUrl(lessonId, '', category);
  };

  // Maps any lesson category to its authentic Spanish lowercase topic name
  const getTopicInSpanish = (category: string): string => {
    const c = (category || '').trim().toLowerCase();
    if (c.includes('civic') || c.includes('cívic') || c.includes('right') || c.includes('derecho') || c.includes('government') || c.includes('gobierno') || c.includes('constitu')) {
      return 'cívica y derechos';
    }
    if (c.includes('career') || c.includes('carrera') || c.includes('business') || c.includes('negocio') || c.includes('trabajo') || c.includes('interview')) {
      return 'negocios y carrera';
    }
    if (c.includes('health') || c.includes('salud') || c.includes('medical') || c.includes('médic')) {
      return 'salud y bienestar';
    }
    if (c.includes('travel') || c.includes('viaje') || c.includes('transit') || c.includes('tránsito') || c.includes('airport')) {
      return 'viajes y tránsito';
    }
    if (c.includes('daily') || c.includes('vida diaria') || c.includes('living') || c.includes('rutina')) {
      return 'vida diaria';
    }
    if (c.includes('finance') || c.includes('finanza') || c.includes('bank') || c.includes('banca') || c.includes('dinero')) {
      return 'finanzas y banca';
    }
    if (c.includes('fluency') || c.includes('fluidez') || c.includes('pronun')) {
      return 'fluidez y pronunciación';
    }
    if (c.includes('tech') || c.includes('tecnolog')) {
      return 'tecnología';
    }
    if (c.includes('music') || c.includes('música')) {
      return 'música';
    }
    return c;
  };

  // ───────────────────────────────────────────────────────────────────────────
  // GENUINE PERSONALIZED RECOMMENDATION ENGINE
  // Ranks lessons based on student deficits, CEFR proximity, and goals.
  // ───────────────────────────────────────────────────────────────────────────
  const calculateRelevance = (lesson: ProLesson): { score: number; reasonEN: string; reasonES: string } => {
    let score = 50;
    let reasonEN = 'Recommended for your current level';
    let reasonES = 'Recomendada para tu nivel actual';

    // 1. Skill Deficit Ranking (Identify the student's weakest area)
    const deficits = [
      { skill: 'confidence', val: confidence, gap: 100 - confidence },
      { skill: 'fluency', val: fluency, gap: 100 - fluency },
      { skill: 'pronunciation', val: pronunciation, gap: 100 - pronunciation },
      { skill: 'vocabulary', val: vocabulary, gap: 100 - vocabulary },
      { skill: 'civics', val: civics, gap: 100 - civics },
    ].sort((a, b) => b.gap - a.gap);

    const primaryDeficit = deficits[0];

    const catLower = lesson.category.toLowerCase();
    const idLower = lesson.id.toLowerCase();
    const tags = lesson.tags || [];

    if (idLower === 'cat-confidence-drills' && primaryDeficit.skill === 'confidence') {
      score += 45;
      reasonEN = `Targeted for Speaking Confidence (${confidence}%)`;
      reasonES = `Priorizada para tu Confianza al Hablar (${confidence}%)`;
    } else if ((idLower === 'cat-connectors-flow' || tags.includes('flow')) && primaryDeficit.skill === 'fluency') {
      score += 45;
      reasonEN = `Targeted for Spoken Fluency (${fluency}%)`;
      reasonES = `Priorizada para mejorar tu Fluidez (${fluency}%)`;
    } else if ((idLower === 'cat-phonetics-th-v' || tags.includes('pronunciation')) && primaryDeficit.skill === 'pronunciation') {
      score += 45;
      reasonEN = `Targeted for Acoustic Pronunciation (${pronunciation}%)`;
      reasonES = `Priorizada para tu Pronunciación (${pronunciation}%)`;
    } else if (tags.includes('civics') && (learningGoal.toLowerCase().includes('citizen') || learningGoal.toLowerCase().includes('cívic') || civics < 60)) {
      score += 42;
      reasonEN = `Essential for US Citizenship Goal (${civics}% civics)`;
      reasonES = `Clave para tu meta de Ciudadanía (${civics}% cívica)`;
    }

    // 2. CEFR Proximity
    const getCefrRank = (lvl: string): number => {
      const l = lvl.toUpperCase();
      if (l.includes('C2')) return 6;
      if (l.includes('C1')) return 5;
      if (l.includes('B2')) return 4;
      if (l.includes('B1')) return 3;
      if (l.includes('A2')) return 2;
      if (l.includes('A1')) return 1;
      return 4;
    };

    const userRank = getCefrRank(currentLevel);
    const lessonRank = getCefrRank(lesson.level);
    const cefrDiff = Math.abs(userRank - lessonRank);
    if (cefrDiff === 0) {
      score += 24;
    } else if (cefrDiff === 1) {
      score += 14;
    } else {
      score -= cefrDiff * 10;
    }

    // 3. Learning Goal and Interests
    const goalLower = learningGoal.toLowerCase();
    const intLower = interests.toLowerCase();

    if (goalLower.includes('career') || goalLower.includes('trabajo') || goalLower.includes('interview')) {
      if (tags.includes('career') || tags.includes('business')) {
        score += 26;
        if (!reasonEN.includes('Targeted')) {
          reasonEN = `Aligned with your Career goal`;
          reasonES = `Alineada con tu meta de Carrera`;
        }
      }
    }

    if (goalLower.includes('travel') || goalLower.includes('viaje') || intLower.includes('travel') || intLower.includes('viaje')) {
      if (tags.includes('travel') || tags.includes('transit')) {
        score += 24;
        if (!reasonEN.includes('Targeted')) {
          reasonEN = `Aligned with your Travel goal`;
          reasonES = `Alineada con tu meta de Viajes`;
        }
      }
    }

    return { score, reasonEN, reasonES };
  };

  // Top 4 Recommended Lessons (Sorted strictly by relevance score)
  const recommendedLessons = [...allMasterLessons]
    .map(lesson => ({
      lesson,
      relevance: calculateRelevance(lesson)
    }))
    .sort((a, b) => b.relevance.score - a.relevance.score)
    .slice(0, 4);

  // Filtered list for "Explore Lessons" section
  const filteredExploreLessons = allMasterLessons.filter(lesson => {
    if (exploreCategory === 'all') return true;
    if (exploreCategory === 'career') return lesson.tags?.includes('career') || lesson.tags?.includes('business');
    if (exploreCategory === 'civics') return lesson.tags?.includes('civics');
    if (exploreCategory === 'health') return lesson.tags?.includes('health');
    if (exploreCategory === 'travel') return lesson.tags?.includes('travel') || lesson.tags?.includes('transit');
    if (exploreCategory === 'daily') return lesson.tags?.includes('daily');
    if (exploreCategory === 'saved') return myLessons.some(l => l.lessonId === lesson.id || l.id === lesson.id);
    return true;
  });

  // ───────────────────────────────────────────────────────────────────────────
  // ACTIONS: Audio Preview, Save, Start & Complete Lesson
  // ───────────────────────────────────────────────────────────────────────────
  const handlePlayLessonAudio = (e: React.MouseEvent, lesson: ProLesson) => {
    e.stopPropagation();
    if (playingLessonId === lesson.id) {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      onStopVoyagerAudio?.();
      setPlayingLessonId(null);
      setIsIntroSpeaking(false);
      return;
    }

    onStopVoyagerAudio?.();
    setPlayingLessonId(lesson.id);
    setIsIntroSpeaking(true);

    // Cancel browser synthesis to prevent robotic speech
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {}
    }

    if (typeof onAskVoyager === 'function') {
      const prompt = buildSpokenLessonIntroductionPrompt(
        {
          id: lesson.id,
          title: lesson.title,
          subtitle: lesson.subtitle,
          objective: lesson.objective,
          category: lesson.category,
          level: lesson.level,
          estimatedMinutes: lesson.estimatedMinutes,
        },
        selectedLang === 'EN' ? 'EN' : 'ES'
      );
      onAskVoyager(prompt);
    }
  };

  const handleToggleSaveLesson = (e: React.MouseEvent, lesson: ProLesson) => {
    e.stopPropagation();
    const exists = myLessons.some(l => l.lessonId === lesson.id || l.id === lesson.id);
    if (exists) {
      const updated = myLessons.filter(l => l.lessonId !== lesson.id && l.id !== lesson.id);
      saveMyLessonsToStorage(updated);
      setToastMessage(selectedLang === 'EN' ? 'Lesson removed from saved.' : 'Lección quitada de guardadas.');
    } else {
      const newActiveLesson: ActiveLesson = {
        id: `user-saved-${Date.now()}`,
        lessonId: lesson.id,
        title: lesson.title,
        subtitle: lesson.subtitle,
        category: lesson.category,
        level: lesson.level,
        estimatedMinutes: lesson.estimatedMinutes,
        objective: lesson.objective,
        scenario: lesson.category,
        status: 'in_progress',
        progressPercentage: 20,
        startedAt: new Date().toISOString()
      };
      saveMyLessonsToStorage([newActiveLesson, ...myLessons]);
      setToastMessage(selectedLang === 'EN' ? 'Saved to your Lesson Catalog!' : '¡Guardada en tu Catálogo de Lecciones!');
    }
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handlePlayAssignmentAudio = (e: React.MouseEvent, assign: UnifiedAssignment) => {
    e.stopPropagation();
    if (playingLessonId === assign.id) {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      onStopVoyagerAudio?.();
      setPlayingLessonId(null);
      setIsIntroSpeaking(false);
      return;
    }

    onStopVoyagerAudio?.();
    setPlayingLessonId(assign.id);
    setIsIntroSpeaking(true);

    if (typeof onAskVoyager === 'function') {
      const prompt = buildSpokenLessonIntroductionPrompt(
        {
          id: assign.lessonId || assign.id,
          title: assign.title,
          subtitle: assign.teacherName
            ? (selectedLang === 'EN' ? `Assigned by ${assign.teacherName}` : `Asignada por ${assign.teacherName}`)
            : undefined,
          objective: assign.objective || assign.instructions,
          category: assign.category,
          level: assign.level,
          estimatedMinutes: assign.estimatedMinutes || 15,
        },
        selectedLang === 'EN' ? 'EN' : 'ES'
      );
      onAskVoyager(prompt);
    }
  };

  const handleStartLessonDirect = (lesson: ProLesson) => {
    setSelectedLesson(lesson);
  };

  const handleLaunchScenarioWithVoyager = () => {
    if (!selectedLesson) return;

    const now = new Date();
    const nowIso = now.toISOString();

    const newActiveLesson: ActiveLesson = {
      id: `active-${selectedLesson.id}-${Date.now()}`,
      lessonId: selectedLesson.id,
      title: selectedLesson.title,
      subtitle: selectedLesson.subtitle,
      category: selectedLesson.category,
      level: selectedLesson.level,
      estimatedMinutes: selectedLesson.estimatedMinutes,
      objective: selectedLesson.objective,
      scenario: selectedScenarioOption === 'custom_free' && customScenarioText.trim()
        ? customScenarioText.trim()
        : selectedLesson.category,
      status: 'in_progress',
      progressPercentage: 35,
      startedAt: nowIso,
    };

    const filtered = myLessons.filter(l => l.lessonId !== selectedLesson.id);
    saveMyLessonsToStorage([newActiveLesson, ...filtered]);
    emitVoyagerEcosystemEvent({
      kind: 'lesson_started',
      sourceCard: 'Lecciones',
      lessonTitle: selectedLesson.title,
      summaryEn: `Started lesson "${selectedLesson.title}".`,
      summaryEs: `Inició la lección "${selectedLesson.title}".`,
    });

    if (typeof onStartLesson === 'function') {
      onStartLesson({
        ...selectedLesson,
        scenario: selectedScenarioOption === 'custom_free' && customScenarioText.trim()
          ? customScenarioText.trim()
          : undefined
      });
      setSelectedLesson(null);
      setToastMessage(selectedLang === 'EN' ? 'Lesson started with Voyager!' : '¡Lección iniciada con Voyager!');
      setTimeout(() => setToastMessage(null), 3500);
      return;
    }

    if (typeof onAskVoyager === 'function') {
      const startPrompt = selectedLang === 'EN'
        ? `[VOYAGER VOICE INSTRUCTION: Speak aloud in your voice to launch lesson "${selectedLesson.title}". Welcome the student warmly and begin the first interactive oral exercise.]`
        : `[INSTRUCCIÓN DE VOZ VOYAGER: Habla en tu voz al estudiante para iniciar la lección "${selectedLesson.title}". Dales la bienvenida e inicia el primer ejercicio oral interactivo.]`;
      onAskVoyager(startPrompt);
    }

    setToastMessage(selectedLang === 'EN' ? 'Lesson started with Voyager!' : '¡Lección iniciada con Voyager!');
    setSelectedLesson(null);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Launch assignment scenario
  const handleStartAssignment = async (assignment: UnifiedAssignment) => {
    if (typeof onAskVoyager === 'function') {
      const prompt = selectedLang === 'EN'
        ? `[VOYAGER VOICE INSTRUCTION: Speak aloud in your warm voice to begin teacher assignment "${assignment.title}" assigned by ${assignment.teacherName}. Review the pedagogical objective: "${assignment.objective}", explain the task: "${assignment.instructions}", and prompt the student with the opening question.]`
        : `[INSTRUCCIÓN DE VOZ VOYAGER: Habla en tu voz cálida al estudiante para comenzar la tarea escolar "${assignment.title}" asignada por ${assignment.teacherName}. Repasa el objetivo pedagógico: "${assignment.objective}", explica las instrucciones: "${assignment.instructions}", e inicia el primer ejercicio.]`;
      onAskVoyager(prompt);
    }

    if (assignment.status === 'PENDING') {
      await updateUnifiedAssignmentStatus(assignment, 'IN_PROGRESS', 35);
      loadAssignments();
      window.dispatchEvent(new Event('voyager_assignments_updated'));
    }

    emitVoyagerEcosystemEvent({
      kind: 'lesson_started',
      sourceCard: 'Lecciones',
      lessonTitle: assignment.title,
      summaryEn: `Started assigned lesson "${assignment.title}".`,
      summaryEs: `Inició la lección asignada "${assignment.title}".`,
    });

    setToastMessage(
      selectedLang === 'EN' 
        ? `Started assignment: ${assignment.title}` 
        : `Iniciada la tarea: ${assignment.title}`
    );
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleCompleteAssignment = async (assignment: UnifiedAssignment) => {
    await updateUnifiedAssignmentStatus(
      assignment, 
      'COMPLETED', 
      100, 
      assignment.feedback || (selectedLang === 'EN' ? 'Great progress! Practice verified.' : '¡Excelente progreso! Práctica verificada.')
    );
    loadAssignments();
    window.dispatchEvent(new Event('voyager_assignments_updated'));
    emitVoyagerEcosystemEvent({
      kind: 'lesson_completed',
      sourceCard: 'Lecciones',
      lessonTitle: assignment.title,
      summaryEn: `Completed lesson "${assignment.title}".`,
      summaryEs: `Completó la lección "${assignment.title}".`,
    });
    setToastMessage(
      selectedLang === 'EN'
        ? `Assignment marked as COMPLETED!`
        : `¡Tarea marcada como COMPLETADA!`
    );
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Google NotebookLM generator
  const generateNotebookLMText = (lesson: ProLesson) => {
    const studentName = user?.name || (user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Estudiante Voyager');
    return `# 📓 USA Voyager Lesson Plan: ${lesson.title}

## 👤 Learner Profile
- **Student**: ${studentName}
- **CEFR Level**: ${lesson.level}
- **Category**: ${lesson.category}
- **Target Skill**: ${lesson.skillImproved}
- **Estimated Duration**: ${lesson.estimatedMinutes} minutes

## 🎯 Pedagogical Objective
${lesson.objective}

## 🗣️ Audio & Speech Practice Guidelines
1. Practice real-world spoken interactions in the "${lesson.category}" context.
2. Eliminate hesitation gaps, master natural transition connectors, and improve vocal confidence.
3. Voice Tutor: USA Voyager AI Voice Coach.

## 📝 Google NotebookLM Study Instructions
- Import this source into your Google NotebookLM notebook (https://notebooklm.google.com).
- Use NotebookLM to create Audio Overviews, generate practice quizzes, and summarize key vocabulary!
`;
  };

  const handleCopyNotebookLM = (lesson: ProLesson) => {
    const content = generateNotebookLMText(lesson);
    navigator.clipboard.writeText(content);
    setCopiedNotebookSource(true);
    setToastMessage(selectedLang === 'EN' ? 'Copied Lesson Plan for NotebookLM!' : '¡Plan de Lección copiado para NotebookLM!');
    setTimeout(() => setCopiedNotebookSource(false), 3000);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleExportGoogleDoc = async (lesson: ProLesson) => {
    try {
      setIsExportingGoogleDoc(true);
      const content = generateNotebookLMText(lesson);
      const docTitle = `USA Voyager - ${lesson.title}`;
      const result = await createGoogleDoc(docTitle, content);
      setToastMessage(selectedLang === 'EN' ? 'Google Doc created in your Drive!' : '¡Documento creado en tu Google Drive!');
      window.open(result.documentUrl, '_blank');
    } catch (err: any) {
      console.error('Google Doc creation error:', err);
      setToastMessage(err?.message || 'Failed to create Google Doc');
    } finally {
      setIsExportingGoogleDoc(false);
      setTimeout(() => setToastMessage(null), 4000);
    }
  };

  // ───────────────────────────────────────────────────────────────────────────
  // UNIFIED CATALOG ITEMS & FILTERED TABS
  // Filtered views without duplicating lessons. 9 lessons per page with pagination.
  // ───────────────────────────────────────────────────────────────────────────
  interface CatalogItem {
    id: string;
    sourceType: 'assignment' | 'lesson';
    origin: LessonOrigin;
    originalAssignment?: UnifiedAssignment;
    originalLesson?: ProLesson;
    title: string;
    category: string;
    level: string;
    estimatedMinutes: number;
    imageUrl: string;
    description: string;
    progressPercentage?: number;
    isCompleted?: boolean;
    isInProgress?: boolean;
    isSaved?: boolean;
    teacherName?: string;
    dueDate?: string;
    feedback?: string;
    relevance?: { score: number; reasonEN: string; reasonES: string };
  }

  const STUDENT_ORIGIN_LESSON_IDS = new Set([
    'cat-tech-debate',
    'cat-airport-tsa',
    'cat-flight-rebooking',
    'cat-restaurant-dining',
    'cat-apartment-lease',
  ]);

  const resolveMasterLessonOrigin = (lesson: ProLesson, isSaved: boolean): LessonOrigin => {
    if (isSaved || STUDENT_ORIGIN_LESSON_IDS.has(lesson.id)) {
      return 'student';
    }
    return 'voyager';
  };

  const mapAssignmentToCatalogItem = (assign: UnifiedAssignment): CatalogItem => {
    const isCompleted = assign.status === 'COMPLETED' || assign.status === 'GRADED' || (assign.progressPercentage !== undefined && assign.progressPercentage >= 100);
    const isInProgress = assign.status === 'IN_PROGRESS' && !isCompleted;
    const isSaved = myLessons.some(l => l.lessonId === assign.lessonId);
    return {
      id: assign.id,
      sourceType: 'assignment',
      origin: assign.origin || 'teacher',
      originalAssignment: assign,
      title: assign.title,
      category: assign.category,
      level: assign.level,
      estimatedMinutes: assign.estimatedMinutes,
      imageUrl: getLessonImageUrl(assign.lessonId, assign.category),
      description: assign.instructions || assign.objective,
      progressPercentage: isCompleted ? 100 : (isInProgress ? (assign.progressPercentage || 0) : 0),
      isCompleted,
      isInProgress,
      isSaved,
      teacherName: assign.teacherName,
      dueDate: assign.dueDate,
      feedback: assign.feedback,
    };
  };

  // 1. Assigned by My Teacher (consolidated so duplicate classes are merged into 1 and legacy deleted items stay excluded)
  const consolidatedAssignments = consolidateUnifiedAssignments(assignmentData.assignments).items;
  const teacherAssignedItems: CatalogItem[] = consolidatedAssignments.map(mapAssignmentToCatalogItem);
  const assignedItems: CatalogItem[] = (() => {
    const baseList =
      teacherAssignedItems.length > 0
        ? teacherAssignedItems
        : isBrandNewOrGuest
          ? []
          : DEMO_ASSIGNMENTS.map(mapAssignmentToCatalogItem);
    const seenCanonical = new Set<string>();
    return baseList.filter((item) => {
      if (isDeletedLegacyDuplicateAssignment(item)) return false;
      const key = getCanonicalAssignmentKey({
        id: item.id,
        lessonId: item.originalAssignment?.lessonId,
        title: item.title,
      });
      if (key && seenCanonical.has(key)) return false;
      if (key) seenCanonical.add(key);
      return true;
    });
  })();

  const isAssignedUpToDate =
    !isAssignmentsLoading &&
    (teacherAssignedItems.length === 0 || teacherAssignedItems.every(item => item.isCompleted));

  // 2. Intereses (Curated recommendations aligned with student interests, level, and goals)
  const interestsItems: CatalogItem[] = allMasterLessons
    .map(lesson => {
      const isSaved = myLessons.some(l => l.lessonId === lesson.id || l.id === lesson.id);
      const active = myLessons.find(l => l.lessonId === lesson.id || l.id === lesson.id);
      const isCompleted = active?.status === 'completed' || (active?.progressPercentage !== undefined && active.progressPercentage >= 100);
      const isInProgress = active?.status === 'in_progress' && !isCompleted;
      const relevance = calculateRelevance(lesson);
      return {
        id: lesson.id,
        sourceType: 'lesson' as const,
        origin: resolveMasterLessonOrigin(lesson, isSaved),
        originalLesson: lesson,
        title: lesson.title,
        category: lesson.category,
        level: lesson.level,
        estimatedMinutes: lesson.estimatedMinutes,
        imageUrl: lesson.imageUrl || getLessonImageUrl(lesson.id, lesson.category),
        description: lesson.subtitle,
        progressPercentage: isCompleted ? 100 : (isInProgress ? (active?.progressPercentage || 30) : 0),
        isCompleted,
        isInProgress,
        isSaved,
        relevance,
      };
    })
    .sort((a, b) => (b.relevance?.score || 0) - (a.relevance?.score || 0));

  // 3. En proceso (Only lessons that are in progress / to complete, STRICTLY excluding 100% completed)
  const toCompleteItems: CatalogItem[] = (() => {
    if (isBrandNewOrGuest) return [];
    const list: CatalogItem[] = [];
    const seenIds = new Set<string>();
    const seenImageUrls = new Set<string>();

    const resolveCardImage = (lessonId: string | undefined, title: string, category: string) =>
      getLessonIllustrationUrl(lessonId || '', title, category);

    const isItemFinished = (item: CatalogItem) => {
      return item.isCompleted === true || (item.progressPercentage !== undefined && item.progressPercentage >= 100);
    };

    // 1. Pending/in-progress assignments (strictly NOT completed)
    teacherAssignedItems
      .filter(item => !isItemFinished(item))
      .forEach(item => {
        const imgUrl = resolveCardImage(item.originalAssignment?.lessonId || item.id, item.title, item.category);
        if (seenImageUrls.has(imgUrl)) return;
        seenImageUrls.add(imgUrl);
        seenIds.add(item.id);
        if (item.originalAssignment?.lessonId) {
          seenIds.add(item.originalAssignment.lessonId);
        }
        list.push(item);
      });

    // 2. In-progress active lessons from myLessons (strictly NOT completed)
    allMasterLessons
      .filter(lesson => {
        const active = myLessons.find(l => l.lessonId === lesson.id || l.id === lesson.id);
        const isDone = active && (active.status === 'completed' || (active?.progressPercentage !== undefined && active.progressPercentage >= 100));
        return active && active.status === 'in_progress' && !isDone && !seenIds.has(lesson.id);
      })
      .forEach(lesson => {
        const imgUrl = resolveCardImage(lesson.id, lesson.title, lesson.category);
        if (seenImageUrls.has(imgUrl)) return;
        seenImageUrls.add(imgUrl);
        const active = myLessons.find(l => l.lessonId === lesson.id || l.id === lesson.id);
        const relevance = calculateRelevance(lesson);
        seenIds.add(lesson.id);
        list.push({
          id: lesson.id,
          sourceType: 'lesson' as const,
          origin: resolveMasterLessonOrigin(lesson, true),
          originalLesson: lesson,
          title: lesson.title,
          category: lesson.category,
          level: lesson.level,
          estimatedMinutes: lesson.estimatedMinutes,
          imageUrl: lesson.imageUrl || getLessonImageUrl(lesson.id, lesson.category),
          description: lesson.subtitle,
          progressPercentage: Math.min(99, active?.progressPercentage || 35),
          isCompleted: false,
          isInProgress: true,
          isSaved: true,
          relevance,
        });
      });

    // 3. Interest-based lessons (strictly NOT completed; omitted for guests/brand-new students until real activity exists)
    if (!isBrandNewOrGuest) {
      interestsItems
        .filter(item => !isItemFinished(item))
        .forEach(item => {
          const imgUrl = resolveCardImage(item.originalLesson?.id || item.id, item.title, item.category);
          if (!seenIds.has(item.id) && !seenImageUrls.has(imgUrl)) {
            seenIds.add(item.id);
            seenImageUrls.add(imgUrl);
            list.push({
              ...item,
              isCompleted: false,
              progressPercentage: (item.progressPercentage !== undefined && item.progressPercentage < 100) ? item.progressPercentage : 0,
            });
          }
        });
    }

    // Strict guarantee: No item with 100% or isCompleted can ever be in En proceso
    return list.filter(item => !isItemFinished(item));
  })();

  // 4. Completadas (All completed lessons: completed assignments + completed active/interest lessons)
  const completedItems: CatalogItem[] = (() => {
    if (isBrandNewOrGuest) return [];
    const list: CatalogItem[] = [];
    const seenIds = new Set<string>();
    const seenImageUrls = new Set<string>();

    const resolveCardImage = (lessonId: string | undefined, title: string, category: string) =>
      getLessonIllustrationUrl(lessonId || '', title, category);

    // 1. Completed teacher assignments
    teacherAssignedItems
      .filter(item => item.isCompleted || (item.progressPercentage !== undefined && item.progressPercentage >= 100))
      .forEach(item => {
        const imgUrl = resolveCardImage(item.originalAssignment?.lessonId || item.id, item.title, item.category);
        if (seenImageUrls.has(imgUrl)) return;
        seenImageUrls.add(imgUrl);
        seenIds.add(item.id);
        if (item.originalAssignment?.lessonId) {
          seenIds.add(item.originalAssignment.lessonId);
        }
        list.push({
          ...item,
          isCompleted: true,
          progressPercentage: 100,
        });
      });

    // 2. Completed active lessons from allMasterLessons / myLessons
    allMasterLessons
      .filter(lesson => {
        const active = myLessons.find(l => l.lessonId === lesson.id || l.id === lesson.id);
        const isDone = active && (active.status === 'completed' || (active?.progressPercentage !== undefined && active.progressPercentage >= 100));
        return isDone && !seenIds.has(lesson.id);
      })
      .forEach(lesson => {
        const imgUrl = resolveCardImage(lesson.id, lesson.title, lesson.category);
        if (seenImageUrls.has(imgUrl)) return;
        seenImageUrls.add(imgUrl);
        seenIds.add(lesson.id);
        const relevance = calculateRelevance(lesson);
        list.push({
          id: lesson.id,
          sourceType: 'lesson' as const,
          origin: resolveMasterLessonOrigin(lesson, true),
          originalLesson: lesson,
          title: lesson.title,
          category: lesson.category,
          level: lesson.level,
          estimatedMinutes: lesson.estimatedMinutes,
          imageUrl: lesson.imageUrl || getLessonImageUrl(lesson.id, lesson.category),
          description: lesson.subtitle,
          progressPercentage: 100,
          isCompleted: true,
          isInProgress: false,
          isSaved: true,
          relevance,
        });
      });

    // 3. Completed interest items
    interestsItems
      .filter(item => (item.isCompleted || (item.progressPercentage !== undefined && item.progressPercentage >= 100)) && !seenIds.has(item.id))
      .forEach(item => {
        const imgUrl = resolveCardImage(item.originalLesson?.id || item.id, item.title, item.category);
        if (seenImageUrls.has(imgUrl)) return;
        seenImageUrls.add(imgUrl);
        seenIds.add(item.id);
        list.push({
          ...item,
          isCompleted: true,
          progressPercentage: 100,
        });
      });

    return list;
  })();

  // 5. All Lessons (Sorted by personal relevance)
  const allCatalogItems: CatalogItem[] = [...allMasterLessons]
    .map(lesson => {
      const isSaved = myLessons.some(l => l.lessonId === lesson.id || l.id === lesson.id);
      const active = myLessons.find(l => l.lessonId === lesson.id || l.id === lesson.id);
      const isCompleted = active?.status === 'completed' || (active?.progressPercentage !== undefined && active.progressPercentage >= 100);
      const isInProgress = active?.status === 'in_progress';
      const relevance = calculateRelevance(lesson);
      return {
        id: lesson.id,
        sourceType: 'lesson' as const,
        origin: resolveMasterLessonOrigin(lesson, isSaved),
        originalLesson: lesson,
        title: lesson.title,
        category: lesson.category,
        level: lesson.level,
        estimatedMinutes: lesson.estimatedMinutes,
        imageUrl: lesson.imageUrl || getLessonImageUrl(lesson.id, lesson.category),
        description: lesson.subtitle,
        progressPercentage: isCompleted ? 100 : (isInProgress ? (active?.progressPercentage || 30) : 0),
        isCompleted,
        isInProgress,
        isSaved,
        relevance,
      };
    })
    .sort((a, b) => (b.relevance?.score || 0) - (a.relevance?.score || 0));

  const currentTabItems: CatalogItem[] = 
    activeTab === 'assigned' ? assignedItems :
    activeTab === 'to_complete' ? toCompleteItems :
    completedItems;

  const filteredTabItems: CatalogItem[] =
    originFilter === 'all'
      ? currentTabItems
      : currentTabItems.filter(item => item.origin === originFilter);

  const totalTabItems = filteredTabItems.length;
  const totalPages = Math.max(1, Math.ceil(totalTabItems / itemsPerPage));
  const currentCatalogPage = Math.min(catalogPage, totalPages);
  const pageStartIndex = (currentCatalogPage - 1) * itemsPerPage;
  const paginatedItems = filteredTabItems.slice(pageStartIndex, pageStartIndex + itemsPerPage);

  // Guarantee unique illustrations across all distinct classes regardless of shared category/topic
  const uniqueCatalogIllustrationMap: Record<string, string> = (() => {
    const seen = new Set<string>();
    const entries: Array<{ id: string; lessonId?: string; title?: string; category?: string }> = [];
    for (const group of [assignedItems, toCompleteItems, completedItems, allCatalogItems]) {
      for (const it of group) {
        if (seen.has(it.id)) continue;
        seen.add(it.id);
        entries.push({
          id: it.id,
          lessonId: it.originalAssignment?.lessonId || it.originalLesson?.id || it.id,
          title: it.title,
          category: it.category,
        });
      }
    }
    return resolveUniqueLessonIllustrationUrls(entries);
  })();

  const totalAssignedLessonsCount = assignedItems.length;

  const catalogTabs: Array<{
    id: CatalogTabType;
    labelEN: string;
    labelES: string;
    color: string;
    count?: number;
  }> = [
    ...(suggestionsTabContent !== undefined
      ? [
          {
            id: 'suggestions' as const,
            labelEN: 'Suggestions',
            labelES: 'Sugerencias',
            color: 'bg-[#2563EB]',
            count: suggestionsCount,
          },
        ]
      : []),
    {
      id: 'assigned' as const,
      labelEN: 'Assigned',
      labelES: 'Asignadas',
      color: 'bg-[#EF4444]',
      count: totalAssignedLessonsCount,
    },
    {
      id: 'to_complete' as const,
      labelEN: 'In Progress',
      labelES: 'En proceso',
      color: 'bg-[#FFFF00]',
      count: toCompleteItems.length,
    },
    {
      id: 'completed' as const,
      labelEN: 'Completed',
      labelES: 'Completadas',
      color: 'bg-[#00E676]',
      count: completedItems.length,
    },
  ];

  const handleToggleBookmarkItem = (e: React.MouseEvent, item: CatalogItem) => {
    e.stopPropagation();
    if (item.originalLesson) {
      handleToggleSaveLesson(e, item.originalLesson);
    } else if (item.originalAssignment) {
      const match = allMasterLessons.find(l => l.id === item.originalAssignment?.lessonId);
      if (match) {
        handleToggleSaveLesson(e, match);
      } else {
        const exists = myLessons.some(l => l.lessonId === item.id || l.id === item.id);
        if (exists) {
          saveMyLessonsToStorage(myLessons.filter(l => l.lessonId !== item.id && l.id !== item.id));
          setToastMessage(selectedLang === 'EN' ? 'Lesson removed from saved.' : 'Lección quitada de guardadas.');
        } else {
          const newActive: ActiveLesson = {
            id: `user-saved-${Date.now()}`,
            lessonId: item.id,
            title: item.title,
            subtitle: item.description,
            category: item.category,
            level: item.level,
            estimatedMinutes: item.estimatedMinutes,
            objective: item.description,
            scenario: item.category,
            status: 'in_progress',
            progressPercentage: 20,
            startedAt: new Date().toISOString()
          };
          saveMyLessonsToStorage([newActive, ...myLessons]);
          setToastMessage(selectedLang === 'EN' ? 'Saved to your Lesson Catalog!' : '¡Guardada en tu Catálogo de Lecciones!');
        }
        setTimeout(() => setToastMessage(null), 3000);
      }
    }
  };

  const handlePlayItemAudio = (e: React.MouseEvent, item: CatalogItem) => {
    e.stopPropagation();
    if (item.originalAssignment) {
      handlePlayAssignmentAudio(e, item.originalAssignment);
    } else if (item.originalLesson) {
      handlePlayLessonAudio(e, item.originalLesson);
    }
  };

  const triggerCatalogSpokenIntro = (item: CatalogItem) => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {}
    }
    onStopVoyagerAudio?.();
    if (typeof onAskVoyager === 'function') {
      setPlayingLessonId(item.id);
      setIsIntroSpeaking(true);
      const prompt = buildSpokenLessonIntroductionPrompt(
        {
          id: item.originalAssignment?.lessonId || item.id,
          title: item.title,
          subtitle: item.originalLesson?.subtitle || item.description,
          objective: item.originalLesson?.objective || item.originalAssignment?.objective || item.description,
          category: item.category,
          level: item.level,
          estimatedMinutes: item.estimatedMinutes,
        },
        selectedLang === 'EN' ? 'EN' : 'ES'
      );
      onAskVoyager(prompt);
    }
  };

  const handleStopIntroAudio = () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {}
    }
    onStopVoyagerAudio?.();
    setPlayingLessonId(null);
    setIsIntroSpeaking(false);
  };

  const handleOpenDetailedView = (item: CatalogItem) => {
    const idx = filteredTabItems.findIndex(i => i.id === item.id);
    if (idx !== -1) {
      setDetailedItemIndex(idx);
    } else {
      setDetailedItemIndex(0);
    }
    triggerCatalogSpokenIntro(item);
  };

  const handleItemCardClick = (item: CatalogItem) => {
    handleOpenDetailedView(item);
  };

  const handleItemActionClick = (e: React.MouseEvent, item: CatalogItem) => {
    e.stopPropagation();
    handleStopIntroAudio();
    const resolvedThumbnail = uniqueCatalogIllustrationMap[item.id] || item.imageUrl;
    if (item.sourceType === 'assignment' && item.originalAssignment) {
      if (typeof onStartLesson === 'function') {
        onStartLesson(
          {
            ...item.originalAssignment,
            imageUrl: resolvedThumbnail,
            progressPercentage: item.progressPercentage ?? item.originalAssignment.progressPercentage,
          },
          item.originalAssignment
        );
      } else {
        handleStartAssignment(item.originalAssignment);
      }
    } else if (item.originalLesson) {
      if (typeof onStartLesson === 'function') {
        onStartLesson({
          ...item.originalLesson,
          imageUrl: resolvedThumbnail,
          progressPercentage: item.progressPercentage,
        });
      } else {
        setSelectedLesson(item.originalLesson);
        setSelectedLessonRelevance(item.relevance || null);
      }
    } else if (typeof onStartLesson === 'function') {
      onStartLesson({
        ...item,
        imageUrl: resolvedThumbnail,
      });
    }
  };

  // ───────────────────────────────────────────────────────────────────────────
  // RENDER
  // ───────────────────────────────────────────────────────────────────────────
  return (
    <div className={`w-full ${hideHeader ? 'p-0 m-0' : 'pt-2 pb-3 my-2'} animate-fade-in text-left font-sans overflow-visible`}>
      {/* Dark Gold (#8F6305) + White (#FFFFFF) Duotone SVG Filter */}
      <svg aria-hidden="true" className="w-0 h-0 absolute overflow-hidden pointer-events-none">
        <defs>
          <filter id="voyager-duotone-gold-white" colorInterpolationFilters="sRGB">
            <feColorMatrix
              type="matrix"
              values="0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 1 0"
            />
            <feComponentTransfer>
              <feFuncR type="linear" slope="1.15" intercept="-0.075" />
              <feFuncG type="linear" slope="1.15" intercept="-0.075" />
              <feFuncB type="linear" slope="1.15" intercept="-0.075" />
            </feComponentTransfer>
            <feComponentTransfer>
              <feFuncR type="table" tableValues="0.56 1" />
              <feFuncG type="table" tableValues="0.39 1" />
              <feFuncB type="table" tableValues="0.02 1" />
            </feComponentTransfer>
          </filter>
        </defs>
      </svg>
      {/* Floating toast pop-up eliminated per user request */}

      {/* ────── MAIN HEADER (Hotlink with Voyager Voice Explanation) ────── */}
      {!hideHeader && (
        <div className="mb-6 px-1 pt-4 sm:pt-5 pb-1 text-left overflow-visible">
          <button
            type="button"
            onClick={() => {
              handleStopIntroAudio();
              if (typeof onAskVoyager === 'function') {
                const prompt = selectedLang === 'EN'
                  ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Explain this Lesson Catalog section in 2-3 engaging, clear sentences:
Tell the student that here they can explore teacher assignments, selected lessons, active practice modules, and completed achievements organized into focused tabs.
MANDATORY: Speak aloud in your official Voyager voice only.`
                  : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Explica esta sección del Catálogo de Lecciones en 2 o 3 oraciones claras y motivadoras:
Dile al estudiante que aquí encontrará las tareas de su profesor, sus lecciones seleccionadas, módulos por completar y lecciones completadas organizadas en pestañas claras.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;
                onAskVoyager(prompt);
              }
            }}
            title={
              selectedLang === 'EN'
                ? 'Click to hear Voyager explain this section'
                : 'Haz clic para escuchar la explicación de Voyager'
            }
            className="inline-block pt-2 pb-1 text-base sm:text-lg font-bold tracking-normal leading-relaxed text-neutral-900 uppercase cursor-pointer hover:text-blue-600 outline-none focus:outline-none transition-colors overflow-visible"
          >
            {selectedLang === 'EN' ? 'Lesson Catalog' : 'Catálogo de Lecciones'}
          </button>
          <p className="text-sm sm:text-base text-neutral-600 mt-1 leading-relaxed">
            {selectedLang === 'EN'
              ? 'Connected educational ecosystem: teacher assignments, personalized practice modules, and progress tracking.'
              : 'Ecosistema educativo conectado: tareas asignadas por profesores, módulos prácticos personalizados y seguimiento.'}
          </p>

          {/* Simplified Demo Mode Notice — Discreet neutral text directly under heading, no yellow pill or border */}
          {assignmentData.isDemoMode && activeTab === 'assigned' && (
            <p className="text-xs text-neutral-500 mt-1.5 leading-normal">
              {selectedLang === 'EN'
                ? 'Demonstration mode · Sample teacher assignments displayed.'
                : 'Modo demostración · Se muestran asignaciones de prueba.'}
            </p>
          )}
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────────────── */}
      {/* VINTAGE INDEX-CARD TABS (Standardized to Student Calendar styling)     */}
      {/* ───────────────────────────────────────────────────────────────────── */}
      <div className="w-full flex items-end relative pt-2 px-[14px] sm:px-[15px] z-10 overflow-visible">
        <div className="flex items-end gap-2 sm:gap-2.5 relative">
          {catalogTabs.map((tab, idx) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  handleStopIntroAudio();
                  setActiveTab(tab.id);
                  setOriginFilter('all');
                  setCatalogPage(1);
                  setDetailedItemIndex(null);
                }}
                className={`group relative h-[56px] sm:h-[62px] px-3.5 sm:px-4 md:px-5 min-w-[92px] sm:min-w-[110px] md:min-w-[124px] flex flex-col items-center pt-2 sm:pt-2.5 pb-1.5 sm:pb-2 justify-start cursor-pointer transition-colors ${
                  idx === 0 ? 'border-[#000000] ' : ''
                }${
                  isActive
                    ? 'bg-[var(--index-card-bg)] text-[var(--index-card-bg)] z-30 rounded-t-[14px] sm:rounded-t-[18px] -mb-[2px] after:content-[\'\'] after:absolute after:-bottom-[3px] after:left-0 after:right-0 after:h-[5px] after:bg-[var(--index-card-bg)] after:z-30'
                    : 'bg-[var(--index-card-tab-inactive)] hover:bg-[var(--index-card-tab-hover)] text-[var(--index-card-tab-inactive)] hover:text-[var(--index-card-tab-hover)] rounded-t-[14px] sm:rounded-t-[18px] z-10'
                }`}
              >
                {/* Left Concave Flare / Inverted Fillet (Vintage filing index-card tab) */}
                {idx > 0 && (
                  <svg
                    className="absolute -left-[14px] sm:-left-[15px] bottom-0 w-[14px] sm:w-[15px] h-[14px] sm:h-[15px] pointer-events-none overflow-visible transition-colors"
                    viewBox="0 0 16 16"
                    fill="currentColor"
                  >
                    <path d="M 16 0 L 16 16.5 L 0 16.5 Q 16 16.5 16 0 Z" />
                  </svg>
                )}

                {/* Right Concave Flare / Inverted Fillet */}
                <svg
                  className="absolute -right-[14px] sm:-right-[15px] bottom-0 w-[14px] sm:w-[15px] h-[14px] sm:h-[15px] pointer-events-none overflow-visible transition-colors"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                >
                  <path d="M 0 0 L 0 16.5 L 16 16.5 Q 0 16.5 0 0 Z" />
                </svg>

                {/* Tab Label: Consistent typography and shared baseline on top */}
                <div className="inline-flex flex-col items-center justify-start max-w-full px-0.5 leading-tight">
                  <span className={`text-[15px] sm:text-[16.5px] md:text-[17.5px] font-semibold leading-none text-center whitespace-nowrap ${
                    isActive ? 'text-[#1F1A14]' : 'text-[#221D17] group-hover:text-black'
                  }`}>
                    {selectedLang === 'EN' ? tab.labelEN : tab.labelES}
                  </span>
                </div>

                {/* Plain task count number centered beneath tab title */}
                {tab.count !== undefined && tab.count > 0 && (
                  <div className="relative mt-1 sm:mt-1.5 flex items-center justify-center">
                    <span
                      className={`select-none text-[12.5px] sm:text-[13.5px] font-normal font-sans not-italic leading-none ${
                        isActive ? 'text-[#1F1A14]' : 'text-[#221D17] group-hover:text-black'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ───────────────────────────────────────────────────────────────────── */}
      {/* FOLDER CONTENT CARD BODY (Visually connected to active index tab)     */}
      {/* ───────────────────────────────────────────────────────────────────── */}
      <div className={`bg-[var(--index-card-bg)] rounded-b-[24px] sm:rounded-b-[28px] rounded-t-[14px] sm:rounded-t-[18px] p-4 sm:p-5 flex flex-col w-full relative z-0 shadow-xs transition-colors duration-500 ease-out ${hideHeader ? 'mb-0' : 'mb-8'}`}>
        {activeTab === 'suggestions' && suggestionsTabContent !== undefined ? (
          suggestionsTabContent
        ) : detailedItemIndex !== null && filteredTabItems[detailedItemIndex] ? (() => {
          const item = filteredTabItems[detailedItemIndex];
          const lang: 'EN' | 'ES' = selectedLang === 'EN' ? 'EN' : 'ES';
          const isCompletedDetail = item.isCompleted || (item.progressPercentage !== undefined && item.progressPercentage >= 100);
          const pctDetail = isCompletedDetail ? 100 : Math.max(0, Math.min(100, item.progressPercentage ?? 0));

          const activeVoyagerCount = assignmentData.assignments.filter(
            (a) => a.status !== 'COMPLETED' && (a.progressPercentage ?? 0) < 100
          ).length;

          const planUsageSummary =
            livePlanSpec.maxActiveVoyagerLessons === 0
              ? (lang === 'EN'
                  ? `${livePlanSpec.monthlyVoyagerHours}h/mo Voyager access · Upgrade for personalized AI classes`
                  : `${livePlanSpec.monthlyVoyagerHours} hora mensual con Voyager · Mejora tu plan para clases personalizadas`)
              : (lang === 'EN'
                  ? `${activeVoyagerCount} of ${livePlanSpec.maxActiveVoyagerLessons} active classes · ${livePlanSpec.monthlyVoyagerHours}h/mo`
                  : `${activeVoyagerCount} de ${livePlanSpec.maxActiveVoyagerLessons} clases activas · ${livePlanSpec.monthlyVoyagerHours}h/mes`);

          const metrics = computeLessonCircleMetrics({
            title: item.title,
            category: item.category,
            lessonId: item.originalAssignment?.lessonId || item.id,
            scores: {
              pronunciation: scores?.pronunciation ?? pronunciationScore,
              fluency: scores?.fluency,
              vocabulary: scores?.vocabulary,
              confidence: scores?.confidence,
            },
            selectedLang: lang,
          });

          const progressBadgeNode = (
            <button
              type="button"
              onClick={(e) => handleItemActionClick(e, item)}
              title={lang === 'EN' ? 'Practice with Voyager' : 'Practicar con Voyager'}
              className="inline-flex items-center gap-2 cursor-pointer group"
            >
              {isCompletedDetail || pctDetail >= 100 ? (
                <span className="w-6 h-6 rounded-full bg-[#059669] flex items-center justify-center shadow-2xs">
                  <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                </span>
              ) : pctDetail > 0 ? (
                <span className="w-6 h-6 rounded-full bg-[#FFFF00] text-[#1F1A14] flex items-center justify-center text-[9px] font-bold font-sans shadow-2xs">
                  {pctDetail}%
                </span>
              ) : (
                <span className="w-6 h-6 rounded-full bg-[#EF4444] text-white flex items-center justify-center text-[9px] font-bold font-sans shadow-2xs">
                  0%
                </span>
              )}
              <span className="text-[11px] font-medium text-neutral-700 group-hover:text-black">
                {isCompletedDetail
                  ? (lang === 'EN' ? 'Completed' : 'Completada')
                  : pctDetail > 0
                    ? (lang === 'EN' ? 'In progress' : 'En proceso')
                    : (lang === 'EN' ? 'Not started' : 'Sin iniciar')}
              </span>
            </button>
          );

          const detailDescription =
            item.originalLesson?.subtitle ||
            item.description ||
            item.originalAssignment?.objective ||
            '';
          const detailObjective =
            item.originalLesson?.objective ||
            item.originalAssignment?.objective ||
            item.description ||
            '';

          return (
            <UnifiedLessonDetailCard
              selectedLang={lang}
              variant="cream"
              backLabel={lang === 'EN' ? 'Back to Lessons' : 'Volver a Lecciones'}
              onBack={() => {
                handleStopIntroAudio();
                setDetailedItemIndex(null);
              }}
              lessonId={item.originalAssignment?.lessonId || item.id}
              imageUrl={uniqueCatalogIllustrationMap[item.id]}
              title={item.title}
              level={item.level || 'B1–B2'}
              category={item.category}
              estimatedMinutes={item.estimatedMinutes || 15}
              description={detailDescription}
              objective={detailObjective}
              whyHeading={metrics.whyHeading}
              whyText={metrics.whyText}
              circleGraphs={metrics.circleGraphs}
              planSpec={livePlanSpec}
              planUsageSummary={planUsageSummary}
              teacherName={item.originalAssignment?.teacherName}
              dueDate={item.originalAssignment?.dueDate}
              teacherInstructions={item.originalAssignment?.instructions}
              teacherFeedback={item.originalAssignment?.feedback}
              progressBadge={progressBadgeNode}
              isAudioPlaying={isIntroSpeaking}
              onReplayAudio={() => triggerCatalogSpokenIntro(item)}
              onStopAudio={handleStopIntroAudio}
              onAskVoyager={onAskVoyager}
              positionLabel={
                lang === 'EN'
                  ? `Lesson ${detailedItemIndex + 1} of ${filteredTabItems.length}`
                  : `Lección ${detailedItemIndex + 1} de ${filteredTabItems.length}`
              }
              actions={
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => handleItemActionClick(e, item)}
                      className="h-9 px-5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold uppercase tracking-wide transition-all active:scale-95 cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{lang === 'EN' ? 'Practice with Voyager' : 'Practicar con Voyager'}</span>
                    </button>

                    {item.originalAssignment && item.originalAssignment.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => handleCompleteAssignment(item.originalAssignment!)}
                        className="h-9 px-4 rounded-full bg-white hover:bg-neutral-100 border border-[#1F1A14]/30 text-neutral-900 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        {lang === 'EN' ? 'Mark as Completed' : 'Marcar como Completada'}
                      </button>
                    )}

                    {onOpenMembershipPlans && (
                      <button
                        type="button"
                        onClick={onOpenMembershipPlans}
                        className="text-xs font-semibold text-neutral-700 hover:text-blue-600 outline-none focus:outline-none transition-colors cursor-pointer ml-1"
                      >
                        {lang === 'EN' ? 'Manage Plan' : 'Cambiar plan'}
                      </button>
                    )}
                  </div>

                  {item.originalLesson && (
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      <button
                        type="button"
                        onClick={() => handleCopyNotebookLM(item.originalLesson!)}
                        className="py-1 px-3 rounded-full bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-800 font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {copiedNotebookSource ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-neutral-600" />}
                        <span>{copiedNotebookSource ? (lang === 'EN' ? 'Copied!' : '¡Copiado!') : 'NotebookLM'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportGoogleDoc(item.originalLesson!)}
                        disabled={isExportingGoogleDoc}
                        className="py-1 px-3 rounded-full bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-800 font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isExportingGoogleDoc ? <Loader2 className="w-3.5 h-3.5 text-neutral-600 animate-spin" /> : <FileText className="w-3.5 h-3.5 text-neutral-600" />}
                        <span>{isExportingGoogleDoc ? (lang === 'EN' ? 'Saving...' : 'Guardando...') : 'Google Doc'}</span>
                      </button>
                    </div>
                  )}
                </div>
              }
              pagination={
                filteredTabItems.length > 1
                  ? {
                      currentIndex: detailedItemIndex,
                      total: filteredTabItems.length,
                      onPrev: () => {
                        const nextIdx = Math.max(0, (detailedItemIndex ?? 0) - 1);
                        setDetailedItemIndex(nextIdx);
                        if (filteredTabItems[nextIdx]) {
                          triggerCatalogSpokenIntro(filteredTabItems[nextIdx]);
                        }
                      },
                      onNext: () => {
                        const nextIdx = Math.min(filteredTabItems.length - 1, (detailedItemIndex ?? 0) + 1);
                        setDetailedItemIndex(nextIdx);
                        if (filteredTabItems[nextIdx]) {
                          triggerCatalogSpokenIntro(filteredTabItems[nextIdx]);
                        }
                      },
                      onSelectIndex: (dotIdx) => {
                        setDetailedItemIndex(dotIdx);
                        if (filteredTabItems[dotIdx]) {
                          triggerCatalogSpokenIntro(filteredTabItems[dotIdx]);
                        }
                      },
                    }
                  : undefined
              }
            />
          );
        })() : isAssignmentsLoading && activeTab === 'assigned' ? (
          <div className="py-16 flex items-center justify-center gap-3 text-neutral-600">
            <Loader2 className="w-5 h-5 animate-spin text-neutral-800" />
            <span className="text-[14px]">{selectedLang === 'EN' ? 'Loading assignments...' : 'Cargando asignaciones del profesor...'}</span>
          </div>
        ) : (
          <div className="w-full flex flex-col">
            {/* Header: Interactive Origin Legend */}
            <div className="flex items-center justify-between gap-x-3 sm:gap-x-4 gap-y-2 mb-4 sm:mb-5">
              {/* Interactive Origin Legend: All / Teacher / Voyager / Student */}
              <div
                role="group"
                aria-label={selectedLang === 'EN' ? 'Filter lessons by creator' : 'Filtrar lecciones por creador'}
                className="flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-1.5 text-xs sm:text-[13px]"
              >
                {([
                  {
                    id: 'all' as const,
                    label: selectedLang === 'EN' ? 'All' : 'Todas',
                    title: selectedLang === 'EN' ? 'Show all classes' : 'Mostrar todas las clases',
                    Icon: FourDotsGridIcon,
                  },
                  {
                    id: 'teacher' as const,
                    label: selectedLang === 'EN' ? 'Teacher' : 'Profe',
                    title: selectedLang === 'EN' ? 'Filter lessons created by Teacher' : 'Filtrar lecciones creadas por el Profe',
                    Icon: GraduationCap,
                  },
                  {
                    id: 'voyager' as const,
                    label: 'Voyager',
                    title: selectedLang === 'EN' ? 'Filter lessons created by Voyager' : 'Filtrar lecciones creadas por Voyager',
                    Icon: Bot,
                  },
                  {
                    id: 'student' as const,
                    label: selectedLang === 'EN' ? 'Student' : 'Estudiante',
                    title: selectedLang === 'EN' ? 'Filter lessons created by Student' : 'Filtrar lecciones creadas por el Estudiante',
                    Icon: User,
                  },
                ]).map(({ id, label, title, Icon }) => {
                  const isSelected = originFilter === id;
                  const isDimmed = !isSelected;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setOriginFilter(prev => (id === 'all' || prev === id ? 'all' : id));
                        setCatalogPage(1);
                        setDetailedItemIndex(null);
                      }}
                      aria-pressed={isSelected}
                      title={title}
                      className={`group/origin inline-flex items-center gap-2 cursor-pointer transition-colors leading-none text-black ${
                        isSelected ? 'font-semibold' : 'font-normal'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center shrink-0 transition-colors duration-200 ${
                          isSelected
                            ? 'bg-blue-600 text-white'
                            : 'bg-white text-[#1F1A14] group-hover/origin:bg-blue-600 group-hover/origin:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 stroke-[2]" />
                      </span>
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeTab === 'assigned' && isAssignedUpToDate && originFilter === 'all' && paginatedItems.length > 0 && (
              <div className="w-full mb-4 text-left">
                <h4 className="text-sm sm:text-[15px] font-bold text-[#1F1A14] leading-snug">
                  {selectedLang === 'EN' ? 'All caught up!' : '¡Al día con tus asignaciones!'}
                </h4>
                <p className="text-[11pt] font-normal not-italic text-neutral-700 font-sans leading-snug mt-0.5">
                  {selectedLang === 'EN'
                    ? 'You have no pending assignments from your teacher. Review or practice your assigned lessons below.'
                    : 'No tienes asignaciones pendientes de tu profesor. Puedes ver y practicar tus lecciones asignadas abajo.'}
                </p>
              </div>
            )}

            {paginatedItems.length === 0 ? (
              <div className="w-full rounded-2xl bg-white p-6 sm:p-8 py-12 text-center space-y-2">
                {originFilter !== 'all' ? (
                  <>
                    <p className="text-sm font-medium text-[#1F1A14]">
                      {originFilter === 'teacher'
                        ? (selectedLang === 'EN' ? 'No teacher lessons in this tab.' : 'No hay lecciones del profe en esta pestaña.')
                        : originFilter === 'voyager'
                        ? (selectedLang === 'EN' ? 'No Voyager lessons in this tab.' : 'No hay lecciones de Voyager en esta pestaña.')
                        : (selectedLang === 'EN' ? 'No student lessons in this tab.' : 'No hay lecciones del estudiante en esta pestaña.')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setOriginFilter('all');
                        setCatalogPage(1);
                      }}
                      className="text-xs sm:text-sm font-semibold text-[#1F1A14] hover:text-blue-600 outline-none focus:outline-none transition-colors cursor-pointer"
                    >
                      {selectedLang === 'EN' ? 'Show all lessons' : 'Ver todas las lecciones'}
                    </button>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-8 h-8 text-neutral-500 mx-auto" />
                    <h4 className="text-[17px] font-bold text-[#1F1A14]">
                      {isBrandNewOrGuest
                        ? (selectedLang === 'EN' ? 'No lessons yet' : 'Aún no hay lecciones')
                        : activeTab === 'assigned'
                        ? (selectedLang === 'EN' ? 'All caught up!' : '¡Al día con tus asignaciones!')
                        : activeTab === 'to_complete'
                        ? (selectedLang === 'EN' ? 'No tasks pending' : 'No tienes tareas pendientes')
                        : (selectedLang === 'EN' ? 'No completed lessons yet' : 'Aún no tienes lecciones completadas')}
                    </h4>
                    <p className="text-[11pt] font-normal not-italic text-neutral-700 font-sans leading-relaxed max-w-md mx-auto">
                      {isBrandNewOrGuest
                        ? (selectedLang === 'EN'
                            ? 'Your assigned, in-progress, and completed lessons will appear here once you begin practicing with Voyager or receive teacher assignments.'
                            : 'Tus lecciones asignadas, en proceso y completadas aparecerán aquí cuando comiences a practicar con Voyager o recibas asignaciones de tu docente.')
                        : activeTab === 'assigned'
                        ? (selectedLang === 'EN'
                            ? 'You do not have any pending assignments from your teacher. Explore all lessons using the tabs above.'
                            : 'No tienes asignaciones pendientes de tu profesor. Explora todas las lecciones usando las pestañas de arriba.')
                        : activeTab === 'to_complete'
                        ? (selectedLang === 'EN'
                            ? 'Explore lessons matching your goals and conversation practice.'
                            : 'Explora lecciones alineadas con tus metas e intereses de conversación.')
                        : (selectedLang === 'EN'
                            ? 'Explore the full curriculum to start your next practice session.'
                            : 'Explora el catálogo completo para comenzar tu próxima sesión de práctica.')}
                    </p>
                  </>
                )}
              </div>
            ) : (
            <div className="w-full rounded-2xl bg-white p-4 sm:p-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 w-full">
              {paginatedItems.map((item) => {
                const isCompleted = item.isCompleted || (item.progressPercentage !== undefined && item.progressPercentage >= 100);
                const pctVal = isCompleted ? 100 : Math.max(0, Math.min(100, item.progressPercentage ?? 0));

                return (
              <div
                key={item.id}
                onClick={() => handleItemCardClick(item)}
                className="group flex flex-col justify-between text-left cursor-pointer"
              >
                <div>
                  {/* Clean Borderless Square Illustration with Rounded Corners — Click opens lesson directly in CHARLA */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleItemActionClick(e, item);
                    }}
                    title={selectedLang === 'EN' ? `Practice ${item.title} in Chat` : `Practicar ${item.title} en Charla`}
                    aria-label={selectedLang === 'EN' ? `Practice ${item.title} in Chat` : `Practicar ${item.title} en Charla`}
                    className="relative block w-full aspect-square rounded-2xl overflow-hidden cursor-pointer shrink-0 border-0 p-0 bg-transparent focus:outline-none"
                  >
                    <LessonClassIcon
                      lessonId={item.originalAssignment?.lessonId || item.id}
                      imageUrl={uniqueCatalogIllustrationMap[item.id]}
                      title={item.title}
                      category={item.category}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  </button>

                  {/* Mini Progress Bar directly under picture (hidden in Completed section) */}
                  {activeTab !== 'completed' && (
                    <div
                      className="mt-2 flex items-center gap-2 w-full"
                      role="progressbar"
                      aria-valuenow={pctVal}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={selectedLang === 'EN' ? `Progress: ${pctVal}%` : `Progreso: ${pctVal}%`}
                      title={`${pctVal}%`}
                    >
                      <div className="flex-1 h-1.5 rounded-full bg-[#1F1A14]/15 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isCompleted || pctVal >= 100
                              ? 'bg-[#059669]'
                              : pctVal > 0
                              ? 'bg-[#FFFF00]'
                              : 'bg-[#EF4444]'
                          }`}
                          style={{ width: `${pctVal}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-medium text-[#1F1A14]/70 tabular-nums leading-none shrink-0">
                        {pctVal}%
                      </span>
                    </div>
                  )}

                  {/* 4. Lesson Name matching Pronunciación heading style & Description */}
                  <div className={`${activeTab !== 'completed' ? 'mt-1.5' : 'mt-2.5'} text-left`}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleItemActionClick(e, item);
                      }}
                      title={selectedLang === 'EN' ? `Practice ${item.title} in Chat` : `Practicar ${item.title} en el Chat`}
                      aria-label={selectedLang === 'EN' ? `Practice ${item.title} in Chat` : `Practicar ${item.title} en el Chat`}
                      className="group/title block text-left cursor-pointer border-0 outline-hidden ring-0 w-full"
                    >
                      <h5 className="text-[10pt] sm:text-[11.5pt] font-semibold text-neutral-900 font-sans tracking-tight leading-snug group-hover:text-blue-600 transition-colors line-clamp-2 text-left">
                        {item.title}
                      </h5>
                    </button>

                    {item.description && (
                      <p className="text-[11pt] sm:text-[11.4pt] text-black font-sans font-normal leading-tight text-left line-clamp-3 mt-1.5">
                        {item.description}
                      </p>
                    )}
                  </div>
                </div>
              </div>
                );
              })}
            </div>
            </div>
            )}

            {/* Bottom Pagination: Left-grouped borderless white circle arrows + Horizontally centered dark/white page dots */}
            {paginatedItems.length > 0 && totalPages > 1 && (
              <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-4 w-full">
                <div className="flex items-center gap-2 shrink-0 justify-self-start">
                  {currentCatalogPage > 1 && (
                    <button
                      type="button"
                      onClick={() => setCatalogPage(p => Math.max(1, Math.min(p, totalPages) - 1))}
                      aria-label={selectedLang === 'EN' ? 'Previous lessons' : 'Lecciones anteriores'}
                      title={selectedLang === 'EN' ? 'Previous lessons' : 'Lecciones anteriores'}
                        className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4 stroke-[2]" />
                      </button>
                    )}
                    {currentCatalogPage < totalPages && (
                      <button
                        type="button"
                        onClick={() => setCatalogPage(p => Math.min(totalPages, Math.min(p, totalPages) + 1))}
                        aria-label={selectedLang === 'EN' ? 'Next lessons' : 'Lecciones siguientes'}
                        title={selectedLang === 'EN' ? 'Next lessons' : 'Lecciones siguientes'}
                        className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4 stroke-[2]" />
                      </button>
                    )}
                  </div>

                  <div
                    className="flex items-center justify-center gap-2 justify-self-center"
                    role="tablist"
                    aria-label={selectedLang === 'EN' ? 'Lesson pages' : 'Páginas de lecciones'}
                  >
                    {Array.from({ length: totalPages }, (_, idx) => {
                      const pageNum = idx + 1;
                      const isActivePage = pageNum === currentCatalogPage;
                      return (
                        <button
                          key={pageNum}
                          type="button"
                          onClick={() => setCatalogPage(pageNum)}
                          aria-label={selectedLang === 'EN' ? `Go to page ${pageNum}` : `Ir a la página ${pageNum}`}
                          aria-current={isActivePage ? 'page' : undefined}
                          className={`w-2.5 h-2.5 rounded-full transition-colors cursor-pointer outline-none focus:outline-none ${
                            isActivePage
                              ? 'bg-blue-600'
                              : 'bg-white hover:bg-blue-600/40'
                          }`}
                        />
                      );
                    })}
                </div>

                <div aria-hidden="true" />
              </div>
            )}
          </div>
        )}
      </div>



      {/* Voyager Fundamentals Modal */}
      {selectedFundamentalsLesson && (
        <VoyagerFundamentalsModal
          lesson={selectedFundamentalsLesson}
          selectedLang={selectedLang}
          allLessons={VOYAGER_FUNDAMENTALS_LESSONS}
          onClose={() => setSelectedFundamentalsLesson(null)}
          onSelectLesson={(l) => setSelectedFundamentalsLesson(l)}
          onAskVoyager={onAskVoyager}
        />
      )}
    </div>
  );
};
