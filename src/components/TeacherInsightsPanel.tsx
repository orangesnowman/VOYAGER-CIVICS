import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  VOYAGER_ASSISTANT_NAVIGATE_EVENT,
  type VoiceAssistantSection,
} from '../domain/VoyagerVoiceAssistant';
import {
  Search,
  UserPlus,
  RefreshCw,
  X,
  Volume2,
  Compass,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';
import {
  auth,
  getCachedServerAuthContext,
  subscribeServerAuthContext,
  ServerAuthContext,
} from '../services/firebaseAuth';
import {
  StudentSummary,
  HomeworkItem,
  TeacherFeedbackItem,
  fetchAssignedStudents,
  fetchStudentHomework,
  fetchStudentFeedback,
  assignHomeworkToStudent,
} from '../services/teacherStudentService';
import { useAdminRoleSim } from '../services/adminRoleSimProvider';
import { StudentCard } from './teacher/StudentCard';
import { StudentHomeworkTab } from './teacher/StudentHomeworkTab';
import { StudentFeedbackTab } from './teacher/StudentFeedbackTab';
import { LinkStudentModal } from './teacher/LinkStudentModal';
import { StudentCertificationTab } from './teacher/StudentCertificationTab';
import { fetchStudentEvaluations, LessonEvaluationRecord } from '../domain/LessonGradingSystem';
import { studyPlanEngine, PersonalizedStudyPlan, StudyPlanActivity } from '../domain/StudyPlanEngine';
import { simulationScenariosEngine, RealWorldScenario } from '../domain/SimulationScenariosEngine';
import { PrivateLessonsWorkflow } from './PrivateLessonsWorkflow';
import { TeacherPrivateServicesTab } from './teacher/TeacherPrivateServicesTab';
import { TeacherCommercialOpportunitiesTab } from './teacher/TeacherCommercialOpportunitiesTab';
import { StudentProfileGuillocheBg } from './StudentProfileGuillocheBg';
import {
  VoyagerFolderCard,
  VoyagerSkillRing,
  VoyagerRoleStateCard,
} from './VoyagerRolePrimitives';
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
  onNavigateTab,
  onOpenAuthModal,
  onAskVoyager,
  onStopVoyagerAudio,
  scores,
}) => {
  const isEn = selectedLang === 'EN';
  const [currentUser, setCurrentUser] = useState<any>(() => auth.currentUser);
  const [serverAuth, setServerAuth] = useState<ServerAuthContext | null>(() =>
    getCachedServerAuthContext()
  );
  const [activeSimRole] = useAdminRoleSim();

  // Folder card tabs matching voyager_roles_integrales_80.html
  const [infoTab, setInfoTab] = useState<'datos' | 'disponibilidad'>('datos');
  const [opsTab, setOpsTab] = useState<'proposals' | 'commercial' | 'student_private'>('proposals');
  const [studentsTab, setStudentsTab] = useState<'lista' | 'expediente'>('lista');
  const [studentBookingOpen, setStudentBookingOpen] = useState<boolean>(false);

  const [leadTeacher, setLeadTeacher] = useState<TeacherProfileConfig>(() =>
    getTeacherProfileById(ALEJANDRA_TEACHER_ID)
  );
  const [privateRequests, setPrivateRequests] = useState<PrivateLessonRequest[]>(() =>
    getPrivateLessonRequests()
  );
  const [commercialOppsCount, setCommercialOppsCount] = useState<number>(() =>
    readCommercialOpportunities().filter(
      (o) => o.outcome !== 'closed_no_purchase' && o.outcome !== 'full_sale'
    ).length
  );

  // Scoped assigned roster state
  const [assignedStudents, setAssignedStudents] = useState<StudentSummary[]>([]);
  const [isLoadingStudents, setIsLoadingStudents] = useState<boolean>(false);
  const [selectedStudent, setSelectedStudent] = useState<StudentSummary | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [levelFilter, setLevelFilter] = useState<string>('ALL');

  // Selected student detail state
  const [studentHomework, setStudentHomework] = useState<HomeworkItem[]>([]);
  const [studentFeedback, setStudentFeedback] = useState<TeacherFeedbackItem[]>([]);
  const [studentEvaluations, setStudentEvaluations] = useState<LessonEvaluationRecord[]>([]);
  const [studentStudyPlan, setStudentStudyPlan] = useState<PersonalizedStudyPlan | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState<boolean>(false);
  const [activeDetailTab, setActiveDetailTab] = useState<
    'homework' | 'feedback' | 'plan' | 'metrics' | 'scenarios' | 'certification'
  >('homework');
  const [scenarioAssignSuccess, setScenarioAssignSuccess] = useState<string | null>(null);
  const [showLinkModal, setShowLinkModal] = useState<boolean>(false);

  // Monotonic epochs to discard stale async results after account/role switches
  const rosterEpochRef = useRef<number>(0);
  const detailEpochRef = useRef<number>(0);

  // Strict server-verified authorization check (never simulates security on client)
  const isAuthorizedTeacherSession = useMemo(() => {
    if (!currentUser || currentUser.isAnonymous) return false;
    if (!serverAuth?.authenticated || serverAuth.uid !== currentUser.uid) return false;
    return Boolean(
      serverAuth.isTeacher ||
        serverAuth.role === 'TEACHER' ||
        serverAuth.isSuperAdmin ||
        serverAuth.role === 'SUPER_ADMIN'
    );
  }, [currentUser, serverAuth]);

  const identityScopeKey = `${currentUser?.uid || 'anon'}|${serverAuth?.role || 'none'}|${
    serverAuth?.institutionId || 'none'
  }|${activeSimRole}`;

  const clearTeacherTransientState = useCallback(() => {
    rosterEpochRef.current += 1;
    detailEpochRef.current += 1;
    setAssignedStudents([]);
    setSelectedStudent(null);
    setStudentHomework([]);
    setStudentFeedback([]);
    setStudentEvaluations([]);
    setStudentStudyPlan(null);
    setSearchQuery('');
    setLevelFilter('ALL');
    setScenarioAssignSuccess(null);
    setShowLinkModal(false);
    setStudentsTab('lista');
    setIsLoadingStudents(false);
    setIsLoadingDetails(false);
  }, []);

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
    const handleVoiceNavigate = (event: Event) => {
      if (!isAuthorizedTeacherSession) return;
      const section = (event as CustomEvent<{ section?: VoiceAssistantSection }>).detail?.section;
      if (!section || !section.startsWith('teacher_')) return;
      if (section === 'teacher_profile') setInfoTab('datos');
      else if (section === 'teacher_availability') setInfoTab('disponibilidad');
      else if (section === 'teacher_proposals') setOpsTab('proposals');
      else if (section === 'teacher_commercial') setOpsTab('commercial');
      else if (section === 'teacher_students') setStudentsTab('lista');
      else if (section === 'teacher_student_homework') {
        setStudentsTab('expediente');
        setActiveDetailTab('homework');
      } else if (section === 'teacher_student_feedback') {
        setStudentsTab('expediente');
        setActiveDetailTab('feedback');
      } else if (section === 'teacher_student_plan') {
        setStudentsTab('expediente');
        setActiveDetailTab('plan');
      } else if (section === 'teacher_student_metrics') {
        setStudentsTab('expediente');
        setActiveDetailTab('metrics');
      }
    };
    window.addEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
    return () => window.removeEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
  }, [isAuthorizedTeacherSession]);

  // Synchronously wipe private roster & student details on every identity/role/institution change
  const loadStudents = useCallback(async () => {
    const requestEpoch = ++rosterEpochRef.current;

    if (!isAuthorizedTeacherSession || !currentUser) {
      setAssignedStudents([]);
      setSelectedStudent(null);
      setIsLoadingStudents(false);
      return;
    }

    setIsLoadingStudents(true);
    try {
      const students = await fetchAssignedStudents(
        currentUser.uid,
        currentUser.email || undefined
      );
      if (rosterEpochRef.current !== requestEpoch) return;
      setAssignedStudents(students);
      setSelectedStudent((prev) => {
        if (prev && students.some((s) => s.id === prev.id)) return prev;
        return students[0] || null;
      });
    } catch (err) {
      if (rosterEpochRef.current !== requestEpoch) return;
      console.error('Failed to load assigned students:', err);
      setAssignedStudents([]);
      setSelectedStudent(null);
    } finally {
      if (rosterEpochRef.current === requestEpoch) {
        setIsLoadingStudents(false);
      }
    }
  }, [isAuthorizedTeacherSession, currentUser]);

  useEffect(() => {
    clearTeacherTransientState();
    if (isAuthorizedTeacherSession) {
      void loadStudents();
    }
  }, [identityScopeKey, isAuthorizedTeacherSession, clearTeacherTransientState, loadStudents]);

  // Sync teacher commercial/private requests ONLY when authorized as teacher/super-admin
  useEffect(() => {
    if (!isAuthorizedTeacherSession) return;
    let active = true;

    syncPrivateLessonRequestsFromFirestore({ isAdmin: true })
      .then((synced) => {
        if (active) setPrivateRequests(synced);
      })
      .catch(() => {});

    const handleRefreshPrivate = () => {
      if (!active) return;
      setLeadTeacher(getTeacherProfileById(ALEJANDRA_TEACHER_ID));
      setPrivateRequests(getPrivateLessonRequests());
    };
    const handleRefreshCommercial = () => {
      if (!active) return;
      const opps = readCommercialOpportunities();
      setCommercialOppsCount(
        opps.filter((o) => o.outcome !== 'closed_no_purchase' && o.outcome !== 'full_sale').length
      );
    };

    syncCommercialOpportunitiesFromBackend()
      .then(handleRefreshCommercial)
      .catch(() => {});

    window.addEventListener('voyager_teacher_profiles_updated', handleRefreshPrivate);
    window.addEventListener('voyager_private_requests_updated', handleRefreshPrivate);
    window.addEventListener(VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT, handleRefreshCommercial);
    return () => {
      active = false;
      window.removeEventListener('voyager_teacher_profiles_updated', handleRefreshPrivate);
      window.removeEventListener('voyager_private_requests_updated', handleRefreshPrivate);
      window.removeEventListener(VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT, handleRefreshCommercial);
    };
  }, [isAuthorizedTeacherSession]);

  // Fetch selected student details guarded by epoch and assignment scope
  useEffect(() => {
    const reqEpoch = ++detailEpochRef.current;

    if (!isAuthorizedTeacherSession || !selectedStudent) {
      setStudentHomework([]);
      setStudentFeedback([]);
      setStudentEvaluations([]);
      setStudentStudyPlan(null);
      setIsLoadingDetails(false);
      return;
    }

    const loadDetails = async () => {
      setIsLoadingDetails(true);
      try {
        const [hw, fb, evals, plan] = await Promise.all([
          fetchStudentHomework(selectedStudent.id),
          fetchStudentFeedback(selectedStudent.id),
          fetchStudentEvaluations(selectedStudent.id),
          studyPlanEngine.fetchRemotePlan(selectedStudent.id),
        ]);
        if (detailEpochRef.current !== reqEpoch) return;
        setStudentHomework(hw);
        setStudentFeedback(fb);
        setStudentEvaluations(evals);
        setStudentStudyPlan(
          plan ||
            studyPlanEngine.getOrGeneratePlan(
              selectedStudent.id,
              selectedLang,
              selectedStudent.cefrLevel || 'B1',
              selectedStudent.goal,
              selectedStudent.scores
            )
        );
      } catch (err) {
        if (detailEpochRef.current !== reqEpoch) return;
        console.error('Failed to load student details:', err);
      } finally {
        if (detailEpochRef.current === reqEpoch) {
          setIsLoadingDetails(false);
        }
      }
    };

    void loadDetails();

    const handleAssignmentsUpdated = () => {
      if (detailEpochRef.current === reqEpoch) {
        void loadDetails();
      }
    };
    window.addEventListener('voyager_assignments_updated', handleAssignmentsUpdated);
    window.addEventListener('voyager_lesson_attempts_updated', handleAssignmentsUpdated);
    window.addEventListener('voyager_study_plan_updated', handleAssignmentsUpdated);

    return () => {
      detailEpochRef.current += 1;
      window.removeEventListener('voyager_assignments_updated', handleAssignmentsUpdated);
      window.removeEventListener('voyager_lesson_attempts_updated', handleAssignmentsUpdated);
      window.removeEventListener('voyager_study_plan_updated', handleAssignmentsUpdated);
    };
  }, [isAuthorizedTeacherSession, selectedStudent, selectedLang]);

  const triggerTeacherOralReport = (student: StudentSummary | null) => {
    if (!student || !isAuthorizedTeacherSession) return;
    const studentName = student.name || (isEn ? 'Student' : 'Estudiante');
    const level = student.cefrLevel || student.levelEstimate || (isEn ? 'Pending' : 'Pendiente');
    const goal = student.goal || (isEn ? 'General conversation' : 'Conversación general');

    const pron = typeof student.scores?.pronunciation === 'number' ? `${Math.round(student.scores.pronunciation)}%` : (isEn ? 'No data yet' : 'Sin evidencia aún');
    const gram = typeof student.scores?.grammar === 'number' ? `${Math.round(student.scores.grammar)}%` : (isEn ? 'No data yet' : 'Sin evidencia aún');
    const flu = typeof student.scores?.naturalness === 'number' ? `${Math.round(student.scores.naturalness)}%` : (isEn ? 'No data yet' : 'Sin evidencia aún');
    const conf = typeof student.scores?.confidence === 'number' ? `${Math.round(student.scores.confidence)}%` : (isEn ? 'No data yet' : 'Sin evidencia aún');

    const reportPrompt = isEn
      ? `[MANDATORY SYSTEM INSTRUCTION: TEACHER ORAL BRIEFING]
The instructor has requested an oral briefing for student ${studentName}.
Speak aloud in your natural Voyager voice (Puck) to deliver a clear, concise, professional briefing (20–30 seconds) in English covering the student's current standing and performance.

STUDENT DATA FOR INSTRUCTOR:
- Student: ${studentName}
- CEFR Level: ${level}
- Learning Goal: ${goal}
- Pronunciation Metric: ${pron}
- Grammar Metric: ${gram}
- Fluency Metric: ${flu}
- Confidence Metric: ${conf}

STRICT TEACHER BRIEFING RULES:
1. NO ENGLISH TEACHING DRILLS: This channel is strictly for briefing the instructor on student progress—do not run student exercises here.
2. HONEST METRICS ONLY: Never invent missing scores or historical trends.`
      : `[INSTRUCCIÓN DE SISTEMA MANDATORIA: INFORME ORAL PARA PROFESOR]
El docente ha solicitado el informe del estudiante ${studentName}.
Habla en voz alta con tu voz natural de Voyager (Puck) para darle al profesor un resumen oral claro, conciso y profesional (de 20 a 30 segundos) en español sobre el estado y rendimiento de este estudiante.

INFORMACIÓN DEL ESTUDIANTE PARA EL PROFESOR:
- Estudiante: ${studentName}
- Nivel MCER: ${level}
- Meta: ${goal}
- Pronunciación: ${pron}
- Gramática: ${gram}
- Fluidez: ${flu}
- Confianza: ${conf}

REGLAS ESTRICTAS DE RESUMEN PARA DOCENTES:
1. PROHIBIDO DAR CLASES O ENSEÑAR INGLÉS: Este espacio es únicamente para explicar el progreso del estudiante según sus datos reales al profesor.
2. HONESTIDAD TOTAL: Si faltan datos o historial acumulado, dilo claramente sin inventar puntajes ni tendencias.`;

    if (typeof onAskVoyager === 'function') {
      onAskVoyager(reportPrompt);
    }
  };

  const handleAssignScenario = async (scen: RealWorldScenario) => {
    if (!selectedStudent || !isAuthorizedTeacherSession) return;
    try {
      const newItem = await assignHomeworkToStudent({
        studentId: selectedStudent.id,
        title: `${isEn ? 'Simulation:' : 'Simulación:'} ${scen.title}`,
        description: scen.objective,
        assignedBy: currentUser?.displayName || currentUser?.email || (isEn ? 'Teacher' : 'Docente'),
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        status: 'PENDING',
        level: scen.cefrLevel,
      });
      setStudentHomework((prev) => [newItem, ...prev]);
      setScenarioAssignSuccess(scen.title);
      setTimeout(() => setScenarioAssignSuccess(null), 4000);
    } catch (err) {
      console.error('Failed to assign scenario:', err);
    }
  };

  const handleAdoptRecommendation = async (activity: StudyPlanActivity) => {
    if (!selectedStudent || !isAuthorizedTeacherSession) return;
    try {
      const newItem = await assignHomeworkToStudent({
        studentId: selectedStudent.id,
        title: activity.title,
        objective: activity.objective,
        description: activity.subtitle,
        instructions: activity.reason,
        level: activity.cefrLevel,
        category: activity.category,
        lessonId: activity.lessonId,
      });
      setStudentHomework((prev) => [newItem, ...prev]);
      setActiveDetailTab('homework');
    } catch (err) {
      console.error('Failed to adopt recommendation:', err);
    }
  };

  const buildStudentSnapshotFromProfile = (): StudentProfileSnapshot => {
    let saved: any = {};
    try {
      const raw = localStorage.getItem('voyager_user_account');
      if (raw) saved = JSON.parse(raw);
    } catch {
      saved = {};
    }
    return {
      studentId: currentUser?.uid || saved.studentId || '',
      studentName:
        saved.name ||
        currentUser?.displayName ||
        (isEn ? 'Voyager Student' : 'Estudiante Voyager'),
      studentEmail: currentUser?.email || saved.email || '',
      membershipPlan: (saved.plan || 'FREE') as 'FREE' | 'BASIC' | 'PRO',
      estimatedCefrLevel: saved.levelEstimate || saved.cefrLevel || 'B1',
      learningGoal: saved.goal || '',
      personalInterests: saved.interests || '',
      professionalInterests: saved.category || '',
      scores: {
        pronunciation: scores?.pronunciation ?? 0,
        fluency: scores?.naturalness ?? 0,
        grammar: scores?.grammar ?? 0,
        confidence: scores?.confidence ?? 0,
      },
    };
  };

  const filteredStudents = assignedStudents.filter((student) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      student.name.toLowerCase().includes(q) ||
      student.email.toLowerCase().includes(q) ||
      (student.cefrLevel && student.cefrLevel.toLowerCase().includes(q));

    const studentLevel = (student.cefrLevel || student.levelEstimate || 'NONE').toUpperCase();
    const matchesLevel =
      levelFilter === 'ALL' ||
      (levelFilter === 'NONE'
        ? !student.cefrLevel && !student.levelEstimate
        : studentLevel.includes(levelFilter));

    return matchesSearch && matchesLevel;
  });

  const pendingPrivateRequestsCount = privateRequests.filter(
    (r) =>
      r.status === 'REQUEST_RECEIVED' ||
      r.status === 'IN_TEACHER_REVIEW' ||
      r.status === 'IN_NEGOTIATION'
  ).length;

  const teacherDisplayName =
    currentUser?.displayName || leadTeacher?.name || (isEn ? 'Authorized Teacher' : 'Docente Autorizado');
  const teacherInitials = teacherDisplayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p: string) => p[0]?.toUpperCase() || '')
    .join('') || 'D';
  const teacherShortId = currentUser?.uid
    ? `DOC-${currentUser.uid.slice(0, 6).toUpperCase()}`
    : 'DOCENTE';
  const institutionLabel = serverAuth?.institutionId
    ? `${isEn ? 'Institution' : 'Institución'} ${serverAuth.institutionId}`
    : isEn
      ? 'Independent / Verified Teacher Scope'
      : 'Ámbito docente verificado';

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // =========================================================================
  // GATE: UNAUTHENTICATED OR NON-TEACHER SESSION (NO ROSTER LEAKAGE)
  // =========================================================================
  if (!isAuthorizedTeacherSession) {
    return (
      <div
        id="teacher-management-dashboard"
        className="w-full flex-1 overflow-y-auto bg-white text-[#1F1A14] px-4 sm:px-7 py-5 text-left font-normal"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 mb-5 border-b border-slate-200">
          <div>
            <h1 className="text-[15px] font-bold uppercase tracking-[0.07em] text-[#2C0C14] m-0">
              {isEn ? 'TEACHER WORKSPACE' : 'ESPACIO DOCENTE'}
            </h1>
            <p className="text-[12px] text-[#52525B] mt-0.5 mb-0">
              {isEn
                ? 'Private lessons & verified teacher tools'
                : 'Clases privadas y herramientas exclusivas para docentes verificados'}
            </p>
          </div>
          {onAskVoyager && (
            <button
              type="button"
              onClick={() => {
                if (typeof onStopVoyagerAudio === 'function') onStopVoyagerAudio();
                onAskVoyager(buildPrivateLessonsIntroPrompt(leadTeacher, selectedLang));
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{isEn ? 'How private lessons work' : 'Cómo funcionan las clases privadas'}</span>
            </button>
          )}
        </div>

        {studentBookingOpen ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => {
                if (typeof onStopVoyagerAudio === 'function') onStopVoyagerAudio();
                setStudentBookingOpen(false);
              }}
              className="text-xs font-semibold text-[#0D1E4A] hover:underline cursor-pointer bg-transparent border-0 p-0"
            >
              ← {isEn ? 'Back' : 'Volver'}
            </button>
            <PrivateLessonsWorkflow
              selectedLang={selectedLang}
              studentSnapshot={buildStudentSnapshotFromProfile()}
              onClose={() => {
                if (typeof onStopVoyagerAudio === 'function') onStopVoyagerAudio();
                setStudentBookingOpen(false);
              }}
              onAskVoyager={onAskVoyager}
              onStopVoyagerAudio={onStopVoyagerAudio}
            />
          </div>
        ) : (
          <div className="space-y-5">
            <VoyagerRoleStateCard
              variant="unauthorized"
              testId="teacher-restricted-guard"
              eyebrow={isEn ? 'Role verification required' : 'Verificación de rol docente'}
              heading={
                !currentUser
                  ? isEn
                    ? 'Sign in with a verified teacher account'
                    : 'Inicia sesión con una cuenta docente verificada'
                  : isEn
                    ? 'Teacher roster is restricted to verified teachers'
                    : 'El panel docente está reservado para docentes verificados'
              }
              body={
                !currentUser
                  ? isEn
                    ? 'To protect student privacy, assigned rosters, homework, and teacher scheduling are only accessible after signing in with server-verified teacher authorization.'
                    : 'Para proteger la privacidad de los estudiantes, la lista de alumnos asignados, tareas y agenda docente solo están disponibles tras iniciar sesión con autorización docente verificada en servidor.'
                  : isEn
                    ? 'Your current session does not have teacher authorization. No student records or private teacher data were loaded.'
                    : 'Tu sesión actual no cuenta con autorización de docente. No se cargó ni se mostró ningún expediente ni dato privado de otros estudiantes.'
              }
              detail={
                isEn
                  ? 'Students can still request 1-on-1 private lessons with an authorized human teacher below without accessing private teacher records.'
                  : 'Como estudiante puedes solicitar clases privadas 1 a 1 con un docente autorizado sin acceder a información privada de otros usuarios.'
              }
              actionLabel={
                !currentUser
                  ? isEn
                    ? 'Sign In'
                    : 'Iniciar Sesión'
                  : isEn
                    ? 'Return to My Profile'
                    : 'Volver a Mi Perfil'
              }
              onAction={() => {
                if (!currentUser && onOpenAuthModal) {
                  onOpenAuthModal();
                } else if (onNavigateTab) {
                  onNavigateTab('roadmap');
                }
              }}
            />

            <div className="p-5 rounded-2xl border border-slate-200 bg-[#FAF9F7] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h4 className="text-sm font-bold text-[#111827] m-0">
                  {isEn ? 'Private 1-on-1 Lessons with a Human Teacher' : 'Clases privadas 1 a 1 con un docente'}
                </h4>
                <p className="text-xs text-[#52525B] mt-1 mb-0">
                  {isEn
                    ? 'Request a personalized schedule aligned with your current learning plan.'
                    : 'Solicita un horario personalizado alineado con tu plan de estudio actual.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStudentBookingOpen(true)}
                className="px-4 py-2 rounded-full border border-[#1F1A14] bg-white hover:bg-[#FED000] text-[#1F1A14] text-xs font-semibold transition-colors cursor-pointer"
              >
                {isEn ? 'Request private lessons' : 'Solicitar clases privadas'}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // AUTHORIZED TEACHER VIEW — BURGUNDY INDEX-CARD 80% PRESENTATION
  // =========================================================================
  return (
    <div
      id="teacher-management-dashboard"
      data-testid="teacher-authorized-dashboard"
      className="w-full flex-1 overflow-y-auto bg-white text-[#1F1A14] px-4 sm:px-7 py-5 text-left font-normal scroll-smooth"
    >
      {/* Top Cover Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 pb-3 mb-2 border-b border-slate-200">
        <div>
          <h1 className="text-[15px] font-bold uppercase tracking-[0.07em] text-[var(--role-accent,#2C0C14)] m-0">
            {isEn ? 'TEACHER WORKSPACE' : 'ESPACIO DOCENTE'}
          </h1>
          <div className="text-[12px] text-[#52525B] mt-0.5">
            {institutionLabel} ·{' '}
            {isEn
              ? `${assignedStudents.length} assigned student(s)`
              : `${assignedStudents.length} alumno(s) asignado(s)`}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            id="btn-refresh-roster"
            type="button"
            onClick={() => void loadStudents()}
            title={isEn ? 'Refresh assigned roster' : 'Actualizar alumnos asignados'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStudents ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Refresh' : 'Actualizar'}</span>
          </button>
          <button
            id="btn-link-student-modal"
            type="button"
            onClick={() => setShowLinkModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--role-accent,#2C0C14)] hover:bg-neutral-900 text-white text-xs font-semibold cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{isEn ? 'Link Student' : 'Vincular Estudiante'}</span>
          </button>
        </div>
      </div>

      {/* Sticky Section Jump Nav */}
      <nav
        aria-label={isEn ? 'Teacher sections' : 'Secciones del docente'}
        className="flex flex-wrap items-center justify-between gap-3 py-2 mb-5 border-b border-slate-100 sticky top-0 bg-white/95 backdrop-blur-xs z-40"
      >
        <div className="flex flex-wrap items-center gap-5">
          <button
            type="button"
            onClick={() => scrollToSection('sec-teacher-info')}
            className="bg-transparent border-0 border-b-2 border-[var(--role-accent,#2C0C14)] py-1 text-xs font-semibold text-[var(--role-accent,#2C0C14)] cursor-pointer"
          >
            {isEn ? 'My Profile & Availability' : 'Mis Datos y Disponibilidad'}
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('sec-teacher-ops')}
            className="bg-transparent border-0 border-b-2 border-transparent hover:border-[var(--role-accent,#2C0C14)] py-1 text-xs font-semibold text-[#52525B] hover:text-[var(--role-accent,#2C0C14)] cursor-pointer"
          >
            {isEn ? 'Classes & Proposals' : 'Clases y Propuestas'}
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('sec-teacher-students')}
            className="bg-transparent border-0 border-b-2 border-transparent hover:border-[var(--role-accent,#2C0C14)] py-1 text-xs font-semibold text-[#52525B] hover:text-[var(--role-accent,#2C0C14)] cursor-pointer"
          >
            {isEn
              ? `Assigned Students (${assignedStudents.length})`
              : `Mis Alumnos (${assignedStudents.length})`}
          </button>
        </div>
      </nav>

      {/* SECTION 1: PROFILE & AVAILABILITY */}
      <section id="sec-teacher-info" className="scroll-mt-14">
        <h2 className="text-[15px] font-bold uppercase tracking-[0.05em] text-[#171717] m-0">
          {isEn ? '1. Teacher Profile & Availability' : '1. Perfil docente y disponibilidad'}
        </h2>
        <p className="text-[13.5px] font-normal text-[#404040] mt-1 mb-0">
          {isEn
            ? 'Your verified details, private hourly rate, and open weekly schedule.'
            : 'Tus datos verificados, tarifa privada y disponibilidad semanal abierta.'}
        </p>

        <VoyagerFolderCard
          ariaLabel={isEn ? 'Teacher profile tabs' : 'Pestañas de perfil docente'}
          activeTab={infoTab}
          onSelectTab={(id) => setInfoTab(id as 'datos' | 'disponibilidad')}
          tabs={[
            { id: 'datos', label: isEn ? 'Profile' : 'Datos', sub: teacherShortId },
            {
              id: 'disponibilidad',
              label: isEn ? 'Availability' : 'Disponibilidad',
              sub: `$${leadTeacher.hourlyRateUsd}/h`,
            },
          ]}
        >
          {infoTab === 'datos' ? (
            <div className="bg-white rounded-2xl relative overflow-hidden shadow-xs">
              <StudentProfileGuillocheBg />
              <div className="relative z-10 flex flex-col sm:flex-row items-start gap-5 p-5 sm:p-6 sm:pr-28">
                <div className="w-[96px] h-[96px] rounded-full overflow-hidden shrink-0 border border-slate-200 bg-slate-100 flex items-center justify-center">
                  {currentUser?.photoURL ? (
                    <img
                      src={currentUser.photoURL}
                      alt={teacherDisplayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-2xl font-normal tracking-wider text-[var(--role-accent,#2C0C14)]">
                      {teacherInitials}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 flex-1 min-w-0">
                  <div>
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-[#1F1A14]">
                      {isEn ? 'Full Name' : 'Nombre completo'}
                    </span>
                    <span className="block text-[14.5px] font-normal text-[#111827]">
                      {teacherDisplayName}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-[#1F1A14]">
                      {isEn ? 'Teacher ID' : 'Identificador'}
                    </span>
                    <span className="block text-[14.5px] font-normal text-[#111827] tabular-nums">
                      {teacherShortId}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-[#1F1A14]">
                      {isEn ? 'Account Email' : 'Correo verificado'}
                    </span>
                    <span className="block text-[14px] font-normal text-[#111827] truncate">
                      {currentUser?.email || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-[#1F1A14]">
                      {isEn ? 'Private Rate' : 'Tarifa privada'}
                    </span>
                    <span className="block text-[14.5px] font-normal text-[#111827] tabular-nums">
                      ${leadTeacher.hourlyRateUsd} USD / {isEn ? 'hr' : 'hora'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-[#1F1A14]">
                      {isEn ? 'Time Zone' : 'Zona horaria'}
                    </span>
                    <span className="block text-[14px] font-normal text-[#111827]">
                      {leadTeacher.timeZone}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-[#1F1A14]">
                      {isEn ? 'Institutional Scope' : 'Ámbito institucional'}
                    </span>
                    <span className="block text-[14px] font-normal text-[#111827]">
                      {serverAuth?.institutionId || (isEn ? 'Independent' : 'Independiente')}
                    </span>
                  </div>
                </div>
              </div>
              <div className="relative z-10 bg-[var(--index-card-tab-inactive)] px-5 py-2.5 font-mono text-[11px] tracking-[0.12em] text-[#111827] overflow-hidden whitespace-nowrap select-none">
                {`P<USAVOYAGER<TEACHER<${teacherShortId}<<<<<<<<<<<<<<<<<<<`}
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl p-4 sm:p-5">
              <TeacherPrivateServicesTab
                selectedLang={selectedLang}
                mode="tiempo"
                isAdminOrTeacher={true}
              />
            </div>
          )}
        </VoyagerFolderCard>
      </section>

      {/* SECTION 2: CLASSES, PRIVATE PROPOSALS & OPPORTUNITIES */}
      <section id="sec-teacher-ops" className="mt-9 scroll-mt-14">
        <h2 className="text-[15px] font-bold uppercase tracking-[0.05em] text-[#171717] m-0">
          {isEn ? '2. Classes, Proposals & Opportunities' : '2. Clases, propuestas y oportunidades'}
        </h2>
        <p className="text-[13.5px] font-normal text-[#404040] mt-1 mb-0">
          {isEn
            ? 'Review student scheduling proposals, active opportunities, and 1-on-1 booking flow.'
            : 'Gestiona solicitudes de clases privadas, oportunidades activas y el flujo de reserva.'}
        </p>

        <VoyagerFolderCard
          ariaLabel={isEn ? 'Teacher operations tabs' : 'Pestañas de operación docente'}
          activeTab={opsTab}
          onSelectTab={(id) =>
            setOpsTab(id as 'proposals' | 'commercial' | 'student_private')
          }
          tabs={[
            {
              id: 'proposals',
              label: isEn ? 'Private Proposals' : 'Propuestas privadas',
              sub: String(pendingPrivateRequestsCount),
            },
            {
              id: 'commercial',
              label: isEn ? 'Opportunities' : 'Oportunidades',
              sub: String(commercialOppsCount),
            },
            {
              id: 'student_private',
              label: isEn ? '1-on-1 Booking' : 'Reserva 1 a 1',
              sub: isEn ? 'Preview' : 'Flujo',
            },
          ]}
        >
          <div className="bg-white rounded-2xl p-4 sm:p-5">
            {opsTab === 'proposals' && (
              <TeacherPrivateServicesTab
                selectedLang={selectedLang}
                mode="proposals"
                isAdminOrTeacher={true}
              />
            )}
            {opsTab === 'commercial' && (
              <TeacherCommercialOpportunitiesTab selectedLang={selectedLang} />
            )}
            {opsTab === 'student_private' && (
              <PrivateLessonsWorkflow
                selectedLang={selectedLang}
                studentSnapshot={buildStudentSnapshotFromProfile()}
                onClose={() => {
                  if (typeof onStopVoyagerAudio === 'function') onStopVoyagerAudio();
                  setOpsTab('proposals');
                }}
                onAskVoyager={onAskVoyager}
                onStopVoyagerAudio={onStopVoyagerAudio}
              />
            )}
          </div>
        </VoyagerFolderCard>
      </section>

      {/* SECTION 3: ASSIGNED STUDENTS ONLY */}
      <section id="sec-teacher-students" className="mt-9 mb-6 scroll-mt-14">
        <h2 className="text-[15px] font-bold uppercase tracking-[0.05em] text-[#171717] m-0">
          {isEn ? '3. My Assigned Students' : '3. Mis alumnos asignados'}
        </h2>
        <p className="text-[13.5px] font-normal text-[#404040] mt-1 mb-0">
          {isEn
            ? 'Strictly scoped to students assigned directly to your teacher account.'
            : 'Seguimiento pedagógico exclusivo de los estudiantes asignados directamente a tu cuenta.'}
        </p>

        <VoyagerFolderCard
          ariaLabel={isEn ? 'Assigned students tabs' : 'Pestañas de alumnos asignados'}
          activeTab={studentsTab}
          onSelectTab={(id) => setStudentsTab(id as 'lista' | 'expediente')}
          tabs={[
            {
              id: 'lista',
              label: isEn ? 'Assigned Roster' : 'Alumnos asignados',
              sub: String(assignedStudents.length),
            },
            {
              id: 'expediente',
              label: isEn ? 'Student Dossier' : 'Expediente',
              sub: selectedStudent?.cefrLevel || selectedStudent?.levelEstimate || '—',
            },
          ]}
        >
          {studentsTab === 'lista' ? (
            <div className="bg-white rounded-2xl p-4 sm:p-5 space-y-4">
              {/* Search & CEFR Filters */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="input-search-students"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Search your assigned students...'
                        : 'Buscar entre tus alumnos asignados...'
                    }
                    className="w-full pl-9 pr-8 py-2 bg-white border border-slate-300 rounded-full text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[var(--role-accent,#2C0C14)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer bg-transparent border-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 overflow-x-auto text-xs">
                  {['ALL', 'A1', 'A2', 'B1', 'B2', 'C1', 'NONE'].map((lvl) => (
                    <button
                      key={lvl}
                      id={`filter-level-${lvl.toLowerCase()}`}
                      type="button"
                      onClick={() => setLevelFilter(lvl)}
                      className={`py-1 px-2 border-0 border-b-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer bg-transparent ${
                        levelFilter === lvl
                          ? 'text-[var(--role-accent,#2C0C14)] border-[var(--role-accent,#2C0C14)]'
                          : 'text-slate-500 border-transparent hover:text-slate-900'
                      }`}
                    >
                      {lvl === 'ALL'
                        ? isEn
                          ? 'All'
                          : 'Todos'
                        : lvl === 'NONE'
                          ? isEn
                            ? 'Unset'
                            : 'Sin nivel'
                          : lvl}
                    </button>
                  ))}
                </div>
              </div>

              {isLoadingStudents ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  <RefreshCw className="w-5 h-5 animate-spin text-slate-400 mx-auto mb-2" />
                  {isEn
                    ? 'Loading your assigned students...'
                    : 'Consultando tus estudiantes asignados...'}
                </div>
              ) : filteredStudents.length === 0 ? (
                <VoyagerRoleStateCard
                  variant="empty"
                  testId="teacher-students-empty-state"
                  eyebrow={isEn ? 'Scoped Roster' : 'Lista de alumnos'}
                  heading={
                    assignedStudents.length === 0
                      ? isEn
                        ? 'No assigned students yet'
                        : 'Aún no tienes alumnos asignados'
                      : isEn
                        ? 'No matching students'
                        : 'Ningún alumno coincide con el filtro'
                  }
                  body={
                    assignedStudents.length === 0
                      ? isEn
                        ? 'Your assigned student list is empty. Voyager never displays unassigned learners or demo records to fill this view.'
                        : 'Tu lista de estudiantes asignados está vacía actualmente. Voyager nunca muestra alumnos de otros docentes ni registros ficticios para rellenar esta vista.'
                      : isEn
                        ? 'Adjust the search or CEFR filter to see your assigned students.'
                        : 'Ajusta el texto de búsqueda o el nivel MCER para ver tus estudiantes asignados.'
                  }
                  actionLabel={
                    assignedStudents.length === 0
                      ? isEn
                        ? 'Link an Enrolled Student'
                        : 'Vincular Estudiante Inscrito'
                      : isEn
                        ? 'Clear Filters'
                        : 'Limpiar filtros'
                  }
                  onAction={() => {
                    if (assignedStudents.length === 0) {
                      setShowLinkModal(true);
                    } else {
                      setSearchQuery('');
                      setLevelFilter('ALL');
                    }
                  }}
                />
              ) : (
                <div id="student-cards-container" className="space-y-2.5">
                  {filteredStudents.map((student) => (
                    <StudentCard
                      key={student.id}
                      student={student}
                      isSelected={selectedStudent?.id === student.id}
                      selectedLang={selectedLang}
                      onSelect={() => {
                        setSelectedStudent(student);
                        setStudentsTab('expediente');
                      }}
                      onHearReport={(st) => triggerTeacherOralReport(st)}
                    />
                  ))}
                </div>
              )}

              <div className="p-3 rounded-xl bg-slate-50 border-l-[3px] border-[var(--role-accent,#2C0C14)] text-[12px] text-slate-600">
                {isEn
                  ? 'Privacy boundary: Only students explicitly assigned to your account appear here.'
                  : 'Límite de privacidad: En esta lista aparecen únicamente los estudiantes asignados explícitamente a tu cuenta docente.'}
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl p-4 sm:p-5">
              {selectedStudent ? (
                <div id="student-selected-card" className="space-y-5">
                  {/* Dossier Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="text-base font-bold text-[#111827] m-0">
                          {selectedStudent.name}
                        </h3>
                        <span className="text-xs font-semibold text-[#52525B] tabular-nums">
                          {selectedStudent.cefrLevel || selectedStudent.levelEstimate
                            ? `MCER ${selectedStudent.cefrLevel || selectedStudent.levelEstimate}`
                            : isEn
                              ? 'Not assessed'
                              : 'Sin evaluar'}
                        </span>
                      </div>
                      <div className="text-xs text-[#52525B] mt-0.5">
                        {selectedStudent.email || selectedStudent.id}
                        {selectedStudent.goal ? ` · ${selectedStudent.goal}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {onAskVoyager && (
                        <button
                          type="button"
                          onClick={() => triggerTeacherOralReport(selectedStudent)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#1F1A14] bg-white hover:bg-[#FED000] text-[#1F1A14] text-xs font-semibold cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Oral Briefing' : 'Informe oral'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setStudentsTab('lista')}
                        className="px-3 py-1.5 rounded-full border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        ← {isEn ? 'Back to roster' : 'Volver a la lista'}
                      </button>
                    </div>
                  </div>

                  {/* 4 Compact Circular Skill Rings (Honest real evidence only) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <VoyagerSkillRing
                      label={isEn ? 'Pronunciation' : 'Pronunciación'}
                      score={selectedStudent.scores?.pronunciation}
                      color="#20B8AE"
                      subtitle={isEn ? 'Observed' : 'Observada'}
                      unavailableLabel={isEn ? 'No data yet' : 'Sin datos aún'}
                    />
                    <VoyagerSkillRing
                      label={isEn ? 'Grammar' : 'Gramática'}
                      score={selectedStudent.scores?.grammar}
                      color="#5B5EA6"
                      subtitle={isEn ? 'Observed' : 'Observada'}
                      unavailableLabel={isEn ? 'No data yet' : 'Sin datos aún'}
                    />
                    <VoyagerSkillRing
                      label={isEn ? 'Fluency' : 'Fluidez'}
                      score={selectedStudent.scores?.naturalness ?? selectedStudent.scores?.fluency}
                      color="#F06A67"
                      subtitle={isEn ? 'Recent sessions' : 'Sesiones recientes'}
                      unavailableLabel={isEn ? 'No data yet' : 'Sin datos aún'}
                    />
                    <VoyagerSkillRing
                      label={isEn ? 'Confidence' : 'Confianza'}
                      score={selectedStudent.scores?.confidence}
                      color="#D97706"
                      subtitle={isEn ? 'Guided practice' : 'Práctica guiada'}
                      unavailableLabel={isEn ? 'No data yet' : 'Sin datos aún'}
                    />
                  </div>

                  {/* Dossier Sub-tabs */}
                  <div className="flex flex-wrap items-center gap-4 border-b border-slate-200 pt-1">
                    {(
                      [
                        { id: 'homework', es: 'Tareas', en: 'Homework' },
                        { id: 'feedback', es: 'Retroalimentación', en: 'Feedback' },
                        { id: 'plan', es: 'Plan de estudio', en: 'Study Plan' },
                        { id: 'metrics', es: 'Evaluaciones', en: 'Evaluations' },
                        { id: 'scenarios', es: 'Simulaciones', en: 'Simulations' },
                        { id: 'certification', es: 'Certificación', en: 'Certification' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveDetailTab(t.id)}
                        className={`py-2 text-xs font-semibold border-0 border-b-2 transition-colors cursor-pointer bg-transparent ${
                          activeDetailTab === t.id
                            ? 'text-[var(--role-accent,#2C0C14)] border-[var(--role-accent,#2C0C14)]'
                            : 'text-slate-500 border-transparent hover:text-slate-900'
                        }`}
                      >
                        {isEn ? t.en : t.es}
                      </button>
                    ))}
                  </div>

                  {isLoadingDetails ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      <RefreshCw className="w-5 h-5 animate-spin text-slate-400 mx-auto mb-2" />
                      {isEn ? 'Loading student records...' : 'Cargando expediente del estudiante...'}
                    </div>
                  ) : (
                    <div className="pt-1">
                      {activeDetailTab === 'homework' && (
                        <StudentHomeworkTab
                          selectedStudent={selectedStudent}
                          currentUser={currentUser}
                          selectedLang={selectedLang}
                          homeworkList={studentHomework}
                          onHomeworkUpdated={setStudentHomework}
                        />
                      )}

                      {activeDetailTab === 'feedback' && (
                        <StudentFeedbackTab
                          selectedStudent={selectedStudent}
                          currentUser={currentUser}
                          selectedLang={selectedLang}
                          feedbackList={studentFeedback}
                          onFeedbackUpdated={setStudentFeedback}
                        />
                      )}

                      {activeDetailTab === 'plan' && (
                        <div className="space-y-3">
                          {studentStudyPlan && studentStudyPlan.recommendedActivities.length > 0 ? (
                            studentStudyPlan.recommendedActivities.slice(0, 6).map((act) => (
                              <div
                                key={act.id}
                                className="p-3.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-sm font-semibold text-[#111827]">
                                    {act.title}
                                  </div>
                                  <div className="text-xs text-[#52525B] mt-0.5">
                                    {act.objective || act.subtitle} · MCER {act.cefrLevel}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleAdoptRecommendation(act)}
                                  className="px-3 py-1.5 rounded-full border border-[#1F1A14] text-xs font-semibold text-[#1F1A14] hover:bg-[#FED000] cursor-pointer"
                                >
                                  {isEn ? 'Assign as task' : 'Asignar como tarea'}
                                </button>
                              </div>
                            ))
                          ) : (
                            <p className="text-xs text-slate-500">
                              {isEn
                                ? 'No study plan recommendations available yet.'
                                : 'Todavía no hay actividades recomendadas para este estudiante.'}
                            </p>
                          )}
                        </div>
                      )}

                      {activeDetailTab === 'metrics' && (
                        <div className="space-y-3">
                          {studentEvaluations.length > 0 ? (
                            studentEvaluations.map((ev) => (
                              <div
                                key={ev.id}
                                className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3 text-xs"
                              >
                                <div>
                                  <div className="font-semibold text-[#111827]">{ev.lessonTitle}</div>
                                  <div className="text-[#52525B] mt-0.5">
                                    {new Date(ev.timestamp).toLocaleDateString()} · {ev.resultLabel}
                                  </div>
                                </div>
                                <span className="text-sm font-bold text-[#111827] tabular-nums">
                                  {ev.numericalScore}%
                                </span>
                              </div>
                            ))
                          ) : (
                            <div className="p-5 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                              <BookOpen className="w-6 h-6 text-slate-300 mx-auto mb-1.5" />
                              {isEn
                                ? 'No graded lesson evaluations recorded yet.'
                                : 'Aún no hay evaluaciones registradas para este estudiante.'}
                            </div>
                          )}
                        </div>
                      )}

                      {activeDetailTab === 'scenarios' && (
                        <div className="space-y-3">
                          {scenarioAssignSuccess && (
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-900">
                              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                              <span>
                                {isEn
                                  ? `Assigned scenario: ${scenarioAssignSuccess}`
                                  : `Escenario asignado: ${scenarioAssignSuccess}`}
                              </span>
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {simulationScenariosEngine
                              .getScenarios(selectedLang)
                              .slice(0, 6)
                              .map((scen) => (
                                <div
                                  key={scen.id}
                                  className="p-3.5 rounded-xl border border-slate-200 flex flex-col justify-between gap-2 text-xs"
                                >
                                  <div>
                                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                                      {scen.category} · MCER {scen.cefrLevel}
                                    </div>
                                    <div className="text-sm font-semibold text-[#111827] mt-1">
                                      {scen.title}
                                    </div>
                                    <p className="text-xs text-[#52525B] mt-1 line-clamp-2">
                                      {scen.objective}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => void handleAssignScenario(scen)}
                                    className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#1F1A14] text-xs font-semibold text-[#1F1A14] hover:bg-[#FED000] cursor-pointer"
                                  >
                                    <Compass className="w-3.5 h-3.5" />
                                    <span>{isEn ? 'Assign scenario' : 'Asignar escenario'}</span>
                                  </button>
                                </div>
                              ))}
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
                    </div>
                  )}
                </div>
              ) : (
                <VoyagerRoleStateCard
                  variant="empty"
                  eyebrow={isEn ? 'Student Dossier' : 'Expediente'}
                  heading={isEn ? 'Select an assigned student' : 'Selecciona un estudiante asignado'}
                  body={
                    isEn
                      ? 'Choose a student from your assigned roster to view observed skills, tasks, feedback, and certifications.'
                      : 'Elige un alumno de tu lista asignada para revisar su desempeño real, tareas, retroalimentación y avance hacia certificaciones.'
                  }
                  actionLabel={isEn ? 'Go to roster' : 'Ir a la lista'}
                  onAction={() => setStudentsTab('lista')}
                />
              )}
            </div>
          )}
        </VoyagerFolderCard>
      </section>

      {showLinkModal && (
        <LinkStudentModal
          currentUser={currentUser}
          selectedLang={selectedLang}
          onClose={() => setShowLinkModal(false)}
          onStudentLinked={() => {
            void loadStudents();
          }}
        />
      )}
    </div>
  );
};
