import React from 'react';

interface UsPassportEagleCrestProps {
  className?: string;
  idPrefix?: string;
}

/**
 * Gold-foil embossed Great Seal of the United States heraldic eagle crest
 * designed for the dark navy pebbled leather MI PERFIL Passport cover.
 */
export const UsPassportEagleCrest: React.FC<UsPassportEagleCrestProps> = ({
  className = '',
  idPrefix = 'us-passport-seal',
}) => {
  const goldFoilId = `${idPrefix}-gold-foil`;
  const goldBrightId = `${idPrefix}-gold-bright`;
  const goldDeepId = `${idPrefix}-gold-deep`;
  const goldRibbonId = `${idPrefix}-gold-ribbon`;
  const shadowId = `${idPrefix}-emboss-shadow`;
  const leftRibbonPathId = `${idPrefix}-ribbon-left`;
  const rightRibbonPathId = `${idPrefix}-ribbon-right`;

  // Authentic 1-4-3-4-1 hexagram constellation of 13 five-pointed stars inside the glory crest
  const starPositions: [number, number][] = [
    [200, 40],
    [183, 49], [194, 49], [206, 49], [217, 49],
    [189, 59], [200, 59], [211, 59],
    [183, 69], [194, 69], [206, 69], [217, 69],
    [200, 78],
  ];

  const renderFivePointStar = (cx: number, cy: number, r = 3.8, key: number) => {
    const pts: string[] = [];
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.42;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push(`${(cx + Math.cos(angle) * rad).toFixed(2)},${(cy + Math.sin(angle) * rad).toFixed(2)}`);
    }
    return <polygon key={key} points={pts.join(' ')} fill={`url(#${goldBrightId})`} />;
  };

  // Symmetrical layered wing feathers helper (side: -1 for left wing, +1 for right wing)
  const renderWing = (side: -1 | 1) => {
    const sx = (x: number) => 200 + side * x;

    // 10 primary long flight feathers fanning outward & upward
    const primaryAngles = [
      { x1: 30, y1: 158, x2: 144, y2: 112, w: 7.5 },
      { x1: 32, y1: 165, x2: 150, y2: 126, w: 7.5 },
      { x1: 33, y1: 172, x2: 152, y2: 141, w: 7.5 },
      { x1: 34, y1: 179, x2: 149, y2: 156, w: 7.5 },
      { x1: 34, y1: 186, x2: 143, y2: 171, w: 7.4 },
      { x1: 33, y1: 193, x2: 134, y2: 185, w: 7.2 },
      { x1: 32, y1: 199, x2: 123, y2: 198, w: 7.0 },
      { x1: 30, y1: 205, x2: 110, y2: 209, w: 6.7 },
      { x1: 28, y1: 211, x2: 96, y2: 219, w: 6.4 },
      { x1: 26, y1: 216, x2: 81, y2: 227, w: 6.0 },
    ];

    // Secondary middle feathers overlapping primaries
    const secondaryFeathers = [
      { x1: 28, y1: 154, x2: 114, y2: 122 },
      { x1: 29, y1: 161, x2: 118, y2: 135 },
      { x1: 30, y1: 168, x2: 117, y2: 148 },
      { x1: 30, y1: 175, x2: 112, y2: 161 },
      { x1: 29, y1: 182, x2: 105, y2: 174 },
      { x1: 28, y1: 189, x2: 96, y2: 185 },
      { x1: 27, y1: 195, x2: 85, y2: 195 },
      { x1: 25, y1: 201, x2: 73, y2: 204 },
    ];

    // Upper shoulder covert feathers (arched crescent scales)
    const covertFeathers = [
      { x1: 30, y1: 148, x2: 88, y2: 129 },
      { x1: 31, y1: 155, x2: 90, y2: 140 },
      { x1: 31, y1: 162, x2: 88, y2: 151 },
      { x1: 30, y1: 169, x2: 83, y2: 162 },
      { x1: 29, y1: 176, x2: 75, y2: 173 },
      { x1: 27, y1: 183, x2: 65, y2: 182 },
    ];

    return (
      <g key={`wing-${side}`}>
        {/* Outer Primary Feathers */}
        {primaryAngles.map((f, idx) => {
          const midX = (f.x1 + f.x2) / 2 + 8;
          const midY = (f.y1 + f.y2) / 2 - 5;
          return (
            <path
              key={`p-${idx}`}
              d={`M ${sx(f.x1)} ${f.y1 - f.w * 0.45}
                  Q ${sx(midX)} ${midY - f.w * 0.55} ${sx(f.x2)} ${f.y2}
                  Q ${sx(midX)} ${midY + f.w * 0.65} ${sx(f.x1)} ${f.y1 + f.w * 0.45} Z`}
              fill={`url(#${goldFoilId})`}
              stroke="#051128"
              strokeWidth="1.65"
              strokeLinejoin="round"
            />
          );
        })}

        {/* Middle Secondary Feathers */}
        {secondaryFeathers.map((f, idx) => {
          const midX = (f.x1 + f.x2) / 2 + 5;
          const midY = (f.y1 + f.y2) / 2 - 4;
          return (
            <path
              key={`s-${idx}`}
              d={`M ${sx(f.x1)} ${f.y1 - 4.2}
                  Q ${sx(midX)} ${midY - 5.2} ${sx(f.x2)} ${f.y2}
                  Q ${sx(midX)} ${midY + 4.8} ${sx(f.x1)} ${f.y1 + 4.2} Z`}
              fill={`url(#${goldBrightId})`}
              stroke="#051128"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          );
        })}

        {/* Upper Shoulder Covert Arch */}
        <path
          d={`M ${sx(26)} 149
              C ${sx(54)} 132, ${sx(92)} 114, ${sx(138)} 105
              C ${sx(124)} 122, ${sx(100)} 146, ${sx(72)} 178
              C ${sx(56)} 188, ${sx(38)} 192, ${sx(26)} 188 Z`}
          fill={`url(#${goldDeepId})`}
          stroke="#051128"
          strokeWidth="1.6"
        />
        {covertFeathers.map((f, idx) => {
          const midX = (f.x1 + f.x2) / 2 + 3;
          const midY = (f.y1 + f.y2) / 2 - 3;
          return (
            <path
              key={`c-${idx}`}
              d={`M ${sx(f.x1)} ${f.y1 - 3.6}
                  Q ${sx(midX)} ${midY - 4.4} ${sx(f.x2)} ${f.y2}
                  Q ${sx(midX)} ${midY + 4.0} ${sx(f.x1)} ${f.y1 + 3.6} Z`}
              fill={`url(#${goldFoilId})`}
              stroke="#051128"
              strokeWidth="1.45"
              strokeLinejoin="round"
            />
          );
        })}
        {/* Leading wing ridge highlight */}
        <path
          d={`M ${sx(32)} 147 C ${sx(66)} 125, ${sx(104)} 111, ${sx(144)} 106`}
          fill="none"
          stroke={`url(#${goldBrightId})`}
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </g>
    );
  };

  // 14-lobe scalloped cloud crest ring surrounding the 13-star constellation
  const gloryLobes = Array.from({ length: 14 }, (_, i) => {
    const angle = (i * 2 * Math.PI) / 14 - Math.PI / 2;
    const cx = 200 + Math.cos(angle) * 34;
    const cy = 59 + Math.sin(angle) * 34;
    return { cx, cy, r: 9.2 };
  });

  // 9 fanned tail feathers beneath the shield
  const tailFeathers = [-38, -28, -19, -9.5, 0, 9.5, 19, 28, 38];

  return (
    <svg
      viewBox="0 0 400 356"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Great Seal of the United States"
    >
      <defs>
        <linearGradient id={goldFoilId} x1="12%" y1="4%" x2="88%" y2="96%">
          <stop offset="0%" stopColor="#FFF7C8" />
          <stop offset="22%" stopColor="#F9D45C" />
          <stop offset="50%" stopColor="#E6A912" />
          <stop offset="76%" stopColor="#B87704" />
          <stop offset="100%" stopColor="#F7CE52" />
        </linearGradient>

        <linearGradient id={goldBrightId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFCE2" />
          <stop offset="38%" stopColor="#FCE179" />
          <stop offset="78%" stopColor="#DF9E0E" />
          <stop offset="100%" stopColor="#B57505" />
        </linearGradient>

        <linearGradient id={goldDeepId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#E5A714" />
          <stop offset="55%" stopColor="#A86B05" />
          <stop offset="100%" stopColor="#724402" />
        </linearGradient>

        <linearGradient id={goldRibbonId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#C88708" />
          <stop offset="28%" stopColor="#FCE179" />
          <stop offset="52%" stopColor="#FFF6C4" />
          <stop offset="76%" stopColor="#E5A610" />
          <stop offset="100%" stopColor="#B47304" />
        </linearGradient>

        <filter id={shadowId} x="-15%" y="-15%" width="130%" height="135%">
          <feDropShadow dx="0" dy="3" stdDeviation="3.2" floodColor="#000000" floodOpacity="0.88" />
        </filter>

        {/* Curved text paths for E PLURIBUS (left) and UNUM (right) */}
        <path id={leftRibbonPathId} d="M 103 108 Q 134 118 171 131" />
        <path id={rightRibbonPathId} d="M 227 132 Q 262 117 296 108" />
      </defs>

      <g filter={`url(#${shadowId})`}>
        {/* 1. GLORY CREST & 13-STAR CONSTELLATION */}
        <g>
          {/* Scalloped outer cloud ring */}
          {gloryLobes.map((lobe, idx) => (
            <circle
              key={`lobe-outer-${idx}`}
              cx={lobe.cx}
              cy={lobe.cy}
              r={lobe.r}
              fill={`url(#${goldFoilId})`}
              stroke="#051128"
              strokeWidth="1.5"
            />
          ))}
          {/* Inner dark navy glory medallion */}
          <circle
            cx="200"
            cy="59"
            r="28.5"
            fill="#041028"
            stroke={`url(#${goldBrightId})`}
            strokeWidth="2.4"
          />
          {/* Subtle golden sunbeam rays behind stars */}
          {Array.from({ length: 16 }, (_, i) => {
            const angle = (i * Math.PI) / 8;
            const x1 = 200 + Math.cos(angle) * 21;
            const y1 = 59 + Math.sin(angle) * 21;
            const x2 = 200 + Math.cos(angle) * 27;
            const y2 = 59 + Math.sin(angle) * 27;
            return (
              <line
                key={`ray-${i}`}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={`url(#${goldFoilId})`}
                strokeWidth="1.15"
                strokeLinecap="round"
                opacity="0.85"
              />
            );
          })}
          {/* 13 Five-Pointed Stars */}
          {starPositions.map(([x, y], idx) => renderFivePointStar(x, y, 3.85, idx))}
        </g>

        {/* 2. SYMMETRICAL OUTSPREAD WINGS */}
        {renderWing(-1)}
        {renderWing(1)}

        {/* 3. FANNED TAIL FEATHERS */}
        <g>
          {tailFeathers.map((deg, idx) => {
            const rad = ((deg + 90) * Math.PI) / 180;
            const len = 56 - Math.abs(deg) * 0.24;
            const tipX = 200 + Math.cos(rad) * len;
            const tipY = 266 + Math.sin(rad) * len;
            const perpX = -Math.sin(rad) * 5.2;
            const perpY = Math.cos(rad) * 5.2;
            const midX = 200 + Math.cos(rad) * (len * 0.56);
            const midY = 266 + Math.sin(rad) * (len * 0.56);
            return (
              <path
                key={`tail-${idx}`}
                d={`M ${200 - perpX * 0.65} ${264 - perpY * 0.65}
                    Q ${midX - perpX} ${midY - perpY} ${tipX} ${tipY}
                    Q ${midX + perpX} ${midY + perpY} ${200 + perpX * 0.65} ${264 + perpY * 0.65} Z`}
                fill={`url(#${goldFoilId})`}
                stroke="#051128"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            );
          })}
          {/* Upper tail coverts */}
          <path
            d="M 180 264 Q 200 284 220 264 L 214 252 L 186 252 Z"
            fill={`url(#${goldBrightId})`}
            stroke="#051128"
            strokeWidth="1.5"
          />
        </g>

        {/* 4. LEFT TALON + OLIVE BRANCH (Peace - Viewer's Left) */}
        <g>
          {/* Curved Olive Branch Stem */}
          <path
            d="M 164 268 C 138 258, 108 232, 82 192"
            fill="none"
            stroke={`url(#${goldFoilId})`}
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          {/* 13 Sculpted Olive Leaves */}
          {[
            { x: 146, y: 258, rot: -145, s: 1.0 },
            { x: 138, y: 254, rot: -52, s: 0.96 },
            { x: 129, y: 245, rot: -154, s: 1.05 },
            { x: 121, y: 240, rot: -48, s: 1.02 },
            { x: 112, y: 230, rot: -162, s: 1.08 },
            { x: 105, y: 224, rot: -45, s: 1.04 },
            { x: 98, y: 214, rot: -168, s: 1.02 },
            { x: 92, y: 207, rot: -42, s: 0.98 },
            { x: 86, y: 199, rot: -172, s: 0.94 },
            { x: 81, y: 192, rot: -108, s: 0.96 },
            { x: 152, y: 263, rot: -135, s: 0.88 },
            { x: 106, y: 217, rot: -115, s: 0.85 },
            { x: 125, y: 236, rot: -105, s: 0.86 },
          ].map((leaf, idx) => (
            <path
              key={`olive-${idx}`}
              d="M 0 0 C 5 -6, 15 -7, 23 0 C 15 7, 5 6, 0 0 Z"
              transform={`translate(${leaf.x}, ${leaf.y}) rotate(${leaf.rot}) scale(${leaf.s})`}
              fill={`url(#${goldBrightId})`}
              stroke="#051128"
              strokeWidth="1.35"
            />
          ))}
          {/* Olive Berries */}
          {[
            [134, 246], [116, 231], [100, 215], [90, 202], [143, 253],
          ].map(([bx, by], idx) => (
            <circle
              key={`berry-${idx}`}
              cx={bx}
              cy={by}
              r="2.9"
              fill={`url(#${goldBrightId})`}
              stroke="#051128"
              strokeWidth="1"
            />
          ))}
          {/* Left Feathered Leg & Talon gripping branch */}
          <path
            d="M 173 240 C 166 250, 160 258, 153 266 L 166 273 C 174 264, 181 255, 185 244 Z"
            fill={`url(#${goldFoilId})`}
            stroke="#051128"
            strokeWidth="1.6"
          />
          <path
            d="M 150 264 C 145 268, 146 275, 152 276 M 156 266 C 153 272, 156 278, 161 278 M 162 269 C 161 274, 165 278, 169 276"
            fill="none"
            stroke={`url(#${goldBrightId})`}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </g>

        {/* 5. RIGHT TALON + BUNDLE OF 13 ARROWS (Defense - Viewer's Right) */}
        <g>
          {/* Sheaf of Arrow Shafts + Arrowheads + Fletchings */}
          {[-14, -9, -4, 1, 6, 11, 16].map((offset, idx) => {
            const xStart = 235 + offset * 0.45;
            const yStart = 279 + offset * 0.35;
            const xEnd = 307 + offset * 0.8;
            const yEnd = 205 + offset * 0.95;
            const angle = (Math.atan2(yEnd - yStart, xEnd - xStart) * 180) / Math.PI;
            return (
              <g key={`arrow-${idx}`}>
                <line
                  x1={xStart}
                  y1={yStart}
                  x2={xEnd}
                  y2={yEnd}
                  stroke={`url(#${goldFoilId})`}
                  strokeWidth="2.3"
                  strokeLinecap="round"
                />
                {/* Arrowhead pointing upper-right */}
                <polygon
                  points="0,0 -11,-4.2 -8.5,0 -11,4.2"
                  transform={`translate(${xEnd + 2}, ${yEnd - 1}) rotate(${angle})`}
                  fill={`url(#${goldBrightId})`}
                  stroke="#051128"
                  strokeWidth="1.05"
                />
                {/* Fletching feather tail */}
                <polygon
                  points="0,0 10,-3.4 13,0 10,3.4"
                  transform={`translate(${xStart - 2}, ${yStart + 2}) rotate(${angle})`}
                  fill={`url(#${goldFoilId})`}
                  stroke="#051128"
                  strokeWidth="0.9"
                />
              </g>
            );
          })}
          {/* Right Feathered Leg & Talon gripping arrow bundle */}
          <path
            d="M 227 240 C 234 250, 240 258, 247 266 L 234 273 C 226 264, 219 255, 215 244 Z"
            fill={`url(#${goldFoilId})`}
            stroke="#051128"
            strokeWidth="1.6"
          />
          <path
            d="M 250 264 C 255 268, 254 275, 248 276 M 244 266 C 247 272, 244 278, 239 278 M 238 269 C 239 274, 235 278, 231 276"
            fill="none"
            stroke={`url(#${goldBrightId})`}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </g>

        {/* 6. EAGLE NECK, HEAD & BEAK */}
        <g>
          {/* Neck plumage behind shield */}
          <path
            d="M 180 184 C 179 162, 183 145, 190 132 C 194 123, 206 123, 212 132 C 219 145, 222 162, 220 184 Z"
            fill={`url(#${goldFoilId})`}
            stroke="#051128"
            strokeWidth="1.7"
          />
          {/* Sculpted Neck Feather Lines */}
          <path
            d="M 187 154 Q 200 162 213 154 M 185 164 Q 200 172 215 164 M 184 174 Q 200 182 216 174"
            fill="none"
            stroke="#051128"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
          {/* Eagle Head facing left (heraldic dexter toward olive branch) */}
          <path
            d="M 213 137
               C 214 123, 207 114, 195 114
               C 186 114, 180 119, 175 123
               C 170 123, 165 125, 162 131
               C 166 130, 171 130, 175 132
               C 171 134, 169 136, 168 138
               C 174 138, 181 138, 186 142
               C 192 146, 204 146, 213 137 Z"
            fill={`url(#${goldBrightId})`}
            stroke="#051128"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          {/* Crisp Eagle Eye & Brow */}
          <path d="M 182 123 Q 187 121 191 124" fill="none" stroke="#051128" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="186" cy="126" r="2.1" fill="#051128" />
        </g>

        {/* 7. E PLURIBUS UNUM CURVED RIBBON SCROLL */}
        <g>
          {/* Left Ribbon Fold & Banner */}
          <path
            d="M 176 127
               Q 142 111, 102 99
               L 92 106 L 101 112 L 95 117
               Q 136 126, 173 140 Z"
            fill={`url(#${goldRibbonId})`}
            stroke="#051128"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          {/* Right Ribbon Fold & Banner */}
          <path
            d="M 222 127
               Q 257 111, 298 99
               L 308 106 L 299 112 L 305 117
               Q 263 126, 224 140 Z"
            fill={`url(#${goldRibbonId})`}
            stroke="#051128"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          {/* Ribbon Motto Text */}
          <text
            fill="#041028"
            fontSize="8.6"
            fontWeight="800"
            letterSpacing="0.85"
            style={{ fontFamily: '"Cinzel", Georgia, serif' }}
          >
            <textPath href={`#${leftRibbonPathId}`} startOffset="50%" textAnchor="middle">
              E PLURIBUS
            </textPath>
          </text>
          <text
            fill="#041028"
            fontSize="9.2"
            fontWeight="800"
            letterSpacing="1.2"
            style={{ fontFamily: '"Cinzel", Georgia, serif' }}
          >
            <textPath href={`#${rightRibbonPathId}`} startOffset="50%" textAnchor="middle">
              UNUM
            </textPath>
          </text>
        </g>

        {/* 8. CENTRAL HERALDIC U.S. SHIELD (ESCUTCHEON) */}
        <g>
          {/* Outer Gold Shield Frame */}
          <path
            d="M 168 180 L 232 180 L 232 222 C 232 246, 217 262, 200 271 C 183 262, 168 246, 168 222 Z"
            fill="#041028"
            stroke={`url(#${goldBrightId})`}
            strokeWidth="3.4"
            strokeLinejoin="round"
          />
          {/* Clip interior of shield for 13 crisp vertical stripes */}
          <clipPath id={`${idPrefix}-shield-clip`}>
            <path d="M 171 197 L 229 197 L 229 222 C 229 243, 215 258, 200 267 C 185 258, 171 243, 171 222 Z" />
          </clipPath>
          <g clipPath={`url(#${idPrefix}-shield-clip)`}>
            {/* 7 Gold Stripes alternating with 6 Deep Navy Stripes = 13 Pales */}
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <rect
                key={`stripe-${i}`}
                x={171.5 + i * 8.9}
                y="196"
                width="4.5"
                height="74"
                fill={`url(#${goldFoilId})`}
              />
            ))}
          </g>
          {/* Horizontal Gold Divider under Solid Navy Chief */}
          <line
            x1="169"
            y1="197"
            x2="231"
            y2="197"
            stroke={`url(#${goldBrightId})`}
            strokeWidth="2.8"
          />
        </g>
      </g>
    </svg>
  );
};

export default UsPassportEagleCrest;
