import React from 'react';
import { ShieldAlert, Inbox } from 'lucide-react';

export interface VoyagerFolderTabDef {
  id: string;
  label: string;
  sub?: string;
}

interface VoyagerFolderCardProps {
  tabs: VoyagerFolderTabDef[];
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  ariaLabel?: string;
  children: React.ReactNode;
}

/**
 * Filing-cabinet Index Card with exact concave tab fillets matching RoadmapPanel & src/index.css.
 * Automatically inherits role tints via --index-card-bg, --index-card-tab-hover, and --index-card-tab-inactive
 * (Blue for Student, Burgundy #E3D6D9 for Teacher, Forest Green #D5E3DD for Institutional Admin, Navy Slate #D4DAE6 for Global Owner).
 */
export const VoyagerFolderCard: React.FC<VoyagerFolderCardProps> = ({
  tabs,
  activeTab,
  onSelectTab,
  ariaLabel,
  children,
}) => {
  return (
    <div className="w-full min-w-0">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="w-full flex items-end relative px-[14px] sm:px-[15px] pt-0.5 z-10 overflow-x-auto no-scrollbar"
      >
        <div className="flex items-end gap-1 relative max-w-full">
          {tabs.map((tab, idx) => {
            const isActive = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`voyager-folder-tab-${tab.id}`}
                onClick={() => onSelectTab(tab.id)}
                className={`relative ${
                  tab.sub ? 'h-[48px] pt-2.5 pb-1.5' : 'h-[40px] pt-2 pb-1.5'
                } px-3 sm:px-3.5 min-w-0 border-0 rounded-t-[14px] sm:rounded-t-[16px] inline-flex flex-col items-center justify-center cursor-pointer transition-colors duration-150 shrink-0 ${
                  isActive
                    ? 'bg-[var(--index-card-bg)] text-[var(--index-card-bg)] z-30 -mb-[2px]'
                    : 'bg-[var(--index-card-tab-inactive)] text-[var(--index-card-tab-inactive)] hover:bg-[var(--index-card-tab-hover)] hover:text-[var(--index-card-tab-hover)] z-10'
                }`}
              >
                {/* Left concave fillet (idx > 0 matches RoadmapPanel geometry so tab 0 aligns cleanly) */}
                {idx > 0 && (
                  <svg
                    aria-hidden="true"
                    className="absolute bottom-0 -left-[14px] w-[14px] h-[14px] pointer-events-none overflow-visible block"
                    viewBox="0 0 16 16"
                    fill="none"
                  >
                    <path d="M 16 0 L 16 16.5 L 0 16.5 Q 16 16.5 16 0 Z" fill="currentColor" />
                  </svg>
                )}

                <span className="inline-flex flex-col items-center justify-center px-0.5 leading-tight">
                  <span
                    className={`text-[13px] sm:text-[13.5px] font-semibold leading-none whitespace-nowrap ${
                      isActive ? 'text-[#1F1A14]' : 'text-[#221D17]'
                    }`}
                  >
                    {tab.label}
                  </span>
                  {tab.sub ? (
                    <span className="text-[10.5px] font-normal tracking-wide text-[#1F1A14]/75 mt-1 leading-none whitespace-nowrap tabular-nums">
                      {tab.sub}
                    </span>
                  ) : null}
                </span>

                {/* Right concave fillet */}
                <svg
                  aria-hidden="true"
                  className="absolute bottom-0 -right-[14px] w-[14px] h-[14px] pointer-events-none overflow-visible block"
                  viewBox="0 0 16 16"
                  fill="none"
                >
                  <path d="M 0 0 L 0 16.5 L 16 16.5 Q 0 16.5 0 0 Z" fill="currentColor" />
                </svg>

                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 -bottom-[3px] h-[5px] bg-[var(--index-card-bg)] z-30 pointer-events-none"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="bg-[var(--index-card-bg)] rounded-t-[16px] rounded-b-[22px] p-3 sm:p-4 relative z-0">
        {children}
      </div>
    </div>
  );
};

export interface CompactDonutSegment {
  label: string;
  pct: number;
  count?: number;
  color: string;
}

interface VoyagerCompactDonutProps {
  title: string;
  centerValue: string | number;
  centerLabel: string;
  segments: CompactDonutSegment[];
}

/**
 * Compact left-aligned circular chart per Voyager design standards (no dispersed justify-between).
 */
export const VoyagerCompactDonut: React.FC<VoyagerCompactDonutProps> = ({
  title,
  centerValue,
  centerLabel,
  segments,
}) => {
  const r = 40;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="p-4 rounded-xl border border-slate-200 bg-white text-left">
      <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-[#1F1A14] mb-3">
        {title}
      </h4>
      <div className="flex items-center justify-start gap-4">
        <svg width="104" height="104" viewBox="0 0 104 104" className="shrink-0" aria-hidden="true">
          <circle cx="52" cy="52" r={r} fill="none" stroke="#EAEEF4" strokeWidth="13" />
          {segments.map((seg, i) => {
            const safePct = Math.max(0, Math.min(100, seg.pct));
            const len = (safePct / 100) * c;
            const dash = `${len.toFixed(1)} ${c.toFixed(1)}`;
            const currentOffset = offset;
            offset += len;
            return (
              <circle
                key={`${seg.label}-${i}`}
                cx="52"
                cy="52"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth="13"
                strokeDasharray={dash}
                strokeDashoffset={(-currentOffset).toFixed(1)}
                transform="rotate(-90 52 52)"
              />
            );
          })}
          <text
            x="52"
            y="50"
            textAnchor="middle"
            fontSize="15"
            fontWeight="700"
            fill="#111827"
            className="tabular-nums"
          >
            {centerValue}
          </text>
          <text x="52" y="64" textAnchor="middle" fontSize="9.5" fontWeight="500" fill="#52525B">
            {centerLabel}
          </text>
        </svg>

        <div className="flex flex-col items-start gap-1.5 min-w-0">
          {segments.map((seg, i) => (
            <div
              key={`${seg.label}-leg-${i}`}
              className="flex items-center justify-start gap-2 text-[12.5px] text-[#1F1A14] whitespace-nowrap"
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: seg.color }}
              />
              <span className="font-normal">{seg.label}</span>
              <span className="font-semibold text-[#111827] tabular-nums">
                {Math.round(seg.pct)}%
                {typeof seg.count === 'number' ? ` (${seg.count})` : ''}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface VoyagerSkillRingProps {
  label: string;
  score?: number;
  color: string;
  subtitle: string;
  unavailableLabel?: string;
}

export const VoyagerSkillRing: React.FC<VoyagerSkillRingProps> = ({
  label,
  score,
  color,
  subtitle,
  unavailableLabel = 'Sin evidencia aún',
}) => {
  const hasScore = typeof score === 'number' && !Number.isNaN(score);
  const clamped = hasScore ? Math.max(0, Math.min(100, Math.round(score))) : 0;
  const r = 29;
  const c = 2 * Math.PI * r;
  const fill = (clamped / 100) * c;

  return (
    <div className="flex flex-col items-center text-center">
      <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
        <circle cx="36" cy="36" r={r} fill="none" stroke="#EAEEF4" strokeWidth="6.5" />
        {hasScore && (
          <circle
            cx="36"
            cy="36"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeDasharray={`${fill.toFixed(1)} ${c.toFixed(1)}`}
            transform="rotate(-90 36 36)"
          />
        )}
        <text
          x="36"
          y="40"
          textAnchor="middle"
          fontSize="13.5"
          fontWeight="700"
          fill={hasScore ? '#111827' : '#71717A'}
          className="tabular-nums"
        >
          {hasScore ? `${clamped}%` : '—'}
        </text>
      </svg>
      <div className="text-[12.5px] font-semibold text-[#171717] mt-1.5">{label}</div>
      <div className="text-[11px] font-normal text-[#52525B] mt-0.5">
        {hasScore ? subtitle : unavailableLabel}
      </div>
    </div>
  );
};

interface VoyagerHumanBriefCardProps {
  whatLabel: string;
  whatText: string;
  whyLabel: string;
  whyText: string;
  actionLabel: string;
  actionHint?: string;
  primaryButtonLabel?: string;
  onPrimaryAction?: () => void;
}

/**
 * Human-centered plain-language summary card answering:
 * What is happening? / Why? / What can I do now?
 */
export const VoyagerHumanBriefCard: React.FC<VoyagerHumanBriefCardProps> = ({
  whatLabel,
  whatText,
  whyLabel,
  whyText,
  actionLabel,
  actionHint,
  primaryButtonLabel,
  onPrimaryAction,
}) => {
  return (
    <div className="space-y-3 pb-4 border-b border-slate-200/80 text-left">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--role-accent,#0D1E4A)] mb-0.5">
          {whatLabel}
        </div>
        <p className="text-[14px] font-normal text-[#1F2937] leading-relaxed m-0">{whatText}</p>
      </div>

      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--role-accent,#0D1E4A)] mb-0.5">
          {whyLabel}
        </div>
        <p className="text-[14px] font-normal text-[#1F2937] leading-relaxed m-0">{whyText}</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--role-accent,#0D1E4A)] mb-0.5">
            {actionLabel}
          </div>
          {actionHint && (
            <p className="text-[13.5px] font-normal text-[#374151] leading-relaxed m-0">
              {actionHint}
            </p>
          )}
        </div>
        {primaryButtonLabel && onPrimaryAction && (
          <button
            type="button"
            onClick={onPrimaryAction}
            className="px-4 py-2 rounded-full bg-[var(--role-accent,#0D1E4A)] hover:bg-neutral-900 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            {primaryButtonLabel}
          </button>
        )}
      </div>
    </div>
  );
};

interface VoyagerRoleStateCardProps {
  variant: 'unauthorized' | 'empty';
  eyebrow: string;
  heading: string;
  body: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
  testId?: string;
}

export const VoyagerRoleStateCard: React.FC<VoyagerRoleStateCardProps> = ({
  variant,
  eyebrow,
  heading,
  body,
  detail,
  actionLabel,
  onAction,
  testId,
}) => {
  const isUnauth = variant === 'unauthorized';
  return (
    <div
      data-testid={testId}
      className={`p-6 rounded-2xl border text-left ${
        isUnauth
          ? 'bg-[#FFFBFB] border-red-200'
          : 'bg-white border-slate-200'
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
            isUnauth ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-700'
          }`}
        >
          {isUnauth ? <ShieldAlert className="w-5 h-5" /> : <Inbox className="w-5 h-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className={`text-[11px] font-bold uppercase tracking-wider mb-1 ${
              isUnauth ? 'text-red-800' : 'text-slate-500'
            }`}
          >
            {eyebrow}
          </div>
          <h3 className="text-[17px] font-bold text-[#111827] leading-snug mb-1.5">
            {heading}
          </h3>
          <p className="text-[13.5px] font-normal text-[#374151] leading-relaxed max-w-2xl mb-3">
            {body}
          </p>
          {detail && (
            <div
              className={`p-3 rounded-xl text-[12.5px] font-normal leading-relaxed mb-4 border ${
                isUnauth
                  ? 'bg-red-50/70 border-red-200/80 text-red-950'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {detail}
            </div>
          )}
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="px-4 py-2 rounded-full bg-[var(--role-accent,#0D1E4A)] hover:bg-neutral-900 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              {actionLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
