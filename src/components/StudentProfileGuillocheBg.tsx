import React from 'react';
import libertyBustEngraving from '../assets/images/visa_liberty_engrave_1796229744532.jpg';

/**
 * Vintage Americana background for the Voyager Student Profile card.
 * - Clean white surface with no top or bottom wave borders.
 * - Close-up vintage steel-plate engraved Statue of Liberty bust on the far right,
 *   bleeding gracefully off the right edge as a neutral grey watermark.
 */
export const StudentProfileGuillocheBg: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 pointer-events-none select-none overflow-hidden z-0 bg-white"
    >
      {/* Close-Up Vintage Steel-Plate Engraved Statue of Liberty Bust — Bleeding Off Far Right Edge (10% lighter) */}
      <div
        data-testid="profile-statue-watermark"
        className="hidden lg:flex absolute right-[-54px] sm:right-[-64px] md:right-[-74px] top-1 bottom-[50px] w-[205px] sm:w-[255px] md:w-[285px] items-center justify-end pointer-events-none select-none opacity-[0.34]"
        style={{
          WebkitMaskImage:
            'linear-gradient(to right, transparent 0%, black 22%, black 100%)',
          maskImage:
            'linear-gradient(to right, transparent 0%, black 22%, black 100%)',
        }}
      >
        <img
          src={libertyBustEngraving}
          alt=""
          referrerPolicy="no-referrer"
          draggable={false}
          className="w-full h-full object-contain object-right mix-blend-multiply grayscale brightness-[1.06] contrast-[1.08]"
        />
      </div>
    </div>
  );
};
