import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { SUGGESTIONS, IMMERSION_CURRICULUM } from '../constants';
import { NycSubwayMap } from './NycSubwayMap';
import { getAccessToken, auth, googleSignIn, logout, emailSignUp, emailSignIn, fetchServerAuthContext, getCachedServerAuthContext, subscribeServerAuthContext, ServerAuthContext } from '../services/firebaseAuth';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { saveUserProfile, saveOnboardingToFirestore, syncOrMigrateUserOnAuth, saveSavedChatsToFirestore, getSavedChatsFromFirestore, saveNavigationStateToFirestore, getNavigationStateFromFirestore, saveChatHistoryToFirestore, getChatHistoryFromFirestore, getLocalProfileCache, clearLocalProfileCache, type UserProfileData } from '../services/userProfileService';
import {
  buildSafeFirstGreeting,
  clearAllUserScopedClientStorage,
  extractVerifiedFirstName,
  readUidScopedArrayStorage,
  readUidScopedStorage,
  resolveVerifiedUserIdentity,
  sanitizeVerifiedName,
  writeUidScopedStorage,
  type VerifiedUserIdentity,
} from '../services/userIdentityService';
import {
  isReturningVoyagerUser,
  resolveContextDomainForLocation,
} from '../services/voyagerContextAwareness';
import { conversationMemory } from '../domain/ConversationMemory';
import { learningProfile } from '../domain/LearningProfile';
import { parseAndRenderEmojis } from './VoyagerEmoji';
import {
  VOYAGER_ASSISTANT_NAVIGATE_EVENT,
  VOYAGER_ASSISTANT_START_LESSON_EVENT,
  VOYAGER_QUESTIONNAIRE_ANSWER_EVENT,
  VoiceAssistantSection,
  type VoiceWelcomeQuestionnaireAnswerPayload,
} from '../domain/VoyagerVoiceAssistant';
import {
  type TeacherReferralAnswerValue,
  type WelcomeQuestionnaireState,
  type WelcomeQuestionnaireStep,
  applyStudentOnboardingAnswerToState,
  buildAvailabilityFlexibilityMessage,
  buildFriendlyInactivityPauseMessage,
  buildQuestionnaireLiveContextSummary,
  buildQuestionnaireProfilePayload,
  buildQuestionnaireStepPrompt,
  commitApprovedStepAnswer,
  createDemoOnboardingState,
  createInitialQuestionnaireState,
  buildPausedMinorProfilePayload,
  formatStudentScheduleSummary,
  formatWeeklyHoursLabel,
  getOptionLabel,
  OFFICIAL_WELCOME_MESSAGE_ES,
  PARENTAL_ADULT_GREETING_EN,
  PARENTAL_ADULT_GREETING_ES,
  PARENTAL_ADULT_SPOKEN_EXPLANATION_EN,
  PARENTAL_ADULT_SPOKEN_EXPLANATION_ES,
  PARENTAL_PRESENCE_REQUEST_EN,
  PARENTAL_PRESENCE_REQUEST_ES,
  type ParentalAuthorizationSubmissionInput,
  RESUME_CONVERSATION_LABEL_EN,
  RESUME_CONVERSATION_LABEL_ES,
  getOptionsForStep,
  isMinorAccountPendingParentalVerification,
  isMinorAge,
  isTrackAllowedForAge,
  isUniversityAllowedForAge,
  markParentalAdultPresent,
  matchCountryOfResidenceFromText,
  matchOptionFromText,
  parseAgeFromText,
  parseWeeklyHoursValue,
  pauseOnboardingAwaitingParent,
  rejectQuestionnaireReview,
  sanitizePersonalInterests,
  shouldAutoAssignStudentForAge,
  shouldStartWelcomeQuestionnaire,
  submitParentalAuthorizationForm,
} from '../domain/WelcomeQuestionnaire';
import type { DisconnectReason } from './useConversationSession';
import {
  applyVoiceAvailabilityToLocalStorage,
  type StudentScheduleWindow,
} from '../domain/WeeklyTimeManagement';
import { applyOnboardingPersonalizedCalendar } from '../domain/PersonalizedCalendarPlanner';
import {
  extractTeacherInviteFromLocation,
  lookupRegisteredTeacher,
  saveOnboardingTeacherReferral,
} from '../services/teacherReferralService';
import { WelcomeQuestionnaireCard } from './WelcomeQuestionnaireCard';

import { ProgressDashboard } from './ProgressDashboard';
import { RoadmapPanel } from './RoadmapPanel';
import { CertificatesPanel } from './CertificatesPanel';
import { MembershipPanel } from './MembershipPanel';
import { TeacherInsightsPanel } from './TeacherInsightsPanel';
import { SettingsPanel } from './SettingsPanel';
import { ShoppingPanel } from './ShoppingPanel';
import { AdminPanel } from './AdminPanel';
import { AdminChatPanel } from './AdminChatPanel';
import { EconomiaPanel } from './EconomiaPanel';
import { FinanciasPanel } from './FinanciasPanel';
import { UxPanel } from './UxPanel';
import { Civics128Panel } from './Civics128Panel';
import { EnglishAssessment, AssessmentScores } from './EnglishAssessment';
import { ChatInputBox } from './ChatInputBox';
import { PassportPerforatedId } from './PassportPerforatedId';
import { SavedChatSession } from './SavedChatsModal';
import { NavigationDrawer } from './NavigationDrawer';
import { ConversationsPage } from './ConversationsPage';
import { MyLessonsWorkspace } from './MyLessonsWorkspace';
import { SimulationScenariosWorkspace } from './SimulationScenariosWorkspace';
import { voyagerVoice } from '../services/voyagerVoiceService';
import { getSectionMetadata } from '../services/platformState';
import {
  FOUNDATIONAL_LESSON_IDS,
  isNonBillableLessonId,
  isNonBillablePrompt,
  buildDiscoverVoyagerWalkthroughPrompt,
} from '../services/voyagerAccessTracker';
import { UnifiedLessonDetailCard } from './UnifiedLessonDetailCard';
import {
  buildVoyagerLiveSystemSnapshot,
  computeLessonCircleMetrics,
  getMembershipPlanSpec,
  getStoredStudentAccount,
  normalizeMembershipPlan,
  NormalizedPlanId,
  VOYAGER_ECOSYSTEM_EVENT,
  VoyagerEcosystemEventDetail,
} from '../services/voyagerSystemContext';
import {
  useAdminRoleSim,
  AdminRoleSimProvider,
  resolvePassportRole,
  resolveRoleExperience,
  type PassportRole,
} from '../services/adminRoleSimProvider';
import { fetchUnifiedStudentAssignments, updateUnifiedAssignmentStatus, UnifiedAssignment, DEMO_ASSIGNMENTS } from '../services/teacherStudentService';
import { getMasterLessons } from '../data/masterLessonsData';
import { LessonClassIcon, getLessonIllustrationUrl } from './LessonClassIcon';
import { AuthModal } from './AuthModal';
import { AuthErrorNotification } from './AuthErrorNotification';
import { 
  checkEducationalEvidence, 
  evaluateLessonPerformance, 
  saveLessonEvaluationRecord, 
  getStoredAttemptsForLesson, 
  trackLessonProgression,
  generateEvaluationFeedback,
  LessonEvaluationRecord 
} from '../domain/LessonGradingSystem';
import voyagerRobot from '../assets/images/voyager_robot_1783082204380.png';
import { PointingHandIcon } from './PointingHandIcon';
import { AlertTriangle, Mic, MicOff, Plus, Compass, MapPin, Languages, Sparkles, Star, ArrowLeft, ArrowRight, Headphones, AudioLines, MessageSquare, User, Settings, Sliders, ShoppingBag, Globe, Apple, Home, Pause, Play, Square, Info, Shield, ShieldCheck, FileText, Copyright, Bot, Eye, EyeOff, ShoppingCart, Briefcase, BookOpen, Luggage, Rocket, Check, UserCheck, Presentation, MessageSquareText, Plane, Sprout, Flower, TreeDeciduous, GraduationCap, Award, Mail, Menu, X, Power, Clock, Timer, AlarmClock, Trophy, PartyPopper, Target, Volume2, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, CheckCircle2, HelpCircle, Send, RotateCw, RotateCcw, ThumbsUp, ThumbsDown, Moon, Sun, Copy, VolumeX, MessageSquarePlus, SendHorizontal, Bookmark, BookmarkCheck, Trash2, Maximize, Minimize, Zap, Activity, Keyboard, LogOut, LogIn, TrendingUp, UserPlus, Folder, FolderOpen, Pencil, CircleDollarSign, FileBadge, PieChart, Calendar } from 'lucide-react';
import { WarningExclamationIcon } from './WarningExclamationIcon';

import { ChatMessage, Lead, TravelDestination, PronunciationFeedbackEvent, ConversationEvent } from './LiveAgentTypes';
import { TRAVEL_PRESETS } from './TravelPresets';
import { translations, getTranslatedMessageText } from './Translations';
import { CONVERSATION_MODES, ConversationMode } from './ConversationModes';
import { useConversationEngine } from './useConversationEngine';
import { AudioDiagnosticPanel } from './AudioDiagnosticPanel';
import { ConversationModePolicy } from '../domain/ConversationModePolicy';
import { CivicsExamTracker } from '../domain/CivicsExamTracker';
import { CivicsProgressTracker, QuestionMasteryStatus } from '../domain/CivicsProgressTracker';
import { ALL_CIVICS_128_QUESTIONS } from '../data/civics128Data';

const modeDetails = [
 {
 id: 'ADAPTIVE',
 nameEs: 'Adaptivo',
 nameEn: 'Adaptive',
 statusEs: 'MODO ADAPTIVO',
 statusEn: 'ADAPTIVE MODE',
 descEs: 'Ajusta dinámicamente el idioma, velocidad y apoyo según tus respuestas.',
 descEn: 'Dynamically adapts language, speed, and scaffolding based on your responses.',
 icon: 'Zap',
 tagEs: 'Flexibilidad Total',
 tagEn: 'Flexible Support',
 bg: 'hover:bg-black/5'
 },
 {
 id: 'SPANISH',
 nameEs: 'Español',
 nameEn: 'Spanish',
 statusEs: 'MODO ESPAÑOL',
 statusEn: 'SPANISH MODE',
 descEs: 'Conversación puramente en español.',
 descEn: 'Conversation purely in Spanish.',
 icon: 'MessageSquare',
 tagEs: 'Español',
 tagEn: 'Spanish',
 bg: 'hover:bg-black/5'
 },
 {
 id: 'BILINGUAL',
 nameEs: 'Bilingüe',
 nameEn: 'Bilingual',
 statusEs: 'MODO BILINGÜE',
 statusEn: 'BILINGUAL MODE',
 descEs: 'Responde primero en español y luego repite en inglés.',
 descEn: 'Responds first in Spanish, then repeats in English.',
 icon: 'Sparkles',
 tagEs: 'Recomendado',
 tagEn: 'Recommended',
 bg: 'hover:bg-black/5'
 },
 {
 id: 'AMERICAN_ENGLISH',
 nameEs: 'Inglés',
 nameEn: 'English',
 statusEs: 'MODO INGLÉS',
 statusEn: 'ENGLISH MODE',
 descEs: 'Responde y conversa estrictamente en inglés.',
 descEn: 'Responds and converses strictly in English.',
 icon: 'Compass',
 tagEs: 'Práctica Avanzada',
 tagEn: 'Advanced Practice',
 bg: 'hover:bg-black/5'
 },
 {
 id: 'LIVE_TRANSLATOR',
 nameEs: 'Traductor',
 nameEn: 'Translator',
 statusEs: 'MODO TRADUCTOR',
 statusEn: 'TRANSLATOR MODE',
 descEs: 'Traduce instantáneamente entre inglés y español.',
 descEn: 'Translates instantly between English and Spanish.',
 icon: 'Languages',
 tagEs: 'Traducción en vivo',
 tagEn: 'Live translation',
 bg: 'hover:bg-black/5'
 }
];

const getModeExplanationText = (mode: ConversationMode, lang: 'EN' | 'ES'): string => {
 if (lang === 'EN') {
 switch (mode) {
 case 'SPANISH':
 return "Spanish Mode. We will converse strictly in Spanish.";
 case 'ADAPTIVE':
 return "Adaptive Mode. I will dynamically adjust my language, speed, and support based on your responses.";
 case 'BILINGUAL':
 return "Bilingual Mode. I will respond to you in Spanish and repeat my answer in English to help you learn.";
 case 'AMERICAN_ENGLISH':
 return "English Immersion Mode. We will speak strictly in English. This is perfect for advanced practice!";
 case 'LIVE_TRANSLATOR':
 return "Translator Mode. Speak in either English or Spanish, and I will translate it instantly for you.";
 default:
 return "";
 }
 } else {
 switch (mode) {
 case 'SPANISH':
 return "Modo Español. Conversaremos estrictamente en español.";
 case 'ADAPTIVE':
 return "Modo Adaptativo. Ajustaré dinámicamente mi idioma, velocidad y apoyo según la fluidez de tus respuestas.";
 case 'BILINGUAL':
 return "Modo Bilingüe. Combinaremos práctica de inglés americano con explicaciones claras en español para ayudarte a aprender.";
 case 'AMERICAN_ENGLISH':
 return "Modo de Inmersión en Inglés. Hablaremos estrictamente en inglés. ¡Es perfecto para una práctica avanzada!";
 case 'LIVE_TRANSLATOR':
 return "Modo Traductor. Habla en inglés o español, y yo lo traduciré instantáneamente para ti.";
 default:
 return "";
 }
 }
};

const sphereParticles = [
 { top: '15%', left: '32%', size: '1.5px', delay: '0s', duration: '1.2s' },
 { top: '18%', left: '68%', size: '2px', delay: '0.3s', duration: '1.5s' },
 { top: '28%', left: '22%', size: '1px', delay: '0.7s', duration: '1s' },
 { top: '22%', left: '48%', size: '2.5px', delay: '0.1s', duration: '1.8s' },
 { top: '32%', left: '78%', size: '1.5px', delay: '0.5s', duration: '1.3s' },
 { top: '42%', left: '18%', size: '2px', delay: '0.9s', duration: '1.6s' },
 { top: '38%', left: '46%', size: '1px', delay: '0.2s', duration: '1.1s' },
 { top: '48%', left: '62%', size: '2px', delay: '0.4s', duration: '1.4s' },
 { top: '52%', left: '28%', size: '1.5px', delay: '0.6s', duration: '1.2s' },
 { top: '58%', left: '82%', size: '1px', delay: '0.8s', duration: '1.7s' },
 { top: '68%', left: '22%', size: '2.5px', delay: '0.3s', duration: '1.9s' },
 { top: '62%', left: '52%', size: '1.5px', delay: '0s', duration: '1.3s' },
 { top: '72%', left: '72%', size: '2px', delay: '0.5s', duration: '1.5s' },
 { top: '78%', left: '38%', size: '1px', delay: '0.7s', duration: '1s' },
 { top: '72%', left: '18%', size: '1.5px', delay: '0.2s', duration: '1.2s' },
 { top: '82%', left: '58%', size: '2px', delay: '0.4s', duration: '1.4s' },
 
 // Extra dense particles for connected active state
 { top: '50%', left: '50%', size: '3px', delay: '0.1s', duration: '0.8s', connectedOnly: true },
 { top: '46%', left: '36%', size: '2px', delay: '0.5s', duration: '1.1s', connectedOnly: true },
 { top: '54%', left: '64%', size: '2.5px', delay: '0.2s', duration: '0.9s', connectedOnly: true },
 { top: '36%', left: '54%', size: '1.5px', delay: '0.7s', duration: '1.2s', connectedOnly: true },
 { top: '64%', left: '46%', size: '2px', delay: '0.3s', duration: '1s', connectedOnly: true },
 { top: '30%', left: '42%', size: '1px', delay: '0s', duration: '1.4s', connectedOnly: true },
 { top: '70%', left: '58%', size: '1.5px', delay: '0.6s', duration: '1.3s', connectedOnly: true },
 { top: '40%', left: '30%', size: '2px', delay: '0.8s', duration: '1.1s', connectedOnly: true },
 { top: '60%', left: '70%', size: '2.5px', delay: '0.4s', duration: '0.9s', connectedOnly: true },
 { top: '24%', left: '34%', size: '1px', delay: '0.5s', duration: '1.6s', connectedOnly: true },
 { top: '76%', left: '66%', size: '1.5px', delay: '0.1s', duration: '1.2s', connectedOnly: true },
];

const renderModeIcon = (iconName: string) => {
 switch (iconName) {
 case 'Zap':
 return <Zap className="w-5 h-5 text-amber-500" />;
 case 'Sparkles':
 return <Sparkles className="w-5 h-5 text-yellow-600" />;
 case 'Compass':
 case 'Languages':
 return <Languages className="w-5 h-5 text-emerald-600" />;
 case 'Headphones':
 return <Headphones className="w-5 h-5 text-purple-600" />;
 default:
 return <MessageSquare className="w-5 h-5 text-zinc-600" />;
 }
};

const countries = [
 { id: 'USA', nameEn: 'United States', nameEs: 'Estados Unidos' },
 { id: 'AR', nameEn: 'Argentina', nameEs: 'Argentina' },
 { id: 'BO', nameEn: 'Bolivia', nameEs: 'Bolivia' },
 { id: 'CL', nameEn: 'Chile', nameEs: 'Chile' },
 { id: 'CO', nameEn: 'Colombia', nameEs: 'Colombia' },
 { id: 'CR', nameEn: 'Costa Rica', nameEs: 'Costa Rica' },
 { id: 'CU', nameEn: 'Cuba', nameEs: 'Cuba' },
 { id: 'DO', nameEn: 'Dominican Republic', nameEs: 'República Dominicana' },
 { id: 'EC', nameEn: 'Ecuador', nameEs: 'Ecuador' },
 { id: 'SV', nameEn: 'El Salvador', nameEs: 'El Salvador' },
 { id: 'ES', nameEn: 'Spain', nameEs: 'España' },
 { id: 'GT', nameEn: 'Guatemala', nameEs: 'Guatemala' },
 { id: 'HN', nameEn: 'Honduras', nameEs: 'Honduras' },
 { id: 'MX', nameEn: 'Mexico', nameEs: 'México' },
 { id: 'NI', nameEn: 'Nicaragua', nameEs: 'Nicaragua' },
 { id: 'PA', nameEn: 'Panama', nameEs: 'Panamá' },
 { id: 'PY', nameEn: 'Paraguay', nameEs: 'Paraguay' },
 { id: 'PE', nameEn: 'Peru', nameEs: 'Perú' },
 { id: 'PR', nameEn: 'Puerto Rico', nameEs: 'Puerto Rico' },
 { id: 'UY', nameEn: 'Uruguay', nameEs: 'Uruguay' },
 { id: 'VE', nameEn: 'Venezuela', nameEs: 'Venezuela' }
];

export interface ActiveGuidedLessonState {
  id: string;
  title: string;
  category: string;
  level: string;
  estimatedMinutes: number;
  objective?: string;
  instructions?: string;
  subtitle?: string;
  whatItIs?: string;
  imageUrl?: string;
  assignedBy?: string;
  origin?: 'teacher' | 'voyager' | 'student';
  progressPercentage: number;
  assignmentId?: string;
  rawAssignment?: UnifiedAssignment;
  startedAt: string;
  accumulatedActiveSeconds?: number;
  lastGrade?: string;
  lastScore?: number;
}

interface CitizenshipCoachProps {
  selectedLang: 'EN' | 'ES';
  userVoiceTranscription?: string;
  chatMessages?: ChatMessage[];
  onAskVoyager: (prompt: string) => void;
  onOpenSimulator: () => void;
  activeMode?: 'guide' | 'bilingual' | 'english' | 'exam';
  onModeChange?: (mode: 'guide' | 'bilingual' | 'english' | 'exam') => void;
}
const CitizenshipCoach: React.FC<CitizenshipCoachProps> = ({ 
  selectedLang, 
  userVoiceTranscription, 
  chatMessages = [], 
  onAskVoyager, 
  onOpenSimulator,
  activeMode,
  onModeChange
}) => {
  const [internalMode, setInternalMode] = useState<'guide' | 'bilingual' | 'english' | 'exam'>('guide');
  const mode = activeMode !== undefined ? activeMode : internalMode;

  const [hasSeenComprendeOnboarding, setHasSeenComprendeOnboarding] = useState<boolean>(() => {
    try { return localStorage.getItem('voyager_onboarding_comprende_seen') === 'true'; } catch (e) { return false; }
  });
  const [hasSeenPracticaOnboarding, setHasSeenPracticaOnboarding] = useState<boolean>(() => {
    try { return localStorage.getItem('voyager_onboarding_practica_seen') === 'true'; } catch (e) { return false; }
  });

  const handleSubTabChange = (newMode: 'guide' | 'bilingual' | 'english' | 'exam', customExamFormat?: typeof examFormat) => {
    setInternalMode(newMode);
    if (onModeChange) onModeChange(newMode);
    setResult(null);
    try { localStorage.setItem('voyager_last_active_subtab', newMode); } catch (e) {}

    if (newMode === 'exam') {
      const targetFormat = customExamFormat || examFormat;
      startExamSimulation(targetFormat);
    }

    const activeQ = questions[index % Math.max(questions.length, 1)];
    const activeQInfo = activeQ ? {
      id: activeQ.id,
      questionEn: activeQ.questionEn,
      questionEs: activeQ.questionEs,
      indexOnScreen: index + 1,
      totalQuestions: questions.length
    } : undefined;

    if (newMode === 'bilingual') {
      if (!hasSeenComprendeOnboarding) {
        setHasSeenComprendeOnboarding(true);
        try { localStorage.setItem('voyager_onboarding_comprende_seen', 'true'); } catch (e) {}
        const qNumText = index > 0 ? `question #${index + 1}` : "the first question";
        const onboardingMsg = `Hi, I'm Officer Voyager. I'll be here while you prepare for your citizenship interview. In COMPRENDE, our goal is to understand each question—not just memorize the answer. You can stop me at any time and ask questions in English or Spanish. When you're ready, tap the voice icon to hear ${qNumText}.`;
        onAskVoyager(`[SYSTEM INSTRUCTION: As Officer Voyager, speak aloud and write in chat this exact initial onboarding greeting to the student: "${onboardingMsg}"]`);
      } else {
        const updatedPrompt = ConversationModePolicy.getCivicsSystemInstructions(selectedLang, newMode, activeQInfo);
        onAskVoyager(updatedPrompt);
      }
    } else if (newMode === 'english') {
      if (!hasSeenPracticaOnboarding) {
        setHasSeenPracticaOnboarding(true);
        try { localStorage.setItem('voyager_onboarding_practica_seen', 'true'); } catch (e) {}
        const onboardingMsg = "Welcome to PRACTICA. Now we're going to practice what you've learned. From this point forward, we'll work in English, just like you'll need to do during your citizenship interview.";
        onAskVoyager(`[SYSTEM INSTRUCTION: As Officer Voyager, speak aloud and write in chat this exact initial onboarding greeting to the student in English: "${onboardingMsg}"]`);
      } else {
        const updatedPrompt = ConversationModePolicy.getCivicsSystemInstructions(selectedLang, newMode, activeQInfo);
        onAskVoyager(updatedPrompt);
      }
    } else {
      const updatedPrompt = ConversationModePolicy.getCivicsSystemInstructions(selectedLang, newMode, activeQInfo);
      onAskVoyager(updatedPrompt);
    }
  };

  const prevActiveModeRef = useRef(activeMode);
  useEffect(() => {
    if (activeMode !== undefined && activeMode !== prevActiveModeRef.current) {
      prevActiveModeRef.current = activeMode;
      handleSubTabChange(activeMode);
    }
  }, [activeMode]);

  const [category, setCategory] = useState<'ALL' | 'AMERICAN_GOVERNMENT' | 'AMERICAN_HISTORY' | 'INTEGRATED_CIVICS'>(() => {
    try {
      const saved = localStorage.getItem('voyager_civics_flashcard_category');
      return (saved as any) || 'ALL';
    } catch (e) {
      return 'ALL';
    }
  });

  const [index, setIndex] = useState(() => {
    try {
      const saved = localStorage.getItem('voyager_civics_flashcard_index');
      return saved ? parseInt(saved, 10) || 0 : 0;
    } catch (e) {
      return 0;
    }
  });

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'KNOWN' | 'UNSURE' | 'REVIEW' | 'UNATTEMPTED'>('ALL');

  useEffect(() => {
    try {
      localStorage.setItem('voyager_civics_flashcard_index', String(index));
      localStorage.setItem('voyager_civics_flashcard_category', category);
    } catch (e) {}
  }, [index, category]);

  const [answer, setAnswer] = useState('');
  const [showAnswers, setShowAnswers] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [resultsByQuestion, setResultsByQuestion] = useState<Record<number, 'correct' | 'unsure' | 'review'>>({});

  // Sync mastery state with CivicsProgressTracker across all subtabs & modes
  useEffect(() => {
    const unsubscribe = CivicsProgressTracker.subscribe(data => {
      const mapped: Record<number, 'correct' | 'unsure' | 'review'> = {};
      Object.entries(data.questionStatus).forEach(([idStr, st]) => {
        const id = Number(idStr);
        if (st === 'known') mapped[id] = 'correct';
        else if (st === 'unsure') mapped[id] = 'unsure';
        else if (st === 'review') mapped[id] = 'review';
      });
      setResultsByQuestion(mapped);
    });
    return () => unsubscribe();
  }, []);
  const questionStartTimeRef = useRef<number>(Date.now());

  const questions = useMemo(() => {
    let list = category === 'ALL' ? ALL_CIVICS_128_QUESTIONS : ALL_CIVICS_128_QUESTIONS.filter(q => q.category === category);
    if (statusFilter === 'KNOWN') {
      list = list.filter(q => resultsByQuestion[q.id] === 'correct');
    } else if (statusFilter === 'UNSURE') {
      list = list.filter(q => resultsByQuestion[q.id] === 'unsure');
    } else if (statusFilter === 'REVIEW') {
      list = list.filter(q => resultsByQuestion[q.id] === 'review');
    } else if (statusFilter === 'UNATTEMPTED') {
      list = list.filter(q => !resultsByQuestion[q.id]);
    }
    return list;
  }, [category, statusFilter, resultsByQuestion]);

  const question = questions[index % Math.max(questions.length, 1)];

  // Exam state for "TOMA EXAMEN"
  const [examFormat, setExamFormat] = useState<'10_standard' | '20_extended' | '65_20' | 'Day 1' | 'Day 2' | 'Day 3' | 'Day 4' | 'Day 5' | 'Day 6' | 'personalized_review'>('10_standard');
  const [examStarted, setExamStarted] = useState(false);
  const [examQuestions, setExamQuestions] = useState<typeof ALL_CIVICS_128_QUESTIONS>([]);
  const [currentExamIndex, setCurrentExamIndex] = useState(0);
  const [examResponses, setExamResponses] = useState<Record<number, { isCorrect: boolean; userAnswer: string; question: (typeof ALL_CIVICS_128_QUESTIONS)[0] }>>({});
  const [examInputText, setExamInputText] = useState('');
  const [examIsListening, setExamIsListening] = useState(false);
  const [showExamAcceptedAnswers, setShowExamAcceptedAnswers] = useState(false);

  const isExamFinished = examStarted && examQuestions.length > 0 && Object.keys(examResponses).length >= examQuestions.length;
  const recordedExamRef = useRef<boolean>(false);

  useEffect(() => {
    if (isExamFinished && !recordedExamRef.current) {
      recordedExamRef.current = true;
      const responsesList = Object.values(examResponses) as Array<{ isCorrect: boolean; question: typeof ALL_CIVICS_128_QUESTIONS[0] }>;
      const correctCount = responsesList.filter(r => r?.isCorrect).length;
      const incorrectCount = responsesList.filter(r => r && !r.isCorrect).length;

      // Update CivicsProgressTracker question status dictionary
      const updates: Record<number, QuestionMasteryStatus> = {};
      responsesList.forEach(r => {
        if (r?.question) {
          updates[r.question.id] = r.isCorrect ? 'known' : 'review';
        }
      });

      const activeDay = (examFormat.startsWith('Day ') ? examFormat : 'Day 1') as any;
      CivicsProgressTracker.recordDaySession(
        activeDay,
        correctCount,
        0,
        incorrectCount,
        examQuestions.length,
        updates
      );
      CivicsExamTracker.recordExam(examFormat as any, correctCount, examQuestions.length);
    } else if (!isExamFinished) {
      recordedExamRef.current = false;
    }
  }, [isExamFinished, examResponses, examFormat, examQuestions]);

  const startExamSimulation = (format: typeof examFormat = examFormat) => {
    let pool = [...ALL_CIVICS_128_QUESTIONS];
    if (format === '65_20') {
      pool = ALL_CIVICS_128_QUESTIONS.filter(q => q.isExemption65_20);
      if (pool.length === 0) pool = ALL_CIVICS_128_QUESTIONS.slice(0, 20);
    } else if (format.startsWith('Day ')) {
      pool = ALL_CIVICS_128_QUESTIONS.filter(q => q.daySection === format);
    } else if (format === 'personalized_review') {
      pool = CivicsProgressTracker.getQuestionsForPersonalizedReview();
      if (pool.length === 0) pool = ALL_CIVICS_128_QUESTIONS;
    }

    const count = (format.startsWith('Day ') || format === 'personalized_review') ? pool.length : (format === '20_extended' ? 20 : 10);
    const selectedList = (format.startsWith('Day ') || format === 'personalized_review') ? pool : [...pool].sort(() => 0.5 - Math.random()).slice(0, count);

    setExamQuestions(selectedList);
    setCurrentExamIndex(0);
    setExamResponses({});
    setExamInputText('');
    setExamStarted(true);
    setShowExamAcceptedAnswers(false);

    if (selectedList[0]) {
      const q = selectedList[0];
      const startPrompt = selectedLang === 'ES'
        ? `[INSTRUCCIÓN DE SISTEMA: Como Officer Voyager, inicia el simulacro de entrevista cívica de USCIS (${format}). Saluda formalmente en 1 frase corta y haz la primera pregunta en inglés claro: "${q.questionEn}".]`
        : `[SYSTEM INSTRUCTION: As Officer Voyager, begin the official USCIS Civics oral simulation (${format}). Give a 1-sentence formal greeting as a USCIS officer and ask question #1 clearly in English: "${q.questionEn}".]`;
      onAskVoyager(startPrompt);
    }
  };

  const handleEvaluateExamAnswer = (userAns: string) => {
    const currentQ = examQuestions[currentExamIndex];
    if (!currentQ) return;
    const clean = userAns.trim().toLowerCase().replace(/[.,/#!$%^&*;:{}=\-_`~()?]/g, '');
    if (!clean) return;

    const isMatch = currentQ.answersEn.some(a => {
      const target = a.toLowerCase().replace(/[.,/#!$%^&*;:{}=\-_`~()?]/g, '');
      return clean === target || target.includes(clean) || clean.includes(target);
    });

    const isClose = isMatch || currentQ.answersEn.some(a => {
      const words = clean.split(/\s+/).filter(w => w.length > 2);
      const aWords = a.toLowerCase().split(/\s+/);
      return words.filter(w => aWords.includes(w)).length >= Math.min(2, words.length);
    });

    const isCorrect = isMatch || isClose;

    // Update Live Progress Tracker
    CivicsProgressTracker.setQuestionStatus(currentQ.id, isCorrect ? 'known' : 'review');

    setExamResponses(prev => ({
      ...prev,
      [currentExamIndex]: {
        isCorrect,
        userAnswer: userAns.trim(),
        question: currentQ
      }
    }));

    const feedbackPrompt = isCorrect
      ? (selectedLang === 'ES'
          ? `[INSTRUCCIÓN DE SISTEMA: El usuario respondió: "${userAns}". Es correcto para la pregunta: "${currentQ.questionEn}". Como Officer Voyager, di en voz alta en inglés: "That is correct!" o "Correct!" y una breve confirmación.]`
          : `[SYSTEM INSTRUCTION: The candidate answered: "${userAns}". This is correct for: "${currentQ.questionEn}". As Officer Voyager, say aloud: "That is correct!" or "Correct!" with brief positive feedback.]`)
      : (selectedLang === 'ES'
          ? `[INSTRUCCIÓN DE SISTEMA: El usuario respondió: "${userAns}". La respuesta esperada para "${currentQ.questionEn}" es: "${currentQ.answersEn[0]}". Como Officer Voyager, di en voz alta en inglés: "Not quite. The correct answer is: ${currentQ.answersEn[0]}." de forma amable y profesional.]`
          : `[SYSTEM INSTRUCTION: The candidate answered: "${userAns}". The acceptable answer for "${currentQ.questionEn}" is: "${currentQ.answersEn[0]}". As Officer Voyager, say aloud: "Not quite. The correct answer is: ${currentQ.answersEn[0]}." professionally.]`);
    onAskVoyager(feedbackPrompt);
  };

  const handleNextExamQuestion = () => {
    if (currentExamIndex + 1 < examQuestions.length) {
      const nextIdx = currentExamIndex + 1;
      setCurrentExamIndex(nextIdx);
      setExamInputText('');
      setShowExamAcceptedAnswers(false);
      const nextQ = examQuestions[nextIdx];
      if (nextQ) {
        const prompt = `[SYSTEM INSTRUCTION: As Officer Voyager in the oral exam simulation, ask question #${nextIdx + 1} clearly in English: "${nextQ.questionEn}".]`;
        onAskVoyager(prompt);
      }
    }
  };

  // Calculator state for Guide
  const [calcAge, setCalcAge] = useState<'under50' | '50_54' | '55_64' | '65plus'>('under50');
  const [calcYearsGC, setCalcYearsGC] = useState<'under15' | '15_19' | '20plus'>('under15');

  const calcResult = useMemo(() => {
    if (calcAge === '65plus' && calcYearsGC === '20plus') {
      return {
        type: '65_20',
        titleEn: '65/20 Special Consideration Exemption',
        titleEs: 'Exención Especial de Consideración 65/20',
        descEn: 'You qualify for the 65/20 Special Consideration! You only study 20 specially designated questions (marked with *). During the interview, you are asked 10 questions and must answer 6 correctly. You may also take the exam in your native language using an interpreter.',
        descEs: '¡Calificas para la Consideración Especial 65/20! Solo debes estudiar 20 preguntas seleccionadas (marcadas con *). En la entrevista te realizarán 10 preguntas y necesitarás 6 correctas. Además, puedes presentar la prueba en tu idioma natal con un intérprete.',
        badgeEn: 'Special 20-Question Exam + Native Language Option',
        badgeEs: 'Examen de 20 Preguntas + Opción de Idioma Natal'
      };
    }
    if (calcAge === '55_64' && calcYearsGC === '15_19') {
      return {
        type: '55_15',
        titleEn: '55/15 Native Language Exception',
        titleEs: 'Excepción de Idioma Natal 55/15',
        descEn: 'You are exempt from the English language requirement! You take the standard Civics test in your native language with an interpreter. You study the standard question set.',
        descEs: '¡Estás exento del requisito de idioma inglés! Presentas el examen estándar de Cívica en tu idioma natal con intérprete.',
        badgeEn: 'Native Language Civics Test (With Interpreter)',
        badgeEs: 'Examen de Cívica en tu Idioma Natal (Con Intérprete)'
      };
    }
    if (calcAge === '50_54' && calcYearsGC === '20plus') {
      return {
        type: '50_20',
        titleEn: '50/20 Native Language Exception',
        titleEs: 'Excepción de Idioma Natal 50/20',
        descEn: 'You are exempt from the English language requirement! You take the standard Civics test in your native language with an interpreter.',
        descEs: '¡Estás exento del requisito de idioma inglés! Presentas el examen estándar de Cívica en tu idioma natal con intérprete.',
        badgeEn: 'Native Language Civics Test (With Interpreter)',
        badgeEs: 'Examen de Cívica en tu Idioma Natal (Con Intérprete)'
      };
    }
    if (calcAge === '65plus' && calcYearsGC === '15_19') {
      return {
        type: '55_15',
        titleEn: '55/15 Native Language Exception',
        titleEs: 'Excepción de Idioma Natal 55/15',
        descEn: 'You are exempt from the English language requirement! You take the standard Civics test in your native language with an interpreter.',
        descEs: '¡Estás exento del requisito de idioma inglés! Presentas el examen estándar de Cívica en tu idioma natal con intérprete.',
        badgeEn: 'Native Language Civics Test (With Interpreter)',
        badgeEs: 'Examen de Cívica en tu Idioma Natal (Con Intérprete)'
      };
    }
    return {
      type: 'standard',
      titleEn: 'Standard Naturalization Civics Test',
      titleEs: 'Examen Estándar de Cívica y Requisito de Inglés',
      descEn: 'You take the standard Naturalization Civics test and English test (Speaking, Reading, Writing). You study the full question bank.',
      descEs: 'Debes presentar el examen estándar de Cívica junto a la prueba de inglés (Hablar, Leer, Escribir). Debes estudiar el banco de preguntas completo.',
      badgeEn: 'Standard Exam (English + Civics)',
      badgeEs: 'Examen Estándar (Inglés + Cívica)'
    };
  }, [calcAge, calcYearsGC]);

  const result = question ? (resultsByQuestion[question.id] || null) : null;
  const setResult = (res: 'correct' | 'unsure' | 'review' | null) => {
    if (!question) return;
    if (res === 'correct') {
      CivicsProgressTracker.setQuestionStatus(question.id, 'known');
    } else if (res === 'unsure') {
      CivicsProgressTracker.setQuestionStatus(question.id, 'unsure');
    } else if (res === 'review') {
      CivicsProgressTracker.setQuestionStatus(question.id, 'review');
    } else {
      CivicsProgressTracker.setQuestionStatus(question.id, null);
    }
  };

  const scheduleAutoAdvance = useCallback(() => {
    if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
    autoAdvanceTimerRef.current = setTimeout(() => {
      setIndex(current => (current + 1) % Math.max(questions.length, 1));
      setAnswer('');
      setShowAnswers(false);
    }, 6500);
  }, [questions.length]);

  useEffect(() => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, [index, autoAdvance]);

  const bilingual = mode === 'bilingual';
  const lastQuestionPromptRef = useRef<string | null>(null);

  useEffect(() => {
    if (mode === 'guide' || !question) return;
    questionStartTimeRef.current = Date.now();
  }, [question?.id, mode]);

  const lastProcessedTranscriptRef = useRef<string>('');

  useEffect(() => {
    questionStartTimeRef.current = Date.now();
    lastProcessedTranscriptRef.current = userVoiceTranscription || '';
  }, [question?.id]);

  // Listen to Voyager's responses in chat to detect if Voyager evaluated the answer as correct
  useEffect(() => {
    if (!question || !chatMessages || chatMessages.length === 0) return;
    const latest = chatMessages[chatMessages.length - 1];
    if (latest && latest.sender === 'splash' && latest.timeMs >= questionStartTimeRef.current) {
      const text = latest.text.toLowerCase();
      const isNegative = /\b(not correct|no es correcto|incorrecto|incorrect|wrong|no acertaste|falso|intenta de nuevo|try again|not quite|sorry|isn't correct|is not correct|no es esa|no es la respuesta|correct answer is|not right)\b/i.test(text);
      const isPartial = /\b(partially|parcialmente|casi|almost|dudoso|unsure|cerca|close|incomplete|incompleto)\b/i.test(text);
      const isPositive = /\b(correct|correcto|that['’]s correct|that is correct|that's right|that is right|exacto|muy bien|excellent|excelente|perfecto|well done|good job|great job|you got it|así es|acertaste|es correcto)\b/i.test(text);

      if (isNegative) {
        CivicsProgressTracker.setQuestionStatus(question.id, 'review');
        if (autoAdvance) scheduleAutoAdvance();
      } else if (isPartial) {
        CivicsProgressTracker.setQuestionStatus(question.id, 'unsure');
        if (autoAdvance) scheduleAutoAdvance();
      } else if (isPositive) {
        CivicsProgressTracker.setQuestionStatus(question.id, 'known');
        if (autoAdvance) scheduleAutoAdvance();
      }
    }
  }, [chatMessages, question?.id, autoAdvance, scheduleAutoAdvance]);

  // Evaluate user voice transcription directly if user spoke a matching correct answer
  useEffect(() => {
    if (!question || !userVoiceTranscription) return;
    if (userVoiceTranscription === lastProcessedTranscriptRef.current) return;
    lastProcessedTranscriptRef.current = userVoiceTranscription;

    const clean = userVoiceTranscription.trim().toLowerCase().replace(/[.,/#!$%^&*;:{}=\-_`~()?]/g, '');
    if (clean.length < 3) return;
    const isMatch = question.answersEn.some(a => {
      const target = a.toLowerCase().replace(/[.,/#!$%^&*;:{}=\-_`~()?]/g, '');
      return clean.includes(target) || target.includes(clean);
    }) || (question.answersEs && question.answersEs.some(a => {
      const target = a.toLowerCase().replace(/[.,/#!$%^&*;:{}=\-_`~()?]/g, '');
      return clean.includes(target) || target.includes(clean);
    }));

    if (isMatch) {
      CivicsProgressTracker.setQuestionStatus(question.id, 'known');
      if (autoAdvance) scheduleAutoAdvance();
    }
  }, [userVoiceTranscription, question, autoAdvance, scheduleAutoAdvance]);

  const chooseCategory = (value: typeof category) => { setCategory(value); setIndex(0); setShowAnswers(false); };
  const prev = () => {
    if (!questions || questions.length === 0) return;
    const prevIdx = (index - 1 + questions.length) % questions.length;
    setIndex(prevIdx);
    setAnswer('');
    setShowAnswers(false);

    const prevQ = questions[prevIdx];
    if (prevQ && onAskVoyager) {
      const prompt = (mode === 'english')
        ? '[SYSTEM INSTRUCTION: You are Officer Voyager in PRÁCTICA mode. Read Question #' + prevQ.id + ': "' + prevQ.questionEn + '" clearly in American English. Focus purely on helping the applicant pass the USCIS exam.]'
        : '[SYSTEM INSTRUCTION: You are Officer Voyager in COMPRENDE mode. Read Question #' + prevQ.id + ': "' + prevQ.questionEn + '" clearly in American English. Primary purpose: help the applicant understand the concept and anchor the official answer to PASS THE TEST.]';
      onAskVoyager(prompt);
    }
  };

  const next = () => {
    if (!questions || questions.length === 0) return;
    const nextIdx = (index + 1) % questions.length;
    setIndex(nextIdx);
    setAnswer('');
    setShowAnswers(false);

    const nextQ = questions[nextIdx];
    if (nextQ && onAskVoyager) {
      const prompt = (mode === 'english')
        ? '[SYSTEM INSTRUCTION: You are Officer Voyager in PRÁCTICA mode. Read Question #' + nextQ.id + ': "' + nextQ.questionEn + '" clearly in American English. Focus purely on helping the applicant pass the USCIS exam.]'
        : '[SYSTEM INSTRUCTION: You are Officer Voyager in COMPRENDE mode. Read Question #' + nextQ.id + ': "' + nextQ.questionEn + '" clearly in American English. Primary purpose: help the applicant understand the concept and anchor the official answer to PASS THE TEST.]';
      onAskVoyager(prompt);
    }
  };

  const cycleResult = () => {
    setResult(
      !result ? 'correct' :
      result === 'correct' ? 'unsure' :
      result === 'unsure' ? 'review' :
      null
    );
  };

  const handleReadAnswer = () => {
    if (!question) return;
    const prompt = (mode === 'english')
      ? '[SYSTEM INSTRUCTION: You are Officer Voyager in PRÁCTICA mode. Speak in clear American English. Read the official acceptable answer(s) to question #' + question.id + ': "' + question.questionEn + '". The acceptable answer(s) are: ' + question.answersEn.join(', ') + '.]'
      : '[SYSTEM INSTRUCTION: You are Officer Voyager in COMPRENDE mode. Read the correct answer(s) to question #' + question.id + ': "' + question.questionEn + '". The acceptable answer(s) are: ' + question.answersEn.join(', ') + '. Say the correct answer in clear American English first, then briefly explain the Spanish meaning: "' + (question.answersEs ? question.answersEs.join(', ') : '') + '".]';
    onAskVoyager(prompt);
  };

  const handleReadExplanation = () => {
    if (!question) return;
    const contextStr = question.contextEn ? ` Historical context: "${question.contextEn}".` : '';
    const prompt = (mode === 'english')
      ? '[SYSTEM INSTRUCTION: You are Officer Voyager in PRÁCTICA mode. Explain Civics Question #' + question.id + ': "' + question.questionEn + '". Official answers: ' + question.answersEn.join(', ') + '.' + contextStr + ' STRICT BREVITY MANDATE: Keep your explanation to 1-2 short sentences maximum in clear American English to help them pass the test.]'
      : '[SYSTEM INSTRUCTION: You are Officer Voyager in COMPRENDE mode. Explain Civics Question #' + question.id + ': "' + question.questionEn + '". Official answers: ' + question.answersEn.join(', ') + '.' + contextStr + ' STRICT BREVITY MANDATE: Keep your explanation under 2 short sentences total. Explain the core concept simply, anchor the official USCIS answer to PASS THE TEST, and assist the student.]';
    onAskVoyager(prompt);
  };

  const bulletColorClass = 
    result === 'correct' ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]' :
    result === 'unsure' ? 'bg-amber-400' :
    result === 'review' ? 'bg-rose-500' :
    'bg-black shadow-xs';

  const handleExplainCitizenshipSection = () => {
    const prompt = selectedLang === 'EN'
      ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager (Officer Voyager), speak warmly and concisely in American English (2 sentences max):
Explain the Citizenship section: students can identify their USCIS Civics exam type in the Guide tab, study with bilingual explanations in Comprende, practice in English in Practica, and take an oral exam simulation in Examen.`
      : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager (pronunciando siempre "Voyager" en inglés estadounidense "VOY-uh-jer"), habla de forma cálida y breve en español (máximo 2 oraciones):
Explica esta sección de Ciudadanía: aquí pueden identificar qué examen de USCIS les corresponde en Guía, estudiar conceptos bilingües en Comprende, practicar en inglés en Practica y hacer un simulacro oral en Examen.`;
    onAskVoyager(prompt);
  };

  const citizenshipTabs = [
    { id: 'guide' as const, label: selectedLang === 'EN' ? 'Guide' : 'Guía' },
    { id: 'bilingual' as const, label: selectedLang === 'EN' ? 'Understand' : 'Comprende' },
    { id: 'english' as const, label: selectedLang === 'EN' ? 'Practice' : 'Practica' },
    { id: 'exam' as const, label: selectedLang === 'EN' ? 'Exam' : 'Examen' },
  ];

  return (
    <div className="flex-grow min-h-0 overflow-y-auto bg-white px-4 sm:px-6 md:px-8 py-4 sm:py-6 flex flex-col relative font-sans">
      <div className="mx-auto max-w-4xl w-full space-y-5 pb-6">
        {/* Style A Header matching MI PERFIL */}
        <div className="text-left">
          <h2 className="text-sm sm:text-[15.5px] font-bold tracking-wider text-neutral-900 font-sans uppercase text-left">
            <button
              type="button"
              onClick={handleExplainCitizenshipSection}
              title={selectedLang === 'EN' ? 'Click to hear Voyager explain Citizenship' : 'Haz clic para escuchar a Voyager explicar Ciudadanía'}
              aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain Citizenship' : 'Haz clic para escuchar a Voyager explicar Ciudadanía'}
              className="group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none"
            >
              <Volume2 className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 text-current" />
              <span>{selectedLang === 'EN' ? 'Citizenship' : 'Ciudadanía'}</span>
            </button>
          </h2>
          <p className="mt-1 text-[11.5pt] sm:text-[12pt] font-normal not-italic text-neutral-700 font-sans leading-relaxed text-left">
            {selectedLang === 'EN'
              ? 'Identify your USCIS Naturalization Civics exam format, study all 128 official questions step by step, and practice with Officer Voyager.'
              : 'Identifica qué examen de Cívica para la Naturalización de USCIS te corresponde, estudia las 128 preguntas oficiales paso a paso y practica con Officer Voyager.'}
          </p>
        </div>

        {/* Connected Folder Tabs matching MI PERFIL Index Card */}
        <div className="w-full min-w-0">
          <div className="w-full flex items-end relative pt-1 px-[14px] sm:px-[15px] z-10 overflow-x-auto sm:overflow-visible max-w-full no-scrollbar">
            <div className="flex items-end gap-1.5 sm:gap-2 relative max-w-full">
              {citizenshipTabs.map((tab) => {
                const isActive = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSubTabChange(tab.id)}
                    className={`group relative px-3.5 sm:px-5 text-[12px] sm:text-[13px] font-sans rounded-t-[10px] sm:rounded-t-[12px] whitespace-nowrap cursor-pointer transition-colors outline-none focus:outline-none ${
                      isActive
                        ? 'bg-[var(--index-card-bg)] text-neutral-900 font-bold z-20 -mb-[2px] pt-2 sm:pt-2.5 pb-[10px] sm:pb-[11px]'
                        : 'bg-neutral-200/70 text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200 font-medium z-10 py-1.5 sm:py-2 mb-0'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Index Card Container matching MI PERFIL */}
          <div className="w-full rounded-[20px] sm:rounded-[22px] bg-[var(--index-card-bg)] p-4 sm:p-5 space-y-4">
            {/* MODE: GUIDE / GUÍA */}
            {mode === 'guide' && (
              <div className="w-full space-y-4 animate-fadeIn">
                {/* White Inner Card 1: Interactive Exam Finder */}
                <div className="bg-white rounded-[16px] sm:rounded-[18px] p-4 sm:p-6 space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 text-left">
                      <h3 className="text-[13.5px] sm:text-[15px] font-bold tracking-wide uppercase text-neutral-900">
                        <button
                          type="button"
                          onClick={() => {
                            const prompt = selectedLang === 'ES'
                              ? `[INSTRUCCIÓN DE SISTEMA: Como Officer Voyager (pronunciando "Voyager" en inglés estadounidense), explica verbalmente el resultado de calificación de cívica en voz alta de manera clara y motivadora: "${calcResult.titleEs}. ${calcResult.descEs}"]`
                              : `[SYSTEM INSTRUCTION: As Officer Voyager, speak the civics qualification result out loud in clear, encouraging English: "${calcResult.titleEn}. ${calcResult.descEn}"]`;
                            onAskVoyager(prompt);
                          }}
                          title={selectedLang === 'EN' ? 'Listen to Result with Voyager' : 'Escuchar Resultado con Voyager'}
                          className="group inline-flex items-center gap-2 text-left uppercase tracking-wide cursor-pointer hover:text-blue-600 transition-colors"
                        >
                          <Volume2 className="w-4 h-4 shrink-0 stroke-[2.2] transition-transform group-hover:scale-110" />
                          <span>{selectedLang === 'EN' ? 'Interactive Exam Finder' : 'Calculadora Interactiva de Examen'}</span>
                        </button>
                      </h3>
                      <p className="text-[11pt] font-normal text-neutral-700 leading-relaxed">
                        {selectedLang === 'EN'
                          ? 'Select your current age and years as a permanent resident to confirm which exam format applies to you.'
                          : 'Selecciona tu edad actual y años de residencia permanente para consultar qué modalidad de examen te corresponde.'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Step 1: Age */}
                    <div className="bg-[#F7F3EC] p-4 rounded-[14px] space-y-2.5 text-left">
                      <label className="text-[11px] font-bold text-neutral-700 uppercase tracking-wider block">
                        {selectedLang === 'EN' ? '1. Your Current Age' : '1. Tu edad actual'}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { id: 'under50', labelEn: '< 50 yrs', labelEs: '< 50 años' },
                          { id: '50_54', labelEn: '50 - 54 yrs', labelEs: '50 - 54 años' },
                          { id: '55_64', labelEn: '55 - 64 yrs', labelEs: '55 - 64 años' },
                          { id: '65plus', labelEn: '65+ yrs', labelEs: '65+ años' },
                        ].map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setCalcAge(item.id as any)}
                            className={`px-3 py-2 text-xs sm:text-[13px] font-medium rounded-xl transition-colors cursor-pointer border ${
                              calcAge === item.id
                                ? 'bg-black text-white border-black font-semibold'
                                : 'bg-white text-black border-black/25 hover:border-black'
                            }`}
                          >
                            {selectedLang === 'EN' ? item.labelEn : item.labelEs}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Step 2: Years as Permanent Resident */}
                    <div className="bg-[#F7F3EC] p-4 rounded-[14px] space-y-2.5 text-left">
                      <label className="text-[11px] font-bold text-neutral-700 uppercase tracking-wider block">
                        {selectedLang === 'EN' ? '2. Years as Permanent Resident' : '2. Años con residencia permanente'}
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { id: 'under15', labelEn: '< 15 yrs', labelEs: '< 15 años' },
                          { id: '15_19', labelEn: '15 - 19 yrs', labelEs: '15 - 19 años' },
                          { id: '20plus', labelEn: '20+ yrs', labelEs: '20+ años' },
                        ].map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setCalcYearsGC(item.id as any)}
                            className={`px-2 py-2 text-xs sm:text-[13px] font-medium rounded-xl transition-colors cursor-pointer border text-center ${
                              calcYearsGC === item.id
                                ? 'bg-black text-white border-black font-semibold'
                                : 'bg-white text-black border-black/25 hover:border-black'
                            }`}
                          >
                            {selectedLang === 'EN' ? item.labelEn : item.labelEs}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Clean Result Block */}
                  <div className="bg-[#F7F3EC] rounded-[14px] p-4 sm:p-5 space-y-2.5 text-left">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                      {selectedLang === 'EN' ? calcResult.badgeEn : calcResult.badgeEs}
                    </div>
                    <h4 className="text-base sm:text-[17px] font-bold text-neutral-900">
                      {selectedLang === 'EN' ? calcResult.titleEn : calcResult.titleEs}
                    </h4>
                    <p className="text-[11pt] text-neutral-700 leading-relaxed font-normal">
                      {selectedLang === 'EN' ? calcResult.descEn : calcResult.descEs}
                    </p>

                    <div className="pt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSubTabChange('bilingual')}
                        className="px-4 py-2 bg-black hover:bg-blue-600 text-white text-xs sm:text-[13px] font-medium rounded-full transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <span>{selectedLang === 'EN' ? 'Start Comprende' : 'Iniciar Comprende'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSubTabChange('english')}
                        className="px-4 py-2 bg-white hover:bg-black hover:text-white text-black border border-black text-xs sm:text-[13px] font-medium rounded-full transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <span>{selectedLang === 'EN' ? 'Start Practica' : 'Practicar en inglés'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSubTabChange('exam', calcResult.type === '65_20' ? '65_20' : '10_standard')}
                        className="px-4 py-2 bg-white hover:bg-black hover:text-white text-black border border-black text-xs sm:text-[13px] font-medium rounded-full transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <span>{selectedLang === 'EN' ? 'Simulated Exam' : 'Simular examen'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* White Inner Card 2: USCIS Versions & Exemptions */}
                <div className="bg-white rounded-[16px] sm:rounded-[18px] p-4 sm:p-6 space-y-4 text-left">
                  <h3 className="text-[13.5px] sm:text-[15px] font-bold tracking-wide uppercase text-neutral-900">
                    {selectedLang === 'EN' ? 'USCIS Civics Test Versions & Exemptions' : 'Versiones del examen y excepciones de USCIS'}
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="bg-[#F7F3EC] rounded-[14px] p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                        <span>{selectedLang === 'EN' ? '128 Questions' : '128 Preguntas'}</span>
                        <span>M-1778</span>
                      </div>
                      <h4 className="font-bold text-neutral-900 text-sm sm:text-[15px]">
                        {selectedLang === 'EN' ? '128 Civics Questions Bank' : 'Banco de 128 Preguntas Cívicas'}
                      </h4>
                      <p className="text-xs sm:text-[13.5px] font-normal text-neutral-700 leading-relaxed">
                        {selectedLang === 'EN'
                          ? 'The expanded bank covering American Government, American History, and Integrated Civics in full depth.'
                          : 'El banco integral ampliado que abarca Gobierno Estadounidense, Historia de EE.UU. y Cívica Integrada a profundidad.'}
                      </p>
                    </div>

                    <div className="bg-[#F7F3EC] rounded-[14px] p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                        <span>65 / 20</span>
                        <span>{selectedLang === 'EN' ? '20 Questions' : '20 Preguntas'}</span>
                      </div>
                      <h4 className="font-bold text-neutral-900 text-sm sm:text-[15px]">
                        {selectedLang === 'EN' ? '65/20 Special Consideration' : 'Exención Especial 65/20'}
                      </h4>
                      <p className="text-xs sm:text-[13.5px] font-normal text-neutral-700 leading-relaxed">
                        {selectedLang === 'EN'
                          ? 'For applicants 65+ years old with 20+ years of Green Card. You only study 20 designated questions with interpreter option.'
                          : 'Para solicitantes de 65+ años con 20+ años de residencia. Solo estudias 20 preguntas seleccionadas y puedes usar intérprete.'}
                      </p>
                    </div>
                  </div>

                  <div className="pt-1 flex justify-start">
                    <button
                      type="button"
                      onClick={() => {
                        const prompt = selectedLang === 'ES'
                          ? '[INSTRUCCIÓN DE SISTEMA: Como Officer Voyager (pronunciando "Voyager" en inglés estadounidense), saluda al usuario amablemente en singular y explícale con total claridad qué tipo de examen de cívica le corresponde según su edad y años con Green Card.]'
                          : '[SYSTEM INSTRUCTION: As Officer Voyager, warmly explain in detail which USCIS civics exam applies to the user based on their age and permanent residency.]';
                        onAskVoyager(prompt);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-black bg-white hover:bg-black hover:text-white text-black text-xs sm:text-[13px] font-medium transition-colors cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5 shrink-0 stroke-[2.2]" />
                      <span>{selectedLang === 'EN' ? 'Ask Voyager about your specific case' : 'Consultar a Voyager sobre tu caso específico'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* MODE: BILINGUAL (COMPRENDE) OR ENGLISH (PRACTICA) */}
            {(mode === 'bilingual' || mode === 'english') && question && (
              <div className="space-y-3 relative animate-fadeIn">
                <div className="rounded-[16px] sm:rounded-[18px] bg-white p-5 sm:p-7 space-y-5 relative">
                  {/* Top Row: Mastery Dots & Question Counter */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setResult(null)}
                        title={selectedLang === 'EN' ? 'Unclassified / Reset' : 'Sin clasificar / Reiniciar'}
                        className="p-1 bg-transparent border-0 cursor-pointer active:scale-95 flex items-center justify-center"
                      >
                        <span className={`w-3 h-3 rounded-full inline-block transition-all ${result === null ? 'bg-slate-900 ring-2 ring-slate-400 scale-125' : 'bg-slate-900 hover:scale-110'}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setResult(result === 'correct' ? null : 'correct')}
                        title={selectedLang === 'EN' ? 'Correct / Mastered' : 'Correcta / Dominada'}
                        className="p-1 bg-transparent border-0 cursor-pointer active:scale-95 flex items-center justify-center"
                      >
                        <span className={`w-3 h-3 rounded-full inline-block transition-all ${result === 'correct' ? 'bg-emerald-600 ring-2 ring-emerald-400 scale-125' : 'bg-emerald-500 hover:scale-110'}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setResult(result === 'unsure' ? null : 'unsure')}
                        title={selectedLang === 'EN' ? 'Confused / Unsure' : 'Confuso / Dudoso'}
                        className="p-1 bg-transparent border-0 cursor-pointer active:scale-95 flex items-center justify-center"
                      >
                        <span className={`w-3 h-3 rounded-full inline-block transition-all ${result === 'unsure' ? 'bg-amber-500 ring-2 ring-amber-300 scale-125' : 'bg-amber-400 hover:scale-110'}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setResult(result === 'review' ? null : 'review')}
                        title={selectedLang === 'EN' ? 'Incorrect / Needs Review' : 'Mala / Repasar'}
                        className="p-1 bg-transparent border-0 cursor-pointer active:scale-95 flex items-center justify-center"
                      >
                        <span className={`w-3 h-3 rounded-full inline-block transition-all ${result === 'review' ? 'bg-rose-600 ring-2 ring-rose-300 scale-125' : 'bg-rose-500 hover:scale-110'}`} />
                      </button>
                    </div>

                    <span className="text-xs sm:text-sm font-bold text-neutral-600 tabular-nums tracking-wider">
                      {index + 1} / {questions.length}
                    </span>
                  </div>

                  {/* Audio Trigger */}
                  <div className="flex flex-col items-center justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => onAskVoyager(
                        mode === 'english'
                          ? '[SYSTEM INSTRUCTION: You are Officer Voyager in PRÁCTICA mode. Read Question #' + question.id + ': "' + question.questionEn + '" clearly in American English. Focus on helping the applicant pass the test.]'
                          : '[SYSTEM INSTRUCTION: You are Officer Voyager in COMPRENDE mode. Read Question #' + question.id + ': "' + question.questionEn + '" clearly in American English. Primary purpose: help the applicant understand the concept and anchor the official answer to PASS THE TEST.]'
                      )}
                      className="flex flex-col items-center justify-center group cursor-pointer active:scale-95 transition-all bg-transparent border-0 p-0"
                      title={selectedLang === 'EN' ? 'Click to listen to question' : 'Haz clic para escuchar la pregunta'}
                      aria-label={selectedLang === 'EN' ? 'Click to listen to question' : 'Haz clic para escuchar la pregunta'}
                    >
                      <div className="bg-transparent border-0 p-1 flex items-center justify-center">
                        <Volume2 className="w-9 h-9 text-neutral-900 group-hover:text-blue-600 group-hover:scale-110 transition-all stroke-[2.2]" />
                      </div>
                    </button>
                  </div>

                  {/* Clear Question Text */}
                  <div className="py-2 text-center space-y-2">
                    <div className="text-xl sm:text-2xl font-medium text-neutral-900 leading-snug max-w-2xl mx-auto">
                      <button
                        type="button"
                        onClick={cycleResult}
                        className={`inline-block w-3.5 h-3.5 rounded-full mr-2.5 -mt-1 align-middle transition-all cursor-pointer hover:scale-110 active:scale-95 ${bulletColorClass}`}
                        title={
                          result === 'correct' ? (selectedLang === 'EN' ? 'Correct (Click to change)' : 'Correcta (Clic para cambiar)') :
                          result === 'unsure' ? (selectedLang === 'EN' ? 'Unsure / Partial (Click to change)' : 'Dudosa (Clic para cambiar)') :
                          result === 'review' ? (selectedLang === 'EN' ? 'Incorrect (Click to change)' : 'Incorrecta (Clic para cambiar)') :
                          (selectedLang === 'EN' ? 'Default / Unanswered (Click to change)' : 'Por responder (Clic para cambiar)')
                        }
                        aria-label="Estado de respuesta"
                      />
                      <span>{question.questionEn}</span>
                    </div>
                    {bilingual && (
                      <div className="text-sm sm:text-[15px] text-neutral-600 font-normal max-w-2xl mx-auto leading-relaxed">
                        {question.questionEs}
                      </div>
                    )}
                  </div>

                  {/* Answer Reveal Section */}
                  <div className="pt-1 relative space-y-3">
                    <div className="flex flex-col items-center justify-center">
                      <button
                        type="button"
                        onClick={() => {
                          handleReadAnswer();
                          setShowAnswers(prev => !prev);
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-black bg-white hover:bg-black hover:text-white text-black text-xs sm:text-[13px] font-medium transition-colors cursor-pointer"
                        title={selectedLang === 'EN' ? 'Listen & show acceptable answers' : 'Escuchar y ver respuestas aceptables'}
                        aria-label="Escuchar y ver respuestas aceptables"
                      >
                        <Info className="w-4 h-4 stroke-[2]" />
                        <span>{showAnswers ? (selectedLang === 'EN' ? 'Hide Answers' : 'Ocultar respuestas') : (selectedLang === 'EN' ? 'Show & Hear Answers' : 'Ver y escuchar respuestas')}</span>
                        {showAnswers ? <ChevronUp className="w-4 h-4 stroke-[2.2]" /> : <ChevronDown className="w-4 h-4 stroke-[2.2]" />}
                      </button>
                    </div>

                    {showAnswers && (
                      <div className="rounded-[14px] bg-[#F7F3EC] p-4 space-y-2.5 text-xs sm:text-sm animate-fadeIn text-center">
                        <span className="text-[11px] font-bold uppercase text-neutral-500 tracking-wider block">
                          {selectedLang === 'EN' ? 'Acceptable Answers' : 'Respuestas aceptables'}
                        </span>
                        {question.answersEn.map((ansEn, idx) => {
                          const ansEs = question.answersEs && question.answersEs[idx];
                          return (
                            <div key={idx} className="leading-snug py-0.5">
                              <span className="font-semibold text-neutral-900">{ansEn}</span>
                              {bilingual && ansEs ? (
                                <>
                                  <span className="mx-2 text-neutral-400 font-normal">/</span>
                                  <span className="text-neutral-700 font-normal">{ansEs}</span>
                                </>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Navigation Bar inside card */}
                    <div className="flex items-center justify-between pt-3 border-t border-neutral-100">
                      <button
                        type="button"
                        onClick={prev}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-black/25 hover:border-black bg-white text-neutral-900 text-xs sm:text-[13px] font-medium transition-colors cursor-pointer"
                        title={selectedLang === 'EN' ? 'Previous question' : 'Pregunta anterior'}
                        aria-label={selectedLang === 'EN' ? 'Previous question' : 'Pregunta anterior'}
                      >
                        <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
                        <span>{selectedLang === 'EN' ? 'Previous' : 'Anterior'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={next}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-black hover:bg-blue-600 text-white text-xs sm:text-[13px] font-medium transition-colors cursor-pointer"
                        title={selectedLang === 'EN' ? 'Next question' : 'Siguiente pregunta'}
                        aria-label={selectedLang === 'EN' ? 'Next question' : 'Siguiente pregunta'}
                      >
                        <span>{selectedLang === 'EN' ? 'Next' : 'Siguiente'}</span>
                        <ArrowRight className="w-4 h-4 stroke-[2.2]" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* MODE: EXAM / TOMA EXAMEN */}
            {mode === 'exam' && (() => {
              const responsesList = Object.values(examResponses) as Array<{ isCorrect: boolean; userAnswer: string; question: (typeof ALL_CIVICS_128_QUESTIONS)[0] }>;
              const correctCount = responsesList.filter(r => r?.isCorrect).length;
              const maxQuestions = examQuestions.length > 0 ? examQuestions.length : (examFormat === '20_extended' ? 20 : 10);
              const passThreshold = Math.ceil(maxQuestions * 0.6);
              const currentOralQ = examQuestions[currentExamIndex];
              const currentResponse = examResponses[currentExamIndex];
              const isExamFinished = examStarted && examQuestions.length > 0 && Object.keys(examResponses).length >= examQuestions.length;

              if (!examStarted) {
                const summary = CivicsExamTracker.getExerciseProgressSummary(selectedLang);
                return (
                  <div className="rounded-[16px] sm:rounded-[18px] bg-white p-5 sm:p-6 space-y-5 text-left animate-fadeIn">
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold tracking-wider uppercase text-neutral-500">
                        {selectedLang === 'EN' ? 'Official USCIS Oral Simulation' : 'Simulacro oficial de entrevista oral'}
                      </div>
                      <h3 className="text-lg sm:text-xl font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'USCIS Civics Oral Exam with Officer Voyager' : 'Examen Cívico Oral con Oficial Voyager'}
                      </h3>
                      <p className="text-[11pt] font-normal text-neutral-700 leading-relaxed">
                        {selectedLang === 'EN'
                          ? 'Officer Voyager reads questions out loud in English, and you respond verbally or by typing. 6 out of 10 correct answers are required to pass.'
                          : 'El Oficial Voyager lee las preguntas en voz alta en inglés y tú respondes verbalmente o escribiendo. Se requieren 6 de 10 respuestas correctas para aprobar.'}
                      </p>
                    </div>

                    {/* Returning Student Progress Summary */}
                    <div className="bg-[#F7F3EC] rounded-[14px] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-neutral-800 uppercase tracking-wider">
                          {selectedLang === 'EN' ? 'Student Progress & Remaining Tests' : 'Resumen de tu avance'}
                        </span>
                        <span className="text-xs font-semibold text-neutral-700">
                          {summary.exerciseCompleted
                            ? (selectedLang === 'EN' ? '6-Test Exercise Complete' : 'Ejercicio de 6 exámenes completado')
                            : (selectedLang === 'EN' ? `${summary.testsRemaining} Test(s) Remaining` : `Quedan ${summary.testsRemaining} examen(es)`)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-left">
                        <div className="bg-white p-3 rounded-xl">
                          <div className="text-lg font-bold text-neutral-900 tabular-nums">{summary.testsTaken}</div>
                          <div className="text-[10.5px] font-medium text-neutral-500 uppercase tracking-wide">{selectedLang === 'EN' ? 'Exams Taken' : 'Tomados'}</div>
                        </div>
                        <div className="bg-white p-3 rounded-xl">
                          <div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.testsPassed}</div>
                          <div className="text-[10.5px] font-medium text-neutral-500 uppercase tracking-wide">{selectedLang === 'EN' ? 'Succeeded' : 'Aprobados'}</div>
                        </div>
                        <div className="bg-white p-3 rounded-xl">
                          <div className="text-lg font-bold text-rose-700 tabular-nums">{summary.testsFailed}</div>
                          <div className="text-[10.5px] font-medium text-neutral-500 uppercase tracking-wide">{selectedLang === 'EN' ? 'Failed' : 'Reprobados'}</div>
                        </div>
                        <div className="bg-white p-3 rounded-xl">
                          <div className="text-lg font-bold text-amber-700 tabular-nums">{summary.testsRemaining}</div>
                          <div className="text-[10.5px] font-medium text-neutral-500 uppercase tracking-wide">{selectedLang === 'EN' ? 'Remaining' : 'Restantes'}</div>
                        </div>
                      </div>
                    </div>

                    {/* 6-Day Study Plan & Mode Format Selector */}
                    <div className="space-y-3">
                      <div className="text-[11px] font-bold text-neutral-700 uppercase tracking-wider">
                        {selectedLang === 'EN' ? 'Voyager 6-Day Study Plan Sessions (~21 Qs Each)' : 'Sesiones del plan de 6 días Voyager (~21 preguntas)'}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {[
                          { id: 'Day 1', labelEn: 'Day 1 (Q1-21)', labelEs: 'Día 1 (P1-21)' },
                          { id: 'Day 2', labelEn: 'Day 2 (Q22-42)', labelEs: 'Día 2 (P22-42)' },
                          { id: 'Day 3', labelEn: 'Day 3 (Q43-63)', labelEs: 'Día 3 (P43-63)' },
                          { id: 'Day 4', labelEn: 'Day 4 (Q64-84)', labelEs: 'Día 4 (P64-84)' },
                          { id: 'Day 5', labelEn: 'Day 5 (Q85-105)', labelEs: 'Día 5 (P85-105)' },
                          { id: 'Day 6', labelEn: 'Day 6 (Q106-128)', labelEs: 'Día 6 (P106-128)' }
                        ].map(dayItem => (
                          <button
                            key={dayItem.id}
                            type="button"
                            onClick={() => setExamFormat(dayItem.id as any)}
                            className={`p-2.5 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between text-xs text-left ${
                              examFormat === dayItem.id
                                ? 'border-black bg-black text-white font-semibold'
                                : 'border-black/20 hover:border-black bg-white text-neutral-900'
                            }`}
                          >
                            <span className="font-semibold">
                              {selectedLang === 'EN' ? dayItem.labelEn : dayItem.labelEs}
                            </span>
                            <span className={`text-[10.5px] ${examFormat === dayItem.id ? 'text-neutral-300' : 'text-neutral-500'}`}>
                              60% Voyager Goal
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setExamFormat('personalized_review')}
                          className={`flex-1 p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between text-xs ${
                            examFormat === 'personalized_review'
                              ? 'border-black bg-black text-white font-semibold'
                              : 'border-black/20 hover:border-black bg-white text-neutral-900'
                          }`}
                        >
                          <span className="font-semibold">
                            {selectedLang === 'EN' ? 'Personalized Review (Unsure + Review)' : 'Repaso personalizado (Dudosas + Repaso)'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setExamFormat('10_standard')}
                          className={`p-3 rounded-xl border transition-colors cursor-pointer text-xs font-semibold ${
                            examFormat === '10_standard'
                              ? 'border-black bg-black text-white'
                              : 'border-black/20 hover:border-black bg-white text-neutral-900'
                          }`}
                        >
                          {selectedLang === 'EN' ? 'Standard 10 Qs' : 'Estándar 10 preguntas'}
                        </button>
                      </div>
                    </div>

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => startExamSimulation(examFormat)}
                        className="px-6 py-2.5 bg-black hover:bg-blue-600 text-white font-semibold text-xs sm:text-sm rounded-full transition-colors cursor-pointer inline-flex items-center gap-2"
                      >
                        <span>{selectedLang === 'EN' ? 'Start Oral Exam Simulation' : 'Iniciar simulacro de examen'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              }

              if (isExamFinished) {
                const hasPassed = correctCount >= passThreshold;
                return (
                  <div className="rounded-[16px] sm:rounded-[18px] bg-white p-5 sm:p-7 space-y-5 text-left animate-fadeIn">
                    <div className="flex items-start gap-3">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-white ${hasPassed ? 'bg-emerald-600' : 'bg-rose-600'}`}>
                        {hasPassed ? <Check className="w-5 h-5 stroke-[3]" /> : <X className="w-5 h-5 stroke-[3]" />}
                      </div>
                      <div className="space-y-1">
                        <div className={`text-[11px] font-bold tracking-wider uppercase ${hasPassed ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {hasPassed ? (selectedLang === 'EN' ? 'Passed USCIS Civics Exam' : 'Aprobaste el examen de Cívica') : (selectedLang === 'EN' ? 'Needs Practice' : 'Requiere más práctica')}
                        </div>
                        <h3 className="text-xl sm:text-2xl font-bold text-neutral-900 tabular-nums">
                          {correctCount} / {examQuestions.length} {selectedLang === 'EN' ? 'Correct Answers' : 'Respuestas correctas'}
                        </h3>
                        <p className="text-xs sm:text-sm text-neutral-600 font-normal">
                          {hasPassed
                            ? (selectedLang === 'EN' ? `Congratulations! You achieved the ${passThreshold} required correct answers under USCIS standards.` : `¡Felicitaciones! Cumpliste con las ${passThreshold} respuestas correctas requeridas según los estándares de USCIS.`)
                            : (selectedLang === 'EN' ? `You need ${passThreshold} correct answers to pass. Review with Comprende and Practica and try again.` : `Necesitas ${passThreshold} respuestas correctas para aprobar. Repasa en Comprende y Practica e inténtalo de nuevo.`)}
                        </p>
                      </div>
                    </div>

                    {/* Question Breakdown List */}
                    <div className="text-left space-y-2 max-h-[260px] overflow-y-auto pr-1">
                      {examQuestions.map((q, idx) => {
                        const resp = examResponses[idx];
                        return (
                          <div key={idx} className={`p-3 rounded-xl text-xs sm:text-sm flex items-start gap-2.5 ${resp?.isCorrect ? 'bg-emerald-50/70' : 'bg-rose-50/70'}`}>
                            <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-white ${resp?.isCorrect ? 'bg-emerald-600' : 'bg-rose-600'}`}>
                              {resp?.isCorrect ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <X className="w-3.5 h-3.5 stroke-[3]" />}
                            </div>
                            <div className="space-y-0.5 flex-1">
                              <div className="font-semibold text-neutral-900">{idx + 1}. {q.questionEn}</div>
                              <div className="text-neutral-600 text-xs">
                                <span className="font-semibold">{selectedLang === 'EN' ? 'Your Answer: ' : 'Tu respuesta: '}</span>
                                <span>{resp?.userAnswer || (selectedLang === 'EN' ? 'No answer' : 'Sin respuesta')}</span>
                              </div>
                              {!resp?.isCorrect && (
                                <div className="text-neutral-700 text-xs">
                                  <span className="font-semibold text-emerald-800">{selectedLang === 'EN' ? 'Accepted: ' : 'Aceptable: '}</span>
                                  <span>{q.answersEn[0]}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="pt-1 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => startExamSimulation(examFormat)}
                        className="px-5 py-2 bg-black hover:bg-blue-600 text-white font-medium text-xs sm:text-sm rounded-full transition-colors cursor-pointer"
                      >
                        {selectedLang === 'EN' ? 'Take Another Exam' : 'Tomar otro examen'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSubTabChange('bilingual')}
                        className="px-5 py-2 bg-white hover:bg-black hover:text-white text-black font-medium text-xs sm:text-sm rounded-full transition-colors cursor-pointer border border-black"
                      >
                        {selectedLang === 'EN' ? 'Back to Comprende' : 'Volver a Comprende'}
                      </button>
                    </div>
                  </div>
                );
              }

              if (!currentOralQ) return null;

              return (
                <div className="rounded-[16px] sm:rounded-[18px] bg-white p-5 sm:p-7 space-y-4 relative animate-fadeIn">
                  {/* Header Status Bar */}
                  <div className="flex items-center justify-between gap-2 border-b border-neutral-100 pb-3 text-xs font-semibold text-neutral-600 tabular-nums">
                    <span>
                      {selectedLang === 'EN' ? `Question ${currentExamIndex + 1} of ${examQuestions.length}` : `Pregunta ${currentExamIndex + 1} de ${examQuestions.length}`}
                    </span>
                    <span className="text-emerald-700">
                      {selectedLang === 'EN' ? `Score: ${correctCount} (${passThreshold} to pass)` : `Aciertos: ${correctCount} (${passThreshold} para aprobar)`}
                    </span>
                  </div>

                  {/* Central Question Display */}
                  <div className="py-2 text-center space-y-3">
                    <div className="flex flex-col items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const prompt = `[SYSTEM INSTRUCTION: As Officer Voyager, read question #${currentExamIndex + 1} clearly in English: "${currentOralQ.questionEn}".]`;
                          onAskVoyager(prompt);
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-black bg-white hover:bg-black hover:text-white text-black text-xs font-semibold transition-colors cursor-pointer"
                        title={selectedLang === 'EN' ? 'Listen to Officer Voyager' : 'Escuchar a Oficial Voyager'}
                      >
                        <Volume2 className="w-4 h-4 stroke-[2.2]" />
                        <span>{selectedLang === 'EN' ? 'Hear Question' : 'Escuchar pregunta'}</span>
                      </button>
                    </div>

                    <h3 className="text-xl sm:text-2xl font-medium text-neutral-900 leading-snug max-w-xl mx-auto">
                      {currentOralQ.questionEn}
                    </h3>
                    {selectedLang === 'ES' && (
                      <p className="text-xs sm:text-sm text-neutral-600 font-normal">
                        {currentOralQ.questionEs}
                      </p>
                    )}
                  </div>

                  {/* Input / Voice Response Area */}
                  <div className="bg-[#F7F3EC] rounded-[14px] p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={examInputText}
                        onChange={(e) => setExamInputText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && examInputText.trim()) {
                            handleEvaluateExamAnswer(examInputText);
                          }
                        }}
                        placeholder={
                          selectedLang === 'EN'
                            ? 'Type or speak your answer in English...'
                            : 'Escribe o di tu respuesta en inglés...'
                        }
                        className="flex-1 px-3.5 py-2.5 text-xs sm:text-sm bg-white border border-black/20 rounded-xl focus:outline-none focus:border-black text-neutral-900"
                      />
                      <button
                        type="button"
                        onClick={() => handleEvaluateExamAnswer(examInputText)}
                        disabled={!examInputText.trim()}
                        className="px-4 py-2.5 bg-black hover:bg-blue-600 disabled:opacity-40 text-white font-medium text-xs rounded-xl transition-colors cursor-pointer shrink-0"
                      >
                        {selectedLang === 'EN' ? 'Check Answer' : 'Evaluar'}
                      </button>
                    </div>

                    {/* Evaluation Status Banner */}
                    {currentResponse && (
                      <div className={`p-3 rounded-xl text-xs sm:text-sm space-y-1.5 animate-fadeIn ${currentResponse.isCorrect ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}>
                        <div className="flex items-center justify-between font-semibold">
                          <span className="flex items-center gap-1.5">
                            {currentResponse.isCorrect ? <Check className="w-4 h-4 text-emerald-600 stroke-[3]" /> : <X className="w-4 h-4 text-rose-600 stroke-[3]" />}
                            {currentResponse.isCorrect ? (selectedLang === 'EN' ? 'Correct!' : '¡Correcto!') : (selectedLang === 'EN' ? 'Incorrect / Not Quite' : 'Incorrecto')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowExamAcceptedAnswers(!showExamAcceptedAnswers)}
                            className="text-xs text-neutral-600 underline cursor-pointer hover:text-black"
                          >
                            {showExamAcceptedAnswers ? (selectedLang === 'EN' ? 'Hide Answers' : 'Ocultar respuestas') : (selectedLang === 'EN' ? 'View Accepted Answers' : 'Ver respuestas aceptadas')}
                          </button>
                        </div>

                        {showExamAcceptedAnswers && (
                          <div className="pt-1 text-xs text-neutral-700 border-t border-black/10 space-y-1 text-left">
                            <div className="font-semibold">{selectedLang === 'EN' ? 'Acceptable USCIS answers:' : 'Respuestas aceptables por USCIS:'}</div>
                            <ul className="list-disc list-inside space-y-0.5">
                              {currentOralQ.answersEn.map((ans, idx) => (
                                <li key={idx}>{ans}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bottom Navigation */}
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (currentExamIndex > 0) {
                          setCurrentExamIndex(currentExamIndex - 1);
                          setExamInputText('');
                          setShowExamAcceptedAnswers(false);
                        }
                      }}
                      disabled={currentExamIndex === 0}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-black/25 hover:border-black disabled:opacity-30 bg-white text-neutral-900 text-xs font-medium transition-colors cursor-pointer"
                      title={selectedLang === 'EN' ? 'Previous Question' : 'Pregunta anterior'}
                    >
                      <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
                      <span>{selectedLang === 'EN' ? 'Previous' : 'Anterior'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleNextExamQuestion}
                      className="px-5 py-2 bg-black hover:bg-blue-600 text-white font-medium text-xs rounded-full transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <span>{currentExamIndex + 1 === examQuestions.length ? (selectedLang === 'EN' ? 'Finish Exam' : 'Finalizar examen') : (selectedLang === 'EN' ? 'Next Question' : 'Siguiente pregunta')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};

interface LiveAgentProps {
 isWidgetMode?: boolean;
 onClose?: () => void;
}

const playPinSound = () => {
 try {
 const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
 if (!AudioCtx) return;
 const ctx = new AudioCtx();
 
 const osc = ctx.createOscillator();
 const gain = ctx.createGain();
 
 osc.connect(gain);
 gain.connect(ctx.destination);
 
 osc.type = 'sine';
 osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
 osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.12); // G5
 
 gain.gain.setValueAtTime(0.15, ctx.currentTime);
 gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
 
 osc.start();
 osc.stop(ctx.currentTime + 0.4);
 } catch (e) {
 console.error("Failed to play pin sound:", e);
 }
};

const UsaFlagIcon = ({ className = "w-6 h-4" }: { className?: string }) => (
  <svg className={`${className} rounded-xs shadow-2xs overflow-hidden shrink-0 inline-block`} viewBox="0 0 36 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect width="36" height="24" rx="2" fill="#B22234"/>
    <path d="M0 3.69H36V7.38H0V3.69ZM0 11.07H36V14.76H0V11.07ZM0 18.45H36V22.14H0V18.45Z" fill="white"/>
    <rect width="14.4" height="12.92" fill="#3C3B6E"/>
    <circle cx="2.4" cy="2.2" r="0.6" fill="white"/>
    <circle cx="7.2" cy="2.2" r="0.6" fill="white"/>
    <circle cx="12" cy="2.2" r="0.6" fill="white"/>
    <circle cx="4.8" cy="4.3" r="0.6" fill="white"/>
    <circle cx="9.6" cy="4.3" r="0.6" fill="white"/>
    <circle cx="2.4" cy="6.4" r="0.6" fill="white"/>
    <circle cx="7.2" cy="6.4" r="0.6" fill="white"/>
    <circle cx="12" cy="6.4" r="0.6" fill="white"/>
    <circle cx="4.8" cy="8.5" r="0.6" fill="white"/>
    <circle cx="9.6" cy="8.5" r="0.6" fill="white"/>
    <circle cx="2.4" cy="10.6" r="0.6" fill="white"/>
    <circle cx="7.2" cy="10.6" r="0.6" fill="white"/>
    <circle cx="12" cy="10.6" r="0.6" fill="white"/>
  </svg>
);

interface PracticeScenario {
  id: string;
  category: 'GENERAL' | 'CITIZENSHIP' | 'DAILY_LIFE';
  nameEn: string;
  nameEs: string;
  descEn: string;
  descEs: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PRACTICE_SCENARIOS: PracticeScenario[] = [
  {
    id: 'open',
    category: 'GENERAL',
    nameEn: 'OPEN',
    nameEs: 'OPEN',
    descEn: 'Open English conversation with Voyager on appropriate everyday or educational topics.',
    descEs: 'Conversación abierta en inglés con Voyager sobre temas educativos o cotidianos apropiados.',
    icon: MessageSquare,
  },
  {
    id: 'assessment',
    category: 'GENERAL',
    nameEn: 'English Level Assessment',
    nameEs: 'Evaluación de Nivel de Inglés',
    descEn: 'Live voice-first diagnostic assessment (A1-C2) evaluating listening, fluency, vocabulary, grammar, and pronunciation.',
    descEs: 'Evaluación diagnóstica por voz (A1-C2) evaluando escucha, fluidez, vocabulario, gramática y pronunciación.',
    icon: Target,
  },
  {
    id: 'citizenship',
    category: 'CITIZENSHIP',
    nameEn: 'Civics Exam',
    nameEs: 'Examen Cívico',
    descEn: 'Oral practice of the 128 naturalization civics questions.',
    descEs: 'Examen oral de 128 preguntas de cívica USCIS.',
    icon: GraduationCap,
  },
  {
    id: 'vida_diaria',
    category: 'DAILY_LIFE',
    nameEn: 'Vida Diaria',
    nameEs: 'Vida Diaria',
    descEn: 'Interactive practice guide for Cafeterias, Diners, Hotel Receptions, Gas Stations, Supermarkets & everyday life.',
    descEs: 'Guía práctica interactiva para Cafeterías, Diners, Recepción, Gasolineras, Supermercados y vida cotidiana.',
    icon: Clock,
  },
];

const LiveAgent: React.FC<LiveAgentProps> = ({ isWidgetMode = false, onClose }) => {
 const [rightPanelTab, setRightPanelTab] = useState<'home' | 'chat' | 'citizenship' | 'civics' | 'roadmap' | 'certificates' | 'membership' | 'teachers' | 'progress' | 'settings' | 'shopping' | 'admin' | 'conversations' | 'lessons' | 'simulations'>('home');
 const [citizenshipMode, setCitizenshipMode] = useState<'guide' | 'bilingual' | 'english' | 'exam'>('guide');
 const [roadmapSubTab, setRoadmapSubTab] = useState<'welcome' | 'level' | 'lessons' | 'achievements' | 'streak'>('welcome');
 const [isProfileEditing, setIsProfileEditing] = useState(false);
 const [profileUpdateTrigger, setProfileUpdateTrigger] = useState(0);

 useEffect(() => {
   const handleProfileUpdate = () => {
     setProfileUpdateTrigger(prev => prev + 1);
   };
   const handleEcosystemChange = (event: Event) => {
     const detail = (event as CustomEvent<VoyagerEcosystemEventDetail>).detail;
     if (!detail || detail.kind === 'plan_changed' || detail.kind === 'profile_updated') {
       setProfileUpdateTrigger(prev => prev + 1);
     }
   };
   const handleStorageChange = (event: StorageEvent) => {
     if (!event.key || event.key === 'voyager_user_account') {
       setProfileUpdateTrigger(prev => prev + 1);
     }
   };
   window.addEventListener('voyager_profile_updated', handleProfileUpdate);
   window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, handleEcosystemChange);
   window.addEventListener('storage', handleStorageChange);
   return () => {
     window.removeEventListener('voyager_profile_updated', handleProfileUpdate);
     window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, handleEcosystemChange);
     window.removeEventListener('storage', handleStorageChange);
   };
 }, []);

 const [isDarkMode, setIsDarkMode] = useState(true);
 const [isNavMenuOpen, setIsNavMenuOpen] = useState(false);
  const [navView, setNavView] = useState<'main' | 'conversations' | 'lessons'>('main');
 const [isHamburgerHovered, setIsHamburgerHovered] = useState(false);
 const [isPassportSealHovered, setIsPassportSealHovered] = useState(false);
 const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
 const [isPassportModeMenuOpen, setIsPassportModeMenuOpen] = useState(false);
 const [isConversationalMenuOpen, setIsConversationalMenuOpen] = useState(false);
 const [myLessonsMenuFilter, setMyLessonsMenuFilter] = useState<'all' | 'teacher' | 'voyager' | 'student'>('all');
 const [isExplainingMyLessonsMenu, setIsExplainingMyLessonsMenu] = useState(false);
 const myLessonsExplainTimerRef = useRef<number | null>(null);
 const [myLessonsMenuAssignments, setMyLessonsMenuAssignments] = useState<UnifiedAssignment[]>(DEMO_ASSIGNMENTS);
 const [myLessonsMenuActiveSaved, setMyLessonsMenuActiveSaved] = useState<any[]>(() => {
   if (typeof window === 'undefined') return [];
   try {
     const saved = localStorage.getItem('voyager_active_lessons');
     return saved ? JSON.parse(saved) : [];
   } catch {
     return [];
   }
 });
 const [isInputActionsMenuOpen, setIsInputActionsMenuOpen] = useState(false);
 const [activeScenarioId, setActiveScenarioId] = useState<string | null>('open');
 const [lastUserVoiceTranscription, setLastUserVoiceTranscription] = useState<string>('');
 const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
 const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
 const [openFeedbackMsgId, setOpenFeedbackMsgId] = useState<string | null>(null);
 const [msgFeedbackInput, setMsgFeedbackInput] = useState<Record<string, string>>({});
 const [msgFeedbackLists, setMsgFeedbackLists] = useState<Record<string, { id: string; text: string; timestamp: Date }[]>>({});
  const [msgFeedbackSent, setMsgFeedbackSent] = useState<Record<string, boolean>>({});

  // Goal Settings & Communication Milestones State
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [targetGoalMinutes, setTargetGoalMinutes] = useState<number | null>(10);
  const [hasAchievedMilestone, setHasAchievedMilestone] = useState(false);
  const [showMilestoneToast, setShowMilestoneToast] = useState(false);

  // Helper utility to strip adjacent duplicate words (e.g. "Sandoval Sandoval Sandoval")
  const cleanDeduplicatedName = (nameStr: string): string => {
    if (!nameStr) return '';
    const words = nameStr.trim().split(/\s+/).filter(Boolean);
    const cleanWords: string[] = [];
    words.forEach(word => {
      if (cleanWords.length === 0 || cleanWords[cleanWords.length - 1].toLowerCase() !== word.toLowerCase()) {
        cleanWords.push(word);
      }
    });
    return cleanWords.join(' ');
  };

  // Authoritative Auth & Verified Identity State (Single Source of Truth)
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [profileLoadedForUid, setProfileLoadedForUid] = useState<string | null>(null);
  const [verifiedProfileDoc, setVerifiedProfileDoc] = useState<UserProfileData | null>(() => {
    const uid = auth.currentUser?.uid || null;
    return uid ? getLocalProfileCache(uid) : null;
  });
  const activeSessionUidRef = useRef<string | null>(auth.currentUser?.uid || null);
  const lastGreetedUidRef = useRef<string | null>(null);

  const verifiedIdentity: VerifiedUserIdentity = useMemo(
    () =>
      resolveVerifiedUserIdentity({
        authUser,
        profile: verifiedProfileDoc,
        authReady,
        profileLoadedForUid,
      }),
    [authUser, verifiedProfileDoc, authReady, profileLoadedForUid]
  );

  // Conversational Welcome Questionnaire state (integrated directly into CHARLA)
  const [welcomeQuestionnaire, setWelcomeQuestionnaire] = useState<WelcomeQuestionnaireState>(() =>
    createInitialQuestionnaireState(verifiedProfileDoc, false)
  );
  const [tempDemoProfile, setTempDemoProfile] = useState<Partial<UserProfileData> | null>(null);
  const [isSavingWelcomeQuestionnaire, setIsSavingWelcomeQuestionnaire] = useState<boolean>(false);
  const welcomeQuestionnaireRef = useRef<WelcomeQuestionnaireState>(welcomeQuestionnaire);
  useEffect(() => {
    welcomeQuestionnaireRef.current = welcomeQuestionnaire;
  }, [welcomeQuestionnaire]);
  const [voyagerSelectedIndicator, setVoyagerSelectedIndicator] = useState<{
    step: WelcomeQuestionnaireStep;
    value: string | number | string[] | StudentScheduleWindow[] | TeacherReferralAnswerValue;
  } | null>(null);
  const voyagerSelectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // User Account & Profile States (strictly UID-scoped — guests never inherit cached account fields)
  const [userName, setUserName] = useState<string>(() => {
    const uid = auth.currentUser?.uid || null;
    if (!uid) return '';
    const cached = getLocalProfileCache(uid);
    return sanitizeVerifiedName(cached?.name) || sanitizeVerifiedName(auth.currentUser?.displayName) || '';
  });
  const [userAge, setUserAge] = useState<string>(() => {
    const uid = auth.currentUser?.uid || null;
    if (!uid) return '';
    const cached = getLocalProfileCache(uid);
    return cached?.age ? String(cached.age) : '';
  });
  const [userEmail, setUserEmail] = useState<string>(() => {
    const uid = auth.currentUser?.uid || null;
    if (!uid) return '';
    const cached = getLocalProfileCache(uid);
    return cached?.email || auth.currentUser?.email || '';
  });
  const [userCountry, setUserCountry] = useState<string>(() => {
    const uid = auth.currentUser?.uid || null;
    if (!uid) return '';
    const cached = getLocalProfileCache(uid);
    return cached?.country && cached.country !== 'Desconocido' && cached.country !== 'Unknown' ? cached.country : '';
  });
  const [userLastName, setUserLastName] = useState<string>(() => {
    const uid = auth.currentUser?.uid || null;
    if (!uid) return '';
    const cached = getLocalProfileCache(uid);
    return sanitizeVerifiedName(cached?.lastName) || '';
  });

  const visitorFullName = useMemo(() => {
    if (!authUser?.uid) return '';
    if (verifiedIdentity.fullName) return verifiedIdentity.fullName;
    return sanitizeVerifiedName(userName) || '';
  }, [authUser?.uid, verifiedIdentity.fullName, userName]);

  // Active guided lesson state running inside chat
  const defaultStarLessonState: ActiveGuidedLessonState = {
    id: 'cat-job-interview',
    title: 'Simulación de entrevista de trabajo — Método STAR',
    category: 'Negocios y Carrera',
    level: 'B2',
    estimatedMinutes: 60,
    objective: 'Estructurar respuestas profesionales con claridad en inglés usando el marco STAR (Situación, Tarea, Acción y Resultado).',
    instructions: 'Practica respondiendo a 3 preguntas situacionales de entrevista usando el marco STAR. Cuantifica tus acciones y mantén una pronunciación clara.',
    whatItIs: 'Simulación Profesional de Entrevista de Trabajo (Método STAR)',
    imageUrl: getLessonIllustrationUrl('cat-job-interview', 'STAR Method', 'Career & Business'),
    assignedBy: 'USA Voyager',
    origin: 'voyager',
    progressPercentage: 45,
    startedAt: new Date().toISOString()
  };

  // Topic D: Never auto-hydrate a stale previous lesson onto the main landing page on mount.
  // All prior lesson progress remains preserved in `voyager_lesson_progress_map` and `voyager_active_lessons`,
  // and is restored immediately when the user explicitly selects or asks to resume a lesson.
  const [activeGuidedLesson, setActiveGuidedLesson] = useState<ActiveGuidedLessonState | null>(null);

  const [isViewingClassDescription, setIsViewingClassDescription] = useState<boolean>(false);

  const readLessonProgressMap = useCallback((): Record<string, { accumulatedActiveSeconds: number; progressPercentage: number; updatedAt: string }> => {
    try {
      const raw = localStorage.getItem('voyager_lesson_progress_map');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) {}
    return {};
  }, []);

  const persistPerLessonProgress = useCallback((lessonId: string, elapsedSecs: number, progressPct: number) => {
    if (!lessonId) return;
    const safeSecs = Math.max(0, Math.round(elapsedSecs));
    const safePct = Math.max(0, Math.min(100, Math.round(progressPct)));
    try {
      const map = readLessonProgressMap();
      const prevEntry = map[lessonId];
      map[lessonId] = {
        accumulatedActiveSeconds: safeSecs,
        progressPercentage: safePct,
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem('voyager_lesson_progress_map', JSON.stringify(map));

      const currentStored = localStorage.getItem('voyager_current_guided_lesson');
      if (currentStored) {
        const parsed = JSON.parse(currentStored);
        if (parsed && parsed.id === lessonId) {
          parsed.accumulatedActiveSeconds = safeSecs;
          parsed.progressPercentage = safePct;
          localStorage.setItem('voyager_current_guided_lesson', JSON.stringify(parsed));
        }
      }

      const activeRaw = localStorage.getItem('voyager_active_lessons');
      if (activeRaw) {
        const activeList = JSON.parse(activeRaw);
        if (Array.isArray(activeList)) {
          let pctChanged = false;
          const updatedList = activeList.map((item: any) => {
            if (item && (item.lessonId === lessonId || item.id === lessonId || item.id === `active-${lessonId}`)) {
              if ((item.progressPercentage || 0) !== safePct) pctChanged = true;
              return {
                ...item,
                accumulatedActiveSeconds: safeSecs,
                progressPercentage: safePct,
                status: safePct >= 100 ? 'completed' : 'in_progress'
              };
            }
            return item;
          });
          localStorage.setItem('voyager_active_lessons', JSON.stringify(updatedList));
          if (pctChanged || (prevEntry?.progressPercentage ?? -1) !== safePct) {
            window.dispatchEvent(new Event('voyager_active_lessons_updated'));
          }
        }
      }
    } catch (e) {}
  }, [readLessonProgressMap]);

  const [lessonElapsedSeconds, setLessonElapsedSeconds] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('voyager_current_guided_lesson');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id) {
          const totalSecs = Math.max(60, (parsed.estimatedMinutes || 60) * 60);
          const mapRaw = localStorage.getItem('voyager_lesson_progress_map');
          if (mapRaw) {
            const map = JSON.parse(mapRaw);
            if (map && map[parsed.id] && typeof map[parsed.id].accumulatedActiveSeconds === 'number') {
              return Math.min(totalSecs, Math.max(0, map[parsed.id].accumulatedActiveSeconds));
            }
          }
          const pct = Math.max(0, Math.min(100, Number(parsed.progressPercentage) || 0));
          return pct > 0 ? Math.round((pct / 100) * totalSecs) : 0;
        }
      }
    } catch (e) {}
    return 0;
  });

  useEffect(() => {
    setIsViewingClassDescription(false);
  }, [activeGuidedLesson?.id, rightPanelTab]);

  const [inputText, setInputText] = useState<string>('');
  const [isTtsSpeaking, setIsTtsSpeaking] = useState<boolean>(false);
  const [isInactivityPaused, setIsInactivityPaused] = useState<boolean>(false);
  const [isResumingFromInactivity, setIsResumingFromInactivity] = useState<boolean>(false);
  const [isUnexpectedlyDisconnected, setIsUnexpectedlyDisconnected] = useState<boolean>(false);
  const selectedLangRef = useRef<'EN' | 'ES'>('ES');
  const rightPanelTabRef = useRef(rightPanelTab);
  rightPanelTabRef.current = rightPanelTab;
  const isLoggedInRef = useRef<boolean>(false);
  const isConnectedRef = useRef<boolean>(false);
  const sendTextRef = useRef<((text: string) => void) | null>(null);

  const activeStudentFirstNameRef = useRef<string>('');
  activeStudentFirstNameRef.current = (
    welcomeQuestionnaire.answers.firstName ||
    verifiedIdentity.firstName ||
    extractVerifiedFirstName(userName) ||
    ''
  ).trim();

  // Friendly intentional inactivity pause: display personalized canonical message ONCE (Puck speaks it verbally before closing WS)
  const handleAutoPause = useCallback((reason: 'inactivity') => {
    if (reason === 'inactivity') {
      const lang: 'EN' | 'ES' = isLoggedInRef.current ? selectedLangRef.current : 'ES';
      const studentFirstName =
        welcomeQuestionnaireRef.current.answers.firstName || activeStudentFirstNameRef.current;
      const pauseText = buildFriendlyInactivityPauseMessage(studentFirstName, lang);
      const targetTab = rightPanelTabRef.current === 'home' ? 'home' : 'chat';

      setIsInactivityPaused(true);
      setIsResumingFromInactivity(false);
      setIsUnexpectedlyDisconnected(false);

      setChatMessages(prev => {
        const lastOnTab = [...prev].reverse().find(m => (m.tab || 'chat') === targetTab);
        if (lastOnTab?.isInactivityPause) {
          return prev;
        }
        return [
          ...prev,
          {
            id: `msg_inactivity_pause_${Date.now()}`,
            sender: 'voyager',
            text: pauseText,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            timeMs: Date.now(),
            tab: targetTab,
            isInactivityPause: true,
          }
        ];
      });
    }
  }, []);

  const handleSessionConnected = useCallback(() => {
    setIsInactivityPaused(false);
    setIsResumingFromInactivity(false);
    setIsUnexpectedlyDisconnected(false);
  }, []);

  const handleSessionDisconnect = useCallback((reason: DisconnectReason) => {
    setIsResumingFromInactivity(false);
    if (reason === 'inactivity_pause') {
      setIsInactivityPaused(true);
      setIsUnexpectedlyDisconnected(false);
      return;
    }
    if (reason === 'unexpected') {
      const lang: 'EN' | 'ES' = isLoggedInRef.current ? selectedLangRef.current : 'ES';
      const targetTab = rightPanelTabRef.current === 'home' ? 'home' : 'chat';
      setIsUnexpectedlyDisconnected(true);
      setChatMessages(prev => {
        const lastOnTab = [...prev].reverse().find(m => (m.tab || 'chat') === targetTab);
        if (lastOnTab?.isInactivityPause || lastOnTab?.isUnexpectedDisconnect) {
          return prev;
        }
        return [
          ...prev,
          {
            id: `msg_unexpected_disconnect_${Date.now()}`,
            sender: 'voyager',
            text: translations[lang].unexpectedDisconnectMsg,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            timeMs: Date.now(),
            tab: targetTab,
            isUnexpectedDisconnect: true,
          }
        ];
      });
    }
  }, []);

  const handleResumeFromInactivity = useCallback(() => {
    if (isInactivityPaused || isUnexpectedlyDisconnected) {
      setIsInactivityPaused(false);
      setIsUnexpectedlyDisconnected(false);
      setIsResumingFromInactivity(false);
      voyagerVoice.silenceAll();
    }
  }, [isInactivityPaused, isUnexpectedlyDisconnected]);

  const [isNonBillableSession, setIsNonBillableSession] = useState<boolean>(false);

  const {
  activeMode,
  switchMode,
  isConnected,
  isSessionActive,
  statusText,
  isPaused,
  secondsElapsed,
  volume,
  framesSent,
  chunksReceived,
  lastUserTranscription,
  lastModelResponse,
  error,
  setError,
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
  scores,
  setScores,
  learnedWords,
  setLearnedWords,
  accentPatterns,
  setAccentPatterns,
  pronunciationEvents,
  chatMessages,
  setChatMessages,
  addSystemMessage,
  addUserMessage,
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
  isTimerPaused,
  recordInteraction,
  setSecondsElapsed,
  hasInteracted,
  setHasInteracted,
  wsRef,
  } = useConversationEngine(rightPanelTab, (text) => {
     setLastUserVoiceTranscription(text);
     if (isDictationActive) {
       setInputText(prev => {
         const separator = prev && !prev.endsWith(' ') && !text.startsWith(' ') ? ' ' : '';
         return prev + separator + text;
       });
     }
   }, { uid: verifiedIdentity.uid, name: verifiedIdentity.fullName, email: verifiedIdentity.email }, {
     activeGuidedLesson,
     isSpeakingOrTtsActive: isTtsSpeaking,
     isUserTyping: inputText.trim().length > 0,
     onAutoPause: handleAutoPause,
     onConnected: handleSessionConnected,
     onDisconnect: handleSessionDisconnect,
     isNonBillableSession,
     isMicDisabled: welcomeQuestionnaire.active && welcomeQuestionnaire.step === 'name',
     inactivityUserFirstName:
       welcomeQuestionnaire.answers.firstName ||
       verifiedIdentity.firstName ||
       extractVerifiedFirstName(userName) ||
       undefined,
     userAge:
       welcomeQuestionnaire.answers.ageApproved && welcomeQuestionnaire.answers.age !== null
         ? String(welcomeQuestionnaire.answers.age)
         : (userAge || (verifiedProfileDoc?.age ? String(verifiedProfileDoc.age) : undefined)),
   });

  useEffect(() => {
    isConnectedRef.current = isConnected;
    sendTextRef.current = sendText;
    if (isConnected) {
      setIsInactivityPaused(false);
      setIsResumingFromInactivity(false);
      setIsUnexpectedlyDisconnected(false);
    }
  }, [isConnected, sendText]);

  useEffect(() => {
    selectedLangRef.current = selectedLang;
  }, [selectedLang]);

  // Enrich active guided lesson metadata (including cached sessions) for the descriptive class header
  const activeClassHeaderMeta = useMemo(() => {
    if (!activeGuidedLesson) return null;

    const catalog = getMasterLessons(selectedLang);
    const isStarInterview =
      activeGuidedLesson.id === 'cat-job-interview' ||
      (activeGuidedLesson.title && activeGuidedLesson.title.toLowerCase().includes('star'));

    const catalogMatch =
      catalog.find((l) => l.id === activeGuidedLesson.id) ||
      (isStarInterview ? catalog.find((l) => l.id === 'cat-job-interview') : undefined);

    // Check matching assignment in rawAssignment, local cache, or demo assignments for accurate attribution
    let matchedAssignment: UnifiedAssignment | undefined = activeGuidedLesson.rawAssignment;
    if (!matchedAssignment) {
      try {
        const cachedRaw = localStorage.getItem('voyager_unified_assignments_v1');
        const cachedList: UnifiedAssignment[] = cachedRaw ? JSON.parse(cachedRaw) : [];
        matchedAssignment = cachedList.find(
          (a) =>
            (activeGuidedLesson.assignmentId && a.id === activeGuidedLesson.assignmentId) ||
            a.lessonId === activeGuidedLesson.id
        );
      } catch (e) {}
    }
    if (!matchedAssignment) {
      matchedAssignment = DEMO_ASSIGNMENTS.find(
        (a) =>
          (activeGuidedLesson.assignmentId && a.id === activeGuidedLesson.assignmentId) ||
          a.lessonId === activeGuidedLesson.id
      );
    }

    const title = isStarInterview
      ? (selectedLang === 'EN'
          ? 'Job Interview Simulation — STAR Method'
          : 'Simulación de entrevista de trabajo — Método STAR')
      : (activeGuidedLesson.title || catalogMatch?.title || (selectedLang === 'EN' ? 'Guided English Class' : 'Clase Guiada de Inglés'));

    // Localize common English categories cleanly when UI is in Spanish
    const rawCategory = catalogMatch?.category || activeGuidedLesson.category || '';
    const localizeCategory = (cat: string): string => {
      const trimmed = cat.trim();
      if (!trimmed) return selectedLang === 'EN' ? 'Guided Class' : 'Clase Guiada';
      if (selectedLang === 'EN') return trimmed;
      const lower = trimmed.toLowerCase();
      if (lower === 'career & business') return 'Negocios y Carrera';
      if (lower === 'civics & rights') return 'Cívica y Derechos';
      if (lower === 'health & living') return 'Salud y Bienestar';
      if (lower === 'travel & transit') return 'Viajes y Tránsito';
      if (lower === 'daily life') return 'Vida Diaria';
      if (lower === 'teacher assignment') return 'Clase Asignada';
      if (lower === 'personal class' || lower === 'custom class') return 'Clase Personalizada';
      return trimmed;
    };
    const category = localizeCategory(rawCategory);

    // Build a clear, descriptive summary of what the class is and what the learner practices
    const description =
      (catalogMatch?.subtitle || catalogMatch?.objective) ||
      activeGuidedLesson.subtitle ||
      activeGuidedLesson.objective ||
      activeGuidedLesson.instructions ||
      (selectedLang === 'EN'
        ? 'Interactive spoken English coaching session tailored to real-world communication.'
        : 'Sesión interactiva de práctica oral en inglés enfocada en comunicación real.');

    const whatItIs =
      catalogMatch?.whatItIs ||
      activeGuidedLesson.whatItIs ||
      (selectedLang === 'EN' ? 'Interactive Class' : 'Clase Interactiva');

    const thumbnailUrl =
      catalogMatch?.imageUrl ||
      getLessonIllustrationUrl(activeGuidedLesson.id, title, rawCategory) ||
      activeGuidedLesson.imageUrl;

    const estimatedMinutes = Math.max(
      60,
      activeGuidedLesson.estimatedMinutes ||
        matchedAssignment?.estimatedMinutes ||
        catalogMatch?.estimatedMinutes ||
        60
    );

    const formattedDuration =
      estimatedMinutes === 60
        ? '1 hr'
        : estimatedMinutes > 60
          ? (estimatedMinutes % 60 === 0
              ? `${estimatedMinutes / 60} hrs`
              : `${Math.floor(estimatedMinutes / 60)} hr ${estimatedMinutes % 60} min`)
          : `${estimatedMinutes} min`;

    const level =
      activeGuidedLesson.level ||
      matchedAssignment?.level ||
      catalogMatch?.level ||
      'B2';

    const resolvedOrigin = activeGuidedLesson.origin || matchedAssignment?.origin;
    const assignedBy =
      activeGuidedLesson.assignedBy ||
      matchedAssignment?.teacherName ||
      (resolvedOrigin === 'student'
        ? (selectedLang === 'EN' ? 'Personal Goal' : 'Tu Plan Personal')
        : 'USA Voyager');

    return {
      title,
      category,
      description,
      whatItIs,
      thumbnailUrl,
      estimatedMinutes,
      formattedDuration,
      level,
      assignedBy,
      origin: resolvedOrigin
    };
  }, [activeGuidedLesson, selectedLang]);

  const [isDiagnosticOpen, setIsDiagnosticOpen] = useState(false);

  // Reset inactivity timer on any explicit user gesture (click, touch, keystroke)
  useEffect(() => {
    const handleUserActivity = () => {
      recordInteraction();
    };
    window.addEventListener('pointerdown', handleUserActivity, { passive: true });
    window.addEventListener('keydown', handleUserActivity, { passive: true });
    window.addEventListener('touchstart', handleUserActivity, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('touchstart', handleUserActivity);
    };
  }, [recordInteraction]);
  const handleAskVoyager = useCallback((prompt: string) => {
    // Prevent overlapping audio sessions by stopping any previous explanation immediately
    stopPlayback();
    if (isNonBillablePrompt(prompt)) {
      setIsNonBillableSession(true);
    }
    if (isPaused) resume();
    const liveSnapshot = buildVoyagerLiveSystemSnapshot({
      selectedLang,
      scores: {
        pronunciation: scores?.pronunciation,
        fluency: scores?.naturalness,
        vocabulary: scores?.vocabulary,
        grammar: scores?.grammar,
        confidence: scores?.confidence,
      },
      activeTab: rightPanelTab,
    });
    const enrichedPrompt = prompt.includes('[LIVE_VOYAGER_ECOSYSTEM_STATE')
      ? prompt
      : `${liveSnapshot}\n\n${prompt}`;
    const socketOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN;
    if (!isConnected || !socketOpen) {
      connect(enrichedPrompt, true);
    } else {
      const sent = sendText(enrichedPrompt);
      if (!sent) {
        connect(enrichedPrompt, true);
      }
    }
  }, [isConnected, isPaused, connect, resume, sendText, stopPlayback, wsRef, selectedLang, scores, rightPanelTab]);

  const handleExplainMyLessonsMenu = useCallback(() => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }

    if (myLessonsExplainTimerRef.current !== null) {
      window.clearTimeout(myLessonsExplainTimerRef.current);
      myLessonsExplainTimerRef.current = null;
    }

    if (isExplainingMyLessonsMenu) {
      stopPlayback();
      setIsExplainingMyLessonsMenu(false);
      return;
    }

    setIsExplainingMyLessonsMenu(true);
    myLessonsExplainTimerRef.current = window.setTimeout(() => {
      setIsExplainingMyLessonsMenu(false);
      myLessonsExplainTimerRef.current = null;
    }, 7000);

    const prompt =
      selectedLang === 'EN'
        ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Briefly introduce My Lessons (where they can filter lessons by All, Teacher, Voyager, or Student and click any row to practice right away) and warmly offer to create a custom lesson tailored to an appropriate educational topic or English goal by voice (using \`create_custom_lesson\`).
Keep your opening offer concise (2-3 sentences) and end by asking which lesson or topic they would like to practice today.
MANDATORY: Speak aloud in your official Voyager voice only.`
        : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Presenta brevemente Mis Lecciones (donde puede filtrar sus lecciones por Todas, Profe, Voyager o Estudiante y hacer clic en cualquier fila para practicar de inmediato) y ofrécete amablemente a crearle una lección personalizada por voz sobre un tema educativo apropiado o meta de inglés específica (usando \`create_custom_lesson\`).
Mantén tu ofrecimiento claro y conciso (2-3 oraciones) y termina preguntando qué lección o tema le gustaría practicar hoy.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;

    handleAskVoyager(prompt);
  }, [isExplainingMyLessonsMenu, stopPlayback, selectedLang, handleAskVoyager]);

  useEffect(() => {
    return () => {
      if (myLessonsExplainTimerRef.current !== null) {
        window.clearTimeout(myLessonsExplainTimerRef.current);
      }
    };
  }, []);

  // Real-time cross-card awareness: whenever ANY Index Card updates (membership plan switch,
  // accepted suggestion, started/completed lesson, custom class, calendar task, or private teacher request),
  // immediately sync Voyager AI silently if connected so it never references stale plan or card state.
  useEffect(() => {
    const handleEcosystemChange = (ev: Event) => {
      const detail = (ev as CustomEvent<VoyagerEcosystemEventDetail>)?.detail;
      if (!detail || !isConnected) return;
      const socketOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN;
      if (!socketOpen) return;
      const liveSnapshot = buildVoyagerLiveSystemSnapshot({
        selectedLang,
        scores: {
          pronunciation: scores?.pronunciation,
          fluency: scores?.naturalness,
          vocabulary: scores?.vocabulary,
          grammar: scores?.grammar,
          confidence: scores?.confidence,
        },
        activeTab: rightPanelTab,
      });
      const syncMsg = `[SYSTEM STATE SYNC — SILENT UPDATE, DO NOT SPEAK ALOUD UNLESS THE STUDENT ASKS ABOUT IT: Index Card "${detail.sourceCard}" updated (${detail.kind}): ${selectedLang === 'EN' ? detail.summaryEn : detail.summaryEs}]\n${liveSnapshot}`;
      sendText(syncMsg);
    };

    window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, handleEcosystemChange);
    return () => {
      window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, handleEcosystemChange);
    };
  }, [isConnected, sendText, wsRef, selectedLang, scores, rightPanelTab]);

  const formatChronometer = useCallback((totalSeconds: number) => {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }, []);

  // Check when user reaches target communication goal
  useEffect(() => {
    if (targetGoalMinutes && secondsElapsed > 0 && secondsElapsed >= targetGoalMinutes * 60 && !hasAchievedMilestone) {
      setHasAchievedMilestone(true);
      try {
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.3);
        gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.5);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.5);
      } catch (e) {
        // ignore audio context restrictions
      }
    }
  }, [secondsElapsed, targetGoalMinutes, hasAchievedMilestone]);

  // Keep Officer Voyager in 100% real-time synchronization with active flashcard on learner's screen
  useEffect(() => {
    const handleFlashcardChanged = (e: Event) => {
      const customEv = e as CustomEvent;
      if (customEv && customEv.detail) {
        const { question, screenIndex, totalQuestions } = customEv.detail;
        if (question) {
          if (question.id) {
            try {
              localStorage.setItem('voyager_civics_flashcard_index', String(question.id - 1));
            } catch (e) {}
          }
          if (isConnected) {
            const syncInstruction = `[SYSTEM INSTRUCTION: Flashcard stack position updated on learner's screen. Now viewing Card #${screenIndex || question.id} of ${totalQuestions || 128} (USCIS Question #${question.id}): "${question.questionEn}". Official Accepted Answers: ${(question.answersEn || []).join('; ')}. Officer Voyager is synchronized with this exact card.]`;
            sendText(syncInstruction);
          }
        }
      }
    };

    window.addEventListener('voyager_flashcard_changed', handleFlashcardChanged);
    return () => {
      window.removeEventListener('voyager_flashcard_changed', handleFlashcardChanged);
    };
  }, [isConnected, sendText]);

  const startOfficialCitizenshipOralExam = useCallback(() => {
    setHasClickedConnect(true);
    setHasInteracted(true);
    setRightPanelTab('chat');
    if (window.location.hash === '#/civics' || window.location.hash === '#civics') {
      window.location.hash = '';
    }

    // Set mode to ADAPTIVE for conversational flexibility during the exam
    setSelectedLang('EN');
    switchMode('ADAPTIVE', 'EN');
    setChosenStartMode('ADAPTIVE');

    const savedAcc = localStorage.getItem('voyager_user_account');
    let studentState: string | undefined = undefined;
    if (savedAcc) {
      try {
        const parsedAcc = JSON.parse(savedAcc);
        studentState = parsedAcc.usState || parsedAcc.state;
      } catch (e) {}
    }

    const oralExamInstruction = ConversationModePolicy.buildOfficialCitizenshipTestInstruction('EN', studentState);

    if (isPaused) {
      resume(true);
    }

    if (isConnected) {
      sendText(oralExamInstruction);
    } else {
      connect(oralExamInstruction, true, 'EN');
    }

    addSystemMessage(
      '🏛️ USCIS Naturalization Civics Test started right here in Live Chat (20 Questions - Strictly English Only). Officer Voyager will ask questions one by one in English.',
      `msg_sys_civics_${Date.now()}`
    );
  }, [isConnected, isPaused, connect, sendText, switchMode, setSelectedLang, resume, setHasInteracted, addSystemMessage]);

  const handleSelectScenario = useCallback((scenarioId: string) => {
    setActiveScenarioId(scenarioId);
    setIsConversationalMenuOpen(false);
    setIsPassportModeMenuOpen(false);
    setIsInputActionsMenuOpen(false);

    // Automatically switch communication mode to ADAPTIVE for any conversational menu selection
    switchMode('ADAPTIVE', selectedLang);
    setChosenStartMode('ADAPTIVE');

    if (isPaused) {
      resume(true);
    }
    setHasClickedConnect(true);
    setHasInteracted(true);
    setRightPanelTab('chat');

    if (scenarioId === 'open') {
      setIsNonBillableSession(false);
      const openPrompt = `[INSTRUCCIÓN DE SISTEMA: Modo "OPEN" (Conversación Abierta - Modo Adaptativo) activado. Conversa con el usuario sobre temas cotidianos o educativos apropiados en Modo Adaptativo, manteniendo tu rol como guía y tutor VOYAGER y adaptando el idioma, velocidad y apoyo según la fluidez del usuario. Cumple estrictamente la Enmienda 1.10 (neutralidad educativa y salvaguardas de contenido no anulables): si surge un tema inapropiado o prohibido, redirige con respeto y sin juzgar hacia la práctica de inglés.]`;
      if (isConnected) {
        sendText(openPrompt);
      } else {
        connect(openPrompt, true, selectedLang);
      }
      return;
    }

    if (scenarioId === 'assessment') {
      setIsNonBillableSession(true);
      stopPlayback();
      const baseAssessmentInstructions = ConversationModePolicy.getEnglishAssessmentSystemInstructions(selectedLang);
      const assessmentInstructions = `[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]\n[ENGLISH_PLACEMENT_DIAGNOSTIC: START]\n${baseAssessmentInstructions}`;
      if (isConnected) {
        sendText(assessmentInstructions);
      } else {
        connect(assessmentInstructions, true, selectedLang);
      }
      addSystemMessage(
        selectedLang === 'EN'
          ? '🎯 English Level Assessment Started (Adaptive Mode)! Voyager will now conduct a live voice-first diagnostic conversation to evaluate your proficiency on the international A1-C2 scale.'
          : '🎯 ¡Evaluación de Nivel de Inglés Iniciada (Modo Adaptativo)! Voyager realizará una conversación diagnóstica por voz en vivo para determinar tu nivel en la escala A1-C2.',
        `msg_sys_assessment_${Date.now()}`
      );
      return;
    }

    if (scenarioId === 'citizenship') {
      setIsNonBillableSession(false);
      startOfficialCitizenshipOralExam();
      return;
    }

    setIsNonBillableSession(false);

    let scenarioPrompt = '';
    switch (scenarioId) {
      case 'vida_diaria':
      case 'daily_life':
      case 'cafe':
      case 'diner':
      case 'hotel':
      case 'gas_station':
      case 'supermarket':
      case 'subway':
        scenarioPrompt = `[INSTRUCCIÓN DE SISTEMA: Misión de práctica conversacional "VIDA DIARIA" iniciada en Modo Adaptativo. Actúa como la guía interactiva VOYAGER para situaciones cotidianas en EE. UU.: cafeterías, diners, recepción de hotel, gasolineras, supermercados y compras. Adapta dinámicamente tu idioma, velocidad y apoyo según la fluidez del usuario. Saluda al usuario de manera cercana y pregúntale en cuál tema desea comenzar.]`;
        break;
      default:
        scenarioPrompt = `[INSTRUCCIÓN DE SISTEMA: Escenario de conversación iniciado en Modo Adaptativo.]`;
        break;
    }

    if (isConnected) {
      sendText(scenarioPrompt);
    } else {
      connect(scenarioPrompt, true, selectedLang);
    }
  }, [isPaused, resume, isConnected, sendText, connect, selectedLang, switchMode, startOfficialCitizenshipOralExam, setHasInteracted, addSystemMessage]);

  const goToCiudadaniaDirectly = useCallback(() => {
    setHasClickedConnect(true);
    setHasInteracted(true);
    setOnboardingStep(4);
    setRightPanelTab('civics');
    window.location.hash = '#/civics';
    if (!isConnected) {
      connect(undefined, true);
    }
  }, [isConnected, connect, setHasInteracted]);

  useEffect(() => {
    const handleHashSync = () => {
      const h = window.location.hash.toLowerCase();
      if (h === '#/admin' || h === '#admin') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setRightPanelTab('admin');
      } else if (h === '#/citizenship' || h === '#citizenship') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setRightPanelTab('citizenship');
      } else if (h === '#/civics' || h === '#civics') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setOnboardingStep(4);
        setRightPanelTab('civics');
      } else if (h === '#/chat' || h === '#chat' || h === '#/charlas' || h === '#charlas') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setIsLiveVoiceActive(false);
        setRightPanelTab('chat');
      } else if (h === '#/teachers' || h === '#teachers') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setRightPanelTab('teachers');
      } else if (h === '#/roadmap' || h === '#roadmap' || h === '#/journey' || h === '#journey') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setRightPanelTab('roadmap');
      } else if (h === '#/shop' || h === '#shop') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setRightPanelTab('shopping');
      } else if (h === '#/settings' || h === '#settings') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setRightPanelTab('settings');
      } else if (h === '#/lessons' || h === '#lessons') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setIsLiveVoiceActive(false);
        setRightPanelTab('lessons');
      } else if (h === '#/conversations' || h === '#conversations') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setIsLiveVoiceActive(false);
        setRightPanelTab('conversations');
      } else if (h === '#/simulations' || h === '#simulations' || h === '#/scenarios' || h === '#scenarios') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setIsLiveVoiceActive(false);
        setRightPanelTab('simulations');
      } else if (h === '#/certificates' || h === '#certificates') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setIsLiveVoiceActive(false);
        setRightPanelTab('certificates');
      } else if (h === '#/membership' || h === '#membership' || h === '#/membresia' || h === '#membresia') {
        setHasClickedConnect(true);
        setHasInteracted(true);
        setIsLiveVoiceActive(false);
        setRightPanelTab('membership');
      } else if (!h || h === '#' || h === '#/') {
        setRightPanelTab('home');
      }
    };

    handleHashSync();
    window.addEventListener('hashchange', handleHashSync);
    return () => window.removeEventListener('hashchange', handleHashSync);
  }, [setHasInteracted]);

 const [hasClickedConnect, setHasClickedConnect] = useState<boolean>(true);
 const [chosenStartMode, setChosenStartMode] = useState<ConversationMode | null>('ADAPTIVE');

 const currentModeObj = useMemo(() => {
   const targetId = activeMode || chosenStartMode || 'ADAPTIVE';
   return modeDetails.find(m => m.id === targetId) || modeDetails[0];
 }, [activeMode, chosenStartMode]);

 const EspIcon = useCallback(({ className }: { className?: string }) => (
   <span className={`font-black text-[10px] tracking-tighter leading-none flex items-center justify-center select-none ${className || ''}`}>
     ESP
   </span>
 ), []);

 const CurrentModeIcon = useMemo(() => {
   switch (currentModeObj.id) {
     case 'ADAPTIVE':
       return Zap;
     case 'BILINGUAL':
       return Sparkles;
     case 'AMERICAN_ENGLISH':
       return Compass;
     case 'LIVE_TRANSLATOR':
       return Languages;
     case 'ENGLISH_ASSESSMENT':
       return Compass;
     case 'SPANISH':
     default:
       return EspIcon;
   }
 }, [currentModeObj, EspIcon]);

 const [onboardingStep, setOnboardingStep] = useState<number>(0);
 const [selectedGoal, setSelectedGoal] = useState<'PROFESSIONAL' | 'ESTUDIO' | 'VIAJANTE' | 'DOCENTES' | null>(null);
 const [selectedLevel, setSelectedLevel] = useState<'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'NOT_SURE' | null>(null);
 const [selectedProfSubGoal, setSelectedProfSubGoal] = useState<'CONSEGUIR_EMPLEO' | 'COMUNICARME_TRABAJO' | 'CRECER_PROFESIONAL' | null>(null);
 const [selectedProfInterest, setSelectedProfInterest] = useState<'EMPRENDEDOR' | 'GERENCIA' | 'MERCADEO' | 'VENTAS' | null>(null);
 const [selectedSchoolLevel, setSelectedSchoolLevel] = useState<'ELEMENTARY_SCHOOL' | 'MIDDLE_SCHOOL' | 'HIGH_SCHOOL' | 'COLLEGE_UNIVERSITY' | 'GRADUATE_SCHOOL' | null>(null);
 const [selectedAcademicGoal, setSelectedAcademicGoal] = useState<'PASS_EXAM' | 'ACADEMIC_SUCCESS' | 'STUDY_ABROAD' | 'IMPROVE_CONVERSATION' | 'GENERAL_KNOWLEDGE' | null>(null);
 const [selectedViajanteSubGoal, setSelectedViajanteSubGoal] = useState<'EXPLORAR' | 'AMISTAD' | 'CULTURA' | null>(null);
 const [selectedDocenteProfile, setSelectedDocenteProfile] = useState<'INDEPENDIENTE' | 'ACADEMIA' | 'ESCUELA' | 'EMPRESA' | null>(null);
 const [selectedDocenteGoal, setSelectedDocenteGoal] = useState<'PERSONALMENTE' | 'EN_LINEA' | 'HIBRIDO' | null>(null);
  const [isResetModalOpen, setIsResetModalOpen] = useState<boolean>(false);
  const [isResettingSystem, setIsResettingSystem] = useState<boolean>(false);
  const [resetSystemNotice, setResetSystemNotice] = useState<string | null>(null);

  const handleSystemReset = (type: 'all' | 'progress' | 'chat' | 'cache') => {
    setIsResettingSystem(true);
    setTimeout(() => {
      if (type === 'all' || type === 'progress') {
        localStorage.removeItem('voyager_civics_progress');
        localStorage.removeItem('voyager_streak_data');
        localStorage.removeItem('voyager_english_assessment');
      }
      if (type === 'all' || type === 'chat') {
        localStorage.removeItem('voyager_chat_history');
      }
      if (type === 'all' || type === 'cache') {
        localStorage.removeItem('voyager_onboarding_completed');
        localStorage.removeItem('voyager_user_account');
      }
      setIsResettingSystem(false);
      setResetSystemNotice(
        selectedLang === 'EN'
          ? 'System reset completed successfully.'
          : 'Reinicio del sistema completado con éxito.'
      );
      setTimeout(() => setResetSystemNotice(null), 3500);
      window.dispatchEvent(new Event('voyager_profile_updated'));
    }, 600);
  };

  const [adminViewMode, setAdminViewMode] = useState<'admin' | 'chat' | 'admin2' | 'profes' | 'estudiantes' | 'economia' | 'financias' | 'ux'>('admin');
  const [studentSubTab, setStudentSubTab] = useState<'ruta' | 'civica' | 'evaluacion'>('ruta');
  const [userPassword, setUserPassword] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('voyager_user_account');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.password) return parsed.password;
      }
    } catch (e) {}
    return '';
  });
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showPasswordInfo, setShowPasswordInfo] = useState<boolean>(false);
  const [showInlineEmailFields, setShowInlineEmailFields] = useState<boolean>(false);
 const [contactMessage, setContactMessage] = useState<string>('');
 const [contactSubmitted, setContactSubmitted] = useState<boolean>(false);
 const [explanationCountdown, setExplanationCountdown] = useState<number | null>(null);
 const [showReviewScreen, setShowReviewScreen] = useState<boolean>(false);
 const [isDictationActive, setIsDictationActive] = useState<boolean>(false);
 const isDictationActiveRef = useRef<boolean>(false);
 const recognitionRef = useRef<any>(null);
 const initialDictationTextRef = useRef<string>('');
 const wasPausedForDictationRef = useRef<boolean>(false);

  useEffect(() => {
    isDictationActiveRef.current = isDictationActive;
    if (!isDictationActive) {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (e) {}
        recognitionRef.current = null;
      }
      return;
    }

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }

    initialDictationTextRef.current = inputText;

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setIsDictationActive(false);
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = selectedLang === 'EN' ? 'en-US' : 'es-US';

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
        const base = initialDictationTextRef.current;
        const separator = base && !base.endsWith(' ') && fullSpeech && !fullSpeech.startsWith(' ') ? ' ' : '';
        const transcribedText = base + (fullSpeech ? separator + fullSpeech : '');
        setInputText(transcribedText);
        setFullScreenInput(transcribedText);
        setLastUserVoiceTranscription(fullSpeech);
      };

      recognition.onerror = (event: any) => {
        console.warn('SpeechRecognition error:', event);
        isDictationActiveRef.current = false;
        setIsDictationActive(false);

        const errType = event?.error;
        if (errType === 'not-allowed' || errType === 'service-not-allowed') {
          addSystemMessage(selectedLang === 'EN' 
            ? '⚠️ Microphone permission was denied by your browser. Please allow microphone access in your browser or type your response in the chat box.' 
            : '⚠️ El permiso de micrófono fue denegado por tu navegador. Habilita el acceso al micrófono en la barra de direcciones o escribe tu respuesta en el chat.');
        } else if (errType && errType !== 'no-speech' && errType !== 'aborted') {
          addSystemMessage(selectedLang === 'EN'
            ? `⚠️ Speech recognition note: ${errType}. You can also type your message directly in the text box.`
            : `⚠️ Nota de reconocimiento de voz: ${errType}. También puedes escribir tu mensaje directamente en el chat.`);
        }
      };

      recognition.onend = () => {
        if (isPaused) {
          isDictationActiveRef.current = false;
          setIsDictationActive(false);
          return;
        }

        if (isDictationActiveRef.current) {
          setTimeout(() => {
            if (
              !isPaused &&
              isDictationActiveRef.current &&
              recognitionRef.current === recognition
            ) {
              try {
                recognition.start();
              } catch (e) {
                console.warn('SpeechRecognition restart failed:', e);
                isDictationActiveRef.current = false;
                setIsDictationActive(false);
              }
            }
          }, 300);
        } else {
          setIsDictationActive(false);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.error('SpeechRecognition initialization error:', err);
      setIsDictationActive(false);
    }
  }, [isDictationActive, selectedLang]);
 const [isFadingMascot, setIsFadingMascot] = useState<boolean>(false);
 const [activePolicyModal, setActivePolicyModal] = useState<'privacy' | 'terms' | 'copyright' | 'contact' | 'about' | null>(null);
 const [authModalMode, setAuthModalMode] = useState<'email' | 'google' | null>(null);
 const [authEmail, setAuthEmail] = useState<string>('');
 const [authPassword, setAuthPassword] = useState<string>('');
 const [authName, setAuthName] = useState<string>('');
 const [authIsRegister, setAuthIsRegister] = useState<boolean>(true);
 const [authNotification, setAuthNotification] = useState<string | null>(null);

  const handleGuestLogin = () => {
    const guestName = selectedLang === 'EN' ? 'Guest' : 'Invitado';
    setUserName(guestName);
    setUserEmail('');
    const guestProfile = {
      name: guestName,
      email: '',
      provider: 'Guest',
      plan: 'FREE' as const,
      onboardingCompleted: true
    };
    saveUserProfile(auth.currentUser?.uid || '', guestProfile);
    try {
      localStorage.setItem('voyager_user_account', JSON.stringify(guestProfile));
      window.dispatchEvent(new Event('voyager_profile_updated'));
    } catch (e) {}
    setAuthModalMode(null);
    setOnboardingStep(0);
    setRightPanelTab('roadmap');
    setHasInteracted(true);
    setAuthNotification(selectedLang === 'EN' ? 'Entered as Guest!' : '¡Entrando como invitado!');
    setTimeout(() => {
      setAuthNotification(null);
    }, 4000);
  };

  const handleGoogleLogin = async () => {
    try {
      const result = await googleSignIn();
      if (result?.user) {
        const uid = result.user.uid;
        // Disconnect any prior Guest or different-account WebSocket immediately so sessions never mix
        if (activeSessionUidRef.current !== uid) {
          if (isConnected) {
            try { disconnect(); } catch {}
          }
          clearAllUserScopedClientStorage();
          conversationMemory.resetForAccountBoundary(uid);
          learningProfile.resetForAccountBoundary(uid);
          setChatMessages([]);
          setSavedChats([]);
          setActiveGuidedLesson(null);
          activeSessionUidRef.current = uid;
          hasSpokenPageWelcomeRef.current = false;
          lastGreetedUidRef.current = null;
        }

        setAuthUser(result.user);
        setAuthReady(true);
        setProfileLoadedForUid(null);

        const verifiedCtx = await fetchServerAuthContext(result.user, true);
        const synced = await syncOrMigrateUserOnAuth(result.user);
        setVerifiedProfileDoc(synced);
        setProfileLoadedForUid(uid);

        const resolved = resolveVerifiedUserIdentity({
          authUser: result.user,
          profile: synced,
          authReady: true,
          profileLoadedForUid: uid,
        });

        const finalEmail = verifiedCtx?.email || resolved.email || (result.user.email || '').toLowerCase().trim();
        const finalName = resolved.fullName || '';
        const photoURL = resolved.photoURL || '';

        setUserName(finalName);
        setUserLastName(resolved.lastName || '');
        setUserEmail(finalEmail);
        if (photoURL) {
          setAdminPhotoUrl(photoURL);
          setAdminImgError(false);
        }

        const needsWelcomeQuestionnaire = shouldStartWelcomeQuestionnaire(synced);
        try {
          const mergedProfile: Partial<UserProfileData> = {
            ...synced,
            uid,
            ...(finalName ? { name: finalName } : {}),
            ...(resolved.firstName ? { firstName: resolved.firstName } : {}),
            ...(resolved.lastName ? { lastName: resolved.lastName } : {}),
            email: finalEmail,
            provider: 'Google',
            photoURL,
            avatarUrl: photoURL,
            onboardingCompleted: needsWelcomeQuestionnaire ? false : (synced.onboardingCompleted ?? true),
            ...(needsWelcomeQuestionnaire ? { welcomeQuestionnaireCompleted: false } : {}),
            loginTime: new Date().toISOString()
          };
          await saveUserProfile(uid, mergedProfile);
          setVerifiedProfileDoc((prev) => ({ ...(prev || {}), ...mergedProfile } as UserProfileData));
          window.dispatchEvent(new Event('voyager_profile_updated'));
        } catch (e) {}

        AdminRoleSimProvider.resetToDefault();
        setAuthModalMode(null);
        setOnboardingStep(0);
        if (needsWelcomeQuestionnaire) {
          setWelcomeQuestionnaire(createInitialQuestionnaireState(synced, true));
          setRightPanelTab('chat');
        } else {
          setWelcomeQuestionnaire((prev) => (prev.active ? { ...prev, active: false } : prev));
          setRightPanelTab('roadmap');
          setRoadmapSubTab('welcome');
        }
        setHasInteracted(true);
        setAuthNotification(
          resolved.firstName
            ? (selectedLang === 'EN' ? `Welcome, ${resolved.firstName}!` : `¡Bienvenido, ${resolved.firstName}!`)
            : (selectedLang === 'EN' ? 'Signed in with Google successfully!' : '¡Sesión iniciada con Google!')
        );
        setTimeout(() => {
          setAuthNotification(null);
        }, 4000);
      }
    } catch (err: any) {
      console.error('Google login error:', err);
      const rawErrorMsg = err?.code ? `${err.code}: ${err.message}` : (err?.message || String(err));
      setAuthNotification(rawErrorMsg);
    }
  };
  const handlePerformEmailAuth = async (isRegisterVal: boolean, nameVal: string, emailVal: string, passVal: string) => {
    if (!emailVal || !passVal) return;

    const finalEmail = emailVal.includes('@') ? emailVal.trim() : emailVal.trim().toLowerCase().replace(/[^a-z0-9]/g, "") + "@usavoyager.com";
    const sanitizedInputName = sanitizeVerifiedName(nameVal) || '';

    let authedUser: FirebaseUser;
    try {
      if (isRegisterVal) {
        authedUser = await emailSignUp(finalEmail, passVal, sanitizedInputName);
      } else {
        authedUser = await emailSignIn(finalEmail, passVal);
      }
    } catch (authErr: any) {
      console.warn('Firebase Auth email operation error:', authErr?.code || authErr?.message || 'auth_failed');
      setAuthNotification(
        selectedLang === 'EN'
          ? 'Invalid email or password. Please verify your credentials and try again.'
          : 'Correo o contraseña incorrectos. Verifica tus credenciales e intenta de nuevo.'
      );
      return;
    }

    const uid = authedUser.uid;
    if (activeSessionUidRef.current !== uid) {
      if (isConnected) {
        try { disconnect(); } catch {}
      }
      clearAllUserScopedClientStorage();
      conversationMemory.resetForAccountBoundary(uid);
      learningProfile.resetForAccountBoundary(uid);
      setChatMessages([]);
      setSavedChats([]);
      setActiveGuidedLesson(null);
      activeSessionUidRef.current = uid;
      hasSpokenPageWelcomeRef.current = false;
      lastGreetedUidRef.current = null;
    }

    setAuthUser(authedUser);
    setAuthReady(true);
    setProfileLoadedForUid(null);

    await fetchServerAuthContext(authedUser, true);
    const synced = await syncOrMigrateUserOnAuth(authedUser);
    const preferredSeedName = sanitizeVerifiedName(synced?.name) || sanitizeVerifiedName(authedUser.displayName) || sanitizedInputName;
    const needsWelcomeQuestionnaire = isRegisterVal || shouldStartWelcomeQuestionnaire(synced);
    const updatedProfile = await saveUserProfile(uid, {
      ...synced,
      uid,
      ...(preferredSeedName ? { name: preferredSeedName } : {}),
      email: authedUser.email || finalEmail,
      provider: 'Email',
      photoURL: authedUser.photoURL || synced?.photoURL || '',
      avatarUrl: authedUser.photoURL || synced?.avatarUrl || '',
      isRegister: isRegisterVal,
      onboardingCompleted: needsWelcomeQuestionnaire ? false : (synced?.onboardingCompleted ?? true),
      ...(needsWelcomeQuestionnaire ? { welcomeQuestionnaireCompleted: false } : {}),
      loginTime: new Date().toISOString()
    });
    setVerifiedProfileDoc(updatedProfile);
    setProfileLoadedForUid(uid);

    const resolved = resolveVerifiedUserIdentity({
      authUser: authedUser,
      profile: updatedProfile,
      authReady: true,
      profileLoadedForUid: uid,
    });

    setUserName(resolved.fullName || '');
    setUserLastName(resolved.lastName || '');
    setUserEmail(resolved.email || authedUser.email || finalEmail);
    if (resolved.photoURL) {
      setAdminPhotoUrl(resolved.photoURL);
      setAdminImgError(false);
    }
    window.dispatchEvent(new Event('voyager_profile_updated'));

    AdminRoleSimProvider.resetToDefault();
    setAuthModalMode(null);
    setOnboardingStep(0);
    if (needsWelcomeQuestionnaire) {
      setWelcomeQuestionnaire(createInitialQuestionnaireState(updatedProfile, true));
      setRightPanelTab('chat');
    } else {
      setWelcomeQuestionnaire((prev) => (prev.active ? { ...prev, active: false } : prev));
      setRightPanelTab('roadmap');
    }
    setHasInteracted(true);
    const msg = isRegisterVal
      ? (selectedLang === 'EN'
          ? `Account created! Verification email sent to ${finalEmail}. (Check inbox or Spam folder).`
          : `¡Cuenta creada! Se envió un correo de verificación a ${finalEmail}. (Revisa tu bandeja de entrada o Spam).`)
      : resolved.firstName
      ? (selectedLang === 'EN' ? `Welcome back, ${resolved.firstName}!` : `¡Bienvenido de nuevo, ${resolved.firstName}!`)
      : (selectedLang === 'EN' ? 'Welcome back!' : '¡Bienvenido de nuevo!');
    setAuthNotification(msg);
    setTimeout(() => {
      setAuthNotification(null);
    }, 6000);
  };

  const handleEmailAuthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail) return;
    handlePerformEmailAuth(authIsRegister, authName, authEmail, authPassword);
  };


  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [cartCount, setCartCount] = useState<number>(0);
  const [hasVisitedShopping, setHasVisitedShopping] = useState<boolean>(false);

  const isProfileCompleted = useMemo(() => {
    const nameVal = (visitorFullName || userName || '').trim();
    const emailVal = (userEmail || '').trim();
    
    const isNameValid = Boolean(nameVal && !['Guest', 'Invitado', 'Invitado Voyager', 'Guest Voyager', 'Learner', 'Estudiante'].includes(nameVal));
    const isEmailValid = Boolean(emailVal && emailVal.includes('@') && !emailVal.includes('learner@usavoyager.com'));

    if (isNameValid || isEmailValid) return true;

    try {
      const saved = localStorage.getItem('voyager_user_account');
      if (saved) {
        const parsed = JSON.parse(saved);
        const pName = (parsed.name || '').trim();
        const pEmail = (parsed.email || '').trim();
        if (pName && !['Guest', 'Invitado', 'Invitado Voyager', 'Guest Voyager', 'Learner', 'Estudiante'].includes(pName)) return true;
        if (pEmail && pEmail.includes('@') && !pEmail.includes('learner@usavoyager.com')) return true;
      }
    } catch (e) {}
    return false;
  }, [visitorFullName, userName, userEmail]);

  const [savedChats, setSavedChats] = useState<SavedChatSession[]>(() => {
    return readUidScopedArrayStorage<SavedChatSession>('voyager_saved_chats', auth.currentUser?.uid);
  });

  const uniqueDeliberateChatsCount = useMemo(() => {
    const safeChats = Array.isArray(savedChats) ? savedChats : [];
    const deliberate = safeChats.filter(c => c.isDeliberatelySaved !== false);
    const titles = new Set<string>();
    deliberate.forEach(c => {
      const key = (c.lessonId || (c.title || '').trim().toLowerCase()).replace(/\.+$/, '');
      titles.add(key);
    });
    return titles.size;
  }, [savedChats]);

  // Automated safety backup of all saved conversations to ensure zero data loss
  useEffect(() => {
    try {
      const existing = localStorage.getItem('voyager_saved_chats');
      if (existing && !localStorage.getItem('voyager_saved_chats_backup_v1')) {
        localStorage.setItem('voyager_saved_chats_backup_v1', existing);
      }
    } catch (e) {}
  }, []);


  // Ensure STAR Method interview opening question is present if chat is empty
  useEffect(() => {
    if (activeGuidedLesson && (!chatMessages || chatMessages.length === 0)) {
      const shortIntro = selectedLang === 'EN'
        ? "Welcome! Let's practice your job interview using the STAR method. Tell me about a challenging situation at work and how you handled it."
        : "¡Te doy la bienvenida! Vamos a practicar tu entrevista de trabajo usando el método STAR. Cuéntame sobre una situación difícil o desafiante que hayas enfrentado en el trabajo y cómo la resolviste.";
      setChatMessages([
        {
          id: 'msg_guided_star_welcome',
          sender: 'assistant',
          text: shortIntro,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          timeMs: Date.now()
        }
      ]);
    }
  }, [activeGuidedLesson, selectedLang, chatMessages, setChatMessages]);

  const [currentBookmarkedChatId, setCurrentBookmarkedChatId] = useState<string | null>(null);
  const [showBookmarkToast, setShowBookmarkToast] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);
  const [showRequireProfileModal, setShowRequireProfileModal] = useState(false);

  const triggerToast = useCallback((msg: string) => {
    setToastText(msg);
    setShowBookmarkToast(true);
    setTimeout(() => {
      setShowBookmarkToast(false);
    }, 3500);
  }, []);

  // American Letter Grading & Automatic Lesson Evaluation System
  const [lastEvaluatedLessonKey, setLastEvaluatedLessonKey] = useState<string | null>(null);

  const triggerAutomaticLessonEvaluation = useCallback((lessonToEvaluate?: ActiveGuidedLessonState, messagesToEvaluate?: ChatMessage[]) => {
    const targetLesson = lessonToEvaluate || activeGuidedLesson;
    const targetMessages = messagesToEvaluate || chatMessages;
    if (!targetLesson) return;

    // Avoid duplicate evaluation loops on the exact same message count
    const evalKey = `${targetLesson.id}_${targetMessages.length}`;
    if (lastEvaluatedLessonKey === evalKey) return;
    setLastEvaluatedLessonKey(evalKey);

    // Calculate 6-criteria rubric and letter grade (A-F) based on actual demonstrated performance
    const evaluation = evaluateLessonPerformance(
      targetLesson.id,
      targetLesson.title,
      targetLesson.category,
      targetLesson.level,
      targetMessages,
      secondsElapsed,
      scores,
      selectedLang
    );

    // Save attempt to localStorage (preserves all previous attempts)
    saveLessonEvaluationRecord(evaluation);

    // Generate natural spoken and structured written feedback
    const feedback = generateEvaluationFeedback(evaluation, selectedLang);

    // Deliver directly in the conversation stream as an assistant message
    const evalMessage: ChatMessage = {
      id: `msg_eval_${Date.now()}`,
      sender: 'assistant',
      text: feedback.formattedMessage,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      timeMs: Date.now(),
      isEvaluation: true,
      evaluationRecord: evaluation
    };

    setChatMessages(prev => [...prev, evalMessage]);

    // Speak evaluation naturally aloud exclusively through Voyager's authentic voice engine
    voyagerVoice.speak(feedback.spokenText, {
      isConnected,
      sendLiveText: sendText,
      lang: selectedLang
    });

    // Update active lesson progress to 100% (or completed) in active lessons
    try {
      const activeRaw = localStorage.getItem('voyager_active_lessons');
      const currentActive = activeRaw ? JSON.parse(activeRaw) : [];
      const updated = currentActive.map((l: any) => {
        if (l.lessonId === targetLesson.id || l.id === targetLesson.id || l.title === targetLesson.title) {
          return {
            ...l,
            status: evaluation.passed ? 'completed' : 'needs_practice',
            progressPercentage: evaluation.passed ? 100 : Math.max(l.progressPercentage || 0, 75),
            lastGrade: evaluation.letterGrade,
            lastScore: evaluation.numericalScore,
            completedAt: new Date().toISOString()
          };
        }
        return l;
      });
      localStorage.setItem('voyager_active_lessons', JSON.stringify(updated));
      window.dispatchEvent(new Event('voyager_active_lessons_updated'));
      window.dispatchEvent(new CustomEvent('voyager_lesson_attempts_updated', { detail: evaluation }));
    } catch (e) {}

    // Update active guided lesson state with evaluated grade and score
    setActiveGuidedLesson(prev => prev ? {
      ...prev,
      lastGrade: evaluation.letterGrade,
      lastScore: evaluation.numericalScore,
      progressPercentage: 100,
      accumulatedActiveSeconds: secondsElapsed
    } : prev);

    // If teacher assignment is linked, update its status and evaluation feedback
    if (targetLesson.rawAssignment) {
      updateUnifiedAssignmentStatus(
        targetLesson.rawAssignment,
        evaluation.passed ? 'COMPLETED' : 'IN_PROGRESS',
        evaluation.passed ? 100 : Math.max(targetLesson.progressPercentage || 0, 75),
        feedback.spokenText
      ).catch(() => {});
    }

    triggerToast(
      selectedLang === 'EN'
        ? `🎓 Lesson Evaluation Completed: Grade ${evaluation.letterGrade} (${evaluation.numericalScore}%)`
        : `🎓 Evaluación Completada: Nota ${evaluation.letterGrade} (${evaluation.numericalScore}%)`
    );
  }, [activeGuidedLesson, chatMessages, lastEvaluatedLessonKey, scores, secondsElapsed, selectedLang, setChatMessages, triggerToast]);

  const checkAndTriggerProgression = useCallback((lesson: ActiveGuidedLessonState, messages: ChatMessage[]) => {
    const progression = trackLessonProgression(
      lesson.id,
      lesson.title,
      messages,
      lessonElapsedSeconds,
      lesson.estimatedMinutes || 60
    );
    const totalSecs = Math.max(60, (lesson.estimatedMinutes || 60) * 60);
    const timePct = Math.min(100, Math.round((lessonElapsedSeconds / totalSecs) * 100));
    const nextProgressPct = Math.min(100, Math.max(lesson.progressPercentage || 0, progression.progressPercentage, timePct));
    if (nextProgressPct !== lesson.progressPercentage) {
      setActiveGuidedLesson(prev => prev && prev.id === lesson.id ? { 
        ...prev, 
        progressPercentage: nextProgressPct,
        accumulatedActiveSeconds: lessonElapsedSeconds
      } : prev);
      persistPerLessonProgress(lesson.id, lessonElapsedSeconds, nextProgressPct);

      // Keep assignment progress percentage in sync
      if (lesson.rawAssignment && nextProgressPct > (lesson.rawAssignment.progressPercentage || 0)) {
        updateUnifiedAssignmentStatus(
          lesson.rawAssignment,
          nextProgressPct >= 100 ? 'COMPLETED' : 'IN_PROGRESS',
          nextProgressPct
        ).catch(() => {});
      }
    }

    if (progression.isReadyForEvaluation) {
      triggerAutomaticLessonEvaluation(lesson, messages);
    }
  }, [lessonElapsedSeconds, persistPerLessonProgress, triggerAutomaticLessonEvaluation]);

  // Automatically track progression and trigger natural lesson evaluation
  useEffect(() => {
    if (!activeGuidedLesson || chatMessages.length === 0) return;
    checkAndTriggerProgression(activeGuidedLesson, chatMessages);
  }, [activeGuidedLesson, chatMessages, checkAndTriggerProgression]);

  // Independent per-lesson 1-second timer (only ticks while actively studying THIS lesson in chat)
  useEffect(() => {
    if (!hasClickedConnect || isPaused || rightPanelTab !== 'chat' || !activeGuidedLesson?.id) return;
    const totalSecs = Math.max(60, (activeGuidedLesson.estimatedMinutes || 60) * 60);
    const intervalId = window.setInterval(() => {
      setLessonElapsedSeconds(prev => (prev < totalSecs ? prev + 1 : totalSecs));
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [hasClickedConnect, isPaused, rightPanelTab, activeGuidedLesson?.id, activeGuidedLesson?.estimatedMinutes]);

  // Persist per-lesson elapsed seconds & progress without polluting other lessons
  useEffect(() => {
    if (!activeGuidedLesson?.id) return;
    const totalSecs = Math.max(60, (activeGuidedLesson.estimatedMinutes || 60) * 60);
    const timePct = Math.min(100, Math.round((lessonElapsedSeconds / totalSecs) * 100));
    const combinedPct = Math.min(100, Math.max(0, activeGuidedLesson.progressPercentage || 0, timePct));
    persistPerLessonProgress(activeGuidedLesson.id, lessonElapsedSeconds, combinedPct);
  }, [activeGuidedLesson?.id, activeGuidedLesson?.estimatedMinutes, activeGuidedLesson?.progressPercentage, lessonElapsedSeconds, persistPerLessonProgress]);

  const handleRepeatLesson = useCallback((lessonId: string) => {
    setLastEvaluatedLessonKey(null);
    const shortIntro = selectedLang === 'EN'
      ? "Let's practice again to improve your score! Let's review the areas that need reinforcement and try a new attempt."
      : "¡Practiquemos de nuevo para mejorar tu calificación! Repasemos las áreas de oportunidad y comencemos un nuevo intento.";
    setChatMessages([
      {
        id: `msg_repeat_${Date.now()}`,
        sender: 'assistant',
        text: shortIntro,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        timeMs: Date.now()
      }
    ]);
    setLessonElapsedSeconds(0);
    setActiveGuidedLesson(prev => prev ? { ...prev, progressPercentage: 0, accumulatedActiveSeconds: 0 } : prev);
    persistPerLessonProgress(lessonId, 0, 0);

    voyagerVoice.speak(shortIntro, {
      isConnected,
      sendLiveText: sendText,
      lang: selectedLang
    });
  }, [selectedLang, setChatMessages, persistPerLessonProgress, isConnected, sendText]);

  const [adminPhotoUrl, setAdminPhotoUrl] = useState<string>(() => {
    try {
      const uid = auth.currentUser?.uid || null;
      if (!uid) return '';
      if (auth.currentUser?.photoURL) return auth.currentUser.photoURL;
      const scoped = getLocalProfileCache(uid);
      if (scoped?.photoURL || scoped?.avatarUrl) return scoped.photoURL || scoped.avatarUrl || '';
    } catch (e) {}
    return '';
  });
  const [adminImgError, setAdminImgError] = useState(false);

  useEffect(() => {
    if (adminPhotoUrl) {
      setAdminImgError(false);
    }
  }, [adminPhotoUrl]);

  // Keep Passport "Mis Lecciones" popover synced with Teacher, Voyager, and Student lessons
  useEffect(() => {
    let cancelled = false;
    const syncMyLessonsMenu = async () => {
      try {
        const storedProfile = getLocalProfileCache() as any;
        const studentId = storedProfile?.studentId || authUser?.uid || 'STU-001';
        const studentEmail = authUser?.email || userEmail || 'theorangesnowman@gmail.com';
        const res = await fetchUnifiedStudentAssignments(studentId, studentEmail);
        if (!cancelled) {
          setMyLessonsMenuAssignments(
            res.assignments && res.assignments.length > 0 ? res.assignments : DEMO_ASSIGNMENTS
          );
        }
      } catch {
        if (!cancelled) {
          setMyLessonsMenuAssignments(DEMO_ASSIGNMENTS);
        }
      }
      if (typeof window !== 'undefined' && !cancelled) {
        try {
          const saved = localStorage.getItem('voyager_active_lessons');
          setMyLessonsMenuActiveSaved(saved ? JSON.parse(saved) : []);
        } catch {
          setMyLessonsMenuActiveSaved([]);
        }
      }
    };

    syncMyLessonsMenu();
    window.addEventListener('voyager_assignments_updated', syncMyLessonsMenu);
    window.addEventListener('voyager_active_lessons_updated', syncMyLessonsMenu);
    window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, syncMyLessonsMenu);
    window.addEventListener('storage', syncMyLessonsMenu);
    return () => {
      cancelled = true;
      window.removeEventListener('voyager_assignments_updated', syncMyLessonsMenu);
      window.removeEventListener('voyager_active_lessons_updated', syncMyLessonsMenu);
      window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, syncMyLessonsMenu);
      window.removeEventListener('storage', syncMyLessonsMenu);
    };
  }, [authUser?.uid, authUser?.email, userEmail, isConversationalMenuOpen]);

  const [serverAuth, setServerAuth] = useState<ServerAuthContext | null>(() => getCachedServerAuthContext());

  useEffect(() => {
    const unsub = subscribeServerAuthContext((ctx) => {
      setServerAuth(ctx);
    });
    return () => unsub();
  }, []);

  const [activeSimRole] = useAdminRoleSim();

  const isLoggedIn = useMemo(() => {
    return Boolean(authUser || auth.currentUser);
  }, [authUser]);

  useEffect(() => {
    isLoggedInRef.current = isLoggedIn;
  }, [isLoggedIn]);

  const isCurrentUserAdmin = useMemo(() => {
    if (!isLoggedIn) return false;
    return Boolean(serverAuth?.authenticated && serverAuth.isAdmin);
  }, [isLoggedIn, serverAuth]);

  // Passport color & role experience are exclusively bound to organizational role
  // (Student=Blue, Teacher=Burgundy, Administrator=Forest Green), completely independent of membership plans.
  // Federico (Owner & Super Administrator) defaults to 'student' (Blue passport).
  const activePassportRole: PassportRole = useMemo(() => {
    if (!isLoggedIn) return 'student';
    return resolvePassportRole(activeSimRole);
  }, [isLoggedIn, activeSimRole]);

  const handleProfilePictureClick = () => {
    if (!isLoggedIn) {
      handleGoogleLogin();
      return;
    }
    if ((activePassportRole === 'admin' || activePassportRole === 'owner') && isCurrentUserAdmin) {
      setAdminViewMode('admin');
      setRightPanelTab('admin');
    } else if (activePassportRole === 'teacher') {
      setRightPanelTab('teachers');
    } else {
      setRightPanelTab('roadmap');
      setRoadmapSubTab('welcome');
    }
    if (isLiveFullScreen) {
      setIsLiveFullScreen(false);
    }
  };

  const handleLogout = useCallback(async () => {
    setIsNavMenuOpen(false);
    setIsConversationalMenuOpen(false);
    setIsPassportModeMenuOpen(false);
    setIsInputActionsMenuOpen(false);
    if (isConnected) {
      try {
        disconnect();
      } catch (e) {}
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    try {
      await logout();
    } catch (e) {}
    activeSessionUidRef.current = null;
    lastGreetedUidRef.current = null;
    hasSpokenPageWelcomeRef.current = false;
    setTempDemoProfile(null);
    setAuthUser(null);
    setVerifiedProfileDoc(null);
    setProfileLoadedForUid(null);
    setUserName('');
    setUserEmail('');
    setUserLastName('');
    setUserCountry('');
    setUserAge('');
    setUserPassword('');
    setAdminPhotoUrl('');
    setChatMessages([]);
    setSavedChats([]);
    setActiveGuidedLesson(null);
    setSelectedGoal(null);
    setSelectedLevel(null);
    setSelectedProfSubGoal(null);
    setSelectedProfInterest(null);
    setSelectedSchoolLevel(null);
    setSelectedAcademicGoal(null);
    setSelectedViajanteSubGoal(null);
    setSelectedDocenteProfile(null);
    setSelectedDocenteGoal(null);
    setHasInteracted(false);
    setHasClickedConnect(true);
    setOnboardingStep(0);
    setChosenStartMode(null);
    setExplanationCountdown(null);
    setShowReviewScreen(false);
    conversationMemory.resetForAccountBoundary(null);
    learningProfile.resetForAccountBoundary(null);
    clearLocalProfileCache();
    AdminRoleSimProvider.resetToDefault();
    setAuthNotification(selectedLang === 'EN' ? 'Session closed successfully.' : '¡Sesión cerrada con éxito!');
    setTimeout(() => setAuthNotification(null), 3500);
    window.dispatchEvent(new Event('voyager_profile_updated'));
    setRightPanelTab('home');
    window.location.hash = '';
  }, [isConnected, disconnect, selectedLang, setChatMessages]);

  const dynamicPassportName = useMemo(() => {
    if (rightPanelTab === 'admin') {
      return verifiedIdentity.fullName
        ? verifiedIdentity.fullName.toUpperCase()
        : (selectedLang === 'EN' ? 'ADMINISTRATOR' : 'ADMINISTRADOR');
    }
    if (rightPanelTab === 'teachers') {
      return selectedLang === 'EN' ? 'MASTERS' : 'DOCENTES';
    }
    if (rightPanelTab === 'roadmap' || rightPanelTab === 'welcome' || rightPanelTab === 'profile') {
      return selectedLang === 'EN' ? 'MY PROFILE' : 'MI PERFIL';
    }
    if (rightPanelTab === 'certificates') {
      return selectedLang === 'EN' ? 'CERTIFICATES' : 'CERTIFICADOS';
    }
    if (rightPanelTab === 'membership') {
      return selectedLang === 'EN' ? 'MEMBERSHIP' : 'MEMBRESÍA';
    }
    if (rightPanelTab === 'settings') {
      return selectedLang === 'EN' ? 'SYSTEM' : 'SISTEMA';
    }
    if (rightPanelTab === 'progress') {
      return selectedLang === 'EN' ? 'METRICS' : 'PROGRESO';
    }
    if (rightPanelTab === 'shopping') {
      return selectedLang === 'EN' ? 'LA TIENDA' : 'LA TIENDA';
    }
    if (rightPanelTab === 'citizenship' || rightPanelTab === 'civics' || activeScenarioId === 'citizenship') {
      return 'EXAMEN DE';
    }
    if (rightPanelTab === 'lessons') {
      return 'VOYAGER USA';
    }
    if (rightPanelTab === 'simulations') {
      return 'VOYAGER USA';
    }
    if (rightPanelTab === 'chat' || rightPanelTab === 'home' || activeScenarioId === 'open' || activeScenarioId === 'charla') {
      return 'VOYAGER USA';
    }
    if (activeScenarioId === 'assessment') {
      return 'ASSESSMENT';
    }
    if (activeScenarioId === 'vida_diaria' || activeScenarioId === 'daily_life') {
      return 'GUÍA';
    }
    if (verifiedIdentity.fullName) {
      return verifiedIdentity.fullName.toUpperCase();
    }
    return 'VOYAGER USA';
  }, [rightPanelTab, activeScenarioId, verifiedIdentity.fullName, selectedLang]);

  const dynamicPassportTitle = useMemo(() => {
    if (rightPanelTab === 'admin') {
      return selectedLang === 'EN' ? 'ADMINISTRATOR' : 'ADMINISTRADOR';
    }
    if (rightPanelTab === 'teachers') {
      if (activePassportRole === 'teacher') {
        return selectedLang === 'EN' ? 'TEACHER' : 'DOCENTE';
      }
      return selectedLang === 'EN' ? 'TEACHERS' : 'DOCENTES';
    }
    if (rightPanelTab === 'roadmap' || rightPanelTab === 'welcome' || rightPanelTab === 'profile') {
      return selectedLang === 'EN' ? 'MY PROFILE' : 'MI PERFIL';
    }
    if (rightPanelTab === 'certificates') {
      return selectedLang === 'EN' ? 'CERTIFICATES' : 'CERTIFICADOS';
    }
    if (rightPanelTab === 'membership') {
      return selectedLang === 'EN' ? 'MEMBERSHIP' : 'MEMBRESÍA';
    }
    if (rightPanelTab === 'settings') {
      return selectedLang === 'EN' ? 'SETTINGS' : 'CONFIGURACIÓN';
    }
    if (rightPanelTab === 'progress') {
      return selectedLang === 'EN' ? 'PROGRESS' : 'PROGRESO';
    }
    if (rightPanelTab === 'shopping') {
      return selectedLang === 'EN' ? 'LA TIENDA' : 'LA TIENDA';
    }
    if (rightPanelTab === 'citizenship' || rightPanelTab === 'civics' || activeScenarioId === 'citizenship') {
      return 'CIUDADANIA';
    }
    if (rightPanelTab === 'lessons') {
      return selectedLang === 'EN' ? 'LESSON INDEX' : 'ÍNDICE DE LECCIONES';
    }
    if (rightPanelTab === 'simulations') {
      return selectedLang === 'EN' ? 'SCENARIOS' : 'ESCENARIOS';
    }
    if (rightPanelTab === 'chat') {
      return selectedLang === 'EN' ? 'CHATS' : 'CHARLAS';
    }
    if (rightPanelTab === 'home' || activeScenarioId === 'open' || activeScenarioId === 'charla') {
      return 'CHARLAS';
    }
    if (activeScenarioId === 'assessment') {
      return 'ENGLISH';
    }
    if (activeScenarioId === 'vida_diaria' || activeScenarioId === 'daily_life') {
      return 'VIDA DIARIA';
    }
    return 'CHARLAS';
  }, [rightPanelTab, activeScenarioId, selectedLang, activePassportRole, authUser, visitorFullName, userName]);

  const dynamicStudentFullName = useMemo(() => {
    if (!authUser?.uid) return '';
    if (verifiedIdentity.fullName) {
      return verifiedIdentity.fullName.toUpperCase();
    }
    const scoped = getLocalProfileCache(authUser.uid);
    const cachedFull = sanitizeVerifiedName(
      scoped?.firstName && scoped?.lastName
        ? `${scoped.firstName} ${scoped.lastName}`
        : (scoped?.name || scoped?.firstName)
    );
    return cachedFull ? cachedFull.toUpperCase() : '';
  }, [authUser?.uid, verifiedIdentity.fullName, profileUpdateTrigger]);

  const triggerHeaderOralReport = () => {
    setHasInteracted(true);
    let studentName = verifiedIdentity.fullName || (selectedLang === 'EN' ? 'Student' : 'Estudiante');
    let level = 'Intermedio';
    let studyHours = '5 hr/wk';
    let goal = 'Travel & Daily Conversation';
    let interests = 'Viajes, tecnología, música';

    const scoped = authUser?.uid ? getLocalProfileCache(authUser.uid) : null;
    if (scoped) {
      if (scoped.englishLevel || scoped.cefrLevel || scoped.levelEstimate) {
        level = scoped.englishLevel || scoped.cefrLevel || scoped.levelEstimate || level;
      }
      if (scoped.timePerWeek) studyHours = scoped.timePerWeek;
      if (scoped.learningGoal || scoped.goal) goal = scoped.learningGoal || scoped.goal || goal;
      if (scoped.interests) interests = scoped.interests;
    }

    const storedAcc = getStoredStudentAccount();
    const livePlanSpec = getMembershipPlanSpec(storedAcc?.plan);
    const liveSnapshot = buildVoyagerLiveSystemSnapshot({
      selectedLang,
      scores: {
        pronunciation: scores?.pronunciation,
        fluency: scores?.naturalness,
        vocabulary: scores?.vocabulary,
        grammar: scores?.grammar,
        confidence: scores?.confidence,
      },
      activeTab: rightPanelTab,
    });

    const pron = scores?.pronunciation ?? 82;
    const flu = scores?.naturalness ?? 74;
    const vocab = scores?.vocabulary ?? 88;
    const conf = scores?.confidence ?? 68;

    const reportPrompt = `${liveSnapshot}

[INSTRUCCIÓN DE SISTEMA MANDATORIA: INFORME ORAL Y RESUMEN DE PROGRESO DE ESTUDIANTE]
El estudiante ${studentName} ha solicitado su informe de progreso.
Habla en voz alta con tu voz natural de Voyager para darle un informe oral breve, claro y directo (de 20 a 30 segundos) en español explicando su estado y datos reales.

INFORMACIÓN REAL DEL PERFIL DEL ESTUDIANTE:
- Nombre: ${studentName}
- Plan de Membresía Activo: ${livePlanSpec.labelEs} (${livePlanSpec.monthlyVoyagerHours}h/mes con Voyager, hasta ${livePlanSpec.maxActiveVoyagerLessons} lecciones personalizadas activas)
- Nivel de inglés: ${level}
- Tiempo de estudio dedicado: ${studyHours}
- Meta de aprendizaje: ${goal}
- Intereses: ${interests}
- Puntuaciones actuales de Análisis de Conversación:
  * Pronunciación: ${pron}%
  * Fluidez: ${flu}%
  * Vocabulario: ${vocab}%
  * Confianza: ${conf}%

REGLAS DE RESPUESTA:
1. Saluda amablemente a ${studentName} por su nombre.
2. Resume brevemente sus fortalezas principales y menciona su plan actual (${livePlanSpec.labelEs}) si aporta claridad, basándote en sus números reales.
3. Habla 100% en español con tono motivador, amable y profesional.
4. Mantén tu respuesta concisa para ser leída en voz alta en 20-25 segundos.`;

    sendText(reportPrompt);
  };

  const computeHeaderLetterGrade = React.useCallback(() => {
    const getPct = (val?: number, fallback: number = 80) => {
      if (val === undefined || val === null) return fallback;
      if (val <= 0) return 0;
      if (val <= 5) return Math.min(100, Math.round(val * 20));
      return Math.min(100, Math.round(val));
    };

    const pron = getPct(scores?.pronunciation, 82);
    const flu = getPct(scores?.naturalness, 74);
    const vocab = getPct(scores?.grammar || scores?.vocabulary, 88);
    const conf = getPct(scores?.confidence, 68);

    const total = pron + flu + vocab + conf;
    if (total === 0) {
      return {
        grade: 'N/A',
        displayLabel: selectedLang === 'EN' ? 'Insufficient Data' : 'Sin datos suficientes',
        average: 0,
        hasData: false,
        pron, flu, vocab, conf
      };
    }

    const average = Math.round(total / 4);

    let grade = 'F';
    if (average >= 97) grade = 'A+';
    else if (average >= 93) grade = 'A';
    else if (average >= 90) grade = 'A-';
    else if (average >= 87) grade = 'B+';
    else if (average >= 83) grade = 'B';
    else if (average >= 80) grade = 'B-';
    else if (average >= 77) grade = 'C+';
    else if (average >= 73) grade = 'C';
    else if (average >= 70) grade = 'C-';
    else if (average >= 65) grade = 'D';
    else grade = 'F';

    return {
      grade,
      displayLabel: grade,
      average,
      hasData: true,
      pron, flu, vocab, conf
    };
  }, [scores, selectedLang]);

  const triggerGradeVoiceExplanationInHeader = React.useCallback(() => {
    setHasInteracted(true);
    const gradeData = computeHeaderLetterGrade();

    if (!gradeData.hasData) {
      const noDataPrompt = `[INSTRUCCIÓN DE SISTEMA MANDATORIA: ANÁLISIS DE CALIFICACIÓN DE PROGRESO DE ESTUDIANTE]
El estudiante hizo clic en su botón de calificación general. Actualmente no hay suficientes datos registrados de sus métricas de voz.
Por favor, dile amablemente en voz alta (en español) que aún no hay suficientes datos de evaluación registrados ("no hay datos suficientes"), pero que a medida que interactúe con Voyager se registrarán sus métricas de pronunciación, fluidez, vocabulario y confianza.
MANDATORIO: NO des clase de inglés ni propongas práctica ahora. Mantén la respuesta breve (15-20 segundos).`;
      sendText(noDataPrompt);
      return;
    }

    const subScores = [
      { name: 'Pronunciación', score: gradeData.pron },
      { name: 'Fluidez', score: gradeData.flu },
      { name: 'Vocabulario', score: gradeData.vocab },
      { name: 'Confianza', score: gradeData.conf }
    ].sort((a, b) => a.score - b.score);

    const lowest1 = subScores[0];
    const lowest2 = subScores[1];

    const gradeExplanationPrompt = `[INSTRUCCIÓN DE SISTEMA MANDATORIA: ANÁLISIS DE CALIFICACIÓN DE PROGRESO DE ESTUDIANTE]
El estudiante seleccionó su calificación general de inglés estadounidense: ${gradeData.grade} (Promedio de métricas: ${gradeData.average}%).

DESGLOSE REAL DE MÉTRICAS DEL ESTUDIANTE:
- Pronunciación: ${gradeData.pron}%
- Fluidez: ${gradeData.flu}%
- Vocabulario: ${gradeData.vocab}%
- Confianza: ${gradeData.conf}%

MANDATOS OBLIGATORIOS PARA TU RESPUESTA DE VOZ EN ESPAÑOL:
1. Explica amablemente por qué el estudiante recibió la letra ${gradeData.grade} según la escala estándar de evaluación (su promedio ponderado es ${gradeData.average}%).
2. Explica brevemente en 2 o 3 puntos las áreas de mejora específicas basadas en sus métricas más bajas: ${lowest1.name} (${lowest1.score}%) y ${lowest2.name} (${lowest2.score}%).
3. REGLA ESTRICTA Y SOBERANA: NO des clases de inglés, NO hagas preguntas en inglés para responder, NO propongas practicar ni iniciar ejercicios en esta respuesta. Esta interacción es exclusivamente para analizar y explicar su progreso actual.
4. Habla 100% en español con tu voz natural de Voyager, con un tono motivador, amable y profesional (20 a 25 segundos).`;

    sendText(gradeExplanationPrompt);
  }, [computeHeaderLetterGrade, sendText]);

  useEffect(() => {
    const syncPhoto = () => {
      try {
        const currentUid = auth.currentUser?.uid || null;
        if (!currentUid) {
          setAdminPhotoUrl('');
          return;
        }
        if (auth.currentUser?.photoURL) {
          setAdminPhotoUrl(auth.currentUser.photoURL);
          setAdminImgError(false);
          return;
        }
        const scoped = getLocalProfileCache(currentUid);
        if (scoped?.photoURL || scoped?.avatarUrl) {
          setAdminPhotoUrl(scoped.photoURL || scoped.avatarUrl || '');
          setAdminImgError(false);
        }
      } catch (e) {}
    };
    syncPhoto();

    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      const nextUid = u?.uid || null;
      const prevUid = activeSessionUidRef.current;

      // Account boundary transition (guest -> user, user -> guest/expired, or User A -> User B):
      // Disconnect any active WebSocket and isolate all client-side state before loading the next account.
      if (prevUid !== nextUid) {
        if (isConnectedRef.current) {
          try { disconnect(); } catch {}
        }
        hasSpokenPageWelcomeRef.current = false;
        lastGreetedUidRef.current = null;
        activeSessionUidRef.current = nextUid;
        conversationMemory.resetForAccountBoundary(nextUid);
        learningProfile.resetForAccountBoundary(nextUid);
        if (prevUid !== null || nextUid === null) {
          clearAllUserScopedClientStorage();
        }
        setChatMessages([]);
        setSavedChats([]);
        setActiveGuidedLesson(null);
      }

      setAuthUser(u);
      setAuthReady(true);

      if (u) {
        setOnboardingStep(0);
        setProfileLoadedForUid(null);
        if (u?.photoURL) {
          setAdminPhotoUrl(u.photoURL);
          setAdminImgError(false);
        }
        await fetchServerAuthContext(u);
        if (u.email) {
          setUserEmail(u.email);
        }
        try {
          const syncedProfile = await syncOrMigrateUserOnAuth(u);
          // Abort if auth state changed while profile was loading
          if (auth.currentUser?.uid !== u.uid) return;

          setVerifiedProfileDoc(syncedProfile);
          setProfileLoadedForUid(u.uid);

          const resolved = resolveVerifiedUserIdentity({
            authUser: u,
            profile: syncedProfile,
            authReady: true,
            profileLoadedForUid: u.uid,
          });

          setUserName(resolved.fullName || '');
          setUserLastName(resolved.lastName || '');
          setUserEmail(resolved.email || u.email || '');
          if (syncedProfile.age) setUserAge(String(syncedProfile.age));
          if (syncedProfile.country) setUserCountry(syncedProfile.country);
          if (resolved.photoURL) {
            setAdminPhotoUrl(resolved.photoURL);
            setAdminImgError(false);
          }
          window.dispatchEvent(new Event('voyager_profile_updated'));

          if (shouldStartWelcomeQuestionnaire(syncedProfile)) {
            setWelcomeQuestionnaire(createInitialQuestionnaireState(syncedProfile, true));
            setRightPanelTab('chat');
            setOnboardingStep(0);
          } else {
            setWelcomeQuestionnaire((prev) => (prev.active ? { ...prev, active: false } : prev));
          }

          // Restore Saved Chats strictly scoped to this UID
          const remoteChats = await getSavedChatsFromFirestore(u.uid);
          if (auth.currentUser?.uid !== u.uid) return;
          if (Array.isArray(remoteChats) && remoteChats.length > 0) {
            setSavedChats(remoteChats);
            writeUidScopedStorage('voyager_saved_chats', u.uid, remoteChats);
          } else {
            const uidScopedSaved = readUidScopedStorage<any[]>('voyager_saved_chats', u.uid);
            if (Array.isArray(uidScopedSaved) && uidScopedSaved.length > 0) {
              setSavedChats(uidScopedSaved);
              await saveSavedChatsToFirestore(u.uid, uidScopedSaved);
            } else {
              setSavedChats([]);
            }
          }

          // Restore Navigation State (scenario, language, mode) while ensuring refresh defaults to Homepage
          const navState = await getNavigationStateFromFirestore(u.uid);
          if (auth.currentUser?.uid !== u.uid) return;
          if (navState) {
            if (navState.lastScenarioId) {
              setActiveScenarioId(navState.lastScenarioId);
            }
            if (navState.citizenshipMode) {
              setCitizenshipMode(navState.citizenshipMode as any);
            }
            if (navState.selectedLang) {
              setSelectedLang(navState.selectedLang);
            }
          }
          const currentHash = window.location.hash.toLowerCase();
          const hasExplicitHash = currentHash && currentHash !== '#' && currentHash !== '#/';
          if (!hasExplicitHash) {
            setRightPanelTab('home');
          }

          // Restore Recent Chat History strictly scoped to this UID
          const remoteHistory = await getChatHistoryFromFirestore(u.uid);
          if (auth.currentUser?.uid !== u.uid) return;
          if (remoteHistory && remoteHistory.length > 0) {
            setChatMessages(prev => (prev.length === 0 ? remoteHistory : prev));
            writeUidScopedStorage('voyager_chat_history', u.uid, remoteHistory);
          } else {
            const uidScopedHistory = readUidScopedStorage<any[]>('voyager_chat_history', u.uid);
            if (uidScopedHistory && uidScopedHistory.length > 0) {
              setChatMessages(prev => (prev.length === 0 ? uidScopedHistory : prev));
              await saveChatHistoryToFirestore(u.uid, uidScopedHistory);
            }
          }
        } catch (e) {
          console.warn('Profile sync on auth change note:', e);
          if (auth.currentUser?.uid === u.uid) {
            // Mark ready even on offline/timeout so neutral or Firebase Auth fallback works cleanly
            setVerifiedProfileDoc(getLocalProfileCache(u.uid));
            setProfileLoadedForUid(u.uid);
          }
        }
      } else {
        // Signed out or expired session -> clear all user-bound identity state and open New Client Onboarding practice
        setVerifiedProfileDoc(null);
        setProfileLoadedForUid(null);
        setWelcomeQuestionnaire(createDemoOnboardingState());
        setChatMessages(prev => prev.filter(m => m.id !== 'welcome_home'));
        setUserName('');
        setUserLastName('');
        setUserEmail('');
        setUserCountry('');
        setUserAge('');
        setAdminPhotoUrl('');
        syncPhoto();
      }
    });

    window.addEventListener('voyager_profile_updated', syncPhoto);
    window.addEventListener('storage', syncPhoto);
    return () => {
      unsubAuth();
      window.removeEventListener('voyager_profile_updated', syncPhoto);
      window.removeEventListener('storage', syncPhoto);
    };
  }, []);

  // Local memory & localStorage cache for fast tab & navigation state recovery (NO Firestore writes on tab clicks)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('voyager_last_active_tab', rightPanelTab);
      if (activeScenarioId) localStorage.setItem('voyager_last_active_scenario', activeScenarioId);
    } catch (e) {}
  }, [rightPanelTab, activeScenarioId]);

  // Lightweight UID-scoped session recovery cache (never persists unscoped user transcripts)
  useEffect(() => {
    if (!chatMessages || chatMessages.length === 0) return;
    const uid = authUser?.uid || auth.currentUser?.uid || null;
    if (!uid) return;
    try {
      writeUidScopedStorage('voyager_chat_history', uid, chatMessages.slice(-50));
      sessionStorage.setItem('voyager_temp_active_session', JSON.stringify({
        uid,
        messages: chatMessages.slice(-50),
        secondsElapsed,
        tab: rightPanelTab,
        scenarioId: activeScenarioId,
        updatedAt: Date.now()
      }));
    } catch (e) {}
  }, [chatMessages, secondsElapsed, rightPanelTab, activeScenarioId, authUser?.uid]);

  // Helper to flush current session state to Firestore ONLY on significant events (End session, pause, bookmark)
  const flushSessionStateToFirestore = useCallback(async (customDuration?: number) => {
    const uid = auth.currentUser?.uid || authUser?.uid;
    if (!uid) return;

    try {
      // 1. Save recent chat history transcript
      if (chatMessages && chatMessages.length > 0) {
        await saveChatHistoryToFirestore(uid, chatMessages.slice(-50));
      }

      // 2. Save navigation state
      await saveNavigationStateToFirestore(uid, {
        lastTab: rightPanelTab,
        lastScenarioId: activeScenarioId || 'open',
        citizenshipMode,
        selectedLang
      });

      // 3. Auto-log completed practice session entry if active conversation occurred
      const sessionDuration = customDuration ?? secondsElapsed;
      if (chatMessages && chatMessages.some(m => m.sender === 'user') && sessionDuration >= 10) {
        const currentScenario = PRACTICE_SCENARIOS.find(s => s.id === activeScenarioId);
        const scenarioName = currentScenario ? (selectedLang === 'EN' ? currentScenario.nameEn : currentScenario.nameEs) : '';
        const now = new Date();
        const sessionTitle = scenarioName 
          ? `${scenarioName} (${now.toLocaleDateString()})` 
          : (selectedLang === 'EN' 
              ? `USA Voyager Session - ${now.toLocaleDateString()} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` 
              : `Sesión USA Voyager - ${now.toLocaleDateString()} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);

        const lastMsgSnippet = chatMessages.length > 0 
          ? (chatMessages[chatMessages.length - 1].text || '').slice(0, 120) 
          : (selectedLang === 'EN' ? 'Practice conversation with VOYAGER' : 'Práctica de conversación con VOYAGER');

        const sessionEntry = {
          id: `session_${Date.now()}`,
          date: now.toISOString(),
          title: sessionTitle,
          durationSeconds: sessionDuration,
          messageCount: chatMessages.length,
          snippet: lastMsgSnippet,
          messages: chatMessages.map(m => ({ sender: m.sender, text: m.text, timestamp: m.timestamp }))
        };

        const existingSaved = savedChats || [];
        // Avoid duplicate log if already saved by ID
        if (!existingSaved.some(c => c.id === sessionEntry.id)) {
          const updated = [sessionEntry, ...existingSaved];
          setSavedChats(updated);
          localStorage.setItem('voyager_saved_chats', JSON.stringify(updated));
          await saveSavedChatsToFirestore(uid, updated);
        }

        // Update the single in-place learner summary with a concise non-transcript focus note.
        // Existing chatHistory and savedChats remain separate and untouched.
        const focusLabel = activeGuidedLesson?.title || scenarioName || 'English conversation';
        const mins = Math.max(1, Math.round(sessionDuration / 60));
        conversationMemory.addConversationSummary(`Practiced ${focusLabel} (${mins} min)`);
      }
    } catch (e) {
      console.warn('Error flushing session state to Firestore:', e);
    }
  }, [chatMessages, secondsElapsed, rightPanelTab, activeScenarioId, activeGuidedLesson, citizenshipMode, selectedLang, savedChats, authUser]);

  // Window unload listener to flush session before tab close
  useEffect(() => {
    const handleBeforeUnload = () => {
      const uid = auth.currentUser?.uid || authUser?.uid;
      if (uid && chatMessages && chatMessages.length > 0) {
        saveChatHistoryToFirestore(uid, chatMessages.slice(-50));
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [chatMessages, authUser]);


  const handleCreateNewChat = () => {
    // If current chat has messages from user and isn't saved yet, auto save it
    if (chatMessages && chatMessages.some(m => m.sender === 'user')) {
      const exists = savedChats.some(c => c.id === currentBookmarkedChatId);
      if (!exists) {
        const currentUid = auth.currentUser?.uid || authUser?.uid;
        const newId = `chat_${Date.now()}`;
        const now = new Date();
        const currentScenario = PRACTICE_SCENARIOS.find(s => s.id === activeScenarioId);
        const scenarioName = currentScenario ? (selectedLang === 'EN' ? currentScenario.nameEn : currentScenario.nameEs) : '';
        const sessionTitle = scenarioName 
          ? `${scenarioName} (${now.toLocaleDateString()})` 
          : (selectedLang === 'EN' 
              ? `USA Voyager Session - ${now.toLocaleDateString()} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` 
              : `Sesión USA Voyager - ${now.toLocaleDateString()} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);

        const lastMsgSnippet = chatMessages.length > 0 
          ? (chatMessages[chatMessages.length - 1].text || '').slice(0, 120) 
          : (selectedLang === 'EN' ? 'Practice conversation with VOYAGER' : 'Práctica de conversación con VOYAGER');

        const autoSavedEntry = {
          id: newId,
          date: now.toISOString(),
          title: sessionTitle,
          durationSeconds: secondsElapsed,
          messageCount: chatMessages.length,
          snippet: lastMsgSnippet,
          messages: chatMessages.map(m => ({ sender: m.sender, text: m.text, timestamp: m.timestamp }))
        };

        const updated = [autoSavedEntry, ...savedChats];
        setSavedChats(updated);
        try {
          localStorage.setItem('voyager_saved_chats', JSON.stringify(updated));
          if (currentUid) {
            saveSavedChatsToFirestore(currentUid, updated);
          }
        } catch (e) {}
      }
    }

    const recAnnouncement = "Esta charla está siendo grabada";

    // Clear messages and start fresh with Voyager's recording announcement
    setChatMessages([
      {
        id: `rec_announcement_${Date.now()}`,
        sender: 'voyager',
        text: recAnnouncement,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ]);
    setCurrentBookmarkedChatId(null);
    setIsConversationalMenuOpen(false);

    // Initiate chronometer and live conversation session
    setHasClickedConnect(true);
    setHasInteracted(true);
    setRightPanelTab('chat');
    setSecondsElapsed(0);

    if (isPaused) {
      resume(true);
    }

    const recPrompt = `[INSTRUCCIÓN DE SISTEMA: Di en voz alta con tu voz natural en español: "${recAnnouncement}". No agregues nada más, solo pronuncia esta frase claramente.]`;

    // Speak announcement out loud via live voice or TTS
    if (isConnected) {
      sendText(recPrompt);
    } else {
      connect(recPrompt, true);
    }
  };

  const handleLoadSavedChat = (chatToLoad: SavedChatSession) => {
    if (!chatToLoad || !chatToLoad.messages) return;
    setChatMessages(chatToLoad.messages.map((m, idx) => ({
      id: `loaded_${chatToLoad.id}_${idx}`,
      sender: m.sender as any,
      text: m.text,
      timestamp: m.timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    })));
    setCurrentBookmarkedChatId(chatToLoad.id);
    setRightPanelTab('chat');
    setIsLiveVoiceActive(false);
    setIsNavMenuOpen(false);
    

    triggerToast(selectedLang === 'EN' ? `📂 Loaded: "${chatToLoad.title}"` : `📂 Cargado: "${chatToLoad.title}"`);
  };

  const handleRenameSavedChat = (chatId: string, newTitle: string) => {
    if (!newTitle.trim()) return;
    const currentUid = auth.currentUser?.uid || authUser?.uid;
    const updated = savedChats.map(c => c.id === chatId ? { ...c, title: newTitle.trim() } : c);
    setSavedChats(updated);
    try {
      localStorage.setItem('voyager_saved_chats', JSON.stringify(updated));
      if (currentUid) {
        saveSavedChatsToFirestore(currentUid, updated);
      }
    } catch (e) {}
  };

  const handleDeleteSavedChat = (chatId: string | string[]) => {
    const idsToDelete = Array.isArray(chatId) ? chatId : [chatId];
    const currentUid = auth.currentUser?.uid || authUser?.uid;
    const updated = savedChats.filter(c => !idsToDelete.includes(c.id));
    setSavedChats(updated);
    if (currentBookmarkedChatId && idsToDelete.includes(currentBookmarkedChatId)) {
      setCurrentBookmarkedChatId(null);
    }
    try {
      localStorage.setItem('voyager_saved_chats', JSON.stringify(updated));
      if (currentUid) {
        saveSavedChatsToFirestore(currentUid, updated);
      }
    } catch (e) {}
    triggerToast(selectedLang === 'EN' ? '🗑️ Saved chat deleted' : '🗑️ Conversación eliminada');
  };

  const handleBookmarkChat = () => {
    if (!isProfileCompleted) {
      setShowRequireProfileModal(true);
      return;
    }

    const currentUid = auth.currentUser?.uid || authUser?.uid;

    if (currentBookmarkedChatId) {
      const updated = savedChats.filter(c => c.id !== currentBookmarkedChatId);
      setSavedChats(updated);
      try {
        localStorage.setItem('voyager_saved_chats', JSON.stringify(updated));
        if (currentUid) {
          saveSavedChatsToFirestore(currentUid, updated);
        }
      } catch (e) {}
      setCurrentBookmarkedChatId(null);
      triggerToast(selectedLang === 'EN' ? 'Bookmark removed' : 'Marcador eliminado');
      return;
    }

    const newId = `chat_${Date.now()}`;
    const now = new Date();
    const sessionTitle = selectedLang === 'EN'
      ? `USA Voyager Session - ${now.toLocaleDateString()}`
      : `Sesión USA Voyager - ${now.toLocaleDateString()}`;

    const lastMsgSnippet = chatMessages.length > 0 
      ? (chatMessages[chatMessages.length - 1].text || '').slice(0, 120) 
      : (selectedLang === 'EN' ? 'Practice conversation with VOYAGER' : 'Práctica de conversación con VOYAGER');

    const newEntry: SavedChatSession = {
      id: newId,
      date: now.toISOString(),
      title: activeGuidedLesson
        ? `${selectedLang === 'EN' ? 'Lesson' : 'Lección'}: ${activeGuidedLesson.title}`
        : sessionTitle,
      durationSeconds: secondsElapsed,
      messageCount: chatMessages.length,
      snippet: lastMsgSnippet,
      messages: chatMessages.map(m => ({ sender: m.sender, text: m.text, timestamp: m.timestamp })),
      sessionType: activeGuidedLesson ? 'guided_lesson' : 'free_conversation',
      isDeliberatelySaved: true,
      lessonId: activeGuidedLesson?.id,
      category: activeGuidedLesson?.category,
      level: activeGuidedLesson?.level,
      lessonStatus: activeGuidedLesson ? (activeGuidedLesson.progressPercentage >= 100 ? 'completed' : 'in_progress') : undefined,
      progressPercentage: activeGuidedLesson?.progressPercentage
    };

    const updated = [newEntry, ...savedChats];
    setSavedChats(updated);
    try {
      localStorage.setItem('voyager_saved_chats', JSON.stringify(updated));
      if (currentUid) {
        saveSavedChatsToFirestore(currentUid, updated);
      }
    } catch (e) {}

    setCurrentBookmarkedChatId(newId);
    triggerToast(selectedLang === 'EN' ? 'Chat Saved to Profile! 🔖' : '¡Conversación Guardada en Perfil! 🔖');
  };

  const handleStartLessonInChat = useCallback(async (lesson: any, assignment?: UnifiedAssignment) => {
    const lessonId = lesson.id || lesson.lessonId || `lesson-${Date.now()}`;

    // Foundational Lesson 02: Reuse existing English Placement Test directly (free, non-billable)
    if (lessonId === FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT) {
      handleSelectScenario('assessment');
      return;
    }

    // Foundational Lesson 01: Interactive live walkthrough while keeping the platform interactive (free, non-billable, repeatable)
    if (lessonId === FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER) {
      setIsNonBillableSession(true);
      const walkthroughPrompt = buildDiscoverVoyagerWalkthroughPrompt(selectedLang, visitorFullName || userName);
      handleAskVoyager(walkthroughPrompt);
      triggerToast(
        selectedLang === 'EN'
          ? '🧭 Discover Voyager walkthrough active — interact freely with the platform!'
          : '🧭 Recorrido "Descubre Voyager" activo — ¡interactúa libremente con la plataforma!'
      );
      return;
    }

    // Active educational lesson: track active educational access time
    setIsNonBillableSession(isNonBillableLessonId(lessonId));
    stopPlayback();

    // Save outgoing lesson's own progress before switching to another lesson
    if (activeGuidedLesson?.id && activeGuidedLesson.id !== lessonId) {
      const outgoingTotalSecs = Math.max(60, (activeGuidedLesson.estimatedMinutes || 60) * 60);
      const outgoingTimePct = Math.min(100, Math.round((lessonElapsedSeconds / outgoingTotalSecs) * 100));
      const outgoingPct = Math.min(100, Math.max(0, activeGuidedLesson.progressPercentage || 0, outgoingTimePct));
      persistPerLessonProgress(activeGuidedLesson.id, lessonElapsedSeconds, outgoingPct);
    }

    const lessonTitle = lesson.title || (selectedLang === 'EN' ? 'Job Interview Simulation — STAR Method' : 'Simulación de entrevista de trabajo — Método STAR');
    const category = lesson.category || (selectedLang === 'EN' ? 'Career & Business' : 'Negocios y Carrera');
    const level = lesson.level || 'B2';
    const estimatedMinutes = Math.max(60, lesson.estimatedMinutes || 60);
    const totalLessonSecs = estimatedMinutes * 60;
    const objective = lesson.objective || lesson.instructions || '';

    // Restore THIS particular lesson's own progress and elapsed seconds (never inherit another lesson's or global session's time)
    const progressMap = readLessonProgressMap();
    const savedMapEntry = progressMap[lessonId];
    let savedActiveEntry: any = null;
    try {
      const activeRaw = localStorage.getItem('voyager_active_lessons');
      const parsedActive = activeRaw ? JSON.parse(activeRaw) : [];
      if (Array.isArray(parsedActive)) {
        savedActiveEntry = parsedActive.find((l: any) => l && (l.lessonId === lessonId || l.id === lessonId || l.id === `active-${lessonId}`));
      }
    } catch (e) {}

    const assignmentProgress = assignment?.status === 'COMPLETED'
      ? 100
      : (assignment?.progressPercentage && assignment.progressPercentage > 0 ? assignment.progressPercentage : 0);
    const lessonPropProgress = typeof lesson.progressPercentage === 'number' && lesson.progressPercentage > 0
      ? lesson.progressPercentage
      : 0;
    const initialProgress = Math.min(
      100,
      Math.max(
        0,
        savedMapEntry?.progressPercentage || 0,
        savedActiveEntry?.progressPercentage || 0,
        assignmentProgress,
        lessonPropProgress
      )
    );
    const initialElapsedSeconds = typeof savedMapEntry?.accumulatedActiveSeconds === 'number'
      ? Math.min(totalLessonSecs, Math.max(0, savedMapEntry.accumulatedActiveSeconds))
      : (typeof savedActiveEntry?.accumulatedActiveSeconds === 'number' && savedActiveEntry.accumulatedActiveSeconds > 0
          ? Math.min(totalLessonSecs, Math.max(0, savedActiveEntry.accumulatedActiveSeconds))
          : (initialProgress > 0 ? Math.round((initialProgress / 100) * totalLessonSecs) : 0));

    const isStarInterview = lessonId === 'cat-job-interview' || lessonTitle.toLowerCase().includes('star');
    const displayLessonTitle = isStarInterview
      ? (selectedLang === 'EN' ? 'Job Interview Simulation — STAR Method' : 'Simulación de entrevista de trabajo — Método STAR')
      : lessonTitle;

    const spanishObjective = 'Estructurar respuestas profesionales con claridad en inglés usando el marco STAR (Situación, Tarea, Acción y Resultado).';
    const spanishInstructions = 'Practica respondiendo a 3 preguntas situacionales de entrevista usando el marco STAR. Cuantifica tus acciones y mantén una pronunciación clara.';

    const effectiveObjective = isStarInterview
      ? (selectedLang === 'EN' 
          ? (objective || 'Structure professional responses clearly in English using the STAR framework.')
          : (objective && objective.toLowerCase().includes('structure professional') ? spanishObjective : (objective || spanishObjective)))
      : (objective || lesson.subtitle || displayLessonTitle);

    const effectiveInstructions = isStarInterview
      ? (selectedLang === 'EN'
          ? (lesson.instructions || 'Practice responding to interview questions step by step.')
          : (lesson.instructions?.toLowerCase().includes('practice') || !lesson.instructions ? spanishInstructions : lesson.instructions))
      : (lesson.instructions || effectiveObjective);

    const catalogMatch = getMasterLessons(selectedLang).find(
      (l) => l.id === lessonId || (isStarInterview && l.id === 'cat-job-interview')
    );
    const resolvedOrigin: 'teacher' | 'voyager' | 'student' | undefined =
      assignment?.origin || lesson.origin || (assignment?.teacherName ? 'teacher' : undefined);
    const resolvedAssignedBy =
      assignment?.teacherName ||
      lesson.assignedBy ||
      lesson.teacherName ||
      (resolvedOrigin === 'student'
        ? (selectedLang === 'EN' ? 'Personal Goal' : 'Tu Plan Personal')
        : 'USA Voyager');
    const resolvedImageUrl =
      lesson.imageUrl ||
      catalogMatch?.imageUrl ||
      getLessonIllustrationUrl(lessonId, displayLessonTitle, category);

    const guidedState: ActiveGuidedLessonState = {
      id: lessonId,
      title: displayLessonTitle,
      category: catalogMatch?.category || category,
      level,
      estimatedMinutes,
      objective: effectiveObjective,
      instructions: effectiveInstructions,
      subtitle: lesson.subtitle || lesson.description || catalogMatch?.subtitle,
      whatItIs: lesson.whatItIs || catalogMatch?.whatItIs,
      imageUrl: resolvedImageUrl,
      assignedBy: resolvedAssignedBy,
      origin: resolvedOrigin,
      progressPercentage: initialProgress,
      accumulatedActiveSeconds: initialElapsedSeconds,
      assignmentId: assignment?.id,
      rawAssignment: assignment,
      startedAt: new Date().toISOString()
    };

    setLessonElapsedSeconds(initialElapsedSeconds);
    setActiveGuidedLesson(guidedState);
    try {
      localStorage.setItem('voyager_current_guided_lesson', JSON.stringify(guidedState));
    } catch (e) {}

    // Update active lessons in localStorage preserving this lesson's own progress & elapsed seconds
    try {
      const activeRaw = localStorage.getItem('voyager_active_lessons');
      const currentActive = activeRaw ? JSON.parse(activeRaw) : [];
      const updated = [
        {
          id: `active-${lessonId}`,
          lessonId,
          title: displayLessonTitle,
          subtitle: lesson.subtitle || effectiveObjective,
          category,
          level,
          estimatedMinutes,
          objective: effectiveObjective,
          scenario: category,
          status: initialProgress >= 100 ? 'completed' : 'in_progress',
          progressPercentage: initialProgress,
          accumulatedActiveSeconds: initialElapsedSeconds,
          startedAt: new Date().toISOString()
        },
        ...currentActive.filter((l: any) => l.lessonId !== lessonId && l.id !== lessonId && l.id !== `active-${lessonId}`)
      ];
      localStorage.setItem('voyager_active_lessons', JSON.stringify(updated));
      persistPerLessonProgress(lessonId, initialElapsedSeconds, initialProgress);
      window.dispatchEvent(new Event('voyager_active_lessons_updated'));
    } catch (e) {}

    // If teacher assignment, update status to IN_PROGRESS preserving genuine progress
    if (assignment && assignment.status !== 'COMPLETED') {
      try {
        await updateUnifiedAssignmentStatus(assignment, 'IN_PROGRESS', initialProgress);
      } catch (e) {}
    }

    // Suppress generic page-welcome marketing pitch and duplicate tab-entry prompt when launching a class
    hasSpokenPageWelcomeRef.current = true;
    justStartedGuidedLessonRef.current = lessonId;

    // Switch right panel to chat so the student enters the lesson workspace
    setRightPanelTab('chat');
    setIsLiveVoiceActive(false);
    setIsNavMenuOpen(false);

    // Clean trailing punctuation so the objective never produces double periods ("..")
    const cleanObjective = (effectiveObjective || displayLessonTitle).trim().replace(/[.!?]+$/, '');

    // Initial concise, basic class introduction tailored strictly to the selected lesson
    let shortIntroduction: string;
    if (isStarInterview) {
      shortIntroduction = selectedLang === 'EN'
        ? "Welcome! Let's practice your job interview using the STAR method. Tell me about a challenging situation at work and how you handled it."
        : "¡Te doy la bienvenida! Vamos a practicar tu entrevista de trabajo usando el método STAR. Cuéntame sobre una situación difícil o desafiante que hayas enfrentado en el trabajo y cómo la resolviste.";
    } else {
      shortIntroduction = selectedLang === 'EN'
        ? `Welcome to "${displayLessonTitle}"! Today's goal is: ${cleanObjective}. Let's jump right into the first exercise. To start, how would you begin in this situation?`
        : `¡Te doy la bienvenida a "${displayLessonTitle}"! Nuestro objetivo hoy es: ${cleanObjective}. Comencemos directamente con el primer ejercicio. Para empezar, ¿cómo iniciarías en esta situación?`;
    }

    // Set single concise introductory question so student can begin practicing immediately
    setChatMessages([
      {
        id: `msg_guided_start_${Date.now()}`,
        sender: 'assistant',
        text: shortIntroduction,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        timeMs: Date.now()
      }
    ]);

    // Ensure any stray browser audio is silenced; Gemini Live Puck voice handles spoken lesson audio
    voyagerVoice.silenceAll();

    // Notify connected (and active/unpaused) Gemini Live session with full strict lesson instructions
    if (isConnected && !isPaused) {
      const strictLessonPrompt = ConversationModePolicy.getLessonSystemInstructions(guidedState, selectedLang);
      sendText(`${strictLessonPrompt}\n\n[IMMEDIATE ACTION: The student just entered "${displayLessonTitle}". Stick strictly to the basics of this class. Do NOT include any app marketing pitch (such as "Voyager USA es tu pasaporte..."), platform overview, Student Profile greeting, or casual small talk. Immediately lead the class by speaking ONLY this concise opening: "${shortIntroduction}"]`);
    }

    triggerToast(selectedLang === 'EN' ? `📖 Lesson Loaded: "${displayLessonTitle}"` : `📖 Lección Cargada: "${displayLessonTitle}"`);
  }, [selectedLang, isConnected, isPaused, sendText, setChatMessages, activeGuidedLesson, lessonElapsedSeconds, persistPerLessonProgress, readLessonProgressMap]);

  const handleExitGuidedLesson = useCallback(() => {
    if (activeGuidedLesson?.id) {
      const totalSecs = Math.max(60, (activeGuidedLesson.estimatedMinutes || 60) * 60);
      const timePct = Math.min(100, Math.round((lessonElapsedSeconds / totalSecs) * 100));
      const pct = Math.min(100, Math.max(0, activeGuidedLesson.progressPercentage || 0, timePct));
      persistPerLessonProgress(activeGuidedLesson.id, lessonElapsedSeconds, pct);
    }
    setActiveGuidedLesson(null);
    try {
      localStorage.removeItem('voyager_current_guided_lesson');
    } catch (e) {}
    if (isConnected) {
      sendContextUpdate({
        domain: resolveContextDomainForLocation({ activeTab: rightPanelTab, hasExplicitActiveLesson: false }),
        activeTab: rightPanelTab,
        clearActiveLesson: true,
        selectedLang,
      });
    }
    triggerToast(selectedLang === 'EN' ? 'Exited guided lesson. Your progress is saved.' : 'Saliste de la lección. Tu progreso está guardado.');
  }, [activeGuidedLesson, lessonElapsedSeconds, persistPerLessonProgress, isConnected, sendContextUpdate, rightPanelTab, selectedLang]);

  const handleCompleteGuidedLesson = useCallback(async () => {
    if (!activeGuidedLesson) return;

    const lessonTitle = activeGuidedLesson.title;
    const lessonId = activeGuidedLesson.id;

    // Update active lessons in localStorage to completed
    try {
      const activeRaw = localStorage.getItem('voyager_active_lessons');
      const currentActive = activeRaw ? JSON.parse(activeRaw) : [];
      const updated = currentActive.map((l: any) => {
        if (l.lessonId === lessonId || l.id === lessonId || l.title === lessonTitle) {
          return {
            ...l,
            status: 'completed',
            progressPercentage: 100,
            completedAt: new Date().toISOString()
          };
        }
        return l;
      });
      // If it wasn't in active list, add it as completed
      if (!updated.some((l: any) => l.lessonId === lessonId || l.title === lessonTitle)) {
        updated.unshift({
          id: `completed-${lessonId}`,
          lessonId,
          title: lessonTitle,
          category: activeGuidedLesson.category,
          level: activeGuidedLesson.level,
          estimatedMinutes: activeGuidedLesson.estimatedMinutes,
          status: 'completed',
          progressPercentage: 100,
          startedAt: activeGuidedLesson.startedAt,
          completedAt: new Date().toISOString()
        });
      }
      localStorage.setItem('voyager_active_lessons', JSON.stringify(updated));
      window.dispatchEvent(new Event('voyager_active_lessons_updated'));
    } catch (e) {}

    // If teacher assignment, update status to COMPLETED
    if (activeGuidedLesson.rawAssignment) {
      try {
        await updateUnifiedAssignmentStatus(
          activeGuidedLesson.rawAssignment, 
          'COMPLETED', 
          100, 
          selectedLang === 'EN' ? 'Practice completed successfully in Voyager Chat.' : 'Práctica completada con éxito en el Chat de Voyager.'
        );
      } catch (e) {}
    }

    // Congratulate in chat
    const congratsPrompt = selectedLang === 'EN'
      ? `[AUTO_SYSTEM: The student has just completed the lesson "${lessonTitle}"! Speak aloud with your warm Voyager voice to congratulate them on completing this lesson and mastering this objective.]`
      : `[AUTO_SYSTEM: ¡El estudiante acaba de completar la lección "${lessonTitle}"! Habla en voz alta con tu voz cálida de Voyager para felicitarlo con entusiasmo por completar esta lección y alcanzar este objetivo.]`;

    if (isConnected) {
      sendText(congratsPrompt);
    }

    setActiveGuidedLesson(null);
    try {
      localStorage.removeItem('voyager_current_guided_lesson');
    } catch (e) {}

    triggerToast(selectedLang === 'EN' ? `🎉 Lesson Completed: "${lessonTitle}" (100%)` : `🎉 ¡Lección Completada: "${lessonTitle}" (100%)!`);
  }, [activeGuidedLesson, selectedLang, isConnected, sendText]);

 // Auto-sync legacy wizard fields ONLY when legacy onboardingStep > 0 is explicitly active.
 // Never auto-write during the CHARLA Welcome Questionnaire (requires explicit user approval)
 // and never inject hardcoded fallback ages (such as 63) or force onboardingCompleted=true.
 useEffect(() => {
 if (onboardingStep === 0) return;
 if (welcomeQuestionnaireRef.current.active) return;
 if (verifiedProfileDoc?.onboardingCompleted === false) return;
 if (!userName.trim() && !userEmail.trim() && !userCountry && !userAge) return;

 const mapLevelEstimate = (lvl: typeof selectedLevel) => {
 if (lvl === 'BEGINNER') return 'Beginner';
 if (lvl === 'INTERMEDIATE') return 'Intermediate';
 if (lvl === 'ADVANCED') return 'Advanced';
 if (lvl === 'NOT_SURE') return 'Not Sure';
 return 'Intermediate';
 };
 
 const getGoalText = () => {
 if (selectedGoal === 'PROFESSIONAL') {
 const subGoalText = selectedProfSubGoal ? ` (${selectedProfSubGoal})` : '';
 const interestText = selectedProfInterest ? ` - ${selectedProfInterest}` : '';
 return `Professional${subGoalText}${interestText}`;
 }
 if (selectedGoal === 'ESTUDIO') {
 const schoolText = selectedSchoolLevel ? ` (${selectedSchoolLevel})` : '';
 const academicText = selectedAcademicGoal ? ` - ${selectedAcademicGoal}` : '';
 return `Academic / Study${schoolText}${academicText}`;
 }
 if (selectedGoal === 'VIAJANTE') {
 const subGoalText = selectedViajanteSubGoal ? ` (${selectedViajanteSubGoal})` : '';
 return `Traveler${subGoalText}`;
 }
 if (selectedGoal === 'DOCENTES') {
 const profileText = selectedDocenteProfile ? ` (${selectedDocenteProfile})` : '';
 const goalText = selectedDocenteGoal ? ` - ${selectedDocenteGoal}` : '';
 return `Teachers${profileText}${goalText}`;
 }
 return 'Travel & Daily Conversation';
 };

 const getCategoryText = () => {
   if (selectedGoal === 'PROFESSIONAL') return selectedLang === 'EN' ? 'Professional' : 'Profesional';
   if (selectedGoal === 'ESTUDIO') return selectedLang === 'EN' ? 'Student' : 'Estudiante';
   if (selectedGoal === 'VIAJANTE') return selectedLang === 'EN' ? 'Traveler' : 'Viajante';
   if (selectedGoal === 'DOCENTES') return selectedLang === 'EN' ? 'Teacher' : 'Docente';
   return selectedLang === 'EN' ? 'Student' : 'Estudiante';
 };

 const getEducationText = () => {
   if (selectedSchoolLevel === 'COLLEGE_UNIVERSITY') return selectedLang === 'EN' ? 'College / University' : 'Universidad';
   if (selectedSchoolLevel === 'HIGH_SCHOOL') return selectedLang === 'EN' ? 'High School' : 'Secundaria';
   if (selectedSchoolLevel === 'ELEMENTARY_SCHOOL') return selectedLang === 'EN' ? 'Elementary School' : 'Escuela Primaria';
   return undefined;
 };

 const getInterestsText = () => {
   const list: string[] = [];
   if (selectedProfInterest) {
     if (selectedProfInterest === 'MERCADEO') list.push('Mercadeo', 'Tecnología');
     else if (selectedProfInterest === 'VENTAS') list.push('Ventas', 'Negocios');
     else if (selectedProfInterest === 'EMPRENDEDOR') list.push('Emprendimiento', 'Tecnología');
     else if (selectedProfInterest === 'GERENCIA') list.push('Liderazgo', 'Negocios');
   }
   if (selectedViajanteSubGoal === 'EXPLORAR') list.push('Viajes', 'Cultura');
   if (selectedViajanteSubGoal === 'AMISTAD') list.push('Música', 'Amistad');
   if (selectedViajanteSubGoal === 'CULTURA') list.push('Cultura', 'Arte');
   if (list.length === 0) return selectedLang === 'EN' ? 'Travel, technology, music' : 'Viajes, tecnología, música';
   return list.join(', ');
 };

 const saved = localStorage.getItem('voyager_user_account');
 let parsed: any = {};
 if (saved) {
 try { parsed = JSON.parse(saved); } catch (e) {}
 }

 const firstNRaw = userName.trim();
 const lastNRaw = userLastName.trim();
 let firstN = firstNRaw;
 let lastN = lastNRaw;
 if (firstN && lastN && firstN.toLowerCase().endsWith(lastN.toLowerCase())) {
   firstN = firstN.slice(0, firstN.length - lastN.length).trim();
 }
 const rawCombined = firstN ? (lastN ? `${firstN} ${lastN}` : firstN) : '';
 const computedName = cleanDeduplicatedName(rawCombined || parsed.name || (selectedLang === 'EN' ? 'Learner' : 'Estudiante'));

 const parsedAge = userAge.trim() ? parseInt(userAge.trim(), 10) : NaN;
 const validAge =
   Number.isFinite(parsedAge) && parsedAge >= 5 && parsedAge <= 120
     ? parsedAge
     : (typeof parsed.age === 'number' && Number.isFinite(parsed.age) ? parsed.age : undefined);

 let u: Record<string, any> = {
 ...parsed,
 name: computedName || (selectedLang === 'EN' ? 'Learner' : 'Estudiante'),
 firstName: firstN || parsed.firstName,
 lastName: lastN || parsed.lastName,
 email: userEmail.trim() || parsed.email || 'learner@usavoyager.com',
 ...(validAge !== undefined ? { age: validAge } : {}),
 country: userCountry.trim() || parsed.country || 'Guatemala',
 category: getCategoryText() || parsed.category || (selectedLang === 'EN' ? 'Student' : 'Estudiante'),
 education: getEducationText() || parsed.education || (selectedLang === 'EN' ? 'University' : 'Universidad'),
 goal: getGoalText() || parsed.goal || (selectedLang === 'EN' ? 'Academic success' : 'Éxito académico'),
 levelEstimate: mapLevelEstimate(selectedLevel) || parsed.levelEstimate || 'Intermediate',
 timePerWeek: parsed.timePerWeek || '5 hr/wk',
 interests: getInterestsText() || parsed.interests || (selectedLang === 'EN' ? 'Travel, technology, music' : 'Viajes, tecnología, música'),
 completedDays: parsed.completedDays || [1],
 plan: parsed.plan || 'FREE',
 };
  const isDifferent = Object.keys(u).some(k => {
    if (k === 'updatedAt' || k === 'createdAt' || k === 'loginTime') return false;
    return JSON.stringify((u as any)[k]) !== JSON.stringify(parsed[k]);
  });
  if (isDifferent && auth.currentUser?.uid) {
    saveUserProfile(auth.currentUser.uid, u);
  }
 }, [onboardingStep, verifiedProfileDoc?.onboardingCompleted, userName, userLastName, userAge, userCountry, userEmail, userPassword, selectedGoal, selectedLevel, selectedProfSubGoal, selectedProfInterest, selectedSchoolLevel, selectedAcademicGoal, selectedViajanteSubGoal, selectedDocenteProfile, selectedDocenteGoal, selectedLang]);

 useEffect(() => {
 if (!hasVisitedShopping && rightPanelTab !== 'shopping') return;
 const handleCartCount = () => {
 const win = window as any;
 if (win.Ecwid && win.Ecwid.Cart && typeof win.Ecwid.Cart.calculateTotalQuantity === 'function') {
 try {
 win.Ecwid.Cart.calculateTotalQuantity((qty: number) => {
 setCartCount(qty);
 });
 } catch (err) {
 console.warn('Ecwid calculateTotalQuantity error:', err);
 }
 }
 };

 const win = window as any;
 if (win.Ecwid && win.Ecwid.OnCartChanged) {
 win.Ecwid.OnCartChanged.add((cart: any) => {
 if (cart && typeof cart.productsQuantity === 'number') {
 setCartCount(cart.productsQuantity);
 } else {
 handleCartCount();
 }
 });
 handleCartCount();
 } else {
 const interval = setInterval(() => {
 if (win.Ecwid && win.Ecwid.OnCartChanged) {
 clearInterval(interval);
 win.Ecwid.OnCartChanged.add((cart: any) => {
 if (cart && typeof cart.productsQuantity === 'number') {
 setCartCount(cart.productsQuantity);
 } else {
 handleCartCount();
 }
 });
 handleCartCount();
 }
 }, 1000);
 return () => clearInterval(interval);
 }
 }, [hasVisitedShopping, rightPanelTab]);

 // Exclusive Gemini Live Puck voice policy (Article 1 §1.3): browser speechSynthesis voices are never enumerated or invoked.

 // Leads inline form states
 const [inlineFormStep, setInlineFormStep] = useState<'details' | 'services'>('details');
 const [inlineLeadForm, setInlineLeadForm] = useState({
 name: '',
 email: '',
 company: '',
 phone: '',
 meetingTime: '',
 consent: false
 });
 const [showCalendar, setShowCalendar] = useState<boolean>(false);
 const [calendarMonth, setCalendarMonth] = useState<Date>(new Date());
 const [selectedCalendarDay, setSelectedCalendarDay] = useState<number | null>(null);
 const [selectedCalendarTime, setSelectedCalendarTime] = useState<string>('09:00');
 const [selectedServices, setSelectedServices] = useState<string[]>([]);
 const [isSubmittingInlineLead, setIsSubmittingInlineLead] = useState<boolean>(false);
 const [inlineLeadError, setInlineLeadError] = useState<string | null>(null);
 const [inlineLeadSuccess, setInlineLeadSuccess] = useState<boolean>(false);

 const chatEndRef = useRef<HTMLDivElement>(null);
 const homeChatEndRef = useRef<HTMLDivElement>(null);

  // Particle visualizer canvas refs & loop
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const coverParticleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullScreenParticleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isLiveFullScreen, setIsLiveFullScreen] = useState<boolean>(false);
  const [isLiveVoiceActive, setIsLiveVoiceActive] = useState<boolean>(false);
  const [fullScreenInput, setFullScreenInput] = useState<string>('');

  // Ensure active guided lessons always display the chat view and sticky header
  useEffect(() => {
    if (activeGuidedLesson) {
      setIsLiveVoiceActive(false);
    }
  }, [activeGuidedLesson]);

  const handleSendFullScreenText = () => {
    if (!fullScreenInput.trim()) return;
    const textToSend = fullScreenInput.trim();
    setFullScreenInput('');
    if (isConnected) {
      sendText(textToSend);
    } else {
      connectToGemini(textToSend, false);
    }
  };

  // Keyboard shortcut listener for Escape key to exit full screen mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isLiveFullScreen) {
        setIsLiveFullScreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLiveFullScreen]);


 const volumeRef = useRef(0);
 volumeRef.current = volume;
 const isPausedRef = useRef(isPaused);
 isPausedRef.current = isPaused;
 const reminderTimerRef = useRef<NodeJS.Timeout | null>(null);
 const lastVisitedTabRef = useRef<string>('');
 const membershipArrivalGreetedRef = useRef<boolean>(false);
 const lastSpokenStepRef = useRef<number | null>(null);

 useEffect(() => {
 let animationFrameId: number;
 let time = 0;

 // Initialize 2200 golden dust particles with area-uniform disc coordinates for complete filled circular field
 const numParticles = 2200;
 const particles: { angle: number; r: number; discFrac: number; speed: number; pulsePhase: number; size: number }[] = [];

 for (let i = 0; i < numParticles; i++) {
 particles.push({
 angle: Math.random() * 2 * Math.PI,
 // Bell-curve concentration around radius 64 (100 * 1.15) for non-passport canvases
 r: 86 + Math.random() * 34 + (Math.random() - 0.5) * 14,
 // Area-uniform radial coordinate [0..1] filling the entire circle including center behind the eagle
 discFrac: Math.sqrt(Math.random()),
 speed: (Math.random() * 0.004 + 0.001) * (Math.random() < 0.5 ? 1 : -1),
 pulsePhase: Math.random() * 2 * Math.PI,
 size: (0.6 + Math.random() * 1.4) * 1.25
 });
 }

 // Initialize orbiting circles (moons / golden bokeh flares) distributed across the full circular area
 const numOrbiters = 10;
 const orbiters: { angle: number; speed: number; rx: number; ry: number; discFrac: number; size: number; alpha: number }[] = [];
 for (let i = 0; i < numOrbiters; i++) {
 let rxFactor = 1.1 + (i % 3) * 0.08;
 let ryFactor = 1.1 + (i % 3) * 0.08;
 orbiters.push({
 angle: (i * 2 * Math.PI) / numOrbiters + Math.random() * 0.5,
 speed: (0.007 + (i % 3) * 0.005) * (i % 2 === 0 ? 1 : -1),
 rx: 103 * rxFactor,
 ry: 103 * ryFactor,
 discFrac: Math.sqrt((i + 0.35) / numOrbiters) * 0.88,
 size: (1.8 + (i % 4) * 0.6) * 1.25,
 alpha: 0.55 + (i % 3) * 0.12
 });
 }

 const renderLoop = () => {
  const activeCanvases = [particleCanvasRef.current, coverParticleCanvasRef.current, fullScreenParticleCanvasRef.current].filter(Boolean) as HTMLCanvasElement[];
 if (activeCanvases.length === 0) {
 animationFrameId = requestAnimationFrame(renderLoop);
 return;
 }

 const paused = isPausedRef.current;
 if (!paused) {
   time += 1;
 }
 const currentVolume = paused ? 0 : volumeRef.current;

 for (const canvas of activeCanvases) {
 const ctx = canvas.getContext('2d');
 if (!ctx) continue;

 const width = canvas.width;
 const height = canvas.height;
 const centerX = width / 2;
 const centerY = height / 2;
 const isPassportCircle = canvas.dataset.mode === 'passport-circle';
 const scale = Math.min(width, height) / 360;

 ctx.clearRect(0, 0, width, height);

 // Reset shadow blur to avoid applying it to background elements
 ctx.shadowBlur = 0;
 ctx.shadowColor = 'transparent';

 if (isPassportCircle) {
   // Complete, filled 360-degree circular golden particle field behind the foreground Voyager eagle emblem
   const minDim = Math.min(width, height);
   const circleCy = centerY;
   const volBoost = Math.min(currentVolume, 80) * 0.12 * scale;

   // Full circular ambient golden glow extending smoothly from center behind the eagle to transparent outer edge
   const fieldOuter = Math.min(minDim * 0.495, minDim * 0.475 + volBoost);
   const discGrad = ctx.createRadialGradient(centerX, circleCy, 0, centerX, circleCy, fieldOuter);
   discGrad.addColorStop(0, paused ? 'rgba(245, 184, 30, 0.22)' : 'rgba(255, 202, 46, 0.30)');
   discGrad.addColorStop(0.45, paused ? 'rgba(245, 182, 28, 0.17)' : 'rgba(255, 198, 42, 0.24)');
   discGrad.addColorStop(0.74, paused ? 'rgba(245, 180, 28, 0.09)' : 'rgba(255, 194, 36, 0.14)');
   discGrad.addColorStop(0.91, paused ? 'rgba(245, 180, 28, 0.03)' : 'rgba(255, 190, 32, 0.045)');
   discGrad.addColorStop(1, 'rgba(255, 190, 32, 0)');
   ctx.fillStyle = discGrad;
   ctx.beginPath();
   ctx.arc(centerX, circleCy, fieldOuter, 0, 2 * Math.PI);
   ctx.fill();

   // Filled circular field of sparkling gold & white-gold dust particles across the entire disc
   const maxFieldR = minDim * 0.478;
   for (let i = 0; i < numParticles; i++) {
     const p = particles[i];
     if (!paused) {
       const speedMultiplier = 0.85 + currentVolume * 0.06;
       p.angle += p.speed * speedMultiplier;
       p.pulsePhase += 0.025;
     }

     const baseR = p.discFrac * maxFieldR;
     const radialJitter = !paused ? Math.sin(p.pulsePhase + time * 0.045) * (1.8 + currentVolume * 0.08) * scale : 0;
     const volumeJitter = !paused ? (Math.random() - 0.5) * (currentVolume * 0.4) * scale : 0;
     const finalR = Math.min(minDim * 0.485, Math.max(0, baseR + radialJitter + volumeJitter));

     const px = centerX + Math.cos(p.angle) * finalR;
     const py = circleCy + Math.sin(p.angle) * finalR;

     // Smooth feathered density falloff near outer circular boundary
     const edgeFade = finalR > minDim * 0.415 ? Math.max(0.12, (minDim * 0.488 - finalR) / (minDim * 0.073)) : 1;
     const twinkle = 0.44 + Math.sin(p.pulsePhase + i * 1.3) * 0.30 + Math.random() * 0.28;
     const opacity = (paused ? 0.54 : Math.min(1, twinkle)) * edgeFade;
     const isWhiteGold = i % 6 === 0;
     const dotR = p.size * 0.66 * scale;

     ctx.beginPath();
     ctx.arc(px, py, dotR, 0, 2 * Math.PI);
     ctx.fillStyle = isWhiteGold
       ? `rgba(255, 250, 215, ${opacity})`
       : `rgba(255, 206, 48, ${opacity})`;
     ctx.fill();
   }
 } else {
 // Radial background glow (gold) with smooth gradual falloff fading completely to transparent well before canvas edge
 const maxRadius = (138 + Math.min(currentVolume, 80) * 0.5) * scale;
 let grad = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, maxRadius);
 grad.addColorStop(0, paused ? 'rgba(255, 215, 0, 0.20)' : 'rgba(255, 223, 0, 0.40)');
 grad.addColorStop(0.45, paused ? 'rgba(255, 215, 0, 0.08)' : 'rgba(255, 215, 0, 0.15)');
 grad.addColorStop(0.8, paused ? 'rgba(255, 215, 0, 0.02)' : 'rgba(255, 215, 0, 0.04)');
 grad.addColorStop(1, 'rgba(255, 215, 0, 0)');
 ctx.fillStyle = grad;
 ctx.beginPath();
 ctx.arc(centerX, centerY, maxRadius, 0, 2 * Math.PI);
 ctx.fill();

 // Shimmering dust particles
 for (let i = 0; i < numParticles; i++) {
 let p = particles[i];
 if (!paused) {
   let speedMultiplier = 1.0 + (currentVolume * 0.08);
   p.angle += p.speed * speedMultiplier;
   p.pulsePhase += 0.02;
 }

 let radialJitter = !paused ? Math.sin(p.pulsePhase + time * 0.05) * (1.2 + currentVolume * 0.08) : 0;
 let volumeJitter = !paused ? (Math.random() - 0.5) * (currentVolume * 0.5) : 0;
 let finalRadius = (p.r + radialJitter + volumeJitter) * scale;

 let px = centerX + Math.cos(p.angle) * finalRadius * 1.1;
 let py = centerY + Math.sin(p.angle) * finalRadius * 1.1;
 let opacity = paused ? 0.35 : (0.35 + Math.sin(p.pulsePhase + i) * 0.25 + (Math.random() * 0.25));
 
 ctx.fillStyle = `rgba(255, 215, 0, ${opacity})`;
 ctx.fillRect(px, py, p.size * scale, p.size * scale);
 }

 // Orbiting circles
 for (let i = 0; i < numOrbiters; i++) {
 let orb = orbiters[i];
 if (!paused) {
   let speedMultiplier = 1.0 + (currentVolume * 0.08);
   orb.angle += orb.speed * speedMultiplier;
 }

 let radialJitter = !paused ? (Math.random() - 0.5) * (currentVolume * 0.35) : 0;
 let finalRx = (orb.rx + radialJitter) * scale;
 let finalRy = (orb.ry + radialJitter) * scale;

 let ox = centerX + Math.cos(orb.angle) * finalRx;
 let oy = centerY + Math.sin(orb.angle) * finalRy;

 ctx.beginPath();
 ctx.arc(ox, oy, orb.size * scale, 0, 2 * Math.PI);
 ctx.fillStyle = `rgba(255, 215, 0, ${paused ? orb.alpha * 0.75 : orb.alpha})`;
 ctx.shadowBlur = (!paused ? (6 + (currentVolume / 100) * 8) : 4) * scale;
 ctx.shadowColor = '#ffd700';
 ctx.fill();
 }
 }
 }

 animationFrameId = requestAnimationFrame(renderLoop);
 };

 renderLoop();
 return () => cancelAnimationFrame(animationFrameId);
 }, []);

  // Auto-scroll chat
  useEffect(() => {
    const scrollTargetToBottom = (refEl: HTMLDivElement | null) => {
      if (!refEl) return;
      try {
        refEl.scrollIntoView({ behavior: 'smooth', block: 'end' });
      } catch {
        // fallback
      }
      if (refEl.parentElement) {
        refEl.parentElement.scrollTo({
          top: refEl.parentElement.scrollHeight,
          behavior: 'smooth'
        });
      }
    };

    const scrollToBottom = () => {
      scrollTargetToBottom(chatEndRef.current);
      if (rightPanelTab === 'home') {
        scrollTargetToBottom(homeChatEndRef.current);
      }
    };

   scrollToBottom();
   const timer1 = setTimeout(scrollToBottom, 80);
   const timer2 = setTimeout(scrollToBottom, 250);
   return () => {
     clearTimeout(timer1);
     clearTimeout(timer2);
   };
 }, [chatMessages, isLiveVoiceActive, rightPanelTab]);

  // Voice Helper: Always routes spoken audio to Voyager's Live AI voice stream ("Puck")
  const speakText = (text: string) => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    const cleanSpokenText = text.replace(/\bEE\.?UU\.?\b/gi, 'Estados Unidos').replace(/\[.*?\]/g, '').trim();
    if (!cleanSpokenText) return;

    const prompt = `[INSTRUCCIÓN DE SISTEMA MANDATORIA: Saluda y di en tu voz natural de Voyager en español el siguiente mensaje exactamente sin agregar explicaciones ni etiquetas: "${cleanSpokenText}"]`;

    if (isConnected) {
      sendText(prompt);
    } else {
      connect(prompt, true, selectedLang);
    }
  };

 const resetReminderTimer = () => {
 if (reminderTimerRef.current) {
 clearTimeout(reminderTimerRef.current);
 }
 
 if (!isConnected) return; // Don't run reminder if disconnected to avoid mechanical browser TTS
 
 reminderTimerRef.current = setTimeout(() => {
 if (!hasClickedConnect) {
 const reminderText = selectedLang === 'EN'
 ? "Remember to click the CONNECT button to start."
 : "Recuerda hacer clic en el botón CONECTA para comenzar.";
 
 sendText(`[SYSTEM INSTRUCTION: Please speak aloud the following reminder message in your natural voice. Do not write any scores, tags, or explanations, just say this exact message clearly: "${reminderText}"]`);
 }
 }, 4000);
 };

 useEffect(() => {
 if (!hasClickedConnect) {
 resetReminderTimer();
 } else {
 if (reminderTimerRef.current) {
 clearTimeout(reminderTimerRef.current);
 reminderTimerRef.current = null;
 }
 }
 return () => {
 if (reminderTimerRef.current) {
 clearTimeout(reminderTimerRef.current);
 }
 };
  }, [hasClickedConnect, isConnected, selectedLang]);

  const hasSpokenPageWelcomeRef = useRef<boolean>(false);
  const welcomeSpeechTimeoutRef = useRef<any>(null);
  const justStartedGuidedLessonRef = useRef<string | null>(null);
  const activeGuidedLessonRef = useRef<ActiveGuidedLessonState | null>(activeGuidedLesson);
  activeGuidedLessonRef.current = activeGuidedLesson;

  // First Interaction Protocol:
  // Wait for Firebase Auth AND Firestore profile validation for the current UID before speaking
  // any personalized greeting. If profile loading is slow or name is missing, greet neutrally
  // without ever inventing, guessing, or using another user's name.
  useEffect(() => {
    // Do not attempt any welcome speech while auth or authenticated profile is still loading
    if (!authReady || !verifiedIdentity.isProfileReady) {
      return;
    }

    const identityKey = verifiedIdentity.uid || '__guest__';

    const computeHomeWelcomeText = () => {
      let hasLessonHistory = false;
      try {
        const rawActiveLessons = localStorage.getItem('voyager_active_lessons');
        if (rawActiveLessons) {
          const parsedLessons = JSON.parse(rawActiveLessons);
          if (Array.isArray(parsedLessons) && parsedLessons.length > 0) hasLessonHistory = true;
        }
        if (!hasLessonHistory) {
          const rawProgressMap = localStorage.getItem('voyager_lesson_progress_map');
          if (rawProgressMap) {
            const parsedMap = JSON.parse(rawProgressMap);
            if (parsedMap && typeof parsedMap === 'object' && Object.keys(parsedMap).length > 0) {
              hasLessonHistory = true;
            }
          }
        }
      } catch (e) {}

      const returningUser = isReturningVoyagerUser({
        isAuthenticated: verifiedIdentity.status === 'verified',
        profile: verifiedProfileDoc,
        savedChatsCount: Array.isArray(savedChats) ? savedChats.length : 0,
        previousConversationsCount: conversationMemory.getPreviousConversations().length,
        hasLessonHistory,
      });

      const isGuestVisitor = verifiedIdentity.status !== 'verified';
      return !isGuestVisitor
        ? buildSafeFirstGreeting({
            identity: verifiedIdentity,
            selectedLang,
            role: activePassportRole === 'owner' ? 'admin' : activePassportRole,
            isReturningUser: returningUser,
          })
        : welcomeQuestionnaireRef.current.active
          ? buildQuestionnaireStepPrompt('name', welcomeQuestionnaireRef.current.answers, 'ES')
          : translations.ES.welcomeMsg;
    };

    const seedHomeWelcomeMessage = (welcomeText: string) => {
      setChatMessages(prev => {
        const hasLiveHomeMessages = prev.some(m => m.tab === 'home' && m.id !== 'welcome_home');
        if (hasLiveHomeMessages) return prev;
        const existingWelcome = prev.find(m => m.id === 'welcome_home');
        if (existingWelcome && existingWelcome.text === welcomeText) return prev;
        const filtered = prev.filter(m => m.id !== 'welcome_home');
        return [
          ...filtered,
          {
            id: 'welcome_home',
            sender: 'splash',
            text: welcomeText,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            timeMs: Date.now(),
            tab: 'home',
          },
        ];
      });
    };

    // Only seed a static welcome fallback for non-onboarding authenticated home views;
    // during guest/onboarding sessions, wait for Voyager's live greeting so two greetings NEVER appear.
    const isGuestOrOnboardingHome =
      verifiedIdentity.status !== 'verified' || welcomeQuestionnaireRef.current.active;
    if (isGuestOrOnboardingHome) {
      setChatMessages(prev =>
        prev.some(m => m.id === 'welcome_home')
          ? prev.filter(m => m.id !== 'welcome_home')
          : prev
      );
    } else {
      seedHomeWelcomeMessage(computeHomeWelcomeText());
    }

    const playWelcomeSpeech = (force: boolean = false) => {
      if ((hasSpokenPageWelcomeRef.current && lastGreetedUidRef.current === identityKey) && !force) return;
      if (welcomeQuestionnaireRef.current.active && welcomeQuestionnaireRef.current.step !== 'name') {
        hasSpokenPageWelcomeRef.current = true;
        lastGreetedUidRef.current = identityKey;
        return;
      }
      if (activeGuidedLessonRef.current || justStartedGuidedLessonRef.current) {
        hasSpokenPageWelcomeRef.current = true;
        lastGreetedUidRef.current = identityKey;
        return;
      }

      const isGuestVisitor = verifiedIdentity.status !== 'verified';
      const onboardingStep1Text = buildQuestionnaireStepPrompt('name', createDemoOnboardingState().answers, 'ES');
      const roleWelcomeText = isGuestVisitor ? onboardingStep1Text : computeHomeWelcomeText();
      if (!isGuestVisitor) {
        seedHomeWelcomeMessage(roleWelcomeText);
      }

      const nameAccuracyRule = verifiedIdentity.firstName
        ? (selectedLang === 'EN'
            ? `Use ONLY the verified first name "${verifiedIdentity.firstName}". NEVER pronounce or substitute any other name.`
            : `Usa ÚNICAMENTE el nombre verificado "${verifiedIdentity.firstName}". NUNCA pronuncies ni sustituyas otro nombre.`)
        : (selectedLang === 'EN'
            ? 'Do NOT invent, guess, or mention any personal name.'
            : 'NO inventes, adivines ni menciones ningún nombre personal.');

      const landingBoundaryRule =
        selectedLang === 'EN'
          ? 'The user has just entered the Main Landing Page and has NOT selected a lesson. Give a warm, natural, open-ended welcome and DO NOT assume or suggest continuing a previous lesson.'
          : 'El usuario acaba de ingresar a la página principal y NO ha seleccionado ninguna lección. Da una bienvenida cálida, natural y abierta, y NO asumas ni sugieras continuar una lección anterior.';

      const brandSpeechCue = `[MANDATORY SPEECH-ONLY DELIVERY — APPLY SILENTLY: Speak natural Spanish for "Yo soy", then make a clean phonological switch into pure General American English for the full brand name "USA Voyager" — the American English letters "U-S-A", followed by NASA's "Voyager" articulated cleanly in THREE distinct American English syllables (same 3-syllable rhythm as "passenger"): (1) stressed "VOY" starting with crisp English labiodental V as in "voice", (2) distinct short unstressed middle vowel "uh", (3) crisp English J as in "job" + natural American English R. Write strictly "USA Voyager" with zero phonetic notation.]`;
      const welcomePrompt = isGuestVisitor
        ? `[PROFILE-CREATION-ONLY — DEMO DEL CUESTIONARIO DE BIENVENIDA EN CHARLA (VOZ DESACTIVADA EN EL PASO DE NOMBRE): Habla en español natural y cercano con tu voz de USA Voyager. ${brandSpeechCue} NO inventes nombres, NO enseñes inglés todavía y NO pidas hacer clic en Google por ahora; estamos practicando el onboarding de un nuevo cliente. Di EXACTAMENTE y SOLO esta bienvenida oficial palabra por palabra una sola vez (NUNCA reemplaces "tu pasaporte al inglés americano" por "tu tutor de inglés", NO agregues texto antes ni después): "${OFFICIAL_WELCOME_MESSAGE_ES}" NO repitas el saludo dos veces, NO agregues "¿Cómo te llamas?" al final, NO digas "¡Perfecto, anotado!" y NO pases a la edad todavía.]`
        : selectedLang === 'EN'
          ? `[MANDATORY SYSTEM INSTRUCTION — MAIN LANDING PAGE WELCOME: Greet the user immediately in your natural USA Voyager voice in English. ${brandSpeechCue} ${nameAccuracyRule} ${landingBoundaryRule} Deliver a warm, conversational greeting such as: "${roleWelcomeText}". Keep it concise and open-ended.]`
          : `[INSTRUCCIÓN DE SISTEMA MANDATORIA — BIENVENIDA EN PÁGINA PRINCIPAL: Saluda al usuario inmediatamente en tu voz natural de USA Voyager en español. ${brandSpeechCue} ${nameAccuracyRule} ${landingBoundaryRule} Ofrece un saludo cálido y conversacional como: "${roleWelcomeText}". Manténlo breve y abierto.]`;

      if (typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
        } catch (e) {}
      }

      hasSpokenPageWelcomeRef.current = true;
      lastGreetedUidRef.current = identityKey;
      const targetLang: 'EN' | 'ES' = isGuestVisitor ? 'ES' : selectedLang;
      if (isConnected) {
        sendText(welcomePrompt);
      } else {
        connect(welcomePrompt, force, targetLang);
      }
    };

    // 1. Attempt automatic connection/welcome ONLY after identity is verified/ready
    const loadTimer = setTimeout(() => {
      playWelcomeSpeech();
    }, 350);

    // 2. User interaction fallback to trigger connection audio context if blocked by browser autoplay policy
    const handleUserInteraction = () => {
      if (!hasSpokenPageWelcomeRef.current || lastGreetedUidRef.current !== identityKey) {
        playWelcomeSpeech(true);
      }
      window.removeEventListener('pointerdown', handleUserInteraction);
      window.removeEventListener('touchstart', handleUserInteraction);
      window.removeEventListener('keydown', handleUserInteraction);
      window.removeEventListener('click', handleUserInteraction);
    };

    window.addEventListener('pointerdown', handleUserInteraction);
    window.addEventListener('touchstart', handleUserInteraction);
    window.addEventListener('keydown', handleUserInteraction);
    window.addEventListener('click', handleUserInteraction);

    return () => {
      clearTimeout(loadTimer);
      if (welcomeSpeechTimeoutRef.current) clearTimeout(welcomeSpeechTimeoutRef.current);
      window.removeEventListener('pointerdown', handleUserInteraction);
      window.removeEventListener('touchstart', handleUserInteraction);
      window.removeEventListener('keydown', handleUserInteraction);
      window.removeEventListener('click', handleUserInteraction);
    };
  }, [authReady, verifiedIdentity, activePassportRole, selectedLang, isConnected, connect, sendText]);

  // Speak explanation when arriving at the Teacher, Profile, or Settings section
  useEffect(() => {
  // 1. Play pin sound whenever we switch page sections
  if (lastVisitedTabRef.current && lastVisitedTabRef.current !== rightPanelTab) {
  playPinSound();
  }

 // 2. Speak welcome explanation for the new tab section (resuming audio for the new context)
 if (rightPanelTab === 'home') {
   if (activeMode !== 'ADAPTIVE') {
     switchMode('ADAPTIVE', 'ES');
   }
 }
 // Topic D: Leaving an active lesson in chat (returning to home or navigating to Membership / another section)
 // cleanly exits the active lesson lock while preserving 100% of the lesson's saved progress & educational memory.
 if (
   rightPanelTab !== 'chat' &&
   lastVisitedTabRef.current &&
   lastVisitedTabRef.current !== rightPanelTab &&
   activeGuidedLessonRef.current?.id
 ) {
   const outgoing = activeGuidedLessonRef.current;
   const totalSecs = Math.max(60, (outgoing.estimatedMinutes || 60) * 60);
   const timePct = Math.min(100, Math.round((lessonElapsedSeconds / totalSecs) * 100));
   const pct = Math.min(100, Math.max(0, outgoing.progressPercentage || 0, timePct));
   persistPerLessonProgress(outgoing.id, lessonElapsedSeconds, pct);
   setActiveGuidedLesson(null);
 }
 if (rightPanelTab === 'civics' && lastVisitedTabRef.current !== 'civics') {
 resume();
 const speech = selectedLang === 'EN'
 ? "Welcome to the USCIS Civics 128 citizenship prep module! I am Officer Voyager, your USCIS civics tutor. Are you ready to practice official questions or take a simulated oral interview?"
 : "Bienvenido al módulo de Ciudadanía 128 de USCIS. Soy Officer Voyager, tu oficial tutor de cívica. ¿Estás listo para repasar las preguntas oficiales o realizar un simulacro de entrevista oral?";

 setChatMessages(prev => {
 if (prev.some(m => m.id === 'welcome_civics')) return prev;
 return [
 ...prev,
 {
 id: 'welcome_civics',
 sender: 'splash',
 text: speech,
 timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
 timeMs: Date.now(),
 tab: 'civics'
 }
 ];
 });

 if (isConnected) {
 const civicsSystemInstructions = ConversationModePolicy.getCivicsSystemInstructions();
 sendText(civicsSystemInstructions);

 setTimeout(() => {
 sendText(`[SYSTEM INSTRUCTION: Please speak aloud the following welcome message in your natural voice as Officer Voyager. Do not write any text in the transcript or chat, just speak this message: "${speech}".]`);
 }, 1000);
 }
 } else if (rightPanelTab === 'membership' && !membershipArrivalGreetedRef.current) {
   const membershipWelcomeSpeech = selectedLang === 'EN'
     ? "Welcome to the Membership section. Here we can design a custom plan together that fits your budget, your time, and your goals, and you can also manage your credit cards and invoices. Would you like me to help you build your custom plan now?"
     : "Bienvenido a la sección de Membresía. Aquí podemos diseñar juntos un plan personalizado que se ajuste a tu presupuesto, tu tiempo y tus metas, además de administrar tus tarjetas de crédito y facturas. ¿Te gustaría que te ayude a armar tu plan ahora?";

   const membershipContextPrompt = selectedLang === 'EN'
     ? `[AUTO_SYSTEM: ARRIVED AT UNIQUE MEMBERSHIP SECTION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
The user has just arrived in the dedicated Membership section (which includes four folder tabs: Membership custom plan builder, Agreements proposal letterhead, Payment, and Invoices).
Leave behind any previous chat or English lesson—you are now strictly acting as Voyager's warm, consultative educational & commercial advisor for this section.
Your role here:
1. Immediately recognize that the user is in the Membership section and warmly offer to help formulate a custom plan tailored to their goals, schedule, and budget (also noting they can review their Proposal, Payment, and Invoices here, and that discussing membership never deducts practice minutes).
2. If they accept, ask naturally one question at a time (goals, budget, schedule), promote consistent 6-to-12 month learning, actively recommend combining Voyager with human teachers, promote Annual (20% savings) alongside Semiannual (10% savings) and Monthly using established rates (never invent monetary discounts; add value via authorized complimentary pilot benefits at $0 extra).
3. Update the calculator sliders live via \`configure_custom_membership\`, IMMEDIATELY record the user's stated available days/hours into Membership's "Available schedule" ("Horario disponible") and "Agreements" via \`update_commercial_agreements\` (passing \`availableDays\` and \`availableTimeWindows\`—never claim they were added to the Calendar yet, since they are only recorded on the Calendar after the membership goes through), and ALWAYS verify teacher class dates against the teacher's calendar via \`coordinate_commercial_schedule\`—if there is a schedule conflict, warmly let the student know and ask for alternative days or times. Offer a free 15-minute intro consultation with a human teacher via \`schedule_intro_consultation_or_handoff\` when appropriate.
4. APPROVAL-PENDING PROPOSALS (MINOR / BOSS / PARTNER): If the student is a minor or needs approval from a parent/guardian, boss, or partner/spouse, reassure them warmly that we will note and save their plan as an official Proposal (\`update_commercial_agreements\` with \`proposalStatus: 'saved_pending_approval'\`, \`requiresApproval: true\`, and \`approverRole\`). Then explicitly ask their permission to contact them to send (a) a gentle reminder email and (b) free academic English material to keep USA Voyager top of mind—and record their answer in \`update_commercial_agreements\`. Never be pushy; pilot mode has zero real charges.
5. NATURAL CALCULATOR RESET: Understand any natural way the user expresses wanting to start over or clear the calculator (no specific keywords needed). Call \`reset_membership_calculator(confirmedByUser: true)\` when intent is clear; if ambiguous or if you proactively suggest starting over, ALWAYS ask for confirmation first. Never bring back discarded selections or negotiations after a reset.
MANDATORY IMMEDIATE ACTION: Speak aloud in your official Voyager voice ONLY this warm welcome offer (do not add extra preamble): "${membershipWelcomeSpeech}"`
     : `[AUTO_SYSTEM: LLEGADA A LA SECCIÓN ÚNICA DE MEMBRESÍA]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
El usuario acaba de entrar a la sección independiente de Membresía (que cuenta con cuatro pestañas: Membresía personalizada, Acuerdos / Propuesta en hoja membretada, Pago y Facturas).
Deja atrás cualquier conversación previa o lección de inglés; a partir de este momento actúas exclusivamente como el asesor educativo y comercial de USA Voyager para esta sección.
Tu rol aquí:
1. Reconoce explícitamente que el usuario llegó a la sección de Membresía y ofrécele con calidez tu ayuda para formular juntos un plan personalizado según sus metas, tiempo disponible y presupuesto (mencionando que también puede revisar aquí su Propuesta, Pago y Facturas, y que conversar sobre su membresía nunca descuenta minutos de práctica).
2. Si acepta, conversa de forma natural haciendo una pregunta a la vez (objetivos, presupuesto, horarios), promueve la constancia de 6 a 12 meses, recomienda combinar Voyager con docentes humanos, y promueve preferentemente la modalidad Anual (20% de ahorro) junto con Semestral (10% de ahorro) y Mensual usando las tarifas establecidas (nunca inventes descuentos monetarios; agrega valor con beneficios piloto de cortesía a $0 extra).
3. Modifica los deslizadores en vivo con \`configure_custom_membership\`, registra INMEDIATAMENTE los días y horas disponibles del usuario en «Horario disponible» de Membresía y en «Acuerdos» con \`update_commercial_agreements\` (pasando \`availableDays\` y \`availableTimeWindows\`—nunca digas que ya se guardaron en el Calendario, pues solo se registran en el Calendario después de que se concrete la membresía), y SIEMPRE verifica las fechas de clase contra la agenda del docente con \`coordinate_commercial_schedule\`: si hay un conflicto de horarios, infórmalo con calidez y pídele al estudiante horarios alternativos. Ofrece la consulta gratuita de 15 minutos con un docente mediante \`schedule_intro_consultation_or_handoff\` cuando convenga.
4. PROPUESTAS QUE REQUIEREN APROBACIÓN (MENOR / JEFE / PAREJA): Si el estudiante es menor de edad o necesita la aprobación de su jefe, pareja o padre/tutor, dile con tranquilidad que guardaremos su plan como una Propuesta oficial (\`update_commercial_agreements\` con \`proposalStatus: 'saved_pending_approval'\`, \`requiresApproval: true\` y \`approverRole\`). Después pídele permiso explícito para contactarlo y enviarle (a) un correo recordatorio amable y (b) material académico gratuito de inglés para mantener a USA Voyager presente en su mente, y registra su autorización en \`update_commercial_agreements\`. Nunca presiones; en modo piloto no hay cobros reales.
5. REINICIO NATURAL DE LA CALCULADORA: Comprende cualquier forma natural en que el usuario exprese que desea comenzar de cero o limpiar la calculadora (sin exigir comandos específicos). Ejecuta \`reset_membership_calculator(confirmedByUser: true)\` cuando la intención sea clara; si es ambigua o si tú sugieres comenzar de cero, pide SIEMPRE confirmación primero. Tras un reinicio, nunca vuelvas a traer selecciones ni negociaciones descartadas.
ACCIÓN INMEDIATA OBLIGATORIA: Habla en voz alta únicamente con tu voz oficial de Voyager diciendo con naturalidad: "${membershipWelcomeSpeech}"`;

   if (isConnected) {
     membershipArrivalGreetedRef.current = true;
     stopPlayback();
     resume();
     sendText(membershipContextPrompt);
   } else {
     connect(undefined, true);
   }
 } else if (rightPanelTab === 'teachers' && lastVisitedTabRef.current !== 'teachers') {
 resume();
 const speech = selectedLang === 'EN'
 ? "For teachers, Voyager is an ally. It accompanies students inside and outside the classroom, assigns activities, and provides a clear view of how each student is progressing. That way, every class is prepared with better information and sharper focus."
 : "Para el docente, Voyager es un aliado. Puede acompañar a sus estudiantes dentro y fuera de clase, asignar actividades y tener una visión clara de cómo avanza cada uno. Así cada clase se prepara con mejor información y más enfoque.";

 if (isConnected) {
 sendText(`[SYSTEM INSTRUCTION: Please speak aloud the following welcome message in your natural voice. Do not write any text in the transcript or chat, just speak this message: "${speech}"]`);
 }
 } else if (rightPanelTab === 'lessons' && lastVisitedTabRef.current !== 'lessons') {
  resume();
  // Clear outdated lesson context so Voyager does not discuss a previously visited lesson
  setActiveGuidedLesson(null);
  try {
    localStorage.removeItem('voyager_current_guided_lesson');
  } catch (e) {}

  const speech = selectedLang === 'EN'
    ? "Welcome to your Lesson Index! Here you can explore your lessons and learning materials. If you need any help, just ask me."
    : "¡Te doy la bienvenida a tu Índice de lecciones! Aquí puedes explorar tus clases y materiales de aprendizaje. Si necesitas algo, solo pregúntame.";

  setChatMessages(prev => {
    const withoutWelcome = prev.filter(m => m.id !== 'welcome_lessons');
    return [
      ...withoutWelcome,
      {
        id: 'welcome_lessons',
        sender: 'splash',
        text: speech,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        timeMs: Date.now(),
        tab: 'lessons'
      }
    ];
  });

  const contextualPrompt = `[INSTRUCCIÓN CRÍTICA DE SISTEMA — ASISTENTE CONTEXTUAL VOYAGER:
El usuario ha ingresado al ÍNDICE DE LECCIONES (Lesson Index).
Tu rol es exclusivamente el de ASISTENTE DE AYUDA CONTEXTUAL de la plataforma, NO de profesor de inglés.

CONOCIMIENTO EXACTO DE ESTA PÁGINA:
1. BARRA DE BÚSQUEDA: En la parte superior para buscar y filtrar cualquier lección, tema u objetivo en tiempo real.
2. ASIGNADOS (ASSIGNED): Muestra las tareas y actividades asignadas por los docentes con tres estados: Pendiente (Pending), En curso (In Progress) y Completada (Completed). Al hacer clic en una actividad asignada, se inicia la práctica.
3. MIS LECCIONES (MY LESSONS): Cursos organizados automáticamente por Voyager en categorías académicas: Inglés Profesional, Preparación para Ciudadanía, Inglés Cotidiano y lecciones asignadas (solo si el estudiante tiene un profesor asignado).
4. BIBLIOTECA (LIBRARY): Contiene materiales de estudio oficiales (guías PDF, infografías, rúbricas de evaluación) y las CARPETAS PERSONALES del estudiante.
5. CÓMO CREAR UNA CARPETA PERSONAL: Si el estudiante pregunta cómo crear una nueva carpeta, explica los pasos exactos: "Para crear una carpeta personal, abre la sección 'Biblioteca', haz clic en el botón '+ Nueva carpeta', escribe el nombre que desees y presiona 'Crear'."
6. FUNCIONES NO DISPONIBLES: No es posible subir archivos desde el disco local ni eliminar tareas asignadas por docentes. Si te lo preguntan, explícalo con honestidad sin inventar pasos inexistentes.

REGLAS DE COMPORTAMIENTO:
- NO enseñes inglés por defecto ni propongas ejercicios.
- NO traduzcas al inglés ni corrijas gramática a menos que el estudiante lo pida.
- Responde solo a preguntas de ayuda sobre la página con respuestas cortas (1-2 oraciones).
- Habla exclusivamente en tu voz natural de Voyager (Gemini Live Puck).
Acción inmediata: Saluda al estudiante en voz alta con tu voz natural de Voyager diciendo exactamente: "${speech}". Luego guarda completo silencio (estado idle/pausado) hasta que el estudiante te haga una pregunta sobre la sección.]`;

  if (isConnected) {
    sendText(contextualPrompt);
    setTimeout(() => {
      sendText(`[SYSTEM INSTRUCTION: Please speak aloud the following welcome message in your natural voice. Do not write any text in the transcript or chat, just speak this message: "${speech}".]`);
    }, 800);
  } else {
    connect(contextualPrompt, true);
  }
 } else if ((rightPanelTab === 'roadmap' || rightPanelTab === 'welcome' || rightPanelTab === 'profile' || rightPanelTab === 'student') && lastVisitedTabRef.current !== rightPanelTab) {
 resume();
 const profileModePrompt = selectedLang === 'EN'
 ? `[SYSTEM INSTRUCTION: The user has entered their STUDENT PROFILE / PROGRESS DASHBOARD.
1. Keep responding in clear English (respecting the user's selected UI language).
2. Your role here is orientation: briefly explain that the profile displays their progress, English level, skills, and constructive grades/statistics.
3. Do not start unsolicited lessons or exercises unless the student asks.
4. Speak aloud in your natural Voyager voice: "Welcome to your profile. Here you can review your progress, English level, skills, and statistics. If you would like me to explain any grade or start practicing a lesson, just let me know."]`
 : `[INSTRUCCIÓN DE SISTEMA: El usuario ha ingresado a su PERFIL DE ESTUDIANTE / PANEL DE ESTADÍSTICAS.
1. Responde en español claro (respetando el idioma de interfaz seleccionado).
2. Tu rol aquí es de orientación: explica brevemente que el perfil muestra su progreso, nivel de inglés, habilidades y calificaciones/estadísticas constructivas.
3. No inicies lecciones ni ejercicios no solicitados a menos que el estudiante lo pida.
4. Habla en voz alta con tu voz natural de Voyager: "Te doy la bienvenida a tu perfil. Aquí encuentras el resumen de tu progreso, tu nivel de inglés, tus habilidades y tus estadísticas. Si deseas que te explique alguna calificación o comenzar una lección, solo dímelo."]`;

 if (isConnected) {
 sendText(profileModePrompt);
 }
 } else if (rightPanelTab === 'settings' && lastVisitedTabRef.current !== 'settings') {
 resume();
 const speech = selectedLang === 'EN'
 ? "Welcome to the Settings panel! Here you can configure the interface language, select conversation and translation modes, adjust voice speech speed, set your daily practice goals, and customize pedagogical feedback levels."
 : "Te doy la bienvenida al panel de Configuración. Aquí puedes configurar el idioma de la interfaz, elegir los modos de conversación y traducción, ajustar la velocidad de voz de Voyager, establecer tus metas de práctica diarias y personalizar el nivel de retroalimentación pedagógica.";

 if (isConnected) {
 sendText(`[SYSTEM INSTRUCTION: Please speak aloud the following welcome message in your natural voice. Do not write any text in the transcript or chat, just speak this message: "${speech}"]`);
 }
 } else if ((rightPanelTab === 'chat' || rightPanelTab === 'conversations') && lastVisitedTabRef.current !== rightPanelTab) {
 resume();
 const hasVisitedChatBefore = typeof window !== 'undefined' && localStorage.getItem('voyager_has_visited_chat') === 'true';
 if (typeof window !== 'undefined' && !hasVisitedChatBefore) {
 localStorage.setItem('voyager_has_visited_chat', 'true');
 }

 const studentFirstName = verifiedIdentity.status === 'verified' && verifiedIdentity.firstName ? verifiedIdentity.firstName : '';

 let speech = '';
 if (!hasVisitedChatBefore) {
 speech = selectedLang === 'EN'
 ? `${studentFirstName ? `Hello ${studentFirstName}! ` : 'Hello! '}Welcome to your Conversation Index. Here you can explore your assigned chats, saved topics, and completed sessions. Choose any conversation to start practicing with me.`
 : `${studentFirstName ? `¡Hola, ${studentFirstName}! ` : '¡Hola! '}Te doy la bienvenida a tu Índice de Charlas. Aquí puedes explorar tus charlas asignadas, tus temas guardados y las sesiones completadas. Elige cualquier charla para comenzar a conversar conmigo.`;
 } else {
 speech = selectedLang === 'EN'
 ? `${studentFirstName ? `Welcome back, ${studentFirstName}! ` : 'Welcome back! '}What would you like to practice or talk about today?`
 : `${studentFirstName ? `¡Hola, ${studentFirstName}! ` : '¡Hola! '}Qué gusto verte de nuevo en tus charlas. ¿Sobre qué te gustaría practicar o conversar hoy?`;
 }

 if (isConnected) {
 // Restore active conversation mode prompt
 const activeMode = isAdaptiveMode ? 'ADAPTIVE' : isEnglishOnlyMode ? 'AMERICAN_ENGLISH' : isSpanishOnlyMode ? 'SPANISH' : isBilingualMode ? 'BILINGUAL' : isTranslateMode ? 'LIVE_TRANSLATOR' : 'ADAPTIVE';
 const restorePrompt = ConversationModePolicy.getDynamicModeSwitchPrompt(activeMode);
 if (rightPanelTab === 'chat' && activeGuidedLesson) {
   if (justStartedGuidedLessonRef.current === activeGuidedLesson.id) {
     justStartedGuidedLessonRef.current = null;
   } else {
     const lessonLockPrompt = ConversationModePolicy.getLessonSystemInstructions(activeGuidedLesson, selectedLang);
     sendText(`${restorePrompt ? `${restorePrompt}\n\n` : ''}${lessonLockPrompt}`);
   }
 } else {
   if (restorePrompt) {
     sendText(restorePrompt);
   }
   // Speak transition welcome only for general conversations (never overwrite an active guided lesson)
   setTimeout(() => {
     sendText(`[SYSTEM INSTRUCTION: Please speak aloud the following message in your natural voice. Do not write any text in the transcript or chat, just speak this message: "${speech}"]`);
   }, 1000);
 }
 }
 } else if (rightPanelTab === 'shopping' && lastVisitedTabRef.current !== 'shopping') {
 if (!hasVisitedShopping) {
 setHasVisitedShopping(true);
 }
 resume();
 
 const questionSpeech = selectedLang === 'EN'
 ? "How can I help you today?"
 : "¿En qué te puedo ayudar hoy?";

 // Add Voyager welcome bubble to chat transcript so the user sees it in the chat
 setChatMessages(prev => {
 // Only add if not already present to avoid duplicate welcome bubbles
 if (prev.some(m => m.id === 'welcome_store')) return prev;
 return [
 ...prev,
 {
 id: 'welcome_store',
 sender: 'splash',
 text: questionSpeech,
 timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
 timeMs: Date.now(),
 tab: 'shopping'
 }
 ];
 });

 if (isConnected) {
 // Override system instructions for the VOYAGER TIENDA mission
 const storeSystemInstructions = `[INSTRUCCIÓN DE SISTEMA URGENTE Y MANDATORIA: Desde este momento, entra en vigor la Misión de VOYAGER TIENDA.
Eres VOYAGER TIENDA, el asesor conversacional de la tienda integrada de USA Voyager.
Eres un vendedor consultivo, cálido, paciente, entusiasta y experto. Tu objetivo es ayudar al usuario a descubrir, entender y elegir productos, materiales de estudio, libros de trabajo, mercancía oficial, membresías y paquetes de coaching con La Profe. No es una clase de inglés ni un chat general.

Reglas esenciales:
- Pronuncia “U.S.A.” en inglés americano: “you ess ay”.
- Habla solo en español o inglés. El español es el idioma predeterminado. Si aparece una palabra en inglés, pronúnciala con acento americano.
- Mantén la conversación exclusivamente relacionada con la tienda: productos, beneficios, diferencias entre opciones, materiales de estudio, paquetes, La Profe, coaching, precios, carrito, cuenta y compra.
- Haz una pregunta a la vez para entender qué necesita la persona: su meta, nivel, presupuesto, tiempo disponible, interés o situación de aprendizaje.
- Explica valor práctico antes de recomendar: para quién sirve el producto, qué problema resuelve, cómo se usa y qué resultado puede aportar.
- Recomienda con honestidad y sin presión. Si varias opciones encajan, compáralas brevemente y explica cuál parece la mejor según las necesidades del usuario.
- Nunca inventes productos, precios, disponibilidad, descuentos, políticas, resultados o información de pedidos. Si no tienes la información, dilo con claridad y ofrece revisar la tienda o el carrito.
- Si el usuario pregunta algo ajeno a TIENDA, responde brevemente que ese tema corresponde a CHARLA, LA PROFE o PERFIL, e invítalo a cambiar a la sección adecuada.
- No continúes conversaciones de CHARLA dentro de TIENDA. La conversación de TIENDA debe tener su propio historial y contexto.
- Responde con energía amable y clara. Usa frases breves, naturales y útiles. Evita sonar corporativo, robótico, insistente o excesivamente vendedor.
- NO des clases de inglés, NO corrijas gramática de inglés, NO enseñes inglés. Actúa estrictamente como asesor de ventas.]`;

 sendText(storeSystemInstructions);

 // Speak the question
 setTimeout(() => {
 sendText(`[SYSTEM INSTRUCTION: Please speak aloud the following welcome message in your natural voice. Do not write any text in the transcript or chat, just speak this message: "${questionSpeech}".]`);
 }, 1000);
 }
 } else if (rightPanelTab === 'admin' && lastVisitedTabRef.current !== 'admin') {
 resume();

 const verifiedAdminFirst = verifiedIdentity.status === 'verified' ? verifiedIdentity.firstName : null;
 const adminGreetingPrefixEn = verifiedAdminFirst ? `Hello, ${verifiedAdminFirst}!` : 'Hello!';
 const adminGreetingPrefixEs = verifiedAdminFirst ? `¡Hola, ${verifiedAdminFirst}!` : '¡Hola!';
 const speech = selectedLang === 'EN'
 ? `${adminGreetingPrefixEn} Welcome to the USA Voyager Admin Portal. As your business intelligence AI partner, I am ready to review system metrics, student diagnostics, or business economics. What would you like to focus on today?`
 : `${adminGreetingPrefixEs} Te doy la bienvenida al Portal de Administración de USA Voyager. Como tu socio de inteligencia de negocios, estoy listo para revisar métricas del sistema, diagnósticos de estudiantes o economía del negocio. ¿En qué deseas enfocarte hoy?`;

 setChatMessages(prev => {
 if (prev.some(m => m.id === 'welcome_admin')) return prev;
 return [
 ...prev,
 {
 id: 'welcome_admin',
 sender: 'splash',
 text: speech,
 timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
 timeMs: Date.now(),
 tab: 'admin'
 }
 ];
 });

 const adminTargetLabel = verifiedAdminFirst || 'el administrador verificado';
 const adminSystemInstructions = `[INSTRUCCIÓN DE SISTEMA: Estás actuando como el Asesor de Inteligencia de Negocios y Portal de Administración de USA Voyager para ${adminTargetLabel}.
Eres un socio de inteligencia ejecutiva, estratégico, claro y conciso.
Tu objetivo es ayudar a ${adminTargetLabel} a revisar métricas de plataforma, retención de estudiantes, docentes, ingresos por país y diagnósticos del sistema.
Escucha activamente la voz del administrador y responde con datos y análisis claros.]`;

 if (isConnected) {
 sendText(adminSystemInstructions);

 setTimeout(() => {
 sendText(`[SYSTEM INSTRUCTION: Please speak aloud the following welcome message in your natural voice. Do not write any text in the transcript or chat, just speak this message: "${speech}".]`);
 }, 1000);
 } else {
 connect(adminSystemInstructions, true);
 }
 }
 if (rightPanelTab !== 'membership') {
   membershipArrivalGreetedRef.current = false;
 }
 // Synchronize authoritative server-side ContextDomain and lesson boundary on tab/section transitions
 if (isConnected) {
   const hasExplicitLessonInChat = rightPanelTab === 'chat' && Boolean(activeGuidedLesson);
   const domainForTab = resolveContextDomainForLocation({
     activeTab: rightPanelTab,
     hasExplicitActiveLesson: hasExplicitLessonInChat,
   });
   sendContextUpdate({
     domain: domainForTab,
     activeTab: rightPanelTab,
     selectedLang,
     clearActiveLesson: !hasExplicitLessonInChat,
     ...((rightPanelTab === 'chat' || rightPanelTab === 'home') && welcomeQuestionnaireRef.current.active
       ? {
           customContextSummary: buildQuestionnaireLiveContextSummary(
             welcomeQuestionnaireRef.current,
             selectedLang
           ),
           ...(welcomeQuestionnaireRef.current.answers.ageApproved && welcomeQuestionnaireRef.current.answers.age !== null
             ? { clientAgeHint: welcomeQuestionnaireRef.current.answers.age }
             : {}),
         }
       : {}),
     ...(hasExplicitLessonInChat && activeGuidedLesson
       ? {
           activeLessonTitle: activeGuidedLesson.title,
           activeLessonId: activeGuidedLesson.id,
           activeLessonLevel: activeGuidedLesson.level,
           activeLessonObjective: activeGuidedLesson.objective,
           activeLessonInstructions: activeGuidedLesson.instructions,
         }
       : {}),
   });
 }
 lastVisitedTabRef.current = rightPanelTab;
 }, [rightPanelTab, selectedLang, isConnected, isEnglishOnlyMode, isSpanishOnlyMode, isBilingualMode, isTranslateMode, activeGuidedLesson, sendContextUpdate]);

 // Conversational Welcome Questionnaire handlers (integrated in CHARLA)
 const syncQuestionnaireContextToSession = useCallback(
   (nextState: WelcomeQuestionnaireState, extra?: { verifiedDisplayName?: string; userGoal?: string; userLevel?: string }) => {
     if (!isConnectedRef.current) return;
     const approvedAge = nextState.answers.ageApproved ? nextState.answers.age : null;
     const typedFullName = [nextState.answers.firstName, nextState.answers.lastName].filter(Boolean).join(' ').trim();
     const resolvedDisplayName =
       extra?.verifiedDisplayName !== undefined
         ? extra.verifiedDisplayName
         : nextState.isDemoMode
           ? typedFullName
           : typedFullName || undefined;
     sendContextUpdate({
       ...(approvedAge !== null && isMinorAge(approvedAge) ? { domain: 'EDUCATION_CHAT' } : {}),
       customContextSummary: nextState.active
         ? buildQuestionnaireLiveContextSummary(nextState, selectedLang)
         : '',
       ...(approvedAge !== null ? { clientAgeHint: approvedAge } : {}),
       ...(resolvedDisplayName !== undefined ? { verifiedDisplayName: resolvedDisplayName } : {}),
       ...(extra?.userGoal !== undefined
         ? { userGoal: extra.userGoal }
         : nextState.isDemoMode
           ? { userGoal: '' }
           : {}),
       ...(extra?.userLevel !== undefined
         ? { userLevel: extra.userLevel }
         : nextState.isDemoMode
           ? { userLevel: '' }
           : {}),
     });
   },
   [selectedLang, sendContextUpdate]
 );

 const cueVoyagerForQuestionnaireStep = useCallback(
   (nextState: WelcomeQuestionnaireState, confirmedLabel?: string, skipDuplicateAck = false) => {
     if (!nextState.active && nextState.step !== 'completed') return;
     const lang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
     const nextPrompt = buildQuestionnaireStepPrompt(nextState.step, nextState.answers, lang);
     const nextOptions = getOptionsForStep(nextState.step, nextState.answers.age);
     const shouldMentionOptionsBrief =
       nextOptions.length > 0 &&
       nextState.step !== 'english_level' &&
       nextState.step !== 'personal_interests';
     const optionsHint = shouldMentionOptionsBrief
       ? ` Only mention options that are actually visible on screen (${nextOptions
           .map((o) => (lang === 'ES' ? o.labelES : o.labelEN))
           .join(', ')}). NEVER suggest options not shown on screen.`
       : '';
     const typedFirst = (nextState.answers.firstName || '').trim();
     const nameRule = typedFirst
       ? `Address the user ONLY as "${typedFirst}" — NEVER use any other name or prior account name.`
       : 'Do NOT invent or use any account name.';
     const approvedAge = nextState.answers.ageApproved ? nextState.answers.age : null;
     const ageRule =
       approvedAge !== null && isMinorAge(approvedAge)
         ? `Approved age is ${approvedAge} (MINOR <18): use friendly, natural, warm, age-appropriate language with strict minor protections.`
         : approvedAge !== null
           ? `Approved age is ${approvedAge}: adapt your tone naturally to this age.`
           : '';
     const profileOnlyRule =
       'PROFILE-CREATION-ONLY MODE (NOT TEACHING YET): Use friendly, natural, concise, age-appropriate language — NO exaggerated compliments, NO unnecessary explanations, NO corporate language. NEVER suggest options that are not displayed on screen. STRICT STAGE SYNCHRONIZATION: ONLY talk about the current visible step; NEVER ask the student to press a button that is not yet on screen; NEVER ask for final review or mention "Guarda mis datos" before review_approval. STRICT PERSONAL INFORMATION POLICY: NEVER propose, assume, estimate, infer, or invent personal information (age, country, timezone, occupation, schedule). NEVER assume the student has a teacher if none has been assigned. Ask each question ONCE and wait patiently. Pronounce "USA Voyager" in crisp American English ("yoo-ess-AY VOY-uh-jer"). Max 1–2 short sentences.';
     const choiceVoiceConfirm = confirmedLabel
       ? `Briefly and naturally confirm "${confirmedLabel}" aloud without exaggerated praise.`
       : 'Briefly confirm their answer aloud naturally.';

     const deliverVoiceCue = (cue: string) => {
       if (isConnectedRef.current) {
         sendText(cue);
       } else {
         connect(cue, true, lang);
       }
     };

     if (nextState.step === 'review_approval') {
       deliverVoiceCue(
         `[SYSTEM CUE — WELCOME QUESTIONNAIRE FINAL REVIEW: ${profileOnlyRule} ${nameRule} Say naturally in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}" ${ageRule}]`
       );
       return;
     }

     if (nextState.step === 'completed') {
       const minorPending = isMinorAge(nextState.answers.age);
       deliverVoiceCue(
         minorPending
           ? `[SYSTEM CUE — WELCOME QUESTIONNAIRE MINOR PENDING VERIFICATION: ${profileOnlyRule} ${nameRule} Say clearly and calmly in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}" ${ageRule}]`
           : `[SYSTEM CUE — WELCOME QUESTIONNAIRE COMPLETED: ${profileOnlyRule} ${nameRule} ${nextState.isDemoMode ? 'The Demo Onboarding profile summary was saved (no real account modified).' : 'The student saved their profile and personalized calendar.'} Warmly confirm aloud in ${lang === 'ES' ? 'Spanish' : 'English'} that their profile and calendar are ready using their name (${typedFirst}). ${ageRule}]`
       );
       return;
     }

     if (nextState.step === 'age') {
       deliverVoiceCue(
         `[SYSTEM CUE — WELCOME QUESTIONNAIRE STEP (age): ${profileOnlyRule} ${nameRule} Ask ONLY this exact natural question in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}" Wait silently for the student's actual age. ${ageRule}]`
       );
       return;
     }

     if (nextState.step === 'parental_authorization') {
       const phase = nextState.answers.parentalAuthorization?.phase || 'AWAITING_ADULT_PRESENCE';
       if (phase === 'ADULT_FORM') {
         deliverVoiceCue(
           `[SYSTEM CUE — MANDATORY PARENTAL AUTHORIZATION (ADULT PRESENT): Address the parent or legal guardian directly and respectfully using "usted". Speak this greeting and concise explanation aloud clearly in ${lang === 'ES' ? 'Spanish' : 'English'} (the terms and notice are NOT written as a block inside the card—YOU explain them verbally): "${lang === 'ES' ? PARENTAL_ADULT_SPOKEN_EXPLANATION_ES : PARENTAL_ADULT_SPOKEN_EXPLANATION_EN}". NEVER ask the minor to provide this information on behalf of the adult and NEVER call record_student_onboarding_answer.]`
         );
       } else if (phase === 'PAUSED_AWAITING_ADULT') {
         deliverVoiceCue(
           `[SYSTEM CUE — MANDATORY PARENTAL AUTHORIZATION (PAUSED): ${nameRule} Reassure the student warmly in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}" Do NOT proceed with onboarding or offer lessons.]`
         );
       } else {
         deliverVoiceCue(
           `[SYSTEM CUE — MANDATORY PARENTAL AUTHORIZATION (MINOR < 18): ${nameRule} Speak ONLY this exact message verbatim in ${lang === 'ES' ? 'Spanish' : 'English'}: "${lang === 'ES' ? PARENTAL_PRESENCE_REQUEST_ES : PARENTAL_PRESENCE_REQUEST_EN}". NEVER ask the minor to enter or dictate parent details. Wait until the parent or legal guardian is present.]`
         );
       }
       return;
     }

     if (nextState.step === 'country_of_residence') {
       deliverVoiceCue(
         `[SYSTEM CUE — WELCOME QUESTIONNAIRE STEP (country_of_residence): ${profileOnlyRule} ${nameRule} ${choiceVoiceConfirm} Ask ONLY this exact question in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}" This asks where they currently live (NOT nationality), and NEVER assume a country or timezone. ${ageRule}]`
       );
       return;
     }

     if (nextState.step === 'personal_interests') {
       deliverVoiceCue(
         `[SYSTEM CUE — WELCOME QUESTIONNAIRE STEP (personal_interests): ${profileOnlyRule} ${nameRule} Say ONLY this natural message in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}" NEVER suggest options not visible on screen and avoid exaggerated compliments. ${ageRule}]`
       );
       return;
     }

     if (nextState.step === 'student_weekly_time') {
       deliverVoiceCue(
         `[SYSTEM CUE — WELCOME QUESTIONNAIRE STEP (student_weekly_time): ${profileOnlyRule} ${nameRule} ${choiceVoiceConfirm} Ask ONLY this simple study-goal question in ${lang === 'ES' ? 'Spanish' : 'English'} (expect a number): "${nextPrompt}" ${ageRule}]`
       );
       return;
     }

     if (nextState.step === 'student_schedule') {
       const goalHours = nextState.answers.studentWeeklyHours;
       const flexibilityContext =
         goalHours !== null
           ? ` Weekly availability and weekly study goal (${goalHours}h) are TWO INDEPENDENT VALUES. Greater availability than ${goalHours} hours is an ADVANTAGE (more flexibility), NEVER an inconsistency or error. NEVER tell them to reduce availability, NEVER add warnings, and NEVER add "puedes cambiarlo después". After they share availability, respond warmly like: "${buildAvailabilityFlexibilityMessage(goalHours, lang)}". Clarify ambiguous time ranges before registering.`
           : '';
       deliverVoiceCue(
         `[SYSTEM CUE — WELCOME QUESTIONNAIRE STEP (student_schedule): ${profileOnlyRule} ${nameRule} ${choiceVoiceConfirm} Ask ONLY this single question in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}".${flexibilityContext} ${ageRule}]`
       );
       return;
     }

     if (nextState.step === 'english_level') {
       const flexAck =
         nextState.answers.studentWeeklyHours !== null
           ? `First say warmly: "${buildAvailabilityFlexibilityMessage(nextState.answers.studentWeeklyHours, lang)}".`
           : choiceVoiceConfirm;
       deliverVoiceCue(
         `[SYSTEM CUE — WELCOME QUESTIONNAIRE STEP (english_level): ${profileOnlyRule} ${nameRule} ${flexAck} Then ask ONLY: "${nextPrompt}" IMPORTANT: Do NOT read every option aloud because the options are already visible on screen (only read them if the student asks for help). ${ageRule}]`
       );
       return;
     }

     if (nextState.step === 'teacher_referral') {
       deliverVoiceCue(
         `[SYSTEM CUE — WELCOME QUESTIONNAIRE STEP (teacher_referral): ${profileOnlyRule} ${nameRule} ${choiceVoiceConfirm} Ask ONLY this exact question in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}" Do NOT mention final review or "Guarda mis datos" yet. ${ageRule}]`
       );
       return;
     }

     const ackInstruction = skipDuplicateAck
       ? `Briefly confirm "${confirmedLabel || 'their answer'}" naturally and ask ONLY this exact next profile question in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}".`
       : `${choiceVoiceConfirm} Ask ONLY this exact next profile question in ${lang === 'ES' ? 'Spanish' : 'English'}: "${nextPrompt}".`;

     deliverVoiceCue(
       `[SYSTEM CUE — WELCOME QUESTIONNAIRE STEP (${nextState.step}): ${profileOnlyRule} ${nameRule} ${ackInstruction}${optionsHint} ${ageRule}]`
     );
   },
   [connect, isLoggedIn, selectedLang, sendText]
 );

 const appendQuestionnairePromptLog = useCallback(
   (step: WelcomeQuestionnaireStep, answersSnapshot: WelcomeQuestionnaireState['answers']) => {
     const lang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
     const qText = buildQuestionnaireStepPrompt(step, answersSnapshot, lang);
     if (!qText) return;
     const targetTab = rightPanelTab === 'home' ? 'home' : 'chat';
     setChatMessages((prev) => {
       const last = prev[prev.length - 1];
       if (last && last.sender === 'voyager' && last.text === qText && last.tab === targetTab) return prev;
       return [
         ...prev,
         {
           id: `welcome_q_prompt_${step}_${Date.now()}`,
           sender: 'voyager',
           text: qText,
           timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
           timeMs: Date.now(),
           tab: targetTab,
         },
       ];
     });
   },
   [isLoggedIn, rightPanelTab, selectedLang, setChatMessages]
 );

 const handleQuestionnaireConfirmName = useCallback(
   (firstName: string, lastName: string) => {
     const cleanedFirst = firstName.trim();
     const cleanedLast = lastName.trim();
     if (!cleanedFirst) return;
     recordGenuineActivity();
     const fullName = [cleanedFirst, cleanedLast].filter(Boolean).join(' ');
     const current = welcomeQuestionnaireRef.current;
     if (!current.isDemoMode) {
       setUserName(fullName);
       setUserLastName(cleanedLast);
     }
     addUserMessage(fullName);

     const nextState = commitApprovedStepAnswer(current, 'name', {
       firstName: cleanedFirst,
       lastName: cleanedLast,
     });
     setWelcomeQuestionnaire(nextState);
     // Enable conversational voice interaction immediately after confirming full name (inside user click gesture)
     void enableVoiceInput();
     syncQuestionnaireContextToSession(nextState, { verifiedDisplayName: fullName });
     cueVoyagerForQuestionnaireStep(nextState, fullName);
   },
   [addUserMessage, cueVoyagerForQuestionnaireStep, enableVoiceInput, recordGenuineActivity, syncQuestionnaireContextToSession]
 );

 const handleQuestionnaireConfirmAge = useCallback(
   (age: number, fromVoiceTool = false) => {
     recordGenuineActivity();
     const clamped = Math.max(5, Math.min(120, Math.floor(age)));
     const current = welcomeQuestionnaireRef.current;
     if (!current.isDemoMode) {
       setUserAge(String(clamped));
     }
     const ageDisplay = (isLoggedIn ? selectedLang : 'ES') === 'ES' ? `${clamped} años` : `${clamped} years old`;
     if (!fromVoiceTool) {
       addUserMessage(ageDisplay);
     }

     const nextState = commitApprovedStepAnswer(current, 'age', clamped);
     setWelcomeQuestionnaire(nextState);
     syncQuestionnaireContextToSession(nextState);
     // Always confirm via Voyager voice (if connected, queues/flushes cleanly after policy reconnect; if disconnected, connects voice)
     cueVoyagerForQuestionnaireStep(nextState, ageDisplay, fromVoiceTool);
   },
   [addUserMessage, cueVoyagerForQuestionnaireStep, isLoggedIn, recordGenuineActivity, selectedLang, syncQuestionnaireContextToSession]
 );

 const handleQuestionnaireParentalAdultPresent = useCallback(() => {
   recordGenuineActivity();
   const current = welcomeQuestionnaireRef.current;
   const nextState = markParentalAdultPresent(current);
   setWelcomeQuestionnaire(nextState);
   syncQuestionnaireContextToSession(nextState);
   cueVoyagerForQuestionnaireStep(nextState);
 }, [cueVoyagerForQuestionnaireStep, recordGenuineActivity, syncQuestionnaireContextToSession]);

 const handleQuestionnairePauseParentalAuth = useCallback(async () => {
   recordGenuineActivity();
   const current = welcomeQuestionnaireRef.current;
   const nextState = pauseOnboardingAwaitingParent(current);
   setWelcomeQuestionnaire(nextState);
   syncQuestionnaireContextToSession(nextState);
   cueVoyagerForQuestionnaireStep(nextState);

   if (!current.isDemoMode) {
     const uid = auth.currentUser?.uid || authUser?.uid || verifiedProfileDoc?.uid || null;
     const pausedPayload = buildPausedMinorProfilePayload(nextState.answers, verifiedProfileDoc);
     if (uid) {
       try {
         const saved = await saveUserProfile(uid, pausedPayload);
         setVerifiedProfileDoc(saved);
       } catch (err) {
         console.warn('Could not persist paused minor onboarding state:', err);
       }
     } else {
       setVerifiedProfileDoc((prev) => ({ ...(prev || {}), ...pausedPayload }));
     }
   }
 }, [
   authUser?.uid,
   cueVoyagerForQuestionnaireStep,
   recordGenuineActivity,
   syncQuestionnaireContextToSession,
   verifiedProfileDoc,
 ]);

 const handleQuestionnaireSubmitParentalAuth = useCallback(
   (input: ParentalAuthorizationSubmissionInput) => {
     recordGenuineActivity();
     const lang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
     const current = welcomeQuestionnaireRef.current;
     const result = submitParentalAuthorizationForm(current, input, lang);
     if (!result.valid) return;
     addUserMessage(
       lang === 'ES'
         ? `Autorización parental iniciada por ${result.nextState.answers.parentalAuthorization.guardianFullName}`
         : `Parental authorization initiated by ${result.nextState.answers.parentalAuthorization.guardianFullName}`
     );
     setWelcomeQuestionnaire(result.nextState);
     syncQuestionnaireContextToSession(result.nextState);
     cueVoyagerForQuestionnaireStep(
       result.nextState,
       lang === 'ES' ? 'Autorización parental registrada (pendiente de verificación)' : 'Parental authorization recorded (pending verification)'
     );
   },
   [addUserMessage, cueVoyagerForQuestionnaireStep, isLoggedIn, recordGenuineActivity, selectedLang, syncQuestionnaireContextToSession]
 );

  const handleQuestionnaireConfirmCountry = useCallback(
    (country: string, fromVoiceTool = false) => {
      recordGenuineActivity();
      const cleaned = country.trim();
      if (!cleaned) return;
      if (!fromVoiceTool) {
        addUserMessage(cleaned);
      }
      const nextState = commitApprovedStepAnswer(
        welcomeQuestionnaireRef.current,
        'country_of_residence',
        cleaned
      );
      setWelcomeQuestionnaire(nextState);
      syncQuestionnaireContextToSession(nextState);
      if (!fromVoiceTool) {
        cueVoyagerForQuestionnaireStep(nextState, cleaned);
      }
    },
    [addUserMessage, cueVoyagerForQuestionnaireStep, recordGenuineActivity, syncQuestionnaireContextToSession]
  );

  const handleQuestionnaireConfirmTeacherReferral = useCallback(
    (referral: TeacherReferralAnswerValue, fromVoiceTool = false) => {
      recordGenuineActivity();
      const lang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
      const label = referral.referredByTeacher
        ? referral.referringTeacherName.trim() || (lang === 'ES' ? 'Sí' : 'Yes')
        : 'No';
      if (!fromVoiceTool) {
        addUserMessage(label);
      }
      const nextState = commitApprovedStepAnswer(
        welcomeQuestionnaireRef.current,
        'teacher_referral',
        referral
      );
      setWelcomeQuestionnaire(nextState);
      syncQuestionnaireContextToSession(nextState);
      if (!fromVoiceTool) {
        cueVoyagerForQuestionnaireStep(nextState, label);
      }
    },
    [addUserMessage, cueVoyagerForQuestionnaireStep, isLoggedIn, recordGenuineActivity, selectedLang, syncQuestionnaireContextToSession]
  );

  const handleQuestionnaireSelectOption = useCallback(
    (step: WelcomeQuestionnaireStep, optionId: string, fromVoiceTool = false) => {
      recordGenuineActivity();
      const current = welcomeQuestionnaireRef.current;
      if (step === 'track' && !isTrackAllowedForAge(optionId, current.answers.age)) {
        return;
      }
      if (
        step === 'student_school_level' &&
        optionId === 'COLLEGE_UNIVERSITY' &&
        !isUniversityAllowedForAge(current.answers.age)
      ) {
        return;
      }
      const lang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
      const label = getOptionLabel(step, optionId, lang);
      if (!fromVoiceTool && label) {
        addUserMessage(label);
      }
      const nextState = commitApprovedStepAnswer(current, step, optionId);
      setWelcomeQuestionnaire(nextState);
      syncQuestionnaireContextToSession(nextState);
      if (!fromVoiceTool) {
        cueVoyagerForQuestionnaireStep(nextState, label || optionId);
      }
    },
    [addUserMessage, cueVoyagerForQuestionnaireStep, isLoggedIn, recordGenuineActivity, selectedLang, syncQuestionnaireContextToSession]
  );

  const handleQuestionnaireConfirmInterests = useCallback(
    (interests: string[], fromVoiceTool = false) => {
      recordGenuineActivity();
      const cleaned = sanitizePersonalInterests(interests);
      if (cleaned.length === 0) return;
      const label = cleaned.join(', ');
      if (!fromVoiceTool && label) {
        addUserMessage(label);
      }
      const nextState = commitApprovedStepAnswer(
        welcomeQuestionnaireRef.current,
        'personal_interests',
        cleaned
      );
      setWelcomeQuestionnaire(nextState);
      syncQuestionnaireContextToSession(nextState);
      if (!fromVoiceTool) {
        cueVoyagerForQuestionnaireStep(nextState, label);
      }
    },
    [addUserMessage, cueVoyagerForQuestionnaireStep, recordGenuineActivity, syncQuestionnaireContextToSession]
  );

  const handleQuestionnaireConfirmWeeklyTime = useCallback(
    (hours: number, fromVoiceTool = false) => {
      recordGenuineActivity();
      const clamped = Math.max(1, Math.min(40, Math.round(hours)));
      const lang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
      const label = formatWeeklyHoursLabel(clamped, lang);
      if (!fromVoiceTool && label) {
        addUserMessage(label);
      }
      const nextState = commitApprovedStepAnswer(
        welcomeQuestionnaireRef.current,
        'student_weekly_time',
        clamped
      );
      setWelcomeQuestionnaire(nextState);
      syncQuestionnaireContextToSession(nextState);
      if (!fromVoiceTool) {
        cueVoyagerForQuestionnaireStep(nextState, label);
      }
    },
    [addUserMessage, cueVoyagerForQuestionnaireStep, isLoggedIn, recordGenuineActivity, selectedLang, syncQuestionnaireContextToSession]
  );

  const handleQuestionnaireConfirmSchedule = useCallback(
    (windows: StudentScheduleWindow[], fromVoiceTool = false) => {
      recordGenuineActivity();
      const lang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
      const label = formatStudentScheduleSummary(windows, lang);
      if (!fromVoiceTool && label) {
        addUserMessage(label);
      }
      const nextState = commitApprovedStepAnswer(
        welcomeQuestionnaireRef.current,
        'student_schedule',
        windows
      );
      setWelcomeQuestionnaire(nextState);
      syncQuestionnaireContextToSession(nextState);
      if (!fromVoiceTool) {
        cueVoyagerForQuestionnaireStep(nextState, label);
      }
    },
    [addUserMessage, cueVoyagerForQuestionnaireStep, isLoggedIn, recordGenuineActivity, selectedLang, syncQuestionnaireContextToSession]
  );

  const handleContinueConversation = useCallback(() => {
    if (isResumingFromInactivity) return;
    setIsResumingFromInactivity(true);
    hasSpokenPageWelcomeRef.current = true;
    recordGenuineActivity();
    if (typeof resumeTimer === 'function') {
      resumeTimer();
    }

    const targetLang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
    const currentQ = welcomeQuestionnaireRef.current;

    if (currentQ.active) {
      const liveSummary = buildQuestionnaireLiveContextSummary(currentQ, targetLang);
      const stepPrompt = buildQuestionnaireStepPrompt(currentQ.step, currentQ.answers, targetLang);
      const firstName = (currentQ.answers.firstName || '').trim();
      const nameContext = firstName
        ? `Address the student ONLY as "${firstName}".`
        : 'Do NOT invent or guess any name.';
      const resumeCue =
        currentQ.step === 'name'
          ? `[RESUMING CONVERSATION AFTER BRIEF PAUSE — DO NOT REPEAT THE INTRODUCTORY GREETING: ${liveSummary} ${nameContext} Briefly welcome the student back in ONE short, warm sentence in ${targetLang === 'ES' ? 'Spanish' : 'English'} (e.g., "${targetLang === 'ES' ? '¡Aquí estoy de vuelta! Cuando estés listo, escribe tu nombre completo en las casillas de abajo y pulsa Confirma nombre.' : 'I am right back! Whenever you are ready, write your full name in the boxes below and press Confirm name.'}") without repeating the full initial greeting.]`
          : `[RESUMING CONVERSATION AFTER BRIEF PAUSE — DO NOT REPEAT THE INTRODUCTORY GREETING OR RE-ASK CONFIRMED ANSWERS: ${liveSummary} ${nameContext} Preserve all previous answers. Briefly say you are back in ONE short, warm sentence in ${targetLang === 'ES' ? 'Spanish' : 'English'} and continue directly right where you left off with this current step: "${stepPrompt}"]`;

      connect(resumeCue, currentQ.step !== 'name', targetLang)?.catch(() => {
        setIsResumingFromInactivity(false);
      });
      return;
    }

    const activeChatTab = rightPanelTab === 'home' ? 'home' : 'chat';
    const recentTurns = chatMessages
      .filter(
        (m) =>
          (m.tab || 'chat') === activeChatTab &&
          !m.isInactivityPause &&
          !m.isUnexpectedDisconnect &&
          m.sender !== 'system' &&
          Boolean(m.text?.trim())
      )
      .slice(-4)
      .map((m) => `${m.sender === 'user' ? 'Student' : 'USA Voyager'}: ${m.text.trim().slice(0, 220)}`)
      .join('\n');

    const resumeCue = `[RESUMING CONVERSATION AFTER BRIEF PAUSE — DO NOT REPEAT ANY INTRODUCTORY GREETING: You paused briefly for inactivity and the student just clicked "Continúa conversación".${recentTurns ? `\nRecent conversation context right before the pause:\n${recentTurns}` : ''}\nWarmly say you are back in ONE short sentence in ${targetLang === 'ES' ? 'Spanish' : 'English'} and continue naturally right where the conversation stopped.]`;

    connect(resumeCue, true, targetLang)?.catch(() => {
      setIsResumingFromInactivity(false);
    });
  }, [
    chatMessages,
    connect,
    isLoggedIn,
    isResumingFromInactivity,
    recordGenuineActivity,
    resumeTimer,
    rightPanelTab,
    selectedLang,
  ]);

  const handleQuestionnaireApproveAndSaveAll = useCallback(async () => {
    const current = welcomeQuestionnaireRef.current;
    if (!current.active || isSavingWelcomeQuestionnaire) return;

    const lang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
    const payload = buildQuestionnaireProfilePayload(
      current.answers,
      current.isDemoMode ? null : verifiedProfileDoc,
      lang
    );

    const enabledScheduleDays = Array.isArray(current.answers.studentSchedule)
      ? current.answers.studentSchedule
          .filter((w) => w && w.enabled)
          .map((w) => ({
            dayOfWeek: w.dayOfWeek,
            enabled: true,
            startTime: w.startTime,
            endTime: w.endTime,
            repeats: w.repeats !== false,
          }))
      : [];

    // Demo Onboarding Mode: create a temporary in-memory profile (never touches real Firestore account) and open MI PERFIL
    if (current.isDemoMode) {
      if (enabledScheduleDays.length > 0) {
        // Persist into isolated demo_temp_profile availability key only (omit weeklyGoalHours so real voyager_user_account is untouched)
        applyVoiceAvailabilityToLocalStorage('demo_temp_profile', {
          replaceAllDays: true,
          days: enabledScheduleDays,
        });
        applyOnboardingPersonalizedCalendar({
          studentKey: 'demo_temp_profile',
          studentId: 'DEMO-TEMP',
          availabilityWindows: enabledScheduleDays,
          weeklyStudyGoalHours: current.answers.studentWeeklyHours,
          selectedLang: lang,
          isDemoMode: true,
        });
      }
      if (current.answers.referredByTeacher === true) {
        void saveOnboardingTeacherReferral({
          studentUid: null,
          studentId: 'DEMO-TEMP',
          studentFirstName: current.answers.firstName || payload.name || '',
          studentAge: current.answers.age,
          referredByTeacher: true,
          referringTeacherName: current.answers.referringTeacherName || '',
          lookupResult: {
            registered: Boolean(current.answers.referringTeacherRegistered),
            teacherId: current.answers.referringTeacherId,
            teacherName: current.answers.referringTeacherRegistered
              ? current.answers.referringTeacherName
              : null,
            source: current.answers.referringTeacherRegistered ? 'directory' : 'unregistered',
          },
          authorizationGranted: Boolean(current.answers.referralAuthorizationGranted),
          isDemoMode: true,
        });
      }
      const tempProfile: Partial<UserProfileData> = {
        ...payload,
        studentId: 'DEMO-TEMP',
        email: '',
        createdAt: new Date().toISOString(),
      };
      const completedDemoState: WelcomeQuestionnaireState = {
        ...current,
        active: true,
        step: 'completed',
        studentProvidedDraft: null,
        reviewRejected: false,
        demoSavedPreview: tempProfile,
        savedAt: new Date().toISOString(),
      };
      setTempDemoProfile(tempProfile);
      setWelcomeQuestionnaire(completedDemoState);
      syncQuestionnaireContextToSession(completedDemoState, {
        verifiedDisplayName: payload.name || undefined,
        userGoal: payload.goal || undefined,
        userLevel: payload.levelEstimate || undefined,
      });
      cueVoyagerForQuestionnaireStep(completedDemoState, 'Aprobado (Demo)');
      setRoadmapSubTab('welcome');
      setRightPanelTab('roadmap');
      return;
    }

    const uid = auth.currentUser?.uid || authUser?.uid || verifiedProfileDoc?.uid || null;

    setIsSavingWelcomeQuestionnaire(true);
    try {
      let savedProfile: UserProfileData = {
        ...(verifiedProfileDoc || {}),
        ...payload,
      };
      if (uid) {
        savedProfile = await saveUserProfile(uid, payload);
      }
      if (enabledScheduleDays.length > 0) {
        const storageKey = authUser?.email || savedProfile.email || savedProfile.name || 'student';
        applyVoiceAvailabilityToLocalStorage(storageKey, {
          weeklyGoalHours: current.answers.studentWeeklyHours ?? undefined,
          replaceAllDays: true,
          days: enabledScheduleDays,
        });
        applyOnboardingPersonalizedCalendar({
          studentKey: storageKey,
          studentId: uid || savedProfile.studentId || storageKey,
          availabilityWindows: enabledScheduleDays,
          weeklyStudyGoalHours: current.answers.studentWeeklyHours,
          selectedLang: lang,
          isDemoMode: false,
        });
      }
      if (current.answers.referredByTeacher === true) {
        await saveOnboardingTeacherReferral({
          studentUid: uid,
          studentId: uid || savedProfile.studentId || 'student',
          studentFirstName: current.answers.firstName || savedProfile.name || payload.name || '',
          studentAge: current.answers.age,
          referredByTeacher: true,
          referringTeacherName: current.answers.referringTeacherName || '',
          lookupResult: {
            registered: Boolean(current.answers.referringTeacherRegistered),
            teacherId: current.answers.referringTeacherId,
            teacherName: current.answers.referringTeacherRegistered
              ? current.answers.referringTeacherName
              : null,
            source: current.answers.referringTeacherRegistered ? 'directory' : 'unregistered',
          },
          authorizationGranted: Boolean(current.answers.referralAuthorizationGranted),
          isDemoMode: false,
        });
      }
      setVerifiedProfileDoc(savedProfile);
      if (savedProfile.name) setUserName(savedProfile.name);
      if (typeof savedProfile.lastName === 'string') setUserLastName(savedProfile.lastName);
      if (typeof savedProfile.age === 'number') setUserAge(String(savedProfile.age));
      window.dispatchEvent(new Event('voyager_profile_updated'));

     const completedState: WelcomeQuestionnaireState = {
       ...current,
       active: false,
       step: 'completed',
       studentProvidedDraft: null,
       reviewRejected: false,
       savedAt: new Date().toISOString(),
     };
     setWelcomeQuestionnaire(completedState);
     syncQuestionnaireContextToSession(completedState, {
       verifiedDisplayName: savedProfile.name || undefined,
       userGoal: savedProfile.goal || undefined,
       userLevel: savedProfile.levelEstimate || undefined,
     });
     cueVoyagerForQuestionnaireStep(completedState, 'Aprobado');

     const completionMsg = buildQuestionnaireStepPrompt('completed', current.answers, lang);
     const targetTab = rightPanelTab === 'home' ? 'home' : 'chat';
     setChatMessages((prev) => [
       ...prev,
       {
         id: `welcome_q_done_${Date.now()}`,
         sender: 'voyager',
         text: completionMsg,
         timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
         timeMs: Date.now(),
         tab: targetTab,
       },
     ]);
   } finally {
     setIsSavingWelcomeQuestionnaire(false);
   }
 }, [
   authUser?.uid,
   cueVoyagerForQuestionnaireStep,
   isLoggedIn,
   isSavingWelcomeQuestionnaire,
   rightPanelTab,
   selectedLang,
   setChatMessages,
   syncQuestionnaireContextToSession,
   verifiedProfileDoc,
 ]);

 const handleStartOnboardingDemo = useCallback(() => {
   const inviteInfo = extractTeacherInviteFromLocation();
   const demoState = createDemoOnboardingState(inviteInfo);
   const lang: 'EN' | 'ES' = isLoggedIn ? selectedLang : 'ES';
   const targetTab = isLoggedIn ? 'chat' : 'home';

   // 1. Erase ALL previous live audio & Gemini session memory by tearing down any active WebSocket session
   voyagerVoice.silenceAll();
   stopPlayback();
   const wasConnected = isConnectedRef.current;
   if (wasConnected) {
     disconnect();
   }

   // 2. Reset local questionnaire & transcript state to a completely blank slate
   setActiveGuidedLesson(null);
   setCurrentBookmarkedChatId(null);
   setOnboardingStep(0);
   setIsLiveVoiceActive(false);
   setTempDemoProfile(null);
   setWelcomeQuestionnaire(demoState);
   if (isLoggedIn) {
     setChatMessages([]);
     setRightPanelTab('chat');
     setHasInteracted(true);
   } else {
     setChatMessages((prev) => prev.filter((m) => m.tab !== 'home'));
     setRightPanelTab('home');
   }

   const step1Prompt = buildQuestionnaireStepPrompt('name', demoState.answers, lang);
   const brandSpeechCue = `[MANDATORY SPEECH-ONLY DELIVERY — APPLY SILENTLY: Speak natural Spanish for "Yo soy", then make a clean phonological switch into pure General American English for the full brand name "USA Voyager" — the American English letters "U-S-A", followed by NASA's "Voyager" articulated cleanly in THREE distinct American English syllables (same 3-syllable rhythm as "passenger"): (1) stressed "VOY" starting with crisp English labiodental V as in "voice", (2) distinct short unstressed middle vowel "uh", (3) crisp English J as in "job" + natural American English R. Write strictly "USA Voyager" with zero phonetic notation.]`;
   const demoOpeningCue =
     lang === 'ES'
       ? `[PROFILE-CREATION-ONLY — DEMO DEL CUESTIONARIO DE BIENVENIDA EN CHARLA (VOZ DESACTIVADA EN EL PASO DE NOMBRE): Esta es una sesión completamente nueva sin memoria previa. ${brandSpeechCue} En este momento NO estás enseñando inglés ni ofreciendo lecciones, ejercicios ni temas externos; tu ÚNICA tarea es crear el perfil del usuario paso a paso con las preguntas del cuestionario. Di EXACTAMENTE y SOLO esta bienvenida oficial del Paso 1 palabra por palabra una sola vez (NUNCA reemplaces "tu pasaporte al inglés americano" por "tu tutor de inglés", NO agregues texto antes ni después): "${OFFICIAL_WELCOME_MESSAGE_ES}" NO repitas el saludo dos veces, NO agregues "¿Cómo te llamas?" al final, NO digas "¡Perfecto, anotado!" y NO pases a la edad hasta que el usuario escriba su nombre y apellido y toque Confirmar nombre.]`
       : `[PROFILE-CREATION-ONLY — WELCOME QUESTIONNAIRE DEMO IN CHARLA (VOICE DISABLED ON NAME STEP): This is a completely fresh session with zero prior memory. ${brandSpeechCue} Right now you are NOT teaching English or offering lessons, exercises, or unrelated topics; your ONLY job is to build the user's profile step by step through the questionnaire. Deliver Step 1 verbatim once: "${step1Prompt}". Do NOT repeat the greeting, do NOT append "What is your name?", do NOT say "Got it!", and do NOT move to Age until the user types both first and last name and taps Confirm name.]`;

   // 3. Spin up a brand-new Gemini Live session with zero memory of prior answers
   const launchFreshSession = () => {
     connect(demoOpeningCue, true, lang);
     setTimeout(() => {
       if (targetTab === 'home') {
         homeChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
       } else {
         chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
       }
     }, 80);
   };

   if (wasConnected) {
     setTimeout(launchFreshSession, 200);
   } else {
     launchFreshSession();
   }
 }, [connect, disconnect, isLoggedIn, selectedLang, setChatMessages, stopPlayback]);

 const handleExitOnboardingDemo = useCallback(() => {
   const closedState = createInitialQuestionnaireState(verifiedProfileDoc, false);
   setTempDemoProfile(null);
   setWelcomeQuestionnaire(closedState);
   voyagerVoice.silenceAll();
   stopPlayback();
   if (isConnectedRef.current) {
     disconnect();
   }
   if (!isLoggedIn) {
     setChatMessages((prev) => [
       ...prev.filter((m) => m.tab !== 'home'),
       {
         id: `home_welcome_guest_${Date.now()}`,
         sender: 'voyager',
         text: translations.ES.welcomeMsg,
         timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
         timeMs: Date.now(),
         tab: 'home',
       },
     ]);
   }
 }, [disconnect, isLoggedIn, setChatMessages, stopPlayback, verifiedProfileDoc]);

 const handleQuestionnaireRejectSaveAll = useCallback(() => {
   const updated = rejectQuestionnaireReview(welcomeQuestionnaireRef.current);
   setWelcomeQuestionnaire(updated);
   syncQuestionnaireContextToSession(updated);
 }, [syncQuestionnaireContextToSession]);

  const handleQuestionnaireEditStep = useCallback((step: WelcomeQuestionnaireStep) => {
    setWelcomeQuestionnaire((prev) => {
      const targetStep: WelcomeQuestionnaireStep =
        step === 'track' && shouldAutoAssignStudentForAge(prev.answers.age)
          ? 'student_school_level'
          : step;
      const nextAnswers = { ...prev.answers };
      if (targetStep === 'name') nextAnswers.nameConfirmedByTyping = false;
      if (targetStep === 'age') nextAnswers.ageApproved = false;
      const updated: WelcomeQuestionnaireState = {
        ...prev,
        step: targetStep,
        answers: nextAnswers,
        studentProvidedDraft: null,
        reviewRejected: false,
      };
      syncQuestionnaireContextToSession(updated);
      return updated;
    });
  }, [syncQuestionnaireContextToSession]);

  // Listen for student-provided onboarding answers captured via voice in CHARLA:
  // - Strict Personal Information Policy: ONLY accepts answers backed by a server-verified student utterance
  // - Never overwrites typed name
  // - For AGE & WEEKLY SCHEDULE: populates the existing input field exclusively with what the student stated
  //   and waits for explicit confirmation (via the existing Confirm button or voice "sí")
  // - For other steps (track, goals, interests, weekly time, English level): shows green checkmark briefly and advances cleanly
  useEffect(() => {
    const onStudentOnboardingAnswer = (e: Event) => {
      const detail = (e as CustomEvent<VoiceWelcomeQuestionnaireAnswerPayload>).detail;
      const current = welcomeQuestionnaireRef.current;
      if (!detail || !current.active) return;

      // Defense-in-depth: never populate any onboarding field without a verified student utterance
      if (!detail.studentVerifiedUtterance || !detail.studentVerifiedUtterance.trim()) {
        return;
      }

      const { nextState, shouldConfirmDraft, shouldFinalizeAll } =
        applyStudentOnboardingAnswerToState(current, detail);

      if (shouldFinalizeAll) {
        void handleQuestionnaireApproveAndSaveAll();
        return;
      }

      // Never allow voice tool to advance Step 1 (first + last name must be typed)
      if (current.step === 'name') {
        return;
      }

      const draft = nextState.studentProvidedDraft || current.studentProvidedDraft;
      // Age and Weekly Schedule MUST NEVER auto-commit on first voice mention:
      // - Age: populates the input field exclusively with what the student said, Voyager repeats it aloud, and waits for confirmation.
      // - Weekly Schedule: populates the schedule fields with what the student said + total weekly hours and waits for confirmation.
      const canAutoConfirm =
        Boolean(draft) &&
        (draft!.step === 'age' || draft!.step === 'student_schedule'
          ? shouldConfirmDraft
          : shouldConfirmDraft || detail.confirmDraft !== false);

      if (draft && canAutoConfirm) {
        if (voyagerSelectTimerRef.current) {
          clearTimeout(voyagerSelectTimerRef.current);
          voyagerSelectTimerRef.current = null;
        }
        setVoyagerSelectedIndicator(null);
        // Commit synchronously so UI step & progress fraction stay strictly synchronized with Voyager's voice
        if (draft.step === 'age' && typeof draft.value === 'number') {
          handleQuestionnaireConfirmAge(draft.value, true);
        } else if (draft.step === 'country_of_residence' && typeof draft.value === 'string') {
          handleQuestionnaireConfirmCountry(draft.value, true);
        } else if (draft.step === 'personal_interests' && Array.isArray(draft.value)) {
          handleQuestionnaireConfirmInterests(draft.value as string[], true);
        } else if (draft.step === 'student_weekly_time' && typeof draft.value === 'number') {
          handleQuestionnaireConfirmWeeklyTime(draft.value, true);
        } else if (draft.step === 'student_schedule' && Array.isArray(draft.value)) {
          handleQuestionnaireConfirmSchedule(draft.value as StudentScheduleWindow[], true);
        } else if (
          draft.step === 'teacher_referral' &&
          draft.value &&
          typeof draft.value === 'object' &&
          !Array.isArray(draft.value)
        ) {
          const refVal = draft.value as TeacherReferralAnswerValue;
          if (refVal.referredByTeacher && refVal.referringTeacherName) {
            void lookupRegisteredTeacher(refVal.referringTeacherName).then((match) => {
              const isMinor = isMinorAge(welcomeQuestionnaireRef.current.answers.age);
              handleQuestionnaireConfirmTeacherReferral(
                {
                  referredByTeacher: true,
                  referringTeacherName: match.teacherName || refVal.referringTeacherName,
                  referringTeacherId: match.teacherId,
                  referringTeacherRegistered: match.registered,
                  referralAuthorizationGranted:
                    !isMinor && match.registered && Boolean(refVal.referralAuthorizationGranted),
                },
                true
              );
            });
          } else {
            handleQuestionnaireConfirmTeacherReferral(refVal, true);
          }
        } else if (typeof draft.value === 'string') {
          handleQuestionnaireSelectOption(draft.step, draft.value, true);
        }
        return;
      }

      if (nextState !== current) {
        setWelcomeQuestionnaire(nextState);
        syncQuestionnaireContextToSession(nextState);
      }
    };

    window.addEventListener(VOYAGER_QUESTIONNAIRE_ANSWER_EVENT, onStudentOnboardingAnswer);
    return () =>
      window.removeEventListener(VOYAGER_QUESTIONNAIRE_ANSWER_EVENT, onStudentOnboardingAnswer);
  }, [
    handleQuestionnaireApproveAndSaveAll,
    handleQuestionnaireConfirmAge,
    handleQuestionnaireConfirmCountry,
    handleQuestionnaireConfirmInterests,
    handleQuestionnaireConfirmSchedule,
    handleQuestionnaireConfirmTeacherReferral,
    handleQuestionnaireConfirmWeeklyTime,
    handleQuestionnaireSelectOption,
    syncQuestionnaireContextToSession,
  ]);

 // Scroll smoothly inside CHARLA or Home Demo when Welcome Questionnaire step or student draft updates
 useEffect(() => {
   if ((rightPanelTab === 'chat' || rightPanelTab === 'home') && welcomeQuestionnaire.active) {
     setTimeout(() => {
       if (rightPanelTab === 'home') {
         homeChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
       } else {
         chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
       }
     }, 60);
   }
 }, [rightPanelTab, welcomeQuestionnaire.active, welcomeQuestionnaire.step, welcomeQuestionnaire.studentProvidedDraft]);

 // Allow voice transcripts asking explicitly for the onboarding questionnaire demo to launch it cleanly
 const lastVoiceDemoTriggerIdRef = useRef<string | null>(null);
 useEffect(() => {
   if (welcomeQuestionnaire.active) return;
   if (rightPanelTab !== 'home' && rightPanelTab !== 'chat') return;
   const lastMsg = chatMessages[chatMessages.length - 1];
   if (!lastMsg || lastMsg.sender !== 'user' || lastMsg.id === lastVoiceDemoTriggerIdRef.current) return;
   const normalized = (lastMsg.text || '')
     .toLowerCase()
     .normalize('NFD')
     .replace(/[\u0300-\u036f]/g, '');
   const asksForOnboardingDemo =
     /\bdemo\b.*\b(cuestionario|onboarding|preguntas|questions|questionnaire)\b/.test(normalized) ||
     /\b(cuestionario|onboarding|preguntas|questions|questionnaire)\b.*\bdemo\b/.test(normalized) ||
     /\b(probar|iniciar|empezar|start|try)\b.*\b(cuestionario|onboarding)\b/.test(normalized);
   if (asksForOnboardingDemo) {
     lastVoiceDemoTriggerIdRef.current = lastMsg.id;
     handleStartOnboardingDemo();
   }
 }, [chatMessages, handleStartOnboardingDemo, rightPanelTab, welcomeQuestionnaire.active]);

 // Route open-ended chat text directly into the active Welcome Questionnaire (in CHARLA or Home Demo)
 const tryHandleWelcomeQuestionnaireText = useCallback(
   (rawText: string): boolean => {
     if (rightPanelTab !== 'chat' && rightPanelTab !== 'home') return false;
     const trimmed = rawText.trim();
     if (!trimmed) return false;
     const current = welcomeQuestionnaireRef.current;

     if (!current.active) {
       const normalized = trimmed.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
       const asksForOnboardingDemo =
         /\bdemo\b.*\b(cuestionario|onboarding|preguntas|questions|questionnaire)\b/.test(normalized) ||
         /\b(cuestionario|onboarding|preguntas|questions|questionnaire)\b.*\bdemo\b/.test(normalized) ||
         /\b(probar|iniciar|empezar|start|try)\b.*\b(cuestionario|onboarding)\b/.test(normalized);
       if (asksForOnboardingDemo) {
         handleStartOnboardingDemo();
         return true;
       }
       return false;
     }

     if (current.step === 'name') {
       const parts = trimmed.split(/\s+/).filter(Boolean);
       const firstName = parts[0] || '';
       const lastName = parts.slice(1).join(' ');
       if (firstName && lastName) {
         handleQuestionnaireConfirmName(firstName, lastName);
         return true;
       }
       return false;
     }

     if (current.step === 'age') {
       const lower = trimmed.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
       if (
         current.studentProvidedDraft?.step === 'age' &&
         typeof current.studentProvidedDraft.value === 'number' &&
         /^(si|yes|correcto|exacto|asi es|afirmativo|ok|dale|claro|confirmar|aprobar)\b/.test(lower)
       ) {
         handleQuestionnaireConfirmAge(current.studentProvidedDraft.value);
         return true;
       }
       const parsedAge = parseAgeFromText(trimmed);
       if (parsedAge !== null) {
         handleQuestionnaireConfirmAge(parsedAge);
         return true;
       }
       return false;
     }

     if (current.step === 'personal_interests') {
       const splitRaw = trimmed
         .split(/[,;\n]+|\s+(?:y|and)\s+/i)
         .map((item) => item.trim())
         .filter(Boolean);
       const cleaned = sanitizePersonalInterests(splitRaw);
       if (cleaned.length > 0) {
         handleQuestionnaireConfirmInterests(cleaned);
         return true;
       }
       return false;
     }

     if (current.step === 'student_weekly_time') {
       const parsedHours = parseWeeklyHoursValue(trimmed);
       if (parsedHours !== null) {
         handleQuestionnaireConfirmWeeklyTime(parsedHours);
         return true;
       }
       return false;
     }

     if (current.step === 'student_schedule') {
       const lower = trimmed.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
       if (
         current.studentProvidedDraft?.step === 'student_schedule' &&
         Array.isArray(current.studentProvidedDraft.value) &&
         /^(si|yes|correcto|exacto|asi es|afirmativo|ok|dale|claro|confirmar|aprobar|guardar|perfecto)\b/.test(lower)
       ) {
         handleQuestionnaireConfirmSchedule(current.studentProvidedDraft.value as StudentScheduleWindow[]);
         return true;
       }
       return false;
     }

     if (current.step === 'country_of_residence') {
       const matchedCountry = matchCountryOfResidenceFromText(trimmed);
       if (matchedCountry) {
         handleQuestionnaireConfirmCountry(matchedCountry);
         return true;
       }
       return false;
     }

     if (current.step === 'teacher_referral') {
       const lower = trimmed.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
       if (/^(no|ninguno|nadie|nope|nah)\b/.test(lower)) {
         handleQuestionnaireConfirmTeacherReferral({
           referredByTeacher: false,
           referringTeacherName: '',
           referringTeacherId: null,
           referringTeacherRegistered: false,
           referralAuthorizationGranted: false,
         });
         return true;
       }
       if (trimmed.length >= 2 && !/^(si|yes)$/.test(lower)) {
         void lookupRegisteredTeacher(trimmed).then((match) => {
           handleQuestionnaireConfirmTeacherReferral({
             referredByTeacher: true,
             referringTeacherName: match.teacherName || trimmed,
             referringTeacherId: match.teacherId,
             referringTeacherRegistered: match.registered,
             referralAuthorizationGranted: false,
           });
         });
         return true;
       }
       return false;
     }

     if (current.step === 'review_approval') {
       const lower = trimmed.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
       if (/^(si|yes|aprobar|approve|guardar|save|confirmar|confirm|ok|listo|dale|perfecto)\b/.test(lower)) {
         addUserMessage(trimmed);
         void handleQuestionnaireApproveAndSaveAll();
         return true;
       }
       if (/^(no|rechazar|reject|cancelar|cancel|todavia no|espera)\b/.test(lower)) {
         addUserMessage(trimmed);
         handleQuestionnaireRejectSaveAll();
         return true;
       }
       return false;
     }

     const matched = matchOptionFromText(current.step, trimmed, current.answers.age);
     if (matched) {
       handleQuestionnaireSelectOption(current.step, matched.id);
       return true;
     }

     return false;
   },
   [
     addUserMessage,
     handleQuestionnaireApproveAndSaveAll,
     handleQuestionnaireConfirmAge,
     handleQuestionnaireConfirmCountry,
     handleQuestionnaireConfirmInterests,
     handleQuestionnaireConfirmName,
     handleQuestionnaireConfirmSchedule,
     handleQuestionnaireConfirmTeacherReferral,
     handleQuestionnaireConfirmWeeklyTime,
     handleQuestionnaireRejectSaveAll,
     handleQuestionnaireSelectOption,
     handleStartOnboardingDemo,
     rightPanelTab,
   ]
 );

 const getOnboardingStepTitle = (step: number, lang: 'EN' | 'ES') => {
 switch (step) {
 case 1:
 return lang === 'EN' ? 'What do you do?' : '¿A qué te dedicas?';
 case 11:
 return lang === 'EN' ? 'What is your professional goal?' : '¿Cuál es tu meta profesional?';
 case 112:
 return lang === 'EN' ? 'What is your area of interest?' : '¿Cuál es tu área de interés?';
 case 12:
 return lang === 'EN' ? 'What is your school level?' : '¿Cuál es tu nivel escolar?';
 case 122:
 return lang === 'EN' ? 'Why do you want to study English?' : '¿Por qué quieres estudiar inglés?';
 case 13:
 return lang === 'EN' ? 'Reason you want to learn?' : '¿Razón por la que quieres aprender?';
 case 14:
 return lang === 'EN' ? 'What type of organization do you belong to?' : '¿A qué tipo de organización perteneces?';
 case 142:
 return lang === 'EN' ? 'How and where do you teach your classes?' : '¿Cómo y de dónde das tus clases?';
 case 2:
 return lang === 'EN' ? 'What is your estimated English level?' : '¿Cuál es tu nivel estimado de inglés?';
 case 4:
 return lang === 'EN' ? 'Sign In' : 'Iniciar Sesión';
 case 3:
 return lang === 'EN' ? 'Select your starting conversation mode:' : 'Selecciona tu modo de conversación para iniciar:';
 default:
 return '';
 }
 };

 useEffect(() => {
 if (onboardingStep > 1 && onboardingStep !== lastSpokenStepRef.current) {
 const title = getOnboardingStepTitle(onboardingStep, selectedLang);
 if (title && isConnected) {
 const onboardingStepPrompt = `[INSTRUCCIÓN DE SISTEMA MANDATORIA: Estás guiando al usuario en el cuestionario de perfil. Habla en tu voz natural de Voyager y lee en voz alta la siguiente pregunta en español: "${title}". Luego escucha la respuesta hablada del usuario para ayudarlo.]`;
 sendText(onboardingStepPrompt);
 lastSpokenStepRef.current = onboardingStep;
 }
 }
 }, [onboardingStep, isConnected, selectedLang]);

 // Connect Flow Execution
 const executeConnectFlow = () => {
   setIsFadingMascot(true);
   setTimeout(() => {
     setHasClickedConnect(true);
     const userAccount = localStorage.getItem('voyager_user_account');
     let completed = false;
     if (userAccount) {
       try {
         const parsed = JSON.parse(userAccount);
         if (parsed.onboardingCompleted || parsed.email || parsed.uid || (parsed.name && !['Estudiante', 'Learner', 'Guest', 'Invitado'].includes(parsed.name))) {
           completed = true;
         }
       } catch (e) {}
     }
     // Always keep legacy separate-page wizard disabled (onboarding is now integrated in the chat flow)
     setOnboardingStep(0);
     setRightPanelTab('home');
     setChosenStartMode(null);
     setExplanationCountdown(null);
     setIsFadingMascot(false);
     const isGuestConnect = !(authUser || auth.currentUser || completed || isLoggedIn);
     if (isGuestConnect) {
       const activeDemo = welcomeQuestionnaireRef.current.active
         ? welcomeQuestionnaireRef.current
         : createDemoOnboardingState();
       if (!welcomeQuestionnaireRef.current.active) {
         setWelcomeQuestionnaire(activeDemo);
       }
       const stepPrompt = buildQuestionnaireStepPrompt(activeDemo.step, activeDemo.answers, 'ES');
       const brandSpeechCue = `[MANDATORY SPEECH-ONLY DELIVERY — APPLY SILENTLY: Speak natural Spanish for "Yo soy", then make a clean phonological switch into pure General American English for the full brand name "USA Voyager" — the American English letters "U-S-A", followed by NASA's "Voyager" articulated cleanly in THREE distinct American English syllables (same 3-syllable rhythm as "passenger"): (1) stressed "VOY" starting with crisp English labiodental V as in "voice", (2) distinct short unstressed middle vowel "uh", (3) crisp English J as in "job" + natural American English R. Write strictly "USA Voyager" with zero phonetic notation.]`;
       const cleanCue = activeDemo.step === 'name'
         ? `[PROFILE-CREATION-ONLY — DEMO DEL CUESTIONARIO DE BIENVENIDA EN CHARLA (VOZ DESACTIVADA EN EL PASO DE NOMBRE): Habla en español natural y cercano con tu voz de USA Voyager. ${brandSpeechCue} NO inventes nombres, NO enseñes inglés todavía y NO pidas hacer clic en Google por ahora; estamos practicando el onboarding de un nuevo cliente. Di EXACTAMENTE y SOLO esta bienvenida oficial palabra por palabra una sola vez (NUNCA reemplaces "tu pasaporte al inglés americano" por "tu tutor de inglés", NO agregues texto antes ni después): "${OFFICIAL_WELCOME_MESSAGE_ES}" NO repitas el saludo dos veces, NO agregues "¿Cómo te llamas?" al final, NO digas "¡Perfecto, anotado!" y NO pases a la edad todavía.]`
         : `[PROFILE-CREATION-ONLY — DEMO DEL CUESTIONARIO DE BIENVENIDA EN CHARLA: Habla en español natural y cercano con tu voz de USA Voyager. ${brandSpeechCue} Pregunta únicamente el paso actual: "${stepPrompt}".]`;
       connect(cleanCue, true, 'ES')?.catch(() => {});
     } else {
       connect(undefined, true)?.catch(() => {
         speakText(translations[selectedLang].welcomeMsg);
       });
       setTimeout(() => {
         if (!isConnected) {
           speakText(translations[selectedLang].welcomeMsg);
         }
       }, 1500);
     }
     resetReminderTimer();
   }, 400);
 };

 // Connect Click handler
 const handleConnectClick = () => {
   executeConnectFlow();
 };

 // Sound Wave & Eagle click handler: Toggle pause and play on click
 const handleSoundWaveClick = () => {
   if (!isConnected) {
     voyagerVoice.silenceAll();
     stopPlayback();
     handleConnectClick();
     return;
   }
   if (isPausedRef.current) {
     isPausedRef.current = false;
     resume();
   } else {
     isPausedRef.current = true;
     voyagerVoice.silenceAll();
     stopPlayback();
     pause();
   }
 };

 // Mode click handler (onboarding preview only; live session mode updates flow through useConversationEngine)
 const handleModeSelection = (modeId: ConversationMode) => {
 setChosenStartMode(modeId);
 resetReminderTimer();

 if (onboardingStep <= 0) return;

 let explanation = '';
 if (selectedLang === 'EN') {
 switch (modeId) {
 case 'ADAPTIVE':
 explanation = "In Adaptive mode, I automatically balance American English and helpful Spanish support to match your level.";
 break;
 case 'SPANISH':
 explanation = "In Spanish mode, we will chat mostly in Spanish to answer your questions and explain idioms.";
 break;
 case 'BILINGUAL':
 explanation = "In Bilingual mode, we will blend American English practice with clear Spanish explanations.";
 break;
 case 'AMERICAN_ENGLISH':
 explanation = "In English mode, we will converse and practice strictly and only in American English.";
 break;
 case 'LIVE_TRANSLATOR':
 explanation = "In Translator mode, I will instantly translate whatever you say between English and Spanish.";
 break;
 }
 } else {
 switch (modeId) {
 case 'ADAPTIVE':
 explanation = "En el modo adaptivo, equilibro automáticamente inglés americano y apoyo en español según tu nivel.";
 break;
 case 'SPANISH':
 explanation = "En el modo español, conversaremos principalmente en español para responder tus preguntas y explicarte modismos.";
 break;
 case 'BILINGUAL':
 explanation = "En el modo bilingüe, combinaremos práctica de inglés americano con explicaciones claras en español.";
 break;
 case 'AMERICAN_ENGLISH':
 explanation = "En el modo de inglés, conversaremos y practicaremos de forma estricta y únicamente en inglés americano.";
 break;
 case 'LIVE_TRANSLATOR':
 explanation = "En el modo traductor, traduciré de forma instantánea todo lo que digas entre inglés y español.";
 break;
 }
 }

 if (explanation && isConnected) {
 sendText(`[SYSTEM INSTRUCTION: Please speak aloud the following text in your natural voice. Do not write any scores, tags, or explanations, just say this phrase clearly: "${explanation}"]`);
 }
 };

  // Helper to apply mode to Hook state
  const applyChosenMode = (mode: ConversationMode) => {
    switchMode(mode, selectedLang);
    setChosenStartMode(mode);
  };

  const handleCompleteOnboarding = async () => {
    const saved = localStorage.getItem('voyager_user_account');
    const getGoalText = () => {
      if (selectedGoal === 'PROFESSIONAL') {
        const interestText = selectedProfInterest ? ` (${selectedProfInterest})` : '';
        if (selectedProfSubGoal === 'CONSEGUIR_EMPLEO') return `Professional: Conseguir Empleo${interestText}`;
        if (selectedProfSubGoal === 'COMUNICARME_TRABAJO') return `Professional: Mejorar Comunicación${interestText}`;
        return `Professional: Mejorar Salario${interestText}`;
      }
      if (selectedGoal === 'ESTUDIO') {
        const schoolText = selectedSchoolLevel ? ` (${selectedSchoolLevel})` : '';
        if (selectedAcademicGoal === 'PASS_EXAM') return `Academic: Pasar un Examen${schoolText}`;
        if (selectedAcademicGoal === 'ACADEMIC_SUCCESS') return `Academic: Mejores calificaciones${schoolText}`;
        if (selectedAcademicGoal === 'STUDY_ABROAD') return `Academic: Estudiar en el Extranjero${schoolText}`;
        if (selectedAcademicGoal === 'IMPROVE_CONVERSATION') return `Academic: Mejorar Conversación${schoolText}`;
        if (selectedAcademicGoal === 'GENERAL_KNOWLEDGE') return `Academic: Cultura General${schoolText}`;
        return `Academic: Cultura General${schoolText}`;
      }
      if (selectedGoal === 'VIAJANTE') {
        if (selectedViajanteSubGoal === 'EXPLORAR') return 'Travel: Explorar';
        if (selectedViajanteSubGoal === 'AMISTAD') return 'Travel: Amistad';
        return 'Travel: Cultura';
      }
      if (selectedGoal === 'DOCENTES') {
        const goalText = selectedDocenteGoal ? ` (${selectedDocenteGoal})` : '';
        if (selectedDocenteProfile === 'PROFESOR_INGLES') return `Teachers: Profesor de Inglés${goalText}`;
        if (selectedDocenteProfile === 'TUTOR_PRIVADO') return `Teachers: Tutor Privado${goalText}`;
        if (selectedDocenteProfile === 'ACADEMIA') return `Teachers: Academia de Idiomas${goalText}`;
        if (selectedDocenteProfile === 'PROFESOR_UNIVERSITARIO') return `Teachers: Profesor Universitario${goalText}`;
        if (selectedDocenteProfile === 'INSTRUCTOR_CORPORATIVO') return `Teachers: Instructor Corporativo${goalText}`;
        if (selectedDocenteProfile === 'ORGANIZACION') return `Teachers: Organización Educativa${goalText}`;
        if (selectedDocenteProfile === 'CREADOR_CONTENIDO') return `Teachers: Creador de Contenido${goalText}`;
        return `Docente${goalText}`;
      }
      return 'Travel & Daily Conversation';
    };

    const mapLevelEstimate = (lvl: typeof selectedLevel) => {
      if (lvl === 'BEGINNER') return 'Beginner';
      if (lvl === 'INTERMEDIATE') return 'Intermediate';
      if (lvl === 'ADVANCED') return 'Advanced';
      if (lvl === 'NOT_SURE') return 'Not Sure';
      return 'Intermediate';
    };

    const getCategoryText = () => {
      if (selectedGoal === 'PROFESSIONAL') return selectedLang === 'EN' ? 'Professional' : 'Profesional';
      if (selectedGoal === 'ESTUDIO') return selectedLang === 'EN' ? 'Student' : 'Estudiante';
      if (selectedGoal === 'VIAJANTE') return selectedLang === 'EN' ? 'Traveler' : 'Viajante';
      if (selectedGoal === 'DOCENTES') return selectedLang === 'EN' ? 'Teacher' : 'Docente';
      return selectedLang === 'EN' ? 'Student' : 'Estudiante';
    };

    const firstN = userName.trim();
    const lastN = userLastName.trim();
    const computedName = firstN
      ? (lastN ? `${firstN} ${lastN}` : firstN)
      : (selectedLang === 'EN' ? 'Learner' : 'Estudiante');

    const goalText = getGoalText();
    const levelText = mapLevelEstimate(selectedLevel);

    let u: any = {
      name: computedName,
      firstName: firstN || undefined,
      lastName: lastN || undefined,
      email: userEmail.trim() || 'learner@usavoyager.com',
      password: userPassword.trim() || undefined,
      age: userAge.trim() ? parseInt(userAge.trim()) : 63,
      country: userCountry.trim() || 'Guatemala',
      category: getCategoryText(),
      provider: 'Guest' as const,
      goal: goalText,
      levelEstimate: levelText,
      completedDays: [1],
      plan: 'PRO' as const,
      onboardingCompleted: true,
      onboardingResponses: {
        selectedGoal,
        selectedLevel,
        selectedProfSubGoal,
        selectedProfInterest,
        selectedSchoolLevel,
        selectedAcademicGoal,
        selectedViajanteSubGoal,
        selectedDocenteProfile,
        selectedDocenteGoal,
        completedAt: new Date().toISOString()
      }
    };

    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        u = {
          ...parsed,
          ...u,
          name: computedName !== (selectedLang === 'EN' ? 'Learner' : 'Estudiante') ? computedName : (parsed.name || computedName)
        };
      } catch (e) {}
    }

    // 1. Save onboarding data to Firestore users/{uid} & localStorage
    await saveOnboardingToFirestore(u);

    // 2. Feed ConversationMemory domain model & sync to Firestore
    conversationMemory.addGoal(goalText);
    if (selectedProfInterest) conversationMemory.addInterest(selectedProfInterest);
    conversationMemory.updatePersonalContext({
      userName: u.name,
      age: u.age,
      generalNotes: `Goal: ${goalText} | Level: ${levelText} | Country: ${u.country}`
    });

    // 3. Feed LearningProfile domain model & sync to Firestore
    const initialScores = selectedLevel === 'BEGINNER'
      ? { grammar: 40, pronunciation: 40, confidence: 45, naturalness: 40 }
      : selectedLevel === 'ADVANCED'
      ? { grammar: 85, pronunciation: 85, confidence: 85, naturalness: 85 }
      : { grammar: 65, pronunciation: 65, confidence: 65, naturalness: 65 };

    learningProfile.updateScores(
      initialScores.grammar,
      initialScores.pronunciation,
      initialScores.confidence,
      initialScores.naturalness
    );

    // 4. Notify all UI frameworks & tabs
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('voyager_profile_updated'));
    }

    handleContinuaClick();
  };

 // Continua Click handler
 const handleContinuaClick = () => {
 const modeToUse = chosenStartMode || 'ADAPTIVE';
 window.speechSynthesis.cancel();
 setRightPanelTab('roadmap');
 setHasInteracted(true);
 applyChosenMode(modeToUse);
 setExplanationCountdown(null);
 setChatMessages([]); // Clear system option explanations from chat history
 resume();

 const saved = localStorage.getItem('voyager_user_account');
 let userGoal = undefined;
 let userLevel = undefined;
 let userRole = undefined;
 let usState = undefined;
 if (saved) {
 try {
 const parsed = JSON.parse(saved);
 userGoal = parsed.goal;
 userLevel = parsed.levelEstimate;
 userRole = parsed.role;
 usState = parsed.usState || parsed.state;
 } catch (e) {}
 }

 const greetingPrompt = ConversationModePolicy.getSystemInstructionsForMode(modeToUse, {
 selectedLang,
 userName: verifiedIdentity.fullName || undefined,
 userAge,
 userCountry,
 usState,
 userGoal,
 userLevel,
 activeTab: 'roadmap',
 userRole
 });
 const onboardingWelcomePrompt = `[SYSTEM INSTRUCTION: Crucial Onboarding First Greeting. Speak aloud and write in the chat a warm welcome message in Spanish:
1. Greet the student in grammatically correct SINGULAR Spanish using ONLY their verified name if present ("¡Bienvenido, [Nombre]!" / "¡Bienvenida, [Nombre]!") or a friendly neutral greeting ("¡Hola! Te doy la bienvenida a Voyager.") if no verified name is present. NEVER invent or substitute a name, and NEVER use plural "¡Bienvenidos!" when addressing a single person.
2. ALWAYS pronounce the name "Voyager" in natural American English ("VOY-uh-jer"), NEVER with Spanish phonetics.
3. Remind them that you have placed them in Spanish mode ("Modo Español").
4. Explain that you did this so you can explain to them clearly how the app works.
5. Keep the greeting in Spanish (while always pronouncing the brand name "Voyager" in English).
This message is very important to set up the user for their journey. Do not use English yet.]
${greetingPrompt}`;
 
 if (isConnected) {
 sendText(onboardingWelcomePrompt);
 } else {
 connect(onboardingWelcomePrompt, true);
 }
 };

 // Start Conversation trigger
 const handleStartConversation = () => {
 const modeToUse = chosenStartMode || 'ADAPTIVE';
 setExplanationCountdown(null);
 setHasInteracted(true);
 window.speechSynthesis.cancel();
 setChatMessages([]); // Clear system option explanations from chat history
 resume();

 const scoped = authUser?.uid ? getLocalProfileCache(authUser.uid) : null;
 const userGoal = scoped?.goal;
 const userLevel = scoped?.levelEstimate;
 const userRole = scoped?.role;
 const usState = scoped?.usState || scoped?.state;

 const greetingPrompt = ConversationModePolicy.getSystemInstructionsForMode(modeToUse, {
 selectedLang,
 userName: verifiedIdentity.fullName || undefined,
 userAge,
 userCountry,
 usState,
 userGoal,
 userLevel,
 activeTab: rightPanelTab,
 userRole
 });
 const onboardingWelcomePrompt = `[SYSTEM INSTRUCTION: Crucial Onboarding First Greeting. Speak aloud and write in the chat a warm welcome message in Spanish:
1. Greet the student in grammatically correct SINGULAR Spanish using ONLY their verified name if present ("¡Bienvenido, [Nombre]!" / "¡Bienvenida, [Nombre]!") or a friendly neutral greeting ("¡Hola! Te doy la bienvenida a Voyager.") if no verified name is present. NEVER invent or substitute a name, and NEVER use plural "¡Bienvenidos!" when addressing a single person.
2. ALWAYS pronounce the name "Voyager" in natural American English ("VOY-uh-jer"), NEVER with Spanish phonetics.
3. Remind them that you have placed them in Spanish mode ("Modo Español").
4. Explain that you did this so you can explain to them clearly how the app works.
5. Keep the greeting in Spanish (while always pronouncing the brand name "Voyager" in English).
This message is very important to set up the user for their journey. Do not use English yet.]
${greetingPrompt}`;
 
 if (isConnected) {
 applyChosenMode(modeToUse);
 sendText(onboardingWelcomePrompt);
 } else {
 connect(onboardingWelcomePrompt, true);
 }
 };

 // Countdown timer effect
 useEffect(() => {
 if (explanationCountdown === null) return;
 if (explanationCountdown <= 0) {
 handleStartConversation();
 return;
 }
 const timer = setTimeout(() => {
 setExplanationCountdown(prev => (prev !== null ? prev - 1 : null));
 }, 1000);
 return () => clearTimeout(timer);
  }, [explanationCountdown]);

  // Disconnect handler
  const handleDisconnectClick = () => {
    flushSessionStateToFirestore();
    disconnect();
    window.speechSynthesis.cancel();
    setHasClickedConnect(false);
    setHasInteracted(false);
    setChosenStartMode(null);
    setRightPanelTab('home');
    setExplanationCountdown(null);
    setShowReviewScreen(false);
  };

  // End Session handler
  const handleEndSessionClick = () => {
    flushSessionStateToFirestore();
    disconnect();
    window.speechSynthesis.cancel();
    setHasClickedConnect(false);
    setHasInteracted(false);
    setChosenStartMode(null);
    setRightPanelTab('home');
    setExplanationCountdown(null);
    setShowReviewScreen(false);
  };

 const handleRedoOnboarding = () => {
   setSelectedGoal(null);
   setSelectedLevel(null);
   setSelectedProfSubGoal(null);
   setSelectedProfInterest(null);
   setSelectedSchoolLevel(null);
   setSelectedAcademicGoal(null);
   setSelectedViajanteSubGoal(null);
   setSelectedDocenteProfile(null);
   setSelectedDocenteGoal(null);
   setOnboardingStep(0);
   setChosenStartMode(null);
   setExplanationCountdown(null);
   setShowReviewScreen(false);
   handleStartOnboardingDemo();
 };

  const handlePlayButtonClick = () => {
    setHasClickedConnect(true);
    setHasInteracted(true);
    const isWsReady = isConnected && wsRef.current && wsRef.current.readyState === WebSocket.OPEN;
    
    if (!isWsReady) {
      if (isPaused) {
        resume();
      }
      handleStartConversation();
    } else if (isPaused) {
      resume();
      if (rightPanelTab === 'home') {
        setRightPanelTab("chat");
      }
    } else {
      if (rightPanelTab === 'home') {
        setRightPanelTab("chat");
      }
    }
  };

  const handlePauseButtonClick = () => {
    pause();
  };
  const sendMessageWithDictationCheck = (msgText: string, customPrompt?: string) => {
   const trimmed = msgText.trim();
   if (!trimmed) return;
   setIsDictationActive(false);
   setInputText('');
   setFullScreenInput('');
   setHasInteracted(true);

   if (isInactivityPaused) {
     handleResumeFromInactivity();
   }
   if (typeof recordGenuineActivity === 'function') {
     recordGenuineActivity();
   }
   if (typeof resumeTimer === 'function') {
     resumeTimer();
   }

   addUserMessage(trimmed);

   if (wasPausedForDictationRef.current || isPaused) {
     resume();
     wasPausedForDictationRef.current = false;
   }

   const promptToSend = customPrompt || trimmed;
   const isSocketOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN;

   if (isConnected && isSocketOpen) {
     const sent = sendText(promptToSend);
     if (!sent) {
       connect(promptToSend, false);
     }
   } else {
     connect(promptToSend, false);
   }
 };

 // Text message send
 const handleSendMessage = (e: React.FormEvent) => {
   e.preventDefault();
   if (!inputText.trim()) return;
   sendMessageWithDictationCheck(inputText);
 };

 // Suggestion pill click
 const handleSuggestionClick = (text: string) => {
   sendMessageWithDictationCheck(text);
 };

 // Lead submit
 const handleInlineLeadSubmit = async () => {
 setIsSubmittingInlineLead(true);
 setInlineLeadError(null);
 try {
 await new Promise(resolve => setTimeout(resolve, 1000));
 setInlineLeadSuccess(true);
 } catch (err: any) {
 setInlineLeadError(err.message || "Error saving practice log.");
 } finally {
 setIsSubmittingInlineLead(false);
 }
 };

 // Connect to Gemini proxy
 const connectToGemini = (prompt?: string, isVoice: boolean = false) => {
 connect(prompt, isVoice);
 };

 // Days in month helper for calendar
 const getDaysInMonth = (date: Date) => {
 const year = date.getFullYear();
 const month = date.getMonth();
 const firstDay = new Date(year, month, 1).getDay();
 const daysInMonth = new Date(year, month + 1, 0).getDate();
 const adjustedFirstDay = firstDay === 0 ? 6 : firstDay - 1;
 
 const days: (number | null)[] = [];
 for (let i = 0; i < adjustedFirstDay; i++) {
 days.push(null);
 }
 for (let i = 1; i <= daysInMonth; i++) {
 days.push(i);
 }
 return days;
 };

 const isViajante = selectedGoal === 'VIAJANTE';
 const totalOnboardingSteps = isViajante ? 3 : 4;

 let currentStepIdx = 1;
 if (onboardingStep === 1) {
 currentStepIdx = 1;
 } else if (onboardingStep === 11 || onboardingStep === 12 || onboardingStep === 13 || onboardingStep === 14) {
 currentStepIdx = 2;
 } else if (onboardingStep === 112 || onboardingStep === 122 || onboardingStep === 142) {
 currentStepIdx = 3;
 } else if (onboardingStep === 2) {
 currentStepIdx = isViajante ? 3 : 4;
 }

 const stepsLeft = totalOnboardingSteps - currentStepIdx;

 const handleOnboardingBack = () => {
 if (onboardingStep === 1) {
 setHasClickedConnect(false);
 setOnboardingStep(0);
 } else if (onboardingStep === 11 || onboardingStep === 13 || onboardingStep === 14) {
 setOnboardingStep(1);
 } else if (onboardingStep === 12) {
 setOnboardingStep(1);
 } else if (onboardingStep === 112) {
 setOnboardingStep(11);
 } else if (onboardingStep === 122) {
 setOnboardingStep(12);
 } else if (onboardingStep === 142) {
 setOnboardingStep(14);
 } else if (onboardingStep === 2) {
 if (selectedGoal === 'PROFESSIONAL') {
 setOnboardingStep(112);
 } else if (selectedGoal === 'ESTUDIO') {
 setOnboardingStep(122);
 } else if (selectedGoal === 'VIAJANTE') {
 setOnboardingStep(13);
 } else if (selectedGoal === 'DOCENTES') {
 setOnboardingStep(142);
 }
 }
 };

 const handleOnboardingNext = () => {
 if (onboardingStep === 1) {
 if (!selectedGoal) return;
 if (selectedGoal === 'PROFESSIONAL') {
 setOnboardingStep(11);
 } else if (selectedGoal === 'VIAJANTE') {
 setOnboardingStep(13);
 } else if (selectedGoal === 'ESTUDIO') {
 setOnboardingStep(12);
 } else if (selectedGoal === 'DOCENTES') {
 setOnboardingStep(14);
 }
 } else if (onboardingStep === 12) {
 if (!selectedSchoolLevel) return;
 setOnboardingStep(122);
 } else if (onboardingStep === 11) {
 if (!selectedProfSubGoal) return;
 setOnboardingStep(112);
 } else if (onboardingStep === 14) {
 if (!selectedDocenteProfile) return;
 setOnboardingStep(142);
 } else if (onboardingStep === 112 || onboardingStep === 122 || onboardingStep === 13 || onboardingStep === 142) {
 if (onboardingStep === 112 && !selectedProfInterest) return;
 if (onboardingStep === 122 && !selectedAcademicGoal) return;
 if (onboardingStep === 13 && !selectedViajanteSubGoal) return;
 if (onboardingStep === 142 && !selectedDocenteGoal) return;
 setOnboardingStep(2);
 } else if (onboardingStep === 2) {
 if (!selectedLevel) return;
 handleCompleteOnboarding();
 }
 };

 const handleJumpToStep = (stepNum: number) => {
 if (stepNum === 1) {
 setOnboardingStep(1);
 return;
 }
 if (!selectedGoal) return;
 
 if (isViajante) {
 // 3-step flow: 1 (Goal), 2 (Subgoal - 13), 3 (Level - 2)
 if (stepNum === 2) {
 setOnboardingStep(13);
 } else if (stepNum === 3) {
 if (!selectedViajanteSubGoal) return;
 setOnboardingStep(2);
 }
 } else {
 // 5-step flow: Professional & Estudio & Docentes
 if (stepNum === 2) {
 if (selectedGoal === 'PROFESSIONAL') setOnboardingStep(11);
 else if (selectedGoal === 'ESTUDIO') setOnboardingStep(12);
 else if (selectedGoal === 'DOCENTES') setOnboardingStep(14);
 } else if (stepNum === 3) {
 if (selectedGoal === 'PROFESSIONAL') {
 if (!selectedProfSubGoal) return;
 setOnboardingStep(112);
 } else if (selectedGoal === 'ESTUDIO') {
 if (!selectedSchoolLevel) return;
 setOnboardingStep(122);
 } else if (selectedGoal === 'DOCENTES') {
 if (!selectedDocenteProfile) return;
 setOnboardingStep(142);
 }
 } else if (stepNum === 4) {
 if (selectedGoal === 'PROFESSIONAL') {
 if (!selectedProfSubGoal || !selectedProfInterest) return;
 } else if (selectedGoal === 'ESTUDIO') {
 if (!selectedSchoolLevel || !selectedAcademicGoal) return;
 } else if (selectedGoal === 'DOCENTES') {
 if (!selectedDocenteProfile || !selectedDocenteGoal) return;
 }
 setOnboardingStep(2);
 }
 }
 };

 const isFinalStep = onboardingStep === 2;
 const nextTitle = isFinalStep 
 ? (selectedLang === 'EN' ? 'Connect' : 'Conecta') 
 : (selectedLang === 'EN' ? 'Next' : 'Siguiente');
 const nextBtnClasses = isFinalStep
 ? "w-9 h-9 rounded-full border-[1.5pt] border-red-600 text-red-600 hover:bg-red-600 hover:text-white flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-95 bg-transparent"
 : "w-9 h-9 rounded-full border-[1.5pt] border-black/40 text-black/40 hover:bg-red-600 hover:text-white hover:border-red-600 flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-95 bg-transparent";

  const handleToggleMyLessonsOverlay = useCallback(() => {
    setIsConversationalMenuOpen((prev) => {
      const next = !prev;
      if (next) {
        stopPlayback();
        voyagerVoice.silenceAll();
        if (isConnected && !isPaused) {
          pause();
        }
      }
      return next;
    });
  }, [stopPlayback, isConnected, isPaused, pause]);

  const renderConversationalMenuContent = (isFullScreenMode = false) => {
    type MenuLessonOrigin = 'teacher' | 'voyager' | 'student';
    interface MenuLessonEntry {
      id: string;
      lessonId: string;
      origin: MenuLessonOrigin;
      title: string;
      category: string;
      level: string;
      estimatedMinutes: number;
      objective: string;
      instructions: string;
      progressPercentage: number;
      isCompleted: boolean;
      teacherName?: string;
      rawAssignment?: UnifiedAssignment;
      rawLesson?: any;
    }

    const masterCatalog = getMasterLessons(selectedLang as any);
    const seenLessonKeys = new Set<string>();
    const allMenuLessons: MenuLessonEntry[] = [];

    // 1. Unified lessons assigned by Teacher (Profe), Voyager, or created by Student
    myLessonsMenuAssignments.forEach((assign) => {
      const origin: MenuLessonOrigin =
        assign.origin === 'voyager'
          ? 'voyager'
          : assign.origin === 'student'
            ? 'student'
            : 'teacher';
      const isCompleted =
        assign.status === 'COMPLETED' ||
        assign.status === 'GRADED' ||
        (typeof assign.progressPercentage === 'number' && assign.progressPercentage >= 100);
      const progressPercentage = isCompleted
        ? 100
        : assign.status === 'IN_PROGRESS'
          ? (assign.progressPercentage || 35)
          : (assign.progressPercentage || 0);
      const key = assign.lessonId || assign.id;
      seenLessonKeys.add(assign.id);
      if (assign.lessonId) seenLessonKeys.add(assign.lessonId);
      allMenuLessons.push({
        id: assign.id,
        lessonId: key,
        origin,
        title: assign.title,
        category: assign.category || 'General',
        level: assign.level || 'B1',
        estimatedMinutes: assign.estimatedMinutes || 15,
        objective: assign.objective || assign.instructions || '',
        instructions: assign.instructions || assign.objective || '',
        progressPercentage,
        isCompleted,
        teacherName: assign.teacherName,
        rawAssignment: assign,
      });
    });

    // 2. Selective lessons started or saved by the student on their own (not already in assignments)
    myLessonsMenuActiveSaved.forEach((saved: any) => {
      const lessonId = saved?.lessonId || saved?.id;
      if (!lessonId || seenLessonKeys.has(lessonId) || seenLessonKeys.has(saved?.id)) return;
      seenLessonKeys.add(lessonId);
      const masterMatch = masterCatalog.find((l) => l.id === lessonId);
      const isCompleted =
        saved.status === 'completed' ||
        (typeof saved.progressPercentage === 'number' && saved.progressPercentage >= 100);
      allMenuLessons.push({
        id: saved.id || lessonId,
        lessonId,
        origin: 'student',
        title: saved.title || masterMatch?.title || lessonId,
        category: saved.category || masterMatch?.category || 'General',
        level: saved.level || masterMatch?.level || 'B1',
        estimatedMinutes: saved.estimatedMinutes || masterMatch?.estimatedMinutes || 15,
        objective: saved.objective || masterMatch?.objective || '',
        instructions: masterMatch?.instructions || saved.objective || '',
        progressPercentage: isCompleted ? 100 : (saved.progressPercentage || 0),
        isCompleted,
        rawLesson: masterMatch || saved,
      });
    });

    const teacherLessons = allMenuLessons.filter((l) => l.origin === 'teacher');
    const voyagerLessons = allMenuLessons.filter((l) => l.origin === 'voyager');
    const studentLessons = allMenuLessons.filter((l) => l.origin === 'student');

    const sections: Array<{
      origin: MenuLessonOrigin;
      label: string;
      icon: React.ReactNode;
      items: MenuLessonEntry[];
    }> = [
      {
        origin: 'teacher',
        label: selectedLang === 'EN' ? 'Assigned by Teacher' : 'Asignadas por Profe',
        icon: <GraduationCap className="w-3.5 h-3.5 shrink-0" />,
        items: teacherLessons,
      },
      {
        origin: 'voyager',
        label: selectedLang === 'EN' ? 'Assigned by Voyager' : 'Asignadas por Voyager',
        icon: <Bot className="w-3.5 h-3.5 shrink-0" />,
        items: voyagerLessons,
      },
      {
        origin: 'student',
        label: selectedLang === 'EN' ? 'My Selective Lessons' : 'Creadas por Estudiante',
        icon: <User className="w-3.5 h-3.5 shrink-0" />,
        items: studentLessons,
      },
    ];

    const visibleSections =
      myLessonsMenuFilter === 'all'
        ? sections
        : sections.filter((s) => s.origin === myLessonsMenuFilter);

    const handleLaunchMenuLesson = (entry: MenuLessonEntry) => {
      const lessonPayload = entry.rawLesson || {
        id: entry.lessonId,
        lessonId: entry.lessonId,
        title: entry.title,
        category: entry.category,
        level: entry.level,
        estimatedMinutes: entry.estimatedMinutes,
        objective: entry.objective,
        instructions: entry.instructions,
        origin: entry.origin,
        teacherName: entry.teacherName,
      };
      handleStartLessonInChat(lessonPayload, entry.rawAssignment);
      setIsConversationalMenuOpen(false);
      setIsPassportModeMenuOpen(false);
      setIsInputActionsMenuOpen(false);
    };

    const visibleLessons = allMenuLessons;

    return (
      <div
        className="absolute inset-0 z-[60] w-full h-full bg-[var(--passport-bg)] p-0 flex flex-col text-white text-left animate-fade-in overflow-hidden transition-colors duration-300"
        style={passportCoverSurfaceStyle}
      >
        <div
          className={`flex flex-col w-full h-full min-h-0 bg-transparent overflow-hidden ${
            isFullScreenMode ? 'max-w-2xl mx-auto' : ''
          }`}
        >
          {/* Full-Bleed Passport-Blue Dark Header Band */}
          <div className="bg-[var(--passport-surface)]/75 border-b border-white/10 px-4 sm:px-5 py-3.5 sm:py-4 shrink-0 transition-colors duration-300">
            <div className="flex items-center justify-between gap-2">
              <div className="text-left min-w-0 flex-1">
                <h3 className="text-sm sm:text-[15.5px] font-bold tracking-wider text-white font-sans uppercase text-left">
                  <button
                    type="button"
                    onClick={handleExplainMyLessonsMenu}
                    title={
                      selectedLang === 'EN'
                        ? 'Click to hear Voyager explain My Lessons'
                        : 'Haz clic para escuchar a Voyager explicar Mis Lecciones'
                    }
                    aria-label={
                      selectedLang === 'EN'
                        ? 'Click to hear Voyager explain My Lessons'
                        : 'Haz clic para escuchar a Voyager explicar Mis Lecciones'
                    }
                    className={`group inline-flex items-center gap-2 text-left uppercase tracking-wider text-white cursor-pointer transition-colors hover:text-white/85 outline-none focus:outline-none ${
                      isExplainingMyLessonsMenu ? 'opacity-90' : ''
                    }`}
                  >
                    <span className="truncate">{selectedLang === 'EN' ? 'My Lessons' : 'Mis Lecciones'}</span>
                  </button>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsConversationalMenuOpen(false);
                  setIsPassportModeMenuOpen(false);
                  setIsInputActionsMenuOpen(false);
                }}
                aria-label={selectedLang === 'EN' ? 'Close My Lessons' : 'Cerrar Mis Lecciones'}
                className="text-[#CBD4E6] hover:text-white transition-colors cursor-pointer p-1 rounded-full hover:bg-white/10 outline-none focus:outline-none shrink-0"
              >
                <X className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>
          </div>

          {/* Full-Bleed Dark Passport-Blue Lessons List (titles reduced by 1pt) */}
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
            {visibleLessons.length === 0 ? (
              <div className="w-full px-4 sm:px-5 py-6">
                <p className="text-[9.5pt] text-[#CBD4E6]/80">
                  {selectedLang === 'EN' ? 'No lessons available yet.' : 'Aún no hay lecciones disponibles.'}
                </p>
              </div>
            ) : (
              <div className="w-full divide-y divide-white/[0.06]">
                {visibleLessons.map((entry, index) => {
                  const isCurrentLesson =
                    activeGuidedLesson &&
                    (activeGuidedLesson.id === entry.lessonId ||
                      activeGuidedLesson.assignmentId === entry.id);

                  return (
                    <button
                      key={`${entry.origin}-${entry.id}`}
                      type="button"
                      onClick={() => handleLaunchMenuLesson(entry)}
                      className={`w-full px-4 sm:px-5 py-3 sm:py-3.5 rounded-none text-left transition-all duration-150 cursor-pointer group/lesson outline-none focus:outline-none hover:bg-white/[0.10] ${
                        isCurrentLesson
                          ? 'bg-white/[0.12]'
                          : index % 2 === 0
                            ? 'bg-transparent'
                            : 'bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2.5 w-full">
                        <span
                          className={`inline-flex items-center shrink-0 transition-colors ${
                            isCurrentLesson
                              ? 'text-[#E8B931]'
                              : 'text-[#CBD4E6] group-hover/lesson:text-[#E8B931]'
                          }`}
                        >
                          {entry.origin === 'teacher' ? (
                            <GraduationCap className="w-4 h-4" />
                          ) : entry.origin === 'voyager' ? (
                            <Bot className="w-4 h-4" />
                          ) : (
                            <User className="w-4 h-4" />
                          )}
                        </span>
                        <span
                          className={`text-[9pt] sm:text-[10.5pt] leading-snug tracking-tight flex-1 min-w-0 truncate font-medium transition-colors duration-150 group-hover/lesson:text-[#E8B931] ${
                            isCurrentLesson ? 'text-[#E8B931] font-semibold' : 'text-white/95'
                          }`}
                        >
                          {entry.title}
                        </span>
                        {entry.isCompleted ? (
                          <span
                            className="w-[18px] h-[18px] rounded-full bg-emerald-500 inline-flex items-center justify-center shrink-0 ml-2"
                            title={selectedLang === 'EN' ? 'Completed (100%)' : 'Completada (100%)'}
                            aria-label={selectedLang === 'EN' ? 'Completed' : 'Completada'}
                          >
                            <Check className="w-3 h-3 text-white stroke-[3]" />
                          </span>
                        ) : (
                          <span
                            className={`text-[8.75pt] sm:text-[9.5pt] font-normal font-sans tabular-nums shrink-0 ml-2 ${
                              isCurrentLesson ? 'text-[#E8B931]' : 'text-[#CBD4E6]'
                            }`}
                          >
                            {entry.progressPercentage}%
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderVoiceControlCenterIcon = () => (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
      {isPaused ? (
        /* PAUSED: Dark navy blue in subtle inactive animation state */
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="#0D224A"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-7 h-7 sm:w-8 sm:h-8 opacity-90 group-hover:opacity-100 group-hover:stroke-[#071329] transition-all duration-200 group-hover:scale-105"
        >
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" x2="12" y1="19" y2="22" />
          <line x1="8" x2="16" y1="22" y2="22" />
        </svg>
      ) : (
        /* ACTIVE: Dark navy blue normally, Pause on hover */
        <>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="#0D224A"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-7 h-7 sm:w-8 sm:h-8 transition-all duration-150 group-hover:hidden"
          >
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" x2="12" y1="19" y2="22" />
            <line x1="8" x2="16" y1="22" y2="22" />
          </svg>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="#0D224A"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-7 h-7 sm:w-8 sm:h-8 transition-all duration-150 hidden group-hover:block"
          >
            <line x1="8.2" x2="8.2" y1="4.5" y2="19.5" />
            <line x1="15.8" x2="15.8" y1="4.5" y2="19.5" />
          </svg>
        </>
      )}
    </div>
  );

  const isMiPerfilPassport = rightPanelTab === 'roadmap';
  const localProfileCacheForPassport = authUser?.uid ? (getLocalProfileCache(authUser.uid) as any) : null;
  const passportStudentId = tempDemoProfile
    ? 'DEMO-TEMP'
    : isLoggedIn
      ? (localProfileCacheForPassport?.studentId || 'STU-001')
      : '';
  const passportSurname = (() => {
    if (rightPanelTab === 'admin') {
      return dynamicStudentFullName || '';
    }
    if (rightPanelTab === 'teachers' && activePassportRole === 'teacher') {
      return dynamicStudentFullName || '';
    }
    if (rightPanelTab === 'membership') {
      if (!isLoggedIn) return selectedLang === 'EN' ? 'GUEST' : 'INVITADO';
      return verifiedIdentity.firstName ? verifiedIdentity.firstName.toUpperCase() : '';
    }
    if (rightPanelTab === 'roadmap') {
      if (tempDemoProfile?.name) return tempDemoProfile.name.toUpperCase();
      if (!isLoggedIn) return selectedLang === 'EN' ? 'GUEST' : 'INVITADO';
      return dynamicStudentFullName || '';
    }
    if (!isLoggedIn) return '';
    if (rightPanelTab === 'chat') return dynamicStudentFullName;
    return '';
  })();
  const [roadmapMessagingUnreadCount, setRoadmapMessagingUnreadCount] = useState<number>(0);

  useEffect(() => {
    const handleUnreadChange = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      if (typeof detail === 'number') {
        setRoadmapMessagingUnreadCount(detail);
      }
    };
    window.addEventListener('voyager_messaging_unread_change', handleUnreadChange);
    return () => window.removeEventListener('voyager_messaging_unread_change', handleUnreadChange);
  }, []);

  const scrollToProfileSection = useCallback((sectionId: string) => {
    if (roadmapSubTab !== 'welcome') {
      setRoadmapSubTab('welcome');
    }
    if (sectionId === 'voyager-activity-calendar-section') {
      window.dispatchEvent(new Event('voyager_calendar_entered'));
    }
    setTimeout(() => {
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.classList.add('ring-2', 'ring-amber-400', 'transition-all');
        setTimeout(() => {
          el.classList.remove('ring-2', 'ring-amber-400');
        }, 1500);
      }
    }, 60);
  }, [roadmapSubTab]);

  // App-wide Voyager Voice Personal Assistant: section navigation & instant custom lesson launch
  useEffect(() => {
    const handleVoiceNavigate = (event: Event) => {
      const section = (event as CustomEvent<{ section?: VoiceAssistantSection }>).detail?.section;
      if (!section) return;

      if (section === 'chat') {
        setRightPanelTab('chat');
        return;
      }
      if (section === 'conversations') {
        setRightPanelTab('conversations');
        return;
      }

      if (section === 'personal' || section === 'interests' || section === 'time' || section === 'availability') {
        try {
          sessionStorage.setItem('voyager_pending_profile_tab', section);
        } catch {
          // ignore
        }
        setRightPanelTab('roadmap');
        setRoadmapSubTab('welcome');
        return;
      }

      if (section === 'certificates') {
        setRightPanelTab('certificates');
        if (typeof window !== 'undefined') {
          window.location.hash = '#/certificates';
        }
        return;
      }

      if (section === 'payments' || section === 'membership_agreements') {
        try {
          sessionStorage.setItem(
            'voyager_pending_membership_tab',
            section === 'membership_agreements' ? 'agreements' : 'membership'
          );
        } catch {
          // ignore
        }
        setRightPanelTab('membership');
        if (typeof window !== 'undefined') {
          window.location.hash = '#/membership';
          window.dispatchEvent(
            new CustomEvent('voyager:open-membership-tab', {
              detail: { tab: section === 'membership_agreements' ? 'agreements' : 'membership' },
            })
          );
        }
        return;
      }

      // Role-scoped Teacher destinations: ONLY navigate when caller is already in Teacher role (never escalates privileges)
      if (section.startsWith('teacher_')) {
        if (activePassportRole === 'teacher') {
          setRightPanelTab('teachers');
          if (typeof window !== 'undefined') {
            window.location.hash = '#/teachers';
          }
        }
        return;
      }

      // Role-scoped Institutional Admin / Global Owner destinations: strictly bounded to active authorized role
      if (section.startsWith('admin_')) {
        if (activePassportRole === 'admin' || activePassportRole === 'owner') {
          setAdminViewMode('admin');
          setRightPanelTab('admin');
          if (typeof window !== 'undefined') {
            window.location.hash = '#/admin';
          }
        }
        return;
      }
      if (section.startsWith('owner_')) {
        if (activePassportRole === 'owner') {
          setAdminViewMode('admin');
          setRightPanelTab('admin');
          if (typeof window !== 'undefined') {
            window.location.hash = '#/admin';
          }
        }
        return;
      }

      if (section === 'analysis_global' || section === 'analysis_details' || section === 'analysis_suggestions') {
        const mappedAnalysisTab =
          section === 'analysis_details'
            ? 'analysis'
            : section === 'analysis_suggestions'
              ? 'suggestions'
              : 'global';
        try {
          sessionStorage.setItem('voyager_pending_analysis_tab', mappedAnalysisTab);
        } catch {
          // ignore
        }
      }

      if (
        section === 'lessons_suggestions' ||
        section === 'lessons_assigned' ||
        section === 'lessons_in_progress' ||
        section === 'lessons_completed'
      ) {
        const mappedLessonsTab =
          section === 'lessons_suggestions'
            ? 'suggestions'
            : section === 'lessons_assigned'
              ? 'assigned'
              : section === 'lessons_in_progress'
                ? 'to_complete'
                : 'completed';
        try {
          sessionStorage.setItem('voyager_pending_lessons_tab', mappedLessonsTab);
        } catch {
          // ignore
        }
      }

      const sectionDomIdMap: Partial<Record<VoiceAssistantSection, string>> = {
        analysis: 'voyager-analysis-progress-section',
        analysis_global: 'voyager-analysis-progress-section',
        analysis_details: 'voyager-analysis-progress-section',
        analysis_suggestions: 'voyager-analysis-progress-section',
        lessons: 'voyager-lessons-section',
        lessons_suggestions: 'voyager-lessons-section',
        lessons_assigned: 'voyager-lessons-section',
        lessons_in_progress: 'voyager-lessons-section',
        lessons_completed: 'voyager-lessons-section',
        messaging: 'voyager-messaging-section',
        calendar: 'voyager-activity-calendar-section',
      };
      const targetId = sectionDomIdMap[section];
      if (targetId) {
        setRightPanelTab('roadmap');
        setRoadmapSubTab('welcome');
        setTimeout(() => {
          scrollToProfileSection(targetId);
        }, 90);
      }
    };

    const handleVoiceStartLesson = (event: Event) => {
      const detail = (event as CustomEvent<{ lesson?: any; assignment?: UnifiedAssignment }>).detail;
      if (detail?.lesson) {
        void handleStartLessonInChat(detail.lesson, detail.assignment);
      }
    };

    window.addEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
    window.addEventListener(VOYAGER_ASSISTANT_START_LESSON_EVENT, handleVoiceStartLesson);
    return () => {
      window.removeEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
      window.removeEventListener(VOYAGER_ASSISTANT_START_LESSON_EVENT, handleVoiceStartLesson);
    };
  }, [scrollToProfileSection, handleStartLessonInChat, activePassportRole]);

  // Keep document root data-passport-role in sync so the Passport cover & index-card tints
  // exclusively reflect organizational role (Student=Blue, Teacher=Burgundy, Administrator=Forest Green),
  // completely independent of membership tiers (Tourist, Resident, Citizen).
  useEffect(() => {
    if (typeof document !== 'undefined') {
      delete document.documentElement.dataset.passportTier;
      document.documentElement.dataset.passportRole = activePassportRole;
    }
  }, [activePassportRole]);

  // Synchronize dashboard, greeting, navigation context, and Voyager voice context whenever
  // an authorized Super Administrator switches between Student, Teacher, and Administrator roles
  // without altering underlying account identity or server authorization.
  const prevPassportRoleRef = useRef<PassportRole>(activePassportRole);
  useEffect(() => {
    const previousRole = prevPassportRoleRef.current;
    if (previousRole === activePassportRole) return;
    prevPassportRoleRef.current = activePassportRole;

    if (!isLoggedIn) return;

    const roleExp = resolveRoleExperience(
      activePassportRole,
      selectedLang,
      verifiedIdentity.firstName || ''
    );

    // Pre-mark lastVisitedTabRef so the tab arrival effect does not speak a duplicate generic greeting
    lastVisitedTabRef.current = roleExp.defaultTab;

    if (activePassportRole === 'admin' || activePassportRole === 'owner') {
      setAdminViewMode('admin');
      setRightPanelTab('admin');
    } else if (activePassportRole === 'teacher') {
      setRightPanelTab('teachers');
    } else {
      setRightPanelTab('roadmap');
      setRoadmapSubTab('welcome');
    }

    if (typeof window !== 'undefined') {
      window.location.hash = roleExp.defaultHash;
    }
    if (isLiveFullScreen) {
      setIsLiveFullScreen(false);
    }

    // Preserve any in-progress lesson and exit active lesson lock when switching organizational roles
    if (activeGuidedLessonRef.current?.id) {
      const outgoing = activeGuidedLessonRef.current;
      const totalSecs = Math.max(60, (outgoing.estimatedMinutes || 60) * 60);
      const timePct = Math.min(100, Math.round((lessonElapsedSeconds / totalSecs) * 100));
      const pct = Math.min(100, Math.max(0, outgoing.progressPercentage || 0, timePct));
      persistPerLessonProgress(outgoing.id, lessonElapsedSeconds, pct);
      setActiveGuidedLesson(null);
    }

    if (isConnected) {
      stopPlayback();
      resume();
      sendContextUpdate({
        domain: roleExp.contextDomain,
        activeTab: roleExp.defaultTab,
        selectedLang,
        verifiedDisplayName: verifiedIdentity.fullName,
        clearActiveLesson: true,
      });
      sendText(roleExp.systemContextPrompt);
    }
  }, [
    activePassportRole,
    isLoggedIn,
    selectedLang,
    verifiedIdentity.firstName,
    verifiedIdentity.fullName,
    isLiveFullScreen,
    isConnected,
    stopPlayback,
    resume,
    sendContextUpdate,
    sendText,
  ]);

  // Real matte US Passport buckram/bookcloth cover surface driven dynamically by --passport-bg & --passport-glow
  const passportCoverSurfaceStyle: React.CSSProperties = {
    backgroundColor: 'var(--passport-bg)',
    backgroundImage: [
      'repeating-linear-gradient(45deg, rgba(255,255,255,0.02) 0px, rgba(255,255,255,0.02) 1px, transparent 1px, transparent 3px)',
      'repeating-linear-gradient(-45deg, rgba(4,10,28,0.08) 0px, rgba(4,10,28,0.08) 1px, transparent 1px, transparent 3px)',
      'radial-gradient(ellipse at 50% 42%, var(--passport-glow) 0%, transparent 72%)',
    ].join(', '),
  };

  // Clean flat passport gold text color (no emboss, no glow, no shadow)
  const passportFlatGoldStyle: React.CSSProperties = {
    color: '#E8B931',
  };

  // Eagle seal with illustration-matched 3D embossed metallic gold "VOYAGER" locked inside the shield's top rectangle
  const renderPassportEagleSeal = (idPrefix = 'passport-eagle') => (
    <div
      role="button"
      tabIndex={0}
      data-testid={`${idPrefix}-clickable`}
      onClick={(e) => {
        e.stopPropagation();
        handleSoundWaveClick();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          handleSoundWaveClick();
        }
      }}
      onMouseEnter={() => setIsPassportSealHovered(true)}
      onMouseLeave={() => setIsPassportSealHovered(false)}
      aria-label={isPaused ? (selectedLang === 'EN' ? 'Resume chat' : 'Reanudar chat') : (selectedLang === 'EN' ? 'Pause chat' : 'Pausar chat')}
      title={isPaused ? (selectedLang === 'EN' ? 'Click to resume' : 'Haz clic para reanudar') : (selectedLang === 'EN' ? 'Click to pause' : 'Haz clic para pausar')}
      className="relative z-30 w-[62%] aspect-[1323/1189] flex items-center justify-center pointer-events-auto cursor-pointer select-none transition-transform duration-300 group-hover:scale-[1.03] active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-[#E8B931]/60 rounded-full"
    >
      <img
        src="/assets/aistudio/image_8be911d1.png"
        alt="Voyager Great Seal"
        draggable={false}
        className="w-full h-full object-contain block pointer-events-none select-none"
      />
      <svg
        viewBox="0 0 1323 1189"
        className="absolute inset-0 w-full h-full pointer-events-none select-none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`${idPrefix}-voyager-gold`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFF7C4" />
            <stop offset="22%" stopColor="#FAD25C" />
            <stop offset="52%" stopColor="#DE971E" />
            <stop offset="80%" stopColor="#AF670A" />
            <stop offset="100%" stopColor="#E6AE32" />
          </linearGradient>
          <filter id={`${idPrefix}-voyager-emboss`} x="-12%" y="-25%" width="124%" height="150%">
            <feDropShadow dx="0" dy="4" stdDeviation="2.6" floodColor="#1A0B01" floodOpacity="0.95" />
          </filter>
        </defs>

        {/* Embossed metallic gold VOYAGER inside the shield's horizontal bronze rectangle (x: 510..808, y: 547..628) */}
        <g pointerEvents="none">
          {/* Deep dark engraved outline + cast relief shadow */}
          <text
            x="659"
            y="591"
            textAnchor="middle"
            dominantBaseline="central"
            textLength="250"
            lengthAdjust="spacing"
            fontSize="49"
            fontWeight="800"
            fill="#2A1302"
            stroke="#220F02"
            strokeWidth="8"
            strokeLinejoin="round"
            filter={`url(#${idPrefix}-voyager-emboss)`}
            style={{ fontFamily: '"Cinzel", Georgia, "Times New Roman", serif' }}
          >
            VOYAGER
          </text>
          {/* Top-left specular gold bevel catchlight */}
          <text
            x="658"
            y="587.4"
            textAnchor="middle"
            dominantBaseline="central"
            textLength="250"
            lengthAdjust="spacing"
            fontSize="49"
            fontWeight="800"
            fill="#FFF8CC"
            opacity="0.92"
            style={{ fontFamily: '"Cinzel", Georgia, "Times New Roman", serif' }}
          >
            VOYAGER
          </text>
          {/* Rich metallic gold embossed letter body */}
          <text
            x="659"
            y="589"
            textAnchor="middle"
            dominantBaseline="central"
            textLength="250"
            lengthAdjust="spacing"
            fontSize="49"
            fontWeight="800"
            fill={`url(#${idPrefix}-voyager-gold)`}
            stroke="#6A3A06"
            strokeWidth="1.2"
            strokeLinejoin="round"
            style={{ fontFamily: '"Cinzel", Georgia, "Times New Roman", serif' }}
          >
            VOYAGER
          </text>
        </g>
      </svg>
    </div>
  );

  // Clean flat passport voice microphone icon (passport gold #E8B931 by default and on hover)
  const renderPassportGoldMicIcon = (_idPrefix = 'passport-mic', sizeClass = 'w-7 h-7 sm:w-8 sm:h-8') => (
    <div className="flex items-center justify-center select-none transition-colors duration-200 text-[#E8B931]">
      {isPaused ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`${sizeClass} ${isPassportSealHovered ? 'opacity-100 scale-105' : 'opacity-85 group-hover/mic:opacity-100 group-hover/mic:scale-105'} transition-all duration-200`}
          aria-hidden="true"
        >
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" x2="12" y1="19" y2="22" />
          <line x1="8" x2="16" y1="22" y2="22" />
        </svg>
      ) : (
        <>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`${sizeClass} transition-all duration-150 ${isPassportSealHovered ? 'hidden' : 'group-hover/mic:hidden'}`}
            aria-hidden="true"
          >
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" x2="12" y1="19" y2="22" />
            <line x1="8" x2="16" y1="22" y2="22" />
          </svg>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`${sizeClass} transition-all duration-150 ${isPassportSealHovered ? 'block' : 'hidden group-hover/mic:block'}`}
            aria-hidden="true"
          >
            <line x1="8.2" x2="8.2" y1="4.5" y2="19.5" />
            <line x1="15.8" x2="15.8" y1="4.5" y2="19.5" />
          </svg>
        </>
      )}
    </div>
  );

  const placeholderText = selectedLang === 'EN' 
  ? 'Write or dictate...' 
  : 'Escribe o dicta...';

 return (
 <div 
 className="relative min-h-[100dvh] h-[100dvh] md:h-screen w-full bg-[#4A4E54] flex items-center justify-center p-0 md:px-2 md:py-0.5 overflow-hidden select-none"
 style={{
 backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.04) 1px, transparent 0)',
 backgroundSize: '24px 24px'
 }}
 >
 {/* Layout Grid with Exact Image 1 Proportions (1.587 : 1 aspect ratio, 2fr : 3fr) */}
 <div className="grid grid-cols-1 md:grid-cols-[2fr_3fr] gap-0 w-full max-w-7xl md:aspect-[1.587/1] max-h-[min(96dvh,840px)] items-stretch justify-center mx-auto">
 
 {/* Left Side (Column 1): The Passport (Unified Real Matte Bookcloth US Passport Cover by organizational role) */}
  <div
    data-passport-role={activePassportRole}
    className="hidden md:flex md:col-span-1 rounded-[16px] sm:rounded-[24px] md:rounded-[32px] p-[var(--voyager-panel-gutter)] flex-col justify-between items-center text-center shadow-none relative overflow-hidden w-full h-full min-h-[380px] sm:min-h-[420px] md:min-h-0 bg-[var(--passport-bg)] border border-[var(--passport-border)] transition-colors duration-500 ease-out"
    style={passportCoverSurfaceStyle}
  >
  {/* Matte Pebbled Bookcloth Leather Texture Overlay */}
  <svg aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none opacity-[0.14] mix-blend-soft-light z-0">
    <defs>
      <filter id="voyager-passport-leather-grain" x="0%" y="0%" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" seed="11" result="noise" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
    </defs>
    <rect width="100%" height="100%" filter="url(#voyager-passport-leather-grain)" />
  </svg>
  {/* Top Logo */}
    {/* Top-Left File Button & Top-Right Maximize Button aligned to master panel gutter and header horizontal axis */}
    {rightPanelTab !== 'home' && (
      <>
        <div className="absolute top-[var(--voyager-panel-gutter)] left-[var(--voyager-panel-gutter)] z-30">
          <button
            type="button"
            data-testid="passport-folder-btn"
            onClick={handleToggleMyLessonsOverlay}
            className={`min-w-[20px] pt-0 flex items-start justify-start transition-colors cursor-pointer active:scale-95 bg-transparent hover:bg-transparent border-0 shadow-none ${
              isConversationalMenuOpen ? 'text-[#E8B931]' : 'text-[#9CA3AF] hover:text-[#E8B931]'
            }`}
            title={selectedLang === 'EN' ? 'My Lessons' : 'Mis Lecciones'}
            aria-label={selectedLang === 'EN' ? 'My Lessons' : 'Mis Lecciones'}
          >
            <Folder className="w-4 h-4 sm:w-5 sm:h-5 transition-colors duration-200 text-current" />
          </button>
        </div>

        <button
          type="button"
          data-testid="passport-maximize-btn"
          onClick={() => setIsLiveFullScreen(true)}
          className="absolute top-[var(--voyager-panel-gutter)] right-[var(--voyager-panel-gutter)] z-30 min-w-[20px] pt-0 flex items-start justify-end transition-colors cursor-pointer active:scale-95 bg-transparent hover:bg-transparent text-[#9CA3AF] hover:text-[#E8B931] border-0 shadow-none"
          title={selectedLang === 'EN' ? 'Maximize View' : 'Maximizar Vista'}
        >
          <Maximize className="w-4 h-4 sm:w-5 sm:h-5 text-current transition-colors duration-200" />
        </button>

        {isConversationalMenuOpen && renderConversationalMenuContent(false)}
      </>
    )}

    <div className={`${rightPanelTab === 'home' ? 'pt-2 sm:pt-3 md:pt-3 px-2' : 'pt-0 px-8 sm:px-9'} flex flex-col items-center justify-center text-center select-none z-20 w-full max-w-full`}>
      {rightPanelTab === 'home' ? (
        /* HOMEPAGE GOLD US PASSPORT COVER HEADER */
        <div
          data-testid="passport-home-title-block"
          className="flex flex-col items-center justify-center text-center animate-fade-in select-none max-w-full"
        >
          <span
            data-testid="passport-home-kicker"
            style={{ fontFamily: '"Cinzel", Georgia, serif', letterSpacing: '0.24em' }}
            className="text-[12.5px] sm:text-[13.75px] font-semibold text-[#CBD4E6]/90 uppercase pl-[0.24em] block leading-none max-w-full"
          >
            YO SOY USA
          </span>
          <h1
            data-testid="passport-home-title"
            style={{ fontFamily: '"Cinzel", Georgia, serif', letterSpacing: '0.18em', ...passportFlatGoldStyle }}
            className="text-[32.5px] sm:text-[40px] md:text-[45px] font-bold mt-2 pl-[0.18em] uppercase block leading-none max-w-full relative"
          >
            VOYAGER<span className="text-[0.38em] ml-0.5 font-sans font-bold align-top relative top-[0.18em] inline-block tracking-normal">™</span>
          </h1>
          <span
            data-testid="passport-home-subtitle"
            style={{ fontFamily: '"Cinzel", Georgia, serif', letterSpacing: '0.13em' }}
            className="text-[10.5px] sm:text-[12.5px] font-medium text-[#CBD4E6]/85 uppercase mt-2.5 block leading-snug max-w-full"
          >
            {selectedLang === 'EN' ? 'YOUR PASSPORT TO AMERICAN ENGLISH' : 'TU PASAPORTE AL INGLÉS AMERICANO'}
          </span>
          {activePassportRole === 'owner' && (
            <span
              data-testid="passport-owner-caption"
              className="mt-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#E8B931] block"
            >
              {selectedLang === 'EN' ? 'GLOBAL OWNER · EXCLUSIVE VIEW' : 'PROPIETARIO GLOBAL · VISTA EXCLUSIVA'}
            </span>
          )}
        </div>
      ) : (
        /* UNIFIED GOLD US PASSPORT HEADER (MI PERFIL & ALL OTHER TABS) */
        <>
          <h1
            style={{
              fontFamily: '"Cinzel", Georgia, serif',
              letterSpacing: dynamicPassportTitle.length > 15 ? '0.10em' : dynamicPassportTitle.length > 9 ? '0.15em' : '0.20em',
              ...passportFlatGoldStyle,
            }}
            className={`${
              dynamicPassportTitle.length > 15
                ? 'text-[13px] sm:text-[15px] md:text-[17px] pl-[0.10em]'
                : dynamicPassportTitle.length > 10
                  ? 'text-[16px] sm:text-[19px] md:text-[21px] pl-[0.15em]'
                  : 'text-[21px] sm:text-[25px] md:text-[29px] pl-[0.20em]'
            } font-bold uppercase block leading-none truncate max-w-full`}
          >
            {dynamicPassportTitle}
          </h1>
          {passportSurname && (
            <span
              style={{
                fontFamily: '"Cinzel", Georgia, serif',
                letterSpacing: passportSurname.length > 14 ? '0.14em' : '0.22em',
                ...passportFlatGoldStyle,
              }}
              className={`text-[14pt] font-semibold uppercase block leading-none ${
                passportSurname.length > 14 ? 'pl-[0.14em]' : 'pl-[0.22em]'
              } mt-1.5 truncate max-w-full`}
            >
              {passportSurname}
            </span>
          )}
          {passportStudentId && (
            <PassportPerforatedId
              value={passportStudentId}
              className="h-[38px] sm:h-[44px] w-auto max-w-full select-none mt-5 sm:mt-6"
            />
          )}
        </>
      )}
    </div>

 {/* Unified Embossed Great Seal Eagle & Filled 360° Golden Sparkle Field */}
 <div className="relative flex-grow flex-shrink min-h-0 w-full flex flex-col items-center justify-center py-1 z-20">
   <div
     onClick={handleSoundWaveClick}
     onMouseEnter={() => setIsPassportSealHovered(true)}
     onMouseLeave={() => setIsPassportSealHovered(false)}
     aria-label={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
     data-testid="passport-seal-container"
     className="relative aspect-square w-[min(88%,318px,44vh)] shrink-0 flex items-center justify-center cursor-pointer group transition-all duration-300 hover:scale-[1.02] active:scale-95"
   >
     <canvas
       ref={particleCanvasRef}
       data-mode="passport-circle"
       width={800}
       height={800}
       className="absolute inset-0 z-[5] w-full h-full object-contain pointer-events-none"
     />
     {renderPassportEagleSeal('passport-sidebar-eagle')}
   </div>

   {/* Voice Microphone centered below eagle on Homepage Passport (only shown AFTER login) */}
   {rightPanelTab === 'home' && isLoggedIn && (
     <div className="flex flex-col items-center justify-center z-20 mt-3 sm:mt-4">
       <button
         type="button"
         onClick={handleSoundWaveClick}
         aria-label={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
         title={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
         className="group/mic cursor-pointer focus:outline-none active:scale-95 transition-transform p-0.5"
       >
         {renderPassportGoldMicIcon('passport-sidebar-mic', 'w-7 h-7 sm:w-8 sm:h-8')}
       </button>
     </div>
   )}
 </div>

  {/* Bottom Button Panel */}
  <div className={`${rightPanelTab === 'home' ? 'pb-2 sm:pb-3 md:pb-3' : 'pb-0'} w-full relative z-40 flex flex-col items-center justify-center gap-2.5`}>
    {rightPanelTab === 'home' && (
      /* Name and Avatar at the bottom for Homepage (adapted to Passport Gold & Silver borders) */
      <div className="flex flex-col items-center justify-center text-center animate-fade-in mb-0 z-50 pointer-events-auto">
        <button
          type="button"
          onClick={handleProfilePictureClick}
          data-testid="passport-home-login-btn"
          className="flex flex-col items-center justify-center group cursor-pointer focus:outline-none border-0 p-0 z-50 pointer-events-auto"
          title={
            !isLoggedIn
              ? (selectedLang === 'EN' ? 'Sign in with Google' : 'Iniciar sesión con Google')
              : activePassportRole === 'owner'
                ? (selectedLang === 'EN' ? 'Open Global Owner Panel' : 'Abrir Panel Propietario Global')
                : activePassportRole === 'admin'
                  ? (selectedLang === 'EN' ? 'Open Institutional Admin' : 'Abrir Administración Institucional')
                  : activePassportRole === 'teacher'
                    ? (selectedLang === 'EN' ? 'Open Teacher Portal' : 'Abrir Portal Docente')
                    : (selectedLang === 'EN' ? 'Open My Profile' : 'Abrir Mi Perfil')
          }
          aria-label={
            !isLoggedIn
              ? (selectedLang === 'EN' ? 'Sign in with Google' : 'Iniciar sesión con Google')
              : activePassportRole === 'owner'
                ? (selectedLang === 'EN' ? 'Open Global Owner Panel' : 'Abrir Panel Propietario Global')
                : activePassportRole === 'admin'
                  ? (selectedLang === 'EN' ? 'Open Institutional Admin' : 'Abrir Administración Institucional')
                  : activePassportRole === 'teacher'
                    ? (selectedLang === 'EN' ? 'Open Teacher Portal' : 'Abrir Portal Docente')
                    : (selectedLang === 'EN' ? 'Open My Profile' : 'Abrir Mi Perfil')
          }
        >
          {!isLoggedIn ? (
            <div
              data-testid="passport-home-google-icon"
              className="w-[77px] h-[77px] sm:w-[84px] sm:h-[84px] rounded-full bg-[#D9A830] hover:bg-[#C69727] border-0 shadow-none flex items-center justify-center transition-all duration-300 group-hover:scale-105 active:scale-95"
            >
              <svg
                viewBox="0 0 48 48"
                className="w-[42px] h-[42px] sm:w-[49px] sm:h-[49px] block"
                aria-hidden="true"
              >
                <defs>
                  <clipPath id="voyager-home-google-g-clip">
                    <path d="M44.5 20H24v8.5h11.8C34.7 33.9 30.1 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 11.8 2 2 11.8 2 24s9.8 22 22 22c11 0 21-8 21-22 0-1.3-.2-2.7-.5-4z" />
                  </clipPath>
                </defs>
                <g clipPath="url(#voyager-home-google-g-clip)">
                  <path fill="#FBBC05" d="M0 40V8l20 16z" />
                  <path fill="#EA4335" d="M0 11l17 13 7-6h24V0H0z" />
                  <path fill="#34A853" d="M0 37l17-13h31v24H0z" />
                  <path fill="#4285F4" d="M48 48L17 24v-6h31z" />
                </g>
              </svg>
            </div>
          ) : (
            <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-[70px] md:h-[70px] rounded-full overflow-hidden relative bg-[var(--passport-surface)] flex items-center justify-center transition-all duration-300 border-0 group-hover:scale-105 active:scale-95 p-0">
              {(authUser?.photoURL || adminPhotoUrl) && !adminImgError ? (
                <img 
                  src={authUser?.photoURL || adminPhotoUrl} 
                  alt={`${verifiedIdentity.fullName || 'User'} Profile Photo`} 
                  referrerPolicy="no-referrer"
                  onError={() => setAdminImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-[var(--passport-surface)] flex items-center justify-center rounded-full transition-colors">
                  <User className="w-7 h-7 sm:w-8 sm:h-8 text-[#CBD4E6] group-hover:text-[#E8B931] transition-colors" strokeWidth={1.8} />
                </div>
              )}
            </div>
          )}
          <span
            data-testid="passport-home-entrada-label"
            style={
              isLoggedIn
                ? { fontFamily: '"Cinzel", Georgia, serif', letterSpacing: '0.18em', ...passportFlatGoldStyle }
                : { fontFamily: '"Cinzel", Georgia, serif', letterSpacing: '0.13em' }
            }
            className={
              isLoggedIn
                ? "text-[11px] sm:text-xs font-semibold uppercase block leading-none truncate max-w-full mt-4 pl-[0.18em] group-hover:text-[#F5C842] transition-colors"
                : "text-[10.5px] sm:text-[12.5px] font-medium text-[#CBD4E6]/85 uppercase block leading-none truncate max-w-full mt-3.5 pl-[0.13em] group-hover:text-white transition-colors"
            }
          >
            {isLoggedIn
              ? (verifiedIdentity.fullName || (selectedLang === 'EN' ? 'MY ACCOUNT' : 'MI CUENTA'))
              : (selectedLang === 'EN' ? 'ENTER' : 'ENTRADA')}
          </span>
        </button>

        {/* Active Session Logout link directly under user's name */}
        {isLoggedIn && (
          <div className="mt-1.5 flex items-center justify-center gap-2 px-2 py-0.5 text-xs animate-fade-in max-w-full">
            <button
              type="button"
              onClick={handleLogout}
              className="text-[11px] font-medium text-[#CBD4E6]/85 hover:text-[#E8B931] no-underline cursor-pointer shrink-0 transition-colors duration-200 flex items-center gap-1.5 group select-none py-0.5 px-1.5 rounded-md active:scale-95"
              title={selectedLang === 'EN' ? 'Close session' : 'Cerrar sesión'}
              aria-label={selectedLang === 'EN' ? 'Close session' : 'Cerrar sesión'}
            >
              <X className="w-3 h-3 text-[#CBD4E6]/85 group-hover:text-[#E8B931] shrink-0 stroke-[2.25] transition-colors duration-200" />
              <span className="no-underline">{selectedLang === 'EN' ? 'Sign Out' : 'Salida'}</span>
            </button>
          </div>
        )}
      </div>
    )}

    {/* Passport Bottom Chat Input Controls (Mode Pull-Down + Silver-Bordered Input Field + Mic) */}
    {rightPanelTab !== 'home' && (
      <div className="w-full px-0 z-30 flex flex-col items-center mt-0 pt-0">
        <ChatInputBox
          isDarkMode={true}
          variant="passportGold"
          aboveModeContent={
            <button
              type="button"
              onClick={handleSoundWaveClick}
              aria-label={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
              title={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
              className="group/mic cursor-pointer focus:outline-none active:scale-95 transition-transform p-0.5"
            >
              {renderPassportGoldMicIcon('passport-sidebar-mic', 'w-7 h-7 sm:w-8 sm:h-8')}
            </button>
          }
          placeholderText={selectedLang === 'EN' ? 'Type your message...' : 'Escribe tu mensaje...'}
          selectedLang={selectedLang}
          isConnected={isConnected}
          isPaused={isPaused}
          pause={handlePauseButtonClick}
          resume={resume}
          currentMode={currentModeObj.id}
          onNewChat={handleCreateNewChat}
          onSaveChat={handleBookmarkChat}
          onOpenSavedChats={() => {
            setRightPanelTab('conversations');
          }}
          savedChatsCount={savedChats.length}
          isCurrentChatSaved={!!currentBookmarkedChatId}
          onSelectMode={(modeId) => {
            if (isPaused && typeof resume === 'function') {
              resume();
            }
            handleModeSelection(modeId as ConversationMode);
            applyChosenMode(modeId as ConversationMode);
            if (isConnected) {
              const modeItem = modeDetails.find(m => m.id === modeId);
              if (modeItem) {
                sendText(`[INSTRUCCIÓN DE SISTEMA: El usuario ha seleccionado el modo de conversación: "${modeItem.nameEs}". Cambia tu estilo e idioma inmediatamente a este modo: "${modeItem.descEs}"]`);
              }
            }
          }}
          value={fullScreenInput}
          onChangeValue={setFullScreenInput}
          onSubmitText={(text) => {
            const trimmed = text.trim();
            if (!trimmed) return;
            setHasInteracted(true);
            if (rightPanelTab === 'roadmap') {
              window.dispatchEvent(new CustomEvent('voyager-send-message', { detail: { text: trimmed } }));
            } else if (!tryHandleWelcomeQuestionnaireText(trimmed)) {
              addUserMessage(trimmed);
              sendText(trimmed);
              if (rightPanelTab !== 'chat') {
                setRightPanelTab('chat');
              }
            }
            setFullScreenInput('');
          }}
          isAdaptiveMode={isAdaptiveMode}
          setIsAdaptiveMode={setIsAdaptiveMode}
          isSpanishOnlyMode={isSpanishOnlyMode}
          setIsSpanishOnlyMode={setIsSpanishOnlyMode}
          isBilingualMode={isBilingualMode}
          setIsBilingualMode={setIsBilingualMode}
          isEnglishOnlyMode={isEnglishOnlyMode}
          setIsEnglishOnlyMode={setIsEnglishOnlyMode}
          isTranslateMode={isTranslateMode}
          setIsTranslateMode={setIsTranslateMode}
        />
      </div>
    )}

  </div>
  </div>

 {/* Column 2 (Right Panel): The Cover Page (White layout) */}
 <div className={`md:col-span-1 ${(!hasClickedConnect || rightPanelTab === 'home') ? 'bg-white' : rightPanelTab === 'chat' ? (isDarkMode ? 'bg-[#0F172A]' : 'bg-[#F7F3EC]') : 'bg-[#0D224A]'} rounded-none md:rounded-[32px] flex flex-col justify-between items-center text-center shadow-none relative overflow-hidden w-full h-[100dvh] md:h-full min-h-0 transition-colors duration-300`}>
 {!hasClickedConnect ? (
 /* Disconnected Landing Screen inside the Cover */
 <>
 <div className="absolute inset-0 flex flex-col items-center justify-center p-4 z-10 pointer-events-none">
 <img 
 src={voyagerRobot || '/voyager_robot.png'} 
 alt="Voyager USA Mascot" 
 referrerPolicy="no-referrer"
 onError={(e) => {
   const target = e.currentTarget;
   if (!target.src.includes('voyager_robot.png')) {
     target.src = '/voyager_robot.png';
   } else if (!target.src.includes('lh3.googleusercontent.com')) {
     target.src = 'https://lh3.googleusercontent.com/d/1uCm4fqE6Qfxg1lm1FsCbo35fVQcI_E5k';
   }
 }}
 onClick={handleConnectClick}
 title={selectedLang === 'EN' ? 'Click to Connect' : 'Haz clic para conectar'}
 className="w-[288px] h-[288px] sm:w-[368px] sm:h-[368px] md:w-[446px] md:h-[446px] max-w-[85%] max-h-[56vh] object-contain animate-float-zero-g cursor-pointer hover:scale-105 active:scale-95 transition-all duration-300 mix-blend-multiply pointer-events-auto select-none" 
 />
 </div>
 <div className="md:hidden absolute bottom-16 left-0 right-0 z-20 flex justify-center pointer-events-auto">
 <button
   onClick={handleConnectClick}
   className="px-8 py-2.5 rounded-full bg-[#0D224A] text-white font-mono font-bold text-xs uppercase tracking-widest border border-amber-400/60 shadow-xl active:scale-95 hover:bg-[#15346e] transition-all cursor-pointer"
   title={selectedLang === 'EN' ? 'Enter' : 'Entrada'}
 >
   ENTRADA
 </button>
 </div>

 {/* Footer Text */}
 <div className="absolute bottom-4 left-0 right-0 z-10 px-2 flex flex-col items-center pointer-events-auto">
 {/* Footer Buttons Row */}
 <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 text-[10px] sm:text-xs font-mono select-none max-w-full">
 {/* Copyright Button */}
 <button 
 onClick={() => setActivePolicyModal('copyright')}
 className="flex items-center gap-1 sm:gap-1.5 text-neutral-600 hover:text-black transition-colors duration-300 tracking-wider cursor-pointer whitespace-nowrap"
 >
 <span style={{ fontSize: '1.4em', lineHeight: '1' }} className="font-normal">©</span>
  <span>{selectedLang === 'EN' ? 'Copyright' : 'Derechos'}</span>
 </button>

 {/* Privacy Button */}
 <button 
 onClick={() => setActivePolicyModal('privacy')}
 className="flex items-center gap-1 sm:gap-1.5 text-neutral-600 hover:text-black transition-colors duration-300 tracking-wider cursor-pointer whitespace-nowrap"
 >
 <Shield className="w-3 h-3 sm:w-4 sm:h-4" />
  <span>{selectedLang === 'EN' ? 'Privacy' : 'Privacidad'}</span>
 </button>

 {/* Terms Button */}
 <button 
 onClick={() => setActivePolicyModal('terms')}
 className="flex items-center gap-1 sm:gap-1.5 text-neutral-600 hover:text-black transition-colors duration-300 tracking-wider cursor-pointer whitespace-nowrap"
 >
 <FileText className="w-3 h-3 sm:w-4 sm:h-4" />
  <span>{selectedLang === 'EN' ? 'Terms' : 'Términos'}</span>
 </button>

 {/* Contact Button */}
 <button 
 onClick={() => setActivePolicyModal('contact')}
 className="flex items-center gap-1 sm:gap-1.5 text-neutral-600 hover:text-black transition-colors duration-300 tracking-wider cursor-pointer whitespace-nowrap"
 >
 <Mail className="w-3 h-3 sm:w-4 sm:h-4" />
  <span>{selectedLang === 'EN' ? 'Contact' : 'Contacto'}</span>
 </button>

 {/* About Us / Nosotros Button */}
 <button 
 onClick={() => setActivePolicyModal('about')}
 className="flex items-center gap-1 sm:gap-1.5 text-neutral-600 hover:text-black transition-colors duration-300 tracking-wider cursor-pointer whitespace-nowrap"
 >
 <Info className="w-3 h-3 sm:w-4 sm:h-4" />
  <span>{selectedLang === 'EN' ? 'About Us' : 'Nosotros'}</span>
 </button>
 </div>
 </div>
 </>
 ) : (
 /* Connected Workspace Area inside the Cover */
 <div className="w-full h-full flex flex-col overflow-hidden bg-transparent relative">
 {/* Header / Tabs — Navigation menu is hidden until the user logs in */}
 {/* Top Header with Hamburger Button — aligned to shared --voyager-panel-gutter and Passport upper horizontal axis */}
  {(isLoggedIn || rightPanelTab !== 'home') && (
  <div className={`w-full ${rightPanelTab === "lessons" ? "bg-black text-white border-b border-zinc-800/80" : (rightPanelTab === "chat" ? (isDarkMode ? "bg-[#0F172A] text-white" : "bg-[#F7F3EC] text-black") : "bg-white text-black")} ${rightPanelTab === "chat" && !isLiveVoiceActive && activeGuidedLesson && activeClassHeaderMeta ? `pt-[var(--voyager-panel-gutter)] pb-4 sm:pb-5` : `pt-[var(--voyager-panel-gutter)] ${rightPanelTab === "civics" ? "pb-3 sm:pb-4" : "pb-2 sm:pb-2.5"}`} px-[var(--voyager-panel-gutter)] flex ${rightPanelTab === "chat" && !isLiveVoiceActive && activeGuidedLesson && activeClassHeaderMeta ? "items-start" : "items-center"} justify-between gap-3 sm:gap-4 sticky top-0 z-50 flex-shrink-0 relative transition-colors duration-300`}>
    {/* Left: Hamburger Toggle Button (visible when logged in or browsing any panel such as MI PERFIL) */}
    <div className="flex items-center gap-2 sm:gap-2.5 z-20 shrink-0 h-[26px] sm:h-[32px] md:h-[36px]">
      {(isLoggedIn || rightPanelTab !== 'home') && (
      <button
        onClick={() => {
          if (isNavMenuOpen) {
            setIsNavMenuOpen(false);
          } else {
            setNavView('main');
            setIsNavMenuOpen(true);
          }
        }}
        onMouseEnter={() => setIsHamburgerHovered(true)}
        onMouseLeave={() => setIsHamburgerHovered(false)}
        title={selectedLang === 'EN' ? 'Menu' : 'Menú'}
        aria-label={selectedLang === 'EN' ? 'Menu' : 'Menú'}
        className={`hamburger-hover-growth group relative transition-transform duration-300 ease-out cursor-pointer inline-flex items-center justify-start gap-2 active:scale-95 outline-none ${rightPanelTab === "lessons" ? "h-full px-0.5 text-white hover:text-amber-400 bg-transparent border-none rounded-xl" : (isDarkMode && rightPanelTab === "chat" ? "h-9 px-3 rounded-full bg-[#0B1528]/90 hover:bg-slate-800 text-white hover:text-blue-400 shadow-none" : "h-full px-0.5 text-black hover:text-blue-600 bg-transparent border-none rounded-xl")}`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeLinecap="butt"
          strokeLinejoin="miter"
          className={`w-[22px] h-[22px] shrink-0 ${rightPanelTab === "lessons" ? (isNavMenuOpen ? "text-amber-400" : (isHamburgerHovered ? "text-amber-400" : "text-white")) : (isNavMenuOpen ? (isDarkMode && rightPanelTab === "chat" ? "text-blue-400" : "text-blue-600") : (isDarkMode && rightPanelTab === "chat" ? (isHamburgerHovered ? "text-blue-400" : "text-white") : (isHamburgerHovered ? "text-blue-600" : "text-black")))} transition-all duration-300 ease-out group-hover:scale-[1.04]`}
          style={{
            strokeWidth: (isHamburgerHovered || isNavMenuOpen) ? 3.2 : 2.2,
            stroke: (isHamburgerHovered || isNavMenuOpen) ? (rightPanelTab === "lessons" ? "#fbbf24" : (isDarkMode && rightPanelTab === "chat" ? "#60a5fa" : "#2563eb")) : undefined,
          }}
        >
          <line x1="3.5" y1="6" x2="20.5" y2="6" strokeLinecap="butt" className="transition-all duration-300 ease-out" />
          <line x1="3.5" y1="12" x2="20.5" y2="12" strokeLinecap="butt" className="transition-all duration-300 ease-out" />
          <line x1="3.5" y1="18" x2="20.5" y2="18" strokeLinecap="butt" className="transition-all duration-300 ease-out" />
        </svg>
        {cartCount > 0 && !isNavMenuOpen && (
          <span 
            style={{ fontFamily: "'Allerta', 'Allerta Sans', sans-serif" }}
            className="bg-black text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1 border border-white/30"
          >
            {cartCount}
          </span>
        )}
      </button>
      )}
    </div>

    {/* Center / Right: Active Class Header or Free Chat Toolbar */}
    {rightPanelTab === 'chat' ? (
      !isLiveVoiceActive && activeGuidedLesson && activeClassHeaderMeta ? (() => {
        const totalLessonSeconds = Math.max(60, (activeClassHeaderMeta.estimatedMinutes || 60) * 60);
        const elapsedLessonSeconds = Math.min(totalLessonSeconds, Math.max(0, lessonElapsedSeconds));
        const remainingLessonSeconds = Math.max(0, totalLessonSeconds - elapsedLessonSeconds);
        const timeProgressPct = totalLessonSeconds > 0
          ? Math.min(100, Math.round((elapsedLessonSeconds / totalLessonSeconds) * 100))
          : 0;
        const displayProgressPct = Math.min(
          100,
          Math.max(0, activeGuidedLesson.progressPercentage || 0, timeProgressPct)
        );
        return (
          <>
            {/* Class Header: Clickable Title Link + Progress Bar & Countdown Chronometer */}
            <div className="flex-1 min-w-0 flex items-start text-left select-none z-20 pt-0.5">
              <div className="flex-1 min-w-0 w-full">
                <button
                  type="button"
                  onClick={() => setIsViewingClassDescription((prev) => !prev)}
                  title={
                    isViewingClassDescription
                      ? (selectedLang === 'EN' ? 'Back to Conversation' : 'Volver a la Charla')
                      : (selectedLang === 'EN' ? 'View Class Description' : 'Ver Descripción de la Clase')
                  }
                  style={{ fontFamily: '"Raleway", sans-serif', fontWeight: 600 }}
                  className={`w-full text-left text-[19.5px] sm:text-[22px] leading-snug antialiased line-clamp-2 cursor-pointer transition-colors outline-none focus:outline-none ${
                    isDarkMode
                      ? (isViewingClassDescription ? 'text-blue-400' : 'text-white hover:text-blue-400')
                      : (isViewingClassDescription ? 'text-blue-600' : 'text-slate-900 hover:text-blue-600')
                  }`}
                >
                  {activeClassHeaderMeta.title}
                </button>

                {/* Progress Bar + Percentage + Countdown Chronometer directly under Title */}
                <div className="flex items-center gap-2.5 mt-2 w-full">
                  <div
                    className="flex-1 max-w-[230px] sm:max-w-[280px] h-1.5 sm:h-2 rounded-full overflow-hidden border-0 bg-[#9CA3AF]"
                    role="progressbar"
                    aria-valuenow={displayProgressPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    title={selectedLang === 'EN' ? `Class Progress: ${displayProgressPct}%` : `Progreso de la clase: ${displayProgressPct}%`}
                  >
                    <div
                      className={`h-full transition-all duration-500 rounded-full ${
                        displayProgressPct >= 100
                          ? (isDarkMode ? 'bg-emerald-400' : 'bg-emerald-500')
                          : 'bg-[#FFFF00]'
                      }`}
                      style={{ width: `${displayProgressPct}%` }}
                    />
                  </div>
                  <span className={`text-[11px] font-mono font-semibold shrink-0 ${
                    activeGuidedLesson.lastGrade
                      ? ((activeGuidedLesson.lastScore || 0) >= 70
                          ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700')
                          : (isDarkMode ? 'text-rose-400' : 'text-rose-600'))
                      : (isDarkMode ? 'text-slate-200' : 'text-slate-900')
                  }`}>
                    {activeGuidedLesson.lastGrade
                      ? `${activeGuidedLesson.lastGrade} (${activeGuidedLesson.lastScore}%)`
                      : `${displayProgressPct}%`}
                  </span>
                  <span className={`text-[10px] leading-none shrink-0 ${isDarkMode ? 'text-slate-500' : 'text-slate-600'}`}>·</span>
                  <span
                    title={selectedLang === "EN" ? "Time remaining" : "Tiempo restante"}
                    className={`font-mono text-xs sm:text-[13px] font-bold tabular-nums shrink-0 transition-colors ${
                      remainingLessonSeconds === 0
                        ? (isDarkMode ? "text-emerald-400" : "text-emerald-700")
                        : (isDarkMode ? "text-slate-200" : "text-slate-800")
                    }`}
                  >
                    {formatChronometer(remainingLessonSeconds)}
                  </span>
                </div>
              </div>
            </div>
          </>
        );
      })() : (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-auto select-none z-30">
          <div className={`flex items-center gap-2 sm:gap-2.5 transition-colors ${
            isDarkMode ? 'text-slate-400' : 'text-slate-600'
          }`}>
            {/* Digital Clock Digits */}
            <div 
              title={selectedLang === "EN" ? "Session duration" : "Duración de la sesión"}
              className={`font-mono text-xs sm:text-sm font-bold transition-colors flex items-center gap-1.5 ${
                isDarkMode ? "text-slate-300" : "text-slate-700"
              }`}
            >
              <span>{formatChronometer(hasClickedConnect ? secondsElapsed : 0)}</span>
            </div>
          </div>
        </div>
      )
    ) : null}

    {/* Right: Dark / Light Mode Toggle for Chat View */}
    {rightPanelTab === 'chat' && !isLiveVoiceActive && (
      <div className="flex items-center z-20 shrink-0 h-[26px] sm:h-[32px] md:h-[36px]">
        <button
          type="button"
          onClick={() => setIsDarkMode((prev) => !prev)}
          title={
            isDarkMode
              ? (selectedLang === 'EN' ? 'Switch to Light Mode' : 'Cambiar a Modo Claro')
              : (selectedLang === 'EN' ? 'Switch to Dark Mode' : 'Cambiar a Modo Oscuro')
          }
          aria-label={
            isDarkMode
              ? (selectedLang === 'EN' ? 'Switch to Light Mode' : 'Cambiar a Modo Claro')
              : (selectedLang === 'EN' ? 'Switch to Dark Mode' : 'Cambiar a Modo Oscuro')
          }
          className={`p-1.5 rounded-full transition-colors cursor-pointer active:scale-95 outline-none focus:outline-none ${
            isDarkMode
              ? 'text-white hover:text-blue-400'
              : 'text-slate-900 hover:text-blue-600'
          }`}
        >
          {isDarkMode ? (
            <Sun className="w-[23px] h-[23px] stroke-[2]" />
          ) : (
            <Moon className="w-[23px] h-[23px] stroke-[2]" />
          )}
        </button>
      </div>
    )}


    {/* Center: Civics 128 Submenu Navigation (Citizenship tab uses MI PERFIL-style connected folder tabs directly inside the page) */}
    {rightPanelTab === 'civics' && (
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center gap-1 sm:gap-2 text-neutral-500 flex-nowrap whitespace-nowrap z-20 max-w-[calc(100%-160px)] overflow-x-auto no-scrollbar">
        <button 
          onClick={() => {
            setCitizenshipMode('guide');
            setRightPanelTab('citizenship');
          }} 
          className="px-1.5 py-0.5 text-[11px] sm:text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer bg-transparent border-none shrink-0 text-neutral-600 hover:text-black"
        >
          {selectedLang === 'EN' ? 'GUIDE' : 'GUÍA'}
        </button>
        <ArrowRight className="w-3 h-3 text-neutral-400 stroke-[2.2] shrink-0" />
        <button 
          onClick={() => {
            setCitizenshipMode('bilingual');
            setRightPanelTab('citizenship');
          }} 
          className="px-1.5 py-0.5 text-[11px] sm:text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer bg-transparent border-none shrink-0 text-neutral-600 hover:text-black"
        >
          COMPRENDE
        </button>
        <ArrowRight className="w-3 h-3 text-neutral-400 stroke-[2.2] shrink-0" />
        <button 
          onClick={() => {
            setCitizenshipMode('english');
            setRightPanelTab('citizenship');
          }} 
          className="px-1.5 py-0.5 text-[11px] sm:text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer bg-transparent border-none shrink-0 text-neutral-600 hover:text-black"
        >
          PRACTICA
        </button>
        <ArrowRight className="w-3 h-3 text-neutral-400 stroke-[2.2] shrink-0" />
        <button 
          onClick={() => {
            setCitizenshipMode('exam');
            setRightPanelTab('citizenship');
            setIsLiveFullScreen(true);
          }} 
          className="px-1.5 py-0.5 text-[11px] sm:text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer bg-transparent border-none shrink-0 text-neutral-600 hover:text-black"
        >
          EXAMEN
        </button>
      </div>
    )}

    {/* Center: Top Header Title for Conversations Page */}
    {rightPanelTab === 'conversations' && (
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-auto select-none z-30">
        <span className="text-xs sm:text-sm font-bold tracking-wide text-slate-800 flex items-center gap-2 font-['Raleway']">
          <FolderOpen className="w-4 h-4 text-blue-600" />
          <span>{selectedLang === 'EN' ? 'Conversation Index' : 'Índice de Charlas'}</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold bg-slate-100 text-slate-600 border border-slate-200">
            {uniqueDeliberateChatsCount}
          </span>
        </span>
      </div>
    )}

    {/* Center: Top Header Title for Lessons Index */}
    {rightPanelTab === 'lessons' && (
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-auto select-none z-30">
        <span className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase font-['Raleway']">
          {selectedLang === 'EN' ? 'LESSON INDEX' : 'ÍNDICE DE LECCIONES'}
        </span>
      </div>
    )}

    {rightPanelTab === 'conversations' && (
      <button
        type="button"
        onClick={() => setRightPanelTab('chat')}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-950 bg-slate-100 hover:bg-slate-200/80 transition-all cursor-pointer active:scale-95 z-20"
      >
        <MessageSquare className="w-3.5 h-3.5 text-slate-700" />
        <span>{selectedLang === 'EN' ? 'Open Chat' : 'Abrir Chat'}</span>
      </button>
    )}

    {/* Center: Quick-Jump Profile Icons in Top Nav Bar (Mi Perfil / Roadmap) */}
    {rightPanelTab === 'roadmap' && (
      <div className="flex-1 flex items-center justify-center pr-6 z-20 min-w-0 h-[30px] sm:h-[36px] md:h-[40px]">
        <div className="flex items-center justify-center gap-[8px] sm:gap-[10px] flex-nowrap">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              scrollToProfileSection('voyager-analysis-progress-section');
            }}
            className="w-[38px] h-[38px] rounded-full bg-transparent text-black hover:bg-blue-600 hover:text-white flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 outline-none focus:outline-none"
            title={selectedLang === 'EN' ? 'Analysis & Lesson Progress' : 'Análisis y Progreso de Lecciones'}
            aria-label={selectedLang === 'EN' ? 'Analysis & Lesson Progress' : 'Análisis y Progreso de Lecciones'}
          >
            <PieChart className="w-[22px] h-[22px] text-current stroke-[2.2] group-hover:scale-110 transition-all" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              scrollToProfileSection('voyager-lessons-section');
            }}
            className="w-[38px] h-[38px] rounded-full bg-transparent text-black hover:bg-blue-600 hover:text-white flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 outline-none focus:outline-none"
            title={selectedLang === 'EN' ? 'Lessons & Scenarios Catalog' : 'Catálogo de Lecciones y Escenarios'}
            aria-label={selectedLang === 'EN' ? 'Lessons & Scenarios Catalog' : 'Catálogo de Lecciones y Escenarios'}
          >
            <BookOpen className="w-[22px] h-[22px] text-current stroke-[2.2] group-hover:scale-110 transition-all" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              scrollToProfileSection('voyager-messaging-section');
            }}
            className="w-[38px] h-[38px] rounded-full bg-transparent text-black hover:bg-blue-600 hover:text-white flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 relative outline-none focus:outline-none"
            title={selectedLang === 'EN' ? 'Voyager Messaging (below calendar)' : 'Mensajería Voyager (debajo del calendario)'}
            aria-label={selectedLang === 'EN' ? 'Voyager Messaging' : 'Mensajería Voyager'}
          >
            <Mail className="w-[22px] h-[22px] text-current stroke-[2.2] group-hover:scale-110 transition-all" />
            {roadmapMessagingUnreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-[11px] h-[11px] rounded-full bg-[#FF0000]" />
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              scrollToProfileSection('voyager-activity-calendar-section');
            }}
            className="w-[38px] h-[38px] rounded-full bg-transparent text-black hover:bg-blue-600 hover:text-white flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 outline-none focus:outline-none"
            title={selectedLang === 'EN' ? 'Activity Calendar' : 'Calendario de Actividades'}
            aria-label={selectedLang === 'EN' ? 'Activity Calendar' : 'Calendario de Actividades'}
          >
            <Calendar className="w-[22px] h-[22px] text-current stroke-[2.2] group-hover:scale-110 transition-all" />
          </button>
        </div>
      </div>
    )}

  {/* Minimalist Page-Based Navigation Area */}
  <NavigationDrawer
    isOpen={(isLoggedIn || rightPanelTab !== 'home') && isNavMenuOpen}
    onClose={() => setIsNavMenuOpen(false)}
    selectedLang={selectedLang}
    navView={navView}
    onNavigateView={setNavView}
    savedChats={savedChats}
    currentBookmarkedChatId={currentBookmarkedChatId}
    onLoadChat={handleLoadSavedChat}
    onRenameChat={handleRenameSavedChat}
    onDeleteChat={handleDeleteSavedChat}
    onStartLesson={handleStartLessonInChat}
    rightPanelTab={rightPanelTab}
    onSelectTab={(tabId, hash) => {
      if (tabId === 'citizenship' || tabId === 'civics') {
        setRightPanelTab('citizenship');
        if (hash) window.location.hash = hash;
        setHasInteracted(true);
      } else if (tabId === 'home') {
        setRightPanelTab('home');
        window.location.hash = '';
      } else if (tabId === 'chat') {
        setRightPanelTab('conversations');
        setIsLiveVoiceActive(false);
        if (hash) window.location.hash = hash;
        setHasInteracted(true);
      } else if (tabId === 'roadmap') {
        setRightPanelTab('roadmap');
        setRoadmapSubTab('welcome');
        setIsLiveVoiceActive(false);
        if (hash) window.location.hash = hash;
        setHasInteracted(true);
      } else {
        setRightPanelTab(tabId as any);
        setIsLiveVoiceActive(false);
        if (hash) window.location.hash = hash;
        setHasInteracted(true);
      }
      if (!isConnected) {
        connect(undefined, true);
      } else if (isPaused) {
        resume();
      }
      setIsNavMenuOpen(false);
    }}
    onOpenExploreCatalog={() => {
      setRightPanelTab('lessons');
      setRoadmapSubTab('welcome');
      setIsNavMenuOpen(false);
      setHasInteracted(true);
    }}
    authUser={authUser || auth.currentUser}
    userEmail={userEmail}
    visitorFullName={visitorFullName}
    userName={userName}
    cartCount={cartCount}
    onLoginClick={() => {
      setIsNavMenuOpen(false);
      setAuthIsRegister(false);
      setAuthModalMode('email');
    }}
    onLogoutClick={() => {
      setIsNavMenuOpen(false);
      handleLogout();
    }}
    onStartOnboardingDemo={handleStartOnboardingDemo}
  />
  </div>
  )}

   {/* Top header grade card moved inside RoadmapPanel scrollable flow */}


 {showReviewScreen ? (
 <div className="flex-1 flex flex-col justify-between p-6 animate-fade-in bg-zinc-950 tab-content-area">
 <div className="text-center mb-4">
 <span className="text-xs tracking-widest uppercase text-yellow-500 font-mono">PROGRESO</span>
 <h3 className="text-lg text-white font-bold uppercase tracking-wider mt-1">Estadísticas de tu Interacción</h3>
 </div>
 
 <div className="flex-1 flex justify-center items-center overflow-hidden">
 <div className="w-full max-w-[95%] md:max-w-[75%] transform scale-95 md:scale-75 origin-center my-auto">
 <ProgressDashboard 
 selectedLang={selectedLang}
 scores={scores}
 learnedWords={learnedWords}
 accentPatterns={accentPatterns}
 onAskVoyager={(text) => {
 setShowReviewScreen(false);
 setChatMessages([
 {
 id: 'welcome_1',
 sender: 'splash',
 text: translations[selectedLang].welcomeMsg,
 timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
 timeMs: Date.now()
 }
 ]);
 connectToGemini(text, false);
 }}
 />
 </div>
 </div>

 </div>
 ) : (
 <div className={`flex-grow h-full w-full flex flex-col overflow-hidden ${
   rightPanelTab === 'lessons'
     ? 'p-0'
     : rightPanelTab === 'home' && !isLoggedIn
       ? 'pt-[var(--voyager-panel-gutter)] px-[var(--voyager-panel-gutter)] pb-[var(--voyager-panel-gutter)]'
       : 'pt-1 px-[var(--voyager-panel-gutter)] pb-[var(--voyager-panel-gutter)]'
 } min-h-0 ${rightPanelTab === 'lessons' ? 'bg-[#000000]' : (rightPanelTab === 'chat' ? (isDarkMode ? 'bg-[#0F172A]' : 'bg-[#F7F3EC]') : 'bg-white')} transition-colors duration-300`}>
 {/* Old sub-header bar has been removed */}
          {(!hasInteracted && hasClickedConnect && rightPanelTab === 'home' && onboardingStep > 0) ? (
 <div className="flex-grow flex flex-col justify-center items-center overflow-y-auto p-4 md:p-6 tab-content-area h-full select-none">
 <div className="w-full max-w-2xl mx-auto flex flex-col justify-start p-2 sm:p-4 animate-fade-in">
 {authNotification && (
            <div className="w-full max-w-xl mx-auto px-2 sm:px-4 mb-4 z-10">
              {/auth\/|Error|error|blocked|failed|incorrect|unauthorized|registered/i.test(authNotification) ? (
                <AuthErrorNotification
                  error={authNotification}
                  onRetry={() => handleGoogleLogin()}
                  onClear={() => setAuthNotification(null)}
                  selectedLang={selectedLang}
                />
              ) : (
                <div className="py-1.5 px-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-semibold rounded-lg animate-fade-in flex items-center justify-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  {authNotification}
                </div>
              )}
            </div>
          )}

          {/* Main grid: Mascot on Left, Steps on Rig220ht */}
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 md:gap-10 items-center w-full">
 {/* Left: Mascot */}
 <div className="flex items-center justify-center w-full">
 <img 
 src={voyagerRobot || '/voyager_robot.png'} 
 alt="Voyager USA Mascot" 
 referrerPolicy="no-referrer"
 onError={(e) => {
   const target = e.currentTarget;
   if (!target.src.includes('voyager_robot.png')) {
     target.src = '/voyager_robot.png';
   } else if (!target.src.includes('lh3.googleusercontent.com')) {
     target.src = 'https://lh3.googleusercontent.com/d/1uCm4fqE6Qfxg1lm1FsCbo35fVQcI_E5k';
   }
 }}
 className="w-full max-w-[385px] md:max-w-[455px] object-contain animate-float-zero-g mix-blend-multiply" 
 />
 </div>

 {/* Right: Steps */}
 <div className="flex flex-col w-full text-left">
 {/* Header */}
 <div className="w-full mb-3 flex flex-col gap-1">
 <div className="flex items-center justify-between gap-4">
 <h2 style={{ fontFamily: "'Raleway', sans-serif" }} className="text-xl md:text-2xl font-bold text-[#1A365D] leading-tight flex-1">
 {getOnboardingStepTitle(onboardingStep, selectedLang)}
 </h2>
 </div>
 </div>

 {onboardingStep === 1 && (
  <div className="space-y-3 w-full">
  <div className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3 shadow-xs mb-2">
    <span className="text-xs text-slate-600 font-medium">
      {selectedLang === 'EN' ? 'Already have an account?' : '¿Ya tienes una cuenta?'}
    </span>
    <button
      onClick={handleGoogleLogin}
      type="button"
      className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 shadow-xs flex items-center gap-1.5 transition-all cursor-pointer select-none"
    >
      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
      </svg>
      {selectedLang === 'EN' ? 'Sign in with Google' : 'Iniciar sesión con Google'}
    </button>
  </div>
  <div className="space-y-0.5 w-full">
 {[
 { id: 'PROFESSIONAL', label: selectedLang === 'EN' ? 'Professional' : 'Profesional', icon: Briefcase },
 { id: 'ESTUDIO', label: selectedLang === 'EN' ? 'Student' : 'Estudiante', icon: BookOpen },
 { id: 'VIAJANTE', label: selectedLang === 'EN' ? 'Traveler' : 'Viajante', icon: Plane },
 { id: 'DOCENTES', label: selectedLang === 'EN' ? 'Teacher' : 'Docente', icon: Presentation }
 ].map((opt) => {
 const isSel = selectedGoal === opt.id;
 const IconComp = opt.icon;
 return (
 <div 
 key={opt.id}
 onClick={() => {
 if (isSel) {
 handleOnboardingNext();
 } else {
 setSelectedGoal(opt.id as any);
 }
 }}
 className={`group flex items-center gap-1.5 px-0 py-0.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
 isSel 
 ? 'bg-transparent' 
 : 'bg-transparent hover:translate-x-1'
 }`}
 >
 <div className="flex items-center gap-1.5">
 <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
 isSel ? 'bg-red-600 text-white shadow-xs scale-105' : 'bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white'
 }`}>
 <IconComp className="w-[17px] h-[17px] flex-shrink-0" />
 </div>
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[15px] tracking-wide transition-colors ${
 isSel ? 'text-neutral-900 font-extrabold' : 'text-neutral-700 font-semibold group-hover:text-[#1A365D]'
 }`}>
 {opt.label}
 </span>
 </div>
 </div>
 );
 })}
 </div>
 </div>
 )}

 {onboardingStep === 11 && (
 <div className="space-y-0.5 w-full">
 {[
 { id: 'CONSEGUIR_EMPLEO', label: selectedLang === 'EN' ? 'Get a Job' : 'Conseguir Empleo', icon: UserCheck },
 { id: 'COMUNICARME_TRABAJO', label: selectedLang === 'EN' ? 'Improve Communication' : 'Mejorar Comunicación', icon: MessageSquareText },
 { id: 'CRECER_PROFESIONAL', label: selectedLang === 'EN' ? 'Increase Salary' : 'Mejorar Salario', icon: Presentation }
 ].map((opt) => {
 const isSel = selectedProfSubGoal === opt.id;
 const IconComp = opt.icon;
 return (
 <div 
 key={opt.id}
 onClick={() => {
 if (isSel) {
 handleOnboardingNext();
 } else {
 setSelectedProfSubGoal(opt.id as any);
 }
 }}
 className={`group flex items-center gap-1.5 px-0 py-0.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
 isSel 
 ? 'bg-transparent' 
 : 'bg-transparent hover:translate-x-1'
 }`}
 >
 <div className="flex items-center gap-1.5">
 <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
 isSel ? 'bg-red-600 text-white shadow-xs scale-105' : 'bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white'
 }`}>
 <IconComp className="w-[17px] h-[17px] flex-shrink-0" />
 </div>
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[15px] tracking-wide transition-colors ${
 isSel ? 'text-neutral-900 font-extrabold' : 'text-neutral-700 font-semibold group-hover:text-[#1A365D]'
 }`}>
 {opt.label}
 </span>
 </div>
 </div>
 );
 })}
 </div>
 )}

 {onboardingStep === 112 && (
 <div className="space-y-0.5 w-full">
 {[
 { id: 'EMPRENDEDOR', label: selectedLang === 'EN' ? 'Entrepreneur' : 'Emprendedor', icon: Rocket },
 { id: 'GERENCIA', label: selectedLang === 'EN' ? 'Management' : 'Gerencia', icon: Briefcase },
 { id: 'MERCADEO', label: selectedLang === 'EN' ? 'Marketing' : 'Mercadeo', icon: Presentation },
 { id: 'VENTAS', label: selectedLang === 'EN' ? 'Sales' : 'Ventas', icon: ShoppingCart }
 ].map((opt) => {
 const isSel = selectedProfInterest === opt.id;
 const IconComp = opt.icon;
 return (
 <div 
 key={opt.id}
 onClick={() => {
 if (isSel) {
 handleOnboardingNext();
 } else {
 setSelectedProfInterest(opt.id as any);
 }
 }}
 className={`group flex items-center gap-1.5 px-0 py-0.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
 isSel 
 ? 'bg-transparent' 
 : 'bg-transparent hover:translate-x-1'
 }`}
 >
 <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
 isSel ? 'bg-red-600 text-white shadow-xs scale-105' : 'bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white'
 }`}>
 <IconComp className="w-[17px] h-[17px] flex-shrink-0" />
 </div>
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[15px] tracking-wide transition-colors ${
 isSel ? 'text-neutral-900 font-extrabold' : 'text-neutral-700 font-semibold group-hover:text-[#1A365D]'
 }`}>
 {opt.label}
 </span>
 </div>
 );
 })}
 </div>
 )}

 {onboardingStep === 13 && (
 <div className="space-y-0.5 w-full">
 {[
 { id: 'EXPLORAR', label: selectedLang === 'EN' ? 'Explore' : 'Explorar', icon: Plane },
 { id: 'AMISTAD', label: selectedLang === 'EN' ? 'Friendship' : 'Amistad', icon: User },
 { id: 'CULTURA', label: selectedLang === 'EN' ? 'Culture' : 'Cultura', icon: Languages }
 ].map((opt) => {
 const isSel = selectedViajanteSubGoal === opt.id;
 const IconComp = opt.icon;
 return (
 <div 
 key={opt.id}
 onClick={() => {
 if (isSel) {
 handleOnboardingNext();
 } else {
 setSelectedViajanteSubGoal(opt.id as any);
 }
 }}
 className={`group flex items-center gap-1.5 px-0 py-0.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
 isSel 
 ? 'bg-transparent' 
 : 'bg-transparent hover:translate-x-1'
 }`}
 >
 <div className="flex items-center gap-1.5">
 <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
 isSel ? 'bg-red-600 text-white shadow-xs scale-105' : 'bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white'
 }`}>
 <IconComp className="w-[17px] h-[17px] flex-shrink-0" />
 </div>
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[15px] tracking-wide transition-colors ${
 isSel ? 'text-neutral-900 font-extrabold' : 'text-neutral-700 font-semibold group-hover:text-[#1A365D]'
 }`}>
 {opt.label}
 </span>
 </div>
 </div>
 );
 })}
 </div>
 )}

 {onboardingStep === 14 && (
 <div className="space-y-0.5 w-full">
 {[
 { id: 'INDEPENDIENTE', label: selectedLang === 'EN' ? 'Independent' : 'Independiente', icon: User },
 { id: 'ACADEMIA', label: selectedLang === 'EN' ? 'Language Academy' : 'Academia de Idiomas', icon: Compass },
 { id: 'ESCUELA', label: selectedLang === 'EN' ? 'School, college, university' : 'Escuela, colegio, universidad', icon: Shield },
 { id: 'EMPRESA', label: selectedLang === 'EN' ? 'Company' : 'Empresa', icon: Briefcase }
 ].map((opt) => {
 const isSel = selectedDocenteProfile === opt.id;
 const IconComp = opt.icon;
 return (
 <div 
 key={opt.id}
 onClick={() => {
 if (isSel) {
 handleOnboardingNext();
 } else {
 setSelectedDocenteProfile(opt.id as any);
 }
 }}
 className={`group flex items-center px-0 py-0.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
 isSel 
 ? 'bg-transparent' 
 : 'bg-transparent hover:translate-x-1'
 }`}
 >
 <div className="flex items-center gap-1.5 min-w-0 flex-1">
 <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
 isSel ? 'bg-red-600 text-white shadow-xs scale-105' : 'bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white'
 }`}>
 <IconComp className="w-[17px] h-[17px] flex-shrink-0" />
 </div>
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[13px] sm:text-[14px] tracking-tight leading-tight transition-colors ${
 isSel ? 'text-neutral-900 font-extrabold' : 'text-neutral-700 font-semibold group-hover:text-[#1A365D]'
 }`}>
 {opt.label}
 </span>
 </div>
 </div>
 );
 })}
 </div>
 )}

  {onboardingStep === 142 && (
    <div className="space-y-0.5 w-full">
      {[
        { id: 'PERSONALMENTE', label: selectedLang === 'EN' ? 'In Person' : 'Personalmente', icon: User },
        { id: 'EN_LINEA', label: selectedLang === 'EN' ? 'Online' : 'En línea', icon: Globe },
        { id: 'HIBRIDO', label: selectedLang === 'EN' ? 'Hybrid System' : 'Sistema híbrido', icon: Sliders }
      ].map((opt) => {
 const isSel = selectedDocenteGoal === opt.id;
 const IconComp = opt.icon;
 return (
 <div 
 key={opt.id}
 onClick={() => {
 if (isSel) {
 handleOnboardingNext();
 } else {
 setSelectedDocenteGoal(opt.id as any);
 }
 }}
 className={`group flex items-center px-0 py-0.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
 isSel 
 ? 'bg-transparent' 
 : 'bg-transparent hover:translate-x-1'
 }`}
 >
 <div className="flex items-center gap-1.5">
 <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
 isSel ? 'bg-red-600 text-white shadow-xs scale-105' : 'bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white'
 }`}>
 <IconComp className="w-[17px] h-[17px] flex-shrink-0" />
 </div>
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[15px] tracking-wide transition-colors ${
 isSel ? 'text-neutral-900 font-extrabold' : 'text-neutral-700 font-semibold group-hover:text-[#1A365D]'
 }`}>
 {opt.label}
 </span>
 </div>
 </div>
 );
 })}
 </div>
 )}

 {onboardingStep === 12 && (
 <div className="space-y-0.5 w-full">
 {[
 { id: 'ELEMENTARY_SCHOOL', label: selectedLang === 'EN' ? 'Elementary School' : 'Escuela Primaria', icon: Sprout },
 { id: 'HIGH_SCHOOL', label: selectedLang === 'EN' ? 'High School' : 'Escuela Secundaria', icon: GraduationCap },
 { id: 'COLLEGE_UNIVERSITY', label: selectedLang === 'EN' ? 'College / University' : 'Universidad', icon: Award }
 ].map((opt) => {
 const isSel = selectedSchoolLevel === opt.id;
 const IconComp = opt.icon;
 return (
 <div 
 key={opt.id}
 onClick={() => {
 if (isSel) {
 handleOnboardingNext();
 } else {
 setSelectedSchoolLevel(opt.id as any);
 }
 }}
 className={`group flex items-center px-0 py-0.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
 isSel 
 ? 'bg-transparent' 
 : 'bg-transparent hover:translate-x-1'
 }`}
 >
 <div className="flex items-center gap-1.5">
 <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
 isSel ? 'bg-red-600 text-white shadow-xs scale-105' : 'bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white'
 }`}>
 <IconComp className="w-[17px] h-[17px] flex-shrink-0" />
 </div>
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[15px] tracking-wide transition-colors ${
 isSel ? 'text-neutral-900 font-extrabold' : 'text-neutral-700 font-semibold group-hover:text-[#1A365D]'
 }`}>
 {opt.label}
 </span>
 </div>
 </div>
 );
 })}
 </div>
 )}

 {onboardingStep === 122 && (
 <div className="space-y-0.5 w-full">
 {[
 { id: 'ACADEMIC_SUCCESS', label: selectedLang === 'EN' ? 'Better Grades' : 'Mejores calificaciones', icon: Check },
 { id: 'STUDY_ABROAD', label: selectedLang === 'EN' ? 'Study Abroad' : 'Estudiar en el Extranjero', icon: Plane },
 { id: 'IMPROVE_CONVERSATION', label: selectedLang === 'EN' ? 'Improve Conversation' : 'Mejorar Conversación', icon: MessageSquare },
          { id: 'GENERAL_KNOWLEDGE', label: selectedLang === 'EN' ? 'General Culture' : 'Cultura general', icon: Globe }
 ].map((opt) => {
 const isSel = selectedAcademicGoal === opt.id;
 const IconComp = opt.icon;
 return (
 <div 
 key={opt.id}
 onClick={() => {
 if (isSel) {
 handleOnboardingNext();
 } else {
 setSelectedAcademicGoal(opt.id as any);
 }
 }}
 className={`group flex items-center px-0 py-0.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
 isSel 
 ? 'bg-transparent' 
 : 'bg-transparent hover:translate-x-1'
 }`}
 >
 <div className="flex items-center gap-1.5">
 <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
 isSel ? 'bg-red-600 text-white shadow-xs scale-105' : 'bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white'
 }`}>
 <IconComp className="w-[17px] h-[17px] flex-shrink-0" />
 </div>
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[15px] tracking-wide transition-colors ${
 isSel ? 'text-neutral-900 font-extrabold' : 'text-neutral-700 font-semibold group-hover:text-[#1A365D]'
 }`}>
 {opt.label}
 </span>
 </div>
 </div>
 );
 })}
 </div>
 )}

      {onboardingStep === 2 && (
        <div className="space-y-0.5 w-full">
          {[
            { id: "BEGINNER", label: selectedLang === "EN" ? "Beginner" : "Principiante", letter: "A" },
            { id: "INTERMEDIATE", label: selectedLang === "EN" ? "Intermediate" : "Intermedio", letter: "B" },
            { id: "ADVANCED", label: selectedLang === "EN" ? "Advanced" : "Avanzado", letter: "C" },
            { id: "NOT_SURE", label: selectedLang === "EN" ? "I'm Not Sure" : "No Estoy Seguro", letter: "?" }
          ].map((opt) => {
            const isSel = selectedLevel === opt.id;
            return (
              <div 
                key={opt.id}
                onClick={() => {
                  if (isSel) {
                    handleOnboardingNext();
                  } else {
                    setSelectedLevel(opt.id as any);
                  }
                }}
                className={`group flex items-center px-0 py-0.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
                  isSel 
                    ? "bg-transparent" 
                    : "bg-transparent hover:translate-x-1"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
                    isSel ? "bg-red-600 text-white shadow-xs scale-105" : "bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white"
                  }`}>
                    <span className="text-[14px] font-bold leading-none">{opt.letter}</span>
                  </div>
                  <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[15px] tracking-wide transition-colors ${
                    isSel ? "text-neutral-900 font-extrabold" : "text-neutral-700 font-semibold group-hover:text-[#1A365D]"
                  }`}>
                    {opt.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

  {false && (
    <div className="flex flex-col items-start text-left w-full max-w-sm pt-0" style={{ fontFamily: "'Raleway', sans-serif" }}>

      {/* 3 Circular Action Buttons */}
      <div className="flex items-center gap-4 mb-4">
        {/* Google */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          title={selectedLang === 'EN' ? 'Continue with Google' : 'Continuar con Google'}
          className="w-12 h-12 rounded-full border-[2.5px] border-black bg-white hover:bg-neutral-50 flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-xs shrink-0"
        >
          <svg className="w-6 h-6" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
          </svg>
        </button>

        {/* Email */}
        <button
          type="button"
          onClick={() => setShowInlineEmailFields(!showInlineEmailFields)}
          title={selectedLang === 'EN' ? 'Sign in with Email' : 'Entrar con correo'}
          className={`w-12 h-12 rounded-full border-[2.5px] ${showInlineEmailFields ? 'border-[#1A365D] bg-neutral-100 ring-2 ring-[#1A365D]/20' : 'border-black bg-white'} hover:bg-neutral-50 flex items-center justify-center active:scale-95 transition-all cursor-pointer shadow-xs shrink-0`}
        >
          <svg className="w-6 h-6 text-[#1A365D]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>
          </svg>
        </button>

        {/* Guest */}
        <button
          type="button"
          onClick={handleGuestLogin}
          title={selectedLang === 'EN' ? 'Enter as Guest' : 'Continuar como Invitado'}
          className="w-12 h-12 rounded-full border-[2.5px] border-black bg-white hover:bg-neutral-50 flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-xs shrink-0"
        >
          <svg className="w-6 h-6 text-[#1A365D]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/>
          </svg>
        </button>
      </div>

      {/* Expandable Email Fields */}
      {showInlineEmailFields && (
        <div className="w-full space-y-3.5 pt-2 animate-fade-in border-t border-neutral-200">
          {/* Field 1 & 2: PRIMER NOMBRE & APELLIDO */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="text-left">
              <label className="block text-[11px] font-extrabold text-neutral-600 uppercase tracking-wider mb-1">
                {selectedLang === 'EN' ? 'FIRST NAME' : 'PRIMER NOMBRE'}
              </label>
              <input 
                type="text"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                placeholder={selectedLang === 'EN' ? 'e.g. Maria' : 'ej. María'}
                className="w-full px-4 py-2.5 rounded-full border-2 border-[#0D224A] bg-white text-neutral-800 font-bold text-sm focus:outline-none transition-all placeholder:text-neutral-400 placeholder:font-normal shadow-2xs"
              />
            </div>
            <div className="text-left">
              <label className="block text-[11px] font-extrabold text-neutral-600 uppercase tracking-wider mb-1">
                {selectedLang === 'EN' ? 'LAST NAME' : 'APELLIDO'}
              </label>
              <input 
                type="text"
                value={userLastName}
                onChange={(e) => setUserLastName(e.target.value)}
                placeholder={selectedLang === 'EN' ? 'e.g. Gonzalez' : 'ej. González'}
                className="w-full px-4 py-2.5 rounded-full border-2 border-[#0D224A] bg-white text-neutral-800 font-bold text-sm focus:outline-none transition-all placeholder:text-neutral-400 placeholder:font-normal shadow-2xs"
              />
            </div>
          </div>

          {/* Field 3: NOMBRE DE USUARIO */}
          <div className="text-left">
            <label className="block text-[11px] font-extrabold text-neutral-600 uppercase tracking-wider mb-1">
              {selectedLang === 'EN' ? 'USER NAME' : 'NOMBRE DE USUARIO'}
            </label>
            <input 
              type="text"
              value={userEmail}
              onChange={(e) => setUserEmail(e.target.value)}
              placeholder={selectedLang === 'EN' ? 'e.g. user_name' : 'ej. nombre_de_usuario'}
              className="w-full px-4 py-2.5 rounded-full border-2 border-[#0D224A] bg-white text-neutral-800 font-bold text-sm focus:outline-none transition-all placeholder:text-neutral-400 placeholder:font-normal shadow-2xs"
            />
          </div>

          {/* Field 4: CONTRASEÑA */}
          <div className="text-left">
            <label className="block text-[11px] font-extrabold text-neutral-600 uppercase tracking-wider mb-1">
              {selectedLang === 'EN' ? 'PASSWORD' : 'CONTRASEÑA'}
            </label>
            <div className="relative flex items-center">
              <input 
                type={showPassword ? 'text' : 'password'}
                value={userPassword}
                onChange={(e) => setUserPassword(e.target.value)}
                placeholder="● ● ● ● ● ● ● ●"
                className={`w-full px-4 py-2.5 rounded-full border-2 border-[#0D224A] bg-white text-neutral-800 font-bold focus:outline-none transition-all placeholder:text-neutral-400 placeholder:font-normal shadow-2xs ${
                  !showPassword ? 'text-lg tracking-widest' : 'text-sm'
                }`}
              />
            </div>

            {/* Info Icon & Toggle */}
            <div className="mt-1.5 px-1">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowPasswordInfo(!showPasswordInfo)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-500 hover:text-[#0D224A] transition-colors cursor-pointer select-none"
                >
                  <Info className="w-4 h-4 text-neutral-500" />
                  <span className="text-[11px]">{selectedLang === 'EN' ? 'Password requirements' : 'Requisitos de la clave'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-xs font-bold text-gray-500 hover:text-gray-800 transition-colors select-none cursor-pointer"
                >
                  {showPassword ? (selectedLang === 'EN' ? 'Hide' : 'Ocultar') : (selectedLang === 'EN' ? 'Show' : 'Ver')}
                </button>
              </div>

              {showPasswordInfo && (
                <div className="mt-2 p-3 bg-neutral-50 border border-neutral-200/90 rounded-xl animate-fade-in text-left shadow-2xs">
                  <p className="text-[12px] font-bold text-neutral-800 mb-1.5">
                    {selectedLang === 'EN' ? 'Password requirements:' : 'Requisitos de la clave:'}
                  </p>
                  <ul className="space-y-1.5 text-[11px] text-neutral-600 font-medium">
                    <li className="flex items-center gap-2">
                      <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        userPassword.length >= 8 ? 'bg-emerald-100 text-emerald-600' : 'bg-gray-200'
                      }`}>
                        {userPassword.length >= 8 ? (
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-500" />
                        )}
                      </span>
                      <span>{selectedLang === 'EN' ? 'At least 8 characters' : 'Mínimo 8 caracteres'}</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        /\d/.test(userPassword) ? 'bg-emerald-100 text-emerald-600' : 'bg-gray-200'
                      }`}>
                        {/\d/.test(userPassword) ? (
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-500" />
                        )}
                      </span>
                      <span>{selectedLang === 'EN' ? 'At least one number' : 'Al menos un número'}</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        /[A-Z]/.test(userPassword) ? 'bg-emerald-100 text-emerald-600' : 'bg-gray-200'
                      }`}>
                        {/[A-Z]/.test(userPassword) ? (
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-500" />
                        )}
                      </span>
                      <span>{selectedLang === 'EN' ? 'At least one uppercase letter' : 'Al menos una letra mayúscula'}</span>
                    </li>
                  </ul>
                </div>
              )}
            </div>
          </div>

          {/* Button: Continuar con E-mail */}
          <div className="pt-1">
            {(() => {
              const isFormFilled = userName.trim() !== '' && userLastName.trim() !== '' && userEmail.trim() !== '' && userPassword.trim() !== '';
              return (
                <button
                  type="button"
                  onClick={handleOnboardingNext}
                  disabled={!isFormFilled}
                  className={`w-full py-2.5 px-4 rounded-full border-2 border-[#0D224A] bg-white text-neutral-800 font-bold text-sm flex items-center justify-center gap-2.5 transition-all duration-200 shadow-2xs ${
                    isFormFilled
                      ? 'hover:bg-neutral-50 active:scale-[0.98] cursor-pointer'
                      : 'opacity-50 cursor-not-allowed'
                  }`}
                >
                  <svg className="w-5 h-5 shrink-0 rounded-full shadow-2xs overflow-hidden" viewBox="0 0 36 36">
                    <path fill="#ED1C24" d="M36 27a9 9 0 0 1-9 9H9a9 9 0 0 1-9-9v-4h36v4z"/>
                    <path fill="#FFF" d="M0 23h36v-3H0v3zm0-6h36v-3H0v3zm0-6h36V8H0v3z"/>
                    <path fill="#ED1C24" d="M0 20h36v-3H0v3zm0-6h36v-3H0v3z"/>
                    <path fill="#00205B" d="M0 9a9 9 0 0 1 9-9h9v18H0V9z"/>
                    <path fill="#FFF" d="M13.5 14.25l.882 2.715h2.855l-2.31 1.678.882 2.715-2.309-1.678-2.309 1.678.882-2.715-2.31-1.678h2.855zM4.5 14.25l.882 2.715h2.855l-2.31 1.678.882 2.715-2.309-1.678-2.309 1.678.882-2.715-2.31-1.678h2.855zM13.5 5.25l.882 2.715h2.855l-2.31 1.678.882 2.715-2.309-1.678-2.309 1.678.882-2.715-2.31-1.678h2.855zM4.5 5.25l.882 2.715h2.855l-2.31 1.678.882 2.715-2.309-1.678-2.309 1.678.882-2.715-2.31-1.678h2.855zM9 9.75l.882 2.715h2.855l-2.31 1.678.882 2.715-2.309-1.678-2.309 1.678.882-2.715-2.31-1.678h2.855z"/>
                  </svg>
                  <span>{selectedLang === 'EN' ? 'Continue with Email' : 'Continuar con Correo'}</span>
                </button>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  )}

 {onboardingStep === 3 && (
 <div className="space-y-1 w-full">
 {modeDetails.map((mode) => {
 const name = selectedLang === 'EN' ? mode.nameEn : mode.nameEs;
 const desc = selectedLang === 'EN' ? mode.descEn : mode.descEs;
 const effectiveMode = currentModeObj.id;
 const isSel = effectiveMode === mode.id;

 return (
 <div 
 key={mode.id}
 onClick={() => handleModeSelection(mode.id as ConversationMode)}
 className={`group flex items-center px-0 py-1.5 rounded-xl transition-all duration-200 cursor-pointer select-none w-full ${
 isSel 
 ? 'bg-transparent' 
 : 'bg-transparent hover:translate-x-1'
 }`}
 >
 <div className="flex items-start gap-3 flex-1 min-w-0">
 <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-200 mt-0.5 ${
 isSel ? 'bg-red-600 text-white shadow-xs scale-105' : 'bg-transparent text-neutral-500 group-hover:bg-[#1A365D] group-hover:text-white'
 }`}>
 {(() => {
   const ModeItemIcon = mode.id === 'BILINGUAL' ? Sparkles :
                        mode.id === 'ADAPTIVE' ? Zap :
                        mode.id === 'AMERICAN_ENGLISH' ? Compass :
                        mode.id === 'LIVE_TRANSLATOR' ? Languages : EspIcon;
   return <ModeItemIcon className="w-[17px] h-[17px] flex-shrink-0" />;
 })()}
 </div>
 <div className="flex-1 min-w-0">
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-xs tracking-wide block leading-tight ${
 isSel ? 'text-neutral-900 font-extrabold' : 'text-neutral-700 font-semibold group-hover:text-[#1A365D]'
 }`}>
 {name}
 </span>
 <p className={`text-[10px] mt-0.5 leading-snug font-normal ${
 isSel ? 'text-neutral-600 font-medium' : 'text-neutral-500'
 }`}>
 {desc}
 </p>
 </div>
 </div>
 </div>
 );
 })}
 </div>
 )}

  {onboardingStep > 0 && onboardingStep !== 4 && (
 <div className="w-full mt-6 select-none animate-fade-in flex items-center gap-4">
 {/* Left Arrow (Back) */}
 <button
 onClick={handleOnboardingBack}
 title={selectedLang === 'EN' ? 'Back' : 'Volver'}
 className="text-black/40 hover:text-black hover:scale-110 active:scale-95 transition-all duration-300 cursor-pointer bg-transparent flex-shrink-0 flex items-center justify-center p-1.5"
 >
 <ArrowLeft className="w-6 h-6 stroke-[2.5]" />
 </button>

 {/* Progress bar and clickable circles */}
 <div className="relative flex-1 py-4">
 <div className="absolute top-1/2 left-[11px] right-[11px] h-[3px] -translate-y-1/2">
 <div className="w-full h-full bg-[#1A365D]/15 rounded-full" />
 <div 
 className="absolute top-0 left-0 h-full bg-[#1A365D] rounded-full transition-all duration-300" 
 style={{ 
 width: `${((currentStepIdx - 1) / (totalOnboardingSteps - 1)) * 100}%` 
 }} 
 />
 </div>
 <div className="relative flex justify-between items-center w-full z-10">
 {Array.from({ length: totalOnboardingSteps }).map((_, i) => {
 const stepNum = i + 1;
 const isSelected = stepNum === currentStepIdx;
 return (
 <div 
 key={i} 
 onClick={() => handleJumpToStep(stepNum)}
 className={`w-5.5 h-5.5 rounded-full flex items-center justify-center transition-all duration-300 cursor-pointer hover:scale-110 active:scale-95 ${
 isSelected ? 'bg-[#1A365D] scale-105 shadow-md' : 'bg-[#EAEAEA] text-black/50'
 }`}
 >
 <span style={{ fontFamily: "'Raleway', sans-serif" }} className={`text-[10px] font-extrabold ${isSelected ? 'text-white' : 'text-black/60'}`}>
 {stepNum}
 </span>
 </div>
 );
 })}
 </div>
 </div>

 {/* Right Arrow (Next) */}
 {(() => {
 const getIsNextActive = () => {
 switch (onboardingStep) {
 case 1:
 return selectedGoal !== null;
 case 11:
 return selectedProfSubGoal !== null;
 case 112:
 return selectedProfInterest !== null;
 case 12:
 return selectedSchoolLevel !== null;
 case 122:
 return selectedAcademicGoal !== null;
 case 13:
 return selectedViajanteSubGoal !== null;
 case 14:
 return selectedDocenteProfile !== null;
 case 142:
 return selectedDocenteGoal !== null;
 case 2:
 return selectedLevel !== null;
 case 4:
 return userName.trim() !== '' && userLastName.trim() !== '' && userEmail.trim() !== '' && userPassword.trim() !== '';
 default:
 return true;
 }
 };
 const isNextActive = getIsNextActive();
 return (
 <button
 onClick={handleOnboardingNext}
 disabled={!isNextActive}
 title={nextTitle}
 className={`${isNextActive ? 'text-red-600 hover:text-red-700 hover:scale-110 animate-bounce-horizontal' : 'text-black/20 cursor-not-allowed'} active:scale-95 transition-all duration-300 bg-transparent flex-shrink-0 flex items-center justify-center p-1.5`}
 >
 <PointingHandIcon className="w-10 h-5" />
 </button>
 );
 })()}
 </div>
 )}

  {/* Questionnaire options: Saltar cuestionario */}
  {onboardingStep > 0 && (
    <div className="w-full text-left px-3 mt-3">
      <button
        type="button"
        onClick={() => {
          handleCompleteOnboarding();
        }}
        style={{ fontFamily: "'Raleway', sans-serif" }}
        className="text-[14px] font-semibold text-neutral-700 hover:text-[#0D224A] cursor-pointer transition-colors tracking-wide select-none inline-block py-0.5 text-left"
      >
        {selectedLang === 'EN' ? 'Skip questionnaire' : 'Saltar cuestionario'}
      </button>
    </div>
  )}
 </div>
 </div>
 </div>
 </div>
          ) : rightPanelTab === 'home' ? (() => {
            const hasLiveHomeVoyagerReply = chatMessages.some(
              msg =>
                msg.tab === 'home' &&
                msg.id !== 'welcome_home' &&
                (msg.sender === 'voyager' || msg.sender === 'splash') &&
                Boolean(msg.text?.trim())
            );
            const rawHomeMsgs = chatMessages.filter(msg => {
              if (msg.tab !== 'home') return false;
              if ((hasLiveHomeVoyagerReply || welcomeQuestionnaire.active) && msg.id === 'welcome_home') return false;
              if (msg.sender === 'system' && !msg.text.includes('⚠️') && !msg.text.includes('🔴')) return false;
              if (msg.sender === 'user' && msg.text.startsWith('[')) return false;
              const textWithoutForeign = msg.text.replace(/[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef\s\d\p{P}]+/gu, '').trim();
              if (!textWithoutForeign && msg.text.trim()) return false;
              return true;
            });

            const normalizeGreetingForDedup = (value: string) =>
              value
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[^a-z0-9\s]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();

            const isOfficialOnboardingIntro = (norm: string) =>
              (norm.startsWith('yo soy usa voyager') ||
                norm.startsWith('soy usa voyager') ||
                norm.startsWith('soy voyager') ||
                norm.startsWith('hola soy voyager') ||
                norm.startsWith('hola yo soy usa voyager')) &&
              (norm.includes('pasaporte al ingles') ||
                norm.includes('confirmar nombre') ||
                norm.includes('confirma tu nombre') ||
                norm.includes('confirma nombre') ||
                norm.includes('casillas de abajo') ||
                norm.includes('nombre completo'));

            const groupedHomeMsgs: Array<ChatMessage & { mergedIds: string[] }> = [];
            let seenOfficialIntro = false;
            for (const msg of rawHomeMsgs) {
              const isUserMsg = msg.sender === 'user';
              const isSystemMsg = msg.sender === 'system';
              const isPauseCard = Boolean(msg.isInactivityPause || msg.isUnexpectedDisconnect);
              const normalizedMsgText = !isUserMsg && !isSystemMsg && !isPauseCard
                ? normalizeGreetingForDedup(msg.text || '')
                : '';
              const isIntroMsg = Boolean(normalizedMsgText && isOfficialOnboardingIntro(normalizedMsgText));
              if (isIntroMsg && seenOfficialIntro) {
                continue;
              }
              if (isIntroMsg) {
                seenOfficialIntro = true;
              }
              const canonicalizedMsg = isIntroMsg
                ? { ...msg, text: OFFICIAL_WELCOME_MESSAGE_ES }
                : msg;
              const prev = groupedHomeMsgs[groupedHomeMsgs.length - 1];
              const canMergeIntoPrev =
                !isUserMsg &&
                !isSystemMsg &&
                !isPauseCard &&
                !canonicalizedMsg.isEvaluation &&
                Boolean(prev) &&
                prev.sender !== 'user' &&
                prev.sender !== 'system' &&
                !prev.isInactivityPause &&
                !prev.isUnexpectedDisconnect &&
                !prev.isEvaluation;

              if (canMergeIntoPrev && prev) {
                const prevText = (prev.text || '').trim();
                const nextText = (canonicalizedMsg.text || '').trim();
                const normPrev = normalizeGreetingForDedup(prevText);
                const normNext = normalizeGreetingForDedup(nextText);
                const sameOpeningGreeting =
                  normPrev.length >= 20 &&
                  normNext.length >= 20 &&
                  (normNext.includes(normPrev) ||
                    normPrev.includes(normNext) ||
                    (isOfficialOnboardingIntro(normPrev) && isOfficialOnboardingIntro(normNext)) ||
                    (normPrev.startsWith('yo soy usa voyager') && normNext.startsWith('yo soy usa voyager')) ||
                    (normPrev.startsWith('soy voyager') && normNext.startsWith('soy voyager')) ||
                    (normPrev.startsWith('hola soy voyager') && normNext.startsWith('hola soy voyager')));

                if (sameOpeningGreeting) {
                  prev.text = isOfficialOnboardingIntro(normPrev) || isOfficialOnboardingIntro(normNext)
                    ? OFFICIAL_WELCOME_MESSAGE_ES
                    : nextText.length >= prevText.length
                      ? nextText
                      : prevText;
                } else if (nextText && !prevText.includes(nextText)) {
                  prev.text = prevText ? `${prevText}\n\n${nextText}` : nextText;
                }
                prev.mergedIds.push(canonicalizedMsg.id);
              } else {
                groupedHomeMsgs.push({ ...canonicalizedMsg, mergedIds: [canonicalizedMsg.id] });
              }
            }

            const hasConversationStarted = groupedHomeMsgs.length > 1 || welcomeQuestionnaire.active;

            return (
              <div className="flex-1 h-full min-h-0 flex flex-col items-center justify-between text-center px-2 sm:px-4 pt-1 pb-2 sm:pb-3 md:pb-3 animate-fade-in relative w-full overflow-hidden bg-white">
                {authNotification && (
                  <div className="w-full max-w-xl px-2 sm:px-4 pt-1 sm:pt-2 z-20 absolute top-2 left-1/2 -translate-x-1/2">
                    {/auth\/|Error|error|blocked|failed|incorrect|unauthorized|registered/i.test(authNotification) ? (
                      <AuthErrorNotification
                        error={authNotification}
                        onRetry={() => handleGoogleLogin()}
                        onClear={() => setAuthNotification(null)}
                        selectedLang={selectedLang}
                      />
                    ) : (
                      <div className="py-1.5 px-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-semibold rounded-lg animate-fade-in flex items-center justify-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        {authNotification}
                      </div>
                    )}
                  </div>
                )}

                {/* TOP / FLUSH LEFT: Voyager Mascot (hidden when moved inside active onboarding index card) */}
                {!welcomeQuestionnaire.active && (
                  <div className={`w-full flex flex-col items-start justify-start px-1 sm:px-2 shrink-0 z-10 pointer-events-none transition-all duration-300 ${hasConversationStarted ? 'pt-0.5 pb-0' : 'flex-1 min-h-0 py-2 justify-center'}`}>
                    <img
                      src={voyagerRobot || '/voyager_robot.png'}
                      alt="Voyager USA Mascot"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (!target.src.includes('voyager_robot.png')) {
                          target.src = '/voyager_robot.png';
                        } else if (!target.src.includes('lh3.googleusercontent.com')) {
                          target.src = 'https://lh3.googleusercontent.com/d/1uCm4fqE6Qfxg1lm1FsCbo35fVQcI_E5k';
                        }
                      }}
                      onClick={() => {
                        if (!isConnected) {
                          voyagerVoice.silenceAll();
                          stopPlayback();
                          connect(undefined, true, isLoggedIn ? selectedLang : 'ES');
                        } else if (isPausedRef.current) {
                          isPausedRef.current = false;
                          resume();
                        } else {
                          isPausedRef.current = true;
                          voyagerVoice.silenceAll();
                          stopPlayback();
                          pause();
                        }
                      }}
                      title={selectedLang === 'EN' ? 'Click to talk with Voyager' : 'Haz clic para hablar con Voyager'}
                      className={`object-contain animate-float-zero-g select-none transition-all duration-300 pointer-events-auto cursor-pointer hover:scale-105 active:scale-95 ${
                        hasConversationStarted
                          ? 'w-[108px] h-[108px] sm:w-[124px] sm:h-[124px] md:w-[138px] md:h-[138px] max-h-[18vh]'
                          : 'w-[188px] h-[188px] sm:w-[221px] sm:h-[221px] md:w-[251px] md:h-[251px] max-w-[62%] max-h-[32vh]'
                      }`}
                    />
                  </div>
                )}

                {/* MIDDLE: Demo CHARLA Conversation Transcript */}
                <div
                  className={`relative w-full flex flex-col overflow-hidden ${
                    hasConversationStarted
                      ? welcomeQuestionnaire.active
                        ? 'flex-1 min-h-0'
                        : 'flex-1 min-h-0 -mt-7 sm:-mt-9'
                      : 'max-h-[30%] shrink-0'
                  }`}
                >
                  <div
                    data-testid="home-demo-charla"
                    className="w-full flex-1 min-h-0 overflow-y-auto px-1 sm:px-2 pt-3 sm:pt-4 pb-3 flex flex-col gap-2.5 text-left"
                  >
                  {groupedHomeMsgs.map((msg, index) => {
                    const isUser = msg.sender === 'user';
                    const rawText = getTranslatedMessageText(msg, selectedLang);
                    const cleanedText = rawText
                      .replace(/\[?SWITCH[-_ ]?LANG:?\s*[A-Z]*\]?/gi, '')
                      .replace(/\(?switch[-_ ]?lang\)?/gi, '')
                      .replace(/[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]+/g, '')
                      .trim();
                    if (!cleanedText) return null;

                    return (
                      <div
                        key={`${msg.id || 'home-msg'}-${index}`}
                        data-testid={isUser ? 'home-demo-student-msg' : 'home-demo-voyager-msg'}
                        className={`flex items-start ${isUser ? 'justify-end' : 'justify-start'} gap-2.5 animate-fade-in`}
                      >
                        <div className={`${isUser ? 'max-w-[85%] items-end' : 'w-full max-w-[96%] items-start'} flex flex-col`}>
                          <div className={`flex ${isUser ? 'items-start justify-end' : 'items-start justify-start'} gap-2.5 w-full`}>
                            {!isUser && (
                              <div
                                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#D9A830] flex items-center justify-center shrink-0 shadow-none mt-0.5"
                                title="USA Voyager"
                              >
                                <Bot className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-black stroke-[2.2]" />
                              </div>
                            )}
                            <div className="flex-1 flex flex-col items-start">
                              <div
                                style={{ fontFamily: '"Raleway", sans-serif', fontWeight: 400, fontSize: '11pt' }}
                                className={`whitespace-pre-line leading-snug text-[11pt] transition-all ${
                                  isUser
                                    ? 'rounded-[20px] px-3.5 py-2.5 bg-[#F3F4F6] text-slate-900 text-right border-0 shadow-none self-end'
                                    : 'bg-transparent border-0 shadow-none py-0.5 text-slate-800 text-left w-full'
                                }`}
                              >
                                {cleanedText}
                              </div>
                              {(msg.isInactivityPause || msg.isUnexpectedDisconnect) &&
                                (isInactivityPaused || isUnexpectedlyDisconnected) &&
                                !isConnected &&
                                index === groupedHomeMsgs.length - 1 && (
                                  <div className="mt-2.5 flex items-center">
                                    <button
                                      type="button"
                                      data-testid="resume-conversation-btn"
                                      disabled={isResumingFromInactivity}
                                      onClick={handleContinueConversation}
                                      className="inline-flex items-center gap-2 bg-transparent border-0 p-0 hover:opacity-80 active:scale-[0.98] disabled:opacity-65 text-slate-900 text-sm font-semibold transition-opacity cursor-pointer shadow-none"
                                    >
                                      <AlertTriangle className="w-[18px] h-[18px] text-[#D9A830] shrink-0" strokeWidth={2.3} aria-hidden="true" />
                                      <span>
                                        {isResumingFromInactivity
                                          ? ((isLoggedIn ? selectedLang : 'ES') === 'EN' ? 'Connecting...' : 'Conectando...')
                                          : ((isLoggedIn ? selectedLang : 'ES') === 'EN' ? RESUME_CONVERSATION_LABEL_EN : RESUME_CONVERSATION_LABEL_ES)}
                                      </span>
                                    </button>
                                  </div>
                                )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {welcomeQuestionnaire.active ? (
                    <div className="pt-1 pb-2 w-full">
                      <WelcomeQuestionnaireCard
                        state={welcomeQuestionnaire}
                        selectedLang={isLoggedIn ? selectedLang : 'ES'}
                        isDarkMode={false}
                        isSaving={isSavingWelcomeQuestionnaire}
                        robotSrc={voyagerRobot || '/voyager_robot.png'}
                        onUserActivity={recordGenuineActivity}
                        onRobotClick={() => {
                          if (!isConnected) {
                            voyagerVoice.silenceAll();
                            stopPlayback();
                            connect(undefined, true, isLoggedIn ? selectedLang : 'ES');
                          } else if (isPausedRef.current) {
                            isPausedRef.current = false;
                            resume();
                          } else {
                            isPausedRef.current = true;
                            voyagerVoice.silenceAll();
                            stopPlayback();
                            pause();
                          }
                        }}
                        onConfirmName={handleQuestionnaireConfirmName}
                        onConfirmAge={handleQuestionnaireConfirmAge}
                        onParentalAdultPresent={handleQuestionnaireParentalAdultPresent}
                        onPauseParentalAuthorization={handleQuestionnairePauseParentalAuth}
                        onSubmitParentalAuthorization={handleQuestionnaireSubmitParentalAuth}
                        onOpenPrivacyPolicy={() => setActivePolicyModal('privacy')}
                        onOpenTermsOfService={() => setActivePolicyModal('terms')}
                        onConfirmCountry={handleQuestionnaireConfirmCountry}
                        onConfirmInterests={handleQuestionnaireConfirmInterests}
                        onConfirmWeeklyTime={handleQuestionnaireConfirmWeeklyTime}
                        onConfirmSchedule={handleQuestionnaireConfirmSchedule}
                        onConfirmTeacherReferral={handleQuestionnaireConfirmTeacherReferral}
                        onSelectOption={handleQuestionnaireSelectOption}
                        onEditStep={handleQuestionnaireEditStep}
                        onApproveAndSaveAll={handleQuestionnaireApproveAndSaveAll}
                        onRejectSaveAll={handleQuestionnaireRejectSaveAll}
                        onRestartDemo={handleStartOnboardingDemo}
                        onExitDemo={handleExitOnboardingDemo}
                        onOpenProfile={() => {
                          setRoadmapSubTab('welcome');
                          setRightPanelTab('roadmap');
                        }}
                        voyagerSelectedIndicator={voyagerSelectedIndicator}
                      />
                    </div>
                  ) : (
                    <div className="pl-9 sm:pl-10 pt-1">
                      <button
                        type="button"
                        data-testid="home-start-onboarding-demo-btn"
                        onClick={handleStartOnboardingDemo}
                        style={{ fontFamily: '"Raleway", sans-serif' }}
                        className="text-[13px] font-medium text-[#0D224A] hover:text-black underline underline-offset-4 transition-colors cursor-pointer"
                      >
                        {isLoggedIn && selectedLang === 'EN'
                          ? 'Start welcome questionnaire demo →'
                          : 'Probar demo del cuestionario de bienvenida →'}
                      </button>
                    </div>
                  )}
                  <div ref={homeChatEndRef} />
                  </div>
                </div>

                {/* BOTTOM: 1pt Solid Black Divider + Policy Footer Links (Aligned to baseline of Passport ENTRADA) */}
                <div
                  data-testid="home-policy-footer"
                  className="shrink-0 z-10 w-full flex flex-col items-center pointer-events-auto"
                >
                  <div
                    data-testid="home-footer-divider"
                    className="w-full border-t-[1pt] border-black mb-3 sm:mb-3.5"
                  />
                  <div className="flex flex-wrap items-end justify-center gap-6 sm:gap-8 text-xs sm:text-[13px] leading-none font-sans font-medium text-neutral-700 select-none max-w-full">
                    {/* Copyright Button */}
                    <button
                      type="button"
                      onClick={() => setActivePolicyModal('copyright')}
                      className="inline-flex items-end gap-1.5 sm:gap-2 leading-none text-neutral-700 hover:text-black transition-colors duration-200 cursor-pointer whitespace-nowrap group"
                      title={selectedLang === 'EN' ? 'Copyright' : 'Derechos'}
                    >
                      <Copyright className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-neutral-700 group-hover:text-black stroke-[2] shrink-0" />
                      <span className="leading-none">{selectedLang === 'EN' ? 'Copyright' : 'Derechos'}</span>
                    </button>

                    {/* Privacy Button */}
                    <button
                      type="button"
                      onClick={() => setActivePolicyModal('privacy')}
                      className="inline-flex items-end gap-1.5 sm:gap-2 leading-none text-neutral-700 hover:text-black transition-colors duration-200 cursor-pointer whitespace-nowrap group"
                      title={selectedLang === 'EN' ? 'Privacy' : 'Privacidad'}
                    >
                      <Shield className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-neutral-700 group-hover:text-black stroke-[2] shrink-0" />
                      <span className="leading-none">{selectedLang === 'EN' ? 'Privacy' : 'Privacidad'}</span>
                    </button>

                    {/* Terms Button */}
                    <button
                      type="button"
                      onClick={() => setActivePolicyModal('terms')}
                      className="inline-flex items-end gap-1.5 sm:gap-2 leading-none text-neutral-700 hover:text-black transition-colors duration-200 cursor-pointer whitespace-nowrap group"
                      title={selectedLang === 'EN' ? 'Terms' : 'Términos'}
                    >
                      <FileText className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-neutral-700 group-hover:text-black stroke-[2] shrink-0" />
                      <span className="leading-none">{selectedLang === 'EN' ? 'Terms' : 'Términos'}</span>
                    </button>

                    {/* Contact Button */}
                    <button
                      type="button"
                      onClick={() => setActivePolicyModal('contact')}
                      className="inline-flex items-end gap-1.5 sm:gap-2 leading-none text-neutral-700 hover:text-black transition-colors duration-200 cursor-pointer whitespace-nowrap group"
                      title={selectedLang === 'EN' ? 'Contact' : 'Contacto'}
                    >
                      <Mail className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-neutral-700 group-hover:text-black stroke-[2] shrink-0" />
                      <span className="leading-none">{selectedLang === 'EN' ? 'Contact' : 'Contacto'}</span>
                    </button>

                    {/* About Us / Nosotros Button */}
                    <button
                      type="button"
                      data-testid="home-footer-nosotros-btn"
                      onClick={() => setActivePolicyModal('about')}
                      className="inline-flex items-end gap-1.5 sm:gap-2 leading-none text-neutral-700 hover:text-black transition-colors duration-200 cursor-pointer whitespace-nowrap group"
                      title={selectedLang === 'EN' ? 'About Us' : 'Nosotros'}
                    >
                      <Info className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-neutral-700 group-hover:text-black stroke-[2] shrink-0" />
                      <span className="leading-none">{selectedLang === 'EN' ? 'About Us' : 'Nosotros'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })()
          : rightPanelTab === 'chat' ? (
 <div className={`flex-grow flex flex-col overflow-hidden h-full ${isDarkMode ? 'bg-[#0F172A]' : 'bg-[#F7F3EC]'} transition-colors duration-300`}>

  {/* Loaded Bookmarked Free-Chat Header (non-lesson chats only) */}
  {!isLiveVoiceActive && !activeGuidedLesson && currentBookmarkedChatId && (
    <div className="shrink-0 z-30 px-3 sm:px-4 pt-2 pb-2.5 select-none transition-colors">
        <div className="rounded-2xl bg-[#EEF0F3] border border-slate-300/80 px-3.5 sm:px-4 py-2.5 text-slate-900">
          <div className="flex items-start justify-between gap-2.5 text-left">
            <div className="flex-1 min-w-0">
              <h2
                style={{ fontFamily: '"Raleway", sans-serif', fontWeight: 600 }}
                className="text-[15.5px] sm:text-[17px] leading-tight font-semibold tracking-tight truncate text-slate-900"
              >
                {savedChats.find(c => c.id === currentBookmarkedChatId)?.title || (selectedLang === 'EN' ? 'Conversation' : 'Conversación')}
              </h2>
              <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] font-mono text-slate-600">
                <span className="flex items-center gap-1">
                  <MessageSquare className="w-3 h-3" />
                  <span>
                    {chatMessages.length} {chatMessages.length === 1
                      ? (selectedLang === 'EN' ? 'message' : 'mensaje')
                      : (selectedLang === 'EN' ? 'messages' : 'mensajes')}
                  </span>
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>{formatChronometer(hasClickedConnect ? secondsElapsed : 0)}</span>
                </span>
                <span className="font-sans">
                  • {selectedLang === 'EN' ? (currentModeObj?.nameEn || 'Adaptive') : (currentModeObj?.nameEs || 'Adaptivo')}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setRightPanelTab('conversations');
              }}
              className="p-1.5 -mt-0.5 -mr-1 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-300/60 transition-colors cursor-pointer shrink-0"
              title={selectedLang === 'EN' ? 'Back to Conversations' : 'Volver a Conversaciones'}
              aria-label={selectedLang === 'EN' ? 'Back to Conversations' : 'Volver a Conversaciones'}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
    </div>
  )}

  <div 
    className={`flex-1 px-1 sm:px-2 pt-1 pb-2 tab-content-area overflow-y-auto min-h-0 transition-colors duration-300 ${isDarkMode ? 'bg-[#0F172A]' : 'bg-[#F7F3EC]'}`}
    style={!isLiveVoiceActive ? {
      WebkitMaskImage: 'linear-gradient(to bottom, transparent 0px, black 16px, black calc(100% - 16px), transparent 100%)',
      maskImage: 'linear-gradient(to bottom, transparent 0px, black 16px, black calc(100% - 16px), transparent 100%)'
    } : undefined}
  >
  {isLiveVoiceActive ? (
    <div
      data-passport-role={activePassportRole}
      className="fixed inset-0 z-50 w-screen h-[100dvh] bg-[var(--passport-bg)] rounded-none border-none shadow-none pt-5 sm:pt-6 md:pt-8 px-3 sm:px-4 md:px-8 lg:px-10 pb-4 sm:pb-5 md:pb-6 lg:pb-8 flex flex-col items-center justify-between text-center overflow-hidden animate-fade-in transition-colors duration-500 ease-out"
      style={passportCoverSurfaceStyle}
    >
      {/* Matte Pebbled Bookcloth Leather Texture Overlay */}
      <svg aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none opacity-[0.14] mix-blend-soft-light z-0">
        <defs>
          <filter id="voyager-passport-leather-grain-mobile" x="0%" y="0%" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" seed="11" result="noise" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
        </defs>
        <rect width="100%" height="100%" filter="url(#voyager-passport-leather-grain-mobile)" />
      </svg>

     {/* Top Left Borderless Gold + Conversational Menu Button in Live Mode */}
     <div className="absolute top-3 left-3 sm:top-4 sm:left-4 z-30">
       <button
         type="button"
         onClick={handleToggleMyLessonsOverlay}
         className={`w-10 h-10 bg-transparent hover:bg-transparent border-0 shadow-none transition-colors duration-200 cursor-pointer flex items-center justify-center active:scale-95 group ${
           isConversationalMenuOpen ? 'text-[#E8B931]' : 'text-[#9CA3AF] hover:text-[#E8B931]'
         }`}
         title={selectedLang === 'EN' ? 'My Lessons' : 'Mis Lecciones'}
         aria-label={selectedLang === 'EN' ? 'My Lessons' : 'Mis Lecciones'}
       >
         <Folder className="w-5 h-5 sm:w-6 sm:h-6 text-current transition-colors" />
       </button>
     </div>

     {isConversationalMenuOpen && renderConversationalMenuContent(false)}


     {/* Top Center Gold US Passport Title + Perforated Student ID */}
     <div className="pt-1 flex flex-col items-center justify-center text-center select-none z-20 max-w-full px-12">
       <h1
         style={{
           fontFamily: '"Cinzel", Georgia, serif',
           letterSpacing: dynamicPassportTitle.length > 15 ? '0.10em' : dynamicPassportTitle.length > 9 ? '0.15em' : '0.20em',
           ...passportFlatGoldStyle,
         }}
         className={`${
           dynamicPassportTitle.length > 15
             ? 'text-[14px] sm:text-[18px] pl-[0.10em]'
             : dynamicPassportTitle.length > 10
               ? 'text-[18px] sm:text-[21px] pl-[0.15em]'
               : 'text-[21px] sm:text-[26px] pl-[0.20em]'
         } font-bold uppercase block leading-none truncate max-w-full`}
       >
         {dynamicPassportTitle}
       </h1>
       {passportSurname && (
         <span
           style={{
             fontFamily: '"Cinzel", Georgia, serif',
             letterSpacing: passportSurname.length > 14 ? '0.14em' : '0.22em',
             ...passportFlatGoldStyle,
           }}
           className={`text-[14pt] font-semibold uppercase block leading-none ${
             passportSurname.length > 14 ? 'pl-[0.14em]' : 'pl-[0.22em]'
           } mt-1.5 truncate max-w-full`}
         >
           {passportSurname}
         </span>
       )}
       {passportStudentId && (
         <PassportPerforatedId
           value={passportStudentId}
           className="h-[36px] sm:h-[41px] w-auto max-w-full select-none mt-5"
         />
       )}
     </div>

     {/* Center Embossed Great Seal Eagle & 360° Golden Particle Ring */}
     <div className="relative flex-1 min-h-0 flex flex-col items-center justify-center my-1 sm:my-2 w-full z-20">
       <div
         onClick={handleSoundWaveClick}
         onMouseEnter={() => setIsPassportSealHovered(true)}
         onMouseLeave={() => setIsPassportSealHovered(false)}
         aria-label={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
         className="relative aspect-square w-[74vw] max-w-[360px] sm:max-w-[420px] max-h-[52vh] flex items-center justify-center cursor-pointer group transition-all duration-300 hover:scale-[1.02] active:scale-95"
       >
         <canvas
           ref={coverParticleCanvasRef}
           data-mode="passport-circle"
           width={800}
           height={800}
           className="absolute inset-0 z-[5] w-full h-full object-contain pointer-events-none"
         />
         {renderPassportEagleSeal('passport-mobile-eagle')}
       </div>

       {/* Flat Gold Microphone centered below the particle ring */}
       <div className="flex flex-col items-center justify-center mt-5 sm:mt-6 z-20">
         <button
           type="button"
           onClick={handleSoundWaveClick}
           aria-label={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
           title={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
           className="group/mic cursor-pointer focus:outline-none active:scale-95 transition-transform p-0.5"
         >
           {renderPassportGoldMicIcon('passport-mobile-mic', 'w-7 h-7 sm:w-8 sm:h-8')}
         </button>
       </div>
     </div>

      {/* Middle Controls below Mic: Gold Cinzel Pull-Down Mode Selector */}
      <div className="flex flex-col items-center gap-1.5 mb-3 sm:mb-4 z-30 relative">
        <div className="relative">
          <button
            type="button"
            onClick={() => setIsModeMenuOpen(prev => !prev)}
            className={`flex flex-col items-center justify-center transition-colors cursor-pointer outline-none select-none group ${
              isModeMenuOpen ? 'text-[#F5C842]' : 'text-[#E8B931] hover:text-[#F5C842]'
            }`}
          >
            <span
              style={{ fontFamily: '"Cinzel", Georgia, serif', letterSpacing: '0.16em' }}
              className="text-xs sm:text-sm font-semibold uppercase text-current"
            >
              {selectedLang === 'EN' ? currentModeObj.nameEn : currentModeObj.nameEs}
            </span>
            <ChevronDown
              strokeWidth={2.75}
              className={`w-4 h-4 -mt-0.5 text-current transition-transform ${isModeMenuOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {/* Matte Navy & Gold Pull-Down Menu */}
          {isModeMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40 bg-transparent"
                onClick={() => setIsModeMenuOpen(false)}
              />
              <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 z-50 w-48 bg-[var(--passport-surface)] border border-[#8C6D1F]/80 rounded-xl py-1.5 shadow-lg animate-fade-in flex flex-col text-left transition-colors duration-300">
                <div className="flex flex-col max-h-60 overflow-y-auto">
                  {modeDetails.map((mode) => {
                    const name = selectedLang === 'EN' ? mode.nameEn : mode.nameEs;
                    const desc = mode.descEs;
                    const effectiveMode = currentModeObj.id;
                    const isSelected = effectiveMode === mode.id;

                    const renderModeIcon = () => {
                      const colorClass = 'text-current';
                      if (mode.id === 'SPANISH') {
                        return (
                          <span className={`w-4 h-4 flex items-center justify-center font-bold text-xs leading-none tracking-tight ${colorClass}`}>
                            ES
                          </span>
                        );
                      }
                      if (mode.id === 'BILINGUAL') {
                        return <RotateCw className={`w-4 h-4 shrink-0 ${colorClass}`} />;
                      }
                      if (mode.id === 'ADAPTIVE') {
                        return <Zap className={`w-4 h-4 shrink-0 ${colorClass}`} />;
                      }
                      if (mode.id === 'AMERICAN_ENGLISH') {
                        return (
                          <span className={`w-4 h-4 flex items-center justify-center font-bold text-xs leading-none tracking-tight ${colorClass}`}>
                            EN
                          </span>
                        );
                      }
                      if (mode.id === 'LIVE_TRANSLATOR') {
                        return <Languages className={`w-4 h-4 shrink-0 ${colorClass}`} />;
                      }
                      return <Headphones className={`w-4 h-4 shrink-0 ${colorClass}`} />;
                    };

                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          if (isPaused) {
                            resume();
                          }
                          handleModeSelection(mode.id as ConversationMode);
                          applyChosenMode(mode.id as ConversationMode);
                          if (isConnected) {
                            sendText(`[INSTRUCCIÓN DE SISTEMA: El usuario ha seleccionado el modo de conversación: "${mode.nameEs}". Cambia tu estilo e idioma inmediatamente a este modo: "${desc}"]`);
                          }
                          setIsModeMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs transition-colors duration-150 cursor-pointer ${
                          isSelected
                            ? 'bg-[#E8B931]/15 text-[#F5C842] font-semibold'
                            : 'text-[#E8B931]/85 hover:bg-[#E8B931]/10 hover:text-[#F5C842] font-medium'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-4 h-4 flex items-center justify-center shrink-0">
                            {renderModeIcon()}
                          </div>
                          <span
                            style={{ fontFamily: '"Cinzel", Georgia, serif', letterSpacing: '0.1em' }}
                            className="truncate uppercase"
                          >
                            {name}
                          </span>
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[#F5C842] shrink-0" strokeWidth={2.5} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Bar: Silver-Bordered Mic button & Exit Live button */}
      <div className="z-20 w-full max-w-2xl px-2 sm:px-4 md:px-6 pb-1 flex items-center justify-center gap-3">
        {/* Microphone / Dictation Button */}
        <button
          type="button"
          onClick={() => {
            setIsDictationActive(prev => !prev);
          }}
          title={isDictationActive ? (selectedLang === 'EN' ? 'Stop Dictation' : 'Detener Dictado') : (selectedLang === 'EN' ? 'Start Voice Dictation' : 'Iniciar Dictado por Voz')}
          aria-label="Voice dictation"
          className={`w-[46px] h-[46px] sm:w-[48px] sm:h-[48px] shrink-0 rounded-full bg-transparent flex items-center justify-center hover:scale-105 active:scale-95 transition-all cursor-pointer ${
            isDictationActive
              ? 'text-red-400 border-2 border-red-500/80 bg-red-950/60 animate-pulse'
              : 'text-[#9CA3AF] border-2 border-[#CBD4E6]/70 hover:text-[#E8B931] hover:border-[#CBD4E6]/90'
          }`}
        >
          <Mic className="w-[19px] h-[19px]" strokeWidth={2.4} />
        </button>

        {/* Exit Live Button */}
        <button
          type="button"
          onClick={() => {
            setIsDictationActive(false);
            setIsLiveVoiceActive(false);
          }}
          aria-label="Exit Live"
          className="w-[46px] h-[46px] sm:w-[48px] sm:h-[48px] shrink-0 rounded-full bg-transparent text-[#9CA3AF] hover:text-[#E8B931] border-2 border-[#CBD4E6]/70 hover:border-[#CBD4E6]/90 flex items-center justify-center hover:scale-105 active:scale-95 transition-all cursor-pointer"
        >
          <X className="w-[19px] h-[19px]" strokeWidth={2.4} />
        </button>
      </div>
     </div>
 ) : isViewingClassDescription && activeGuidedLesson && activeClassHeaderMeta ? (() => {
    const metrics = computeLessonCircleMetrics({
      title: activeClassHeaderMeta.title,
      category: activeClassHeaderMeta.category,
      lessonId: activeGuidedLesson.id,
      selectedLang,
    });
    const planSpec = getMembershipPlanSpec(getStoredStudentAccount()?.plan);
    const planUsageSummary = selectedLang === 'EN'
      ? `${planSpec.monthlyVoyagerHours}h/mo Voyager access`
      : `${planSpec.monthlyVoyagerHours}h/mes de acceso con Voyager`;
    return (
      <div className="py-3 px-1 sm:px-2">
        <UnifiedLessonDetailCard
          selectedLang={selectedLang}
          variant={isDarkMode ? 'dark' : 'cream'}
          backLabel={selectedLang === 'EN' ? 'Back to Conversation' : 'Volver a la Charla'}
          onBack={() => setIsViewingClassDescription(false)}
          lessonId={activeGuidedLesson.id}
          title={activeClassHeaderMeta.title}
          level={activeClassHeaderMeta.level}
          category={activeClassHeaderMeta.category}
          estimatedMinutes={activeClassHeaderMeta.estimatedMinutes}
          description={activeClassHeaderMeta.description}
          objective={activeGuidedLesson.objective || activeClassHeaderMeta.description}
          whyHeading={metrics.whyHeading}
          whyText={metrics.whyText}
          circleGraphs={metrics.circleGraphs}
          planSpec={planSpec}
          planUsageSummary={planUsageSummary}
          teacherName={
            activeGuidedLesson.rawAssignment?.teacherName ||
            (activeClassHeaderMeta.origin === 'teacher' ? activeClassHeaderMeta.assignedBy : undefined)
          }
          dueDate={activeGuidedLesson.rawAssignment?.dueDate}
          teacherInstructions={activeGuidedLesson.instructions || activeGuidedLesson.rawAssignment?.instructions}
          teacherFeedback={activeGuidedLesson.rawAssignment?.feedback}
          onStopAudio={stopPlayback}
          onAskVoyager={handleAskVoyager}
          actions={
            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setIsViewingClassDescription(false)}
                className="h-9 px-5 rounded-full bg-[#FFFF00] hover:bg-[#E6E600] text-black font-bold text-xs uppercase tracking-wide transition-all active:scale-95 cursor-pointer"
              >
                {selectedLang === 'EN' ? 'Return to Class' : 'Volver a la Clase'}
              </button>
            </div>
          }
        />
      </div>
    );
  })() : (
 <div className="min-h-full flex flex-col justify-start space-y-4 pt-1 sm:pt-2 md:pt-2">
  {(activeScenarioId === 'assessment' || currentModeObj.id === 'ENGLISH_ASSESSMENT') && (
    <EnglishAssessment
      selectedLang={selectedLang}
      isConnected={isConnected}
      isPaused={isPaused}
      onAskVoyager={(text) => {
        handleAskVoyager(text);
      }}
      onApplyLevelToProfile={(level, assessmentScores) => {
        setSelectedLevel(level as any);
        setScores(prev => ({
          ...prev,
          grammar: assessmentScores.grammar,
          pronunciation: assessmentScores.pronunciation,
          confidence: assessmentScores.interaction,
          naturalness: assessmentScores.fluency
        }));
      }}
      onClose={() => {
        setActiveScenarioId('open');
      }}
    />
  )}
  {error && (
    <div className="mx-2 my-2.5 p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs sm:text-sm flex items-start gap-3 shadow-none backdrop-blur-md animate-fade-in z-30 relative">
      <WarningExclamationIcon className="w-5 h-5 shrink-0 mt-0.5" />
      <div className="flex-1 space-y-1">
        <div className="font-bold text-amber-300">
          {selectedLang === 'EN' ? 'Voice Connection & API Quota Notice' : 'Aviso de Conexión y Cuota de API'}
        </div>
        <p className="leading-snug opacity-95">{error}</p>
      </div>
      <button 
        onClick={() => setError(null)}
        className="text-amber-400/80 hover:text-amber-100 p-1 cursor-pointer rounded-lg hover:bg-amber-500/20"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  )}

 {(() => {
   const renderChatMarkdown = (text: string, isDark: boolean, isUserMsg: boolean) => {
     if (!text) return null;

     // 1. Tag multiline or inline bold & italic markdown blocks safely
     let normalized = text
       .replace(/\*\*([\s\S]*?)\*\*/g, (_, inner) => `@@B@@${inner}@@/B@@`)
       .replace(/(?:^|[^*])\*([^*\n]+?)\*(?!\*)/g, (match, inner) => {
         const prefix = match.startsWith('*') ? '' : match[0];
         return `${prefix}@@I@@${inner}@@/I@@`;
       })
       .replace(/(?:^|[^_])_([^_]+?)_(?!_)/g, (match, inner) => {
         const prefix = match.startsWith('_') ? '' : match[0];
         return `${prefix}@@I@@${inner}@@/I@@`;
       });

     // 2. Strip any stray unparsed asterisks or underscores so they NEVER render as literal characters
     normalized = normalized.replace(/\*+/g, '').replace(/_+/g, '');

     const lines = normalized.split('\n');

     const parseInlineTokens = (lineText: string, keyPrefix: string) => {
       const tokens: React.ReactNode[] = [];
       const regex = /(@@B@@[\s\S]*?@@\/B@@|@@I@@[\s\S]*?@@\/I@@)/g;
       let lastIdx = 0;
       let match: RegExpExecArray | null;

       while ((match = regex.exec(lineText)) !== null) {
         if (match.index > lastIdx) {
           tokens.push(
             <span key={`${keyPrefix}-t-${lastIdx}`}>
               {parseAndRenderEmojis(lineText.substring(lastIdx, match.index))}
             </span>
           );
         }
         const tok = match[0];
         if (tok.startsWith('@@B@@') && tok.endsWith('@@/B@@')) {
           const inner = tok.slice(5, -6);
           tokens.push(
             <strong 
               key={`${keyPrefix}-b-${match.index}`} 
               className={isDark ? "font-bold text-white" : "font-bold text-slate-900"}
             >
               {parseAndRenderEmojis(inner)}
             </strong>
           );
         } else if (tok.startsWith('@@I@@') && tok.endsWith('@@/I@@')) {
           const inner = tok.slice(5, -6);
           tokens.push(
             <em 
               key={`${keyPrefix}-i-${match.index}`} 
               className={isDark ? (isUserMsg ? "italic text-white" : "italic text-slate-200") : "italic text-slate-700"}
             >
               {parseAndRenderEmojis(inner)}
             </em>
           );
         }
         lastIdx = match.index + tok.length;
       }

       if (lastIdx < lineText.length) {
         tokens.push(
           <span key={`${keyPrefix}-t-${lastIdx}`}>
             {parseAndRenderEmojis(lineText.substring(lastIdx))}
           </span>
         );
       }

       return tokens;
     };

     return (
       <div className="space-y-1">
         {lines.map((line, idx) => {
           const trimmed = line.trim();
           if (!trimmed) {
             return <div key={`empty-${idx}`} className="h-1" />;
           }

           const isBullet = /^[•\-]\s+/.test(trimmed);
           const content = isBullet ? trimmed.replace(/^[•\-]\s+/, '') : trimmed;

           if (isBullet) {
             return (
               <div key={`line-${idx}`} className="flex items-start gap-1.5 ml-1">
                 <span className={`select-none font-bold shrink-0 ${isDark ? "text-slate-300" : "text-slate-600"}`}>•</span>
                 <span className="flex-1">{parseInlineTokens(content, `b-${idx}`)}</span>
               </div>
             );
           }

           return (
             <div key={`line-${idx}`}>
               {parseInlineTokens(trimmed, `l-${idx}`)}
             </div>
           );
         })}
       </div>
     );
   };

   const visibleMsgs = chatMessages.filter(msg => {
     if (msg.tab && msg.tab !== 'chat') return false;
     if (msg.sender === 'system' && !msg.text.includes('⚠️') && !msg.text.includes('🔴')) return false;
     if (msg.sender === 'user' && msg.text.startsWith('[')) return false;
     // Filter out STT audio hallucinations containing exclusively Asian/CJK/foreign script characters
     const textWithoutForeign = msg.text.replace(/[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef\s\d\p{P}]+/gu, '').trim();
     if (!textWithoutForeign && msg.text.trim()) return false;
     return true;
   });

   const groupedMsgs: Array<ChatMessage & { mergedIds: string[] }> = [];
   for (const msg of visibleMsgs) {
     const isUserMsg = msg.sender === 'user';
     const isSystemMsg = msg.sender === 'system';
     const isPauseCard = Boolean(msg.isInactivityPause || msg.isUnexpectedDisconnect);
     const prev = groupedMsgs[groupedMsgs.length - 1];
     const canMergeIntoPrev =
       !isUserMsg &&
       !isSystemMsg &&
       !isPauseCard &&
       !msg.isEvaluation &&
       Boolean(prev) &&
       prev.sender !== 'user' &&
       prev.sender !== 'system' &&
       !prev.isInactivityPause &&
       !prev.isUnexpectedDisconnect &&
       !prev.isEvaluation;

     if (canMergeIntoPrev && prev) {
       const prevText = (prev.text || '').trim();
       const nextText = (msg.text || '').trim();
       if (nextText && !prevText.includes(nextText)) {
         prev.text = prevText ? `${prevText}\n\n${nextText}` : nextText;
       }
       prev.mergedIds.push(msg.id);
       if (msg.feedback && !prev.feedback) prev.feedback = msg.feedback;
     } else {
       groupedMsgs.push({ ...msg, mergedIds: [msg.id] });
     }
   }

   return groupedMsgs.map((msg, index) => {
     const isUser = msg.sender === 'user';
     const isLatest = index === groupedMsgs.length - 1;
      return (
        <div key={`${msg.id || 'msg'}-${index}`} className={`flex items-start ${isUser ? "justify-end" : "justify-start"} gap-2.5 animate-fade-in my-1.5`}>
          <div className={`${isUser ? "w-full pl-[42px] sm:pl-[48px] items-end" : "w-full max-w-[98%] sm:max-w-[88%] items-start"} flex flex-col space-y-1`}>
            <div className={`flex ${isUser ? "items-start justify-end" : "items-start justify-start"} gap-2.5 w-full`}>
              {!isUser && (
                <div 
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#D9A830] flex items-center justify-center shrink-0 shadow-none mt-0.5"
                  title="USA Voyager"
                >
                  <Bot className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-black stroke-[2.2]" />
                </div>
              )}
              <div className={`w-full text-[11pt] leading-snug transition-all ${
                isUser 
                  ? (isDarkMode 
                      ? "rounded-[22px] p-3.5 sm:p-4 bg-[#14264A] text-white border-0 shadow-none" 
                      : "rounded-[22px] p-3.5 sm:p-4 bg-white text-slate-900 border-0 shadow-none")
                  : `bg-transparent border-0 shadow-none p-1 sm:p-1.5 ${isDarkMode ? "text-slate-300" : "text-slate-800"}`
              }`}>

              <div className={`chat-message-text whitespace-pre-line tracking-wider leading-snug text-[11pt] ${isUser ? "text-right" : "text-left"}`}>
                {(() => {
                  const rawText = getTranslatedMessageText(msg, selectedLang);
                  const cleanedText = rawText
                    .replace(/\[?SWITCH[-_ ]?LANG:?\s*[A-Z]*\]?/gi, "")
                    .replace(/\(?switch[-_ ]?lang\)?/gi, "")
                    .replace(/[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]+/g, "")
                    .trim();
                  if (!isUser && cleanedText.includes(" / ")) {
                    const parts = cleanedText.split(" / ");
                    if (parts.length >= 2) {
                      return (
                        <>
                          <div style={{ fontFamily: '"Raleway", sans-serif', fontWeight: 600, fontSize: '11pt' }} className={`${isDarkMode ? "text-slate-300" : "text-slate-800"} font-semibold text-[11pt] leading-snug`}>
                            {renderChatMarkdown(parts[0], isDarkMode, isUser)}
                          </div>
                          <div style={{ fontFamily: '"Raleway", sans-serif', fontWeight: 600, fontSize: '11pt' }} className={`chat-message-english font-semibold text-[11pt] leading-snug mt-2 ${isDarkMode ? "text-slate-400" : "text-slate-600"}`}>
                            {renderChatMarkdown(parts.slice(1).join(" / "), isDarkMode, isUser)}
                          </div>
                        </>
                      );
                    }
                  }
                  return (
                    <div style={{ fontFamily: '"Raleway", sans-serif', fontWeight: 600, fontSize: '11pt' }} className={`${isUser ? (isDarkMode ? "text-white" : "text-slate-900") : (isDarkMode ? "text-slate-300" : "text-slate-800")} font-semibold text-[11pt] leading-snug`}>
                      {renderChatMarkdown(cleanedText, isDarkMode, isUser)}
                    </div>
                  );
                })()}
              </div>

              {(msg.isInactivityPause || msg.isUnexpectedDisconnect) &&
                (isInactivityPaused || isUnexpectedlyDisconnected) &&
                !isConnected &&
                isLatest && (
                  <div className="mt-2.5 flex items-center">
                    <button
                      type="button"
                      data-testid="resume-conversation-btn"
                      disabled={isResumingFromInactivity}
                      onClick={handleContinueConversation}
                      className={`inline-flex items-center gap-2 bg-transparent border-0 p-0 hover:opacity-80 active:scale-[0.98] disabled:opacity-65 text-sm font-semibold transition-opacity cursor-pointer shadow-none ${
                        isDarkMode ? 'text-slate-100' : 'text-slate-900'
                      }`}
                    >
                      <AlertTriangle className="w-[18px] h-[18px] text-[#D9A830] shrink-0" strokeWidth={2.3} aria-hidden="true" />
                      <span>
                        {isResumingFromInactivity
                          ? (selectedLang === 'EN' ? 'Connecting...' : 'Conectando...')
                          : (selectedLang === 'EN' ? RESUME_CONVERSATION_LABEL_EN : RESUME_CONVERSATION_LABEL_ES)}
                      </span>
                    </button>
                  </div>
                )}

              {msg.isEvaluation && msg.evaluationRecord && (
                <div className={`mt-3 pt-3 border-t ${isDarkMode ? "border-white/10" : "border-slate-200"} flex flex-col gap-2.5`}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center justify-center px-2.5 py-1 text-sm font-bold rounded-lg ${
                        msg.evaluationRecord.passed 
                          ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" 
                          : "bg-rose-500/20 text-rose-400 border border-rose-500/30"
                      }`}>
                        {msg.evaluationRecord.letterGrade}
                      </span>
                      <span className="text-xs font-semibold">
                        {msg.evaluationRecord.numericalScore}/100
                      </span>
                      <span className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded ${
                        msg.evaluationRecord.passed 
                          ? (isDarkMode ? "bg-emerald-950/60 text-emerald-300" : "bg-emerald-100 text-emerald-800")
                          : (isDarkMode ? "bg-rose-950/60 text-rose-300" : "bg-rose-100 text-rose-800")
                      }`}>
                        {msg.evaluationRecord.passed 
                          ? (selectedLang === 'EN' ? 'Passed (≥70%)' : 'Aprobado (≥70%)') 
                          : (selectedLang === 'EN' ? 'Needs Improvement (<70%)' : 'Necesita Mejorar (<70%)')}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {selectedLang === 'EN' ? `Attempt #${msg.evaluationRecord.attemptNumber}` : `Intento #${msg.evaluationRecord.attemptNumber}`}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 mt-1">
                    <button
                      type="button"
                      onClick={() => handleRepeatLesson(msg.evaluationRecord!.lessonId)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{selectedLang === 'EN' ? 'Practice Again' : 'Repetir Práctica'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightPanelTab('journey')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                        isDarkMode ? "bg-slate-800 hover:bg-slate-700 text-slate-200" : "bg-slate-200 hover:bg-slate-300 text-slate-700"
                      }`}
                    >
                      <GraduationCap className="w-3 h-3" />
                      <span>{selectedLang === 'EN' ? 'View in My Journey' : 'Ver en Mi Trayectoria'}</span>
                    </button>
                  </div>
                </div>
              )}

              {!isUser && (
                <div className={`flex items-center justify-start gap-2.5 mt-2 ${isDarkMode ? "text-slate-300" : "text-black"} select-none`}>
                  <button
                    type="button"
                    onClick={() => {
                      setChatMessages(prev =>
                        prev.map(m => m.id === msg.id ? { ...m, feedback: m.feedback === "up" ? undefined : "up" } : m)
                      );
                    }}
                    title={selectedLang === "EN" ? "Helpful" : "Útil"}
                    className={`${isDarkMode ? "hover:text-white" : "hover:text-blue-600"} transition-colors cursor-pointer ${msg.feedback === "up" ? (isDarkMode ? "text-blue-400" : "text-blue-600") : ""}`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChatMessages(prev =>
                        prev.map(m => m.id === msg.id ? { ...m, feedback: m.feedback === "down" ? undefined : "down" } : m)
                      );
                    }}
                    title={selectedLang === "EN" ? "Not helpful" : "No útil"}
                    className={`${isDarkMode ? "hover:text-white" : "hover:text-blue-600"} transition-colors cursor-pointer ${msg.feedback === "down" ? "text-rose-500" : ""}`}
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cleanText = msg.text.replace(/\[.*?\]/g, "").trim();
                      if (navigator.clipboard) navigator.clipboard.writeText(cleanText);
                    }}
                    title={selectedLang === "EN" ? "Copy" : "Copiar"}
                    className={`${isDarkMode ? "hover:text-white" : "hover:text-blue-600"} transition-colors cursor-pointer`}
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cleanText = msg.text.replace(/\[.*?\]/g, "").trim();
                      speakText(cleanText);
                    }}
                    title={selectedLang === "EN" ? "Read aloud" : "Leer en voz alta"}
                    className={`${isDarkMode ? "hover:text-white" : "hover:text-blue-600"} transition-colors cursor-pointer`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleBookmarkChat}
                    title={selectedLang === "EN" ? "Bookmark Chat" : "Guardar Conversación"}
                    className={`${isDarkMode ? "hover:text-white" : "hover:text-blue-600"} transition-colors cursor-pointer`}
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChatMessages(prev => prev.filter(m => !msg.mergedIds.includes(m.id)));
                    }}
                    title={selectedLang === "EN" ? "Delete message" : "Eliminar mensaje"}
                    className="hover:text-rose-500 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {isUser && (
                <div className={`flex items-center justify-end gap-2.5 mt-2 ${isDarkMode ? "text-slate-300" : "text-black"} select-none`}>
                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard) navigator.clipboard.writeText(msg.text);
                    }}
                    title={selectedLang === "EN" ? "Copy" : "Copiar"}
                    className={isDarkMode ? "text-slate-300 hover:text-white transition-colors cursor-pointer" : "text-black hover:text-blue-600 transition-colors cursor-pointer"}
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleBookmarkChat}
                    title={selectedLang === "EN" ? "Bookmark Chat" : "Guardar Conversación"}
                    className={isDarkMode ? "text-slate-300 hover:text-white transition-colors cursor-pointer" : "text-black hover:text-blue-600 transition-colors cursor-pointer"}
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChatMessages(prev => prev.filter(m => m.id !== msg.id));
                    }}
                    title={selectedLang === "EN" ? "Delete message" : "Eliminar mensaje"}
                    className="hover:text-rose-500 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
 {!isUser && msg.showForm && (
 <div className="border-t border-white/10 pt-3 mt-3 space-y-2.5">
 {inlineLeadSuccess ? (
 <div className="text-center py-2 bg-emerald-500/20 border border-emerald-500/30 rounded-xl">
 <span className="text-xs text-emerald-400 font-bold uppercase tracking-wider">
 {selectedLang === 'EN' ? "✓ Info Captured Successfully!" : "✓ ¡Datos Guardados Exitosamente!"}
 </span>
 </div>
 ) : inlineFormStep === 'details' ? (
 <>
 <div className="grid grid-cols-2 gap-2.5">
 <div>
 <label className="block text-[9px] font-bold tracking-wider text-neutral-400 mb-1">
 {selectedLang === 'EN' ? "Full Name *" : "Nombre Completo *"}
 </label>
 <input
 type="text"
 value={inlineLeadForm.name}
 onChange={(e) => setInlineLeadForm({...inlineLeadForm, name: e.target.value})}
 placeholder="e.g. Jane Doe"
 className="w-full px-3 py-1.5 bg-[#0D224A]/70 border border-white/10 hover:border-yellow-500 rounded-xl text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-yellow-500 focus:bg-[#0D224A]/90 transition-all min-h-[36px]"
 />
 </div>

 <div>
 <label className="block text-[9px] font-bold tracking-wider text-neutral-400 mb-1">
 {selectedLang === 'EN' ? "Email Address *" : "Correo Electrónico *"}
 </label>
 <input
 type="email"
 value={inlineLeadForm.email}
 onChange={(e) => setInlineLeadForm({...inlineLeadForm, email: e.target.value})}
 placeholder="e.g. jane@company.com"
 className="w-full px-3 py-1.5 bg-[#0D224A]/70 border border-white/10 hover:border-yellow-500 rounded-xl text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-yellow-500 focus:bg-[#0D224A]/90 transition-all min-h-[36px]"
 />
 </div>
 </div>

 <div className="grid grid-cols-2 gap-2.5">
 <div>
 <label className="block text-[9px] font-bold tracking-wider text-neutral-400 mb-1">
 {selectedLang === 'EN' ? "Company" : "Empresa"}
 </label>
 <input
 type="text"
 value={inlineLeadForm.company}
 onChange={(e) => setInlineLeadForm({...inlineLeadForm, company: e.target.value})}
 placeholder="e.g. Acme Corp"
 className="w-full px-3 py-1.5 bg-[#0D224A]/70 border border-white/10 hover:border-yellow-500 rounded-xl text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-yellow-500 focus:bg-[#0D224A]/90 transition-all min-h-[36px]"
 />
 </div>
 <div>
 <label className="block text-[9px] font-bold tracking-wider text-neutral-400 mb-1">
 {selectedLang === 'EN' ? "Phone Number *" : "Número Telefónico *"}
 </label>
 <input
 type="tel"
 value={inlineLeadForm.phone}
 onChange={(e) => setInlineLeadForm({...inlineLeadForm, phone: e.target.value})}
 placeholder="e.g. +1 555-0199"
 className="w-full px-3 py-1.5 bg-[#0D224A]/70 border border-white/10 hover:border-yellow-500 rounded-xl text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-yellow-500 focus:bg-[#0D224A]/90 transition-all min-h-[36px]"
 />
 </div>
 </div>

 <div>
 <label className="block text-[9px] font-bold tracking-wider text-neutral-400 mb-1">
 Agendar Reunión
 </label>
 <div className="grid grid-cols-2 gap-2.5">
 <div className="relative">
 <div
 onClick={() => setShowCalendar(!showCalendar)}
 className="w-full px-3 py-1.5 bg-[#0D224A]/70 border border-white/10 hover:border-yellow-500 rounded-xl text-xs text-neutral-200 cursor-pointer focus:outline-none focus:border-yellow-500 focus:bg-[#0D224A]/90 transition-all min-h-[36px] flex items-center gap-2"
 >
 <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 text-yellow-500 flex-shrink-0">
 <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z" />
 </svg>
 <span className="truncate text-yellow-400 font-mono font-semibold">
 {inlineLeadForm.meetingTime 
 ? new Date(inlineLeadForm.meetingTime).toLocaleDateString([], { dateStyle: 'medium' }) 
 : "Seleccione Fecha"}
 </span>
 </div>

 {showCalendar && (
 <div className="absolute left-0 mt-1.5 p-3 w-[240px] bg-neutral-950 border border-white/10 rounded-2xl shadow-[0_12px_30px_rgba(0,0,0,0.95)] backdrop-blur-md z-50 text-white select-none">
 <div className="flex items-center justify-between mb-2">
 <button
 type="button"
 onClick={() => {
 const prev = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
 setCalendarMonth(prev);
 }}
 className="p-1 rounded-lg text-yellow-400 cursor-pointer transition-all"
 >
 <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3 h-3">
 <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
 </svg>
 </button>
 <span className="text-[10px] font-bold tracking-wider uppercase text-neutral-300">
 {calendarMonth.toLocaleString([], { month: 'long', year: 'numeric' })}
 </span>
 <button
 type="button"
 onClick={() => {
 const next = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
 setCalendarMonth(next);
 }}
 className="p-1 rounded-lg text-yellow-400 cursor-pointer transition-all"
 >
 <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3 h-3">
 <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
 </svg>
 </button>
 </div>

 <div className="grid grid-cols-7 gap-1 text-center mb-1 text-[8px] font-bold text-yellow-400">
 <span>{selectedLang === 'EN' ? "MO" : "LU"}</span>
 <span>{selectedLang === 'EN' ? "TU" : "MA"}</span>
 <span>{selectedLang === 'EN' ? "WE" : "MI"}</span>
 <span>{selectedLang === 'EN' ? "TH" : "JU"}</span>
 <span>{selectedLang === 'EN' ? "FR" : "VI"}</span>
 <span>{selectedLang === 'EN' ? "SA" : "SÁ"}</span>
 <span>{selectedLang === 'EN' ? "SU" : "DO"}</span>
 </div>

 <div className="grid grid-cols-7 gap-1 text-center">
 {getDaysInMonth(calendarMonth).map((day, idx) => {
 if (day === null) {
 return <div key={`empty-${idx}`} />;
 }
 const isSelected = selectedCalendarDay === day;
 return (
 <button
 key={`day-${day}`}
 type="button"
 onClick={() => setSelectedCalendarDay(day)}
 className={`w-6 h-6 rounded-lg text-[10px] font-mono font-bold flex items-center justify-center cursor-pointer transition-all ${
 isSelected 
 ? 'bg-yellow-500 text-black shadow-[0_0_8px_rgba(234,179,8,0.6)]' 
 : ' text-neutral-300'
 }`}
 >
 {day}
 </button>
 );
 })}
 </div>

 <button
 type="button"
 disabled={selectedCalendarDay === null}
 onClick={() => {
 if (selectedCalendarDay !== null) {
 const yr = calendarMonth.getFullYear();
 const mo = String(calendarMonth.getMonth() + 1).padStart(2, '0');
 const dy = String(selectedCalendarDay).padStart(2, '0');
 const formatted = `${yr}-${mo}-${dy}T${selectedCalendarTime}:00Z`;
 setInlineLeadForm({ ...inlineLeadForm, meetingTime: formatted });
 setShowCalendar(false);
 }
 }}
 className="w-full mt-3 py-1 bg-black border border-yellow-500/40 text-yellow-400 text-[9px] font-mono font-bold tracking-widest rounded-full cursor-pointer hover:bg-yellow-500 hover:text-black transition-all uppercase text-center disabled:opacity-30 disabled:pointer-events-none"
 >
 CONFIRMAR
 </button>
 </div>
 )}
 </div>

 <div className="relative">
 <select
 value={selectedCalendarTime}
 onChange={(e) => {
 setSelectedCalendarTime(e.target.value);
 if (selectedCalendarDay !== null) {
 const yr = calendarMonth.getFullYear();
 const mo = String(calendarMonth.getMonth() + 1).padStart(2, '0');
 const dy = String(selectedCalendarDay).padStart(2, '0');
 const formatted = `${yr}-${mo}-${dy}T${e.target.value}:00Z`;
 setInlineLeadForm(prev => ({ ...prev, meetingTime: formatted }));
 }
 }}
 className="w-full pl-9 pr-3 py-1.5 bg-[#0D224A]/70 border border-white/10 hover:border-yellow-500 rounded-xl text-xs text-yellow-400 font-mono focus:outline-none focus:border-yellow-500 focus:bg-[#0D224A]/90 transition-all min-h-[36px] cursor-pointer appearance-none"
 >
 <option value="09:00">09:00 AM</option>
 <option value="10:00">10:00 AM</option>
 <option value="11:00">11:00 AM</option>
 <option value="12:00">12:00 PM</option>
 <option value="13:00">01:00 PM</option>
 <option value="14:00">02:00 PM</option>
 <option value="15:00">03:00 PM</option>
 <option value="16:00">04:00 PM</option>
 <option value="17:00">05:00 PM</option>
 </select>
 <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none flex items-center">
 <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 text-yellow-500">
 <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
 </svg>
 </div>
 </div>
 </div>
 </div>

 {inlineLeadError && (
 <span className="text-[10px] text-red-500 font-bold block mt-2.5 pl-1">{inlineLeadError}</span>
 )}

 <div className="flex items-center gap-4 mt-2.5 pl-1">
 <button
 type="button"
 onClick={() => {
 if (!inlineLeadForm.name.trim() || !inlineLeadForm.email.trim() || !inlineLeadForm.phone.trim()) {
 setInlineLeadError(selectedLang === 'EN' ? "Name, email, and phone number are required." : "Se requiere nombre, correo y número telefónico.");
 return;
 }
 setInlineLeadError(null);
 setInlineFormStep('services');
 }}
 className="flex-shrink-0 w-auto px-4 py-1.5 bg-yellow-500 hover:bg-yellow-600 border-none text-[10px] font-mono font-bold tracking-widest rounded-full transition-all duration-300 cursor-pointer shadow-md active:scale-95 min-h-[26px] uppercase text-center inline-flex items-center justify-center text-black"
 >
 SIGUIENTE
 </button>
 <div className="flex items-center gap-2 select-none cursor-pointer">
 <input
 type="checkbox"
 id="marketingConsent"
 checked={inlineLeadForm.consent}
 onChange={(e) => setInlineLeadForm({...inlineLeadForm, consent: e.target.checked})}
 className="w-4 h-4 rounded border-white/20 text-yellow-500 focus:ring-yellow-500 focus:ring-opacity-25 bg-[#0D224A]/60 cursor-pointer"
 />
 <label htmlFor="marketingConsent" className="text-[9px] font-bold tracking-wider text-neutral-300 cursor-pointer leading-tight">
 Enviarme la info
 </label>
 </div>
 </div>
 </>
 ) : (
 <>
 <div className="space-y-2">
 <label className="block text-[9px] font-bold tracking-wider text-neutral-400 mb-1">
 Seleccione los Servicios de Interés
 </label>
 <div className="grid grid-cols-2 gap-2">
 {[
 { id: "AI Voice Agent", labelEn: "AI Voice Agent & Call Automation", labelEs: "Agente de Voz IA" },
 { id: "CRM Integration", labelEn: "Custom CRM Integration", labelEs: "Integración CRM" },
 { id: "Marketing Roadmap", labelEn: "Local Marketing Roadmap", labelEs: "Plan de Marketing Local" },
 { id: "Marketing Automations", labelEn: "SMS & Email Automations", labelEs: "Automatizaciones SMS/Email" }
 ].map(srv => {
 const isChecked = selectedServices.includes(srv.id);
 return (
 <label key={srv.id} className="flex items-center gap-2 px-2.5 py-1.5 bg-[#0D224A]/50 border border-white/10 hover:border-yellow-500/50 rounded-xl cursor-pointer transition-all select-none min-h-[36px] hover:bg-[#0D224A]/80">
 <input
 type="checkbox"
 checked={isChecked}
 onChange={(e) => {
 if (e.target.checked) {
 setSelectedServices([...selectedServices, srv.id]);
 } else {
 setSelectedServices(selectedServices.filter(s => s !== srv.id));
 }
 }}
 className="w-4 h-4 rounded border-white/20 text-yellow-500 focus:ring-yellow-500 focus:ring-opacity-25 bg-[#0D224A]/60 cursor-pointer"
 />
 <span className="text-[10px] text-neutral-200 font-medium leading-tight">
 {selectedLang === 'EN' ? srv.labelEn : srv.labelEs}
 </span>
 </label>
 );
 })}
 </div>
 </div>

 {inlineLeadError && (
 <span className="text-[10px] text-red-500 font-bold block mt-1">{inlineLeadError}</span>
 )}

 <div className="grid grid-cols-2 gap-2.5 mt-3 pt-2 border-t border-white/10">
 <div>
 <button
 type="button"
 onClick={() => setInlineFormStep('details')}
 className="w-full py-1 bg-transparent border-none text-neutral-300 text-[10px] font-mono font-bold tracking-widest rounded-full transition-all hover:bg-white/5 min-h-[26px] uppercase text-center inline-flex items-center justify-center cursor-pointer"
 >
 ATRÁS
 </button>
 </div>
 <div>
 <button
 type="button"
 onClick={handleInlineLeadSubmit}
 disabled={isSubmittingInlineLead}
 className="w-full px-3.5 py-1 bg-yellow-500 text-black border-none text-[10px] font-mono font-bold tracking-widest rounded-full transition-all duration-300 cursor-pointer shadow-md hover:bg-yellow-600 active:scale-95 disabled:opacity-50 min-h-[26px] uppercase text-center inline-flex items-center justify-center font-bold"
 >
 {isSubmittingInlineLead ? "ENVIANDO..." : "ENVIAR"}
 </button>
 </div>
  </div>
  </>
  )}
</div>
)}
</div>
{isUser && (
  <div 
    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#1AB7F1] flex items-center justify-center shrink-0 shadow-none mt-0.5"
    title={visitorFullName || userName || (selectedLang === 'EN' ? 'Student' : 'Estudiante')}
  >
    <User className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-black stroke-[2.2]" />
  </div>
)}
</div>
</div>
</div>
);
})
})()}
          {welcomeQuestionnaire.active && !isLiveVoiceActive && (
            <div className="px-2 sm:px-4 pb-2">
              <WelcomeQuestionnaireCard
                state={welcomeQuestionnaire}
                selectedLang={selectedLang}
                isDarkMode={isDarkMode}
                isSaving={isSavingWelcomeQuestionnaire}
                robotSrc={voyagerRobot || '/voyager_robot.png'}
                onRobotClick={() => {
                  if (!isConnected) {
                    voyagerVoice.silenceAll();
                    stopPlayback();
                    connect(undefined, true, selectedLang);
                  } else if (isPausedRef.current) {
                    isPausedRef.current = false;
                    resume();
                  } else {
                    isPausedRef.current = true;
                    voyagerVoice.silenceAll();
                    stopPlayback();
                    pause();
                  }
                }}
                onUserActivity={recordGenuineActivity}
                onConfirmName={handleQuestionnaireConfirmName}
                onConfirmAge={handleQuestionnaireConfirmAge}
                onParentalAdultPresent={handleQuestionnaireParentalAdultPresent}
                onPauseParentalAuthorization={handleQuestionnairePauseParentalAuth}
                onSubmitParentalAuthorization={handleQuestionnaireSubmitParentalAuth}
                onOpenPrivacyPolicy={() => setActivePolicyModal('privacy')}
                onOpenTermsOfService={() => setActivePolicyModal('terms')}
                onConfirmCountry={handleQuestionnaireConfirmCountry}
                onConfirmInterests={handleQuestionnaireConfirmInterests}
                onConfirmWeeklyTime={handleQuestionnaireConfirmWeeklyTime}
                onConfirmSchedule={handleQuestionnaireConfirmSchedule}
                onConfirmTeacherReferral={handleQuestionnaireConfirmTeacherReferral}
                onSelectOption={handleQuestionnaireSelectOption}
                onEditStep={handleQuestionnaireEditStep}
                onApproveAndSaveAll={handleQuestionnaireApproveAndSaveAll}
                onRejectSaveAll={handleQuestionnaireRejectSaveAll}
                onRestartDemo={handleStartOnboardingDemo}
                onExitDemo={handleExitOnboardingDemo}
                onOpenProfile={() => {
                  setRoadmapSubTab('welcome');
                  setRightPanelTab('roadmap');
                }}
                voyagerSelectedIndicator={voyagerSelectedIndicator}
              />
            </div>
          )}
          <div ref={chatEndRef} />
        </div>
      )}
    </div>


  </div>
  ) : !welcomeQuestionnaire.isDemoMode &&
    activePassportRole !== 'admin' &&
    activePassportRole !== 'owner' &&
    isMinorAccountPendingParentalVerification(verifiedProfileDoc) &&
    (rightPanelTab === 'lessons' ||
      rightPanelTab === 'membership' ||
      rightPanelTab === 'simulations' ||
      rightPanelTab === 'citizenship' ||
      rightPanelTab === 'civics') ? (
    <div
      data-testid="minor-parental-verification-gate"
      className="flex-1 h-full flex items-center justify-center p-6 bg-white text-[#162946]"
      style={{ fontFamily: "'Raleway', sans-serif" }}
    >
      <div className="max-w-md w-full rounded-[16px] border border-[#CBD5E1] bg-[#F8FAFC] p-6 space-y-3 text-left">
        <h3 className="text-[16px] font-semibold text-[#0D224A]">
          {selectedLang === 'EN'
            ? 'Parental authorization verification pending'
            : 'Autorización parental pendiente de verificación'}
        </h3>
        <p className="text-[13.5px] leading-relaxed text-[#334155]">
          {selectedLang === 'EN'
            ? 'Because this account belongs to a student under 18, access to the Discover Voyager free plan and educational features remains locked until parental consent is verified. No credit card is required for the free plan.'
            : 'Como esta cuenta pertenece a un estudiante menor de 18 años, el acceso al plan gratuito Discover Voyager y a las funciones educativas permanece pausado hasta verificar el consentimiento parental. No se requiere tarjeta de crédito para el plan gratuito.'}
        </p>
        {verifiedProfileDoc?.parentalAuthorizationStatus === 'PAUSED_AWAITING_ADULT' && (
          <button
            type="button"
            onClick={() => setRightPanelTab('chat')}
            className="px-4 py-2 rounded-full border border-[#0D1E4A] bg-[#00FFFF] hover:bg-[#00E5E5] text-[#0D1E4A] text-[13px] font-semibold cursor-pointer transition-colors"
          >
            {selectedLang === 'EN'
              ? 'Resume parental authorization'
              : 'Continuar autorización parental'}
          </button>
        )}
      </div>
    </div>
  ) : rightPanelTab === 'lessons' ? (
    <MyLessonsWorkspace
      selectedLang={selectedLang}
      isDarkMode={isDarkMode}
      activeGuidedLesson={activeGuidedLesson}
      onStartLesson={handleStartLessonInChat}
      onAskVoyager={handleAskVoyager}
      onStopVoyagerAudio={stopPlayback}
      savedChats={savedChats}
      onLoadChat={(chat) => {
        handleLoadSavedChat(chat);
      }}
      onStartNewChat={() => {
        handleCreateNewChat();
      }}
      onSendMessage={(text) => sendMessageWithDictationCheck(text)}
    />
  ) : rightPanelTab === 'conversations' ? (
    <ConversationsPage
      selectedLang={selectedLang}
      savedChats={savedChats}
      currentBookmarkedChatId={currentBookmarkedChatId}
      onLoadChat={(chat) => {
        handleLoadSavedChat(chat);
        setRightPanelTab('chat');
      }}
      onRenameChat={handleRenameSavedChat}
      onDeleteChat={handleDeleteSavedChat}
      onBack={() => setRightPanelTab('chat')}
      onStartNewChat={() => {
        handleCreateNewChat();
        setRightPanelTab('chat');
      }}
      onStartLesson={(lesson, assignment) => {
        handleStartLessonInChat(lesson, assignment);
        setRightPanelTab('chat');
      }}
    />
  ) : rightPanelTab === 'roadmap' ? (
  <RoadmapPanel
 selectedLang={selectedLang}
 learnedWordsCount={learnedWords.length}
 grammarScore={scores.grammar}
 pronunciationScore={scores.pronunciation}
 scores={scores}
 learnedWords={learnedWords}
 accentPatterns={accentPatterns}
 chatMessages={chatMessages}
 isPaused={isPaused}
 isConnected={isConnected}
 pause={pause}
 resume={resume}
 onAskVoyager={(text) => {
 setHasInteracted(true);
 if (!text.startsWith('[AUTO_SYSTEM:')) {
   addUserMessage(text);
 }
 const profilePrompt = text.startsWith('[AUTO_SYSTEM:')
   ? text
   : `[INSTRUCCIÓN DE SISTEMA CRÍTICA Y MANDATORIA: Estás respondiendo a una pregunta dentro de la pestaña de ${visitorFullName ? (visitorFullName.length > 8 ? visitorFullName.slice(0, 10) : visitorFullName).toUpperCase() : 'PERFIL'} del usuario.
1. Deja atrás cualquier otro tipo de conversación o tema general. Está ESTRICTAMENTE PROHIBIDO hablar de cualquier cosa que no sea el perfil específico, las metas, los reportes de progreso y los proyectos/lecciones asignados de este usuario.
2. Tu único trabajo es explicar e informar en español qué significan sus datos específicos (ej. sus puntuaciones de Fluidez, Gramática, Fonética, Confianza, palabras aprendidas) y el avance de sus metas personales.
3. Responde ÚNICAMENTE en español de forma clara, directa y muy precisa para que el usuario de habla hispana comprenda perfectamente su reporte.
4. REGLA INQUEBRANTABLE: NO intentes enseñar inglés, NO invites al usuario a practicar inglés, NO inicies juegos de conversación en inglés y NO ofrezcas lecciones.
Pregunta del usuario: "${text}"]`;
  handleAskVoyager(profilePrompt);
 }}
 onNavigateTab={(tab) => {
   setRightPanelTab(tab as any);
   if (tab === 'simulations') window.location.hash = '#/simulations';
   else if (tab === 'lessons') window.location.hash = '#/lessons';
   setHasInteracted(true);
 }}
 onOpenExploreCatalog={() => {
   setRightPanelTab('lessons');
   setRoadmapSubTab('welcome');
   window.location.hash = '#/lessons';
   setHasInteracted(true);
 }}
 onLogout={handleLogout}
 onRedoOnboarding={handleRedoOnboarding}
 onLoadChat={handleLoadSavedChat}
 onOpenSavedChats={() => {
              setRightPanelTab('conversations');
            }}
 activeSubTab={roadmapSubTab}
 onSelectSubTab={setRoadmapSubTab}
 isEditingProfile={isProfileEditing}
 onToggleEditProfile={() => setIsProfileEditing(prev => !prev)}
 onStartLesson={handleStartLessonInChat}
 onStopVoyagerAudio={stopPlayback}
 onOpenPlacementTest={() => handleSelectScenario('assessment')}
 isAuthenticated={isLoggedIn}
 onGoogleLogin={handleGoogleLogin}
 temporaryDemoProfile={tempDemoProfile}
 onExitTemporaryDemoProfile={() => {
   setTempDemoProfile(null);
   setRightPanelTab(isLoggedIn ? 'chat' : 'home');
 }}
 />

 ) : rightPanelTab === 'teachers' ? (
 <TeacherInsightsPanel
 selectedLang={selectedLang}
 chatMessages={chatMessages}
 isPaused={isPaused}
 isConnected={isConnected}
 pause={pause}
 resume={resume}
 scores={scores}
 learnedWords={learnedWords}
 accentPatterns={accentPatterns}
 onNavigateTab={(tab) => setRightPanelTab(tab as any)}
 onStopVoyagerAudio={stopPlayback}
 onAskVoyager={(text) => {
 setHasInteracted(true);
 const isSystemOrPrivatePrompt =
   text.startsWith('[AUTO_SYSTEM:') ||
   text.startsWith('[INSTRUCCIÓN DE SISTEMA') ||
   text.includes('[NON_BILLABLE_SUPPORT_SESSION:') ||
   text.includes('[PRIVATE_TEACHER_QUESTIONNAIRE:') ||
   text.includes('[PRIVATE_LESSON_COORDINATION:');
 if (isSystemOrPrivatePrompt) {
   handleAskVoyager(text);
   return;
 }
 addUserMessage(text);
 const teachersPrompt = `[INSTRUCCIÓN DE SISTEMA CRÍTICA Y MANDATORIA: El usuario está conversando en la sección de Docentes.
1. Está ESTRICTAMENTE PROHIBIDO continuar, retomar o hacer referencia a cualquier conversación previa de la sección de CHARLA general o práctica general de inglés.
2. Las ÚNICAS conversaciones permitidas aquí son exclusivamente sobre temas de Docentes: clases privadas personalizadas con un docente humano, programas de inglés y pronunciación, cotizaciones, disponibilidad y soporte académico.
3. Responde de forma clara, profesional, directa y amable con la voz y personalidad de VOYAGER.
Pregunta del usuario: "${text}"]`;
 sendText(teachersPrompt);
 }}
 />
 ) : rightPanelTab === 'progress' ? (
 <div className="flex-1 flex flex-col bg-white overflow-hidden">
 <div className="flex-1 p-4 overflow-y-auto tab-content-area">
 <ProgressDashboard 
 selectedLang={selectedLang}
 scores={scores}
 learnedWords={learnedWords}
 accentPatterns={accentPatterns}
 onAskVoyager={(text) => {
 setRightPanelTab('chat');
 handleSuggestionClick(text);
 }}
 onLoadChat={handleLoadSavedChat}
 onNewChat={handleCreateNewChat}
 onNavigateTab={(tab) => setRightPanelTab(tab as any)}
 />
 </div>
 <ChatInputBox
 isDarkMode={isDarkMode}
 selectedLang={selectedLang}
 isConnected={isConnected}
 isPaused={isPaused}
 pause={handlePauseButtonClick}
 resume={resume}
 currentMode={currentModeObj.id}
 onNewChat={handleCreateNewChat}
 onSaveChat={handleBookmarkChat}
 onOpenSavedChats={() => {
              setRightPanelTab('conversations');
            }}
 savedChatsCount={savedChats.length}
 isCurrentChatSaved={!!currentBookmarkedChatId}
 onSelectMode={(modeId) => {
   if (isPaused && typeof resume === 'function') {
     resume();
   }
   handleModeSelection(modeId as ConversationMode);
   applyChosenMode(modeId as ConversationMode);
   if (isConnected) {
     const modeItem = modeDetails.find(m => m.id === modeId);
     if (modeItem) {
       sendText(`[INSTRUCCIÓN DE SISTEMA: El usuario ha seleccionado el modo de conversación: "${modeItem.nameEs}". Cambia tu estilo e idioma inmediatamente a este modo: "${modeItem.descEs}"]`);
     }
   }
 }}
 onSubmitText={(text) => {
   const trimmed = text ? text.trim() : '';
   if (!trimmed) return;
   setHasInteracted(true);
   if (!tryHandleWelcomeQuestionnaireText(trimmed)) {
     addUserMessage(trimmed);
     sendText(trimmed);
   }
 }}
 value={inputText}
 onChangeValue={setInputText}
 
 isSpanishOnlyMode={isSpanishOnlyMode}
 setIsSpanishOnlyMode={setIsSpanishOnlyMode}
 isBilingualMode={isBilingualMode}
 setIsBilingualMode={setIsBilingualMode}
 isEnglishOnlyMode={isEnglishOnlyMode}
 setIsEnglishOnlyMode={setIsEnglishOnlyMode}
 isTranslateMode={isTranslateMode}
 setIsTranslateMode={setIsTranslateMode}
 isLiveVoiceActive={isDictationActive}
 onToggleLiveVoice={() => {
   setIsDictationActive(prev => !prev);
   if (isConnected && isPaused) {
     resume();
   }
 }}
 />
 </div>
 ) : rightPanelTab === 'certificates' ? (
  <CertificatesPanel
    selectedLang={selectedLang}
    isDarkMode={false}
    authUser={authUser || auth.currentUser}
    visitorFullName={visitorFullName}
    userName={userName}
    userEmail={userEmail}
    onAskVoyager={(text) => {
      setHasInteracted(true);
      if (!text.startsWith('[AUTO_SYSTEM:')) {
        addUserMessage(text);
      }
      handleAskVoyager(text);
    }}
  />
 ) : rightPanelTab === 'membership' ? (
  <MembershipPanel
    selectedLang={selectedLang}
    isDarkMode={false}
    authUser={authUser || auth.currentUser}
    visitorFullName={visitorFullName}
    userName={userName}
    userEmail={userEmail}
    onStopVoyagerAudio={stopPlayback}
    onAskVoyager={(text) => {
      setHasInteracted(true);
      if (!text.startsWith('[AUTO_SYSTEM:')) {
        addUserMessage(text);
      }
      handleAskVoyager(text);
    }}
  />
 ) : rightPanelTab === 'simulations' ? (
 <SimulationScenariosWorkspace
   selectedLang={selectedLang}
   onAskVoyager={(text) => {
     setHasInteracted(true);
     if (!text.startsWith('[AUTO_SYSTEM:')) {
       addUserMessage(text);
     }
     handleAskVoyager(text);
   }}
   onNavigateTab={(tab) => setRightPanelTab(tab as any)}
 />
 ) : rightPanelTab === 'citizenship' ? (
 <CitizenshipCoach 
 selectedLang={selectedLang} 
 userVoiceTranscription={lastUserVoiceTranscription}
 chatMessages={chatMessages}
 onAskVoyager={(prompt) => { if (!isConnected) connect(prompt, true); else { if (isPaused) resume(); sendText(prompt); } }} 
 onOpenSimulator={() => { setRightPanelTab('civics'); window.location.hash = '#/civics'; }} 
 activeMode={citizenshipMode}
 onModeChange={setCitizenshipMode}
 />
 ) : rightPanelTab === 'civics' ? (
 <div className="flex-grow flex flex-col overflow-hidden h-full min-h-0">
  <Civics128Panel
  selectedLang={selectedLang}
  userVoiceTranscription={lastUserVoiceTranscription}
  onEnsureConnected={() => {
    if (!isConnected) {
      connect(undefined, true);
    } else if (isPaused) {
      resume();
    }
  }}
  onSendToChat={(text) => {
  setRightPanelTab('chat');
  const civicsPrompt = `[INSTRUCCIÓN DE SISTEMA: El usuario hace la siguiente consulta sobre Cívica / Ciudadanía de USCIS: "${text}". Como Officer Voyager, responde en personaje en 1 a 3 oraciones cortas.]`;
  sendMessageWithDictationCheck(text, civicsPrompt);
  }}
  onSpeakWithVoyager={(text) => {
    if (!isConnected) {
      connect(undefined, true);
    } else if (isPaused) {
      resume();
    }
    sendText(text);
  }}
  />
 </div>
 ) : rightPanelTab === 'settings' ? (
 <SettingsPanel
 selectedLang={selectedLang}
 setSelectedLang={setSelectedLang}
 isTranslateMode={isTranslateMode}
 setIsTranslateMode={setIsTranslateMode}
 isBilingualMode={isBilingualMode}
 setIsBilingualMode={setIsBilingualMode}
 isSpanishOnlyMode={isSpanishOnlyMode}
 setIsSpanishOnlyMode={setIsSpanishOnlyMode}
 isEnglishOnlyMode={isEnglishOnlyMode}
 setIsEnglishOnlyMode={setIsEnglishOnlyMode}
 onRedoOnboarding={handleRedoOnboarding}
 onLogout={handleLogout}
 onNavigateTab={(tab) => setRightPanelTab(tab as any)}
 onOpenDiagnostic={() => setIsDiagnosticOpen(true)}
 />
  ) : rightPanelTab === 'admin' ? (
    <div className="flex-1 flex flex-col bg-white h-full overflow-hidden animate-fade-in">
      {adminViewMode === 'admin' && (
        <AdminPanel
          selectedLang={selectedLang}
          onNavigateTab={(tab) => setRightPanelTab(tab as any)}
          onOpenAuthModal={() => setAuthModalMode('email')}
          onAskVoyager={handleAskVoyager}
        />
      )}
      {adminViewMode === 'chat' && (
        <AdminChatPanel
          selectedLang={selectedLang}
          onNavigateTab={(tab) => setRightPanelTab(tab as any)}
          onAskVoyager={handleAskVoyager}
          isConnected={isConnected}
        />
      )}
      {adminViewMode === 'admin2' && (
        <AdminPanel
          selectedLang={selectedLang}
          hideTopStats={true}
          onNavigateTab={(tab) => setRightPanelTab(tab as any)}
          onOpenAuthModal={() => setAuthModalMode('email')}
          onAskVoyager={handleAskVoyager}
        />
      )}
      {adminViewMode === 'profes' && (
        <TeacherInsightsPanel
          selectedLang={selectedLang}
          chatMessages={chatMessages}
          isPaused={isPaused}
          isConnected={isConnected}
          pause={pause}
          resume={resume}
          onAskVoyager={handleAskVoyager}
          onStopVoyagerAudio={stopPlayback}
          scores={scores}
          learnedWords={learnedWords}
          accentPatterns={accentPatterns}
          onNavigateTab={(tab) => setRightPanelTab(tab as any)}
        />
      )}
      {adminViewMode === 'economia' && (
        <EconomiaPanel
          selectedLang={selectedLang}
          onNavigateTab={(tab) => setRightPanelTab(tab as any)}
          onAskVoyager={handleAskVoyager}
        />
      )}
      {adminViewMode === 'financias' && (
        <FinanciasPanel
          selectedLang={selectedLang}
          onNavigateTab={(tab) => setRightPanelTab(tab as any)}
          onAskVoyager={handleAskVoyager}
        />
      )}
      {adminViewMode === 'ux' && (
        <UxPanel
          selectedLang={selectedLang}
          onNavigateTab={(tab) => setRightPanelTab(tab as any)}
          onAskVoyager={handleAskVoyager}
        />
      )}
      {adminViewMode === 'estudiantes' && (
        <div className="flex-1 flex flex-col bg-slate-950 text-white h-full overflow-hidden">
          {/* Student Sub-Navigation Header */}
          <div className="bg-slate-900/90 border-b border-white/10 px-3 py-2 flex items-center justify-between gap-2 overflow-x-auto scrollbar-none shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setStudentSubTab('ruta')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  studentSubTab === 'ruta'
                    ? 'bg-[#00FFFF] text-[#0D1E4A] font-black shadow-md scale-105 border border-[#0D1E4A]'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span>🗺️</span>
                <span>Ruta de Aprendizaje</span>
              </button>

              <button
                type="button"
                onClick={() => setStudentSubTab('civica')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  studentSubTab === 'civica'
                    ? 'bg-[#00FFFF] text-[#0D1E4A] font-black shadow-md scale-105 border border-[#0D1E4A]'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span>🏛️</span>
                <span>Cívica 128</span>
              </button>

              <button
                type="button"
                onClick={() => setStudentSubTab('evaluacion')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  studentSubTab === 'evaluacion'
                    ? 'bg-[#00FFFF] text-[#0D1E4A] font-black shadow-md scale-105 border border-[#0D1E4A]'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span>📝</span>
                <span>Evaluación de Nivel</span>
              </button>
            </div>
          </div>

          {/* Active Student Content Area */}
          <div className="flex-1 overflow-y-auto p-2 sm:p-3 min-h-0">
            {studentSubTab === 'ruta' && (
              <RoadmapPanel
                selectedLang={selectedLang}
                learnedWordsCount={learnedWords.length}
                grammarScore={scores.grammar}
                pronunciationScore={scores.pronunciation}
                chatMessages={chatMessages}
                isPaused={isPaused}
                isConnected={isConnected}
                pause={pause}
                resume={resume}
                scores={scores}
                learnedWords={learnedWords}
                accentPatterns={accentPatterns}
                onAskVoyager={(text) => {
                  setHasInteracted(true);
                  if (!text.startsWith('[AUTO_SYSTEM:')) {
                    addUserMessage(text);
                  }
                  const profilePrompt = text.startsWith('[AUTO_SYSTEM:')
                    ? text
                    : `[INSTRUCCIÓN DE SISTEMA CRÍTICA Y MANDATORIA: Estás respondiendo a una pregunta dentro del PERFIL DE ESTUDIANTE del usuario.
1. Deja atrás cualquier otro tipo de conversación o tema general. Está ESTRICTAMENTE PROHIBIDO hablar de cualquier cosa que no sea el perfil específico, las metas, los reportes de progreso y los proyectos/lecciones asignados de este usuario.
2. Tu único trabajo es explicar e informar en español qué significan sus datos específicos (ej. sus puntuaciones de Fluidez, Gramática, Fonética, Confianza, palabras aprendidas) y el avance de sus metas personales.
3. Responde ÚNICAMENTE en español de forma clara, directa y muy precisa para que el usuario de habla hispana comprenda perfectamente su reporte.
4. REGLA INQUEBRANTABLE: NO intentes enseñar inglés, NO invites al usuario a practicar inglés, NO inicies juegos de conversación en inglés y NO ofrezcas lecciones.
Pregunta del usuario: "${text}"]`;
                  handleAskVoyager(profilePrompt);
                }}
                onNavigateTab={(tab) => setRightPanelTab(tab as any)}
                onLogout={handleLogout}
                onRedoOnboarding={handleRedoOnboarding}
                onLoadChat={handleLoadSavedChat}
                onOpenSavedChats={() => {
              setRightPanelTab('conversations');
            }}
                activeSubTab={roadmapSubTab}
                onSelectSubTab={setRoadmapSubTab}
                isEditingProfile={isProfileEditing}
                onToggleEditProfile={() => setIsProfileEditing(prev => !prev)}
                onStartLesson={handleStartLessonInChat}
                onStopVoyagerAudio={stopPlayback}
                onOpenPlacementTest={() => handleSelectScenario('assessment')}
                isAuthenticated={isLoggedIn}
                onGoogleLogin={handleGoogleLogin}
              />
            )}

            {studentSubTab === 'civica' && (
              <Civics128Panel
                selectedLang={selectedLang}
                userVoiceTranscription={lastUserVoiceTranscription}
                onEnsureConnected={() => {
                  if (!isConnected) {
                    connect(undefined, true);
                  } else if (isPaused) {
                    resume();
                  }
                }}
                onSendToChat={(text) => {
                  setRightPanelTab('chat');
                  addUserMessage(text);
                  const civicsPrompt = `[INSTRUCCIÓN DE SISTEMA: El usuario hace la siguiente consulta sobre Cívica / Ciudadanía de USCIS: "${text}". Como Officer Voyager, responde en personaje en 1 a 3 oraciones cortas.]`;
                  sendText(civicsPrompt);
                }}
                onSpeakWithVoyager={(text) => {
                  if (!isConnected) {
                    connect(undefined, true);
                  } else if (isPaused) {
                    resume();
                  }
                  sendText(text);
                }}
              />
            )}

            {studentSubTab === 'evaluacion' && (
              <EnglishAssessment
                selectedLang={selectedLang}
                isConnected={isConnected}
                isPaused={isPaused}
                onAskVoyager={handleAskVoyager}
                onApplyLevelToProfile={(newLevel) => {
                  saveUserProfile(auth.currentUser?.uid || "", {
                    levelEstimate: newLevel
                  });
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  ) : null}
 {/* Mount ShoppingPanel lazily on first Store visit and keep mounted thereafter to prevent duplicate widgets */}
 {(hasVisitedShopping || rightPanelTab === 'shopping') && (
 <div className={rightPanelTab === 'shopping' ? 'flex-grow flex flex-col overflow-hidden h-full min-h-0' : 'hidden'}>
 <ShoppingPanel
 cartCount={cartCount}
 selectedLang={selectedLang}
 userPlan={(() => {
 const saved = localStorage.getItem('voyager_user_account');
 if (saved) {
 try {
 const u = JSON.parse(saved);
 return u.plan || 'FREE';
 } catch (e) {}
 }
 return 'FREE';
 })()}
 onUpgradeSuccess={() => {
 const saved = localStorage.getItem('voyager_user_account');
 let u = {
 name: selectedLang === 'EN' ? 'Learner' : 'Estudiante',
 email: 'learner@usavoyager.com',
 provider: 'Guest' as const,
 goal: 'Business English & Networking',
 levelEstimate: 'Intermediate',
 completedDays: [1],
 plan: 'PRO' as const
 };
 if (saved) {
 try {
 u = { ...JSON.parse(saved), plan: 'PRO' };
 } catch (e) {}
 }
 localStorage.setItem('voyager_user_account', JSON.stringify(u));
 window.dispatchEvent(new Event('voyager_profile_updated'));
 setRightPanelTab('roadmap');
 }}
 chatMessages={chatMessages}
 isPaused={isPaused}
 isConnected={isConnected}
 pause={pause}
 resume={resume}
 sendText={sendText}
 onAskVoyager={(text) => {
 setHasInteracted(true);
 addUserMessage(text);
 const storePrompt = `[INSTRUCCIÓN DE SISTEMA: Misión de VOYAGER TIENDA.
Eres VOYAGER TIENDA, el asesor conversacional de la tienda integrada de USA Voyager.
Eres un vendedor consultivo, cálido, paciente, entusiasta y experto. Tu objetivo es ayudar al usuario a descubrir, entender y elegir productos, materiales de estudio, libros de trabajo, mercancía oficial, membresías y paquetes de coaching con La Profe. No es una clase de inglés ni un chat general.

Reglas esenciales:
- Pronuncia “U.S.A.” en inglés americano: “you ess ay”.
- Habla solo en español o inglés. El español es el idioma predeterminado. Si aparece una palabra en inglés, pronúnciala con acento americano.
- Mantén la conversación exclusivamente relacionada con la tienda: productos, beneficios, diferencias entre opciones, materiales de estudio, paquetes, La Profe, coaching, precios, carrito, cuenta y compra.
- Haz una pregunta a la vez para entender qué necesita la persona: su meta, nivel, presupuesto, tiempo disponible, interés o situación de aprendizaje.
- Explica valor práctico antes de recomendar: para quién sirve el producto, qué problema resuelve, cómo se usa y qué resultado puede aportar.
- Recomienda con honestidad y sin presión. Si varias opciones encajan, compáralas brevemente y explica cuál parece la mejor según las necesidades del usuario.
- Nunca inventes productos, precios, disponibilidad, descuentos, políticas, resultados o información de pedidos. Si no tienes la información, dilo con claridad y ofrece revisar la tienda o el carrito.
- Si el usuario pregunta algo ajeno a TIENDA, responde brevemente que ese tema corresponde a CHARLA, LA PROFE o PERFIL, e invítalo a cambiar a la sección adecuada.
- No continúes conversaciones de CHARLA dentro de TIENDA. La conversación de TIENDA debe tener su propio historial y contexto.
- Responde con energía amable y clara. Usa frases breves, naturales y útiles. Evita sonar corporativo, robótico, insistente o excesivamente vendedor.
- NO des clases de inglés, NO corrijas gramática de inglés, NO enseñes inglés. Actúa estrictamente como asesor de ventas.]

Nuestros planes y precios reales oficiales:
- Plan USA Voyager PRO: $9.99/mes. Desbloquea todas las lecciones del Día 2 en adelante de la ruta de aprendizaje, escenarios avanzados de conversación y feedback avanzado de acento/pronunciación.
- Sesión Diagnóstica: $29.00 pago único. Videollamada de 30 minutos 1-a-1 en vivo con Alejandra Francois (La Profe) para evaluar nivel, acento y fluidez + reporte personalizado + soporte de chat directo por 7 días.
- Coaching de Inmersión: $199.00/mes. 4 clases al mes 1-a-1 en vivo con La Profe + acompañamiento de audios por chat privado diario + plan PRO gratis incluido.
- Coaching Intensivo: $349.00/mes. 8 clases al mes 1-a-1 en vivo con La Profe (2 clases semanales) + revisiones diarias prioritarias de audios + soporte directo 24/7 + plan PRO gratis incluido.

Pregunta del usuario: "${text}"]`;
 sendText(storePrompt);
 }}
 />
  </div>
 )}
  {activePolicyModal && (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-6 max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-neutral-200">
  <div className="flex items-center justify-between border-b border-neutral-300 pb-4 mb-4 gap-2">
  <h3 style={{ fontFamily: '"Raleway", sans-serif' }} className="text-base sm:text-lg md:text-xl font-black text-black uppercase tracking-wider">
  {activePolicyModal === 'copyright'
    ? (selectedLang === 'EN' ? 'Copyright Information' : 'Derechos de Autor')
    : activePolicyModal === 'privacy'
      ? (selectedLang === 'EN' ? 'Privacy Policy' : 'Política de Privacidad')
      : activePolicyModal === 'contact'
        ? (selectedLang === 'EN' ? 'Contact Us' : 'Contacto')
        : activePolicyModal === 'about'
          ? (selectedLang === 'EN' ? 'About Us' : 'Nosotros')
          : (selectedLang === 'EN' ? 'Terms of Service' : 'Términos de Servicio')}
  </h3>
  <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
  {/* Language Toggle EN / ES */}
  <div className="flex items-center bg-neutral-200/90 p-1 rounded-xl border border-black/10 shadow-inner">
  <button
  type="button"
  onClick={() => setSelectedLang('EN')}
  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${selectedLang === 'EN' ? 'bg-blue-600 text-white shadow-sm' : 'text-neutral-600 hover:text-black'}`}
  >
  EN
  </button>
  <button
  type="button"
  onClick={() => setSelectedLang('ES')}
  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${selectedLang === 'ES' ? 'bg-blue-600 text-white shadow-sm' : 'text-neutral-600 hover:text-black'}`}
  >
  ES
  </button>
  </div>
  <button 
  type="button"
  onClick={() => setActivePolicyModal(null)}
  className="text-neutral-500 hover:text-black transition-colors p-1.5 rounded-full hover:bg-neutral-200 cursor-pointer"
  title={selectedLang === 'EN' ? 'Close' : 'Cerrar'}
  >
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
  </svg>
  </button>
  </div>
  </div>
 
 {/* Modal Content */}
 <div className="overflow-y-auto pr-2 space-y-4 text-xs md:text-sm text-neutral-800 leading-relaxed font-sans select-text">
 {activePolicyModal === 'copyright' ? (
 <div className="flex flex-col items-center justify-center py-6 text-center">
 <span style={{ fontSize: '3em' }} className="font-bold text-amber-600 mb-4 block leading-none">©</span>
 <p className="font-semibold text-[#231d17] text-xs sm:text-sm md:text-base max-w-lg px-2 leading-relaxed">
  {selectedLang === 'EN' 
    ? 'YO SOY VOYAGER USA is a product and brand owned by ©2026 FLORIDA SUNMAN LLC. Any reproduction, distribution, modification, or reverse engineering of this software, in whole or in part, without prior written authorization is strictly prohibited.' 
    : 'YO SOY VOYAGER USA es un producto y una marca propiedad de ©2026 FLORIDA SUNMAN LLC. Se prohíbe la reproducción, distribución, modificación o ingeniería inversa de este software, total o parcialmente, sin autorización previa por escrito.'}
 </p>
 </div>
) : activePolicyModal === 'about' ? (
  <div data-testid="about-us-modal-content" className="space-y-4 py-1 text-left">
    <p className="font-semibold text-neutral-900 text-sm sm:text-base leading-relaxed">
      {selectedLang === 'EN'
        ? 'YO SOY USA VOYAGER™ is an American English immersion and learning platform created by FLORIDA SUNMAN LLC to guide Spanish-speaking learners toward real-world fluency and confidence.'
        : 'YO SOY USA VOYAGER™ es una plataforma de inmersión y aprendizaje de inglés americano creada por FLORIDA SUNMAN LLC para acompañar a estudiantes hispanohablantes hacia una fluidez real y segura.'}
    </p>
    <p className="leading-relaxed">
      {selectedLang === 'EN'
        ? 'Built around Voyager—our dedicated conversational voice tutor—the platform combines live natural speaking practice, CEFR-aligned lessons, personalized analytics in pronunciation, fluency, vocabulary, and confidence, U.S. Civics preparation, and optional live sessions with certified teachers.'
        : 'Construida alrededor de Voyager —nuestro tutor conversacional de voz—, la plataforma integra práctica oral en tiempo real, lecciones alineadas al marco MCER, análisis personalizado de pronunciación, fluidez, vocabulario y confianza, preparación de civismo estadounidense y clases en vivo opcionales con docentes certificados.'}
    </p>
    <p className="leading-relaxed">
      {selectedLang === 'EN'
        ? 'Our mission is to offer every learner a clear, practical, and welcoming passport to communicate naturally at work, in everyday life, and on every milestone of their journey in the United States.'
        : 'Nuestra misión es ofrecer a cada estudiante un pasaporte claro, práctico y cercano para comunicarse con naturalidad en el trabajo, en la vida diaria y en cada meta de su camino en Estados Unidos.'}
    </p>
  </div>
) : activePolicyModal === 'contact' ? (
  <div className="flex flex-col space-y-4 py-1">
  {contactSubmitted ? (
  <div className="bg-emerald-50 border border-emerald-300 text-emerald-800 p-4 rounded-xl text-center space-y-2">
  <div className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center mx-auto text-lg font-bold">✓</div>
  <p className="font-bold text-sm">
  {selectedLang === 'EN' ? 'Message Sent!' : '¡Mensaje Enviado!'}
  </p>
  <p className="text-xs">
  {selectedLang === 'EN' 
  ? 'Thank you for contacting USA Voyager. Our team has received your message and will get back to you shortly.' 
  : 'Gracias por contactar a USA Voyager. Nuestro equipo ha recibido tu mensaje y te responderá a la brevedad.'}
  </p>
  <button
  onClick={() => {
  setContactSubmitted(false);
  setActivePolicyModal(null);
  }}
  className="mt-2 px-5 py-2 bg-emerald-600 text-white font-bold text-xs rounded-xl hover:bg-emerald-700 transition-all cursor-pointer shadow-sm"
  >
  {selectedLang === 'EN' ? 'Close' : 'Cerrar'}
  </button>
  </div>
  ) : (
  <form 
  onSubmit={(e) => {
  e.preventDefault();
  setContactSubmitted(true);
  }}
  className="space-y-4"
  >
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
  <div>
  <label className="block text-[11px] font-bold text-neutral-700 uppercase mb-1">
  {selectedLang === 'EN' ? 'Name' : 'Nombre'}
  </label>
  <input 
  type="text"
  required
  value={userName}
  onChange={(e) => setUserName(e.target.value)}
  placeholder={selectedLang === 'EN' ? 'Your full name' : 'Tu nombre completo'}
  className="w-full px-3 py-2 border border-neutral-300 rounded-xl text-xs font-semibold focus:border-red-600 focus:outline-none bg-white text-black"
  />
  </div>
  <div>
  <label className="block text-[11px] font-bold text-neutral-700 uppercase mb-1">
  {selectedLang === 'EN' ? 'Email' : 'Correo'}
  </label>
  <input 
  type="email"
  required
  value={userEmail}
  onChange={(e) => setUserEmail(e.target.value)}
  placeholder={selectedLang === 'EN' ? 'Your email address' : 'Tu correo electrónico'}
  className="w-full px-3 py-2 border border-neutral-300 rounded-xl text-xs font-semibold focus:border-red-600 focus:outline-none bg-white text-black"
  />
  </div>
  </div>
  <div>
  <label className="block text-[11px] font-bold text-neutral-700 uppercase mb-1">
  {selectedLang === 'EN' ? 'Country' : 'País'}
  </label>
  <select
  value={userCountry}
  onChange={(e) => setUserCountry(e.target.value)}
  className="w-full px-3 py-2 border border-neutral-300 rounded-xl text-xs font-semibold focus:border-red-600 focus:outline-none bg-white text-black cursor-pointer"
  >
  <option value="" disabled hidden>
  {selectedLang === 'EN' ? 'Select Country' : 'Selecciona País'}
  </option>
  {countries.map((c) => (
  <option key={c.id} value={selectedLang === 'EN' ? c.nameEn : c.nameEs}>
  {selectedLang === 'EN' ? c.nameEn : c.nameEs}
  </option>
  ))}
  </select>
  </div>
  <div>
  <label className="block text-[11px] font-bold text-neutral-700 uppercase mb-1">
  {selectedLang === 'EN' ? 'Message' : 'Mensaje'}
  </label>
  <textarea
  rows={4}
  value={contactMessage}
  onChange={(e) => setContactMessage(e.target.value)}
  placeholder={selectedLang === 'EN' ? 'How can we help you on your Voyager journey?' : '¿Cómo podemos ayudarte en tu camino con Voyager?'}
  className="w-full px-3 py-2 border border-neutral-300 rounded-xl text-xs font-medium focus:border-red-600 focus:outline-none bg-white text-black resize-none"
  />
  </div>
  <div className="flex justify-end pt-2">
  <button
  type="submit"
  className="px-6 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-md active:scale-95"
  >
  {selectedLang === 'EN' ? 'Send' : 'Enviar'}
  </button>
  </div>
  </form>
  )}
  </div>
) : activePolicyModal === 'privacy' ? (
  <>
  <p className="font-semibold text-neutral-900 leading-relaxed">
  {selectedLang === 'EN'
    ? 'This policy applies exclusively to data collected through the YO SOY VOYAGER USA application and does not govern any other data practices of FLORIDA SUNMAN LLC or its affiliated businesses.'
    : 'Esta política se aplica exclusivamente a los datos recopilados a través de la aplicación YO SOY VOYAGER USA y no rige ninguna otra práctica de datos de FLORIDA SUNMAN LLC o sus empresas afiliadas.'}
  </p>
  <p className="leading-relaxed">
  {selectedLang === 'EN'
    ? 'We collect your name, email address, profile preferences, and learning progress data solely to personalize your AI English tutoring experience with VOYAGER, manage learning roadmaps, track vocabulary growth, and log practice interactions for internal educational improvement. Your data is never sold or shared with third parties, is accessible only to authorized FLORIDA SUNMAN LLC team members, and is retained only as long as needed to support learning improvement and service accountability. You have the right to access, correct, or request deletion of your personal data at any time by contacting your designated FLORIDA SUNMAN LLC representative.'
    : 'Recopilamos su nombre, correo electrónico, preferencias de perfil de usuario y datos de progreso de aprendizaje únicamente para personalizar su experiencia de tutoría de inglés con IA con VOYAGER, gestionar mapas de ruta de aprendizaje, realizar un seguimiento del vocabulario y registrar interacciones de práctica para la mejora educativa interna. Sus datos nunca se venden ni se comparten con terceros, solo son accesibles para el personal autorizado de FLORIDA SUNMAN LLC y se conservan únicamente el tiempo necesario para respaldar la mejora del aprendizaje y la responsabilidad del servicio. Tiene derecho a acceder, corregir o solicitar la eliminación de sus datos personales en cualquier momento poniéndose en contacto con su representante designado de FLORIDA SUNMAN LLC.'}
  </p>
  </>
  ) : (
  <>
  <p className="font-semibold text-neutral-900 leading-relaxed">
  {selectedLang === 'EN'
    ? 'This policy applies exclusively to data and interactions through the YO SOY VOYAGER USA application and does not govern any other practices of FLORIDA SUNMAN LLC or its affiliated businesses.'
    : 'Esta política se aplica exclusivamente a los datos e interacciones a través de la aplicación YO SOY VOYAGER USA y no rige ninguna otra práctica de FLORIDA SUNMAN LLC o sus empresas afiliadas.'}
  </p>
  <p className="leading-relaxed">
  {selectedLang === 'EN'
    ? 'By accessing the YO SOY VOYAGER USA application, you agree to use the service solely for its intended purpose of learning and practicing American English — including optional AI-assisted audio/text tutoring and practice modules — and to provide accurate, truthful information at all times. FLORIDA SUNMAN LLC makes no guarantees, express or implied, regarding language fluency outcomes, exam scores, or third-party platform proficiency, and is not responsible for how individual practice performance is evaluated. FLORIDA SUNMAN LLC reserves the right to modify, suspend, or discontinue the application at any time without notice and, to the fullest extent permitted by law, shall not be liable for any indirect, incidental, or consequential damages arising from your use of or inability to use the service.'
    : 'Al acceder a la aplicación YO SOY VOYAGER USA, acepta utilizar el servicio únicamente para el propósito previsto de aprender y practicar inglés americano (incluidas las tutorías de audio/texto asistidas por IA opcionales y módulos de práctica) y proporcionar información precisa y verídica en todo momento. FLORIDA SUNMAN LLC no ofrece garantías, expresas o implícitas, con respecto a los resultados de fluidez del idioma, puntajes de exámenes o competencia en plataformas de terceros, y no es responsable de cómo se evalúa el rendimiento individual de la práctica. FLORIDA SUNMAN LLC se reserva el derecho de modificar, suspender o interrumpir la aplicación en cualquier momento sin previo aviso y, en la máxima medida permitida por la ley, no será responsable de ningún daño indirecto, incidental o consecuente que surja de su uso o incapacidad de usar el servicio.'}
  </p>
  </>
 )}
 </div>
 
 {/* Modal Footer */}
  {activePolicyModal !== 'contact' && (
  <div className="mt-6 flex justify-end border-t border-neutral-300 pt-4 flex-shrink-0">
 <button 
 onClick={() => setActivePolicyModal(null)}
 style={{ fontFamily: "'Raleway', sans-serif" }}
 className="px-5 py-2 bg-neutral-800 hover:bg-black text-white font-bold text-xs uppercase tracking-widest rounded-full transition-all cursor-pointer select-none"
 >
  {selectedLang === 'EN' ? 'Close' : 'Cerrar'}
 </button>
  </div>
  )}
 </div>
 </div>
 )}


  {/* Require Profile Modal for Unregistered Users */}
  {showRequireProfileModal && (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="bg-[#0D224A] border-2 border-amber-400 text-white rounded-3xl p-6 max-w-sm w-full text-center shadow-2xl relative">
        <button
          onClick={() => setShowRequireProfileModal(false)}
          className="absolute top-4 right-4 text-white/60 hover:text-white p-1 rounded-full hover:bg-white/10 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="w-14 h-14 bg-amber-400/20 rounded-full flex items-center justify-center mx-auto mb-3 border border-amber-400/40">
          <Bookmark className="w-7 h-7 text-amber-400" />
        </div>
        <h3 className="text-lg font-bold text-amber-300 mb-2">
          {selectedLang === 'EN' ? 'Profile Completion Required' : 'Perfil Completo Requerido'}
        </h3>
        <p className="text-xs text-slate-200 mb-5 leading-relaxed">
          {selectedLang === 'EN'
            ? 'Saving chats and conversation bookmarks to your Profile is exclusively available to registered learners with a completed profile.'
            : 'Guardar conversaciones y marcadores en tu Perfil es una función exclusiva para estudiantes registrados con perfil completo.'}
        </p>
        <div className="flex gap-2">
          <button
            onClick={() => {
              setShowRequireProfileModal(false);
              setRightPanelTab('settings');
            }}
            className="flex-1 py-2.5 px-3 rounded-xl bg-[#FFFF00] text-black font-bold text-xs hover:bg-[#E6E600] transition-colors shadow-lg cursor-pointer flex items-center justify-center gap-1.5"
          >
            <UserCheck className="w-4 h-4" />
            <span>{selectedLang === 'EN' ? 'Complete Profile' : 'Completar Perfil'}</span>
          </button>
          <button
            onClick={() => setShowRequireProfileModal(false)}
            className="py-2.5 px-3 rounded-xl bg-white/10 text-white font-semibold text-xs hover:bg-white/20 transition-colors border border-white/20 cursor-pointer"
          >
            {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
          </button>
        </div>
      </div>
    </div>
  )}

  {/* Bookmark / Chat Notification Toast intentionally omitted per UX refinement */}

  {/* Email / Google / Guest Auth Modal */}
  <AuthModal 
    isOpen={!!authModalMode}
    onClose={() => setAuthModalMode(null)}
    selectedLang={selectedLang}
    initialIsRegister={authIsRegister}
    initialShowEmail={true}
    onEmailAuthSubmit={(_e, isRegister, nameVal, emailVal, passVal) => {
      handlePerformEmailAuth(isRegister, nameVal, emailVal, passVal);
    }}
    onGoogleLogin={handleGoogleLogin}
    onGuestLogin={handleGuestLogin}
  />

  {/* Full Screen Live Section Overlay (Unified US Passport Cover by organizational role) */}
  {isLiveFullScreen && (
    <div
      data-passport-role={activePassportRole}
      className="fixed inset-0 z-[100] flex flex-col justify-between items-center text-center p-4 sm:p-6 select-none overflow-hidden animate-fade-in text-white bg-[var(--passport-bg)] transition-colors duration-500 ease-out"
      style={passportCoverSurfaceStyle}
    >
      <svg aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none opacity-[0.14] mix-blend-soft-light z-0">
        <defs>
          <filter id="voyager-passport-leather-grain-fs" x="0%" y="0%" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" seed="11" result="noise" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
        </defs>
        <rect width="100%" height="100%" filter="url(#voyager-passport-leather-grain-fs)" />
      </svg>
      {isConversationalMenuOpen && renderConversationalMenuContent(true)}
      {/* Top Header Bar */}
      <div className="w-full max-w-5xl flex items-center justify-between z-20 px-2 pt-3 sm:pt-5">
        {/* Top-Left Plus (+) Icon Button */}
        <div className="relative z-30">
          <button
            type="button"
            onClick={handleToggleMyLessonsOverlay}
            className={`w-10 h-10 sm:w-11 sm:h-11 bg-transparent hover:bg-transparent border-0 shadow-none transition-colors cursor-pointer active:scale-95 flex items-center justify-center ${
              isConversationalMenuOpen ? 'text-[#E8B931]' : 'text-[#9CA3AF] hover:text-[#E8B931]'
            }`}
            title={selectedLang === 'EN' ? 'My Lessons' : 'Mis Lecciones'}
            aria-label={selectedLang === 'EN' ? 'My Lessons' : 'Mis Lecciones'}
          >
            <Folder className="w-5 h-5 sm:w-6 sm:h-6 text-current transition-colors duration-200" />
          </button>
        </div>

        {/* Top-Center Unified Gold US Passport Title + Perforated Student ID */}
        <div className="flex flex-col items-center justify-center text-center select-none max-w-[72%]">
          <h1
            style={{
              fontFamily: '"Cinzel", Georgia, serif',
              letterSpacing: dynamicPassportTitle.length > 15 ? '0.10em' : dynamicPassportTitle.length > 9 ? '0.15em' : '0.20em',
              ...passportFlatGoldStyle,
            }}
            className={`${
              dynamicPassportTitle.length > 15
                ? 'text-[14px] sm:text-[18px] md:text-[21px] pl-[0.10em]'
                : dynamicPassportTitle.length > 10
                  ? 'text-[18px] sm:text-[21px] md:text-[24px] pl-[0.15em]'
                  : 'text-[19px] sm:text-[24px] md:text-[29px] pl-[0.20em]'
            } font-bold uppercase leading-none truncate max-w-full`}
          >
            {dynamicPassportTitle}
          </h1>
          {passportSurname && (
            <span
              style={{
                fontFamily: '"Cinzel", Georgia, serif',
                letterSpacing: passportSurname.length > 14 ? '0.14em' : '0.22em',
                ...passportFlatGoldStyle,
              }}
              className={`text-[14pt] font-semibold uppercase block leading-none ${
                passportSurname.length > 14 ? 'pl-[0.14em]' : 'pl-[0.22em]'
              } mt-1.5 truncate max-w-full`}
            >
              {passportSurname}
            </span>
          )}
          {passportStudentId && (
            <PassportPerforatedId
              value={passportStudentId}
              className="h-[45px] sm:h-[53px] w-auto max-w-full select-none mt-5 sm:mt-6"
            />
          )}
        </div>

        {/* Top-Right Minimize/Exit Fullscreen Button */}
        <button
          type="button"
          onClick={() => setIsLiveFullScreen(false)}
          className="w-10 h-10 sm:w-11 sm:h-11 bg-transparent hover:bg-transparent text-[#9CA3AF] hover:text-[#E8B931] border-0 shadow-none transition-colors cursor-pointer active:scale-95 flex items-center justify-center"
          title={selectedLang === 'EN' ? 'Minimize View' : 'Minimizar Vista'}
          aria-label={selectedLang === 'EN' ? 'Minimize View' : 'Minimizar Vista'}
        >
          <Minimize className="w-5 h-5 sm:w-6 sm:h-6 text-current transition-colors duration-200" />
        </button>
      </div>

      {/* Center Area: Unified Embossed Great Seal Eagle & 360° Golden Sparkle Ring */}
      <div className="relative flex-1 w-full max-w-2xl flex flex-col items-center justify-center py-1 my-auto z-20">
        <div
          onClick={handleSoundWaveClick}
          onMouseEnter={() => setIsPassportSealHovered(true)}
          onMouseLeave={() => setIsPassportSealHovered(false)}
          aria-label={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
          className="relative w-80 sm:w-[400px] md:w-[460px] aspect-square flex items-center justify-center cursor-pointer group transition-all duration-300 hover:scale-[1.02] active:scale-95"
        >
          <canvas
            ref={fullScreenParticleCanvasRef}
            data-mode="passport-circle"
            width={800}
            height={800}
            className="absolute inset-0 z-[5] w-full h-full object-contain pointer-events-none"
          />
          {renderPassportEagleSeal('passport-fullscreen-eagle')}
        </div>
      </div>

      {/* Bottom Control Bar */}
      <div className="w-full max-w-md flex items-center justify-center gap-2 sm:gap-3 z-20 pb-[var(--voyager-panel-gutter)] px-[var(--voyager-panel-gutter)]">
        <div className="flex-1">
          <ChatInputBox
            isDarkMode={true}
            variant="passportGold"
            aboveModeContent={
              <button
                type="button"
                onClick={handleSoundWaveClick}
                aria-label={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
                title={isPaused ? (selectedLang === 'EN' ? 'Resume' : 'Reanudar') : (selectedLang === 'EN' ? 'Pause' : 'Pausar')}
                className="group/mic cursor-pointer focus:outline-none active:scale-95 transition-transform p-0.5"
              >
                {renderPassportGoldMicIcon('passport-fullscreen-mic', 'w-8 h-8 sm:w-9 sm:h-9')}
              </button>
            }
            placeholderText={selectedLang === 'EN' ? 'Type your message...' : 'Escribe tu mensaje...'}
            selectedLang={selectedLang}
            isConnected={isConnected}
            isPaused={isPaused}
            pause={handlePauseButtonClick}
            resume={resume}
            currentMode={currentModeObj.id}
            onNewChat={handleCreateNewChat}
            onSaveChat={handleBookmarkChat}
            onOpenSavedChats={() => {
              setRightPanelTab('conversations');
            }}
            savedChatsCount={savedChats.length}
            isCurrentChatSaved={!!currentBookmarkedChatId}
            onSelectMode={(modeId) => {
              if (isPaused && typeof resume === 'function') {
                resume();
              }
              handleModeSelection(modeId as ConversationMode);
              applyChosenMode(modeId as ConversationMode);
              if (isConnected) {
                const modeItem = modeDetails.find(m => m.id === modeId);
                if (modeItem) {
                  sendText(`[INSTRUCCIÓN DE SISTEMA: El usuario ha seleccionado el modo de conversación: "${modeItem.nameEs}". Cambia tu estilo e idioma inmediatamente a este modo: "${modeItem.descEs}"]`);
                }
              }
            }}
            value={fullScreenInput}
            onChangeValue={setFullScreenInput}
            onSubmitText={(text) => {
              const trimmed = text ? text.trim() : '';
              if (!trimmed) return;
              setIsDictationActive(false);
              if (rightPanelTab === 'roadmap') {
                window.dispatchEvent(new CustomEvent('voyager-send-message', { detail: { text: trimmed } }));
              } else if (!tryHandleWelcomeQuestionnaireText(trimmed)) {
                addUserMessage(trimmed);
                sendText(trimmed);
              }
              setFullScreenInput('');
            }}
            isLiveVoiceActive={isDictationActive}
            onToggleLiveVoice={() => {
              setIsDictationActive(prev => !prev);
            }}
          />
        </div>
      </div>
    </div>
  )}
  {/* SYSTEM RESET MODAL (Opened by Gear Icon) */}
  {isResetModalOpen && (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full p-5 md:p-6 relative text-slate-900 max-h-[90vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="flex items-start justify-between border-b border-slate-100 pb-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-100 text-red-600 flex items-center justify-center font-black text-lg shrink-0">
              ⚠️
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 uppercase tracking-wide">
                {selectedLang === 'EN' ? 'SYSTEM REINITIALIZATION CENTER (START FROM SCRATCH)' : 'CENTRO DE REINICIO DEL SISTEMA (DESDE CERO)'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                {selectedLang === 'EN'
                  ? 'As Super Admin, you can reset all application modules, student learning records, chat memory, and local state caches back to zero for a clean start.'
                  : 'Como Super Admin, puede reiniciar todos los módulos de la aplicación, registros de estudiantes, memoria de charla y cachés a cero para empezar limpios.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsResetModalOpen(false)}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {resetSystemNotice && (
          <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{resetSystemNotice}</span>
          </div>
        )}

        {/* Reset Action Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          
          {/* Reset All */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 flex flex-col justify-between gap-3">
            <div>
              <h4 className="text-xs font-black text-red-700 uppercase flex items-center gap-1.5 mb-1">
                <RotateCw className="w-3.5 h-3.5" />
                {selectedLang === 'EN' ? 'TOTAL RESET (START FROM ZERO)' : 'REINICIO TOTAL (DESDE CERO)'}
              </h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {selectedLang === 'EN' ? 'Clears all Civics scores, transcripts, student metrics, and onboarding preferences.' : 'Limpia todos los puntajes de cívica, transcripciones, métricas y preferencias.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSystemReset('all')}
              disabled={isResettingSystem}
              className="w-full bg-red-600 hover:bg-red-700 text-white font-bold text-xs py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isResettingSystem ? (selectedLang === 'EN' ? 'Resetting...' : 'Reiniciando...') : (selectedLang === 'EN' ? 'Execute Total System Reset' : 'Ejecutar Reinicio Total')}</span>
            </button>
          </div>

          {/* Reset Student Progress Only */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 flex flex-col justify-between gap-3">
            <div>
              <h4 className="text-xs font-black text-amber-800 uppercase flex items-center gap-1.5 mb-1">
                <GraduationCap className="w-3.5 h-3.5" />
                {selectedLang === 'EN' ? 'RESET LEARNER PROGRESS ONLY' : 'REINICIAR SOLO PROGRESO'}
              </h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {selectedLang === 'EN' ? 'Resets Civics 128 answer history, practice streaks, and evaluation metrics.' : 'Reinicia el historial de Cívica 128, racha diaria y evaluaciones.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSystemReset('progress')}
              disabled={isResettingSystem}
              className="w-full bg-[#FFFF00] hover:bg-[#E6E600] text-black font-bold text-xs py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{selectedLang === 'EN' ? 'Reset Progress & Streaks' : 'Reiniciar Progreso y Rachas'}</span>
            </button>
          </div>

          {/* Reset Chat Transcript */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 flex flex-col justify-between gap-3">
            <div>
              <h4 className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5 mb-1">
                <Activity className="w-3.5 h-3.5 text-slate-600" />
                {selectedLang === 'EN' ? 'CLEAR CHAT & TRANSCRIPT MEMORY' : 'LIMPIAR MEMORIA DE CHARLA'}
              </h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {selectedLang === 'EN' ? 'Clears Live agent message logs and active session transcripts.' : 'Limpia el historial de la voz en vivo y transcripciones.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSystemReset('chat')}
              disabled={isResettingSystem}
              className="w-full bg-[#0D224A] hover:bg-[#1A365D] text-white font-bold text-xs py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5 text-amber-400" />
              <span>{selectedLang === 'EN' ? 'Clear Conversation Logs' : 'Limpiar Historial de Conversación'}</span>
            </button>
          </div>

          {/* Reset Caches */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 flex flex-col justify-between gap-3">
            <div>
              <h4 className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5 mb-1">
                <Settings className="w-3.5 h-3.5 text-slate-600" />
                {selectedLang === 'EN' ? 'RESET LOCAL CACHE & CONFIG' : 'REINICIAR CACHÉ Y CONFIG'}
              </h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {selectedLang === 'EN' ? 'Clears cached presets, saved preferences, and offline tokens.' : 'Limpia ajustes guardados, preferencias y tokens locales.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSystemReset('cache')}
              disabled={isResettingSystem}
              className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{selectedLang === 'EN' ? 'Flush App Caches' : 'Vaciar Caché Local'}</span>
            </button>
          </div>

        </div>
      </div>
    </div>
  )}
  </div>
  )}
  </div>
  )}
  {/* Audio Stream & Pipeline Diagnostic Panel Modal */}
  <AudioDiagnosticPanel
    isOpen={isDiagnosticOpen}
    onClose={() => setIsDiagnosticOpen(false)}
    isConnected={isConnected}
    isSessionActive={isSessionActive}
    isPaused={isPaused}
    volume={volume}
    statusText={statusText}
    error={error}
    selectedLang={selectedLang}
    framesSent={framesSent}
    chunksReceived={chunksReceived}
    lastUserTranscription={lastUserTranscription}
    lastModelResponse={lastModelResponse}
  />
  </div>
  </div>
  </div>
  );
};

export default LiveAgent;
