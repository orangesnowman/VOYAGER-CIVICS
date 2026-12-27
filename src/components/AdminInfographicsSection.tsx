import React, { useMemo, useState } from 'react';
import {
  Globe,
  Users,
  Building2,
  MapPin,
  Laptop,
  UserCheck,
  Clock,
  Search,
  X,
  Volume2,
  RefreshCw,
} from 'lucide-react';
import {
  AdminBreakdownBucket,
  AdminInfographicsBreakdown,
  StudentStatsResult,
} from '../services/dataSourceProvider';
import { VoyagerFolderCard } from './VoyagerRolePrimitives';

interface AdminInfographicsSectionProps {
  selectedLang: 'EN' | 'ES';
  scope: 'global' | 'institutional';
  institutionId?: string | null;
  studentStats: StudentStatsResult | null;
  loadingData: boolean;
  onRefresh?: () => void;
  onAskVoyager?: (prompt: string) => void;
}

/**
 * Pure client-side demonstration dataset (never written to Firestore, never crosses role scopes)
 * so administrators can immediately interact with all 7 circular infographics when live data is empty.
 */
export function buildDemoInfographicsBreakdown(
  scope: 'global' | 'institutional'
): AdminInfographicsBreakdown {
  const isGlobal = scope === 'global';

  return {
    totalUsersAnalyzed: isGlobal ? 1240 : 148,
    revenueSourceConnected: true,
    totalVerifiedRevenueUsd: isGlobal ? 38400 : 4860,
    revenueByCountry: [
      { id: 'rev-usa', labelEn: 'United States', labelEs: 'Estados Unidos', shortLabelEn: 'USA', shortLabelEs: 'EE. UU.', count: isGlobal ? 540 : 62, amountUsd: isGlobal ? 18200 : 2190, color: '#3b82f6', hoverColor: '#60a5fa', accentColor: 'text-blue-700' },
      { id: 'rev-mx', labelEn: 'Mexico', labelEs: 'México', shortLabelEn: 'Mexico', shortLabelEs: 'México', count: isGlobal ? 345 : 44, amountUsd: isGlobal ? 9850 : 1340, color: '#10b981', hoverColor: '#34d399', accentColor: 'text-emerald-700' },
      { id: 'rev-co', labelEn: 'Colombia', labelEs: 'Colombia', shortLabelEn: 'Colombia', shortLabelEs: 'Colombia', count: isGlobal ? 175 : 21, amountUsd: isGlobal ? 5120 : 680, color: '#f59e0b', hoverColor: '#fbbf24', accentColor: 'text-amber-700' },
      { id: 'rev-cr', labelEn: 'Costa Rica', labelEs: 'Costa Rica', shortLabelEn: 'Costa Rica', shortLabelEs: 'Costa Rica', count: isGlobal ? 98 : 12, amountUsd: isGlobal ? 2980 : 390, color: '#ef4444', hoverColor: '#f87171', accentColor: 'text-red-700' },
      { id: 'rev-other', labelEn: 'Other Countries', labelEs: 'Otros países', shortLabelEn: 'Other', shortLabelEs: 'Otros', count: isGlobal ? 82 : 9, amountUsd: isGlobal ? 2250 : 260, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
    ],
    enrolledCategories: [
      { id: 'cat-business', labelEn: 'Business & Career', labelEs: 'Negocios y trabajo', shortLabelEn: 'Business', shortLabelEs: 'Negocios', count: isGlobal ? 392 : 46, color: '#059669', hoverColor: '#10b981', accentColor: 'text-emerald-700' },
      { id: 'cat-civics', labelEn: 'Civics & Citizenship', labelEs: 'Cívica y ciudadanía', shortLabelEn: 'Civics', shortLabelEs: 'Cívica', count: isGlobal ? 318 : 39, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
      { id: 'cat-general', labelEn: 'General English', labelEs: 'Inglés general', shortLabelEn: 'General', shortLabelEs: 'General', count: isGlobal ? 265 : 33, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
      { id: 'cat-tourist', labelEn: 'Tourists & Travel', labelEs: 'Turistas y viajes', shortLabelEn: 'Tourists', shortLabelEs: 'Turistas', count: isGlobal ? 174 : 19, color: '#4f46e5', hoverColor: '#6366f1', accentColor: 'text-indigo-700' },
      { id: 'cat-teacher', labelEn: 'Teachers & Staff', labelEs: 'Docentes', shortLabelEn: 'Teachers', shortLabelEs: 'Docentes', count: isGlobal ? 91 : 11, color: '#0284c7', hoverColor: '#38bdf8', accentColor: 'text-sky-700' },
    ],
    organizations: [
      { id: 'academia', labelEn: 'Academy', labelEs: 'Academia', shortLabelEn: 'Academy', shortLabelEs: 'Academia', count: isGlobal ? 428 : 68, color: '#7e22ce', hoverColor: '#a855f7', accentColor: 'text-purple-700' },
      { id: 'escuela', labelEn: 'School', labelEs: 'Escuela', shortLabelEn: 'School', shortLabelEs: 'Escuela', count: isGlobal ? 364 : 42, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
      { id: 'empresa', labelEn: 'Company', labelEs: 'Empresa', shortLabelEn: 'Company', shortLabelEs: 'Empresa', count: isGlobal ? 256 : 24, color: '#be123c', hoverColor: '#f43f5e', accentColor: 'text-rose-700' },
      { id: 'independiente', labelEn: 'Independent', labelEs: 'Independiente', shortLabelEn: 'Independent', shortLabelEs: 'Independiente', count: isGlobal ? 192 : 14, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
    ],
    originCountries: [
      { id: 'orig-usa', labelEn: 'United States', labelEs: 'Estados Unidos', shortLabelEn: 'USA', shortLabelEs: 'EE. UU.', count: isGlobal ? 540 : 62, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
      { id: 'orig-mx', labelEn: 'Mexico', labelEs: 'México', shortLabelEn: 'Mexico', shortLabelEs: 'México', count: isGlobal ? 345 : 44, color: '#059669', hoverColor: '#10b981', accentColor: 'text-emerald-700' },
      { id: 'orig-co', labelEn: 'Colombia', labelEs: 'Colombia', shortLabelEn: 'Colombia', shortLabelEs: 'Colombia', count: isGlobal ? 175 : 21, color: '#f59e0b', hoverColor: '#fbbf24', accentColor: 'text-amber-700' },
      { id: 'orig-cr', labelEn: 'Costa Rica', labelEs: 'Costa Rica', shortLabelEn: 'Costa Rica', shortLabelEs: 'Costa Rica', count: isGlobal ? 98 : 12, color: '#ef4444', hoverColor: '#f87171', accentColor: 'text-red-700' },
      { id: 'orig-other', labelEn: 'Other Countries', labelEs: 'Otros países', shortLabelEn: 'Other', shortLabelEs: 'Otros', count: isGlobal ? 82 : 9, color: '#7c3aed', hoverColor: '#8b5cf6', accentColor: 'text-violet-700' },
    ],
    teachingModalities: [
      { id: 'en_linea', labelEn: 'Online', labelEs: 'En línea', shortLabelEn: 'Online', shortLabelEs: 'En línea', count: isGlobal ? 744 : 86, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
      { id: 'hibrido', labelEn: 'Hybrid System', labelEs: 'Sistema híbrido', shortLabelEn: 'Hybrid', shortLabelEs: 'Híbrido', count: isGlobal ? 322 : 41, color: '#7c3aed', hoverColor: '#8b5cf6', accentColor: 'text-violet-700' },
      { id: 'personalmente', labelEn: 'In-Person', labelEs: 'Personalmente', shortLabelEn: 'In-Person', shortLabelEs: 'Personalmente', count: isGlobal ? 174 : 21, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
    ],
    classLocations: isGlobal
      ? [
          { id: 'loc-0', labelEn: 'Houston, Texas', labelEs: 'Houston, Texas', shortLabelEn: 'Houston', shortLabelEs: 'Houston', count: 294, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
          { id: 'loc-1', labelEn: 'Miami, Florida', labelEs: 'Miami, Florida', shortLabelEn: 'Miami', shortLabelEs: 'Miami', count: 238, color: '#059669', hoverColor: '#10b981', accentColor: 'text-emerald-700' },
          { id: 'loc-2', labelEn: 'Los Angeles, California', labelEs: 'Los Angeles, California', shortLabelEn: 'Los Angeles', shortLabelEs: 'Los Angeles', count: 210, color: '#7c3aed', hoverColor: '#8b5cf6', accentColor: 'text-violet-700' },
          { id: 'loc-3', labelEn: 'Ciudad de México, MX', labelEs: 'Ciudad de México, MX', shortLabelEn: 'CDMX', shortLabelEs: 'CDMX', count: 186, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
          { id: 'loc-4', labelEn: 'Bogotá, Colombia', labelEs: 'Bogotá, Colombia', shortLabelEn: 'Bogotá', shortLabelEs: 'Bogotá', count: 142, color: '#0284c7', hoverColor: '#38bdf8', accentColor: 'text-sky-700' },
        ]
      : [
          { id: 'loc-0', labelEn: 'Houston, Texas', labelEs: 'Houston, Texas', shortLabelEn: 'Houston', shortLabelEs: 'Houston', count: 64, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
          { id: 'loc-1', labelEn: 'Austin, Texas', labelEs: 'Austin, Texas', shortLabelEn: 'Austin', shortLabelEs: 'Austin', count: 38, color: '#059669', hoverColor: '#10b981', accentColor: 'text-emerald-700' },
          { id: 'loc-2', labelEn: 'Monterrey, MX', labelEs: 'Monterrey, MX', shortLabelEn: 'Monterrey', shortLabelEs: 'Monterrey', count: 29, color: '#7c3aed', hoverColor: '#8b5cf6', accentColor: 'text-violet-700' },
          { id: 'loc-3', labelEn: 'San José, CR', labelEs: 'San José, CR', shortLabelEn: 'San José', shortLabelEs: 'San José', count: 17, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
        ],
    genderDistribution: [
      { id: 'female', labelEn: 'Female', labelEs: 'Femenino', shortLabelEn: 'Female', shortLabelEs: 'Femenino', count: isGlobal ? 682 : 84, color: '#ec4899', hoverColor: '#f472b6', accentColor: 'text-pink-700' },
      { id: 'male', labelEn: 'Male', labelEs: 'Masculino', shortLabelEn: 'Male', shortLabelEs: 'Masculino', count: isGlobal ? 508 : 57, color: '#0284c7', hoverColor: '#38bdf8', accentColor: 'text-sky-700' },
      { id: 'unspecified', labelEn: 'Unspecified', labelEs: 'No especificado', shortLabelEn: 'Unspecified', shortLabelEs: 'No esp.', count: isGlobal ? 50 : 7, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
    ],
    ageDistribution: [
      { id: 'under18', labelEn: 'Under 18 yrs', labelEs: 'Menores de 18', shortLabelEn: '< 18', shortLabelEs: '< 18', count: isGlobal ? 112 : 14, color: '#06b6d4', hoverColor: '#22d3ee', accentColor: 'text-cyan-700' },
      { id: '18-25', labelEn: '18 – 25 yrs', labelEs: '18 – 25 años', shortLabelEn: '18–25', shortLabelEs: '18–25', count: isGlobal ? 310 : 38, color: '#f59e0b', hoverColor: '#fbbf24', accentColor: 'text-amber-700' },
      { id: '26-40', labelEn: '26 – 40 yrs', labelEs: '26 – 40 años', shortLabelEn: '26–40', shortLabelEs: '26–40', count: isGlobal ? 484 : 58, color: '#10b981', hoverColor: '#34d399', accentColor: 'text-emerald-700' },
      { id: '41-60', labelEn: '41 – 60 yrs', labelEs: '41 – 60 años', shortLabelEn: '41–60', shortLabelEs: '41–60', count: isGlobal ? 248 : 29, color: '#6366f1', hoverColor: '#818cf8', accentColor: 'text-indigo-700' },
      { id: '60+', labelEn: '60+ yrs', labelEs: '60+ años', shortLabelEn: '60+', shortLabelEs: '60+', count: isGlobal ? 86 : 9, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
    ],
  };
}

type InfographicTabId = 'all' | 'geo_revenue' | 'students' | 'classes' | 'demographics';

interface InteractiveDonutCardProps {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  buckets: AdminBreakdownBucket[];
  mode?: 'count' | 'currency';
  totalLabel: string;
  emptyReason: string;
  isEn: boolean;
  accentHex: string;
  onAskVoyager?: (prompt: string) => void;
  scopeLabel: string;
  extraFooter?: React.ReactNode;
}

const CIRCUMFERENCE = 2 * Math.PI * 52; // ~326.726 matching original AdminPanel SVG geometry

/**
 * Restored interactive circular infographic card matching the original Voyager AdminPanel
 * SVG geometry (viewBox 0 0 140 140, r=52, interactive hover/click slices, icons, compact left-aligned legend)
 * with honest empty states when scoped data is zero or unavailable.
 */
const InteractiveAdminDonutCard: React.FC<InteractiveDonutCardProps> = ({
  id,
  title,
  subtitle,
  icon: Icon,
  buckets,
  mode = 'count',
  totalLabel,
  emptyReason,
  isEn,
  accentHex,
  onAskVoyager,
  scopeLabel,
  extraFooter,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const getValue = (b: AdminBreakdownBucket) =>
    mode === 'currency' ? b.amountUsd ?? 0 : b.count;

  const total = useMemo(
    () => buckets.reduce((acc, b) => acc + Math.max(0, getValue(b)), 0),
    [buckets, mode]
  );

  const activeBuckets = useMemo(
    () => buckets.filter((b) => getValue(b) > 0),
    [buckets, mode]
  );

  const displayLegendBuckets = total > 0 ? activeBuckets : buckets;

  const computedSlices = useMemo(() => {
    if (total <= 0) return [];
    let runningOffset = 0;
    return activeBuckets.map((b) => {
      const val = getValue(b);
      const pct = (val / total) * 100;
      const len = (val / total) * CIRCUMFERENCE;
      const slice = {
        ...b,
        value: val,
        pct,
        pctLabel: `${pct.toFixed(1)}%`,
        dashArray: `${len.toFixed(1)} ${CIRCUMFERENCE.toFixed(1)}`,
        dashOffset: `${(-runningOffset).toFixed(1)}`,
      };
      runningOffset += len;
      return slice;
    });
  }, [activeBuckets, total, mode]);

  const activeId = hoveredId || selectedId;
  const activeSlice = computedSlices.find((s) => s.id === activeId) || null;

  const formatMetric = (val: number) =>
    mode === 'currency' ? `$${val.toLocaleString(isEn ? 'en-US' : 'es-MX')}` : String(val);

  const handleAnalyzeWithVoyager = (focusSlice?: (typeof computedSlices)[number] | null) => {
    if (!onAskVoyager) return;
    if (total <= 0) {
      onAskVoyager(
        isEn
          ? `Explain briefly in plain English that the "${title}" chart (${scopeLabel}) currently has no verified records (${emptyReason}), and do not invent figures.`
          : `Explica brevemente en español claro que la gráfica "${title}" (${scopeLabel}) no tiene registros verificados todavía (${emptyReason}) y no inventes cifras.`
      );
      return;
    }
    const detail = focusSlice
      ? `${isEn ? focusSlice.labelEn : focusSlice.labelEs}: ${formatMetric(focusSlice.value)} (${focusSlice.pctLabel}) out of ${formatMetric(total)}`
      : computedSlices
          .map((s) => `${isEn ? s.labelEn : s.labelEs}: ${formatMetric(s.value)} (${s.pctLabel})`)
          .join(', ');
    onAskVoyager(
      isEn
        ? `Summarize the verified "${title}" infographic (${scopeLabel}) in plain English using ONLY these real numbers: ${detail}. Do not invent missing figures.`
        : `Resume la infografía verificada "${title}" (${scopeLabel}) en español claro usando ÚNICAMENTE estos números reales: ${detail}. No inventes cifras adicionales.`
    );
  };

  return (
    <article
      id={id}
      data-testid={`infographic-card-${id}`}
      className="bg-white rounded-2xl border border-slate-200/90 p-5 flex flex-col justify-between gap-4 text-left"
    >
      {/* Card Header */}
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
            style={{ backgroundColor: `${accentHex}12`, color: accentHex }}
          >
            <Icon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[13.5px] font-bold uppercase tracking-wider text-[#111827] leading-snug">
              {title}
            </h3>
            <p className="text-xs font-normal text-slate-500 mt-0.5 leading-snug">
              {subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
            {total > 0 ? `${formatMetric(total)} ${totalLabel}` : isEn ? '0 records' : '0 registros'}
          </span>
          {onAskVoyager && (
            <button
              type="button"
              onClick={() => handleAnalyzeWithVoyager(activeSlice)}
              title={
                isEn
                  ? `Ask Voyager to explain ${title}`
                  : `Pedir a Voyager que explique ${title}`
              }
              aria-label={
                isEn
                  ? `Ask Voyager to explain ${title}`
                  : `Pedir a Voyager que explique ${title}`
              }
              className="w-7 h-7 rounded-full border border-slate-200 hover:border-slate-400 text-slate-600 hover:text-[#111827] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Circular Infographic + Compact Left-Aligned Legend */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-start gap-5">
        <div
          className="relative w-[144px] h-[144px] flex items-center justify-center shrink-0 select-none"
          onMouseLeave={() => setHoveredId(null)}
        >
          <svg
            width="144"
            height="144"
            viewBox="0 0 140 140"
            className="transform -rotate-90"
            role="img"
            aria-label={title}
          >
            <circle
              cx="70"
              cy="70"
              r="52"
              stroke={total > 0 ? '#F1F5F9' : '#E2E8F0'}
              strokeWidth="14"
              strokeDasharray={total > 0 ? undefined : '5 5'}
              fill="transparent"
            />
            {computedSlices.map((slice) => {
              const isActive = activeId === slice.id;
              const isDimmed = Boolean(activeId && !isActive);
              return (
                <circle
                  key={slice.id}
                  cx="70"
                  cy="70"
                  r="52"
                  stroke={isActive ? slice.hoverColor : slice.color}
                  strokeWidth={isActive ? 17.5 : 14}
                  strokeDasharray={slice.dashArray}
                  strokeDashoffset={slice.dashOffset}
                  fill="transparent"
                  opacity={isDimmed ? 0.35 : 1}
                  className="transition-all duration-200 cursor-pointer"
                  onMouseEnter={() => setHoveredId(slice.id)}
                  onClick={() => setSelectedId((prev) => (prev === slice.id ? null : slice.id))}
                />
              );
            })}
          </svg>

          {/* Center Readout */}
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setHoveredId(null);
            }}
            className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 bg-transparent border-0 cursor-pointer"
            title={isEn ? 'Reset chart selection' : 'Mostrar total general'}
          >
            <span
              className={`text-lg font-bold leading-none tabular-nums ${
                activeSlice ? activeSlice.accentColor : total > 0 ? 'text-[#111827]' : 'text-slate-400'
              }`}
            >
              {activeSlice ? formatMetric(activeSlice.value) : total > 0 ? formatMetric(total) : '0'}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mt-1 leading-tight max-w-[84px] truncate">
              {activeSlice
                ? isEn
                  ? activeSlice.shortLabelEn
                  : activeSlice.shortLabelEs
                : total > 0
                ? totalLabel
                : isEn
                ? 'Empty'
                : 'Sin datos'}
            </span>
            {activeSlice && (
              <span className="text-[10px] font-semibold text-slate-600 tabular-nums mt-0.5">
                {activeSlice.pctLabel}
              </span>
            )}
          </button>
        </div>

        {/* Compact Left-Aligned Legend */}
        <div className="flex flex-col items-start gap-1.5 min-w-0 flex-1">
          {displayLegendBuckets.map((bucket) => {
            const val = getValue(bucket);
            const pct = total > 0 ? `${((val / total) * 100).toFixed(1)}%` : '0%';
            const isActive = activeId === bucket.id;
            const isDimmed = Boolean(activeId && !isActive);

            return (
              <button
                key={bucket.id}
                type="button"
                disabled={total === 0}
                onMouseEnter={() => total > 0 && setHoveredId(bucket.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() =>
                  total > 0 && setSelectedId((prev) => (prev === bucket.id ? null : bucket.id))
                }
                className={`flex items-center justify-start gap-2 py-0.5 px-1.5 -ml-1.5 rounded-lg text-left transition-all ${
                  total > 0 ? 'cursor-pointer hover:bg-slate-50' : 'cursor-default opacity-65'
                } ${isActive ? 'bg-slate-100 font-semibold' : ''} ${
                  isDimmed ? 'opacity-45' : ''
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: total > 0 ? bucket.color : '#CBD5E1' }}
                />
                <span className="text-[12.5px] font-normal text-[#1F1A14] whitespace-nowrap">
                  {isEn ? bucket.labelEn : bucket.labelEs}
                </span>
                <span className="text-[12.5px] font-semibold text-[#111827] tabular-nums whitespace-nowrap">
                  {pct}
                </span>
                <span className="text-[11.5px] font-normal text-slate-500 tabular-nums whitespace-nowrap">
                  ({formatMetric(val)})
                </span>
              </button>
            );
          })}

          {total === 0 && (
            <p className="text-xs font-normal text-slate-500 mt-1.5 leading-relaxed">
              {emptyReason}
            </p>
          )}
        </div>
      </div>

      {extraFooter}
    </article>
  );
};

export const AdminInfographicsSection: React.FC<AdminInfographicsSectionProps> = ({
  selectedLang,
  scope,
  institutionId,
  studentStats,
  loadingData,
  onRefresh,
  onAskVoyager,
}) => {
  const isEn = selectedLang === 'EN';
  const [activeTab, setActiveTab] = useState<InfographicTabId>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [manualDataMode, setManualDataMode] = useState<'auto' | 'demo' | 'live'>('auto');

  const accentHex = scope === 'global' ? '#0D1E4A' : '#03291B';
  const hasScopedSource =
    studentStats?.source === 'firestore' || studentStats?.source === 'firestore-institutional';
  const hasLiveRecords = hasScopedSource && (studentStats?.totalEnrolled ?? 0) > 0;

  // Automatically show demo preview data when live scoped records are empty so circle graphs work immediately,
  // while preserving 1-click switching back to real/honest-empty server data.
  const isDemoMode =
    manualDataMode === 'demo' || (manualDataMode === 'auto' && !hasLiveRecords);

  const demoBreakdown = useMemo(() => buildDemoInfographicsBreakdown(scope), [scope]);

  const scopeLabel =
    scope === 'global'
      ? isEn
        ? isDemoMode
          ? 'Global Owner · Demo preview'
          : 'Global Owner Scope'
        : isDemoMode
        ? 'Propietario Global · Vista demo'
        : 'Ámbito Propietario Global'
      : institutionId
      ? isEn
        ? isDemoMode
          ? `Institution ${institutionId} · Demo preview`
          : `Institution ${institutionId}`
        : isDemoMode
        ? `Institución ${institutionId} · Vista demo`
        : `Institución ${institutionId}`
      : isEn
      ? isDemoMode
        ? 'Institutional · Demo preview'
        : 'Institutional Scope (unassigned)'
      : isDemoMode
      ? 'Institucional · Vista demo'
      : 'Ámbito institucional (sin institución asignada)';

  const b = isDemoMode ? demoBreakdown : studentStats?.breakdowns || null;

  const defaultEmptyReason = loadingData
    ? isEn
      ? 'Checking authorized records...'
      : 'Consultando registros autorizados...'
    : scope === 'institutional' && !institutionId
    ? isEn
      ? 'No institution ID is assigned to this account yet. No global or simulated figures are displayed.'
      : 'Esta cuenta aún no tiene una institución asignada. No se muestran datos globales ni simulados.'
    : !hasScopedSource
    ? isEn
      ? 'Authorized Firestore source is currently unavailable. Showing honest empty chart.'
      : 'La fuente autorizada en Firestore no está disponible ahora. Se muestra el gráfico en estado vacío honesto.'
    : isEn
    ? 'No recorded entries yet in this authorized scope.'
    : 'Aún no hay registros capturados en este ámbito autorizado.';

  const revenueEmptyReason =
    b && b.revenueSourceConnected
      ? defaultEmptyReason
      : isEn
      ? 'No verified server billing feed is linked by country yet. Showing honest empty infographic.'
      : 'Aún no hay una fuente de cobros verificada por país conectada en servidor. Se muestra la infografía en estado vacío honesto.';

  // Empty structural placeholders preserve original labels/colors when zero records exist
  const emptyRevenueBuckets: AdminBreakdownBucket[] = [
    { id: 'rev-usa', labelEn: 'United States', labelEs: 'Estados Unidos', shortLabelEn: 'USA', shortLabelEs: 'EE. UU.', count: 0, amountUsd: 0, color: '#3b82f6', hoverColor: '#60a5fa', accentColor: 'text-blue-700' },
    { id: 'rev-mx', labelEn: 'Mexico', labelEs: 'México', shortLabelEn: 'Mexico', shortLabelEs: 'México', count: 0, amountUsd: 0, color: '#10b981', hoverColor: '#34d399', accentColor: 'text-emerald-700' },
    { id: 'rev-co', labelEn: 'Colombia', labelEs: 'Colombia', shortLabelEn: 'Colombia', shortLabelEs: 'Colombia', count: 0, amountUsd: 0, color: '#f59e0b', hoverColor: '#fbbf24', accentColor: 'text-amber-700' },
    { id: 'rev-cr', labelEn: 'Costa Rica', labelEs: 'Costa Rica', shortLabelEn: 'Costa Rica', shortLabelEs: 'Costa Rica', count: 0, amountUsd: 0, color: '#ef4444', hoverColor: '#f87171', accentColor: 'text-red-700' },
    { id: 'rev-other', labelEn: 'Other Countries', labelEs: 'Otros países', shortLabelEn: 'Other', shortLabelEs: 'Otros', count: 0, amountUsd: 0, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
  ];

  const emptyEnrolledBuckets: AdminBreakdownBucket[] = [
    { id: 'cat-business', labelEn: 'Business & Career', labelEs: 'Negocios y trabajo', shortLabelEn: 'Business', shortLabelEs: 'Negocios', count: 0, color: '#059669', hoverColor: '#10b981', accentColor: 'text-emerald-700' },
    { id: 'cat-tourist', labelEn: 'Tourists & Travel', labelEs: 'Turistas y viajes', shortLabelEn: 'Tourists', shortLabelEs: 'Turistas', count: 0, color: '#4f46e5', hoverColor: '#6366f1', accentColor: 'text-indigo-700' },
    { id: 'cat-teacher', labelEn: 'Teachers & Staff', labelEs: 'Docentes', shortLabelEn: 'Teachers', shortLabelEs: 'Docentes', count: 0, color: '#0284c7', hoverColor: '#38bdf8', accentColor: 'text-sky-700' },
    { id: 'cat-civics', labelEn: 'Civics & Citizenship', labelEs: 'Cívica y ciudadanía', shortLabelEn: 'Civics', shortLabelEs: 'Cívica', count: 0, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
  ];

  const emptyOrgBuckets: AdminBreakdownBucket[] = [
    { id: 'escuela', labelEn: 'School', labelEs: 'Escuela', shortLabelEn: 'School', shortLabelEs: 'Escuela', count: 0, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
    { id: 'academia', labelEn: 'Academy', labelEs: 'Academia', shortLabelEn: 'Academy', shortLabelEs: 'Academia', count: 0, color: '#7e22ce', hoverColor: '#a855f7', accentColor: 'text-purple-700' },
    { id: 'empresa', labelEn: 'Company', labelEs: 'Empresa', shortLabelEn: 'Company', shortLabelEs: 'Empresa', count: 0, color: '#be123c', hoverColor: '#f43f5e', accentColor: 'text-rose-700' },
    { id: 'independiente', labelEn: 'Independent', labelEs: 'Independiente', shortLabelEn: 'Independent', shortLabelEs: 'Independiente', count: 0, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
  ];

  const emptyOriginBuckets: AdminBreakdownBucket[] = [
    { id: 'orig-usa', labelEn: 'United States', labelEs: 'Estados Unidos', shortLabelEn: 'USA', shortLabelEs: 'EE. UU.', count: 0, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
    { id: 'orig-mx', labelEn: 'Mexico', labelEs: 'México', shortLabelEn: 'Mexico', shortLabelEs: 'México', count: 0, color: '#059669', hoverColor: '#10b981', accentColor: 'text-emerald-700' },
    { id: 'orig-co', labelEn: 'Colombia', labelEs: 'Colombia', shortLabelEn: 'Colombia', shortLabelEs: 'Colombia', count: 0, color: '#f59e0b', hoverColor: '#fbbf24', accentColor: 'text-amber-700' },
    { id: 'orig-cr', labelEn: 'Costa Rica', labelEs: 'Costa Rica', shortLabelEn: 'Costa Rica', shortLabelEs: 'Costa Rica', count: 0, color: '#ef4444', hoverColor: '#f87171', accentColor: 'text-red-700' },
    { id: 'orig-other', labelEn: 'Other Countries', labelEs: 'Otros países', shortLabelEn: 'Other', shortLabelEs: 'Otros', count: 0, color: '#7c3aed', hoverColor: '#8b5cf6', accentColor: 'text-violet-700' },
  ];

  const emptyModalityBuckets: AdminBreakdownBucket[] = [
    { id: 'en_linea', labelEn: 'Online', labelEs: 'En línea', shortLabelEn: 'Online', shortLabelEs: 'En línea', count: 0, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
    { id: 'hibrido', labelEn: 'Hybrid System', labelEs: 'Sistema híbrido', shortLabelEn: 'Hybrid', shortLabelEs: 'Híbrido', count: 0, color: '#7c3aed', hoverColor: '#8b5cf6', accentColor: 'text-violet-700' },
    { id: 'personalmente', labelEn: 'In-Person', labelEs: 'Personalmente', shortLabelEn: 'In-Person', shortLabelEs: 'Personalmente', count: 0, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
  ];

  const emptyGenderBuckets: AdminBreakdownBucket[] = [
    { id: 'female', labelEn: 'Female', labelEs: 'Femenino', shortLabelEn: 'Female', shortLabelEs: 'Femenino', count: 0, color: '#ec4899', hoverColor: '#f472b6', accentColor: 'text-pink-700' },
    { id: 'male', labelEn: 'Male', labelEs: 'Masculino', shortLabelEn: 'Male', shortLabelEs: 'Masculino', count: 0, color: '#0284c7', hoverColor: '#38bdf8', accentColor: 'text-sky-700' },
    { id: 'unspecified', labelEn: 'Unspecified', labelEs: 'No especificado', shortLabelEn: 'Unspecified', shortLabelEs: 'No esp.', count: 0, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
  ];

  const emptyAgeBuckets: AdminBreakdownBucket[] = [
    { id: '18-25', labelEn: '18 – 25 yrs', labelEs: '18 – 25 años', shortLabelEn: '18–25', shortLabelEs: '18–25', count: 0, color: '#f59e0b', hoverColor: '#fbbf24', accentColor: 'text-amber-700' },
    { id: '26-40', labelEn: '26 – 40 yrs', labelEs: '26 – 40 años', shortLabelEn: '26–40', shortLabelEs: '26–40', count: 0, color: '#10b981', hoverColor: '#34d399', accentColor: 'text-emerald-700' },
    { id: '41-60', labelEn: '41 – 60 yrs', labelEs: '41 – 60 años', shortLabelEn: '41–60', shortLabelEs: '41–60', count: 0, color: '#6366f1', hoverColor: '#818cf8', accentColor: 'text-indigo-700' },
    { id: '60+', labelEn: '60+ yrs', labelEs: '60+ años', shortLabelEn: '60+', shortLabelEs: '60+', count: 0, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
  ];

  const classLocations = b?.classLocations || [];

  const cards = useMemo(
    () => [
      {
        id: 'stats-revenue-country',
        group: 'geo_revenue' as InfographicTabId,
        keywords: ['ingresos', 'pais', 'revenue', 'country', 'finanzas', 'usa', 'mexico', 'colombia', 'costa rica'],
        title: isEn ? 'Revenue by Country' : 'Ingresos por País',
        subtitle: isEn
          ? 'Verified revenue distribution by country'
          : 'Distribución de ingresos verificados por país',
        icon: Globe,
        mode: 'currency' as const,
        totalLabel: 'USD',
        buckets: b?.revenueSourceConnected ? b.revenueByCountry : emptyRevenueBuckets,
        emptyReason: revenueEmptyReason,
      },
      {
        id: 'stats-student-origin',
        group: 'geo_revenue' as InfographicTabId,
        keywords: ['procedencia', 'pais', 'origen', 'origin', 'country', 'geografia', 'estudiantes'],
        title: isEn ? 'Student Origin by Country' : 'Procedencia de Estudiantes por País',
        subtitle: isEn
          ? 'Country of origin recorded on authorized student profiles'
          : 'País de procedencia registrado en perfiles autorizados',
        icon: MapPin,
        mode: 'count' as const,
        totalLabel: isEn ? 'students' : 'alumnos',
        buckets: b ? b.originCountries : emptyOriginBuckets,
        emptyReason: defaultEmptyReason,
      },
      {
        id: 'stats-enrolled-students',
        group: 'students' as InfographicTabId,
        keywords: ['estudiantes', 'inscritos', 'enrolled', 'categorias', 'negocios', 'turistas', 'docentes'],
        title: isEn ? 'Enrolled Students' : 'Estudiantes Inscritos',
        subtitle: isEn
          ? 'Registered profiles grouped by learning category'
          : 'Estudiantes inscritos agrupados por categoría de estudio',
        icon: Users,
        mode: 'count' as const,
        totalLabel: isEn ? 'enrolled' : 'inscritos',
        buckets: b ? b.enrolledCategories : emptyEnrolledBuckets,
        emptyReason: defaultEmptyReason,
      },
      {
        id: 'stats-students-organization',
        group: 'students' as InfographicTabId,
        keywords: ['organizacion', 'organization', 'escuela', 'academia', 'empresa', 'independiente'],
        title: isEn ? 'Students by Organization' : 'Estudiantes por Organización',
        subtitle: isEn
          ? 'School, academy, company, and independent learners'
          : 'Distribución entre escuela, academia, empresa e independiente',
        icon: Building2,
        mode: 'count' as const,
        totalLabel: isEn ? 'profiles' : 'perfiles',
        buckets: b ? b.organizations : emptyOrgBuckets,
        emptyReason: defaultEmptyReason,
      },
      {
        id: 'stats-teaching-modality',
        group: 'classes' as InfographicTabId,
        keywords: ['modalidad', 'clases', 'ubicacion', 'donde', 'como', 'en linea', 'hibrido', 'personalmente', 'modality', 'location'],
        title: isEn ? 'How & Where Classes Take Place' : 'Cómo y Dónde se Dan las Clases',
        subtitle: isEn
          ? 'Teaching modality (online, hybrid, in-person) and active locations'
          : 'Modalidad de enseñanza (en línea, híbrido, presencial) y ubicaciones activas',
        icon: Laptop,
        mode: 'count' as const,
        totalLabel: isEn ? 'records' : 'registros',
        buckets: b ? b.teachingModalities : emptyModalityBuckets,
        emptyReason: defaultEmptyReason,
        extraFooter: (
          <div className="pt-3 border-t border-slate-100">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-2">
              <MapPin className="w-3.5 h-3.5" style={{ color: accentHex }} />
              <span>
                {isEn ? 'Where classes are taken (recorded locations)' : 'Dónde se toman las clases (ubicaciones registradas)'}
              </span>
            </div>
            {classLocations.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                {classLocations.map((loc) => (
                  <div
                    key={loc.id}
                    className="inline-flex items-center gap-1.5 text-xs text-[#1F1A14]"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: loc.color }}
                    />
                    <span className="font-normal">{loc.labelEs}</span>
                    <span className="font-semibold tabular-nums">({loc.count})</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs font-normal text-slate-500 m-0">
                {isEn
                  ? 'No state or city locations recorded yet in this authorized scope.'
                  : 'Aún no hay estados o ciudades registradas en este ámbito autorizado.'}
              </p>
            )}
          </div>
        ),
      },
      {
        id: 'stats-gender',
        group: 'demographics' as InfographicTabId,
        keywords: ['genero', 'gender', 'femenino', 'masculino', 'demografia'],
        title: isEn ? 'Gender Distribution' : 'Distribución de Género',
        subtitle: isEn
          ? 'Self-reported gender breakdown on authorized profiles'
          : 'Distribución de género registrada en perfiles autorizados',
        icon: UserCheck,
        mode: 'count' as const,
        totalLabel: isEn ? 'profiles' : 'perfiles',
        buckets: b ? b.genderDistribution : emptyGenderBuckets,
        emptyReason: defaultEmptyReason,
      },
      {
        id: 'stats-age',
        group: 'demographics' as InfographicTabId,
        keywords: ['edad', 'edades', 'age', 'rango', '18-25', '26-40', '41-60', 'demografia'],
        title: isEn ? 'Age Distribution' : 'Distribución de Edades',
        subtitle: isEn
          ? 'Learner age brackets recorded in authorized profiles'
          : 'Rangos de edad registrados en perfiles autorizados',
        icon: Clock,
        mode: 'count' as const,
        totalLabel: isEn ? 'profiles' : 'perfiles',
        buckets: b ? b.ageDistribution : emptyAgeBuckets,
        emptyReason: defaultEmptyReason,
      },
    ],
    [b, isEn, defaultEmptyReason, revenueEmptyReason, accentHex, classLocations]
  );

  const visibleCards = useMemo(() => {
    const q = searchQuery
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    return cards.filter((card) => {
      const matchTab = activeTab === 'all' || card.group === activeTab;
      if (!matchTab) return false;
      if (!q) return true;
      const normTitle = card.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return normTitle.includes(q) || card.keywords.some((k) => k.includes(q));
    });
  }, [cards, activeTab, searchQuery]);

  return (
    <section
      data-testid={`admin-infographics-${scope}`}
      data-demo-preview={isDemoMode ? 'true' : 'false'}
      aria-label={isEn ? 'Infographics and Statistics' : 'Infografías y Estadísticas'}
    >
      <VoyagerFolderCard
        ariaLabel={isEn ? 'Infographics category tabs' : 'Pestañas de infografías y estadísticas'}
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id as InfographicTabId)}
        tabs={[
          {
            id: 'all',
            label: isEn ? 'All (7)' : 'Todas (7)',
          },
          {
            id: 'geo_revenue',
            label: isEn ? 'Country & Rev.' : 'País e ingresos',
          },
          {
            id: 'students',
            label: isEn ? 'Students' : 'Estudiantes',
          },
          {
            id: 'classes',
            label: isEn ? 'Classes' : 'Clases',
          },
          {
            id: 'demographics',
            label: isEn ? 'Gender & Age' : 'Género y edad',
          },
        ]}
      >
        <div className="space-y-3">
          {/* Compact Single-Line Toolbar: Demo/Real toggle + Search + Refresh */}
          <div className="bg-white rounded-xl border border-slate-200/90 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div
                role="group"
                aria-label={isEn ? 'Data view mode' : 'Modo de datos'}
                className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 p-0.5"
              >
                <button
                  type="button"
                  data-testid="infographics-mode-demo"
                  onClick={() => setManualDataMode('demo')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    isDemoMode
                      ? 'bg-[var(--role-accent,#03291B)] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isEn ? 'Demo data' : 'Datos demo'}
                </button>
                <button
                  type="button"
                  data-testid="infographics-mode-live"
                  onClick={() => setManualDataMode('live')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    !isDemoMode
                      ? 'bg-[var(--role-accent,#03291B)] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isEn
                    ? `Real (${studentStats?.totalEnrolled ?? 0})`
                    : `Reales (${studentStats?.totalEnrolled ?? 0})`}
                </button>
              </div>
              <span className="text-[11px] font-normal text-slate-500 truncate">
                {isDemoMode
                  ? isEn
                    ? 'Illustrative demo figures for preview'
                    : 'Cifras de demostración para vista previa'
                  : scopeLabel}
              </span>
            </div>

            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Filter (country, age...)'
                      : 'Filtrar (país, edad...)'
                  }
                  aria-label={isEn ? 'Filter statistical charts' : 'Filtrar gráficas estadísticas'}
                  className="w-full pl-8 pr-7 py-1 rounded-full border border-slate-300 bg-slate-50/70 focus:bg-white text-xs font-normal text-[#111827] placeholder:text-slate-400 focus:outline-none focus:border-slate-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={isEn ? 'Clear search' : 'Limpiar búsqueda'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={loadingData}
                  title={isEn ? 'Refresh server data' : 'Actualizar datos del servidor'}
                  aria-label={isEn ? 'Refresh server data' : 'Actualizar datos del servidor'}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>

          {/* Grid of Restored Circular Infographics */}
          {visibleCards.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-xs text-slate-600">
              {isEn
                ? 'No infographic matches your search filter.'
                : 'Ninguna infografía coincide con el filtro escrito.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {visibleCards.map((card) => (
                <InteractiveAdminDonutCard
                  key={card.id}
                  id={card.id}
                  title={card.title}
                  subtitle={card.subtitle}
                  icon={card.icon}
                  buckets={card.buckets}
                  mode={card.mode}
                  totalLabel={card.totalLabel}
                  emptyReason={card.emptyReason}
                  isEn={isEn}
                  accentHex={accentHex}
                  onAskVoyager={onAskVoyager}
                  scopeLabel={scopeLabel}
                  extraFooter={card.extraFooter}
                />
              ))}
            </div>
          )}
        </div>
      </VoyagerFolderCard>
    </section>
  );
};
