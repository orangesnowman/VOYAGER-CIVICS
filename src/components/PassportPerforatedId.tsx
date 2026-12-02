import React from 'react';

// Classic 5x7 US Passport cover perforated pin-hole dot-matrix glyph definitions
const DOT_MATRIX_FONT: Record<string, string[]> = {
  '0': [
    '.###.',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '.###.',
  ],
  '1': [
    '..#..',
    '.##..',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '.###.',
  ],
  '2': [
    '.###.',
    '#...#',
    '....#',
    '..##.',
    '.#...',
    '#....',
    '#####',
  ],
  '3': [
    '.###.',
    '#...#',
    '....#',
    '..##.',
    '....#',
    '#...#',
    '.###.',
  ],
  '4': [
    '...#.',
    '..##.',
    '.#.#.',
    '#..#.',
    '#####',
    '...#.',
    '...#.',
  ],
  '5': [
    '#####',
    '#....',
    '####.',
    '....#',
    '....#',
    '#...#',
    '.###.',
  ],
  '6': [
    '.###.',
    '#....',
    '####.',
    '#...#',
    '#...#',
    '#...#',
    '.###.',
  ],
  '7': [
    '#####',
    '....#',
    '...#.',
    '..#..',
    '.#...',
    '.#...',
    '.#...',
  ],
  '8': [
    '.###.',
    '#...#',
    '#...#',
    '.###.',
    '#...#',
    '#...#',
    '.###.',
  ],
  '9': [
    '.###.',
    '#...#',
    '#...#',
    '.####',
    '....#',
    '...#.',
    '.##..',
  ],
  A: [
    '..#..',
    '.#.#.',
    '#...#',
    '#...#',
    '#####',
    '#...#',
    '#...#',
  ],
  B: [
    '####.',
    '#...#',
    '#...#',
    '####.',
    '#...#',
    '#...#',
    '####.',
  ],
  C: [
    '.###.',
    '#...#',
    '#....',
    '#....',
    '#....',
    '#...#',
    '.###.',
  ],
  D: [
    '####.',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '####.',
  ],
  E: [
    '#####',
    '#....',
    '#....',
    '####.',
    '#....',
    '#....',
    '#####',
  ],
  F: [
    '#####',
    '#....',
    '#....',
    '####.',
    '#....',
    '#....',
    '#....',
  ],
  G: [
    '.###.',
    '#...#',
    '#....',
    '#..##',
    '#...#',
    '#...#',
    '.###.',
  ],
  H: [
    '#...#',
    '#...#',
    '#...#',
    '#####',
    '#...#',
    '#...#',
    '#...#',
  ],
  I: [
    '.###.',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '.###.',
  ],
  J: [
    '..###',
    '...#.',
    '...#.',
    '...#.',
    '#..#.',
    '#..#.',
    '.##..',
  ],
  K: [
    '#...#',
    '#..#.',
    '#.#..',
    '##...',
    '#.#..',
    '#..#.',
    '#...#',
  ],
  L: [
    '#....',
    '#....',
    '#....',
    '#....',
    '#....',
    '#....',
    '#####',
  ],
  M: [
    '#...#',
    '##.##',
    '#.#.#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
  ],
  N: [
    '#...#',
    '##..#',
    '#.#.#',
    '#..##',
    '#...#',
    '#...#',
    '#...#',
  ],
  O: [
    '.###.',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '.###.',
  ],
  P: [
    '####.',
    '#...#',
    '#...#',
    '####.',
    '#....',
    '#....',
    '#....',
  ],
  Q: [
    '.###.',
    '#...#',
    '#...#',
    '#...#',
    '#.#.#',
    '#..#.',
    '.##.#',
  ],
  R: [
    '####.',
    '#...#',
    '#...#',
    '####.',
    '#.#..',
    '#..#.',
    '#...#',
  ],
  S: [
    '.####',
    '#....',
    '#....',
    '.###.',
    '....#',
    '....#',
    '####.',
  ],
  T: [
    '#####',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
  ],
  U: [
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '.###.',
  ],
  V: [
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '.#.#.',
    '.#.#.',
    '..#..',
  ],
  W: [
    '#...#',
    '#...#',
    '#...#',
    '#...#',
    '#.#.#',
    '##.##',
    '#...#',
  ],
  X: [
    '#...#',
    '#...#',
    '.#.#.',
    '..#..',
    '.#.#.',
    '#...#',
    '#...#',
  ],
  Y: [
    '#...#',
    '#...#',
    '.#.#.',
    '..#..',
    '..#..',
    '..#..',
    '..#..',
  ],
  Z: [
    '#####',
    '....#',
    '...#.',
    '..#..',
    '.#...',
    '#....',
    '#####',
  ],
  '-': [
    '.....',
    '.....',
    '.....',
    '.###.',
    '.....',
    '.....',
    '.....',
  ],
  ' ': [
    '.....',
    '.....',
    '.....',
    '.....',
    '.....',
    '.....',
    '.....',
  ],
};

interface PassportPerforatedIdProps {
  value: string;
  className?: string;
}

/**
 * Emulates authentic US Passport perforated pin-hole dot-matrix cover numbering.
 * Each dot renders as a tiny circular perforation revealing subtle light paper
 * through the matte navy bookcloth cover.
 */
export const PassportPerforatedId: React.FC<PassportPerforatedIdProps> = ({
  value,
  className = '',
}) => {
  const normalized = (value || 'STU-001').toUpperCase().trim();
  const chars = Array.from(normalized);

  const dotStepX = 4.2;
  const dotStepY = 5.0;
  const dotRadius = 1.68;
  const charCols = 5;
  const charRows = 7;
  const charGapCols = 2.0;
  const padX = 3;
  const padY = 3;

  const totalCols = chars.length * charCols + Math.max(0, chars.length - 1) * charGapCols;
  const viewBoxWidth = padX * 2 + (totalCols - 1) * dotStepX;
  const viewBoxHeight = padY * 2 + (charRows - 1) * dotStepY;

  const dots: Array<{ cx: number; cy: number; key: string }> = [];

  chars.forEach((ch, charIdx) => {
    const glyph = DOT_MATRIX_FONT[ch] || DOT_MATRIX_FONT[' '];
    const baseCol = charIdx * (charCols + charGapCols);

    glyph.forEach((rowStr, rowIdx) => {
      for (let colIdx = 0; colIdx < rowStr.length; colIdx++) {
        if (rowStr[colIdx] === '#') {
          dots.push({
            cx: padX + (baseCol + colIdx) * dotStepX,
            cy: padY + rowIdx * dotStepY,
            key: `${charIdx}-${rowIdx}-${colIdx}`,
          });
        }
      }
    });
  });

  return (
    <svg
      viewBox={`0 0 ${viewBoxWidth} ${viewBoxHeight}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label={`Student ID ${normalized}`}
    >
      {dots.map((d) => (
        <g key={d.key}>
          {/* Subtle recessed dark puncture rim */}
          <circle cx={d.cx} cy={d.cy} r={dotRadius + 0.36} fill="#0B1736" opacity="0.82" />
          {/* Perforated pinhole showing crisp light silver-parchment paper tone */}
          <circle cx={d.cx + 0.12} cy={d.cy + 0.14} r={dotRadius * 0.9} fill="#CBD4E6" opacity="0.96" />
        </g>
      ))}
    </svg>
  );
};

export default PassportPerforatedId;
