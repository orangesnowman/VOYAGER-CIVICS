import React, { useState } from 'react';

export const GRADE_SKILL_COLORS = {
  pron: '#20B8AE', // Teal — Pronunciación / Pronunciation
  flu: '#F06A67',  // Coral — Fluidez / Fluency
  vocab: '#5B5EA6', // Indigo — Vocabulario / Vocabulary
  conf: '#D97706', // Deep Amber — Confianza / Confidence (high contrast for white numbers)
} as const;

export interface GradeBreakdownSegment {
  id: 'vocab' | 'conf' | 'flu' | 'pron';
  label: string;
  score: number;
  color: string;
  prompt?: string;
}

interface GradeBreakdownDonutChartProps {
  gradeLabel: string;
  averagePct: number;
  vocabScore: number;
  pronScore: number;
  fluScore: number;
  confScore: number;
  selectedLang: 'EN' | 'ES';
  isDarkMode?: boolean;
  onCenterClick?: () => void;
  onSegmentClick?: (segment: GradeBreakdownSegment & { sharePct: number }) => void;
  className?: string;
}

/**
 * Multi-segment exploded donut chart showing how the student's four core
 * conversational skills (Vocabulary, Confidence, Fluency, Pronunciation)
 * combine to form their current overall grade.
 */
export const GradeBreakdownDonutChart: React.FC<GradeBreakdownDonutChartProps> = ({
  gradeLabel,
  averagePct,
  vocabScore,
  pronScore,
  fluScore,
  confScore,
  selectedLang,
  isDarkMode = false,
  onCenterClick,
  onSegmentClick,
  className = '',
}) => {
  // Default exploded segment mirrors the bottom-left highlighted slice style
  const [activeId, setActiveId] = useState<GradeBreakdownSegment['id']>('flu');

  const rawSegments: GradeBreakdownSegment[] = [
    {
      id: 'vocab',
      label: selectedLang === 'EN' ? 'Vocabulary' : 'Vocabulario',
      score: Math.max(0, Math.round(vocabScore)),
      color: GRADE_SKILL_COLORS.vocab,
    },
    {
      id: 'conf',
      label: selectedLang === 'EN' ? 'Confidence' : 'Confianza',
      score: Math.max(0, Math.round(confScore)),
      color: GRADE_SKILL_COLORS.conf,
    },
    {
      id: 'flu',
      label: selectedLang === 'EN' ? 'Fluency' : 'Fluidez',
      score: Math.max(0, Math.round(fluScore)),
      color: GRADE_SKILL_COLORS.flu,
    },
    {
      id: 'pron',
      label: selectedLang === 'EN' ? 'Pronunciation' : 'Pronunciación',
      score: Math.max(0, Math.round(pronScore)),
      color: GRADE_SKILL_COLORS.pron,
    },
  ];

  const totalRaw = rawSegments.reduce((acc, seg) => acc + seg.score, 0);

  // Compute integer contribution shares guaranteed to sum to 100%
  const exactShares = rawSegments.map((seg) =>
    totalRaw > 0 ? (seg.score / totalRaw) * 100 : 25
  );
  const flooredShares = exactShares.map((s) => Math.floor(s));
  const remainder = 100 - flooredShares.reduce((a, b) => a + b, 0);
  const remaindersIdx = exactShares
    .map((s, idx) => ({ idx, frac: s - Math.floor(s) }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainder; i++) {
    flooredShares[remaindersIdx[i % remaindersIdx.length].idx] += 1;
  }

  const segments = rawSegments.map((seg, idx) => ({
    ...seg,
    sharePct: flooredShares[idx],
  }));

  // Donut geometry adapted cleanly for the Calificación Global white index-card box
  const viewWidth = 620;
  const viewHeight = 356;
  const cx = viewWidth / 2;
  const cy = viewHeight / 2;
  const outerR = 144;
  const innerR = 80;
  const explodeOffset = 11;

  const degToRad = (deg: number) => (deg * Math.PI) / 180;

  const buildDonutArcPath = (
    centerX: number,
    centerY: number,
    rOuter: number,
    rInner: number,
    startDeg: number,
    endDeg: number
  ) => {
    const startRad = degToRad(startDeg);
    const endRad = degToRad(endDeg);
    const largeArc = endDeg - startDeg > 180 ? 1 : 0;

    const x1 = centerX + rOuter * Math.cos(startRad);
    const y1 = centerY + rOuter * Math.sin(startRad);
    const x2 = centerX + rOuter * Math.cos(endRad);
    const y2 = centerY + rOuter * Math.sin(endRad);

    const x3 = centerX + rInner * Math.cos(endRad);
    const y3 = centerY + rInner * Math.sin(endRad);
    const x4 = centerX + rInner * Math.cos(startRad);
    const y4 = centerY + rInner * Math.sin(startRad);

    return [
      `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
      `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
      `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
      `A ${rInner} ${rInner} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
      'Z',
    ].join(' ');
  };

  // Start at -90° (12 o'clock) so all 4 callouts sit cleanly in diagonal quadrants without clipping
  let runningAngle = -90;
  const computedSlices = segments.map((seg) => {
    const sweep = (seg.sharePct / 100) * 360;
    const startAngle = runningAngle;
    const endAngle = runningAngle + sweep;
    const midAngle = startAngle + sweep / 2;
    runningAngle = endAngle;

    const isExploded = activeId === seg.id;
    const midRad = degToRad(midAngle);
    const dx = isExploded ? explodeOffset * Math.cos(midRad) : 0;
    const dy = isExploded ? explodeOffset * Math.sin(midRad) : 0;

    const scx = cx + dx;
    const scy = cy + dy;
    const pathD = buildDonutArcPath(scx, scy, outerR, innerR, startAngle, endAngle);

    // Leader line start on outer rim -> radial bend -> short horizontal tail (2pt thick)
    const cosA = Math.cos(midRad);
    const sinA = Math.sin(midRad);
    const isRightSide = cosA >= 0;

    const p0x = scx + outerR * cosA;
    const p0y = scy + outerR * sinA;
    const elbowR = outerR + 18;
    const p1x = scx + elbowR * cosA;
    const p1y = scy + elbowR * sinA;
    const tailLen = 14;
    const p2x = p1x + (isRightSide ? tailLen : -tailLen);
    const p2y = p1y;
    const textX = p2x + (isRightSide ? 7 : -7);

    // Center coordinates inside each colored donut slice for crisp white percentage text
    const midR = (outerR + innerR) / 2;
    const insideX = scx + midR * cosA;
    const insideY = scy + midR * sinA;

    return {
      ...seg,
      pathD,
      isExploded,
      isRightSide,
      p0x,
      p0y,
      p1x,
      p1y,
      p2x,
      p2y,
      textX,
      textY: p2y,
      insideX,
      insideY,
    };
  });

  const labelFill = isDarkMode ? '#E2E8F0' : '#374151';
  const lineStroke = isDarkMode ? '#94A3B8' : '#6B7280';
  const centerPrimaryFill = isDarkMode ? '#F8FAFC' : '#0D1E4A';
  const centerSecondaryFill = isDarkMode ? '#CBD5E1' : '#4B5563';

  return (
    <div
      className={`w-full mx-auto flex flex-col items-center select-none ${className}`}
      aria-label={
        selectedLang === 'EN'
          ? `Grade breakdown chart for ${gradeLabel} (${averagePct}%)`
          : `Gráfica de desglose de calificación para ${gradeLabel} (${averagePct}%)`
      }
    >
      {/* Main Exploded Donut SVG with 2pt Bent Callout Leader Lines */}
      <svg
        viewBox={`0 0 ${viewWidth} ${viewHeight}`}
        className="w-full h-auto overflow-visible"
        role="img"
      >
        {computedSlices.map((slice) => (
          <g
            key={slice.id}
            onMouseEnter={() => setActiveId(slice.id)}
            onFocus={() => setActiveId(slice.id)}
            onClick={() => {
              setActiveId(slice.id);
              onSegmentClick?.(slice);
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveId(slice.id);
                onSegmentClick?.(slice);
              }
            }}
            className="cursor-pointer focus:outline-none group"
          >
            <title>
              {selectedLang === 'EN'
                ? `${slice.label}: ${slice.score}% (${slice.sharePct}% weight of overall grade) — Click to ask Voyager`
                : `${slice.label}: ${slice.score}% (${slice.sharePct}% de peso en tu calificación global) — Haz clic para preguntar a Voyager`}
            </title>

            {/* Donut Segment Path */}
            <path
              d={slice.pathD}
              fill={slice.color}
              className="transition-all duration-300 ease-out hover:brightness-105"
            />

            {/* Crisp White Percentage Centered Inside Each Colored Slice */}
            <text
              x={slice.insideX}
              y={slice.insideY}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#FFFFFF"
              fontSize="16"
              fontWeight="700"
              className="font-sans pointer-events-none select-none"
              style={{ fontVariantNumeric: 'lining-nums tabular-nums' }}
            >
              {`${slice.score}%`}
            </text>

            {/* 2pt Thick Bent Leader Line */}
            <polyline
              points={`${slice.p0x.toFixed(1)},${slice.p0y.toFixed(1)} ${slice.p1x.toFixed(1)},${slice.p1y.toFixed(1)} ${slice.p2x.toFixed(1)},${slice.p2y.toFixed(1)}`}
              fill="none"
              stroke={lineStroke}
              strokeWidth="2.75"
              strokeLinejoin="round"
              strokeLinecap="round"
              className="pointer-events-none transition-all duration-300"
            />

            {/* External Demibold Category Label Only */}
            <text
              x={slice.textX}
              y={slice.textY}
              textAnchor={slice.isRightSide ? 'start' : 'end'}
              dominantBaseline="central"
              fill={labelFill}
              fontSize="17"
              fontWeight="600"
              className="font-sans transition-colors duration-200"
            >
              {slice.label}
            </text>
          </g>
        ))}

        {/* Centered Large Grade & Smaller Percentage Underneath inside Hollow Ring */}
        <g
          onClick={onCenterClick}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onCenterClick?.();
            }
          }}
          className="cursor-pointer focus:outline-none"
        >
          <title>
            {selectedLang === 'EN'
              ? `Overall Grade ${gradeLabel} (${averagePct}%) — Click to hear Voyager's analysis`
              : `Calificación general ${gradeLabel} (${averagePct}%) — Haz clic para escuchar el análisis de Voyager`}
          </title>
          <circle cx={cx} cy={cy} r={innerR - 4} fill="transparent" />
          <text
            x={cx}
            y={cy - 10}
            textAnchor="middle"
            dominantBaseline="central"
            fill={centerPrimaryFill}
            fontSize={gradeLabel.length > 2 ? '34' : '54'}
            fontWeight="700"
            letterSpacing="-0.5"
            className="font-sans"
          >
            {gradeLabel}
          </text>
          <text
            x={cx}
            y={cy + 30}
            textAnchor="middle"
            dominantBaseline="central"
            fill={centerSecondaryFill}
            fontSize="19"
            fontWeight="600"
            className="font-sans"
            style={{ fontVariantNumeric: 'lining-nums tabular-nums' }}
          >
            {`${averagePct}%`}
          </text>
        </g>
      </svg>
    </div>
  );
};

export default GradeBreakdownDonutChart;
