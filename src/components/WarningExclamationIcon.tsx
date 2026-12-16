import React from 'react';

/**
 * Shared USA Voyager Warning Triangle Icon — solid blue triangle with crisp white exclamation mark.
 */
export const WarningExclamationIcon: React.FC<{ className?: string; active?: boolean; fill?: string; 'data-testid'?: string }> = ({
  className = 'w-4 h-4',
  fill = '#2563EB',
  'data-testid': dataTestId,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    data-testid={dataTestId}
    aria-hidden="true"
  >
    <path
      d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"
      fill={fill}
    />
    <line
      x1="12"
      y1="9"
      x2="12"
      y2="13.8"
      stroke="#FFFFFF"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    <circle
      cx="12"
      cy="17.2"
      r="1.2"
      fill="#FFFFFF"
    />
  </svg>
);
