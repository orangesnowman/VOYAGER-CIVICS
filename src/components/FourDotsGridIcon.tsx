import React from 'react';

interface FourDotsGridIconProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
}

/**
 * Standard Voyager icon for "Todas" / "All" filters:
 * 2x2 grid of four circular dots (never squares).
 */
export const FourDotsGridIcon: React.FC<FourDotsGridIconProps> = ({
  className = 'w-4 h-4',
  ...rest
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
    {...rest}
  >
    <circle cx="7.5" cy="7.5" r="2.75" />
    <circle cx="16.5" cy="7.5" r="2.75" />
    <circle cx="7.5" cy="16.5" r="2.75" />
    <circle cx="16.5" cy="16.5" r="2.75" />
  </svg>
);

export default FourDotsGridIcon;
