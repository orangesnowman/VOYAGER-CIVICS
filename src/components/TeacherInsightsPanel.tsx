import React, { useState, useEffect } from 'react';
import { 
  Users, 
  Search, 
  BookOpen, 
  GraduationCap, 
  UserCheck, 
  FileText, 
  MessageSquare, 
  Mail, 
  UserPlus,
  RefreshCw,
  X,
  AlertCircle,
  Volume2,
  Award,
  Compass,
  Clock,
  CheckCircle2
} from 'lucide-react';
import { auth, getCachedServerAuthContext, subscribeServerAuthContext, ServerAuthContext } from '../services/firebaseAuth';
import { 
  StudentSummary, 
  HomeworkItem, 
  TeacherFeedbackItem, 
  fetchAssignedStudents, 
  fetchStudentHomework, 
  fetchStudentFeedback,
  assignHomeworkToStudent
} from '../services/teacherStudentService';
import { StudentCard } from './teacher/StudentCard';
import { StudentHomeworkTab } from './teacher/StudentHomeworkTab';
import { StudentFeedbackTab } from './teacher/StudentFeedbackTab';
import { LinkStudentModal } from './teacher/LinkStudentModal';
import { StudentCertificationTab } from './teacher/StudentCertificationTab';
import { fetchStudentEvaluations, LessonEvaluationRecord } from '../domain/LessonGradingSystem';
import { studyPlanEngine, PersonalizedStudyPlan, StudyPlanActivity } from '../domain/StudyPlanEngine';
import { vocabularyTracker } from '../domain/VocabularyTracker';
import { simulationScenariosEngine, RealWorldScenario } from '../domain/SimulationScenariosEngine';
import { PrivateLessonsWorkflow } from './PrivateLessonsWorkflow';
import { TeacherPrivateServicesTab } from './teacher/TeacherPrivateServicesTab';
import { TeacherCommercialOpportunitiesTab } from './teacher/TeacherCommercialOpportunitiesTab';
import {
  readCommercialOpportunities,
  syncCommercialOpportunitiesFromBackend,
  VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT,
} from '../services/commercialNegotiationService';
import {
  ALEJANDRA_TEACHER_ID,
  getTeacherProfileById,
  getPrivateLessonRequests,
  syncPrivateLessonRequestsFromFirestore,
  StudentProfileSnapshot,
  TeacherProfileConfig,
  PrivateLessonRequest,
  buildPrivateLessonsIntroPrompt,
} from '../services/privateLessonsService';

interface TeacherInsightsPanelProps {
  selectedLang: 'EN' | 'ES';
  onNavigateTab?: (tab: 'home' | 'chat' | 'progress' | 'roadmap' | 'teachers' | 'settings') => void;
  onOpenAuthModal?: () => void;
  chatMessages?: any[];
  isPaused?: boolean;
  isConnected?: boolean;
  pause?: () => void;
  resume?: () => void;
  onAskVoyager?: (text: string) => void;
  onStopVoyagerAudio?: () => void;
  scores?: any;
  learnedWords?: string[];
  accentPatterns?: string[];
}

export const TeacherInsightsPanel: React.FC<TeacherInsightsPanelProps> = ({
  selectedLang,
  onOpenAuthModal,
  onAskVoyager,
  onStopVoyagerAudio,
  scores
}) => {
  const [currentUser, setCurrentUser] = useState<any>(auth.currentUser);
  const [serverAuth, setServerAuth] = useState<ServerAuthContext | null>(() => getCachedServerAuthContext());
  const [portalView, setPortalView] = useState<'students' | 'proposals' | 'commercial' | 'tiempo' | 'student_private'>('students');
  const [leadTeacher, setLeadTeacher] = useState<TeacherProfileConfig>(() => getTeacherProfileById(ALEJANDRA_TEACHER_ID));
  const [privateRequests, setPrivateRequests] = useState<PrivateLessonRequest[]>(() => getPrivateLessonRequests());
  const [commercialOppsCount, setCommercialOppsCount] = useState<number>(() =>
    readCommercialOpportunities().filter(
      (o) => o.outcome !== 'closed_no_purchase' && o.outcome !== 'full_sale'
    ).length
  );
  const [assignedStudents, setAssignedStudents] = useState<StudentSummary[]>([]);
  const [isLoadingStudents, setIsLoadingStudents] = useState<boolean>(true);
  const [selectedStudent, setSelectedStudent] = useState<StudentSummary | null>(null);

  const triggerTeacherOralReport = (student: StudentSummary | null) => {
    if (!student) return;
    const studentName = student.name || 'Estudiante';
    const level = student.cefrLevel || student.levelEstimate || 'Intermedio';
    const goal = student.goal || 'Conversación general';
    
    const pron = student.scores?.pronunciation ?? 82;
    const gram = student.scores?.grammar ?? 74;
    const flu = student.scores?.naturalness ?? 74;
    const conf = student.scores?.confidence ?? 68;

    const reportPrompt = selectedLang === 'EN'
      ? `[MANDATORY SYSTEM INSTRUCTION: TEACHER ORAL BRIEFING]
The instructor has requested an oral briefing for student ${studentName}.
Speak aloud in your natural Voyager voice (Puck) to deliver a clear, concise, professional briefing (20–30 seconds) in English covering the student's current standing and performance.

STUDENT DATA FOR INSTRUCTOR:
- Student: ${studentName}
- CEFR Level: ${level}
- Learning Goal: ${goal}
- Pronunciation Metric: ${pron}%
- Grammar Metric: ${gram}%
- Fluency Metric: ${flu}%
- Confidence Metric: ${conf}%

STRICT TEACHER BRIEFING RULES:
1. NO ENGLISH TEACHING DRILLS: This channel is strictly for briefing the instructor on student progress—do not run student exercises here.
2. CONSTRUCTIVE SPOKEN METRICS: Verbally summarize strengths (e.g., pronunciation at ${pron}%) and areas for improvement (e.g., confidence at ${conf}% or fluency at ${flu}%).
3. ACTIONABLE PEDAGOGICAL RECOMMENDATION: Recommend one clear focus area for the student's next lessons.
4. HISTORICAL DATA HONESTY: If multi-month historical data is unavailable, explicitly inform the instructor that these figures represent a baseline starting point and additional sessions are needed for longitudinal trends.`
      : `[INSTRUCCIÓN DE SISTEMA MANDATORIA: INFORME ORAL PARA PROFESOR]
El docente ha solicitado el informe del estudiante ${studentName}.
Habla en voz alta con tu voz natural de Voyager (Puck) para darle al profesor un resumen oral claro, conciso y profesional (de 20 a 30 segundos) en español sobre el estado y rendimiento de este estudiante.

INFORMACIÓN DEL ESTUDIANTE PARA EL PROFESOR:
- Estudiante: ${studentName}
- Nivel CEFR: ${level}
- Meta: ${goal}
- Métrica Pronunciación: ${pron}%
- Métrica Gramática: ${gram}%
- Métrica Fluidez: ${flu}%
- Métrica Confianza: ${conf}%

REGLAS ESTRICTAS DE RESUMEN PARA DOCENTES:
1. PROHIBIDO DAR CLASES O ENSEÑAR INGLÉS: Este espacio es únicamente para explicar el progreso del estudiante según sus datos al profesor.
2. RESUMEN CONSTRUCTIVO VERBAL: Explica fortalezas (por ejemplo, pronunciación del ${pron}%) y áreas de oportunidad concretas (como confianza del ${conf}% o fluidez del ${flu}%).
3. RECOMENDACIÓN PEDAGÓGICA SOBRE DATOS: Proporciona una recomendación pedagógica concisa sobre en qué área enfocarse en sus próximas lecciones.
4. HONESTIDAD TOTAL SOBRE PROGRESO HISTÓRICO: Si no hay un historial acumulado de varios meses de este estudiante, acláralo explícitamente al profesor explicando que estos datos corresponden a su punto de partida base y que requerirá más sesiones acumuladas para evaluar tendencias históricas.`;

    if (typeof onAskVoyager === 'function') {
      onAskVoyager(reportPrompt);
    }
  };

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [levelFilter, setLevelFilter] = useState<string>('ALL');

  // Selected student data
  const [studentHomework, setStudentHomework] = useState<HomeworkItem[]>([]);
  const [studentFeedback, setStudentFeedback] = useState<TeacherFeedbackItem[]>([]);
  const [studentEvaluations, setStudentEvaluations] = useState<LessonEvaluationRecord[]>([]);
  const [studentStudyPlan, setStudentStudyPlan] = useState<PersonalizedStudyPlan | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState<boolean>(false);
  const [activeDetailTab, setActiveDetailTab] = useState<'homework' | 'feedback' | 'plan' | 'metrics' | 'scenarios' | 'certification'>('homework');
  const [scenarioAssignSuccess, setScenarioAssignSuccess] = useState<string | null>(null);

  // Link student modal
  const [showLinkModal, setShowLinkModal] = useState<boolean>(false);

  const handleAssignScenario = async (scen: RealWorldScenario) => {
    if (!selectedStudent) return;
    try {
      const newItem = await assignHomeworkToStudent({
        studentId: selectedStudent.id,
        title: `${selectedLang === 'EN' ? 'Simulation:' : 'Simulación:'} ${scen.title}`,
        description: scen.objective,
        assignedBy: currentUser?.displayName || 'Alejandra Francois (Docente)',
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        status: 'PENDING',
        level: scen.cefrLevel
      });
      setStudentHomework(prev => [newItem, ...prev]);
      setScenarioAssignSuccess(scen.title);
      setTimeout(() => setScenarioAssignSuccess(null), 4000);
    } catch (err) {
      console.error('Failed to assign scenario:', err);
    }
  };

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((user) => {
      setCurrentUser(user);
    });
    const unsubServerAuth = subscribeServerAuthContext((ctx) => {
      setServerAuth(ctx);
    });
    return () => {
      unsubscribe();
      unsubServerAuth();
    };
  }, []);

  useEffect(() => {
    syncPrivateLessonRequestsFromFirestore({ isAdmin: true })
      .then((synced) => setPrivateRequests(synced))
      .catch(() => {});

    const handleRefreshPrivate = () => {
      setLeadTeacher(getTeacherProfileById(ALEJANDRA_TEACHER_ID));
      setPrivateRequests(getPrivateLessonRequests());
    };
    const handleRefreshCommercial = () => {
      const opps = readCommercialOpportunities();
      setCommercialOppsCount(
        opps.filter((o) => o.outcome !== 'closed_no_purchase' && o.outcome !== 'full_sale').length
      );
    };
    syncCommercialOpportunitiesFromBackend().then(handleRefreshCommercial).catch(() => {});

    window.addEventListener('voyager_teacher_profiles_updated', handleRefreshPrivate);
    window.addEventListener('voyager_private_requests_updated', handleRefreshPrivate);
    window.addEventListener(VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT, handleRefreshCommercial);
    return () => {
      window.removeEventListener('voyager_teacher_profiles_updated', handleRefreshPrivate);
      window.removeEventListener('voyager_private_requests_updated', handleRefreshPrivate);
      window.removeEventListener(VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT, handleRefreshCommercial);
    };
  }, []);

  const loadStudents = async () => {
    if (!currentUser) {
      setAssignedStudents([]);
      setIsLoadingStudents(false);
      return;
    }

    setIsLoadingStudents(true);
    try {
      const students = await fetchAssignedStudents(currentUser.uid, currentUser.email || undefined);
      setAssignedStudents(students);
      if (students.length > 0 && !selectedStudent) {
        setSelectedStudent(students[0]);
      } else if (students.length === 0) {
        setSelectedStudent(null);
      }
    } catch (err) {
      console.error('Failed to load students:', err);
      setAssignedStudents([]);
    } finally {
      setIsLoadingStudents(false);
    }
  };

  useEffect(() => {
    loadStudents();
  }, [currentUser]);

  useEffect(() => {
    if (!selectedStudent) {
      setStudentHomework([]);
      setStudentFeedback([]);
      setStudentEvaluations([]);
      setStudentStudyPlan(null);
      return;
    }

    let isMounted = true;
    const loadDetails = async () => {
      setIsLoadingDetails(true);
      try {
        const [hw, fb, evals, plan] = await Promise.all([
          fetchStudentHomework(selectedStudent.id),
          fetchStudentFeedback(selectedStudent.id),
          fetchStudentEvaluations(selectedStudent.id),
          studyPlanEngine.fetchRemotePlan(selectedStudent.id)
        ]);
        if (isMounted) {
          setStudentHomework(hw);
          setStudentFeedback(fb);
          setStudentEvaluations(evals);
          setStudentStudyPlan(plan || studyPlanEngine.getOrGeneratePlan(selectedStudent.id, selectedLang, selectedStudent.cefrLevel || 'B1', selectedStudent.goal, selectedStudent.scores));
        }
      } catch (err) {
        console.error('Failed to load student details:', err);
      } finally {
        if (isMounted) setIsLoadingDetails(false);
      }
    };

    loadDetails();

    const handleAssignmentsUpdated = () => {
      if (isMounted) loadDetails();
    };
    window.addEventListener('voyager_assignments_updated', handleAssignmentsUpdated);
    window.addEventListener('voyager_lesson_attempts_updated', handleAssignmentsUpdated);
    window.addEventListener('voyager_study_plan_updated', handleAssignmentsUpdated);

    return () => { 
      isMounted = false; 
      window.removeEventListener('voyager_assignments_updated', handleAssignmentsUpdated);
      window.removeEventListener('voyager_lesson_attempts_updated', handleAssignmentsUpdated);
      window.removeEventListener('voyager_study_plan_updated', handleAssignmentsUpdated);
    };
  }, [selectedStudent, selectedLang]);

  const handleAdoptRecommendation = async (activity: StudyPlanActivity) => {
    if (!selectedStudent || !currentUser) return;
    try {
      const newItem = await assignHomeworkToStudent({
        studentId: selectedStudent.id,
        title: activity.title,
        objective: activity.objective,
        description: activity.subtitle,
        instructions: activity.reason,
        level: activity.cefrLevel,
        category: activity.category,
        lessonId: activity.lessonId
      });
      setStudentHomework(prev => [newItem, ...prev]);
      setActiveDetailTab('homework');
    } catch (err) {
      console.error('Failed to adopt recommendation:', err);
    }
  };

  const filteredStudents = assignedStudents.filter(student => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch = !q || 
      student.name.toLowerCase().includes(q) || 
      student.email.toLowerCase().includes(q) ||
      (student.cefrLevel && student.cefrLevel.toLowerCase().includes(q));

    const studentLevel = (student.cefrLevel || student.levelEstimate || 'NONE').toUpperCase();
    const matchesLevel = levelFilter === 'ALL' || 
      (levelFilter === 'NONE' ? (!student.cefrLevel && !student.levelEstimate) : studentLevel.includes(levelFilter));

    return matchesSearch && matchesLevel;
  });

  const isTeacherAdmin = Boolean(currentUser && serverAuth?.authenticated && serverAuth.isAdmin);

  const pendingPrivateRequestsCount = privateRequests.filter(
    (r) =>
      r.status === 'REQUEST_RECEIVED' ||
      r.status === 'IN_TEACHER_REVIEW' ||
      r.status === 'IN_NEGOTIATION'
  ).length;

  const buildStudentSnapshotFromProfile = (): StudentProfileSnapshot => {
    let saved: any = {};
    try {
      const raw = localStorage.getItem('voyager_user_account');
      if (raw) saved = JSON.parse(raw);
    } catch {
      saved = {};
    }
    return {
      studentId: currentUser?.uid || saved.studentId || 'STU-001',
      studentName:
        saved.name ||
        currentUser?.displayName ||
        (selectedLang === 'EN' ? 'Voyager Student' : 'Estudiante Voyager'),
      studentEmail: currentUser?.email || saved.email || '',
      membershipPlan: (saved.plan || 'FREE') as 'FREE' | 'BASIC' | 'PRO',
      estimatedCefrLevel: saved.levelEstimate || saved.cefrLevel || 'B1',
      learningGoal: saved.goal || '',
      personalInterests: saved.interests || '',
      professionalInterests: saved.category || '',
      scores: {
        pronunciation: scores?.pronunciation ?? 78,
        fluency: scores?.naturalness ?? 74,
        grammar: scores?.grammar ?? 76,
        confidence: scores?.confidence ?? 70,
      },
    };
  };

  const renderScoreMetric = (label: string, scoreVal: number | undefined) => {
    const hasScore = typeof scoreVal === 'number' && !isNaN(scoreVal);
    return (
      <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 text-left">
        <div className="text-[11px] uppercase tracking-wider font-semibold text-neutral-500 mb-1">
          {label}
        </div>
        {hasScore ? (
          <div className="flex items-baseline gap-1.5">
            <span className="text-xl font-black text-neutral-900 font-mono">{Math.round(scoreVal)}%</span>
            <span className="text-xs text-emerald-600 font-medium font-sans">
              {scoreVal >= 80 ? (selectedLang === 'EN' ? 'Advanced' : 'Avanzado') : (selectedLang === 'EN' ? 'In Progress' : 'En Progreso')}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1 text-neutral-400">
            <span className="text-sm font-semibold">—</span>
            <span className="text-xs italic">({selectedLang === 'EN' ? 'Unavailable' : 'No disponible'})</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div id="teacher-management-dashboard" className="w-full flex-1 flex flex-col bg-white text-neutral-900 text-left font-sans">
      {/* 🧭 Top Teacher Header Bar */}
      <header id="teacher-portal-header" className="border-b border-neutral-200 px-4 sm:px-6 py-4 bg-neutral-50/50">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-neutral-900 text-white flex items-center justify-center shadow-sm">
              <GraduationCap className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-neutral-900 tracking-tight">
                  {selectedLang === 'EN' ? 'Teacher Student Management' : 'Gestión Docente de Estudiantes'}
                </h1>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-neutral-900 text-amber-300 font-mono uppercase tracking-wider">
                  {isTeacherAdmin ? 'Admin / Docente' : 'Docente'}
                </span>
              </div>
              <p className="text-xs text-neutral-500">
                {currentUser 
                  ? (selectedLang === 'EN' ? `Signed in as: ${currentUser.email}` : `Sesión activa: ${currentUser.email}`)
                  : (selectedLang === 'EN' ? 'Sign in required to manage students' : 'Inicia sesión para gestionar a tus alumnos')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            {currentUser ? (
              <>
                <button
                  id="btn-refresh-roster"
                  onClick={loadStudents}
                  title={selectedLang === 'EN' ? 'Refresh Roster' : 'Actualizar Lista'}
                  className="p-2 text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200 rounded-lg transition-colors"
                >
                  <RefreshCw className={`w-4 h-4 ${isLoadingStudents ? 'animate-spin' : ''}`} />
                </button>
                <button
                  id="btn-link-student-modal"
                  onClick={() => setShowLinkModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold rounded-lg transition-all shadow-sm"
                >
                  <UserPlus className="w-3.5 h-3.5 text-amber-300" />
                  <span>{selectedLang === 'EN' ? 'Link Student' : 'Vincular Estudiante'}</span>
                </button>
              </>
            ) : (
              <button
                id="btn-teacher-signin"
                onClick={() => onOpenAuthModal && onOpenAuthModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-neutral-900 text-amber-300 text-xs font-bold rounded-lg shadow-sm hover:bg-neutral-800 transition-colors"
              >
                <UserCheck className="w-4 h-4" />
                <span>{selectedLang === 'EN' ? 'Sign In as Teacher' : 'Iniciar Sesión Docente'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-navigation: Students Roster, Private Proposals, Teacher Tiempo & Rate, and Student Private Lessons entry point */}
        <div className="max-w-7xl mx-auto mt-3 pt-3 border-t border-neutral-200/80 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPortalView('students')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                portalView === 'students'
                  ? 'bg-neutral-900 text-white'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              {selectedLang === 'EN' ? 'Students' : 'Estudiantes'}
            </button>
            <button
              type="button"
              onClick={() => setPortalView('proposals')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                portalView === 'proposals'
                  ? 'bg-neutral-900 text-white'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              {selectedLang === 'EN' ? 'Private Proposals' : 'Propuestas Privadas'}
              {pendingPrivateRequestsCount > 0 ? ` (${pendingPrivateRequestsCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setPortalView('commercial')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                portalView === 'commercial'
                  ? 'bg-neutral-900 text-white'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              {selectedLang === 'EN' ? 'Commercial Leads' : 'Oportunidades'}
              {commercialOppsCount > 0 ? ` (${commercialOppsCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setPortalView('tiempo')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                portalView === 'tiempo'
                  ? 'bg-neutral-900 text-white'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              {selectedLang === 'EN'
                ? `Tiempo & Rate ($${leadTeacher.hourlyRateUsd}/hr)`
                : `Tiempo y Tarifa ($${leadTeacher.hourlyRateUsd}/h)`}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (typeof onStopVoyagerAudio === 'function') onStopVoyagerAudio();
                if (typeof onAskVoyager === 'function') {
                  onAskVoyager(buildPrivateLessonsIntroPrompt(leadTeacher, selectedLang));
                }
              }}
              title={
                selectedLang === 'EN'
                  ? 'Hear Voyager explain private lessons with a human teacher'
                  : 'Escuchar a Voyager explicar las clases privadas con un docente'
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-neutral-700 hover:text-neutral-950 hover:bg-neutral-200/70 transition-colors cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {selectedLang === 'EN' ? 'How it works' : 'Cómo funciona'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPortalView('student_private')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                portalView === 'student_private'
                  ? 'bg-[#0D224A] text-white'
                  : 'bg-amber-400 hover:bg-amber-300 text-black'
              }`}
            >
              {selectedLang === 'EN'
                ? 'Private lessons with a teacher'
                : 'Clases privadas con un docente'}
            </button>
          </div>
        </div>
      </header>

      {/* 🔐 Notice if not authenticated (only shown in Teacher Roster view) */}
      {!currentUser && portalView === 'students' && (
        <div id="teacher-auth-banner" className="m-4 sm:m-6 p-5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-amber-900">
                {selectedLang === 'EN' ? 'Teacher Authentication Required' : 'Autenticación Docente Requerida'}
              </h3>
              <p className="text-xs text-amber-800/90 mt-0.5">
                {selectedLang === 'EN' 
                  ? 'To view assigned students, verify CEFR levels, assign homework, and post feedback securely, please sign in with your teacher account.'
                  : 'Para ver tus estudiantes asignados, consultar niveles CEFR, asignar tareas y enviar retroalimentación segura, inicia sesión con tu cuenta de docente.'}
              </p>
            </div>
          </div>
          <button
            id="btn-auth-banner-login"
            onClick={() => onOpenAuthModal && onOpenAuthModal()}
            className="px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white font-semibold text-xs rounded-xl shadow-sm transition-colors whitespace-nowrap"
          >
            {selectedLang === 'EN' ? 'Sign In' : 'Iniciar Sesión'}
          </button>
        </div>
      )}

      {/* Unified Student Private Lessons Workflow (same workflow as Clases personalizadas) */}
      {portalView === 'student_private' && (
        <div className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6">
          <PrivateLessonsWorkflow
            selectedLang={selectedLang}
            studentSnapshot={buildStudentSnapshotFromProfile()}
            onClose={() => {
              if (typeof onStopVoyagerAudio === 'function') onStopVoyagerAudio();
              setPortalView('students');
            }}
            onAskVoyager={onAskVoyager}
            onStopVoyagerAudio={onStopVoyagerAudio}
          />
        </div>
      )}

      {/* Teacher Private Proposals Review & Negotiation View */}
      {portalView === 'proposals' && (
        <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
          <TeacherPrivateServicesTab
            selectedLang={selectedLang}
            mode="proposals"
            isAdminOrTeacher={true}
          />
        </div>
      )}

      {/* Teacher Commercial Follow-Up, 15-min Consultations & Live Proposal Negotiation View */}
      {portalView === 'commercial' && (
        <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
          <TeacherCommercialOpportunitiesTab selectedLang={selectedLang} />
        </div>
      )}

      {/* Teacher Profile, Configurable Rate & Tiempo Google Calendar View */}
      {portalView === 'tiempo' && (
        <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
          <TeacherPrivateServicesTab
            selectedLang={selectedLang}
            mode="tiempo"
            isAdminOrTeacher={true}
          />
        </div>
      )}

      {/* 🚀 Main Master-Detail Layout */}
      {portalView === 'students' && (
      <div id="teacher-dashboard-body" className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 📋 Column Left: Student Roster (5 cols) */}
        <section id="students-roster-column" className="lg:col-span-5 flex flex-col gap-4">
          {/* Search & Level Filters */}
          <div className="bg-white p-4 rounded-2xl border border-neutral-200 shadow-sm space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                id="input-search-students"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={selectedLang === 'EN' ? 'Search by name, email, level...' : 'Buscar por nombre, correo o nivel...'}
                className="w-full pl-9 pr-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900 transition-all"
              />
              {searchQuery && (
                <button 
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 text-xs"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* CEFR Level Filters */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              <span className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider pr-1">
                {selectedLang === 'EN' ? 'Level:' : 'Nivel:'}
              </span>
              {['ALL', 'A1', 'A2', 'B1', 'B2', 'C1', 'NONE'].map((lvl) => (
                <button
                  key={lvl}
                  id={`filter-level-${lvl.toLowerCase()}`}
                  onClick={() => setLevelFilter(lvl)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                    levelFilter === lvl
                      ? 'bg-neutral-900 text-white shadow-xs'
                      : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                  }`}
                >
                  {lvl === 'ALL' ? (selectedLang === 'EN' ? 'All' : 'Todos') : lvl === 'NONE' ? (selectedLang === 'EN' ? 'Unset' : 'Sin Nivel') : lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold uppercase tracking-wider text-neutral-500 font-mono">
              {selectedLang === 'EN' 
                ? `Assigned Students (${filteredStudents.length})` 
                : `Estudiantes Asignados (${filteredStudents.length})`}
            </span>
            {isLoadingStudents && (
              <span className="text-[11px] text-neutral-400 flex items-center gap-1">
                <RefreshCw className="w-3 h-3 animate-spin" />
                {selectedLang === 'EN' ? 'Loading...' : 'Cargando...'}
              </span>
            )}
          </div>

          {/* Cards List */}
          <div id="student-cards-container" className="space-y-2.5">
            {isLoadingStudents ? (
              <div className="p-8 text-center bg-neutral-50 rounded-2xl border border-neutral-200">
                <RefreshCw className="w-6 h-6 animate-spin text-neutral-400 mx-auto mb-2" />
                <p className="text-xs text-neutral-500 font-medium">
                  {selectedLang === 'EN' ? 'Retrieving assigned students from database...' : 'Consultando estudiantes asignados en la base de datos...'}
                </p>
              </div>
            ) : filteredStudents.length === 0 ? (
              /* Honest Empty State */
              <div id="students-empty-state" className="p-6 text-center bg-neutral-50 rounded-2xl border border-neutral-200">
                <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto mb-3">
                  <Users className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-bold text-neutral-900 mb-1">
                  {selectedLang === 'EN' ? 'No Assigned Students Found' : 'No Tienes Estudiantes Asignados'}
                </h4>
                <p className="text-xs text-neutral-500 max-w-sm mx-auto leading-relaxed mb-4">
                  {assignedStudents.length === 0
                    ? (selectedLang === 'EN'
                        ? 'Your assigned student roster is currently empty. When students are linked to your teacher profile, they will appear here with real metrics.'
                        : 'Tu lista de alumnos está vacía actualmente. Los estudiantes vinculados a tu cuenta docente aparecerán aquí con sus métricas reales.')
                    : (selectedLang === 'EN'
                        ? 'No students match your current search and level filter criteria.'
                        : 'Ningún estudiante coincide con el término de búsqueda o filtro seleccionado.')}
                </p>
                {currentUser && assignedStudents.length === 0 && (
                  <button
                    id="btn-empty-state-link"
                    onClick={() => setShowLinkModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-neutral-900 text-amber-300 hover:bg-neutral-800 text-xs font-bold rounded-lg transition-colors"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{selectedLang === 'EN' ? 'Link an Enrolled Student' : 'Vincular Estudiante Inscrito'}</span>
                  </button>
                )}
              </div>
            ) : (
              filteredStudents.map((student) => (
                <StudentCard
                  key={student.id}
                  student={student}
                  isSelected={selectedStudent?.id === student.id}
                  selectedLang={selectedLang}
                  onSelect={() => {
                    setSelectedStudent(student);
                    triggerTeacherOralReport(student);
                  }}
                  onHearReport={(st) => triggerTeacherOralReport(st)}
                />
              ))
            )}
          </div>
        </section>

        {/* 🔍 Column Right: Selected Student Details (7 cols) */}
        <section id="student-detail-column" className="lg:col-span-7 flex flex-col gap-5">
          {selectedStudent ? (
            <div id="student-selected-card" className="bg-white rounded-2xl border border-neutral-200 shadow-sm overflow-hidden">
              {/* Header */}
              <div className="p-5 border-b border-neutral-200 bg-neutral-50">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <div 
                      onClick={() => triggerTeacherOralReport(selectedStudent)}
                      className="w-12 h-12 rounded-2xl bg-neutral-900 text-amber-300 font-black text-lg flex items-center justify-center shadow-xs cursor-pointer hover:scale-105 transition-transform relative group/avatar"
                      title={selectedLang === 'EN' ? 'Click photo to hear Voyager oral report' : 'Haz clic en la foto para escuchar el informe oral de Voyager'}
                    >
                      {selectedStudent.name.charAt(0).toUpperCase()}
                      <div className="absolute inset-0 bg-black/30 rounded-2xl opacity-0 group-hover/avatar:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                        <Volume2 className="w-5 h-5 text-amber-300 animate-pulse" />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base sm:text-lg font-bold text-neutral-900">
                          {selectedStudent.name}
                        </h3>
                        {selectedStudent.cefrLevel || selectedStudent.levelEstimate ? (
                          <span className="px-2 py-0.5 rounded-md text-xs font-bold font-mono bg-amber-100 text-amber-900 uppercase">
                            CEFR {selectedStudent.cefrLevel || selectedStudent.levelEstimate}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-neutral-200 text-neutral-600">
                            {selectedLang === 'EN' ? 'Not Assessed' : 'Sin Evaluar'}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => triggerTeacherOralReport(selectedStudent)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-900 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95"
                          title={selectedLang === 'EN' ? 'Listen to Voyager oral summary' : 'Escuchar informe oral de Voyager'}
                        >
                          <Volume2 className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
                          <span>{selectedLang === 'EN' ? 'Oral Report' : 'Informe Oral'}</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-neutral-500 mt-0.5">
                        <Mail className="w-3.5 h-3.5" />
                        <span>{selectedStudent.email}</span>
                        {selectedStudent.goal && (
                          <>
                            <span>•</span>
                            <span className="text-neutral-700 font-medium truncate max-w-[200px]">
                              {selectedStudent.goal}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-left sm:text-right text-xs text-neutral-500">
                    <div>{selectedLang === 'EN' ? 'Student ID:' : 'ID Alumno:'}</div>
                    <div className="font-mono font-medium text-neutral-800 text-[11px] truncate max-w-[160px]">
                      {selectedStudent.id}
                    </div>
                  </div>
                </div>

                {/* Score Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-4">
                  {renderScoreMetric(selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación', selectedStudent.scores?.pronunciation)}
                  {renderScoreMetric(selectedLang === 'EN' ? 'Fluency' : 'Fluidez', selectedStudent.scores?.fluency || selectedStudent.scores?.naturalness)}
                  {renderScoreMetric(selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario', selectedStudent.scores?.vocabulary || selectedStudent.scores?.grammar)}
                  {renderScoreMetric(selectedLang === 'EN' ? 'Confidence (Obs.)' : 'Confianza (Obs.)', selectedStudent.scores?.confidence)}
                </div>
              </div>

              {/* Subtabs */}
              <div className="border-b border-neutral-200 px-5 flex items-center gap-4 bg-white text-xs font-bold">
                <button
                  id="tab-homework-management"
                  onClick={() => setActiveDetailTab('homework')}
                  className={`py-3 border-b-2 transition-all flex items-center gap-1.5 ${
                    activeDetailTab === 'homework'
                      ? 'border-neutral-900 text-neutral-900'
                      : 'border-transparent text-neutral-500 hover:text-neutral-700'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>{selectedLang === 'EN' ? 'Assigned Homework' : 'Tareas Asignadas'}</span>
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-neutral-100 text-neutral-700 font-mono">
                    {studentHomework.length}
                  </span>
                </button>

                <button
                  id="tab-feedback-management"
                  onClick={() => setActiveDetailTab('feedback')}
                  className={`py-3 border-b-2 transition-all flex items-center gap-1.5 ${
                    activeDetailTab === 'feedback'
                      ? 'border-neutral-900 text-neutral-900'
                      : 'border-transparent text-neutral-500 hover:text-neutral-700'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{selectedLang === 'EN' ? 'Teacher Feedback' : 'Retroalimentación y Notas'}</span>
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-neutral-100 text-neutral-700 font-mono">
                    {studentFeedback.length}
                  </span>
                </button>

                <button
                  id="tab-study-plan-management"
                  onClick={() => setActiveDetailTab('plan')}
                  className={`py-3 border-b-2 transition-all flex items-center gap-1.5 ${
                    activeDetailTab === 'plan'
                      ? 'border-neutral-900 text-neutral-900 font-bold'
                      : 'border-transparent text-neutral-500 hover:text-neutral-700'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5 text-amber-500" />
                  <span>{selectedLang === 'EN' ? 'Adaptive Plan' : 'Plan Adaptativo'}</span>
                </button>

                <button
                  id="tab-record-management"
                  onClick={() => setActiveDetailTab('metrics')}
                  className={`py-3 border-b-2 transition-all flex items-center gap-1.5 ${
                    activeDetailTab === 'metrics'
                      ? 'border-neutral-900 text-neutral-900'
                      : 'border-transparent text-neutral-500 hover:text-neutral-700'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{selectedLang === 'EN' ? 'Student Record' : 'Expediente'}</span>
                </button>

                <button
                  id="tab-scenarios-management"
                  onClick={() => setActiveDetailTab('scenarios')}
                  className={`py-3 border-b-2 transition-all flex items-center gap-1.5 ${
                    activeDetailTab === 'scenarios'
                      ? 'border-neutral-900 text-neutral-900 font-bold'
                      : 'border-transparent text-neutral-500 hover:text-neutral-700'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5 text-sky-600" />
                  <span>{selectedLang === 'EN' ? 'Scenarios & Exams' : 'Escenarios y Exámenes'}</span>
                </button>

                <button
                  id="tab-certification-management"
                  onClick={() => setActiveDetailTab('certification')}
                  className={`py-3 border-b-2 transition-all flex items-center gap-1.5 ${
                    activeDetailTab === 'certification'
                      ? 'border-neutral-900 text-neutral-900 font-bold'
                      : 'border-transparent text-neutral-500 hover:text-neutral-700'
                  }`}
                >
                  <Award className="w-3.5 h-3.5 text-amber-500" />
                  <span>{selectedLang === 'EN' ? 'Certification & CEFR' : 'Certificación y CEFR'}</span>
                </button>
              </div>

              {/* Subtab Body */}
              <div className="p-5">
                {isLoadingDetails ? (
                  <div className="p-6 text-center text-xs text-neutral-400 flex items-center justify-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{selectedLang === 'EN' ? 'Loading student records...' : 'Cargando registros del estudiante...'}</span>
                  </div>
                ) : (
                  <>
                    {activeDetailTab === 'homework' && (
                      <StudentHomeworkTab
                        selectedStudent={selectedStudent}
                        currentUser={currentUser}
                        selectedLang={selectedLang}
                        homeworkList={studentHomework}
                        onHomeworkUpdated={(newItems) => setStudentHomework(newItems)}
                      />
                    )}

                    {activeDetailTab === 'feedback' && (
                      <StudentFeedbackTab
                        selectedStudent={selectedStudent}
                        currentUser={currentUser}
                        selectedLang={selectedLang}
                        feedbackList={studentFeedback}
                        onFeedbackUpdated={(newItems) => setStudentFeedback(newItems)}
                      />
                    )}

                    {activeDetailTab === 'plan' && (
                      <div className="space-y-4 text-left">
                        {/* Advisory Disclaimer */}
                        <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs space-y-1">
                          <div className="flex items-center gap-1.5 font-bold text-amber-900 font-mono text-[11px] uppercase tracking-wider">
                            <Compass className="w-3.5 h-3.5 text-amber-600" />
                            <span>{selectedLang === 'EN' ? 'AI-Generated Adaptive Recommendations (Advisory Only)' : 'Recomendaciones Adaptativas con IA (Solo Orientativas)'}</span>
                          </div>
                          <p className="text-amber-800 text-[11px] leading-relaxed">
                            {selectedLang === 'EN'
                              ? 'Teacher-assigned homework is strictly authoritative and separate. Voyager generates these recommendations based on the student’s evaluations and target goals. You can adopt any recommendation into official homework.'
                              : 'Las tareas asignadas por el docente son estrictamente independientes y oficiales. Voyager genera estas sugerencias basadas en el desempeño real del alumno. Puedes adoptar cualquier recomendación como tarea oficial con un clic.'}
                          </p>
                        </div>

                        {studentStudyPlan ? (
                          <div className="space-y-4">
                            {/* Profile & Rationale Summary */}
                            <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 text-xs space-y-2">
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-neutral-500 font-semibold">{selectedLang === 'EN' ? 'Primary Focus:' : 'Enfoque Principal:'}</span>
                                  <span className="px-2 py-0.5 rounded-full font-mono font-bold text-xs bg-neutral-900 text-white">
                                    {studentStudyPlan.primaryFocus}
                                  </span>
                                </div>
                                <span className="font-mono text-neutral-600">
                                  {selectedLang === 'EN' ? 'Target CEFR:' : 'Nivel CEFR:'} <strong>{studentStudyPlan.targetCefrLevel}</strong>
                                </span>
                              </div>
                              <p className="text-neutral-700 italic leading-relaxed text-[11px]">
                                "{studentStudyPlan.rationale}"
                              </p>
                            </div>

                            {/* 4-Stage Vocabulary Status for this student */}
                            <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 space-y-2 text-xs">
                              <div className="font-bold text-neutral-800 uppercase tracking-wider font-mono text-[11px]">
                                {selectedLang === 'EN' ? 'Vocabulary Retention Standard' : 'Estándar de Retención de Vocabulario'}
                              </div>
                              <p className="text-[11px] text-neutral-600 leading-relaxed">
                                {selectedLang === 'EN'
                                  ? 'Vocabulary is tracked across 4 stages (Introduced, Practiced, Provisionally Mastered, Retained). Exposure is never treated as mastery.'
                                  : 'El vocabulario se evalúa en 4 etapas (Introducida, Practicada, Dominio Provisional, Retenida). La exposición nunca se considera dominio definitivo.'}
                              </p>
                              {studentStudyPlan.vocabularyReviewList.length > 0 && (
                                <div className="pt-1">
                                  <span className="text-[10px] font-semibold text-neutral-500 block mb-1">
                                    {selectedLang === 'EN' ? 'Review Candidates for this Student:' : 'Palabras en proceso de consolidación:'}
                                  </span>
                                  <div className="flex flex-wrap gap-1">
                                    {studentStudyPlan.vocabularyReviewList.map((w, idx) => (
                                      <span key={idx} className="px-2 py-0.5 bg-white rounded border border-neutral-200 font-mono text-[10px] text-neutral-800">
                                        {w}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Recommended Activities List */}
                            <div className="space-y-2">
                              <h5 className="text-xs font-bold uppercase tracking-wider text-neutral-700 font-mono">
                                {selectedLang === 'EN' ? 'Recommended Study Activities' : 'Actividades de Estudio Recomendadas'}
                              </h5>

                              <div className="space-y-2">
                                {studentStudyPlan.recommendedActivities.map((act, idx) => (
                                  <div key={act.id} className="p-3 bg-white rounded-xl border border-neutral-200 shadow-sm text-xs space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <span className="w-5 h-5 rounded-full bg-neutral-100 flex items-center justify-center font-mono font-bold text-[10px] text-neutral-700">
                                          {idx + 1}
                                        </span>
                                        <div>
                                          <div className="font-bold text-neutral-900 flex items-center gap-1.5">
                                            <span>{act.title}</span>
                                            <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-neutral-100 text-neutral-700 font-medium">
                                              {act.cefrLevel}
                                            </span>
                                          </div>
                                          <span className="text-[10px] text-neutral-500 block line-clamp-1">{act.subtitle}</span>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-2">
                                        <span className="text-[10px] text-neutral-500 font-mono flex items-center gap-1">
                                          <Clock className="w-3 h-3 text-neutral-400" />
                                          {act.estimatedMinutes}m
                                        </span>

                                        <button
                                          type="button"
                                          onClick={() => handleAdoptRecommendation(act)}
                                          className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-neutral-900 hover:bg-neutral-800 text-white shadow-sm transition-all cursor-pointer font-sans flex items-center gap-1"
                                          title={selectedLang === 'EN' ? 'Add this activity as official homework for this student' : 'Asignar esta actividad como tarea oficial'}
                                        >
                                          <span>{selectedLang === 'EN' ? 'Assign to Student' : 'Asignar como Tarea'}</span>
                                        </button>
                                      </div>
                                    </div>

                                    <div className="text-[11px] text-neutral-600 bg-neutral-50 p-2 rounded border border-neutral-100 leading-relaxed">
                                      <span className="font-semibold text-neutral-800 block mb-0.5">{selectedLang === 'EN' ? 'Pedagogical Reason:' : 'Justificación Pedagógica:'}</span>
                                      {act.reason}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="p-6 bg-neutral-50 rounded-xl border border-dashed border-neutral-300 text-center text-xs text-neutral-500">
                            {selectedLang === 'EN' ? 'Generating adaptive plan for this student...' : 'Generando plan adaptativo para este estudiante...'}
                          </div>
                        )}
                      </div>
                    )}

                    {activeDetailTab === 'metrics' && (
                      <div className="space-y-5 text-left">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-700 font-mono">
                            {selectedLang === 'EN' ? 'Enrolled Student Profile & Academic Details' : 'Expediente del Estudiante y Datos de Inscripción'}
                          </h4>
                          <span className="text-[11px] text-neutral-500 font-mono">
                            ID: {selectedStudent.id}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200">
                            <div className="text-[11px] font-semibold text-neutral-500 mb-0.5">{selectedLang === 'EN' ? 'Learning Goal' : 'Meta de Aprendizaje'}</div>
                            <div className="font-medium text-neutral-900">{selectedStudent.goal || (selectedLang === 'EN' ? 'General Fluency' : 'Fluidez General')}</div>
                          </div>

                          <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200">
                            <div className="text-[11px] font-semibold text-neutral-500 mb-0.5">{selectedLang === 'EN' ? 'Time Commitment' : 'Dedicación Semanal'}</div>
                            <div className="font-medium text-neutral-900">{selectedStudent.timePerWeek || (selectedLang === 'EN' ? '3-5 hours/week' : '3-5 horas/sem')}</div>
                          </div>

                          <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200">
                            <div className="text-[11px] font-semibold text-neutral-500 mb-0.5">{selectedLang === 'EN' ? 'CEFR Level Target' : 'Nivel CEFR'}</div>
                            <div className="font-medium text-neutral-900">{selectedStudent.cefrLevel || selectedStudent.levelEstimate || 'B1 (Intermediate)'}</div>
                          </div>

                          <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200">
                            <div className="text-[11px] font-semibold text-neutral-500 mb-0.5">{selectedLang === 'EN' ? 'Education / Category' : 'Educación / Categoría'}</div>
                            <div className="font-medium text-neutral-900">{selectedStudent.education || selectedStudent.category || (selectedLang === 'EN' ? 'Adult Learner' : 'Adulto')}</div>
                          </div>
                        </div>

                        {selectedStudent.interests && (
                          <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 text-xs">
                            <div className="text-[11px] font-semibold text-neutral-500 mb-0.5">{selectedLang === 'EN' ? 'Interests & Topics' : 'Intereses y Temas'}</div>
                            <div className="text-neutral-800">{selectedStudent.interests}</div>
                          </div>
                        )}

                        {/* Phonetic & Pronunciation Focus */}
                        <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200 text-xs space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="font-bold text-neutral-800 uppercase tracking-wider font-mono text-[11px]">
                              {selectedLang === 'EN' ? 'Pronunciation & Phonetic Focus' : 'Enfoque Fonético y Pronunciación'}
                            </div>
                            <span className="text-[10px] text-neutral-500">
                              {selectedLang === 'EN' ? 'Oral speech evidence' : 'Evidencia de habla oral'}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                            <div className="p-2 bg-white rounded-lg border border-neutral-200">
                              <span className="font-semibold text-neutral-700 block">/θ/ & /ð/</span>
                              <span className="text-neutral-500 text-[10px]">{selectedLang === 'EN' ? 'Dental fricatives (think / this)' : 'Fricativas dentales (think / this)'}</span>
                            </div>
                            <div className="p-2 bg-white rounded-lg border border-neutral-200">
                              <span className="font-semibold text-neutral-700 block">/ə/ Schwa</span>
                              <span className="text-neutral-500 text-[10px]">{selectedLang === 'EN' ? 'Vowel reduction in unstressed syllables' : 'Reducción vocálica en sílabas átonas'}</span>
                            </div>
                            <div className="p-2 bg-white rounded-lg border border-neutral-200">
                              <span className="font-semibold text-neutral-700 block">{selectedLang === 'EN' ? 'Liaison & Linking' : 'Enlace Consonántico'}</span>
                              <span className="text-neutral-500 text-[10px]">{selectedLang === 'EN' ? 'Connected American speech' : 'Discurso conectado en inglés de EE.UU.'}</span>
                            </div>
                          </div>
                        </div>

                        {/* Vocabulary Development Criteria */}
                        <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200 text-xs space-y-1.5">
                          <div className="font-bold text-neutral-800 uppercase tracking-wider font-mono text-[11px]">
                            {selectedLang === 'EN' ? 'Vocabulary Retention Standard' : 'Estándar de Retención de Vocabulario'}
                          </div>
                          <p className="text-neutral-600 leading-relaxed text-[11px]">
                            {selectedLang === 'EN' 
                              ? 'Exposure to a word in a lesson is classified as "Introduced". Mastery is confirmed only when the student actively employs the word across at least 2 distinct substantive conversational turns.' 
                              : 'La exposición a una palabra se cataloga como "Introducida". El dominio se valida únicamente cuando el estudiante la emplea activamente en al menos 2 turnos conversacionales sustantivos distintos.'}
                          </p>
                        </div>

                        {/* Actual Evaluated Sessions on Record */}
                        <div className="space-y-3 pt-1">
                          <div className="flex items-center justify-between">
                            <h5 className="text-xs font-bold uppercase tracking-wider text-neutral-700 font-mono">
                              {selectedLang === 'EN' ? 'Evaluated Lesson Attempts & Assessment Records' : 'Evaluaciones Oficiales y Registros de Lecciones'}
                            </h5>
                            <span className="text-[11px] text-neutral-500 font-mono">
                              {studentEvaluations.length} {selectedLang === 'EN' ? 'records' : 'registros'}
                            </span>
                          </div>

                          {studentEvaluations.length > 0 ? (
                            <div className="space-y-2.5">
                              {studentEvaluations.map((evalRecord) => (
                                <div key={evalRecord.id} className="p-3 bg-white rounded-xl border border-neutral-200 shadow-sm text-xs space-y-2">
                                  <div className="flex items-center justify-between">
                                    <div className="font-semibold text-neutral-900 text-sm">
                                      {evalRecord.lessonTitle || evalRecord.lessonId}
                                    </div>
                                    <div className="flex items-center space-x-2">
                                      <span className={`px-2 py-0.5 rounded-full font-bold font-mono text-xs ${
                                        evalRecord.passed ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                      }`}>
                                        {evalRecord.grade} ({evalRecord.score}%)
                                      </span>
                                    </div>
                                  </div>

                                  <div className="text-[11px] text-neutral-500">
                                    {new Date(evalRecord.timestamp).toLocaleDateString(selectedLang === 'EN' ? 'en-US' : 'es-ES', { 
                                      year: 'numeric', 
                                      month: 'short', 
                                      day: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit'
                                    })}
                                    {' • '}
                                    <span className="font-medium text-neutral-700">
                                      {evalRecord.passed 
                                        ? (selectedLang === 'EN' ? 'PASSED (≥70%)' : 'APROBADO (≥70%)') 
                                        : (selectedLang === 'EN' ? 'NEEDS REVIEW (<70%)' : 'REQUIERE REPASO (<70%)')}
                                    </span>
                                  </div>

                                  {/* Criteria Breakdown */}
                                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-1 text-[10px]">
                                    <div className="p-1.5 bg-neutral-50 rounded border border-neutral-100">
                                      <span className="text-neutral-500 block">{selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación'}</span>
                                      <span className="font-bold text-neutral-800">{evalRecord.criteriaScores?.pronunciation ?? evalRecord.score}%</span>
                                    </div>
                                    <div className="p-1.5 bg-neutral-50 rounded border border-neutral-100">
                                      <span className="text-neutral-500 block">{selectedLang === 'EN' ? 'Fluency' : 'Fluidez'}</span>
                                      <span className="font-bold text-neutral-800">{evalRecord.criteriaScores?.fluency ?? evalRecord.score}%</span>
                                    </div>
                                    <div className="p-1.5 bg-neutral-50 rounded border border-neutral-100">
                                      <span className="text-neutral-500 block">{selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario'}</span>
                                      <span className="font-bold text-neutral-800">{evalRecord.criteriaScores?.vocabulary ?? evalRecord.score}%</span>
                                    </div>
                                    <div className="p-1.5 bg-neutral-50 rounded border border-neutral-100">
                                      <span className="text-neutral-500 block">{selectedLang === 'EN' ? 'Grammar' : 'Gramática'}</span>
                                      <span className="font-bold text-neutral-800">{evalRecord.criteriaScores?.grammar ?? evalRecord.score}%</span>
                                    </div>
                                    <div className="p-1.5 bg-neutral-50 rounded border border-neutral-100">
                                      <span className="text-neutral-500 block">{selectedLang === 'EN' ? 'Objective' : 'Objetivo'}</span>
                                      <span className="font-bold text-neutral-800">{evalRecord.criteriaScores?.objective ?? evalRecord.score}%</span>
                                    </div>
                                  </div>

                                  {evalRecord.recommendations && (
                                    <div className="text-[11px] text-neutral-700 bg-neutral-50 p-2 rounded border border-neutral-100 leading-relaxed">
                                      <span className="font-semibold text-neutral-900 block mb-0.5">{selectedLang === 'EN' ? 'Voyager Recommendation:' : 'Recomendación de Voyager:'}</span>
                                      {evalRecord.recommendations}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="p-4 bg-neutral-50 rounded-xl border border-dashed border-neutral-300 text-center text-xs space-y-1">
                              <div className="font-medium text-neutral-700">
                                {selectedLang === 'EN' ? 'No Evaluated Sessions on Record' : 'Sin Evaluaciones Registradas'}
                              </div>
                              <p className="text-neutral-500 text-[11px] max-w-md mx-auto">
                                {selectedLang === 'EN'
                                  ? 'This student has not yet completed a graded session with Voyager AI. Graded evaluations and letter grades (A+ to F) will appear automatically once the student finishes an assigned lesson.'
                                  : 'Este estudiante aún no ha completado una sesión calificada con Voyager AI. Las calificaciones con escala americana (A+ a F) se registrarán automáticamente al concluir una lección.'}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {activeDetailTab === 'scenarios' && (
                      <div className="space-y-5 text-left">
                        {/* Advisory Header */}
                        <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200 text-xs space-y-1.5">
                          <div className="flex items-center gap-1.5 font-bold text-neutral-900 font-mono text-[11px] uppercase tracking-wider">
                            <Compass className="w-3.5 h-3.5 text-sky-600" />
                            <span>{selectedLang === 'EN' ? 'Real-World Situations & CEFR Oral Simulations' : 'Situaciones Reales y Simulaciones Orales CEFR'}</span>
                          </div>
                          <p className="text-neutral-600 text-[11px] leading-relaxed">
                            {selectedLang === 'EN'
                              ? 'Assign interactive role-play scenarios directly to this student. Voyager adopts realistic American personas (CBP officers, airline agents, hiring directors, physicians) and conducts live multi-turn conversations without scripted dialogue.'
                              : 'Asigna escenarios de rol interactivos a este estudiante. Voyager adopta personajes estadounidenses reales (oficiales de aduanas CBP, agentes de aerolínea, directores de contratación, médicos) y conversa en tiempo real sin diálogos rígidos predefinidos.'}
                          </p>
                        </div>

                        {/* Assignment Success Alert */}
                        {scenarioAssignSuccess && (
                          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-xs text-emerald-800 animate-fade-in font-medium">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>
                              {selectedLang === 'EN'
                                ? `Successfully assigned "${scenarioAssignSuccess}" to ${selectedStudent?.name || 'student'}!`
                                : `¡Se asignó con éxito "${scenarioAssignSuccess}" a ${selectedStudent?.name || 'el estudiante'}!`}
                            </span>
                          </div>
                        )}

                        {/* Student's Completed Simulation Attempts */}
                        {(() => {
                          const records = simulationScenariosEngine.getStoredScenarioRecords();
                          return (
                            <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-700 font-mono">
                                  {selectedLang === 'EN' ? 'Completed Simulation Records' : 'Simulaciones y Exámenes Completados'}
                                </h4>
                                <span className="text-[11px] text-neutral-500 font-mono">
                                  {records.length} {selectedLang === 'EN' ? 'attempts logged' : 'intentos registrados'}
                                </span>
                              </div>

                              {records.length > 0 ? (
                                <div className="space-y-2">
                                  {records.map((rec) => (
                                    <div key={rec.id} className="p-3 bg-white rounded-xl border border-neutral-200 shadow-sm text-xs space-y-2">
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                          <span className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold font-mono text-xs ${
                                            rec.passed ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                                          }`}>
                                            {rec.letterGrade || 'B+'}
                                          </span>
                                          <div>
                                            <div className="font-bold text-neutral-900 font-sans flex items-center gap-1.5">
                                              <span>{rec.lessonTitle}</span>
                                              <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-neutral-100 text-neutral-700">
                                                {rec.level}
                                              </span>
                                            </div>
                                            <span className="text-[10px] text-neutral-500 font-mono">
                                              {new Date(rec.timestamp).toLocaleDateString()} • {rec.resultLabel}
                                            </span>
                                          </div>
                                        </div>

                                        <span className="text-sm font-bold font-mono text-neutral-900">{rec.numericalScore}%</span>
                                      </div>

                                      <p className="text-[11px] text-neutral-600 italic bg-neutral-50 p-2 rounded border border-neutral-100">
                                        "{rec.explanation}"
                                      </p>

                                      {rec.criteriaScores && (
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] font-mono text-center">
                                          <div className="p-1 bg-neutral-50 rounded border border-neutral-100">
                                            <span className="text-neutral-500 block">{selectedLang === 'EN' ? 'Fluency' : 'Fluidez'}</span>
                                            <span className="font-bold text-neutral-800">{rec.criteriaScores.fluency}%</span>
                                          </div>
                                          <div className="p-1 bg-neutral-50 rounded border border-neutral-100">
                                            <span className="text-neutral-500 block">{selectedLang === 'EN' ? 'Grammar' : 'Gramática'}</span>
                                            <span className="font-bold text-neutral-800">{rec.criteriaScores.grammar}%</span>
                                          </div>
                                          <div className="p-1 bg-neutral-50 rounded border border-neutral-100">
                                            <span className="text-neutral-500 block">{selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación'}</span>
                                            <span className="font-bold text-neutral-800">{rec.criteriaScores.pronunciation}%</span>
                                          </div>
                                          <div className="p-1 bg-neutral-50 rounded border border-neutral-100">
                                            <span className="text-neutral-500 block">{selectedLang === 'EN' ? 'Objective' : 'Objetivo'}</span>
                                            <span className="font-bold text-neutral-800">{rec.criteriaScores.objectiveCompletion || rec.criteriaScores.objective}%</span>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="p-4 bg-neutral-50 rounded-xl border border-dashed border-neutral-300 text-center text-xs text-neutral-500">
                                  {selectedLang === 'EN' 
                                    ? 'No real-world simulation attempts recorded yet for this student.'
                                    : 'Aún no se registran simulaciones completadas por este estudiante.'}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Assignable Practice Scenarios Catalog */}
                        <div className="space-y-3 pt-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-700 font-mono">
                            {selectedLang === 'EN' ? 'Available Practice Scenarios to Assign' : 'Escenarios Disponibles para Asignar'}
                          </h4>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {simulationScenariosEngine.getScenarios(selectedLang).slice(0, 6).map((scen) => (
                              <div key={scen.id} className="p-3.5 bg-white rounded-xl border border-neutral-200 shadow-sm text-xs space-y-2 flex flex-col justify-between">
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded bg-neutral-100 text-neutral-700">
                                      {scen.category}
                                    </span>
                                    <span className="text-[10px] font-mono font-bold text-neutral-900 bg-neutral-100 px-2 py-0.5 rounded">
                                      {scen.cefrLevel}
                                    </span>
                                  </div>

                                  <div className="font-bold text-neutral-900 font-sans text-xs">
                                    {scen.title}
                                  </div>

                                  <p className="text-[11px] text-neutral-500 leading-normal line-clamp-2">
                                    {scen.objective}
                                  </p>

                                  <div className="text-[10px] font-mono text-neutral-500 flex items-center gap-1">
                                    <span className="font-semibold text-neutral-700">{selectedLang === 'EN' ? 'Voyager Persona:' : 'Rol Voyager:'}</span>
                                    <span className="truncate">{scen.voyagerRole}</span>
                                  </div>
                                </div>

                                <div className="pt-2 border-t border-neutral-100 flex items-center justify-between">
                                  <span className="text-[10px] text-neutral-400 font-mono">{scen.estimatedMinutes}m</span>
                                  <button
                                    type="button"
                                    onClick={() => handleAssignScenario(scen)}
                                    className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-neutral-900 hover:bg-neutral-800 text-white shadow-sm transition-all cursor-pointer font-sans flex items-center gap-1"
                                  >
                                    <Compass className="w-3 h-3" />
                                    <span>{selectedLang === 'EN' ? 'Assign Scenario' : 'Asignar Escenario'}</span>
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {activeDetailTab === 'certification' && (
                      <StudentCertificationTab
                        selectedStudent={selectedStudent}
                        currentUser={currentUser}
                        selectedLang={selectedLang}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <div id="no-student-selected" className="p-12 text-center bg-neutral-50 rounded-2xl border border-dashed border-neutral-300 text-neutral-500">
              <Users className="w-10 h-10 text-neutral-300 mx-auto mb-2" />
              <h4 className="text-sm font-bold text-neutral-800 mb-1">
                {selectedLang === 'EN' ? 'Select a Student' : 'Selecciona un Estudiante'}
              </h4>
              <p className="text-xs max-w-xs mx-auto leading-relaxed">
                {selectedLang === 'EN'
                  ? 'Choose a student from the roster on the left to review their performance metrics, manage assignments, and post feedback.'
                  : 'Elige un estudiante de la lista a la izquierda para consultar sus métricas, gestionar tareas y enviar retroalimentación.'}
              </p>
            </div>
          )}
        </section>
      </div>
      )}

      {/* Modal for Linking Student */}
      {showLinkModal && (
        <LinkStudentModal
          currentUser={currentUser}
          selectedLang={selectedLang}
          onClose={() => setShowLinkModal(false)}
          onStudentLinked={() => {
            loadStudents();
          }}
        />
      )}
    </div>
  );
};
