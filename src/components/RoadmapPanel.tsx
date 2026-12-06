import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { User, LogOut, Compass, Calendar, Award, CheckCircle2, Circle, Target, ChevronLeft, ChevronRight, ChevronDown, Mail, Key, Users, Sparkles, Activity, BookOpen, Volume2, Apple, Lock, Bot, MessageSquare, Pause, TrendingUp, Play, Flame, Camera, Upload, X, Globe, Heart, Clock, Settings, Pencil, Plus, Tag, Check, History, FileText, Bookmark, Info, Bell, Send, PieChart, FileBadge, GraduationCap, CreditCard, Printer, Trash2, CircleDollarSign, Maximize, Minimize, LayoutGrid } from 'lucide-react';
import { googleSignIn, logout, auth } from '../services/firebaseAuth';
import { saveUserProfile, syncOrMigrateUserOnAuth, getLocalProfileCache, setLocalProfileCache } from '../services/userProfileService';
import voyagerRobot from '../assets/images/voyager_robot_1783082204380.png';
import { IMMERSION_CURRICULUM, CIUDADANIA_CURRICULUM } from '../constants';
import { TeacherInsightsPanel } from './TeacherInsightsPanel';
import { parseAndRenderEmojis } from './VoyagerEmoji';
import { Achievements } from './Achievements';
import { ChatInputBox } from './ChatInputBox';
import { CivicsProgressTracker } from '../domain/CivicsProgressTracker';
import { ActivityCalendar } from './ActivityCalendar';
import { RecommendedProLessonsCarousel } from './RecommendedProLessonsCarousel';
import { VoyagerMessagingModal } from './VoyagerMessagingModal';
import { StudentCertificatePreview } from './StudentCertificatePreview';
import { MiniCalendarPicker, calculateAgeFromDate } from './MiniCalendarPicker';
import { getStoredLessonAttempts, LessonEvaluationRecord } from '../domain/LessonGradingSystem';
import { VOYAGER_ASSISTANT_NAVIGATE_EVENT, VoiceAssistantSection } from '../domain/VoyagerVoiceAssistant';
import { LessonEvaluationsList } from './LessonEvaluationsList';
import { fetchUnifiedStudentAssignments, assignHomeworkToStudent, updateUnifiedAssignmentTitle, deleteUnifiedAssignment, UnifiedAssignment, DEMO_ASSIGNMENTS } from '../services/teacherStudentService';
import { StripePaymentModal } from './StripePaymentModal';
import { getMasterLessons, MasterLesson } from '../data/masterLessonsData';
import { fetchActiveCertificate, fetchCertificateHistory, CEFR_TITLES } from '../services/certificateService';
import { CEFR_GOLD_SEALS } from '../constants/cefrSeals';
import { LessonClassIcon, resolveUniqueLessonIllustrationUrls } from './LessonClassIcon';
import { GradeBreakdownDonutChart, GRADE_SKILL_COLORS } from './GradeBreakdownDonutChart';
import { StudentProfileGuillocheBg } from './StudentProfileGuillocheBg';
import {
  FOUNDATIONAL_LESSONS,
  FOUNDATIONAL_LESSON_IDS,
  MembershipBulletKey,
  LessonIntroMetadata,
  buildMembershipBulletPrompt,
  buildSpokenLessonIntroductionPrompt,
  buildDiscoverVoyagerWalkthroughPrompt,
} from '../services/voyagerAccessTracker';
import { PrivateLessonsWorkflow } from './PrivateLessonsWorkflow';
import { TeacherPrivateServicesTab } from './teacher/TeacherPrivateServicesTab';
import {
  ALEJANDRA_TEACHER_ID,
  getTeacherProfileById,
  getPrivateLessonRequests,
  PRIVATE_REQUEST_STATUS_LABELS,
  buildPrivateLessonsIntroPrompt,
  TeacherProfileConfig,
  PrivateLessonRequest,
  StudentProfileSnapshot,
} from '../services/privateLessonsService';
import { UnifiedLessonDetailCard } from './UnifiedLessonDetailCard';
import {
  normalizeMembershipPlan,
  getMembershipPlanSpec,
  emitVoyagerEcosystemEvent,
  computeLessonCircleMetrics,
  VOYAGER_ECOSYSTEM_EVENT,
} from '../services/voyagerSystemContext';

interface RoadmapPanelProps {
  selectedLang: 'EN' | 'ES';
  learnedWordsCount: number;
  grammarScore: number;
  pronunciationScore: number;
  chatMessages: any[];
  isPaused: boolean;
  isConnected: boolean;
  pause: () => void;
  resume: () => void;
  activeSubTab?: 'welcome' | 'level' | 'lessons' | 'achievements' | 'streak';
  onSelectSubTab?: (subTab: 'welcome' | 'level' | 'lessons' | 'achievements' | 'streak') => void;
  scores?: {
    grammar: number;
    pronunciation: number;
    confidence: number;
    naturalness: number;
  };
  learnedWords?: string[];
  accentPatterns?: string[];
  onAskVoyager: (text: string) => void;
  onNavigateTab?: (tab: 'home' | 'chat' | 'progress' | 'teachers' | 'settings') => void;
  onLogout?: () => void;
  onRedoOnboarding?: () => void;
  onLoadChat?: (chat: any) => void;
  onOpenSavedChats?: () => void;
  isEditingProfile?: boolean;
  onToggleEditProfile?: () => void;
  isDarkMode?: boolean;
  onStartLesson?: (lesson: any, assignment?: any) => void;
  onStopVoyagerAudio?: () => void;
  onOpenPlacementTest?: () => void;
  isAuthenticated?: boolean;
  onGoogleLogin?: () => void;
}

interface UserProfile {
  name: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone?: string;
  city?: string;
  studentId?: string;
  provider: 'Google' | 'Apple' | 'Email' | 'Guest' | 'Admin';
  goal: string;
  levelEstimate: string;
  completedDays: number[];
  plan?: 'FREE' | 'BASIC' | 'PRO';
  country?: string;
  category?: string;
  education?: string;
  interests?: string;
  timePerWeek?: string;
  age?: number;
  birthDate?: string;
  avatarUrl?: string;
  photoURL?: string;
  avatarType?: 'user' | 'man' | 'woman' | 'student' | 'astronaut' | 'female_robot' | 'male_robot' | 'custom';
  createdAt?: string;
  bookedLesson?: {
    teacherName: string;
    dateTime: string;
  };
}

export const sanitizeUserProfileNames = (profile: Partial<UserProfile>): { firstName: string; lastName: string; fullName: string } => {
  let rawName = (profile.name || '').replace(/\(Admin\)/gi, '').replace(/\(Student View\)/gi, '').trim();
  let rawFirst = (profile.firstName || '').replace(/\(Admin\)/gi, '').trim();
  let rawLast = (profile.lastName || '').replace(/\(Admin\)/gi, '').trim();

  const isGuestPlaceholder = (str: string) => {
    if (!str) return true;
    const s = str.trim().toLowerCase();
    return s === 'invitado' || s === 'guest' || s === 'estudiante' || s === 'learner' || s === 'guest learner' || s === 'estudiante invitado' || s === 'invitado voyager' || s === 'guest voyager';
  };

  const isRealName = (str: string) => {
    return Boolean(str && str.trim() && !isGuestPlaceholder(str));
  };

  // If rawFirst is a placeholder or empty, but rawName is a real name (e.g. "Federico Sandoval")
  if (isGuestPlaceholder(rawFirst) && isRealName(rawName)) {
    const parts = rawName.split(/\s+/).filter(Boolean);
    rawFirst = parts[0] || '';
    if (parts.length > 1) {
      rawLast = parts.slice(1).join(' ');
    } else {
      rawLast = '';
    }
  } else if (rawFirst && isRealName(rawFirst) && !rawLast && isRealName(rawName) && rawName.includes(' ')) {
    // If rawFirst is "Federico", but rawName is "Federico Sandoval" and rawLast is empty
    const parts = rawName.split(/\s+/).filter(Boolean);
    if (parts.length > 1 && parts[0].toLowerCase() === rawFirst.toLowerCase()) {
      rawLast = parts.slice(1).join(' ');
    }
  }

  // Deduplicate repeated adjacent words in rawFirst if present
  if (rawFirst.includes(' ')) {
    const firstWords = rawFirst.split(/\s+/);
    const uniqueFirstWords = firstWords.filter((w, i) => i === 0 || w.toLowerCase() !== firstWords[i - 1].toLowerCase());
    rawFirst = uniqueFirstWords[0] || '';
    if (!rawLast && uniqueFirstWords.length > 1) {
      rawLast = uniqueFirstWords.slice(1).join(' ');
    }
  }

  // Deduplicate repeated adjacent words in rawLast if present
  if (rawLast.includes(' ')) {
    const lastWords = rawLast.split(/\s+/);
    const uniqueLastWords = lastWords.filter((w, i) => i === 0 || w.toLowerCase() !== lastWords[i - 1].toLowerCase());
    rawLast = uniqueLastWords.join(' ');
  }

  // If rawFirst and rawLast overlap (e.g. rawFirst = "Federico Sandoval", rawLast = "Sandoval")
  if (rawFirst && rawLast && rawFirst.toLowerCase().endsWith(rawLast.toLowerCase())) {
    rawFirst = rawFirst.slice(0, rawFirst.toLowerCase().lastIndexOf(rawLast.toLowerCase())).trim();
  }

  // If rawFirst is missing, extract from rawName
  if (!rawFirst && rawName) {
    const nameParts = rawName.split(/\s+/).filter((w, i, arr) => i === 0 || w.toLowerCase() !== arr[i - 1].toLowerCase());
    rawFirst = nameParts[0] || '';
    if (!rawLast && nameParts.length > 1) {
      rawLast = nameParts.slice(1).join(' ');
    }
  }

  if (!rawFirst) rawFirst = 'Estudiante';
  if (!rawLast) rawLast = '';

  // Construct full clean name without repeated words
  const fullParts = [rawFirst, ...rawLast.split(/\s+/)].filter(Boolean);
  const deduplicatedParts: string[] = [];
  fullParts.forEach(part => {
    if (deduplicatedParts.length === 0 || deduplicatedParts[deduplicatedParts.length - 1].toLowerCase() !== part.toLowerCase()) {
      deduplicatedParts.push(part);
    }
  });

  return {
    firstName: rawFirst,
    lastName: rawLast,
    fullName: deduplicatedParts.join(' ')
  };
};

export const RoadmapPanel: React.FC<RoadmapPanelProps> = ({
  selectedLang,
  learnedWordsCount,
  grammarScore,
  pronunciationScore,
  chatMessages,
  isPaused,
  isConnected,
  pause,
  resume,
  scores,
  learnedWords,
  accentPatterns,
  onAskVoyager,
  onNavigateTab,
  onLogout,
  onRedoOnboarding,
  onLoadChat,
  onOpenSavedChats,
  activeSubTab: externalActiveSubTab,
  onSelectSubTab,
  isEditingProfile: externalIsEditingProfile,
  onToggleEditProfile,
  isDarkMode = false,
  onStartLesson,
  onStopVoyagerAudio,
  onOpenPlacementTest,
  isAuthenticated,
  onGoogleLogin
}) => {
  const formatStudyTimeCompact = (rawTime?: string): string => {
    const isEn = selectedLang === 'EN';
    if (!rawTime) return isEn ? '5 hrs./week' : '5 hrs./semana';
    const val = rawTime.trim().toLowerCase();
    const numMatch = val.match(/(\d+(?:\.\d+)?)/);
    if (numMatch) {
      const hours = parseFloat(numMatch[1]);
      if (Number.isFinite(hours) && hours > 0) {
        const unit = hours === 1 ? 'hr.' : 'hrs.';
        return isEn ? `${hours} ${unit}/week` : `${hours} ${unit}/semana`;
      }
    }
    if (val.includes('diaria') || val.includes('daily')) return isEn ? '7 hrs./week' : '7 hrs./semana';
    return rawTime.replace(/horas/gi, 'hrs.').replace(/hora/gi, 'hr.').replace(/hours/gi, 'hrs.').replace(/hour/gi, 'hr.');
  };

  const formatStudyHoursOption = (rawTime?: string): string => {
    const isEn = selectedLang === 'EN';
    if (!rawTime) return isEn ? '5 hrs./week' : '5 hrs./semana';
    const val = rawTime.trim().toLowerCase();
    if (val.includes('2')) return isEn ? '2 hrs./week' : '2 hrs./semana';
    if (val.includes('10')) return isEn ? '10 hrs./week' : '10 hrs./semana';
    if (val.includes('7') || val.includes('diaria') || val.includes('daily')) return isEn ? '7 hrs./week' : '7 hrs./semana';
    return isEn ? '5 hrs./week' : '5 hrs./semana';
  };

  const formatPhoneNumber = (raw?: string): string => {
    if (!raw) return '+502 34262524';
    let clean = raw.replace(/[()]/g, '').trim();
    if (clean.includes('555') && clean.includes('123-4567')) {
      return '+502 34262524';
    }
    if (clean.startsWith('+')) {
      const afterPlus = clean.slice(1).trim();
      if (afterPlus.includes(' ')) {
        return `+${afterPlus}`;
      }
      if (afterPlus.startsWith('502') && afterPlus.length > 3) {
        return `+502 ${afterPlus.slice(3).trim()}`;
      }
      if (afterPlus.startsWith('1') && afterPlus.length > 1) {
        return `+1 ${afterPlus.slice(1).trim()}`;
      }
      return `+${afterPlus}`;
    }
    if (clean.startsWith('502')) {
      return `+502 ${clean.slice(3).trim()}`;
    }
    if (clean.startsWith('1') && clean.length > 1) {
      return `+1 ${clean.slice(1).trim()}`;
    }
    return `+${clean}`;
  };

  const guestUser: UserProfile = {
    name: selectedLang === 'EN' ? 'Guest Learner' : 'Estudiante Invitado',
    firstName: selectedLang === 'EN' ? 'Guest' : 'Invitado',
    lastName: '',
    email: 'federico.sandoval@example.com',
    phone: '+502 34262524',
    city: selectedLang === 'EN' ? 'Guatemala City' : 'Ciudad de Guatemala',
    studentId: 'STU-001',
    provider: 'Guest',
    category: selectedLang === 'EN' ? 'Student' : 'Estudiante',
    goal: selectedLang === 'EN' ? 'Travel & Daily Conversation' : 'Viajes y conversación diaria',
    levelEstimate: 'Medium',
    country: selectedLang === 'EN' ? 'Not specified' : 'No especificado',
    age: undefined,
    education: selectedLang === 'EN' ? 'General' : 'General',
    interests: selectedLang === 'EN' ? 'English Learning' : 'Aprendizaje de Inglés',
    timePerWeek: '5 hr/wk',
    avatarType: 'user',
    completedDays: [1],
    plan: 'PRO'
  };

  const adminUser: UserProfile = {
    name: 'Federico Sandoval',
    firstName: 'Federico',
    lastName: 'Sandoval',
    email: 'theorangesnowman@gmail.com',
    phone: '+502 34262524',
    city: 'Ciudad de Guatemala',
    studentId: 'STU-001',
    provider: 'Admin',
    category: selectedLang === 'EN' ? 'Student' : 'Estudiante',
    goal: selectedLang === 'EN' ? 'Academic success' : 'Éxito académico',
    levelEstimate: 'Medium',
    country: 'Guatemala',
    age: 63,
    education: selectedLang === 'EN' ? 'University' : 'Universidad',
    interests: selectedLang === 'EN' ? 'Technology, Culture, Travel, Business, Music' : 'Tecnología, Cultura, Viajes, Negocios, Música',
    timePerWeek: '5 hr/wk',
    avatarType: 'user',
    completedDays: [1],
    plan: 'PRO'
  };

  const defaultUser = guestUser;

  const getTranslatedLevel = (lvl: string) => {
    const l = (lvl || '').trim().toLowerCase();
    if (l.includes('medium') || l.includes('medio') || l.includes('intermediate') || l.includes('intermedio') || l.includes('b1') || l.includes('b2')) {
      return selectedLang === 'EN' ? 'Medium (B1-B2)' : 'Medio (B1-B2)';
    }
    if (l.includes('beginner') || l.includes('principiante') || l.includes('a1') || l.includes('a2')) {
      return selectedLang === 'EN' ? 'Beginner (A1-A2)' : 'Principiante (A1-A2)';
    }
    if (l.includes('advanced') || l.includes('avanzado') || l.includes('c1') || l.includes('c2')) {
      return selectedLang === 'EN' ? 'Advanced (C1-C2)' : 'Avanzado (C1-C2)';
    }
    if (l.includes('sure') || l.includes('seguro')) {
      return selectedLang === 'EN' ? 'Not Sure' : 'No estoy seguro';
    }
    return selectedLang === 'EN' ? 'Medium (B1-B2)' : 'Medio (B1-B2)';
  };

  const getTranslatedCategory = (cat?: string) => {
    if (!cat) return selectedLang === 'EN' ? 'Student' : 'Estudiante';
    const c = cat.trim();
    if (selectedLang === 'EN') {
      if (c === 'Estudiante') return 'Student';
      if (c === 'Profesional') return 'Professional';
      if (c === 'Viajante' || c === 'Viajero') return 'Traveler';
      if (c === 'Docente' || c === 'Profesor') return 'Teacher';
      return c;
    } else {
      if (c === 'Student') return 'Estudiante';
      if (c === 'Professional') return 'Profesional';
      if (c === 'Traveler') return 'Viajante';
      if (c === 'Teacher') return 'Docente';
      return c;
    }
  };

  const getTranslatedEducation = (edu?: string) => {
    if (!edu) return selectedLang === 'EN' ? 'University' : 'Universidad';
    const e = edu.trim();
    if (selectedLang === 'EN') {
      if (e === 'Universidad') return 'University';
      if (e === 'Secundaria') return 'High School';
      if (e === 'Posgrado') return 'Postgraduate';
      if (e === 'Autodidacta') return 'Self-Taught';
      return e;
    } else {
      if (e === 'University') return 'Universidad';
      if (e === 'High School' || e === 'Secondary') return 'Secundaria';
      if (e === 'Postgraduate') return 'Posgrado';
      if (e === 'Self-Taught') return 'Autodidacta';
      return e;
    }
  };

  const getTranslatedGoal = (goal?: string) => {
    if (!goal) return selectedLang === 'EN' ? 'Academic success' : 'Éxito académico';
    const g = goal.trim();
    if (selectedLang === 'EN') {
      if (g === 'Éxito académico') return 'Academic success';
      if (g === 'Inglés profesional y carrera') return 'Career & Business English';
      if (g === 'Viajes y conversación diaria') return 'Travel & Daily Conversation';
      if (g === 'Viajes y cultura') return 'Travel & Culture';
      if (g === 'Cívica 128 y Ciudadanía EE.UU.') return 'US Civics 128 & Citizenship';
      if (g === 'Fluidez diaria') return 'Daily Fluency';
      return g;
    } else {
      if (g === 'Travel & Daily Conversation') return 'Viajes y conversación diaria';
      if (g === 'Academic success') return 'Éxito académico';
      if (g === 'Career & Business English') return 'Inglés profesional y carrera';
      if (g === 'Travel & Culture') return 'Viajes y cultura';
      if (g === 'US Civics 128 & Citizenship') return 'Cívica 128 y Ciudadanía EE.UU.';
      if (g === 'Daily Fluency') return 'Fluidez diaria';
      return g;
    }
  };

  const getCountryWithFlag = (country: string) => {
    if (!country) return '';
    const clean = country.trim().toLowerCase();
    if (clean.includes('costa rica')) return `${country} 🇨🇷`;
    if (clean.includes('mexico') || clean.includes('méxico')) return `${country} 🇲🇽`;
    if (clean.includes('colombia')) return `${country} 🇨🇴`;
    if (clean.includes('spain') || clean.includes('españa')) return `${country} 🇪🇸`;
    if (clean.includes('argentina')) return `${country} 🇦🇷`;
    if (clean.includes('chile')) return `${country} 🇨🇱`;
    if (clean.includes('peru') || clean.includes('perú')) return `${country} 🇵🇪`;
    if (clean.includes('venezuela')) return `${country} 🇻🇪`;
    if (clean.includes('ecuador')) return `${country} 🇪🇨`;
    if (clean.includes('guatemala')) return `${country} 🇬🇹`;
    if (clean.includes('cuba')) return `${country} 🇨🇺`;
    if (clean.includes('bolivia')) return `${country} 🇧🇴`;
    if (clean.includes('dominicana')) return `${country} 🇩🇴`;
    if (clean.includes('honduras')) return `${country} 🇭🇳`;
    if (clean.includes('paraguay')) return `${country} 🇵🇾`;
    if (clean.includes('uruguay')) return `${country} 🇺🇾`;
    if (clean.includes('nicaragua')) return `${country} 🇳🇮`;
    if (clean.includes('panama') || clean.includes('panamá')) return `${country} 🇵🇦`;
    if (clean.includes('salvador')) return `${country} 🇸🇻`;
    if (clean.includes('puerto rico')) return `${country} 🇵🇷`;
    if (clean.includes('united states') || clean.includes('estados unidos') || clean.includes('usa')) return `${country} 🇺🇸`;
    return country;
  };

  const getProfileBadges = (u: UserProfile) => {
    const isEn = selectedLang === 'EN';
    const goalText = u.goal || '';
    
    let trackLabel = isEn ? 'STUDENT' : 'ESTUDIANTE';
    let subGoalLabel = goalText;
    
    if (goalText.startsWith('Professional:')) {
      trackLabel = isEn ? 'PROFESSIONAL' : 'PROFESIONAL';
      subGoalLabel = goalText.replace('Professional:', '').trim();
    } else if (goalText.startsWith('Academic:')) {
      trackLabel = isEn ? 'STUDENT' : 'ESTUDIANTE';
      subGoalLabel = goalText.replace('Academic:', '').trim();
    } else if (goalText.startsWith('Travel:')) {
      trackLabel = isEn ? 'TRAVELER' : 'VIAJANTE';
      subGoalLabel = goalText.replace('Travel:', '').trim();
    } else if (goalText.startsWith('Teachers:') || goalText.startsWith('Docentes') || goalText.startsWith('Docente')) {
      trackLabel = isEn ? 'TEACHER' : 'DOCENTE';
      subGoalLabel = goalText.replace('Teachers:', '').trim();
    }
    
    trackLabel = trackLabel.toUpperCase();
    subGoalLabel = subGoalLabel.toUpperCase();
    
    let levelLabel = u.levelEstimate || 'Intermediate';
    if (levelLabel === 'Beginner') {
      levelLabel = isEn ? 'BEGINNER (A1-A2)' : 'PRINCIPIANTE (A1-A2)';
    } else if (levelLabel === 'Intermediate') {
      levelLabel = isEn ? 'INTERMEDIATE (B1-B2)' : 'INTERMEDIO (B1-B2)';
    } else if (levelLabel === 'Advanced') {
      levelLabel = isEn ? 'ADVANCED (C1-C2)' : 'AVANZADO (C1-C2)';
    } else if (levelLabel === 'Not Sure') {
      levelLabel = isEn ? "I'M NOT SURE" : 'NO ESTOY SEGURO';
    } else {
      levelLabel = levelLabel.toUpperCase();
    }
    
    return {
      trackLabel,
      subGoalLabel: `${isEn ? 'GOAL' : 'META'}: ${subGoalLabel}`,
      levelLabel: `${isEn ? 'LEVEL' : 'NIVEL'}: ${levelLabel}`
    };
  };

  const readAccountFromStorage = React.useCallback((): UserProfile => {
    const fbUser = auth.currentUser;
    const isLoggedIn = Boolean(fbUser);
    const adminSession = typeof window !== 'undefined' ? localStorage.getItem('voyager_admin_logged_in') : null;

    if (!isLoggedIn && adminSession !== 'true') {
      return guestUser;
    }

    const isBaseAdmin = fbUser?.email?.toLowerCase() === 'theorangesnowman@gmail.com' || adminSession === 'true';
    const baseProfile = isBaseAdmin ? adminUser : guestUser;
    const adminPhoto = typeof window !== 'undefined' ? (localStorage.getItem('voyager_admin_photo_url') || fbUser?.photoURL || undefined) : undefined;
    const saved = typeof window !== 'undefined' ? localStorage.getItem('voyager_user_account') : null;
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed) {
          const resolvedPhoto = parsed.avatarUrl || parsed.photoURL || adminPhoto;
          const names = sanitizeUserProfileNames({
            ...parsed,
            name: parsed.name || fbUser?.displayName || baseProfile.name
          });
          const rawCountry = parsed.country;
          const countryVal = (!rawCountry || rawCountry === 'No especificado' || rawCountry === 'Not specified')
            ? (isBaseAdmin ? 'Guatemala' : baseProfile.country)
            : rawCountry;

          const hasSavedPlan = Boolean(parsed.plan && String(parsed.plan).trim());
          const resolvedPlan: 'FREE' | 'BASIC' | 'PRO' = hasSavedPlan
            ? normalizeMembershipPlan(parsed.plan)
            : (isBaseAdmin ? 'PRO' : 'FREE');

          return {
            ...baseProfile,
            ...parsed,
            plan: resolvedPlan,
            name: names.fullName || fbUser?.displayName || baseProfile.name,
            firstName: names.firstName || (isBaseAdmin ? 'Federico' : baseProfile.firstName),
            lastName: names.lastName || (isBaseAdmin ? 'Sandoval' : baseProfile.lastName),
            country: countryVal,
            age: parsed.age ?? (isBaseAdmin ? 63 : baseProfile.age),
            email: parsed.email || fbUser?.email || baseProfile.email,
            avatarUrl: resolvedPhoto,
            avatarType: parsed.avatarType || (resolvedPhoto ? 'custom' : 'user')
          };
        }
      } catch (e) {}
    }
    const defaultNames = sanitizeUserProfileNames({
      name: fbUser?.displayName || (fbUser?.email === 'theorangesnowman@gmail.com' ? 'Federico Sandoval' : baseProfile.name)
    });
    return {
      ...baseProfile,
      name: defaultNames.fullName || baseProfile.name,
      firstName: defaultNames.firstName || baseProfile.firstName,
      lastName: defaultNames.lastName || baseProfile.lastName,
      email: fbUser?.email || baseProfile.email,
      avatarUrl: fbUser?.photoURL || adminPhoto,
      avatarType: (fbUser?.photoURL || adminPhoto) ? 'custom' : 'user'
    };
  }, [selectedLang]);

  const [user, setUser] = useState<UserProfile>(readAccountFromStorage);

  useEffect(() => {
    const syncUser = () => {
      const nextUser = readAccountFromStorage();
      setUser(prev => {
        if (
          prev.name === nextUser.name &&
          prev.firstName === nextUser.firstName &&
          prev.lastName === nextUser.lastName &&
          prev.email === nextUser.email &&
          prev.country === nextUser.country &&
          prev.city === nextUser.city &&
          prev.phone === nextUser.phone &&
          prev.age === nextUser.age &&
          prev.category === nextUser.category &&
          prev.education === nextUser.education &&
          prev.goal === nextUser.goal &&
          prev.levelEstimate === nextUser.levelEstimate &&
          prev.timePerWeek === nextUser.timePerWeek &&
          prev.interests === nextUser.interests &&
          prev.avatarUrl === nextUser.avatarUrl &&
          prev.avatarType === nextUser.avatarType &&
          prev.plan === nextUser.plan &&
          prev.studentId === nextUser.studentId
        ) {
          return prev;
        }
        return nextUser;
      });
    };
    window.addEventListener('voyager_profile_updated', syncUser);
    window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, syncUser);
    window.addEventListener('storage', syncUser);
    return () => {
      window.removeEventListener('voyager_profile_updated', syncUser);
      window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, syncUser);
      window.removeEventListener('storage', syncUser);
    };
  }, [readAccountFromStorage]);

  const chatEndRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (chatEndRef.current) {
      if (chatEndRef.current.parentElement) {
        chatEndRef.current.parentElement.scrollTo({
          top: chatEndRef.current.parentElement.scrollHeight,
          behavior: 'smooth'
        });
      }
    }
  }, [chatMessages]);

  // Roadmap preferences
  const [selectedGoal, setSelectedGoal] = useState(user.goal || (selectedLang === 'EN' ? 'Academic success' : 'Éxito académico'));
  const [selectedLevel, setSelectedLevel] = useState(user.levelEstimate || 'Medium');
  const [editFirstName, setEditFirstName] = useState(user.firstName || 'Federico');
  const [editLastName, setEditLastName] = useState(user.lastName || 'Sandoval');
  const [editCategory, setEditCategory] = useState(user.category || (selectedLang === 'EN' ? 'Student' : 'Estudiante'));
  const [editCountry, setEditCountry] = useState(user.country || 'Guatemala');
  const [editAge, setEditAge] = useState<number | string>(user.age ?? 63);
  const [editBirthDate, setEditBirthDate] = useState<string>(
    user.birthDate || (user.age ? `${new Date().getFullYear() - user.age}-05-15` : '1963-05-15')
  );
  const [editPhone, setEditPhone] = useState(formatPhoneNumber(user.phone));
  const [editEmail, setEditEmail] = useState(user.email || 'federico.sandoval@example.com');
  const [editCity, setEditCity] = useState(user.city || (selectedLang === 'EN' ? 'Guatemala City' : 'Ciudad de Guatemala'));
  const [editEducation, setEditEducation] = useState(user.education || (selectedLang === 'EN' ? 'University' : 'Universidad'));
  const [editInterests, setEditInterests] = useState(user.interests || (selectedLang === 'EN' ? 'Technology, Culture, Travel, Business, Music' : 'Tecnología, Cultura, Viajes, Negocios, Música'));
  const [editPlan, setEditPlan] = useState<'FREE' | 'BASIC' | 'PRO'>(() => normalizeMembershipPlan(user.plan));
  const [newInterestInput, setNewInterestInput] = useState('');
  const [isAddingInterest, setIsAddingInterest] = useState(false);

  // Keep editPlan always synchronized with live user.plan so saving profile never reverts BASIC/PRO/FREE
  useEffect(() => {
    const normalized = normalizeMembershipPlan(user.plan);
    setEditPlan((prev) => (prev === normalized ? prev : normalized));
  }, [user.plan]);

  // Photo replacement interaction state (Screen #2)
  const [isPhotoEditActive, setIsPhotoEditActive] = useState(false);
  const [pendingPhotoPreview, setPendingPhotoPreview] = useState<string | null>(null);
  const photoInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleAddInterest = (itemToAdd?: string) => {
    const item = (itemToAdd || newInterestInput).trim();
    if (!item) return;
    const currentList = editInterests
      ? editInterests.split(',').map(s => s.trim()).filter(Boolean)
      : [];
    if (!currentList.some(i => i.toLowerCase() === item.toLowerCase())) {
      const updated = [...currentList, item].join(', ');
      setEditInterests(updated);
    }
    setNewInterestInput('');
  };

  const handleRemoveInterest = (itemToRemove: string) => {
    const currentList = editInterests
      ? editInterests.split(',').map(s => s.trim()).filter(Boolean)
      : [];
    const updated = currentList.filter(i => i.toLowerCase() !== itemToRemove.toLowerCase()).join(', ');
    setEditInterests(updated);
  };

  // ───────────────────────────────────────────────────────────────────────────
  // TEACHER ASSIGNMENT RECORDS (Single Source of Truth for Assigned Lessons)
  // ───────────────────────────────────────────────────────────────────────────
  const [teacherAssignments, setTeacherAssignments] = useState<UnifiedAssignment[]>([]);

  useEffect(() => {
    let isMounted = true;
    const loadAssignments = async () => {
      try {
        const u = user as any;
        const studentId = u?.id || u?.uid || u?.studentId || 'STU-001';
        const studentEmail = user?.email || 'theorangesnowman@gmail.com';
        const result = await fetchUnifiedStudentAssignments(studentId, studentEmail);
        if (isMounted && result?.assignments) {
          setTeacherAssignments(result.assignments);
        }
      } catch (err) {
        console.warn('Failed to load assignments in RoadmapPanel:', err);
      }
    };
    loadAssignments();
    window.addEventListener('voyager_assignments_updated', loadAssignments);
    window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, loadAssignments);
    return () => {
      isMounted = false;
      window.removeEventListener('voyager_assignments_updated', loadAssignments);
      window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, loadAssignments);
    };
  }, [(user as any)?.id, (user as any)?.uid, (user as any)?.studentId, user?.email]);

  // Maps lesson category from assignments to authentic lowercase topic consistent with Asignadas tab
  const getAssignedLessonTopic = useCallback((category: string): string => {
    const c = (category || '').trim().toLowerCase();
    if (selectedLang === 'EN') {
      if (c.includes('civic') || c.includes('cívic') || c.includes('right') || c.includes('derecho') || c.includes('government') || c.includes('constitu')) {
        return 'civics & rights';
      }
      if (c.includes('career') || c.includes('carrera') || c.includes('business') || c.includes('negocio') || c.includes('trabajo') || c.includes('interview')) {
        return 'career & business';
      }
      if (c.includes('health') || c.includes('salud') || c.includes('medical') || c.includes('médic')) {
        return 'health & living';
      }
      if (c.includes('travel') || c.includes('viaje') || c.includes('transit') || c.includes('tránsito') || c.includes('airport')) {
        return 'travel & transit';
      }
      if (c.includes('daily') || c.includes('vida diaria') || c.includes('living') || c.includes('rutina')) {
        return 'daily life';
      }
      if (c.includes('finance') || c.includes('finanza') || c.includes('bank') || c.includes('banca') || c.includes('dinero')) {
        return 'finance & banking';
      }
      return c;
    }
    // Spanish: matches 'Asignadas' catalog tab chips exactly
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
    return c;
  }, [selectedLang]);

  // Actual topics confirmed by teacher-assignment records for assigned lessons
  const confirmedTeacherAssignedTopics = useMemo(() => {
    const topicsSet = new Set<string>();
    const onlyTeacherAssignments = teacherAssignments.filter((a) => (a.origin || 'teacher') === 'teacher');
    const list = onlyTeacherAssignments.length > 0 ? onlyTeacherAssignments : [
      { category: 'Career & Business' },
      { category: 'Civics & Rights' },
      { category: 'Health & Living' },
    ];
    list.forEach((assign: any) => {
      const topic = getAssignedLessonTopic(assign.category);
      if (topic) topicsSet.add(topic);
    });
    return Array.from(topicsSet);
  }, [teacherAssignments, getAssignedLessonTopic]);

  // Student-created demo/custom classes from UnifiedAssignments (deduplicated so the same class never appears multiple times)
  const studentOriginClasses = useMemo(() => {
    const rawStudent = teacherAssignments.filter((a) => a.origin === 'student');
    const seenByKey = new Map<string, UnifiedAssignment>();
    for (const item of rawStudent) {
      const normalizedTitle = (item.title || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
      const dedupeKey = normalizedTitle || item.lessonId || item.id;
      const existing = seenByKey.get(dedupeKey);
      if (!existing) {
        seenByKey.set(dedupeKey, item);
      } else {
        const existingPct = existing.progressPercentage ?? 0;
        const nextPct = item.progressPercentage ?? 0;
        if (nextPct > existingPct) {
          seenByKey.set(dedupeKey, item);
        }
      }
    }
    return Array.from(seenByKey.values());
  }, [teacherAssignments]);

  // Voyager-created demo classes from UnifiedAssignments (merged with Lesson Analysis recommendations)
  const voyagerOriginClasses = useMemo(() => {
    return teacherAssignments.filter((a) => a.origin === 'voyager');
  }, [teacherAssignments]);

  // Strictly checks against confirmed teacher assignment records (no hardcoded keywords)
  const isTeacherAssignedTopic = (topic: string): boolean => {
    const t = (topic || '').trim().toLowerCase();
    if (!t) return false;
    return confirmedTeacherAssignedTopics.some(assigned => {
      const a = assigned.toLowerCase().trim();
      return t === a || t.includes(a) || a.includes(t);
    });
  };

  // Intereses y Temas Asignados: confirmed assigned topics linked to Asignadas lessons + personal interests
  const displayedInterestsAndTopics = useMemo(() => {
    const rawPersonal = (user.interests ?? (selectedLang === 'EN' ? 'Travel, technology, music' : 'Viajes, tecnología, música'))
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    const items: { text: string; isAssigned: boolean }[] = [];
    const seen = new Set<string>();

    // 1. Confirmed assigned topics from teacher records (with red outline)
    confirmedTeacherAssignedTopics.forEach(topic => {
      const key = topic.toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        items.push({ text: topic, isAssigned: true });
      }
    });

    // 2. Personal profile interests (black outline unless confirmed by teacher records)
    rawPersonal.forEach(interest => {
      const key = interest.toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        const assigned = isTeacherAssignedTopic(interest);
        items.push({ text: interest, isAssigned: assigned });
      }
    });

    return items;
  }, [confirmedTeacherAssignedTopics, user.interests, selectedLang]);

  // 3 Voyager-recommended lessons derived from the lowest metrics shown in Lesson Analysis
  const voyagerRecommendedLessons = useMemo(() => {
    const getAnalysisPct = (val?: number, fallback: number = 80) => {
      if (val === undefined || val === null || val <= 0) return fallback;
      if (val <= 5) return Math.min(100, Math.round(val * 20));
      return Math.min(100, Math.round(val));
    };

    const catalog = getMasterLessons(selectedLang);
    const byId = (id: string): MasterLesson | undefined => catalog.find(l => l.id === id);

    const skillCandidates = [
      {
        key: 'confidence',
        label: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
        pct: getAnalysisPct(scores?.confidence, 68),
        lesson: byId('cat-confidence-drills'),
      },
      {
        key: 'fluency',
        label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez',
        pct: getAnalysisPct(scores?.naturalness, 74),
        lesson: byId('cat-connectors-flow'),
      },
      {
        key: 'pronunciation',
        label: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación',
        pct: getAnalysisPct(scores?.pronunciation || pronunciationScore, 82),
        lesson: byId('cat-phonetics-th-v'),
      },
      {
        key: 'vocabulary',
        label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario',
        pct: getAnalysisPct(scores?.grammar || grammarScore, 88),
        lesson: byId('cat-tech-debate'),
      },
    ]
      .filter((entry): entry is { key: string; label: string; pct: number; lesson: MasterLesson } => Boolean(entry.lesson))
      .sort((a, b) => a.pct - b.pct);

    return skillCandidates.slice(0, 3).map((entry) => {
      const matchingVoyagerAssign = voyagerOriginClasses.find((a) => a.lessonId === entry.lesson.id);
      return {
        ...entry,
        title: matchingVoyagerAssign ? matchingVoyagerAssign.title : entry.lesson.title,
        rawAssignment: matchingVoyagerAssign,
      };
    });
  }, [scores, pronunciationScore, grammarScore, selectedLang, voyagerOriginClasses]);

  // Dedicated Voyager Suggested Classes (6 unique classes with unique Vintage Americana illustrations — never repeated in Lecciones and never auto-added until accepted)
  const voyagerAnalysisSuggestions = useMemo(() => {
    const getAnalysisPct = (val?: number, fallback: number = 80) => {
      if (val === undefined || val === null || val <= 0) return fallback;
      if (val <= 5) return Math.min(100, Math.round(val * 20));
      return Math.min(100, Math.round(val));
    };

    const confidencePct = getAnalysisPct(scores?.confidence, 68);
    const fluencyPct = getAnalysisPct(scores?.naturalness, 74);
    const pronunciationPct = getAnalysisPct(scores?.pronunciation || pronunciationScore, 82);
    const vocabularyPct = getAnalysisPct(scores?.grammar || grammarScore, 88);

    const acceptedLessonIds = new Set(
      teacherAssignments.map((a) => a.lessonId).filter(Boolean)
    );

    const catalogSuggestions = [
      {
        id: 'sug-public-speaking',
        lessonId: 'sug-public-speaking',
        key: 'confidence',
        label: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
        pct: confidencePct,
        title: selectedLang === 'EN' ? 'Confident Storytelling & Voice Projection' : 'Narrativa Segura y Proyección Vocal',
        category: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
        level: 'B1–B2',
        estimatedMinutes: 15,
        explanation: selectedLang === 'EN'
          ? 'Learn to structure short spoken stories with a clear opening, concrete example, and confident closing without freezing under pressure.'
          : 'Aprende a estructurar relatos breves hablados con un inicio claro, un ejemplo concreto y un cierre seguro sin bloquearte bajo presión.',
        objective: selectedLang === 'EN'
          ? 'Project steady vocal authority and respond smoothly during unexpected speaking moments.'
          : 'Proyectar seguridad vocal constante y responder con soltura en situaciones imprevistas.',
        whySuggested: selectedLang === 'EN'
          ? `Your Lesson Analysis shows Confidence at ${confidencePct}%, your highest-impact opportunity. Strengthening vocal pacing alongside Fluency (${fluencyPct}%) will lift your overall spoken presence toward ${Math.min(95, confidencePct + 16)}%.`
          : `Tu Análisis de Lecciones muestra Confianza en ${confidencePct}%, tu mayor oportunidad de mejora. Reforzar tu ritmo vocal junto con Fluidez (${fluencyPct}%) elevará tu seguridad hablada hacia una meta de ${Math.min(95, confidencePct + 16)}%.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Confidence' : 'Confianza', pct: confidencePct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez', pct: fluencyPct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(95, confidencePct + 16), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-natural-transitions',
        lessonId: 'sug-natural-transitions',
        key: 'fluency',
        label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez',
        pct: fluencyPct,
        title: selectedLang === 'EN' ? 'Fluid Connectors & Everyday Rhythm' : 'Conectores Fluidos y Ritmo Natural',
        category: selectedLang === 'EN' ? 'Speech Flow' : 'Fluidez Verbal',
        level: 'B1–B2',
        estimatedMinutes: 15,
        explanation: selectedLang === 'EN'
          ? 'Practice linking ideas effortlessly using conversational American transition phrases while keeping an unhurried, natural rhythm.'
          : 'Practica enlazar ideas sin esfuerzo usando conectores conversacionales de EE.UU. mientras mantienes un ritmo continuo y natural.',
        objective: selectedLang === 'EN'
          ? 'Replace awkward silences and repetitive fillers with smooth spoken transitions.'
          : 'Reemplazar pausas bruscas y muletillas repetitivas por transiciones orales fluidas.',
        whySuggested: selectedLang === 'EN'
          ? `Voyager detected room to grow in Fluency (${fluencyPct}%). Pairing natural transition rhythm with your current Confidence (${confidencePct}%) helps sustain longer answers without breaking flow.`
          : `Voyager detectó oportunidad de mejora en Fluidez (${fluencyPct}%). Combinar ritmo de transición natural con tu Confianza actual (${confidencePct}%) te ayudará a sostener respuestas más largas sin perder el hilo.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez', pct: fluencyPct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Confidence' : 'Confianza', pct: confidencePct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(95, fluencyPct + 14), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-vowel-clarity',
        lessonId: 'sug-vowel-clarity',
        key: 'pronunciation',
        label: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación',
        pct: pronunciationPct,
        title: selectedLang === 'EN' ? 'Clear American Vowels & Phone Clarity' : 'Vocales Americanas y Claridad Telefónica',
        category: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación',
        level: 'A2–B2',
        estimatedMinutes: 12,
        explanation: selectedLang === 'EN'
          ? 'Sharpen key American vowel contrasts and stress patterns during voice-only phone calls where visual cues are absent.'
          : 'Afina los contrastes vocálicos clave y la entonación del inglés americano en llamadas telefónicas donde no hay apoyo visual.',
        objective: selectedLang === 'EN'
          ? 'Be understood clearly on the first try during phone inquiries, appointments, and voice calls.'
          : 'Hacerte entender con claridad al primer intento en llamadas telefónicas, citas y consultas.',
        whySuggested: selectedLang === 'EN'
          ? `Your Pronunciation is at ${pronunciationPct}%—solid, with clear upside in tense vs. lax vowels. Fine-tuning vocal clarity also reinforces Fluency (${fluencyPct}%) toward ${Math.min(96, pronunciationPct + 10)}%.`
          : `Tu Pronunciación está en ${pronunciationPct}%: sólida, con margen claro en contrastes vocálicos. Afinar la claridad acústica también refuerza tu Fluidez (${fluencyPct}%) rumbo a ${Math.min(96, pronunciationPct + 10)}%.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación', pct: pronunciationPct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez', pct: fluencyPct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(96, pronunciationPct + 10), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-quick-response',
        lessonId: 'sug-quick-response',
        key: 'confidence',
        label: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
        pct: confidencePct,
        title: selectedLang === 'EN' ? 'Spontaneous Q&A & Active Listening' : 'Preguntas Espontáneas y Escucha Activa',
        category: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
        level: 'B1',
        estimatedMinutes: 15,
        explanation: selectedLang === 'EN'
          ? 'Simulate relaxed American coffeehouse conversations with rapid follow-up questions to build quick, natural spoken reflexes.'
          : 'Simula charlas cotidianas con preguntas rápidas de seguimiento para desarrollar reflejos orales ágiles y naturales.',
        objective: selectedLang === 'EN'
          ? 'Respond promptly to casual follow-ups and ask engaging clarifying questions.'
          : 'Responder con rapidez a preguntas imprevistas y formular preguntas aclaratorias con naturalidad.',
        whySuggested: selectedLang === 'EN'
          ? `Suggested because your Confidence (${confidencePct}%) benefits from fast-turn dialogues. Practicing active listening with Pronunciation (${pronunciationPct}%) builds effortless conversational poise.`
          : `Sugerida porque tu Confianza (${confidencePct}%) mejora notablemente con diálogos de respuesta rápida. Practicar escucha activa junto a tu Pronunciación (${pronunciationPct}%) fortalece tu soltura.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Confidence' : 'Confianza', pct: confidencePct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación', pct: pronunciationPct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(94, confidencePct + 15), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-idioms-vocab',
        lessonId: 'sug-idioms-vocab',
        key: 'vocabulary',
        label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario',
        pct: vocabularyPct,
        title: selectedLang === 'EN' ? 'Everyday American Idioms & Nuance' : 'Modismos Americanos y Matices Diarios',
        category: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario',
        level: 'B2',
        estimatedMinutes: 18,
        explanation: selectedLang === 'EN'
          ? 'Decode and naturally apply high-frequency American expressions heard in offices, neighborhoods, and everyday social life.'
          : 'Comprende y aplica con naturalidad expresiones frecuentes del inglés estadounidense en el trabajo y la vida cotidiana.',
        objective: selectedLang === 'EN'
          ? 'Sound idiomatic and expressive without relying on literal word-for-word translations.'
          : 'Expresarte con matices idiomáticos reales sin depender de traducciones literales.',
        whySuggested: selectedLang === 'EN'
          ? `With Vocabulary already strong at ${vocabularyPct}%, adding natural idioms bridges the gap to Fluency (${fluencyPct}%) and helps you sound authentic in B2–C1 conversations.`
          : `Con tu Vocabulario sólido en ${vocabularyPct}%, incorporar modismos cotidianos conecta directamente con tu Fluidez (${fluencyPct}%) para sonar auténtico en conversaciones B2–C1.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario', pct: vocabularyPct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez', pct: fluencyPct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(98, vocabularyPct + 8), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-executive-clarity',
        lessonId: 'sug-executive-clarity',
        key: 'vocabulary',
        label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario',
        pct: vocabularyPct,
        title: selectedLang === 'EN' ? 'Persuasive Executive Vocabulary' : 'Vocabulario Ejecutivo y Persuasivo',
        category: selectedLang === 'EN' ? 'Career & Business' : 'Negocios y Carrera',
        level: 'B2–C1',
        estimatedMinutes: 20,
        explanation: selectedLang === 'EN'
          ? 'Elevate meetings, proposals, and status updates using concise executive phrasing, diplomatic framing, and clear summaries.'
          : 'Eleva tus reuniones, propuestas y reportes usando vocabulario ejecutivo preciso, tono diplomático y resúmenes claros.',
        objective: selectedLang === 'EN'
          ? 'Lead professional discussions with concise, persuasive American business phrasing.'
          : 'Conducir conversaciones laborales con frases concisas, persuasivas y profesionales.',
        whySuggested: selectedLang === 'EN'
          ? `Your strong Vocabulary (${vocabularyPct}%) prepares you for upper-intermediate executive phrasing while actively boosting Confidence (${confidencePct}%) in high-stakes workplace dialogues.`
          : `Tu sólido Vocabulario (${vocabularyPct}%) te prepara para dominar expresiones ejecutivas avanzadas mientras impulsas tu Confianza (${confidencePct}%) en reuniones clave.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario', pct: vocabularyPct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Confidence' : 'Confianza', pct: confidencePct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(98, vocabularyPct + 7), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-polite-requests',
        lessonId: 'sug-polite-requests',
        key: 'confidence',
        label: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
        pct: confidencePct,
        title: selectedLang === 'EN' ? 'Polite Requests & Everyday Etiquette' : 'Peticiones Corteses y Trato Diario',
        category: selectedLang === 'EN' ? 'Daily Life' : 'Vida Diaria',
        level: 'A2–B1',
        estimatedMinutes: 12,
        explanation: selectedLang === 'EN'
          ? 'Master natural American politeness formulas for hotels, stores, offices, and customer service without sounding overly formal or abrupt.'
          : 'Domina fórmulas naturales de cortesía estadounidense para hoteles, tiendas, oficinas y atención al cliente sin sonar brusco ni rígido.',
        objective: selectedLang === 'EN'
          ? 'Ask for help, clarify policies, and resolve everyday requests with warm confidence.'
          : 'Pedir ayuda, aclarar detalles y resolver gestiones cotidianas con seguridad y amabilidad.',
        whySuggested: selectedLang === 'EN'
          ? `Practicing everyday polite phrasing directly raises Confidence (${confidencePct}%) in real-world encounters while reinforcing natural Fluency (${fluencyPct}%).`
          : `Practicar frases corteses cotidianas eleva tu Confianza (${confidencePct}%) en interacciones reales mientras refuerza tu Fluidez (${fluencyPct}%).`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Confidence' : 'Confianza', pct: confidencePct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez', pct: fluencyPct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(94, confidencePct + 14), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-storytelling-past',
        lessonId: 'sug-storytelling-past',
        key: 'fluency',
        label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez',
        pct: fluencyPct,
        title: selectedLang === 'EN' ? 'Past-Tense Anecdotes & Memories' : 'Anécdotas y Verbos en Pasado',
        category: selectedLang === 'EN' ? 'Speech Flow' : 'Fluidez Verbal',
        level: 'B1',
        estimatedMinutes: 15,
        explanation: selectedLang === 'EN'
          ? 'Retell personal milestones, travel stories, and past work experiences smoothly using irregular past verbs and clear time markers.'
          : 'Relata experiencias personales, viajes y logros pasados con soltura usando verbos irregulares en pasado y conectores temporales.',
        objective: selectedLang === 'EN'
          ? 'Narrate past events clearly without hesitating over irregular verb forms.'
          : 'Narrar hechos pasados con claridad sin detenerte al conjugar verbos irregulares.',
        whySuggested: selectedLang === 'EN'
          ? `Strengthening past-tense storytelling unlocks smoother Fluency (${fluencyPct}%) and connects directly with your Vocabulary (${vocabularyPct}%) in interviews and social chats.`
          : `Reforzar el relato en pasado impulsa tu Fluidez (${fluencyPct}%) y se apoya en tu Vocabulario (${vocabularyPct}%) para entrevistas y charlas sociales.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez', pct: fluencyPct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario', pct: vocabularyPct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(95, fluencyPct + 13), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-negotiation-tact',
        lessonId: 'sug-negotiation-tact',
        key: 'confidence',
        label: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
        pct: confidencePct,
        title: selectedLang === 'EN' ? 'Diplomatic Agreements & Tactful Tone' : 'Acuerdos Diplomáticos y Tono Seguro',
        category: selectedLang === 'EN' ? 'Career & Business' : 'Negocios y Carrera',
        level: 'B2',
        estimatedMinutes: 18,
        explanation: selectedLang === 'EN'
          ? 'Learn how to disagree constructively, propose compromises, and steer tense workplace or client conversations calmly.'
          : 'Aprende a expresar desacuerdo con tacto, proponer acuerdos y conducir conversaciones laborales o con clientes con calma.',
        objective: selectedLang === 'EN'
          ? 'Use diplomatic American phrasing to align schedules, priorities, and expectations.'
          : 'Usar expresiones diplomáticas en inglés para alinear prioridades, plazos y acuerdos.',
        whySuggested: selectedLang === 'EN'
          ? `High-trust workplace dialogues grow your Confidence (${confidencePct}%) while leveraging your strong Vocabulary (${vocabularyPct}%) for clear, respectful negotiation.`
          : `Los diálogos profesionales fortalecen tu Confianza (${confidencePct}%) aprovechando tu buen Vocabulario (${vocabularyPct}%) para negociar con claridad.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Confidence' : 'Confianza', pct: confidencePct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario', pct: vocabularyPct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(95, confidencePct + 15), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-listening-fast-speech',
        lessonId: 'sug-listening-fast-speech',
        key: 'pronunciation',
        label: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación',
        pct: pronunciationPct,
        title: selectedLang === 'EN' ? 'Fast Speech & Natural Contractions' : 'Inglés Rápido y Contracciones Naturales',
        category: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación',
        level: 'B1–B2',
        estimatedMinutes: 15,
        explanation: selectedLang === 'EN'
          ? 'Train your ear and voice on real American reductions ("gonna", "wanna", linked words) so fast native speech feels effortless.'
          : 'Entrena tu oído y voz con reducciones reales del inglés estadounidense ("gonna", "wanna", enlaces) para entender y responder sin esfuerzo.',
        objective: selectedLang === 'EN'
          ? 'Recognize rapid native linking and echo natural American contractions comfortably.'
          : 'Reconocer enlaces rápidos nativos y usar contracciones naturales del inglés americano.',
        whySuggested: selectedLang === 'EN'
          ? `Building on your Pronunciation (${pronunciationPct}%), mastering connected speech lifts both listening speed and spoken Fluency (${fluencyPct}%).`
          : `A partir de tu Pronunciación (${pronunciationPct}%), dominar el habla conectada eleva tu comprensión rápida y tu Fluidez (${fluencyPct}%).`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación', pct: pronunciationPct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez', pct: fluencyPct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(96, pronunciationPct + 10), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-travel-directions',
        lessonId: 'sug-travel-directions',
        key: 'fluency',
        label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez',
        pct: fluencyPct,
        title: selectedLang === 'EN' ? 'City Directions & Road-Trip Talk' : 'Direcciones Urbanas y Conversación en Ruta',
        category: selectedLang === 'EN' ? 'Travel & Transit' : 'Viajes y Tránsito',
        level: 'A2–B1',
        estimatedMinutes: 12,
        explanation: selectedLang === 'EN'
          ? 'Practice asking for landmarks, highway exits, rideshare pickups, and local recommendations clearly while navigating U.S. cities.'
          : 'Practica pedir referencias urbanas, salidas de autopista, puntos de encuentro y recomendaciones locales al moverte por EE.UU.',
        objective: selectedLang === 'EN'
          ? 'Give and confirm step-by-step directions clearly in real-time travel situations.'
          : 'Dar y confirmar direcciones paso a paso con claridad en situaciones reales de viaje.',
        whySuggested: selectedLang === 'EN'
          ? `Practical navigation drills improve conversational Fluency (${fluencyPct}%) and sharpen key Pronunciation (${pronunciationPct}%) of street and transit terms.`
          : `Las prácticas de navegación mejoran tu Fluidez (${fluencyPct}%) y afinan la Pronunciación (${pronunciationPct}%) de direcciones y transporte.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez', pct: fluencyPct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación', pct: pronunciationPct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(94, fluencyPct + 12), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
      {
        id: 'sug-cultural-smalltalk',
        lessonId: 'sug-cultural-smalltalk',
        key: 'vocabulary',
        label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario',
        pct: vocabularyPct,
        title: selectedLang === 'EN' ? 'American Small Talk & Cultural Cues' : 'Charla Social y Cultura Estadounidense',
        category: selectedLang === 'EN' ? 'Social & Culture' : 'Cultura y Social',
        level: 'B1–B2',
        estimatedMinutes: 15,
        explanation: selectedLang === 'EN'
          ? 'Navigate weekend recaps, sports references, neighborhood chats, and office icebreakers with natural warmth and cultural awareness.'
          : 'Desenvuélvete en charlas de fin de semana, referencias deportivas, conversaciones vecinales y rompehielos laborales con naturalidad.',
        objective: selectedLang === 'EN'
          ? 'Start and sustain friendly everyday American small talk effortlessly.'
          : 'Iniciar y mantener charlas sociales cotidianas en EE.UU. con total soltura.',
        whySuggested: selectedLang === 'EN'
          ? `Pairing cultural expressions with your Vocabulary (${vocabularyPct}%) boosts relaxed Confidence (${confidencePct}%) in social and community settings.`
          : `Combinar expresiones culturales con tu Vocabulario (${vocabularyPct}%) impulsa tu Confianza (${confidencePct}%) en entornos sociales y comunitarios.`,
        circleGraphs: [
          { label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario', pct: vocabularyPct, caption: selectedLang === 'EN' ? 'Current score' : 'Nivel actual' },
          { label: selectedLang === 'EN' ? 'Confidence' : 'Confianza', pct: confidencePct, caption: selectedLang === 'EN' ? 'Supporting skill' : 'Área vinculada' },
          { label: selectedLang === 'EN' ? 'Target' : 'Meta', pct: Math.min(97, vocabularyPct + 8), caption: selectedLang === 'EN' ? 'After this class' : 'Objetivo sugerido' },
        ],
      },
    ];

    return catalogSuggestions
      .slice(0, 12)
      .map((s) => ({
        ...s,
        isAccepted: acceptedLessonIds.has(s.lessonId),
      }));
  }, [scores, pronunciationScore, grammarScore, selectedLang, teacherAssignments]);

  const MAX_INTEREST_TAG_WORDS = 4;

  const SHORT_LESSON_TAG_MAP: Record<string, { en: string; es: string }> = {
    'cat-confidence-drills': { en: 'Confidence & Flow', es: 'Confidence & Flow' },
    'cat-connectors-flow': { en: 'Cadence & Connectors', es: 'Cadence & Connectors' },
    'cat-phonetics-th-v': { en: 'American TH & Flap-T', es: 'American TH & Flap-T' },
    'cat-tech-debate': { en: 'AI & Startup Strategy', es: 'AI & Startup Strategy' },
    'cat-flight-rebooking': { en: 'Flight Rebooking', es: 'Flight Rebooking' },
    'cat-restaurant-dining': { en: 'Live Music Diner Night', es: 'Live Music Diner Night' },
  };

  const limitTagToFourWords = (raw: string, lessonId?: string): string => {
    if (lessonId && SHORT_LESSON_TAG_MAP[lessonId]) {
      return selectedLang === 'EN' ? SHORT_LESSON_TAG_MAP[lessonId].en : SHORT_LESSON_TAG_MAP[lessonId].es;
    }
    const normalized = (raw || '').trim().replace(/\s+/g, ' ');
    if (!normalized) return '';
    const tokens = normalized.split(' ').slice(0, MAX_INTEREST_TAG_WORDS);
    while (tokens.length > 1 && /^(&|\/|-|:|y|e|and|or|de|of|the|el|la)$/i.test(tokens[tokens.length - 1])) {
      tokens.pop();
    }
    return tokens.join(' ');
  };

  const clampTagInputToFourWords = (raw: string): string => {
    const leadingTrimmed = raw.replace(/^\s+/, '');
    const parts = leadingTrimmed.split(/\s+/).filter(Boolean);
    if (parts.length < MAX_INTEREST_TAG_WORDS) {
      return raw.replace(/\s{2,}/g, ' ');
    }
    if (parts.length === MAX_INTEREST_TAG_WORDS) {
      return leadingTrimmed.replace(/\s+$/, '').replace(/\s{2,}/g, ' ');
    }
    return parts.slice(0, MAX_INTEREST_TAG_WORDS).join(' ');
  };

  const [isAddingLiveInterest, setIsAddingLiveInterest] = useState(false);
  const [newLiveInterestInput, setNewLiveInterestInput] = useState('');
  const [isEditingLiveInterests, setIsEditingLiveInterests] = useState(false);
  const [editingInterestTarget, setEditingInterestTarget] = useState<string | null>(null);
  const [editingInterestValue, setEditingInterestValue] = useState('');
  const [editingStudentClassId, setEditingStudentClassId] = useState<string | null>(null);
  const [editingStudentClassValue, setEditingStudentClassValue] = useState('');

  const handleRenameStudentClass = async (stuClass: UnifiedAssignment) => {
    const nextTitle = limitTagToFourWords(editingStudentClassValue);
    if (!nextTitle) {
      setEditingStudentClassId(null);
      setEditingStudentClassValue('');
      return;
    }
    setTeacherAssignments((prev) =>
      prev.map((a) => (a.id === stuClass.id ? { ...a, title: nextTitle } : a))
    );
    await updateUnifiedAssignmentTitle(stuClass, nextTitle);
    setEditingStudentClassId(null);
    setEditingStudentClassValue('');
  };

  const handleRemoveStudentClass = async (stuClass: UnifiedAssignment) => {
    setTeacherAssignments((prev) => prev.filter((a) => a.id !== stuClass.id));
    await deleteUnifiedAssignment(stuClass);
    if (editingStudentClassId === stuClass.id) {
      setEditingStudentClassId(null);
      setEditingStudentClassValue('');
    }
  };

  const handleAddLiveInterest = () => {
    const item = limitTagToFourWords(newLiveInterestInput);
    if (!item || !user) return;
    const currentList = (user.interests ?? (selectedLang === 'EN' ? 'Travel, technology, music' : 'Viajes, tecnología, música'))
      .split(',')
      .map(s => limitTagToFourWords(s))
      .filter(Boolean);
    if (!currentList.some(i => i.toLowerCase() === item.toLowerCase())) {
      const updated = [...currentList, item].join(', ');
      saveUser({
        ...user,
        interests: updated
      });
      setEditInterests(updated);
    }
    setNewLiveInterestInput('');
    setIsAddingLiveInterest(false);
  };

  const handleRemoveLiveInterest = (itemToRemove: string) => {
    if (!user) return;
    const currentList = (user.interests ?? (selectedLang === 'EN' ? 'Travel, technology, music' : 'Viajes, tecnología, música'))
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const updated = currentList
      .filter(i => i.toLowerCase() !== itemToRemove.toLowerCase())
      .join(', ');
    saveUser({
      ...user,
      interests: updated
    });
    setEditInterests(updated);
    if (editingInterestTarget?.toLowerCase() === itemToRemove.toLowerCase()) {
      setEditingInterestTarget(null);
      setEditingInterestValue('');
    }
  };

  const handleRenameLiveInterest = (oldText: string) => {
    const nextText = limitTagToFourWords(editingInterestValue);
    if (!user || !nextText) {
      setEditingInterestTarget(null);
      setEditingInterestValue('');
      return;
    }
    const currentList = (user.interests ?? (selectedLang === 'EN' ? 'Travel, technology, music' : 'Viajes, tecnología, música'))
      .split(',')
      .map(s => limitTagToFourWords(s))
      .filter(Boolean);
    const updated = currentList
      .map(i => (i.toLowerCase() === oldText.toLowerCase() ? nextText : i))
      .filter((val, idx, arr) => arr.findIndex(v => v.toLowerCase() === val.toLowerCase()) === idx)
      .join(', ');
    saveUser({
      ...user,
      interests: updated
    });
    setEditInterests(updated);
    setEditingInterestTarget(null);
    setEditingInterestValue('');
  };

  const suggestedInterests = selectedLang === 'EN'
    ? ['Travel', 'Technology', 'Music', 'US Civics', 'Movies', 'Sports', 'Cooking', 'History', 'Business']
    : ['Viajes', 'Tecnología', 'Música', 'Cívica EE.UU.', 'Cine & Series', 'Deportes', 'Gastronomía', 'Historia', 'Negocios'];
  const [editTimePerWeek, setEditTimePerWeek] = useState(formatStudyTimeCompact(user.timePerWeek));
  const [activeProfileTab, setActiveProfileTab] = useState<'personal' | 'interests' | 'time' | 'availability'>(() => {
    try {
      const pending = sessionStorage.getItem('voyager_pending_profile_tab');
      if (pending === 'personal' || pending === 'interests' || pending === 'time' || pending === 'availability') {
        sessionStorage.removeItem('voyager_pending_profile_tab');
        return pending;
      }
    } catch {
      // ignore
    }
    return 'personal';
  });

  useEffect(() => {
    const handleVoiceNavigate = (event: Event) => {
      const section = (event as CustomEvent<{ section?: VoiceAssistantSection }>).detail?.section;
      if (section === 'personal' || section === 'interests' || section === 'time' || section === 'availability') {
        setActiveProfileTab(section);
        try {
          sessionStorage.removeItem('voyager_pending_profile_tab');
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
    return () => window.removeEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
  }, []);

  const [timeClassOriginFilter, setTimeClassOriginFilter] = useState<'all' | 'teacher' | 'voyager' | 'student'>('all');
  const [activePaymentsTab, setActivePaymentsTab] = useState<'packages' | 'customClasses' | 'bills' | 'creditCards'>('packages');
  const [activeAnalysisTab, setActiveAnalysisTab] = useState<'global' | 'analysis' | 'suggestions'>('global');
  const [explainingSection, setExplainingSection] = useState<'personal' | 'payments' | 'membership' | 'certificates' | 'analysis' | 'lessons' | 'calendar' | null>(null);
  const explainingSectionTimerRef = useRef<number | null>(null);

  const handleExplainIndexCard = useCallback((section: 'personal' | 'payments' | 'certificates' | 'analysis' | 'lessons' | 'calendar') => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {}
    }

    if (explainingSectionTimerRef.current !== null) {
      window.clearTimeout(explainingSectionTimerRef.current);
      explainingSectionTimerRef.current = null;
    }

    if (explainingSection === section) {
      setExplainingSection(null);
      return;
    }

    setExplainingSection(section);
    explainingSectionTimerRef.current = window.setTimeout(() => {
      setExplainingSection(null);
      explainingSectionTimerRef.current = null;
    }, 7000);

    if (typeof onAskVoyager !== 'function') return;

    const prompts: Record<'personal' | 'payments' | 'certificates' | 'analysis' | 'lessons' | 'calendar', { EN: string; ES: string }> = {
      personal: {
        EN: `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Briefly introduce the Personal Information card (Details, Interests, Time Analysis, and Availability) and let them know they can update their profile details, add or remove interests, or set their weekly study goal and available schedule simply by telling you out loud (using your \`update_student_profile\` and \`update_weekly_availability\` tools).
Keep your opening offer concise (2-3 sentences) and end by asking what they would like to review or update together right now.
MANDATORY: Speak aloud in your official Voyager voice only.`,
        ES: `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Presenta brevemente la ficha de Información Personal (Datos, Intereses, Análisis de tiempo y Disponibilidad) y hazle saber que puede actualizar sus datos personales, agregar o quitar intereses, o configurar su meta semanal y horarios disponibles simplemente diciéndotelo por voz (usando tus herramientas \`update_student_profile\` y \`update_weekly_availability\`).
Mantén tu ofrecimiento claro y conciso (2-3 oraciones) y termina preguntando qué le gustaría revisar o actualizar juntos ahora mismo.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`,
      },
      payments: {
        EN: `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Briefly introduce the Payments index card and warmly offer to explain any of its tabs or aspects in detail if they ask:
1) Membership (Free, Basic, or Pro plans and currency conversion),
2) Custom Classes (optional purchasable personalized lessons),
3) Monthly Bills (billing history and printable official invoices), and
4) Credit Cards (stored payment methods).
Keep your opening offer concise (2-3 sentences) and end by asking which tab or detail they would like you to explain.
MANDATORY: Speak aloud in your official Voyager voice only.`,
        ES: `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Presenta brevemente la ficha de Pagos y ofrécete amablemente a explicar cualquier pestaña o aspecto en detalle si te lo pide:
1) Membresía (planes Gratis, Básico o Pro y selector de moneda),
2) Clases Personalizadas (clases opcionales para comprar y practicar),
3) Facturas Mensuales (historial de cobros y facturas oficiales imprimibles), y
4) Tarjetas de Crédito (métodos de pago guardados).
Mantén tu ofrecimiento claro y conciso (2-3 oraciones) y termina preguntando qué pestaña o aspecto le gustaría que le expliques.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`,
      },
      certificates: {
        EN: `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Briefly introduce the Certificates index card and warmly offer to explain every aspect related to it if they ask: how the official USA Voyager CEFR levels (A1 through C2) work, how to preview each certificate, what is required for teacher or Voyager approval, and how to download or share an approved certificate.
Keep your opening offer concise (2-3 sentences) and ask which aspect of their certificates they would like you to explain.
MANDATORY: Speak aloud in your official Voyager voice only.`,
        ES: `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Presenta brevemente la ficha de Certificados y ofrécete amablemente a explicar cada aspecto relacionado con ella si te lo pide: cómo funcionan los niveles oficiales MCER de USA Voyager (de A1 a C2), cómo previsualizar cada certificado, qué se necesita para su aprobación y cómo descargarlo o compartirlo una vez aprobado.
Mantén tu ofrecimiento claro y conciso (2-3 oraciones) y pregunta qué aspecto de sus certificados le gustaría que le expliques.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`,
      },
      analysis: {
        EN: `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Briefly introduce the Analysis & Suggestions index card (Pronunciation, Fluency, Vocabulary, Confidence, and personalized recommendations) and let them know you can also create a custom lesson targeting any weak skill directly by voice (using \`create_custom_lesson\`).
Keep your opening offer concise (2-3 sentences) and ask which skill they want to explore or practice.
MANDATORY: Speak aloud in your official Voyager voice only.`,
        ES: `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Presenta brevemente la ficha de Análisis y Sugerencias (Pronunciación, Fluidez, Vocabulario, Confianza y recomendaciones) y hazle saber que también puedes crearle una lección personalizada por voz enfocada en cualquier habilidad que quiera mejorar (usando \`create_custom_lesson\`).
Mantén tu ofrecimiento claro y conciso (2-3 oraciones) y pregunta qué habilidad quiere revisar o practicar.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`,
      },
      lessons: {
        EN: `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Briefly introduce the Lessons index card (Assigned, In Progress, and Completed) and warmly offer to create a brand-new custom lesson tailored to any specific topic, situation, or goal simply by voice (using \`create_custom_lesson\`), and even start practicing it right away.
Keep your opening offer concise (2-3 sentences) and ask what topic they would like to practice or create a custom lesson about.
MANDATORY: Speak aloud in your official Voyager voice only.`,
        ES: `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Presenta brevemente la ficha de Lecciones (Asignadas, En proceso y Completadas) y ofrécete amablemente a crearle por voz una lección personalizada sobre cualquier tema, situación o meta específica (usando \`create_custom_lesson\`), e incluso comenzar a practicarla de inmediato.
Mantén tu ofrecimiento claro y conciso (2-3 oraciones) y pregunta sobre qué tema le gustaría practicar o crear una lección personalizada.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`,
      },
      calendar: {
        EN: `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Briefly introduce the Calendar index card (Month, Week, Day, and Tasks views) and let them know they can ask you by voice to add a study task, set a recurring reminder, or update their weekly availability (using \`create_calendar_task\` and \`update_weekly_availability\`).
Keep your opening offer concise (2-3 sentences) and ask what study task or reminder they would like you to add to their calendar.
MANDATORY: Speak aloud in your official Voyager voice only.`,
        ES: `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Presenta brevemente la ficha de Calendario (vistas de Mes, Semana, Día y Tareas) y hazle saber que puede pedirte por voz agregar una tarea de estudio, crear un recordatorio recurrente o ajustar su disponibilidad semanal (usando \`create_calendar_task\` y \`update_weekly_availability\`).
Mantén tu ofrecimiento claro y conciso (2-3 oraciones) y pregunta qué tarea o recordatorio le gustaría que agregues a su calendario.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`,
      },
    };

    onAskVoyager(prompts[section][selectedLang === 'EN' ? 'EN' : 'ES']);
  }, [explainingSection, onAskVoyager, selectedLang]);

  useEffect(() => {
    return () => {
      if (explainingSectionTimerRef.current !== null) {
        window.clearTimeout(explainingSectionTimerRef.current);
      }
    };
  }, []);

  const [suggestionsPage, setSuggestionsPage] = useState<number>(1);
  const [visibleSuggestionsCap, setVisibleSuggestionsCap] = useState<number>(6);
  const [selectedSuggestionId, setSelectedSuggestionId] = useState<string | null>(null);
  const [isAcceptingSuggestion, setIsAcceptingSuggestion] = useState<boolean>(false);
  const [acceptedConfirmation, setAcceptedConfirmation] = useState<{ title: string; assignment: UnifiedAssignment } | null>(null);
  const [interestsPage, setInterestsPage] = useState<number>(1);
  const [customClassesPage, setCustomClassesPage] = useState<number>(1);
  const [isAddingCustomClass, setIsAddingCustomClass] = useState<boolean>(false);
  const [newCustomClassTitle, setNewCustomClassTitle] = useState<string>('');
  const [newCustomClassObjective, setNewCustomClassObjective] = useState<string>('');
  const [newCustomClassLevel, setNewCustomClassLevel] = useState<'A2' | 'B1' | 'B2' | 'C1'>('B1');
  const [newCustomClassMinutes, setNewCustomClassMinutes] = useState<number>(15);
  const [isSavingCustomClass, setIsSavingCustomClass] = useState<boolean>(false);
  const OPTIONAL_CUSTOM_CLASS_PRICE_USD = 9;
  const [purchasedCustomClassIds, setPurchasedCustomClassIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem('voyager_purchased_custom_classes');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((id): id is string => typeof id === 'string');
      }
    } catch {
      // Ignore malformed storage
    }
    return [];
  });
  const handlePurchaseOptionalCustomClass = (classId: string) => {
    setPurchasedCustomClassIds((prev) => {
      if (prev.includes(classId)) return prev;
      const updated = [...prev, classId];
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('voyager_purchased_custom_classes', JSON.stringify(updated));
        } catch {
          // Ignore storage quota errors
        }
      }
      return updated;
    });
  };
  const STUDENT_MEMBERSHIP_PLANS_CONFIG = {
    FREE: {
      priceUsd: 0,
      voiceMinutesPerMonth: 60,
      personalizedLessonsPerMonth: 0,
      groupSessionsPerMonth: 0,
      privateTeacherHoursPerMonth: 0,
      savesChats: false,
      introductoryLessonRepeatableNonPersonalized: true,
    },
    BASIC: {
      priceUsd: 19,
      voiceHoursPerMonth: 4,
      personalizedLessonsPerMonth: 3,
      groupSessionsPerMonth: 1,
      groupSessionMinutes: 60,
      savesChats: true,
    },
    PRO: {
      priceUsd: 49,
      voiceHoursPerMonth: 8,
      personalizedLessonsPerMonth: 6,
      privateTeacherHoursPerMonth: 2,
      privateReplacesGroupProvisionally: true,
      savesChats: true,
    },
    academicMetrics: ['Pronunciación', 'Fluidez', 'Vocabulario', 'Confianza', 'Claridad'] as const,
    academicMetricsEn: ['Pronunciation', 'Fluency', 'Vocabulary', 'Confidence', 'Clarity'] as const,
    monthlyAllowancesAreTotals: true,
    personalizedLessonsConsumeVoiceAllowance: true,
    explanationDeductsPracticeAllowance: false,
  } as const;
  type MembershipCurrencyCode =
    | 'USD'
    | 'MXN'
    | 'ARS'
    | 'BOB'
    | 'BRL'
    | 'CLP'
    | 'COP'
    | 'CRC'
    | 'CUP'
    | 'DOP'
    | 'GTQ'
    | 'HNL'
    | 'HTG'
    | 'NIO'
    | 'PAB'
    | 'PEN'
    | 'PYG'
    | 'UYU'
    | 'VES'
    | 'CAD'
    | 'EUR'
    | 'GBP';
  const MEMBERSHIP_CURRENCIES: { code: MembershipCurrencyCode; symbol: string; rateFromUsd: number; labelEn: string; labelEs: string }[] = [
    { code: 'USD', symbol: '$', rateFromUsd: 1, labelEn: 'USD ($) · United States', labelEs: 'USD ($) · EE.UU.' },
    { code: 'MXN', symbol: '$', rateFromUsd: 20, labelEn: 'MXN ($) · Mexico', labelEs: 'MXN ($) · México' },
    { code: 'ARS', symbol: '$', rateFromUsd: 1050, labelEn: 'ARS ($) · Argentina', labelEs: 'ARS ($) · Argentina' },
    { code: 'BOB', symbol: 'Bs', rateFromUsd: 6.91, labelEn: 'BOB (Bs) · Bolivia', labelEs: 'BOB (Bs) · Bolivia' },
    { code: 'BRL', symbol: 'R$', rateFromUsd: 5.8, labelEn: 'BRL (R$) · Brazil', labelEs: 'BRL (R$) · Brasil' },
    { code: 'CLP', symbol: '$', rateFromUsd: 960, labelEn: 'CLP ($) · Chile', labelEs: 'CLP ($) · Chile' },
    { code: 'COP', symbol: '$', rateFromUsd: 4250, labelEn: 'COP ($) · Colombia', labelEs: 'COP ($) · Colombia' },
    { code: 'CRC', symbol: '₡', rateFromUsd: 515, labelEn: 'CRC (₡) · Costa Rica', labelEs: 'CRC (₡) · Costa Rica' },
    { code: 'CUP', symbol: '$', rateFromUsd: 24, labelEn: 'CUP ($) · Cuba', labelEs: 'CUP ($) · Cuba' },
    { code: 'DOP', symbol: 'RD$', rateFromUsd: 60.5, labelEn: 'DOP (RD$) · Dominican Republic', labelEs: 'DOP (RD$) · Rep. Dominicana' },
    { code: 'GTQ', symbol: 'Q', rateFromUsd: 7.75, labelEn: 'GTQ (Q) · Guatemala', labelEs: 'GTQ (Q) · Guatemala' },
    { code: 'HNL', symbol: 'L', rateFromUsd: 25.3, labelEn: 'HNL (L) · Honduras', labelEs: 'HNL (L) · Honduras' },
    { code: 'HTG', symbol: 'G', rateFromUsd: 132, labelEn: 'HTG (G) · Haiti', labelEs: 'HTG (G) · Haití' },
    { code: 'NIO', symbol: 'C$', rateFromUsd: 36.8, labelEn: 'NIO (C$) · Nicaragua', labelEs: 'NIO (C$) · Nicaragua' },
    { code: 'PAB', symbol: 'B/.', rateFromUsd: 1, labelEn: 'PAB (B/.) · Panama', labelEs: 'PAB (B/.) · Panamá' },
    { code: 'PEN', symbol: 'S/', rateFromUsd: 3.75, labelEn: 'PEN (S/) · Peru', labelEs: 'PEN (S/) · Perú' },
    { code: 'PYG', symbol: '₲', rateFromUsd: 7800, labelEn: 'PYG (₲) · Paraguay', labelEs: 'PYG (₲) · Paraguay' },
    { code: 'UYU', symbol: '$U', rateFromUsd: 43, labelEn: 'UYU ($U) · Uruguay', labelEs: 'UYU ($U) · Uruguay' },
    { code: 'VES', symbol: 'Bs.', rateFromUsd: 47, labelEn: 'VES (Bs.) · Venezuela', labelEs: 'VES (Bs.) · Venezuela' },
    { code: 'CAD', symbol: 'CA$', rateFromUsd: 1.39, labelEn: 'CAD (CA$) · Canada', labelEs: 'CAD (CA$) · Canadá' },
    { code: 'EUR', symbol: '€', rateFromUsd: 0.92, labelEn: 'EUR (€) · Euro', labelEs: 'EUR (€) · Euro' },
    { code: 'GBP', symbol: '£', rateFromUsd: 0.79, labelEn: 'GBP (£) · United Kingdom', labelEs: 'GBP (£) · Reino Unido' },
  ];
  const [membershipCurrency, setMembershipCurrency] = useState<MembershipCurrencyCode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('voyager_membership_currency') as MembershipCurrencyCode | null;
      if (saved && MEMBERSHIP_CURRENCIES.some((c) => c.code === saved)) {
        return saved;
      }
    }
    return 'USD';
  });
  const activeMembershipCurrency = MEMBERSHIP_CURRENCIES.find((c) => c.code === membershipCurrency) || MEMBERSHIP_CURRENCIES[0];
  const formatMembershipAmount = (usdAmount: number): string => {
    if (usdAmount <= 0) return `${activeMembershipCurrency.symbol}0`;
    const roundedUp = Math.ceil(usdAmount * activeMembershipCurrency.rateFromUsd);
    return `${activeMembershipCurrency.symbol}${roundedUp.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  };

  const [activeMembershipBullet, setActiveMembershipBullet] = useState<MembershipBulletKey | null>(null);
  const [exploringCustomClassId, setExploringCustomClassId] = useState<string | null>(null);
  const [isLessonIntroSpeaking, setIsLessonIntroSpeaking] = useState<boolean>(false);
  const [isPrivateLessonsOpen, setIsPrivateLessonsOpen] = useState<boolean>(false);
  const [leadTeacherProfile, setLeadTeacherProfile] = useState<TeacherProfileConfig>(() =>
    getTeacherProfileById(ALEJANDRA_TEACHER_ID)
  );
  const [studentPrivateRequests, setStudentPrivateRequests] = useState<PrivateLessonRequest[]>(() =>
    getPrivateLessonRequests()
  );

  useEffect(() => {
    const refreshPrivateServices = () => {
      setLeadTeacherProfile(getTeacherProfileById(ALEJANDRA_TEACHER_ID));
      setStudentPrivateRequests(getPrivateLessonRequests());
    };
    window.addEventListener('voyager_teacher_profiles_updated', refreshPrivateServices);
    window.addEventListener('voyager_private_requests_updated', refreshPrivateServices);
    return () => {
      window.removeEventListener('voyager_teacher_profiles_updated', refreshPrivateServices);
      window.removeEventListener('voyager_private_requests_updated', refreshPrivateServices);
    };
  }, []);

  const handleStopVoiceExplanation = () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {}
    }
    if (explainingSectionTimerRef.current !== null) {
      window.clearTimeout(explainingSectionTimerRef.current);
      explainingSectionTimerRef.current = null;
    }
    setExplainingSection(null);
    setActiveMembershipBullet(null);
    setIsLessonIntroSpeaking(false);
    if (typeof onStopVoyagerAudio === 'function') {
      onStopVoyagerAudio();
    }
  };

  const handleExplainMembershipBullet = (bulletKey: MembershipBulletKey) => {
    if (activeMembershipBullet === bulletKey) {
      handleStopVoiceExplanation();
      return;
    }
    handleStopVoiceExplanation();
    setActiveMembershipBullet(bulletKey);
    if (typeof onAskVoyager !== 'function') return;

    const prompt = buildMembershipBulletPrompt(bulletKey, selectedLang, {
      freePrice: formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.priceUsd),
      basicPrice: formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.priceUsd),
      proPrice: formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.priceUsd),
    });
    onAskVoyager(prompt);
  };

  const handleTriggerLessonIntro = (lessonMeta: LessonIntroMetadata) => {
    handleStopVoiceExplanation();
    setIsLessonIntroSpeaking(true);
    if (typeof onAskVoyager !== 'function') return;
    const prompt = buildSpokenLessonIntroductionPrompt(lessonMeta, selectedLang);
    onAskVoyager(prompt);
  };

  const handleExplainMembershipPlans = () => {
    if (explainingSection === 'membership') {
      handleStopVoiceExplanation();
      return;
    }

    handleStopVoiceExplanation();
    setExplainingSection('membership');
    explainingSectionTimerRef.current = window.setTimeout(() => {
      setExplainingSection(null);
      explainingSectionTimerRef.current = null;
    }, 12000);

    if (typeof onAskVoyager !== 'function') return;

    const freePrice = formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.priceUsd);
    const basicPrice = formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.priceUsd);
    const proPrice = formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.priceUsd);
    const freeMinutes = STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.voiceMinutesPerMonth;
    const basicHours = STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.voiceHoursPerMonth;
    const basicMinutes = basicHours * 60;
    const basicLessons = STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.personalizedLessonsPerMonth;
    const basicGroupMins = STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.groupSessionMinutes;
    const proHours = STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.voiceHoursPerMonth;
    const proMinutes = proHours * 60;
    const proLessons = STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.personalizedLessonsPerMonth;
    const proTeacherHours = STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.privateTeacherHoursPerMonth;

    const prompt = selectedLang === 'EN'
      ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[VOYAGER_INFO_SESSION: MEMBERSHIP_OVERVIEW]
As USA Voyager, speak directly to the student in English using your warm, clear, natural official voice.
Give a friendly, helpful overview of the three USA Voyager membership plans (Free, Basic, and Pro), without any sales pressure, and invite the student to ask questions about plan differences, included benefits, monthly Voyager access, personalized lessons, human teacher guidance, individual lesson purchases, or membership upgrades.
Let the student know that talking with you about memberships or exploring lessons NEVER deducts from their monthly Voyager access minutes.

COMPLETE AUTHORITATIVE MEMBERSHIP DETAILS (never invent benefits, prices, or services):
1) FREE (${freePrice}/month):
   - Lesson: Discover Voyager — free, interactive live walkthrough of the platform, repeatable anytime.
   - English level assessment — free CEFR diagnostic (A1–C2) evaluating speaking, listening, vocabulary, and reading comprehension.
   - 1 monthly hour (${freeMinutes} minutes) of active educational access to Voyager.
   - Purchase individual lessons or courses (such as US Citizenship Civics) without a subscription.
2) BASIC (${basicPrice}/month):
   - Includes all benefits of the Free plan.
   - ${basicHours} monthly hours (${basicMinutes} minutes) of active educational access to Voyager (total monthly allowance, not cumulative with Free).
   - ${basicLessons} personalized lessons per month.
   - 1 monthly ${basicGroupMins}-minute group hour with a human teacher.
   - Save conversations.
   - Lesson analysis across pronunciation, fluency, vocabulary, and confidence.
3) PRO (${proPrice}/month):
   - Includes all benefits of the Free plan plus saved conversations and lesson analysis.
   - ${proHours} monthly hours (${proMinutes} minutes) of active educational access to Voyager (total monthly allowance, not cumulative).
   - ${proLessons} personalized lessons per month (assigned by Voyager or a teacher).
   - ${proTeacherHours} monthly group hours with a human teacher.
   - Individual academic supervision.

BUSINESS & TIME TRACKING RULES:
- All plans include the benefits of the Free plan.
- Monthly Voyager access hours are plan-specific totals, never cumulative across tiers, and there is no unlimited access tier.
- Active educational interactions (conversation practice, personalized lessons, pronunciation, vocabulary, fluency, simulations, teacher-assigned practice) count toward monthly access hours.
- Informational interactions (membership explanations, clicking benefit bullets, spoken lesson introductions, platform navigation help, Discover Voyager, and the initial English Placement Test) NEVER deduct monthly access minutes.

Begin warmly with a clear, concise overview and ask how you can help them choose the plan that best fits their goals.
MANDATORY: Speak aloud in your official Voyager voice only.`
      : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[VOYAGER_INFO_SESSION: MEMBERSHIP_OVERVIEW]
Como USA Voyager, habla directamente al estudiante en español con tu voz oficial cálida, clara y natural.
Ofrece una explicación clara y sin presión comercial de los tres planes de membresía de USA Voyager (Gratis, Básico y Pro), e invítalo a hacer cualquier pregunta sobre diferencias entre planes, beneficios incluidos, acceso mensual a Voyager, lecciones personalizadas, acompañamiento docente, compra de lecciones individuales o cambios de plan.
Aclara brevemente que conversar sobre las membresías o explorar lecciones NUNCA descuenta minutos de su acceso mensual a Voyager.

INFORMACIÓN OFICIAL Y EXACTA DE LAS MEMBRESÍAS (nunca inventes beneficios, precios ni servicios):
1) GRATIS (${freePrice}/mes):
   - Lección: Descubre Voyager — recorrido interactivo gratuito guiado en vivo por Voyager, repetible cuando quieras.
   - Diagnóstico de nivel de inglés — evaluación gratuita en escala MCER/CEFR (A1–C2) de expresión oral, comprensión auditiva, vocabulario y lectura.
   - 1 hora mensual (${freeMinutes} minutos) de acceso educativo activo a Voyager.
   - Compra de lecciones individuales o cursos sin necesidad de suscripción.
2) BÁSICO (${basicPrice}/mes):
   - Incluye todos los beneficios del plan Gratis.
   - ${basicHours} horas mensuales (${basicMinutes} minutos) de acceso educativo activo a Voyager (total mensual del plan, no acumulable con Gratis).
   - ${basicLessons} lecciones personalizadas al mes.
   - 1 hora grupal mensual (${basicGroupMins} min) con docente humano.
   - Guarda conversaciones.
   - Análisis de lecciones en pronunciación, fluidez, vocabulario y confianza.
3) PRO (${proPrice}/mes):
   - Incluye todos los beneficios del plan Gratis, guardado de conversaciones y análisis de lecciones.
   - ${proHours} horas mensuales (${proMinutes} minutos) de acceso educativo activo a Voyager (total mensual del plan, no acumulable).
   - ${proLessons} lecciones personalizadas al mes (asignadas por Voyager o por el docente).
   - ${proTeacherHours} horas grupales mensuales con docente humano.
   - Supervisión académica individual.

REGLAS DE ACCESO Y TIEMPO:
- Todos los planes incluyen los beneficios del plan Gratis.
- Las horas mensuales de acceso a Voyager son totales por plan, no acumulables entre niveles, y no existe acceso ilimitado.
- El acceso mensual cubre interacciones educativas activas (conversación en inglés, lecciones personalizadas, pronunciación, vocabulario, fluidez, simulaciones y práctica asignada).
- Las interacciones informativas (explicación de membresías, explicación de cada beneficio, introducciones habladas de lecciones, ayuda de navegación, Descubre Voyager y el diagnóstico inicial de nivel) NUNCA descuentan minutos mensuales.

Comienza con una explicación natural y estructurada, y termina preguntándole qué dudas tiene o cuáles son sus objetivos para orientarlo sin presión.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;

    onAskVoyager(prompt);
  };
  const [isPlanPaymentOpen, setIsPlanPaymentOpen] = useState(false);
  const [selectedPlanPaymentType, setSelectedPlanPaymentType] = useState<'basic_plan' | 'pro_plan' | 'pro_upgrade' | 'monthly_4' | 'sample'>('pro_plan');

  type SavedPaymentMethodRecord = {
    id?: string;
    brand: string;
    last4: string;
    expiry: string;
    cardholderName: string;
    billingEmail?: string;
    zipCode?: string;
  };

  const loadSavedPaymentMethod = useCallback((): SavedPaymentMethodRecord | null => {
    const fallbackHolder = sanitizeUserProfileNames(user).fullName || user.name || 'Federico Sandoval';
    const fallbackEmail = user.email || 'theorangesnowman@gmail.com';
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('voyager_saved_payment_method');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.last4 === 'string' && /^\d{4}$/.test(parsed.last4)) {
            return {
              id: typeof parsed.id === 'string' && parsed.id ? parsed.id : `card-${parsed.last4}`,
              brand: typeof parsed.brand === 'string' && parsed.brand ? parsed.brand : 'Visa',
              last4: parsed.last4,
              expiry: typeof parsed.expiry === 'string' && parsed.expiry ? parsed.expiry : '08/29',
              cardholderName: typeof parsed.cardholderName === 'string' && parsed.cardholderName ? parsed.cardholderName : fallbackHolder,
              billingEmail: typeof parsed.billingEmail === 'string' && parsed.billingEmail ? parsed.billingEmail : fallbackEmail,
              zipCode: typeof parsed.zipCode === 'string' && parsed.zipCode ? parsed.zipCode : '10001',
            };
          }
        }
      } catch {
        // Ignore malformed local cache
      }
    }
    const normalized = ((user.plan || 'PRO') as string).toUpperCase();
    if (normalized === 'PRO' || normalized === 'BASIC' || normalized === 'BASICO' || normalized === 'BÁSICO') {
      return {
        id: 'card-4242',
        brand: 'Visa',
        last4: '4242',
        expiry: '08/29',
        cardholderName: fallbackHolder,
        billingEmail: fallbackEmail,
        zipCode: '10001',
      };
    }
    return null;
  }, [user]);

  const loadSavedPaymentMethods = useCallback((): SavedPaymentMethodRecord[] => {
    const fallbackHolder = sanitizeUserProfileNames(user).fullName || user.name || 'Federico Sandoval';
    const fallbackEmail = user.email || 'theorangesnowman@gmail.com';
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('voyager_saved_payment_methods');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const valid = parsed
              .filter((item) => item && typeof item.last4 === 'string' && /^\d{4}$/.test(item.last4))
              .map((item, idx) => ({
                id: typeof item.id === 'string' && item.id ? item.id : `card-${item.last4}-${idx}`,
                brand: typeof item.brand === 'string' && item.brand ? item.brand : 'Visa',
                last4: item.last4,
                expiry: typeof item.expiry === 'string' && item.expiry ? item.expiry : '08/29',
                cardholderName: typeof item.cardholderName === 'string' && item.cardholderName ? item.cardholderName : fallbackHolder,
                billingEmail: typeof item.billingEmail === 'string' && item.billingEmail ? item.billingEmail : fallbackEmail,
                zipCode: typeof item.zipCode === 'string' && item.zipCode ? item.zipCode : '10001',
              }));
            return valid;
          }
        }
      } catch {
        // Ignore malformed local cache
      }
    }
    const single = loadSavedPaymentMethod();
    return single ? [single] : [];
  }, [user, loadSavedPaymentMethod]);

  const [savedPaymentMethod, setSavedPaymentMethod] = useState<SavedPaymentMethodRecord | null>(() => loadSavedPaymentMethod());
  const [savedPaymentMethods, setSavedPaymentMethods] = useState<SavedPaymentMethodRecord[]>(() => loadSavedPaymentMethods());
  const [isEditingPaymentCard, setIsEditingPaymentCard] = useState<boolean>(false);
  const [paymentCardEditMode, setPaymentCardEditMode] = useState<'edit' | 'add'>('edit');
  const [cardHolderInput, setCardHolderInput] = useState<string>('');
  const [cardEmailInput, setCardEmailInput] = useState<string>('');
  const [cardNumberInput, setCardNumberInput] = useState<string>('');
  const [cardExpiryInput, setCardExpiryInput] = useState<string>('');
  const [cardCvcInput, setCardCvcInput] = useState<string>('');
  const [cardZipInput, setCardZipInput] = useState<string>('');
  const [cardFormError, setCardFormError] = useState<string>('');
  const [cardSavedNotice, setCardSavedNotice] = useState<string>('');
  const [pendingPlanCharge, setPendingPlanCharge] = useState<'basic_plan' | 'pro_plan' | null>(null);
  const [isProcessingPlanCharge, setIsProcessingPlanCharge] = useState<boolean>(false);
  const [planChargeError, setPlanChargeError] = useState<string>('');
  const [planChargeReceipt, setPlanChargeReceipt] = useState<{
    planTitle: string;
    amountFormatted: string;
    cardLabel: string;
    receiptId?: string;
  } | null>(null);

  type MonthlyBillRecord = {
    id: string;
    invoiceNumber: string;
    periodEn: string;
    periodEs: string;
    billingDateEn: string;
    billingDateEs: string;
    planNameEn: string;
    planNameEs: string;
    amount: number;
    cardLabel: string;
    status: 'paid' | 'pending';
    recipient: string;
    billingEmail: string;
  };

  const buildDefaultMonthlyBills = useCallback((): MonthlyBillRecord[] => {
    const email = user.email || 'theorangesnowman@gmail.com';
    const cardLabel = savedPaymentMethod
      ? `${savedPaymentMethod.brand} •••• ${savedPaymentMethod.last4}`
      : 'Visa •••• 4242';
    const normalizedPlan = ((user.plan || 'PRO') as string).toUpperCase();
    const isBasic = normalizedPlan === 'BASIC' || normalizedPlan === 'BASICO' || normalizedPlan === 'BÁSICO';
    const currentAmount = isBasic ? 19 : 49;
    const currentPlanEn = isBasic ? 'USA Voyager Basic Plan' : 'USA Voyager Pro Plan';
    const currentPlanEs = isBasic ? 'Plan Básico USA Voyager' : 'Plan Pro USA Voyager';

    return [
      {
        id: 'bill-2026-11',
        invoiceNumber: 'VOY-2026-1101',
        periodEn: 'November 2026',
        periodEs: 'Noviembre 2026',
        billingDateEn: 'Nov 1, 2026',
        billingDateEs: '1 nov 2026',
        planNameEn: currentPlanEn,
        planNameEs: currentPlanEs,
        amount: currentAmount,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-10',
        invoiceNumber: 'VOY-2026-1001',
        periodEn: 'October 2026',
        periodEs: 'Octubre 2026',
        billingDateEn: 'Oct 1, 2026',
        billingDateEs: '1 oct 2026',
        planNameEn: 'USA Voyager Pro Plan',
        planNameEs: 'Plan Pro USA Voyager',
        amount: 49,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-09',
        invoiceNumber: 'VOY-2026-0901',
        periodEn: 'September 2026',
        periodEs: 'Septiembre 2026',
        billingDateEn: 'Sep 1, 2026',
        billingDateEs: '1 sep 2026',
        planNameEn: 'USA Voyager Pro Plan',
        planNameEs: 'Plan Pro USA Voyager',
        amount: 49,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-08',
        invoiceNumber: 'VOY-2026-0801',
        periodEn: 'August 2026',
        periodEs: 'Agosto 2026',
        billingDateEn: 'Aug 1, 2026',
        billingDateEs: '1 ago 2026',
        planNameEn: 'USA Voyager Basic Plan',
        planNameEs: 'Plan Básico USA Voyager',
        amount: 19,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-07',
        invoiceNumber: 'VOY-2026-0701',
        periodEn: 'July 2026',
        periodEs: 'Julio 2026',
        billingDateEn: 'Jul 1, 2026',
        billingDateEs: '1 jul 2026',
        planNameEn: 'USA Voyager Basic Plan',
        planNameEs: 'Plan Básico USA Voyager',
        amount: 19,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-06',
        invoiceNumber: 'VOY-2026-0601',
        periodEn: 'June 2026',
        periodEs: 'Junio 2026',
        billingDateEn: 'Jun 1, 2026',
        billingDateEs: '1 jun 2026',
        planNameEn: 'USA Voyager Basic Plan',
        planNameEs: 'Plan Básico USA Voyager',
        amount: 19,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
    ];
  }, [user.email, user.plan, savedPaymentMethod]);

  const [monthlyBills, setMonthlyBills] = useState<MonthlyBillRecord[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('voyager_monthly_bills');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      } catch {
        // Ignore malformed cache
      }
    }
    return buildDefaultMonthlyBills();
  });
  const [billsPage, setBillsPage] = useState<number>(1);
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [isBillsFullPage, setIsBillsFullPage] = useState<boolean>(false);

  useEffect(() => {
    if (!isBillsFullPage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsBillsFullPage(false);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isBillsFullPage]);

  useEffect(() => {
    setSavedPaymentMethod(loadSavedPaymentMethod());
    setSavedPaymentMethods(loadSavedPaymentMethods());
  }, [loadSavedPaymentMethod, loadSavedPaymentMethods]);

  const detectCardBrandLabel = (digits: string): string => {
    if (digits.startsWith('4')) return 'Visa';
    if (/^5[1-5]/.test(digits) || /^2[2-7]/.test(digits)) return 'Mastercard';
    if (/^3[47]/.test(digits)) return 'Amex';
    if (digits.startsWith('6')) return 'Discover';
    return 'Visa';
  };

  const getInlinePlanChargeDetails = (planType: 'basic_plan' | 'pro_plan') => {
    if (planType === 'basic_plan') {
      return {
        planCode: 'BASIC' as const,
        title: selectedLang === 'EN' ? 'USA Voyager Basic Plan' : 'Plan Básico USA Voyager',
        description: selectedLang === 'EN'
          ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.voiceHoursPerMonth} hours/mo AI voice practice, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.personalizedLessonsPerMonth} personalized lessons/mo, and 1 monthly 60-min group teacher session.`
          : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.voiceHoursPerMonth} horas/mes de voz con IA, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.personalizedLessonsPerMonth} lecciones personalizadas/mes y 1 sesión grupal mensual de 60 min.`,
        priceCents: 1900,
        priceAmount: STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.priceUsd,
        priceFormatted: '$19.00 USD',
      };
    }
    return {
      planCode: 'PRO' as const,
      title: selectedLang === 'EN' ? 'USA Voyager Pro Plan' : 'Plan Pro USA Voyager',
      description: selectedLang === 'EN'
        ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.voiceHoursPerMonth} hours/mo AI voice practice, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.personalizedLessonsPerMonth} personalized lessons/mo, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.privateTeacherHoursPerMonth} group hours/mo with a teacher, and individual supervision.`
        : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.voiceHoursPerMonth} horas/mes de voz con IA, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.personalizedLessonsPerMonth} lecciones personalizadas/mes, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.privateTeacherHoursPerMonth} horas grupales/mes con docente y supervisión individual.`,
      priceCents: 4900,
      priceAmount: STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.priceUsd,
      priceFormatted: '$49.00 USD',
    };
  };

  const openPaymentCardEditor = (mode?: 'edit' | 'add' | React.MouseEvent) => {
    const resolvedMode: 'edit' | 'add' = mode === 'add' || !savedPaymentMethod ? 'add' : 'edit';
    const fallbackHolder = sanitizeUserProfileNames(user).fullName || user.name || 'Federico Sandoval';
    setPaymentCardEditMode(resolvedMode);
    setCardHolderInput(resolvedMode === 'edit' ? (savedPaymentMethod?.cardholderName || fallbackHolder) : fallbackHolder);
    setCardEmailInput(resolvedMode === 'edit' ? (savedPaymentMethod?.billingEmail || user.email || '') : (user.email || ''));
    setCardNumberInput('');
    setCardExpiryInput(resolvedMode === 'edit' ? (savedPaymentMethod?.expiry || '') : '');
    setCardCvcInput('');
    setCardZipInput(resolvedMode === 'edit' ? (savedPaymentMethod?.zipCode || '10001') : '10001');
    setCardFormError('');
    setPlanChargeError('');
    setCardSavedNotice('');
    setIsEditingPaymentCard(true);
  };

  const cancelPaymentCardEditor = () => {
    setIsEditingPaymentCard(false);
    setCardNumberInput('');
    setCardCvcInput('');
    setCardFormError('');
    setPlanChargeError('');
  };

  const startInlinePlanCharge = (planType: 'basic_plan' | 'pro_plan') => {
    const currentSaved = loadSavedPaymentMethod();
    setSavedPaymentMethod(currentSaved);
    setPendingPlanCharge(planType);
    setPlanChargeReceipt(null);
    setPlanChargeError('');
    setCardFormError('');
    setCardSavedNotice('');

    const fallbackHolder = sanitizeUserProfileNames(user).fullName || user.name || 'Federico Sandoval';
    setCardHolderInput(currentSaved?.cardholderName || fallbackHolder);
    setCardEmailInput(currentSaved?.billingEmail || user.email || '');
    setCardNumberInput('');
    setCardExpiryInput(currentSaved?.expiry || '');
    setCardCvcInput('');
    setCardZipInput(currentSaved?.zipCode || '10001');

    // If no card is on file, open the inline credit card form directly inside the Credit Cards tab;
    // otherwise let the user confirm on their saved card with one click or switch cards.
    setIsEditingPaymentCard(!currentSaved);
    setActivePaymentsTab('creditCards');
  };

  const cancelInlinePlanCharge = (returnToPlans = true) => {
    setPendingPlanCharge(null);
    setPlanChargeReceipt(null);
    setPlanChargeError('');
    setCardFormError('');
    setIsEditingPaymentCard(false);
    setCardNumberInput('');
    setCardCvcInput('');
    if (returnToPlans) {
      setActivePaymentsTab('packages');
    }
  };

  const handleSavePaymentCard = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedHolder = cardHolderInput.trim();
    const trimmedEmail = cardEmailInput.trim();
    const rawDigits = cardNumberInput.replace(/\D/g, '');
    const trimmedExpiry = cardExpiryInput.trim();
    const rawCvc = cardCvcInput.replace(/\D/g, '');
    const trimmedZip = cardZipInput.trim();

    if (!trimmedHolder) {
      setCardFormError(selectedLang === 'EN' ? 'Please enter the cardholder name.' : 'Ingresa el nombre del titular.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setCardFormError(selectedLang === 'EN' ? 'Please enter a valid billing email.' : 'Ingresa un correo electrónico válido.');
      return;
    }
    if (rawDigits.length < 15 || rawDigits.length > 16) {
      setCardFormError(selectedLang === 'EN' ? 'Enter a valid 15 or 16-digit card number.' : 'Ingresa un número de tarjeta válido de 15 o 16 dígitos.');
      return;
    }
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(trimmedExpiry)) {
      setCardFormError(selectedLang === 'EN' ? 'Use MM/YY format for the expiration date.' : 'Usa el formato MM/AA para la fecha de vencimiento.');
      return;
    }
    if (rawCvc.length < 3 || rawCvc.length > 4) {
      setCardFormError(selectedLang === 'EN' ? 'Enter a valid 3 or 4-digit security code.' : 'Ingresa un código de seguridad válido de 3 o 4 dígitos.');
      return;
    }

    // PCI-safe: store ONLY non-sensitive masked metadata (never full card number or CVC)
    const activeId = savedPaymentMethod?.id || (savedPaymentMethod ? `card-${savedPaymentMethod.last4}` : undefined);
    const recordId = paymentCardEditMode === 'edit' && activeId
      ? activeId
      : `card-${rawDigits.slice(-4)}-${Date.now().toString(36)}`;
    const maskedRecord: SavedPaymentMethodRecord = {
      id: recordId,
      brand: detectCardBrandLabel(rawDigits),
      last4: rawDigits.slice(-4),
      expiry: trimmedExpiry,
      cardholderName: trimmedHolder,
      billingEmail: trimmedEmail,
      zipCode: trimmedZip || '10001',
    };

    const nextCards = paymentCardEditMode === 'edit' && activeId
      ? savedPaymentMethods.some((c) => (c.id || `card-${c.last4}`) === activeId)
        ? savedPaymentMethods.map((c) => ((c.id || `card-${c.last4}`) === activeId ? maskedRecord : c))
        : [maskedRecord, ...savedPaymentMethods]
      : [maskedRecord, ...savedPaymentMethods.filter((c) => c.id !== maskedRecord.id)];

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('voyager_saved_payment_method', JSON.stringify(maskedRecord));
        localStorage.setItem('voyager_saved_payment_methods', JSON.stringify(nextCards));
      } catch {
        // Ignore storage quota errors
      }
    }

    setSavedPaymentMethods(nextCards);
    setSavedPaymentMethod(maskedRecord);
    // Immediately clear raw card number and CVC from component memory
    setCardNumberInput('');
    setCardCvcInput('');
    setCardFormError('');
    setIsEditingPaymentCard(false);
    setCardSavedNotice(
      paymentCardEditMode === 'add'
        ? (selectedLang === 'EN' ? 'Credit card stored for USA Voyager.' : 'Tarjeta guardada para USA Voyager.')
        : (selectedLang === 'EN' ? 'Card updated for USA Voyager.' : 'Tarjeta actualizada para USA Voyager.')
    );
    setTimeout(() => setCardSavedNotice(''), 4000);
  };

  const handleSelectStoredCard = (card: SavedPaymentMethodRecord) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('voyager_saved_payment_method', JSON.stringify(card));
      } catch {
        // Ignore storage quota errors
      }
    }
    setSavedPaymentMethod(card);
    setCardSavedNotice(selectedLang === 'EN' ? 'Active card updated.' : 'Tarjeta activa actualizada.');
    setTimeout(() => setCardSavedNotice(''), 3000);
  };

  const handleRemoveStoredCard = (cardId: string) => {
    const nextCards = savedPaymentMethods.filter((c) => (c.id || `card-${c.last4}`) !== cardId);
    const activeId = savedPaymentMethod?.id || (savedPaymentMethod ? `card-${savedPaymentMethod.last4}` : '');
    const nextActive = activeId === cardId ? (nextCards[0] || null) : savedPaymentMethod;

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('voyager_saved_payment_methods', JSON.stringify(nextCards));
        if (nextActive) {
          localStorage.setItem('voyager_saved_payment_method', JSON.stringify(nextActive));
        } else {
          localStorage.removeItem('voyager_saved_payment_method');
        }
      } catch {
        // Ignore storage quota errors
      }
    }
    setSavedPaymentMethods(nextCards);
    setSavedPaymentMethod(nextActive);
  };

  const handleExecuteInlinePlanCharge = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!pendingPlanCharge || isProcessingPlanCharge) return;

    setPlanChargeError('');
    setCardFormError('');

    const details = getInlinePlanChargeDetails(pendingPlanCharge);
    const usingSavedCard = Boolean(savedPaymentMethod && !isEditingPaymentCard);

    let resolvedBrand = savedPaymentMethod?.brand || 'Visa';
    let resolvedLast4 = savedPaymentMethod?.last4 || '';
    let resolvedExpiry = savedPaymentMethod?.expiry || '08/29';
    let resolvedHolder = (usingSavedCard ? savedPaymentMethod?.cardholderName : cardHolderInput)?.trim()
      || sanitizeUserProfileNames(user).fullName
      || user.name
      || 'USA Voyager Member';
    let resolvedEmail = (usingSavedCard ? (savedPaymentMethod?.billingEmail || user.email) : cardEmailInput)?.trim()
      || user.email
      || 'member@usavoyager.com';
    let resolvedZip = (usingSavedCard ? savedPaymentMethod?.zipCode : cardZipInput)?.trim() || '10001';

    if (!usingSavedCard) {
      const rawDigits = cardNumberInput.replace(/\D/g, '');
      const trimmedExpiry = cardExpiryInput.trim();
      const rawCvc = cardCvcInput.replace(/\D/g, '');

      if (!resolvedHolder) {
        setPlanChargeError(selectedLang === 'EN' ? 'Please enter the cardholder name.' : 'Ingresa el nombre del titular.');
        return;
      }
      if (!resolvedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail)) {
        setPlanChargeError(selectedLang === 'EN' ? 'Please enter a valid billing email.' : 'Ingresa un correo electrónico válido.');
        return;
      }
      if (rawDigits.length < 15 || rawDigits.length > 16) {
        setPlanChargeError(selectedLang === 'EN' ? 'Enter a valid 15 or 16-digit card number.' : 'Ingresa un número de tarjeta válido de 15 o 16 dígitos.');
        return;
      }
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(trimmedExpiry)) {
        setPlanChargeError(selectedLang === 'EN' ? 'Use MM/YY format for the expiration date.' : 'Usa el formato MM/AA para la fecha de vencimiento.');
        return;
      }
      if (rawCvc.length < 3 || rawCvc.length > 4) {
        setPlanChargeError(selectedLang === 'EN' ? 'Enter a valid 3 or 4-digit security code.' : 'Ingresa un código de seguridad válido de 3 o 4 dígitos.');
        return;
      }

      resolvedBrand = detectCardBrandLabel(rawDigits);
      resolvedLast4 = rawDigits.slice(-4);
      resolvedExpiry = trimmedExpiry;
    }

    setIsProcessingPlanCharge(true);
    try {
      // Step 1: Initialize PaymentIntent on server
      const intentRes = await fetch('/api/create-payment-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: details.priceCents,
          currency: 'usd',
          description: details.title,
          customerEmail: resolvedEmail,
          customerName: resolvedHolder,
          optionType: pendingPlanCharge,
        }),
        signal: AbortSignal.timeout(6000),
      });

      const intentData = await intentRes.json();
      if (!intentRes.ok) {
        throw new Error(intentData.error || 'Failed to initialize payment.');
      }

      // Step 2: Confirm payment on server (send ONLY masked brand & last 4 digits)
      const confirmRes = await fetch('/api/confirm-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentIntentId: intentData.paymentIntentId,
          customerName: resolvedHolder,
          customerEmail: resolvedEmail,
          cardLast4: resolvedLast4,
          cardBrand: resolvedBrand,
          amount: details.priceAmount,
          description: details.description,
          itemTitle: details.title,
        }),
        signal: AbortSignal.timeout(6000),
      });

      const confirmData = await confirmRes.json();
      if (!confirmRes.ok) {
        throw new Error(confirmData.error || 'Failed to confirm payment.');
      }

      // PCI-safe: persist ONLY masked card metadata locally
      const maskedRecord: SavedPaymentMethodRecord = {
        id: usingSavedCard && savedPaymentMethod?.id ? savedPaymentMethod.id : `card-${resolvedLast4}-${Date.now().toString(36)}`,
        brand: resolvedBrand,
        last4: resolvedLast4,
        expiry: resolvedExpiry,
        cardholderName: resolvedHolder,
        billingEmail: resolvedEmail,
        zipCode: resolvedZip,
      };
      const updatedCardsList = savedPaymentMethods.some((c) => (c.id || `card-${c.last4}`) === maskedRecord.id)
        ? savedPaymentMethods.map((c) => ((c.id || `card-${c.last4}`) === maskedRecord.id ? maskedRecord : c))
        : [maskedRecord, ...savedPaymentMethods];
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('voyager_saved_payment_method', JSON.stringify(maskedRecord));
          localStorage.setItem('voyager_saved_payment_methods', JSON.stringify(updatedCardsList));
          localStorage.setItem('voyager_plan_explicitly_set', 'v2');
        } catch {
          // Ignore storage quota errors
        }
      }

      setSavedPaymentMethods(updatedCardsList);
      setSavedPaymentMethod(maskedRecord);
      // Immediately clear raw card number and CVC from React memory
      setCardNumberInput('');
      setCardCvcInput('');
      setIsEditingPaymentCard(false);

      const previousPlan = normalizeMembershipPlan(user.plan);
      const nextPlan = normalizeMembershipPlan(details.planCode);
      const updated: UserProfile = {
        ...user,
        plan: nextPlan,
      };
      saveUser(updated);
      emitVoyagerEcosystemEvent({
        kind: 'plan_changed',
        sourceCard: 'payments_membership',
        plan: nextPlan,
        previousPlan,
        summaryEn: `Membership plan upgraded from ${getMembershipPlanSpec(previousPlan).labelEn} to ${getMembershipPlanSpec(nextPlan).labelEn}.`,
        summaryEs: `Plan de membresía actualizado de ${getMembershipPlanSpec(previousPlan).labelEs} a ${getMembershipPlanSpec(nextPlan).labelEs}.`,
      });

      const generatedReceiptId = confirmData?.receipt?.receiptId || confirmData?.receiptId || `VOY-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      const nowDate = new Date();
      const monthNamesEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const monthNamesEs = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
      const shortMonthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const shortMonthsEs = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
      const mIdx = nowDate.getMonth();
      const yr = nowDate.getFullYear();
      const dayNum = nowDate.getDate();

      const newBillRecord: MonthlyBillRecord = {
        id: `bill-${Date.now()}`,
        invoiceNumber: generatedReceiptId,
        periodEn: `${monthNamesEn[mIdx]} ${yr}`,
        periodEs: `${monthNamesEs[mIdx]} ${yr}`,
        billingDateEn: `${shortMonthsEn[mIdx]} ${dayNum}, ${yr}`,
        billingDateEs: `${dayNum} ${shortMonthsEs[mIdx]} ${yr}`,
        planNameEn: details.planCode === 'BASIC' ? 'USA Voyager Basic Plan' : 'USA Voyager Pro Plan',
        planNameEs: details.planCode === 'BASIC' ? 'Plan Básico USA Voyager' : 'Plan Pro USA Voyager',
        amount: details.priceAmount,
        cardLabel: `${resolvedBrand} •••• ${resolvedLast4}`,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: resolvedEmail,
      };

      setMonthlyBills((prev) => {
        const nextList = [newBillRecord, ...prev];
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem('voyager_monthly_bills', JSON.stringify(nextList));
          } catch {
            // Ignore storage quota errors
          }
        }
        return nextList;
      });

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('voyager_invoice_generated', {
            detail: { bill: newBillRecord },
          })
        );
      }

      setPlanChargeReceipt({
        planTitle: details.title,
        amountFormatted: details.priceFormatted,
        cardLabel: `${resolvedBrand} •••• ${resolvedLast4}`,
        receiptId: generatedReceiptId,
      });
      setPendingPlanCharge(null);
    } catch (err: any) {
      setPlanChargeError(
        err?.message || (selectedLang === 'EN' ? 'Unable to process payment. Please try again.' : 'No se pudo procesar el pago. Intenta de nuevo.')
      );
    } finally {
      setIsProcessingPlanCharge(false);
    }
  };
  const [reachedCertificates, setReachedCertificates] = useState<Array<{ level: 'A2' | 'B1' | 'B2' | 'C1'; approvedAt?: string }>>([
    { level: 'A2', approvedAt: 'March 15, 2026' },
    { level: 'B1', approvedAt: 'June 20, 2026' },
    { level: 'B2', approvedAt: 'September 15, 2026' },
  ]);
  const [certProgressByLevel, setCertProgressByLevel] = useState<Record<'A2' | 'B1' | 'B2' | 'C1', number>>({
    A2: 100,
    B1: 100,
    B2: 100,
    C1: 90,
  });
  const [certSealsPage, setCertSealsPage] = useState(0);

  useEffect(() => {
    let isMounted = true;
    const studentId = user.studentId || 'STU-001';
    const studentName = sanitizeUserProfileNames(user).fullName || user.name || 'Federico Sandoval';
    const userPlan: 'FREE' | 'PRO' = (user.plan || 'PRO').toUpperCase() === 'FREE' ? 'FREE' : 'PRO';

    const syncReachedCertificates = async () => {
      try {
        const [activeCert, historyList] = await Promise.all([
          fetchActiveCertificate(studentId, studentName, user.email || '', userPlan),
          fetchCertificateHistory(studentId),
        ]);
        if (!isMounted) return;

        const allRecords = [activeCert, ...historyList.filter(h => h.id !== activeCert.id)];
        const levels: Array<'A2' | 'B1' | 'B2' | 'C1'> = ['A2', 'B1', 'B2', 'C1'];

        const defaultHistoricalDates: Record<'A2' | 'B1' | 'B2', string> = {
          A2: 'March 15, 2026',
          B1: 'June 20, 2026',
          B2: 'September 15, 2026',
        };

        const progressMap: Record<'A2' | 'B1' | 'B2' | 'C1', number> = {
          A2: 100,
          B1: 100,
          B2: 100,
          C1: 0,
        };

        const reached = levels.reduce<Array<{ level: 'A2' | 'B1' | 'B2' | 'C1'; approvedAt?: string }>>((acc, lvl) => {
          const explicit = allRecords.find(r => r.targetLevel === lvl);
          if (explicit) {
            if (explicit.status === 'GOAL_ACHIEVED' && explicit.teacherApproval?.approved) {
              progressMap[lvl] = 100;
              acc.push({
                level: lvl,
                approvedAt: explicit.achievementDate || explicit.teacherApproval.approvedAt,
              });
            } else {
              progressMap[lvl] = Math.max(0, Math.min(100, Math.round(explicit.readinessPercentage || 0)));
            }
          } else if (lvl !== 'C1') {
            progressMap[lvl] = 100;
            acc.push({
              level: lvl,
              approvedAt: defaultHistoricalDates[lvl],
            });
          }
          return acc;
        }, []);

        setReachedCertificates(reached);
        setCertProgressByLevel(progressMap);
      } catch (e) {}
    };

    syncReachedCertificates();
    window.addEventListener('voyager_certificate_updated', syncReachedCertificates);
    return () => {
      isMounted = false;
      window.removeEventListener('voyager_certificate_updated', syncReachedCertificates);
    };
  }, [user.studentId, user.name, user.firstName, user.lastName, user.email, user.plan]);
  const [internalIsEditingProfile, setInternalIsEditingProfile] = useState(true);
  const isEditingProfile = externalIsEditingProfile !== undefined ? externalIsEditingProfile : internalIsEditingProfile;
  const setIsEditingProfile = (val: boolean | ((prev: boolean) => boolean)) => {
    const nextVal = typeof val === 'function' ? val(isEditingProfile) : val;
    if (onToggleEditProfile) {
      if (nextVal !== isEditingProfile) {
        onToggleEditProfile();
      }
    } else {
      setInternalIsEditingProfile(nextVal);
    }
  };
  const [saveNotification, setSaveNotification] = useState<string | null>(null);
  const [internalSubTab, setInternalSubTab] = useState<'welcome' | 'level' | 'lessons' | 'achievements' | 'streak'>('welcome');
  // The approved Student Profile is the comprehensive, unified view ('welcome').
  // It contains Personal Info, Certificate, Analysis/Stats, Lessons Catalog, Calendar, and Messaging.
  // We keep activeSubTab on 'welcome' so the Student Profile is never replaced or hidden.
  const activeSubTab = 'welcome';

  const setActiveSubTab = (tab: 'welcome' | 'level' | 'lessons' | 'achievements' | 'streak') => {
    setInternalSubTab('welcome');
    if (onSelectSubTab) {
      onSelectSubTab('welcome');
    }
  };
  const [isAvatarModalOpen, setIsAvatarModalOpen] = useState(false);
  const [pendingAvatarUrl, setPendingAvatarUrl] = useState<string | undefined>(undefined);
  const [pendingAvatarType, setPendingAvatarType] = useState<'user' | 'man' | 'woman' | 'student' | 'astronaut' | 'female_robot' | 'male_robot' | 'custom'>('user');
  const [isGearMenuOpen, setIsGearMenuOpen] = useState(false);
  const avatarFileInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isAvatarModalOpen) {
      setPendingAvatarUrl(user.avatarUrl);
      setPendingAvatarType(user.avatarType || 'user');
    }
  }, [isAvatarModalOpen, user.avatarUrl, user.avatarType]);

  // Internal Mail Modal & Dynamic Letter Grade State
  const [isMailModalOpen, setIsMailModalOpen] = useState(false);
  const [messagingUnreadCount, setMessagingUnreadCount] = useState(5);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('voyager_messaging_unread_change', { detail: messagingUnreadCount }));
  }, [messagingUnreadCount]);
  const [mailTab, setMailTab] = useState<'inbox' | 'compose'>('inbox');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');
  const [mailRecipient, setMailRecipient] = useState<'Voyager AI' | 'Equipo Académico' | 'Docentes'>('Voyager AI');
  const [mailSentToast, setMailSentToast] = useState<string | null>(null);

  // Real messaging channels state
  const [mailChannel, setMailChannel] = useState<'teacher' | 'group' | 'announcements'>('teacher');
  const [teacherChatInput, setTeacherChatInput] = useState('');
  const [groupChatInput, setGroupChatInput] = useState('');

  const [teacherChatMessages, setTeacherChatMessages] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('voyager_teacher_chat_messages');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [
      {
        id: 'tc-1',
        sender: 'Profesora Voyager',
        role: 'teacher',
        text: '¡Hola Federico! Soy tu profesora y tutora académica. En este espacio directo podemos resolver cualquier duda sobre tus lecciones, gramática o pronunciación. ¿En qué te puedo ayudar hoy?',
        date: 'Hoy, 09:00'
      }
    ];
  });

  const [groupChatMessages, setGroupChatMessages] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('voyager_group_chat_messages');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [
      {
        id: 'gc-1',
        sender: 'Profesora Voyager',
        role: 'teacher',
        text: '¡Bienvenidos al grupo de práctica conversacional! Aquí compartimos consultas, ejercicios y temas de interés de la semana.',
        date: 'Hoy, 08:30'
      },
      {
        id: 'gc-2',
        sender: 'María G.',
        role: 'student',
        text: '¡Hola a todos! Saludos desde la clase de práctica oral.',
        date: 'Hoy, 08:45'
      },
      {
        id: 'gc-3',
        sender: 'Carlos R.',
        role: 'student',
        text: '¿Alguien más repasando las preguntas de Cívica 128 hoy?',
        date: 'Hoy, 09:10'
      }
    ];
  });

  const [announcementMessages] = useState<any[]>([
    {
      id: 'anc-1',
      sender: 'USA Voyager Academic Team',
      tag: 'Aviso Oficial',
      title: 'Bienvenido a la Plataforma USA Voyager',
      date: 'Ayer, 14:30',
      body: 'Hola Federico, bienvenido a la plataforma de aprendizaje interactivo. Tu perfil de nivel Intermedio ha sido activado con seguimiento de fluidez y análisis de pronunciación.'
    },
    {
      id: 'anc-2',
      sender: 'Coordinación de Cívica y Docencia',
      tag: 'Aviso Oficial',
      title: 'Actualización de Módulo de Cívica 128',
      date: 'Hace 2 horas',
      body: 'Recordatorio oficial: Los artículos sobre la Constitución y el sistema de gobierno de EE.UU. ya están disponibles para tu práctica conversacional intensiva.'
    }
  ]);

  const handleSendTeacherMessage = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const txt = teacherChatInput.trim();
    if (!txt) return;

    const studentName = user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Federico Sandoval';
    const userMsg = {
      id: `tc-${Date.now()}`,
      sender: studentName,
      role: 'student',
      text: txt,
      date: 'Ahora mismo'
    };

    const updated = [...teacherChatMessages, userMsg];
    setTeacherChatMessages(updated);
    setTeacherChatInput('');
    try {
      localStorage.setItem('voyager_teacher_chat_messages', JSON.stringify(updated));
    } catch (err) {}

    // Simulate direct pedagogical teacher response
    setTimeout(() => {
      const replyMsg = {
        id: `tc-reply-${Date.now()}`,
        sender: 'Profesora Voyager',
        role: 'teacher',
        text: `¡Hola ${user.firstName || 'Federico'}! He recibido tu consulta: "${txt}". Muy buen punto. Recuerda que puedes practicar la pronunciación de esa frase activando el micrófono en cualquier momento. ¡Sigue así!`,
        date: 'Ahora mismo'
      };
      setTeacherChatMessages(prev => {
        const next = [...prev, replyMsg];
        try {
          localStorage.setItem('voyager_teacher_chat_messages', JSON.stringify(next));
        } catch (e) {}
        return next;
      });
    }, 1200);
  };

  const handleSendGroupMessage = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const txt = groupChatInput.trim();
    if (!txt) return;

    const studentName = user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Federico Sandoval';
    const userMsg = {
      id: `gc-${Date.now()}`,
      sender: studentName,
      role: 'student',
      text: txt,
      date: 'Ahora mismo'
    };

    const updated = [...groupChatMessages, userMsg];
    setGroupChatMessages(updated);
    setGroupChatInput('');
    try {
      localStorage.setItem('voyager_group_chat_messages', JSON.stringify(updated));
    } catch (err) {}
  };

  const [lessonAttempts, setLessonAttempts] = useState<LessonEvaluationRecord[]>(() => getStoredLessonAttempts());

  useEffect(() => {
    const handleAttemptsUpdate = () => {
      setLessonAttempts(getStoredLessonAttempts());
    };
    window.addEventListener('voyager_lesson_attempts_updated', handleAttemptsUpdate);
    return () => window.removeEventListener('voyager_lesson_attempts_updated', handleAttemptsUpdate);
  }, []);

  const computeLetterGrade = React.useCallback(() => {
    const getPct = (val?: number, fallback: number = 0) => {
      if (val === undefined || val === null) return fallback;
      if (val <= 0) return 0;
      if (val <= 5) return Math.min(100, Math.round(val * 20));
      return Math.min(100, Math.round(val));
    };

    const validAttempts = lessonAttempts.filter(
      (a) => a && a.criteriaScores && typeof a.numericalScore === 'number'
    );

    let pron: number;
    let flu: number;
    let vocab: number;
    let conf: number;

    if (validAttempts.length > 0) {
      const avgField = (getter: (a: LessonEvaluationRecord) => number | undefined, fallback: number) => {
        const vals = validAttempts
          .map(getter)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
        if (vals.length === 0) return fallback;
        return Math.min(100, Math.round(vals.reduce((sum, v) => sum + v, 0) / vals.length));
      };

      pron = avgField((a) => a.criteriaScores.pronunciation, getPct(scores?.pronunciation, pronunciationScore || 82));
      flu = avgField((a) => a.criteriaScores.fluency, getPct(scores?.naturalness, 74));
      vocab = avgField((a) => a.criteriaScores.vocabulary ?? a.criteriaScores.grammar, getPct(scores?.grammar, grammarScore || 88));
      conf = avgField(
        (a) => {
          const comp = a.criteriaScores.comprehension;
          const obj = a.criteriaScores.objectiveCompletion ?? a.criteriaScores.objective;
          if (typeof comp === 'number' && typeof obj === 'number') return (comp + obj) / 2;
          return comp ?? obj;
        },
        getPct(scores?.confidence, 68)
      );
    } else {
      pron = getPct(scores?.pronunciation, pronunciationScore || 82);
      flu = getPct(scores?.naturalness, 74);
      vocab = getPct(scores?.grammar, grammarScore || 88);
      conf = getPct(scores?.confidence, 68);
    }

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
  }, [lessonAttempts, scores, pronunciationScore, grammarScore, selectedLang]);

  const triggerGradeVoiceExplanation = React.useCallback(() => {
    const gradeData = computeLetterGrade();

    if (!gradeData.hasData) {
      const noDataPrompt = `[INSTRUCCIÓN DE SISTEMA MANDATORIA: ANÁLISIS DE CALIFICACIÓN DE PROGRESO DE ESTUDIANTE]
El estudiante hizo clic en su botón de calificación general. Actualmente no hay suficientes datos registrados de sus métricas de voz.
Por favor, dile amablemente en voz alta (en español) que aún no hay suficientes datos de evaluación registrados ("no hay datos suficientes"), pero que a medida que interactúe con Voyager se registrarán sus métricas de pronunciación, fluidez, vocabulario y confianza.
MANDATORIO: NO des clase de inglés ni propongas práctica ahora. Mantén la respuesta breve (15-20 segundos).`;
      onAskVoyager(noDataPrompt);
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

    const gradeExplanationPrompt = `[INSTRUCCIÓN DE SISTEMA MANDATORIA: ANÁLISIS GLOBAL DE GRÁFICA CIRCULAR DE CALIFICACIÓN DE PROGRESO DE ESTUDIANTE]
El estudiante hizo clic en su gráfica circular de calificación general de inglés estadounidense: ${gradeData.grade} (Promedio real actual: ${gradeData.average}%).

DESGLOSE REAL DE MÉTRICAS DEL ESTUDIANTE:
- Pronunciación: ${gradeData.pron}%
- Fluidez: ${gradeData.flu}%
- Vocabulario: ${gradeData.vocab}%
- Confianza: ${gradeData.conf}%

MANDATOS OBLIGATORIOS PARA TU RESPUESTA DE VOZ (EN ESPAÑOL O INGLÉS SEGÚN IDIOMA ACTIVO):
1. Explica qué representa esta gráfica circular (su nivel y calificación global actual ${gradeData.grade}).
2. Explica qué significan los datos reales actuales de sus métricas, destacando las áreas de menor desempeño: ${lowest1.name} (${lowest1.score}%) y ${lowest2.name} (${lowest2.score}%).
3. Explica por qué importa para su aprendizaje y comunicación fluida en EE. UU.
4. Concluye con una recomendación práctica y motivadora sobre en qué enfocarse para subir de nivel.
REGLA ESTRICTA: NO des clases de inglés, NO hagas preguntas de práctica. Mantén la respuesta ágil, motivadora y 100% enfocada en explicar la gráfica y su progreso.`;

    onAskVoyager(gradeExplanationPrompt);
  }, [computeLetterGrade, onAskVoyager]);

  const [curriculumTrack, setCurriculumTrack] = useState<'immersion' | 'ciudadania' | 'evaluations'>(() => {
    const goalStr = (user.goal || '').toLowerCase();
    if (goalStr.includes('ciudadan') || goalStr.includes('cívica') || goalStr.includes('civic') || goalStr.includes('citizenship')) {
      return 'ciudadania';
    }
    return 'ciudadania';
  });

  useEffect(() => {
    const goalStr = (selectedGoal || user.goal || '').toLowerCase();
    if (goalStr.includes('ciudadan') || goalStr.includes('cívica') || goalStr.includes('civic') || goalStr.includes('citizenship')) {
      setCurriculumTrack('ciudadania');
    }
  }, [selectedGoal, user.goal]);

  const [civicsData, setCivicsData] = useState(() => CivicsProgressTracker.getProgressData());
  const [savedChatsList, setSavedChatsList] = useState<any[]>(() => {
    try {
      const raw = localStorage.getItem('voyager_saved_chats');
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  });
  const [savedChatsCount, setSavedChatsCount] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('voyager_saved_chats');
      return raw ? JSON.parse(raw).length : 0;
    } catch (e) {
      return 0;
    }
  });

  useEffect(() => {
    const unsub = CivicsProgressTracker.subscribe((updated) => {
      setCivicsData(updated);
    });
    const updateSavedChats = () => {
      try {
        const raw = localStorage.getItem('voyager_saved_chats');
        const parsed = raw ? JSON.parse(raw) : [];
        setSavedChatsCount(parsed.length);
        setSavedChatsList(parsed);
      } catch (e) {}
    };
    updateSavedChats();
    window.addEventListener('storage', updateSavedChats);
    return () => {
      unsub();
      window.removeEventListener('storage', updateSavedChats);
    };
  }, []);

  // Weekly study progress computed from verified study records (savedChatsList) and 5 hrs/week target
  const weeklyStudyProgress = useMemo(() => {
    let targetHours = 5;
    if (user?.timePerWeek) {
      const match = String(user.timePerWeek).match(/(\d+)/);
      if (match) {
        targetHours = parseInt(match[1], 10) || 5;
      }
    }
    const targetSeconds = targetHours * 3600;

    if (!Array.isArray(savedChatsList) || savedChatsList.length === 0) {
      return {
        recordedSeconds: 0,
        recordedHours: 0,
        targetHours,
        progressPercent: 0,
      };
    }

    // Current calendar week (Monday 00:00:00 to now)
    const now = new Date();
    const dayOfWeek = now.getDay(); // 0 is Sunday, 1 is Monday...
    const distanceToMonday = (dayOfWeek + 6) % 7;
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - distanceToMonday);
    startOfWeek.setHours(0, 0, 0, 0);

    let weeklySeconds = 0;
    savedChatsList.forEach((chat: any) => {
      if (!chat) return;
      const chatDate = new Date(chat.date || chat.timestamp || 0);
      if (!isNaN(chatDate.getTime()) && chatDate >= startOfWeek) {
        const dur = typeof chat.durationSeconds === 'number'
          ? chat.durationSeconds
          : (parseFloat(chat.durationSeconds) || 0);
        weeklySeconds += dur;
      }
    });

    const progressPercent = targetSeconds > 0
      ? Math.min(100, Math.round((weeklySeconds / targetSeconds) * 100))
      : 0;

    return {
      recordedSeconds: weeklySeconds,
      recordedHours: Math.round((weeklySeconds / 3600) * 10) / 10,
      targetHours,
      progressPercent,
    };
  }, [savedChatsList, user?.timePerWeek]);

  // Study time breakdown by lesson origin (Profe / Voyager / Estudiante)
  const timeBreakdownByOrigin = useMemo(() => {
    const sourceList = teacherAssignments.length > 0 ? teacherAssignments : DEMO_ASSIGNMENTS;
    const stats = {
      teacher: { spentMinutes: 0, assignedMinutes: 0, lessonCount: 0, completedCount: 0 },
      voyager: { spentMinutes: 0, assignedMinutes: 0, lessonCount: 0, completedCount: 0 },
      student: { spentMinutes: 0, assignedMinutes: 0, lessonCount: 0, completedCount: 0 },
    };

    const classes: Array<{
      assignment: UnifiedAssignment;
      originKey: 'teacher' | 'voyager' | 'student';
      spentMinutes: number;
      estimatedMinutes: number;
      pct: number;
      isDone: boolean;
    }> = [];

    sourceList.forEach((item) => {
      const originKey: 'teacher' | 'voyager' | 'student' =
        item.origin === 'voyager'
          ? 'voyager'
          : item.origin === 'student'
            ? 'student'
            : 'teacher';
      const est = Math.max(0, Number(item.estimatedMinutes) || 15);
      const isDone =
        item.status === 'COMPLETED' ||
        item.status === 'GRADED' ||
        (item.progressPercentage !== undefined && item.progressPercentage >= 100);
      const pct = isDone ? 100 : Math.max(0, Math.min(100, Number(item.progressPercentage) || 0));
      const spent = Math.round((est * pct) / 100);

      stats[originKey].assignedMinutes += est;
      stats[originKey].spentMinutes += spent;
      stats[originKey].lessonCount += 1;
      if (isDone) stats[originKey].completedCount += 1;

      classes.push({
        assignment: item,
        originKey,
        spentMinutes: spent,
        estimatedMinutes: est,
        pct,
        isDone,
      });
    });

    classes.sort((a, b) => {
      if (b.spentMinutes !== a.spentMinutes) return b.spentMinutes - a.spentMinutes;
      if (b.pct !== a.pct) return b.pct - a.pct;
      return a.assignment.title.localeCompare(b.assignment.title);
    });

    const totalSpentMinutes =
      stats.teacher.spentMinutes + stats.voyager.spentMinutes + stats.student.spentMinutes;
    const totalAssignedMinutes =
      stats.teacher.assignedMinutes + stats.voyager.assignedMinutes + stats.student.assignedMinutes;

    const toSharePct = (spent: number, assigned: number) => {
      if (totalSpentMinutes > 0) {
        return Math.round((spent / totalSpentMinutes) * 100);
      }
      if (totalAssignedMinutes > 0) {
        return Math.round((assigned / totalAssignedMinutes) * 100);
      }
      return 0;
    };

    const teacherPct = toSharePct(stats.teacher.spentMinutes, stats.teacher.assignedMinutes);
    const voyagerPct = toSharePct(stats.voyager.spentMinutes, stats.voyager.assignedMinutes);
    const studentPct =
      totalSpentMinutes > 0 || totalAssignedMinutes > 0
        ? Math.max(0, 100 - teacherPct - voyagerPct)
        : 0;

    return {
      totalSpentMinutes,
      totalAssignedMinutes,
      teacher: { ...stats.teacher, sharePct: teacherPct },
      voyager: { ...stats.voyager, sharePct: voyagerPct },
      student: { ...stats.student, sharePct: studentPct },
      classes,
    };
  }, [teacherAssignments]);

  const visitorFullName = React.useMemo(() => {
    if (user?.name && user.name !== 'Estudiante' && user.name !== 'Learner' && user.name !== 'Alex Johnson Placeholder') {
      const name = user.name.trim();
      if (name && name !== 'Estudiante' && name !== 'Learner' && name !== 'Alex Johnson Placeholder') return name;
    }
    const saved = typeof window !== 'undefined' ? localStorage.getItem('voyager_user_account') : null;
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.name && parsed.name !== 'Estudiante' && parsed.name !== 'Learner' && parsed.name !== 'Alex Johnson Placeholder') {
          const name = parsed.name.trim();
          if (name && name !== 'Estudiante' && name !== 'Learner' && name !== 'Alex Johnson Placeholder') return name;
        }
      } catch (e) {}
    }
    return '';
  }, [user?.name]);

  useEffect(() => {
    if (user && !isEditingProfile) {
      const names = sanitizeUserProfileNames(user);
      setEditFirstName(names.firstName);
      setEditLastName(names.lastName);
      setEditCategory(user.category || (selectedLang === 'EN' ? 'Student' : 'Estudiante'));
      setEditCountry(user.country || 'Guatemala');
      setEditAge(user.age ?? 63);
      setEditPhone(formatPhoneNumber(user.phone));
      setEditEmail(user.email || 'federico.sandoval@example.com');
      setEditCity(user.city || (selectedLang === 'EN' ? 'Guatemala City' : 'Ciudad de Guatemala'));
      setSelectedGoal(user.goal || (selectedLang === 'EN' ? 'Academic success' : 'Éxito académico'));
      setEditInterests(user.interests || (selectedLang === 'EN' ? 'Technology, Culture, Travel, Business, Music' : 'Tecnología, Cultura, Viajes, Negocios, Música'));
      setSelectedLevel(user.levelEstimate || 'Medium');
      setEditEducation(user.education || (selectedLang === 'EN' ? 'University' : 'Universidad'));
      setEditTimePerWeek(formatStudyTimeCompact(user.timePerWeek));
    }
  }, [user, isEditingProfile]);

  const getAiStudentSummary = (u: UserProfile, lang: 'EN' | 'ES') => {
    const goalText = u.goal || 'Business English & Networking';
    const levelText = getTranslatedLevel(u.levelEstimate || 'Medium');
    if (lang === 'EN') {
      return `Dedicated learner focusing on ${goalText} at the ${levelText} level. Practicing daily with USA Voyager to develop natural speaking fluency, expand vocabulary retention, and communicate with authentic confidence.`;
    } else {
      return `Estudiante activo enfocado en ${goalText} en nivel ${levelText}. Practica diariamente con USA Voyager para desarrollar fluidez oral natural, ampliar la retención de vocabulario y comunicarse con máxima confianza.`;
    }
  };

  const handleAvatarFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      alert(selectedLang === 'EN' ? 'File is too large (max 5MB)' : 'El archivo es demasiado grande (máximo 5MB)');
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        setPendingAvatarUrl(reader.result);
        setPendingAvatarType('custom');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveAvatar = () => {
    const updated: UserProfile = {
      ...user,
      avatarUrl: pendingAvatarUrl,
      avatarType: pendingAvatarType
    };
    saveUser(updated);
    setIsAvatarModalOpen(false);
  };

  const renderAvatarContent = (u: UserProfile) => {
    const isLoggedIn = Boolean(auth.currentUser);
    const photoUrl = u.avatarUrl || (isLoggedIn
      ? (u.photoURL || (typeof window !== 'undefined' ? (localStorage.getItem('voyager_admin_photo_url') || auth.currentUser?.photoURL) : null))
      : null);

    if (photoUrl) {
      return (
        <img
          src={photoUrl}
          alt={u.name || 'User'}
          referrerPolicy="no-referrer"
          className="w-full h-full rounded-full object-cover"
        />
      );
    }

    const type = u.avatarType || 'user';

    if (type === 'female_robot') {
      return (
        <div className="w-full h-full rounded-full bg-gradient-to-b from-pink-50 to-rose-100 border-2 border-pink-300 text-rose-500 flex items-center justify-center p-1.5 overflow-hidden">
          <svg className="w-full h-full" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="32" cy="10" r="4" fill="#EC4899" />
            <rect x="30" y="14" width="4" height="6" fill="#F472B6" rx="1" />
            <path d="M25 10 C27 8, 30 10, 32 10 C34 10, 37 8, 39 10 C37 12, 34 10, 32 10 C30 10, 27 12, 25 10 Z" fill="#F43F5E" />
            <rect x="10" y="27" width="6" height="10" rx="3" fill="#F472B6" />
            <rect x="48" y="27" width="6" height="10" rx="3" fill="#F472B6" />
            <rect x="14" y="18" width="36" height="28" rx="12" fill="#FFFFFF" stroke="#F43F5E" strokeWidth="3" />
            <circle cx="21" cy="36" r="3" fill="#FDA4AF" opacity="0.9" />
            <circle cx="43" cy="36" r="3" fill="#FDA4AF" opacity="0.9" />
            <circle cx="24" cy="28" r="4" fill="#E11D48" />
            <circle cx="40" cy="28" r="4" fill="#E11D48" />
            <circle cx="25.5" cy="26.5" r="1.5" fill="#FFFFFF" />
            <circle cx="41.5" cy="26.5" r="1.5" fill="#FFFFFF" />
            <path d="M20 23 L22 25 M44 23 L42 25" stroke="#BE123C" strokeWidth="2" strokeLinecap="round" />
            <path d="M27 34 Q32 39 37 34" stroke="#BE123C" strokeWidth="2.5" strokeLinecap="round" fill="none" />
            <path d="M20 46 C20 46, 24 58, 32 58 C40 58, 44 46, 44 46" fill="#F472B6" stroke="#E11D48" strokeWidth="2" />
          </svg>
        </div>
      );
    }

    if (type === 'male_robot') {
      return (
        <div className="w-full h-full rounded-full bg-gradient-to-b from-sky-50 to-indigo-100 border-2 border-sky-300 text-indigo-600 flex items-center justify-center p-1.5 overflow-hidden">
          <svg className="w-full h-full" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="32" cy="10" r="4" fill="#3B82F6" />
            <rect x="30" y="14" width="4" height="6" fill="#60A5FA" rx="1" />
            <rect x="10" y="27" width="6" height="10" rx="2" fill="#3B82F6" />
            <rect x="48" y="27" width="6" height="10" rx="2" fill="#3B82F6" />
            <rect x="14" y="18" width="36" height="28" rx="8" fill="#FFFFFF" stroke="#2563EB" strokeWidth="3" />
            <rect x="20" y="24" width="24" height="10" rx="5" fill="#1E293B" />
            <circle cx="26" cy="29" r="3" fill="#38BDF8" />
            <circle cx="38" cy="29" r="3" fill="#38BDF8" />
            <circle cx="27" cy="28" r="1" fill="#FFFFFF" />
            <circle cx="39" cy="28" r="1" fill="#FFFFFF" />
            <path d="M26 38 H38" stroke="#2563EB" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M29 36 V40 M32 36 V40 M35 36 V40" stroke="#93C5FD" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M18 46 C18 46, 23 58, 32 58 C41 58, 46 46, 46 46" fill="#3B82F6" stroke="#1D4ED8" strokeWidth="2" />
          </svg>
        </div>
      );
    }

    if (type === 'man') {
      return (
        <div className="w-full h-full rounded-full bg-white text-indigo-700 flex items-center justify-center">
          <svg className="w-3/5 h-3/5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" fill="rgba(99, 102, 241, 0.2)" />
          </svg>
        </div>
      );
    }

    if (type === 'woman') {
      return (
        <div className="w-full h-full rounded-full bg-white text-rose-600 flex items-center justify-center">
          <svg className="w-3/5 h-3/5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M5 21v-2a4 4 0 0 1 3-3.87" />
            <circle cx="12" cy="8" r="4" fill="rgba(244, 63, 94, 0.2)" />
            <path d="M8 12c1 2 2.5 3 4 3s3-1 4-3" />
          </svg>
        </div>
      );
    }

    if (type === 'student') {
      return (
        <div className="w-full h-full rounded-full bg-white text-emerald-800 flex items-center justify-center">
          <span className="text-xl md:text-2xl">🎓</span>
        </div>
      );
    }

    if (type === 'astronaut') {
      return (
        <div className="w-full h-full rounded-full bg-white flex items-center justify-center p-1.5 overflow-hidden">
          <img 
            src={voyagerRobot} 
            alt="Voyager Robot" 
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={(e) => {
              const target = e.currentTarget;
              if (!target.src.includes('lh3.googleusercontent.com')) {
                target.src = 'https://lh3.googleusercontent.com/d/1uCm4fqE6Qfxg1lm1FsCbo35fVQcI_E5k';
              } else if (!target.src.includes('voyager_robot')) {
                target.src = voyagerRobot;
              }
            }}
            className="w-full h-full object-contain" 
          />
        </div>
      );
    }

    // Default neutral outline user icon
    return (
      <div className="w-full h-full rounded-full bg-[#102244] text-slate-300 flex items-center justify-center border-2 border-slate-400/40 shadow-inner hover:border-amber-400/80 transition-colors p-2">
        <User className="w-3/5 h-3/5 text-slate-300 hover:text-amber-300 transition-colors" strokeWidth={1.8} />
      </div>
    );
  };

  const triggerAutoExplanation = (tab: 'welcome' | 'level' | 'lessons' | 'progress' | 'achievements' | 'streak') => {
    let prompt = '';
    const noTutoringRule = 'DIRECTIVA MANDATORIA DE ROL: Tu función aquí NO es enseñar inglés, ni dar una clase, ni iniciar práctica conversacional en inglés. Tu único rol es brindar soporte al usuario para comprender las métricas y estadísticas de su perfil, explicar el significado de sus indicadores de progreso y responder preguntas sobre cómo o qué hacer para mejorar, de forma clara, directa y servicial en español, sin impartir una lección de idioma.';
    if (tab === 'welcome') {
      prompt = `[AUTO_SYSTEM: El usuario ha ingresado a la subsección de 'BIENVENIDO' de su Perfil. Explícale brevemente en español qué información puede gestionar aquí (progreso general, metas, ruta diaria y historial de clases). ${noTutoringRule}]`;
    } else if (tab === 'level') {
      prompt = `[AUTO_SYSTEM: El usuario ha ingresado a la subsección de 'TU NIVEL' de su Perfil. Explícale brevemente en español lo que significan sus puntuaciones de Gramática (${grammarScore}%) y Pronunciación (${pronunciationScore}%) y su nivel estimado (${user?.levelEstimate || 'Intermedio'}). ${noTutoringRule}]`;
    } else if (tab === 'lessons') {
      prompt = `[AUTO_SYSTEM: El usuario ha ingresado a la subsección de 'LECCIONES' de su Perfil. Explícale en español que aquí puede ver su mapa de aprendizaje interactivo del día 1 en adelante y su estado completado. ${noTutoringRule}]`;
    } else if (tab === 'progress') {
      prompt = `[AUTO_SYSTEM: El usuario ha ingresado a la subsección de 'PROGRESO' de su Perfil. Explícale brevemente en español lo que significan sus palabras aprendidas (${learnedWordsCount}) y sus patrones de acento. ${noTutoringRule}]`;
    } else if (tab === 'achievements') {
      prompt = `[AUTO_SYSTEM: El usuario ha ingresado a la subsección de 'LOGROS / ACHIEVEMENTS' de su Perfil. Explícale en español que aquí puede ver sus insignias ganadas por racha, vocabulario, fonética y lecciones completadas para motivar su avance. ${noTutoringRule}]`;
    } else if (tab === 'streak') {
      prompt = `[AUTO_SYSTEM: El usuario ha ingresado a la subsección de 'RACHA DIARIA / DAILY STREAK' de su Perfil. Explícale en español que aquí puede ver su contador de días consecutivos practicando inglés, marcar su ingreso de hoy y ver su calendario semanal. ${noTutoringRule}]`;
    }
    if (prompt) {
      onAskVoyager(prompt);
    }
  };

  const triggerStudentOralReport = () => {
    const studentName = user?.name || (user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Federico Sandoval');
    const level = user?.englishLevel || user?.cefrLevel || user?.levelEstimate || 'Intermedio';
    const studyHours = user?.timePerWeek || '5 hr/wk';
    const goal = user?.learningGoal || user?.goal || 'Travel & Daily Conversation';
    const interests = user?.interests || 'Viajes, tecnología, música';
    
    const pron = scores?.pronunciation ?? (user?.scores?.pronunciation || 82);
    const flu = scores?.naturalness ?? (user?.scores?.naturalness || 74);
    const vocab = scores?.vocabulary ?? (user?.scores?.vocabulary || 88);
    const conf = scores?.confidence ?? (user?.scores?.confidence || 68);

    const reportPrompt = `[INSTRUCCIÓN DE SISTEMA MANDATORIA: INFORME ORAL Y RESUMEN DE PROGRESO DE ESTUDIANTE]
El estudiante ${studentName} ha solicitado su informe de progreso.
Habla en voz alta con tu voz natural de Voyager para darle un informe oral breve, claro y directo (de 20 a 30 segundos) en español explicando su estado y datos reales.

INFORMACIÓN REAL DEL PERFIL DEL ESTUDIANTE:
- Nombre: ${studentName}
- Nivel de inglés: ${level}
- Tiempo de estudio dedicado: ${studyHours}
- Meta de aprendizaje: ${goal}
- Intereses: ${interests}
- Puntuaciones actuales de Análisis de Conversación:
  • Pronunciación: ${pron}%
  • Fluidez: ${flu}%
  • Vocabulario: ${vocab}%
  • Confianza: ${conf}%

REGLAS STRICTAS E INQUEBRANTABLES PARA ESTA SECCIÓN:
1. PROHIBIDO DAR CLASES O ENSEÑAR INGLÉS: En este espacio está ESTRICTAMENTE PROHIBIDO dar clases de inglés, enseñar gramática, proponer ejercicios o intentar hacer prácticas conversacionales en inglés. Las prácticas van en otras partes de la app, NO AQUÍ.
2. PROPÓSITO EXCLUSIVO: Este espacio es ÚNICAMENTE para explicar cómo va el estudiante según sus datos.
3. RESUMEN CLARO Y CORTO: Usa tu voz para dar un resumen corto y claro de su progreso en español (por ejemplo, destaca su fortaleza en vocabulario del ${vocab}% y aconseja enfocar práctica en aumentar su confianza del ${conf}% o fluidez del ${flu}%).
4. HONESTIDAD TOTAL SOBRE DATOS HISTÓRICOS: Si no hay suficientes datos históricos acumulados para evaluar tendencias a largo plazo, dilo con total honestidad. Explica que esta puntuación es su evaluación base inicial y que el sistema registrará sus cambios según continúe sus lecciones.
5. PREGUNTAS DE SEGUIMIENTO: Si el usuario te hace preguntas, responde únicamente enfocándote en explicar sus datos de progreso o estadísticas en español, sin intentar enseñarle ni hacer prácticas de inglés.`;

    if (typeof onAskVoyager === 'function') {
      onAskVoyager(reportPrompt);
    }
  };

  // Load user from storage on mount
  useEffect(() => {
    // Check Firebase auth state and sync with Firestore
    const unsubscribe = auth.onAuthStateChanged(async (fbUser) => {
      if (fbUser) {
        try {
          const synced = await syncOrMigrateUserOnAuth(fbUser);
          const localCache = getLocalProfileCache() || {};
          const isBaseAdmin = fbUser.email === 'theorangesnowman@gmail.com';
          const baseProfile = isBaseAdmin ? adminUser : guestUser;
          const mergedData = { ...baseProfile, ...localCache, ...synced };
          if (isBaseAdmin) {
            mergedData.country = (mergedData.country && mergedData.country !== 'No especificado' && mergedData.country !== 'Not specified') ? mergedData.country : 'Guatemala';
            mergedData.age = mergedData.age ?? 63;
          }
          const names = sanitizeUserProfileNames({
            ...mergedData,
            name: mergedData.name || fbUser.displayName || (isBaseAdmin ? 'Federico Sandoval' : 'Estudiante')
          } as any);
          const newUser: UserProfile = {
            ...mergedData,
            name: names.fullName || fbUser.displayName || (isBaseAdmin ? 'Federico Sandoval' : 'Estudiante'),
            firstName: names.firstName || (isBaseAdmin ? 'Federico' : 'Estudiante'),
            lastName: names.lastName || (isBaseAdmin ? 'Sandoval' : ''),
            country: (mergedData.country && mergedData.country !== 'No especificado' && mergedData.country !== 'Not specified') ? mergedData.country : (isBaseAdmin ? 'Guatemala' : 'Guatemala'),
            age: mergedData.age ?? (isBaseAdmin ? 63 : undefined),
            email: fbUser.email || mergedData.email || '',
            provider: (fbUser.providerData?.[0]?.providerId === 'google.com' ? 'Google' : (mergedData.provider || 'Email')) as any,
            plan: (synced?.plan && String(synced.plan).trim())
              ? normalizeMembershipPlan(synced.plan)
              : (localCache?.plan && String(localCache.plan).trim())
                ? normalizeMembershipPlan(localCache.plan)
                : (isBaseAdmin ? 'PRO' : 'FREE'),
            avatarUrl: fbUser?.photoURL || mergedData?.photoURL || mergedData?.avatarUrl || (typeof window !== 'undefined' ? localStorage.getItem('voyager_admin_photo_url') : undefined) || undefined,
            avatarType: (fbUser?.photoURL || mergedData?.photoURL || mergedData?.avatarUrl) ? 'custom' : ((mergedData?.avatarType as any) || 'user')
          };
          try {
            const rawStored = localStorage.getItem('voyager_user_account');
            const parsedStored = rawStored ? JSON.parse(rawStored) : {};
            if (parsedStored?.plan !== newUser.plan) {
              localStorage.setItem('voyager_user_account', JSON.stringify({ ...parsedStored, ...newUser, plan: newUser.plan }));
              window.dispatchEvent(new Event('voyager_profile_updated'));
            }
          } catch (e) {}
          setUser(prev => {
            if (
              prev.name === newUser.name &&
              prev.firstName === newUser.firstName &&
              prev.lastName === newUser.lastName &&
              prev.email === newUser.email &&
              prev.avatarUrl === newUser.avatarUrl &&
              prev.avatarType === newUser.avatarType &&
              prev.country === newUser.country &&
              prev.age === newUser.age &&
              prev.plan === newUser.plan
            ) {
              return prev;
            }
            return newUser;
          });
        } catch (err) {
          console.error('Error syncing user on auth state change:', err);
        }
      } else {
        try {
          localStorage.removeItem('voyager_admin_photo_url');
          localStorage.removeItem('voyager_admin_logged_in');
          localStorage.removeItem('voyager_user_account');
        } catch (e) {}
        setUser(guestUser);
      }
    });

    return () => unsubscribe();
  }, []);

  const saveUser = (updated: UserProfile) => {
    const names = sanitizeUserProfileNames(updated);
    const cleanedUser: UserProfile = {
      ...updated,
      name: names.fullName,
      firstName: names.firstName,
      lastName: names.lastName
    };
    setUser(cleanedUser);
    setLocalProfileCache(cleanedUser);
    try {
      localStorage.setItem('voyager_user_account', JSON.stringify(cleanedUser));
      window.dispatchEvent(new Event('voyager_profile_updated'));
    } catch (e) {}
    saveUserProfile(auth.currentUser?.uid || '', cleanedUser);
  };

  const handleLogout = async () => {
    try {
      await logout();
      localStorage.removeItem('voyager_admin_photo_url');
      localStorage.removeItem('voyager_admin_logged_in');
      localStorage.removeItem('voyager_user_account');
    } catch (e) {}
    if (onLogout) onLogout();
    setUser(guestUser);
  };

  const handleUpdateProfile = () => {
    if (!user) return;
    const numAge = typeof editAge === 'number' ? editAge : parseInt(String(editAge), 10);
    const names = sanitizeUserProfileNames({
      name: `${editFirstName} ${editLastName}`,
      firstName: editFirstName,
      lastName: editLastName
    });
    const updated: UserProfile = {
      ...user,
      name: names.fullName,
      firstName: names.firstName,
      lastName: names.lastName,
      email: editEmail.trim() || user.email || 'theorangesnowman@gmail.com',
      phone: formatPhoneNumber(editPhone.trim()),
      city: editCity.trim(),
      category: editCategory.trim() || user.category || (selectedLang === 'EN' ? 'Student' : 'Estudiante'),
      country: editCountry.trim() || user.country || 'Guatemala',
      age: calculateAgeFromDate(editBirthDate),
      birthDate: editBirthDate,
      levelEstimate: selectedLevel,
      education: editEducation.trim() || user.education || (selectedLang === 'EN' ? 'University' : 'Universidad'),
      goal: editInterests.split(',')[0]?.trim() || selectedGoal || user.goal || 'Travel & Daily Conversation',
      timePerWeek: formatStudyTimeCompact(editTimePerWeek),
      interests: editInterests.trim() || user.interests || (selectedLang === 'EN' ? 'Travel, technology, music' : 'Viajes, tecnología, música'),
      plan: editPlan
    };
    saveUser(updated);
    setIsEditingProfile(false);
    setSaveNotification(selectedLang === 'EN' ? '✓ Onboarding responses saved successfully!' : '✓ ¡Respuestas de registro guardadas exitosamente!');
    setTimeout(() => {
      setSaveNotification(null);
    }, 4000);
  };

  const toggleDayCompleted = (dayNum: number) => {
    if (!user) return;
    let newCompleted = [...user.completedDays];
    if (newCompleted.includes(dayNum)) {
      newCompleted = newCompleted.filter(d => d !== dayNum);
    } else {
      newCompleted.push(dayNum);
    }
    saveUser({
      ...user,
      completedDays: newCompleted
    });
  };

  // Logged-in screen (Profile Dashboard + Learning Roadmap + Live Lessons)
  const savedAccountForAdmin = typeof window !== 'undefined' ? localStorage.getItem('voyager_user_account') : null;
  let isAdminUser = false;
  let adminName = 'Federico Sandoval';
  if (savedAccountForAdmin) {
    try {
      const parsed = JSON.parse(savedAccountForAdmin);
      if (parsed?.isAdmin || parsed?.email?.toLowerCase() === 'theorangesnowman@gmail.com') {
        isAdminUser = true;
        adminName = parsed?.name || 'Federico Sandoval';
      }
    } catch (e) {}
  }

  const isSuperAdmin = Boolean(
    isAdminUser ||
    (user as any)?.isAdmin ||
    user?.email?.toLowerCase() === 'theorangesnowman@gmail.com' ||
    auth.currentUser?.email?.toLowerCase() === 'theorangesnowman@gmail.com' ||
    (typeof window !== 'undefined' && localStorage.getItem('voyager_admin_logged_in') === 'true')
  );

  const switchMembershipPlanDirect = (targetPlan: 'FREE' | 'BASIC' | 'PRO') => {
    const previousPlan = normalizeMembershipPlan(user.plan);
    const nextPlan = normalizeMembershipPlan(targetPlan);
    if (typeof window !== 'undefined') {
      localStorage.setItem('voyager_plan_explicitly_set', 'v2');
    }
    saveUser({ ...user, plan: nextPlan });
    emitVoyagerEcosystemEvent({
      kind: 'plan_changed',
      sourceCard: 'payments_membership',
      plan: nextPlan,
      previousPlan,
      summaryEn: `Student switched membership plan from ${getMembershipPlanSpec(previousPlan).labelEn} to ${getMembershipPlanSpec(nextPlan).labelEn} (${getMembershipPlanSpec(nextPlan).monthlyVoyagerHours}h/mo Voyager access, up to ${getMembershipPlanSpec(nextPlan).maxActiveVoyagerLessons} personalized lessons).`,
      summaryEs: `El estudiante cambió su plan de membresía de ${getMembershipPlanSpec(previousPlan).labelEs} a ${getMembershipPlanSpec(nextPlan).labelEs} (${getMembershipPlanSpec(nextPlan).monthlyVoyagerHours}h/mes con Voyager, hasta ${getMembershipPlanSpec(nextPlan).maxActiveVoyagerLessons} lecciones personalizadas).`,
    });
  };

  return (
    <div className={`flex-1 flex flex-col ${isDarkMode ? 'bg-[#0B1832] text-slate-100' : 'bg-white text-[#231d17]'} h-full overflow-hidden animate-fade-in font-sans`}>
      
      {/* Scrollable content area */}
      <div className="flex-1 overflow-y-auto px-0 pt-0.5 pb-0 flex flex-col gap-2 min-h-0 no-scrollbar">

        {/* SCROLLABLE STUDENT JOURNEY & ROADMAP */}
        
        {/* THE MAIN WELCOME STATEMENT CARD FOR PROFILE */}
        <div className="space-y-1 text-left flex flex-col flex-shrink-0 p-0">

        {/* MAIN PROFILE DETAILS CONTAINER */}
        <div className="space-y-1 text-left flex flex-col flex-shrink-0">

          {/* Tab Body Content */}
          <div className="pt-0">
            {activeSubTab === 'welcome' && (
              <div className="animate-fade-in py-0 space-y-4" style={{ containerType: 'inline-size' }}>

                <div id="voyager-profile-index-card" className="w-full min-w-0 pt-2 space-y-1 scroll-mt-4">
                  <div className="text-left">
                    <h3 className={`text-sm sm:text-[15.5px] font-bold tracking-wider ${isDarkMode ? 'text-slate-100' : 'text-neutral-900'} font-sans uppercase text-left`}>
                      <button
                        type="button"
                        onClick={() => handleExplainIndexCard('personal')}
                        title={selectedLang === 'EN' ? 'Click to hear Voyager explain Personal Information' : 'Haz clic para escuchar a Voyager explicar Información Personal'}
                        aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain Personal Information' : 'Haz clic para escuchar a Voyager explicar Información Personal'}
                        className={`group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none ${
                          explainingSection === 'personal' ? 'text-blue-600' : ''
                        }`}
                      >
                        <Volume2
                          className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 ${
                            explainingSection === 'personal' ? 'text-blue-600 animate-pulse' : 'text-current'
                          }`}
                        />
                        <span>{selectedLang === 'EN' ? 'Personal Information' : 'Información Personal'}</span>
                      </button>
                    </h3>
                    <p className={`mt-1 text-[12pt] font-semibold not-italic ${isDarkMode ? 'text-slate-300' : 'text-neutral-700'} font-sans leading-relaxed text-left`}>
                      {selectedLang === 'EN'
                        ? 'Review and update your personal details, interests, and weekly study time.'
                        : 'Consulta y actualiza tus datos personales, intereses y tiempo de estudio semanal.'}
                    </p>
                  </div>

                  {/* VINTAGE INDEX-CARD TABS FOR STUDENT PROFILE */}
                  <div className="w-full min-w-0 pt-[1.5em]">
                  <div className="w-full flex items-end relative pt-2 px-[14px] sm:px-[15px] z-10 overflow-x-auto sm:overflow-visible max-w-full">
                    <div className="flex items-end gap-1 sm:gap-2 relative max-w-full">
                      {[
                        { id: 'personal' as const, label: selectedLang === 'EN' ? 'Details' : 'Datos', subLabel: undefined, subLabelBold: false },
                        { id: 'interests' as const, label: selectedLang === 'EN' ? 'Interests' : 'Intereses', subLabel: undefined, subLabelBold: false },
                        {
                          id: 'time' as const,
                          label: selectedLang === 'EN' ? 'Time Analysis' : 'Análisis de tiempo',
                          subLabel: undefined,
                          subLabelBold: false,
                        },
                        {
                          id: 'availability' as const,
                          label: selectedLang === 'EN' ? 'Availability' : 'Disponibilidad',
                          subLabel: selectedLang === 'EN'
                            ? `${weeklyStudyProgress.targetHours} ${weeklyStudyProgress.targetHours === 1 ? 'hr/wk' : 'hrs/wk'}`
                            : `${weeklyStudyProgress.targetHours} ${weeklyStudyProgress.targetHours === 1 ? 'hr/sem' : 'hrs/sem'}`,
                          subLabelBold: false,
                        },
                      ].map((tab, idx) => {
                        const isActive = activeProfileTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveProfileTab(tab.id)}
                            className={`group relative h-[52px] sm:h-[58px] px-2.5 sm:px-3 md:px-3.5 min-w-0 flex-initial flex flex-col items-center pt-3 sm:pt-3.5 pb-1.5 sm:pb-2 justify-start cursor-pointer transition-colors ${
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

                            {/* Tab Label: Shared baseline across all tabs so subtitles like PRO hang cleanly below */}
                            <div className="inline-flex flex-col items-center justify-start max-w-full px-0.5 leading-tight">
                              <span className={`text-[14px] sm:text-[15.5px] md:text-[16.5px] font-semibold leading-none text-center whitespace-nowrap ${
                                isActive ? 'text-[#1F1A14]' : 'text-[#221D17] group-hover:text-black'
                              }`}>
                                {tab.label}
                              </span>
                              {tab.subLabel && (
                                <span className={`text-[9.25pt] sm:text-[9.75pt] ${tab.subLabelBold ? 'font-semibold' : 'font-normal'} tracking-wide leading-none mt-1 text-center whitespace-nowrap [font-variant-numeric:lining-nums_tabular-nums] text-black`}>
                                  {tab.subLabel}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Main IndexCard Body with Minimum Height & Vertical Centering */}
                  <div className="bg-[var(--index-card-bg)] rounded-b-[24px] sm:rounded-b-[28px] rounded-t-[14px] sm:rounded-t-[18px] p-4 sm:p-6 md:p-7 shadow-xs relative z-0 text-neutral-900 min-h-[230px] sm:min-h-[260px] flex flex-col justify-center transition-colors duration-500 ease-out">
                    
                    {/* TAB 1: INFORMACIÓN PERSONAL — Vintage Americana Engraved Voyager Student Profile */}
                    {activeProfileTab === 'personal' && (() => {
                      const rawDisplayName = (user.name || (user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Federico Sandoval'))
                        .toLowerCase()
                        .split(' ')
                        .filter(Boolean)
                        .map(w => w.charAt(0).toUpperCase() + w.slice(1))
                        .join(' ');

                      const nameTokens = rawDisplayName
                        .normalize('NFD')
                        .replace(/[\u0300-\u036f]/g, '')
                        .toUpperCase()
                        .replace(/[^A-Z\s]/g, '')
                        .trim()
                        .split(/\s+/)
                        .filter(Boolean);
                      const mrzSurname = (nameTokens.length > 1 ? nameTokens[nameTokens.length - 1] : nameTokens[0] || 'STUDENT').slice(0, 20);
                      const mrzGiven = (nameTokens.length > 1 ? nameTokens.slice(0, -1).join('<') : 'STUDENT').slice(0, 20);

                      const rawCountry = (!user.country || user.country === 'No especificado' || user.country === 'Not specified') ? 'Guatemala' : user.country;
                      const normalizedCountry = rawCountry.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
                      const countryIsoMap: Record<string, string> = {
                        GUATEMALA: 'GTM',
                        MEXICO: 'MEX',
                        COLOMBIA: 'COL',
                        'EL SALVADOR': 'SLV',
                        HONDURAS: 'HND',
                        NICARAGUA: 'NIC',
                        'COSTA RICA': 'CRI',
                        PANAMA: 'PAN',
                        'UNITED STATES': 'USA',
                        'ESTADOS UNIDOS': 'USA',
                        USA: 'USA',
                        ARGENTINA: 'ARG',
                        PERU: 'PER',
                        CHILE: 'CHL',
                        ECUADOR: 'ECU',
                        VENEZUELA: 'VEN',
                        SPAIN: 'ESP',
                        ESPANA: 'ESP',
                        'REPUBLICA DOMINICANA': 'DOM',
                        'DOMINICAN REPUBLIC': 'DOM',
                        'PUERTO RICO': 'PRI',
                        BRAZIL: 'BRA',
                        BRASIL: 'BRA',
                        CANADA: 'CAN',
                      };
                      const mrzCountryCode = countryIsoMap[normalizedCountry] || normalizedCountry.replace(/[^A-Z]/g, '').slice(0, 3).padEnd(3, 'X');

                      const rawStudentId = user.studentId || 'STU-001';
                      const mrzIdCompact = rawStudentId.toUpperCase().replace(/[^A-Z0-9]/g, '');
                      const mrzCertLevels = reachedCertificates.length > 0
                        ? reachedCertificates.map((c) => c.level).join('<<')
                        : 'STUDENT';

                      const cachedProfileForMrz = getLocalProfileCache();
                      const rawJoinDate =
                        user.createdAt ||
                        cachedProfileForMrz?.createdAt ||
                        auth.currentUser?.metadata?.creationTime ||
                        '2026-01-15';
                      const parsedJoinDate = new Date(rawJoinDate);
                      const mrzJoinDate = !Number.isNaN(parsedJoinDate.getTime())
                        ? `${parsedJoinDate.getFullYear()}${String(parsedJoinDate.getMonth() + 1).padStart(2, '0')}${String(parsedJoinDate.getDate()).padStart(2, '0')}`
                        : '20260115';

                      // Generated strictly from existing Voyager student data (no fictional IDs or immigration codes),
                      // framed with balanced leading and trailing '<' chevrons extending evenly across the full card width.
                      const mrzLine1 = `<<<<<<<<<<<<VOYAGER<<${mrzSurname}<<${mrzGiven}<<${mrzJoinDate}`.padEnd(110, '<');
                      const mrzLine2 = `<<<<<<<<<<<<${mrzIdCompact}<<${mrzCountryCode}<<${mrzCertLevels}<<VOYAGER`.padEnd(110, '<');

                      return (
                      <div className="w-full text-left animate-fade-in my-auto">
                      <div className="relative w-full rounded-2xl overflow-hidden bg-white shadow-[0_2px_12px_rgba(13,30,74,0.06)]">
                        {/* Close-Up Statue of Liberty Watermark Bleeding Off Right Edge */}
                        <StudentProfileGuillocheBg />

                        {/* Circled Edit Pencil Button — Upper Right */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsEditingProfile(prev => !prev);
                          }}
                          className={`absolute top-4 right-4 sm:top-5 sm:right-5 z-20 w-8 h-8 rounded-full border-[1.5px] flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 ${
                            isEditingProfile
                              ? 'bg-blue-600 border-blue-600 text-white hover:bg-blue-700'
                              : 'bg-white/95 border-black text-black hover:bg-blue-600 hover:border-blue-600 hover:text-white'
                          }`}
                          title={isEditingProfile ? (selectedLang === 'EN' ? 'Cancel editing' : 'Cancelar edición') : (selectedLang === 'EN' ? 'Edit Personal Details' : 'Editar Datos Personales')}
                          aria-label={isEditingProfile ? (selectedLang === 'EN' ? 'Cancel editing' : 'Cancelar edición') : (selectedLang === 'EN' ? 'Edit Personal Details' : 'Editar Datos Personales')}
                        >
                          <Pencil className="w-[14px] h-[14px] text-current stroke-[2.1] group-hover:scale-110 transition-all" />
                        </button>

                        {/* Foreground Content Area — Cropped Cleanly Top & Bottom */}
                        <div className="relative z-10 pt-5 sm:pt-6 pb-0">
                          {isEditingProfile ? (
                            <div className="px-4 sm:px-6 sm:pr-[104px] md:pr-[120px] pb-5 sm:pb-6">
                              <div className="flex items-center gap-2 mb-3 pr-10">
                                <h3 className="font-bold text-black text-[15px] sm:text-[16.5px] tracking-normal leading-tight font-sans">
                                  {selectedLang === 'EN' ? 'Edit Personal Details' : 'Edita tus datos personales'}
                                </h3>
                              </div>

                              {saveNotification && (
                                <div className="mb-3 p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 font-normal rounded-xl text-xs sm:text-sm flex items-center gap-2">
                                  <Check className="w-4 h-4 text-emerald-600 stroke-[2.5]" />
                                  <span>{saveNotification}</span>
                                </div>
                              )}

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-3">
                                <div>
                                  <label className="block text-[10px] font-bold text-black tracking-wider uppercase mb-1 whitespace-nowrap">
                                    {selectedLang === 'EN' ? 'First Name' : 'Nombre'}
                                  </label>
                                  <input
                                    type="text"
                                    value={editFirstName}
                                    onChange={(e) => setEditFirstName(e.target.value)}
                                    className="w-full h-[30px] px-3 py-0.5 bg-white/95 border border-neutral-300 rounded-lg font-medium text-black focus:outline-none focus:border-black text-xs sm:text-[12.5px]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-black tracking-wider uppercase mb-1 whitespace-nowrap">
                                    {selectedLang === 'EN' ? 'Last Name' : 'Apellido'}
                                  </label>
                                  <input
                                    type="text"
                                    value={editLastName}
                                    onChange={(e) => setEditLastName(e.target.value)}
                                    className="w-full h-[30px] px-3 py-0.5 bg-white/95 border border-neutral-300 rounded-lg font-medium text-black focus:outline-none focus:border-black text-xs sm:text-[12.5px]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-black tracking-wider uppercase mb-1 whitespace-nowrap">
                                    {selectedLang === 'EN' ? 'Country' : 'País'}
                                  </label>
                                  <input
                                    type="text"
                                    value={editCountry}
                                    onChange={(e) => setEditCountry(e.target.value)}
                                    className="w-full h-[30px] px-3 py-0.5 bg-white/95 border border-neutral-300 rounded-lg font-medium text-black focus:outline-none focus:border-black text-xs sm:text-[12.5px]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-black tracking-wider uppercase mb-1 whitespace-nowrap">
                                    {selectedLang === 'EN' ? 'English Level' : 'Nivel de Inglés'}
                                  </label>
                                  <select
                                    value={selectedLevel}
                                    onChange={(e) => setSelectedLevel(e.target.value)}
                                    className="w-full h-[30px] px-2.5 py-0.5 bg-white/95 border border-neutral-300 rounded-lg font-medium text-black focus:outline-none focus:border-black text-xs sm:text-[12.5px] cursor-pointer"
                                  >
                                    <option value="Medium">{selectedLang === 'EN' ? 'Medium (B1-B2)' : 'Medio (B1-B2)'}</option>
                                    <option value="Beginner">{selectedLang === 'EN' ? 'Beginner (A1-A2)' : 'Principiante (A1-A2)'}</option>
                                    <option value="Advanced">{selectedLang === 'EN' ? 'Advanced (C1-C2)' : 'Avanzado (C1-C2)'}</option>
                                    <option value="Not Sure">{selectedLang === 'EN' ? 'Not Sure' : 'No estoy seguro'}</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-black tracking-wider uppercase mb-1 whitespace-nowrap">
                                    {selectedLang === 'EN' ? 'Education Level' : 'Nivel de Educación'}
                                  </label>
                                  <select
                                    value={editEducation}
                                    onChange={(e) => setEditEducation(e.target.value)}
                                    className="w-full h-[30px] px-2.5 py-0.5 bg-white/95 border border-neutral-300 rounded-lg font-medium text-black focus:outline-none focus:border-black text-xs sm:text-[12.5px] cursor-pointer"
                                  >
                                    <option value="Universidad">{selectedLang === 'EN' ? 'University' : 'Universidad'}</option>
                                    <option value="Secundaria">{selectedLang === 'EN' ? 'Secondary / High School' : 'Secundaria'}</option>
                                    <option value="Posgrado">{selectedLang === 'EN' ? 'Postgraduate' : 'Posgrado'}</option>
                                    <option value="Autodidacta">{selectedLang === 'EN' ? 'Self-Taught' : 'Autodidacta'}</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-black tracking-wider uppercase mb-1 whitespace-nowrap">
                                    {selectedLang === 'EN' ? 'Phone (Optional)' : 'Teléfono (Opcional)'}
                                  </label>
                                  <input
                                    type="tel"
                                    value={editPhone}
                                    onChange={(e) => setEditPhone(e.target.value)}
                                    className="w-full h-[30px] px-3 py-0.5 bg-white/95 border border-neutral-300 rounded-lg font-medium text-black focus:outline-none focus:border-black text-xs sm:text-[12.5px]"
                                  />
                                </div>
                                <div className="col-span-full">
                                  <label className="block text-[10px] font-bold text-black tracking-wider uppercase mb-1 whitespace-nowrap">
                                    {selectedLang === 'EN' ? 'Email Address' : 'Correo Electrónico'}
                                  </label>
                                  <input
                                    type="email"
                                    value={editEmail}
                                    onChange={(e) => setEditEmail(e.target.value)}
                                    className="w-full h-[30px] px-3 py-0.5 bg-white/95 border border-neutral-300 rounded-lg font-medium text-black focus:outline-none focus:border-black text-xs sm:text-[12.5px]"
                                  />
                                </div>
                              </div>

                              <div className="flex justify-start pt-3 mt-1">
                                <button
                                  type="button"
                                  onClick={handleUpdateProfile}
                                  className="px-7 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-full text-xs sm:text-[11.5px] transition-colors duration-200 cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 shadow-xs outline-none focus:outline-none"
                                >
                                  <span>{selectedLang === 'EN' ? 'Save' : 'Guardar'}</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              {/* Upper Section: Original Circular Photograph (Left) + All-Black Non-Breaking Student Information */}
                              <div className="px-4 sm:px-6 pt-5 sm:pt-6 pb-10 sm:pb-12 flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-5 sm:pr-[96px] md:pr-[112px]">
                                {/* Original Student Profile Photograph in Existing Circular Format */}
                                <div className="flex flex-col items-center justify-start shrink-0">
                                  <div className="relative group w-[140px] h-[140px] sm:w-[150px] sm:h-[150px] aspect-square shrink-0">
                                    <input
                                      ref={photoInputRef}
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                          const reader = new FileReader();
                                          reader.onload = () => {
                                            if (typeof reader.result === 'string') {
                                              setPendingPhotoPreview(reader.result);
                                              setIsPhotoEditActive(true);
                                            }
                                          };
                                          reader.readAsDataURL(file);
                                        }
                                      }}
                                    />

                                    {(() => {
                                      const isInvitedGuest =
                                        isAuthenticated !== undefined
                                          ? !isAuthenticated
                                          : !auth.currentUser &&
                                            (user.provider === 'Guest' ||
                                              user.name === 'Estudiante Invitado' ||
                                              user.name === 'Guest Learner');

                                      if (isInvitedGuest && !pendingPhotoPreview) {
                                        return (
                                          <button
                                            type="button"
                                            onClick={async (e) => {
                                              e.stopPropagation();
                                              if (onGoogleLogin) {
                                                onGoogleLogin();
                                              } else {
                                                try {
                                                  await googleSignIn();
                                                } catch (err) {
                                                  console.warn('Google sign-in cancelled or failed:', err);
                                                }
                                              }
                                            }}
                                            className="w-full h-full rounded-full bg-white border-[3px] border-neutral-200/90 hover:border-blue-600 shadow-[0_3px_14px_rgba(0,0,0,0.10)] cursor-pointer overflow-hidden flex items-center justify-center p-6 sm:p-7 transition-all duration-200 hover:scale-[1.03] active:scale-95 outline-none focus:outline-none"
                                            title={selectedLang === 'EN' ? 'Sign in with Google' : 'Iniciar sesión con Google'}
                                            aria-label={selectedLang === 'EN' ? 'Sign in with Google' : 'Iniciar sesión con Google'}
                                          >
                                            <img
                                              src="/assets/aistudio/image_71a5cf72.png"
                                              alt={selectedLang === 'EN' ? 'Sign in with Google' : 'Iniciar sesión con Google'}
                                              className="w-full h-full object-contain select-none"
                                              draggable={false}
                                            />
                                          </button>
                                        );
                                      }

                                      return (
                                        <div
                                          onClick={() => {
                                            setIsPhotoEditActive(prev => !prev);
                                          }}
                                          className="w-full h-full rounded-full bg-white border-[3px] border-white shadow-[0_3px_14px_rgba(0,0,0,0.12)] cursor-pointer overflow-hidden flex items-center justify-center transition-all duration-200 active:scale-95 group/avatar relative"
                                          title={selectedLang === 'EN' ? 'Click photo to replace profile picture' : 'Haz clic en la foto para cambiar tu foto de perfil'}
                                        >
                                          {pendingPhotoPreview ? (
                                            <img
                                              src={pendingPhotoPreview}
                                              alt="Preview"
                                              className="w-full h-full object-cover rounded-full"
                                            />
                                          ) : (
                                            renderAvatarContent(user)
                                          )}

                                          <div
                                            className={`absolute inset-0 bg-black/60 backdrop-blur-[1px] rounded-full flex flex-col items-center justify-center transition-opacity duration-200 ${
                                              isPhotoEditActive ? 'opacity-100' : 'opacity-0 group-hover/avatar:opacity-100'
                                            }`}
                                          >
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                photoInputRef.current?.click();
                                              }}
                                              className="p-2.5 rounded-full bg-white/25 hover:bg-white/40 text-white transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                                              title={selectedLang === 'EN' ? 'Upload new photo' : 'Subir nueva foto'}
                                            >
                                              <Camera className="w-6 h-6 text-white stroke-[2]" />
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })()}

                                    {pendingPhotoPreview && (
                                      <div className="absolute -bottom-1 -right-1 flex items-center gap-1.5 z-20">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            const updated: UserProfile = {
                                              ...user,
                                              photoURL: pendingPhotoPreview,
                                              avatarUrl: pendingPhotoPreview
                                            };
                                            setUser(updated);
                                            localStorage.setItem('voyager_student_profile', JSON.stringify(updated));
                                            window.dispatchEvent(new CustomEvent('voyager_profile_updated', { detail: updated }));
                                            setPendingPhotoPreview(null);
                                            setIsPhotoEditActive(false);
                                            if (photoInputRef.current) photoInputRef.current.value = '';
                                          }}
                                          className="w-8 h-8 rounded-full bg-[#059669] hover:bg-[#047857] text-white border-2 border-white shadow-lg flex items-center justify-center cursor-pointer transition-transform hover:scale-110 active:scale-95"
                                          title={selectedLang === 'EN' ? 'Confirm and save photo' : 'Confirmar y guardar foto'}
                                        >
                                          <Check className="w-4 h-4 stroke-[3] text-white" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setPendingPhotoPreview(null);
                                            setIsPhotoEditActive(false);
                                            if (photoInputRef.current) photoInputRef.current.value = '';
                                          }}
                                          className="w-8 h-8 rounded-full bg-neutral-800 hover:bg-neutral-900 text-white border-2 border-white shadow-lg flex items-center justify-center cursor-pointer transition-transform hover:scale-110 active:scale-95"
                                          title={selectedLang === 'EN' ? 'Cancel and discard' : 'Cancelar y descartar'}
                                        >
                                          <X className="w-4 h-4 stroke-[2.5] text-white" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Actual Voyager Student Profile Fields — All-Black Typography, Single-Line Non-Breaking Layout */}
                                <div className="flex-1 min-w-0 w-full grid grid-cols-1 sm:grid-cols-[max-content_max-content] gap-x-6 md:gap-x-8 gap-y-3 pt-0.5">
                                  {/* Row 1: Student | Student ID */}
                                  <div className="min-w-0">
                                    <span className="block text-[10.85px] sm:text-[11.35px] font-bold uppercase tracking-[0.05em] text-black leading-tight mb-0.5 whitespace-nowrap">
                                      {selectedLang === 'EN' ? 'Student' : 'Estudiante'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={triggerStudentOralReport}
                                      className="block font-normal text-black hover:text-blue-600 text-[14.85px] sm:text-[15.85px] leading-snug text-left cursor-pointer transition-colors p-0 bg-transparent border-0 outline-none focus:outline-none whitespace-nowrap"
                                      title={selectedLang === 'EN' ? 'Click to hear Voyager oral progress report' : 'Haz clic para escuchar el informe oral de progreso de Voyager'}
                                    >
                                      {rawDisplayName}
                                    </button>
                                  </div>

                                  <div className="min-w-0">
                                    <span className="block text-[10.85px] sm:text-[11.35px] font-bold uppercase tracking-[0.05em] text-black leading-tight mb-0.5 whitespace-nowrap">
                                      {selectedLang === 'EN' ? 'Student ID' : 'ID de Estudiante'}
                                    </span>
                                    <span className="block font-normal text-black text-[14.85px] sm:text-[15.85px] leading-snug tabular-nums whitespace-nowrap">
                                      {rawStudentId}
                                    </span>
                                  </div>

                                  {/* Row 2: Country | English Level */}
                                  <div className="min-w-0">
                                    <span className="block text-[10.85px] sm:text-[11.35px] font-bold uppercase tracking-[0.05em] text-black leading-tight mb-0.5 whitespace-nowrap">
                                      {selectedLang === 'EN' ? 'Country' : 'País'}
                                    </span>
                                    <span className="block font-normal text-black text-[14.85px] sm:text-[15.85px] leading-snug whitespace-nowrap">
                                      {rawCountry}
                                    </span>
                                  </div>

                                  <div className="min-w-0">
                                    <span className="block text-[10.85px] sm:text-[11.35px] font-bold uppercase tracking-[0.05em] text-black leading-tight mb-0.5 whitespace-nowrap">
                                      {selectedLang === 'EN' ? 'English Level' : 'Nivel de Inglés'}
                                    </span>
                                    <span className="block font-normal text-black text-[14.85px] sm:text-[15.85px] leading-snug whitespace-nowrap">
                                      {getTranslatedLevel(user.levelEstimate || 'Intermediate')}
                                    </span>
                                  </div>

                                  {/* Row 3: Education | Phone */}
                                  <div className="min-w-0">
                                    <span className="block text-[10.85px] sm:text-[11.35px] font-bold uppercase tracking-[0.05em] text-black leading-tight mb-0.5 whitespace-nowrap">
                                      {selectedLang === 'EN' ? 'Education' : 'Educación'}
                                    </span>
                                    <span className="block font-normal text-black text-[14.85px] sm:text-[15.85px] leading-snug whitespace-nowrap">
                                      {getTranslatedEducation(user.education)}
                                    </span>
                                  </div>

                                  <div className="min-w-0">
                                    <span className="block text-[10.85px] sm:text-[11.35px] font-bold uppercase tracking-[0.05em] text-black leading-tight mb-0.5 whitespace-nowrap">
                                      {selectedLang === 'EN' ? 'Phone' : 'Teléfono'}
                                    </span>
                                    <span className="block font-normal text-black text-[14.85px] sm:text-[15.85px] leading-snug tabular-nums whitespace-nowrap">
                                      {formatPhoneNumber(user.phone) || (selectedLang === 'EN' ? 'Not specified' : 'No especificado')}
                                    </span>
                                  </div>

                                  {/* Row 4: Email Address (Full Span, Non-Breaking Single Line) */}
                                  <div className="col-span-full min-w-0 pt-0.5">
                                    <span className="block text-[10.85px] sm:text-[11.35px] font-bold uppercase tracking-[0.05em] text-black leading-tight mb-0.5 whitespace-nowrap">
                                      {selectedLang === 'EN' ? 'Email Address' : 'Correo Electrónico'}
                                    </span>
                                    <span
                                      className="block font-normal text-black text-[14.85px] sm:text-[15.35px] leading-snug whitespace-nowrap"
                                      title={user.email || 'theorangesnowman@gmail.com'}
                                    >
                                      {user.email || 'theorangesnowman@gmail.com'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Light Grey Full-Width Identification Band — Flush With Rounded Bottom Edge of Card */}
                              <div
                                aria-hidden="true"
                                className="w-full bg-[var(--index-card-tab-inactive)] px-4 sm:px-6 py-3 space-y-1 font-mono font-medium text-[10.5px] sm:text-[12px] md:text-[12.5px] leading-[1.4] tracking-[0.13em] text-black overflow-hidden select-none transition-colors duration-500 ease-out"
                              >
                                <div className="w-full overflow-hidden whitespace-nowrap">
                                  {mrzLine1}
                                </div>
                                <div className="w-full overflow-hidden whitespace-nowrap">
                                  {mrzLine2}
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Earned & In-Progress Certification Seals — Placed Directly Below ID Card With No Background Box */}
                      {!isEditingProfile && (() => {
                        const civicsMetrics = CivicsProgressTracker.calculateMasteryMetrics();
                        const civicsStats = CivicsProgressTracker.getOverallStats();
                        const hasCompletedCitizenship =
                          Math.round(civicsMetrics.masteryPercentage || 0) >= 100 ||
                          civicsStats.achievements.includes('completed_all_6_days');

                        const citizenshipProgressPct = hasCompletedCitizenship
                          ? 100
                          : Math.max(0, Math.min(100, Math.round(civicsMetrics.masteryPercentage || 0)));

                        const allProfileSeals: Array<{
                          level: 'A2' | 'B1' | 'B2' | 'C1' | 'CITIZENSHIP';
                          label: string;
                          title: string;
                          sealSrc: string;
                          isEarned: boolean;
                          progressPct: number;
                          approvedAt?: string;
                        }> = [
                          ...(['A2', 'B1', 'B2', 'C1'] as const).map((lvl) => {
                            const earnedRecord = reachedCertificates.find((c) => c.level === lvl);
                            const isEarned = Boolean(earnedRecord);
                            return {
                              level: lvl,
                              label: lvl,
                              title: CEFR_TITLES[lvl][selectedLang === 'EN' ? 'en' : 'es'],
                              sealSrc: CEFR_GOLD_SEALS[lvl],
                              isEarned,
                              progressPct: isEarned ? 100 : (certProgressByLevel[lvl] ?? 0),
                              approvedAt: earnedRecord?.approvedAt,
                            };
                          }),
                          {
                            level: 'CITIZENSHIP' as const,
                            label: selectedLang === 'EN' ? 'U.S. Citizenship' : 'Ciudadanía EE.UU.',
                            title:
                              selectedLang === 'EN'
                                ? 'U.S. Citizenship Test Proficiency'
                                : 'Suficiencia de Examen de Ciudadanía',
                            sealSrc: '/assets/seals/seal_citizenship_usa.png',
                            isEarned: hasCompletedCitizenship,
                            progressPct: citizenshipProgressPct,
                          },
                        ];

                        const SEALS_PER_PAGE = 7;
                        const totalSealPages = Math.max(1, Math.ceil(allProfileSeals.length / SEALS_PER_PAGE));
                        const safeSealPage = Math.min(certSealsPage, totalSealPages - 1);
                        const visibleProfileSeals = allProfileSeals.slice(
                          safeSealPage * SEALS_PER_PAGE,
                          (safeSealPage + 1) * SEALS_PER_PAGE
                        );

                        return (
                          <div className="w-full pt-4 sm:pt-5 pb-1">
                            <div className="w-full grid grid-cols-7 gap-2 sm:gap-2.5 items-start">
                              {visibleProfileSeals.map((certItem) => {
                                const statusNote = certItem.isEarned
                                  ? (certItem.approvedAt ? ` (${certItem.approvedAt})` : '')
                                  : ` (${selectedLang === 'EN' ? 'In progress' : 'En proceso'} · ${certItem.progressPct}%)`;
                                return (
                                  <button
                                    key={certItem.level}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      window.dispatchEvent(
                                        new CustomEvent('voyager_select_certificate_level', { detail: certItem.level })
                                      );
                                      const el = document.getElementById('voyager-certificates-section');
                                      if (el) {
                                        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                      }
                                    }}
                                    className="w-full max-w-[74px] flex flex-col items-center justify-start cursor-pointer focus:outline-none select-none transition-transform duration-200 hover:scale-105 active:scale-95 p-0 bg-transparent border-0"
                                    title={`${certItem.label} — ${certItem.title}${statusNote}`}
                                    aria-label={`${certItem.label} ${certItem.title}${statusNote}`}
                                  >
                                    <div className="w-full aspect-square flex items-center justify-center seal-subtle-shadow">
                                      <img
                                        src={certItem.sealSrc}
                                        alt={`${certItem.label} ${certItem.title}`}
                                        referrerPolicy="no-referrer"
                                        className={`w-full h-full object-contain block transition-transform duration-200 ${
                                          certItem.isEarned ? '' : 'seal-metallic-silver'
                                        }`}
                                        draggable={false}
                                      />
                                    </div>
                                    {!certItem.isEarned && (
                                      <div
                                        className="w-[84%] h-[4px] sm:h-[5px] mt-1.5 rounded-full bg-white/80 overflow-hidden"
                                        role="progressbar"
                                        aria-valuenow={certItem.progressPct}
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-label={`${certItem.label} ${certItem.progressPct}%`}
                                      >
                                        <div
                                          className="h-full rounded-full bg-neutral-700 transition-all duration-500"
                                          style={{ width: `${certItem.progressPct > 0 ? Math.max(certItem.progressPct, 8) : 0}%` }}
                                        />
                                      </div>
                                    )}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Bottom-left pagination controls shown once certifications exceed 7 */}
                            {allProfileSeals.length > SEALS_PER_PAGE && (
                              <div className="w-full flex items-center justify-start gap-2 mt-3.5">
                                <button
                                  type="button"
                                  onClick={() => setCertSealsPage((prev) => Math.max(0, prev - 1))}
                                  disabled={safeSealPage === 0}
                                  aria-label={selectedLang === 'EN' ? 'Previous certifications' : 'Certificaciones anteriores'}
                                  title={selectedLang === 'EN' ? 'Previous certifications' : 'Certificaciones anteriores'}
                                  className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white text-black flex items-center justify-center transition-colors duration-200 outline-none focus:outline-none ${
                                    safeSealPage === 0
                                      ? 'opacity-40 cursor-not-allowed'
                                      : 'hover:bg-blue-600 hover:text-white active:scale-95 cursor-pointer'
                                  }`}
                                >
                                  <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCertSealsPage((prev) => Math.min(totalSealPages - 1, prev + 1))}
                                  disabled={safeSealPage >= totalSealPages - 1}
                                  aria-label={selectedLang === 'EN' ? 'Next certifications' : 'Siguientes certificaciones'}
                                  title={selectedLang === 'EN' ? 'Next certifications' : 'Siguientes certificaciones'}
                                  className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white text-black flex items-center justify-center transition-colors duration-200 outline-none focus:outline-none ${
                                    safeSealPage >= totalSealPages - 1
                                      ? 'opacity-40 cursor-not-allowed'
                                      : 'hover:bg-blue-600 hover:text-white active:scale-95 cursor-pointer'
                                  }`}
                                >
                                  <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4] text-current" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      </div>
                      );
                    })()}

                    {/* TAB 2: INTERESES Y TEMAS ASIGNADOS */}
                    {activeProfileTab === 'interests' && (
                      <div className="w-full text-left animate-fade-in space-y-3 my-auto">
                        <div className="flex items-center gap-2 mb-1">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingLiveInterests(prev => {
                                const next = !prev;
                                if (!next) {
                                  setEditingInterestTarget(null);
                                  setEditingInterestValue('');
                                }
                                return next;
                              });
                            }}
                            className={`w-[22px] h-[22px] sm:w-[26px] sm:h-[26px] rounded-full flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 ${
                              isEditingLiveInterests
                                ? 'bg-blue-600 text-white'
                                : 'bg-white text-black hover:bg-blue-600 hover:text-white'
                            }`}
                            title={
                              isEditingLiveInterests
                                ? (selectedLang === 'EN' ? 'Done editing interests' : 'Terminar de editar intereses')
                                : (selectedLang === 'EN' ? 'Edit personal interests' : 'Editar intereses personales')
                            }
                            aria-label={
                              isEditingLiveInterests
                                ? (selectedLang === 'EN' ? 'Done editing interests' : 'Terminar de editar intereses')
                                : (selectedLang === 'EN' ? 'Edit personal interests' : 'Editar intereses personales')
                            }
                          >
                            <Pencil className="w-[13px] h-[13px] sm:w-[14px] sm:h-[14px] text-current stroke-[2.2] group-hover:scale-110 transition-all" />
                          </button>
                          <h4 className="text-sm sm:text-[15.5px] font-bold tracking-wider text-neutral-900 font-mono uppercase">
                            {selectedLang === 'EN' ? 'Interests & Assigned Topics' : 'Intereses y Temas Asignados'}
                          </h4>
                        </div>

                        <p className="text-[11pt] font-semibold not-italic text-neutral-700 font-sans leading-relaxed text-left mb-1.5">
                          {selectedLang === 'EN'
                            ? 'Explore your assigned and personal topics, or use + to add a personal interest (max 4 words).'
                            : 'Explora tus temas asignados y personales, o usa + para agregar un interés personal (máx. 4 palabras).'}
                        </p>

                        {(() => {
                          const INTERESTS_ROWS_PER_PAGE = 6;
                          const teacherTopicItems = displayedInterestsAndTopics.filter((item) => item.isAssigned);
                          const personalTopicItems = displayedInterestsAndTopics.filter((item) => !item.isAssigned);

                          type PersonalColumnEntry =
                            | { kind: 'interest'; text: string }
                            | { kind: 'class'; stuClass: UnifiedAssignment };

                          const personalColumnEntries: PersonalColumnEntry[] = [
                            ...personalTopicItems.map((item) => ({ kind: 'interest' as const, text: item.text })),
                            ...studentOriginClasses.map((stuClass) => ({ kind: 'class' as const, stuClass })),
                          ];

                          const maxColumnRows = Math.max(
                            teacherTopicItems.length,
                            personalColumnEntries.length,
                            voyagerRecommendedLessons.length,
                            1
                          );
                          const totalInterestsPages = Math.max(1, Math.ceil(maxColumnRows / INTERESTS_ROWS_PER_PAGE));
                          const currentInterestsPage = Math.min(interestsPage, totalInterestsPages);
                          const startRowIdx = (currentInterestsPage - 1) * INTERESTS_ROWS_PER_PAGE;

                          const visibleTeacherItems = teacherTopicItems.slice(startRowIdx, startRowIdx + INTERESTS_ROWS_PER_PAGE);
                          const visiblePersonalEntries = personalColumnEntries.slice(startRowIdx, startRowIdx + INTERESTS_ROWS_PER_PAGE);
                          const visibleVoyagerItems = voyagerRecommendedLessons.slice(startRowIdx, startRowIdx + INTERESTS_ROWS_PER_PAGE);

                          const hasPrevInterests = currentInterestsPage > 1;
                          const hasNextInterests = currentInterestsPage < totalInterestsPages;

                          return (
                            <>
                              <div className="w-full rounded-2xl bg-white p-4 sm:p-5">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0 w-full items-stretch">
                                {/* Column 1: Personales */}
                                <div className="min-w-0 flex flex-col items-start gap-2 pb-3 sm:pb-0 sm:pr-4">
                                  <span className="block text-[9.5pt] font-semibold uppercase tracking-wider text-black leading-tight">
                                    {selectedLang === 'EN' ? 'Personal' : 'Personales'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIsAddingLiveInterest(prev => {
                                        const next = !prev;
                                        if (next) setInterestsPage(1);
                                        return next;
                                      });
                                    }}
                                    className={`w-[22px] h-[22px] sm:w-[26px] sm:h-[26px] rounded-full border-[2pt] border-black flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 ${
                                      isAddingLiveInterest
                                        ? 'bg-blue-600 border-blue-600 text-white'
                                        : 'bg-white text-black hover:bg-blue-600 hover:border-blue-600 hover:text-white'
                                    }`}
                                    title={selectedLang === 'EN' ? 'Add another interest (max 4 words)' : 'Agregar otro interés (máx. 4 palabras)'}
                                    aria-label={selectedLang === 'EN' ? 'Add another interest (max 4 words)' : 'Agregar otro interés (máx. 4 palabras)'}
                                  >
                                    <Plus className="w-[13px] h-[13px] sm:w-[14px] sm:h-[14px] text-current stroke-[2.5] group-hover:scale-110 transition-all" />
                                  </button>
                                  <div className="flex flex-col items-start gap-2 w-full">
                                    {/* Inline input to add another interest in live view (strictly capped at 4 words) */}
                                    {isAddingLiveInterest && currentInterestsPage === 1 && (
                                      <div className="inline-flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-full border-[2pt] border-black max-w-full animate-fade-in">
                                        <input
                                          type="text"
                                          autoFocus
                                          value={newLiveInterestInput}
                                          onChange={(e) => setNewLiveInterestInput(clampTagInputToFourWords(e.target.value))}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              handleAddLiveInterest();
                                            } else if (e.key === 'Escape') {
                                              setIsAddingLiveInterest(false);
                                              setNewLiveInterestInput('');
                                            }
                                          }}
                                          placeholder={selectedLang === 'EN' ? 'Max 4 words...' : 'Máx. 4 palabras...'}
                                          className="w-28 text-xs bg-transparent focus:outline-none text-neutral-900 font-semibold placeholder:text-neutral-500 placeholder:font-normal"
                                        />
                                        <button
                                          type="button"
                                          onClick={handleAddLiveInterest}
                                          disabled={!newLiveInterestInput.trim()}
                                          className="text-xs font-semibold text-neutral-900 hover:text-black disabled:opacity-40 cursor-pointer"
                                        >
                                          ✓
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setIsAddingLiveInterest(false);
                                            setNewLiveInterestInput('');
                                          }}
                                          className="text-neutral-500 hover:text-neutral-700 cursor-pointer"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}

                                    {visiblePersonalEntries.map((entry, idx) => {
                                      if (entry.kind === 'class') {
                                        const stuClass = entry.stuClass;
                                        const isRenamingClass = editingStudentClassId === stuClass.id;
                                        const displayClassLabel = limitTagToFourWords(stuClass.title, stuClass.lessonId);

                                        if (isRenamingClass) {
                                          return (
                                            <div
                                              key={`class-edit-${stuClass.id}`}
                                              className="inline-flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-full border-[2pt] border-black max-w-full"
                                            >
                                              <input
                                                type="text"
                                                autoFocus
                                                value={editingStudentClassValue}
                                                onChange={(e) => setEditingStudentClassValue(clampTagInputToFourWords(e.target.value))}
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    void handleRenameStudentClass(stuClass);
                                                  } else if (e.key === 'Escape') {
                                                    setEditingStudentClassId(null);
                                                    setEditingStudentClassValue('');
                                                  }
                                                }}
                                                placeholder={selectedLang === 'EN' ? 'Max 4 words...' : 'Máx. 4 palabras...'}
                                                className="w-32 text-xs bg-transparent focus:outline-none text-neutral-900 font-semibold"
                                              />
                                              <button
                                                type="button"
                                                onClick={() => void handleRenameStudentClass(stuClass)}
                                                className="text-xs font-semibold text-neutral-900 hover:text-black cursor-pointer"
                                                title={selectedLang === 'EN' ? 'Save' : 'Guardar'}
                                                aria-label={selectedLang === 'EN' ? 'Save' : 'Guardar'}
                                              >
                                                ✓
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setEditingStudentClassId(null);
                                                  setEditingStudentClassValue('');
                                                }}
                                                className="text-neutral-500 hover:text-neutral-700 cursor-pointer"
                                                title={selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                                                aria-label={selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                                              >
                                                <X className="w-3.5 h-3.5" />
                                              </button>
                                            </div>
                                          );
                                        }

                                        return (
                                          <span
                                            key={stuClass.id}
                                            className="group/tag inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-neutral-50 text-black rounded-full text-xs sm:text-[12.5px] font-semibold leading-snug text-left max-w-full transition-all border-[2pt] border-black"
                                          >
                                            <button
                                              type="button"
                                              onClick={() => {
                                                if (typeof onStartLesson === 'function') {
                                                  onStartLesson(stuClass, stuClass);
                                                } else if (typeof onAskVoyager === 'function') {
                                                  const prompt = selectedLang === 'EN'
                                                    ? `As USA Voyager, let's practice my personal class "${stuClass.title}".`
                                                    : `Como USA Voyager, practiquemos mi clase personal "${stuClass.title}".`;
                                                  onAskVoyager(prompt);
                                                }
                                              }}
                                              title={
                                                selectedLang === 'EN'
                                                  ? `${stuClass.title} · ${stuClass.level} · Click to practice with Voyager`
                                                  : `${stuClass.title} · ${stuClass.level} · Haz clic para practicar con Voyager`
                                              }
                                              className="cursor-pointer hover:text-blue-600 outline-none focus:outline-none transition-colors text-left"
                                            >
                                              {displayClassLabel}
                                            </button>
                                            <span
                                              className={`inline-flex items-center gap-1 shrink-0 transition-all duration-150 ${
                                                isEditingLiveInterests
                                                  ? 'opacity-100 max-w-[44px]'
                                                  : 'opacity-0 max-w-0 overflow-hidden group-hover/tag:opacity-100 group-hover/tag:max-w-[44px] focus-within:opacity-100 focus-within:max-w-[44px]'
                                              }`}
                                            >
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  setEditingInterestTarget(null);
                                                  setEditingStudentClassId(stuClass.id);
                                                  setEditingStudentClassValue(displayClassLabel);
                                                }}
                                                className="text-neutral-700 hover:text-blue-600 transition-colors cursor-pointer shrink-0"
                                                title={selectedLang === 'EN' ? 'Edit tag' : 'Editar etiqueta'}
                                                aria-label={selectedLang === 'EN' ? `Edit ${displayClassLabel}` : `Editar ${displayClassLabel}`}
                                              >
                                                <Pencil className="w-3 h-3 stroke-[2.3]" />
                                              </button>
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  void handleRemoveStudentClass(stuClass);
                                                }}
                                                className="text-neutral-700 hover:text-[#EF4444] transition-colors cursor-pointer shrink-0"
                                                title={selectedLang === 'EN' ? 'Remove class' : 'Eliminar clase'}
                                                aria-label={selectedLang === 'EN' ? `Remove ${displayClassLabel}` : `Eliminar ${displayClassLabel}`}
                                              >
                                                <X className="w-3.5 h-3.5 stroke-[2.4]" />
                                              </button>
                                            </span>
                                          </span>
                                        );
                                      }

                                      const isRenamingThis =
                                        editingInterestTarget?.toLowerCase() === entry.text.toLowerCase();
                                      const displayLabel = limitTagToFourWords(entry.text);

                                      if (isRenamingThis) {
                                        return (
                                          <div
                                            key={`personal-edit-${startRowIdx + idx}-${entry.text}`}
                                            className="inline-flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-full border-[2pt] border-black max-w-full"
                                          >
                                            <input
                                              type="text"
                                              autoFocus
                                              value={editingInterestValue}
                                              onChange={(e) => setEditingInterestValue(clampTagInputToFourWords(e.target.value))}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                  e.preventDefault();
                                                  handleRenameLiveInterest(entry.text);
                                                } else if (e.key === 'Escape') {
                                                  setEditingInterestTarget(null);
                                                  setEditingInterestValue('');
                                                }
                                              }}
                                              placeholder={selectedLang === 'EN' ? 'Max 4 words...' : 'Máx. 4 palabras...'}
                                              className="w-28 text-xs bg-transparent focus:outline-none text-neutral-900 font-semibold"
                                            />
                                            <button
                                              type="button"
                                              onClick={() => handleRenameLiveInterest(entry.text)}
                                              className="text-xs font-semibold text-neutral-900 hover:text-black cursor-pointer"
                                              title={selectedLang === 'EN' ? 'Save' : 'Guardar'}
                                              aria-label={selectedLang === 'EN' ? 'Save' : 'Guardar'}
                                            >
                                              ✓
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setEditingInterestTarget(null);
                                                setEditingInterestValue('');
                                              }}
                                              className="text-neutral-500 hover:text-neutral-700 cursor-pointer"
                                              title={selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                                              aria-label={selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                                            >
                                              <X className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        );
                                      }

                                      return (
                                        <span
                                          key={`personal-${startRowIdx + idx}-${entry.text}`}
                                          title={
                                            selectedLang === 'EN'
                                              ? `${entry.text} · Hover to edit or remove`
                                              : `${entry.text} · Pasa el cursor para editar o eliminar`
                                          }
                                          className="group/tag inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-neutral-50 text-black rounded-full text-xs sm:text-[12.5px] font-semibold leading-snug text-left max-w-full transition-all border-[2pt] border-black"
                                        >
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingStudentClassId(null);
                                              setEditingInterestTarget(entry.text);
                                              setEditingInterestValue(displayLabel);
                                            }}
                                            className="cursor-pointer hover:text-blue-600 outline-none focus:outline-none transition-colors text-left"
                                          >
                                            {displayLabel}
                                          </button>
                                          <span
                                            className={`inline-flex items-center gap-1 shrink-0 transition-all duration-150 ${
                                              isEditingLiveInterests
                                                ? 'opacity-100 max-w-[44px]'
                                                : 'opacity-0 max-w-0 overflow-hidden group-hover/tag:opacity-100 group-hover/tag:max-w-[44px] focus-within:opacity-100 focus-within:max-w-[44px]'
                                            }`}
                                          >
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setEditingStudentClassId(null);
                                                setEditingInterestTarget(entry.text);
                                                setEditingInterestValue(displayLabel);
                                              }}
                                              className="text-neutral-700 hover:text-blue-600 transition-colors cursor-pointer shrink-0"
                                              title={selectedLang === 'EN' ? 'Edit interest' : 'Editar interés'}
                                              aria-label={selectedLang === 'EN' ? `Edit ${displayLabel}` : `Editar ${displayLabel}`}
                                            >
                                              <Pencil className="w-3 h-3 stroke-[2.3]" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleRemoveLiveInterest(entry.text);
                                              }}
                                              className="text-neutral-700 hover:text-[#EF4444] transition-colors cursor-pointer shrink-0"
                                              title={selectedLang === 'EN' ? 'Remove interest' : 'Eliminar interés'}
                                              aria-label={selectedLang === 'EN' ? `Remove ${displayLabel}` : `Eliminar ${displayLabel}`}
                                            >
                                              <X className="w-3.5 h-3.5 stroke-[2.4]" />
                                            </button>
                                          </span>
                                        </span>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* Column 2: Docente */}
                                <div className="min-w-0 flex flex-col items-start gap-2 py-3 sm:py-0 sm:px-4">
                                  <span className="block text-[9.5pt] font-semibold uppercase tracking-wider text-black leading-tight">
                                    {selectedLang === 'EN' ? 'Teacher' : 'Docente'}
                                  </span>
                                  <div className="flex flex-col items-start gap-2 w-full">
                                    {visibleTeacherItems.map((item, idx) => (
                                      <span
                                        key={`teacher-${startRowIdx + idx}-${item.text}`}
                                        title={item.text}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-black rounded-full text-xs sm:text-[12.5px] font-semibold leading-snug text-left max-w-full transition-all border-[2pt] border-[#EF4444]"
                                      >
                                        {limitTagToFourWords(item.text)}
                                      </span>
                                    ))}
                                  </div>
                                </div>

                                {/* Column 3: Voyager (Blue outline, strictly <= 4 words) */}
                                <div className="min-w-0 flex flex-col items-start gap-2 pt-3 sm:pt-0 sm:pl-4">
                                  <span className="block text-[9.5pt] font-semibold uppercase tracking-wider text-black leading-tight">
                                    Voyager
                                  </span>
                                  <div className="flex flex-col items-start gap-2 w-full">
                                    {visibleVoyagerItems.map((rec) => (
                                      <button
                                        key={rec.key}
                                        type="button"
                                        onClick={() => {
                                          if (typeof onStartLesson === 'function') {
                                            onStartLesson(rec.rawAssignment || rec.lesson, rec.rawAssignment);
                                          } else if (typeof onAskVoyager === 'function') {
                                            const prompt = selectedLang === 'EN'
                                              ? `As USA Voyager, let's practice the recommended lesson "${rec.title}" to strengthen my ${rec.label} (${rec.pct}%).`
                                              : `Como USA Voyager, practiquemos la lección recomendada "${rec.title}" para fortalecer mi ${rec.label} (${rec.pct}%).`;
                                            onAskVoyager(prompt);
                                          }
                                        }}
                                        title={
                                          selectedLang === 'EN'
                                            ? `${rec.title} · ${rec.label} (${rec.pct}%)`
                                            : `${rec.title} · ${rec.label} (${rec.pct}%)`
                                        }
                                        className="inline-flex items-center px-3 py-1.5 bg-white hover:bg-blue-50 text-black rounded-full text-xs sm:text-[12.5px] font-semibold leading-snug text-left max-w-full transition-all border-[2pt] border-[#2563EB] cursor-pointer"
                                      >
                                        {limitTagToFourWords(rec.title, rec.lesson.id)}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                              </div>

                              {/* Bottom Pagination Footer: Only shown when more than 6 items */}
                              {maxColumnRows > INTERESTS_ROWS_PER_PAGE && (
                                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 pt-4 mt-2 w-full select-none">
                                  <div className="flex items-center gap-2 shrink-0 justify-self-start">
                                    {hasPrevInterests && (
                                      <button
                                        type="button"
                                        onClick={() => setInterestsPage(p => Math.max(1, Math.min(p, totalInterestsPages) - 1))}
                                        aria-label={selectedLang === 'EN' ? 'Previous page' : 'Página anterior'}
                                        title={selectedLang === 'EN' ? 'Previous page' : 'Página anterior'}
                                        className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                      >
                                        <ChevronLeft className="w-4 h-4 stroke-[2]" />
                                      </button>
                                    )}
                                    {hasNextInterests && (
                                      <button
                                        type="button"
                                        onClick={() => setInterestsPage(p => Math.min(totalInterestsPages, Math.min(p, totalInterestsPages) + 1))}
                                        aria-label={selectedLang === 'EN' ? 'Next page' : 'Página siguiente'}
                                        title={selectedLang === 'EN' ? 'Next page' : 'Página siguiente'}
                                        className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                      >
                                        <ChevronRight className="w-4 h-4 stroke-[2]" />
                                      </button>
                                    )}
                                  </div>

                                  <div
                                    className="flex items-center justify-center gap-2 justify-self-center"
                                    role="tablist"
                                    aria-label={selectedLang === 'EN' ? 'Interest pages' : 'Páginas de intereses'}
                                  >
                                    {Array.from({ length: totalInterestsPages }, (_, idx) => {
                                      const pageNum = idx + 1;
                                      const isActivePage = pageNum === currentInterestsPage;
                                      return (
                                        <button
                                          key={pageNum}
                                          type="button"
                                          onClick={() => setInterestsPage(pageNum)}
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
                            </>
                          );
                        })()}
                      </div>
                    )}

                    {/* TAB 3: TIEMPO ASIGNADO & TIME BREAKDOWN BY ORIGIN */}
                    {activeProfileTab === 'time' && (() => {
                      const formatDurationCompact = (mins: number) => {
                        if (mins <= 0) return '0 min';
                        const hrs = Math.floor(mins / 60);
                        const rem = mins % 60;
                        if (hrs === 0) return `${rem} min`;
                        return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
                      };

                      const displayProgressPercent = Math.max(weeklyStudyProgress.progressPercent, 15);
                      const radius = 38;
                      const strokeWidth = 11;
                      const circumference = 2 * Math.PI * radius;

                      const originCharts = [
                        {
                          id: 'weeklyGoal' as const,
                          label: formatStudyTimeCompact(user.timePerWeek),
                          Icon: Clock,
                          pct: displayProgressPercent,
                          subtext: `${formatDurationCompact(timeBreakdownByOrigin.totalSpentMinutes)} ${
                            selectedLang === 'EN' ? 'in lessons' : 'en lecciones'
                          }`,
                          tooltip:
                            selectedLang === 'EN'
                              ? `Click to hear Voyager analyze your weekly study goal (${formatStudyTimeCompact(user.timePerWeek)})`
                              : `Haz clic para escuchar el análisis de Voyager sobre tu meta semanal (${formatStudyTimeCompact(user.timePerWeek)})`,
                          prompt: selectedLang === 'EN'
                            ? `[AUTO_SYSTEM: The user clicked their weekly study progress circle (${displayProgressPercent}%, ${formatDurationCompact(timeBreakdownByOrigin.totalSpentMinutes)} invested toward their ${weeklyStudyProgress.targetHours}-hour weekly goal). Briefly encourage their weekly pace and suggest a practical way to reach their target.]`
                            : `[AUTO_SYSTEM: El usuario hizo clic en su círculo de progreso semanal (${displayProgressPercent}%, ${formatDurationCompact(timeBreakdownByOrigin.totalSpentMinutes)} dedicados hacia su meta semanal de ${weeklyStudyProgress.targetHours} horas). Motiva brevemente su ritmo semanal y sugiere una forma práctica de alcanzar su meta.]`,
                        },
                        {
                          id: 'teacher' as const,
                          label: selectedLang === 'EN' ? 'Teacher' : 'Profe',
                          Icon: GraduationCap,
                          pct: timeBreakdownByOrigin.teacher.sharePct,
                          subtext: `${formatDurationCompact(timeBreakdownByOrigin.teacher.spentMinutes)} · ${timeBreakdownByOrigin.teacher.lessonCount} ${
                            selectedLang === 'EN'
                              ? (timeBreakdownByOrigin.teacher.lessonCount === 1 ? 'lesson' : 'lessons')
                              : (timeBreakdownByOrigin.teacher.lessonCount === 1 ? 'lección' : 'lecciones')
                          }`,
                          tooltip:
                            selectedLang === 'EN'
                              ? 'Click to hear Voyager analyze your Teacher study time'
                              : 'Haz clic para escuchar el análisis de Voyager sobre tu tiempo con Profe',
                          prompt: selectedLang === 'EN'
                            ? `[AUTO_SYSTEM: The user clicked their Teacher-assigned study time breakdown (${timeBreakdownByOrigin.teacher.sharePct}%, ${formatDurationCompact(timeBreakdownByOrigin.teacher.spentMinutes)} across ${timeBreakdownByOrigin.teacher.lessonCount} lessons). Briefly explain how this portion of their weekly ${weeklyStudyProgress.targetHours}-hour goal balances teacher-guided instruction with independent practice.]`
                            : `[AUTO_SYSTEM: El usuario hizo clic en el desglose de tiempo asignado por su Profe (${timeBreakdownByOrigin.teacher.sharePct}%, ${formatDurationCompact(timeBreakdownByOrigin.teacher.spentMinutes)} en ${timeBreakdownByOrigin.teacher.lessonCount} lecciones). Explica brevemente cómo esta parte de su meta semanal de ${weeklyStudyProgress.targetHours} horas equilibra la guía docente con la práctica autónoma.]`,
                        },
                        {
                          id: 'voyager' as const,
                          label: 'Voyager',
                          Icon: Bot,
                          pct: timeBreakdownByOrigin.voyager.sharePct,
                          subtext: `${formatDurationCompact(timeBreakdownByOrigin.voyager.spentMinutes)} · ${timeBreakdownByOrigin.voyager.lessonCount} ${
                            selectedLang === 'EN'
                              ? (timeBreakdownByOrigin.voyager.lessonCount === 1 ? 'lesson' : 'lessons')
                              : (timeBreakdownByOrigin.voyager.lessonCount === 1 ? 'lección' : 'lecciones')
                          }`,
                          tooltip:
                            selectedLang === 'EN'
                              ? 'Click to hear Voyager analyze your Voyager study time'
                              : 'Haz clic para escuchar el análisis de Voyager sobre tu tiempo con Voyager',
                          prompt: selectedLang === 'EN'
                            ? `[AUTO_SYSTEM: The user clicked their Voyager-recommended study time breakdown (${timeBreakdownByOrigin.voyager.sharePct}%, ${formatDurationCompact(timeBreakdownByOrigin.voyager.spentMinutes)} across ${timeBreakdownByOrigin.voyager.lessonCount} lessons). Briefly explain how Voyager's adaptive practice drills target their weakest speaking areas within their ${weeklyStudyProgress.targetHours}-hour weekly goal.]`
                            : `[AUTO_SYSTEM: El usuario hizo clic en el desglose de tiempo recomendado por Voyager (${timeBreakdownByOrigin.voyager.sharePct}%, ${formatDurationCompact(timeBreakdownByOrigin.voyager.spentMinutes)} en ${timeBreakdownByOrigin.voyager.lessonCount} lecciones). Explica brevemente cómo las prácticas adaptativas de Voyager refuerzan sus áreas más débiles dentro de su meta semanal de ${weeklyStudyProgress.targetHours} horas.]`,
                        },
                        {
                          id: 'student' as const,
                          label: selectedLang === 'EN' ? 'Student' : 'Estudiante',
                          Icon: User,
                          pct: timeBreakdownByOrigin.student.sharePct,
                          subtext: `${formatDurationCompact(timeBreakdownByOrigin.student.spentMinutes)} · ${timeBreakdownByOrigin.student.lessonCount} ${
                            selectedLang === 'EN'
                              ? (timeBreakdownByOrigin.student.lessonCount === 1 ? 'lesson' : 'lessons')
                              : (timeBreakdownByOrigin.student.lessonCount === 1 ? 'lección' : 'lecciones')
                          }`,
                          tooltip:
                            selectedLang === 'EN'
                              ? 'Click to hear Voyager analyze your Student study time'
                              : 'Haz clic para escuchar el análisis de Voyager sobre tu tiempo con Estudiante',
                          prompt: selectedLang === 'EN'
                            ? `[AUTO_SYSTEM: The user clicked their Student self-created study time breakdown (${timeBreakdownByOrigin.student.sharePct}%, ${formatDurationCompact(timeBreakdownByOrigin.student.spentMinutes)} across ${timeBreakdownByOrigin.student.lessonCount} lessons). Briefly encourage their self-directed practice based on personal interests within their ${weeklyStudyProgress.targetHours}-hour weekly goal.]`
                            : `[AUTO_SYSTEM: El usuario hizo clic en el desglose de tiempo creado por el Estudiante (${timeBreakdownByOrigin.student.sharePct}%, ${formatDurationCompact(timeBreakdownByOrigin.student.spentMinutes)} en ${timeBreakdownByOrigin.student.lessonCount} lecciones). Motiva brevemente su práctica autónoma basada en intereses personales dentro de su meta semanal de ${weeklyStudyProgress.targetHours} horas.]`,
                        },
                      ];

                      return (
                        <div className="w-full text-left animate-fade-in my-auto space-y-4 sm:space-y-6 md:space-y-7">
                          {/* Box 1: Highlights — Title, Explainer & 4 Circle Graphs (Weekly Progress + 3 Lesson Origins) */}
                          <div className="w-full rounded-2xl bg-white p-4 sm:p-5">
                            <h4 className="text-[15.5px] sm:text-[17px] font-bold tracking-wider text-neutral-900 font-mono uppercase mb-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  handleStopVoiceExplanation();
                                  const prompt = selectedLang === 'EN'
                                    ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly and warmly to the student in English using your official Voyager voice.
The student clicked the voice icon next to "How Do You Spend Your Time?" in their Profile.
In 2 to 3 concise sentences, explain their current weekly study goal (${weeklyStudyProgress.targetHours} hrs/week), their progress (${displayProgressPercent}%, with ${formatDurationCompact(timeBreakdownByOrigin.totalSpentMinutes)} invested across lessons), and how their time is distributed across Teacher (${timeBreakdownByOrigin.teacher.sharePct}%), Voyager (${timeBreakdownByOrigin.voyager.sharePct}%), and Student (${timeBreakdownByOrigin.student.sharePct}%). Invite them to ask if they want to adjust their goal.
MANDATORY: Speak aloud in your official Voyager voice only.`
                                    : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente y con calidez al estudiante en español usando tu voz oficial de Voyager.
El estudiante hizo clic en el ícono de voz junto a "Cómo gastas tu tiempo?" en su Perfil.
En 2 a 3 oraciones claras y motivadoras, explica su meta semanal actual (${weeklyStudyProgress.targetHours} hrs/semana), su avance (${displayProgressPercent}%, con ${formatDurationCompact(timeBreakdownByOrigin.totalSpentMinutes)} dedicados en lecciones), y cómo se distribuye su tiempo entre Profe (${timeBreakdownByOrigin.teacher.sharePct}%), Voyager (${timeBreakdownByOrigin.voyager.sharePct}%) y Estudiante (${timeBreakdownByOrigin.student.sharePct}%). Invítale brevemente a preguntar si desea ajustar su horario o meta.
OBLIGATORIO: Habla en voz alta únicamente con tu voz oficial de Voyager.`;
                                  onAskVoyager(prompt);
                                }}
                                title={selectedLang === 'EN' ? 'Click to hear Voyager explain How You Spend Your Time' : 'Haz clic para escuchar a Voyager explicar Cómo gastas tu tiempo'}
                                aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain How You Spend Your Time' : 'Haz clic para escuchar a Voyager explicar Cómo gastas tu tiempo'}
                                className="group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none"
                              >
                                <Volume2 className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 text-current" />
                                <span>{selectedLang === 'EN' ? 'How Do You Spend Your Time?' : 'Cómo gastas tu tiempo?'}</span>
                              </button>
                            </h4>

                            <p className="text-[10.5pt] sm:text-[11pt] font-normal not-italic text-neutral-700 font-sans leading-relaxed text-left mb-4 [font-variant-numeric:lining-nums_tabular-nums]">
                              {selectedLang === 'EN' ? (
                                <>
                                  Toward your{' '}
                                  <span className="font-semibold text-neutral-900">
                                    {formatStudyTimeCompact(user.timePerWeek)}
                                  </span>{' '}
                                  goal, you have completed{' '}
                                  <span className="font-semibold text-neutral-900">{displayProgressPercent}%</span>{' '}
                                  ({formatDurationCompact(timeBreakdownByOrigin.totalSpentMinutes)}), split across{' '}
                                  {timeBreakdownByOrigin.teacher.sharePct}% Teacher, {timeBreakdownByOrigin.voyager.sharePct}% Voyager, and{' '}
                                  {timeBreakdownByOrigin.student.sharePct}% Student classes you created.
                                </>
                              ) : (
                                <>
                                  De tu meta de{' '}
                                  <span className="font-semibold text-neutral-900">
                                    {formatStudyTimeCompact(user.timePerWeek)}
                                  </span>
                                  , llevas un{' '}
                                  <span className="font-semibold text-neutral-900">{displayProgressPercent}%</span>{' '}
                                  completado ({formatDurationCompact(timeBreakdownByOrigin.totalSpentMinutes)}), distribuido en{' '}
                                  {timeBreakdownByOrigin.teacher.sharePct}% con Profe, {timeBreakdownByOrigin.voyager.sharePct}% con Voyager y{' '}
                                  {timeBreakdownByOrigin.student.sharePct}% en clases que has creado tú como Estudiante.
                                </>
                              )}
                            </p>

                            {/* 4 Circle Graphs Row: Weekly Progress + 3 Lesson Origins */}
                            <div className="w-full">
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-3 w-full">
                                {originCharts.map(({ id, label, Icon, pct, subtext, tooltip, prompt }) => {
                                  const clampedPct = Math.max(0, Math.min(100, pct));
                                  const strokeDashoffset = circumference - (clampedPct / 100) * circumference;

                                  return (
                                    <button
                                      key={id}
                                      type="button"
                                      onClick={() => onAskVoyager(prompt)}
                                      title={tooltip}
                                      className="group flex flex-col items-center justify-start gap-2 text-center cursor-pointer focus:outline-none transition-transform duration-200 hover:scale-[1.03] active:scale-95"
                                    >
                                      {/* SVG Donut Circle with centered percentage (20% larger) */}
                                      <div className="relative w-[115px] h-[115px] sm:w-[125px] sm:h-[125px] flex items-center justify-center shrink-0">
                                        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90 transform transition-transform duration-300 group-hover:scale-105">
                                          <circle
                                            cx="50"
                                            cy="50"
                                            r={radius}
                                            fill="transparent"
                                            stroke="#333333"
                                            strokeWidth={strokeWidth}
                                          />
                                          <circle
                                            cx="50"
                                            cy="50"
                                            r={radius}
                                            fill="transparent"
                                            stroke="#FACC15"
                                            strokeWidth={strokeWidth}
                                            strokeDasharray={circumference}
                                            strokeDashoffset={strokeDashoffset}
                                            strokeLinecap="butt"
                                            className="transition-all duration-700 ease-out group-hover:stroke-amber-400"
                                          />
                                        </svg>
                                        <div className="absolute inset-0 flex items-center justify-center">
                                          <span className="text-[20px] sm:text-[22px] font-bold font-sans tracking-tight text-neutral-900 leading-none [font-variant-numeric:lining-nums_tabular-nums]">
                                            {clampedPct}%
                                          </span>
                                        </div>
                                      </div>

                                      {/* Icon + Label & Roman Description */}
                                      <div className="flex flex-col items-center">
                                        <div className="inline-flex items-center gap-1 mt-0.5">
                                          <Icon className="w-3.5 h-3.5 text-[#1F1A14] group-hover:text-blue-600 stroke-[2] shrink-0 transition-colors duration-200" />
                                          <span className="text-xs sm:text-[13px] font-semibold text-neutral-900 group-hover:text-blue-600 transition-colors font-sans tracking-tight leading-none whitespace-nowrap [font-variant-numeric:lining-nums_tabular-nums]">
                                            {label}
                                          </span>
                                        </div>
                                        <p className="text-[9.5pt] sm:text-[10pt] font-normal not-italic text-black font-sans leading-snug mt-1 [font-variant-numeric:lining-nums_tabular-nums]">
                                          {subtext}
                                        </p>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>

                          {/* Box 2: Details — Class Listing & Time Invested */}
                          {timeBreakdownByOrigin.classes.length > 0 && (() => {
                            const filteredTimeClasses =
                              timeClassOriginFilter === 'all'
                                ? timeBreakdownByOrigin.classes
                                : timeBreakdownByOrigin.classes.filter((cls) => cls.originKey === timeClassOriginFilter);

                            const FourDotsIcon: React.FC<{ className?: string }> = ({ className }) => (
                              <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
                                <circle cx="5" cy="5" r="2.1" />
                                <circle cx="11" cy="5" r="2.1" />
                                <circle cx="5" cy="11" r="2.1" />
                                <circle cx="11" cy="11" r="2.1" />
                              </svg>
                            );

                            return (
                              <div className="w-full rounded-2xl bg-white p-4 sm:p-5">
                                <h5 className="text-[14px] sm:text-[15px] font-bold tracking-wider uppercase text-neutral-900 font-sans mb-1.5 text-left">
                                  {selectedLang === 'EN' ? 'Classes & time invested' : 'Clases y tiempo dedicado'}
                                </h5>

                                <p className="text-[10.5pt] sm:text-[11pt] font-normal not-italic text-neutral-700 font-sans leading-relaxed text-left mb-3">
                                  {selectedLang === 'EN'
                                    ? 'See which classes you are spending your study time on and filter by Teacher, Voyager, or classes you created.'
                                    : 'Consulta en qué clases estás dedicando tu tiempo de estudio y filtra entre Profe, Voyager o las que has creado tú.'}
                                </p>

                                {/* Origin Filter / Sort Bar — matching Voyager LECCIONES / CALENDARIO circular icon + label style */}
                                <div
                                  role="group"
                                  aria-label={
                                    selectedLang === 'EN'
                                      ? 'Filter classes by Teacher, Voyager, or Student'
                                      : 'Ordenar clases entre Profe, Voyager y Estudiante'
                                  }
                                  className="flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-1.5 mb-2.5 text-xs sm:text-[13px]"
                                >
                                  {([
                                    {
                                      id: 'all' as const,
                                      label: selectedLang === 'EN' ? 'All' : 'Todas',
                                      title: selectedLang === 'EN' ? 'Show all classes' : 'Mostrar todas las clases',
                                      Icon: FourDotsIcon,
                                    },
                                    {
                                      id: 'teacher' as const,
                                      label: selectedLang === 'EN' ? 'Teacher' : 'Profe',
                                      title: selectedLang === 'EN' ? 'Show Teacher classes' : 'Mostrar clases del Profe',
                                      Icon: GraduationCap,
                                    },
                                    {
                                      id: 'voyager' as const,
                                      label: 'Voyager',
                                      title: selectedLang === 'EN' ? 'Show Voyager classes' : 'Mostrar clases de Voyager',
                                      Icon: Bot,
                                    },
                                    {
                                      id: 'student' as const,
                                      label: selectedLang === 'EN' ? 'Student' : 'Estudiante',
                                      title: selectedLang === 'EN' ? 'Show Student classes' : 'Mostrar clases del Estudiante',
                                      Icon: User,
                                    },
                                  ]).map(({ id, label, title, Icon }) => {
                                    const isSelected = timeClassOriginFilter === id;
                                    return (
                                      <button
                                        key={id}
                                        type="button"
                                        onClick={() =>
                                          setTimeClassOriginFilter((prev) => (prev === id && id !== 'all' ? 'all' : id))
                                        }
                                        aria-pressed={isSelected}
                                        title={title}
                                        className={`group/originfilter inline-flex items-center gap-1.5 cursor-pointer transition-colors leading-none text-black ${
                                          isSelected ? 'font-semibold' : 'font-normal'
                                        }`}
                                      >
                                        <span
                                          className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center shrink-0 transition-colors duration-200 ${
                                            isSelected
                                              ? 'bg-blue-600 text-white'
                                              : 'bg-neutral-100 text-[#1F1A14] group-hover/originfilter:bg-blue-600 group-hover/originfilter:text-white'
                                          }`}
                                        >
                                          <Icon className="w-3.5 h-3.5 shrink-0 stroke-[2]" />
                                        </span>
                                        <span>{label}</span>
                                      </button>
                                    );
                                  })}
                                </div>

                                  {filteredTimeClasses.length === 0 ? (
                                    <div className="px-2.5 py-3 text-[11pt] font-normal not-italic text-neutral-600 bg-neutral-100 font-sans">
                                      {selectedLang === 'EN'
                                        ? 'No classes in this category yet.'
                                        : 'Aún no hay clases en esta categoría.'}
                                    </div>
                                  ) : (
                                    <div>
                                      {filteredTimeClasses.map((cls, idx) => {
                                        const OriginIcon =
                                          cls.originKey === 'voyager'
                                            ? Bot
                                            : cls.originKey === 'student'
                                              ? User
                                              : GraduationCap;
                                        const originText =
                                          cls.originKey === 'voyager'
                                            ? 'Voyager'
                                            : cls.originKey === 'student'
                                              ? (selectedLang === 'EN' ? 'Student' : 'Estudiante')
                                              : (selectedLang === 'EN' ? 'Teacher' : 'Profe');

                                        return (
                                          <div
                                            key={cls.assignment.id}
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => {
                                              if (typeof onStartLesson === 'function') {
                                                onStartLesson(cls.assignment, cls.assignment);
                                              } else if (typeof onAskVoyager === 'function') {
                                                const prompt = selectedLang === 'EN'
                                                  ? `As USA Voyager, let's practice the lesson "${cls.assignment.title}".`
                                                  : `Como USA Voyager, practiquemos la lección "${cls.assignment.title}".`;
                                                onAskVoyager(prompt);
                                              }
                                            }}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                if (typeof onStartLesson === 'function') {
                                                  onStartLesson(cls.assignment, cls.assignment);
                                                }
                                              }
                                            }}
                                            title={
                                              selectedLang === 'EN'
                                                ? `${cls.assignment.title} (${originText}) · Click to open in Chat`
                                                : `${cls.assignment.title} (${originText}) · Haz clic para abrir en Charla`
                                            }
                                            className={`group/timeclass grid grid-cols-[minmax(0,1fr)_44px_108px] sm:grid-cols-[minmax(0,1fr)_52px_118px] items-center gap-2 sm:gap-3 px-2.5 py-2.5 text-[11pt] font-sans outline-none focus:outline-none cursor-pointer ${
                                              idx % 2 === 0 ? 'bg-neutral-100' : 'bg-white'
                                            }`}
                                          >
                                            {/* Column 1: Origin Icon + Class Title */}
                                            <div className="flex items-center gap-2.5 min-w-0">
                                              <OriginIcon
                                                className="w-4 h-4 text-[#1F1A14] group-hover/timeclass:text-blue-600 stroke-[2] shrink-0 transition-colors"
                                                aria-label={originText}
                                              />
                                              <span className="font-semibold text-neutral-900 group-hover/timeclass:text-blue-600 transition-colors truncate leading-snug">
                                                {cls.assignment.title}
                                              </span>
                                            </div>

                                            {/* Column 2 (flush left): Class completion percentage only (level & grade shown on click in Charla) */}
                                            <span className="font-normal not-italic text-neutral-800 whitespace-nowrap leading-none text-left [font-variant-numeric:lining-nums_tabular-nums]">
                                              {cls.pct}%
                                            </span>

                                            {/* Column 3 (flush left): Clock + Time Spent / Estimated */}
                                            <div className="inline-flex items-center justify-start justify-self-start gap-1.5 shrink-0 text-neutral-900 font-medium leading-none whitespace-nowrap [font-variant-numeric:lining-nums_tabular-nums]">
                                              <Clock className="w-4 h-4 stroke-[2] text-neutral-800 shrink-0" />
                                              <span>
                                                {cls.spentMinutes} / {cls.estimatedMinutes} min
                                              </span>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })()}

                    {/* TAB 4: DISPONIBILIDAD / AVAILABILITY */}
                    {activeProfileTab === 'availability' && (
                      <div className="w-full text-left animate-fade-in my-auto">
                        <TeacherPrivateServicesTab
                          selectedLang={selectedLang}
                          mode="tiempo"
                          isAdminOrTeacher={isSuperAdmin || (user as any).role === 'teacher'}
                          scheduleOnly={true}
                          studentStorageKey={user.email || user.name || 'student'}
                          weeklyStudyHours={weeklyStudyProgress.targetHours}
                          weeklyPracticedMinutes={Math.max(
                            Math.round(weeklyStudyProgress.recordedSeconds / 60),
                            timeBreakdownByOrigin.totalSpentMinutes
                          )}
                          onChangeWeeklyStudyHours={(hours) => {
                            if (!user) return;
                            const clamped = Math.max(1, Math.min(40, Math.round(hours)));
                            const formatted = formatStudyTimeCompact(`${clamped} hr/wk`);
                            setEditTimePerWeek(formatted);
                            saveUser({
                              ...user,
                              timePerWeek: formatted,
                            });
                          }}
                          onAskVoyager={(prompt) => {
                            handleStopVoiceExplanation();
                            onAskVoyager(prompt);
                          }}
                        />
                      </div>
                    )}
                  </div>
                  </div>
                </div>

                {/* PAGOS / PAYMENTS SECTION (Split from Personal Information) */}
                <div id="voyager-payments-index-card" className="w-full min-w-0 pt-[3em] space-y-1 scroll-mt-4">
                  <div className="text-left">
                    <h3 className={`text-sm sm:text-[15.5px] font-bold tracking-wider ${isDarkMode ? 'text-slate-100' : 'text-neutral-900'} font-sans uppercase text-left`}>
                      <button
                        type="button"
                        onClick={() => handleExplainIndexCard('payments')}
                        title={selectedLang === 'EN' ? 'Click to hear Voyager explain Payments' : 'Haz clic para escuchar a Voyager explicar Pagos'}
                        aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain Payments' : 'Haz clic para escuchar a Voyager explicar Pagos'}
                        className={`group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none ${
                          explainingSection === 'payments' ? 'text-blue-600' : ''
                        }`}
                      >
                        <Volume2
                          className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 ${
                            explainingSection === 'payments' ? 'text-blue-600 animate-pulse' : 'text-current'
                          }`}
                        />
                        <span>{selectedLang === 'EN' ? 'Payments' : 'Pagos'}</span>
                      </button>
                    </h3>
                    <p className={`mt-1 text-[12pt] font-semibold not-italic ${isDarkMode ? 'text-slate-300' : 'text-neutral-700'} font-sans leading-relaxed text-left`}>
                      {selectedLang === 'EN'
                        ? 'Manage your membership plan, stored credit cards, custom classes, and monthly billing statements.'
                        : 'Administra tu plan de membresía, tarjetas guardadas, clases personalizadas y facturas mensuales.'}
                    </p>
                  </div>

                  {/* VINTAGE INDEX-CARD TABS FOR PAYMENTS */}
                  <div className="w-full min-w-0 pt-[1.5em]">
                  <div className="w-full flex items-end relative pt-2 px-[14px] sm:px-[15px] z-10 overflow-x-auto sm:overflow-visible max-w-full">
                    <div className="flex items-end gap-1 sm:gap-2 relative max-w-full">
                      {[
                        {
                          id: 'packages' as const,
                          label: selectedLang === 'EN' ? 'Membership' : 'Membresía',
                          subLabel: (() => {
                            const p = (user.plan || 'PRO').toUpperCase();
                            if (p === 'FREE') return selectedLang === 'EN' ? 'FREE' : 'GRATIS';
                            if (p === 'BASIC' || p === 'BASICO' || p === 'BÁSICO') return selectedLang === 'EN' ? 'BASIC' : 'BÁSICO';
                            return 'PRO';
                          })(),
                        },
                        {
                          id: 'customClasses' as const,
                          label: selectedLang === 'EN' ? 'Custom' : 'Clases',
                          subLabel: selectedLang === 'EN' ? 'Classes' : 'Personalizadas',
                        },
                        {
                          id: 'creditCards' as const,
                          label: selectedLang === 'EN' ? 'Credit' : 'Tarjetas',
                          subLabel: selectedLang === 'EN' ? 'Cards' : 'de Crédito',
                        },
                        {
                          id: 'bills' as const,
                          label: selectedLang === 'EN' ? 'Bills' : 'Facturas',
                          subLabel: selectedLang === 'EN' ? 'Monthly' : 'Mensuales',
                        },
                      ].map((tab, idx) => {
                        const isActive = activePaymentsTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              if (tab.id === 'creditCards') {
                                setPendingPlanCharge(null);
                                setPlanChargeReceipt(null);
                                setIsEditingPaymentCard(false);
                              }
                              setActivePaymentsTab(tab.id);
                            }}
                            className={`group relative h-[52px] sm:h-[58px] px-2.5 sm:px-3 md:px-3.5 min-w-0 flex-initial flex flex-col items-center pt-3 sm:pt-3.5 pb-1.5 sm:pb-2 justify-start cursor-pointer transition-colors ${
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

                            {/* Tab Label */}
                            <div className="inline-flex flex-col items-center justify-start max-w-full px-0.5 leading-tight">
                              <span className={`text-[14px] sm:text-[15.5px] md:text-[16.5px] font-semibold leading-none text-center whitespace-nowrap ${
                                isActive ? 'text-[#1F1A14]' : 'text-[#221D17] group-hover:text-black'
                              }`}>
                                {tab.label}
                              </span>
                              {tab.subLabel && (
                                <span className={`text-[11px] sm:text-[11.5px] font-normal uppercase tracking-wide leading-none mt-1 text-center whitespace-nowrap ${
                                  isActive ? 'text-[#1F1A14]' : 'text-[#221D17] group-hover:text-black'
                                }`}>
                                  {tab.subLabel}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Main Payments IndexCard Body */}
                  <div className="bg-[var(--index-card-bg)] rounded-b-[24px] sm:rounded-b-[28px] rounded-t-[14px] sm:rounded-t-[18px] p-4 sm:p-6 md:p-7 shadow-xs relative z-0 text-neutral-900 min-h-[230px] sm:min-h-[260px] flex flex-col justify-center transition-colors duration-500 ease-out">

                    {/* TAB 1 (PAGOS): MEMBRESÍA (3 Columns Gratis/Básico/Pro) */}
                    {activePaymentsTab === 'packages' && (() => {
                      const normalizedPlan = ((user.plan || 'PRO') as string).toUpperCase();
                      const isFreeSelected = normalizedPlan === 'FREE' || normalizedPlan === 'NORMAL';
                      const isBasicSelected =
                        normalizedPlan === 'BASIC' ||
                        normalizedPlan === 'BASICO' ||
                        normalizedPlan === 'BÁSICO';
                      const isProSelected = !isFreeSelected && !isBasicSelected;

                      return (
                      <div className="w-full text-left animate-fade-in my-auto py-1 flex flex-col justify-between">
                        <div className="w-full space-y-3.5">
                            <div className="flex flex-wrap items-start justify-between gap-2 pb-3">
                              <div className="text-left">
                                <button
                                  type="button"
                                  onClick={handleExplainMembershipPlans}
                                  title={selectedLang === 'EN' ? 'Voyager explains the plans.' : 'Voyager te explica los planes.'}
                                  aria-label={selectedLang === 'EN' ? 'Voyager explains the plans.' : 'Voyager te explica los planes.'}
                                  className={`group inline-flex items-center gap-2 text-left cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none ${
                                    explainingSection === 'membership' ? 'text-blue-600' : 'text-neutral-900'
                                  }`}
                                >
                                  <Volume2
                                    className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 ${
                                      explainingSection === 'membership' ? 'text-blue-600 animate-pulse' : 'text-current'
                                    }`}
                                  />
                                  <h4 className="text-sm sm:text-[15.5px] font-bold tracking-wider font-mono uppercase">
                                    {selectedLang === 'EN' ? 'Membership Plans' : 'Planes de Membresía'}
                                  </h4>
                                </button>
                                <p className="mt-1 text-[11pt] font-semibold not-italic text-neutral-700 font-sans leading-relaxed text-left">
                                  {selectedLang === 'EN'
                                    ? 'All plans include the benefits of the Free plan.'
                                    : 'Todos los planes incluyen los beneficios del plan Gratis.'}
                                </p>
                              </div>
                                <div className="flex items-center gap-3 shrink-0">
                                  {(activeMembershipBullet || explainingSection === 'membership') && (
                                    <button
                                      type="button"
                                      onClick={handleStopVoiceExplanation}
                                      className="text-xs font-semibold text-[#0D224A] hover:text-blue-600 outline-none focus:outline-none transition-colors cursor-pointer"
                                      title={selectedLang === 'EN' ? 'Stop Voyager audio' : 'Detener audio de Voyager'}
                                    >
                                      {selectedLang === 'EN' ? 'Stop audio' : 'Detener audio'}
                                    </button>
                                  )}
                                  <div className="relative inline-flex items-center gap-1.5 text-[#1F1A14] hover:text-black text-[16px] font-semibold font-sans transition-colors shrink-0">
                                    <span className="whitespace-nowrap pointer-events-none">
                                      {`${activeMembershipCurrency.code} (${activeMembershipCurrency.symbol})`}
                                    </span>
                                    <ChevronDown className="w-[19px] h-[19px] text-[#1F1A14] shrink-0 stroke-[2.2] pointer-events-none" />
                                    <select
                                      value={membershipCurrency}
                                      onChange={(e) => {
                                        const next = e.target.value as MembershipCurrencyCode;
                                        setMembershipCurrency(next);
                                        if (typeof window !== 'undefined') {
                                          try {
                                            localStorage.setItem('voyager_membership_currency', next);
                                          } catch {
                                            // Ignore storage quota errors
                                          }
                                        }
                                      }}
                                      aria-label={selectedLang === 'EN' ? 'Select currency' : 'Seleccionar moneda'}
                                      title={selectedLang === 'EN' ? 'Select currency' : 'Seleccionar moneda'}
                                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                    >
                                      {MEMBERSHIP_CURRENCIES.map((curr) => (
                                        <option key={curr.code} value={curr.code}>
                                          {selectedLang === 'EN' ? curr.labelEn : curr.labelEs}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              </div>

                              {/* 3 Columns Grid: Official Passport Seal Membership Cards (Tourist / Resident / Citizen) */}
                              {(() => {
                                const renderPassportSealMedallion = (
                                  _sealId: string,
                                  sealTitle: string,
                                  titleFontSize: number,
                                  inkColor: string,
                                  isSelected: boolean
                                ) => {
                                  return (
                                    <svg
                                      viewBox="0 0 200 200"
                                      aria-hidden="true"
                                      className={`w-[174px] h-[174px] sm:w-[185px] sm:h-[185px] max-w-full shrink-0 select-none transition-transform duration-200 ${
                                        isSelected
                                          ? 'drop-shadow-[0_6px_14px_rgba(15,23,42,0.16)]'
                                          : 'drop-shadow-[0_4px_10px_rgba(15,23,42,0.11)]'
                                      }`}
                                    >
                                      {/* Pure White Medallion Halo Disc */}
                                      <circle cx="100" cy="100" r="97" fill="#FFFFFF" />

                                      {/* Concentric Official Stamp Rings */}
                                      <circle
                                        cx="100"
                                        cy="100"
                                        r="89"
                                        fill="none"
                                        stroke={inkColor}
                                        strokeWidth="4"
                                      />
                                      <circle
                                        cx="100"
                                        cy="100"
                                        r="82"
                                        fill="none"
                                        stroke={inkColor}
                                        strokeWidth="1.75"
                                      />

                                      {/* Central Bold Serif Tier Name */}
                                      <text
                                        x="100"
                                        y="100"
                                        textAnchor="middle"
                                        dominantBaseline="central"
                                        fill={inkColor}
                                        fontSize={titleFontSize}
                                        fontWeight="900"
                                        letterSpacing="0.4"
                                        style={{ fontFamily: '"Merriweather", Georgia, serif' }}
                                      >
                                        {sealTitle}
                                      </text>
                                    </svg>
                                  );
                                };

                                const visaPlans = [
                                  {
                                    id: 'FREE' as const,
                                    isSelected: isFreeSelected,
                                    visaTitle: selectedLang === 'EN' ? 'Tourist' : 'Turista',
                                    sealTitle: 'TOURIST',
                                    sealTitleFontSize: 25.5,
                                    sealId: 'voyager-plan-seal-tourist',
                                    priceDisplay: formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.priceUsd),
                                    priceButtonLabel:
                                      selectedLang === 'EN'
                                        ? `FREE · ${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.priceUsd)}`
                                        : `GRATIS · ${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.priceUsd)}`,
                                    description:
                                      selectedLang === 'EN'
                                        ? 'Discover Voyager and find the best way to learn English.'
                                        : 'Descubre Voyager y encuentra la mejor manera de aprender inglés.',
                                    bullets: [
                                      {
                                        key: 'free_discover' as MembershipBulletKey,
                                        label: selectedLang === 'EN' ? 'Lesson: Discover Voyager' : 'Lección: Descubre Voyager',
                                      },
                                      {
                                        key: 'free_diagnostic' as MembershipBulletKey,
                                        label: selectedLang === 'EN' ? 'English level assessment' : 'Diagnóstico de nivel de inglés',
                                      },
                                      {
                                        key: 'free_access_1h' as MembershipBulletKey,
                                        label: selectedLang === 'EN'
                                          ? `${Math.round(STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.voiceMinutesPerMonth / 60)} monthly hour of access to Voyager`
                                          : `${Math.round(STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.voiceMinutesPerMonth / 60)} hora mensual de acceso a Voyager`,
                                      },
                                      {
                                        key: 'free_individual_purchase' as MembershipBulletKey,
                                        label: selectedLang === 'EN'
                                          ? 'Purchase individual lessons without a subscription'
                                          : 'Compra de lecciones individuales sin suscripción',
                                      },
                                    ],
                                    cardBg: 'bg-white',
                                    cardBorder: '',
                                    inkColor: '#661428',
                                    buttonBg: 'bg-[#73182E]',
                                    buttonHoverBg: 'hover:bg-[#591122]',
                                    buttonTitle: isFreeSelected
                                      ? (selectedLang === 'EN' ? 'Current Plan (Tourist)' : 'Plan Actual (Turista)')
                                      : (selectedLang === 'EN' ? 'Switch to Tourist Plan' : 'Cambiar al Plan Turista'),
                                    onSelect: () => {
                                      switchMembershipPlanDirect('FREE');
                                    },
                                  },
                                  {
                                    id: 'BASIC' as const,
                                    isSelected: isBasicSelected,
                                    visaTitle: selectedLang === 'EN' ? 'Resident' : 'Residente',
                                    sealTitle: 'RESIDENT',
                                    sealTitleFontSize: 22.5,
                                    sealId: 'voyager-plan-seal-resident',
                                    priceDisplay: formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.priceUsd),
                                    priceButtonLabel: `${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.priceUsd)}${selectedLang === 'EN' ? '/MO' : '/MES'}`,
                                    description:
                                      selectedLang === 'EN'
                                        ? 'Develop your English skills more efficiently by combining practice with Voyager and teacher guidance.'
                                        : 'Desarrolla tu inglés de forma más eficiente combinando la práctica con Voyager y la guía de un docente.',
                                    bullets: [
                                      {
                                        key: 'basic_access_4h' as MembershipBulletKey,
                                        label: selectedLang === 'EN'
                                          ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.voiceHoursPerMonth} monthly hours of access to Voyager`
                                          : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.voiceHoursPerMonth} horas mensuales de acceso a Voyager`,
                                      },
                                      {
                                        key: 'basic_personalized_3' as MembershipBulletKey,
                                        label: selectedLang === 'EN'
                                          ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.personalizedLessonsPerMonth} personalized lessons`
                                          : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.personalizedLessonsPerMonth} lecciones personalizadas`,
                                      },
                                      {
                                        key: 'basic_group_1h' as MembershipBulletKey,
                                        label: selectedLang === 'EN'
                                          ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.groupSessionsPerMonth} group hour with a teacher`
                                          : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.groupSessionsPerMonth} hora grupal con docente`,
                                      },
                                      {
                                        key: 'basic_save_conversations' as MembershipBulletKey,
                                        label: selectedLang === 'EN' ? 'Save conversations' : 'Guarda conversaciones',
                                      },
                                      {
                                        key: 'basic_lesson_analysis' as MembershipBulletKey,
                                        label: selectedLang === 'EN' ? 'Lesson analysis' : 'Análisis de lecciones',
                                      },
                                    ],
                                    cardBg: 'bg-white',
                                    cardBorder: '',
                                    inkColor: '#1E4632',
                                    buttonBg: 'bg-[#25523C]',
                                    buttonHoverBg: 'hover:bg-[#1A3D2C]',
                                    buttonTitle: isBasicSelected
                                      ? (selectedLang === 'EN' ? 'Current Plan (Resident)' : 'Plan Actual (Residente)')
                                      : isSuperAdmin
                                        ? (selectedLang === 'EN' ? 'Switch to Resident (Super Admin)' : 'Cambiar a Residente (Super Admin)')
                                        : (selectedLang === 'EN' ? 'Choose Resident Plan' : 'Elegir Plan Residente'),
                                    onSelect: () => {
                                      if (isBasicSelected) return;
                                      if (isSuperAdmin) {
                                        switchMembershipPlanDirect('BASIC');
                                      } else {
                                        startInlinePlanCharge('basic_plan');
                                      }
                                    },
                                  },
                                  {
                                    id: 'PRO' as const,
                                    isSelected: isProSelected,
                                    visaTitle: selectedLang === 'EN' ? 'Citizen' : 'Ciudadano',
                                    sealTitle: 'CITIZEN',
                                    sealTitleFontSize: 25.5,
                                    sealId: 'voyager-plan-seal-citizen',
                                    priceDisplay: formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.priceUsd),
                                    priceButtonLabel: `${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.priceUsd)}${selectedLang === 'EN' ? '/MO' : '/MES'}`,
                                    description:
                                      selectedLang === 'EN'
                                        ? 'Optimized approach to learning English, tailored to your needs, with personalized guidance from a teacher and Voyager.'
                                        : 'Forma optimizada de aprender inglés, hecha a tu medida y con la guía personalizada de un docente y Voyager.',
                                    bullets: [
                                      {
                                        key: 'pro_access_8h' as MembershipBulletKey,
                                        label: selectedLang === 'EN'
                                          ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.voiceHoursPerMonth} monthly hours of access to Voyager`
                                          : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.voiceHoursPerMonth} horas mensuales de acceso a Voyager`,
                                      },
                                      {
                                        key: 'pro_personalized_6' as MembershipBulletKey,
                                        label: selectedLang === 'EN'
                                          ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.personalizedLessonsPerMonth} personalized lessons`
                                          : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.personalizedLessonsPerMonth} lecciones personalizadas`,
                                      },
                                      {
                                        key: 'pro_group_2h' as MembershipBulletKey,
                                        label: selectedLang === 'EN'
                                          ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.privateTeacherHoursPerMonth} group hours with a teacher`
                                          : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.privateTeacherHoursPerMonth} horas grupales con docente`,
                                      },
                                      {
                                        key: 'pro_supervision' as MembershipBulletKey,
                                        label: selectedLang === 'EN' ? 'Individual academic supervision' : 'Supervisión académica individual',
                                      },
                                    ],
                                    cardBg: 'bg-white',
                                    cardBorder: '',
                                    inkColor: '#173256',
                                    buttonBg: 'bg-[#1E3B63]',
                                    buttonHoverBg: 'hover:bg-[#142947]',
                                    buttonTitle: isProSelected
                                      ? (selectedLang === 'EN' ? 'Current Plan (Citizen)' : 'Plan Actual (Ciudadano)')
                                      : isSuperAdmin
                                        ? (selectedLang === 'EN' ? 'Switch to Citizen (Super Admin)' : 'Cambiar a Ciudadano (Super Admin)')
                                        : (selectedLang === 'EN' ? 'Choose Citizen Plan' : 'Elegir Plan Ciudadano'),
                                    onSelect: () => {
                                      if (isProSelected) return;
                                      if (isSuperAdmin) {
                                        switchMembershipPlanDirect('PRO');
                                      } else {
                                        startInlinePlanCharge('pro_plan');
                                      }
                                    },
                                  },
                                ];

                                return (
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-y-[104px] md:gap-y-4 md:gap-x-3.5 lg:gap-x-4 pt-[84px] sm:pt-[90px] w-full items-stretch">
                                {visaPlans.map((visa) => (
                                  <div
                                    key={visa.id}
                                    className={`relative rounded-[14px] flex flex-col h-full px-3.5 sm:px-4 pb-4 transition-all duration-200 border-0 ${visa.cardBg} ${
                                      visa.isSelected
                                        ? 'shadow-[0_8px_22px_rgba(15,23,42,0.12)]'
                                        : 'shadow-[0_4px_14px_rgba(15,23,42,0.06)] hover:shadow-[0_8px_20px_rgba(15,23,42,0.10)]'
                                    }`}
                                  >
                                    {/* Overlapping Circular Official Passport Seal Medallion (40% larger) */}
                                    <div className="-mt-[84px] sm:-mt-[90px] mb-3.5 flex justify-center relative z-10">
                                      {renderPassportSealMedallion(
                                        visa.sealId,
                                        visa.sealTitle,
                                        visa.sealTitleFontSize,
                                        visa.inkColor,
                                        visa.isSelected
                                      )}
                                    </div>

                                    {/* Descriptive Text (Preserved As-Is) */}
                                    <p className="text-[9.5pt] font-normal not-italic text-[#222222] leading-[1.45] font-sans text-left mb-3.5">
                                      {visa.description}
                                    </p>

                                    {/* Check Marks & Interactive Benefits (Preserved As-Is) */}
                                    <div className="space-y-2 text-[9.5pt] text-[#1A1A1A] font-medium">
                                      {visa.bullets.map((bullet) => {
                                        const isSelectedBullet = activeMembershipBullet === bullet.key;
                                        return (
                                          <button
                                            key={bullet.key}
                                            type="button"
                                            onClick={() => handleExplainMembershipBullet(bullet.key)}
                                            aria-pressed={isSelectedBullet}
                                            title={
                                              selectedLang === 'EN'
                                                ? `Click to hear Voyager explain: ${bullet.label}`
                                                : `Haz clic para escuchar a Voyager explicar: ${bullet.label}`
                                            }
                                            className="group/benefit flex items-start gap-2 w-full text-left leading-snug cursor-pointer outline-none focus:outline-none"
                                          >
                                            <Check
                                              className={`w-3.5 h-3.5 text-[#15803D] mt-0.5 shrink-0 transition-all ${
                                                isSelectedBullet
                                                  ? 'stroke-[4.5] scale-110'
                                                  : 'stroke-[3] group-hover/benefit:stroke-[4.5] group-hover/benefit:scale-110'
                                              }`}
                                            />
                                            <span
                                              className={`transition-colors ${
                                                isSelectedBullet
                                                  ? 'text-blue-600 font-semibold'
                                                  : 'text-[#1A1A1A] group-hover/benefit:text-blue-600 group-hover/benefit:font-semibold'
                                              }`}
                                            >
                                              {bullet.label}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>

                                    {/* Bottom Price Action Button */}
                                    <div className="pt-4 mt-auto flex justify-center">
                                      <button
                                        type="button"
                                        disabled={visa.isSelected}
                                        aria-current={visa.isSelected ? 'true' : undefined}
                                        onClick={visa.onSelect}
                                        title={visa.buttonTitle}
                                        className={`h-[36px] px-5 min-w-[122px] max-w-full rounded-full border-0 text-[12px] font-bold uppercase tracking-[0.04em] [font-variant-numeric:tabular-nums] inline-flex items-center justify-center whitespace-nowrap transition-all ${
                                          visa.isSelected
                                            ? 'bg-cyan-500 text-white shadow-[0_4px_12px_rgba(6,182,212,0.28)] cursor-default'
                                            : 'bg-white text-[#1F1A14] hover:bg-neutral-50 shadow-[0_3px_10px_rgba(15,23,42,0.12)] hover:shadow-[0_4px_14px_rgba(15,23,42,0.18)] active:scale-[0.98] cursor-pointer'
                                        }`}
                                      >
                                        <span className="truncate">{visa.priceButtonLabel}</span>
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                                );
                              })()}
                        </div>
                      </div>
                      );
                    })()}

                    {/* TAB 4 (PAGOS): TARJETAS DE CRÉDITO & INLINE CHECKOUT */}
                    {activePaymentsTab === 'creditCards' && (() => {
                      const normalizedPlan = ((user.plan || 'PRO') as string).toUpperCase();
                      const isFreeSelected = normalizedPlan === 'FREE' || normalizedPlan === 'NORMAL';
                      const isBasicSelected =
                        normalizedPlan === 'BASIC' ||
                        normalizedPlan === 'BASICO' ||
                        normalizedPlan === 'BÁSICO';
                      const isProSelected = !isFreeSelected && !isBasicSelected;
                      const currentPlanSummaryLabel = isProSelected
                        ? (selectedLang === 'EN' ? `Pro · ${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.priceUsd)}/mo` : `Pro · ${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.priceUsd)}/mes`)
                        : isBasicSelected
                          ? (selectedLang === 'EN' ? `Basic · ${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.priceUsd)}/mo` : `Básico · ${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.priceUsd)}/mes`)
                          : (selectedLang === 'EN' ? `Free · ${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.priceUsd)}/mo` : `Gratis · ${formatMembershipAmount(STUDENT_MEMBERSHIP_PLANS_CONFIG.FREE.priceUsd)}/mes`);
                      const detectedBrand = detectCardBrandLabel(cardNumberInput.replace(/\D/g, ''));

                      return (
                      <div className="w-full text-left animate-fade-in my-auto py-1 flex flex-col justify-between">
                          <div className="w-full text-left space-y-3 animate-fade-in">
                            {planChargeReceipt ? (
                              /* INLINE RECEIPT CONFIRMATION */
                              <div className="bg-white rounded-2xl p-4 sm:p-5 space-y-3.5 animate-fade-in">
                                <div className="flex items-center gap-2.5 pb-2.5 border-b border-dotted border-neutral-400">
                                  <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                                    <Check className="w-4 h-4 stroke-[2.75]" />
                                  </div>
                                  <div>
                                    <h4 className="text-sm sm:text-[15px] font-bold tracking-wider text-neutral-900 font-mono uppercase">
                                      {selectedLang === 'EN' ? 'Payment Confirmed · USA Voyager' : 'Pago Confirmado · USA Voyager'}
                                    </h4>
                                    <p className="text-xs font-normal text-neutral-600 font-sans">
                                      {selectedLang === 'EN'
                                        ? 'Your membership has been updated immediately.'
                                        : 'Tu membresía ha sido actualizada de inmediato.'}
                                    </p>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  <div>
                                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                      {selectedLang === 'EN' ? 'Active Plan' : 'Plan Activo'}
                                    </span>
                                    <span className="block text-xs sm:text-[13px] font-semibold text-black mt-0.5">
                                      {planChargeReceipt.planTitle}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                      {selectedLang === 'EN' ? 'Amount Charged' : 'Monto Cobrado'}
                                    </span>
                                    <span className="block text-xs sm:text-[13px] font-mono font-semibold text-black mt-0.5">
                                      {planChargeReceipt.amountFormatted}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                      {selectedLang === 'EN' ? 'Card Used' : 'Tarjeta Utilizada'}
                                    </span>
                                    <span className="block text-xs sm:text-[13px] font-mono font-semibold text-black mt-0.5">
                                      {planChargeReceipt.cardLabel}
                                    </span>
                                  </div>
                                </div>

                                {planChargeReceipt.receiptId && (
                                  <p className="text-[11px] font-mono text-neutral-600">
                                    {selectedLang === 'EN' ? 'Receipt ID:' : 'Folio de recibo:'} {planChargeReceipt.receiptId}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => cancelInlinePlanCharge(true)}
                                    className="h-8 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-blue-600 hover:bg-blue-700 text-white transition-all cursor-pointer active:scale-95 outline-none focus:outline-none"
                                  >
                                    {selectedLang === 'EN' ? 'Back to Plans' : 'Volver a Planes'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPlanChargeReceipt(null)}
                                    className="h-8 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-neutral-100 hover:bg-neutral-200 text-black transition-all cursor-pointer active:scale-95"
                                  >
                                    {selectedLang === 'EN' ? 'View Payment Method' : 'Ver Método de Pago'}
                                  </button>
                                </div>
                              </div>
                            ) : pendingPlanCharge ? (() => {
                              const chargeDetails = getInlinePlanChargeDetails(pendingPlanCharge);
                              const showCardFormForCharge = !savedPaymentMethod || isEditingPaymentCard;

                              return (
                                /* INLINE CHARGE CHECKOUT INSIDE THE SAME INDEX CARD */
                                <div className="space-y-3 animate-fade-in">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <button
                                        type="button"
                                        onClick={() => cancelInlinePlanCharge(true)}
                                        className="w-[22px] h-[22px] sm:w-[26px] sm:h-[26px] rounded-full bg-white text-black hover:bg-[#1F1A14] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                        title={selectedLang === 'EN' ? 'Back to plans' : 'Volver a planes'}
                                        aria-label={selectedLang === 'EN' ? 'Back to plans' : 'Volver a planes'}
                                      >
                                        <ChevronLeft className="w-3.5 h-3.5 stroke-[2.2]" />
                                      </button>
                                      <h4 className="text-sm sm:text-[15.5px] font-bold tracking-wider text-neutral-900 font-mono uppercase truncate">
                                        {selectedLang === 'EN' ? 'Payment for USA Voyager' : 'Pago para USA Voyager'}
                                      </h4>
                                    </div>
                                    <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-neutral-700 shrink-0">
                                      Stripe · SSL
                                    </span>
                                  </div>

                                  <p className="text-[11pt] font-semibold not-italic text-neutral-700 font-sans leading-relaxed text-left">
                                    {selectedLang === 'EN'
                                      ? 'Confirm your membership charge to USA Voyager right here using your saved card or a new card.'
                                      : 'Confirma el cobro de tu membresía a USA Voyager aquí mismo usando tu tarjeta registrada o una nueva.'}
                                  </p>

                                  {/* Order Summary + Card Action inside clean white rounded container */}
                                  <div className="bg-white rounded-2xl p-4 sm:p-5 space-y-4">
                                    {/* Order Summary Row */}
                                    <div className="flex items-start justify-between gap-4 pb-3 border-b border-dotted border-neutral-400">
                                      <div className="min-w-0">
                                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                          {selectedLang === 'EN' ? 'Order Summary' : 'Resumen del Pedido'}
                                        </span>
                                        <p className="text-sm sm:text-[15px] font-semibold text-black font-sans mt-0.5">
                                          {chargeDetails.title}
                                        </p>
                                        <p className="text-xs font-normal text-neutral-700 font-sans leading-snug mt-0.5">
                                          {chargeDetails.description}
                                        </p>
                                      </div>
                                      <div className="text-right shrink-0">
                                        <span className="block text-lg sm:text-xl font-bold text-black font-sans leading-tight">
                                          ${chargeDetails.priceAmount}.00
                                        </span>
                                        <span className="block text-[10px] font-mono font-semibold uppercase tracking-wider text-neutral-600">
                                          USD / {selectedLang === 'EN' ? 'mo' : 'mes'}
                                        </span>
                                      </div>
                                    </div>

                                    {!showCardFormForCharge && savedPaymentMethod ? (
                                      /* SAVED CARD ONE-CLICK CHARGE CONFIRMATION */
                                      <div className="space-y-3.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <CreditCard className="w-5 h-5 text-black shrink-0 stroke-[1.9]" />
                                            <div className="min-w-0">
                                              <p className="text-sm font-semibold text-black font-mono tracking-wider truncate">
                                                {savedPaymentMethod.brand} •••• •••• •••• {savedPaymentMethod.last4}
                                              </p>
                                              <p className="text-xs font-normal text-neutral-700 truncate">
                                                {savedPaymentMethod.cardholderName} · {selectedLang === 'EN' ? 'Exp.' : 'Vence'} {savedPaymentMethod.expiry} · {savedPaymentMethod.billingEmail || user.email}
                                              </p>
                                            </div>
                                          </div>
                                          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-700 shrink-0">
                                            {selectedLang === 'EN' ? 'Saved Card' : 'Tarjeta Guardada'}
                                          </span>
                                        </div>

                                        {planChargeError && (
                                          <p className="text-xs font-semibold text-red-700">{planChargeError}</p>
                                        )}

                                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                          <button
                                            type="button"
                                            disabled={isProcessingPlanCharge}
                                            onClick={() => handleExecuteInlinePlanCharge()}
                                            className="h-9 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-blue-600 hover:bg-blue-700 text-white transition-all cursor-pointer active:scale-95 inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-wait outline-none focus:outline-none"
                                          >
                                            <Lock className="w-3.5 h-3.5 stroke-[2.2]" />
                                            <span>
                                              {isProcessingPlanCharge
                                                ? (selectedLang === 'EN' ? 'Processing...' : 'Procesando...')
                                                : (selectedLang === 'EN'
                                                  ? `Pay ${chargeDetails.priceFormatted} with Stripe`
                                                  : `Pagar ${chargeDetails.priceFormatted} con Stripe`)}
                                            </span>
                                          </button>
                                          <button
                                            type="button"
                                            disabled={isProcessingPlanCharge}
                                            onClick={openPaymentCardEditor}
                                            className="h-9 px-4 rounded-full text-xs font-bold uppercase tracking-wide bg-neutral-100 hover:bg-neutral-200 text-black transition-all cursor-pointer active:scale-95"
                                          >
                                            {selectedLang === 'EN' ? 'Use Another Card' : 'Usar Otra Tarjeta'}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={isProcessingPlanCharge}
                                            onClick={() => cancelInlinePlanCharge(true)}
                                            className="h-9 px-3 text-xs font-semibold text-neutral-600 hover:text-black transition-colors cursor-pointer"
                                          >
                                            {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      /* FULL INLINE CARD FORM FOR CHARGE */
                                      <form onSubmit={handleExecuteInlinePlanCharge} className="space-y-3">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                          <div>
                                            <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                              {selectedLang === 'EN' ? 'Cardholder Name' : 'Nombre del Titular'}
                                            </label>
                                            <input
                                              type="text"
                                              required
                                              value={cardHolderInput}
                                              onChange={(e) => setCardHolderInput(e.target.value)}
                                              placeholder="Federico Sandoval"
                                              className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                              {selectedLang === 'EN' ? 'Receipt Email' : 'Correo para Recibo'}
                                            </label>
                                            <input
                                              type="email"
                                              required
                                              value={cardEmailInput}
                                              onChange={(e) => setCardEmailInput(e.target.value)}
                                              placeholder="usuario@email.com"
                                              className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                            />
                                          </div>
                                        </div>

                                        <div>
                                          <div className="flex items-center justify-between mb-1">
                                            <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase">
                                              {selectedLang === 'EN' ? 'Card Information' : 'Información de la Tarjeta'}
                                            </label>
                                            {cardNumberInput.replace(/\D/g, '').length > 0 && (
                                              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-neutral-700">
                                                {detectedBrand}
                                              </span>
                                            )}
                                          </div>
                                          <div className="relative">
                                            <CreditCard className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                            <input
                                              type="text"
                                              inputMode="numeric"
                                              autoComplete="cc-number"
                                              required
                                              value={cardNumberInput}
                                              onChange={(e) => {
                                                const cleaned = e.target.value.replace(/\D/g, '').slice(0, 16);
                                                const grouped = cleaned.match(/.{1,4}/g)?.join(' ') || cleaned;
                                                setCardNumberInput(grouped);
                                              }}
                                              placeholder="4444 4444 4444 4444"
                                              className="w-full h-[31px] pl-9 pr-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-mono font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px] tracking-wider"
                                            />
                                          </div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-3">
                                          <div>
                                            <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                              {selectedLang === 'EN' ? 'Expiry' : 'Vencimiento'}
                                            </label>
                                            <input
                                              type="text"
                                              inputMode="numeric"
                                              autoComplete="cc-exp"
                                              required
                                              value={cardExpiryInput}
                                              onChange={(e) => {
                                                const cleaned = e.target.value.replace(/\D/g, '').slice(0, 4);
                                                const formatted = cleaned.length > 2 ? `${cleaned.slice(0, 2)}/${cleaned.slice(2)}` : cleaned;
                                                setCardExpiryInput(formatted);
                                              }}
                                              placeholder="MM/YY"
                                              className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-mono font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                              CVC / CVV
                                            </label>
                                            <input
                                              type="password"
                                              inputMode="numeric"
                                              autoComplete="cc-csc"
                                              required
                                              value={cardCvcInput}
                                              onChange={(e) => setCardCvcInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                                              placeholder="•••"
                                              className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-mono font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                              {selectedLang === 'EN' ? 'ZIP Code' : 'Código C.P.'}
                                            </label>
                                            <input
                                              type="text"
                                              autoComplete="postal-code"
                                              value={cardZipInput}
                                              onChange={(e) => setCardZipInput(e.target.value.slice(0, 10))}
                                              placeholder="10001"
                                              className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-mono font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                            />
                                          </div>
                                        </div>

                                        {planChargeError && (
                                          <p className="text-xs font-semibold text-red-700">{planChargeError}</p>
                                        )}

                                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                          <button
                                            type="submit"
                                            disabled={isProcessingPlanCharge}
                                            className="h-9 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-blue-600 hover:bg-blue-700 text-white transition-all cursor-pointer active:scale-95 inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-wait outline-none focus:outline-none"
                                          >
                                            <Lock className="w-3.5 h-3.5 stroke-[2.2]" />
                                            <span>
                                              {isProcessingPlanCharge
                                                ? (selectedLang === 'EN' ? 'Processing...' : 'Procesando...')
                                                : (selectedLang === 'EN'
                                                  ? `Pay ${chargeDetails.priceFormatted} with Stripe`
                                                  : `Pagar ${chargeDetails.priceFormatted} con Stripe`)}
                                            </span>
                                          </button>
                                          {savedPaymentMethod && (
                                            <button
                                              type="button"
                                              disabled={isProcessingPlanCharge}
                                              onClick={cancelPaymentCardEditor}
                                              className="h-9 px-4 rounded-full text-xs font-bold uppercase tracking-wide bg-neutral-100 hover:bg-neutral-200 text-black transition-all cursor-pointer active:scale-95"
                                            >
                                              {selectedLang === 'EN'
                                                ? `Saved Card (•••• ${savedPaymentMethod.last4})`
                                                : `Tarjeta Guardada (•••• ${savedPaymentMethod.last4})`}
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            disabled={isProcessingPlanCharge}
                                            onClick={() => cancelInlinePlanCharge(true)}
                                            className="h-9 px-3 text-xs font-semibold text-neutral-600 hover:text-black transition-colors cursor-pointer"
                                          >
                                            {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                                          </button>
                                        </div>
                                      </form>
                                    )}

                                    <div className="flex items-start gap-1.5 pt-1 text-[11px] font-normal text-neutral-600 leading-snug">
                                      <Lock className="w-3.5 h-3.5 text-neutral-600 shrink-0 mt-0.5" />
                                      <span>
                                        {selectedLang === 'EN'
                                          ? 'End-to-end encrypted payment processed by Stripe for USA Voyager. Full card numbers and CVC are never saved.'
                                          : 'Pago encriptado de extremo a extremo procesado por Stripe para USA Voyager. Nunca guardamos el número completo ni el CVC.'}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              );
                            })() : (
                              /* STANDARD PAGE 2: STORED CREDIT CARDS & PAYMENT METHOD MANAGEMENT */
                              <>
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (isEditingPaymentCard) {
                                          cancelPaymentCardEditor();
                                        } else {
                                          openPaymentCardEditor('edit');
                                        }
                                      }}
                                      className={`w-[22px] h-[22px] sm:w-[26px] sm:h-[26px] rounded-full flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 ${
                                        isEditingPaymentCard
                                          ? 'bg-blue-600 text-white'
                                          : 'bg-white text-black hover:bg-blue-600 hover:text-white'
                                      }`}
                                      title={
                                        isEditingPaymentCard
                                          ? (selectedLang === 'EN' ? 'Cancel editing card' : 'Cancelar edición de tarjeta')
                                          : (selectedLang === 'EN' ? 'Edit active credit card' : 'Editar tarjeta activa')
                                      }
                                      aria-label={
                                        isEditingPaymentCard
                                          ? (selectedLang === 'EN' ? 'Cancel editing card' : 'Cancelar edición de tarjeta')
                                          : (selectedLang === 'EN' ? 'Edit active credit card' : 'Editar tarjeta activa')
                                      }
                                    >
                                      <Pencil className="w-[13px] h-[13px] sm:w-[14px] sm:h-[14px] text-current stroke-[2.2] group-hover:scale-110 transition-all" />
                                    </button>
                                    <h4 className="text-sm sm:text-[15.5px] font-bold tracking-wider text-neutral-900 font-mono uppercase truncate">
                                      {selectedLang === 'EN' ? 'Credit Cards' : 'Tarjetas de Crédito'}
                                    </h4>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => openPaymentCardEditor('add')}
                                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center shrink-0 transition-colors duration-200 cursor-pointer active:scale-95 outline-none focus:outline-none"
                                    title={selectedLang === 'EN' ? 'Add credit card' : 'Agregar tarjeta de crédito'}
                                    aria-label={selectedLang === 'EN' ? 'Add credit card' : 'Agregar tarjeta de crédito'}
                                  >
                                    <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                                  </button>
                                </div>

                                <p className="text-[11pt] font-semibold not-italic text-neutral-700 font-sans leading-relaxed text-left">
                                  {selectedLang === 'EN'
                                    ? 'Store and manage the credit cards on file for your USA Voyager membership. Plan changes stay billed to your active card automatically.'
                                    : 'Guarda y administra las tarjetas registradas para tu membresía USA Voyager. Los cambios de plan se cobran automáticamente en tu tarjeta activa.'}
                                </p>

                                {isEditingPaymentCard ? (
                                  <form onSubmit={handleSavePaymentCard} className="bg-white rounded-2xl p-4 sm:p-5 space-y-3 animate-fade-in">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                      <div>
                                        <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                          {selectedLang === 'EN' ? 'Cardholder Name' : 'Nombre del Titular'}
                                        </label>
                                        <input
                                          type="text"
                                          required
                                          value={cardHolderInput}
                                          onChange={(e) => setCardHolderInput(e.target.value)}
                                          placeholder="Federico Sandoval"
                                          className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                          {selectedLang === 'EN' ? 'Billing Email' : 'Correo para Recibos'}
                                        </label>
                                        <input
                                          type="email"
                                          required
                                          value={cardEmailInput}
                                          onChange={(e) => setCardEmailInput(e.target.value)}
                                          placeholder="usuario@email.com"
                                          className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                        />
                                      </div>
                                    </div>

                                    <div>
                                      <div className="flex items-center justify-between mb-1">
                                        <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase">
                                          {selectedLang === 'EN' ? 'Card Number' : 'Número de Tarjeta'}
                                        </label>
                                        {cardNumberInput.replace(/\D/g, '').length > 0 && (
                                          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-neutral-700">
                                            {detectedBrand}
                                          </span>
                                        )}
                                      </div>
                                      <div className="relative">
                                        <CreditCard className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                          type="text"
                                          inputMode="numeric"
                                          autoComplete="cc-number"
                                          required
                                          value={cardNumberInput}
                                          onChange={(e) => {
                                            const cleaned = e.target.value.replace(/\D/g, '').slice(0, 16);
                                            const grouped = cleaned.match(/.{1,4}/g)?.join(' ') || cleaned;
                                            setCardNumberInput(grouped);
                                          }}
                                          placeholder="4444 4444 4444 4444"
                                          className="w-full h-[31px] pl-9 pr-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-mono font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px] tracking-wider"
                                        />
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-3 gap-3">
                                      <div>
                                        <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                          {selectedLang === 'EN' ? 'Expiry' : 'Vencimiento'}
                                        </label>
                                        <input
                                          type="text"
                                          inputMode="numeric"
                                          autoComplete="cc-exp"
                                          required
                                          value={cardExpiryInput}
                                          onChange={(e) => {
                                            const cleaned = e.target.value.replace(/\D/g, '').slice(0, 4);
                                            const formatted = cleaned.length > 2 ? `${cleaned.slice(0, 2)}/${cleaned.slice(2)}` : cleaned;
                                            setCardExpiryInput(formatted);
                                          }}
                                          placeholder="MM/YY"
                                          className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-mono font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                          CVC / CVV
                                        </label>
                                        <input
                                          type="password"
                                          inputMode="numeric"
                                          autoComplete="cc-csc"
                                          required
                                          value={cardCvcInput}
                                          onChange={(e) => setCardCvcInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                                          placeholder="•••"
                                          className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-mono font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                          {selectedLang === 'EN' ? 'ZIP Code' : 'Código C.P.'}
                                        </label>
                                        <input
                                          type="text"
                                          autoComplete="postal-code"
                                          value={cardZipInput}
                                          onChange={(e) => setCardZipInput(e.target.value.slice(0, 10))}
                                          placeholder="10001"
                                          className="w-full h-[31px] px-3 py-0.5 bg-white border border-neutral-300 rounded-lg font-mono font-semibold text-neutral-900 focus:outline-none focus:border-neutral-600 text-xs sm:text-[12.5px]"
                                        />
                                      </div>
                                    </div>

                                    {cardFormError && (
                                      <p className="text-xs font-semibold text-red-700">{cardFormError}</p>
                                    )}

                                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                      <button
                                        type="submit"
                                        className="h-8 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-blue-600 hover:bg-blue-700 text-white transition-all cursor-pointer active:scale-95 outline-none focus:outline-none"
                                      >
                                        {selectedLang === 'EN' ? 'Save Card' : 'Guardar Tarjeta'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={cancelPaymentCardEditor}
                                        className="h-8 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-neutral-100 hover:bg-neutral-200 text-black transition-all cursor-pointer active:scale-95"
                                      >
                                        {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  <div className="space-y-4 pt-1">
                                    {/* Full-width active card highlighted inside clean white rounded box */}
                                    <div className="w-full bg-white rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                                      {savedPaymentMethod ? (
                                        <>
                                          <div className="space-y-3.5">
                                            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-dotted border-neutral-400">
                                              <div className="flex items-center gap-2.5 min-w-0">
                                                <CreditCard className="w-5 h-5 text-black shrink-0 stroke-[1.9]" />
                                                <div className="min-w-0">
                                                  <p className="text-sm sm:text-[15px] font-semibold text-black font-mono tracking-wider truncate">
                                                    {savedPaymentMethod.brand} •••• •••• •••• {savedPaymentMethod.last4}
                                                  </p>
                                                </div>
                                              </div>
                                              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-700 shrink-0">
                                                {selectedLang === 'EN' ? 'Active' : 'Activa'}
                                              </span>
                                            </div>

                                            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                                              <div className="min-w-0">
                                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                                  {selectedLang === 'EN' ? 'Cardholder' : 'Titular'}
                                                </span>
                                                <span className="block text-xs sm:text-[13px] font-semibold text-black truncate mt-0.5">
                                                  {savedPaymentMethod.cardholderName}
                                                </span>
                                              </div>
                                              <div className="min-w-0">
                                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                                  {selectedLang === 'EN' ? 'Expires' : 'Vencimiento'}
                                                </span>
                                                <span className="block text-xs sm:text-[13px] font-mono font-semibold text-black mt-0.5">
                                                  {savedPaymentMethod.expiry}
                                                </span>
                                              </div>
                                              <div className="min-w-0">
                                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                                  {selectedLang === 'EN' ? 'Billing Email' : 'Correo de Recibos'}
                                                </span>
                                                <span className="block text-xs sm:text-[12.5px] font-normal text-black truncate mt-0.5">
                                                  {savedPaymentMethod.billingEmail || user.email}
                                                </span>
                                              </div>
                                              <div className="min-w-0">
                                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                                  {selectedLang === 'EN' ? 'Billed By' : 'Cobrado Por'}
                                                </span>
                                                <span className="block text-xs sm:text-[12.5px] font-semibold text-black mt-0.5">
                                                  USA Voyager
                                                </span>
                                              </div>
                                            </div>
                                          </div>

                                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                              <button
                                                type="button"
                                                onClick={() => openPaymentCardEditor('edit')}
                                                className="h-8 px-4 rounded-full text-xs font-bold uppercase tracking-wide bg-blue-600 hover:bg-blue-700 text-white transition-all cursor-pointer active:scale-95 outline-none focus:outline-none"
                                              >
                                                {selectedLang === 'EN' ? 'Update Card' : 'Cambiar Tarjeta'}
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => openPaymentCardEditor('add')}
                                                className="h-8 px-4 rounded-full text-xs font-bold uppercase tracking-wide bg-neutral-100 hover:bg-neutral-200 text-black transition-all cursor-pointer active:scale-95"
                                              >
                                                {selectedLang === 'EN' ? 'Add Card' : 'Agregar Tarjeta'}
                                              </button>
                                            </div>
                                            {cardSavedNotice && (
                                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                                <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                                                {cardSavedNotice}
                                              </span>
                                            )}
                                          </div>

                                          {savedPaymentMethods.length > 1 && (
                                            <div className="pt-3 border-t border-dotted border-neutral-300 space-y-2">
                                              <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                                {selectedLang === 'EN' ? 'Other Stored Cards' : 'Otras Tarjetas Guardadas'}
                                              </span>
                                              <div className="space-y-1.5">
                                                {savedPaymentMethods
                                                  .filter((card) => (card.id || `card-${card.last4}`) !== (savedPaymentMethod.id || `card-${savedPaymentMethod.last4}`))
                                                  .map((card) => {
                                                    const cardKey = card.id || `card-${card.last4}`;
                                                    return (
                                                      <div
                                                        key={cardKey}
                                                        className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-lg bg-neutral-50 transition-colors"
                                                      >
                                                        <div className="flex items-center gap-2 min-w-0">
                                                          <CreditCard className="w-4 h-4 text-neutral-700 shrink-0 stroke-[1.9]" />
                                                          <span className="text-xs font-mono font-semibold text-black truncate">
                                                            {card.brand} •••• {card.last4}
                                                          </span>
                                                          <span className="text-[11px] font-mono text-neutral-600 shrink-0">
                                                            {card.expiry}
                                                          </span>
                                                        </div>
                                                        <div className="flex items-center gap-2 shrink-0">
                                                          <button
                                                            type="button"
                                                            onClick={() => handleSelectStoredCard(card)}
                                                            className="text-[11px] font-semibold text-black hover:text-blue-600 transition-colors outline-none focus:outline-none cursor-pointer"
                                                          >
                                                            {selectedLang === 'EN' ? 'Set Active' : 'Activar'}
                                                          </button>
                                                          <button
                                                            type="button"
                                                            onClick={() => handleRemoveStoredCard(cardKey)}
                                                            className="text-neutral-500 hover:text-red-700 transition-colors cursor-pointer"
                                                            title={selectedLang === 'EN' ? 'Remove card' : 'Eliminar tarjeta'}
                                                            aria-label={selectedLang === 'EN' ? 'Remove card' : 'Eliminar tarjeta'}
                                                          >
                                                            <Trash2 className="w-3.5 h-3.5 stroke-[2]" />
                                                          </button>
                                                        </div>
                                                      </div>
                                                    );
                                                  })}
                                              </div>
                                            </div>
                                          )}
                                        </>
                                      ) : (
                                        <div className="flex flex-col justify-between h-full gap-4">
                                          <div className="space-y-1.5">
                                            <div className="flex items-center gap-2 text-black">
                                              <CreditCard className="w-5 h-5 stroke-[1.9]" />
                                              <span className="text-sm font-semibold">
                                                {selectedLang === 'EN' ? 'No card on file' : 'Sin tarjeta registrada'}
                                              </span>
                                            </div>
                                            <p className="text-xs font-normal text-neutral-700 leading-relaxed">
                                              {selectedLang === 'EN'
                                                ? 'Add a payment card to switch between USA Voyager Basic and Pro plans seamlessly.'
                                                : 'Agrega una tarjeta de pago para cambiar entre los planes Básico y Pro de USA Voyager sin volver a ingresarla.'}
                                            </p>
                                          </div>
                                          <div>
                                            <button
                                              type="button"
                                              onClick={() => openPaymentCardEditor('add')}
                                              className="h-8 px-5 rounded-full text-xs font-bold uppercase tracking-wide bg-blue-600 hover:bg-blue-700 text-white transition-all cursor-pointer active:scale-95 outline-none focus:outline-none"
                                            >
                                              {selectedLang === 'EN' ? 'Add Card' : 'Agregar Tarjeta'}
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </div>

                                    {/* Editorial billing details placed underneath the white card box */}
                                    <div className="w-full py-1 px-1 flex flex-col gap-3">
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                          <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                            {selectedLang === 'EN' ? 'Current Membership' : 'Membresía Actual'}
                                          </span>
                                          <span className="block text-sm font-semibold text-black mt-0.5">
                                            {currentPlanSummaryLabel}
                                          </span>
                                        </div>
                                        <div>
                                          <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                            {selectedLang === 'EN' ? 'Payment Recipient' : 'Destinatario de Pago'}
                                          </span>
                                          <span className="block text-xs sm:text-[13px] font-semibold text-black mt-0.5">
                                            USA Voyager · Stripe
                                          </span>
                                        </div>
                                      </div>
                                      <div>
                                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                                          {selectedLang === 'EN' ? 'Plan Switching' : 'Cambio de Plan'}
                                        </span>
                                        <p className="text-xs font-normal text-black leading-relaxed mt-0.5">
                                          {selectedLang === 'EN'
                                            ? 'Switching between Basic and Pro keeps billing on your active card without re-entering details.'
                                            : 'Cambiar entre Básico y Pro mantiene los cobros en tu tarjeta activa sin volver a ingresar tus datos.'}
                                        </p>
                                      </div>

                                      <div className="flex items-start gap-1.5 pt-1 text-[11px] font-normal text-neutral-700 leading-snug">
                                        <Lock className="w-3.5 h-3.5 text-neutral-700 shrink-0 mt-0.5" />
                                        <span>
                                          {selectedLang === 'EN'
                                            ? 'Only the last 4 digits and expiry are shown. Full card numbers and CVC are never saved.'
                                            : 'Solo se muestran los últimos 4 dígitos y el vencimiento. Nunca guardamos el número completo ni el CVC.'}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                      </div>
                      );
                    })()}

                    {/* TAB 2 (PAGOS): CLASES PERSONALIZADAS */}
                    {activePaymentsTab === 'customClasses' && (() => {
                      const currentStudentId = auth.currentUser?.uid || user.studentId || 'STU-001';
                      const currentStudentEmail = (auth.currentUser?.email || user.email || '').toLowerCase();
                      const studentSnapshotForPrivate: StudentProfileSnapshot = {
                        studentId: currentStudentId,
                        studentName: sanitizeUserProfileNames(user).fullName || user.name || 'Estudiante',
                        studentEmail: auth.currentUser?.email || user.email || '',
                        membershipPlan: (user.plan || 'FREE') as 'FREE' | 'BASIC' | 'PRO',
                        estimatedCefrLevel: user.levelEstimate || 'B1',
                        learningGoal: user.goal || '',
                        personalInterests: user.interests || '',
                        professionalInterests: user.category || '',
                        assignedTopics: studentOriginClasses.slice(0, 6).map((c) => c.title),
                        scores: {
                          pronunciation: scores?.pronunciation ?? pronunciationScore,
                          fluency: scores?.naturalness ?? 74,
                          grammar: scores?.grammar ?? grammarScore,
                          confidence: scores?.confidence ?? 70,
                        },
                      };

                      const matchingPrivateRequests = studentPrivateRequests.filter(
                        (r) =>
                          r.studentId === currentStudentId ||
                          (currentStudentEmail && r.studentEmail.toLowerCase() === currentStudentEmail)
                      );
                      const activePrivateRequest =
                        matchingPrivateRequests.find(
                          (r) => r.status !== 'DECLINED' && r.status !== 'CANCELLED' && r.status !== 'COMPLETED'
                        ) || matchingPrivateRequests[0] || null;

                      if (isPrivateLessonsOpen) {
                        return (
                          <PrivateLessonsWorkflow
                            selectedLang={selectedLang}
                            studentSnapshot={studentSnapshotForPrivate}
                            onClose={() => {
                              setIsPrivateLessonsOpen(false);
                              handleStopVoiceExplanation();
                            }}
                            onAskVoyager={onAskVoyager}
                            onStopVoyagerAudio={handleStopVoiceExplanation}
                            compactEmbedded={true}
                          />
                        );
                      }

                      // Prepend the 2 mandatory FREE foundational lessons + Private Lessons with a Human Teacher
                      type CustomClassCardEntry = {
                        id: string;
                        lessonId: string;
                        title: string;
                        subtitle: string;
                        objective: string;
                        category: string;
                        level: string;
                        estimatedMinutes: number;
                        isFreeFoundational: boolean;
                        isPrivateTeacherService?: boolean;
                        rawAssignment?: UnifiedAssignment;
                      };

                      const foundationalEntries: CustomClassCardEntry[] = FOUNDATIONAL_LESSONS.map((fl) => ({
                        id: fl.id,
                        lessonId: fl.lessonId,
                        title: selectedLang === 'EN' ? fl.titleEn : fl.titleEs,
                        subtitle: selectedLang === 'EN' ? fl.subtitleEn : fl.subtitleEs,
                        objective: selectedLang === 'EN' ? fl.subtitleEn : fl.subtitleEs,
                        category: selectedLang === 'EN' ? fl.categoryEn : fl.categoryEs,
                        level: selectedLang === 'EN' ? fl.levelEn : fl.levelEs,
                        estimatedMinutes: fl.estimatedMinutes,
                        isFreeFoundational: true,
                      }));

                      const privateTeacherEntry: CustomClassCardEntry = {
                        id: 'private-teacher-lessons',
                        lessonId: 'private-teacher-lessons',
                        title:
                          selectedLang === 'EN'
                            ? 'Private lessons with a teacher'
                            : 'Clases privadas con un docente',
                        subtitle:
                          selectedLang === 'EN'
                            ? 'Reach your goals with a personalized program and guidance from a teacher.'
                            : 'Alcanza tus objetivos con un programa personalizado y la guía de un docente.',
                        objective:
                          selectedLang === 'EN'
                            ? 'Design a realistic personalized program with a human teacher and Voyager.'
                            : 'Diseña un programa personalizado realista con un docente humano y Voyager.',
                        category: selectedLang === 'EN' ? 'Human Teacher' : 'Docente humano',
                        level: selectedLang === 'EN' ? 'All levels' : 'Todos los niveles',
                        estimatedMinutes: 60,
                        isFreeFoundational: false,
                        isPrivateTeacherService: true,
                      };

                      const customEntries: CustomClassCardEntry[] = studentOriginClasses
                        .filter(
                          (c) =>
                            c.lessonId !== FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER &&
                            c.lessonId !== FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT
                        )
                        .map((stuClass) => ({
                          id: stuClass.id,
                          lessonId: stuClass.lessonId,
                          title: stuClass.title,
                          subtitle: stuClass.objective || stuClass.instructions || '',
                          objective: stuClass.objective || stuClass.instructions || '',
                          category: stuClass.category || 'Custom',
                          level: stuClass.level || 'B1',
                          estimatedMinutes: stuClass.estimatedMinutes || 15,
                          isFreeFoundational: false,
                          rawAssignment: stuClass,
                        }));

                      const allCustomClassEntries: CustomClassCardEntry[] = [
                        ...foundationalEntries,
                        privateTeacherEntry,
                        ...customEntries,
                      ];

                      const uniqueCustomClassImages = resolveUniqueLessonIllustrationUrls(allCustomClassEntries);

                      const CUSTOM_CLASSES_PER_PAGE = 3;
                      const totalCustomPages = Math.max(1, Math.ceil(allCustomClassEntries.length / CUSTOM_CLASSES_PER_PAGE));
                      const currentCustomPage = Math.min(customClassesPage, totalCustomPages);
                      const startIdx = (currentCustomPage - 1) * CUSTOM_CLASSES_PER_PAGE;
                      const visibleCustomClasses = allCustomClassEntries.slice(startIdx, startIdx + CUSTOM_CLASSES_PER_PAGE);
                      const hasPrevCustom = currentCustomPage > 1;
                      const hasNextCustom = currentCustomPage < totalCustomPages;

                      const exploredEntry = exploringCustomClassId
                        ? allCustomClassEntries.find((e) => e.id === exploringCustomClassId) || null
                        : null;

                      const launchEntrySession = (entry: CustomClassCardEntry) => {
                        setExploringCustomClassId(null);
                        setIsLessonIntroSpeaking(false);

                        if (entry.isPrivateTeacherService) {
                          handleStopVoiceExplanation();
                          setIsPrivateLessonsOpen(true);
                          return;
                        }

                        if (entry.lessonId === FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT) {
                          if (typeof onOpenPlacementTest === 'function') {
                            onOpenPlacementTest();
                          } else if (typeof onStartLesson === 'function') {
                            onStartLesson({
                              id: FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT,
                              lessonId: FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT,
                              title: entry.title,
                              subtitle: entry.subtitle,
                              objective: entry.objective,
                              category: entry.category,
                              level: entry.level,
                              estimatedMinutes: entry.estimatedMinutes,
                            });
                          }
                          return;
                        }

                        if (entry.lessonId === FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER) {
                          if (typeof onAskVoyager === 'function') {
                            const walkthroughPrompt = buildDiscoverVoyagerWalkthroughPrompt(
                              selectedLang,
                              sanitizeUserProfileNames(user).firstName || user.firstName
                            );
                            onAskVoyager(walkthroughPrompt);
                          } else if (typeof onStartLesson === 'function') {
                            onStartLesson({
                              id: FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER,
                              lessonId: FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER,
                              title: entry.title,
                              subtitle: entry.subtitle,
                              objective: entry.objective,
                              category: entry.category,
                              level: entry.level,
                              estimatedMinutes: entry.estimatedMinutes,
                            });
                          }
                          return;
                        }

                        if (entry.rawAssignment && typeof onStartLesson === 'function') {
                          onStartLesson(entry.rawAssignment, entry.rawAssignment);
                        } else if (typeof onAskVoyager === 'function') {
                          const prompt = selectedLang === 'EN'
                            ? `As USA Voyager, let's practice my custom class "${entry.title}".`
                            : `Como USA Voyager, practiquemos mi clase personalizada "${entry.title}".`;
                          onAskVoyager(prompt);
                        }
                      };

                      const exploreEntry = (entry: CustomClassCardEntry) => {
                        setExploringCustomClassId(entry.id);
                        if (entry.isPrivateTeacherService) {
                          handleStopVoiceExplanation();
                          setIsLessonIntroSpeaking(true);
                          if (typeof onAskVoyager === 'function') {
                            onAskVoyager(buildPrivateLessonsIntroPrompt(leadTeacherProfile, selectedLang));
                          }
                          return;
                        }
                        const isPurchased = entry.isFreeFoundational || purchasedCustomClassIds.includes(entry.id);
                        handleTriggerLessonIntro({
                          id: entry.lessonId,
                          title: entry.title,
                          subtitle: entry.subtitle,
                          objective: entry.objective,
                          category: entry.category,
                          level: entry.level,
                          estimatedMinutes: entry.estimatedMinutes,
                          isFreeFoundational: entry.isFreeFoundational,
                          isPurchased,
                          formattedPrice: entry.isFreeFoundational
                            ? undefined
                            : formatMembershipAmount(OPTIONAL_CUSTOM_CLASS_PRICE_USD),
                          isDiscoverVoyager: entry.lessonId === FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER,
                          isPlacementTest: entry.lessonId === FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT,
                        });
                      };

                      const handleCreateCustomClass = async (e: React.FormEvent) => {
                        e.preventDefault();
                        const trimmedTitle = newCustomClassTitle.trim();
                        if (!trimmedTitle || isSavingCustomClass) return;
                        setIsSavingCustomClass(true);
                        try {
                          const trimmedObjective = newCustomClassObjective.trim() || (
                            selectedLang === 'EN'
                              ? `Practice natural English conversation on "${trimmedTitle}" with USA Voyager.`
                              : `Practica conversación natural en inglés sobre "${trimmedTitle}" con USA Voyager.`
                          );
                          const customLessonId = `custom-stu-${Date.now().toString(36)}`;
                          const created = await assignHomeworkToStudent({
                            studentId: user.studentId || 'STU-001',
                            lessonId: customLessonId,
                            title: trimmedTitle,
                            instructions: trimmedObjective,
                            objective: trimmedObjective,
                            category: 'Custom',
                            level: newCustomClassLevel,
                            estimatedMinutes: newCustomClassMinutes,
                            dueDate: selectedLang === 'EN' ? 'Self-paced' : 'A tu ritmo',
                            origin: 'student',
                          } as any);

                          const newCustomAssignment: UnifiedAssignment = {
                            id: created.id,
                            studentId: created.studentId,
                            teacherName: sanitizeUserProfileNames(user).fullName || user.name || 'Student',
                            lessonId: customLessonId,
                            title: trimmedTitle,
                            instructions: trimmedObjective,
                            objective: trimmedObjective,
                            category: 'Custom',
                            level: newCustomClassLevel,
                            estimatedMinutes: newCustomClassMinutes,
                            assignedDate: new Date().toLocaleDateString(),
                            dueDate: selectedLang === 'EN' ? 'Self-paced' : 'A tu ritmo',
                            status: 'PENDING',
                            progressPercentage: 0,
                            isDemo: false,
                            origin: 'student',
                          };

                          setTeacherAssignments((prev) => [newCustomAssignment, ...prev]);
                          if (typeof window !== 'undefined') {
                            window.dispatchEvent(new Event('voyager_assignments_updated'));
                          }
                          emitVoyagerEcosystemEvent({
                            kind: 'custom_class_created',
                            sourceCard: 'payments_custom_classes',
                            lessonTitle: trimmedTitle,
                            summaryEn: `Student created a new custom class: "${trimmedTitle}".`,
                            summaryEs: `El estudiante creó una nueva clase personalizada: "${trimmedTitle}".`,
                          });
                          setCustomClassesPage(1);
                          setNewCustomClassTitle('');
                          setNewCustomClassObjective('');
                          setIsAddingCustomClass(false);
                        } finally {
                          setIsSavingCustomClass(false);
                        }
                      };

                      return (
                        <div className="w-full text-left animate-fade-in my-auto space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm sm:text-[15.5px] font-bold tracking-wider text-neutral-900 font-mono uppercase">
                              <button
                                type="button"
                                onClick={() => {
                                  handleStopVoiceExplanation();
                                  const prompt = selectedLang === 'EN'
                                    ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly and warmly to the student in English using your official Voyager voice.
The student clicked the voice icon next to "Custom Classes" in the Payments section.
In 2 to 3 concise sentences, explain that here they can access their free foundational lessons, book private classes with a human teacher, or create custom practice classes tailored to their own goals.
MANDATORY: Speak aloud in your official Voyager voice only.`
                                    : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente y con calidez al estudiante en español usando tu voz oficial de Voyager.
El estudiante hizo clic en el ícono de voz junto a "Clases Personalizadas" en la sección Pagos.
En 2 a 3 oraciones claras y motivadoras, explica que aquí puede acceder a sus lecciones base gratuitas, agendar clases privadas con un docente humano o crear clases personalizadas según sus propios objetivos.
OBLIGATORIO: Habla en voz alta únicamente con tu voz oficial de Voyager.`;
                                  onAskVoyager(prompt);
                                }}
                                title={selectedLang === 'EN' ? 'Click to hear Voyager explain Custom Classes' : 'Haz clic para escuchar a Voyager explicar Clases Personalizadas'}
                                aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain Custom Classes' : 'Haz clic para escuchar a Voyager explicar Clases Personalizadas'}
                                className="group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none"
                              >
                                <Volume2 className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 text-current" />
                                <span>{selectedLang === 'EN' ? 'Custom Classes' : 'Clases Personalizadas'}</span>
                              </button>
                            </h4>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setIsAddingCustomClass((prev) => !prev)}
                                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center shrink-0 transition-colors duration-200 cursor-pointer active:scale-95 outline-none focus:outline-none ${
                                  isAddingCustomClass
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white'
                                }`}
                                title={
                                  isAddingCustomClass
                                    ? (selectedLang === 'EN' ? 'Close form' : 'Cerrar formulario')
                                    : (selectedLang === 'EN' ? 'Add custom class' : 'Agregar clase personalizada')
                                }
                                aria-label={
                                  isAddingCustomClass
                                    ? (selectedLang === 'EN' ? 'Close form' : 'Cerrar formulario')
                                    : (selectedLang === 'EN' ? 'Add custom class' : 'Agregar clase personalizada')
                                }
                              >
                                {isAddingCustomClass ? (
                                  <X className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                                ) : (
                                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                                )}
                              </button>
                            </div>
                          </div>

                          {!exploredEntry && (
                            <p className="text-[11pt] font-semibold not-italic text-neutral-700 font-sans leading-relaxed text-left">
                              {selectedLang === 'EN'
                                ? 'Your free foundational lessons and optional personalized classes. Click any lesson to hear Voyager introduce it before starting or purchasing.'
                                : 'Tus lecciones base gratuitas y clases personalizadas opcionales. Haz clic en cualquier lección para escuchar la introducción de Voyager antes de iniciar o comprar.'}
                            </p>
                          )}

                          {isAddingCustomClass && (
                            <form onSubmit={handleCreateCustomClass} className="bg-white rounded-2xl p-4 space-y-3 animate-fade-in">
                              <div>
                                <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                  {selectedLang === 'EN' ? 'Class Title' : 'Título de la Clase'}
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={newCustomClassTitle}
                                  onChange={(e) => setNewCustomClassTitle(e.target.value)}
                                  placeholder={selectedLang === 'EN' ? 'e.g., Job Interview for Nursing' : 'ej., Entrevista de Trabajo en Tecnología'}
                                  className="w-full h-[32px] px-3 bg-white border border-neutral-300 rounded-lg text-xs sm:text-[12.5px] font-semibold text-neutral-900 focus:outline-none focus:border-neutral-700"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                  {selectedLang === 'EN' ? 'Practice Goal (Optional)' : 'Objetivo de Práctica (Opcional)'}
                                </label>
                                <input
                                  type="text"
                                  value={newCustomClassObjective}
                                  onChange={(e) => setNewCustomClassObjective(e.target.value)}
                                  placeholder={selectedLang === 'EN' ? 'What would you like to practice with Voyager?' : '¿Qué te gustaría practicar con Voyager?'}
                                  className="w-full h-[32px] px-3 bg-white border border-neutral-300 rounded-lg text-xs sm:text-[12.5px] font-normal text-neutral-900 focus:outline-none focus:border-neutral-700"
                                />
                              </div>

                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                    {selectedLang === 'EN' ? 'Level' : 'Nivel'}
                                  </label>
                                  <select
                                    value={newCustomClassLevel}
                                    onChange={(e) => setNewCustomClassLevel(e.target.value as 'A2' | 'B1' | 'B2' | 'C1')}
                                    className="w-full h-[32px] px-2.5 bg-white border border-neutral-300 rounded-lg text-xs font-semibold text-neutral-900 focus:outline-none focus:border-neutral-700 cursor-pointer"
                                  >
                                    <option value="A2">A2</option>
                                    <option value="B1">B1</option>
                                    <option value="B2">B2</option>
                                    <option value="C1">C1</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-semibold text-neutral-600 tracking-wider uppercase mb-1">
                                    {selectedLang === 'EN' ? 'Duration' : 'Duración'}
                                  </label>
                                  <select
                                    value={newCustomClassMinutes}
                                    onChange={(e) => setNewCustomClassMinutes(Number(e.target.value))}
                                    className="w-full h-[32px] px-2.5 bg-white border border-neutral-300 rounded-lg text-xs font-semibold text-neutral-900 focus:outline-none focus:border-neutral-700 cursor-pointer"
                                  >
                                    <option value={10}>10 min</option>
                                    <option value={15}>15 min</option>
                                    <option value={20}>20 min</option>
                                    <option value={30}>30 min</option>
                                  </select>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="submit"
                                  disabled={isSavingCustomClass || !newCustomClassTitle.trim()}
                                  className="h-8 px-4 rounded-full text-xs font-bold uppercase tracking-wide bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-all cursor-pointer active:scale-95 outline-none focus:outline-none"
                                >
                                  {selectedLang === 'EN' ? 'Create Class' : 'Crear Clase'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setIsAddingCustomClass(false)}
                                  className="h-8 px-4 rounded-full text-xs font-bold uppercase tracking-wide bg-neutral-100 hover:bg-neutral-200 text-black transition-all cursor-pointer active:scale-95"
                                >
                                  {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                                </button>
                              </div>
                            </form>
                          )}

                          {exploredEntry ? (() => {
                            const isPurchased =
                              exploredEntry.isFreeFoundational ||
                              exploredEntry.isPrivateTeacherService ||
                              purchasedCustomClassIds.includes(exploredEntry.id);
                            const formattedClassPrice = exploredEntry.isPrivateTeacherService
                              ? `${formatMembershipAmount(leadTeacherProfile.hourlyRateUsd)}/h`
                              : exploredEntry.isFreeFoundational
                                ? (selectedLang === 'EN' ? 'Free' : 'Gratis')
                                : formatMembershipAmount(OPTIONAL_CUSTOM_CLASS_PRICE_USD);

                            const livePlanSpec = getMembershipPlanSpec(user.plan);
                            const activeVoyagerCountForCustom = teacherAssignments.filter(
                              (a) =>
                                a.origin === 'voyager' &&
                                a.status !== 'COMPLETED' &&
                                a.status !== 'GRADED' &&
                                (a.progressPercentage ?? 0) < 100
                            ).length;

                            const computedMetrics = computeLessonCircleMetrics({
                              title: exploredEntry.title,
                              category: exploredEntry.category,
                              lessonId: exploredEntry.lessonId,
                              scores: {
                                pronunciation: scores?.pronunciation ?? pronunciationScore,
                                fluency: scores?.naturalness ?? 74,
                                vocabulary: scores?.grammar ?? grammarScore,
                                confidence: scores?.confidence ?? 68,
                              },
                              selectedLang,
                              isFreeFoundational: exploredEntry.isFreeFoundational,
                              isPrivateTeacherService: exploredEntry.isPrivateTeacherService,
                            });

                            const planUsageLine = exploredEntry.isFreeFoundational
                              ? (selectedLang === 'EN'
                                  ? `Included FREE on every plan · Does not use your ${livePlanSpec.monthlyVoyagerHours}h monthly Voyager allowance`
                                  : `Incluida GRATIS en todos los planes · No consume tus ${livePlanSpec.monthlyVoyagerHours}h mensuales con Voyager`)
                              : exploredEntry.isPrivateTeacherService
                                ? (selectedLang === 'EN'
                                    ? `Teacher: ${leadTeacherProfile.name} (${formatMembershipAmount(leadTeacherProfile.hourlyRateUsd)}/hr)${activePrivateRequest ? ` · Status: ${PRIVATE_REQUEST_STATUS_LABELS[activePrivateRequest.status].EN}` : ''}`
                                    : `Docente: ${leadTeacherProfile.name} (${formatMembershipAmount(leadTeacherProfile.hourlyRateUsd)}/h)${activePrivateRequest ? ` · Estado: ${PRIVATE_REQUEST_STATUS_LABELS[activePrivateRequest.status].ES}` : ''}`)
                                : livePlanSpec.maxActiveVoyagerLessons === 0
                                  ? (selectedLang === 'EN'
                                      ? `Individual purchase available without subscription · ${livePlanSpec.monthlyVoyagerHours}h/mo Voyager access`
                                      : `Compra individual disponible sin suscripción · ${livePlanSpec.monthlyVoyagerHours}h/mes con Voyager`)
                                  : (selectedLang === 'EN'
                                      ? `${activeVoyagerCountForCustom} of ${livePlanSpec.maxActiveVoyagerLessons} active classes · ${livePlanSpec.monthlyVoyagerHours}h/mo Voyager access`
                                      : `${activeVoyagerCountForCustom} de ${livePlanSpec.maxActiveVoyagerLessons} clases activas · ${livePlanSpec.monthlyVoyagerHours}h/mes con Voyager`);

                            return (
                              <UnifiedLessonDetailCard
                                selectedLang={selectedLang}
                                backLabel={selectedLang === 'EN' ? 'Back to Classes' : 'Volver a Clases'}
                                onBack={() => {
                                  setExploringCustomClassId(null);
                                  handleStopVoiceExplanation();
                                }}
                                lessonId={exploredEntry.lessonId}
                                imageUrl={uniqueCustomClassImages[exploredEntry.id]}
                                title={exploredEntry.title}
                                level={exploredEntry.level}
                                category={exploredEntry.category}
                                estimatedMinutes={exploredEntry.estimatedMinutes}
                                description={exploredEntry.subtitle}
                                objective={exploredEntry.objective}
                                whyHeading={computedMetrics.whyHeading}
                                whyText={computedMetrics.whyText}
                                circleGraphs={computedMetrics.circleGraphs}
                                planSpec={livePlanSpec}
                                planUsageSummary={planUsageLine}
                                priceLabel={formattedClassPrice}
                                priceNote={
                                  exploredEntry.isFreeFoundational
                                    ? (selectedLang === 'EN'
                                        ? 'Included at no cost and does not use your monthly minutes.'
                                        : 'Incluida sin costo y sin consumir tus minutos mensuales.')
                                    : undefined
                                }
                                isFreeFoundational={exploredEntry.isFreeFoundational}
                                hideMembershipLine={Boolean(exploredEntry.isFreeFoundational)}
                                teacherName={exploredEntry.isPrivateTeacherService ? leadTeacherProfile.name : undefined}
                                isAudioPlaying={isLessonIntroSpeaking}
                                onReplayAudio={() => exploreEntry(exploredEntry)}
                                onStopAudio={handleStopVoiceExplanation}
                                onAskVoyager={onAskVoyager}
                                actions={
                                  <div className="flex flex-wrap items-center gap-2.5">
                                    {isPurchased ? (
                                      <button
                                        type="button"
                                        onClick={() => launchEntrySession(exploredEntry)}
                                        className="h-9 px-5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold uppercase tracking-wide transition-all active:scale-95 cursor-pointer inline-flex items-center gap-1.5 outline-none focus:outline-none"
                                      >
                                        <Play className="w-3.5 h-3.5 fill-current" />
                                        <span>
                                          {exploredEntry.isPrivateTeacherService
                                            ? activePrivateRequest
                                              ? (selectedLang === 'EN' ? 'View proposal' : 'Ver propuesta')
                                              : (selectedLang === 'EN' ? 'Start' : 'Iniciar')
                                            : exploredEntry.isFreeFoundational
                                              ? (selectedLang === 'EN' ? 'Start' : 'Iniciar')
                                              : (selectedLang === 'EN' ? 'Practice' : 'Practicar')}
                                        </span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handlePurchaseOptionalCustomClass(exploredEntry.id)}
                                        className="h-9 px-5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold uppercase tracking-wide transition-all active:scale-95 cursor-pointer inline-flex items-center gap-1.5 outline-none focus:outline-none"
                                      >
                                        <span>{selectedLang === 'EN' ? `Buy Lesson (${formattedClassPrice})` : `Comprar Lección (${formattedClassPrice})`}</span>
                                      </button>
                                    )}
                                  </div>
                                }
                                pagination={(() => {
                                  const currentIdx = allCustomClassEntries.findIndex((e) => e.id === exploredEntry.id);
                                  if (currentIdx < 0 || allCustomClassEntries.length <= 1) return undefined;
                                  return {
                                    currentIndex: currentIdx,
                                    total: allCustomClassEntries.length,
                                    onPrev: () => {
                                      const prevEntry = allCustomClassEntries[Math.max(0, currentIdx - 1)];
                                      if (prevEntry) exploreEntry(prevEntry);
                                    },
                                    onNext: () => {
                                      const nextEntry = allCustomClassEntries[Math.min(allCustomClassEntries.length - 1, currentIdx + 1)];
                                      if (nextEntry) exploreEntry(nextEntry);
                                    },
                                    onSelectIndex: (dotIdx) => {
                                      const target = allCustomClassEntries[dotIdx];
                                      if (target) exploreEntry(target);
                                    },
                                  };
                                })()}
                              />
                            );
                          })() : visibleCustomClasses.length > 0 ? (
                            <div className="w-full rounded-2xl bg-white p-4 sm:p-5">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5 w-full items-stretch">
                              {visibleCustomClasses.map((entry) => {
                                const isPurchased =
                                  entry.isFreeFoundational ||
                                  entry.isPrivateTeacherService ||
                                  purchasedCustomClassIds.includes(entry.id);
                                const formattedClassPrice = entry.isPrivateTeacherService
                                  ? `${formatMembershipAmount(leadTeacherProfile.hourlyRateUsd)}/h`
                                  : formatMembershipAmount(OPTIONAL_CUSTOM_CLASS_PRICE_USD);

                                return (
                                  <div
                                    key={entry.id}
                                    className="group flex flex-col justify-between text-left h-full"
                                  >
                                    <div>
                                      <button
                                        type="button"
                                        onClick={() => exploreEntry(entry)}
                                        title={
                                          selectedLang === 'EN'
                                            ? `Explore "${entry.title}" with Voyager's spoken introduction`
                                            : `Explora "${entry.title}" con la introducción hablada de Voyager`
                                        }
                                        className="w-full text-left cursor-pointer outline-none focus:outline-none rounded-2xl block"
                                      >
                                        <div className="relative w-full aspect-square rounded-2xl overflow-hidden shrink-0">
                                          <LessonClassIcon
                                            lessonId={entry.lessonId}
                                            title={entry.title}
                                            category={entry.category}
                                            imageUrl={uniqueCustomClassImages[entry.id]}
                                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                          />
                                        </div>

                                        <div className="mt-2.5 text-left w-full">
                                          <h5 className="text-[10pt] sm:text-[11.5pt] font-semibold text-neutral-900 font-sans tracking-tight leading-snug group-hover:text-blue-600 transition-colors line-clamp-2 text-left">
                                            {entry.title}
                                          </h5>

                                          <div className="mt-1 flex items-center justify-start gap-1.5 text-[9.25pt] font-medium text-[#1F1A14]/80 font-sans leading-none">
                                            <span>{entry.level}</span>
                                            <span className="text-[#1F1A14]/50">·</span>
                                            <span className="text-[#1F1A14]/70">
                                              {entry.isPrivateTeacherService
                                                ? leadTeacherProfile.name
                                                : `${entry.estimatedMinutes} min`}
                                            </span>
                                          </div>

                                          {entry.subtitle && (
                                            <p className="text-[11pt] sm:text-[11.4pt] text-black font-sans font-normal leading-tight text-left line-clamp-2 mt-1.5">
                                              {entry.subtitle}
                                            </p>
                                          )}

                                          {entry.isPrivateTeacherService && activePrivateRequest && (
                                            <p className="text-[9.25pt] font-semibold text-[#0D224A] font-sans mt-1.5">
                                              {PRIVATE_REQUEST_STATUS_LABELS[activePrivateRequest.status][selectedLang]}
                                            </p>
                                          )}
                                        </div>
                                      </button>
                                    </div>

                                    {/* Action pill displaying the lesson price (substituting INICIAR) */}
                                    <div className="mt-auto pt-3 flex items-center justify-start gap-2 w-full">
                                      {isPurchased ? (
                                        <button
                                          type="button"
                                          onClick={() => launchEntrySession(entry)}
                                          title={
                                            entry.isPrivateTeacherService
                                              ? activePrivateRequest
                                                ? (selectedLang === 'EN' ? 'View proposal' : 'Ver propuesta')
                                                : (selectedLang === 'EN' ? 'Start' : 'Iniciar')
                                              : entry.isFreeFoundational
                                                ? (selectedLang === 'EN' ? 'Start' : 'Iniciar')
                                                : (selectedLang === 'EN' ? 'Practice' : 'Practicar')
                                          }
                                          className={`h-7 px-4 rounded-full text-xs font-bold tracking-wide bg-transparent text-black border border-black hover:bg-[var(--passport-bg)] hover:border-[var(--passport-bg)] hover:text-white transition-colors cursor-pointer active:scale-95 ${
                                            entry.isFreeFoundational ? '' : 'tabular-nums'
                                          }`}
                                        >
                                          {entry.isFreeFoundational
                                            ? (selectedLang === 'EN' ? 'Free' : 'Gratis')
                                            : formattedClassPrice}
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => handlePurchaseOptionalCustomClass(entry.id)}
                                          title={selectedLang === 'EN' ? `Buy (${formattedClassPrice})` : `Comprar (${formattedClassPrice})`}
                                          className="h-7 px-4 rounded-full text-xs font-bold tracking-wide bg-transparent text-black border border-black hover:bg-[var(--passport-bg)] hover:border-[var(--passport-bg)] hover:text-white transition-colors cursor-pointer active:scale-95 tabular-nums"
                                        >
                                          {formattedClassPrice}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            </div>
                          ) : (
                            <div className="py-6 text-left">
                              <p className="text-xs sm:text-sm font-normal text-neutral-700 font-sans">
                                {selectedLang === 'EN'
                                  ? 'You have not created any custom classes yet.'
                                  : 'Todavía no tienes clases personalizadas creadas.'}
                              </p>
                            </div>
                          )}

                          {/* Bottom Pagination Footer: Only shown in grid mode when more than 1 page */}
                          {!exploredEntry && totalCustomPages > 1 && (
                            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 pt-3 mt-1 w-full select-none">
                              <div className="flex items-center gap-2 shrink-0 justify-self-start">
                                {hasPrevCustom && (
                                  <button
                                    type="button"
                                    onClick={() => setCustomClassesPage(p => Math.max(1, Math.min(p, totalCustomPages) - 1))}
                                    aria-label={selectedLang === 'EN' ? 'Previous page' : 'Página anterior'}
                                    title={selectedLang === 'EN' ? 'Previous page' : 'Página anterior'}
                                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                  >
                                    <ChevronLeft className="w-4 h-4 stroke-[2]" />
                                  </button>
                                )}
                                {hasNextCustom && (
                                  <button
                                    type="button"
                                    onClick={() => setCustomClassesPage(p => Math.min(totalCustomPages, Math.min(p, totalCustomPages) + 1))}
                                    aria-label={selectedLang === 'EN' ? 'Next page' : 'Página siguiente'}
                                    title={selectedLang === 'EN' ? 'Next page' : 'Página siguiente'}
                                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                  >
                                    <ChevronRight className="w-4 h-4 stroke-[2]" />
                                  </button>
                                )}
                              </div>

                              <div
                                className="flex items-center justify-center gap-2 justify-self-center"
                                role="tablist"
                                aria-label={selectedLang === 'EN' ? 'Custom classes pages' : 'Páginas de clases personalizadas'}
                              >
                                {Array.from({ length: totalCustomPages }, (_, idx) => {
                                  const pageNum = idx + 1;
                                  const isActivePage = pageNum === currentCustomPage;
                                  return (
                                    <button
                                      key={pageNum}
                                      type="button"
                                      onClick={() => setCustomClassesPage(pageNum)}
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
                      );
                    })()}

                    {/* TAB 3 (PAGOS): FACTURAS MENSUALES / MONTHLY BILLS */}
                    {activePaymentsTab === 'bills' && (() => {
                      const BILLS_PER_PAGE = 6;
                      const totalBillsPages = Math.max(1, Math.ceil(monthlyBills.length / BILLS_PER_PAGE));
                      const currentBillsPage = Math.min(billsPage, totalBillsPages);
                      const billsStartIdx = (currentBillsPage - 1) * BILLS_PER_PAGE;
                      const visibleBills = monthlyBills.slice(billsStartIdx, billsStartIdx + BILLS_PER_PAGE);
                      const hasPrevBills = currentBillsPage > 1;
                      const hasNextBills = currentBillsPage < totalBillsPages;
                      const selectedBill = selectedBillId
                        ? monthlyBills.find((b) => b.id === selectedBillId) || null
                        : null;

                      const billsContent = (
                        <div className="w-full text-left animate-fade-in my-auto space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center justify-start gap-2.5">
                              {selectedBill ? (
                                <button
                                  type="button"
                                  onClick={() => setSelectedBillId(null)}
                                  className="w-7 h-7 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus:outline-none"
                                  title={selectedLang === 'EN' ? 'Back to monthly bills' : 'Volver a facturas mensuales'}
                                  aria-label={selectedLang === 'EN' ? 'Back to monthly bills' : 'Volver a facturas mensuales'}
                                >
                                  <ChevronLeft className="w-4 h-4 stroke-[2.2]" />
                                </button>
                              ) : (
                                <span className="w-7 h-7 rounded-full bg-white text-[#1F1A14] flex items-center justify-center shrink-0">
                                  <FileText className="w-4 h-4 stroke-[2]" />
                                </span>
                              )}
                              <h4 className="text-sm sm:text-[15.5px] font-bold tracking-wider text-neutral-900 font-mono uppercase">
                                {selectedBill
                                  ? (selectedLang === 'EN' ? `Statement · ${selectedBill.invoiceNumber}` : `Factura · ${selectedBill.invoiceNumber}`)
                                  : (selectedLang === 'EN' ? 'Monthly Bills' : 'Facturas Mensuales')}
                              </h4>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setIsBillsFullPage((prev) => !prev)}
                                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center shrink-0 transition-colors duration-200 cursor-pointer active:scale-95 outline-none focus:outline-none"
                                title={isBillsFullPage
                                  ? (selectedLang === 'EN' ? 'Exit full page' : 'Salir de pantalla completa')
                                  : (selectedLang === 'EN' ? 'Expand invoice view' : 'Expandir vista de factura')}
                                aria-label={isBillsFullPage
                                  ? (selectedLang === 'EN' ? 'Exit full page' : 'Salir de pantalla completa')
                                  : (selectedLang === 'EN' ? 'Expand invoice view' : 'Expandir vista de factura')}
                              >
                                {isBillsFullPage ? (
                                  <Minimize className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                                ) : (
                                  <Maximize className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                                )}
                              </button>
                            </div>
                          </div>

                          <p className="text-[11pt] font-semibold not-italic text-black font-sans leading-relaxed text-left">
                            {selectedBill
                              ? (selectedLang === 'EN'
                                ? 'Official itemized invoice issued by USA Voyager for your monthly membership.'
                                : 'Factura oficial detallada emitida por USA Voyager por tu membresía mensual.')
                              : (selectedLang === 'EN'
                                ? 'Review the monthly bills generated by your USA Voyager account. Click any invoice date to open the official invoice.'
                                : 'Consulta las facturas mensuales generadas por tu cuenta en USA Voyager. Haz clic en la fecha de cualquier factura para abrir la factura oficial.')}
                          </p>

                          {selectedBill ? (() => {
                            const studentFullName = sanitizeUserProfileNames(user).fullName || user.name || 'Federico Sandoval';
                            const studentCode = user.studentId || 'STU-001';
                            const isBasicBill = selectedBill.amount <= 19;
                            const planScopeLine = isBasicBill
                              ? (selectedLang === 'EN'
                                ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.voiceHoursPerMonth} hours/mo AI voice practice, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.personalizedLessonsPerMonth} personalized lessons/mo, standard lessons, chat saving, analytics, and 1 monthly ${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.groupSessionMinutes}-min group class.`
                                : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.voiceHoursPerMonth} horas/mes de voz con IA, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.personalizedLessonsPerMonth} lecciones personalizadas/mes, lecciones estándar, guardado de chats, analítica y 1 sesión grupal mensual de ${STUDENT_MEMBERSHIP_PLANS_CONFIG.BASIC.groupSessionMinutes} min.`)
                              : (selectedLang === 'EN'
                                ? `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.voiceHoursPerMonth} hours/mo Voyager access, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.personalizedLessonsPerMonth} personalized lessons/mo, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.privateTeacherHoursPerMonth} group hours/mo with a teacher, and individual academic supervision.`
                                : `${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.voiceHoursPerMonth} horas/mes de acceso a Voyager, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.personalizedLessonsPerMonth} lecciones personalizadas/mes, ${STUDENT_MEMBERSHIP_PLANS_CONFIG.PRO.privateTeacherHoursPerMonth} horas grupales/mes con docente y supervisión académica individual.`);

                            const selectedBillIdx = monthlyBills.findIndex((b) => b.id === selectedBill.id);
                            const hasPrevInvoice = selectedBillIdx > 0;
                            const hasNextInvoice = selectedBillIdx >= 0 && selectedBillIdx < monthlyBills.length - 1;

                            return (
                              <>
                              {/* DETAILED OFFICIAL USA VOYAGER INVOICE */}
                              <div className="bg-white rounded-2xl p-4 sm:p-6 space-y-4 animate-fade-in">
                                {/* Official Masthead */}
                                <div className="flex flex-wrap items-start justify-between gap-4 pb-3.5 border-b border-dotted border-neutral-400">
                                  <div>
                                    <p className="text-[12.5pt] sm:text-[14pt] font-bold tracking-wider text-black font-mono uppercase">
                                      USA VOYAGER™
                                    </p>
                                    <p className="text-[10.25pt] font-normal text-neutral-700 font-sans mt-0.5">
                                      {selectedLang === 'EN'
                                        ? 'USA Voyager Language & Citizenship Academy'
                                        : 'Academia de Inglés y Ciudadanía USA Voyager'}
                                    </p>
                                    <p className="text-[10.25pt] font-normal text-neutral-600 font-sans">
                                      New York, NY · billing@usavoyager.com
                                    </p>
                                  </div>
                                  <div className="text-left sm:text-right">
                                    <span className="block text-[9.5pt] font-mono font-bold uppercase tracking-wider text-neutral-600">
                                      {selectedLang === 'EN' ? 'Official Invoice' : 'Factura Oficial'}
                                    </span>
                                    <p className="text-[12.5pt] font-mono font-bold text-black mt-0.5">
                                      #{selectedBill.invoiceNumber}
                                    </p>
                                    <p className="text-[10.25pt] font-normal text-neutral-700 font-sans">
                                      {selectedLang === 'EN' ? 'Issued:' : 'Fecha de emisión:'}{' '}
                                      <span className="font-semibold text-black">
                                        {selectedLang === 'EN' ? selectedBill.billingDateEn : selectedBill.billingDateEs}
                                      </span>
                                    </p>
                                    <span className="inline-block text-[9.5pt] font-mono font-bold uppercase tracking-wider text-emerald-700 mt-0.5">
                                      {selectedBill.status === 'paid'
                                        ? (selectedLang === 'EN' ? 'Status: Paid' : 'Estado: Pagada')
                                        : (selectedLang === 'EN' ? 'Status: Pending' : 'Estado: Pendiente')}
                                    </span>
                                  </div>
                                </div>

                                {/* Bill To & Payment Metadata */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-3.5 border-b border-dotted border-neutral-300">
                                  <div className="space-y-0.5 min-w-0">
                                    <span className="block text-[9.5pt] font-semibold uppercase tracking-wider text-neutral-600">
                                      {selectedLang === 'EN' ? 'Billed To' : 'Facturado A'}
                                    </span>
                                    <p className="text-[11pt] sm:text-[11.75pt] font-semibold text-black truncate">
                                      {studentFullName}
                                    </p>
                                    <p className="text-[10.25pt] font-mono text-neutral-700">
                                      ID: {studentCode}
                                    </p>
                                    <p className="text-[10.25pt] font-normal text-neutral-700 truncate">
                                      {selectedBill.billingEmail}
                                    </p>
                                  </div>

                                  <div className="space-y-0.5 min-w-0 sm:text-right">
                                    <span className="block text-[9.5pt] font-semibold uppercase tracking-wider text-neutral-600">
                                      {selectedLang === 'EN' ? 'Billing & Payment Details' : 'Detalles de Facturación y Pago'}
                                    </span>
                                    <p className="text-[11pt] sm:text-[11.75pt] font-semibold text-black">
                                      {selectedLang === 'EN' ? selectedBill.periodEn : selectedBill.periodEs}
                                    </p>
                                    <p className="text-[10.25pt] font-mono text-neutral-700">
                                      {selectedBill.cardLabel} · Stripe
                                    </p>
                                    <p className="text-[10.25pt] font-normal text-neutral-700">
                                      {selectedLang === 'EN' ? 'Merchant: USA Voyager' : 'Comercio: USA Voyager'}
                                    </p>
                                  </div>
                                </div>

                                {/* Itemized Line-Item Table */}
                                <div className="w-full">
                                  <div className="grid grid-cols-12 gap-2 pb-1.5 border-b border-neutral-300 text-[9.5pt] font-semibold uppercase tracking-wider text-neutral-600">
                                    <span className="col-span-7">{selectedLang === 'EN' ? 'Description' : 'Concepto'}</span>
                                    <span className="col-span-2 text-center">{selectedLang === 'EN' ? 'Qty' : 'Cant.'}</span>
                                    <span className="col-span-3 text-right">{selectedLang === 'EN' ? 'Amount' : 'Importe'}</span>
                                  </div>
                                  <div className="grid grid-cols-12 gap-2 py-3 border-b border-dotted border-neutral-300 items-start">
                                    <div className="col-span-7 min-w-0">
                                      <p className="text-[11pt] sm:text-[11.75pt] font-semibold text-black">
                                        {selectedLang === 'EN' ? selectedBill.planNameEn : selectedBill.planNameEs}
                                      </p>
                                      <p className="text-[10.25pt] font-normal text-neutral-700 leading-snug mt-0.5">
                                        {planScopeLine}
                                      </p>
                                    </div>
                                    <span className="col-span-2 text-center text-[11pt] font-mono font-semibold text-black">
                                      1
                                    </span>
                                    <span className="col-span-3 text-right text-[11pt] sm:text-[11.75pt] font-mono font-semibold text-black tabular-nums">
                                      ${selectedBill.amount}.00 USD
                                    </span>
                                  </div>

                                  {/* Totals */}
                                  <div className="pt-2.5 space-y-1 max-w-[280px] ml-auto text-[11pt]">
                                    <div className="flex items-center justify-between text-neutral-700">
                                      <span>{selectedLang === 'EN' ? 'Subtotal' : 'Subtotal'}</span>
                                      <span className="font-mono tabular-nums">${selectedBill.amount}.00 USD</span>
                                    </div>
                                    <div className="flex items-center justify-between text-neutral-700">
                                      <span>{selectedLang === 'EN' ? 'Tax (0%)' : 'Impuestos (0%)'}</span>
                                      <span className="font-mono tabular-nums">$0.00 USD</span>
                                    </div>
                                    <div className="flex items-center justify-between pt-1.5 border-t border-neutral-300 text-[12.5pt] font-bold text-black">
                                      <span>{selectedLang === 'EN' ? 'Total Paid' : 'Total Pagado'}</span>
                                      <span className="font-mono tabular-nums">${selectedBill.amount}.00 USD</span>
                                    </div>
                                  </div>
                                </div>

                                {/* Footer Note & Actions */}
                                <div className="pt-2 border-t border-dotted border-neutral-300 flex flex-wrap items-center justify-between gap-3">
                                  <button
                                    type="button"
                                    onClick={() => window.print()}
                                    title={selectedLang === 'EN' ? 'Print official invoice' : 'Imprimir factura oficial'}
                                    aria-label={selectedLang === 'EN' ? 'Print official invoice' : 'Imprimir factura oficial'}
                                    className="w-9 h-9 rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95 outline-none focus:outline-none"
                                  >
                                    <Printer className="w-4 h-4 stroke-[2.2]" />
                                  </button>
                                  <span className="text-[10.25pt] font-normal text-neutral-600">
                                    {selectedLang === 'EN'
                                      ? 'Official USA Voyager billing document'
                                      : 'Documento oficial de facturación USA Voyager'}
                                  </span>
                                </div>
                              </div>

                              {/* Bottom Navigation matching MI PERFIL detail cards */}
                              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 pt-3 mt-1 w-full select-none">
                                <div className="flex items-center gap-2 shrink-0 justify-self-start">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (hasPrevInvoice) {
                                        const prevBill = monthlyBills[selectedBillIdx - 1];
                                        if (prevBill) setSelectedBillId(prevBill.id);
                                      } else {
                                        setSelectedBillId(null);
                                      }
                                    }}
                                    aria-label={
                                      hasPrevInvoice
                                        ? (selectedLang === 'EN' ? 'Previous invoice' : 'Factura anterior')
                                        : (selectedLang === 'EN' ? 'Back to monthly bills' : 'Volver a facturas mensuales')
                                    }
                                    title={
                                      hasPrevInvoice
                                        ? (selectedLang === 'EN' ? 'Previous invoice' : 'Factura anterior')
                                        : (selectedLang === 'EN' ? 'Back to monthly bills' : 'Volver a facturas mensuales')
                                    }
                                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                  >
                                    <ChevronLeft className="w-4 h-4 stroke-[2]" />
                                  </button>
                                  {hasNextInvoice && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextBill = monthlyBills[selectedBillIdx + 1];
                                        if (nextBill) setSelectedBillId(nextBill.id);
                                      }}
                                      aria-label={selectedLang === 'EN' ? 'Next invoice' : 'Siguiente factura'}
                                      title={selectedLang === 'EN' ? 'Next invoice' : 'Siguiente factura'}
                                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                    >
                                      <ChevronRight className="w-4 h-4 stroke-[2]" />
                                    </button>
                                  )}
                                </div>

                                {monthlyBills.length > 1 ? (
                                  <div
                                    className="flex flex-wrap items-center justify-center gap-2 justify-self-center"
                                    role="tablist"
                                    aria-label={selectedLang === 'EN' ? 'Invoices navigation' : 'Navegación de facturas'}
                                  >
                                    {monthlyBills.map((billItem) => {
                                      const isActiveInvoice = billItem.id === selectedBill.id;
                                      return (
                                        <button
                                          key={billItem.id}
                                          type="button"
                                          onClick={() => setSelectedBillId(billItem.id)}
                                          aria-label={
                                            selectedLang === 'EN'
                                              ? `View invoice ${billItem.periodEn}`
                                              : `Ver factura ${billItem.periodEs}`
                                          }
                                          aria-current={isActiveInvoice ? 'page' : undefined}
                                          className={`w-2.5 h-2.5 rounded-full transition-colors cursor-pointer outline-none focus:outline-none ${
                                            isActiveInvoice
                                              ? 'bg-blue-600'
                                              : 'bg-white hover:bg-blue-600/40'
                                          }`}
                                        />
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <div aria-hidden="true" />
                                )}

                                <div aria-hidden="true" />
                              </div>
                              </>
                            );
                          })() : (
                            <>
                              {/* MONTHLY BILLS LIST */}
                              <div className="rounded-none overflow-hidden">
                                {visibleBills.map((bill, idx) => (
                                  <div
                                    key={bill.id}
                                    onClick={() => setSelectedBillId(bill.id)}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setSelectedBillId(bill.id);
                                      }
                                    }}
                                    className={`w-full px-3.5 sm:px-4 py-3 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left transition-colors cursor-pointer outline-none focus:outline-none group ${
                                      idx % 2 === 0 ? 'bg-white' : 'bg-neutral-100'
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-baseline gap-2 flex-wrap">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedBillId(bill.id);
                                          }}
                                          className="text-[12.5pt] font-semibold text-black group-hover:text-blue-600 transition-colors font-sans cursor-pointer outline-none focus:outline-none text-left"
                                          title={selectedLang === 'EN' ? 'Open official invoice' : 'Abrir factura oficial'}
                                        >
                                          {selectedLang === 'EN' ? bill.periodEn : bill.periodEs}
                                        </button>
                                        <span className="text-[10.25pt] font-mono font-normal text-neutral-600">
                                          #{bill.invoiceNumber}
                                        </span>
                                      </div>
                                      <p className="text-[11pt] font-normal text-neutral-700 font-sans mt-0.5 truncate">
                                        {selectedLang === 'EN' ? bill.planNameEn : bill.planNameEs} · {bill.cardLabel} ·{' '}
                                        <span className="font-semibold text-black group-hover:text-blue-600 transition-colors">
                                          {selectedLang === 'EN' ? bill.billingDateEn : bill.billingDateEs}
                                        </span>
                                      </p>
                                    </div>

                                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                                      <div className="text-left sm:text-right">
                                        <span className="block text-[11.5pt] font-bold text-black font-mono tabular-nums">
                                          ${bill.amount}.00 USD
                                        </span>
                                        <span className="block text-[8.5pt] font-mono font-bold uppercase tracking-wider text-emerald-700">
                                          {bill.status === 'paid'
                                            ? (selectedLang === 'EN' ? 'Paid' : 'Pagada')
                                            : (selectedLang === 'EN' ? 'Pending' : 'Pendiente')}
                                        </span>
                                      </div>
                                      <span
                                        className="text-neutral-700 group-hover:text-black inline-flex items-center justify-center shrink-0 transition-colors"
                                        aria-hidden="true"
                                      >
                                        <ChevronRight className="w-3.5 h-3.5 stroke-[2.2]" />
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>

                              {/* Bottom Pagination Footer: 6 items per page */}
                              {monthlyBills.length > 0 && (
                                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 pt-3 mt-1 w-full select-none">
                                  <div className="flex items-center gap-2 shrink-0 justify-self-start">
                                    <button
                                      type="button"
                                      disabled={!hasPrevBills}
                                      onClick={() => setBillsPage((p) => Math.max(1, Math.min(p, totalBillsPages) - 1))}
                                      aria-label={selectedLang === 'EN' ? 'Previous page' : 'Página anterior'}
                                      title={selectedLang === 'EN' ? 'Previous page' : 'Página anterior'}
                                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-[#1F1A14] flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                    >
                                      <ChevronLeft className="w-4 h-4 stroke-[2]" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!hasNextBills}
                                      onClick={() => setBillsPage((p) => Math.min(totalBillsPages, Math.min(p, totalBillsPages) + 1))}
                                      aria-label={selectedLang === 'EN' ? 'Next page' : 'Página siguiente'}
                                      title={selectedLang === 'EN' ? 'Next page' : 'Página siguiente'}
                                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-[#1F1A14] flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                    >
                                      <ChevronRight className="w-4 h-4 stroke-[2]" />
                                    </button>
                                  </div>

                                  <div
                                    className="flex items-center justify-center gap-2 justify-self-center"
                                    role="tablist"
                                    aria-label={selectedLang === 'EN' ? 'Monthly bills pages' : 'Páginas de facturas mensuales'}
                                  >
                                    {Array.from({ length: totalBillsPages }, (_, idx) => {
                                      const pageNum = idx + 1;
                                      const isActivePage = pageNum === currentBillsPage;
                                      return (
                                        <button
                                          key={pageNum}
                                          type="button"
                                          onClick={() => setBillsPage(pageNum)}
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
                            </>
                          )}
                        </div>
                      );

                      if (isBillsFullPage && typeof document !== 'undefined') {
                        return createPortal(
                          <div
                            className="fixed inset-0 z-[9999] bg-white overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 md:px-12 md:py-10 font-sans"
                            role="dialog"
                            aria-modal="true"
                            aria-label={selectedLang === 'EN' ? 'Monthly Bills Full Page' : 'Facturas Mensuales en Página Completa'}
                          >
                            <div className="max-w-5xl mx-auto w-full">
                              <div className="bg-[var(--index-card-bg)] rounded-[24px] sm:rounded-[28px] p-4 sm:p-6 md:p-8 shadow-xs text-neutral-900 transition-colors duration-500 ease-out">
                                {billsContent}
                              </div>
                            </div>
                          </div>,
                          document.body
                        );
                      }

                      return billsContent;
                    })()}
                  </div>
                  </div>
                </div>

                {/* Certificates Section */}
                <div id="voyager-certificates-section" className="w-full min-w-0 pt-[3em] space-y-1 scroll-mt-6 rounded-[24px]">
                  <div className="text-left">
                    <h3 className={`text-sm sm:text-[15.5px] font-bold tracking-wider ${isDarkMode ? 'text-slate-100' : 'text-neutral-900'} font-sans uppercase text-left`}>
                      <button
                        type="button"
                        onClick={() => handleExplainIndexCard('certificates')}
                        title={selectedLang === 'EN' ? 'Click to hear Voyager explain Certificates' : 'Haz clic para escuchar a Voyager explicar Certificados'}
                        aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain Certificates' : 'Haz clic para escuchar a Voyager explicar Certificados'}
                        className={`group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none ${
                          explainingSection === 'certificates' ? 'text-blue-600' : ''
                        }`}
                      >
                        <Volume2
                          className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 ${
                            explainingSection === 'certificates' ? 'text-blue-600 animate-pulse' : 'text-current'
                          }`}
                        />
                        <span>{selectedLang === 'EN' ? 'Certificates' : 'Certificados'}</span>
                      </button>
                    </h3>
                    <p className={`mt-1 text-[12pt] font-semibold not-italic ${isDarkMode ? 'text-slate-300' : 'text-neutral-700'} font-sans leading-relaxed text-left`}>
                      {selectedLang === 'EN'
                        ? 'Select each CEFR level to preview your official USA Voyager progress certificate and download it once approved.'
                        : 'Selecciona cada nivel MCER para ver tu certificado oficial de progreso USA Voyager y descargarlo cuando sea aprobado.'}
                    </p>
                  </div>

                  {/* USA VOYAGER PROGRESS CERTIFICATE (Positioned below Personal Information per user request) */}
                  <div className="w-full min-w-0 pt-[1.5em]">
                    <StudentCertificatePreview
                      user={user}
                      selectedLang={selectedLang}
                      onAskVoyager={onAskVoyager}
                      isDarkMode={isDarkMode}
                    />
                  </div>
                </div>

                {/* 📊 Lesson Analysis Section: Vintage Index Card matching the rest of the application */}
                <div className="w-full min-w-0 pt-[3em]">
                  <div className="text-left mb-3">
                    <h3 className={`text-sm sm:text-[15.5px] font-bold tracking-wider ${isDarkMode ? 'text-slate-100' : 'text-neutral-900'} font-sans uppercase text-left`}>
                      <button
                        type="button"
                        onClick={() => handleExplainIndexCard('analysis')}
                        title={selectedLang === 'EN' ? 'Click to hear Voyager explain Analysis & Suggestions' : 'Haz clic para escuchar a Voyager explicar Análisis y Sugerencias'}
                        aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain Analysis & Suggestions' : 'Haz clic para escuchar a Voyager explicar Análisis y Sugerencias'}
                        className={`group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none ${
                          explainingSection === 'analysis' ? 'text-blue-600' : ''
                        }`}
                      >
                        <Volume2
                          className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 ${
                            explainingSection === 'analysis' ? 'text-blue-600 animate-pulse' : 'text-current'
                          }`}
                        />
                        <span>{selectedLang === 'EN' ? 'Analysis & Suggestions' : 'Análisis y Sugerencias'}</span>
                      </button>
                    </h3>
                    <p className={`mt-1 text-[12pt] font-semibold not-italic ${isDarkMode ? 'text-slate-300' : 'text-neutral-700'} font-sans leading-relaxed text-left`}>
                      {selectedLang === 'EN'
                        ? 'Review your progress metrics in pronunciation, fluency, vocabulary, and confidence, and explore personalized lessons suggested by Voyager.'
                        : 'Revisa tus métricas de avance en pronunciación, fluidez, vocabulario y confianza, y explora lecciones personalizadas sugeridas por Voyager.'}
                    </p>
                  </div>

                  {/* VINTAGE INDEX-CARD TABS FOR GLOBAL GRADE, LESSON ANALYSIS & SUGGESTIONS */}
                  <div className="w-full flex items-end relative pt-2 px-[14px] sm:px-[15px] z-10 overflow-x-auto sm:overflow-visible max-w-full">
                    <div className="flex items-end gap-1.5 sm:gap-2 relative max-w-full">
                      {[
                        {
                          id: 'global' as const,
                          label: selectedLang === 'EN' ? 'Global Grade' : 'Calificación Global',
                          title: selectedLang === 'EN' ? 'View Global Grade breakdown (click again to hear Voyager explain)' : 'Ver desglose de Calificación Global (haz clic de nuevo para escuchar a Voyager)',
                        },
                        {
                          id: 'analysis' as const,
                          label: selectedLang === 'EN' ? 'Lesson Analysis' : 'Análisis de Lecciones',
                          title: selectedLang === 'EN' ? 'View Lesson Analysis (click again to hear Voyager explain)' : 'Ver Análisis de Lecciones (haz clic de nuevo para escuchar a Voyager)',
                        },
                        {
                          id: 'suggestions' as const,
                          label: selectedLang === 'EN' ? 'Suggestions' : 'Sugerencias',
                          title: selectedLang === 'EN' ? 'Lessons suggested by Voyager based on your analysis' : 'Lecciones sugeridas por Voyager según tu análisis',
                        },
                      ].map((tab, idx) => {
                        const isActive = activeAnalysisTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              if (tab.id === 'global' && activeAnalysisTab === 'global') {
                                triggerGradeVoiceExplanation();
                              } else if (tab.id === 'analysis' && activeAnalysisTab === 'analysis') {
                                if (typeof window !== 'undefined' && window.speechSynthesis) {
                                  try {
                                    window.speechSynthesis.cancel();
                                  } catch (err) {}
                                }
                                if (typeof onAskVoyager === 'function') {
                                  const prompt = selectedLang === 'EN'
                                    ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Explain this Lesson Analysis section in 2-3 engaging, clear sentences:
Tell the student that these metrics track their real conversational performance in pronunciation, fluency, vocabulary, and confidence, showing their growth and areas to reinforce.
MANDATORY: Speak aloud in your official Voyager voice only.`
                                    : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Explica esta sección de Análisis de Lecciones en 2 o 3 oraciones claras y motivadoras:
Dile al estudiante que estas métricas evalúan su desempeño real en pronunciación, fluidez, vocabulario y confianza, mostrando sus avances y áreas a reforzar.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;
                                  onAskVoyager(prompt);
                                }
                              } else {
                                setActiveAnalysisTab(tab.id);
                              }
                            }}
                            className={`group relative h-[48px] sm:h-[54px] px-3 sm:px-4 md:px-5 min-w-0 flex-initial flex flex-col items-center pt-2 sm:pt-2.5 pb-1.5 sm:pb-2 justify-center cursor-pointer transition-colors select-none ${
                              isActive
                                ? "bg-[var(--index-card-bg)] text-[var(--index-card-bg)] z-30 rounded-t-[14px] sm:rounded-t-[18px] -mb-[2px] after:content-[''] after:absolute after:-bottom-[3px] after:left-0 after:right-0 after:h-[5px] after:bg-[var(--index-card-bg)] after:z-30"
                                : 'bg-[var(--index-card-tab-inactive)] hover:bg-[var(--index-card-tab-hover)] text-[var(--index-card-tab-inactive)] hover:text-[var(--index-card-tab-hover)] rounded-t-[14px] sm:rounded-t-[18px] z-10'
                            }`}
                            title={tab.title}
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

                            {/* Tab Label */}
                            <div className="inline-flex items-center justify-center max-w-full px-0.5 leading-tight">
                              <span className={`text-[13.5px] sm:text-[15px] md:text-[16px] font-semibold leading-none text-center whitespace-nowrap ${
                                isActive ? 'text-[#1F1A14]' : 'text-[#221D17] group-hover:text-black'
                              }`}>
                                {tab.label}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Main IndexCard Body */}
                  <div 
                    id="voyager-analysis-progress-section" 
                    className="bg-[var(--index-card-bg)] rounded-b-[24px] sm:rounded-b-[28px] rounded-t-[14px] sm:rounded-t-[18px] p-3.5 sm:p-5 md:p-6 shadow-xs relative z-0 text-neutral-900 scroll-mt-6 transition-colors duration-500 ease-out"
                  >
                    {/* TAB 1: CALIFICACIÓN GLOBAL (Exploded Grade Breakdown Donut Chart) */}
                    {activeAnalysisTab === 'global' && (() => {
                      const gradeData = computeLetterGrade();
                      const pct = gradeData.hasData ? gradeData.average : 0;

                      return (
                        <div className="p-1 sm:p-2 space-y-3 animate-fade-in">
                          <p className="text-[11pt] font-semibold not-italic text-neutral-700 font-sans leading-relaxed text-left px-0.5">
                            {selectedLang === 'EN'
                              ? 'This chart shows how your four core skills—vocabulary, pronunciation, fluency, and confidence—combine to reach your current global grade. Click the center or any section to hear Voyager explain your results.'
                              : 'Esta gráfica muestra cómo tus cuatro habilidades principales —vocabulario, pronunciación, fluidez y confianza— se combinan para alcanzar tu calificación global actual. Haz clic en el centro o en cualquier sección para escuchar el análisis de Voyager.'}
                          </p>
                          <div className="w-full rounded-2xl bg-white p-4 sm:p-5">
                            <GradeBreakdownDonutChart
                              gradeLabel={gradeData.displayLabel}
                              averagePct={pct}
                              vocabScore={gradeData.vocab}
                              pronScore={gradeData.pron}
                              fluScore={gradeData.flu}
                              confScore={gradeData.conf}
                              selectedLang={selectedLang}
                              isDarkMode={false}
                              onCenterClick={triggerGradeVoiceExplanation}
                              onSegmentClick={(seg) => {
                                const prompt = selectedLang === 'EN'
                                  ? `[AUTO_SYSTEM: The student clicked the "${seg.label}" slice (${seg.sharePct}% share of their grade, individual score ${seg.score}%) in the Global Grade circle graph showing how they reached ${gradeData.grade} (${pct}%). In 2 to 3 concise sentences in your official Voyager voice, explain how ${seg.label} contributed to reaching this grade and give one practical next step to raise it.]`
                                  : `[AUTO_SYSTEM: El estudiante hizo clic en la sección "${seg.label}" (${seg.sharePct}% de su calificación, puntaje individual ${seg.score}%) en la gráfica circular de Calificación Global que muestra cómo alcanzó ${gradeData.grade} (${pct}%). En 2 a 3 oraciones claras usando tu voz oficial de Voyager, explica cómo ${seg.label} contribuyó a alcanzar esta calificación y ofrece un paso práctico para mejorarla.]`;
                                onAskVoyager(prompt);
                              }}
                            />
                          </div>
                        </div>
                      );
                    })()}

                    {/* TAB 2: ANÁLISIS DE LECCIONES (Score Circular Rings Section — synced 1:1 in color & real percentages with Calificación Global) */}
                    {activeAnalysisTab === 'analysis' && (() => {
                      const metricSupportRuleEn = 'IMPORTANT VOYAGER MANDATE FOR INTERACTIVE GRAPH ANALYSIS: As Voyager, when the user clicks this graph or metric, you MUST analyze and explain in natural dynamic language: 1) What this graph/chart represents, 2) What the user\'s current real data/percentage means, 3) Why this metric matters for their real-world English communication and citizenship/immersion goals, and 4) What key conclusion or actionable recommendation can be drawn. Do NOT use fixed static scripts or simply repeat numbers. Do NOT teach an English lesson or ask practice questions in this response.';
                      const metricSupportRuleEs = 'REGLA Y MANDATO OBLIGATORIO DE VOYAGER PARA ANÁLISIS DE GRÁFICAS: Como Voyager, cuando el usuario hace clic en esta gráfica o métrica, DEBES explicar y analizar en lenguaje natural y dinámico: 1) Qué representa la gráfica, 2) Qué significan sus datos reales actuales y porcentaje, 3) Por qué importa esta métrica para su comunicación real en inglés y sus metas (como ciudadanía o inserción laboral), y 4) Qué conclusión o recomendación clave se puede sacar. NO uses textos fijos ni te limites a repetir números. NO des una clase de inglés ni hagas preguntas de práctica en esta respuesta.';

                      const gradeInfo = computeLetterGrade();

                      const statItems = [
                        {
                          title: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación',
                          val: gradeInfo.pron,
                          displayText: `${gradeInfo.pron}%`,
                          color: GRADE_SKILL_COLORS.pron,
                          sub: selectedLang === 'EN' 
                            ? 'Accuracy score after 30 days practice' 
                            : 'Puntuación de precisión después de 30 días',
                          prompt: selectedLang === 'EN'
                            ? `[AUTO_SYSTEM: The user clicked on their Pronunciation metric (${gradeInfo.pron}%). Explain what this metric means, how speech accuracy is evaluated, and what steps to take to improve it. ${metricSupportRuleEn}]`
                            : `[AUTO_SYSTEM: El usuario hizo clic en su métrica de Pronunciación (${gradeInfo.pron}%). Explícale qué significa esta métrica, cómo se mide la precisión al hablar y qué pasos tomar para mejorarla. ${metricSupportRuleEs}]`
                        },
                        {
                          title: selectedLang === 'EN' ? 'Fluency' : 'Fluidez',
                          val: gradeInfo.flu,
                          displayText: `${gradeInfo.flu}%`,
                          color: GRADE_SKILL_COLORS.flu,
                          sub: selectedLang === 'EN' 
                            ? 'Improvement in natural conversation flow' 
                            : 'Mejora en el flujo natural de conversación',
                          prompt: selectedLang === 'EN'
                            ? `[AUTO_SYSTEM: The user clicked on their Fluency metric (${gradeInfo.flu}%). Explain what this metric means, how conversation flow is evaluated, and actions to improve it. ${metricSupportRuleEn}]`
                            : `[AUTO_SYSTEM: El usuario hizo clic en su métrica de Fluidez (${gradeInfo.flu}%). Explícale qué significa esta métrica, cómo se evalúa el ritmo conversacional y acciones para mejorarla. ${metricSupportRuleEs}]`
                        },
                        {
                          title: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario',
                          val: gradeInfo.vocab,
                          displayText: `${gradeInfo.vocab}%`,
                          color: GRADE_SKILL_COLORS.vocab,
                          sub: selectedLang === 'EN' 
                            ? 'New words retained after real use' 
                            : 'Palabras nuevas retenidas tras su uso real',
                          prompt: selectedLang === 'EN'
                            ? `[AUTO_SYSTEM: The user clicked on their Vocabulary metric (${gradeInfo.vocab}%). Explain what this metric means, how word retention is tracked, and strategies to improve active vocabulary. ${metricSupportRuleEn}]`
                            : `[AUTO_SYSTEM: El usuario hizo clic en su métrica de Vocabulario (${gradeInfo.vocab}%). Explícale qué significa esta métrica, cómo se registra la retención y estrategias para mejorar el vocabulario activo. ${metricSupportRuleEs}]`
                        },
                        {
                          title: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
                          val: gradeInfo.conf,
                          displayText: `${gradeInfo.conf}%`,
                          color: GRADE_SKILL_COLORS.conf,
                          sub: selectedLang === 'EN' 
                            ? 'Users reporting speaking with more security' 
                            : 'Usuarios que reportan hablar con más seguridad',
                          prompt: selectedLang === 'EN'
                            ? `[AUTO_SYSTEM: The user clicked on their Confidence metric (${gradeInfo.conf}%). Explain what this metric means and practical recommendations on how to build speaking confidence. ${metricSupportRuleEn}]`
                            : `[AUTO_SYSTEM: El usuario hizo clic en su métrica de Confianza (${gradeInfo.conf}%). Explícale qué significa esta métrica y recomendaciones prácticas sobre cómo desarrollar mayor confianza al hablar. ${metricSupportRuleEs}]`
                        }
                      ];

                      const radius = 38;
                      const strokeWidth = 11;
                      const circumference = 2 * Math.PI * radius; // ~238.76

                      return (
                        <div className="p-1 sm:p-2 space-y-3">
                          <p className="text-[11pt] font-semibold not-italic text-neutral-700 font-sans leading-relaxed text-left px-0.5">
                            {selectedLang === 'EN'
                              ? 'These metrics track your conversational performance across pronunciation, fluency, vocabulary, and confidence. Click any circle to hear Voyager analyze your progress and recommend next steps.'
                              : 'Estas métricas evalúan tu desempeño conversacional en pronunciación, fluidez, vocabulario y confianza. Haz clic en cualquier círculo para escuchar el análisis de Voyager y tus próximos pasos.'}
                          </p>
                          <div className="w-full rounded-2xl bg-white p-4 sm:p-5">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4">
                            {statItems.map((item, idx) => {
                              const pct = Math.max(0, Math.min(100, item.val));
                              const strokeDashoffset = circumference - (pct / 100) * circumference;

                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => {
                                    if ((item as any).onClick) (item as any).onClick();
                                    else if ((item as any).prompt) onAskVoyager((item as any).prompt);
                                  }}
                                  className="flex flex-col items-center text-center group cursor-pointer hover:scale-105 active:scale-95 transition-all duration-200 focus:outline-none p-2 rounded-xl border border-transparent"
                                  title={selectedLang === 'EN' ? `Click to ask Voyager about ${item.title}` : `Haz clic para que Voyager te explique ${item.title}`}
                                >
                                  {/* SVG Donut Circle */}
                                  <div className="relative w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center my-0.5">
                                    <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90 transform group-hover:scale-110 transition-all duration-300">
                                      {/* Background Dark Arc */}
                                      <circle
                                        cx="50"
                                        cy="50"
                                        r={radius}
                                        fill="transparent"
                                        stroke={isDarkMode ? '#1E293B' : '#333333'}
                                        strokeWidth={strokeWidth}
                                      />
                                      {/* Foreground Arc matching Calificación Global category color */}
                                      <circle
                                        cx="50"
                                        cy="50"
                                        r={radius}
                                        fill="transparent"
                                        stroke={item.color}
                                        strokeWidth={strokeWidth}
                                        strokeDasharray={circumference}
                                        strokeDashoffset={strokeDashoffset}
                                        strokeLinecap="butt"
                                        className="transition-all duration-700 ease-out group-hover:brightness-105"
                                      />
                                    </svg>

                                    {/* Percentage / Letter Grade Text Centered */}
                                    <div className="absolute inset-0 flex items-center justify-center">
                                      <span className={`text-xl sm:text-2xl font-bold font-sans tracking-tight ${isDarkMode ? 'text-white' : 'text-neutral-900'} transition-colors`}>
                                        {item.displayText || `${pct}%`}
                                      </span>
                                    </div>
                                  </div>

                                  {/* Metric Title: Demi-Bold (font-semibold) */}
                                  <h5 className={`text-[10pt] sm:text-[11.5pt] font-semibold ${isDarkMode ? 'text-slate-100 group-hover:text-blue-400' : 'text-neutral-900 group-hover:text-blue-600'} mt-1 font-sans tracking-tight transition-colors`}>
                                    {item.title}
                                  </h5>

                                  {/* Subtitle description (+1pt) */}
                                  <p className={`text-[10pt] sm:text-[10.4pt] ${isDarkMode ? 'text-slate-400' : 'text-neutral-600'} font-sans font-normal mt-0.5 leading-tight max-w-[165px]`}>
                                    {item.sub}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* TAB 2: SUGERENCIAS (Voyager-recommended class teasers up to 12 max — click for explanation, English level, circle graphs, membership limits & explicit acceptance) */}
                    {activeAnalysisTab === 'suggestions' && (() => {
                      const MAX_SUGGESTED_CLASSES = 12;
                      const suggestionsPerPage = 3;
                      const unlockedCap = Math.min(visibleSuggestionsCap, MAX_SUGGESTED_CLASSES);
                      const cappedAvailableSuggestions = voyagerAnalysisSuggestions
                        .slice(0, unlockedCap)
                        .filter((s) => !s.isAccepted);
                      const remainingToUnlock = voyagerAnalysisSuggestions
                        .slice(unlockedCap, MAX_SUGGESTED_CLASSES)
                        .filter((s) => !s.isAccepted);

                      // Membership plan allowance for active (non-completed) Voyager suggested classes — SINGLE SOURCE OF TRUTH
                      const livePlanSpec = getMembershipPlanSpec(user.plan);
                      const normalizedPlan = livePlanSpec.id;
                      const isPaidPlan = normalizedPlan === 'BASIC' || normalizedPlan === 'PRO';
                      const canAddMoreSuggestions = isPaidPlan && remainingToUnlock.length > 0;
                      const totalSuggestionsPages = Math.max(1, Math.ceil(cappedAvailableSuggestions.length / suggestionsPerPage));
                      const currentSuggestionsPage = Math.min(suggestionsPage, totalSuggestionsPages);
                      const startIdx = (currentSuggestionsPage - 1) * suggestionsPerPage;
                      const visibleSuggestions = cappedAvailableSuggestions.slice(startIdx, startIdx + suggestionsPerPage);
                      const planLabel = selectedLang === 'EN' ? livePlanSpec.labelEn : livePlanSpec.labelEs;
                      const maxVoyagerActiveLimit = livePlanSpec.maxActiveVoyagerLessons;
                      const activeVoyagerCount = teacherAssignments.filter(
                        (a) =>
                          a.origin === 'voyager' &&
                          a.status !== 'COMPLETED' &&
                          a.status !== 'GRADED' &&
                          (a.progressPercentage ?? 0) < 100
                      ).length;
                      const canAcceptByPlan = maxVoyagerActiveLimit > 0 && activeVoyagerCount < maxVoyagerActiveLimit;

                      const selectedSuggestion = selectedSuggestionId
                        ? cappedAvailableSuggestions.find((s) => s.id === selectedSuggestionId) || null
                        : null;

                      const handleAcceptSuggestedClass = async (sug: typeof voyagerAnalysisSuggestions[number]) => {
                        if (!canAcceptByPlan || isAcceptingSuggestion) return;
                        setIsAcceptingSuggestion(true);
                        try {
                          const created = await assignHomeworkToStudent({
                            studentId: user.studentId || (user as any)?.id || 'STU-001',
                            teacherName: 'USA Voyager',
                            title: sug.title,
                            description: sug.explanation,
                            objective: sug.objective,
                            category: sug.category,
                            level: sug.level,
                            estimatedMinutes: sug.estimatedMinutes,
                            lessonId: sug.lessonId,
                            dueDate: selectedLang === 'EN' ? 'Next Session' : 'Próxima Sesión',
                            status: 'PENDING',
                            progressPercentage: 0,
                            origin: 'voyager',
                          } as any);

                          const newAssignment: UnifiedAssignment = {
                            id: created.id,
                            studentId: created.studentId,
                            teacherName: 'USA Voyager',
                            lessonId: sug.lessonId,
                            title: sug.title,
                            instructions: sug.explanation,
                            objective: sug.objective,
                            category: sug.category,
                            level: sug.level,
                            estimatedMinutes: sug.estimatedMinutes,
                            assignedDate: new Date().toLocaleDateString(),
                            dueDate: selectedLang === 'EN' ? 'Next Session' : 'Próxima Sesión',
                            status: 'PENDING',
                            progressPercentage: 0,
                            isDemo: true,
                            origin: 'voyager',
                          };

                          setTeacherAssignments((prev) =>
                            prev.some((a) => a.lessonId === newAssignment.lessonId)
                              ? prev
                              : [newAssignment, ...prev]
                          );
                          if (typeof window !== 'undefined') {
                            window.dispatchEvent(new Event('voyager_assignments_updated'));
                          }
                          emitVoyagerEcosystemEvent({
                            kind: 'lesson_accepted',
                            sourceCard: 'analysis_suggestions',
                            lessonTitle: sug.title,
                            plan: normalizedPlan,
                            summaryEn: `Student accepted suggested lesson "${sug.title}" (${activeVoyagerCount + 1}/${maxVoyagerActiveLimit} active slots on ${livePlanSpec.labelEn} plan).`,
                            summaryEs: `El estudiante aceptó la clase sugerida "${sug.title}" (${activeVoyagerCount + 1}/${maxVoyagerActiveLimit} espacios activos en plan ${livePlanSpec.labelEs}).`,
                          });
                          setAcceptedConfirmation({ title: sug.title, assignment: newAssignment });
                          setSelectedSuggestionId(null);
                        } finally {
                          setIsAcceptingSuggestion(false);
                        }
                      };

                      // 1. Inline confirmation banner after accepting a suggested class
                      if (acceptedConfirmation) {
                        return (
                          <div className="p-1 sm:p-2 space-y-4 animate-fade-in text-left">
                            <div className="flex items-center justify-start gap-2.5">
                              <button
                                type="button"
                                onClick={() => setAcceptedConfirmation(null)}
                                aria-label={selectedLang === 'EN' ? 'Back to suggestions' : 'Volver a sugerencias'}
                                className="w-8 h-8 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 outline-none focus:outline-none"
                              >
                                <ChevronLeft className="w-4 h-4 stroke-[2]" />
                              </button>
                              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-800 font-mono">
                                {selectedLang === 'EN' ? 'Back to Suggestions' : 'Volver a Sugerencias'}
                              </span>
                            </div>

                            <div className="flex items-start gap-3 pt-1">
                              <CheckCircle2 className="w-6 h-6 text-[#059669] shrink-0 mt-0.5" />
                              <div className="space-y-1.5">
                                <h5 className="text-sm sm:text-base font-bold text-neutral-900 font-sans">
                                  {selectedLang === 'EN' ? 'Class accepted and added to your Lessons' : 'Clase aceptada y agregada a tus Lecciones'}
                                </h5>
                                <p className="text-[11pt] font-normal text-neutral-700 font-sans leading-relaxed">
                                  {selectedLang === 'EN'
                                    ? `"${acceptedConfirmation.title}" is now available in your Lessons under Voyager (${activeVoyagerCount}/${maxVoyagerActiveLimit} active slots used on your ${planLabel} plan).`
                                    : `"${acceptedConfirmation.title}" ya está disponible en tus Lecciones dentro de Voyager (${activeVoyagerCount}/${maxVoyagerActiveLimit} espacios activos usados en tu plan ${planLabel}).`}
                                </p>
                                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const target = acceptedConfirmation.assignment;
                                      setAcceptedConfirmation(null);
                                      if (typeof onStartLesson === 'function') {
                                        onStartLesson(target, target);
                                      }
                                    }}
                                    className="h-9 px-5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold uppercase tracking-wide transition-all active:scale-95 cursor-pointer inline-flex items-center gap-1.5 outline-none focus:outline-none"
                                  >
                                    <Play className="w-3.5 h-3.5 fill-current" />
                                    <span>{selectedLang === 'EN' ? 'Practice Now' : 'Practicar Ahora'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAcceptedConfirmation(null)}
                                    className="h-9 px-4 rounded-full bg-white hover:bg-neutral-100 text-neutral-900 text-xs font-semibold transition-colors cursor-pointer"
                                  >
                                    {selectedLang === 'EN' ? 'Explore More Suggestions' : 'Ver Más Sugerencias'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      }

                      // 2. Inline Detail View when a Suggested Class is clicked (UnifiedLessonDetailCard)
                      if (selectedSuggestion) {
                        const planUsageSummary =
                          maxVoyagerActiveLimit === 0
                            ? (selectedLang === 'EN'
                                ? '0 suggested classes included'
                                : '0 clases sugeridas incluidas')
                            : (selectedLang === 'EN'
                                ? `${activeVoyagerCount} of ${maxVoyagerActiveLimit} active classes`
                                : `${activeVoyagerCount} de ${maxVoyagerActiveLimit} clases activas`);

                        const scrollToMembershipPlans = () => {
                          setSelectedSuggestionId(null);
                          setActivePaymentsTab('packages');
                          setTimeout(() => {
                            const el = document.getElementById('voyager-payments-index-card');
                            if (el) {
                              el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }
                          }, 50);
                        };

                        return (
                          <UnifiedLessonDetailCard
                            selectedLang={selectedLang}
                            backLabel={selectedLang === 'EN' ? 'Back to Suggestions' : 'Volver a Sugerencias'}
                            onBack={() => {
                              handleStopVoiceExplanation();
                              setSelectedSuggestionId(null);
                            }}
                            lessonId={selectedSuggestion.lessonId}
                            title={selectedSuggestion.title}
                            level={selectedSuggestion.level}
                            category={selectedSuggestion.category}
                            estimatedMinutes={selectedSuggestion.estimatedMinutes}
                            description={selectedSuggestion.explanation}
                            objective={selectedSuggestion.objective}
                            whyHeading={selectedLang === 'EN' ? 'Why Voyager Suggests This Class' : 'Por Qué te Sugerimos Esta Clase'}
                            whyText={selectedSuggestion.whySuggested}
                            whyExtraNote={
                              canAcceptByPlan
                                ? (selectedLang === 'EN'
                                    ? 'Suggested classes are not added automatically. Click Accept Class to add this lesson to your active Voyager lessons.'
                                    : 'Las clases sugeridas no se agregan automáticamente. Haz clic en Aceptar Clase para sumarla a tus lecciones activas de Voyager.')
                                : undefined
                            }
                            circleGraphs={selectedSuggestion.circleGraphs as any}
                            planSpec={livePlanSpec}
                            planUsageSummary={planUsageSummary}
                            isAudioPlaying={isLessonIntroSpeaking}
                            onReplayAudio={() =>
                              handleTriggerLessonIntro({
                                id: selectedSuggestion.lessonId,
                                title: selectedSuggestion.title,
                                subtitle: selectedSuggestion.explanation,
                                objective: selectedSuggestion.objective,
                                category: selectedSuggestion.category,
                                level: selectedSuggestion.level,
                                estimatedMinutes: selectedSuggestion.estimatedMinutes,
                              })
                            }
                            onStopAudio={handleStopVoiceExplanation}
                            onAskVoyager={onAskVoyager}
                            planBlockedNotice={
                              !canAcceptByPlan
                                ? {
                                    disabledActionLabel: selectedLang === 'EN' ? 'Accept Class' : 'Aceptar Clase',
                                    onViewPlans: scrollToMembershipPlans,
                                    message:
                                      maxVoyagerActiveLimit === 0
                                        ? (selectedLang === 'EN'
                                            ? `Your Free membership plan does not allow adding suggested classes. Suggested classes are never added automatically—upgrade to Basic (up to ${getMembershipPlanSpec('BASIC').maxActiveVoyagerLessons} active) or Pro (up to ${getMembershipPlanSpec('PRO').maxActiveVoyagerLessons} active) to accept this class.`
                                            : `Tu plan de membresía Gratis no permite agregar clases sugeridas. Las clases sugeridas no se agregan automáticamente; actualiza a Básico (hasta ${getMembershipPlanSpec('BASIC').maxActiveVoyagerLessons} activas) o Pro (hasta ${getMembershipPlanSpec('PRO').maxActiveVoyagerLessons} activas) para aceptar esta clase.`)
                                        : (selectedLang === 'EN'
                                            ? `You have reached the active limit of your ${planLabel} plan (${activeVoyagerCount}/${maxVoyagerActiveLimit} active Voyager classes). Complete an active class or upgrade your plan before accepting a new suggestion.`
                                            : `Has alcanzado el límite activo de tu plan ${planLabel} (${activeVoyagerCount}/${maxVoyagerActiveLimit} clases activas de Voyager). Completa una clase activa o mejora tu plan antes de aceptar una nueva sugerencia.`),
                                  }
                                : undefined
                            }
                            actions={
                              canAcceptByPlan ? (
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <button
                                    type="button"
                                    disabled={isAcceptingSuggestion}
                                    onClick={() => handleAcceptSuggestedClass(selectedSuggestion)}
                                    className="h-9 px-5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold uppercase tracking-wide transition-all active:scale-95 cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5 outline-none focus:outline-none"
                                  >
                                    <Check className="w-4 h-4 stroke-[2.5]" />
                                    <span>
                                      {isAcceptingSuggestion
                                        ? (selectedLang === 'EN' ? 'Adding...' : 'Agregando...')
                                        : (selectedLang === 'EN' ? 'Accept Class' : 'Aceptar Clase')}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleStopVoiceExplanation();
                                      setSelectedSuggestionId(null);
                                    }}
                                    className="h-9 px-4 rounded-full bg-white hover:bg-neutral-100 text-neutral-900 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center"
                                  >
                                    {selectedLang === 'EN' ? 'Cancel' : 'Cancelar'}
                                  </button>
                                </div>
                              ) : undefined
                            }
                            pagination={(() => {
                              const currentIdx = cappedAvailableSuggestions.findIndex((s) => s.id === selectedSuggestion.id);
                              if (currentIdx < 0 || cappedAvailableSuggestions.length <= 1) return undefined;
                              const openSug = (target: typeof cappedAvailableSuggestions[number]) => {
                                setSelectedSuggestionId(target.id);
                                handleTriggerLessonIntro({
                                  id: target.lessonId,
                                  title: target.title,
                                  subtitle: target.explanation,
                                  objective: target.objective,
                                  category: target.category,
                                  level: target.level,
                                  estimatedMinutes: target.estimatedMinutes,
                                });
                              };
                              return {
                                currentIndex: currentIdx,
                                total: cappedAvailableSuggestions.length,
                                onPrev: () => {
                                  const prev = cappedAvailableSuggestions[Math.max(0, currentIdx - 1)];
                                  if (prev) openSug(prev);
                                },
                                onNext: () => {
                                  const next = cappedAvailableSuggestions[Math.min(cappedAvailableSuggestions.length - 1, currentIdx + 1)];
                                  if (next) openSug(next);
                                },
                                onSelectIndex: (dotIdx) => {
                                  const target = cappedAvailableSuggestions[dotIdx];
                                  if (target) openSug(target);
                                },
                              };
                            })()}
                          />
                        );
                      }

                      // 3. Default Suggestions Grid (3 unique cards per page — click to review & accept)
                      return (
                        <div className="p-1 sm:p-2 space-y-4 animate-fade-in text-left">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-3">
                              <h4 className="text-sm sm:text-[15.5px] font-bold tracking-wider text-neutral-900 font-mono uppercase">
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleStopVoiceExplanation();
                                    const prompt = selectedLang === 'EN'
                                      ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly and warmly to the student in English using your official Voyager voice.
The student clicked the voice icon next to "Suggested Classes" in the Suggestions tab.
In 2 to 3 concise, encouraging sentences, explain how Voyager recommends these personalized classes based on their current lesson analysis, that clicking any card shows its English level and why it fits them, and that suggested classes are never added automatically until they choose to accept them according to their ${planLabel} plan (${activeVoyagerCount} of ${maxVoyagerActiveLimit} active Voyager classes used).
MANDATORY: Speak aloud in your official Voyager voice only.`
                                      : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente y con calidez al estudiante en español usando tu voz oficial de Voyager.
El estudiante hizo clic en el ícono de voz junto a "Clases Sugeridas" en la pestaña Sugerencias.
En 2 a 3 oraciones claras y motivadoras, explica cómo Voyager recomienda estas clases personalizadas a partir de su análisis de lecciones actual, que al hacer clic en cualquier tarjeta puede ver el nivel de inglés y la explicación, y que las clases sugeridas no se agregan automáticamente hasta que decida aceptarlas según su plan ${planLabel} (${activeVoyagerCount} de ${maxVoyagerActiveLimit} clases activas de Voyager en uso).
OBLIGATORIO: Habla en voz alta únicamente con tu voz oficial de Voyager.`;
                                    onAskVoyager(prompt);
                                  }}
                                  title={selectedLang === 'EN' ? 'Click to hear Voyager explain Suggested Classes' : 'Haz clic para escuchar a Voyager explicar Clases Sugeridas'}
                                  aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain Suggested Classes' : 'Haz clic para escuchar a Voyager explicar Clases Sugeridas'}
                                  className="group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none"
                                >
                                  <Volume2 className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 text-current" />
                                  <span>{selectedLang === 'EN' ? 'Suggested Classes' : 'Clases Sugeridas'}</span>
                                </button>
                              </h4>

                              {/* Add more suggested lessons (+) — Paid plans (Basic / Pro) only */}
                              {canAddMoreSuggestions && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextCap = Math.min(MAX_SUGGESTED_CLASSES, visibleSuggestionsCap + suggestionsPerPage);
                                    const nextAvailableCount = voyagerAnalysisSuggestions
                                      .slice(0, nextCap)
                                      .filter((s) => !s.isAccepted).length;
                                    const targetPage = Math.max(1, Math.ceil(nextAvailableCount / suggestionsPerPage));
                                    setVisibleSuggestionsCap(nextCap);
                                    setSuggestionsPage(targetPage);
                                  }}
                                  title={
                                    selectedLang === 'EN'
                                      ? `Add more suggested lessons (${unlockedCap}/12 max)`
                                      : `Agregar más clases sugeridas (${unlockedCap}/12 máx.)`
                                  }
                                  aria-label={
                                    selectedLang === 'EN'
                                      ? 'Add more suggested lessons'
                                      : 'Agregar más clases sugeridas'
                                  }
                                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer shrink-0 outline-none focus:outline-none"
                                >
                                  <Plus className="w-4 h-4 stroke-[2.4]" />
                                </button>
                              )}
                            </div>

                            <p className="text-[11pt] font-semibold not-italic text-neutral-700 font-sans leading-relaxed text-left">
                              {selectedLang === 'EN'
                                ? 'Based on your current analysis, Voyager recommends these lessons. Click any class to review its English level, explanation, and choose whether to accept it according to your membership plan.'
                                : 'Según tu análisis actual, Voyager sugiere estas clases. Haz clic en cualquiera para ver su nivel de inglés, explicación y decidir si deseas aceptarla según tu plan de membresía.'}
                            </p>
                          </div>

                          {visibleSuggestions.length > 0 ? (
                            <div className="w-full rounded-2xl bg-white p-4 sm:p-5">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5 w-full">
                              {visibleSuggestions.map((rec) => {
                                return (
                                  <button
                                    key={rec.id}
                                    type="button"
                                    onClick={() => {
                                      setSelectedSuggestionId(rec.id);
                                      handleTriggerLessonIntro({
                                        id: rec.lessonId,
                                        title: rec.title,
                                        subtitle: rec.explanation,
                                        objective: rec.objective,
                                        category: rec.category,
                                        level: rec.level,
                                        estimatedMinutes: rec.estimatedMinutes,
                                      });
                                    }}
                                    title={
                                      selectedLang === 'EN'
                                        ? `Inspect ${rec.title} details`
                                        : `Ver detalles de ${rec.title}`
                                    }
                                    className="group flex flex-col justify-start text-left cursor-pointer focus:outline-none"
                                  >
                                    {/* Square Focused Vintage Americana Thumbnail (guaranteed unique) */}
                                    <div className="relative w-full aspect-square rounded-2xl overflow-hidden shrink-0">
                                      <LessonClassIcon
                                        lessonId={rec.lessonId}
                                        title={rec.title}
                                        category={rec.category}
                                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                      />
                                    </div>

                                    {/* Clean Teaser Metadata (No progress report — moves to Voyager Lessons once accepted) */}
                                    <div className="mt-2.5 text-left w-full">
                                      <h5 className="text-[10pt] sm:text-[11.5pt] font-semibold text-neutral-900 font-sans tracking-tight leading-snug group-hover:text-blue-600 transition-colors line-clamp-2 text-left">
                                        {rec.title}
                                      </h5>

                                      <div className="mt-1 flex items-center justify-start gap-1.5 text-[9.25pt] font-normal text-neutral-700 font-sans leading-none">
                                        <span>{selectedLang === 'EN' ? `Level ${rec.level}` : `Nivel ${rec.level}`}</span>
                                        <span className="text-neutral-400">·</span>
                                        <span>{rec.estimatedMinutes} min</span>
                                      </div>

                                      <p className="text-[11pt] sm:text-[11.4pt] text-black font-sans font-normal leading-tight text-left line-clamp-3 mt-1.5">
                                        {rec.explanation}
                                      </p>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                            </div>
                          ) : (
                            <div className="py-6 text-left space-y-3">
                              <p className="text-[10pt] sm:text-[11.5pt] font-normal text-neutral-700 font-sans">
                                {canAddMoreSuggestions
                                  ? (selectedLang === 'EN'
                                      ? 'You have accepted all currently shown suggestions. Load more Voyager suggestions below (up to 12 total).'
                                      : 'Ya aceptaste todas las sugerencias mostradas. Agrega más sugerencias de Voyager abajo (hasta 12 en total).')
                                  : (selectedLang === 'EN'
                                      ? 'You have already accepted all available Voyager suggestions (max 12). Complete your active lessons to unlock new personalized recommendations.'
                                      : 'Ya aceptaste todas las sugerencias disponibles de Voyager (máx. 12). Completa tus lecciones activas para recibir nuevas recomendaciones personalizadas.')}
                              </p>
                              {canAddMoreSuggestions && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextCap = Math.min(MAX_SUGGESTED_CLASSES, visibleSuggestionsCap + suggestionsPerPage);
                                    setVisibleSuggestionsCap(nextCap);
                                    setSuggestionsPage(1);
                                  }}
                                  className="h-9 px-4 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white text-xs font-semibold transition-colors active:scale-95 cursor-pointer inline-flex items-center gap-1.5 outline-none focus:outline-none"
                                >
                                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                                  <span>{selectedLang === 'EN' ? 'More suggestions' : 'Más sugerencias'}</span>
                                </button>
                              )}
                            </div>
                          )}

                          {/* Bottom Pagination (Only shown when more than 1 page) */}
                          {visibleSuggestions.length > 0 && totalSuggestionsPages > 1 && (
                            <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 w-full">
                              <div className="flex items-center gap-2 shrink-0 justify-self-start">
                                {currentSuggestionsPage > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => setSuggestionsPage(p => Math.max(1, Math.min(p, totalSuggestionsPages) - 1))}
                                    aria-label={selectedLang === 'EN' ? 'Previous suggestions' : 'Sugerencias anteriores'}
                                    title={selectedLang === 'EN' ? 'Previous suggestions' : 'Sugerencias anteriores'}
                                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                  >
                                    <ChevronLeft className="w-4 h-4 stroke-[2]" />
                                  </button>
                                )}
                                {currentSuggestionsPage < totalSuggestionsPages && (
                                  <button
                                    type="button"
                                    onClick={() => setSuggestionsPage(p => Math.min(totalSuggestionsPages, Math.min(p, totalSuggestionsPages) + 1))}
                                    aria-label={selectedLang === 'EN' ? 'Next suggestions' : 'Siguientes sugerencias'}
                                    title={selectedLang === 'EN' ? 'Next suggestions' : 'Siguientes sugerencias'}
                                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer outline-none focus:outline-none"
                                  >
                                    <ChevronRight className="w-4 h-4 stroke-[2]" />
                                  </button>
                                )}
                              </div>

                              <div
                                className="flex items-center justify-center gap-2 justify-self-center"
                                role="tablist"
                                aria-label={selectedLang === 'EN' ? 'Suggestion pages' : 'Páginas de sugerencias'}
                              >
                                {Array.from({ length: totalSuggestionsPages }, (_, idx) => {
                                  const pageNum = idx + 1;
                                  const isActivePage = pageNum === currentSuggestionsPage;
                                  return (
                                    <button
                                      key={pageNum}
                                      type="button"
                                      onClick={() => setSuggestionsPage(pageNum)}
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
                      );
                    })()}
                  </div>
                </div>

                {/* Lessons Section */}
                <div className="w-full min-w-0 pt-[3em] space-y-1">
                  <div className="text-left">
                    <h3 className={`text-sm sm:text-[15.5px] font-bold tracking-wider ${isDarkMode ? 'text-slate-100' : 'text-neutral-900'} font-sans uppercase text-left`}>
                      <button
                        type="button"
                        onClick={() => handleExplainIndexCard('lessons')}
                        title={selectedLang === 'EN' ? 'Click to hear Voyager explain Lessons' : 'Haz clic para escuchar a Voyager explicar Lecciones'}
                        aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain Lessons' : 'Haz clic para escuchar a Voyager explicar Lecciones'}
                        className={`group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none ${
                          explainingSection === 'lessons' ? 'text-blue-600' : ''
                        }`}
                      >
                        <Volume2
                          className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 ${
                            explainingSection === 'lessons' ? 'text-blue-600 animate-pulse' : 'text-current'
                          }`}
                        />
                        <span>{selectedLang === 'EN' ? 'Lessons' : 'Lecciones'}</span>
                      </button>
                    </h3>
                    <p className={`mt-1 text-[12pt] font-semibold not-italic ${isDarkMode ? 'text-slate-300' : 'text-neutral-700'} font-sans leading-relaxed text-left`}>
                      {selectedLang === 'EN'
                        ? 'Explore your assigned, in-progress, and completed lessons, and click any card to practice directly with Voyager.'
                        : 'Explora tus lecciones asignadas, en proceso y completadas, y haz clic en cualquier tarjeta para practicar con Voyager.'}
                    </p>
                  </div>

                  {/* 🌟 Lesson Progress Tabs Section (Calendar-style folder tabs with horizontal progress bars) */}
                  <div id="voyager-lessons-section" className="pt-[1.5em] scroll-mt-6 rounded-[24px] overflow-visible">
                    <RecommendedProLessonsCarousel
                      user={user}
                      scores={{
                        pronunciation: scores?.pronunciation ?? pronunciationScore,
                        fluency: scores?.naturalness ?? 74,
                        vocabulary: scores?.grammar ?? grammarScore,
                        confidence: scores?.confidence ?? 68,
                      }}
                      pronunciationScore={pronunciationScore}
                      civicsScore={CivicsProgressTracker.calculateMasteryMetrics().masteryPercentage}
                      selectedLang={selectedLang}
                      onAskVoyager={onAskVoyager}
                      onStartLesson={onStartLesson}
                      onStopVoyagerAudio={onStopVoyagerAudio}
                      onOpenMembershipPlans={() => {
                        setActivePaymentsTab('packages');
                        setTimeout(() => {
                          const el = document.getElementById('voyager-payments-index-card');
                          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 50);
                      }}
                      hideHeader={true}
                    />
                  </div>
                </div>

                {/* Calendar Section */}
                <div className="w-full min-w-0 pt-[3em] space-y-1">
                  <div className="text-left">
                    <h3 className={`text-sm sm:text-[15.5px] font-bold tracking-wider ${isDarkMode ? 'text-slate-100' : 'text-neutral-900'} font-sans uppercase text-left`}>
                      <button
                        type="button"
                        onClick={() => handleExplainIndexCard('calendar')}
                        title={selectedLang === 'EN' ? 'Click to hear Voyager explain Calendar' : 'Haz clic para escuchar a Voyager explicar Calendario'}
                        aria-label={selectedLang === 'EN' ? 'Click to hear Voyager explain Calendar' : 'Haz clic para escuchar a Voyager explicar Calendario'}
                        className={`group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none ${
                          explainingSection === 'calendar' ? 'text-blue-600' : ''
                        }`}
                      >
                        <Volume2
                          className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 ${
                            explainingSection === 'calendar' ? 'text-blue-600 animate-pulse' : 'text-current'
                          }`}
                        />
                        <span>{selectedLang === 'EN' ? 'Calendar' : 'Calendario'}</span>
                      </button>
                    </h3>
                    <p className={`mt-1 text-[12pt] font-semibold not-italic ${isDarkMode ? 'text-slate-300' : 'text-neutral-700'} font-sans leading-relaxed text-left`}>
                      {selectedLang === 'EN'
                        ? 'Track your assigned lessons, active practice, completed sessions, and personal study tasks by month, week, or day.'
                        : 'Consulta tus lecciones asignadas, prácticas en proceso, sesiones completadas y tareas personales por mes, semana o día.'}
                    </p>
                  </div>

                  {/* 📊 Voyager Real Activity Calendar Section */}
                  <div id="voyager-activity-calendar-section" className="pt-[1.5em] animate-fade-in scroll-mt-6 rounded-[24px]">
                    <ActivityCalendar 
                      selectedLang={selectedLang}
                      savedChats={savedChatsList}
                      targetGoalMinutes={15}
                      onLoadChat={onLoadChat}
                      onAskVoyager={onAskVoyager}
                      onStartLesson={onStartLesson}
                      user={user}
                    />
                  </div>
                </div>

                {/* ✉️ Mensajería Voyager — Sección Integrada en Pasaporte */}
                <div id="voyager-messaging-section" className="pt-[3em] pb-2 animate-fade-in scroll-mt-6 rounded-[24px]">
                  <VoyagerMessagingModal
                    selectedLang={selectedLang}
                    user={user}
                    onUnreadCountChange={setMessagingUnreadCount}
                    onAskVoyager={onAskVoyager}
                    onOpenInvoice={(billId) => {
                      if (activeSubTab !== 'welcome') {
                        setActiveSubTab('welcome');
                      }
                      setActivePaymentsTab('bills');
                      setSelectedBillId(billId || null);
                      setTimeout(() => {
                        const el = document.getElementById('voyager-payments-index-card');
                        if (el) {
                          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }
                      }, 50);
                    }}
                  />
                </div>
              </div>
            )}

            {activeSubTab === 'level' && (
              <div className="animate-fade-in py-1 space-y-3">
                {/* Student Stats Divider & Section Header */}
                <div className="pt-0.5">
                  <div className="flex items-center mb-2">
                    <span className="text-sm sm:text-[15.5px] font-black uppercase tracking-wider text-neutral-800 font-mono">
                      {selectedLang === 'EN' 
                        ? `Performance Metrics for ${(sanitizeUserProfileNames(user).firstName || 'Federico').toUpperCase()}` 
                        : `ESTADÍSTICAS DE ${(sanitizeUserProfileNames(user).firstName || 'FEDERICO').toUpperCase()}`}
                    </span>
                  </div>

                  {/* Score Circular Rings Section matching exact format from image */}
                  {(() => {
                    const getPct = (val?: number, fallback: number = 80) => {
                      if (val === undefined || val === null || val <= 0) return fallback;
                      if (val <= 5) return Math.min(100, Math.round(val * 20));
                      return Math.min(100, Math.round(val));
                    };

                    const metricSupportRuleEn = 'IMPORTANT VOYAGER MANDATE FOR INTERACTIVE GRAPH ANALYSIS: As Voyager, when the user clicks this graph or metric, you MUST analyze and explain in natural dynamic language: 1) What this graph/chart represents, 2) What the user\'s current real data/percentage means, 3) Why this metric matters for their real-world English communication and citizenship/immersion goals, and 4) What key conclusion or actionable recommendation can be drawn. Do NOT use fixed static scripts or simply repeat numbers. Do NOT teach an English lesson or ask practice questions in this response.';
                    const metricSupportRuleEs = 'REGLA Y MANDATO OBLIGATORIO DE VOYAGER PARA ANÁLISIS DE GRÁFICAS: Como Voyager, cuando el usuario hace clic en esta gráfica o métrica, DEBES explicar y analizar en lenguaje natural y dinámico: 1) Qué representa la gráfica, 2) Qué significan sus datos reales actuales y porcentaje, 3) Por qué importa esta métrica para su comunicación real en inglés y sus metas (como ciudadanía o inserción laboral), y 4) Qué conclusión o recomendación clave se puede sacar. NO uses textos fijos ni te limites a repetir números. NO des una clase de inglés ni hagas preguntas de práctica en esta respuesta.';

                    const statItems = [

                      {
                        title: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación',
                        val: getPct(scores?.pronunciation || pronunciationScore, 82),
                        displayText: `${getPct(scores?.pronunciation || pronunciationScore, 82)}%`,
                        sub: selectedLang === 'EN' 
                          ? 'Accuracy score after 30 days practice' 
                          : 'Puntuación de precisión después de 30 días',
                        prompt: selectedLang === 'EN'
                          ? `[AUTO_SYSTEM: The user clicked on their Pronunciation metric (${getPct(scores?.pronunciation || pronunciationScore, 82)}%). Explain what this metric means, how speech accuracy is evaluated, and what steps to take to improve it. ${metricSupportRuleEn}]`
                          : `[AUTO_SYSTEM: El usuario hizo clic en su métrica de Pronunciación (${getPct(scores?.pronunciation || pronunciationScore, 82)}%). Explícale qué significa esta métrica, cómo se mide la precisión al hablar y qué pasos tomar para mejorarla. ${metricSupportRuleEs}]`
                      },
                      {
                        title: selectedLang === 'EN' ? 'Fluency' : 'Fluidez',
                        val: getPct(scores?.naturalness, 74),
                        displayText: `${getPct(scores?.naturalness, 74)}%`,
                        sub: selectedLang === 'EN' 
                          ? 'Improvement in natural conversation flow' 
                          : 'Mejora en el flujo natural de conversación',
                        prompt: selectedLang === 'EN'
                          ? `[AUTO_SYSTEM: The user clicked on their Fluency metric (${getPct(scores?.naturalness, 74)}%). Explain what this metric means, how conversation flow is evaluated, and actions to improve it. ${metricSupportRuleEn}]`
                          : `[AUTO_SYSTEM: El usuario hizo clic en su métrica de Fluidez (${getPct(scores?.naturalness, 74)}%). Explícale qué significa esta métrica, cómo se evalúa el ritmo conversacional y acciones para mejorarla. ${metricSupportRuleEs}]`
                      },
                      {
                        title: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario',
                        val: getPct(scores?.grammar || grammarScore, 88),
                        displayText: `${getPct(scores?.grammar || grammarScore, 88)}%`,
                        sub: selectedLang === 'EN' 
                          ? 'New words retained after real use' 
                          : 'Palabras nuevas retenidas tras su uso real',
                        prompt: selectedLang === 'EN'
                          ? `[AUTO_SYSTEM: The user clicked on their Vocabulary metric (${getPct(scores?.grammar || grammarScore, 88)}%). Explain what this metric means, how word retention is tracked, and strategies to improve active vocabulary. ${metricSupportRuleEn}]`
                          : `[AUTO_SYSTEM: El usuario hizo clic en su métrica de Vocabulario (${getPct(scores?.grammar || grammarScore, 88)}%). Explícale qué significa esta métrica, cómo se registra la retención y estrategias para mejorar el vocabulario activo. ${metricSupportRuleEs}]`
                      },
                      {
                        title: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
                        val: getPct(scores?.confidence, 68),
                        displayText: `${getPct(scores?.confidence, 68)}%`,
                        sub: selectedLang === 'EN' 
                          ? 'Users reporting speaking with more security' 
                          : 'Usuarios que reportan hablar con más seguridad',
                        prompt: selectedLang === 'EN'
                          ? `[AUTO_SYSTEM: The user clicked on their Confidence metric (${getPct(scores?.confidence, 68)}%). Explain what this metric means and practical recommendations on how to build speaking confidence. ${metricSupportRuleEn}]`
                          : `[AUTO_SYSTEM: El usuario hizo clic en su métrica de Confianza (${getPct(scores?.confidence, 68)}%). Explícale qué significa esta métrica y recomendaciones prácticas sobre cómo desarrollar mayor confianza al hablar. ${metricSupportRuleEs}]`
                      }
                    ];

                    const radius = 38;
                    const strokeWidth = 11;
                    const circumference = 2 * Math.PI * radius; // ~238.76

                    return (
                      <div className="bg-white p-3 sm:p-4 rounded-2xl border border-neutral-200/90 shadow-2xs space-y-1">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4">
                          {statItems.map((item, idx) => {
                            const pct = Math.max(0, Math.min(100, item.val));
                            const strokeDashoffset = circumference - (pct / 100) * circumference;

                            return (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => {
                                  if ((item as any).onClick) (item as any).onClick();
                                  else if ((item as any).prompt) onAskVoyager((item as any).prompt);
                                }}
                                className="flex flex-col items-center text-center group cursor-pointer hover:scale-105 active:scale-95 transition-all duration-200 focus:outline-none p-2 rounded-xl border border-transparent"
                                title={selectedLang === 'EN' ? `Click to ask Voyager about ${item.title}` : `Haz clic para que Voyager te explique ${item.title}`}
                              >
                                {/* SVG Donut Circle */}
                                <div className="relative w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center my-0.5">
                                  <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90 transform group-hover:scale-110 transition-all duration-300">
                                    {/* Background Dark Arc */}
                                    <circle
                                      cx="50"
                                      cy="50"
                                      r={radius}
                                      fill="transparent"
                                      stroke="#333333"
                                      strokeWidth={strokeWidth}
                                    />
                                    {/* Foreground Bright Yellow Arc */}
                                    <circle
                                      cx="50"
                                      cy="50"
                                      r={radius}
                                      fill="transparent"
                                      stroke="#FACC15"
                                      strokeWidth={strokeWidth}
                                      strokeDasharray={circumference}
                                      strokeDashoffset={strokeDashoffset}
                                      strokeLinecap="butt"
                                      className="transition-all duration-700 ease-out group-hover:stroke-amber-400"
                                    />
                                  </svg>

                                  {/* Percentage / Letter Grade Text Centered */}
                                  <div className="absolute inset-0 flex items-center justify-center">
                                    <span className="text-xl sm:text-2xl font-black font-mono tracking-tight text-neutral-900">
                                      {item.displayText || `${pct}%`}
                                    </span>
                                  </div>
                                </div>

                                {/* Metric Title */}
                                <h5 className="text-xs sm:text-sm font-black text-neutral-900 mt-1 font-mono tracking-tight">
                                  {item.title}
                                </h5>

                                 {/* Subtitle description */}
                                <p className="text-[10px] sm:text-[11px] text-neutral-600 font-mono mt-0.5 leading-tight max-w-[150px]">
                                  {item.sub}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Minimalist 2-Column Identity / Level Details Card */}
                <div className="flex flex-col md:flex-row items-center md:items-start justify-between gap-3 sm:gap-5 pt-1.5 border-t border-black">
                  
                  {/* Left Column: Avatar */}
                  <div className="w-full md:w-[35%] flex flex-col items-center md:items-start justify-center text-center md:text-left">
                    <div className="relative group flex-shrink-0 w-32 h-32 sm:w-40 sm:h-40">
                      <div 
                        onClick={() => triggerStudentOralReport()}
                        className="w-full h-full rounded-full bg-transparent border-0 cursor-pointer overflow-hidden flex items-center justify-center transition-all duration-200 hover:scale-[1.02] active:scale-95 group/avatar relative"
                        title={selectedLang === 'EN' ? 'Click photo to hear Voyager oral progress report' : 'Haz clic en la foto para escuchar el informe oral de progreso de Voyager'}
                      >
                        {renderAvatarContent(user)}
                        <div className="absolute inset-0 bg-black/20 opacity-0 group-hover/avatar:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                          <Volume2 className="w-8 h-8 text-blue-400 drop-shadow-md animate-pulse" />
                        </div>
                      </div>
                    </div>

                    {/* Icon Action Buttons Below Picture (Flush Left, No Overlap, No Pill Shapes) */}
                    <div className="flex items-center justify-start gap-2 mt-2 flex-wrap">
                      {/* Pencil Edit Profile Button (Swapped from header) */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsEditingProfile(prev => !prev);
                        }}
                        className="w-8.5 h-8.5 sm:w-9 sm:h-9 rounded-full bg-black text-white hover:bg-blue-600 hover:text-white shadow-xs flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 outline-none focus:outline-none"
                        title={isEditingProfile ? (selectedLang === 'EN' ? 'View Saved Profile' : 'Ver Guardado') : (selectedLang === 'EN' ? 'Edit Profile' : 'Editar Perfil')}
                        aria-label={isEditingProfile ? (selectedLang === 'EN' ? 'View Saved Profile' : 'Ver Guardado') : (selectedLang === 'EN' ? 'Edit Profile' : 'Editar Perfil')}
                      >
                        <Pencil className="w-4 h-4 text-white group-hover:text-white stroke-[2.2] group-hover:scale-110 transition-all" />
                      </button>

                      {/* Camera Photo Badge Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsAvatarModalOpen(true);
                        }}
                        className="w-8.5 h-8.5 sm:w-9 sm:h-9 rounded-full bg-black text-white hover:bg-blue-600 hover:text-white shadow-xs flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 outline-none focus:outline-none"
                        title={selectedLang === 'EN' ? 'Change photo' : 'Cambiar foto'}
                      >
                        <Camera className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-white group-hover:text-white stroke-[2.2] group-hover:scale-110 transition-all" />
                      </button>

                      {/* Internal Communication Mail Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsMailModalOpen(true);
                        }}
                        className="w-8.5 h-8.5 sm:w-9 sm:h-9 rounded-full bg-black text-white hover:bg-blue-600 hover:text-white shadow-xs flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer select-none group shrink-0 relative outline-none focus:outline-none"
                        title={selectedLang === 'EN' ? 'Internal Communication & Messages' : 'Comunicación Interna y Mensajes'}
                        aria-label={selectedLang === 'EN' ? 'Internal Communication & Messages' : 'Comunicación Interna y Mensajes'}
                      >
                        <Mail className="w-4 h-4 text-white group-hover:text-white stroke-[2.2] group-hover:scale-110 transition-all" />
                        {messagingUnreadCount > 0 && (
                          <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#FF0000]" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Right Column: Identity / Level Details */}
                  <div className="w-full md:w-[63%] flex flex-col justify-center pt-1 md:pt-2">
                    <div className="grid grid-cols-[130px_1fr] sm:grid-cols-[160px_1fr] gap-y-1.5 sm:gap-y-2 text-xs sm:text-sm leading-snug">
                      
                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Name:' : 'Nombre:'}
                      </div>
                      <div className="font-semibold text-neutral-800">
                        {sanitizeUserProfileNames(user).firstName}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Apellido:' : 'Apellido:'}
                      </div>
                      <div className="font-semibold text-neutral-800">
                        {sanitizeUserProfileNames(user).lastName}
                      </div>
                      
                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Category:' : 'Categoría:'}
                      </div>
                      <div className="text-neutral-800">
                        {user.category || (selectedLang === 'EN' ? 'Student' : 'Estudiante')}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Student ID:' : 'ID Estudiante:'}
                      </div>
                      <div className="font-semibold text-neutral-800">
                        {user.studentId || 'STU-001'}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Account Status:' : 'Estatus de Cuenta:'}
                      </div>
                      <div className="font-semibold text-emerald-800">
                        {(() => {
                          const spec = getMembershipPlanSpec(user.plan);
                          return (selectedLang === 'EN' ? spec.labelEn : spec.labelEs).toUpperCase();
                        })()}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Country:' : 'País:'}
                      </div>
                      <div className="text-neutral-800">
                        {(() => {
                          const c = user.country;
                          const isPlaceholder = !c || c === 'No especificado' || c === 'Not specified';
                          if (isPlaceholder) {
                            return getCountryWithFlag('Guatemala');
                          }
                          return getCountryWithFlag(c);
                        })()}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Age:' : 'Edad:'}
                      </div>
                      <div className="text-neutral-800">
                        {user.age ?? 63}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'English level:' : 'Nivel de inglés:'}
                      </div>
                      <div className="text-neutral-800">
                        {getTranslatedLevel(user.levelEstimate || 'Intermediate')}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Education:' : 'Educación:'}
                      </div>
                      <div className="text-neutral-800">
                        {user.education || (selectedLang === 'EN' ? 'University' : 'Universidad')}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Learning goal:' : 'Meta de aprendizaje:'}
                      </div>
                      <div className="text-neutral-800">
                        {user.goal || (selectedLang === 'EN' ? 'Academic success' : 'Éxito académico')}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Study time:' : 'Tiempo de estudio:'}
                      </div>
                      <div className="text-neutral-800">
                        {formatStudyTimeCompact(user.timePerWeek)}
                      </div>

                      <div className="font-bold text-neutral-900">
                        {selectedLang === 'EN' ? 'Interests:' : 'Intereses:'}
                      </div>
                      <div className="text-neutral-800">
                        {user.interests || (selectedLang === 'EN' ? 'Travel, technology, music' : 'Viajes, tecnología, música')}
                      </div>

                    </div>
                  </div>

                </div>
              </div>
            )}
            </div>

          {activeSubTab === 'lessons' && (() => {
            const activeCurriculum = curriculumTrack === 'ciudadania' ? CIUDADANIA_CURRICULUM : IMMERSION_CURRICULUM;
            return (
              <div className="animate-fade-in space-y-3 py-1">
                {/* Track Switcher Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-black">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => setCurriculumTrack('ciudadania')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer border flex items-center gap-1.5 ${
                        curriculumTrack === 'ciudadania'
                          ? 'bg-red-600 text-white border-red-600 shadow-xs'
                          : 'bg-white text-neutral-800 border-neutral-300 hover:border-black'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>{selectedLang === 'EN' ? 'USCIS Ciudadanía 128' : 'Cívica y Ciudadanía 128'}</span>
                    </button>
                    <button
                      onClick={() => setCurriculumTrack('immersion')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer border flex items-center gap-1.5 ${
                        curriculumTrack === 'immersion'
                          ? 'bg-red-600 text-white border-red-600 shadow-xs'
                          : 'bg-white text-neutral-800 border-neutral-300 hover:border-black'
                      }`}
                    >
                      <Compass className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>{selectedLang === 'EN' ? 'English Immersion' : 'Inglés de Inmersión'}</span>
                    </button>
                    <button
                      onClick={() => setCurriculumTrack('evaluations')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer border flex items-center gap-1.5 ${
                        curriculumTrack === 'evaluations'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white text-neutral-800 border-neutral-300 hover:border-black'
                      }`}
                    >
                      <Award className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>{selectedLang === 'EN' ? 'Lesson Grades' : 'Calificaciones & Evaluaciones'}</span>
                      {lessonAttempts.length > 0 && (
                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                          curriculumTrack === 'evaluations' ? 'bg-white text-blue-900' : 'bg-blue-100 text-blue-900 border border-blue-200'
                        }`}>
                          {lessonAttempts.length}
                        </span>
                      )}
                    </button>
                  </div>
                  <span className="text-[11px] sm:text-xs font-mono font-bold text-neutral-900 uppercase tracking-tight">
                    {curriculumTrack === 'evaluations'
                      ? `${lessonAttempts.filter(a => a.passed).length} / ${lessonAttempts.length} ${selectedLang === 'EN' ? 'Passed' : 'Aprobadas'}`
                      : `${user.completedDays.length} / ${activeCurriculum.length} ${selectedLang === 'EN' ? 'Completed' : 'Completados'}`}
                  </span>
                </div>

                {/* Content: Either Evaluations List or Curriculum Cards List */}
                {curriculumTrack === 'evaluations' ? (
                  <LessonEvaluationsList
                    attempts={lessonAttempts}
                    selectedLang={selectedLang}
                    onStartLesson={onStartLesson}
                    onAskVoyager={onAskVoyager}
                  />
                ) : (
                  <div className="space-y-2.5 max-h-[400px] overflow-y-auto pr-1">
                  {activeCurriculum.map((day) => {
                    const isCompleted = user.completedDays.includes(day.dayNum);
                    const isLocked = (user.plan || 'FREE') === 'FREE' && day.dayNum > 1;

                    return (
                      <div 
                        key={day.dayNum}
                        className={`p-3 sm:p-3.5 rounded-xl border-[1.5px] transition-all ${
                          isLocked
                            ? 'bg-neutral-100/90 border-neutral-300'
                            : isCompleted 
                              ? 'bg-emerald-50/70 border-emerald-500/60 shadow-xs' 
                              : 'bg-white border-black/20 hover:border-black shadow-xs'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="flex items-start gap-2.5">
                            {isLocked ? (
                              <div className="mt-0.5 text-black select-none flex-shrink-0">
                                <Lock className="w-5 h-5 stroke-[2.5]" />
                              </div>
                            ) : (
                              <button
                                onClick={() => toggleDayCompleted(day.dayNum)}
                                className="mt-0.5 bg-transparent border-none p-0 cursor-pointer text-black hover:text-emerald-700 flex items-center flex-shrink-0"
                                title={selectedLang === 'EN' ? 'Toggle completed status' : 'Marcar estado de completado'}
                              >
                                {isCompleted ? (
                                  <CheckCircle2 className="w-5.5 h-5.5 text-emerald-600 fill-emerald-100 stroke-[2.5]" />
                                ) : (
                                  <Circle className="w-5.5 h-5.5 text-black stroke-[2]" />
                                )}
                              </button>
                            )}
                            <div className="space-y-0.5">
                              <h5 className="text-xs sm:text-sm font-extrabold leading-snug text-black flex items-center flex-wrap gap-1.5">
                                <span>{curriculumTrack === 'ciudadania' ? `Módulo ${day.dayNum}` : `Day ${day.dayNum}`}: {selectedLang === 'EN' ? day.title : day.titleEs}</span>
                                {isLocked && (
                                  <span className="text-[10px] bg-red-600 text-white font-black uppercase px-1.5 py-0.5 rounded shadow-xs select-none">
                                    PRO
                                  </span>
                                )}
                              </h5>
                              <p className="text-[11px] sm:text-xs text-black font-medium leading-relaxed">
                                {selectedLang === 'EN' ? day.objectives[0] : day.objectivesEs[0]}
                              </p>
                            </div>
                          </div>

                          <div className="flex-shrink-0 self-end sm:self-center pt-0.5 sm:pt-0">
                            {isLocked ? (
                              <button
                                onClick={() => alert(selectedLang === 'EN' 
                                  ? 'This lesson requires a PRO account. Change your account to PRO above to unlock all lessons!'
                                  : 'Esta lección requiere una cuenta PRO. ¡Cambia tu cuenta a PRO arriba para desbloquear todas las lecciones!'
                                )}
                                className="px-2.5 py-1 bg-neutral-200 hover:bg-neutral-300 text-black border border-black/20 rounded-lg text-xs font-black uppercase transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <Lock className="w-3.5 h-3.5 text-black stroke-[2.5]" />
                                <span>{selectedLang === 'EN' ? 'Locked' : 'Bloqueado'}</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => {
                                  const lessonTitle = selectedLang === 'EN' 
                                    ? (curriculumTrack === 'ciudadania' ? `USCIS Civics Module ${day.dayNum}: ${day.title}` : `Day ${day.dayNum}: ${day.title}`) 
                                    : (curriculumTrack === 'ciudadania' ? `Módulo ${day.dayNum}: ${day.titleEs}` : `Día ${day.dayNum}: ${day.titleEs}`);
                                  const lessonCategory = curriculumTrack === 'ciudadania' 
                                    ? (selectedLang === 'EN' ? 'Civics & Citizenship 128' : 'Cívica y Ciudadanía 128') 
                                    : (selectedLang === 'EN' ? 'English Immersion' : 'Inglés de Inmersión');
                                  const lessonLevel = curriculumTrack === 'ciudadania' ? 'B1' : (day.dayNum <= 2 ? 'A2/B1' : 'B2');
                                  const lessonObj = {
                                    id: curriculumTrack === 'ciudadania' ? `civics-module-${day.dayNum}` : `immersion-day-${day.dayNum}`,
                                    title: lessonTitle,
                                    category: lessonCategory,
                                    level: lessonLevel,
                                    estimatedMinutes: 20,
                                    objective: selectedLang === 'EN' ? day.objectives.join(' ') : day.objectivesEs.join(' '),
                                    instructions: selectedLang === 'EN'
                                      ? `Guide the student through: ${day.objectives.join('; ')}. Teach vocabulary: ${day.vocabulary.map(v => v.word).join(', ')}. Guide missions: ${day.missions.map(m => m.en).join('; ')}.`
                                      : `Guía al estudiante a través de: ${day.objectivesEs.join('; ')}. Vocabulario clave: ${day.vocabulary.map(v => v.word).join(', ')}. Guía las misiones: ${day.missions.map(m => m.es).join('; ')}.`,
                                    rawDay: day
                                  };

                                  if (onStartLesson) {
                                    onStartLesson(lessonObj);
                                  } else {
                                    onNavigateTab('chat');
                                  }
                                }}
                                className="px-3 py-1.5 bg-black hover:bg-neutral-800 text-white rounded-lg text-xs font-black uppercase transition-all flex items-center gap-1 cursor-pointer shadow-xs border-none"
                              >
                                <span>{selectedLang === 'EN' ? 'Start' : 'Iniciar'}</span>
                                <ChevronRight className="w-3.5 h-3.5 text-white stroke-[3]" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                )}
              </div>
            );
          })()}

          {/* Achievements Sub-tab Render */}
          {activeSubTab === 'achievements' && (
            <Achievements
              selectedLang={selectedLang}
              streakCount={user?.completedDays?.length ? Math.max(7, user.completedDays.length) : 7}
              learnedWordsCount={learnedWordsCount || 95}
              completedLessonsCount={user?.completedDays?.length || 12}
              completedDays={user?.completedDays || [1, 2, 3, 4, 5, 6, 7]}
              scores={{
                grammar: grammarScore || 82,
                pronunciation: pronunciationScore || 78,
                naturalness: scores?.naturalness || 88,
                vocabulary: learnedWordsCount || 85
              }}
              onAskVoyager={onAskVoyager}
            />
          )}
        </div>
      </div>


      </div>

      {/* Hidden File Input for Avatar Upload */}
      <input 
        type="file" 
        ref={avatarFileInputRef} 
        accept="image/*" 
        onChange={handleAvatarFileUpload} 
        className="hidden" 
      />

      {/* Avatar Customization Modal - Clean Blue Card Design */}
      {isAvatarModalOpen && (
        <div 
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setIsAvatarModalOpen(false)}
        >
          <div 
            className="relative w-full max-w-[320px] sm:max-w-[330px] aspect-square bg-gradient-to-b from-[#162D55] via-[#0E2042] to-[#08152B] rounded-3xl border border-blue-400/40 p-6 sm:p-7 shadow-[0_20px_60px_rgba(0,0,0,0.85)] text-center text-white flex flex-col items-center justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            {/* White 'X' Close Icon at Top Right */}
            <button 
              type="button"
              onClick={() => setIsAvatarModalOpen(false)}
              className="absolute top-4 right-4 text-white/70 hover:text-white transition-colors cursor-pointer p-1"
              aria-label={selectedLang === 'EN' ? 'Close' : 'Cerrar'}
            >
              <X className="w-5 h-5" />
            </button>

            {/* Large Circular Avatar Preview */}
            <div 
              className="relative group/avatar cursor-pointer my-auto flex items-center justify-center"
              onClick={() => avatarFileInputRef.current?.click()}
              title={selectedLang === 'EN' ? 'Click to choose image file' : 'Haz clic para seleccionar imagen'}
            >
              <div className="w-32 h-32 sm:w-36 sm:h-36 rounded-full overflow-hidden bg-transparent shadow-2xl flex items-center justify-center transition-transform duration-300 group-hover/avatar:scale-[1.02]">
                {renderAvatarContent({
                  ...user,
                  avatarUrl: pendingAvatarUrl,
                  avatarType: pendingAvatarType
                })}
              </div>
              <div className="absolute inset-0 rounded-full bg-black/40 opacity-0 group-hover/avatar:opacity-100 transition-opacity flex flex-col items-center justify-center text-white gap-1 pointer-events-none">
                <Camera className="w-6 h-6 text-blue-200" />
                <span className="text-[10px] font-semibold text-blue-100 tracking-wide">
                  {selectedLang === 'EN' ? 'Upload Photo' : 'Subir Foto'}
                </span>
              </div>
            </div>

            {/* Change | Save Actions Below Large Avatar (No pill shapes, no background, no outline) */}
            <div className="flex items-center justify-center gap-8 w-full pb-1">
              <button
                type="button"
                onClick={() => avatarFileInputRef.current?.click()}
                className="text-white/85 hover:text-white text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer group"
              >
                <Camera className="w-4.5 h-4.5 text-neutral-300 group-hover:text-yellow-400 transition-colors duration-200" />
                <span>{selectedLang === 'EN' ? 'Change' : 'Cambiar'}</span>
              </button>
              <button
                type="button"
                onClick={handleSaveAvatar}
                className="text-white/85 hover:text-white text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer group"
              >
                <Check className="w-4.5 h-4.5 text-neutral-300 group-hover:text-yellow-400 transition-colors duration-200 stroke-[2.5]" />
                <span>{selectedLang === 'EN' ? 'Save' : 'Guardar'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stripe Payment Modal for Selected Plan */}
      {isPlanPaymentOpen && (
        <StripePaymentModal
          isOpen={isPlanPaymentOpen}
          onClose={() => {
            setIsPlanPaymentOpen(false);
            setSavedPaymentMethod(loadSavedPaymentMethod());
          }}
          selectedLang={selectedLang}
          itemType={selectedPlanPaymentType}
          currentPlan={user.plan}
          initialName={user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim()}
          initialEmail={user.email}
          onPaymentSuccess={() => {
            const previousPlan = normalizeMembershipPlan(user.plan);
            if (typeof window !== 'undefined') {
              localStorage.setItem('voyager_plan_explicitly_set', 'v2');
            }
            const nextPlan: 'BASIC' | 'PRO' = selectedPlanPaymentType === 'basic_plan' ? 'BASIC' : 'PRO';
            const updated: UserProfile = {
              ...user,
              plan: nextPlan
            };
            saveUser(updated);
            emitVoyagerEcosystemEvent({
              kind: 'plan_changed',
              sourceCard: 'payments_membership',
              plan: nextPlan,
              previousPlan,
              summaryEn: `Membership plan updated from ${getMembershipPlanSpec(previousPlan).labelEn} to ${getMembershipPlanSpec(nextPlan).labelEn}.`,
              summaryEs: `Plan de membresía actualizado de ${getMembershipPlanSpec(previousPlan).labelEs} a ${getMembershipPlanSpec(nextPlan).labelEs}.`,
            });
            setSavedPaymentMethod(loadSavedPaymentMethod());
          }}
        />
      )}

    </div>
  );
};
