import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  VOYAGER_ASSISTANT_NAVIGATE_EVENT,
  type VoiceAssistantSection,
} from '../domain/VoyagerVoiceAssistant';
import {
  ShieldCheck,
  RotateCcw,
  CheckCircle2,
  RefreshCw,
  Building2,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { DataSourceProvider, StudentStatsResult } from '../services/dataSourceProvider';
import {
  useAdminRoleSim,
  resolvePassportRole,
  PassportRole,
} from '../services/adminRoleSimProvider';
import { AdminRoleSwitcherBar } from './AdminRoleSwitcherBar';
import {
  auth,
  fetchServerAuthContext,
  getCachedServerAuthContext,
  subscribeServerAuthContext,
  ServerAuthContext,
} from '../services/firebaseAuth';
import {
  TeacherProfileConfig,
  PrivateLessonRequest,
  syncTeacherProfilesFromFirestore,
  syncPrivateLessonRequestsFromFirestore,
  PRIVATE_REQUEST_STATUS_LABELS,
} from '../services/privateLessonsService';
import {
  VoyagerFolderCard,
  VoyagerCompactDonut,
  VoyagerHumanBriefCard,
  VoyagerRoleStateCard,
  CompactDonutSegment,
} from './VoyagerRolePrimitives';
import { AdminInfographicsSection } from './AdminInfographicsSection';

export interface StatSectionDef {
  id: string;
  categoryEn: string;
  categoryEs: string;
  titleEn: string;
  titleEs: string;
  keywords: string[];
  badgeEn: string;
  badgeEs: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AdminPanelProps {
  selectedLang: 'EN' | 'ES';
  onNavigateTab?: (
    tab:
      | 'home'
      | 'chat'
      | 'citizenship'
      | 'civics'
      | 'roadmap'
      | 'teachers'
      | 'progress'
      | 'settings'
      | 'shopping'
      | 'admin'
  ) => void;
  onOpenAuthModal?: () => void;
  hideTopStats?: boolean;
  isEmptyAdmin?: boolean;
  onAskVoyager?: (prompt: string) => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  selectedLang,
  onNavigateTab,
  onOpenAuthModal,
  hideTopStats = false,
  isEmptyAdmin = false,
  onAskVoyager,
}) => {
  const isEn = selectedLang === 'EN';
  const [simulatedRole] = useAdminRoleSim();

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [serverAuth, setServerAuth] = useState<ServerAuthContext | null>(() =>
    getCachedServerAuthContext()
  );
  const [authResolved, setAuthResolved] = useState<boolean>(
    () => !auth.currentUser || Boolean(getCachedServerAuthContext())
  );

  // Folder card tab states
  const [ownerSummaryTab, setOwnerSummaryTab] = useState<'overview' | 'economy'>('overview');
  const [ownerOpsTab, setOwnerOpsTab] = useState<'governance' | 'system'>('governance');
  const [instSummaryTab, setInstSummaryTab] = useState<'overview' | 'financial'>('overview');
  const [instDirectoryTab, setInstDirectoryTab] = useState<'teachers' | 'classes' | 'students'>(
    'teachers'
  );

  // Scoped real data states (strictly cleared synchronously on identity/role switches)
  const [studentStats, setStudentStats] = useState<StudentStatsResult | null>(null);
  const [globalTeachers, setGlobalTeachers] = useState<TeacherProfileConfig[]>([]);
  const [globalRequests, setGlobalRequests] = useState<PrivateLessonRequest[]>([]);
  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string | null>(null);

  const [notification, setNotification] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState<boolean>(false);

  const requestEpochRef = useRef<number>(0);

  // Keep Firebase Auth & server-verified role context synchronized
  useEffect(() => {
    const unsubServer = subscribeServerAuthContext((ctx) => {
      setServerAuth(ctx);
      setAuthResolved(true);
    });

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user || user.isAnonymous) {
        setServerAuth(null);
        setAuthResolved(true);
        return;
      }
      setAuthResolved(false);
      fetchServerAuthContext(user)
        .then((ctx) => {
          setServerAuth(ctx);
          setAuthResolved(true);
        })
        .catch(() => {
          setAuthResolved(true);
        });
    });

    return () => {
      unsubServer();
      unsubAuth();
    };
  }, []);

  const isAdminAuthenticated = Boolean(
    firebaseUser &&
      !firebaseUser.isAnonymous &&
      serverAuth?.authenticated &&
      serverAuth.uid === firebaseUser.uid &&
      serverAuth.isAdmin
  );

  const isVerifiedGlobalOwner = Boolean(
    isAdminAuthenticated && serverAuth?.isSuperAdmin && serverAuth?.role === 'SUPER_ADMIN'
  );

  const activePassportRole: PassportRole = useMemo(() => {
    if (!isAdminAuthenticated) return 'student';
    return resolvePassportRole(simulatedRole);
  }, [isAdminAuthenticated, simulatedRole]);

  const identityScopeKey = `${firebaseUser?.uid || 'anon'}|${serverAuth?.role || 'NONE'}|${
    serverAuth?.institutionId || 'none'
  }|${activePassportRole}`;

  useEffect(() => {
    const handleVoiceNavigate = (event: Event) => {
      if (!isAdminAuthenticated) return;
      const section = (event as CustomEvent<{ section?: VoiceAssistantSection }>).detail?.section;
      if (!section) return;
      if (section.startsWith('owner_')) {
        if (!isVerifiedGlobalOwner || activePassportRole !== 'owner') return;
        if (section === 'owner_overview' || section === 'owner_infographics') setOwnerSummaryTab('overview');
        else if (section === 'owner_economy') setOwnerSummaryTab('economy');
        else if (section === 'owner_governance') setOwnerOpsTab('governance');
        return;
      }
      if (section.startsWith('admin_')) {
        if (activePassportRole !== 'admin' && activePassportRole !== 'owner') return;
        if (section === 'admin_overview' || section === 'admin_infographics') setInstSummaryTab('overview');
        else if (section === 'admin_financial') setInstSummaryTab('financial');
        else if (section === 'admin_teachers') setInstDirectoryTab('teachers');
        else if (section === 'admin_classes') setInstDirectoryTab('classes');
        else if (section === 'admin_students') setInstDirectoryTab('students');
      }
    };
    window.addEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
    return () => window.removeEventListener(VOYAGER_ASSISTANT_NAVIGATE_EVENT, handleVoiceNavigate);
  }, [isAdminAuthenticated, isVerifiedGlobalOwner, activePassportRole]);

  const clearTransientAdminState = useCallback(() => {
    requestEpochRef.current += 1;
    setStudentStats(null);
    setGlobalTeachers([]);
    setGlobalRequests([]);
    setLoadingData(false);
    setLastUpdatedLabel(null);
    setNotification(null);
    setOwnerSummaryTab('overview');
    setOwnerOpsTab('governance');
    setInstSummaryTab('overview');
    setInstDirectoryTab('teachers');
  }, []);

  const loadScopedAdminData = useCallback(async () => {
    if (!isAdminAuthenticated) {
      clearTransientAdminState();
      return;
    }

    const epoch = ++requestEpochRef.current;

    // Owner view (strictly verified SUPER_ADMIN in 'owner' context)
    if (isVerifiedGlobalOwner && activePassportRole === 'owner') {
      setLoadingData(true);
      try {
        const [statsRes, teachersRes, requestsRes] = await Promise.all([
          DataSourceProvider.getStudentStats({ scope: 'global' }),
          syncTeacherProfilesFromFirestore().catch(() => [] as TeacherProfileConfig[]),
          syncPrivateLessonRequestsFromFirestore().catch(() => [] as PrivateLessonRequest[]),
        ]);
        if (requestEpochRef.current !== epoch) return;
        setStudentStats(statsRes);
        setGlobalTeachers(Array.isArray(teachersRes) ? teachersRes : []);
        setGlobalRequests(Array.isArray(requestsRes) ? requestsRes : []);
        setLastUpdatedLabel(
          new Date().toLocaleTimeString(isEn ? 'en-US' : 'es-MX', {
            hour: '2-digit',
            minute: '2-digit',
          })
        );
      } finally {
        if (requestEpochRef.current === epoch) {
          setLoadingData(false);
        }
      }
      return;
    }

    // Institutional Administrator view (strictly single-institution scope; NEVER global /users scan)
    if (activePassportRole === 'admin') {
      setLoadingData(true);
      try {
        const statsRes = await DataSourceProvider.getStudentStats({ scope: 'institutional' });
        if (requestEpochRef.current !== epoch) return;
        setStudentStats(statsRes);
        setGlobalTeachers([]);
        setGlobalRequests([]);
        setLastUpdatedLabel(
          new Date().toLocaleTimeString(isEn ? 'en-US' : 'es-MX', {
            hour: '2-digit',
            minute: '2-digit',
          })
        );
      } finally {
        if (requestEpochRef.current === epoch) {
          setLoadingData(false);
        }
      }
      return;
    }

    // Verified Super Admin currently viewing student or teacher context
    setLoadingData(false);
  }, [
    isAdminAuthenticated,
    isVerifiedGlobalOwner,
    activePassportRole,
    clearTransientAdminState,
    isEn,
  ]);

  // Synchronous cleanup + reload whenever identity, server role, institution, or passport context changes
  useEffect(() => {
    clearTransientAdminState();
    if (isAdminAuthenticated && (activePassportRole === 'owner' || activePassportRole === 'admin')) {
      loadScopedAdminData();
    }
  }, [identityScopeKey, isAdminAuthenticated, activePassportRole, clearTransientAdminState, loadScopedAdminData]);

  const showNotify = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 4500);
  };

  // Preserved local workspace reset actions (does NOT touch Firestore or cloud accounts)
  const handleResetScratch = (type: 'all' | 'progress' | 'chat' | 'cache') => {
    setIsResetting(true);
    setTimeout(() => {
      if (type === 'all' || type === 'progress') {
        localStorage.removeItem('voyager_civics_progress');
        localStorage.removeItem('voyager_streak_data');
        localStorage.removeItem('voyager_english_assessment');
      }
      if (type === 'all' || type === 'chat') {
        localStorage.removeItem('voyager_chat_history');
        localStorage.removeItem('voyager_session_transcript');
      }
      if (type === 'all' || type === 'cache') {
        localStorage.removeItem('voyager_travel_presets');
        localStorage.removeItem('voyager_settings');
      }
      setIsResetting(false);
      showNotify(
        type === 'all'
          ? isEn
            ? 'Local browser workspace reset completed. Cloud accounts and database records remain intact.'
            : 'Espacio local del navegador reiniciado. Las cuentas y registros en la nube permanecen intactos.'
          : isEn
          ? `Local browser cache cleared for: ${type}`
          : `Memoria local reiniciada para: ${type}`
      );
    }, 350);
  };

  // Compact donut breakdown strictly from real global private lesson requests (Owner view only)
  const ownerRequestSegments: CompactDonutSegment[] = useMemo(() => {
    if (globalRequests.length === 0) return [];
    const total = globalRequests.length;
    const confirmed = globalRequests.filter(
      (r) => r.status === 'CONFIRMED' || r.status === 'COMPLETED'
    ).length;
    const pending = globalRequests.filter(
      (r) =>
        r.status === 'REQUEST_RECEIVED' ||
        r.status === 'IN_TEACHER_REVIEW' ||
        r.status === 'PROPOSAL_AVAILABLE' ||
        r.status === 'IN_NEGOTIATION' ||
        r.status === 'PENDING_PAYMENT'
    ).length;
    const closed = Math.max(0, total - confirmed - pending);

    const segs: CompactDonutSegment[] = [];
    if (confirmed > 0) {
      segs.push({
        label: isEn ? 'Confirmed / Completed' : 'Confirmadas o completadas',
        pct: (confirmed / total) * 100,
        count: confirmed,
        color: '#0D1E4A',
      });
    }
    if (pending > 0) {
      segs.push({
        label: isEn ? 'In review / Proposal' : 'En revisión o propuesta',
        pct: (pending / total) * 100,
        count: pending,
        color: '#C59A27',
      });
    }
    if (closed > 0) {
      segs.push({
        label: isEn ? 'Declined / Cancelled' : 'Rechazadas o canceladas',
        pct: (closed / total) * 100,
        count: closed,
        color: '#94A3B8',
      });
    }
    return segs;
  }, [globalRequests, isEn]);

  // Financial explanation rows in plain human Spanish / English (zero fabricated metrics)
  const financialIndicators = useMemo(
    () => [
      {
        labelEs: 'Ingresos mensuales recurrentes (IMR)',
        labelEn: 'Monthly recurring revenue (MRR)',
        helpEs: 'Suma mensual de membresías y clases recurrentes efectivamente cobradas y verificadas en servidor.',
        helpEn: 'Monthly sum of memberships and recurring classes verified on the server.',
      },
      {
        labelEs: 'Ingreso promedio por estudiante',
        labelEn: 'Average revenue per student',
        helpEs: 'Ingreso mensual promedio aportado por cada estudiante activo con servicio pagado.',
        helpEn: 'Average monthly revenue contributed per active paying student.',
      },
      {
        labelEs: 'Costo de conseguir un cliente',
        labelEn: 'Customer acquisition cost',
        helpEs: 'Inversión comercial promedio necesaria para incorporar a un nuevo estudiante o institución.',
        helpEn: 'Average outreach cost required to enroll a new student or institution.',
      },
      {
        labelEs: 'Valor aportado por un cliente durante su permanencia',
        labelEn: 'Lifetime value during enrollment',
        helpEs: 'Ingreso acumulado estimado a lo largo del tiempo real que permanece activo cada cliente.',
        helpEn: 'Cumulative value contributed across the actual active retention period.',
      },
    ],
    []
  );

  if (isEmptyAdmin) {
    return (
      <div className="w-full max-w-4xl mx-auto p-6 md:p-8 animate-fade-in">
        <VoyagerRoleStateCard
          variant="empty"
          eyebrow={isEn ? 'ADMINISTRATION' : 'ADMINISTRACIÓN'}
          heading={isEn ? 'Empty workspace' : 'Panel vacío'}
          body={
            isEn
              ? 'No administrative cards are active in this view.'
              : 'No hay tarjetas administrativas activas en esta vista.'
          }
        />
      </div>
    );
  }

  return (
    <div
      data-testid="admin-panel-root"
      data-admin-scope={
        !isAdminAuthenticated
          ? 'unauthorized'
          : isVerifiedGlobalOwner && activePassportRole === 'owner'
          ? 'global-owner'
          : activePassportRole === 'admin'
          ? 'institutional-admin'
          : activePassportRole
      }
      className="flex-1 flex flex-col bg-white h-full overflow-hidden animate-fade-in font-sans text-[#1F1A14] text-left"
    >
      {/* Inline notification bar */}
      {notification && (
        <div className="bg-[var(--role-accent,#0D1E4A)] text-white px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[#E8B931] shrink-0" />
            <span className="truncate">{notification}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="text-white/80 hover:text-white text-xs font-semibold cursor-pointer"
            aria-label={isEn ? 'Close notification' : 'Cerrar aviso'}
          >
            ✕
          </button>
        </div>
      )}

      <div
        id="admin-scroll-container"
        className="flex-1 overflow-y-auto px-4 sm:px-5 pt-2 pb-6 flex flex-col gap-3 min-h-0 scroll-smooth"
      >
        {/* 1. STRICT SERVER-VERIFIED AUTHORIZATION GATE */}
        {!authResolved ? (
          <div className="my-auto py-12 flex flex-col items-center justify-center gap-3 text-center">
            <RefreshCw className="w-6 h-6 text-slate-400 animate-spin" />
            <p className="text-sm font-normal text-slate-600">
              {isEn ? 'Verifying administrative permissions...' : 'Verificando permisos administrativos...'}
            </p>
          </div>
        ) : !isAdminAuthenticated ? (
          <div className="my-auto py-4 max-w-2xl mx-auto w-full">
            <VoyagerRoleStateCard
              variant="unauthorized"
              testId="admin-restricted-portal"
              eyebrow={isEn ? 'RESTRICTED ACCESS' : 'ACCESO RESTRINGIDO'}
              heading={
                isEn
                  ? 'Administrative authorization required'
                  : 'Se requiere autorización administrativa verificada'
              }
              body={
                firebaseUser && !firebaseUser.isAnonymous
                  ? isEn
                    ? 'Your current account does not hold Institutional Administrator or Global Owner authorization on the server. No institutional or global records were loaded.'
                    : 'Tu cuenta actual no tiene autorización de Administrador Institucional ni de Propietario Global verificada en el servidor. No se cargó ningún dato institucional ni global.'
                  : isEn
                  ? 'Sign in with a verified administrator account to access institutional management or global governance.'
                  : 'Inicia sesión con una cuenta administrativa verificada para acceder a la gestión institucional o a la vista global.'
              }
              detail={
                isEn
                  ? 'Privacy protection: Voyager verifies roles on the server before displaying any institutional or global records.'
                  : 'Protección de privacidad: Voyager verifica los roles en el servidor antes de mostrar cualquier registro institucional o global.'
              }
              actionLabel={
                firebaseUser && !firebaseUser.isAnonymous
                  ? isEn
                    ? 'Return to My Profile'
                    : 'Volver a Mi Perfil'
                  : isEn
                  ? 'Sign in with authorized account'
                  : 'Iniciar sesión con cuenta autorizada'
              }
              onAction={() => {
                if (firebaseUser && !firebaseUser.isAnonymous) {
                  onNavigateTab?.('roadmap');
                } else {
                  onOpenAuthModal?.();
                }
              }}
            />
          </div>
        ) : isVerifiedGlobalOwner && activePassportRole === 'owner' ? (
          /* 2. EXCLUSIVE GLOBAL OWNER VIEW (SEPARATE FROM STUDENT & INSTITUTIONAL ADMIN) */
          <div className="max-w-4xl mx-auto w-full flex flex-col gap-3" data-testid="global-owner-view">
            {/* Verified Super Admin Role Switcher */}
            <AdminRoleSwitcherBar selectedLang={selectedLang} />

            {/* Restored Original Interactive Circular Infographics (Global Authorized Scope) */}
            {!hideTopStats && (
              <AdminInfographicsSection
                key={`infographics-global-${identityScopeKey}`}
                selectedLang={selectedLang}
                scope="global"
                studentStats={studentStats}
                loadingData={loadingData}
                onRefresh={loadScopedAdminData}
                onAskVoyager={onAskVoyager}
              />
            )}

            {/* Folder Card 1: Visión general | Economía global */}
            {!hideTopStats && (
              <VoyagerFolderCard
                ariaLabel={isEn ? 'Global summary tabs' : 'Pestañas de panorama global'}
                activeTab={ownerSummaryTab}
                onSelectTab={(id) => setOwnerSummaryTab(id as 'overview' | 'economy')}
                tabs={[
                  {
                    id: 'overview',
                    label: isEn ? 'Global Overview' : 'Visión general',
                    sub: lastUpdatedLabel
                      ? `${isEn ? 'Live' : 'Actualizado'} ${lastUpdatedLabel}`
                      : undefined,
                  },
                  {
                    id: 'economy',
                    label: isEn ? 'Global Economy' : 'Economía global',
                    sub: isEn ? 'On demand' : 'Detalle a demanda',
                  },
                ]}
              >
                {ownerSummaryTab === 'overview' ? (
                  <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-5">
                    <VoyagerHumanBriefCard
                      whatLabel={isEn ? 'What is happening?' : '¿Qué está pasando?'}
                      whatText={
                        loadingData
                          ? isEn
                            ? 'Loading verified global platform counts...'
                            : 'Consultando los registros globales verificados de la plataforma...'
                          : studentStats?.source === 'firestore'
                          ? isEn
                            ? `There are ${studentStats.totalEnrolled} registered user accounts in Firestore, ${globalTeachers.length} configured teacher profiles, and ${globalRequests.length} private lesson requests recorded.`
                            : `Actualmente existen ${studentStats.totalEnrolled} cuentas registradas en Firestore, ${globalTeachers.length} perfiles docentes configurados y ${globalRequests.length} solicitudes de clases privadas registradas.`
                          : isEn
                          ? 'Global user count could not be read from Firestore right now; no estimated or fictional figures are displayed.'
                          : 'No se pudo consultar el conteo global en Firestore en este momento; no se muestran cifras estimadas ni ficticias.'
                      }
                      whyLabel={isEn ? 'Why does this matter?' : '¿Por qué importa?'}
                      whyText={
                        isEn
                          ? 'This global view consolidates only verified server records so strategic decisions rely on real activity rather than sample numbers.'
                          : 'Esta vista global muestra únicamente registros reales verificados para que tus decisiones estratégicas se basen en actividad real y no en cifras de demostración.'
                      }
                      actionLabel={isEn ? 'What can you do now?' : '¿Qué puedes hacer ahora?'}
                      actionHint={
                        onAskVoyager
                          ? isEn
                            ? 'Ask Voyager for a plain-language operational summary based on these verified totals, or inspect governance below.'
                            : 'Puedes pedir a Voyager un resumen operativo claro con base en estos registros reales o revisar la gobernanza abajo.'
                          : isEn
                          ? 'Review governance and access boundaries in the second card below.'
                          : 'Revisa los accesos y el estado del sistema en la segunda tarjeta.'
                      }
                      primaryButtonLabel={
                        onAskVoyager
                          ? isEn
                            ? 'Ask Voyager for summary'
                            : 'Pedir resumen a Voyager'
                          : undefined
                      }
                      onPrimaryAction={
                        onAskVoyager
                          ? () =>
                              onAskVoyager(
                                isEn
                                  ? `Give me a concise, plain-language executive summary for the Global Owner based strictly on these verified counts: ${studentStats?.totalEnrolled ?? 0} registered accounts, ${globalTeachers.length} teacher profiles, and ${globalRequests.length} private lesson requests. Do not invent revenue or missing metrics.`
                                  : `Dame un resumen claro en español sencillo para el Propietario Global usando únicamente estos datos reales verificados: ${studentStats?.totalEnrolled ?? 0} cuentas registradas, ${globalTeachers.length} perfiles docentes y ${globalRequests.length} solicitudes de clases privadas. No inventes ingresos ni métricas no conectadas.`
                              )
                          : undefined
                      }
                    />

                    {/* Essential Measured Counters */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {isEn ? 'Registered accounts' : 'Cuentas registradas'}
                        </div>
                        <div className="text-2xl font-bold text-[#0D1E4A] mt-1 tabular-nums">
                          {studentStats?.source === 'firestore' ? studentStats.totalEnrolled : '—'}
                        </div>
                        <div className="text-xs font-normal text-slate-600 mt-1">
                          {studentStats?.source === 'firestore'
                            ? isEn
                              ? 'Measured in Firestore'
                              : 'Dato real en Firestore'
                            : isEn
                            ? 'Unavailable right now'
                            : 'No disponible ahora'}
                        </div>
                      </div>

                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {isEn ? 'Teacher profiles' : 'Perfiles docentes'}
                        </div>
                        <div className="text-2xl font-bold text-[#0D1E4A] mt-1 tabular-nums">
                          {globalTeachers.length}
                        </div>
                        <div className="text-xs font-normal text-slate-600 mt-1">
                          {isEn ? 'Configured in directory' : 'Configurados en el sistema'}
                        </div>
                      </div>

                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {isEn ? 'Private class requests' : 'Solicitudes de clases'}
                        </div>
                        <div className="text-2xl font-bold text-[#0D1E4A] mt-1 tabular-nums">
                          {globalRequests.length}
                        </div>
                        <div className="text-xs font-normal text-slate-600 mt-1">
                          {isEn ? 'Recorded in Firestore' : 'Registradas en el sistema'}
                        </div>
                      </div>
                    </div>

                    {/* Compact Left-Aligned Donut ONLY when real requests exist */}
                    {ownerRequestSegments.length > 0 && (
                      <VoyagerCompactDonut
                        title={
                          isEn
                            ? 'Private class requests by current status'
                            : 'Estado actual de las solicitudes de clases privadas'
                        }
                        centerValue={globalRequests.length}
                        centerLabel={isEn ? 'requests' : 'solicitudes'}
                        segments={ownerRequestSegments}
                      />
                    )}
                  </div>
                ) : (
                  /* Economía global (details on demand — plain Spanish first, zero invented figures) */
                  <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4">
                    <div>
                      <h3 className="text-base font-bold text-[#0D1E4A]">
                        {isEn
                          ? 'Financial indicators (details on demand)'
                          : 'Indicadores financieros (detalle a demanda)'}
                      </h3>
                      <p className="text-sm font-normal text-slate-600 mt-1 leading-relaxed">
                        {isEn
                          ? 'No verified server-side billing aggregation is connected to this view yet. Rather than showing estimates or demo amounts, each indicator displays its real availability status.'
                          : 'Aún no hay un resumen contable verificado conectado en servidor para esta vista. En lugar de mostrar estimaciones o cifras de demostración, cada indicador refleja su disponibilidad real.'}
                      </p>
                    </div>

                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                      {financialIndicators.map((item) => (
                        <div
                          key={item.labelEn}
                          className="p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#111827]">
                              {isEn ? item.labelEn : item.labelEs}
                            </div>
                            <div className="text-xs font-normal text-slate-600 mt-0.5 leading-relaxed">
                              {isEn ? item.helpEn : item.helpEs}
                            </div>
                          </div>
                          <div className="text-left sm:text-right shrink-0">
                            <div className="text-sm font-semibold text-slate-700 tabular-nums">—</div>
                            <div className="text-[11px] font-normal text-slate-500">
                              {isEn
                                ? 'Pending server billing feed'
                                : 'Pendiente de fuente verificada en servidor'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-normal text-slate-700 leading-relaxed flex items-start gap-2.5">
                      <Lock className="w-4 h-4 text-[#0D1E4A] shrink-0 mt-0.5" />
                      <span>
                        {isEn
                          ? 'Human authorization rule: Voyager never modifies prices, applies unauthorized discounts, or executes financial changes autonomously.'
                          : 'Regla de autorización humana: Voyager nunca modifica precios, otorga descuentos no autorizados ni ejecuta cambios financieros de forma autónoma.'}
                      </span>
                    </div>
                  </div>
                )}
              </VoyagerFolderCard>
            )}

            {/* Folder Card 2: Gobernanza y accesos | Sistema y reinicio */}
            <VoyagerFolderCard
              ariaLabel={isEn ? 'Global governance tabs' : 'Pestañas de gobernanza y sistema'}
              activeTab={ownerOpsTab}
              onSelectTab={(id) => setOwnerOpsTab(id as 'governance' | 'system')}
              tabs={[
                {
                  id: 'governance',
                  label: isEn ? 'Governance & Access' : 'Gobernanza y accesos',
                },
                {
                  id: 'system',
                  label: isEn ? 'Local Workspace Reset' : 'Sistema y reinicio',
                },
              ]}
            >
              {ownerOpsTab === 'governance' ? (
                <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0D1E4A]">
                        <ShieldCheck className="w-4 h-4" />
                        <span>{isEn ? 'Role Boundaries' : 'Separación de roles'}</span>
                      </div>
                      <p className="text-sm font-normal text-slate-700 leading-relaxed">
                        {isEn
                          ? 'Each role sees only its authorized scope: students see their own profile, teachers see assigned students, institutional admins see only their institution, and only the verified Global Owner can switch contexts.'
                          : 'Cada rol accede únicamente a su ámbito autorizado: el estudiante ve solo su perfil, el docente a sus alumnos asignados, el administrador institucional solo a su institución y únicamente el Propietario Global verificado puede cambiar de contexto.'}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0D1E4A]">
                        <Building2 className="w-4 h-4" />
                        <span>{isEn ? 'Multi-institution Directory' : 'Directorio multi-institución'}</span>
                      </div>
                      <p className="text-sm font-normal text-slate-700 leading-relaxed">
                        {isEn
                          ? 'Institutional summary collections are not yet enabled in Firestore rules. Global overview stays strictly scoped to verified existing collections.'
                          : 'La colección consolidada de instituciones aún no está habilitada en las reglas actuales. La vista global se mantiene estrictamente dentro de las colecciones reales ya autorizadas.'}
                      </p>
                    </div>
                  </div>

                  {/* Real Teachers List (if any) */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      {isEn ? 'Configured Teacher Directory' : 'Docentes configurados en el sistema'}
                    </div>
                    {globalTeachers.length === 0 ? (
                      <VoyagerRoleStateCard
                        variant="empty"
                        eyebrow={isEn ? 'TEACHERS' : 'DOCENTES'}
                        heading={
                          isEn ? 'No teacher profiles loaded' : 'Sin perfiles docentes cargados'
                        }
                        body={
                          isEn
                            ? 'No teacher records were returned from Firestore for this view.'
                            : 'No se encontraron registros docentes sincronizados en Firestore.'
                        }
                      />
                    ) : (
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                        {globalTeachers.map((t) => (
                          <div
                            key={t.id}
                            className="p-3.5 bg-white flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <div className="text-sm font-semibold text-[#111827]">{t.name}</div>
                              <div className="text-xs font-normal text-slate-600">
                                {isEn ? t.roleTitleEn : t.roleTitleEs} · {t.email}
                              </div>
                            </div>
                            <div className="text-xs font-normal text-slate-600 tabular-nums">
                              ${t.hourlyRateUsd} USD/{isEn ? 'hr' : 'h'} ·{' '}
                              {t.googleCalendarConnected
                                ? isEn
                                  ? 'Calendar connected'
                                  : 'Calendario conectado'
                                : isEn
                                ? 'Manual schedule'
                                : 'Horario manual'}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Real Private Lesson Requests Summary (if any) */}
                  {globalRequests.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        {isEn ? 'Recent Private Lesson Requests' : 'Solicitudes recientes de clases privadas'}
                      </div>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                        {globalRequests.slice(0, 6).map((req) => (
                          <div
                            key={req.id}
                            className="p-3.5 bg-white flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <div className="text-sm font-semibold text-[#111827]">
                                {req.studentName} → {req.teacherName}
                              </div>
                              <div className="text-xs font-normal text-slate-600">
                                {req.questionnaire?.mission || (isEn ? 'Private English coaching' : 'Clases privadas de inglés')}
                              </div>
                            </div>
                            <div className="text-xs font-medium text-[#0D1E4A]">
                              {PRIVATE_REQUEST_STATUS_LABELS[req.status]?.[isEn ? 'EN' : 'ES'] ||
                                req.status}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quick navigation to existing workspaces */}
                  {onNavigateTab && (
                    <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => onNavigateTab('teachers')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#111827] cursor-pointer"
                      >
                        <span>{isEn ? 'Open Teacher Workspace' : 'Abrir vista Docente'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('roadmap')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#111827] cursor-pointer"
                      >
                        <span>{isEn ? 'Open Student Profile' : 'Abrir Perfil Estudiante'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* Sistema y reinicio (preserved real local reset tools) */
                <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4">
                  <div>
                    <h3 className="text-base font-bold text-[#0D1E4A]">
                      {isEn ? 'Local Browser Workspace Maintenance' : 'Mantenimiento local del navegador'}
                    </h3>
                    <p className="text-sm font-normal text-slate-600 mt-1 leading-relaxed">
                      {isEn
                        ? 'Clears only local browser storage on this device. Cloud accounts, Firestore records, and authentication credentials are never modified.'
                        : 'Limpia únicamente la memoria local de este navegador. Nunca modifica cuentas reales, registros en Firestore ni credenciales.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => handleResetScratch('progress')}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-left transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <div className="text-sm font-semibold text-[#111827] flex items-center gap-2">
                        <RotateCcw className="w-4 h-4 text-[#0D1E4A]" />
                        <span>{isEn ? 'Reset local study progress' : 'Reiniciar progreso local'}</span>
                      </div>
                      <p className="text-xs font-normal text-slate-600 mt-1">
                        {isEn
                          ? 'Clears local civics, streak, and assessment cache.'
                          : 'Borra caché local de cívica, racha y diagnóstico.'}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => handleResetScratch('chat')}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-left transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <div className="text-sm font-semibold text-[#111827] flex items-center gap-2">
                        <RotateCcw className="w-4 h-4 text-[#0D1E4A]" />
                        <span>{isEn ? 'Clear local chat history' : 'Limpiar historial local de chat'}</span>
                      </div>
                      <p className="text-xs font-normal text-slate-600 mt-1">
                        {isEn
                          ? 'Clears local transcript cache on this browser.'
                          : 'Borra transcripciones locales guardadas en este navegador.'}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => handleResetScratch('cache')}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-left transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <div className="text-sm font-semibold text-[#111827] flex items-center gap-2">
                        <RotateCcw className="w-4 h-4 text-[#0D1E4A]" />
                        <span>{isEn ? 'Reset local preferences' : 'Restablecer preferencias locales'}</span>
                      </div>
                      <p className="text-xs font-normal text-slate-600 mt-1">
                        {isEn
                          ? 'Clears saved local presets and device preferences.'
                          : 'Limpia ajustes y preferencias guardadas en este dispositivo.'}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => handleResetScratch('all')}
                      className="p-3.5 rounded-xl border border-red-200 bg-red-50/60 hover:bg-red-50 text-left transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <div className="text-sm font-semibold text-red-900 flex items-center gap-2">
                        <RotateCcw className="w-4 h-4 text-red-800" />
                        <span>{isEn ? 'Reset all local browser caches' : 'Reiniciar toda la caché local'}</span>
                      </div>
                      <p className="text-xs font-normal text-red-800/80 mt-1">
                        {isEn
                          ? 'Resets progress, chat, and local preferences together.'
                          : 'Reinicia progreso, chat y preferencias locales a la vez.'}
                      </p>
                    </button>
                  </div>
                </div>
              )}
            </VoyagerFolderCard>
          </div>
        ) : activePassportRole === 'admin' ? (
          /* 3. INSTITUTIONAL ADMINISTRATOR VIEW (FOREST GREEN #03291B, STRICT SINGLE-INSTITUTION SCOPE) */
          <div
            className="max-w-4xl mx-auto w-full flex flex-col gap-3"
            data-testid="institutional-admin-view"
          >
            {/* Role switcher ONLY when verified Super Admin */}
            {isVerifiedGlobalOwner && <AdminRoleSwitcherBar selectedLang={selectedLang} />}

            {/* Restored Original Interactive Circular Infographics (Strictly Scoped to Assigned Institution) */}
            {!hideTopStats && (
              <AdminInfographicsSection
                key={`infographics-inst-${identityScopeKey}`}
                selectedLang={selectedLang}
                scope="institutional"
                institutionId={serverAuth?.institutionId ?? null}
                studentStats={studentStats}
                loadingData={loadingData}
                onRefresh={loadScopedAdminData}
                onAskVoyager={onAskVoyager}
              />
            )}

            {/* Folder Card 1: Panorama claro | Detalle financiero */}
            {!hideTopStats && (
              <VoyagerFolderCard
                ariaLabel={isEn ? 'Institutional overview tabs' : 'Pestañas de panorama institucional'}
                activeTab={instSummaryTab}
                onSelectTab={(id) => setInstSummaryTab(id as 'overview' | 'financial')}
                tabs={[
                  {
                    id: 'overview',
                    label: isEn ? 'Clear Overview' : 'Panorama claro',
                    sub: lastUpdatedLabel
                      ? `${isEn ? 'Checked' : 'Verificado'} ${lastUpdatedLabel}`
                      : undefined,
                  },
                  {
                    id: 'financial',
                    label: isEn ? 'Financial Details' : 'Detalle financiero',
                    sub: isEn ? 'On demand' : 'A demanda',
                  },
                ]}
              >
                {instSummaryTab === 'overview' ? (
                  <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-5">
                    <VoyagerHumanBriefCard
                      whatLabel={isEn ? 'What is happening?' : '¿Qué está pasando?'}
                      whatText={
                        loadingData
                          ? isEn
                            ? 'Checking scoped institutional records...'
                            : 'Consultando los registros asignados a tu institución...'
                          : studentStats?.source === 'firestore-institutional'
                          ? isEn
                            ? `Your institution currently has ${studentStats.totalEnrolled} verified student account(s) linked under institution ID "${studentStats.institutionId}".`
                            : `Tu institución cuenta actualmente con ${studentStats.totalEnrolled} cuenta(s) de estudiantes vinculadas bajo el identificador "${studentStats.institutionId}".`
                          : !serverAuth?.institutionId
                          ? isEn
                            ? 'This administrator session does not have an institution assigned yet, so no institutional roster or metrics are displayed.'
                            : 'Esta sesión administrativa aún no tiene una institución asignada en servidor, por lo que no se muestran listas ni indicadores institucionales.'
                          : isEn
                          ? `Scoped records for institution "${serverAuth.institutionId}" are currently unavailable under the active Firestore permissions. No global or estimated data is shown.`
                          : `Los registros exclusivos de la institución "${serverAuth.institutionId}" aún no están disponibles bajo las reglas actuales de Firestore. No se muestran datos globales ni estimaciones.`
                      }
                      whyLabel={isEn ? 'Why?' : '¿Por qué?'}
                      whyText={
                        studentStats?.source === 'firestore-institutional'
                          ? isEn
                            ? 'Every number displayed here comes solely from records tagged with your institution ID to guarantee strict privacy.'
                            : 'Cada dato que ves aquí proviene exclusivamente de registros asociados a tu institución para garantizar privacidad total.'
                          : isEn
                          ? 'Voyager enforces fail-closed institutional isolation: if a scoped institutional source is missing or restricted, the view stays clean instead of pulling global or sample data.'
                          : 'Voyager aplica aislamiento estricto por institución: si la fuente exclusiva de la institución no está asignada o habilitada aún, la vista permanece limpia en lugar de mostrar datos globales o ficticios.'
                      }
                      actionLabel={isEn ? 'What can I do now?' : '¿Qué puedo hacer ahora?'}
                      actionHint={
                        studentStats?.source === 'firestore-institutional'
                          ? isEn
                            ? 'Review your institutional directory tabs below or ask Voyager for a plain-language institutional checklist.'
                            : 'Revisa las pestañas operativas de tu institución abajo o consulta una guía práctica con Voyager.'
                          : isEn
                          ? 'Verify that your account has an assigned institution ID and that institutional collections are configured by the platform owner.'
                          : 'Confirma con el Propietario Global que tu cuenta tenga un identificador de institución asignado y colecciones institucionales habilitadas.'
                      }
                      primaryButtonLabel={
                        onAskVoyager
                          ? isEn
                            ? 'Ask Voyager for guidance'
                            : 'Consultar orientación con Voyager'
                          : undefined
                      }
                      onPrimaryAction={
                        onAskVoyager
                          ? () =>
                              onAskVoyager(
                                isEn
                                  ? `Provide practical, plain-language guidance for an Institutional Administrator managing an English learning program in USA Voyager. Verified institutional student count: ${
                                      studentStats?.source === 'firestore-institutional'
                                        ? studentStats.totalEnrolled
                                        : 'not yet linked'
                                    }. Do not fabricate financial or student data.`
                                  : `Dame orientación práctica en español claro para un Administrador Institucional que coordina un programa de inglés en USA Voyager. Estudiantes verificados en su institución: ${
                                      studentStats?.source === 'firestore-institutional'
                                        ? studentStats.totalEnrolled
                                        : 'aún pendiente de vinculación'
                                    }. No inventes datos financieros ni de estudiantes.`
                              )
                          : undefined
                      }
                    />

                    {/* Essential Institutional Summary Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {isEn ? 'Institutional students' : 'Alumnos de tu institución'}
                        </div>
                        <div className="text-2xl font-bold text-[#03291B] mt-1 tabular-nums">
                          {studentStats?.source === 'firestore-institutional'
                            ? studentStats.totalEnrolled
                            : '—'}
                        </div>
                        <div className="text-xs font-normal text-slate-600 mt-1">
                          {studentStats?.source === 'firestore-institutional'
                            ? isEn
                              ? 'Verified scoped count'
                              : 'Dato verificado de tu institución'
                            : isEn
                            ? 'Pending institutional source'
                            : 'Pendiente de fuente institucional'}
                        </div>
                      </div>

                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {isEn ? 'Institutional teachers' : 'Docentes de tu institución'}
                        </div>
                        <div className="text-2xl font-bold text-[#03291B] mt-1 tabular-nums">—</div>
                        <div className="text-xs font-normal text-slate-600 mt-1">
                          {isEn ? 'Pending scoped directory' : 'Pendiente de directorio por institución'}
                        </div>
                      </div>

                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {isEn ? 'Active classes' : 'Clases activas'}
                        </div>
                        <div className="text-2xl font-bold text-[#03291B] mt-1 tabular-nums">—</div>
                        <div className="text-xs font-normal text-slate-600 mt-1">
                          {isEn ? 'Pending scoped schedule' : 'Pendiente de agenda institucional'}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* Detalle financiero institucional (plain Spanish first, zero invented numbers) */
                  <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4">
                    <div>
                      <h3 className="text-base font-bold text-[#03291B]">
                        {isEn
                          ? 'Institutional financial details (on demand)'
                          : 'Detalle financiero institucional (a demanda)'}
                      </h3>
                      <p className="text-sm font-normal text-slate-600 mt-1 leading-relaxed">
                        {isEn
                          ? 'Plain-language financial indicators for your institution. Actual measured values will appear here once institutional billing feeds are connected on the server.'
                          : 'Indicadores financieros explicados en lenguaje claro para tu institución. Los valores medidos aparecerán aquí cuando la fuente contable institucional esté conectada en el servidor.'}
                      </p>
                    </div>

                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                      {financialIndicators.map((item) => (
                        <div
                          key={item.labelEn}
                          className="p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#111827]">
                              {isEn ? item.labelEn : item.labelEs}
                            </div>
                            <div className="text-xs font-normal text-slate-600 mt-0.5 leading-relaxed">
                              {isEn ? item.helpEn : item.helpEs}
                            </div>
                          </div>
                          <div className="text-left sm:text-right shrink-0">
                            <div className="text-sm font-semibold text-slate-700 tabular-nums">—</div>
                            <div className="text-[11px] font-normal text-slate-500">
                              {isEn ? 'Not available yet' : 'No disponible aún'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </VoyagerFolderCard>
            )}

            {/* Folder Card 2: Docentes | Clases y propuestas | Alumnos */}
            <VoyagerFolderCard
              ariaLabel={isEn ? 'Institutional directory tabs' : 'Pestañas de operación institucional'}
              activeTab={instDirectoryTab}
              onSelectTab={(id) =>
                setInstDirectoryTab(id as 'teachers' | 'classes' | 'students')
              }
              tabs={[
                {
                  id: 'teachers',
                  label: isEn ? 'Teachers' : 'Docentes',
                },
                {
                  id: 'classes',
                  label: isEn ? 'Classes & Proposals' : 'Clases y propuestas',
                },
                {
                  id: 'students',
                  label: isEn ? 'Students' : 'Alumnos',
                },
              ]}
            >
              {instDirectoryTab === 'teachers' && (
                <VoyagerRoleStateCard
                  variant="empty"
                  testId="inst-teachers-empty"
                  eyebrow={isEn ? 'INSTITUTIONAL TEACHERS' : 'DOCENTES DE TU INSTITUCIÓN'}
                  heading={
                    isEn
                      ? 'No institutional teacher directory linked yet'
                      : 'Aún no hay docentes vinculados a tu institución'
                  }
                  body={
                    isEn
                      ? 'To protect privacy across institutions, Voyager does not display global or independent teachers inside an institutional workspace until teachers are explicitly assigned to your institution ID.'
                      : 'Para proteger la privacidad entre instituciones, Voyager no muestra docentes globales ni independientes dentro del panel institucional hasta que existan docentes asignados explícitamente a tu institución.'
                  }
                  detail={
                    serverAuth?.institutionId
                      ? isEn
                        ? `Current scope: ${serverAuth.institutionId}`
                        : `Ámbito verificado actual: ${serverAuth.institutionId}`
                      : isEn
                      ? 'Pending institution assignment on your server profile.'
                      : 'Pendiente de asignación de institución en tu perfil del servidor.'
                  }
                />
              )}

              {instDirectoryTab === 'classes' && (
                <VoyagerRoleStateCard
                  variant="empty"
                  testId="inst-classes-empty"
                  eyebrow={isEn ? 'CLASSES & PROPOSALS' : 'CLASES Y PROPUESTAS'}
                  heading={
                    isEn
                      ? 'No institutional classes scheduled in this view yet'
                      : 'Sin clases institucionales registradas en esta vista'
                  }
                  body={
                    isEn
                      ? 'Institutional class rosters and proposals will appear here once linked to your institution ID in Firestore, without exposing private classes from other organizations.'
                      : 'Las clases y propuestas de tu institución aparecerán aquí en cuanto estén vinculadas por identificador institucional en Firestore, sin exponer sesiones privadas de otras organizaciones.'
                  }
                />
              )}

              {instDirectoryTab === 'students' && (
                <VoyagerRoleStateCard
                  variant="empty"
                  testId="inst-students-empty"
                  eyebrow={isEn ? 'INSTITUTIONAL STUDENTS' : 'ALUMNOS DE TU INSTITUCIÓN'}
                  heading={
                    studentStats?.source === 'firestore-institutional' &&
                    studentStats.totalEnrolled > 0
                      ? isEn
                        ? `${studentStats.totalEnrolled} student(s) counted in your institution`
                        : `${studentStats.totalEnrolled} alumno(s) contabilizados en tu institución`
                      : isEn
                      ? 'No institutional student list available yet'
                      : 'Aún no hay una lista de alumnos disponible para tu institución'
                  }
                  body={
                    studentStats?.source === 'firestore-institutional' &&
                    studentStats.totalEnrolled > 0
                      ? isEn
                        ? 'Summary count is verified. Individual student rows remain hidden here until dedicated institutional roster views and server projections are authorized.'
                        : 'El conteo agregado está verificado. El listado individual de expedientes se mantiene resguardado hasta contar con una vista nominal institucional autorizada.'
                      : isEn
                      ? 'No fictional or cross-institution student records are shown. Students assigned to your institution will appear once linked in Firestore.'
                      : 'No se muestran alumnos ficticios ni de otras instituciones. Los estudiantes vinculados a tu institución aparecerán cuando existan registros asignados en Firestore.'
                  }
                />
              )}
            </VoyagerFolderCard>
          </div>
        ) : (
          /* 4. VERIFIED SUPER ADMIN CURRENTLY IN STUDENT OR TEACHER CONTEXT */
          <div className="max-w-3xl mx-auto w-full flex flex-col gap-5">
            {isVerifiedGlobalOwner && <AdminRoleSwitcherBar selectedLang={selectedLang} />}
            <VoyagerRoleStateCard
              variant="empty"
              eyebrow={
                activePassportRole === 'teacher'
                  ? isEn
                    ? 'ACTIVE CONTEXT: TEACHER'
                    : 'CONTEXTO ACTIVO: DOCENTE'
                  : isEn
                  ? 'ACTIVE CONTEXT: STUDENT'
                  : 'CONTEXTO ACTIVO: ESTUDIANTE'
              }
              heading={
                activePassportRole === 'teacher'
                  ? isEn
                    ? 'You are currently previewing the Teacher context'
                    : 'Actualmente estás en el contexto de Docente'
                  : isEn
                  ? 'You are currently previewing the Student context'
                  : 'Actualmente estás en el contexto de Estudiante'
              }
              body={
                activePassportRole === 'teacher'
                  ? isEn
                    ? 'Open the Teacher workspace to review teacher tools, or switch back to Institutional Admin or Global Owner above.'
                    : 'Abre la vista Docente para usar las herramientas del profesor, o cambia arriba a Admin. Institucional o Propietario Global.'
                  : isEn
                  ? 'Open your Student Profile to review lessons, certificates, and progress, or switch above to Institutional Admin or Global Owner.'
                  : 'Abre el Perfil de Estudiante para revisar lecciones, certificados y progreso, o cambia arriba a Admin. Institucional o Propietario Global.'
              }
              actionLabel={
                activePassportRole === 'teacher'
                  ? isEn
                    ? 'Go to Teacher Workspace'
                    : 'Ir a la vista Docente'
                  : isEn
                  ? 'Go to Student Profile'
                  : 'Ir al Perfil Estudiante'
              }
              onAction={() =>
                onNavigateTab?.(activePassportRole === 'teacher' ? 'teachers' : 'roadmap')
              }
            />
          </div>
        )}
      </div>
    </div>
  );
};
