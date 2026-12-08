import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { auth } from '../services/firebaseAuth';
import { StudentCertificatePreview } from './StudentCertificatePreview';
import { sanitizeUserProfileNames } from './RoadmapPanel';
import {
  normalizeMembershipPlan,
  VOYAGER_ECOSYSTEM_EVENT,
} from '../services/voyagerSystemContext';

interface CertificatesPanelProps {
  selectedLang: 'EN' | 'ES';
  isDarkMode?: boolean;
  onAskVoyager?: (text: string) => void;
  authUser?: any;
  visitorFullName?: string;
  userName?: string;
  userEmail?: string | null;
}

interface CertificateUserSnapshot {
  name: string;
  firstName?: string;
  lastName?: string;
  email: string;
  studentId?: string;
  plan?: 'FREE' | 'BASIC' | 'PRO';
}

export const CertificatesPanel: React.FC<CertificatesPanelProps> = ({
  selectedLang,
  isDarkMode = false,
  onAskVoyager,
  authUser,
  visitorFullName,
  userName,
  userEmail,
}) => {
  const resolveCertificateUser = useCallback((): CertificateUserSnapshot => {
    const fbUser = authUser || auth.currentUser;
    const adminSession =
      typeof window !== 'undefined' ? localStorage.getItem('voyager_admin_logged_in') : null;
    const isLoggedIn = Boolean(fbUser);
    const isBaseAdmin =
      fbUser?.email?.toLowerCase() === 'theorangesnowman@gmail.com' ||
      userEmail?.toLowerCase() === 'theorangesnowman@gmail.com' ||
      adminSession === 'true';

    const guestFallback: CertificateUserSnapshot = {
      name: selectedLang === 'EN' ? 'Guest Learner' : 'Estudiante Invitado',
      firstName: selectedLang === 'EN' ? 'Guest' : 'Invitado',
      lastName: '',
      email: 'federico.sandoval@example.com',
      studentId: 'STU-001',
      plan: 'PRO',
    };

    const adminFallback: CertificateUserSnapshot = {
      name: 'Federico Sandoval',
      firstName: 'Federico',
      lastName: 'Sandoval',
      email: 'theorangesnowman@gmail.com',
      studentId: 'STU-001',
      plan: 'PRO',
    };

    if (!isLoggedIn && adminSession !== 'true') {
      const displayFallback =
        (visitorFullName && visitorFullName.trim()) ||
        (userName && userName.trim() && userName !== 'Estudiante' && userName !== 'Learner' ? userName.trim() : '');
      if (displayFallback) {
        const names = sanitizeUserProfileNames({ name: displayFallback });
        return {
          ...guestFallback,
          name: names.fullName || displayFallback,
          firstName: names.firstName || guestFallback.firstName,
          lastName: names.lastName || '',
        };
      }
      return guestFallback;
    }

    const baseProfile = isBaseAdmin ? adminFallback : guestFallback;
    const saved =
      typeof window !== 'undefined' ? localStorage.getItem('voyager_user_account') : null;
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          const names = sanitizeUserProfileNames({
            ...parsed,
            name: parsed.name || fbUser?.displayName || baseProfile.name,
          });
          const hasSavedPlan = Boolean(parsed.plan && String(parsed.plan).trim());
          const resolvedPlan: 'FREE' | 'BASIC' | 'PRO' = hasSavedPlan
            ? normalizeMembershipPlan(parsed.plan)
            : isBaseAdmin
              ? 'PRO'
              : 'FREE';

          return {
            name: names.fullName || fbUser?.displayName || baseProfile.name,
            firstName: names.firstName || baseProfile.firstName,
            lastName: names.lastName || baseProfile.lastName,
            email: parsed.email || fbUser?.email || userEmail || baseProfile.email,
            studentId: parsed.studentId || parsed.uid || fbUser?.uid || 'STU-001',
            plan: resolvedPlan,
          };
        }
      } catch {
        // ignore invalid stored json
      }
    }

    const defaultNames = sanitizeUserProfileNames({
      name:
        fbUser?.displayName ||
        visitorFullName ||
        (fbUser?.email === 'theorangesnowman@gmail.com' ? 'Federico Sandoval' : baseProfile.name),
    });

    return {
      ...baseProfile,
      name: defaultNames.fullName || baseProfile.name,
      firstName: defaultNames.firstName || baseProfile.firstName,
      lastName: defaultNames.lastName || baseProfile.lastName,
      email: fbUser?.email || userEmail || baseProfile.email,
      studentId: fbUser?.uid || 'STU-001',
    };
  }, [authUser, selectedLang, userEmail, userName, visitorFullName]);

  const [userSnapshot, setUserSnapshot] = useState<CertificateUserSnapshot>(resolveCertificateUser);
  const [isExplaining, setIsExplaining] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setUserSnapshot(resolveCertificateUser());
    const syncUser = () => setUserSnapshot(resolveCertificateUser());
    window.addEventListener('voyager_profile_updated', syncUser);
    window.addEventListener(VOYAGER_ECOSYSTEM_EVENT, syncUser);
    window.addEventListener('storage', syncUser);
    return () => {
      window.removeEventListener('voyager_profile_updated', syncUser);
      window.removeEventListener(VOYAGER_ECOSYSTEM_EVENT, syncUser);
      window.removeEventListener('storage', syncUser);
    };
  }, [resolveCertificateUser]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleExplainCertificates = () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (isExplaining) {
      setIsExplaining(false);
      return;
    }

    setIsExplaining(true);
    timerRef.current = window.setTimeout(() => {
      setIsExplaining(false);
      timerRef.current = null;
    }, 7000);

    if (typeof onAskVoyager !== 'function') return;

    const prompt =
      selectedLang === 'EN'
        ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly to the student in your warm, encouraging voice.
Briefly introduce the Certificates section and warmly offer to explain every aspect related to it if they ask: how the official USA Voyager CEFR levels (A1 through C2) and U.S. Citizenship certificate work, how to preview each certificate, what is required for teacher or Voyager approval, and how to download or share an approved certificate.
Keep your opening offer concise (2-3 sentences) and ask which aspect of their certificates they would like you to explain.
MANDATORY: Speak aloud in your official Voyager voice only.`
        : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente al estudiante con tu voz oficial cálida y motivadora en español.
Presenta brevemente la sección de Certificados y ofrécete amablemente a explicar cada aspecto relacionado con ella si te lo pide: cómo funcionan los niveles oficiales MCER de USA Voyager (de A1 a C2) y el certificado de Ciudadanía, cómo previsualizar cada certificado, qué se necesita para su aprobación y cómo descargarlo o compartirlo una vez aprobado.
Mantén tu ofrecimiento claro y conciso (2-3 oraciones) y pregunta qué aspecto de sus certificados le gustaría que le expliques.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;

    onAskVoyager(prompt);
  };

  return (
    <div
      className={`flex-1 flex flex-col ${
        isDarkMode ? 'bg-[#0B1832] text-slate-100' : 'bg-white text-[#231d17]'
      } h-full overflow-hidden animate-fade-in font-sans`}
    >
      <div className="flex-1 overflow-y-auto px-0 pt-2 pb-4 flex flex-col gap-2 min-h-0 no-scrollbar">
        <div id="voyager-certificates-section" className="w-full min-w-0 space-y-1 rounded-[24px]">
          <div className="text-left">
            <h3
              className={`text-sm sm:text-[15.5px] font-bold tracking-wider ${
                isDarkMode ? 'text-slate-100' : 'text-neutral-900'
              } font-sans uppercase text-left`}
            >
              <button
                type="button"
                onClick={handleExplainCertificates}
                title={
                  selectedLang === 'EN'
                    ? 'Click to hear Voyager explain Certificates'
                    : 'Haz clic para escuchar a Voyager explicar Certificados'
                }
                aria-label={
                  selectedLang === 'EN'
                    ? 'Click to hear Voyager explain Certificates'
                    : 'Haz clic para escuchar a Voyager explicar Certificados'
                }
                className={`group inline-flex items-center gap-2 text-left uppercase tracking-wider cursor-pointer transition-colors hover:text-blue-600 outline-none focus:outline-none ${
                  isExplaining ? 'text-blue-600' : ''
                }`}
              >
                <Volume2
                  className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] shrink-0 stroke-[2.2] transition-transform group-hover:scale-110 ${
                    isExplaining ? 'text-blue-600 animate-pulse' : 'text-current'
                  }`}
                />
                <span>{selectedLang === 'EN' ? 'Certificates' : 'Certificados'}</span>
              </button>
            </h3>
            <p
              className={`mt-1 text-[12pt] font-normal not-italic ${
                isDarkMode ? 'text-slate-300' : 'text-neutral-700'
              } font-sans leading-relaxed text-left`}
            >
              {selectedLang === 'EN'
                ? 'Select each CEFR level to preview your official USA Voyager progress certificate and download it once approved.'
                : 'Selecciona cada nivel MCER para ver tu certificado oficial de progreso USA Voyager y descargarlo cuando sea aprobado.'}
            </p>
          </div>

          <div className="w-full min-w-0 pt-[1.5em]">
            <StudentCertificatePreview
              user={userSnapshot}
              selectedLang={selectedLang}
              onAskVoyager={onAskVoyager}
              isDarkMode={isDarkMode}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default CertificatesPanel;
