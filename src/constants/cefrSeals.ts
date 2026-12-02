import type { CefrLevel } from '../services/certificateService';

/**
 * Approved permanent gold-foil CEFR seal assets (A1–C2).
 * Single source of truth reused across English Proficiency Certificates
 * and Metas Alcanzadas (Achievements).
 */
export const CEFR_GOLD_SEALS: Record<CefrLevel, string> = {
  A1: '/assets/seals/cefr_seal_a1.png',
  A2: '/assets/seals/cefr_seal_a2.png',
  B1: '/assets/seals/cefr_seal_b1.png',
  B2: '/assets/seals/cefr_seal_b2.png',
  C1: '/assets/seals/cefr_seal_c1.png',
  C2: '/assets/seals/cefr_seal_c2.png',
};

export function getCefrGoldSeal(level: CefrLevel): string {
  return CEFR_GOLD_SEALS[level] || CEFR_GOLD_SEALS.A1;
}
