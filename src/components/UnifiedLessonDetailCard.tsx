import React from 'react';
import { ChevronLeft, ChevronRight, Lock, GraduationCap, MessageSquareQuote } from 'lucide-react';
import { LessonClassIcon } from './LessonClassIcon';
import {
  LessonCircleMetric,
  MembershipPlanSpec,
} from '../services/voyagerSystemContext';

export interface UnifiedLessonDetailCardProps {
  selectedLang: 'EN' | 'ES';
  variant?: 'cream' | 'dark';
  backLabel: string;
  onBack: () => void;
  lessonId: string;
  imageUrl?: string;
  title: string;
  level: string;
  category: string;
  estimatedMinutes: number;
  description: string;
  objective: string;
  whyHeading: string;
  whyText: string;
  whyExtraNote?: string;
  circleGraphs: [LessonCircleMetric, LessonCircleMetric, LessonCircleMetric];
  planSpec: MembershipPlanSpec;
  planUsageSummary: string;
  /** Optional inline metadata tags (no pill clutter) */
  priceLabel?: string;
  priceNote?: string;
  isFreeFoundational?: boolean;
  hideMembershipLine?: boolean;
  teacherName?: string;
  dueDate?: string;
  teacherInstructions?: string;
  teacherFeedback?: string;
  progressBadge?: React.ReactNode;
  /** Voice explanation controls */
  isAudioPlaying?: boolean;
  onReplayAudio?: () => void;
  onStopAudio?: () => void;
  onAskVoyager?: (prompt: string) => void;
  /** Optional list position indicator e.g. "Lección 1 de 6" */
  positionLabel?: string;
  /** Plan-limit warning block (matches Sugerencias screenshot style) */
  planBlockedNotice?: {
    message: string;
    disabledActionLabel: string;
    onViewPlans: () => void;
  };
  /** Custom action buttons & tools rendered in the footer when not plan-blocked */
  actions?: React.ReactNode;
  /** Optional bottom carousel pagination for multi-item views */
  pagination?: {
    currentIndex: number;
    total: number;
    onPrev: () => void;
    onNext: () => void;
    onSelectIndex: (idx: number) => void;
  };
}

export const UnifiedLessonDetailCard: React.FC<UnifiedLessonDetailCardProps> = ({
  selectedLang,
  variant = 'cream',
  backLabel,
  onBack,
  lessonId,
  imageUrl,
  title,
  level,
  category,
  estimatedMinutes,
  description,
  objective,
  whyHeading,
  whyText,
  whyExtraNote,
  circleGraphs,
  planSpec,
  planUsageSummary,
  priceLabel,
  priceNote,
  isFreeFoundational,
  hideMembershipLine,
  teacherName,
  dueDate,
  teacherInstructions,
  teacherFeedback,
  progressBadge,
  isAudioPlaying,
  onReplayAudio,
  onStopAudio,
  onAskVoyager,
  positionLabel,
  planBlockedNotice,
  actions,
  pagination,
}) => {
  const isEn = selectedLang === 'EN';
  const isDark = variant === 'dark';

  const ringRadius = 36;
  const ringStroke = 10;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const planLabel = isEn ? planSpec.labelEn : planSpec.labelEs;
  const trimmedObjective = objective?.trim() || '';
  const trimmedDescription = description?.trim() || '';
  const trimmedWhyText = whyText?.trim() || '';
  const trimmedWhyExtraNote = whyExtraNote?.trim() || '';
  const showIntegratedObjective =
    Boolean(trimmedObjective) &&
    trimmedObjective !== trimmedDescription &&
    !trimmedWhyText.toLowerCase().includes(trimmedObjective.toLowerCase());

  const handleExplainCircleMetric = (metric: LessonCircleMetric, mIdx: number) => {
    if (typeof onAskVoyager !== 'function') return;
    onStopAudio?.();
    const clampedPct = Math.max(0, Math.min(100, metric.pct));
    const roleHintEn =
      mIdx === 0
        ? 'the student’s current measured skill score'
        : mIdx === 1
          ? 'the linked supporting skill score'
          : 'the suggested target goal for this lesson';
    const roleHintEs =
      mIdx === 0
        ? 'el nivel actual medido del estudiante en esta habilidad'
        : mIdx === 1
          ? 'el área vinculada que refuerza esta habilidad'
          : 'el objetivo sugerido a alcanzar con esta clase';

    const prompt = isEn
      ? `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
As USA Voyager, speak directly and warmly to the student in English using your official Voyager voice.
The student just clicked on the circular infographic "${metric.label} (${clampedPct}%)" (${roleHintEn}) inside the lesson "${title}" (${level} · ${category}).
In 2 to 3 concise, encouraging sentences:
1) Explain clearly what "${metric.label}" measures and what ${clampedPct}% represents right now.
2) Explain how the lesson "${title}" helps them move forward on this metric.
3) Briefly invite them to ask any follow-up question.
MANDATORY: Speak aloud in your official Voyager voice only.`
      : `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
Como USA Voyager, habla directamente y con calidez al estudiante en español usando tu voz oficial de Voyager.
El estudiante acaba de hacer clic en el gráfico circular "${metric.label} (${clampedPct}%)" (${roleHintEs}) dentro de la clase "${title}" (${level} · ${category}).
En 2 a 3 oraciones claras, breves y motivadoras:
1) Explica qué mide "${metric.label}" y qué significa ese ${clampedPct}% en este momento.
2) Explica cómo la clase "${title}" le ayuda a avanzar en este indicador.
3) Invítale brevemente a hacer cualquier pregunta adicional.
OBLIGATORIO: Habla en voz alta únicamente con tu voz oficial de Voyager.`;

    onAskVoyager(prompt);
  };

  return (
    <div
      className={`p-1 sm:p-2 space-y-5 animate-fade-in text-left ${
        isDark ? 'bg-transparent text-zinc-100' : ''
      }`}
    >
      {/* Hero: Square Vintage Illustration (1/3 width) + Title, Level, Description, Objective & Price (2/3 width) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 items-start gap-4 sm:gap-5 w-full">
        <div className="flex flex-col items-start w-full sm:col-span-1">
          <button
            type="button"
            onClick={() => onReplayAudio?.()}
            disabled={!onReplayAudio}
            title={
              onReplayAudio
                ? (isEn ? 'Click illustration to hear Voyager explain this lesson' : 'Haz clic en la ilustración para escuchar a Voyager explicar esta clase')
                : undefined
            }
            className={`w-full aspect-square rounded-2xl overflow-hidden block text-left ${
              onReplayAudio ? 'cursor-pointer group' : 'cursor-default'
            }`}
          >
            <LessonClassIcon
              lessonId={lessonId}
              title={title}
              category={category}
              imageUrl={imageUrl}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          </button>
          {progressBadge && <div className="mt-2 w-full">{progressBadge}</div>}
        </div>

        <div className="min-w-0 sm:col-span-2 space-y-2 text-left">
          <h4 className={`text-base sm:text-lg font-bold font-sans leading-snug ${isDark ? 'text-white' : 'text-neutral-900'}`}>
            {title}
          </h4>

          {/* Consolidated Metadata Row: Level · Category · Duration (· Price · Due Date) */}
          <div className={`flex flex-wrap items-center justify-start gap-x-2 gap-y-0.5 text-[10pt] font-sans ${isDark ? 'text-slate-300' : 'text-neutral-800'}`}>
            <strong className={`font-semibold ${isDark ? 'text-white' : 'text-neutral-900'}`}>{level}</strong>
            <span className={isDark ? 'text-slate-500' : 'text-neutral-400'}>·</span>
            <span>{category}</span>
            <span className={isDark ? 'text-slate-500' : 'text-neutral-400'}>·</span>
            <span>{estimatedMinutes} min</span>
            {priceLabel && (
              <>
                <span className={isDark ? 'text-slate-500' : 'text-neutral-400'}>·</span>
                <span
                  className={`font-bold tabular-nums ${
                    isFreeFoundational
                      ? (isDark ? 'text-white' : 'text-black')
                      : isDark
                        ? 'text-amber-300'
                        : 'text-black'
                  }`}
                >
                  {priceLabel}
                </span>
              </>
            )}
            {dueDate && (
              <>
                <span className={isDark ? 'text-slate-500' : 'text-neutral-400'}>·</span>
                <span className={isDark ? 'text-amber-300 font-semibold' : 'text-red-700 font-semibold'}>
                  {isEn ? `Due: ${dueDate}` : `Entrega: ${dueDate}`}
                </span>
              </>
            )}
          </div>

          {teacherName && (
            <p className={`text-[10pt] font-medium flex items-center gap-1.5 ${isDark ? 'text-slate-300' : 'text-neutral-700'}`}>
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isEn ? 'Teacher:' : 'Docente:'} {teacherName}
              </span>
            </p>
          )}

          {isDark ? (
            <div className="space-y-2 pt-1">
              <p className="text-[11pt] font-normal not-italic font-sans leading-relaxed text-slate-200">
                {(() => {
                  const baseDesc = (description || '').trim();
                  const cleanObj = (trimmedObjective || '').trim();
                  if (baseDesc && cleanObj && cleanObj.toLowerCase() !== baseDesc.toLowerCase()) {
                    return `${baseDesc} ${cleanObj}`;
                  }
                  return baseDesc || cleanObj;
                })()}
              </p>
            </div>
          ) : (
            <div className="space-y-1.5 pt-0.5">
              {(description || priceNote) && (
                <p className="text-[11pt] font-normal not-italic font-sans leading-relaxed text-neutral-800">
                  {description}
                  {description && priceNote ? ' ' : ''}
                  {priceNote && (
                    <span className="text-neutral-700">
                      {priceNote}
                    </span>
                  )}
                </p>
              )}
              {!hideMembershipLine && !isFreeFoundational && (
                <div className="pt-1 flex flex-wrap items-center justify-start gap-x-2 gap-y-0.5 text-[10pt] font-sans text-neutral-800">
                  <span className="font-semibold text-neutral-900">
                    {isEn ? `Membership Plan: ${planLabel}` : `Plan de Membresía: ${planLabel}`}
                  </span>
                  <span className="text-neutral-400">·</span>
                  <span className="font-normal text-neutral-700">
                    {planUsageSummary}
                  </span>
                </div>
              )}
              {teacherInstructions && teacherInstructions !== objective && teacherInstructions !== description && (
                <p className="text-[10pt] font-normal font-sans leading-relaxed text-neutral-700">
                  <strong className="font-semibold text-neutral-900">
                    {isEn ? 'Instructions:' : 'Instrucciones:'}{' '}
                  </strong>
                  {teacherInstructions}
                </p>
              )}
              {teacherFeedback && (
                <div className="mt-2 p-2.5 rounded-xl border text-[10pt] leading-relaxed bg-white/70 border-amber-300/70 text-amber-950">
                  <span className="font-semibold inline-flex items-center gap-1 mr-1">
                    <MessageSquareQuote className="w-3.5 h-3.5 inline shrink-0" />
                    {isEn ? 'Teacher Feedback:' : 'Retroalimentación:'}
                  </span>
                  <span>"{teacherFeedback}"</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Personalized Fit Explanation + 3 Compact Left-Aligned Circular Donut Graphs */}
      <div
        className={isDark ? 'space-y-3 pt-1 bg-transparent' : 'space-y-3 rounded-2xl p-4 sm:p-5 bg-white'}
      >
        {!isDark && (
          <>
            <h5 className="text-[10.5pt] font-semibold uppercase tracking-wider font-mono text-black">
              {whyHeading}
            </h5>

            <p className="text-[11pt] font-normal not-italic font-sans leading-relaxed text-neutral-700">
              {trimmedWhyText}
              {showIntegratedObjective && (
                <>
                  {trimmedWhyText ? ' ' : ''}
                  <strong className="font-semibold text-neutral-900">
                    {isEn ? 'Objective:' : 'Objetivo:'}
                  </strong>{' '}
                  {trimmedObjective}
                </>
              )}
              {trimmedWhyExtraNote && (
                <>
                  {trimmedWhyText || showIntegratedObjective ? ' ' : ''}
                  {trimmedWhyExtraNote}
                </>
              )}
            </p>
          </>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 w-full">
          {circleGraphs.map((metric, mIdx) => {
            const clampedPct = Math.max(0, Math.min(100, metric.pct));
            const dashOffset = ringCircumference - (clampedPct / 100) * ringCircumference;
            const strokeColor = '#FACC15';
            const canExplain = typeof onAskVoyager === 'function';

            return (
              <button
                key={`${lessonId}-ring-${mIdx}`}
                type="button"
                disabled={!canExplain}
                onClick={() => handleExplainCircleMetric(metric, mIdx)}
                title={
                  canExplain
                    ? (isEn
                        ? `Click to hear Voyager explain ${metric.label} (${clampedPct}%)`
                        : `Haz clic para escuchar a Voyager explicar ${metric.label} (${clampedPct}%)`)
                    : undefined
                }
                aria-label={
                  canExplain
                    ? (isEn
                        ? `Explain ${metric.label} ${clampedPct} percent with Voyager`
                        : `Explicar ${metric.label} ${clampedPct} por ciento con Voyager`)
                    : `${metric.label} ${clampedPct}%`
                }
                className={`group flex flex-row items-center justify-start gap-3 text-left rounded-xl transition-transform duration-200 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#0D224A] ${
                  canExplain ? 'cursor-pointer hover:scale-[1.03] active:scale-95' : 'cursor-default'
                }`}
              >
                <div className="relative w-[102px] h-[102px] flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90 transition-transform duration-200 group-hover:scale-105">
                    <circle
                      cx="50"
                      cy="50"
                      r={ringRadius}
                      fill="transparent"
                      stroke={isDark ? '#27272a' : '#333333'}
                      strokeWidth={ringStroke}
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r={ringRadius}
                      fill="transparent"
                      stroke={strokeColor}
                      strokeWidth={ringStroke}
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={dashOffset}
                      strokeLinecap="butt"
                      className="transition-all duration-700 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className={`text-[19px] font-bold font-sans tabular-nums transition-colors ${isDark ? 'text-white group-hover:text-blue-400' : 'text-neutral-900 group-hover:text-blue-600'}`}>
                      {clampedPct}%
                    </span>
                  </div>
                </div>

                <div className="flex flex-col items-start min-w-0">
                  <span className={`text-[10pt] font-semibold font-sans leading-tight transition-colors ${isDark ? 'text-white group-hover:text-blue-400' : 'text-neutral-900 group-hover:text-blue-600'}`}>
                    {metric.label}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Action Area & Plan-Limit Notice */}
      {(planBlockedNotice || actions) && (
        <div className="pt-1 space-y-3">
          {planBlockedNotice ? (
            <div className={`p-3.5 rounded-xl border space-y-2.5 ${
              isDark
                ? 'bg-zinc-900/90 border-red-500/40'
                : 'bg-white/75 border-[#EF4444]/45'
            }`}>
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <p className={`text-[10pt] sm:text-[10.75pt] font-normal font-sans leading-relaxed ${isDark ? 'text-zinc-100' : 'text-neutral-900'}`}>
                  {planBlockedNotice.message}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pl-6">
                <button
                  type="button"
                  disabled
                  className="h-9 px-5 rounded-full bg-neutral-300 text-neutral-600 text-xs font-bold uppercase tracking-wide cursor-not-allowed inline-flex items-center justify-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{planBlockedNotice.disabledActionLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={planBlockedNotice.onViewPlans}
                  className="h-9 px-5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold uppercase tracking-wide transition-all active:scale-95 cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <span>{isEn ? 'View Membership Plans' : 'Ver Planes de Membresía'}</span>
                </button>
              </div>
            </div>
          ) : (
            actions && <div className="space-y-2.5">{actions}</div>
          )}
        </div>
      )}

      {/* Established Bottom Button Navigation (left circular white arrows + centered dots) */}
      <div className={`grid grid-cols-[1fr_auto_1fr] items-center gap-4 pt-4 mt-1 border-t w-full select-none ${
        isDark ? 'border-zinc-800' : 'border-[#EAE2D7]/70'
      }`}>
        <div className="flex items-center gap-2 shrink-0 justify-self-start">
          <button
            type="button"
            onClick={() => {
              if (pagination && pagination.currentIndex > 0) {
                pagination.onPrev();
              } else {
                onBack();
              }
            }}
            aria-label={
              pagination && pagination.currentIndex > 0
                ? (isEn ? 'Previous lesson' : 'Lección anterior')
                : backLabel
            }
            title={
              pagination && pagination.currentIndex > 0
                ? (isEn ? 'Previous lesson' : 'Lección anterior')
                : backLabel
            }
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer ${
              isDark
                ? 'bg-zinc-800 hover:bg-blue-600 text-white hover:text-white'
                : 'bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white'
            }`}
          >
            <ChevronLeft className="w-4 h-4 stroke-[2]" />
          </button>

          {pagination && pagination.currentIndex < pagination.total - 1 && (
            <button
              type="button"
              onClick={pagination.onNext}
              aria-label={isEn ? 'Next lesson' : 'Lección siguiente'}
              title={isEn ? 'Next lesson' : 'Lección siguiente'}
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer ${
                isDark
                  ? 'bg-zinc-800 hover:bg-blue-600 text-white hover:text-white'
                  : 'bg-white hover:bg-blue-600 text-[#1F1A14] hover:text-white'
              }`}
            >
              <ChevronRight className="w-4 h-4 stroke-[2]" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-center gap-2 justify-self-center">
          {pagination && pagination.total > 1 &&
            Array.from({ length: pagination.total }, (_, dotIdx) => (
              <button
                key={dotIdx}
                type="button"
                onClick={() => pagination.onSelectIndex(dotIdx)}
                className={`w-2.5 h-2.5 rounded-full transition-colors cursor-pointer outline-none focus:outline-none ${
                  dotIdx === pagination.currentIndex
                    ? 'bg-blue-600'
                    : (isDark ? 'bg-zinc-700 hover:bg-blue-500/60' : 'bg-white hover:bg-blue-600/40')
                }`}
                aria-label={isEn ? `Go to lesson ${dotIdx + 1}` : `Ir a la lección ${dotIdx + 1}`}
                aria-current={dotIdx === pagination.currentIndex ? 'page' : undefined}
              />
            ))}
        </div>

        <div aria-hidden="true" />
      </div>
    </div>
  );
};
