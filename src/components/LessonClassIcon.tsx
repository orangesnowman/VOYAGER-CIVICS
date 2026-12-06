import React from 'react';
import podiumStageImg from '../assets/images/vignette_podium_stage_1795627790788.jpg';
import turntableWindowImg from '../assets/images/vignette_turntable_window_1795627793195.jpg';
import rotaryDeskImg from '../assets/images/vignette_rotary_desk_1795627794310.jpg';
import coffeeCounterImg from '../assets/images/vignette_coffee_counter_1795627796042.jpg';
import bookstoreTableImg from '../assets/images/vignette_bookstore_table_1795627795172.jpg';
import executiveDeskImg from '../assets/images/vignette_executive_desk_1795627796658.jpg';
import hotelBellImg from '../assets/images/vignette_hotel_bell_1795627797285.jpg';
import cameraPostcardsImg from '../assets/images/vignette_camera_postcards_1795627799323.jpg';
import compassTableImg from '../assets/images/vignette_compass_table_1795627800484.jpg';
import stopwatchBenchImg from '../assets/images/vignette_stopwatch_bench_1795627802398.jpg';
import roadmapDashboardImg from '../assets/images/vignette_roadmap_dashboard_1795627803229.jpg';
import baseballBleacherImg from '../assets/images/vignette_baseball_bleacher_1795627802678.jpg';
import classCareerInterviewImg from '../assets/images/class_career_interview_1795628549361.jpg';
import classCivicsCourthouseImg from '../assets/images/class_civics_courthouse_1795628549568.jpg';
import classHealthcarePharmacyImg from '../assets/images/class_healthcare_pharmacy_1795628550692.jpg';
import classSalaryOfficeImg from '../assets/images/class_salary_office_1795628553249.jpg';
import classAirportAviationImg from '../assets/images/class_airport_aviation_1795628553860.jpg';
import classConstitutionScrollImg from '../assets/images/class_constitution_scroll_1795628555562.jpg';
import classUrgentCareImg from '../assets/images/class_urgent_care_1795628556655.jpg';
import classAmericanHomeImg from '../assets/images/class_american_home_1795628557717.jpg';
import classHistoricBankImg from '../assets/images/class_historic_bank_1795628649444.jpg';
import classNaturalizationHallImg from '../assets/images/class_naturalization_hall_1795628558838.jpg';
import classTeamPresentationImg from '../assets/images/class_team_presentation_1795628559790.jpg';
import classSchoolDeskImg from '../assets/images/class_school_desk_1795628563938.jpg';
import classBroadcastRadioImg from '../assets/images/class_broadcast_radio_1795628564303.jpg';
import classAccentHeadphonesImg from '../assets/images/class_accent_headphones_1795628565356.jpg';
import classCadenceReelImg from '../assets/images/class_cadence_reel_1795628650778.jpg';
import classTechLabImg from '../assets/images/class_tech_lab_1795628651692.jpg';
import classFlightDeskImg from '../assets/images/class_flight_desk_1795628566971.jpg';
import classClassicDinerImg from '../assets/images/class_classic_diner_1795628589035.jpg';

interface LessonClassIconProps {
  lessonId?: string;
  title?: string;
  category?: string;
  imageUrl?: string;
  className?: string;
}

export const ALL_LESSON_ILLUSTRATION_POOL: string[] = [
  classCareerInterviewImg,
  classSalaryOfficeImg,
  classTeamPresentationImg,
  classBroadcastRadioImg,
  classAccentHeadphonesImg,
  classCadenceReelImg,
  classTechLabImg,
  classFlightDeskImg,
  classAirportAviationImg,
  classClassicDinerImg,
  classAmericanHomeImg,
  classHistoricBankImg,
  classSchoolDeskImg,
  classCivicsCourthouseImg,
  classConstitutionScrollImg,
  classNaturalizationHallImg,
  classHealthcarePharmacyImg,
  classUrgentCareImg,
  podiumStageImg,
  turntableWindowImg,
  rotaryDeskImg,
  coffeeCounterImg,
  bookstoreTableImg,
  executiveDeskImg,
  hotelBellImg,
  cameraPostcardsImg,
  compassTableImg,
  stopwatchBenchImg,
  roadmapDashboardImg,
  baseballBleacherImg,
];

const EXACT_LESSON_ILLUSTRATIONS: Record<string, string> = {
  'cat-job-interview': classCareerInterviewImg,
  'cat-civics-128': classCivicsCourthouseImg,
  'cat-doctor-pharmacy': classHealthcarePharmacyImg,
  'cat-salary-negotiation': classSalaryOfficeImg,
  'cat-airport-tsa': classAirportAviationImg,
  'cat-constitution-branches': classConstitutionScrollImg,
  'cat-us-constitution': classConstitutionScrollImg,
  'cat-urgent-care': classUrgentCareImg,
  'cat-housing-lease': classAmericanHomeImg,
  'cat-apartment-lease': classAmericanHomeImg,
  'cat-banking-credit': classHistoricBankImg,
  'cat-n400-interview': classNaturalizationHallImg,
  'cat-team-presentation': classTeamPresentationImg,
  'cat-school-conference': classSchoolDeskImg,
  'cat-confidence-drills': classBroadcastRadioImg,
  'cat-phonetics-th-v': classAccentHeadphonesImg,
  'cat-connectors-flow': classCadenceReelImg,
  'cat-tech-debate': classTechLabImg,
  'cat-flight-rebooking': classFlightDeskImg,
  'cat-restaurant-dining': classClassicDinerImg,
  // Dedicated Voyager Suggested Classes (12 balanced Vintage Americana vignette thumbnails — never repeated)
  'sug-public-speaking': podiumStageImg,
  'sug-natural-transitions': turntableWindowImg,
  'sug-vowel-clarity': rotaryDeskImg,
  'sug-quick-response': coffeeCounterImg,
  'sug-idioms-vocab': bookstoreTableImg,
  'sug-executive-clarity': executiveDeskImg,
  'sug-polite-requests': hotelBellImg,
  'sug-storytelling-past': cameraPostcardsImg,
  'sug-negotiation-tact': compassTableImg,
  'sug-listening-fast-speech': stopwatchBenchImg,
  'sug-travel-directions': roadmapDashboardImg,
  'sug-cultural-smalltalk': baseballBleacherImg,
  // Foundational free lessons assigned to all students
  'foundational-discover-voyager': compassTableImg,
  'foundational-english-placement': roadmapDashboardImg,
  // Private lessons with a human teacher
  'private-teacher-lessons': executiveDeskImg,
};

/**
 * Resolves any USA Voyager lesson to its matching Vintage Americana (1930s–1960s)
 * editorial travel-poster illustration.
 */
export function getLessonIllustrationUrl(
  lessonId = '',
  title = '',
  category = ''
): string {
  const normalizedId = lessonId.trim().toLowerCase();
  if (normalizedId && EXACT_LESSON_ILLUSTRATIONS[normalizedId]) {
    return EXACT_LESSON_ILLUSTRATIONS[normalizedId];
  }

  const key = `${lessonId} ${title} ${category}`.toLowerCase();

  // 1. Flight Rebooking / Airline Desk -> Art Deco Airport Ticket Counter
  if (
    key.includes('rebooking') ||
    key.includes('reasignación') ||
    key.includes('airline') ||
    key.includes('flight') ||
    key.includes('vuelo')
  ) {
    return classFlightDeskImg;
  }

  // 2. Airport / TSA / Customs / Travel -> Mid-century Aviation & Control Tower
  if (
    key.includes('airport') ||
    key.includes('tsa') ||
    key.includes('customs') ||
    key.includes('aeropuerto') ||
    key.includes('viajes') ||
    key.includes('travel') ||
    key.includes('transit')
  ) {
    return classAirportAviationImg;
  }

  // 3. Naturalization N-400 Oral Interview -> Sunlit American Civic Hall
  if (
    key.includes('n400') ||
    key.includes('n-400') ||
    key.includes('naturalization') ||
    key.includes('naturalización')
  ) {
    return classNaturalizationHallImg;
  }

  // 4. US Constitution & Bill of Rights -> Parchment Scroll & Brass Scales
  if (
    key.includes('constitution') ||
    key.includes('constitución') ||
    key.includes('bill of rights') ||
    key.includes('branches')
  ) {
    return classConstitutionScrollImg;
  }

  // 5. USCIS Civics / Citizenship / Judicial -> Supreme Court Portico
  if (
    key.includes('civic') ||
    key.includes('cívic') ||
    key.includes('judicial') ||
    key.includes('citizenship') ||
    key.includes('ciudadanía')
  ) {
    return classCivicsCourthouseImg;
  }

  // 6. Urgent Care & ER Triage -> Clinic Reception Desk & Stethoscope
  if (
    key.includes('urgent') ||
    key.includes('triage') ||
    /\ber\b/.test(key)
  ) {
    return classUrgentCareImg;
  }

  // 7. Healthcare / Doctor / Pharmacy -> Vintage Doctor's Bag & Apothecary
  if (
    key.includes('doctor') ||
    key.includes('pharmacy') ||
    key.includes('healthcare') ||
    key.includes('prescription') ||
    key.includes('health') ||
    key.includes('salud') ||
    key.includes('médic')
  ) {
    return classHealthcarePharmacyImg;
  }

  // 8. Salary & Compensation -> Executive Corner Office Desk
  if (
    key.includes('salary') ||
    key.includes('compensation') ||
    key.includes('salarial') ||
    key.includes('negociación')
  ) {
    return classSalaryOfficeImg;
  }

  // 9. Banking / Credit / Finance -> Historic Main Street Beaux-Arts Bank
  if (
    key.includes('bank') ||
    key.includes('banca') ||
    key.includes('credit') ||
    key.includes('finanz') ||
    key.includes('finance')
  ) {
    return classHistoricBankImg;
  }

  // 10. Restaurant & Dining -> Classic 1950s American Diner Booth
  if (
    key.includes('restaurant') ||
    key.includes('dining') ||
    key.includes('diner') ||
    key.includes('ordering') ||
    key.includes('pedido')
  ) {
    return classClassicDinerImg;
  }

  // 11. Parent-Teacher School Conference -> Sunlit 1950s Classroom Desk
  if (
    key.includes('school') ||
    key.includes('conference') ||
    key.includes('parent-teacher') ||
    key.includes('educa')
  ) {
    return classSchoolDeskImg;
  }

  // 12. Apartment Lease / Housing / Daily Life -> Classic American Brownstone Home
  if (
    key.includes('apartment') ||
    key.includes('housing') ||
    key.includes('lease') ||
    key.includes('rental') ||
    key.includes('vivienda') ||
    key.includes('daily') ||
    key.includes('vida diaria')
  ) {
    return classAmericanHomeImg;
  }

  // 13. American Accent & Phonetics -> Vintage Studio Headphones & Analog VU Meter
  if (
    key.includes('phonetics') ||
    key.includes('accent') ||
    key.includes('acento') ||
    key.includes('pronunc') ||
    key.includes('flap-t')
  ) {
    return classAccentHeadphonesImg;
  }

  // 14. Natural Speech Cadence & Connectors -> Mid-century Reel-to-Reel Tape Recorder
  if (
    key.includes('connectors') ||
    key.includes('cadence') ||
    key.includes('speech flow') ||
    key.includes('fluidez') ||
    key.includes('ritmo')
  ) {
    return classCadenceReelImg;
  }

  // 15. Speaking Confidence & Impromptu Flow -> Art Deco Broadcast Microphone
  if (
    key.includes('confidence') ||
    key.includes('confianza') ||
    key.includes('seguridad') ||
    key.includes('impromptu') ||
    key.includes('flow')
  ) {
    return classBroadcastRadioImg;
  }

  // 16. AI & Tech Strategy Roundtable -> Mid-century Engineering Console & Blueprints
  if (
    key.includes('tech') ||
    key.includes('startup') ||
    key.includes('debate') ||
    key.includes('tecnolog') ||
    /\bai\b/.test(key)
  ) {
    return classTechLabImg;
  }

  // 17. Team Presentation -> 1950s Boardroom Presentation Easel
  if (
    key.includes('presentation') ||
    key.includes('presentación') ||
    key.includes('quarterly') ||
    key.includes('boardroom')
  ) {
    return classTeamPresentationImg;
  }

  // 18. Job Interview (STAR Method) / Career Default -> Mid-century Executive Office
  return classCareerInterviewImg;
}

function hashStringDeterministic(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

/**
 * Resolves illustration URLs for a list of classes while guaranteeing that no
 * two classes share the same image (until all 30 unique illustrations are used).
 */
export function resolveUniqueLessonIllustrationUrls(
  entries: Array<{ id: string; lessonId?: string; title?: string; category?: string }>
): Record<string, string> {
  const result: Record<string, string> = {};
  const usedUrls = new Set<string>();

  for (const entry of entries) {
    const preferred = getLessonIllustrationUrl(entry.lessonId, entry.title, entry.category);
    if (!usedUrls.has(preferred)) {
      result[entry.id] = preferred;
      usedUrls.add(preferred);
      continue;
    }

    const unusedPool = ALL_LESSON_ILLUSTRATION_POOL.filter((url) => !usedUrls.has(url));
    if (unusedPool.length > 0) {
      const seed = hashStringDeterministic(`${entry.id}|${entry.lessonId || ''}|${entry.title || ''}`);
      const chosen = unusedPool[seed % unusedPool.length];
      result[entry.id] = chosen;
      usedUrls.add(chosen);
    } else {
      result[entry.id] = preferred;
    }
  }

  return result;
}

/**
 * Vintage Americana circular medallion illustration representing each USA Voyager class/lesson topic.
 */
export const LessonClassIcon: React.FC<LessonClassIconProps> = ({
  lessonId = '',
  title = '',
  category = '',
  imageUrl,
  className = 'w-full h-full object-cover',
}) => {
  const src = imageUrl || getLessonIllustrationUrl(lessonId, title, category);

  return (
    <img
      src={src}
      alt={title || category || 'USA Voyager lesson illustration'}
      referrerPolicy="no-referrer"
      draggable={false}
      loading="lazy"
      className={className}
    />
  );
};
