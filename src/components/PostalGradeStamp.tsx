import React, { useId } from 'react';

interface PostalGradeStampProps {
  grade: string;
  percentage: number;
  isDarkMode?: boolean;
  className?: string;
}

/**
 * Authentic distressed passport immigration rubber stamp framing the Voyager
 * circular progress-ring grade graph. Both the double-ring stamp frame and
 * the inner circular progress graph + letter grade share the same rubber-ink
 * edge roughness and dry-ink paper-grain texture.
 */
export const PostalGradeStamp: React.FC<PostalGradeStampProps> = ({
  grade,
  percentage,
  isDarkMode = false,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const filterId = `rubber-stamp-ink-${uid}`;
  const topArcId = `rubber-stamp-top-arc-${uid}`;
  const bottomArcId = `rubber-stamp-bottom-arc-${uid}`;

  const label = (grade || 'A+').trim().toUpperCase();
  const clampedPct = Math.max(0, Math.min(100, Number.isFinite(percentage) ? percentage : 0));

  // Classic US Customs passport ink palette (adapted cleanly for dark mode)
  const blueInk = isDarkMode ? '#60A5FA' : '#154E9C';
  const trackInk = isDarkMode ? 'rgba(96, 165, 250, 0.26)' : 'rgba(21, 78, 156, 0.24)';
  const goldInk = isDarkMode ? '#FACC15' : '#D4940A';
  const redInk = isDarkMode ? '#F87171' : '#BE1E2D';

  // Centered square rubber-stamp geometry
  const cx = 105;
  const cy = 105;
  const ringRadius = 43.5;
  const ringStrokeWidth = 10.5;
  const circumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = circumference - (clampedPct / 100) * circumference;

  const isSingleChar = label.length <= 1;

  // 5-point passport stamp star helper centered at (sx, sy)
  const makeStarPoints = (sx: number, sy: number, outerR = 6.2, innerR = 2.6) => {
    const pts: string[] = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      pts.push(`${(sx + r * Math.cos(angle)).toFixed(2)},${(sy + r * Math.sin(angle)).toFixed(2)}`);
    }
    return pts.join(' ');
  };

  return (
    <svg
      viewBox="0 0 210 210"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label={`United States English Grade ${label} (${Math.round(clampedPct)}%)`}
    >
      <defs>
        {/* Distressed hand-pressed rubber stamp filter: organic ink-bleed edges + crisp dry-ink paper flecks */}
        <filter id={filterId} x="-8%" y="-8%" width="116%" height="116%" colorInterpolationFilters="sRGB">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.065 0.085"
            numOctaves="3"
            seed="17"
            result="edgeNoise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="edgeNoise"
            scale="2.3"
            xChannelSelector="R"
            yChannelSelector="G"
            result="roughened"
          />
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.21 0.23"
            numOctaves="3"
            seed="41"
            result="dryInkGrain"
          />
          <feColorMatrix
            in="dryInkGrain"
            type="matrix"
            values="
              0 0 0 0 0
              0 0 0 0 0
              0 0 0 0 0
              0 0 0 11.5 -3.45
            "
            result="dryInkMask"
          />
          <feComposite in="roughened" in2="dryInkMask" operator="in" result="speckled" />
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.55"
            numOctaves="2"
            seed="9"
            result="finePores"
          />
          <feColorMatrix
            in="finePores"
            type="matrix"
            values="
              0 0 0 0 0
              0 0 0 0 0
              0 0 0 0 0
              0 0 0 8.5 -2.2
            "
            result="fineMask"
          />
          <feComposite in="speckled" in2="fineMask" operator="in" />
        </filter>

        {/* Exact 180° upper semicircle (r=67.5) centered at (105,105) for "UNITED STATES" */}
        <path
          id={topArcId}
          d="M 37.5,105 A 67.5,67.5 0 0,1 172.5,105"
        />

        {/* Exact 180° lower semicircle (r=78.0) centered at (105,105) for "ENGLISH" */}
        <path
          id={bottomArcId}
          d="M 27,105 A 78,78 0 0,0 183,105"
        />
      </defs>

      {/* Entire Circular Passport Rubber Stamp (angled slightly like a hand-pressed impression) */}
      <g
        transform={`rotate(-6 ${cx} ${cy})`}
        filter={`url(#${filterId})`}
        opacity={isDarkMode ? 0.94 : 0.9}
        style={isDarkMode ? undefined : { mixBlendMode: 'multiply' }}
      >
        {/* Outer bold rubber-stamp ring */}
        <circle
          cx={cx}
          cy={cy}
          r="95"
          stroke={blueInk}
          strokeWidth="5.6"
          fill="none"
        />

        {/* Inner concentric hairline border */}
        <circle
          cx={cx}
          cy={cy}
          r="86.5"
          stroke={blueInk}
          strokeWidth="1.8"
          fill="none"
        />

        {/* Inner ring separating curved stamp text from the grade circle graph */}
        <circle
          cx={cx}
          cy={cy}
          r="58.5"
          stroke={blueInk}
          strokeWidth="1.9"
          fill="none"
        />

        {/* Top Curved Text: UNITED STATES */}
        <text
          fill={blueInk}
          fontSize="14.8"
          fontWeight="800"
          letterSpacing="1.6"
          style={{ fontFamily: 'Georgia, "Times New Roman", "Merriweather", serif' }}
        >
          <textPath href={`#${topArcId}`} startOffset="50%" textAnchor="middle">
            UNITED STATES
          </textPath>
        </text>

        {/* Bottom Curved Text: ENGLISH */}
        <text
          fill={blueInk}
          fontSize="15.2"
          fontWeight="800"
          letterSpacing="3.0"
          style={{ fontFamily: 'Georgia, "Times New Roman", "Merriweather", serif' }}
        >
          <textPath href={`#${bottomArcId}`} startOffset="50%" textAnchor="middle">
            ENGLISH
          </textPath>
        </text>

        {/* Flanking 5-Point US Customs Stars */}
        <polygon points={makeStarPoints(32.75, 105)} fill={blueInk} />
        <polygon points={makeStarPoints(177.25, 105)} fill={blueInk} />

        {/* Stamped Circular Grade Progress-Ring Graph */}
        <circle
          cx={cx}
          cy={cy}
          r={ringRadius}
          fill="none"
          stroke={trackInk}
          strokeWidth={ringStrokeWidth}
        />
        <circle
          cx={cx}
          cy={cy}
          r={ringRadius}
          fill="none"
          stroke={goldInk}
          strokeWidth={ringStrokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="butt"
          transform={`rotate(-90 ${cx} ${cy})`}
          className="transition-all duration-1000 ease-out"
        />

        {/* Subtle engraved inner dotted hairline inside the grade ring */}
        <circle
          cx={cx}
          cy={cy}
          r="34.5"
          fill="none"
          stroke={blueInk}
          strokeWidth="1.1"
          strokeOpacity="0.35"
          strokeDasharray="2.4 3.2"
        />

        {/* Stamped Crimson Letter Grade */}
        <text
          x={cx}
          y={cy + 1.5}
          textAnchor="middle"
          dominantBaseline="central"
          fill={redInk}
          fontSize={isSingleChar ? '41' : '33'}
          fontWeight="900"
          letterSpacing="-0.4"
          style={{ fontFamily: 'Georgia, "Times New Roman", "Merriweather", serif' }}
        >
          {label}
        </text>
      </g>
    </svg>
  );
};

export default PostalGradeStamp;
