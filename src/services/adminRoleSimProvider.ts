import { useState, useEffect } from 'react';
import {
  getAuthHeaders,
  getCachedServerAuthContext,
  subscribeServerAuthContext,
  type ServerAuthContext,
} from './firebaseAuth';

export type SimulatedRole = 'admin' | 'institutional_admin' | 'student' | 'teacher' | 'owner';
export type PassportRole = 'student' | 'teacher' | 'admin' | 'owner';

const LEGACY_STORAGE_KEY = 'voyager_admin_simulated_role';
const SESSION_STORAGE_KEY = 'voyager_active_role_context_v2';

/**
 * Exact approved Passport primary background colors by organizational role.
 * Never redefine or modify these approved hex values (mirrors src/index.css).
 */
export const APPROVED_PASSPORT_ROLE_HEX: Record<PassportRole, string> = {
  student: '#0D1E4A',
  teacher: '#2C0C14',
  admin: '#03291B',
  owner: '#0D1E4A',
};

export interface SimulatedRoleMeta {
  id: SimulatedRole;
  passportRole: PassportRole;
  labelEn: string;
  labelEs: string;
  icon: string;
  descriptionEn: string;
  descriptionEs: string;
  badgeEn: string;
  badgeEs: string;
  defaultTab: 'roadmap' | 'teachers' | 'admin';
  defaultHash: string;
}

export const SIMULATED_ROLES: Record<SimulatedRole, SimulatedRoleMeta> = {
  student: {
    id: 'student',
    passportRole: 'student',
    labelEn: 'Student',
    labelEs: 'Estudiante',
    icon: '🎓',
    descriptionEn: 'Student experience (My Profile, lessons, progress, and practice)',
    descriptionEs: 'Experiencia de Estudiante (Mi Perfil, lecciones, progreso y práctica)',
    badgeEn: 'STUDENT',
    badgeEs: 'ESTUDIANTE',
    defaultTab: 'roadmap',
    defaultHash: '#/roadmap',
  },
  teacher: {
    id: 'teacher',
    passportRole: 'teacher',
    labelEn: 'Teacher',
    labelEs: 'Docente',
    icon: '👩‍🏫',
    descriptionEn: 'Teacher experience (student diagnostics, coaching, and class insights)',
    descriptionEs: 'Experiencia de Docente (diagnósticos, acompañamiento y seguimiento de alumnos)',
    badgeEn: 'TEACHER',
    badgeEs: 'DOCENTE',
    defaultTab: 'teachers',
    defaultHash: '#/teachers',
  },
  admin: {
    id: 'admin',
    passportRole: 'admin',
    labelEn: 'Institutional Admin',
    labelEs: 'Admin. Institucional',
    icon: '🛡️',
    descriptionEn: 'Institutional Administrator experience (single-institution scope)',
    descriptionEs: 'Experiencia de Administrador Institucional (ámbito de una sola institución)',
    badgeEn: 'INSTITUTIONAL ADMIN',
    badgeEs: 'ADMIN. INSTITUCIONAL',
    defaultTab: 'admin',
    defaultHash: '#/admin',
  },
  institutional_admin: {
    id: 'institutional_admin',
    passportRole: 'admin',
    labelEn: 'Institutional Admin',
    labelEs: 'Admin. Institucional',
    icon: '🏛️',
    descriptionEn: 'Institutional Administrator experience (single-institution scope)',
    descriptionEs: 'Experiencia de Administrador Institucional (ámbito de una sola institución)',
    badgeEn: 'INSTITUTIONAL ADMIN',
    badgeEs: 'ADMIN. INSTITUCIONAL',
    defaultTab: 'admin',
    defaultHash: '#/admin',
  },
  owner: {
    id: 'owner',
    passportRole: 'owner',
    labelEn: 'Global Owner',
    labelEs: 'Propietario Global',
    icon: '🧭',
    descriptionEn: 'Exclusive Global Owner experience (separate consolidated global view)',
    descriptionEs: 'Experiencia exclusiva del Propietario Global (vista global consolidada separada)',
    badgeEn: 'GLOBAL OWNER',
    badgeEs: 'PROPIETARIO GLOBAL',
    defaultTab: 'admin',
    defaultHash: '#/admin',
  },
};

export interface RoleExperienceSpec {
  passportRole: PassportRole;
  defaultTab: 'roadmap' | 'teachers' | 'admin';
  defaultHash: string;
  roleLabel: string;
  greetingSpeech: string;
  systemContextPrompt: string;
  contextDomain: 'PLATFORM_GUIDE' | 'TEACHER_BRIEFING' | 'ADMIN_BI';
}

/**
 * Resolves any active role or server role string to one of the 4 approved
 * passport contexts: Student (Blue), Teacher (Burgundy), Institutional Admin (Forest Green),
 * or separate Global Owner (Dark Navy — strictly server-verified SUPER_ADMIN only).
 * Completely independent of membership tiers (Tourist, Resident, Citizen).
 */
export function resolvePassportRole(role?: SimulatedRole | string | null): PassportRole {
  const normalized = String(role || '').trim().toLowerCase();
  if (normalized === 'teacher') return 'teacher';
  if (normalized === 'admin' || normalized === 'institutional_admin') return 'admin';
  if (normalized === 'owner' || normalized === 'super_admin') {
    return isVerifiedSuperAdminSession() ? 'owner' : 'student';
  }
  return 'student';
}

export function resolveOrganizationalRoleFromServerAuth(ctx: ServerAuthContext | null): PassportRole {
  if (!ctx?.authenticated) return 'student';
  // Owner / Super Administrator defaults to Student experience until explicitly switching context
  if (ctx.isSuperAdmin || ctx.role === 'SUPER_ADMIN') return 'student';
  if (ctx.role === 'TEACHER' || ctx.isTeacher) return 'teacher';
  if (ctx.role === 'INSTITUTIONAL_ADMIN' || ctx.role === 'ADMIN' || ctx.isAdmin) return 'admin';
  return 'student';
}

export function resolveRoleExperience(
  role: SimulatedRole | PassportRole,
  selectedLang: 'EN' | 'ES',
  rawFirstName?: string
): RoleExperienceSpec {
  const passportRole = resolvePassportRole(role);
  const cleanFirst = (rawFirstName || '')
    .replace(/\s*\(.*?\)/g, '')
    .trim()
    .split(/\s+/)[0];
  const displayFirst =
    cleanFirst && !['guest', 'invitado', 'learner', 'estudiante'].includes(cleanFirst.toLowerCase())
      ? cleanFirst
      : '';
  const namePrefixEn = displayFirst ? `, ${displayFirst}` : '';
  const namePrefixEs = displayFirst ? `, ${displayFirst}` : '';

  if (passportRole === 'teacher') {
    const greetingSpeech =
      selectedLang === 'EN'
        ? `Hello${namePrefixEn}! You are now in the Teacher experience. Here you can review student progress, coordinate classes, and prepare targeted instruction. How can I assist you today?`
        : `¡Hola${namePrefixEs}! Ahora estás en la experiencia de Docente. Aquí puedes revisar el avance de tus estudiantes, coordinar clases y preparar cada sesión con mayor enfoque. ¿Cómo puedo apoyarte hoy?`;
    return {
      passportRole: 'teacher',
      defaultTab: 'teachers',
      defaultHash: '#/teachers',
      roleLabel: selectedLang === 'EN' ? 'Teacher' : 'Docente',
      greetingSpeech,
      contextDomain: 'TEACHER_BRIEFING',
      systemContextPrompt:
        selectedLang === 'EN'
          ? `[SYSTEM INSTRUCTION — TEACHER EXPERIENCE ACTIVE: The user is now operating in the Teacher role context. Support them as an instructional ally for student diagnostics, coaching, class preparation, and academic tracking. Keep your Voyager voice and persona. Speak aloud clearly: "${greetingSpeech}"]`
          : `[INSTRUCCIÓN DE SISTEMA — EXPERIENCIA DE DOCENTE ACTIVA: El usuario está operando en el contexto de rol Docente. Apóyalo como aliado pedagógico para diagnósticos de estudiantes, clases personalizadas y seguimiento académico. Mantén tu voz y personalidad de Voyager. Di en voz alta con claridad: "${greetingSpeech}"]`,
    };
  }

  if (passportRole === 'admin') {
    const greetingSpeech =
      selectedLang === 'EN'
        ? `Hello${namePrefixEn}! You are now in the Administrator experience. I am ready to help you review platform metrics, student and teacher operations, and administrative reports. What would you like to focus on?`
        : `¡Hola${namePrefixEs}! Ahora estás en la experiencia de Administrador. Estoy listo para ayudarte a revisar métricas de la plataforma, la operación de estudiantes y docentes, y los reportes administrativos. ¿En qué deseas enfocarte?`;
    return {
      passportRole: 'admin',
      defaultTab: 'admin',
      defaultHash: '#/admin',
      roleLabel: selectedLang === 'EN' ? 'Administrator' : 'Administrador',
      greetingSpeech,
      contextDomain: 'ADMIN_BI',
      systemContextPrompt:
        selectedLang === 'EN'
          ? `[SYSTEM INSTRUCTION — ADMINISTRATOR EXPERIENCE ACTIVE: The user is now operating in the Administrator role context. Assist with platform metrics, academic operations, student/teacher coordination, and administrative oversight concisely and accurately. Keep your Voyager voice and persona. Speak aloud clearly: "${greetingSpeech}"]`
          : `[INSTRUCCIÓN DE SISTEMA — EXPERIENCIA DE ADMINISTRADOR ACTIVA: El usuario está operando en el contexto de rol Administrador. Asiste con métricas de la plataforma, operaciones académicas, coordinación de estudiantes y docentes, y supervisión administrativa de forma clara y concisa. Mantén tu voz y personalidad de Voyager. Di en voz alta con claridad: "${greetingSpeech}"]`,
    };
  }

  if (passportRole === 'owner') {
    const greetingSpeech =
      selectedLang === 'EN'
        ? `Hello${namePrefixEn}! You are now in the Global Owner experience. Here you can review consolidated platform operations and governance separately from institutional roles.`
        : `¡Hola${namePrefixEs}! Ahora estás en la experiencia exclusiva de Propietario Global. Aquí puedes revisar el panorama consolidado y la gobernanza de forma separada a los roles institucionales.`;
    return {
      passportRole: 'owner',
      defaultTab: 'admin',
      defaultHash: '#/admin',
      roleLabel: selectedLang === 'EN' ? 'Global Owner' : 'Propietario Global',
      greetingSpeech,
      contextDomain: 'ADMIN_BI',
      systemContextPrompt:
        selectedLang === 'EN'
          ? `[SYSTEM INSTRUCTION — GLOBAL OWNER EXPERIENCE ACTIVE: The verified Owner is operating in the exclusive Global Owner view. Keep your Voyager voice and persona. Speak aloud clearly: "${greetingSpeech}"]`
          : `[INSTRUCCIÓN DE SISTEMA — EXPERIENCIA DE PROPIETARIO GLOBAL ACTIVA: El Propietario verificado opera en la vista global exclusiva. Mantén tu voz y personalidad de Voyager. Di en voz alta con claridad: "${greetingSpeech}"]`,
    };
  }

  const greetingSpeech =
    selectedLang === 'EN'
      ? `Hello${namePrefixEn}! You are now in the Student experience. Here is your profile, learning progress, lessons, and practice tools. How would you like to practice today?`
      : `¡Hola${namePrefixEs}! Ahora estás en la experiencia de Estudiante. Aquí tienes tu perfil, tu progreso, tus lecciones y tus herramientas de práctica. ¿Cómo te gustaría practicar hoy?`;
  return {
    passportRole: 'student',
    defaultTab: 'roadmap',
    defaultHash: '#/roadmap',
    roleLabel: selectedLang === 'EN' ? 'Student' : 'Estudiante',
    greetingSpeech,
    contextDomain: 'PLATFORM_GUIDE',
    systemContextPrompt:
      selectedLang === 'EN'
        ? `[SYSTEM INSTRUCTION — STUDENT EXPERIENCE ACTIVE: The user is now operating in the Student role context. Welcome them warmly to their Student Profile and learning workspace without starting unsolicited exercises. Keep your Voyager voice and persona. Speak aloud clearly: "${greetingSpeech}"]`
        : `[INSTRUCCIÓN DE SISTEMA — EXPERIENCIA DE ESTUDIANTE ACTIVA: El usuario está operando en el contexto de rol Estudiante. Dale una bienvenida cordial a su Perfil de Estudiante y espacio de aprendizaje sin iniciar ejercicios no solicitados. Mantén tu voz y personalidad de Voyager. Di en voz alta con claridad: "${greetingSpeech}"]`,
  };
}

function mapSimulatedRoleToServerContext(
  role: SimulatedRole
): 'SUPER_ADMIN' | 'INSTITUTIONAL_ADMIN' | 'TEACHER' | 'STUDENT' {
  if (role === 'student') return 'STUDENT';
  if (role === 'teacher') return 'TEACHER';
  if (role === 'admin' || role === 'institutional_admin') return 'INSTITUTIONAL_ADMIN';
  return 'SUPER_ADMIN';
}

function isVerifiedSuperAdminSession(): boolean {
  const ctx = getCachedServerAuthContext();
  return Boolean(ctx?.authenticated && ctx.isSuperAdmin && ctx.role === 'SUPER_ADMIN');
}

class AdminRoleSimManager {
  // Federico (Owner & Super Administrator) defaults to the Student experience and Blue passport.
  private role: SimulatedRole = 'student';
  private listeners: Set<(role: SimulatedRole) => void> = new Set();

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        // Clear legacy localStorage key that previously defaulted Super Admin to 'admin'
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      try {
        const saved = sessionStorage.getItem(SESSION_STORAGE_KEY) as SimulatedRole | null;
        if (
          saved === 'student' ||
          saved === 'teacher' ||
          saved === 'admin' ||
          saved === 'institutional_admin' ||
          saved === 'owner'
        ) {
          this.role = saved;
        }
      } catch (e) {
        console.warn('AdminRoleSimProvider: Error reading from sessionStorage', e);
      }

      // Phase 3.1: Synchronize role context when server auth changes without altering underlying authorization.
      subscribeServerAuthContext((ctx) => {
        const verifiedSuper = Boolean(ctx?.authenticated && ctx.isSuperAdmin && ctx.role === 'SUPER_ADMIN');
        if (!verifiedSuper) {
          const nonSuperRole = resolveOrganizationalRoleFromServerAuth(ctx);
          if (this.role !== nonSuperRole) {
            this.role = nonSuperRole;
          }
          try {
            sessionStorage.removeItem(SESSION_STORAGE_KEY);
          } catch {
            // ignore storage error
          }
          this.notify();
        } else {
          // Notify subscribers so Super Admin immediately gets their active role (default 'student')
          this.notify();
        }
      });
    }
  }

  canSwitchRoles(): boolean {
    return isVerifiedSuperAdminSession();
  }

  getRole(): SimulatedRole {
    // Phase 3.1 fail-closed: non-Super-Admin sessions strictly receive their server-verified organizational role
    if (!isVerifiedSuperAdminSession()) {
      return resolveOrganizationalRoleFromServerAuth(getCachedServerAuthContext());
    }
    return this.role;
  }

  getPassportRole(): PassportRole {
    return resolvePassportRole(this.getRole());
  }

  resetToDefault(): void {
    const ctx = getCachedServerAuthContext();
    const defaultRole: SimulatedRole = isVerifiedSuperAdminSession()
      ? 'student'
      : resolveOrganizationalRoleFromServerAuth(ctx);
    this.role = defaultRole;
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    this.notify();
  }

  setRole(newRole: SimulatedRole): boolean {
    // Phase 3.1: ONLY server-verified SUPER_ADMIN may switch role contexts
    if (!isVerifiedSuperAdminSession()) {
      console.warn('AdminRoleSimProvider: Blocked role-context switch (SUPER_ADMIN required).');
      return false;
    }

    const normalizedRole: SimulatedRole =
      newRole === 'institutional_admin' ? 'admin' : newRole;

    this.role = normalizedRole;
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(SESSION_STORAGE_KEY, normalizedRole);
      } catch (e) {
        console.warn('AdminRoleSimProvider: Error writing to sessionStorage', e);
      }

      // Notify server audit endpoint asynchronously (best-effort audit trail)
      void getAuthHeaders({ 'Content-Type': 'application/json' })
        .then((headers) =>
          fetch('/api/auth/role-context', {
            method: 'POST',
            headers,
            body: JSON.stringify({ roleContext: mapSimulatedRoleToServerContext(normalizedRole) }),
          })
        )
        .catch(() => {
          // non-blocking audit telemetry
        });
    }
    this.notify();
    return true;
  }

  isSimulating(): boolean {
    return isVerifiedSuperAdminSession() && this.role !== 'admin';
  }

  subscribe(listener: (role: SimulatedRole) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const current = this.getRole();
    this.listeners.forEach(fn => fn(current));
  }
}

export const AdminRoleSimProvider = new AdminRoleSimManager();

export function useAdminRoleSim(): [SimulatedRole, (role: SimulatedRole) => boolean] {
  const [role, setRoleState] = useState<SimulatedRole>(() => AdminRoleSimProvider.getRole());

  useEffect(() => {
    const unsubscribe = AdminRoleSimProvider.subscribe((newRole) => {
      setRoleState(newRole);
    });
    return unsubscribe;
  }, []);

  const changeRole = (newRole: SimulatedRole): boolean => {
    return AdminRoleSimProvider.setRole(newRole);
  };

  return [role, changeRole];
}
