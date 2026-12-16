/**
 * Commercial Negotiation, Academic Planning, Schedule Coordination & Teacher Handoff Service
 *
 * Powers:
 *  - Live «Requisitos y acuerdos» conversation bubble under ActivityCalendar
 *  - Google Calendar real availability verification (with clearly labeled Demo simulation fallback)
 *  - Schedule conflict resolution (same teacher alternatives, other teachers, compatible group classes,
 *    and non-destructive reorganization requests)
 *  - Free 15-minute introductory teacher consultations & assisted-sale handoffs
 *  - Full «Empieza» activation pipeline (agreements, study plan, calendar population, notifications, student record)
 *  - Teacher Portal commercial opportunity tracking & live proposal editing
 */

import { doc, setDoc } from 'firebase/firestore';
import { auth, db, getAuthHeaders, handleFirestoreError, OperationType } from './firebaseAuth';
import {
  BillingCycle,
  calculateCustomMembershipPrice,
  calculatePartialSaleAutonomousBreakdown,
  CustomMembershipPriceBreakdown,
  CustomMembershipSelection,
  DEFAULT_CUSTOM_MEMBERSHIP_SELECTION,
  sanitizeCustomMembershipSelection,
} from '../config/membershipPricingConfig';
import {
  confirmCustomMembershipDemo,
  CustomMembershipUpdateDetail,
  readCustomMembershipDraft,
  resetCustomMembershipDraft,
  saveCustomMembershipDraft,
  saveDemoMembershipOnBackend,
} from './customMembershipStore';
import {
  ALEJANDRA_TEACHER_ID,
  getPrivateLessonRequests,
  getTeacherProfileById,
  getTeacherProfiles,
  TeacherProfileConfig,
} from './privateLessonsService';
import {
  buildIsoFromDateAndTime,
  CalendarBusyInterval,
  evaluateProposedSessionsAvailability,
  fetchTeacherFreeBusy,
  isGoogleCalendarConnected,
} from './googleCalendarService';
import {
  clearTemporaryCommercialEcosystemEvent,
  emitVoyagerEcosystemEvent,
  getStoredStudentAccount,
} from './voyagerSystemContext';
import { studyPlanEngine } from '../domain/StudyPlanEngine';
import {
  applyVoiceAvailabilityToLocalStorage,
  StudentScheduleWindow,
  VOYAGER_VOICE_AVAILABILITY_EVENT,
  VoiceAvailabilityUpdatePayload,
} from '../domain/WeeklyTimeManagement';

export type CommercialScheduleStatus =
  | 'confirmed' // Green #059669
  | 'pending_confirmation' // Yellow #D97706
  | 'conflict_attention'; // Red #DC2626

export type CommercialClosingMode =
  | 'full_sale' // Venta completa
  | 'partial_sale' // Venta parcial (autonomous active, human classes pending)
  | 'assisted_sale'; // Venta asistida (transferred to human teacher)

export type CommercialOpportunityOutcome =
  | 'negotiating'
  | 'intro_scheduled'
  | 'assisted_handoff'
  | 'partial_sale'
  | 'full_sale'
  | 'follow_up_paused'
  | 'closed_no_purchase';

export type AvailabilitySourceMode = 'google_calendar_live' | 'demo_simulation';

export interface CommercialScheduleItem {
  id: string;
  kind: 'autonomous_voyager' | 'group_teacher' | 'private_teacher' | 'intro_consultation';
  title: string;
  teacherId?: string;
  teacherName?: string;
  dayOfWeek?: number; // 0-6
  dateKey: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  durationMinutes: number;
  recurrence: 'once' | 'weekly';
  recurringWeeksChecked?: number;
  status: CommercialScheduleStatus;
  statusReason?: string;
  availabilitySource: AvailabilitySourceMode;
  authorizedForDirectBooking?: boolean;
}

export interface ScheduleReorganizationRequest {
  id: string;
  requestedDayLabel: string;
  requestedDateKey?: string;
  requestedTime: string;
  teacherId: string;
  teacherName: string;
  reason: string;
  status: 'pending_teacher_review' | 'alternative_proposed' | 'resolved' | 'declined';
  alternativesSuggested: string[];
  neverModifyWithoutConsent: true;
  createdAt: string;
  teacherNote?: string;
}

export interface IntroConsultationRecord {
  id: string;
  teacherId: string;
  teacherName: string;
  dateKey: string;
  startTime: string;
  durationMinutes: 15;
  status: CommercialScheduleStatus;
  availabilitySource: AvailabilitySourceMode;
  notes?: string;
  createdAt: string;
  outcome?: 'scheduled' | 'completed_converted' | 'completed_follow_up' | 'rescheduled' | 'cancelled';
}

export type ProposalStatus = 'draft' | 'saved_pending_approval' | 'accepted';

export type ProposalApproverRole = 'parent_guardian' | 'boss_company' | 'partner_spouse' | 'other';

export interface ProposalApprovalContext {
  requiresApproval: boolean;
  approverRole: ProposalApproverRole;
  approverNote?: string;
  savedAt: string;
}

export interface FollowUpConsentPreferences {
  authorized: boolean;
  preferredChannel?: 'in_app' | 'email' | 'whatsapp' | 'none';
  preferredTiming?: string;
  declinedFurtherContact?: boolean;
  reminderEmailAuthorized?: boolean;
  freeAcademicMaterialAuthorized?: boolean;
  contactEmail?: string;
}

export interface TeacherWeeklySlotPreview {
  id: string;
  dayOfWeek: number; // 1=Mon .. 6=Sat
  dayShortEs: string;
  dayShortEn: string;
  dayLabelEs: string;
  dayLabelEn: string;
  dateKey: string;
  startTime: string;
  endTime: string;
  teacherId: string;
  teacherName: string;
  kind: 'private_teacher' | 'group_teacher';
  status: 'available' | 'busy_conflict' | 'confirmed' | 'pending_confirmation';
  noteEs?: string;
  noteEn?: string;
}

export interface CommercialRequirementsAgreements {
  id: string;
  proposalFolio?: string;
  proposalIssuedAt?: string;
  proposalStatus?: ProposalStatus;
  approvalContext?: ProposalApprovalContext | null;
  studentId: string;
  studentName: string;
  studentEmail: string;
  // 13 Structured Requirements & Agreements Fields
  studentObjectives: string;
  personalInterests: string[];
  professionalInterests: string[];
  budgetText: string;
  budgetMonthlyUsd?: number | null;
  membershipModality: BillingCycle;
  selectedServices: CustomMembershipSelection;
  availableDays: string[];
  availableTimeWindows: string;
  teacherPreferences: string;
  classFormatPreference: 'group' | 'private' | 'both' | 'autonomous_only' | 'undecided';
  personalizedLessonsFocus: string[];
  negotiatedBenefitsSummary: string[];
  agreedSchedules: CommercialScheduleItem[];
  specialRequests: ScheduleReorganizationRequest[];
  pendingConfirmations: string[];
  pendingObjections: string[];
  introConsultation?: IntroConsultationRecord | null;
  closingMode: CommercialClosingMode;
  refundPolicyAcceptedForUnconfirmed: boolean;
  followUpConsent: FollowUpConsentPreferences;
  availabilitySource: AvailabilitySourceMode;
  isDemoSimulation: boolean;
  lastConfirmationId?: string;
  activatedAt?: string;
  updatedBy: 'voyager' | 'teacher' | 'student' | 'system';
  updatedAt: string;
}

export interface CommercialNotificationItem {
  id: string;
  recipient: 'teacher' | 'student';
  title: string;
  message: string;
  severity: CommercialScheduleStatus;
  isDemoSimulation: boolean;
  createdAt: string;
  read: boolean;
  opportunityId?: string;
}

export interface CommercialOpportunityRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  teacherId: string;
  teacherName: string;
  outcome: CommercialOpportunityOutcome;
  closingMode: CommercialClosingMode;
  handoffReason?: string;
  agreements: CommercialRequirementsAgreements;
  proposalSnapshot: CustomMembershipSelection;
  pricingBreakdown: CustomMembershipPriceBreakdown;
  teacherNotes?: string;
  notifications: CommercialNotificationItem[];
  createdAt: string;
  updatedAt: string;
  isDemo: true;
}

export interface CompatibleGroupClassSlot {
  id: string;
  titleEn: string;
  titleEs: string;
  dayOfWeek: number; // 0-6
  dayLabelEs: string;
  dayLabelEn: string;
  startTime: string;
  durationMinutes: number;
  teacherId: string;
  teacherName: string;
  seatsOpen: number;
  isDemoCatalog: true;
}

export const DEMO_COMPATIBLE_GROUP_CLASSES: CompatibleGroupClassSlot[] = [
  {
    id: 'grp-tue-18',
    titleEn: 'Conversation & Real-Life Fluency Group',
    titleEs: 'Grupo de Conversación y Fluidez Real',
    dayOfWeek: 2,
    dayLabelEs: 'Martes',
    dayLabelEn: 'Tuesday',
    startTime: '18:00',
    durationMinutes: 60,
    teacherId: ALEJANDRA_TEACHER_ID,
    teacherName: 'Alejandra François',
    seatsOpen: 3,
    isDemoCatalog: true,
  },
  {
    id: 'grp-thu-19',
    titleEn: 'Work & Professional English Group',
    titleEs: 'Grupo de Inglés Profesional y Trabajo',
    dayOfWeek: 4,
    dayLabelEs: 'Jueves',
    dayLabelEn: 'Thursday',
    startTime: '19:00',
    durationMinutes: 60,
    teacherId: ALEJANDRA_TEACHER_ID,
    teacherName: 'Alejandra François',
    seatsOpen: 2,
    isDemoCatalog: true,
  },
  {
    id: 'grp-sat-11',
    titleEn: 'Saturday Pronunciation & Culture Circle',
    titleEs: 'Círculo Sabatino de Pronunciación y Cultura',
    dayOfWeek: 6,
    dayLabelEs: 'Sábado',
    dayLabelEn: 'Saturday',
    startTime: '11:00',
    durationMinutes: 60,
    teacherId: ALEJANDRA_TEACHER_ID,
    teacherName: 'Alejandra François',
    seatsOpen: 4,
    isDemoCatalog: true,
  },
];

export const VOYAGER_COMMERCIAL_AGREEMENTS_EVENT = 'voyager:commercial-agreements-updated';
export const VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT = 'voyager:commercial-opportunities-updated';
export const VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT = 'voyager:membership-calculator-reset';

const AGREEMENTS_STORAGE_KEY = 'voyager_commercial_agreements_v1';
export const FINALIZED_AGREEMENTS_STORAGE_KEY = 'voyager_finalized_commercial_agreements_v1';
const OPPORTUNITIES_STORAGE_KEY = 'voyager_commercial_opportunities_v1';
const PERSONAL_TASKS_STORAGE_KEY = 'voyager_student_personal_tasks';

export function readFinalizedCommercialAgreements(): CommercialRequirementsAgreements[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(FINALIZED_AGREEMENTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function archiveFinalizedCommercialAgreement(
  agreement: CommercialRequirementsAgreements
): CommercialRequirementsAgreements[] {
  const existing = readFinalizedCommercialAgreements();
  const key =
    agreement.lastConfirmationId ||
    `${agreement.proposalFolio || agreement.id}-${agreement.activatedAt || agreement.updatedAt}`;
  const filtered = existing.filter((item) => {
    const itemKey =
      item.lastConfirmationId ||
      `${item.proposalFolio || item.id}-${item.activatedAt || item.updatedAt}`;
    return itemKey !== key;
  });
  const next = [{ ...agreement }, ...filtered].slice(0, 25);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(FINALIZED_AGREEMENTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  return next;
}

function cleanText(raw: unknown, maxLen: number = 220): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function cleanStringArray(raw: unknown, maxItems: number = 12, maxLen: number = 100): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const val = cleanText(item, maxLen);
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
    if (out.length >= maxItems) break;
  }
  return out;
}

function formatDateKeyLocal(date: Date): string {
  const yr = date.getFullYear();
  const mo = String(date.getMonth() + 1).padStart(2, '0');
  const dy = String(date.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
}

export function getNextDateKeyForDayOfWeek(dayOfWeek: number, minDaysAhead: number = 1): string {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + minDaysAhead);
  const diff = (dayOfWeek - target.getDay() + 7) % 7;
  target.setDate(target.getDate() + diff);
  return formatDateKeyLocal(target);
}

export function parseDayNameToDayOfWeek(dayName?: string): number | null {
  if (!dayName) return null;
  const s = dayName.trim().toLowerCase();
  if (s.startsWith('dom') || s.startsWith('sun')) return 0;
  if (s.startsWith('lun') || s.startsWith('mon')) return 1;
  if (s.startsWith('mar') || s.startsWith('tue')) return 2;
  if (s.startsWith('mié') || s.startsWith('mie') || s.startsWith('wed')) return 3;
  if (s.startsWith('jue') || s.startsWith('thu')) return 4;
  if (s.startsWith('vie') || s.startsWith('fri')) return 5;
  if (s.startsWith('sáb') || s.startsWith('sab') || s.startsWith('sat')) return 6;
  return null;
}

export function formatNegotiatedBenefitsList(
  selection: CustomMembershipSelection,
  lang: 'EN' | 'ES' = 'ES'
): string[] {
  const breakdown = calculateCustomMembershipPrice(selection);
  const b = breakdown.appliedBonuses;
  const items: string[] = [];
  if (b.bonusVoyagerHours > 0) {
    items.push(
      lang === 'EN'
        ? `+${b.bonusVoyagerHours} complimentary Voyager hr(s)/mo`
        : `+${b.bonusVoyagerHours} h con Voyager de cortesía/mes`
    );
  }
  if (b.bonusPersonalizedLessons > 0) {
    items.push(
      lang === 'EN'
        ? `+${b.bonusPersonalizedLessons} complimentary personalized lesson(s)/mo`
        : `+${b.bonusPersonalizedLessons} lección(es) personalizada(s) de cortesía/mes`
    );
  }
  if (b.bonusGroupTeacherHours > 0) {
    items.push(
      lang === 'EN'
        ? `+${b.bonusGroupTeacherHours} complimentary group teacher hr/mo`
        : `+${b.bonusGroupTeacherHours} h grupal con docente de cortesía/mes`
    );
  }
  if (b.bonusPrivateTeacherHours > 0) {
    items.push(
      lang === 'EN'
        ? `+${b.bonusPrivateTeacherHours} complimentary private teacher hr/mo`
        : `+${b.bonusPrivateTeacherHours} h privada con docente de cortesía/mes`
    );
  }
  if (b.bonusElectives.length > 0) {
    items.push(
      lang === 'EN'
        ? `Electives: ${b.bonusElectives.join(', ')}`
        : `Electivas: ${b.bonusElectives.join(', ')}`
    );
  }
  return items;
}

function createDefaultAgreements(): CommercialRequirementsAgreements {
  const account = getStoredStudentAccount();
  const selection = readCustomMembershipDraft();
  const studentInterestsRaw = typeof account.interests === 'string' ? account.interests : '';
  const initialInterests = studentInterestsRaw
    .split(',')
    .map((s: string) => s.trim())
    .filter(Boolean)
    .slice(0, 6);

  const resolvedStudentId = auth.currentUser?.uid || account.studentId || 'STU-001';
  const folioYear = new Date().getFullYear();
  const numericSeed = Math.abs(
    resolvedStudentId.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 9000, 1042)
  );
  const proposalFolio = `VOY-${folioYear}-${String(1000 + (numericSeed % 9000)).slice(0, 4)}`;

  return {
    id: `agr-${account.studentId || auth.currentUser?.uid || 'guest'}`,
    proposalFolio,
    proposalIssuedAt: new Date().toISOString(),
    proposalStatus: 'draft',
    approvalContext: null,
    studentId: resolvedStudentId,
    studentName: account.name || auth.currentUser?.displayName || 'Estudiante Voyager',
    studentEmail: auth.currentUser?.email || account.email || '',
    studentObjectives: typeof account.goal === 'string' ? account.goal : '',
    personalInterests: initialInterests,
    professionalInterests: typeof account.category === 'string' && account.category ? [account.category] : [],
    budgetText: '',
    budgetMonthlyUsd: null,
    membershipModality: selection.billingCycle,
    selectedServices: selection,
    availableDays: [],
    availableTimeWindows: '',
    teacherPreferences: '',
    classFormatPreference:
      selection.privateTeacherHours > 0 && selection.groupTeacherHours > 0
        ? 'both'
        : selection.privateTeacherHours > 0
          ? 'private'
          : selection.groupTeacherHours > 0
            ? 'group'
            : 'undecided',
    personalizedLessonsFocus: [],
    negotiatedBenefitsSummary: formatNegotiatedBenefitsList(selection, 'ES'),
    agreedSchedules: [],
    specialRequests: [],
    pendingConfirmations: [],
    pendingObjections: [],
    introConsultation: null,
    closingMode: 'full_sale',
    refundPolicyAcceptedForUnconfirmed: false,
    followUpConsent: {
      authorized: true,
      preferredChannel: 'in_app',
      declinedFurtherContact: false,
      reminderEmailAuthorized: false,
      freeAcademicMaterialAuthorized: false,
      contactEmail: auth.currentUser?.email || account.email || '',
    },
    availabilitySource: 'demo_simulation',
    isDemoSimulation: true,
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  };
}

export function readCommercialAgreements(): CommercialRequirementsAgreements {
  if (typeof window === 'undefined') return createDefaultAgreements();
  try {
    const raw = localStorage.getItem(AGREEMENTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const defaults = createDefaultAgreements();
        const draftSelection = readCustomMembershipDraft();
        const cleanSelection = sanitizeCustomMembershipSelection(
          parsed.selectedServices || draftSelection,
          draftSelection
        );
        const merged: CommercialRequirementsAgreements = {
          ...defaults,
          ...parsed,
          studentObjectives:
            typeof parsed.studentObjectives === 'string'
              ? parsed.studentObjectives
              : defaults.studentObjectives,
          personalInterests: Array.isArray(parsed.personalInterests)
            ? cleanStringArray(parsed.personalInterests, 10, 80)
            : defaults.personalInterests,
          professionalInterests: Array.isArray(parsed.professionalInterests)
            ? cleanStringArray(parsed.professionalInterests, 10, 80)
            : defaults.professionalInterests,
          availableDays: Array.isArray(parsed.availableDays)
            ? cleanStringArray(parsed.availableDays, 7, 40)
            : defaults.availableDays,
          personalizedLessonsFocus: Array.isArray(parsed.personalizedLessonsFocus)
            ? cleanStringArray(parsed.personalizedLessonsFocus, 10, 100)
            : defaults.personalizedLessonsFocus,
          agreedSchedules: Array.isArray(parsed.agreedSchedules)
            ? parsed.agreedSchedules
            : defaults.agreedSchedules,
          specialRequests: Array.isArray(parsed.specialRequests)
            ? parsed.specialRequests
            : defaults.specialRequests,
          pendingConfirmations: Array.isArray(parsed.pendingConfirmations)
            ? cleanStringArray(parsed.pendingConfirmations, 12, 160)
            : defaults.pendingConfirmations,
          pendingObjections: Array.isArray(parsed.pendingObjections)
            ? cleanStringArray(parsed.pendingObjections, 10, 180)
            : defaults.pendingObjections,
          followUpConsent:
            parsed.followUpConsent && typeof parsed.followUpConsent === 'object'
              ? { ...defaults.followUpConsent, ...parsed.followUpConsent }
              : defaults.followUpConsent,
          selectedServices: cleanSelection,
          membershipModality: cleanSelection.billingCycle,
          negotiatedBenefitsSummary: formatNegotiatedBenefitsList(cleanSelection, 'ES'),
        };
        return merged;
      }
    }
  } catch {
    // ignore storage parse error
  }
  return createDefaultAgreements();
}

/**
 * Recursively removes keys (and array entries) whose value is `undefined`
 * so payloads sent to Firestore `setDoc()` never trigger
 * `Unsupported field value: undefined`. Preserves `null`, primitives, and Date objects.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (val !== undefined) {
      result[key] = stripUndefinedDeep(val);
    }
  }
  return result as T;
}

export function saveCommercialAgreements(
  patch: Partial<CommercialRequirementsAgreements>,
  options?: { updatedBy?: 'voyager' | 'teacher' | 'student' | 'system'; skipSyncToSelection?: boolean }
): CommercialRequirementsAgreements {
  const current = readCommercialAgreements();
  const nextSelection = patch.selectedServices
    ? sanitizeCustomMembershipSelection(patch.selectedServices, current.selectedServices)
    : patch.membershipModality
      ? sanitizeCustomMembershipSelection(
          { billingCycle: patch.membershipModality },
          current.selectedServices
        )
      : readCustomMembershipDraft();

  const next: CommercialRequirementsAgreements = {
    ...current,
    ...patch,
    studentObjectives:
      patch.studentObjectives !== undefined ? cleanText(patch.studentObjectives, 300) : current.studentObjectives,
    personalInterests:
      patch.personalInterests !== undefined
        ? cleanStringArray(patch.personalInterests, 10, 80)
        : current.personalInterests,
    professionalInterests:
      patch.professionalInterests !== undefined
        ? cleanStringArray(patch.professionalInterests, 10, 80)
        : current.professionalInterests,
    budgetText: patch.budgetText !== undefined ? cleanText(patch.budgetText, 120) : current.budgetText,
    availableDays:
      patch.availableDays !== undefined ? cleanStringArray(patch.availableDays, 7, 40) : current.availableDays,
    availableTimeWindows:
      patch.availableTimeWindows !== undefined
        ? cleanText(patch.availableTimeWindows, 180)
        : current.availableTimeWindows,
    teacherPreferences:
      patch.teacherPreferences !== undefined
        ? cleanText(patch.teacherPreferences, 180)
        : current.teacherPreferences,
    personalizedLessonsFocus:
      patch.personalizedLessonsFocus !== undefined
        ? cleanStringArray(patch.personalizedLessonsFocus, 10, 100)
        : current.personalizedLessonsFocus,
    pendingConfirmations:
      patch.pendingConfirmations !== undefined
        ? cleanStringArray(patch.pendingConfirmations, 12, 160)
        : current.pendingConfirmations,
    pendingObjections:
      patch.pendingObjections !== undefined
        ? cleanStringArray(patch.pendingObjections, 10, 180)
        : current.pendingObjections,
    followUpConsent:
      patch.followUpConsent !== undefined
        ? {
            ...current.followUpConsent,
            ...patch.followUpConsent,
            contactEmail:
              patch.followUpConsent.contactEmail !== undefined
                ? cleanText(patch.followUpConsent.contactEmail, 140)
                : current.followUpConsent.contactEmail,
          }
        : current.followUpConsent,
    proposalFolio: patch.proposalFolio || current.proposalFolio,
    proposalIssuedAt: patch.proposalIssuedAt || current.proposalIssuedAt || new Date().toISOString(),
    proposalStatus: patch.proposalStatus ?? current.proposalStatus ?? 'draft',
    approvalContext:
      patch.approvalContext !== undefined ? patch.approvalContext : current.approvalContext ?? null,
    selectedServices: nextSelection,
    membershipModality: nextSelection.billingCycle,
    negotiatedBenefitsSummary: formatNegotiatedBenefitsList(nextSelection, 'ES'),
    updatedBy: options?.updatedBy || patch.updatedBy || 'voyager',
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(AGREEMENTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }

    if (!options?.skipSyncToSelection && patch.selectedServices) {
      saveCustomMembershipDraft(nextSelection, {
        source: options?.updatedBy === 'student' ? 'user' : 'voyager',
      });
    }

    window.dispatchEvent(
      new CustomEvent<CommercialRequirementsAgreements>(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, {
        detail: next,
      })
    );

    // Sync to authenticated user's Firestore subcollection (covered by existing users/{uid}/{allPaths=**} rule)
    if (auth.currentUser) {
      const uid = auth.currentUser.uid;
      const path = `users/${uid}/commercialAgreements/active`;
      const firestorePayload = stripUndefinedDeep(next);
      const logSyncError = (err: unknown) => {
        try {
          handleFirestoreError(err, OperationType.WRITE, path);
        } catch (logged) {
          console.warn('Saved commercial agreements locally; Firestore sync note:', logged);
        }
      };
      try {
        void setDoc(doc(db, 'users', uid, 'commercialAgreements', 'active'), firestorePayload, {
          merge: true,
        }).catch(logSyncError);
      } catch (err) {
        logSyncError(err);
      }
    }
  }

  return next;
}

/**
 * Returns true whenever there is an unresolved condition (pending approval, pending teacher
 * confirmation, pending objection, unresolved special request, or pending schedule) and the
 * proposal has not yet been formally accepted into an agreement/contract.
 */
export function hasActiveProposalCondition(
  agreements: CommercialRequirementsAgreements
): boolean {
  if (agreements.proposalStatus === 'accepted') return false;
  if (agreements.proposalStatus === 'saved_pending_approval') return true;
  if (agreements.approvalContext?.requiresApproval) return true;

  const hasPendingConfirmation = agreements.pendingConfirmations.some(
    (item) => Boolean(item.trim()) && !/conflicto|conflict/i.test(item)
  );
  if (hasPendingConfirmation) return true;

  const hasPendingObjection = agreements.pendingObjections.some(
    (item) => Boolean(item.trim()) && !/conflicto|conflict/i.test(item)
  );
  if (hasPendingObjection) return true;

  const hasPendingRequest = agreements.specialRequests.some(
    (req) => req.status !== 'resolved' && req.status !== 'declined'
  );
  if (hasPendingRequest) return true;

  const hasPendingSchedule = agreements.agreedSchedules.some(
    (slot) => slot.status === 'pending_confirmation'
  );
  return hasPendingSchedule;
}

/**
 * Transitions a pending Proposal into an accepted Agreement (contract) and resolves
 * pending approval/proposal conditions so the flow can proceed to Payment.
 */
export function acceptCommercialProposal(): CommercialRequirementsAgreements {
  const current = readCommercialAgreements();
  const resolvedSchedules = current.agreedSchedules
    .filter((slot) => slot.status !== 'conflict_attention')
    .map((slot) =>
      slot.status === 'pending_confirmation'
        ? { ...slot, status: 'confirmed' as CommercialScheduleStatus }
        : slot
    );

  const accepted = saveCommercialAgreements(
    {
      proposalStatus: 'accepted',
      approvalContext: null,
      pendingConfirmations: [],
      pendingObjections: [],
      specialRequests: current.specialRequests.map((req) =>
        req.status === 'pending_teacher_review' || req.status === 'alternative_proposed'
          ? { ...req, status: 'resolved' }
          : req
      ),
      agreedSchedules: resolvedSchedules,
    },
    { updatedBy: 'student', skipSyncToSelection: true }
  );
  archiveFinalizedCommercialAgreement(accepted);
  return accepted;
}

export interface MembershipCalculatorResetDetail {
  source: 'manual' | 'voice';
  reason?: string;
  draftDetail: CustomMembershipUpdateDetail;
  agreements: CommercialRequirementsAgreements;
  preservedFinalizedAgreementsCount: number;
  removedTemporaryCalendarTasksCount: number;
  removedPendingOpportunitiesCount: number;
  resetAt: string;
}

/**
 * Single authoritative reset function for the Membership Calculator.
 * Invoked identically by both the manual "Comenzar de cero" button and the
 * conversational voice tool (`reset_membership_calculator`).
 *
 * Clears:
 *  - Temporary schedules and availability selections
 *  - Additional hours, selected paid services, and negotiated complimentary bonuses
 *  - Objections, pending confirmations, reorganization requests, and warning indicators
 *  - Pending negotiations and temporary/unfinalized agreements
 *  - Calculator-specific conversational context caches
 *
 * Strictly preserves:
 *  - User personal profile & identity (`voyager_user_account`, `voyager_student_availability_*`)
 *  - Active confirmed membership & purchased hours (`voyager_custom_membership_confirmed`, `voyager_user_account.customMembership`)
 *  - Saved payment methods (`voyager_saved_payment_method*`) & completed payments / invoices (`voyager_monthly_bills`)
 *  - Finalized agreements (`voyager_finalized_commercial_agreements_v1`, `voyager_user_account.commercialRecord`)
 *  - Finalized commercial opportunities (`full_sale` / `partial_sale`) & personal/finalized calendar tasks
 */
export function resetMembershipCalculator(options?: {
  source?: 'manual' | 'voice';
  reason?: string;
  preserveCurrency?: boolean;
}): MembershipCalculatorResetDetail {
  const source: 'manual' | 'voice' = options?.source === 'voice' ? 'voice' : 'manual';
  const resetAt = new Date().toISOString();

  // 1. Protect any finalized agreement before resetting the working calculator draft
  const previousWorking = readCommercialAgreements();
  const isPreviouslyFinalized =
    previousWorking.proposalStatus === 'accepted' ||
    Boolean(previousWorking.activatedAt) ||
    Boolean(previousWorking.lastConfirmationId);
  if (isPreviouslyFinalized) {
    archiveFinalizedCommercialAgreement(previousWorking);
  }

  const finalizedAgreements = readFinalizedCommercialAgreements();
  const finalizedScheduleIds = new Set<string>();
  for (const agr of finalizedAgreements) {
    for (const slot of agr.agreedSchedules || []) {
      if (slot?.id) finalizedScheduleIds.add(`commercial-${slot.id}`);
    }
  }
  const storedAccount = getStoredStudentAccount();
  const accountRecordSchedules = storedAccount?.commercialRecord?.agreements?.agreedSchedules;
  if (Array.isArray(accountRecordSchedules)) {
    for (const slot of accountRecordSchedules) {
      if (slot?.id) finalizedScheduleIds.add(`commercial-${slot.id}`);
    }
  }

  // 2. Restore calculator draft strictly to $0 Discover Voyager initial values (1 free Voyager hr + diagnostic)
  const draftDetail = resetCustomMembershipDraft({
    source: source === 'voice' ? 'voyager' : 'user',
    preserveCurrency: options?.preserveCurrency === true,
  });

  // 3. Reset working agreements to clean draft (preserving verified personal identity only)
  const {
    lastConfirmationId: _omitLastConfirmationId,
    activatedAt: _omitActivatedAt,
    ...freshBase
  } = createDefaultAgreements();
  const cleanAgreements: CommercialRequirementsAgreements = stripUndefinedDeep({
    ...freshBase,
    proposalStatus: 'draft',
    approvalContext: null,
    budgetText: '',
    budgetMonthlyUsd: null,
    membershipModality: draftDetail.selection.billingCycle,
    selectedServices: draftDetail.selection,
    availableDays: [],
    availableTimeWindows: '',
    teacherPreferences: '',
    classFormatPreference: 'undecided',
    personalizedLessonsFocus: [],
    negotiatedBenefitsSummary: [],
    agreedSchedules: [],
    specialRequests: [],
    pendingConfirmations: [],
    pendingObjections: [],
    introConsultation: null,
    closingMode: 'full_sale',
    refundPolicyAcceptedForUnconfirmed: false,
    updatedBy: source === 'voice' ? 'voyager' : 'student',
    updatedAt: resetAt,
  });

  let removedTemporaryCalendarTasksCount = 0;
  let removedPendingOpportunitiesCount = 0;

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(AGREEMENTS_STORAGE_KEY, JSON.stringify(cleanAgreements));
    } catch {
      // ignore storage quota errors
    }

    // Remove ONLY temporary/unfinalized commercial schedule tasks from personal calendar
    try {
      const rawTasks = localStorage.getItem(PERSONAL_TASKS_STORAGE_KEY);
      if (rawTasks) {
        const parsedTasks = JSON.parse(rawTasks);
        if (Array.isArray(parsedTasks)) {
          const temporaryDraftTaskIds = new Set<string>(
            isPreviouslyFinalized
              ? []
              : (previousWorking.agreedSchedules || [])
                  .filter((slot) => slot?.id)
                  .map((slot) => `commercial-${slot.id}`)
          );
          const preservedTasks = parsedTasks.filter((task: any) => {
            if (!task || typeof task.id !== 'string') return true;
            if (!task.id.startsWith('commercial-')) return true;
            if (finalizedScheduleIds.has(task.id)) return true;
            const isUnconfirmedCommercial =
              task.commercialStatus === 'pending_confirmation' ||
              task.commercialStatus === 'conflict_attention' ||
              temporaryDraftTaskIds.has(task.id);
            if (isUnconfirmedCommercial) {
              removedTemporaryCalendarTasksCount += 1;
              return false;
            }
            return true;
          });
          if (removedTemporaryCalendarTasksCount > 0) {
            localStorage.setItem(PERSONAL_TASKS_STORAGE_KEY, JSON.stringify(preservedTasks));
            window.dispatchEvent(new Event('voyager:personal-tasks-updated'));
            window.dispatchEvent(new Event('voyager_personal_tasks_updated'));
          }
        }
      }
    } catch {
      // ignore task storage errors
    }

    // Remove ONLY temporary/unfinalized negotiation opportunities for the active student
    try {
      const currentOpps = readCommercialOpportunities();
      if (currentOpps.length > 0) {
        const activeStudentId = cleanAgreements.studentId;
        const activeStudentEmail = (cleanAgreements.studentEmail || '').toLowerCase();
        const preservedOpps = currentOpps.filter((opp) => {
          const isSameStudent =
            opp.studentId === activeStudentId ||
            (Boolean(activeStudentEmail) &&
              (opp.studentEmail || '').toLowerCase() === activeStudentEmail);
          const isPendingNegotiation =
            opp.outcome === 'negotiating' ||
            opp.outcome === 'intro_scheduled' ||
            opp.outcome === 'assisted_handoff';
          if (isSameStudent && isPendingNegotiation) {
            removedPendingOpportunitiesCount += 1;
            return false;
          }
          return true;
        });
        if (removedPendingOpportunitiesCount > 0) {
          writeCommercialOpportunities(preservedOpps);
        }
      }
    } catch {
      // ignore opportunity storage errors
    }

    // Clear temporary session-level negotiation UI flags
    try {
      sessionStorage.removeItem('voyager_open_proposal_approval_form');
      sessionStorage.removeItem('voyager_membership_plan_tab_created');
    } catch {
      // ignore sessionStorage errors
    }

    // Clear temporary calculator/negotiation chatter from cached ecosystem event
    clearTemporaryCommercialEcosystemEvent();

    // Sync clean working draft to authenticated user's Firestore doc (never deletes finalized records)
    if (auth.currentUser) {
      const uid = auth.currentUser.uid;
      const path = `users/${uid}/commercialAgreements/active`;
      const firestorePayload = stripUndefinedDeep(cleanAgreements);
      const logSyncError = (err: unknown) => {
        try {
          handleFirestoreError(err, OperationType.WRITE, path);
        } catch (logged) {
          console.warn('Reset commercial agreements locally; Firestore sync note:', logged);
        }
      };
      try {
        void setDoc(doc(db, 'users', uid, 'commercialAgreements', 'active'), firestorePayload, {
          merge: false,
        }).catch(logSyncError);
      } catch (err) {
        logSyncError(err);
      }
    }

    window.dispatchEvent(
      new CustomEvent<CommercialRequirementsAgreements>(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, {
        detail: cleanAgreements,
      })
    );
  }

  const detail: MembershipCalculatorResetDetail = {
    source,
    reason: options?.reason,
    draftDetail,
    agreements: cleanAgreements,
    preservedFinalizedAgreementsCount: finalizedAgreements.length,
    removedTemporaryCalendarTasksCount,
    removedPendingOpportunitiesCount,
    resetAt,
  };

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<MembershipCalculatorResetDetail>(VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT, {
        detail,
      })
    );
  }

  return detail;
}

/**
 * Keeps the Requirements & Agreements bubble automatically synchronized whenever
 * the custom membership calculator changes (from user slider drags or Voyager tool calls).
 */
export function syncSelectionIntoCommercialAgreements(
  selection: CustomMembershipSelection,
  source: 'user' | 'voyager' | 'system' = 'voyager'
): CommercialRequirementsAgreements {
  const current = readCommercialAgreements();
  const derivedFormat: CommercialRequirementsAgreements['classFormatPreference'] =
    selection.privateTeacherHours > 0 && selection.groupTeacherHours > 0
      ? 'both'
      : selection.privateTeacherHours > 0
        ? 'private'
        : selection.groupTeacherHours > 0
          ? 'group'
          : current.classFormatPreference === 'undecided'
            ? 'autonomous_only'
            : current.classFormatPreference;

  return saveCommercialAgreements(
    {
      selectedServices: selection,
      membershipModality: selection.billingCycle,
      classFormatPreference: derivedFormat,
    },
    { updatedBy: source === 'user' ? 'student' : source, skipSyncToSelection: true }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// TEACHER AVAILABILITY, RECURRING CHECK & CONFLICT RESOLUTION
// ─────────────────────────────────────────────────────────────────────────────

export interface ScheduleCoordinationInput {
  sessionKind: 'group_teacher' | 'private_teacher' | 'intro_consultation' | 'autonomous_voyager';
  title?: string;
  teacherId?: string;
  dayOfWeek?: number;
  dayName?: string;
  dateKey?: string;
  startTime: string; // HH:MM
  durationMinutes?: number;
  recurrence?: 'once' | 'weekly';
  recurringWeeks?: number;
  studentCanOnlyAttendThisSlot?: boolean;
  requestReorganizationOnConflict?: boolean;
  notes?: string;
}

export interface ScheduleCoordinationOutcome {
  scheduleItem: CommercialScheduleItem;
  availabilitySource: AvailabilitySourceMode;
  hasConflict: boolean;
  conflictReason?: string;
  alternativeSlotsSameTeacher: string[];
  alternativeTeachers: Array<{ teacherId: string; teacherName: string; sampleSlot: string }>;
  compatibleGroupClasses: CompatibleGroupClassSlot[];
  reorganizationRequest?: ScheduleReorganizationRequest;
  agreements: CommercialRequirementsAgreements;
}

export async function evaluateAndRecordCommercialSchedule(
  input: ScheduleCoordinationInput
): Promise<ScheduleCoordinationOutcome> {
  const teachers = getTeacherProfiles();
  const teacher: TeacherProfileConfig =
    (input.teacherId ? getTeacherProfileById(input.teacherId) : teachers[0]) ||
    getTeacherProfileById(ALEJANDRA_TEACHER_ID);

  const durationMinutes =
    input.sessionKind === 'intro_consultation'
      ? 15
      : Math.max(15, Math.min(180, Math.round(input.durationMinutes || 60)));

  const parsedDow =
    typeof input.dayOfWeek === 'number' && input.dayOfWeek >= 0 && input.dayOfWeek <= 6
      ? input.dayOfWeek
      : parseDayNameToDayOfWeek(input.dayName);

  const dateKey =
    input.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(input.dateKey.trim())
      ? input.dateKey.trim()
      : getNextDateKeyForDayOfWeek(parsedDow !== null ? parsedDow : 2, 2);

  const startTime =
    typeof input.startTime === 'string' && /^\d{1,2}:\d{2}$/.test(input.startTime.trim())
      ? input.startTime.trim().padStart(5, '0')
      : '18:00';

  const recurrence: 'once' | 'weekly' =
    input.sessionKind === 'intro_consultation'
      ? 'once'
      : input.recurrence === 'once'
        ? 'once'
        : 'weekly';

  const recurringWeeks = recurrence === 'weekly' ? Math.max(1, Math.min(8, input.recurringWeeks || 4)) : 1;

  // Autonomous Voyager sessions are always immediately confirmed
  if (input.sessionKind === 'autonomous_voyager') {
    const item: CommercialScheduleItem = {
      id: `sched-voy-${Date.now().toString(36)}`,
      kind: 'autonomous_voyager',
      title: cleanText(input.title, 120) || 'Práctica guiada con Voyager',
      dayOfWeek: parsedDow !== null ? parsedDow : new Date(`${dateKey}T12:00:00`).getDay(),
      dateKey,
      startTime,
      durationMinutes,
      recurrence,
      recurringWeeksChecked: recurringWeeks,
      status: 'confirmed',
      statusReason: 'Sesión autónoma con Voyager confirmada automáticamente.',
      availabilitySource: 'google_calendar_live',
      authorizedForDirectBooking: true,
    };

    const current = readCommercialAgreements();
    const updatedSchedules = [
      ...current.agreedSchedules.filter((s) => !(s.dateKey === item.dateKey && s.startTime === item.startTime && s.kind === item.kind)),
      item,
    ];
    const agreements = saveCommercialAgreements({ agreedSchedules: updatedSchedules }, { updatedBy: 'voyager' });
    upsertCommercialTasksToCalendar([item]);
    return {
      scheduleItem: item,
      availabilitySource: 'google_calendar_live',
      hasConflict: false,
      alternativeSlotsSameTeacher: [],
      alternativeTeachers: [],
      compatibleGroupClasses: [],
      agreements,
    };
  }

  // Check real Google Calendar FreeBusy if connected, else clearly mark Demo Simulation
  let googleBusy: CalendarBusyInterval[] = Array.isArray(teacher.cachedBusyIntervals)
    ? teacher.cachedBusyIntervals
    : [];
  let gcalVerified = Boolean(teacher.googleCalendarConnected && teacher.googleCalendarLastSyncAt);

  try {
    const connected = await isGoogleCalendarConnected();
    if (connected) {
      const now = new Date();
      const horizon = new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000);
      const fb = await fetchTeacherFreeBusy(now.toISOString(), horizon.toISOString());
      if (fb.verified) {
        googleBusy = fb.busyIntervals;
        gcalVerified = true;
      }
    }
  } catch {
    // Fallback cleanly to demo simulation without breaking UX
  }

  const availabilitySource: AvailabilitySourceMode = gcalVerified ? 'google_calendar_live' : 'demo_simulation';

  // Collect existing confirmed Voyager bookings for this teacher
  const existingRequests = getPrivateLessonRequests().filter(
    (r) => r.teacherId === teacher.id && (r.status === 'CONFIRMED' || r.status === 'PENDING_PAYMENT')
  );
  const existingConfirmedSlots: CalendarBusyInterval[] = existingRequests.flatMap((r) =>
    (r.activeProposal?.proposedSessions || []).map((s) => ({ start: s.startISO, end: s.endISO }))
  );

  // In Demo Simulation mode, include a realistic sample busy slot (Monday 19:00–20:00)
  // so conflict resolution and reorganization workflows can be demonstrated cleanly without
  // falsely claiming it comes from live Google Calendar.
  const demoSimulatedBusy: CalendarBusyInterval[] = [];
  if (!gcalVerified) {
    const nextMon = getNextDateKeyForDayOfWeek(1, 0);
    for (let w = 0; w < 4; w++) {
      const base = new Date(`${nextMon}T12:00:00`);
      base.setDate(base.getDate() + w * 7);
      const monKey = formatDateKeyLocal(base);
      demoSimulatedBusy.push({
        start: buildIsoFromDateAndTime(monKey, '19:00'),
        end: buildIsoFromDateAndTime(monKey, '20:00'),
      });
    }
  }

  // Build recurring occurrences to check
  const proposedOccurrences = Array.from({ length: recurringWeeks }, (_, idx) => {
    const dt = new Date(`${dateKey}T12:00:00`);
    dt.setDate(dt.getDate() + idx * 7);
    return {
      id: `occ-${idx + 1}`,
      dateISO: formatDateKeyLocal(dt),
      startTime,
      durationMinutes,
      timeZone: teacher.timeZone || 'America/New_York',
    };
  });

  const evaluation = evaluateProposedSessionsAvailability({
    proposedSessions: proposedOccurrences,
    weeklyAvailability: teacher.weeklyAvailability,
    teacherTimeZone: teacher.timeZone || 'America/New_York',
    existingConfirmedSlots: [...existingConfirmedSlots, ...demoSimulatedBusy],
    googleCalendarBusyIntervals: googleBusy,
    googleCalendarVerified: gcalVerified,
  });

  const hasConflict = evaluation.hasConflicts;
  const conflictReason = evaluation.conflictsSummary[0];
  const isPreAuthorized = Boolean(teacher.autoConfirmAuthorizedSlots) && gcalVerified;

  let status: CommercialScheduleStatus = 'pending_confirmation';
  let statusReason = '';

  if (hasConflict) {
    status = 'conflict_attention';
    statusReason =
      availabilitySource === 'google_calendar_live'
        ? `Conflicto detectado en Google Calendar (${conflictReason || 'horario ocupado'}).`
        : `[Simulación demo] Horario ocupado (${conflictReason || 'conflicto de agenda'}). Requiere alternativa o solicitud de reorganización.`;
  } else if (isPreAuthorized) {
    status = 'confirmed';
    statusReason = 'Confirmado en horario previamente autorizado en Google Calendar del docente.';
  } else {
    status = 'pending_confirmation';
    statusReason =
      availabilitySource === 'google_calendar_live'
        ? 'Disponible en Google Calendar; pendiente de confirmación final del docente.'
        : '[Simulación demo] Horario tentativo disponible; pendiente de confirmación del docente.';
  }

  const alternativeSlotsSameTeacher = evaluation.suggestedAlternatives.map(
    (s) => `${s.dateISO} ${s.startTime} (${teacher.name})`
  );

  // Check other teachers if any
  const alternativeTeachers = teachers
    .filter((t) => t.id !== teacher.id)
    .map((other) => {
      const openDay = other.weeklyAvailability.find((w) => w.enabled);
      return {
        teacherId: other.id,
        teacherName: other.name,
        sampleSlot: openDay ? `${openDay.startTime}–${openDay.endTime}` : 'Horario flexible',
      };
    });

  // Compatible group classes
  const compatibleGroupClasses = DEMO_COMPATIBLE_GROUP_CLASSES.filter((g) => g.seatsOpen > 0);

  const scheduleItem: CommercialScheduleItem = {
    id: `sched-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`,
    kind: input.sessionKind,
    title:
      cleanText(input.title, 120) ||
      (input.sessionKind === 'intro_consultation'
        ? `Consulta introductoria gratuita (15 min) con ${teacher.name}`
        : input.sessionKind === 'group_teacher'
          ? `Clase grupal con ${teacher.name}`
          : `Clase privada con ${teacher.name}`),
    teacherId: teacher.id,
    teacherName: teacher.name,
    dayOfWeek: parsedDow !== null ? parsedDow : new Date(`${dateKey}T12:00:00`).getDay(),
    dateKey,
    startTime,
    durationMinutes,
    recurrence,
    recurringWeeksChecked: recurringWeeks,
    status,
    statusReason,
    availabilitySource,
    authorizedForDirectBooking: isPreAuthorized,
  };

  let reorganizationRequest: ScheduleReorganizationRequest | undefined;
  const current = readCommercialAgreements();
  const nextSpecialRequests = [...current.specialRequests];
  const nextPendingConfirmations = [...current.pendingConfirmations];

  if (hasConflict && (input.studentCanOnlyAttendThisSlot || input.requestReorganizationOnConflict)) {
    reorganizationRequest = {
      id: `reorg-${Date.now().toString(36)}`,
      requestedDayLabel: input.dayName || dateKey,
      requestedDateKey: dateKey,
      requestedTime: startTime,
      teacherId: teacher.id,
      teacherName: teacher.name,
      reason:
        cleanText(input.notes, 200) ||
        `El estudiante solo dispone de ${input.dayName || dateKey} a las ${startTime}. Se solicita evaluar reorganización voluntaria sin modificar clases existentes sin consentimiento.`,
      status: 'pending_teacher_review',
      alternativesSuggested: [
        ...alternativeSlotsSameTeacher.slice(0, 2),
        ...compatibleGroupClasses.slice(0, 1).map((g) => `${g.titleEs} (${g.dayLabelEs} ${g.startTime})`),
      ],
      neverModifyWithoutConsent: true,
      createdAt: new Date().toISOString(),
    };
    nextSpecialRequests.push(reorganizationRequest);
    const pendingMsg = `Solicitud de reorganización de agenda con ${teacher.name} para ${input.dayName || dateKey} ${startTime}`;
    if (!nextPendingConfirmations.includes(pendingMsg)) {
      nextPendingConfirmations.push(pendingMsg);
    }
  } else if (status === 'pending_confirmation') {
    const pendingMsg = `Confirmación docente pendiente: ${scheduleItem.title} (${dateKey} ${startTime})`;
    if (!nextPendingConfirmations.includes(pendingMsg)) {
      nextPendingConfirmations.push(pendingMsg);
    }
  }

  const nextSchedules = [
    ...current.agreedSchedules.filter(
      (s) => !(s.dateKey === scheduleItem.dateKey && s.startTime === scheduleItem.startTime && s.kind === scheduleItem.kind)
    ),
    scheduleItem,
  ];

  // Sync proposed weekday into Membership "Horario disponible" (first) without writing to Calendar yet
  const DAY_LABELS_ES_BY_DOW: Record<number, string> = {
    0: 'Domingo',
    1: 'Lunes',
    2: 'Martes',
    3: 'Miércoles',
    4: 'Jueves',
    5: 'Viernes',
    6: 'Sábado',
  };
  const resolvedDow =
    typeof scheduleItem.dayOfWeek === 'number' && scheduleItem.dayOfWeek >= 0 && scheduleItem.dayOfWeek <= 6
      ? scheduleItem.dayOfWeek
      : null;
  const proposedDayLabel = resolvedDow !== null ? DAY_LABELS_ES_BY_DOW[resolvedDow] : null;
  const mergedAvailableDays = proposedDayLabel
    ? current.availableDays.some((d) => d.trim().toLowerCase() === proposedDayLabel.toLowerCase())
      ? current.availableDays
      : [...current.availableDays, proposedDayLabel]
    : current.availableDays;
  const mergedAvailableTimeWindows =
    current.availableTimeWindows?.trim() || (startTime ? `${startTime}` : '');

  const agreements = saveCommercialAgreements(
    {
      availableDays: mergedAvailableDays,
      availableTimeWindows: mergedAvailableTimeWindows,
      agreedSchedules: nextSchedules,
      specialRequests: nextSpecialRequests,
      pendingConfirmations: nextPendingConfirmations,
      availabilitySource,
      isDemoSimulation: availabilitySource === 'demo_simulation',
      closingMode:
        hasConflict || status === 'pending_confirmation'
          ? current.closingMode === 'assisted_sale'
            ? 'assisted_sale'
            : 'partial_sale'
          : current.closingMode,
    },
    { updatedBy: 'voyager' }
  );

  // IMPORTANT: Do NOT write proposed membership schedules to the student's Calendar during negotiation.
  // Available hours and proposed schedules appear first in Membership ("Horario disponible" & "Acuerdos")
  // and are recorded onto the Calendar ONLY AFTER the membership goes through.

  return {
    scheduleItem,
    availabilitySource,
    hasConflict,
    conflictReason,
    alternativeSlotsSameTeacher,
    alternativeTeachers,
    compatibleGroupClasses,
    reorganizationRequest,
    agreements,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 15-MINUTE INTRO CONSULTATION & ASSISTED TEACHER HANDOFF
// ─────────────────────────────────────────────────────────────────────────────

export interface IntroOrHandoffInput {
  mode: 'intro_consultation_15min' | 'assisted_handoff_only';
  teacherId?: string;
  dateKey?: string;
  dayName?: string;
  startTime?: string;
  handoffReason: string;
  pendingObjections?: string[];
  followUpAuthorized?: boolean;
  preferredChannel?: 'in_app' | 'email' | 'whatsapp' | 'none';
  notes?: string;
}

export async function scheduleIntroConsultationOrHandoff(
  input: IntroOrHandoffInput
): Promise<{
  opportunity: CommercialOpportunityRecord;
  agreements: CommercialRequirementsAgreements;
  introConsultation?: IntroConsultationRecord;
}> {
  const teacher = getTeacherProfileById(input.teacherId || ALEJANDRA_TEACHER_ID);
  const current = readCommercialAgreements();
  let introRecord: IntroConsultationRecord | null = current.introConsultation || null;
  let availabilitySource: AvailabilitySourceMode = current.availabilitySource;

  if (input.mode === 'intro_consultation_15min') {
    const coord = await evaluateAndRecordCommercialSchedule({
      sessionKind: 'intro_consultation',
      title: `Consulta introductoria gratuita (15 min) con ${teacher.name}`,
      teacherId: teacher.id,
      dateKey: input.dateKey,
      dayName: input.dayName,
      startTime: input.startTime || '17:00',
      durationMinutes: 15,
      recurrence: 'once',
      notes: input.notes || input.handoffReason,
    });
    availabilitySource = coord.availabilitySource;
    introRecord = {
      id: `intro-${Date.now().toString(36)}`,
      teacherId: teacher.id,
      teacherName: teacher.name,
      dateKey: coord.scheduleItem.dateKey,
      startTime: coord.scheduleItem.startTime,
      durationMinutes: 15,
      status: coord.scheduleItem.status,
      availabilitySource,
      notes: cleanText(input.notes || input.handoffReason, 220),
      createdAt: new Date().toISOString(),
      outcome: 'scheduled',
    };
  }

  const mergedObjections = cleanStringArray(
    [...current.pendingObjections, ...(input.pendingObjections || [])],
    10,
    180
  );

  const nextPendingConfirmations = [...current.pendingConfirmations];
  if (introRecord && introRecord.status !== 'confirmed') {
    const note = `Consulta gratuita de 15 min con ${teacher.name} (${introRecord.dateKey} ${introRecord.startTime}) pendiente de confirmación`;
    if (!nextPendingConfirmations.includes(note)) nextPendingConfirmations.push(note);
  }

  const updatedAgreements = saveCommercialAgreements(
    {
      introConsultation: introRecord,
      pendingObjections: mergedObjections,
      pendingConfirmations: nextPendingConfirmations,
      closingMode: 'assisted_sale',
      availabilitySource,
      isDemoSimulation: availabilitySource === 'demo_simulation',
      followUpConsent: {
        authorized: input.followUpAuthorized !== false,
        preferredChannel: input.preferredChannel || current.followUpConsent.preferredChannel || 'in_app',
        preferredTiming: current.followUpConsent.preferredTiming,
        declinedFurtherContact: input.followUpAuthorized === false,
      },
    },
    { updatedBy: 'voyager' }
  );

  const selection = readCustomMembershipDraft();
  const breakdown = calculateCustomMembershipPrice(selection);

  const notifications: CommercialNotificationItem[] = [
    {
      id: `notif-t-${Date.now().toString(36)}`,
      recipient: 'teacher',
      title:
        input.mode === 'intro_consultation_15min'
          ? `Nueva consulta gratuita de 15 min — ${updatedAgreements.studentName}`
          : `Transferencia comercial asistida — ${updatedAgreements.studentName}`,
      message: `${cleanText(input.handoffReason, 200)} | Propuesta actual: ${breakdown.formattedPrice} (${selection.billingCycle}).${
        availabilitySource === 'demo_simulation' ? ' [Notificación simulada en modo demo]' : ''
      }`,
      severity: introRecord?.status || 'pending_confirmation',
      isDemoSimulation: true,
      createdAt: new Date().toISOString(),
      read: false,
    },
    {
      id: `notif-s-${Date.now().toString(36)}`,
      recipient: 'student',
      title:
        input.mode === 'intro_consultation_15min'
          ? `Consulta introductoria gratuita con ${teacher.name}`
          : `Seguimiento personal con ${teacher.name}`,
      message:
        introRecord
          ? `Registramos tu cita de 15 min para ${introRecord.dateKey} a las ${introRecord.startTime} y enviamos tus requisitos y acuerdos a ${teacher.name}.`
          : `Compartimos tus requisitos, acuerdos y configuración de calculadora con ${teacher.name} para continuar personalmente.`,
      severity: introRecord?.status || 'pending_confirmation',
      isDemoSimulation: true,
      createdAt: new Date().toISOString(),
      read: false,
    },
  ];

  const opportunity = upsertCommercialOpportunity({
    teacherId: teacher.id,
    teacherName: teacher.name,
    outcome: input.mode === 'intro_consultation_15min' ? 'intro_scheduled' : 'assisted_handoff',
    closingMode: 'assisted_sale',
    handoffReason: cleanText(input.handoffReason, 240),
    agreements: updatedAgreements,
    proposalSnapshot: selection,
    pricingBreakdown: breakdown,
    notifications,
  });

  emitVoyagerEcosystemEvent({
    kind: 'private_request_updated',
    sourceCard: 'commercial_negotiation',
    summaryEn: `Commercial opportunity transferred to ${teacher.name} (${
      input.mode === 'intro_consultation_15min' ? 'free 15-min intro consultation scheduled' : 'assisted sale handoff'
    }) with full requirements and calculator state preserved.`,
    summaryEs: `Oportunidad comercial transferida a ${teacher.name} (${
      input.mode === 'intro_consultation_15min' ? 'consulta gratuita de 15 min agendada' : 'venta asistida'
    }) conservando todos los requisitos, acuerdos y la configuración de la calculadora.`,
  });

  return {
    opportunity,
    agreements: updatedAgreements,
    introConsultation: introRecord || undefined,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// «EMPIEZA» ACTIVATION PIPELINE (SECTION 9)
// ─────────────────────────────────────────────────────────────────────────────

export interface ActivationSummaryResult {
  success: boolean;
  confirmationId?: string;
  closingMode: CommercialClosingMode;
  immediatePayableFormatted: string;
  fullProposedFormatted: string;
  autonomousTasksCreated: number;
  confirmedHumanClassesCount: number;
  pendingHumanClassesCount: number;
  conflictsCount: number;
  studyPlanUpdated: boolean;
  teacherNotified: boolean;
  opportunity?: CommercialOpportunityRecord;
  agreements?: CommercialRequirementsAgreements;
  error?: string;
}

export function upsertCommercialTasksToCalendar(items: CommercialScheduleItem[]): number {
  if (typeof window === 'undefined' || items.length === 0) return 0;
  try {
    const raw = localStorage.getItem(PERSONAL_TASKS_STORAGE_KEY);
    const existing: any[] = raw ? JSON.parse(raw) : [];
    const safeExisting = Array.isArray(existing) ? existing : [];
    const account = getStoredStudentAccount();
    const studentId = auth.currentUser?.uid || account.studentId || 'STU-001';

    let addedOrUpdated = 0;
    const byId = new Map<string, any>();
    for (const t of safeExisting) {
      if (t && t.id) byId.set(t.id, t);
    }

    for (const item of items) {
      const taskId = `commercial-${item.id}`;
      const statusLabel =
        item.status === 'confirmed'
          ? 'Confirmado'
          : item.status === 'conflict_attention'
            ? 'Conflicto — requiere atención'
            : 'Pendiente de confirmación';

      const taskObj = {
        id: taskId,
        studentId,
        dateKey: item.dateKey,
        interval: item.recurrence === 'weekly' ? 'weekly' : 'once',
        title: `${item.startTime} · ${item.title}`,
        objective: `${statusLabel}${item.statusReason ? ` — ${item.statusReason}` : ''}`,
        category: item.kind === 'autonomous_voyager' ? 'goal' : 'event',
        completed: false,
        createdAt: new Date().toISOString(),
        commercialStatus: item.status,
        commercialKind: item.kind,
        isDemoSimulation: item.availabilitySource === 'demo_simulation',
      };
      byId.set(taskId, taskObj);
      addedOrUpdated += 1;
    }

    localStorage.setItem(PERSONAL_TASKS_STORAGE_KEY, JSON.stringify(Array.from(byId.values())));
    window.dispatchEvent(new Event('voyager:personal-tasks-updated'));
    window.dispatchEvent(new Event('voyager_personal_tasks_updated'));
    return addedOrUpdated;
  } catch {
    return 0;
  }
}

const MEMBERSHIP_DAY_NAME_TO_DOW: Record<string, number> = {
  domingo: 0, dom: 0, sunday: 0, sun: 0,
  lunes: 1, lun: 1, monday: 1, mon: 1,
  martes: 2, mar: 2, tuesday: 2, tue: 2,
  miércoles: 3, miercoles: 3, mié: 3, mie: 3, wednesday: 3, wed: 3,
  jueves: 4, jue: 4, thursday: 4, thu: 4,
  viernes: 5, vie: 5, friday: 5, fri: 5,
  sábado: 6, sabado: 6, sáb: 6, sab: 6, saturday: 6, sat: 6,
};

function padTwo(n: number): string {
  return String(Math.max(0, Math.min(59, Math.floor(n)))).padStart(2, '0');
}

function to24HourTime(rawHour: number, rawMin: number, meridiem?: string): string {
  let h = rawHour;
  const m = Number.isFinite(rawMin) ? rawMin : 0;
  const mer = (meridiem || '').toLowerCase();
  if (mer === 'pm' && h < 12) h += 12;
  if (mer === 'am' && h === 12) h = 0;
  h = Math.max(0, Math.min(23, h));
  return `${padTwo(h)}:${padTwo(m)}`;
}

/**
 * Parses a student's Membership "Horario disponible" text (presets or explicit clock ranges)
 * into a 24-hour { startTime, endTime } pair for Calendar recording after checkout.
 */
export function parseMembershipTimeWindowToRange(
  timeWindowsText: string,
  fallbackStartTime?: string
): { startTime: string; endTime: string } {
  const raw = String(timeWindowsText || '').trim();
  const lower = raw.toLowerCase();

  // 1. Explicit clock range(s), e.g. "6:00 PM - 8:00 PM", "de 6 a 8 pm", "18:00 - 20:00", "Tarde (12–18), Noche (18–21)"
  const rangeMatches = Array.from(
    raw.matchAll(
      /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to|a|hasta)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/gi
    )
  );
  if (rangeMatches.length > 0) {
    let earliestStart: string | null = null;
    let latestEnd: string | null = null;
    for (const rangeMatch of rangeMatches) {
      const h1 = parseInt(rangeMatch[1], 10);
      const m1 = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : 0;
      const mer1 = rangeMatch[3];
      const h2 = parseInt(rangeMatch[4], 10);
      const m2 = rangeMatch[5] ? parseInt(rangeMatch[5], 10) : 0;
      const mer2 = rangeMatch[6];

      // If only the end time specifies AM/PM (e.g. "6 to 8 pm" or "de 6 a 8 pm"), inherit meridiem when h1 <= h2
      const effectiveMer1 = mer1 || (mer2 && h1 <= 12 && h1 <= h2 ? mer2 : undefined);
      const start = to24HourTime(h1, m1, effectiveMer1);
      const rawEnd = to24HourTime(h2, m2, mer2 || effectiveMer1);
      const end =
        rawEnd > start
          ? rawEnd
          : to24HourTime(Math.min(23, parseInt(start.slice(0, 2), 10) + 1), m1);

      if (!earliestStart || start < earliestStart) earliestStart = start;
      if (!latestEnd || end > latestEnd) latestEnd = end;
    }
    if (earliestStart && latestEnd) {
      return { startTime: earliestStart, endTime: latestEnd };
    }
  }

  // 2. Named preset windows (supports multiple selected windows by spanning earliest to latest)
  const hasMorning = /mañana|manana|morning|8[–-]12/.test(lower);
  const hasAfternoon = /tarde|afternoon|12[–-]18/.test(lower);
  const hasEvening = /noche|evening|18[–-]21/.test(lower);
  if (hasMorning || hasAfternoon || hasEvening) {
    const startTime = hasMorning ? '08:00' : hasAfternoon ? '12:00' : '18:00';
    const endTime = hasEvening ? '21:00' : hasAfternoon ? '18:00' : '12:00';
    return { startTime, endTime };
  }

  // 3. Single explicit time (e.g. "19:00" or "7:00 PM")
  const singleMatch = raw.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (singleMatch) {
    const h = parseInt(singleMatch[1], 10);
    const m = singleMatch[2] ? parseInt(singleMatch[2], 10) : 0;
    const start = to24HourTime(h, m, singleMatch[3]);
    const startH = parseInt(start.slice(0, 2), 10);
    const end = `${padTwo(Math.min(23, startH + 1))}:${padTwo(m)}`;
    return { startTime: start, endTime: end };
  }

  // 4. Fallback to first coordinated schedule time or evening default
  if (fallbackStartTime && /^\d{2}:\d{2}$/.test(fallbackStartTime)) {
    const startH = parseInt(fallbackStartTime.slice(0, 2), 10);
    const startM = parseInt(fallbackStartTime.slice(3, 5), 10);
    return {
      startTime: fallbackStartTime,
      endTime: `${padTwo(Math.min(23, startH + 1))}:${padTwo(startM)}`,
    };
  }

  return { startTime: '18:00', endTime: '19:00' };
}

/**
 * Converts Membership draft availableDays & availableTimeWindows into a VoiceAvailabilityUpdatePayload
 * ready to be recorded onto the student's Calendar once membership checkout succeeds.
 */
export function parseMembershipAvailabilityToCalendarPayload(
  agreements: Pick<CommercialRequirementsAgreements, 'availableDays' | 'availableTimeWindows' | 'agreedSchedules'>
): VoiceAvailabilityUpdatePayload | null {
  const dayNumbers = new Set<number>();
  for (const rawDay of agreements.availableDays || []) {
    const normalized = String(rawDay || '').trim().toLowerCase();
    if (!normalized) continue;
    if (normalized in MEMBERSHIP_DAY_NAME_TO_DOW) {
      dayNumbers.add(MEMBERSHIP_DAY_NAME_TO_DOW[normalized]);
      continue;
    }
    for (const [key, dow] of Object.entries(MEMBERSHIP_DAY_NAME_TO_DOW)) {
      if (normalized.startsWith(key)) {
        dayNumbers.add(dow);
        break;
      }
    }
  }

  if (dayNumbers.size === 0) return null;

  const fallbackStart = agreements.agreedSchedules?.[0]?.startTime;
  const { startTime, endTime } = parseMembershipTimeWindowToRange(
    agreements.availableTimeWindows || '',
    fallbackStart
  );

  return {
    replaceAllDays: false,
    days: Array.from(dayNumbers)
      .sort((a, b) => a - b)
      .map((dayOfWeek) => ({
        dayOfWeek,
        enabled: true,
        startTime,
        endTime,
        repeats: true,
      })),
  };
}

function upsertAvailabilityStudyBlocksToCalendar(
  mergedWindows: StudentScheduleWindow[],
  selectedLang: 'EN' | 'ES'
): number {
  if (typeof window === 'undefined' || !Array.isArray(mergedWindows)) return 0;
  try {
    const raw = localStorage.getItem(PERSONAL_TASKS_STORAGE_KEY);
    const existing: any[] = raw ? JSON.parse(raw) : [];
    const safeExisting = Array.isArray(existing) ? existing : [];
    const account = getStoredStudentAccount();
    const studentId = auth.currentUser?.uid || account.studentId || 'STU-001';

    const byId = new Map<string, any>();
    for (const t of safeExisting) {
      if (t && t.id) byId.set(t.id, t);
    }

    let added = 0;
    for (const w of mergedWindows) {
      if (!w || !w.enabled) continue;
      const taskId = `avail-study-dow-${w.dayOfWeek}`;
      const dateKey = getNextDateKeyForDayOfWeek(w.dayOfWeek, 0);
      byId.set(taskId, {
        id: taskId,
        studentId,
        dateKey,
        interval: w.repeats !== false ? 'weekly' : 'once',
        title:
          selectedLang === 'EN'
            ? `Voyager Study Session (${w.startTime} - ${w.endTime})`
            : `Sesión de estudio con Voyager (${w.startTime} - ${w.endTime})`,
        objective:
          selectedLang === 'EN'
            ? 'Confirmed weekly availability recorded from your active membership.'
            : 'Horario disponible semanal registrado tras confirmar tu membresía.',
        category: 'study',
        completed: false,
        createdAt: new Date().toISOString(),
        source: 'membership_availability',
      });
      added += 1;
    }

    localStorage.setItem(PERSONAL_TASKS_STORAGE_KEY, JSON.stringify(Array.from(byId.values())));
    window.dispatchEvent(new Event('voyager:personal-tasks-updated'));
    window.dispatchEvent(new Event('voyager_personal_tasks_updated'));
    return added;
  } catch {
    return 0;
  }
}

export interface CommitMembershipCalendarResult {
  availabilityRecorded: boolean;
  daysRecorded: number;
  scheduleTasksRecorded: number;
  agreements: CommercialRequirementsAgreements;
}

/**
 * Records the student's Membership available hours ("Horario disponible") and agreed schedules
 * onto the student's Calendar ONLY AFTER the membership goes through (payment/checkout confirmed).
 */
export function commitMembershipAvailabilityToCalendar(params: {
  selectedLang: 'EN' | 'ES';
  studentStorageKey?: string;
  confirmationId?: string;
  agreementsOverride?: CommercialRequirementsAgreements;
  skipFinalizeSave?: boolean;
}): CommitMembershipCalendarResult {
  const current = params.agreementsOverride || readCommercialAgreements();
  const payload = parseMembershipAvailabilityToCalendarPayload(current);
  let daysRecorded = 0;
  let availabilityTasks = 0;

  if (payload && payload.days && payload.days.length > 0 && typeof window !== 'undefined') {
    const account = getStoredStudentAccount();
    const storageKey =
      params.studentStorageKey ||
      auth.currentUser?.email ||
      account.email ||
      account.name ||
      'student';

    const detail: VoiceAvailabilityUpdatePayload = {
      ...payload,
      _handledByLiveTab: false,
    };
    window.dispatchEvent(new CustomEvent(VOYAGER_VOICE_AVAILABILITY_EVENT, { detail }));
    const mergedWindows =
      detail._mergedWindows || applyVoiceAvailabilityToLocalStorage(storageKey, detail);
    daysRecorded = payload.days.length;
    if (mergedWindows) {
      availabilityTasks = upsertAvailabilityStudyBlocksToCalendar(mergedWindows, params.selectedLang);
    }
  }

  const commercialScheduleTasks = upsertCommercialTasksToCalendar(current.agreedSchedules || []);

  let finalAgreements = current;
  if (!params.skipFinalizeSave) {
    finalAgreements = saveCommercialAgreements(
      {
        proposalStatus: 'accepted',
        activatedAt: current.activatedAt || new Date().toISOString(),
        ...(params.confirmationId ? { lastConfirmationId: params.confirmationId } : {}),
      },
      { updatedBy: 'student' }
    );
    archiveFinalizedCommercialAgreement(finalAgreements);
  }

  return {
    availabilityRecorded: daysRecorded > 0 || commercialScheduleTasks > 0,
    daysRecorded,
    scheduleTasksRecorded: availabilityTasks + commercialScheduleTasks,
    agreements: finalAgreements,
  };
}

export async function activateCommercialProgramOnStart(params: {
  selection: CustomMembershipSelection;
  closingMode: CommercialClosingMode;
  refundPolicyAcceptedForUnconfirmed?: boolean;
  selectedLang: 'EN' | 'ES';
}): Promise<ActivationSummaryResult> {
  const { selection, closingMode, refundPolicyAcceptedForUnconfirmed = false, selectedLang } = params;
  const cleanSelection = sanitizeCustomMembershipSelection(selection);
  const fullBreakdown = calculateCustomMembershipPrice(cleanSelection);
  const partialBreakdown = calculatePartialSaleAutonomousBreakdown(cleanSelection);
  const currentAgreements = readCommercialAgreements();

  const hasHumanHours =
    cleanSelection.groupTeacherHours > 0 || cleanSelection.privateTeacherHours > 0;

  const existingConfirmedHuman = currentAgreements.agreedSchedules.filter(
    (s) =>
      (s.kind === 'group_teacher' || s.kind === 'private_teacher') &&
      s.status === 'confirmed'
  );
  const existingPendingHuman = currentAgreements.agreedSchedules.filter(
    (s) =>
      (s.kind === 'group_teacher' || s.kind === 'private_teacher') &&
      s.status === 'pending_confirmation'
  );
  const existingConflicts = currentAgreements.agreedSchedules.filter(
    (s) => s.status === 'conflict_attention'
  );

  // Rule (Section 8): NEVER bill for unconfirmed human services unless expressly accepted with refund policy
  const selectionToBill =
    closingMode === 'partial_sale' && !refundPolicyAcceptedForUnconfirmed
      ? {
          ...cleanSelection,
          groupTeacherHours: 0,
          privateTeacherHours: 0,
          authorizedBonuses: {
            ...(cleanSelection.authorizedBonuses || {
              bonusVoyagerHours: 0,
              bonusPersonalizedLessons: 0,
              bonusGroupTeacherHours: 0,
              bonusPrivateTeacherHours: 0,
              bonusElectives: [],
            }),
            bonusGroupTeacherHours: 0,
            bonusPrivateTeacherHours: 0,
          },
        }
      : cleanSelection;

  // 1. Validate & save demo confirmation on backend (zero real charges)
  const backendRes = await saveDemoMembershipOnBackend(selectionToBill, true);
  if (!backendRes.success) {
    return {
      success: false,
      closingMode,
      immediatePayableFormatted:
        closingMode === 'partial_sale' ? partialBreakdown.formattedPrice : fullBreakdown.formattedPrice,
      fullProposedFormatted: fullBreakdown.formattedPrice,
      autonomousTasksCreated: 0,
      confirmedHumanClassesCount: existingConfirmedHuman.length,
      pendingHumanClassesCount: existingPendingHuman.length,
      conflictsCount: existingConflicts.length,
      studyPlanUpdated: false,
      teacherNotified: false,
      error: backendRes.error,
    };
  }

  const confirmationId = backendRes.confirmationId || `DEMO-${Date.now().toString(36).toUpperCase()}`;
  confirmCustomMembershipDemo(selectionToBill, confirmationId);

  // 2. Create/update personalized academic program
  let studyPlanUpdated = false;
  try {
    const account = getStoredStudentAccount();
    const uid = auth.currentUser?.uid || account.studentId || 'STU-001';
    studyPlanEngine.getOrGeneratePlan(
      uid,
      selectedLang,
      account.cefrLevel || account.levelEstimate || 'B1',
      currentAgreements.studentObjectives || account.goal || 'Fluidez y comunicación real en inglés',
      account.scores
    );
    studyPlanUpdated = true;
  } catch {
    studyPlanUpdated = false;
  }

  // 3. Populate student calendar with autonomous Voyager activities (Green #059669)
  const teacher = getTeacherProfileById(ALEJANDRA_TEACHER_ID);
  const newScheduleItems: CommercialScheduleItem[] = [];

  const existingAutonomous = currentAgreements.agreedSchedules.filter(
    (s) => s.kind === 'autonomous_voyager'
  );
  if (existingAutonomous.length === 0) {
    // Schedule weekly autonomous Voyager practice + English diagnostic
    newScheduleItems.push({
      id: `auto-diag-${Date.now().toString(36)}`,
      kind: 'autonomous_voyager',
      title:
        selectedLang === 'EN'
          ? 'English Diagnostic & Kickoff with Voyager'
          : 'Diagnóstico de inglés e inicio con Voyager',
      dateKey: getNextDateKeyForDayOfWeek(new Date().getDay(), 1),
      startTime: '18:00',
      durationMinutes: 30,
      recurrence: 'once',
      status: 'confirmed',
      statusReason: 'Incluido gratuitamente en tu membresía.',
      availabilitySource: 'google_calendar_live',
      authorizedForDirectBooking: true,
    });

    const weeklySessions = Math.max(1, Math.min(3, Math.ceil(cleanSelection.voyagerHours / 2)));
    const defaultDays = [1, 3, 5]; // Mon, Wed, Fri
    for (let i = 0; i < weeklySessions; i++) {
      newScheduleItems.push({
        id: `auto-prac-${i + 1}-${Date.now().toString(36)}`,
        kind: 'autonomous_voyager',
        title:
          selectedLang === 'EN'
            ? `Autonomous Practice with Voyager (${cleanSelection.personalizedLessons > 0 ? 'Personalized Lesson' : 'Fluency'})`
            : `Práctica autónoma con Voyager (${cleanSelection.personalizedLessons > 0 ? 'Lección personalizada' : 'Fluidez'})`,
        dayOfWeek: defaultDays[i],
        dateKey: getNextDateKeyForDayOfWeek(defaultDays[i], 2),
        startTime: '19:00',
        durationMinutes: 45,
        recurrence: 'weekly',
        recurringWeeksChecked: 4,
        status: 'confirmed',
        statusReason: 'Actividad autónoma confirmada en tu programa académico.',
        availabilitySource: 'google_calendar_live',
        authorizedForDirectBooking: true,
      });
    }
  }

  // 4 & 5. If human hours were selected but not yet scheduled, create pending confirmation request (Yellow)
  const pendingHumanNeeded =
    hasHumanHours && existingConfirmedHuman.length === 0 && existingPendingHuman.length === 0;
  if (pendingHumanNeeded) {
    if (cleanSelection.groupTeacherHours > 0) {
      const grp = DEMO_COMPATIBLE_GROUP_CLASSES[0];
      newScheduleItems.push({
        id: `pend-grp-${Date.now().toString(36)}`,
        kind: 'group_teacher',
        title: `Clase grupal con ${teacher.name}`,
        teacherId: teacher.id,
        teacherName: teacher.name,
        dayOfWeek: grp.dayOfWeek,
        dateKey: getNextDateKeyForDayOfWeek(grp.dayOfWeek, 2),
        startTime: grp.startTime,
        durationMinutes: 60,
        recurrence: 'weekly',
        recurringWeeksChecked: 4,
        status: 'pending_confirmation',
        statusReason:
          currentAgreements.availabilitySource === 'google_calendar_live'
            ? 'Solicitud generada al activar tu plan; pendiente de confirmación del docente.'
            : '[Simulación demo] Horario propuesto pendiente de confirmación del docente.',
        availabilitySource: currentAgreements.availabilitySource,
        authorizedForDirectBooking: false,
      });
    }
    if (cleanSelection.privateTeacherHours > 0) {
      newScheduleItems.push({
        id: `pend-priv-${Date.now().toString(36)}`,
        kind: 'private_teacher',
        title: `Clase privada 1 a 1 con ${teacher.name}`,
        teacherId: teacher.id,
        teacherName: teacher.name,
        dayOfWeek: 4,
        dateKey: getNextDateKeyForDayOfWeek(4, 2),
        startTime: '18:00',
        durationMinutes: 60,
        recurrence: 'weekly',
        recurringWeeksChecked: 4,
        status: 'pending_confirmation',
        statusReason:
          currentAgreements.availabilitySource === 'google_calendar_live'
            ? 'Solicitud de clase privada pendiente de confirmación docente.'
            : '[Simulación demo] Solicitud de clase privada pendiente de confirmación docente.',
        availabilitySource: currentAgreements.availabilitySource,
        authorizedForDirectBooking: false,
      });
    }
  }

  const allSchedules = [...currentAgreements.agreedSchedules, ...newScheduleItems];

  // 6 & 7. Attach requirements & agreements to student record + record availability & schedules to Calendar NOW that membership went through
  const updatedAgreements = saveCommercialAgreements(
    {
      selectedServices: cleanSelection,
      membershipModality: cleanSelection.billingCycle,
      agreedSchedules: allSchedules,
      closingMode,
      refundPolicyAcceptedForUnconfirmed,
      lastConfirmationId: confirmationId,
      activatedAt: new Date().toISOString(),
      proposalStatus: 'accepted',
    },
    { updatedBy: 'student' }
  );
  commitMembershipAvailabilityToCalendar({
    selectedLang,
    confirmationId,
    agreementsOverride: updatedAgreements,
    skipFinalizeSave: true,
  });
  archiveFinalizedCommercialAgreement(updatedAgreements);

  try {
    const rawAccount = localStorage.getItem('voyager_user_account');
    const parsed = rawAccount ? JSON.parse(rawAccount) : {};
    parsed.commercialRecord = {
      confirmationId,
      closingMode,
      activatedAt: updatedAgreements.activatedAt,
      agreements: updatedAgreements,
      isDemo: true,
    };
    localStorage.setItem('voyager_user_account', JSON.stringify(parsed));
    window.dispatchEvent(new Event('voyager_profile_updated'));
  } catch {
    // ignore storage issues
  }

  const finalConfirmedHuman = allSchedules.filter(
    (s) => (s.kind === 'group_teacher' || s.kind === 'private_teacher') && s.status === 'confirmed'
  );
  const finalPendingHuman = allSchedules.filter(
    (s) => (s.kind === 'group_teacher' || s.kind === 'private_teacher') && s.status === 'pending_confirmation'
  );
  const finalConflicts = allSchedules.filter((s) => s.status === 'conflict_attention');

  const outcome: CommercialOpportunityOutcome =
    closingMode === 'assisted_sale'
      ? 'assisted_handoff'
      : closingMode === 'partial_sale'
        ? 'partial_sale'
        : 'full_sale';

  const notif: CommercialNotificationItem = {
    id: `notif-act-${Date.now().toString(36)}`,
    recipient: 'teacher',
    title: `Programa activado (${closingMode === 'full_sale' ? 'Venta completa' : closingMode === 'partial_sale' ? 'Venta parcial' : 'Venta asistida'}) — ${updatedAgreements.studentName}`,
    message: `Confirmación ${confirmationId}. ${finalConfirmedHuman.length} clase(s) confirmada(s), ${finalPendingHuman.length} pendiente(s), ${finalConflicts.length} conflicto(s). [Demo provisional]`,
    severity:
      finalConflicts.length > 0
        ? 'conflict_attention'
        : finalPendingHuman.length > 0
          ? 'pending_confirmation'
          : 'confirmed',
    isDemoSimulation: true,
    createdAt: new Date().toISOString(),
    read: false,
  };

  const opportunity = upsertCommercialOpportunity({
    teacherId: teacher.id,
    teacherName: teacher.name,
    outcome,
    closingMode,
    agreements: updatedAgreements,
    proposalSnapshot: cleanSelection,
    pricingBreakdown: fullBreakdown,
    notifications: [notif],
  });

  // Sync to backend experimental commercial registry (authenticated)
  if (auth.currentUser) {
    void getAuthHeaders({ 'Content-Type': 'application/json' })
      .then((headers) =>
        fetch('/api/commercial/activate', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            confirmationId,
            closingMode,
            opportunity,
          }),
        })
      )
      .catch(() => {});
  }

  return {
    success: true,
    confirmationId,
    closingMode,
    immediatePayableFormatted:
      closingMode === 'partial_sale' && !refundPolicyAcceptedForUnconfirmed
        ? partialBreakdown.formattedPrice
        : fullBreakdown.formattedPrice,
    fullProposedFormatted: fullBreakdown.formattedPrice,
    autonomousTasksCreated: newScheduleItems.filter((s) => s.kind === 'autonomous_voyager').length,
    confirmedHumanClassesCount: finalConfirmedHuman.length,
    pendingHumanClassesCount: finalPendingHuman.length,
    conflictsCount: finalConflicts.length,
    studyPlanUpdated,
    teacherNotified: true,
    opportunity,
    agreements: updatedAgreements,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// COMMERCIAL OPPORTUNITIES STORE & TEACHER FOLLOW-UP ACTIONS (SECTION 10)
// ─────────────────────────────────────────────────────────────────────────────

export function readCommercialOpportunities(): CommercialOpportunityRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OPPORTUNITIES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function writeCommercialOpportunities(list: CommercialOpportunityRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(OPPORTUNITIES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
  window.dispatchEvent(
    new CustomEvent<CommercialOpportunityRecord[]>(VOYAGER_COMMERCIAL_OPPORTUNITIES_EVENT, {
      detail: list,
    })
  );
}

export function upsertCommercialOpportunity(params: {
  id?: string;
  teacherId: string;
  teacherName: string;
  outcome: CommercialOpportunityOutcome;
  closingMode: CommercialClosingMode;
  handoffReason?: string;
  agreements: CommercialRequirementsAgreements;
  proposalSnapshot: CustomMembershipSelection;
  pricingBreakdown: CustomMembershipPriceBreakdown;
  teacherNotes?: string;
  notifications?: CommercialNotificationItem[];
}): CommercialOpportunityRecord {
  const existing = readCommercialOpportunities();
  const matchIdx = existing.findIndex(
    (o) => (params.id && o.id === params.id) || o.studentId === params.agreements.studentId
  );

  const now = new Date().toISOString();
  const existingRecord = matchIdx >= 0 ? existing[matchIdx] : null;
  const record: CommercialOpportunityRecord = {
    id: existingRecord?.id || params.id || `opp-${Date.now().toString(36)}`,
    studentId: params.agreements.studentId,
    studentName: params.agreements.studentName,
    studentEmail: params.agreements.studentEmail,
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    outcome: params.outcome,
    closingMode: params.closingMode,
    handoffReason: params.handoffReason || existingRecord?.handoffReason,
    agreements: params.agreements,
    proposalSnapshot: sanitizeCustomMembershipSelection(params.proposalSnapshot),
    pricingBreakdown: params.pricingBreakdown,
    teacherNotes: params.teacherNotes !== undefined ? params.teacherNotes : existingRecord?.teacherNotes,
    notifications: [
      ...(params.notifications || []),
      ...(existingRecord?.notifications || []),
    ].slice(0, 30),
    createdAt: existingRecord?.createdAt || now,
    updatedAt: now,
    isDemo: true,
  };

  const next =
    matchIdx >= 0
      ? existing.map((o, i) => (i === matchIdx ? record : o))
      : [record, ...existing];
  writeCommercialOpportunities(next);

  // Push to backend pilot registry so teacher sessions can also fetch it (authenticated)
  if (auth.currentUser) {
    void getAuthHeaders({ 'Content-Type': 'application/json' })
      .then((headers) =>
        fetch('/api/commercial/opportunities', {
          method: 'POST',
          headers,
          body: JSON.stringify(record),
        })
      )
      .catch(() => {});
  }

  return record;
}

export async function syncCommercialOpportunitiesFromBackend(): Promise<CommercialOpportunityRecord[]> {
  const local = readCommercialOpportunities();
  if (!auth.currentUser) return local;
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/commercial/opportunities', { headers });
    if (!res.ok) return local;
    const data = await res.json();
    const remote: CommercialOpportunityRecord[] = Array.isArray(data?.opportunities)
      ? data.opportunities
      : [];
    if (remote.length === 0) return local;
    const map = new Map<string, CommercialOpportunityRecord>();
    for (const item of local) map.set(item.id, item);
    for (const item of remote) {
      const prev = map.get(item.id);
      if (!prev || new Date(item.updatedAt).getTime() >= new Date(prev.updatedAt).getTime()) {
        map.set(item.id, item);
      }
    }
    const merged = Array.from(map.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    writeCommercialOpportunities(merged);
    return merged;
  } catch {
    return local;
  }
}

/**
 * Allows the human teacher to resume negotiation and modify the commercial proposal directly
 * from the Teacher Portal, syncing the updated proposal back to the student's calculator & bubble.
 */
export function teacherUpdateOpportunityProposal(params: {
  opportunityId: string;
  updatedSelection: Partial<CustomMembershipSelection>;
  teacherNotes?: string;
  outcome?: CommercialOpportunityOutcome;
  confirmAllPendingSchedules?: boolean;
  resolveReorganizationId?: string;
  reorganizationStatus?: ScheduleReorganizationRequest['status'];
  reorganizationNote?: string;
}): CommercialOpportunityRecord | null {
  const list = readCommercialOpportunities();
  const target = list.find((o) => o.id === params.opportunityId);
  if (!target) return null;

  const cleanSelection = sanitizeCustomMembershipSelection(
    params.updatedSelection,
    target.proposalSnapshot
  );
  const breakdown = calculateCustomMembershipPrice(cleanSelection);

  let nextSchedules = [...target.agreements.agreedSchedules];
  let nextPending = [...target.agreements.pendingConfirmations];
  if (params.confirmAllPendingSchedules) {
    nextSchedules = nextSchedules.map((s) =>
      s.status === 'pending_confirmation'
        ? {
            ...s,
            status: 'confirmed',
            statusReason: `Confirmado directamente por ${target.teacherName}.`,
          }
        : s
    );
    nextPending = nextPending.filter((p) => !p.toLowerCase().includes('pendiente'));
    upsertCommercialTasksToCalendar(nextSchedules);
  }

  let nextSpecialRequests = [...target.agreements.specialRequests];
  if (params.resolveReorganizationId && params.reorganizationStatus) {
    nextSpecialRequests = nextSpecialRequests.map((r) =>
      r.id === params.resolveReorganizationId
        ? {
            ...r,
            status: params.reorganizationStatus!,
            teacherNote: cleanText(params.reorganizationNote, 200) || r.teacherNote,
          }
        : r
    );
    if (params.reorganizationStatus === 'resolved') {
      nextSchedules = nextSchedules.map((s) =>
        s.status === 'conflict_attention'
          ? {
              ...s,
              status: 'confirmed',
              statusReason: `Reorganización aprobada por ${target.teacherName} con consentimiento.`,
            }
          : s
      );
      upsertCommercialTasksToCalendar(nextSchedules);
    }
  }

  const nextIntro =
    params.confirmAllPendingSchedules && target.agreements.introConsultation
      ? { ...target.agreements.introConsultation, status: 'confirmed' as CommercialScheduleStatus }
      : target.agreements.introConsultation;

  const updatedAgreements: CommercialRequirementsAgreements = {
    ...target.agreements,
    selectedServices: cleanSelection,
    membershipModality: cleanSelection.billingCycle,
    negotiatedBenefitsSummary: formatNegotiatedBenefitsList(cleanSelection, 'ES'),
    agreedSchedules: nextSchedules,
    specialRequests: nextSpecialRequests,
    pendingConfirmations: nextPending,
    introConsultation: nextIntro,
    updatedBy: 'teacher',
    updatedAt: new Date().toISOString(),
  };

  // If this opportunity belongs to the active student session, live-sync their calculator & bubble!
  const activeAgreements = readCommercialAgreements();
  if (activeAgreements.studentId === target.studentId) {
    saveCommercialAgreements(updatedAgreements, { updatedBy: 'teacher' });
    saveCustomMembershipDraft(cleanSelection, {
      source: 'system',
      rationale: params.teacherNotes || `Propuesta actualizada por ${target.teacherName}`,
    });
  }

  const notif: CommercialNotificationItem = {
    id: `notif-tp-${Date.now().toString(36)}`,
    recipient: 'student',
    title: `${target.teacherName} actualizó tu propuesta comercial`,
    message: `Nuevo total: ${breakdown.formattedPrice} (${cleanSelection.billingCycle}).${
      params.teacherNotes ? ` Nota: ${cleanText(params.teacherNotes, 140)}` : ''
    }`,
    severity: 'confirmed',
    isDemoSimulation: true,
    createdAt: new Date().toISOString(),
    read: false,
    opportunityId: target.id,
  };

  return upsertCommercialOpportunity({
    id: target.id,
    teacherId: target.teacherId,
    teacherName: target.teacherName,
    outcome: params.outcome || target.outcome,
    closingMode:
      params.outcome === 'full_sale'
        ? 'full_sale'
        : params.outcome === 'partial_sale'
          ? 'partial_sale'
          : target.closingMode,
    handoffReason: target.handoffReason,
    agreements: updatedAgreements,
    proposalSnapshot: cleanSelection,
    pricingBreakdown: breakdown,
    teacherNotes: params.teacherNotes !== undefined ? cleanText(params.teacherNotes, 400) : target.teacherNotes,
    notifications: [notif],
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// SAVED PROPOSAL (MINOR / BOSS / PARTNER APPROVAL) & TINY TEACHER CALENDAR
// ─────────────────────────────────────────────────────────────────────────────

export interface SaveProposalApprovalParams {
  approverRole: ProposalApproverRole;
  approverNote?: string;
  reminderEmailAuthorized: boolean;
  freeAcademicMaterialAuthorized: boolean;
  contactEmail?: string;
  selectedLang?: 'EN' | 'ES';
}

export function getApproverRoleLabel(role: ProposalApproverRole, isEn: boolean): string {
  switch (role) {
    case 'parent_guardian':
      return isEn ? 'Parent / legal guardian (minor)' : 'Padre, madre o tutor (menor de edad)';
    case 'boss_company':
      return isEn ? 'Boss / company sponsor' : 'Jefe o empresa';
    case 'partner_spouse':
      return isEn ? 'Partner / spouse' : 'Pareja o cónyuge';
    default:
      return isEn ? 'Decision maker' : 'Persona responsable';
  }
}

export function saveProposalPendingApproval(
  params: SaveProposalApprovalParams
): CommercialRequirementsAgreements {
  const current = readCommercialAgreements();
  const isEn = params.selectedLang === 'EN';
  const roleLabel = getApproverRoleLabel(params.approverRole, isEn);
  const cleanNote = cleanText(params.approverNote, 160);
  const approvalPendingEntry = cleanNote
    ? isEn
      ? `Proposal saved awaiting approval (${roleLabel}): ${cleanNote}`
      : `Propuesta guardada en espera de aprobación (${roleLabel}): ${cleanNote}`
    : isEn
      ? `Proposal saved awaiting approval (${roleLabel})`
      : `Propuesta guardada en espera de aprobación (${roleLabel})`;

  const filteredPending = current.pendingConfirmations.filter(
    (item) =>
      !item.toLowerCase().includes('propuesta guardada en espera de aprobación') &&
      !item.toLowerCase().includes('proposal saved awaiting approval')
  );

  const authorizedAny = params.reminderEmailAuthorized || params.freeAcademicMaterialAuthorized;

  return saveCommercialAgreements(
    {
      proposalStatus: 'saved_pending_approval',
      approvalContext: {
        requiresApproval: true,
        approverRole: params.approverRole,
        approverNote: cleanNote || undefined,
        savedAt: new Date().toISOString(),
      },
      pendingConfirmations: [approvalPendingEntry, ...filteredPending],
      followUpConsent: {
        ...current.followUpConsent,
        authorized: authorizedAny,
        preferredChannel: authorizedAny ? 'email' : 'none',
        declinedFurtherContact: !authorizedAny,
        reminderEmailAuthorized: params.reminderEmailAuthorized,
        freeAcademicMaterialAuthorized: params.freeAcademicMaterialAuthorized,
        contactEmail: cleanText(params.contactEmail || current.studentEmail, 140),
      },
    },
    { updatedBy: 'student' }
  );
}

/**
 * Resolves a compact 6-day (Mon–Sat) teacher-checked class schedule preview for
 * the letterhead Tiny Availability Calendar, checked against the teacher's own
 * weeklyAvailability, group class catalog, demo busy slots, and student's agreed slots.
 */
export function getTeacherWeeklySlotPreview(
  agreements: CommercialRequirementsAgreements
): {
  teacherId: string;
  teacherName: string;
  slots: TeacherWeeklySlotPreview[];
} {
  const teachers = getTeacherProfiles();
  const prefLower = (agreements.teacherPreferences || '').toLowerCase();
  const matchedTeacher: TeacherProfileConfig =
    teachers.find(
      (t) =>
        (prefLower && t.name.toLowerCase().includes(prefLower.split('(')[0].trim())) ||
        t.id === ALEJANDRA_TEACHER_ID
    ) ||
    getTeacherProfileById(ALEJANDRA_TEACHER_ID) ||
    teachers[0];

  const dayMeta: Array<{
    dayOfWeek: number;
    shortEs: string;
    shortEn: string;
    labelEs: string;
    labelEn: string;
  }> = [
    { dayOfWeek: 1, shortEs: 'Lun', shortEn: 'Mon', labelEs: 'Lunes', labelEn: 'Monday' },
    { dayOfWeek: 2, shortEs: 'Mar', shortEn: 'Tue', labelEs: 'Martes', labelEn: 'Tuesday' },
    { dayOfWeek: 3, shortEs: 'Mié', shortEn: 'Wed', labelEs: 'Miércoles', labelEn: 'Wednesday' },
    { dayOfWeek: 4, shortEs: 'Jue', shortEn: 'Thu', labelEs: 'Jueves', labelEn: 'Thursday' },
    { dayOfWeek: 5, shortEs: 'Vie', shortEn: 'Fri', labelEs: 'Viernes', labelEn: 'Friday' },
    { dayOfWeek: 6, shortEs: 'Sáb', shortEn: 'Sat', labelEs: 'Sábado', labelEn: 'Saturday' },
  ];

  // Candidate slots per day grounded in the teacher's own weeklyAvailability + group catalog
  const candidateTimesByDay: Record<number, Array<{ time: string; kind: 'private_teacher' | 'group_teacher' }>> = {
    1: [
      { time: '10:00', kind: 'private_teacher' },
      { time: '19:00', kind: 'private_teacher' }, // Known busy conflict in Alejandra's calendar
    ],
    2: [
      { time: '10:00', kind: 'private_teacher' },
      { time: '18:00', kind: 'group_teacher' },
    ],
    3: [
      { time: '10:00', kind: 'private_teacher' },
      { time: '18:00', kind: 'private_teacher' },
    ],
    4: [
      { time: '11:00', kind: 'private_teacher' },
      { time: '19:00', kind: 'group_teacher' },
    ],
    5: [
      { time: '10:00', kind: 'private_teacher' },
      { time: '17:00', kind: 'private_teacher' },
    ],
    6: [
      { time: '11:00', kind: 'group_teacher' },
    ],
  };

  const today = new Date();
  const nextDateKeyForDay = (dow: number): string => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let delta = (dow - d.getDay() + 7) % 7;
    if (delta === 0) delta = 7;
    d.setDate(d.getDate() + delta);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const addOneHour = (hhmm: string): string => {
    const [h, m] = hhmm.split(':').map(Number);
    return `${String((h + 1) % 24).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
  };

  const slots: TeacherWeeklySlotPreview[] = [];

  for (const day of dayMeta) {
    const dateKey = nextDateKeyForDay(day.dayOfWeek);
    const teacherWindows = (matchedTeacher.weeklyAvailability || []).filter(
      (w) => w.dayOfWeek === day.dayOfWeek
    );
    const candidates = candidateTimesByDay[day.dayOfWeek] || [];

    for (const cand of candidates) {
      const endTime = addOneHour(cand.time);
      const [h, m] = cand.time.split(':').map(Number);
      const startMins = h * 60 + (m || 0);
      const endMins = startMins + 60;

      // Check existing student agreed schedule for this day & time
      const matchedAgreed = agreements.agreedSchedules.find(
        (s) =>
          (s.dateKey === dateKey || s.dayOfWeek === day.dayOfWeek) &&
          s.startTime === cand.time
      );

      // Check against teacher's own weeklyAvailability windows
      const fitsTeacherWindow = teacherWindows.some((w) => {
        const [sh, sm] = w.startTime.split(':').map(Number);
        const [eh, em] = w.endTime.split(':').map(Number);
        return startMins >= sh * 60 + (sm || 0) && endMins <= eh * 60 + (em || 0);
      });

      // Mirror the exact teacher busy rule used in evaluateAndRecordCommercialSchedule (Mon 19:00 busy)
      const isSimulatedTeacherBusy =
        matchedTeacher.id === ALEJANDRA_TEACHER_ID && day.dayOfWeek === 1 && cand.time === '19:00';

      let status: TeacherWeeklySlotPreview['status'] = 'available';
      let noteEs: string | undefined;
      let noteEn: string | undefined;

      if (matchedAgreed) {
        if (matchedAgreed.status === 'confirmed') {
          status = 'confirmed';
          noteEs = 'Horario reservado';
          noteEn = 'Reserved slot';
        } else if (matchedAgreed.status === 'conflict_attention') {
          status = 'busy_conflict';
          noteEs = matchedAgreed.statusReason || 'Conflicto en agenda docente';
          noteEn = matchedAgreed.statusReason || 'Conflict on teacher calendar';
        } else {
          status = 'pending_confirmation';
          noteEs = 'Pendiente de confirmación docente';
          noteEn = 'Pending teacher confirmation';
        }
      } else if (isSimulatedTeacherBusy || !fitsTeacherWindow) {
        status = 'busy_conflict';
        noteEs = isSimulatedTeacherBusy
          ? `${matchedTeacher.name} tiene clase asignada`
          : `Fuera de horario habitual de ${matchedTeacher.name}`;
        noteEn = isSimulatedTeacherBusy
          ? `${matchedTeacher.name} has an existing class`
          : `Outside ${matchedTeacher.name}'s regular hours`;
      } else if (cand.kind === 'group_teacher') {
        noteEs = 'Grupo compatible abierto';
        noteEn = 'Compatible group open';
      } else {
        noteEs = 'Disponible en agenda docente';
        noteEn = 'Open on teacher calendar';
      }

      slots.push({
        id: `slot-${day.dayOfWeek}-${cand.time.replace(':', '')}`,
        dayOfWeek: day.dayOfWeek,
        dayShortEs: day.shortEs,
        dayShortEn: day.shortEn,
        dayLabelEs: day.labelEs,
        dayLabelEn: day.labelEn,
        dateKey,
        startTime: cand.time,
        endTime,
        teacherId: matchedTeacher.id,
        teacherName: matchedTeacher.name,
        kind: cand.kind,
        status,
        noteEs,
        noteEn,
      });
    }
  }

  return {
    teacherId: matchedTeacher.id,
    teacherName: matchedTeacher.name,
    slots,
  };
}

