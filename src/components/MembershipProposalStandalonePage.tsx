import React, { useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { RequirementsAgreementsBubble } from './RequirementsAgreementsBubble';

function readInitialLanguage(): 'EN' | 'ES' {
  if (typeof window === 'undefined') return 'ES';
  try {
    const saved =
      localStorage.getItem('voyager_selected_lang') ||
      localStorage.getItem('selectedLang') ||
      localStorage.getItem('voyager_lang');
    if (saved === 'EN' || saved === 'ES') return saved;
  } catch {
    // ignore
  }
  return 'ES';
}

export const MembershipProposalStandalonePage: React.FC = () => {
  const [selectedLang, setSelectedLang] = useState<'EN' | 'ES'>(() => readInitialLanguage());
  const isEn = selectedLang === 'EN';

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      data-testid="standalone-proposal-page"
      className="voyager-letterhead-print-page min-h-screen w-full bg-[#E8EDF4] py-6 sm:py-10 px-4 font-sans"
    >
      {/* Top Utility Bar (Hidden when printing) */}
      <div className="voyager-print-hide max-w-[8.5in] mx-auto mb-4 flex flex-wrap items-center justify-between gap-3">
        <a
          href="#/membership"
          data-testid="standalone-proposal-back-link"
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#0D224A] hover:opacity-75 transition-opacity"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={2.2} />
          <span>{isEn ? 'Back to USA Voyager Membership' : 'Volver a Membresía USA Voyager'}</span>
        </a>

        <div className="flex items-center gap-2.5">
          <div
            role="group"
            aria-label={isEn ? 'Document language' : 'Idioma del documento'}
            className="inline-flex items-center rounded-lg border border-[#CFD8E6] bg-white overflow-hidden text-[12px]"
          >
            <button
              type="button"
              onClick={() => setSelectedLang('ES')}
              className={`px-2.5 py-1.5 font-semibold cursor-pointer border-0 transition-colors ${
                selectedLang === 'ES'
                  ? 'bg-[#0D224A] text-white'
                  : 'bg-white text-[#374151] hover:bg-[#F3F6FA]'
              }`}
            >
              ES
            </button>
            <button
              type="button"
              onClick={() => setSelectedLang('EN')}
              className={`px-2.5 py-1.5 font-semibold cursor-pointer border-0 transition-colors ${
                selectedLang === 'EN'
                  ? 'bg-[#0D224A] text-white'
                  : 'bg-white text-[#374151] hover:bg-[#F3F6FA]'
              }`}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            data-testid="standalone-proposal-print-btn"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#0D224A] hover:bg-[#163366] text-white text-[12.5px] font-semibold transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" strokeWidth={2} />
            <span>{isEn ? 'Print Letterhead' : 'Imprimir hoja membretada'}</span>
          </button>
        </div>
      </div>

      {/* Centered Official US Letter Proposal Sheet */}
      <RequirementsAgreementsBubble
        selectedLang={selectedLang}
        standaloneLetterhead={true}
      />
    </div>
  );
};

export default MembershipProposalStandalonePage;
