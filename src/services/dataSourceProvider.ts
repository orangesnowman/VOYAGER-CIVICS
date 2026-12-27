import { useState, useEffect } from 'react';
import { db, auth, getCachedServerAuthContext } from './firebaseAuth';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { withTimeout, isFirestoreQuotaExceeded, handleFirestoreWriteError } from './userProfileService';

export type DataSourceMode = 'demo' | 'live' | 'hybrid';

const STORAGE_KEY = 'voyager_data_source_mode';

export interface AdminBreakdownBucket {
  id: string;
  labelEn: string;
  labelEs: string;
  shortLabelEn: string;
  shortLabelEs: string;
  count: number;
  amountUsd?: number;
  color: string;
  hoverColor: string;
  accentColor: string;
}

export interface AdminInfographicsBreakdown {
  totalUsersAnalyzed: number;
  revenueByCountry: AdminBreakdownBucket[];
  revenueSourceConnected: boolean;
  totalVerifiedRevenueUsd: number;
  enrolledCategories: AdminBreakdownBucket[];
  organizations: AdminBreakdownBucket[];
  originCountries: AdminBreakdownBucket[];
  teachingModalities: AdminBreakdownBucket[];
  classLocations: AdminBreakdownBucket[];
  genderDistribution: AdminBreakdownBucket[];
  ageDistribution: AdminBreakdownBucket[];
}

export interface StudentStatsResult {
  totalEnrolled: number;
  activeUsersCount: number;
  source:
    | 'firestore'
    | 'firestore-institutional'
    | 'scoped-unavailable'
    | 'unauthorized'
    | 'demo'
    | 'hybrid-live'
    | 'hybrid-demo';
  institutionId?: string | null;
  breakdowns?: AdminInfographicsBreakdown | null;
}

function normalizeText(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function aggregateAuthorizedUserDocs(docs: Array<Record<string, any>>): AdminInfographicsBreakdown {
  const total = docs.length;

  // 1. Enrolled Students by Category (original AdminPanel palette)
  const catCounts = { business: 0, tourist: 0, teacher: 0, civics: 0, general: 0 };
  // 2. Organization Type (original AdminPanel palette: School, Academy, Company, Independent)
  const orgCounts = { escuela: 0, academia: 0, empresa: 0, independiente: 0 };
  // 3. Country of Origin & Verified Revenue by Country
  const countryCounts = { usa: 0, mexico: 0, colombia: 0, costarica: 0, other: 0, unspecified: 0 };
  const countryRevenue = { usa: 0, mexico: 0, colombia: 0, costarica: 0, other: 0 };
  let totalVerifiedRevenueUsd = 0;
  let revenueSourceConnected = false;
  // 4. Teaching Modality (original AdminPanel palette: Online, Hybrid, In-Person)
  const modCounts = { en_linea: 0, hibrido: 0, personalmente: 0, unspecified: 0 };
  // 5. Class / Learner Location (where classes happen)
  const locationMap = new Map<string, number>();
  // 6. Gender Distribution (original AdminPanel palette)
  const genderCounts = { female: 0, male: 0, unspecified: 0 };
  // 7. Age Distribution (original AdminPanel palette)
  const ageCounts = { under18: 0, a18_25: 0, a26_40: 0, a41_60: 0, a60plus: 0, unspecified: 0 };

  for (const data of docs) {
    // Category
    const catRaw = normalizeText(data.category || data.goal || data.role);
    if (catRaw.includes('negocio') || catRaw.includes('business') || catRaw.includes('trabajo') || catRaw.includes('career') || catRaw.includes('ejecutiv')) {
      catCounts.business += 1;
    } else if (catRaw.includes('turis') || catRaw.includes('viaj') || catRaw.includes('travel')) {
      catCounts.tourist += 1;
    } else if (catRaw.includes('docente') || catRaw.includes('profesor') || catRaw.includes('teacher') || catRaw.includes('maestr')) {
      catCounts.teacher += 1;
    } else if (catRaw.includes('civic') || catRaw.includes('ciudadan') || catRaw.includes('citizen') || catRaw.includes('uscis')) {
      catCounts.civics += 1;
    } else {
      catCounts.general += 1;
    }

    // Organization
    const orgRaw = normalizeText(data.organizationType || data.organization || data.orgType || data.category);
    if (orgRaw.includes('escuela') || orgRaw.includes('school') || orgRaw.includes('colegio') || orgRaw.includes('universidad')) {
      orgCounts.escuela += 1;
    } else if (orgRaw.includes('academia') || orgRaw.includes('academy') || orgRaw.includes('instituto')) {
      orgCounts.academia += 1;
    } else if (orgRaw.includes('empresa') || orgRaw.includes('company') || orgRaw.includes('corporat')) {
      orgCounts.empresa += 1;
    } else if (data.institutionId) {
      orgCounts.academia += 1;
    } else {
      orgCounts.independiente += 1;
    }

    // Country of Origin
    const countryRaw = normalizeText(data.country || data.originCountry || data.pais);
    let countryKey: 'usa' | 'mexico' | 'colombia' | 'costarica' | 'other' | 'unspecified' = 'unspecified';
    if (!countryRaw) {
      countryKey = 'unspecified';
    } else if (countryRaw.includes('usa') || countryRaw.includes('united states') || countryRaw.includes('estados unidos') || countryRaw === 'us' || countryRaw === 'eeuu' || countryRaw === 'ee. uu.') {
      countryKey = 'usa';
    } else if (countryRaw.includes('mexic')) {
      countryKey = 'mexico';
    } else if (countryRaw.includes('colomb')) {
      countryKey = 'colombia';
    } else if (countryRaw.includes('costa rica')) {
      countryKey = 'costarica';
    } else {
      countryKey = 'other';
    }
    countryCounts[countryKey] += 1;

    // Verified Revenue by Country (strictly from server-verified numeric fields only)
    const verifiedRev = Number(data.verifiedMonthlyRevenueUsd ?? data.verifiedRevenueUsd ?? 0);
    if (Number.isFinite(verifiedRev) && verifiedRev > 0) {
      revenueSourceConnected = true;
      totalVerifiedRevenueUsd += verifiedRev;
      const revKey = countryKey === 'unspecified' ? 'other' : countryKey;
      countryRevenue[revKey] += verifiedRev;
    }

    // Teaching Modality
    const modRaw = normalizeText(data.teachingModality || data.modality || data.preferredModality || data.classModality);
    if (modRaw.includes('hibrid') || modRaw.includes('hybrid')) {
      modCounts.hibrido += 1;
    } else if (modRaw.includes('presencial') || modRaw.includes('personal') || modRaw.includes('in-person') || modRaw.includes('in person')) {
      modCounts.personalmente += 1;
    } else if (modRaw.includes('linea') || modRaw.includes('online') || modRaw.includes('virtual') || modRaw.includes('remoto')) {
      modCounts.en_linea += 1;
    } else {
      modCounts.unspecified += 1;
    }

    // Location (state / city / country)
    const rawState = String(data.usState || data.state || data.city || '').trim();
    const rawCountryDisplay = String(data.country || '').trim();
    const locLabel = rawState && rawCountryDisplay
      ? `${rawState}, ${rawCountryDisplay}`
      : rawState || rawCountryDisplay || '';
    if (locLabel) {
      locationMap.set(locLabel, (locationMap.get(locLabel) || 0) + 1);
    }

    // Gender
    const genderRaw = normalizeText(data.gender || data.genero || data.sex);
    if (genderRaw === 'f' || genderRaw.includes('femen') || genderRaw.includes('female') || genderRaw.includes('mujer') || genderRaw.includes('woman')) {
      genderCounts.female += 1;
    } else if (genderRaw === 'm' || genderRaw.includes('mascul') || genderRaw.includes('male') || genderRaw.includes('hombre') || genderRaw.includes('man')) {
      genderCounts.male += 1;
    } else {
      genderCounts.unspecified += 1;
    }

    // Age
    const numericAge = typeof data.age === 'number' ? data.age : Number(data.age);
    const ageRangeRaw = normalizeText(data.ageRange);
    if (Number.isFinite(numericAge) && numericAge > 0 && numericAge < 120) {
      if (numericAge < 18) ageCounts.under18 += 1;
      else if (numericAge <= 25) ageCounts.a18_25 += 1;
      else if (numericAge <= 40) ageCounts.a26_40 += 1;
      else if (numericAge <= 60) ageCounts.a41_60 += 1;
      else ageCounts.a60plus += 1;
    } else if (ageRangeRaw.includes('18-25') || ageRangeRaw.includes('18 - 25')) {
      ageCounts.a18_25 += 1;
    } else if (ageRangeRaw.includes('26-40') || ageRangeRaw.includes('26 - 40')) {
      ageCounts.a26_40 += 1;
    } else if (ageRangeRaw.includes('41-60') || ageRangeRaw.includes('41 - 60')) {
      ageCounts.a41_60 += 1;
    } else if (ageRangeRaw.includes('60')) {
      ageCounts.a60plus += 1;
    } else {
      ageCounts.unspecified += 1;
    }
  }

  const locationColors = ['#2563eb', '#059669', '#7c3aed', '#d97706', '#0284c7', '#64748b'];
  const sortedLocations = Array.from(locationMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const classLocations: AdminBreakdownBucket[] = sortedLocations.map(([label, count], idx) => ({
    id: `loc-${idx}`,
    labelEn: label,
    labelEs: label,
    shortLabelEn: label,
    shortLabelEs: label,
    count,
    color: locationColors[idx % locationColors.length],
    hoverColor: locationColors[idx % locationColors.length],
    accentColor: 'text-slate-900',
  }));

  return {
    totalUsersAnalyzed: total,
    revenueSourceConnected,
    totalVerifiedRevenueUsd,
    revenueByCountry: [
      { id: 'rev-usa', labelEn: 'United States', labelEs: 'Estados Unidos', shortLabelEn: 'USA', shortLabelEs: 'EE. UU.', count: countryCounts.usa, amountUsd: countryRevenue.usa, color: '#3b82f6', hoverColor: '#60a5fa', accentColor: 'text-blue-700' },
      { id: 'rev-mx', labelEn: 'Mexico', labelEs: 'México', shortLabelEn: 'Mexico', shortLabelEs: 'México', count: countryCounts.mexico, amountUsd: countryRevenue.mexico, color: '#10b981', hoverColor: '#34d399', accentColor: 'text-emerald-700' },
      { id: 'rev-co', labelEn: 'Colombia', labelEs: 'Colombia', shortLabelEn: 'Colombia', shortLabelEs: 'Colombia', count: countryCounts.colombia, amountUsd: countryRevenue.colombia, color: '#f59e0b', hoverColor: '#fbbf24', accentColor: 'text-amber-700' },
      { id: 'rev-cr', labelEn: 'Costa Rica', labelEs: 'Costa Rica', shortLabelEn: 'Costa Rica', shortLabelEs: 'Costa Rica', count: countryCounts.costarica, amountUsd: countryRevenue.costarica, color: '#ef4444', hoverColor: '#f87171', accentColor: 'text-red-700' },
      { id: 'rev-other', labelEn: 'Other Countries', labelEs: 'Otros países', shortLabelEn: 'Other', shortLabelEs: 'Otros', count: countryCounts.other, amountUsd: countryRevenue.other, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
    ],
    enrolledCategories: [
      { id: 'cat-business', labelEn: 'Business & Career', labelEs: 'Negocios y trabajo', shortLabelEn: 'Business', shortLabelEs: 'Negocios', count: catCounts.business, color: '#059669', hoverColor: '#10b981', accentColor: 'text-emerald-700' },
      { id: 'cat-tourist', labelEn: 'Tourists & Travel', labelEs: 'Turistas y viajes', shortLabelEn: 'Tourists', shortLabelEs: 'Turistas', count: catCounts.tourist, color: '#4f46e5', hoverColor: '#6366f1', accentColor: 'text-indigo-700' },
      { id: 'cat-teacher', labelEn: 'Teachers & Staff', labelEs: 'Docentes', shortLabelEn: 'Teachers', shortLabelEs: 'Docentes', count: catCounts.teacher, color: '#0284c7', hoverColor: '#38bdf8', accentColor: 'text-sky-700' },
      { id: 'cat-civics', labelEn: 'Civics & Citizenship', labelEs: 'Cívica y ciudadanía', shortLabelEn: 'Civics', shortLabelEs: 'Cívica', count: catCounts.civics, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
      { id: 'cat-general', labelEn: 'General English', labelEs: 'Inglés general', shortLabelEn: 'General', shortLabelEs: 'General', count: catCounts.general, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
    ],
    organizations: [
      { id: 'escuela', labelEn: 'School', labelEs: 'Escuela', shortLabelEn: 'School', shortLabelEs: 'Escuela', count: orgCounts.escuela, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
      { id: 'academia', labelEn: 'Academy', labelEs: 'Academia', shortLabelEn: 'Academy', shortLabelEs: 'Academia', count: orgCounts.academia, color: '#7e22ce', hoverColor: '#a855f7', accentColor: 'text-purple-700' },
      { id: 'empresa', labelEn: 'Company', labelEs: 'Empresa', shortLabelEn: 'Company', shortLabelEs: 'Empresa', count: orgCounts.empresa, color: '#be123c', hoverColor: '#f43f5e', accentColor: 'text-rose-700' },
      { id: 'independiente', labelEn: 'Independent', labelEs: 'Independiente', shortLabelEn: 'Independent', shortLabelEs: 'Independiente', count: orgCounts.independiente, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
    ],
    originCountries: [
      { id: 'orig-usa', labelEn: 'United States', labelEs: 'Estados Unidos', shortLabelEn: 'USA', shortLabelEs: 'EE. UU.', count: countryCounts.usa, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
      { id: 'orig-mx', labelEn: 'Mexico', labelEs: 'México', shortLabelEn: 'Mexico', shortLabelEs: 'México', count: countryCounts.mexico, color: '#059669', hoverColor: '#10b981', accentColor: 'text-emerald-700' },
      { id: 'orig-co', labelEn: 'Colombia', labelEs: 'Colombia', shortLabelEn: 'Colombia', shortLabelEs: 'Colombia', count: countryCounts.colombia, color: '#f59e0b', hoverColor: '#fbbf24', accentColor: 'text-amber-700' },
      { id: 'orig-cr', labelEn: 'Costa Rica', labelEs: 'Costa Rica', shortLabelEn: 'Costa Rica', shortLabelEs: 'Costa Rica', count: countryCounts.costarica, color: '#ef4444', hoverColor: '#f87171', accentColor: 'text-red-700' },
      { id: 'orig-other', labelEn: 'Other Countries', labelEs: 'Otros países', shortLabelEn: 'Other', shortLabelEs: 'Otros', count: countryCounts.other, color: '#7c3aed', hoverColor: '#8b5cf6', accentColor: 'text-violet-700' },
      { id: 'orig-none', labelEn: 'Country not recorded', labelEs: 'Sin país registrado', shortLabelEn: 'Unrecorded', shortLabelEs: 'Sin dato', count: countryCounts.unspecified, color: '#94a3b8', hoverColor: '#cbd5e1', accentColor: 'text-slate-600' },
    ],
    teachingModalities: [
      { id: 'en_linea', labelEn: 'Online', labelEs: 'En línea', shortLabelEn: 'Online', shortLabelEs: 'En línea', count: modCounts.en_linea, color: '#2563eb', hoverColor: '#3b82f6', accentColor: 'text-blue-700' },
      { id: 'hibrido', labelEn: 'Hybrid System', labelEs: 'Sistema híbrido', shortLabelEn: 'Hybrid', shortLabelEs: 'Híbrido', count: modCounts.hibrido, color: '#7c3aed', hoverColor: '#8b5cf6', accentColor: 'text-violet-700' },
      { id: 'personalmente', labelEn: 'In-Person', labelEs: 'Personalmente', shortLabelEn: 'In-Person', shortLabelEs: 'Personalmente', count: modCounts.personalmente, color: '#d97706', hoverColor: '#f59e0b', accentColor: 'text-amber-700' },
      { id: 'mod_unspecified', labelEn: 'Not specified yet', labelEs: 'Sin modalidad registrada', shortLabelEn: 'Unset', shortLabelEs: 'Sin dato', count: modCounts.unspecified, color: '#94a3b8', hoverColor: '#cbd5e1', accentColor: 'text-slate-600' },
    ],
    classLocations,
    genderDistribution: [
      { id: 'female', labelEn: 'Female', labelEs: 'Femenino', shortLabelEn: 'Female', shortLabelEs: 'Femenino', count: genderCounts.female, color: '#ec4899', hoverColor: '#f472b6', accentColor: 'text-pink-700' },
      { id: 'male', labelEn: 'Male', labelEs: 'Masculino', shortLabelEn: 'Male', shortLabelEs: 'Masculino', count: genderCounts.male, color: '#0284c7', hoverColor: '#38bdf8', accentColor: 'text-sky-700' },
      { id: 'unspecified', labelEn: 'Unspecified', labelEs: 'No especificado', shortLabelEn: 'Unspecified', shortLabelEs: 'No esp.', count: genderCounts.unspecified, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
    ],
    ageDistribution: [
      { id: 'under18', labelEn: 'Under 18 yrs', labelEs: 'Menores de 18', shortLabelEn: '< 18', shortLabelEs: '< 18', count: ageCounts.under18, color: '#06b6d4', hoverColor: '#22d3ee', accentColor: 'text-cyan-700' },
      { id: '18-25', labelEn: '18 – 25 yrs', labelEs: '18 – 25 años', shortLabelEn: '18–25', shortLabelEs: '18–25', count: ageCounts.a18_25, color: '#f59e0b', hoverColor: '#fbbf24', accentColor: 'text-amber-700' },
      { id: '26-40', labelEn: '26 – 40 yrs', labelEs: '26 – 40 años', shortLabelEn: '26–40', shortLabelEs: '26–40', count: ageCounts.a26_40, color: '#10b981', hoverColor: '#34d399', accentColor: 'text-emerald-700' },
      { id: '41-60', labelEn: '41 – 60 yrs', labelEs: '41 – 60 años', shortLabelEn: '41–60', shortLabelEs: '41–60', count: ageCounts.a41_60, color: '#6366f1', hoverColor: '#818cf8', accentColor: 'text-indigo-700' },
      { id: '60+', labelEn: '60+ yrs', labelEs: '60+ años', shortLabelEn: '60+', shortLabelEs: '60+', count: ageCounts.a60plus, color: '#8b5cf6', hoverColor: '#a78bfa', accentColor: 'text-violet-700' },
      { id: 'age-none', labelEn: 'Not recorded', labelEs: 'Sin edad registrada', shortLabelEn: 'Unset', shortLabelEs: 'Sin dato', count: ageCounts.unspecified, color: '#94a3b8', hoverColor: '#cbd5e1', accentColor: 'text-slate-600' },
    ],
  };
}

class DataSourceProviderManager {
  private mode: DataSourceMode = 'live';
  private listeners: Set<(mode: DataSourceMode) => void> = new Set();

  constructor() {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY) as DataSourceMode;
      if (saved === 'demo' || saved === 'live' || saved === 'hybrid') {
        this.mode = saved;
      }
    }
  }

  getMode(): DataSourceMode {
    return this.mode;
  }

  setMode(newMode: DataSourceMode) {
    this.mode = newMode;
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, newMode);
    }
    this.notify();
  }

  subscribe(listener: (mode: DataSourceMode) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => fn(this.mode));
  }

  /**
   * Server-role-gated student count and aggregate infographic retrieval.
   * - Unauthenticated / non-admin: fail closed (0, 'unauthorized', breakdowns: null).
   * - Institutional Admin (or institutional scope): strictly scoped to institutionId, never runs global /users scan.
   * - Verified Super Admin (global scope): allowed to read live global aggregate.
   * Never returns individual PII (names/emails/UIDs) — only anonymous category/demographic counts.
   */
  async getStudentStats(options?: { scope?: 'institutional' | 'global' }): Promise<StudentStatsResult> {
    const currentUser = auth.currentUser;
    const serverAuth = getCachedServerAuthContext();

    if (
      !currentUser ||
      currentUser.isAnonymous ||
      !serverAuth?.authenticated ||
      serverAuth.uid !== currentUser.uid ||
      !serverAuth.isAdmin
    ) {
      return { totalEnrolled: 0, activeUsersCount: 0, source: 'unauthorized', breakdowns: null };
    }

    const isVerifiedGlobalOwner = Boolean(
      serverAuth.isSuperAdmin && serverAuth.role === 'SUPER_ADMIN'
    );
    const useInstitutionalScope =
      !isVerifiedGlobalOwner || options?.scope === 'institutional';

    if (useInstitutionalScope) {
      const instId = serverAuth.institutionId;
      if (!instId) {
        return {
          totalEnrolled: 0,
          activeUsersCount: 0,
          source: 'scoped-unavailable',
          institutionId: null,
          breakdowns: null,
        };
      }
      try {
        if (!isFirestoreQuotaExceeded()) {
          const scopedQ = query(collection(db, 'users'), where('institutionId', '==', instId));
          const snap = await withTimeout(getDocs(scopedQ), 3000);
          const docsData = snap.docs.map((d) => d.data() || {});
          return {
            totalEnrolled: snap.size,
            activeUsersCount: snap.size,
            source: 'firestore-institutional',
            institutionId: instId,
            breakdowns: aggregateAuthorizedUserDocs(docsData),
          };
        }
      } catch (err) {
        handleFirestoreWriteError(err, 'institutional user stats');
        console.warn('DataSourceProvider: Institutional scoped user stats unavailable', err);
      }
      return {
        totalEnrolled: 0,
        activeUsersCount: 0,
        source: 'scoped-unavailable',
        institutionId: instId,
        breakdowns: null,
      };
    }

    // Global Owner live aggregate
    try {
      if (!isFirestoreQuotaExceeded()) {
        const snap = await withTimeout(getDocs(collection(db, 'users')), 3000);
        const docsData = snap.docs.map((d) => d.data() || {});
        return {
          totalEnrolled: snap.size,
          activeUsersCount: snap.size,
          source: 'firestore',
          breakdowns: aggregateAuthorizedUserDocs(docsData),
        };
      }
    } catch (err) {
      handleFirestoreWriteError(err, 'global user stats');
      console.warn('DataSourceProvider: Error fetching live global user stats from Firestore', err);
    }

    return { totalEnrolled: 0, activeUsersCount: 0, source: 'scoped-unavailable', breakdowns: null };
  }
}

export const DataSourceProvider = new DataSourceProviderManager();

export function useDataSourceMode(): [DataSourceMode, (mode: DataSourceMode) => void] {
  const [mode, setModeState] = useState<DataSourceMode>(() => DataSourceProvider.getMode());

  useEffect(() => {
    const unsubscribe = DataSourceProvider.subscribe((newMode) => {
      setModeState(newMode);
    });
    return unsubscribe;
  }, []);

  const changeMode = (newMode: DataSourceMode) => {
    DataSourceProvider.setMode(newMode);
  };

  return [mode, changeMode];
}

