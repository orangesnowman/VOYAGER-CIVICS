import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Share2, Download, ExternalLink, Link2, Check, Mail, Printer, X, Play, Pause } from 'lucide-react';
import { 
  CertificateRecord, 
  fetchActiveCertificate, 
  fetchCertificateHistory, 
  CefrLevel 
} from '../services/certificateService';
import { sanitizeUserProfileNames } from './RoadmapPanel';
import { CEFR_GOLD_SEALS } from '../constants/cefrSeals';
import { CivicsProgressTracker } from '../domain/CivicsProgressTracker';

interface StudentCertificatePreviewProps {
  user: any;
  selectedLang: 'EN' | 'ES';
  onAskVoyager?: (prompt: string) => void;
  isDarkMode?: boolean;
  isGuestViewer?: boolean;
  isNewMember?: boolean;
  hasCivicsElective?: boolean;
  autoRotate?: boolean;
  autoRotateIntervalMs?: number;
}

type TabCefrLevel = 'A2' | 'B1' | 'B2' | 'C1' | 'CITIZENSHIP';

interface LevelCertificateConfig {
  level: TabCefrLevel;
  bgImage: string;
  sealImage?: string;
  customTitle?: { en: string[]; es: string[] };
  bgSize?: string;
  bgPosition?: string;
  hasBakedLogo: boolean;
  hasBakedSeal: boolean;
  hasBakedSignatureLine: boolean;
  hasDarkSpaceHeader?: boolean;
  landmarkLabel: { en: string; es: string };
  defaultTransition: string;
  defaultDescription: { en: string; es: string };
}

const LEVEL_CERT_CONFIGS: Record<TabCefrLevel, LevelCertificateConfig> = {
  A2: {
    level: 'A2',
    bgImage: '/assets/aistudio/cert_base_a2_apollo_v3.jpg',
    hasBakedLogo: false,
    hasBakedSeal: false,
    hasBakedSignatureLine: false,
    landmarkLabel: {
      en: 'American Icons: U.S. Capitol & Apollo 11 Saturn V',
      es: 'Íconos Estadounidenses: Capitolio de EE.UU. y Apolo 11 Saturno V'
    },
    defaultTransition: 'A1 → A2',
    defaultDescription: {
      en: 'has demonstrated essential\neveryday communication\nin English.',
      es: 'ha demostrado comunicación\nbásica y cotidiana\nen el idioma inglés.'
    }
  },
  B1: {
    level: 'B1',
    bgImage: '/assets/aistudio/cert_base_citizenship_v12.jpg',
    hasBakedLogo: false,
    hasBakedSeal: false,
    hasBakedSignatureLine: false,
    hasDarkSpaceHeader: true,
    landmarkLabel: {
      en: 'American Frontier: Apollo Lunar Landing & U.S. Astronaut in Space',
      es: 'Frontera Estadounidense: Alunizaje Apolo y Astronauta en el Espacio'
    },
    defaultTransition: 'A2 → B1',
    defaultDescription: {
      en: 'has demonstrated independent\nand clear communication\nin the English language.',
      es: 'ha demostrado comunicación\nclara e independiente\nen el idioma inglés.'
    }
  },
  B2: {
    level: 'B2',
    bgImage: '/assets/aistudio/cert_base_b2_chief_mountains_v5.jpg',
    hasBakedLogo: false,
    hasBakedSeal: false,
    hasBakedSignatureLine: false,
    landmarkLabel: {
      en: 'Indigenous Heritage: Native American Chief & American West Mountains',
      es: 'Herencia Indígena: Jefe Nativo Americano y Montañas del Oeste'
    },
    defaultTransition: 'B1 → B2',
    defaultDescription: {
      en: 'has demonstrated\nfluent and confident\ncommunication in English.',
      es: 'ha demostrado\ncomunicación fluida\ny segura en el idioma inglés.'
    }
  },
  C1: {
    level: 'C1',
    bgImage: '/assets/aistudio/cert_base_c1_expanded.jpg',
    hasBakedLogo: false,
    hasBakedSeal: false,
    hasBakedSignatureLine: false,
    landmarkLabel: {
      en: 'American Democracy & Freedom: Statue of Liberty & U.S. Capitol',
      es: 'Democracia y Libertad: Estatua de la Libertad y Capitolio de EE.UU.'
    },
    defaultTransition: 'B2 → C1',
    defaultDescription: {
      en: 'has demonstrated a high level\nof English language\nproficiency.',
      es: 'ha demostrado un alto nivel\nde suficiencia y dominio\ndel idioma inglés.'
    }
  },
  CITIZENSHIP: {
    level: 'CITIZENSHIP',
    bgImage: '/assets/aistudio/cert_base_b1_independence_lincoln_v9.jpg',
    sealImage: '/assets/seals/seal_citizenship_usa.png',
    customTitle: {
      en: ['United States', 'Citizenship', 'Test Proficiency'],
      es: ['Estados Unidos', 'Ciudadanía', 'Suficiencia de Examen']
    },
    hasBakedLogo: false,
    hasBakedSeal: false,
    hasBakedSignatureLine: false,
    landmarkLabel: {
      en: 'Founding Heritage: Independence Hall & Lincoln Memorial',
      es: 'Herencia Fundacional: Independence Hall y Monumento a Lincoln'
    },
    defaultTransition: 'USCIS 128',
    defaultDescription: {
      en: 'has demonstrated proficiency\nin U.S. civics, history, and\ncitizenship test preparation.',
      es: 'ha demostrado suficiencia\nen cívica, historia y preparación\npara el examen de ciudadanía.'
    }
  }
};

const formatCertificateDate = (rawDate: string, lang: 'EN' | 'ES'): string => {
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return rawDate;
  return parsed.toLocaleDateString(lang === 'EN' ? 'en-US' : 'es-ES', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
};

export const StudentCertificatePreview: React.FC<StudentCertificatePreviewProps> = ({
  user,
  selectedLang,
  isDarkMode = false,
  isGuestViewer,
  isNewMember = false,
  hasCivicsElective,
  autoRotate = false,
  autoRotateIntervalMs = 4500,
}) => {
  const isGuest =
    isGuestViewer ??
    (user?.provider === 'Guest' ||
      user?.name === 'Estudiante Invitado' ||
      user?.name === 'Guest Learner' ||
      user?.name === 'Invitado' ||
      user?.name === 'Guest' ||
      (!user?.email && !user?.uid));

  const isUnassessedNewMember = Boolean(isGuest || isNewMember);
  const includeCivics = Boolean(hasCivicsElective ?? !isUnassessedNewMember);

  const [cert, setCert] = useState<CertificateRecord | null>(null);
  const [historyList, setHistoryList] = useState<CertificateRecord[]>([]);
  const [isSlideshowPlaying, setIsSlideshowPlaying] = useState<boolean>(autoRotate);
  const [isSlideshowHovered, setIsSlideshowHovered] = useState<boolean>(false);
  const [selectedLevel, setSelectedLevel] = useState<TabCefrLevel>(() => {
    try {
      const pending = sessionStorage.getItem('voyager_pending_certificate_level') as TabCefrLevel | null;
      if (pending && (['A2', 'B1', 'B2', 'C1', 'CITIZENSHIP'] as const).includes(pending)) {
        if (!(!includeCivics && pending === 'CITIZENSHIP')) {
          return pending;
        }
      }
    } catch {
      // ignore storage access issues
    }
    return isUnassessedNewMember ? 'A2' : 'C1';
  });
  const [civicsProgress, setCivicsProgress] = useState(() => CivicsProgressTracker.calculateMasteryMetrics());
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isShareMenuOpen, setIsShareMenuOpen] = useState(false);
  const [copiedCertLink, setCopiedCertLink] = useState(false);
  const [isDownloadingCert, setIsDownloadingCert] = useState(false);
  const [fullscreenCert, setFullscreenCert] = useState<{
    data: CertificateRecord;
    config: LevelCertificateConfig;
  } | null>(null);
  const hasManualSelectionRef = useRef((() => {
    try {
      const pending = sessionStorage.getItem('voyager_pending_certificate_level') as TabCefrLevel | null;
      if (pending && (['A2', 'B1', 'B2', 'C1', 'CITIZENSHIP'] as const).includes(pending)) {
        sessionStorage.removeItem('voyager_pending_certificate_level');
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  })());
  const wasDraggedRef = useRef(false);
  const shareMenuRef = useRef<HTMLDivElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; dx: number; active: boolean; isHorizontal: boolean | null }>({
    x: 0,
    y: 0,
    dx: 0,
    active: false,
    isHorizontal: null,
  });

  useEffect(() => {
    setIsShareMenuOpen(false);
    setCopiedCertLink(false);
  }, [selectedLevel]);

  useEffect(() => {
    if (!isShareMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (shareMenuRef.current && !shareMenuRef.current.contains(e.target as Node)) {
        setIsShareMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isShareMenuOpen]);

  useEffect(() => {
    if (!fullscreenCert) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreenCert(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [fullscreenCert]);

  // Compute student name dynamically
  const nameInfo = sanitizeUserProfileNames(user || {});
  const studentFullName = isGuest
    ? selectedLang === 'EN'
      ? 'Your Name'
      : 'Tu Nombre'
    : nameInfo.fullName || user?.name || (isNewMember ? '' : 'Federico Sandoval');
  const studentId = isUnassessedNewMember ? '' : user?.studentId || user?.uid || 'STU-001';
  const userPlan: 'FREE' | 'PRO' = isUnassessedNewMember
    ? 'FREE'
    : (user?.plan || 'PRO').toUpperCase() === 'FREE'
      ? 'FREE'
      : 'PRO';

  useEffect(() => {
    if (!includeCivics && selectedLevel === 'CITIZENSHIP') {
      setSelectedLevel('A2');
    }
  }, [includeCivics, selectedLevel]);

  const loadCertificateData = async () => {
    if (isUnassessedNewMember) {
      setCert(null);
      setHistoryList([]);
      return;
    }
    const active = await fetchActiveCertificate(studentId, studentFullName, user?.email || '', userPlan);
    setCert(active);
    if (!hasManualSelectionRef.current && active?.targetLevel && (['C1', 'B2', 'B1', 'A2'] as TabCefrLevel[]).includes(active.targetLevel as TabCefrLevel)) {
      setSelectedLevel(active.targetLevel as TabCefrLevel);
    }
    const history = await fetchCertificateHistory(studentId);
    setHistoryList(history);
  };

  useEffect(() => {
    loadCertificateData();

    const handleUpdate = () => {
      loadCertificateData();
    };
    window.addEventListener('voyager_certificate_updated', handleUpdate);
    return () => window.removeEventListener('voyager_certificate_updated', handleUpdate);
  }, [isUnassessedNewMember, studentId, studentFullName, userPlan]);

  useEffect(() => {
    const unsubscribe = CivicsProgressTracker.subscribe(() => {
      setCivicsProgress(CivicsProgressTracker.calculateMasteryMetrics());
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const handleSelectCertificateLevel = (event: Event) => {
      const customEvent = event as CustomEvent<TabCefrLevel | { level?: TabCefrLevel }>;
      const detail = customEvent.detail;
      const requestedLevel = typeof detail === 'string' ? detail : detail?.level;
      if (requestedLevel && (['A2', 'B1', 'B2', 'C1', 'CITIZENSHIP'] as const).includes(requestedLevel)) {
        if (!includeCivics && requestedLevel === 'CITIZENSHIP') return;
        hasManualSelectionRef.current = true;
        setIsDragging(false);
        setDragOffsetPx(0);
        setSelectedLevel(requestedLevel);
      }
    };

    window.addEventListener('voyager_select_certificate_level', handleSelectCertificateLevel);
    return () => window.removeEventListener('voyager_select_certificate_level', handleSelectCertificateLevel);
  }, [includeCivics]);

  const activeCert = isUnassessedNewMember
    ? {
        id: 'cert-guest-a2',
        studentId: '',
        studentName: studentFullName,
        studentEmail: '',
        currentLevel: 'A1' as CefrLevel,
        targetLevel: 'A2' as CefrLevel,
        status: 'IN_PROGRESS' as const,
        readinessPercentage: 0,
        competencyScores: {
          pronunciation: 0,
          speakingFluency: 0,
          vocabulary: 0,
          grammarAccuracy: 0,
          listeningComprehension: 0,
          readingComprehension: 0,
          writingAccuracy: 0,
        },
        certificateNumber: '',
        achievementDate: undefined,
        createdAt: '',
        updatedAt: '',
        isHistorical: false,
        plan: 'FREE' as const,
      }
    : cert || {
        id: 'cert-stu001-c1',
        studentId,
        studentName: studentFullName,
        studentEmail: user?.email || 'theorangesnowman@gmail.com',
        currentLevel: 'B2' as CefrLevel,
        targetLevel: 'C1' as CefrLevel,
        status: 'IN_PROGRESS' as const,
        readinessPercentage: 90,
        competencyScores: {
          pronunciation: 88,
          speakingFluency: 92,
          vocabulary: 90,
          grammarAccuracy: 88,
          listeningComprehension: 92,
          readingComprehension: 86,
          writingAccuracy: 88
        },
        certificateNumber: 'VOY-2026-C1-08492',
        achievementDate: undefined,
        createdAt: '2026-10-01',
        updatedAt: '2026-10-27',
        isHistorical: false,
        plan: userPlan
      };

  // Combine active and historical certificates
  const allCertificates: CertificateRecord[] = isUnassessedNewMember
    ? []
    : [
        activeCert,
        ...historyList.filter(h => h.id !== activeCert.id)
      ];

  // Resolve certificate for the selected CEFR level or U.S. Citizenship
  const getCertificateForLevel = (level: TabCefrLevel): CertificateRecord => {
    if (isUnassessedNewMember) {
      const targetCefr: CefrLevel = level === 'CITIZENSHIP' ? 'A2' : (level as CefrLevel);
      const prevMap: Record<CefrLevel, CefrLevel> = {
        A1: 'A1',
        A2: 'A1',
        B1: 'A2',
        B2: 'B1',
        C1: 'B2',
        C2: 'C1',
      };
      return {
        id: `cert-guest-${targetCefr.toLowerCase()}`,
        studentId: '',
        studentName: studentFullName,
        studentEmail: '',
        currentLevel: prevMap[targetCefr] || 'A1',
        targetLevel: targetCefr,
        status: 'IN_PROGRESS' as const,
        readinessPercentage: 0,
        competencyScores: {
          pronunciation: 0,
          speakingFluency: 0,
          vocabulary: 0,
          grammarAccuracy: 0,
          listeningComprehension: 0,
        },
        teacherApproval: undefined,
        achievementDate: undefined,
        createdAt: '',
        updatedAt: '',
        certificateNumber: '',
        isHistorical: false,
        plan: 'FREE',
      };
    }
    if (level === 'CITIZENSHIP') {
      const civicsStats = CivicsProgressTracker.getOverallStats();
      const civicsPct = Math.max(0, Math.min(100, Math.round(civicsProgress.masteryPercentage || 0)));
      const hasCompletedCitizenship =
        civicsPct >= 100 || civicsStats.achievements.includes('completed_all_6_days');

      return {
        id: 'cert-stu001-citizenship',
        studentId,
        studentName: studentFullName,
        studentEmail: user?.email || 'theorangesnowman@gmail.com',
        currentLevel: 'B2' as CefrLevel,
        targetLevel: 'C1' as CefrLevel,
        status: hasCompletedCitizenship ? ('GOAL_ACHIEVED' as const) : ('IN_PROGRESS' as const),
        readinessPercentage: hasCompletedCitizenship ? 100 : civicsPct,
        competencyScores: {
          pronunciation: civicsPct,
          speakingFluency: civicsPct,
          vocabulary: civicsPct,
          grammarAccuracy: civicsPct,
          listeningComprehension: civicsPct
        },
        achievementDate: undefined,
        createdAt: '2026-10-01',
        updatedAt: new Date(civicsStats.daySessions && Object.keys(civicsStats.daySessions).length > 0 ? Date.now() : '2026-10-27').toISOString().slice(0, 10),
        certificateNumber: 'VOY-2026-USC-09128',
        isHistorical: false,
        plan: userPlan
      };
    }

    const existing = allCertificates.find(c => c.targetLevel === level);
    if (existing) return existing;

    if (level === 'C1') {
      return activeCert;
    }

    if (level === 'B2') {
      return {
        id: 'cert-stu001-b2',
        studentId,
        studentName: studentFullName,
        studentEmail: user?.email || 'theorangesnowman@gmail.com',
        currentLevel: 'B1' as CefrLevel,
        targetLevel: 'B2' as CefrLevel,
        status: 'GOAL_ACHIEVED' as const,
        readinessPercentage: 100,
        competencyScores: {
          pronunciation: 92,
          speakingFluency: 90,
          vocabulary: 92,
          grammarAccuracy: 90,
          listeningComprehension: 94
        },
        teacherApproval: {
          approved: true,
          teacherId: 'tch-001',
          teacherName: 'Alejandra Francois',
          approvedAt: '2026-09-30'
        },
        achievementDate: 'September 30, 2026',
        createdAt: '2026-07-01',
        updatedAt: '2026-09-30',
        certificateNumber: 'VOY-2026-B2-06781',
        isHistorical: true,
        plan: userPlan
      };
    }

    if (level === 'B1') {
      return {
        id: 'cert-stu001-b1',
        studentId,
        studentName: studentFullName,
        studentEmail: user?.email || 'theorangesnowman@gmail.com',
        currentLevel: 'A2' as CefrLevel,
        targetLevel: 'B1' as CefrLevel,
        status: 'GOAL_ACHIEVED' as const,
        readinessPercentage: 100,
        competencyScores: {
          pronunciation: 90,
          speakingFluency: 88,
          vocabulary: 88,
          grammarAccuracy: 92,
          listeningComprehension: 90
        },
        teacherApproval: {
          approved: true,
          teacherId: 'tch-001',
          teacherName: 'Alejandra Francois',
          approvedAt: '2026-06-20'
        },
        achievementDate: 'June 20, 2026',
        createdAt: '2026-04-01',
        updatedAt: '2026-06-20',
        certificateNumber: 'VOY-2026-B1-04532',
        isHistorical: true,
        plan: userPlan
      };
    }

    // Level A2
    return {
      id: 'cert-stu001-a2',
      studentId,
      studentName: studentFullName,
      studentEmail: user?.email || 'theorangesnowman@gmail.com',
      currentLevel: 'A1' as CefrLevel,
      targetLevel: 'A2' as CefrLevel,
      status: 'GOAL_ACHIEVED' as const,
      readinessPercentage: 100,
      competencyScores: {
        pronunciation: 94,
        speakingFluency: 92,
        vocabulary: 90,
        grammarAccuracy: 92,
        listeningComprehension: 96
      },
      teacherApproval: {
        approved: true,
        teacherId: 'tch-001',
        teacherName: 'Alejandra Francois',
        approvedAt: '2026-03-15'
      },
      achievementDate: 'March 15, 2026',
      createdAt: '2026-01-10',
      updatedAt: '2026-03-15',
      certificateNumber: 'VOY-2026-A2-02114',
      isHistorical: true,
      plan: userPlan
    };
  };

  // Reversed order (C1 -> [CITIZENSHIP if elective] -> B2 -> B1 -> A2) with the student's active working-on certificate always first.
  // For guests and brand-new members, omit elective CITIZENSHIP unless explicitly enrolled and show the 4 core CEFR English certificates starting at A2.
  const reversedLevels: TabCefrLevel[] = isUnassessedNewMember
    ? includeCivics
      ? ['A2', 'B1', 'B2', 'C1', 'CITIZENSHIP']
      : ['A2', 'B1', 'B2', 'C1']
    : includeCivics
      ? ['C1', 'CITIZENSHIP', 'B2', 'B1', 'A2']
      : ['C1', 'B2', 'B1', 'A2'];
  const activeWorkingLevel: TabCefrLevel = isUnassessedNewMember
    ? 'A2'
    : (['C1', 'B2', 'B1', 'A2'] as TabCefrLevel[]).includes(activeCert.targetLevel as TabCefrLevel)
      ? (activeCert.targetLevel as TabCefrLevel)
      : 'C1';
  const orderedLevels: TabCefrLevel[] = [
    activeWorkingLevel,
    ...reversedLevels.filter((lvl) => lvl !== activeWorkingLevel),
  ];

  const currentCertIndex = Math.max(0, orderedLevels.indexOf(selectedLevel));

  const handlePrevCertificate = () => {
    const prevIdx = (currentCertIndex - 1 + orderedLevels.length) % orderedLevels.length;
    hasManualSelectionRef.current = true;
    setSelectedLevel(orderedLevels[prevIdx]);
  };

  const handleNextCertificate = () => {
    const nextIdx = (currentCertIndex + 1) % orderedLevels.length;
    hasManualSelectionRef.current = true;
    setSelectedLevel(orderedLevels[nextIdx]);
  };

  // Smooth slideshow auto-rotation (pauses on hover, drag, share menu, or fullscreen modal)
  useEffect(() => {
    if (!autoRotate || !isSlideshowPlaying || isSlideshowHovered || isDragging || isShareMenuOpen || fullscreenCert) {
      return;
    }
    const timer = window.setInterval(() => {
      setSelectedLevel((prev) => {
        const idx = Math.max(0, orderedLevels.indexOf(prev));
        return orderedLevels[(idx + 1) % orderedLevels.length];
      });
    }, Math.max(2500, autoRotateIntervalMs));
    return () => window.clearInterval(timer);
  }, [autoRotate, isSlideshowPlaying, isSlideshowHovered, isDragging, isShareMenuOpen, fullscreenCert, autoRotateIntervalMs, orderedLevels.join('|')]);

  // Touch & mouse horizontal swipe handlers
  const handleSwipeStart = (clientX: number, clientY: number) => {
    wasDraggedRef.current = false;
    swipeStartRef.current = { x: clientX, y: clientY, dx: 0, active: true, isHorizontal: null };
    setIsDragging(true);
    setDragOffsetPx(0);
  };

  const handleSwipeMove = (clientX: number, clientY: number) => {
    if (!swipeStartRef.current.active) return;
    const dx = clientX - swipeStartRef.current.x;
    const dy = clientY - swipeStartRef.current.y;

    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      wasDraggedRef.current = true;
    }

    if (swipeStartRef.current.isHorizontal === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      swipeStartRef.current.isHorizontal = Math.abs(dx) > Math.abs(dy);
    }

    if (swipeStartRef.current.isHorizontal) {
      swipeStartRef.current.dx = dx;
      setDragOffsetPx(dx);
    }
  };

  const handleSwipeEnd = () => {
    if (!swipeStartRef.current.active) return;
    const wasHorizontal = swipeStartRef.current.isHorizontal;
    const finalOffset = swipeStartRef.current.dx;
    swipeStartRef.current = { x: 0, y: 0, dx: 0, active: false, isHorizontal: null };
    setIsDragging(false);
    setDragOffsetPx(0);

    if (wasHorizontal && Math.abs(finalOffset) > 40) {
      if (finalOffset < 0) {
        handleNextCertificate();
      } else {
        handlePrevCertificate();
      }
    }
  };

  const handleCarouselKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      handlePrevCertificate();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      handleNextCertificate();
    }
  };

  // Render the Dynamic Certificate Canvas for each CEFR Level
  const renderDynamicCertificate = (data: CertificateRecord, config: LevelCertificateConfig) => {
    const rawPct = Math.max(0, Math.min(100, Math.round(data.readinessPercentage || 0)));
    const isTeacherApproved = Boolean(data.teacherApproval?.approved);
    const isCompletedAndApproved = data.status === 'GOAL_ACHIEVED' && isTeacherApproved;
    const isPendingTeacherApproval = !isCompletedAndApproved && (data.status === 'GOAL_ACHIEVED' || rawPct >= 100);
    const showProgressBar = !isUnassessedNewMember && !isCompletedAndApproved && !isPendingTeacherApproval;
    const rawTeacherName = (data.teacherApproval?.teacherName || '').replace(/\s*\(.*?\)\s*/g, '').trim();
    const certificateStudentName = (studentFullName || data.studentName || '').trim();
    const usesDarkSpaceHeader = Boolean(config.hasDarkSpaceHeader);

    return (
      <div 
        className="relative w-full aspect-[1427/1102] overflow-hidden select-none bg-white"
        style={{
          backgroundColor: '#FFFFFF',
          backgroundImage: `url('${config.bgImage}')`,
          backgroundSize: config.bgSize || '100% 100%',
          backgroundPosition: config.bgPosition || 'center',
          backgroundRepeat: 'no-repeat',
          containerType: 'inline-size'
        }}
      >
        {/* General rule: feathered elliptical clearance around center text + soft bottom fade above signatures (dark-space template bakes paper-matched archival clearance directly) */}
        {!usesDarkSpaceHeader && (
          <div
            className="pointer-events-none absolute inset-0 z-[2]"
            style={{
              background:
                'radial-gradient(ellipse 26% 42% at 50% 48%, #FFFFFF 0%, #FFFFFF 48%, rgba(255,255,255,0.92) 68%, rgba(255,255,255,0.5) 84%, rgba(255,255,255,0) 100%), linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0) 81%, rgba(255,255,255,0.72) 86%, #FFFFFF 91%, #FFFFFF 100%)'
            }}
          />
        )}

        {/* Subtle Archival Warm Beige-Tinted Cotton Paper Texture (pre-multiplied directly into dark-space template so top blue space stays rich for white header) */}
        {!usesDarkSpaceHeader && (
          <div
            className="pointer-events-none absolute inset-0 z-[5]"
            style={{
              backgroundImage: "url('/assets/aistudio/cert_paper_texture.png?v=beige')",
              backgroundRepeat: 'repeat',
              backgroundSize: '340px 340px',
              mixBlendMode: 'multiply',
              opacity: 0.9
            }}
          />
        )}

        {/* ─── DYNAMIC ELEMENTS ON THE APPROVED VOYAGER TEMPLATE ─── */}

        {/* 0. USA Voyager Branding Header Wordmark (Reversed to white over expanded blue space template) */}
        {!config.hasBakedLogo && (
          <div
            className="absolute left-1/2 pointer-events-none select-none z-10 flex flex-col items-center"
            style={{
              top: '5.5%',
              transform: 'translateX(-50%)',
              transformOrigin: 'top center',
              width: '30.0%'
            }}
          >
            <img
              src={usesDarkSpaceHeader ? '/assets/aistudio/cert_header_title_white.png' : '/assets/aistudio/cert_header_title.png'}
              alt="USA Voyager"
              className="w-full h-auto object-contain block"
              draggable={false}
            />
            <img
              src={usesDarkSpaceHeader ? '/assets/aistudio/cert_header_tagline_white.png' : '/assets/aistudio/cert_header_tagline.png'}
              alt="Learn · Prepare · Belong"
              className="h-auto object-contain block"
              style={{
                width: '86.0%',
                marginTop: '0.9cqw'
              }}
              draggable={false}
            />
          </div>
        )}

        {/* 1 & 2. Certificate Title + Student Name + Black Description + Conditional Progress Bar — Vertically Centered between Header and Seal */}
        <div
          className="absolute w-full text-center select-none z-10 px-6 flex flex-col items-center justify-center"
          style={{
            top: usesDarkSpaceHeader ? '16.5%' : '12.0%',
            bottom: '25.5%',
            left: '0'
          }}
        >
          {/* Certificate Title (Uniform 3-line break across all certificates: C1, B2, B1, A2) */}
          <div
            className="voyager-cert-cinzel text-[#0C1753]"
            style={{
              fontFamily: "'Cinzel', Georgia, serif",
              fontWeight: 600,
              fontSize: 'clamp(19px, 3.55cqw, 43px)',
              letterSpacing: '0.03em',
              lineHeight: 1.18
            }}
          >
            {config.customTitle ? (
              <>
                {config.customTitle.en.map((line, lineIdx) => (
                  <div key={lineIdx}>{line}</div>
                ))}
              </>
            ) : (
              <>
                <div>Certificate {config.level}</div>
                <div>of English</div>
                <div>Proficiency</div>
              </>
            )}
          </div>

          {/* Proficiency Description directly under Certificate Title (133% size, black) */}
          <div
            className="voyager-cert-cinzel w-full text-center text-black"
            style={{
              marginTop: '1.6cqw',
              fontSize: 'clamp(12px, 1.80cqw, 20.6px)',
              lineHeight: 1.35,
              fontFamily: "'Cinzel', Georgia, serif"
            }}
          >
            <div
              className="font-normal tracking-[0.015em] text-black mx-auto whitespace-pre-line"
              style={{ maxWidth: '66%' }}
            >
              {certificateStudentName && (
                <div className="font-normal text-black">{certificateStudentName}</div>
              )}
              {config.defaultDescription.en}
            </div>
          </div>

          {/* Progress Indicator: Always shown when course has not yet been completed successfully (0%–99%) */}
          {showProgressBar && (
            <div
              className="rounded-full overflow-hidden bg-[#FED962] flex items-center mx-auto relative"
              style={{
                marginTop: '2.6cqw',
                width: '35.0%',
                height: '4.21cqw'
              }}
            >
              {rawPct > 0 ? (
                <div
                  className="h-full bg-[#C98F0D] rounded-l-full rounded-r-none flex items-center justify-center transition-all duration-700 ease-out"
                  style={{ width: `${Math.max(12, Math.min(99, rawPct))}%` }}
                >
                  <span
                    className="text-white font-sans font-bold select-none whitespace-nowrap px-1.5"
                    style={{ fontSize: 'clamp(9px, 1.68cqw, 18px)' }}
                  >
                    {rawPct}%
                  </span>
                </div>
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <span
                    className="text-[#7A5200] font-sans font-bold select-none whitespace-nowrap px-1.5"
                    style={{ fontSize: 'clamp(9px, 1.68cqw, 18px)' }}
                  >
                    0%
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Pending Teacher Approval state */}
          {isPendingTeacherApproval && (
            <div
              className="font-sans font-semibold tracking-[0.06em] uppercase text-[#0C1753]/85"
              style={{ marginTop: '2.0cqw', fontSize: 'clamp(8px, 1.1cqw, 13px)' }}
            >
              Pending Teacher Approval
            </div>
          )}
        </div>

        {/* Central Approved CEFR Gold-Foil Seal */}
        {!config.hasBakedSeal && (
          <div
            className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none select-none z-10 flex items-center justify-center"
            style={{
              top: '85.5%',
              width: '17cqw',
              height: '17cqw'
            }}
          >
            <img
              src={config.sealImage || CEFR_GOLD_SEALS[config.level as CefrLevel]}
              alt={
                config.level === 'CITIZENSHIP'
                  ? 'U.S. Citizenship Test Proficiency Gold Seal'
                  : `CEFR ${config.level} Official Gold Seal`
              }
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain block"
              draggable={false}
            />
          </div>
        )}

        {/* 4. Student Signature — Lower Left */}
        <div 
          className="absolute flex items-end justify-center pointer-events-none z-10"
          style={{
            top: '78.5%',
            left: '6.0%',
            width: '31.0%',
            height: '10.0%'
          }}
        >
          <span 
            className="voyager-signature-font font-normal text-[#0C1753] select-none whitespace-nowrap"
            style={{ 
              fontFamily: "'Imperial Script', cursive",
              fontWeight: 400,
              fontSynthesis: 'none',
              WebkitFontSmoothing: 'antialiased',
              wordSpacing: '0.22em',
              fontSize: 'clamp(28px, 4.6cqw, 56px)',
              lineHeight: 1,
              marginBottom: '-4px',
              whiteSpace: 'nowrap'
            }}
          >
            {studentFullName}
          </span>
        </div>

        {/* Lower Left Label, Student ID & Achievement Date */}
        <div 
          className="absolute text-center px-1 z-10"
          style={{
            top: '89.6%',
            left: '8.0%',
            width: '27.0%'
          }}
        >
          <div
            className="font-sans tracking-[0.14em] text-[#0C1753] font-semibold truncate"
            style={{
              fontSize: 'clamp(7.5px, 1.06cqw, 12.5px)',
              lineHeight: 1
            }}
          >
            {isGuest || !studentId
              ? selectedLang === 'EN'
                ? 'STUDENT'
                : 'ESTUDIANTE'
              : `STUDENT | ID: ${studentId}`}
          </div>
          {isCompletedAndApproved && data.achievementDate && (
            <div
              className="font-sans tracking-[0.14em] text-[#0C1753] font-semibold uppercase truncate mt-1"
              style={{
                fontSize: 'clamp(7.5px, 1.06cqw, 12.5px)',
                lineHeight: 1.15
              }}
            >
              {formatCertificateDate(data.achievementDate, 'EN')}
            </div>
          )}
        </div>

        {/* 5. Instructor Signature — Lower Right (Only signed when completed & teacher approved; no opaque background patch) */}
        {isCompletedAndApproved && rawTeacherName && (
          <div 
            className="absolute flex items-end justify-center pointer-events-none z-10"
            style={{
              top: '78.5%',
              left: '65.0%',
              width: '27.0%',
              height: '10.0%'
            }}
          >
            <span 
              className="voyager-signature-font font-normal text-[#0C1753] select-none whitespace-nowrap"
              style={{ 
                fontFamily: "'Imperial Script', cursive",
                fontWeight: 400,
                fontSynthesis: 'none',
                WebkitFontSmoothing: 'antialiased',
                wordSpacing: '0.22em',
                fontSize: 'clamp(28px, 4.6cqw, 56px)',
                lineHeight: 1,
                marginBottom: '-4px',
                whiteSpace: 'nowrap'
              }}
            >
              {rawTeacherName}
            </span>
          </div>
        )}

        {/* Instructor Designation (Transparent background, matching student signature spacing) */}
        <div 
          className="absolute text-center px-1 z-10"
          style={{
            top: config.hasBakedSignatureLine ? '90.2%' : '89.6%',
            left: '61.5%',
            width: '34.0%'
          }}
        >
          <div 
            className="font-sans tracking-[0.14em] text-[#0C1753] font-semibold uppercase truncate"
            style={{
              fontSize: 'clamp(7px, 0.98cqw, 11.25px)',
              lineHeight: 1
            }}
          >
            {isCompletedAndApproved && rawTeacherName
              ? rawTeacherName.toUpperCase()
              : 'USA VOYAGER INSTRUCTOR'}
          </div>
          {!config.hasBakedSignatureLine && (
            <div
              className="font-sans tracking-[0.12em] text-[#0C1753] font-semibold uppercase whitespace-nowrap mt-1"
              style={{
                fontSize: 'clamp(7px, 0.98cqw, 11.25px)',
                lineHeight: 1.15
              }}
            >
              {isCompletedAndApproved && rawTeacherName && (rawTeacherName.toLowerCase().includes('alejandra') || data.teacherApproval?.teacherId === 'tch-001')
                ? 'ENGLISH TEACHER | ID: DOC-001'
                : 'USA VOYAGER'}
            </div>
          )}
        </div>
      </div>
    );
  };



  const activeSlideLevel = orderedLevels[currentCertIndex] || selectedLevel;
  const activeSlideConfig = LEVEL_CERT_CONFIGS[activeSlideLevel];
  const activeSlideCert = getCertificateForLevel(activeSlideLevel);
  const isActiveCertAchieved =
    activeSlideCert.status === 'GOAL_ACHIEVED' && Boolean(activeSlideCert.teacherApproval?.approved);

  const getActiveCertificateShareMeta = () => {
    const certTitle =
      activeSlideLevel === 'CITIZENSHIP'
        ? 'USA Voyager U.S. Citizenship Test Proficiency Certificate'
        : `USA Voyager Certificate ${activeSlideLevel} of English Proficiency`;
    const baseUrl = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : 'https://usavoyager.com';
    const verifyUrl = `${baseUrl}?certificate=${encodeURIComponent(activeSlideCert.certificateNumber || activeSlideLevel)}`;
    const shareText =
      selectedLang === 'EN'
        ? `I earned my ${certTitle} (${activeSlideCert.certificateNumber || activeSlideLevel}) with USA Voyager!`
        : `¡Obtuve mi ${certTitle} (${activeSlideCert.certificateNumber || activeSlideLevel}) en USA Voyager!`;
    return { certTitle, verifyUrl, shareText };
  };

  const handleOpenCertificateInNewPage = (data: CertificateRecord, config: LevelCertificateConfig) => {
    const isAchieved = data.status === 'GOAL_ACHIEVED' && Boolean(data.teacherApproval?.approved);
    if (!isAchieved) return;
    setFullscreenCert({ data, config });
  };

  const loadImageForCanvas = (src: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  const handleDownloadAchievedCertificate = async () => {
    if (!isActiveCertAchieved || isDownloadingCert) return;
    setIsDownloadingCert(true);
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      const W = 1427;
      const H = 1102;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        window.print();
        return;
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);

      const bgImg = await loadImageForCanvas(activeSlideConfig.bgImage);
      ctx.drawImage(bgImg, 0, 0, W, H);

      const usesDarkSpaceHeader = Boolean(activeSlideConfig.hasDarkSpaceHeader);
      if (!usesDarkSpaceHeader) {
        ctx.save();
        ctx.translate(W * 0.5, H * 0.48);
        ctx.scale(W * 0.26, H * 0.42);
        const rad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        rad.addColorStop(0, 'rgba(255,255,255,1)');
        rad.addColorStop(0.48, 'rgba(255,255,255,1)');
        rad.addColorStop(0.68, 'rgba(255,255,255,0.92)');
        rad.addColorStop(0.84, 'rgba(255,255,255,0.5)');
        rad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = rad;
        ctx.fillRect(-2.5, -2.5, 5, 5);
        ctx.restore();

        const lin = ctx.createLinearGradient(0, H * 0.81, 0, H);
        lin.addColorStop(0, 'rgba(255,255,255,0)');
        lin.addColorStop(0.26, 'rgba(255,255,255,0.72)');
        lin.addColorStop(0.52, 'rgba(255,255,255,1)');
        lin.addColorStop(1, 'rgba(255,255,255,1)');
        ctx.fillStyle = lin;
        ctx.fillRect(0, H * 0.81, W, H * 0.19);
      }

      const [titleLogo, taglineLogo, sealImg] = await Promise.all([
        loadImageForCanvas(
          usesDarkSpaceHeader ? '/assets/aistudio/cert_header_title_white.png' : '/assets/aistudio/cert_header_title.png'
        ),
        loadImageForCanvas(
          usesDarkSpaceHeader ? '/assets/aistudio/cert_header_tagline_white.png' : '/assets/aistudio/cert_header_tagline.png'
        ),
        loadImageForCanvas(activeSlideConfig.sealImage || CEFR_GOLD_SEALS[activeSlideConfig.level as CefrLevel]),
      ]);

      const logoW = W * 0.3;
      const logoH = (titleLogo.naturalHeight / titleLogo.naturalWidth) * logoW;
      const logoY = H * 0.055;
      ctx.drawImage(titleLogo, (W - logoW) / 2, logoY, logoW, logoH);

      const tagW = logoW * 0.86;
      const tagH = (taglineLogo.naturalHeight / taglineLogo.naturalWidth) * tagW;
      ctx.drawImage(taglineLogo, (W - tagW) / 2, logoY + logoH + W * 0.009, tagW, tagH);

      // Title + student name + description centered between header and seal
      const titleLines = activeSlideConfig.customTitle
        ? activeSlideConfig.customTitle.en
        : [`Certificate ${activeSlideConfig.level}`, 'of English', 'Proficiency'];
      const descLines = [
        ...(studentFullName ? [studentFullName] : []),
        ...activeSlideConfig.defaultDescription.en.split('\n'),
      ];

      const titleFontSize = Math.round(W * 0.0355);
      const titleLineH = titleFontSize * 1.18;
      const descFontSize = Math.round(W * 0.018);
      const descLineH = descFontSize * 1.35;
      const blockTop = H * (usesDarkSpaceHeader ? 0.165 : 0.12);
      const blockBottom = H * (1 - 0.255);
      const totalContentH = titleLines.length * titleLineH + W * 0.016 + descLines.length * descLineH;
      let cursorY = blockTop + (blockBottom - blockTop - totalContentH) / 2 + titleFontSize * 0.85;

      ctx.textAlign = 'center';
      ctx.fillStyle = '#0C1753';
      ctx.font = `600 ${titleFontSize}px Cinzel, Georgia, serif`;
      titleLines.forEach((line) => {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += titleLineH;
      });

      cursorY += W * 0.016;
      ctx.fillStyle = '#000000';
      ctx.font = `400 ${descFontSize}px Cinzel, Georgia, serif`;
      descLines.forEach((line) => {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += descLineH;
      });

      // Gold seal
      const sealSize = W * 0.17;
      ctx.drawImage(sealImg, W / 2 - sealSize / 2, H * 0.855 - sealSize / 2, sealSize, sealSize);

      // Signatures & metadata
      const rawTeacherName =
        (activeSlideCert.teacherApproval?.teacherName || 'USA Voyager Instructor').replace(/\s*\(.*?\)\s*/g, '').trim() || 'USA Voyager Instructor';
      const sigFontSize = Math.round(W * 0.046);
      ctx.fillStyle = '#0C1753';
      ctx.font = `400 ${sigFontSize}px "Imperial Script", cursive`;
      ctx.fillText(studentFullName, W * 0.215, H * 0.882);
      ctx.fillText(rawTeacherName, W * 0.785, H * 0.882);

      const metaFontSize = Math.round(W * 0.0106);
      ctx.font = `600 ${metaFontSize}px Raleway, sans-serif`;
      ctx.fillText(`STUDENT | ID: ${studentId}`, W * 0.215, H * 0.908);
      if (activeSlideCert.achievementDate) {
        ctx.fillText(formatCertificateDate(activeSlideCert.achievementDate, 'EN').toUpperCase(), W * 0.215, H * 0.927);
      }

      const teacherMetaFontSize = Math.round(W * 0.0098);
      ctx.font = `600 ${teacherMetaFontSize}px Raleway, sans-serif`;
      ctx.fillText(rawTeacherName.toUpperCase(), W * 0.785, H * 0.908);
      const teacherSubLabel =
        rawTeacherName.toLowerCase().includes('alejandra') || activeSlideCert.teacherApproval?.teacherId === 'tch-001'
          ? 'ENGLISH TEACHER | ID: DOC-001'
          : 'USA VOYAGER';
      ctx.fillText(teacherSubLabel, W * 0.785, H * 0.927);

      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `USA-Voyager-Certificate-${activeSlideLevel}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      window.print();
    } finally {
      setIsDownloadingCert(false);
    }
  };

  const handleCopyCertificateLink = async () => {
    const { shareText, verifyUrl } = getActiveCertificateShareMeta();
    try {
      await navigator.clipboard.writeText(`${shareText} ${verifyUrl}`);
      setCopiedCertLink(true);
      window.setTimeout(() => setCopiedCertLink(false), 2500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const shareMeta = getActiveCertificateShareMeta();
  const linkedInShareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareMeta.verifyUrl)}`;
  const whatsAppShareUrl = `https://wa.me/?text=${encodeURIComponent(`${shareMeta.shareText} ${shareMeta.verifyUrl}`)}`;
  const emailShareUrl = `mailto:?subject=${encodeURIComponent(shareMeta.certTitle)}&body=${encodeURIComponent(`${shareMeta.shareText}\n\n${shareMeta.verifyUrl}`)}`;

  return (
    <div className="w-full flex flex-col items-center">
      {/* Print Stylesheet Hook (Scoped once for the currently active certificate slide) */}
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .voyager-certificate-carousel-viewport { overflow: visible !important; }
          .voyager-certificate-carousel-track { transform: none !important; }
          .voyager-certificate-printable, .voyager-certificate-printable * { visibility: visible !important; }
          .voyager-certificate-printable {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100vw !important;
            height: 100vh !important;
            margin: 0 !important;
            padding: 0 !important;
            background-size: contain !important;
            background-repeat: no-repeat !important;
            background-position: center !important;
          }
        }
      `}</style>

      {/* Clean Image-Only Horizontal Certificate Carousel */}
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label={selectedLang === 'EN' ? 'Certificates gallery' : 'Galería de certificados'}
        tabIndex={0}
        onKeyDown={handleCarouselKeyDown}
        onTouchStart={(e) => {
          if (e.touches.length === 1) {
            handleSwipeStart(e.touches[0].clientX, e.touches[0].clientY);
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 1) {
            handleSwipeMove(e.touches[0].clientX, e.touches[0].clientY);
          }
        }}
        onTouchEnd={handleSwipeEnd}
        onTouchCancel={handleSwipeEnd}
        onMouseEnter={() => setIsSlideshowHovered(true)}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          handleSwipeStart(e.clientX, e.clientY);
        }}
        onMouseMove={(e) => {
          if (!isDragging) return;
          handleSwipeMove(e.clientX, e.clientY);
        }}
        onMouseUp={handleSwipeEnd}
        onMouseLeave={() => {
          setIsSlideshowHovered(false);
          handleSwipeEnd();
        }}
        className={`voyager-certificate-carousel-viewport relative w-full overflow-hidden rounded-[16px] sm:rounded-[20px] touch-pan-y select-none focus:outline-none ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div
          className={`voyager-certificate-carousel-track flex w-full ${
            isDragging ? 'transition-none' : 'transition-transform duration-500 ease-out'
          }`}
          style={{
            transform: `translateX(calc(-${currentCertIndex * 100}% + ${dragOffsetPx}px))`
          }}
        >
          {orderedLevels.map((lvl, idx) => {
            const slideConfig = LEVEL_CERT_CONFIGS[lvl];
            const slideCert = getCertificateForLevel(lvl);
            const isActiveSlide = idx === currentCertIndex;
            const isSlideAchieved =
              slideCert.status === 'GOAL_ACHIEVED' && Boolean(slideCert.teacherApproval?.approved);

            return (
              <div
                key={lvl}
                role="group"
                aria-roledescription="slide"
                aria-label={
                  lvl === 'CITIZENSHIP'
                    ? (selectedLang === 'EN'
                        ? `U.S. Citizenship Test Proficiency Certificate (${idx + 1} of ${orderedLevels.length})`
                        : `Certificado de Suficiencia para Ciudadanía EE.UU. (${idx + 1} de ${orderedLevels.length})`)
                    : selectedLang === 'EN'
                      ? `Certificate ${lvl} (${idx + 1} of ${orderedLevels.length})`
                      : `Certificado ${lvl} (${idx + 1} de ${orderedLevels.length})`
                }
                aria-hidden={!isActiveSlide}
                className="w-full shrink-0 flex items-center justify-center"
              >
                {/* Clean Borderless Diploma Sheet (Click to open in another page ONLY for achieved certificates) */}
                <div
                  onClick={() => {
                    if (isSlideAchieved && !wasDraggedRef.current) {
                      handleOpenCertificateInNewPage(slideCert, slideConfig);
                    }
                  }}
                  title={
                    isSlideAchieved
                      ? (selectedLang === 'EN' ? 'Click to view certificate full screen' : 'Haz clic para ver el certificado en pantalla completa')
                      : undefined
                  }
                  className={`relative w-full rounded-[16px] sm:rounded-[20px] overflow-hidden select-none shadow-[0_2px_12px_rgba(15,23,42,0.08)] ${
                    !fullscreenCert && isActiveSlide ? 'voyager-certificate-printable' : ''
                  } ${isSlideAchieved ? 'cursor-pointer' : ''}`}
                >
                  {renderDynamicCertificate(slideCert, slideConfig)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Subtle Carousel Controls: Left/Right Arrows + Centered Pagination Dots + Flush-Right Share/Download/Print */}
      <div className="w-full relative flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 mt-3.5 sm:mt-4 min-h-[32px] select-none">
        <div className="flex items-center gap-1.5 sm:gap-2 z-10">
          <button
            type="button"
            onClick={handlePrevCertificate}
            aria-label={selectedLang === 'EN' ? 'Previous certificate' : 'Certificado anterior'}
            title={selectedLang === 'EN' ? 'Previous certificate' : 'Certificado anterior'}
            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full border-0 flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer ${
              isDarkMode
                ? 'bg-slate-800 text-slate-100 hover:bg-blue-600 hover:text-white'
                : 'bg-white text-black hover:bg-blue-600 hover:text-white'
            }`}
          >
            <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
          </button>
          <button
            type="button"
            onClick={handleNextCertificate}
            aria-label={selectedLang === 'EN' ? 'Next certificate' : 'Siguiente certificado'}
            title={selectedLang === 'EN' ? 'Next certificate' : 'Siguiente certificado'}
            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full border-0 flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer ${
              isDarkMode
                ? 'bg-slate-800 text-slate-100 hover:bg-blue-600 hover:text-white'
                : 'bg-white text-black hover:bg-blue-600 hover:text-white'
            }`}
          >
            <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
          </button>
          {autoRotate && (
            <button
              type="button"
              onClick={() => setIsSlideshowPlaying((prev) => !prev)}
              aria-label={
                isSlideshowPlaying
                  ? (selectedLang === 'EN' ? 'Pause certificate slideshow' : 'Pausar presentación de certificados')
                  : (selectedLang === 'EN' ? 'Play certificate slideshow' : 'Reproducir presentación de certificados')
              }
              title={
                isSlideshowPlaying
                  ? (selectedLang === 'EN' ? 'Pause slideshow' : 'Pausar presentación')
                  : (selectedLang === 'EN' ? 'Play slideshow' : 'Reproducir presentación')
              }
              className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full border-0 flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer ${
                isDarkMode
                  ? 'bg-slate-800 text-slate-100 hover:bg-blue-600 hover:text-white'
                  : 'bg-white text-black hover:bg-blue-600 hover:text-white'
              }`}
            >
              {isSlideshowPlaying ? (
                <Pause className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.3]" />
              ) : (
                <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.3] ml-0.5" />
              )}
            </button>
          )}
        </div>

        {/* Centered Small Pagination Dots */}
        <div className="sm:absolute sm:left-1/2 sm:-translate-x-1/2 flex items-center gap-2 sm:gap-2.5">
          {orderedLevels.map((lvl) => {
            const isDotActive = selectedLevel === lvl;
            return (
              <button
                key={lvl}
                type="button"
                onClick={() => {
                  hasManualSelectionRef.current = true;
                  setSelectedLevel(lvl);
                }}
                aria-label={
                  lvl === 'CITIZENSHIP'
                    ? (selectedLang === 'EN' ? 'View U.S. Citizenship Test Proficiency certificate' : 'Ver certificado de Suficiencia para Ciudadanía EE.UU.')
                    : selectedLang === 'EN'
                      ? `View ${lvl} certificate`
                      : `Ver certificado ${lvl}`
                }
                aria-current={isDotActive ? 'true' : undefined}
                title={
                  lvl === 'CITIZENSHIP'
                    ? (selectedLang === 'EN' ? 'U.S. Citizenship Test Proficiency' : 'Suficiencia Ciudadanía EE.UU.')
                    : lvl
                }
                className={`w-2.5 h-2.5 rounded-full border-0 transition-colors cursor-pointer outline-none focus:outline-none ${
                  isDarkMode
                    ? isDotActive
                      ? 'bg-blue-600'
                      : 'bg-slate-400/45 hover:bg-blue-500/80'
                    : isDotActive
                      ? 'bg-blue-600'
                      : 'bg-[#1F1A14]/25 hover:bg-blue-600/70'
                }`}
              />
            );
          })}
        </div>

        {/* Achieved-Certificate-Only Sharing, Download & Print Bar (Flush right on bottom row) */}
        {isActiveCertAchieved && (
          <div className="flex items-center justify-end gap-2 ml-auto z-10 select-none">
            <div ref={shareMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsShareMenuOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full border-0 text-xs font-semibold transition-colors duration-200 cursor-pointer active:scale-95 ${
                  isDarkMode
                    ? 'bg-slate-800 text-slate-100 hover:bg-blue-600 hover:text-white'
                    : 'bg-white text-black hover:bg-blue-600 hover:text-white'
                }`}
                title={selectedLang === 'EN' ? 'Share achieved certificate' : 'Compartir certificado aprobado'}
                aria-label={selectedLang === 'EN' ? 'Share achieved certificate' : 'Compartir certificado aprobado'}
                aria-expanded={isShareMenuOpen}
              >
                <Share2 className="w-3.5 h-3.5 stroke-[2.2]" />
                <span>{selectedLang === 'EN' ? 'Share' : 'Compartir'}</span>
              </button>

              {isShareMenuOpen && (
                <div className="absolute right-0 bottom-full mb-1.5 w-48 bg-white border border-black/20 rounded-xl shadow-lg py-1.5 z-40 text-left text-xs text-[#1F1A14]">
                  <a
                    href={linkedInShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsShareMenuOpen(false)}
                    className="flex items-center gap-2 px-3.5 py-2 hover:bg-blue-50 hover:text-blue-600 font-semibold transition-colors outline-none focus:outline-none"
                  >
                    <ExternalLink className="w-3.5 h-3.5 stroke-[2]" />
                    <span>LinkedIn</span>
                  </a>
                  <a
                    href={whatsAppShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsShareMenuOpen(false)}
                    className="flex items-center gap-2 px-3.5 py-2 hover:bg-blue-50 hover:text-blue-600 font-semibold transition-colors outline-none focus:outline-none"
                  >
                    <ExternalLink className="w-3.5 h-3.5 stroke-[2]" />
                    <span>WhatsApp</span>
                  </a>
                  <a
                    href={emailShareUrl}
                    onClick={() => setIsShareMenuOpen(false)}
                    className="flex items-center gap-2 px-3.5 py-2 hover:bg-blue-50 hover:text-blue-600 font-semibold transition-colors outline-none focus:outline-none"
                  >
                    <Mail className="w-3.5 h-3.5 stroke-[2]" />
                    <span>{selectedLang === 'EN' ? 'Email' : 'Correo'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      handleCopyCertificateLink();
                      setIsShareMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2 hover:bg-blue-50 hover:text-blue-600 font-semibold transition-colors text-left cursor-pointer outline-none focus:outline-none"
                  >
                    {copiedCertLink ? (
                      <Check className="w-3.5 h-3.5 stroke-[2.4] text-emerald-700" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5 stroke-[2]" />
                    )}
                    <span>
                      {copiedCertLink
                        ? (selectedLang === 'EN' ? 'Link Copied' : 'Enlace Copiado')
                        : (selectedLang === 'EN' ? 'Copy Link' : 'Copiar Enlace')}
                    </span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleDownloadAchievedCertificate}
              disabled={isDownloadingCert}
              className={`w-8 h-8 rounded-full border-0 flex items-center justify-center transition-colors duration-200 cursor-pointer active:scale-95 disabled:opacity-60 ${
                isDarkMode
                  ? 'bg-slate-800 text-slate-100 hover:bg-blue-600 hover:text-white'
                  : 'bg-white text-black hover:bg-blue-600 hover:text-white'
              }`}
              title={selectedLang === 'EN' ? 'Download certificate' : 'Descargar certificado'}
              aria-label={selectedLang === 'EN' ? 'Download certificate' : 'Descargar certificado'}
            >
              <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className={`w-8 h-8 rounded-full border-0 flex items-center justify-center transition-colors duration-200 cursor-pointer active:scale-95 ${
                isDarkMode
                  ? 'bg-slate-800 text-slate-100 hover:bg-blue-600 hover:text-white'
                  : 'bg-white text-black hover:bg-blue-600 hover:text-white'
              }`}
              title={selectedLang === 'EN' ? 'Print certificate' : 'Imprimir certificado'}
              aria-label={selectedLang === 'EN' ? 'Print certificate' : 'Imprimir certificado'}
            >
              <Printer className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
            </button>
          </div>
        )}
      </div>

      {/* Fullscreen Achieved Certificate Viewer Portal (renders live in-app assets + Print/Save PDF & Close button) */}
      {fullscreenCert && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            fullscreenCert.config.level === 'CITIZENSHIP'
              ? 'USA Voyager — U.S. Citizenship Test Proficiency Certificate'
              : `USA Voyager — Certificate ${fullscreenCert.config.level} of English Proficiency`
          }
          onClick={() => setFullscreenCert(null)}
          className="fixed inset-0 z-[9999] bg-[#0B1B3B] overflow-y-auto flex flex-col items-center justify-center p-4 sm:p-6 gap-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[1140px] flex flex-wrap items-center justify-between gap-3 text-white text-[13px] print:hidden"
          >
            <div className="truncate min-w-0">
              <strong className="font-bold">
                {fullscreenCert.config.level === 'CITIZENSHIP'
                  ? 'USA Voyager — U.S. Citizenship Test Proficiency Certificate'
                  : `USA Voyager — Certificate ${fullscreenCert.config.level} of English Proficiency`}
              </strong>
              {' · '}
              <span>{fullscreenCert.data.certificateNumber || fullscreenCert.config.level}</span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs tracking-[0.05em] uppercase px-[18px] py-2 rounded-full transition-colors cursor-pointer"
              >
                {selectedLang === 'EN' ? 'Print / Save PDF' : 'Imprimir / Guardar PDF'}
              </button>
              <button
                type="button"
                onClick={() => setFullscreenCert(null)}
                aria-label={selectedLang === 'EN' ? 'Close certificate preview' : 'Cerrar vista previa del certificado'}
                title={selectedLang === 'EN' ? 'Close' : 'Cerrar'}
                className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-100 text-[#0B1B3B] font-bold text-xs tracking-[0.05em] uppercase px-4 py-2 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>{selectedLang === 'EN' ? 'Close' : 'Cerrar'}</span>
              </button>
            </div>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[1140px] rounded-[18px] overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.45)] voyager-certificate-printable"
          >
            {renderDynamicCertificate(fullscreenCert.data, fullscreenCert.config)}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

