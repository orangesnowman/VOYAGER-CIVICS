import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, ChevronLeft, Pencil, Plus, X } from 'lucide-react';
import {
  AGE_CONFIRM_BUTTON_EN,
  AGE_CONFIRM_BUTTON_ES,
  COUNTRY_OF_RESIDENCE_OPTIONS,
  FINAL_SAVE_BUTTON_EN,
  FINAL_SAVE_BUTTON_ES,
  GUARDIAN_RELATIONSHIP_OPTIONS,
  type ParentalAuthorizationSubmissionInput,
  type ParentalMissingFieldKey,
  type TeacherReferralAnswerValue,
  WelcomeQuestionnaireState,
  WelcomeQuestionnaireStep,
  formatStudentScheduleSummary,
  formatWeeklyHoursLabel,
  formatWeeklyMinutesSummary,
  getAgeAdaptiveInterestPresets,
  getOptionLabel,
  getOptionsForStep,
  getQuestionnaireStepOrder,
  isMinorAge,
  parseWeeklyHoursValue,
  sanitizePersonalInterests,
  shouldAutoAssignStudentForAge,
  validateParentalAuthorizationSubmission,
} from '../domain/WelcomeQuestionnaire';
import {
  type StudentScheduleWindow,
  buildMultiBlockScheduleWindows,
  calculateWeeklyScheduleMinutes,
  parseTimeToMinutes,
} from '../domain/WeeklyTimeManagement';
import {
  lookupRegisteredTeacher,
  type TeacherLookupResult,
} from '../services/teacherReferralService';

interface WelcomeQuestionnaireCardProps {
  state: WelcomeQuestionnaireState;
  selectedLang: 'ES' | 'EN';
  isDarkMode: boolean;
  isSaving?: boolean;
  robotSrc?: string;
  onRobotClick?: () => void;
  onUserActivity?: () => void;
  onConfirmName: (firstName: string, lastName: string) => void;
  onConfirmAge: (age: number) => void;
  onParentalAdultPresent?: () => void;
  onPauseParentalAuthorization?: () => void;
  onSubmitParentalAuthorization?: (input: ParentalAuthorizationSubmissionInput) => void;
  onOpenPrivacyPolicy?: () => void;
  onOpenTermsOfService?: () => void;
  onConfirmCountry: (country: string) => void;
  onConfirmInterests: (interests: string[]) => void;
  onConfirmWeeklyTime: (hours: number) => void;
  onConfirmSchedule: (windows: StudentScheduleWindow[]) => void;
  onConfirmTeacherReferral: (referral: TeacherReferralAnswerValue) => void;
  onSelectOption: (step: WelcomeQuestionnaireStep, optionId: string) => void;
  onEditStep: (step: WelcomeQuestionnaireStep) => void;
  onApproveAndSaveAll: () => void;
  onRejectSaveAll?: () => void;
  onRestartDemo?: () => void;
  onExitDemo?: () => void;
  onOpenProfile?: () => void;
  voyagerSelectedIndicator?: {
    step: WelcomeQuestionnaireStep;
    value: string | number | string[] | StudentScheduleWindow[] | TeacherReferralAnswerValue;
  } | null;
}

export const WelcomeQuestionnaireCard: React.FC<WelcomeQuestionnaireCardProps> = ({
  state,
  selectedLang,
  isDarkMode,
  isSaving = false,
  robotSrc,
  onRobotClick,
  onUserActivity,
  onConfirmName,
  onConfirmAge,
  onParentalAdultPresent,
  onPauseParentalAuthorization,
  onSubmitParentalAuthorization,
  onOpenPrivacyPolicy,
  onOpenTermsOfService,
  onConfirmCountry,
  onConfirmInterests,
  onConfirmWeeklyTime,
  onConfirmSchedule,
  onConfirmTeacherReferral,
  onSelectOption,
  onEditStep,
  onApproveAndSaveAll,
  onRejectSaveAll: _onRejectSaveAll,
  onRestartDemo: _onRestartDemo,
  onExitDemo,
  onOpenProfile,
  voyagerSelectedIndicator = null,
}) => {
  const isES = selectedLang === 'ES';
  const [firstNameInput, setFirstNameInput] = useState(state.answers.firstName || '');
  const [lastNameInput, setLastNameInput] = useState(state.answers.lastName || '');
  const [ageInput, setAgeInput] = useState(() => {
    if (
      state.studentProvidedDraft?.step === 'age' &&
      typeof state.studentProvidedDraft.value === 'number'
    ) {
      return String(state.studentProvidedDraft.value);
    }
    return state.answers.age !== null ? String(state.answers.age) : '';
  });
  const [countryInput, setCountryInput] = useState(() => {
    if (
      state.studentProvidedDraft?.step === 'country_of_residence' &&
      typeof state.studentProvidedDraft.value === 'string'
    ) {
      return state.studentProvidedDraft.value;
    }
    return state.answers.countryOfResidence || '';
  });
  const [referralChoice, setReferralChoice] = useState<'yes' | 'no' | null>(() => {
    if (state.answers.referredByTeacher === true) return 'yes';
    if (state.answers.referredByTeacher === false) return 'no';
    if (state.answers.invitedByTeacherName) return 'yes';
    return null;
  });
  const [referralTeacherName, setReferralTeacherName] = useState(
    state.answers.referringTeacherName || state.answers.invitedByTeacherName || ''
  );
  const [referralAuthGranted, setReferralAuthGranted] = useState<boolean>(
    state.answers.referralAuthorizationGranted === true
  );
  const [teacherLookupMatch, setTeacherLookupMatch] = useState<TeacherLookupResult | null>(null);
  const [isCheckingTeacher, setIsCheckingTeacher] = useState(false);
  const [selectedInterests, setSelectedInterests] = useState<string[]>(
    state.answers.personalInterests || []
  );
  const [customInterestInput, setCustomInterestInput] = useState('');
  const [customHoursInput, setCustomHoursInput] = useState(
    state.answers.studentWeeklyHours !== null ? String(state.answers.studentWeeklyHours) : ''
  );
  const [selectedDays, setSelectedDays] = useState<number[]>(() => {
    const enabled = state.answers.studentSchedule?.filter((w) => w.enabled).map((w) => w.dayOfWeek);
    return enabled && enabled.length > 0 ? Array.from(new Set(enabled)) : [];
  });
  const [startTimeInput, setStartTimeInput] = useState<string>(() => {
    const firstEnabled = state.answers.studentSchedule?.find((w) => w.enabled);
    return firstEnabled?.startTime || '18:00';
  });
  const [endTimeInput, setEndTimeInput] = useState<string>(() => {
    const firstEnabled = state.answers.studentSchedule?.find((w) => w.enabled);
    return firstEnabled?.endTime || '19:00';
  });
  const [scheduleBlocks, setScheduleBlocks] = useState<StudentScheduleWindow[]>(() =>
    buildMultiBlockScheduleWindows(
      state.studentProvidedDraft?.step === 'student_schedule' &&
        Array.isArray(state.studentProvidedDraft.value)
        ? (state.studentProvidedDraft.value as StudentScheduleWindow[])
        : state.answers.studentSchedule || []
    )
  );
  const [guardianFirstNameInput, setGuardianFirstNameInput] = useState(() => {
    const pa = state.answers.parentalAuthorization;
    if (pa?.guardianFirstName) return pa.guardianFirstName;
    const parts = (pa?.guardianFullName || '').trim().split(/\s+/).filter(Boolean);
    return parts[0] || '';
  });
  const [guardianLastNameInput, setGuardianLastNameInput] = useState(() => {
    const pa = state.answers.parentalAuthorization;
    if (pa?.guardianLastName) return pa.guardianLastName;
    const parts = (pa?.guardianFullName || '').trim().split(/\s+/).filter(Boolean);
    return parts.slice(1).join(' ');
  });
  const [guardianRelationshipInput, setGuardianRelationshipInput] = useState(
    state.answers.parentalAuthorization?.guardianRelationship || ''
  );
  const [guardianPhoneInput, setGuardianPhoneInput] = useState(
    state.answers.parentalAuthorization?.guardianPhone || ''
  );
  const [guardianEmailInput, setGuardianEmailInput] = useState(
    state.answers.parentalAuthorization?.guardianEmail || ''
  );
  const [singleParentalAcceptance, setSingleParentalAcceptance] = useState(
    Boolean(
      state.answers.parentalAuthorization?.completedPersonallyByAdult &&
        state.answers.parentalAuthorization?.reviewedPrivacyPolicy &&
        state.answers.parentalAuthorization?.reviewedTermsOfService &&
        state.answers.parentalAuthorization?.reviewedFreePlanBenefits &&
        state.answers.parentalAuthorization?.explicitConsentGiven
    )
  );
  const [showFreePlanBenefitsPreview, setShowFreePlanBenefitsPreview] = useState(false);
  const [parentalMissingFields, setParentalMissingFields] = useState<ParentalMissingFieldKey[]>([]);
  const [parentalMissingRequirements, setParentalMissingRequirements] = useState<string[]>([]);
  const [inputError, setInputError] = useState<string | null>(null);

  useEffect(() => {
    setFirstNameInput(state.answers.firstName || '');
    setLastNameInput(state.answers.lastName || '');
  }, [state.answers.firstName, state.answers.lastName]);

  useEffect(() => {
    if (
      state.studentProvidedDraft?.step === 'age' &&
      typeof state.studentProvidedDraft.value === 'number'
    ) {
      setAgeInput(String(state.studentProvidedDraft.value));
    } else if (state.answers.age !== null) {
      setAgeInput(String(state.answers.age));
    } else {
      setAgeInput('');
    }
  }, [state.answers.age, state.studentProvidedDraft]);

  useEffect(() => {
    if (
      state.studentProvidedDraft?.step === 'student_weekly_time' &&
      typeof state.studentProvidedDraft.value === 'number'
    ) {
      setCustomHoursInput(String(state.studentProvidedDraft.value));
    } else if (state.answers.studentWeeklyHours !== null) {
      setCustomHoursInput(String(state.answers.studentWeeklyHours));
    } else {
      setCustomHoursInput('');
    }
  }, [state.answers.studentWeeklyHours, state.studentProvidedDraft]);

  useEffect(() => {
    const sourceWindows: StudentScheduleWindow[] | null =
      state.studentProvidedDraft?.step === 'student_schedule' &&
      Array.isArray(state.studentProvidedDraft.value)
        ? (state.studentProvidedDraft.value as StudentScheduleWindow[])
        : state.answers.studentSchedule;
    if (Array.isArray(sourceWindows) && sourceWindows.length > 0) {
      const normalized = buildMultiBlockScheduleWindows(sourceWindows);
      setScheduleBlocks(normalized);
      if (normalized.length > 0) {
        setSelectedDays(Array.from(new Set(normalized.map((w) => w.dayOfWeek))));
        setStartTimeInput(normalized[0].startTime || '18:00');
        setEndTimeInput(normalized[0].endTime || '19:00');
      } else {
        setSelectedDays([]);
      }
    } else {
      setScheduleBlocks([]);
      setSelectedDays([]);
    }
  }, [state.answers.studentSchedule, state.studentProvidedDraft]);

  useEffect(() => {
    if (
      state.studentProvidedDraft?.step === 'personal_interests' &&
      Array.isArray(state.studentProvidedDraft.value)
    ) {
      setSelectedInterests(
        sanitizePersonalInterests(state.studentProvidedDraft.value as string[], 4)
      );
    } else if (Array.isArray(state.answers.personalInterests)) {
      setSelectedInterests(state.answers.personalInterests);
    } else {
      setSelectedInterests([]);
    }
  }, [state.answers.personalInterests, state.studentProvidedDraft]);

  useEffect(() => {
    if (
      state.studentProvidedDraft?.step === 'country_of_residence' &&
      typeof state.studentProvidedDraft.value === 'string'
    ) {
      setCountryInput(state.studentProvidedDraft.value);
    } else {
      setCountryInput(state.answers.countryOfResidence || '');
    }
  }, [state.answers.countryOfResidence, state.studentProvidedDraft]);

  useEffect(() => {
    if (
      state.studentProvidedDraft?.step === 'teacher_referral' &&
      state.studentProvidedDraft.value &&
      typeof state.studentProvidedDraft.value === 'object' &&
      !Array.isArray(state.studentProvidedDraft.value)
    ) {
      const draftRef = state.studentProvidedDraft.value as TeacherReferralAnswerValue;
      setReferralChoice(draftRef.referredByTeacher ? 'yes' : 'no');
      setReferralTeacherName(draftRef.referringTeacherName || state.answers.invitedByTeacherName || '');
      setReferralAuthGranted(Boolean(draftRef.referralAuthorizationGranted));
    } else if (state.answers.referredByTeacher !== null) {
      setReferralChoice(state.answers.referredByTeacher ? 'yes' : 'no');
      setReferralTeacherName(state.answers.referringTeacherName || state.answers.invitedByTeacherName || '');
      setReferralAuthGranted(Boolean(state.answers.referralAuthorizationGranted));
    } else if (state.answers.invitedByTeacherName) {
      setReferralChoice('yes');
      setReferralTeacherName(state.answers.invitedByTeacherName);
    }
  }, [
    state.answers.invitedByTeacherName,
    state.answers.referredByTeacher,
    state.answers.referringTeacherName,
    state.answers.referralAuthorizationGranted,
    state.studentProvidedDraft,
  ]);

  useEffect(() => {
    if (state.step !== 'teacher_referral' || referralChoice !== 'yes') {
      setTeacherLookupMatch(null);
      setIsCheckingTeacher(false);
      return;
    }
    const trimmed = referralTeacherName.trim();
    if (trimmed.length < 2) {
      setTeacherLookupMatch(null);
      setIsCheckingTeacher(false);
      return;
    }
    let cancelled = false;
    setIsCheckingTeacher(true);
    const timer = setTimeout(() => {
      lookupRegisteredTeacher(trimmed)
        .then((match) => {
          if (!cancelled) {
            setTeacherLookupMatch(match);
            setIsCheckingTeacher(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setTeacherLookupMatch(null);
            setIsCheckingTeacher(false);
          }
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [referralChoice, referralTeacherName, state.step]);

  useEffect(() => {
    const auth = state.answers.parentalAuthorization;
    if (!auth) return;
    const parts = (auth.guardianFullName || '').trim().split(/\s+/).filter(Boolean);
    setGuardianFirstNameInput(auth.guardianFirstName || parts[0] || '');
    setGuardianLastNameInput(auth.guardianLastName || parts.slice(1).join(' ') || '');
    setGuardianRelationshipInput(auth.guardianRelationship || '');
    setGuardianPhoneInput(auth.guardianPhone || '');
    setGuardianEmailInput(auth.guardianEmail || '');
    setSingleParentalAcceptance(
      Boolean(
        auth.completedPersonallyByAdult &&
          auth.reviewedPrivacyPolicy &&
          auth.reviewedTermsOfService &&
          auth.reviewedFreePlanBenefits &&
          auth.explicitConsentGiven
      )
    );
  }, [state.answers.parentalAuthorization]);

  useEffect(() => {
    setInputError(null);
    setParentalMissingFields([]);
    setParentalMissingRequirements([]);
  }, [state.step, state.answers.parentalAuthorization?.phase]);

  if (!state.active) return null;
  if (state.step === 'completed' && !state.isDemoMode) return null;

  const options = getOptionsForStep(state.step, state.answers.age);

  // Visual tokens aligned directly with MI PERFIL (RoadmapPanel) and MEMBRESÍA (MembershipPanel / CustomMembershipBuilder)
  const folderBgClass = isDarkMode
    ? 'bg-slate-800/90 text-slate-800'
    : 'bg-[var(--index-card-bg)] text-[var(--index-card-bg)]';
  const folderTabAfterClass = isDarkMode
    ? 'after:bg-slate-800/90'
    : 'after:bg-[var(--index-card-bg)]';
  const innerCardClass = isDarkMode
    ? 'bg-slate-900/95 border border-slate-700/75 text-slate-100'
    : 'bg-white text-[#162946] shadow-[0_2px_12px_rgba(13,30,74,0.06)]';
  const primaryTextClass = isDarkMode ? 'text-slate-100' : 'text-[#1F1A14]';
  const headingTextClass = isDarkMode ? 'text-slate-100' : 'text-[#0D224A]';
  const mutedTextClass = isDarkMode ? 'text-slate-400' : 'text-[#595959]';
  const dividerClass = isDarkMode ? 'border-slate-700/80' : 'border-[#E2E8F0]';
  const fieldLabelClass = `block text-[11px] font-bold uppercase tracking-[0.03em] mb-1.5 ${
    isDarkMode ? 'text-slate-300' : 'text-[#595959]'
  }`;
  const inputClass = isDarkMode
    ? 'h-[40px] px-3 rounded-[10px] border border-slate-500 bg-slate-950 text-[14px] font-medium text-white placeholder-slate-500 focus:outline-none focus:border-slate-200'
    : 'h-[40px] px-3 rounded-[10px] border border-[#0D1E4A] bg-white text-[14px] font-medium text-[#162946] placeholder-[#94A3B8] focus:outline-none focus:border-[#0D1E4A]';

  const handleNameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedFirst = firstNameInput.trim();
    const cleanedLast = lastNameInput.trim();
    if (!cleanedFirst || !cleanedLast) {
      setInputError(
        isES
          ? 'Por favor escribe tu nombre y tu apellido para asegurar la ortografía.'
          : 'Please type both your first and last name so spelling is accurate.'
      );
      return;
    }
    setInputError(null);
    onConfirmName(cleanedFirst, cleanedLast);
  };

  const handleAgeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(ageInput.trim());
    if (!Number.isFinite(parsed) || parsed < 5 || parsed > 120) {
      setInputError(
        isES
          ? 'Por favor ingresa una edad válida entre 5 y 120 años.'
          : 'Please enter a valid age between 5 and 120.'
      );
      return;
    }
    setInputError(null);
    onConfirmAge(Math.floor(parsed));
  };

  const handleParentalAuthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const combinedFullName = [guardianFirstNameInput.trim(), guardianLastNameInput.trim()]
      .filter(Boolean)
      .join(' ');
    const payload: ParentalAuthorizationSubmissionInput = {
      guardianFirstName: guardianFirstNameInput,
      guardianLastName: guardianLastNameInput,
      guardianFullName: combinedFullName,
      guardianRelationship: guardianRelationshipInput,
      guardianPhone: guardianPhoneInput,
      guardianEmail: guardianEmailInput,
      completedPersonallyByAdult: singleParentalAcceptance,
      reviewedPrivacyPolicy: singleParentalAcceptance,
      reviewedTermsOfService: singleParentalAcceptance,
      reviewedFreePlanBenefits: singleParentalAcceptance,
      explicitConsentGiven: singleParentalAcceptance,
    };
    const check = validateParentalAuthorizationSubmission(payload, selectedLang);
    if (!check.valid) {
      setParentalMissingFields(check.missingFields || []);
      setParentalMissingRequirements(check.missingRequirements || []);
      setInputError(check.error || (isES ? 'Verifica los datos ingresados.' : 'Please verify the entered fields.'));
      return;
    }
    setParentalMissingFields([]);
    setParentalMissingRequirements([]);
    setInputError(null);
    onSubmitParentalAuthorization?.(payload);
  };

  const handleCountrySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = countryInput.trim();
    if (!cleaned) {
      setInputError(
        isES
          ? 'Por favor selecciona el país donde vives actualmente.'
          : 'Please select the country where you currently live.'
      );
      return;
    }
    setInputError(null);
    onConfirmCountry(cleaned);
  };

  const handleTeacherReferralSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (referralChoice === null) {
      setInputError(
        isES
          ? 'Por favor elige Sí o No para continuar.'
          : 'Please choose Yes or No to continue.'
      );
      return;
    }
    if (referralChoice === 'no') {
      setInputError(null);
      onConfirmTeacherReferral({
        referredByTeacher: false,
        referringTeacherName: '',
        referringTeacherId: null,
        referringTeacherRegistered: false,
        referralAuthorizationGranted: false,
      });
      return;
    }
    const cleanedTeacher = referralTeacherName.trim();
    if (!cleanedTeacher) {
      setInputError(
        isES
          ? 'Por favor escribe el nombre del profesor o profesora.'
          : 'Please enter the teacher’s name.'
      );
      return;
    }
    setInputError(null);
    let resolvedMatch = teacherLookupMatch;
    if (
      !resolvedMatch ||
      !resolvedMatch.teacherName ||
      resolvedMatch.teacherName.toLowerCase() !== cleanedTeacher.toLowerCase()
    ) {
      try {
        resolvedMatch = await lookupRegisteredTeacher(cleanedTeacher);
      } catch {
        resolvedMatch = null;
      }
    }
    const isMinor = isMinorAge(state.answers.age);
    const isRegistered = Boolean(resolvedMatch?.registered);
    onConfirmTeacherReferral({
      referredByTeacher: true,
      referringTeacherName: resolvedMatch?.teacherName || cleanedTeacher,
      referringTeacherId: resolvedMatch?.teacherId || null,
      referringTeacherRegistered: isRegistered,
      referralAuthorizationGranted: !isMinor && isRegistered && referralAuthGranted,
    });
  };

  const toggleInterestChoice = (label: string) => {
    const cleaned = label.trim();
    if (!cleaned) return;
    setSelectedInterests((prev) => {
      const exists = prev.some((i) => i.toLowerCase() === cleaned.toLowerCase());
      if (exists) {
        setInputError(null);
        return prev.filter((i) => i.toLowerCase() !== cleaned.toLowerCase());
      }
      if (prev.length >= 4) {
        setInputError(
          isES
            ? 'Puedes elegir hasta 4 intereses personales.'
            : 'You can select up to 4 personal interests.'
        );
        return prev;
      }
      setInputError(null);
      return [...prev, cleaned];
    });
  };

  const handleAddCustomInterest = () => {
    const cleaned = customInterestInput.trim().replace(/\s+/g, ' ').split(' ').slice(0, 4).join(' ').trim();
    if (!cleaned) return;
    if (selectedInterests.length >= 4) {
      setInputError(
        isES
          ? 'Ya tienes 4 intereses. Quita uno si deseas cambiarlo.'
          : 'You already have 4 interests. Remove one to replace it.'
      );
      return;
    }
    if (!selectedInterests.some((i) => i.toLowerCase() === cleaned.toLowerCase())) {
      setSelectedInterests((prev) => [...prev, cleaned]);
    }
    setCustomInterestInput('');
    setInputError(null);
  };

  const handleInterestsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizePersonalInterests(selectedInterests, 4);
    if (cleaned.length === 0) {
      setInputError(
        isES
          ? 'Elige o escribe tus 4 intereses personales relacionados con tu ruta.'
          : 'Please pick or type your 4 personal interests related to your path.'
      );
      return;
    }
    setInputError(null);
    onConfirmInterests(cleaned);
  };

  const handleWeeklyTimeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseWeeklyHoursValue(customHoursInput);
    if (parsed === null) {
      setInputError(
        isES
          ? 'Por favor ingresa un número válido entre 1 y 40 horas por semana.'
          : 'Please enter a valid number between 1 and 40 hours per week.'
      );
      return;
    }
    setInputError(null);
    onConfirmWeeklyTime(parsed);
  };

  const handleAddScheduleBlock = () => {
    if (selectedDays.length === 0) {
      setInputError(
        isES
          ? 'Selecciona al menos un día de la semana.'
          : 'Please select at least one day of the week.'
      );
      return;
    }
    if (parseTimeToMinutes(endTimeInput) <= parseTimeToMinutes(startTimeInput)) {
      setInputError(
        isES
          ? 'La hora de fin debe ser posterior a la hora de inicio.'
          : 'End time must be later than start time.'
      );
      return;
    }
    setInputError(null);
    const additions: StudentScheduleWindow[] = selectedDays.map((dayOfWeek) => ({
      dayOfWeek,
      enabled: true,
      startTime: startTimeInput,
      endTime: endTimeInput,
      repeats: true,
    }));
    setScheduleBlocks((prev) => buildMultiBlockScheduleWindows([...prev, ...additions]));
  };

  const handleRemoveScheduleBlock = (target: StudentScheduleWindow) => {
    setScheduleBlocks((prev) =>
      prev.filter(
        (b) =>
          !(
            b.dayOfWeek === target.dayOfWeek &&
            b.startTime === target.startTime &&
            b.endTime === target.endTime
          )
      )
    );
  };

  const buildScheduleFromInputs = (): StudentScheduleWindow[] | null => {
    if (scheduleBlocks.length > 0) {
      setInputError(null);
      return buildMultiBlockScheduleWindows(scheduleBlocks);
    }
    if (selectedDays.length === 0) {
      setInputError(
        isES
          ? 'Selecciona al menos un día de la semana.'
          : 'Please select at least one day of the week.'
      );
      return null;
    }
    if (parseTimeToMinutes(endTimeInput) <= parseTimeToMinutes(startTimeInput)) {
      setInputError(
        isES
          ? 'La hora de fin debe ser posterior a la hora de inicio.'
          : 'End time must be later than start time.'
      );
      return null;
    }
    setInputError(null);
    return buildMultiBlockScheduleWindows(
      selectedDays.map((dayOfWeek) => ({
        dayOfWeek,
        enabled: true,
        startTime: startTimeInput,
        endTime: endTimeInput,
        repeats: true,
      }))
    );
  };

  const handleScheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const merged = buildScheduleFromInputs();
    if (!merged || merged.length === 0) return;
    onConfirmSchedule(merged);
  };

  const toggleScheduleDay = (dayOfWeek: number) => {
    setSelectedDays((prev) =>
      prev.includes(dayOfWeek) ? prev.filter((d) => d !== dayOfWeek) : [...prev, dayOfWeek]
    );
  };

  const summaryRows: Array<{
    step: WelcomeQuestionnaireStep;
    label: string;
    value: string;
    editable?: boolean;
  }> = [
    {
      step: 'name',
      label: isES ? 'Nombre' : 'Name',
      value: [state.answers.firstName, state.answers.lastName].filter(Boolean).join(' '),
    },
    {
      step: 'age',
      label: isES ? 'Edad' : 'Age',
      value:
        state.answers.age !== null
          ? isES
            ? `${state.answers.age} años`
            : `${state.answers.age} years old`
          : '',
    },
    ...(isMinorAge(state.answers.age) && state.answers.parentalAuthorization?.guardianFullName
      ? [
          {
            step: 'parental_authorization' as WelcomeQuestionnaireStep,
            label: isES ? 'Padre, madre o tutor legal' : 'Parent or legal guardian',
            value: [
              state.answers.parentalAuthorization.guardianFullName,
              state.answers.parentalAuthorization.guardianRelationship,
              state.answers.parentalAuthorization.guardianPhone,
              state.answers.parentalAuthorization.guardianEmail,
              isES ? '(Verificación pendiente)' : '(Verification pending)',
            ]
              .filter(Boolean)
              .join(' · '),
          },
        ]
      : []),
    {
      step: 'country_of_residence',
      label: isES ? 'País de residencia' : 'Country of residence',
      value: state.answers.countryOfResidence || '',
    },
    {
      step: 'track',
      label: isES ? 'Perfil' : 'Track',
      value: getOptionLabel('track', state.answers.track, selectedLang),
      editable: !shouldAutoAssignStudentForAge(state.answers.age),
    },
  ];

  if (state.answers.track === 'ESTUDIO') {
    summaryRows.push(
      {
        step: 'student_school_level',
        label: isES ? 'Grado escolar' : 'School grade',
        value: getOptionLabel('student_school_level', state.answers.schoolLevel, selectedLang),
      },
      {
        step: 'student_goal',
        label: isES ? 'Objetivo' : 'Goal',
        value: getOptionLabel('student_goal', state.answers.academicGoal, selectedLang),
      }
    );
  } else if (state.answers.track === 'VIAJANTE') {
    summaryRows.push({
      step: 'traveler_goal',
      label: isES ? 'Enfoque de viaje' : 'Travel focus',
      value: getOptionLabel('traveler_goal', state.answers.travelerGoal, selectedLang),
    });
  } else if (state.answers.track === 'PROFESSIONAL') {
    summaryRows.push(
      {
        step: 'prof_goal',
        label: isES ? 'Meta profesional' : 'Professional goal',
        value: getOptionLabel('prof_goal', state.answers.profSubGoal, selectedLang),
      },
      {
        step: 'prof_interest',
        label: isES ? 'Área de interés' : 'Area of interest',
        value: getOptionLabel('prof_interest', state.answers.profInterest, selectedLang),
      }
    );
  } else if (state.answers.track === 'DOCENTES') {
    summaryRows.push(
      {
        step: 'teacher_org',
        label: isES ? 'Organización' : 'Organization',
        value: getOptionLabel('teacher_org', state.answers.teacherOrg, selectedLang),
      },
      {
        step: 'teacher_modality',
        label: isES ? 'Modalidad' : 'Modality',
        value: getOptionLabel('teacher_modality', state.answers.teacherModality, selectedLang),
      }
    );
  }

  summaryRows.push(
    {
      step: 'personal_interests',
      label: isES ? 'Intereses personales' : 'Personal interests',
      value: (state.answers.personalInterests || []).join(', '),
    },
    {
      step: 'student_weekly_time',
      label: isES ? 'Meta semanal de estudio' : 'Weekly study goal',
      value: formatWeeklyHoursLabel(state.answers.studentWeeklyHours, selectedLang),
    },
    {
      step: 'student_schedule',
      label: isES ? 'Disponibilidad semanal' : 'Weekly availability',
      value: formatStudentScheduleSummary(state.answers.studentSchedule, selectedLang),
    }
  );

  if (state.answers.track !== 'DOCENTES') {
    summaryRows.push({
      step: 'english_level',
      label: isES ? 'Nivel de inglés' : 'English level',
      value: getOptionLabel('english_level', state.answers.englishLevel, selectedLang),
    });
    if (state.answers.referredByTeacher !== null) {
      summaryRows.push({
        step: 'teacher_referral',
        label: isES ? 'Recomendado por profesor' : 'Referred by teacher',
        value:
          state.answers.referredByTeacher && state.answers.referringTeacherName
            ? state.answers.referringTeacherName
            : isES
              ? 'No'
              : 'No',
      });
    }
  }

  // Single active index-card folder tab reflecting the exact current line of questioning + stage fraction
  const stepOrder = getQuestionnaireStepOrder(state.answers.track, state.answers.age);
  const currentStepIndex = Math.max(0, stepOrder.indexOf(state.step));
  const displayTotalSteps = stepOrder.length;
  const stageFraction = `${currentStepIndex + 1}/${displayTotalSteps}`;

  const stageTitleMap: Record<WelcomeQuestionnaireStep, { es: string; en: string }> = {
    name: { es: 'Nombre', en: 'Name' },
    age: { es: 'Edad', en: 'Age' },
    parental_authorization: { es: 'Autorización', en: 'Authorization' },
    country_of_residence: { es: 'País', en: 'Country' },
    track: { es: 'Perfil', en: 'Track' },
    student_school_level: { es: 'Nivel Escolar', en: 'School Level' },
    student_goal: { es: 'Objetivo', en: 'Goal' },
    traveler_goal: { es: 'Enfoque de Viaje', en: 'Travel Focus' },
    personal_interests: { es: 'Intereses', en: 'Interests' },
    student_weekly_time: { es: 'Meta Semanal', en: 'Study Goal' },
    student_schedule: { es: 'Disponibilidad', en: 'Availability' },
    prof_goal: { es: 'Meta Profesional', en: 'Career Goal' },
    prof_interest: { es: 'Área de Interés', en: 'Area of Interest' },
    teacher_org: { es: 'Organización', en: 'Organization' },
    teacher_modality: { es: 'Modalidad', en: 'Modality' },
    english_level: { es: 'Nivel de Inglés', en: 'English Level' },
    teacher_referral: { es: 'Profesor', en: 'Teacher' },
    review_approval: { es: 'Resumen', en: 'Review' },
    completed: { es: 'Mi Perfil', en: 'My Profile' },
  };
  const currentStageTitle = isES
    ? stageTitleMap[state.step]?.es || 'Perfil'
    : stageTitleMap[state.step]?.en || 'Profile';

  const canGoPrev = state.step === 'completed' || currentStepIndex > 0;

  const handleNavPrev = () => {
    if (!canGoPrev) return;
    if (state.step === 'completed') {
      onEditStep('review_approval');
      return;
    }
    const prevStep = stepOrder[currentStepIndex - 1];
    if (prevStep) onEditStep(prevStep);
  };

  const navIconButtonClass = isDarkMode
    ? 'w-[28px] h-[28px] rounded-full border-[1.5px] border-slate-100 text-slate-100 hover:bg-[#00FFFF] hover:border-[#00FFFF] hover:text-[#0D1E4A] inline-flex items-center justify-center transition-colors cursor-pointer'
    : 'w-[28px] h-[28px] rounded-full border-[1.5px] border-[#0D1E4A] text-[#0D1E4A] hover:bg-[#00FFFF] hover:border-[#0D1E4A] hover:text-[#0D1E4A] inline-flex items-center justify-center transition-colors cursor-pointer';

  return (
    <div
      className="my-2 w-full text-left"
      style={{ fontFamily: "'Raleway', sans-serif" }}
      data-testid="welcome-questionnaire-card"
      onPointerDown={() => onUserActivity?.()}
      onKeyDown={() => onUserActivity?.()}
    >
      {/* Active Line-of-Questioning Folder Tab + Flush-Left Navigation Icons */}
      <div className="w-full flex items-end justify-start gap-5 relative pt-1 px-[14px] sm:px-[15px] z-10 max-w-full">
        <div
          data-testid={`onboarding-folder-tab-${state.step}`}
          className={`relative h-[52px] sm:h-[58px] px-4 sm:px-5 min-w-0 flex-initial flex flex-col items-center justify-center rounded-t-[14px] sm:rounded-t-[16px] -mb-[2px] z-30 after:content-[''] after:absolute after:-bottom-[3px] after:left-0 after:right-0 after:h-[5px] after:z-30 transition-colors select-none ${folderBgClass} ${folderTabAfterClass}`}
        >
          {/* Right Concave Flare / Inverted Fillet */}
          <svg
            className="absolute -right-[13px] sm:-right-[14px] bottom-0 w-[13px] sm:w-[14px] h-[13px] sm:h-[14px] pointer-events-none overflow-visible transition-colors"
            viewBox="0 0 16 16"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M 0 0 L 0 16.5 L 16 16.5 Q 0 16.5 0 0 Z" />
          </svg>

          <span
            className={`text-[13.5px] sm:text-[14.5px] font-semibold leading-none text-center whitespace-nowrap ${
              isDarkMode ? 'text-slate-100' : 'text-[#1F1A14]'
            }`}
          >
            {currentStageTitle}
          </span>

          {/* Stage Fraction (e.g. 1/7 in black) or completion checkmark directly under tab title */}
          <div className="relative w-full h-[18px] flex items-center justify-center mt-1">
            {state.step === 'completed' ? (
              <span
                data-testid="onboarding-stage-completed-check"
                className="w-[17px] h-[17px] rounded-full bg-[#34A853] text-white inline-flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <Check className="w-[10px] h-[10px]" strokeWidth={3.4} />
              </span>
            ) : (
              <span
                data-testid="onboarding-stage-fraction"
                className={`text-[11px] sm:text-[11.5px] font-bold tracking-[0.04em] leading-none [font-variant-numeric:lining-nums_tabular-nums] ${
                  isDarkMode ? 'text-slate-100' : 'text-black'
                }`}
              >
                {stageFraction}
              </span>
            )}
          </div>
        </div>

        {/* Back navigation icon only on steps > 1 (no forward arrow on any onboarding step) */}
        {canGoPrev && (
          <div
            className="flex items-center gap-2 pb-2 shrink-0"
            data-testid="onboarding-stage-nav-icons"
          >
            <button
              type="button"
              onClick={handleNavPrev}
              data-testid="onboarding-nav-prev-btn"
              title={isES ? 'Pregunta anterior' : 'Previous step'}
              aria-label={isES ? 'Pregunta anterior' : 'Previous step'}
              className={navIconButtonClass}
            >
              <ChevronLeft className="w-[15px] h-[15px]" strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Main IndexCard Body — exact var(--index-card-bg) frame */}
      <div
        className={`rounded-b-[24px] sm:rounded-b-[28px] rounded-t-[14px] sm:rounded-t-[18px] p-3.5 sm:p-5 shadow-xs relative z-0 transition-colors duration-500 ease-out ${
          isDarkMode ? 'bg-slate-800/90' : 'bg-[var(--index-card-bg)]'
        }`}
      >
        {/* Crisp Inner White Card — exact match to MI PERFIL & MEMBRESÍA */}
        <div
          className={`w-full rounded-[16px] px-5 sm:px-6 py-5 sm:py-6 text-left transition-colors ${innerCardClass}`}
        >
          {state.step === 'completed' && state.isDemoMode && state.demoSavedPreview ? (
            <div className="space-y-4" data-testid="demo-onboarding-completed-preview">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 w-[20px] h-[20px] rounded-full bg-[#34A853] text-white inline-flex items-center justify-center shrink-0">
                  <Check className="w-[12px] h-[12px]" strokeWidth={3.2} />
                </span>
                <p className={`text-[14.5px] leading-relaxed font-normal ${primaryTextClass}`}>
                  {isES
                    ? 'Perfil creado. Así quedan registrados tus datos en Mi Perfil (en modo demo tu cuenta real no fue modificada):'
                    : 'Profile created. Here is your new profile in My Profile (in demo mode your real account was not modified):'}
                </p>
              </div>

              <div className={`divide-y border-t border-b ${dividerClass}`}>
                {[
                  { label: isES ? 'Nombre' : 'Name', value: state.demoSavedPreview.name },
                  {
                    label: isES ? 'Edad' : 'Age',
                    value:
                      typeof state.demoSavedPreview.age === 'number'
                        ? `${state.demoSavedPreview.age} ${isES ? 'años' : 'years'}`
                        : '',
                  },
                  {
                    label: isES ? 'País de residencia' : 'Country of residence',
                    value: state.demoSavedPreview.country || '',
                  },
                  {
                    label: isES ? 'Protección de menores' : 'Minor protection',
                    value: isMinorAge(state.demoSavedPreview.age)
                      ? isES
                        ? 'Activa automáticamente (< 18)'
                        : 'Active automatically (< 18)'
                      : isES
                        ? 'Adulto (18+)'
                        : 'Adult (18+)',
                  },
                  { label: isES ? 'Perfil' : 'Track', value: state.demoSavedPreview.category },
                  {
                    label: isES ? 'Educación / Organización' : 'Education / Org',
                    value: state.demoSavedPreview.education,
                  },
                  { label: isES ? 'Meta' : 'Goal', value: state.demoSavedPreview.goal },
                  {
                    label: isES ? 'Intereses personales' : 'Personal Interests',
                    value: state.demoSavedPreview.interests,
                  },
                  {
                    label: isES ? 'Tiempo disponible' : 'Weekly Time',
                    value:
                      formatWeeklyHoursLabel(
                        (state.demoSavedPreview.onboardingResponses as any)?.studentWeeklyHours,
                        selectedLang
                      ) || state.demoSavedPreview.timePerWeek,
                  },
                  {
                    label: isES ? 'Horario disponible' : 'Available Schedule',
                    value: formatStudentScheduleSummary(
                      (state.demoSavedPreview.onboardingResponses as any)?.studentSchedule,
                      selectedLang
                    ),
                  },
                  {
                    label: isES ? 'Nivel de Inglés' : 'English Level',
                    value: state.demoSavedPreview.levelEstimate,
                  },
                  {
                    label: isES ? 'Permisos / Rol del servidor' : 'Server Role / Permissions',
                    value: isES ? 'Sin cambios' : 'Unchanged',
                  },
                ]
                  .filter((r) => r.value)
                  .map((row) => (
                    <div
                      key={row.label}
                      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4 py-2.5"
                    >
                      <span
                        className={`text-[11px] font-bold uppercase tracking-[0.03em] ${mutedTextClass}`}
                      >
                        {row.label}
                      </span>
                      <span className={`text-[14px] font-semibold sm:text-right ${headingTextClass}`}>
                        {row.value}
                      </span>
                    </div>
                  ))}
              </div>

              {/* Footer Divider & Primary Action — open temporary MI PERFIL */}
              <div className={`pt-4 border-t ${dividerClass} flex flex-wrap items-center justify-between gap-4`}>
                <div className="flex flex-wrap items-center gap-5">
                  {onOpenProfile && (
                    <button
                      type="button"
                      onClick={onOpenProfile}
                      className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                    >
                      <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                        <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                      </span>
                      <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight whitespace-nowrap">
                        {isES ? 'Ir a Mi Perfil' : 'Go to My Profile'}
                      </span>
                    </button>
                  )}
                </div>
                {onExitDemo && (
                  <button
                    type="button"
                    onClick={onExitDemo}
                    className={`bg-transparent border-0 p-0 text-[13px] font-medium hover:underline cursor-pointer transition-colors ${mutedTextClass}`}
                  >
                    {isES ? 'Salir del Demo' : 'Exit Demo'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-5">
              {robotSrc && (
                <img
                  src={robotSrc}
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
                  onClick={onRobotClick}
                  title={isES ? 'Haz clic para hablar con Voyager' : 'Click to talk with Voyager'}
                  data-testid="onboarding-card-robot"
                  className={`w-[80px] h-[80px] sm:w-[92px] sm:h-[92px] object-contain animate-float-zero-g select-none shrink-0 transition-transform ${
                    onRobotClick ? 'cursor-pointer hover:scale-105 active:scale-95' : ''
                  } ${!isDarkMode ? 'mix-blend-multiply' : ''}`}
                />
              )}
              <div className="flex-1 min-w-0 w-full">

              {/* Step: Typed Name (never auto-filled by voice; labels moved inside inputs) */}
              {state.step === 'name' && (
                <form onSubmit={handleNameSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <input
                        type="text"
                        value={firstNameInput}
                        onChange={(e) => setFirstNameInput(e.target.value)}
                        aria-label={isES ? 'Nombre' : 'First name'}
                        placeholder={isES ? 'Nombre *' : 'First name *'}
                        autoComplete="given-name"
                        data-testid="onboarding-first-name-input"
                        className={`w-full transition-colors ${inputClass}`}
                      />
                    </div>
                    <div>
                      <input
                        type="text"
                        value={lastNameInput}
                        onChange={(e) => setLastNameInput(e.target.value)}
                        aria-label={isES ? 'Apellido' : 'Last name'}
                        placeholder={isES ? 'Apellido *' : 'Last name *'}
                        autoComplete="family-name"
                        data-testid="onboarding-last-name-input"
                        className={`w-full transition-colors ${inputClass}`}
                      />
                    </div>
                  </div>
                  {inputError && (
                    <p className="text-[13px] font-semibold text-[#DC2626]">{inputError}</p>
                  )}

                  {/* Footer Action Bar — green checkmark CTA */}
                  <div className="pt-1 flex flex-wrap items-center justify-between gap-4">
                    <button
                      type="submit"
                      className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                    >
                      <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                        <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                      </span>
                      <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight whitespace-nowrap">
                        {isES ? 'Confirma nombre' : 'Confirm name'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {/* Step: Age (strictly empty until student responds; confirmation button reads "¿Es esta tu edad?") */}
              {state.step === 'age' && (
                <form onSubmit={handleAgeSubmit} className="space-y-3.5">
                  <div className="max-w-[160px]">
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={ageInput}
                      onChange={(e) => {
                        onUserActivity?.();
                        setAgeInput(e.target.value);
                      }}
                      aria-label={isES ? 'Edad' : 'Age'}
                      placeholder={isES ? 'Edad' : 'Age'}
                      data-testid="onboarding-age-input"
                      className={`w-full transition-colors [font-variant-numeric:lining-nums_tabular-nums] ${inputClass}`}
                    />
                  </div>
                  {inputError && (
                    <p className="text-[13px] font-semibold text-[#DC2626]">{inputError}</p>
                  )}

                  {/* Footer Action Bar — green checkmark CTA */}
                  <div className="pt-0.5 flex flex-wrap items-center justify-between gap-4">
                    <button
                      type="submit"
                      data-testid="confirm-age-btn"
                      className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                    >
                      <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                        <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                      </span>
                      <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight whitespace-nowrap">
                        {isES ? AGE_CONFIRM_BUTTON_ES : AGE_CONFIRM_BUTTON_EN}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {/* Step: Mandatory Parental Authorization for Minors (< 18) */}
              {state.step === 'parental_authorization' && (() => {
                const phase = state.answers.parentalAuthorization?.phase || 'AWAITING_ADULT_PRESENCE';
                const neutralOutlinePillClass = isDarkMode
                  ? 'px-4 py-2.5 rounded-full border-[1pt] border-slate-200 bg-transparent hover:bg-[#00FFFF] hover:border-[#00FFFF] hover:text-[#0D1E4A] text-slate-100 text-[13.5px] font-medium transition-colors cursor-pointer'
                  : 'px-4 py-2.5 rounded-full border-[1pt] border-black bg-transparent hover:bg-[#00FFFF] hover:text-[#0D1E4A] text-black text-[13.5px] font-medium transition-colors cursor-pointer';

                if (phase === 'AWAITING_ADULT_PRESENCE') {
                  return (
                    <div className="space-y-4" data-testid="parental-awaiting-adult-panel">
                      <div className="flex items-center gap-2.5">
                        <AlertTriangle
                          data-testid="parental-awaiting-warning-icon"
                          className="w-[24px] h-[24px] text-[#D9A830] shrink-0"
                          strokeWidth={2.2}
                          aria-label={isES ? 'Se requiere autorización de un adulto' : 'Parental authorization required'}
                        />
                      </div>
                      <div className="flex flex-col items-start gap-2.5">
                        <button
                          type="button"
                          data-testid="parental-adult-present-btn"
                          onClick={() => {
                            onUserActivity?.();
                            onParentalAdultPresent?.();
                          }}
                          className={neutralOutlinePillClass}
                        >
                          {isES ? 'Mi mamá, papá o tutor está aquí' : 'My parent or legal guardian is here'}
                        </button>
                        <button
                          type="button"
                          data-testid="parental-pause-btn"
                          onClick={() => {
                            onUserActivity?.();
                            onPauseParentalAuthorization?.();
                          }}
                          className={neutralOutlinePillClass}
                        >
                          {isES ? 'No está disponible ahora (pausar)' : 'Not available right now (pause)'}
                        </button>
                      </div>
                    </div>
                  );
                }

                if (phase === 'PAUSED_AWAITING_ADULT') {
                  return (
                    <div className="space-y-3.5" data-testid="parental-paused-panel">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle
                          className="w-[20px] h-[20px] text-[#D9A830] shrink-0 mt-0.5"
                          strokeWidth={2.2}
                          aria-hidden="true"
                        />
                        <p className={`text-[14px] leading-relaxed font-normal ${primaryTextClass}`}>
                          {isES
                            ? 'El registro está en pausa esperando a tu mamá, papá o tutor legal. Solo guardamos la información permitida en esta etapa y todavía no se activa el plan gratuito ni las funciones educativas.'
                            : 'Onboarding is paused while waiting for your parent or legal guardian. Only information permitted at this stage is saved, and neither the free plan nor educational features are granted yet.'}
                        </p>
                      </div>
                      <div>
                        <button
                          type="button"
                          data-testid="parental-resume-adult-present-btn"
                          onClick={() => {
                            onUserActivity?.();
                            onParentalAdultPresent?.();
                          }}
                          className={neutralOutlinePillClass}
                        >
                          {isES ? 'Mi mamá, papá o tutor ya está aquí' : 'My parent or legal guardian is here now'}
                        </button>
                      </div>
                    </div>
                  );
                }

                const hasMissing = (key: ParentalMissingFieldKey) =>
                  parentalMissingFields.includes(key);
                const clearFieldMissing = (key: ParentalMissingFieldKey) => {
                  if (parentalMissingFields.includes(key)) {
                    setParentalMissingFields((prev) => prev.filter((k) => k !== key));
                  }
                };

                return (
                  <form
                    onSubmit={handleParentalAuthSubmit}
                    noValidate
                    className="space-y-3.5"
                    data-testid="parental-adult-form"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          className={`${fieldLabelClass} inline-flex items-center gap-1.5`}
                          htmlFor="guardian-first-name"
                        >
                          <span>{isES ? 'Nombre *' : 'First name *'}</span>
                          {hasMissing('guardianFirstName') && (
                            <AlertTriangle
                              className="w-[14px] h-[14px] text-[#DC2626] shrink-0"
                              strokeWidth={2.4}
                              aria-hidden="true"
                            />
                          )}
                        </label>
                        <input
                          id="guardian-first-name"
                          type="text"
                          value={guardianFirstNameInput}
                          onChange={(e) => {
                            onUserActivity?.();
                            setGuardianFirstNameInput(e.target.value);
                            clearFieldMissing('guardianFirstName');
                          }}
                          placeholder={isES ? 'Nombre' : 'First name'}
                          data-testid="guardian-first-name-input"
                          className={`w-full transition-colors ${inputClass} ${
                            hasMissing('guardianFirstName') ? '!border-[#DC2626]' : ''
                          }`}
                        />
                      </div>
                      <div>
                        <label
                          className={`${fieldLabelClass} inline-flex items-center gap-1.5`}
                          htmlFor="guardian-last-name"
                        >
                          <span>{isES ? 'Apellido *' : 'Last name *'}</span>
                          {hasMissing('guardianLastName') && (
                            <AlertTriangle
                              className="w-[14px] h-[14px] text-[#DC2626] shrink-0"
                              strokeWidth={2.4}
                              aria-hidden="true"
                            />
                          )}
                        </label>
                        <input
                          id="guardian-last-name"
                          type="text"
                          value={guardianLastNameInput}
                          onChange={(e) => {
                            onUserActivity?.();
                            setGuardianLastNameInput(e.target.value);
                            clearFieldMissing('guardianLastName');
                          }}
                          placeholder={isES ? 'Apellido' : 'Last name'}
                          data-testid="guardian-last-name-input"
                          className={`w-full transition-colors ${inputClass} ${
                            hasMissing('guardianLastName') ? '!border-[#DC2626]' : ''
                          }`}
                        />
                      </div>
                      <div>
                        <label
                          className={`${fieldLabelClass} inline-flex items-center gap-1.5`}
                          htmlFor="guardian-relationship"
                        >
                          <span>{isES ? 'Relación con el estudiante *' : 'Relationship to student *'}</span>
                          {hasMissing('guardianRelationship') && (
                            <AlertTriangle
                              className="w-[14px] h-[14px] text-[#DC2626] shrink-0"
                              strokeWidth={2.4}
                              aria-hidden="true"
                            />
                          )}
                        </label>
                        <select
                          id="guardian-relationship"
                          value={guardianRelationshipInput}
                          onChange={(e) => {
                            onUserActivity?.();
                            setGuardianRelationshipInput(e.target.value);
                            clearFieldMissing('guardianRelationship');
                          }}
                          data-testid="guardian-relationship-select"
                          className={`w-full transition-colors cursor-pointer ${inputClass} ${
                            hasMissing('guardianRelationship') ? '!border-[#DC2626]' : ''
                          }`}
                        >
                          <option value="">
                            {isES ? 'Selecciona la relación' : 'Select relationship'}
                          </option>
                          {GUARDIAN_RELATIONSHIP_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.labelES}>
                              {isES ? opt.labelES : opt.labelEN}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          className={`${fieldLabelClass} inline-flex items-center gap-1.5`}
                          htmlFor="guardian-phone"
                        >
                          <span>{isES ? 'Número de teléfono *' : 'Phone number *'}</span>
                          {hasMissing('guardianPhone') && (
                            <AlertTriangle
                              className="w-[14px] h-[14px] text-[#DC2626] shrink-0"
                              strokeWidth={2.4}
                              aria-hidden="true"
                            />
                          )}
                        </label>
                        <input
                          id="guardian-phone"
                          type="tel"
                          value={guardianPhoneInput}
                          onChange={(e) => {
                            onUserActivity?.();
                            setGuardianPhoneInput(e.target.value);
                            clearFieldMissing('guardianPhone');
                          }}
                          placeholder={isES ? 'Ej. +1 555 123 4567' : 'e.g. +1 555 123 4567'}
                          data-testid="guardian-phone-input"
                          className={`w-full transition-colors ${inputClass} ${
                            hasMissing('guardianPhone') ? '!border-[#DC2626]' : ''
                          }`}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label
                          className={`${fieldLabelClass} inline-flex items-center gap-1.5`}
                          htmlFor="guardian-email"
                        >
                          <span>{isES ? 'Correo electrónico *' : 'Email address *'}</span>
                          {hasMissing('guardianEmail') && (
                            <AlertTriangle
                              className="w-[14px] h-[14px] text-[#DC2626] shrink-0"
                              strokeWidth={2.4}
                              aria-hidden="true"
                            />
                          )}
                        </label>
                        <input
                          id="guardian-email"
                          type="email"
                          value={guardianEmailInput}
                          onChange={(e) => {
                            onUserActivity?.();
                            setGuardianEmailInput(e.target.value);
                            clearFieldMissing('guardianEmail');
                          }}
                          placeholder={isES ? 'correo@ejemplo.com' : 'email@example.com'}
                          data-testid="guardian-email-input"
                          className={`w-full transition-colors ${inputClass} ${
                            hasMissing('guardianEmail') ? '!border-[#DC2626]' : ''
                          }`}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-1">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={singleParentalAcceptance}
                          onChange={(e) => {
                            onUserActivity?.();
                            setSingleParentalAcceptance(e.target.checked);
                            clearFieldMissing('acceptance');
                          }}
                          data-testid="guardian-single-acceptance-checkbox"
                          className="mt-0.5 h-4 w-4 rounded border-[#0D1E4A] cursor-pointer shrink-0"
                        />
                        <span className={`text-[12.5px] leading-snug font-normal ${primaryTextClass}`}>
                          {isES
                            ? 'Confirmo que soy el padre, madre o tutor legal, completé personalmente esta información y acepto la '
                            : 'I confirm I am the parent or legal guardian, personally completed this information, and accept the '}
                          <button
                            type="button"
                            onClick={() => onOpenPrivacyPolicy?.()}
                            className="underline font-semibold bg-transparent border-0 p-0 cursor-pointer text-inherit"
                          >
                            {isES ? 'Política de Privacidad' : 'Privacy Policy'}
                          </button>
                          {isES ? ', los ' : ', '}
                          <button
                            type="button"
                            onClick={() => onOpenTermsOfService?.()}
                            className="underline font-semibold bg-transparent border-0 p-0 cursor-pointer text-inherit"
                          >
                            {isES ? 'Términos de Servicio' : 'Terms of Service'}
                          </button>
                          {isES ? ' y los ' : ', and '}
                          <button
                            type="button"
                            onClick={() => setShowFreePlanBenefitsPreview((v) => !v)}
                            className="underline font-semibold bg-transparent border-0 p-0 cursor-pointer text-inherit"
                          >
                            {isES ? 'beneficios del plan gratuito Discover Voyager' : 'Discover Voyager free-plan benefits'}
                          </button>
                          .
                        </span>
                      </label>
                      {showFreePlanBenefitsPreview && (
                        <div
                          data-testid="guardian-free-plan-details"
                          className={`ml-6 rounded-[8px] border px-3 py-2 text-[12px] leading-snug ${
                            isDarkMode
                              ? 'border-slate-700 bg-slate-800/60 text-slate-200'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#162946]'
                          }`}
                        >
                          {isES
                            ? 'Discover Voyager ($0/mes): evaluación diagnóstica gratuita, 1 hora mensual de práctica educativa con renovación mensual, sin tarjeta de crédito y sin obligación de compra.'
                            : 'Discover Voyager ($0/month): free diagnostic assessment, 1 monthly hour of educational practice renewed each month, no credit card required, and no obligation to buy.'}
                        </div>
                      )}
                    </div>

                    {inputError && (
                      <div
                        data-testid="parental-validation-warning"
                        role="alert"
                        className="flex items-start gap-2 text-[13px] font-semibold text-[#DC2626]"
                      >
                        <AlertTriangle
                          className="w-[17px] h-[17px] text-[#DC2626] shrink-0 mt-0.5"
                          strokeWidth={2.3}
                          aria-hidden="true"
                        />
                        <span>
                          {parentalMissingRequirements.length > 0
                            ? isES
                              ? `Faltan los siguientes requisitos: ${parentalMissingRequirements.join(', ')}.`
                              : `Missing required information: ${parentalMissingRequirements.join(', ')}.`
                            : inputError}
                        </span>
                      </div>
                    )}

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-4">
                      <button
                        type="submit"
                        data-testid="submit-parental-auth-btn"
                        className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                      >
                        <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                          <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                        </span>
                        <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight whitespace-nowrap">
                          {isES ? 'Confirma autorización parental' : 'Confirm parental authorization'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUserActivity?.();
                          onPauseParentalAuthorization?.();
                        }}
                        className={`bg-transparent border-0 p-0 text-[12.5px] font-medium hover:underline cursor-pointer ${mutedTextClass}`}
                      >
                        {isES ? 'Pausar para después' : 'Pause for later'}
                      </button>
                    </div>
                  </form>
                );
              })()}

              {/* Step: Country of Residence (dropdown only — no duplicate country button rows; never assumes nationality or timezone) */}
              {state.step === 'country_of_residence' && (
                <form onSubmit={handleCountrySubmit} className="space-y-4" data-testid="country-of-residence-form">
                  <div className="max-w-[300px]">
                    <select
                      value={countryInput}
                      onChange={(e) => {
                        onUserActivity?.();
                        setCountryInput(e.target.value);
                      }}
                      aria-label={isES ? 'Selecciona el país donde vives' : 'Select the country where you live'}
                      data-testid="onboarding-country-select"
                      className={`w-full transition-colors cursor-pointer ${inputClass}`}
                    >
                      <option value="">
                        {isES ? 'Selecciona el país donde vives' : 'Select the country where you live'}
                      </option>
                      {COUNTRY_OF_RESIDENCE_OPTIONS.map((c) => (
                        <option key={c.id} value={c.labelES}>
                          {isES ? c.labelES : c.labelEN}
                        </option>
                      ))}
                    </select>
                  </div>
                  {inputError && (
                    <p className="text-[13px] font-semibold text-[#DC2626]">{inputError}</p>
                  )}
                  <div className="pt-0.5 flex flex-wrap items-center justify-between gap-4">
                    <button
                      type="submit"
                      data-testid="confirm-country-btn"
                      className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                    >
                      <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                        <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                      </span>
                      <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight whitespace-nowrap">
                        {isES ? 'Confirma país' : 'Confirm country'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {/* Step: Age-adaptive Personal Interests (6 suggestions, pick up to 4 + custom) */}
              {state.step === 'personal_interests' && (() => {
                const presets = getAgeAdaptiveInterestPresets({
                  age: state.answers.age,
                  track: state.answers.track,
                  schoolLevel: state.answers.schoolLevel,
                });
                const customPlaceholder = isES ? 'Agrega uno propio' : 'Add your own';
                const customOnes = selectedInterests.filter(
                  (item) =>
                    !presets.some(
                      (p) =>
                        p.labelES.toLowerCase() === item.toLowerCase() ||
                        p.labelEN.toLowerCase() === item.toLowerCase()
                    )
                );
                return (
                  <form onSubmit={handleInterestsSubmit} className="space-y-4" data-testid="personal-interests-form">
                    <div className="flex items-center justify-between gap-2">
                      <label className={`${fieldLabelClass} mb-0`}>
                        {isES ? 'Elige hasta 4 intereses' : 'Pick up to 4 interests'}
                      </label>
                      <span className={`text-[12px] font-bold [font-variant-numeric:lining-nums_tabular-nums] ${headingTextClass}`}>
                        {selectedInterests.length}/4
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" data-testid="personal-interests-grid">
                      {presets.map((preset) => {
                        const label = isES ? preset.labelES : preset.labelEN;
                        const active = selectedInterests.some(
                          (i) =>
                            i.toLowerCase() === preset.labelES.toLowerCase() ||
                            i.toLowerCase() === preset.labelEN.toLowerCase()
                        );
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => toggleInterestChoice(label)}
                            data-testid={`interest-preset-${preset.id}`}
                            aria-pressed={active}
                            className={`w-full px-3.5 py-2 rounded-full border text-[13px] font-semibold transition-colors cursor-pointer inline-flex items-center justify-start text-left ${
                              active
                                ? 'border-[#0D1E4A] bg-[#00FFFF] text-[#0D1E4A] hover:bg-[#00E5E5]'
                                : isDarkMode
                                  ? 'border-slate-500 bg-slate-950 text-slate-200 hover:border-[#00FFFF]'
                                  : 'border-[#0D1E4A] bg-white text-[#0D1E4A] hover:bg-[#F1F5F9]'
                            }`}
                          >
                            <span className="truncate">{label}</span>
                          </button>
                        );
                      })}
                      {customOnes.map((item) => (
                        <button
                          key={item}
                          type="button"
                          onClick={() => toggleInterestChoice(item)}
                          aria-pressed={true}
                          className="w-full px-3.5 py-2 rounded-full border border-[#0D1E4A] bg-[#00FFFF] text-[#0D1E4A] hover:bg-[#00E5E5] text-[13px] font-semibold transition-colors cursor-pointer inline-flex items-center justify-start text-left"
                        >
                          <span className="truncate">{item}</span>
                        </button>
                      ))}
                    </div>

                    {selectedInterests.length < 4 && (
                      <div className="flex items-center gap-2.5 pt-1">
                        <div className="flex-1 min-w-[180px] max-w-[300px]">
                          <input
                            type="text"
                            value={customInterestInput}
                            onChange={(e) => setCustomInterestInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddCustomInterest();
                              }
                            }}
                            aria-label={customPlaceholder}
                            placeholder={customPlaceholder}
                            data-testid="custom-interest-input"
                            className={`w-full transition-colors ${
                              isDarkMode
                                ? 'h-[40px] px-3 rounded-[10px] border border-slate-500 bg-slate-950 text-[13.5px] font-medium text-white placeholder-slate-400 focus:outline-none focus:border-slate-200'
                                : 'h-[40px] px-3 rounded-[10px] border border-[#0D1E4A] bg-white text-[13.5px] font-medium text-[#162946] placeholder-[#64748B] focus:outline-none focus:border-[#0D1E4A]'
                            }`}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleAddCustomInterest}
                          data-testid="add-custom-interest-btn"
                          title={isES ? 'Agregar interés' : 'Add interest'}
                          aria-label={isES ? 'Agregar interés' : 'Add interest'}
                          className="w-[40px] h-[40px] rounded-full border-[1.5px] border-[#0D1E4A] bg-[#00FFFF] text-[#0D1E4A] hover:bg-[#00E5E5] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                        >
                          <Plus className="w-[18px] h-[18px]" strokeWidth={2.6} aria-hidden="true" />
                        </button>
                      </div>
                    )}

                    {voyagerSelectedIndicator?.step === 'personal_interests' &&
                      Array.isArray(voyagerSelectedIndicator.value) && (
                        <div
                          data-testid="voyager-interests-checkmark"
                          className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#34A853] animate-fade-in"
                        >
                          <span className="inline-flex items-center justify-center w-[20px] h-[20px] rounded-full bg-[#34A853] text-white shrink-0">
                            <Check className="w-[12px] h-[12px] stroke-[3]" />
                          </span>
                          <span>
                            {(voyagerSelectedIndicator.value as string[]).join(', ')}
                          </span>
                        </div>
                      )}

                    {inputError && (
                      <p className="text-[13px] font-semibold text-[#DC2626]">{inputError}</p>
                    )}

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-4">
                      <button
                        type="submit"
                        data-testid="confirm-interests-btn"
                        className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                      >
                        <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                          <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                        </span>
                        <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight whitespace-nowrap">
                          {isES ? 'Confirma tus intereses' : 'Confirm your interests'}
                        </span>
                      </button>
                    </div>
                  </form>
                );
              })()}

              {/* Multiple-choice steps rendered as clean editorial cards inside the white card */}
              {options.length > 0 && state.step !== 'student_weekly_time' && state.step !== 'country_of_residence' && (
                <div className="space-y-4">
                  <div className="grid gap-2.5 grid-cols-1 sm:grid-cols-2">
                    {options.map((opt) => {
                      const isVoyagerPicked =
                        voyagerSelectedIndicator?.step === state.step &&
                        voyagerSelectedIndicator.value === opt.id;

                      const buttonClass = isVoyagerPicked
                        ? isDarkMode
                          ? 'border-[#34A853] bg-emerald-950/50 text-white'
                          : 'border-[#34A853] bg-[#ECFDF5]/80 text-[#0D224A]'
                        : isDarkMode
                          ? 'border-slate-700 bg-slate-950/60 text-slate-100 hover:border-slate-400 hover:bg-slate-800/80'
                          : 'border-[#CBD5E1] bg-white text-[#162946] hover:border-[#0D224A] hover:bg-[#F8FAFC]';

                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onSelectOption(state.step, opt.id)}
                          className={`text-left rounded-[12px] border px-4 py-3.5 transition-colors cursor-pointer ${buttonClass}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-[14px] font-semibold leading-snug">
                              {isES ? opt.labelES : opt.labelEN}
                            </div>
                            {isVoyagerPicked && (
                              <span
                                data-testid={`voyager-option-checkmark-${opt.id}`}
                                className="inline-flex items-center justify-center w-[20px] h-[20px] rounded-full bg-[#34A853] text-white shrink-0 mt-0.5 animate-fade-in"
                                aria-label={isES ? 'Seleccionado por Voyager' : 'Selected by Voyager'}
                              >
                                <Check className="w-[12px] h-[12px] stroke-[3]" />
                              </span>
                            )}
                          </div>
                          {(opt.descriptionES || opt.descriptionEN) && (
                            <div className={`text-[12.5px] font-normal mt-1 leading-snug ${mutedTextClass}`}>
                              {isES ? opt.descriptionES : opt.descriptionEN}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Step: Weekly Availability — simple numeric input with text inside pill */}
              {state.step === 'student_weekly_time' && (
                <form onSubmit={handleWeeklyTimeSubmit} className="space-y-3" data-testid="student-weekly-time-form">
                  <div className="w-full max-w-[240px]">
                    <input
                      type="number"
                      min={1}
                      max={40}
                      step={1}
                      inputMode="numeric"
                      value={customHoursInput}
                      onChange={(e) => setCustomHoursInput(e.target.value)}
                      placeholder={isES ? 'Horas por semana' : 'Hours per week'}
                      aria-label={isES ? 'Horas por semana' : 'Hours per week'}
                      data-testid="student-weekly-time-input"
                      className={`w-full transition-colors [font-variant-numeric:lining-nums_tabular-nums] ${inputClass}`}
                    />
                  </div>
                  <div className="pt-0.5">
                    <button
                      type="submit"
                      data-testid="confirm-weekly-time-btn"
                      className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                    >
                      <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                        <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                      </span>
                      <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight whitespace-nowrap">
                        {isES ? 'Horas que puedo dedicar al estudio' : 'Hours I can dedicate to studying'}
                      </span>
                    </button>
                  </div>
                  {voyagerSelectedIndicator?.step === 'student_weekly_time' &&
                    typeof voyagerSelectedIndicator.value === 'number' && (
                      <div
                        data-testid="voyager-weekly-time-checkmark"
                        className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#34A853] animate-fade-in"
                      >
                        <span className="inline-flex items-center justify-center w-[20px] h-[20px] rounded-full bg-[#34A853] text-white shrink-0">
                          <Check className="w-[12px] h-[12px] stroke-[3]" />
                        </span>
                        <span>
                          {isES
                            ? `${formatWeeklyHoursLabel(voyagerSelectedIndicator.value, 'ES')} registrado por Voyager`
                            : `${formatWeeklyHoursLabel(voyagerSelectedIndicator.value, 'EN')} recorded by Voyager`}
                        </span>
                      </div>
                    )}
                  {inputError && (
                    <p className="text-[13px] font-semibold text-[#DC2626]">{inputError}</p>
                  )}
                </form>
              )}

              {/* Step: Student Available Study Schedule (different times per day + multiple blocks per day + weekly hours total confirmation) */}
              {state.step === 'student_schedule' && (() => {
                const dayNameShortMap: Record<number, { es: string; en: string }> = {
                  1: { es: 'Lun', en: 'Mon' },
                  2: { es: 'Mar', en: 'Tue' },
                  3: { es: 'Mié', en: 'Wed' },
                  4: { es: 'Jue', en: 'Thu' },
                  5: { es: 'Vie', en: 'Fri' },
                  6: { es: 'Sáb', en: 'Sat' },
                  0: { es: 'Dom', en: 'Sun' },
                };
                const previewWindows: StudentScheduleWindow[] =
                  scheduleBlocks.length > 0
                    ? scheduleBlocks
                    : selectedDays.length > 0 &&
                        parseTimeToMinutes(endTimeInput) > parseTimeToMinutes(startTimeInput)
                      ? buildMultiBlockScheduleWindows(
                          selectedDays.map((dayOfWeek) => ({
                            dayOfWeek,
                            enabled: true,
                            startTime: startTimeInput,
                            endTime: endTimeInput,
                            repeats: true,
                          }))
                        )
                      : [];
                const totalWeeklyMinutes = calculateWeeklyScheduleMinutes(previewWindows);
                const totalWeeklySummary = formatWeeklyMinutesSummary(
                  totalWeeklyMinutes,
                  selectedLang
                );
                const previewScheduleText = formatStudentScheduleSummary(
                  previewWindows,
                  selectedLang
                );
                const targetHours = state.answers.studentWeeklyHours;
                const totalHoursDecimal = totalWeeklyMinutes / 60;
                const hasFlexibleCapacity =
                  targetHours !== null ? totalHoursDecimal >= targetHours : true;

                return (
                  <form onSubmit={handleScheduleSubmit} className="space-y-4" data-testid="student-schedule-form">
                    <div>
                      <label className={fieldLabelClass}>
                        {isES ? 'Días disponibles' : 'Available days'}
                      </label>
                      <div className="grid grid-cols-7 gap-1 sm:gap-1.5" data-testid="schedule-days-row">
                        {[
                          { dow: 1, es: 'Lun', en: 'Mon' },
                          { dow: 2, es: 'Mar', en: 'Tue' },
                          { dow: 3, es: 'Mié', en: 'Wed' },
                          { dow: 4, es: 'Jue', en: 'Thu' },
                          { dow: 5, es: 'Vie', en: 'Fri' },
                          { dow: 6, es: 'Sáb', en: 'Sat' },
                          { dow: 0, es: 'Dom', en: 'Sun' },
                        ].map((day) => {
                          const active = selectedDays.includes(day.dow);
                          return (
                            <button
                              key={day.dow}
                              type="button"
                              onClick={() => toggleScheduleDay(day.dow)}
                              data-testid={`schedule-day-${day.dow}`}
                              className={`w-full h-[34px] px-0.5 rounded-[9px] border text-[12px] sm:text-[12.5px] font-semibold transition-colors cursor-pointer inline-flex items-center justify-center ${
                                active
                                  ? 'border-[#0D1E4A] bg-[#00FFFF] text-[#0D1E4A] hover:bg-[#00E5E5]'
                                  : isDarkMode
                                    ? 'border-slate-500 bg-slate-950 text-slate-200 hover:border-[#00FFFF]'
                                    : 'border-[#0D1E4A] bg-white text-[#0D1E4A] hover:bg-[#F1F5F9]'
                              }`}
                            >
                              {isES ? day.es : day.en}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-nowrap items-end gap-2" data-testid="schedule-time-row">
                      <div className="flex-1 min-w-0">
                        <label className={fieldLabelClass}>
                          {isES ? 'Desde' : 'From'}
                        </label>
                        <input
                          type="time"
                          value={startTimeInput}
                          onChange={(e) => setStartTimeInput(e.target.value)}
                          data-testid="student-schedule-start"
                          className={`w-full transition-colors [font-variant-numeric:lining-nums_tabular-nums] ${inputClass}`}
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <label className={fieldLabelClass}>
                          {isES ? 'Hasta' : 'To'}
                        </label>
                        <input
                          type="time"
                          value={endTimeInput}
                          onChange={(e) => setEndTimeInput(e.target.value)}
                          data-testid="student-schedule-end"
                          className={`w-full transition-colors [font-variant-numeric:lining-nums_tabular-nums] ${inputClass}`}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleAddScheduleBlock}
                        data-testid="add-schedule-block-btn"
                        title={
                          isES
                            ? 'Agregar bloque de horario (puedes agregar varios bloques o distintos horarios por día)'
                            : 'Add time block (you can add multiple blocks or different times per day)'
                        }
                        aria-label={isES ? 'Agregar bloque de horario' : 'Add time block'}
                        className="w-[38px] h-[38px] rounded-full border-[1.5px] border-[#0D1E4A] bg-[#00FFFF] text-[#0D1E4A] hover:bg-[#00E5E5] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                      >
                        <Plus className="w-[17px] h-[17px]" strokeWidth={2.6} aria-hidden="true" />
                      </button>
                    </div>

                    {/* Multi-block schedule list arranged compactly to maximize space */}
                    {scheduleBlocks.length > 0 && (
                      <div data-testid="schedule-blocks-list">
                        <div className="flex flex-wrap gap-1.5">
                          {scheduleBlocks.map((block, idx) => {
                            const dayLabel = isES
                              ? dayNameShortMap[block.dayOfWeek]?.es || String(block.dayOfWeek)
                              : dayNameShortMap[block.dayOfWeek]?.en || String(block.dayOfWeek);
                            return (
                              <div
                                key={`${block.dayOfWeek}_${block.startTime}_${block.endTime}_${idx}`}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-[8px] border text-[11.5px] sm:text-[12px] font-semibold whitespace-nowrap [font-variant-numeric:lining-nums_tabular-nums] ${
                                  isDarkMode
                                    ? 'border-slate-600 bg-slate-800/80 text-slate-100'
                                    : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#0D1E4A]'
                                }`}
                              >
                                <span>
                                  {dayLabel} {block.startTime}–{block.endTime}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveScheduleBlock(block)}
                                  aria-label={isES ? 'Quitar bloque' : 'Remove block'}
                                  className={`p-0.5 bg-transparent border-0 cursor-pointer transition-opacity hover:opacity-70 ${headingTextClass}`}
                                >
                                  <X className="w-[12px] h-[12px]" strokeWidth={2.4} aria-hidden="true" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Independent Weekly Availability & Study Goal Summary (no mismatch warnings or unnecessary reminders) */}
                    {previewWindows.length > 0 && (
                      <div
                        data-testid="schedule-weekly-total-summary"
                        title={previewScheduleText}
                        className={`rounded-[10px] border px-3 py-2 flex flex-wrap items-center justify-start gap-x-4 gap-y-1 text-[12px] [font-variant-numeric:lining-nums_tabular-nums] ${
                          isDarkMode
                            ? 'border-slate-700 bg-slate-800/60 text-slate-100'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#162946]'
                        }`}
                      >
                        <span className={`font-semibold whitespace-nowrap ${headingTextClass}`}>
                          {isES
                            ? `Disponibilidad semanal: ${totalWeeklySummary}`
                            : `Weekly availability: ${totalWeeklySummary}`}
                        </span>
                        {targetHours !== null && (
                          <span className={`whitespace-nowrap ${hasFlexibleCapacity ? 'text-[#34A853] font-medium' : mutedTextClass}`}>
                            {isES
                              ? `Meta de estudio: ${formatWeeklyHoursLabel(targetHours, 'ES')}`
                              : `Study goal: ${formatWeeklyHoursLabel(targetHours, 'EN')}`}
                          </span>
                        )}
                      </div>
                    )}

                    {voyagerSelectedIndicator?.step === 'student_schedule' &&
                      Array.isArray(voyagerSelectedIndicator.value) && (
                        <div
                          data-testid="voyager-schedule-checkmark"
                          className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#34A853] animate-fade-in"
                        >
                          <span className="inline-flex items-center justify-center w-[20px] h-[20px] rounded-full bg-[#34A853] text-white shrink-0">
                            <Check className="w-[12px] h-[12px] stroke-[3]" />
                          </span>
                          <span>
                            {isES
                              ? `${formatStudentScheduleSummary(voyagerSelectedIndicator.value as StudentScheduleWindow[], 'ES')} registrado por Voyager`
                              : `${formatStudentScheduleSummary(voyagerSelectedIndicator.value as StudentScheduleWindow[], 'EN')} recorded by Voyager`}
                          </span>
                        </div>
                      )}

                    {inputError && (
                      <p className="text-[13px] font-semibold text-[#DC2626]">{inputError}</p>
                    )}

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-4">
                      <button
                        type="submit"
                        data-testid="confirm-schedule-btn"
                        className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                      >
                        <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                          <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                        </span>
                        <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight whitespace-nowrap">
                          {isES ? 'Confirma horario' : 'Confirm schedule'}
                        </span>
                      </button>
                    </div>
                  </form>
                );
              })()}

              {/* Step: Teacher Referral & Academic Association (immediately before Final Review) */}
              {state.step === 'teacher_referral' && (() => {
                const isMinor = isMinorAge(state.answers.age);
                return (
                  <form onSubmit={handleTeacherReferralSubmit} className="space-y-4" data-testid="teacher-referral-form">
                    {state.answers.invitedByTeacherName && (
                      <p className={`text-[13px] font-medium ${primaryTextClass}`}>
                        {isES
                          ? `Invitación detectada de ${state.answers.invitedByTeacherName}. Confirma si este profesor te recomendó.`
                          : `Invite detected from ${state.answers.invitedByTeacherName}. Confirm if this teacher referred you.`}
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-2.5 max-w-[280px]">
                      <button
                        type="button"
                        data-testid="teacher-referral-yes-btn"
                        onClick={() => {
                          onUserActivity?.();
                          setReferralChoice('yes');
                          setInputError(null);
                        }}
                        className={`rounded-[12px] border px-4 py-3 text-left text-[14px] font-semibold transition-colors cursor-pointer ${
                          referralChoice === 'yes'
                            ? 'border-[#0D1E4A] bg-[#00FFFF] text-[#0D1E4A] hover:bg-[#00E5E5]'
                            : isDarkMode
                              ? 'border-slate-700 bg-slate-950/60 text-slate-100 hover:border-[#00FFFF]'
                              : 'border-[#CBD5E1] bg-white text-[#162946] hover:border-[#0D1E4A]'
                        }`}
                      >
                        {isES ? 'Sí' : 'Yes'}
                      </button>
                      <button
                        type="button"
                        data-testid="teacher-referral-no-btn"
                        onClick={() => {
                          onUserActivity?.();
                          setReferralChoice('no');
                          setInputError(null);
                          onConfirmTeacherReferral({
                            referredByTeacher: false,
                            referringTeacherName: '',
                            referringTeacherId: null,
                            referringTeacherRegistered: false,
                            referralAuthorizationGranted: false,
                          });
                        }}
                        className={`rounded-[12px] border px-4 py-3 text-left text-[14px] font-semibold transition-colors cursor-pointer ${
                          referralChoice === 'no'
                            ? 'border-[#0D1E4A] bg-[#00FFFF] text-[#0D1E4A] hover:bg-[#00E5E5]'
                            : isDarkMode
                              ? 'border-slate-700 bg-slate-950/60 text-slate-100 hover:border-[#00FFFF]'
                              : 'border-[#CBD5E1] bg-white text-[#162946] hover:border-[#0D1E4A]'
                        }`}
                      >
                        {isES ? 'No' : 'No'}
                      </button>
                    </div>

                    {referralChoice === 'yes' && (
                      <div className="space-y-3">
                        <div className="max-w-[320px]">
                          <input
                            type="text"
                            value={referralTeacherName}
                            onChange={(e) => {
                              onUserActivity?.();
                              setReferralTeacherName(e.target.value);
                            }}
                            aria-label={isES ? 'Nombre del profesor o profesora' : 'Teacher’s name'}
                            placeholder={isES ? 'Nombre del profesor o profesora' : 'Teacher’s name'}
                            data-testid="teacher-referral-name-input"
                            className={`w-full transition-colors ${inputClass}`}
                          />
                        </div>

                        {referralTeacherName.trim().length >= 2 && (
                          <div className={`text-[12.5px] leading-snug ${mutedTextClass}`} data-testid="teacher-referral-lookup-status">
                            {isCheckingTeacher ? (
                              <span>{isES ? 'Verificando en Voyager...' : 'Checking in Voyager...'}</span>
                            ) : teacherLookupMatch?.registered ? (
                              <span className="text-[#34A853] font-medium">
                                {isES
                                  ? `Profesor registrado en Voyager: ${teacherLookupMatch.teacherName}`
                                  : `Registered Voyager teacher: ${teacherLookupMatch.teacherName}`}
                              </span>
                            ) : (
                              <span>
                                {isES
                                  ? 'Guardaremos este nombre para verificación pendiente.'
                                  : 'We will save this name for pending verification.'}
                              </span>
                            )}
                          </div>
                        )}

                        {teacherLookupMatch?.registered && !isMinor && (
                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={referralAuthGranted}
                              onChange={(e) => {
                                onUserActivity?.();
                                setReferralAuthGranted(e.target.checked);
                              }}
                              data-testid="teacher-referral-auth-checkbox"
                              className="mt-0.5 h-4 w-4 rounded border-[#0D1E4A] text-[#0D1E4A] cursor-pointer"
                            />
                            <span className={`text-[12.5px] leading-snug font-normal ${primaryTextClass}`}>
                              {isES
                                ? 'Autorizo la asociación académica con este profesor (mis datos personales no se compartirán automáticamente).'
                                : 'I authorize academic association with this teacher (my personal information will not be shared automatically).'}
                            </span>
                          </label>
                        )}

                        {teacherLookupMatch?.registered && isMinor && (
                          <p
                            data-testid="teacher-referral-minor-notice"
                            className={`text-[12.5px] leading-snug font-normal ${mutedTextClass}`}
                          >
                            {isES
                              ? 'Por ser menor de edad, la asociación académica requiere autorización de padre, madre o tutor. No compartimos tus datos personales automáticamente.'
                              : 'Because you are under 18, academic association requires parent or guardian consent. We never share your personal information automatically.'}
                          </p>
                        )}

                        {inputError && (
                          <p className="text-[13px] font-semibold text-[#DC2626]">{inputError}</p>
                        )}

                        <div className="pt-0.5">
                          <button
                            type="submit"
                            data-testid="confirm-teacher-referral-btn"
                            className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                          >
                            <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                              <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                            </span>
                            <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight whitespace-nowrap">
                              {isES ? 'Confirma' : 'Confirm'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </form>
                );
              })()}

              {/* Compact Final Review & Single Final Approval step */}
              {state.step === 'review_approval' && (
                <div className="space-y-4" data-testid="onboarding-final-review">
                  <div className="rounded-[10px] overflow-hidden" data-testid="onboarding-review-rows">
                    {summaryRows
                      .filter((r) => r.value)
                      .map((row, idx) => (
                        <div
                          key={row.step}
                          data-testid={`review-row-${row.step}`}
                          className={`flex items-center justify-between gap-3 px-3 py-2 text-[13.5px] border-0 ${
                            idx % 2 === 0
                              ? isDarkMode
                                ? 'bg-slate-900'
                                : 'bg-white'
                              : isDarkMode
                                ? 'bg-slate-800/60'
                                : 'bg-[#F8FAFC]'
                          }`}
                        >
                          <p className={`min-w-0 leading-snug break-words ${headingTextClass}`}>
                            <span className="font-semibold">{row.label}:</span>{' '}
                            <span className="font-normal">{row.value}</span>
                          </p>
                          {row.editable !== false && (
                            <button
                              type="button"
                              onClick={() => onEditStep(row.step)}
                              data-testid={`review-edit-${row.step}`}
                              title={isES ? `Editar ${row.label}` : `Edit ${row.label}`}
                              aria-label={isES ? `Editar ${row.label}` : `Edit ${row.label}`}
                              className={`shrink-0 w-[26px] h-[26px] rounded-full inline-flex items-center justify-center bg-transparent border-0 p-0 transition-colors cursor-pointer ${
                                isDarkMode
                                  ? 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                                  : 'text-[#595959] hover:text-[#162946] hover:bg-slate-200/70'
                              }`}
                            >
                              <Pencil className="w-[13px] h-[13px]" strokeWidth={2.1} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ))}
                  </div>

                  {state.reviewRejected && (
                    <p
                      className={`text-[13px] font-normal leading-snug ${mutedTextClass}`}
                      data-testid="questionnaire-rejected-notice"
                    >
                      {isES
                        ? 'Entendido, aún no guardamos tus datos. Puedes editar cualquier respuesta con el lapicito y guardar cuando estés listo.'
                        : 'Got it—nothing has been saved yet. You can edit any answer with the pencil icon and save whenever you are ready.'}
                    </p>
                  )}

                  {isMinorAge(state.answers.age) && (
                    <p
                      data-testid="review-minor-verification-notice"
                      className={`text-[12.5px] leading-snug font-normal ${mutedTextClass}`}
                    >
                      {isES
                        ? 'Por ser menor de 18 años, al guardar se registrará la solicitud de autorización parental como pendiente de verificación. No se requiere tarjeta de crédito para el plan gratuito, y el acceso educativo se activará únicamente tras verificar el consentimiento parental.'
                        : 'Because the student is under 18, saving records the parental authorization request as pending verification. No credit card is required for the free plan, and educational access activates only after parental consent is verified.'}
                    </p>
                  )}

                  {/* Footer Action Bar — single final confirmation button */}
                  <div className="pt-1 flex flex-wrap items-center justify-start gap-4">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={onApproveAndSaveAll}
                      data-testid="questionnaire-approve-save-btn"
                      className={`group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left disabled:opacity-50 hover:opacity-85 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#34A853]/40 rounded ${headingTextClass}`}
                    >
                      <span className="w-[28px] h-[28px] rounded-full bg-[#34A853] group-hover:bg-[#2D9249] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                        <Check className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                      </span>
                      <span className="text-[14.5px] sm:text-[15px] font-semibold leading-tight">
                        {isSaving
                          ? isES
                            ? 'Guardando tus datos...'
                            : 'Saving your info...'
                          : isES
                            ? FINAL_SAVE_BUTTON_ES
                            : FINAL_SAVE_BUTTON_EN}
                      </span>
                    </button>
                  </div>
                </div>
              )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

