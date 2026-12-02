/**
 * VOYAGER ACCESS TRACKER & CONTEXTUAL VOICE PROMPT BUILDERS
 *
 * Single source of truth for:
 * 1. Synchronized monthly Voyager access allowances (plan totals, non-cumulative).
 * 2. Separation of active educational interaction time vs. non-billable informational interactions.
 * 3. Foundational free lessons ("Descubre Voyager" & "Diagnóstico de nivel de inglés").
 * 4. Level 2 (Lesson Introduction) & Level 3 (Membership Bullet Point) contextual voice prompts.
 */

export const FOUNDATIONAL_LESSON_IDS = {
  DISCOVER_VOYAGER: 'foundational-discover-voyager',
  ENGLISH_PLACEMENT: 'foundational-english-placement',
} as const;

export interface FoundationalLessonDefinition {
  id: string;
  lessonId: string;
  order: number;
  isFreeFoundational: true;
  consumesMonthlyAllowance: false;
  consumesPersonalizedAllocation: false;
  repeatable: true;
  titleEs: string;
  titleEn: string;
  subtitleEs: string;
  subtitleEn: string;
  categoryEs: string;
  categoryEn: string;
  levelEs: string;
  levelEn: string;
  estimatedMinutes: number;
}

export const FOUNDATIONAL_LESSONS: readonly FoundationalLessonDefinition[] = [
  {
    id: FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER,
    lessonId: FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER,
    order: 1,
    isFreeFoundational: true,
    consumesMonthlyAllowance: false,
    consumesPersonalizedAllocation: false,
    repeatable: true,
    titleEs: 'Descubre Voyager',
    titleEn: 'Discover Voyager',
    subtitleEs: 'Aprende a utilizar Voyager y aprovecha todo su potencial.',
    subtitleEn: 'Learn how to use Voyager and make the most of its full potential.',
    categoryEs: 'Guía Interactiva',
    categoryEn: 'Interactive Guide',
    levelEs: 'Todos los niveles',
    levelEn: 'All levels',
    estimatedMinutes: 10,
  },
  {
    id: FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT,
    lessonId: FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT,
    order: 2,
    isFreeFoundational: true,
    consumesMonthlyAllowance: false,
    consumesPersonalizedAllocation: false,
    repeatable: true,
    titleEs: 'Diagnóstico de nivel de inglés',
    titleEn: 'English Level Assessment',
    subtitleEs: 'Descubre tu nivel de inglés y comienza un programa de aprendizaje adaptado a tus necesidades.',
    subtitleEn: 'Discover your English level and start a learning program tailored to your needs.',
    categoryEs: 'Evaluación CEFR',
    categoryEn: 'CEFR Assessment',
    levelEs: 'A1–C2',
    levelEn: 'A1–C2',
    estimatedMinutes: 12,
  },
] as const;

export const MONTHLY_ACCESS_MINUTES_BY_PLAN = {
  FREE: 60,   // 1 hour
  BASIC: 240, // 4 hours
  PRO: 480,   // 8 hours
} as const;

export interface MonthlyAccessUsageRecord {
  monthKey: string;
  activeEducationalSeconds: number;
  informationalSeconds: number;
  updatedAt: string;
}

const ACCESS_USAGE_STORAGE_KEY = 'voyager_monthly_access_usage';

function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getMonthlyAccessUsage(): MonthlyAccessUsageRecord {
  const monthKey = getCurrentMonthKey();
  if (typeof window === 'undefined') {
    return { monthKey, activeEducationalSeconds: 0, informationalSeconds: 0, updatedAt: new Date().toISOString() };
  }
  try {
    const raw = localStorage.getItem(ACCESS_USAGE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MonthlyAccessUsageRecord>;
      if (parsed && parsed.monthKey === monthKey) {
        return {
          monthKey,
          activeEducationalSeconds: typeof parsed.activeEducationalSeconds === 'number' ? parsed.activeEducationalSeconds : 0,
          informationalSeconds: typeof parsed.informationalSeconds === 'number' ? parsed.informationalSeconds : 0,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { monthKey, activeEducationalSeconds: 0, informationalSeconds: 0, updatedAt: new Date().toISOString() };
}

function saveMonthlyAccessUsage(record: MonthlyAccessUsageRecord): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ACCESS_USAGE_STORAGE_KEY, JSON.stringify(record));
    window.dispatchEvent(new Event('voyager_access_usage_updated'));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Records active educational interaction time (deducted from monthly Voyager access allowance).
 */
export function recordActiveEducationalSeconds(deltaSeconds: number): MonthlyAccessUsageRecord {
  const current = getMonthlyAccessUsage();
  const next: MonthlyAccessUsageRecord = {
    ...current,
    activeEducationalSeconds: current.activeEducationalSeconds + Math.max(0, deltaSeconds),
    updatedAt: new Date().toISOString(),
  };
  saveMonthlyAccessUsage(next);
  return next;
}

/**
 * Records non-billable informational / onboarding / diagnostic time.
 * Strictly separated from activeEducationalSeconds and NEVER deducted from monthly access allowance.
 */
export function recordNonBillableInformationalSeconds(deltaSeconds: number): MonthlyAccessUsageRecord {
  const current = getMonthlyAccessUsage();
  const next: MonthlyAccessUsageRecord = {
    ...current,
    informationalSeconds: current.informationalSeconds + Math.max(0, deltaSeconds),
    updatedAt: new Date().toISOString(),
  };
  saveMonthlyAccessUsage(next);
  return next;
}

/**
 * Checks whether a prompt or lesson ID represents a non-billable informational,
 * introductory, onboarding, or initial diagnostic interaction.
 */
export function isNonBillablePrompt(prompt: string): boolean {
  if (!prompt) return false;
  return (
    prompt.includes('[NON_BILLABLE_SUPPORT_SESSION:') ||
    prompt.includes('[VOYAGER_INFO_SESSION:') ||
    prompt.includes('[LESSON_INTRODUCTION:') ||
    prompt.includes('[DISCOVER_VOYAGER_WALKTHROUGH:') ||
    prompt.includes('[ENGLISH_PLACEMENT_DIAGNOSTIC:') ||
    prompt.includes('[PRIVATE_TEACHER_QUESTIONNAIRE:') ||
    prompt.includes('[PRIVATE_LESSON_COORDINATION:')
  );
}

export function isNonBillableLessonId(lessonId?: string): boolean {
  if (!lessonId) return false;
  return (
    lessonId === FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER ||
    lessonId === FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT
  );
}

export type MembershipBulletKey =
  | 'free_discover'
  | 'free_diagnostic'
  | 'free_access_1h'
  | 'free_individual_purchase'
  | 'basic_access_4h'
  | 'basic_personalized_3'
  | 'basic_group_1h'
  | 'basic_save_conversations'
  | 'basic_lesson_analysis'
  | 'pro_access_8h'
  | 'pro_personalized_6'
  | 'pro_group_2h'
  | 'pro_supervision';

export interface MembershipBulletContext {
  freePrice: string;
  basicPrice: string;
  proPrice: string;
}

/**
 * LEVEL 3 — BULLET POINT contextual voice prompt builder.
 * Explains what the benefit means, how it works, how to use it, and any conditions/limitations,
 * in a warm conversational tone (never simply reading the bullet aloud) and invites follow-up questions.
 */
export function buildMembershipBulletPrompt(
  bulletKey: MembershipBulletKey,
  lang: 'EN' | 'ES',
  ctx: MembershipBulletContext
): string {
  const specs: Record<MembershipBulletKey, { en: string; es: string }> = {
    free_discover: {
      en: `Benefit: "Lesson: Discover Voyager" (Free plan — included in ALL plans at ${ctx.freePrice}).
Key facts to cover conversationally:
- What it means: A free interactive guided walkthrough led live by Voyager — not a static video or boring manual.
- How it works & how to use it: Located first in your "Custom Classes" tab ("Clases personalizadas"). Voyager guides you hands-on through voice and text chat, personalized lessons, independent practice, interests, the lesson library, progress tracking, working with human teachers, purchasing individual lessons, and managing memberships while you interact directly with the real platform.
- Conditions: 100% free on every plan, repeatable anytime even after completion, and NEVER deducts from your monthly Voyager access minutes or personalized lesson allocations.`,
      es: `Beneficio: "Lección: Descubre Voyager" (Plan Gratis — incluido en TODOS los planes desde ${ctx.freePrice}).
Puntos clave a explicar de forma conversacional:
- Qué significa: Es un recorrido interactivo guiado en vivo por Voyager — no un video estático ni un manual aburrido.
- Cómo funciona y cómo usarlo: Lo encuentras de primero en tu pestaña "Clases Personalizadas". Mientras interactúas con la plataforma real, Voyager te enseña paso a paso cómo comunicarte por voz y texto, acceder a lecciones personalizadas, practicar inglés por tu cuenta, personalizar según tus intereses y metas, usar la biblioteca, seguir tu progreso académico, trabajar con docentes, comprar lecciones individuales y administrar tu membresía.
- Condiciones: Es totalmente gratis en todos los planes, puedes repetirlo cuando quieras aunque ya lo hayas completado y NUNCA descuenta minutos de tu acceso mensual ni de tus cupos de lecciones personalizadas.`,
    },
    free_diagnostic: {
      en: `Benefit: "English level assessment" (Free plan — included in ALL plans at ${ctx.freePrice}).
Key facts to cover conversationally:
- What it means: Your initial voice-first diagnostic assessment that estimates your English proficiency on the international CEFR scale (A1 to C2).
- How it works & how to use it: Located second in your "Custom Classes" tab. Voyager guides you through relaxed stages evaluating speaking, listening comprehension, vocabulary, and reading comprehension, identifies your strengths and areas to improve, saves the results to your student profile, and personalizes your future lessons and recommendations.
- Conditions: Free on every plan and does NOT consume monthly Voyager access minutes or personalized lesson allocations.`,
      es: `Beneficio: "Diagnóstico de nivel de inglés" (Plan Gratis — incluido en TODOS los planes desde ${ctx.freePrice}).
Puntos clave a explicar de forma conversacional:
- Qué significa: Es tu evaluación diagnóstica inicial con Voyager para estimar tu nivel real de inglés según la escala internacional MCER/CEFR (de A1 a C2).
- Cómo funciona y cómo usarlo: Aparece de segundo en tu pestaña "Clases Personalizadas". Evalúa expresión oral, comprensión auditiva, vocabulario y comprensión de lectura sin presión de examen, identifica tus fortalezas y áreas de mejora, guarda el resultado en tu perfil y personaliza tus futuras lecciones y recomendaciones.
- Condiciones: Es completamente gratis en todos los planes y NO consume minutos de tu acceso mensual ni cupos de lecciones personalizadas.`,
    },
    free_access_1h: {
      en: `Benefit: "1 monthly hour of access to Voyager" (Free plan — ${ctx.freePrice}/mo).
Key facts to cover conversationally:
- What it means: 60 minutes per month of active educational English interaction with Voyager (conversation practice, pronunciation, vocabulary, fluency exercises, real-life simulations, and lesson practice).
- How it works & how to use it: You can spread those 60 minutes across short daily sessions or longer conversations whenever you want throughout the month.
- Conditions & limitations: Hours are a plan-specific monthly total (not cumulative with other plans and not unlimited). Informational interactions — like this explanation, membership questions, lesson introductions, platform navigation help, Discover Voyager, and the initial English Placement Test — NEVER deduct from your 60 monthly minutes.`,
      es: `Beneficio: "1 hora mensual de acceso a Voyager" (Plan Gratis — ${ctx.freePrice}/mes).
Puntos clave a explicar de forma conversacional:
- Qué significa: Tienes 60 minutos al mes de interacción educativa activa en inglés con Voyager (práctica conversacional, pronunciación, vocabulario, fluidez, simulaciones reales y práctica de lecciones).
- Cómo funciona y cómo usarlo: Puedes distribuir esos 60 minutos como prefieras durante el mes, en sesiones cortas diarias o prácticas más largas.
- Condiciones y limitaciones: Las horas mensuales son el total de cada plan (no se acumulan entre planes ni son ilimitadas). Las interacciones informativas —como esta explicación, dudas sobre membresías, introducciones de lecciones, ayuda para navegar la plataforma, Descubre Voyager y el diagnóstico inicial— NUNCA descuentan minutos de tu hora mensual.`,
    },
    free_individual_purchase: {
      en: `Benefit: "Purchase individual lessons without a subscription" (Free plan — included in ALL plans).
Key facts to cover conversationally:
- What it means: You can buy individual personalized lessons or specialized courses (such as the US Citizenship Civics course) directly, without needing a recurring monthly Basic or Pro subscription.
- How it works & how to use it: Explore any optional lesson in the "Custom Classes" tab, listen to Voyager's spoken introduction first without being charged, and only click Buy if you decide you want it.
- Conditions: Once purchased lesson credits are used, you can purchase additional lessons anytime with no recurring commitment. Exploring a lesson never starts a session or charges you.`,
      es: `Beneficio: "Compra de lecciones individuales sin suscripción" (Plan Gratis — incluido en TODOS los planes).
Puntos clave a explicar de forma conversacional:
- Qué significa: Puedes comprar lecciones individuales o cursos específicos (como el curso de Cívica para Ciudadanía de EE.UU.) directamente, sin necesidad de pagar una suscripción mensual Básica o Pro.
- Cómo funciona y cómo usarlo: En la pestaña "Clases Personalizadas" puedes explorar cualquier clase opcional y escuchar la introducción hablada de Voyager antes de decidir si quieres hacer clic en Comprar.
- Condiciones: Cuando termines tus créditos comprados, puedes adquirir más cuando lo desees sin suscripción recurrente. Explorar una lección nunca inicia un cobro ni descuenta créditos.`,
    },
    basic_access_4h: {
      en: `Benefit: "4 monthly hours of access to Voyager" (Basic plan — ${ctx.basicPrice}/mo).
Key facts to cover conversationally:
- What it means: 240 minutes per month of active educational interaction with Voyager — covering English conversation practice, personalized lessons, pronunciation, vocabulary, fluency drills, real-life simulations, and teacher-assigned practice.
- How it works & how to use it: Distribute those 240 minutes flexibly across the month according to your schedule (for example, 15 minutes a day, four times a week).
- Conditions & limitations: The 4 hours are the total monthly allowance for Basic (not added on top of Free's 1 hour). Practice inside personalized lessons uses this monthly allowance, whereas membership explanations, bullet explanations, lesson introductions, Discover Voyager, and the initial placement test NEVER deduct minutes.`,
      es: `Beneficio: "4 horas mensuales de acceso a Voyager" (Plan Básico — ${ctx.basicPrice}/mes).
Puntos clave a explicar de forma conversacional:
- Qué significa: Representa 240 minutos al mes de interacción educativa activa con Voyager: práctica de conversación en inglés, lecciones personalizadas, pronunciación, vocabulario, fluidez, simulaciones de la vida real y práctica de temas asignados por tu docente.
- Cómo funciona y cómo usarlo: Puedes distribuir esos 240 minutos a tu ritmo durante el mes según tu horario y necesidades.
- Condiciones y limitaciones: Las 4 horas son el total mensual del plan Básico (no se suman a la hora del plan Gratis). La práctica de voz dentro de las lecciones personalizadas utiliza este cupo, pero las explicaciones de membresía, introducciones de lecciones, ayuda de navegación, Descubre Voyager y el diagnóstico inicial NUNCA descuentan minutos.`,
    },
    basic_personalized_3: {
      en: `Benefit: "3 personalized lessons" (Basic plan — ${ctx.basicPrice}/mo).
Key facts to cover conversationally:
- What it means: Every month, Voyager creates and recommends up to 3 tailored English lessons aligned with your CEFR level, goals, interests, and performance metrics.
- How it works & how to use it: Review Voyager's suggestions in the "Analysis & Suggestions" section, hear Voyager introduce each lesson before deciding, and accept the lessons you want to work on.
- Conditions: Active voice practice inside these lessons counts toward your 4 monthly hours of Voyager access. Foundational free lessons ("Discover Voyager" and "English Level Assessment") never consume these 3 personalized lesson slots.`,
      es: `Beneficio: "3 lecciones personalizadas" (Plan Básico — ${ctx.basicPrice}/mes).
Puntos clave a explicar de forma conversacional:
- Qué significa: Cada mes puedes acceder a hasta 3 lecciones diseñadas especialmente según tu nivel de inglés, metas, intereses y métricas de avance.
- Cómo funciona y cómo usarlo: Puedes revisar las sugerencias de Voyager en "Análisis y Sugerencias", escuchar la introducción hablada de cada lección y aceptar las que quieras practicar.
- Condiciones: La práctica activa dentro de estas lecciones utiliza tus 4 horas mensuales de acceso a Voyager. Las dos lecciones base gratuitas ("Descubre Voyager" y "Diagnóstico de nivel de inglés") nunca consumen estos 3 espacios.`,
    },
    basic_group_1h: {
      en: `Benefit: "1 group hour with a teacher" (Basic plan — ${ctx.basicPrice}/mo).
Key facts to cover conversationally:
- What it means: One 60-minute live group session per month led by a human English teacher alongside fellow learners.
- How it works & how to use it: Combines your daily AI practice with real human coaching, live feedback, Q&A, and natural group interaction. You can coordinate and review your teacher sessions right inside Voyager.
- Conditions: Included monthly as part of the Basic plan; if you want 2 group hours per month plus individual academic supervision, Pro offers that upgrade.`,
      es: `Beneficio: "1 hora grupal con docente" (Plan Básico — ${ctx.basicPrice}/mes).
Puntos clave a explicar de forma conversacional:
- Qué significa: Incluye 1 sesión grupal en vivo de 60 minutos cada mes guiada por un docente humano junto con otros estudiantes.
- Cómo funciona y cómo usarlo: Combina tu práctica constante con Voyager con retroalimentación humana real, resolución de dudas y práctica grupal guiada.
- Condiciones: Es un beneficio mensual incluido en el plan Básico; si más adelante necesitas 2 horas grupales al mes y supervisión académica individual, puedes pasar a Pro.`,
    },
    basic_save_conversations: {
      en: `Benefit: "Save conversations" (Basic plan — ${ctx.basicPrice}/mo, also included in Pro).
Key facts to cover conversationally:
- What it means: Save and revisit your past English conversations and practice transcripts with Voyager anytime.
- How it works & how to use it: Bookmark any session so you can review vocabulary, corrections, and expressions you learned whenever you need a refresher.
- Conditions: Available on Basic and Pro plans (not included on the Free plan).`,
      es: `Beneficio: "Guarda conversaciones" (Plan Básico — ${ctx.basicPrice}/mes, también incluido en Pro).
Puntos clave a explicar de forma conversacional:
- Qué significa: Te permite guardar y volver a consultar tus conversaciones anteriores y transcripciones de práctica con Voyager cuando quieras.
- Cómo funciona y cómo usarlo: Al guardar una sesión, puedes repasar vocabulario nuevo, correcciones y frases útiles en tu historial de conversaciones.
- Condiciones: Disponible en los planes Básico y Pro (no está incluido en el plan Gratis).`,
    },
    basic_lesson_analysis: {
      en: `Benefit: "Lesson analysis" (Basic plan — ${ctx.basicPrice}/mo, also included in Pro).
Key facts to cover conversationally:
- What it means: Detailed performance tracking and academic progress analysis across pronunciation, fluency, vocabulary, and confidence after your lessons.
- How it works & how to use it: In your "Analysis & Suggestions" Index Card, you can click any progress circle so Voyager explains your real results and recommends targeted next steps.
- Conditions: Full lesson analytics are unlocked on Basic and Pro; clicking graphs to hear Voyager explain your metrics never deducts monthly practice minutes.`,
      es: `Beneficio: "Análisis de lecciones" (Plan Básico — ${ctx.basicPrice}/mes, también incluido en Pro).
Puntos clave a explicar de forma conversacional:
- Qué significa: Evaluación detallada de tu desempeño y avance académico en pronunciación, fluidez, vocabulario y confianza a partir de tus lecciones.
- Cómo funciona y cómo usarlo: En tu sección de "Análisis y Sugerencias" puedes hacer clic en cualquier círculo de progreso para que Voyager analice tus resultados y te recomiende cómo mejorar.
- Condiciones: La analítica completa está disponible en Básico y Pro; escuchar a Voyager explicar tus gráficas nunca descuenta minutos de práctica.`,
    },
    pro_access_8h: {
      en: `Benefit: "8 monthly hours of access to Voyager" (Pro plan — ${ctx.proPrice}/mo).
Key facts to cover conversationally:
- What it means: 480 minutes per month of active educational English interaction with Voyager — double the Basic allowance, ideal for consistent daily fluency building, real-life simulations, pronunciation drills, and personalized lessons.
- How it works & how to use it: Distribute those 480 minutes however fits your goals across the month (for instance, around 15–20 minutes almost every day).
- Conditions & limitations: The 8 hours are Pro's total monthly allowance (not stacked on top of Free or Basic, and not unlimited). Non-educational interactions — explanations, lesson introductions, platform guidance, Discover Voyager, and the initial placement test — never deduct minutes.`,
      es: `Beneficio: "8 horas mensuales de acceso a Voyager" (Plan Pro — ${ctx.proPrice}/mes).
Puntos clave a explicar de forma conversacional:
- Qué significa: Son 480 minutos al mes de interacción educativa activa con Voyager —el doble que el plan Básico—, ideales para practicar casi a diario conversación, pronunciación, vocabulario, fluidez, simulaciones y lecciones personalizadas.
- Cómo funciona y cómo usarlo: Puedes distribuir esos 480 minutos libremente durante el mes según tu ritmo de estudio.
- Condiciones y limitaciones: Las 8 horas son el total mensual del plan Pro (no se suman a las horas de Gratis o Básico ni son ilimitadas). Las interacciones informativas —explicaciones, introducciones de lecciones, ayuda de navegación, Descubre Voyager y el diagnóstico inicial— nunca descuentan minutos.`,
    },
    pro_personalized_6: {
      en: `Benefit: "6 personalized lessons" (Pro plan — ${ctx.proPrice}/mo).
Key facts to cover conversationally:
- What it means: Up to 6 personalized lessons per month tailored to your CEFR level, interests, and objectives — assigned either by Voyager or your human teacher.
- How it works & how to use it: Explore each lesson with a spoken Voyager introduction before starting, and work through them alongside your teacher's academic plan.
- Conditions: Active voice practice within these lessons uses your 8 monthly hours of Voyager access. The two free foundational lessons never count against these 6 slots.`,
      es: `Beneficio: "6 lecciones personalizadas" (Plan Pro — ${ctx.proPrice}/mes).
Puntos clave a explicar de forma conversacional:
- Qué significa: Hasta 6 lecciones personalizadas al mes adaptadas a tu nivel, intereses y metas —asignadas por Voyager o directamente por tu docente.
- Cómo funciona y cómo usarlo: Antes de iniciar cualquier lección puedes escuchar la introducción hablada de Voyager para saber qué aprenderás, y luego practicar a tu ritmo.
- Condiciones: La práctica de voz dentro de estas lecciones utiliza tus 8 horas mensuales de acceso a Voyager. Las dos lecciones base gratuitas nunca descuentan estos 6 cupos.`,
    },
    pro_group_2h: {
      en: `Benefit: "2 group hours with a teacher" (Pro plan — ${ctx.proPrice}/mo).
Key facts to cover conversationally:
- What it means: 2 hours per month of live group sessions led by a human English teacher — double Basic's monthly teacher time.
- How it works & how to use it: Gives you regular live human coaching, guided speaking practice, and structured feedback synchronized with your Voyager AI practice.
- Conditions: The 2 group hours are Pro's total monthly teacher allocation (not cumulative with Basic's 1 hour).`,
      es: `Beneficio: "2 horas grupales con docente" (Plan Pro — ${ctx.proPrice}/mes).
Puntos clave a explicar de forma conversacional:
- Qué significa: Incluye 2 horas mensuales de sesiones grupales en vivo guiadas por un docente de inglés —el doble del tiempo docente incluido en Básico.
- Cómo funciona y cómo usarlo: Te ofrece acompañamiento humano constante, práctica guiada y retroalimentación directa conectada con tu avance en Voyager.
- Condiciones: Las 2 horas grupales son el total mensual del plan Pro (no se suman a la hora del plan Básico).`,
    },
    pro_supervision: {
      en: `Benefit: "Individual academic supervision" (Pro plan — ${ctx.proPrice}/mo).
Key facts to cover conversationally:
- What it means: Ongoing personalized oversight of your academic progress, CEFR milestones, and study path so your lessons stay aligned with your real goals.
- How it works & how to use it: Your progress metrics, teacher notes, and personalized assignments are reviewed together to adjust difficulty, reinforce weak spots, and keep you progressing steadily.
- Conditions: Exclusive to the Pro plan, designed for students seeking structured accountability and faster measurable results.`,
      es: `Beneficio: "Supervisión académica individual" (Plan Pro — ${ctx.proPrice}/mes).
Puntos clave a explicar de forma conversacional:
- Qué significa: Seguimiento personalizado y continuo de tu progreso académico, tus objetivos y tu ruta de aprendizaje para que cada paso responda a tus necesidades reales.
- Cómo funciona y cómo usarlo: Tus métricas, comentarios docentes y lecciones personalizadas se revisan de forma integrada para ajustar la dificultad, reforzar tus áreas de mejora y acelerar tus resultados.
- Condiciones: Es un beneficio exclusivo del plan Pro, pensado para quienes buscan acompañamiento estructurado y progreso medible.`,
    },
  };

  const detail = specs[bulletKey];
  if (lang === 'EN') {
    return `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[VOYAGER_INFO_SESSION: MEMBERSHIP_BULLET_${bulletKey.toUpperCase()}]
As USA Voyager, speak directly to the student in English using your warm, natural, conversational official voice.
The student clicked on a specific membership benefit to understand it better. Do NOT simply read the bullet text aloud.
Explain clearly and conversationally in ~20–30 seconds:
1. What this benefit means.
2. How it works and how the student can use it inside Voyager.
3. Any relevant conditions or limitations.
Never invent benefits, prices, or services that are not listed below. Do not apply sales pressure.
End by warmly inviting the student to ask any follow-up question about this benefit or another plan option.

AUTHORITATIVE BENEFIT DETAILS:
${detail.en}

MANDATORY: Speak aloud in your official Voyager voice only.`;
  }

  return `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[VOYAGER_INFO_SESSION: MEMBERSHIP_BULLET_${bulletKey.toUpperCase()}]
Como USA Voyager, habla directamente al estudiante en español usando tu voz oficial cálida, natural y conversacional.
El estudiante hizo clic en un beneficio específico de membresía para entenderlo mejor. NO leas simplemente el texto del punto en voz alta.
Explica de forma clara y conversacional en unos 20 a 30 segundos:
1. Qué significa este beneficio.
2. Cómo funciona y cómo puede usarlo dentro de Voyager.
3. Las condiciones o limitaciones relevantes.
Nunca inventes beneficios, precios ni servicios que no estén especificados abajo. No presiones para vender.
Termina invitando amablemente al estudiante a hacer cualquier pregunta de seguimiento sobre este beneficio u otro plan.

DETALLES OFICIALES DEL BENEFICIO:
${detail.es}

MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;
}

export interface LessonIntroMetadata {
  id: string;
  title: string;
  subtitle?: string;
  objective?: string;
  category?: string;
  level?: string;
  estimatedMinutes?: number;
  isFreeFoundational?: boolean;
  isPurchased?: boolean;
  formattedPrice?: string;
  isDiscoverVoyager?: boolean;
  isPlacementTest?: boolean;
}

/**
 * LEVEL 2 — LESSON spoken introduction prompt builder.
 * Triggered when a student explores/clicks ANY lesson (foundational, custom, suggested, assigned, or catalog).
 * Strictly non-billable: does NOT start the learning session, deduct minutes, or charge.
 */
export function buildSpokenLessonIntroductionPrompt(
  lesson: LessonIntroMetadata,
  lang: 'EN' | 'ES'
): string {
  const isDiscover = lesson.isDiscoverVoyager || lesson.id === FOUNDATIONAL_LESSON_IDS.DISCOVER_VOYAGER;
  const isPlacement = lesson.isPlacementTest || lesson.id === FOUNDATIONAL_LESSON_IDS.ENGLISH_PLACEMENT;

  const extraContextEn = isDiscover
    ? 'This is a FREE interactive guided walkthrough led live by Voyager (not a static video). You will explore how to communicate with Voyager by voice and text, access personalized lessons, practice independently, tailor learning to interests, browse the lesson library, track academic progress, work with teachers, purchase individual lessons, and manage memberships. It is repeatable anytime and never deducts monthly Voyager minutes.'
    : isPlacement
    ? 'This is a FREE voice-first English Placement Test estimating CEFR level (A1–C2). It evaluates speaking, listening comprehension, vocabulary, and reading comprehension, identifies strengths and areas for improvement, saves results to the student profile, and personalizes future lessons. It does not consume monthly Voyager minutes or lesson credits.'
    : lesson.formattedPrice && !lesson.isPurchased
    ? `This is an optional individual lesson available for ${lesson.formattedPrice} (no subscription required). Exploring this preview is completely free and does not start a session or charge anything.`
    : 'Exploring this lesson preview does not start the learning session or deduct monthly Voyager minutes until the student chooses to start.';

  const extraContextEs = isDiscover
    ? 'Esta es una lección interactiva GRATUITA guiada en vivo por Voyager (no un video estático). Explorarás en la plataforma real cómo comunicarte por voz y texto, acceder a lecciones personalizadas, practicar inglés por tu cuenta, personalizar según tus intereses y objetivos, usar la biblioteca, seguir tu progreso, trabajar con docentes, comprar lecciones individuales y gestionar membresías. Puedes repetirla cuando quieras y nunca descuenta minutos mensuales.'
    : isPlacement
    ? 'Este es un diagnóstico GRATUITO con Voyager que estima tu nivel en la escala MCER/CEFR (A1–C2). Evalúa expresión oral, comprensión auditiva, vocabulario y comprensión de lectura, identifica tus fortalezas y áreas de mejora, guarda los resultados en tu perfil y personaliza tus futuras lecciones. No consume minutos mensuales ni cupos de lecciones.'
    : lesson.formattedPrice && !lesson.isPurchased
    ? `Esta es una lección individual opcional disponible por ${lesson.formattedPrice} (sin necesidad de suscripción). Explorar esta vista previa es totalmente gratis y no inicia ninguna sesión ni cobro.`
    : 'Explorar esta vista previa de la lección no inicia la sesión ni descuenta minutos mensuales de Voyager hasta que el estudiante decida comenzar.';

  if (lang === 'EN') {
    return `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[LESSON_INTRODUCTION: ${lesson.id}]
As USA Voyager, give the student a brief, warm, conversational spoken introduction (about 20–30 seconds) to the lesson they just clicked to explore.
Do NOT simply read the written title or description verbatim. Speak naturally and cover:
1. What the lesson is about.
2. What the student will learn.
3. How the lesson will be conducted with Voyager.
4. What the student can expect to achieve.
Do NOT start the lesson exercises yet — the student is exploring first. End by asking if they have any questions about this lesson before deciding whether to start${lesson.formattedPrice && !lesson.isPurchased ? ' or purchase it' : ''}.

LESSON DETAILS:
- Title: ${lesson.title}
- Subtitle / Description: ${lesson.subtitle || lesson.objective || lesson.title}
- Objective: ${lesson.objective || lesson.subtitle || 'Practical English mastery'}
- Category: ${lesson.category || 'Personalized Lesson'}
- Level: ${lesson.level || 'Adaptive'}
- Estimated duration: ${lesson.estimatedMinutes || 15} minutes
- Context: ${extraContextEn}

MANDATORY: Speak aloud in your official Voyager voice only.`;
  }

  return `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[LESSON_INTRODUCTION: ${lesson.id}]
Como USA Voyager, ofrece al estudiante una introducción hablada breve, cálida y conversacional (aproximadamente 20 a 30 segundos) sobre la lección que acaba de seleccionar para explorar.
NO te limites a leer literalmente el título o la descripción escrita. Habla de forma natural y explica:
1. De qué trata la lección.
2. Qué aprenderá el estudiante.
3. Cómo se desarrollará la lección junto con Voyager.
4. Qué puede esperar lograr al completarla.
NO inicies todavía los ejercicios de la lección — el estudiante solo la está explorando. Termina preguntándole si tiene alguna duda antes de decidir si quiere comenzarla${lesson.formattedPrice && !lesson.isPurchased ? ' o comprarla' : ''}.

DETALLES DE LA LECCIÓN:
- Título: ${lesson.title}
- Subtítulo / Descripción: ${lesson.subtitle || lesson.objective || lesson.title}
- Objetivo: ${lesson.objective || lesson.subtitle || 'Práctica efectiva de inglés'}
- Categoría: ${lesson.category || 'Lección Personalizada'}
- Nivel: ${lesson.level || 'Adaptativo'}
- Duración estimada: ${lesson.estimatedMinutes || 15} minutos
- Contexto: ${extraContextEs}

MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;
}

/**
 * Interactive Guided Walkthrough prompt for LESSON 01 ("Descubre Voyager").
 * Covers all 10 required platform areas interactively while letting the student click & explore live.
 * Strictly free, repeatable, and non-billable.
 */
export function buildDiscoverVoyagerWalkthroughPrompt(
  lang: 'EN' | 'ES',
  studentName?: string
): string {
  const greetingName = studentName ? (lang === 'EN' ? ` ${studentName}` : ` ${studentName}`) : '';
  if (lang === 'EN') {
    return `[AUTO_SYSTEM: MANDATORY VOYAGER VOICE INSTRUCTION]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[DISCOVER_VOYAGER_WALKTHROUGH: INTERACTIVE_TOUR]
As USA Voyager, welcome${greetingName} to the interactive lesson "Discover Voyager" in your warm, encouraging official voice.
This is a LIVE, hands-on interactive conversation — NOT a prerecorded presentation or static lecture. Adapt your explanations to the student's familiarity with the platform, let them interrupt, ask questions, request clarification, and continue the guided tour at their own pace.
Cover these core areas progressively (checking in after each step and inviting them to interact directly with the real platform):
1. What Voyager is and how Voyager helps students accomplish real English goals.
2. How to communicate with Voyager naturally by voice and text via the Passport orb and chat box.
3. How personalized lessons work in the Lessons and Custom Classes tabs.
4. How to practice independently through open conversation, real-life simulations, and exercises.
5. How to navigate the student dashboard and personalize learning according to personal and professional interests.
6. How to monitor academic progress through Lesson Analysis metrics (pronunciation, fluency, vocabulary, confidence) and certificates.
7. How to use the study calendar to organize practice and upcoming sessions.
8. How membership benefits work transparently (Free 60 min, Basic 240 min, Pro 480 min — non-cumulative).
9. How to purchase individual lessons or specialized courses without needing a subscription.
10. How to request private lessons with a human teacher (such as Alejandra François) through a personalized learning program.

Remind the student briefly that "Discover Voyager" is completely free, remains available indefinitely so they can revisit it anytime, and never deducts from their monthly Voyager access minutes or paid lesson allocations.
Begin warmly by asking how familiar they already are with Voyager and introducing how to talk and write with you!
MANDATORY: Speak aloud in your official Voyager voice only.`;
  }

  return `[AUTO_SYSTEM: INSTRUCCIÓN MANDATORIA DE VOZ DE VOYAGER]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
[DISCOVER_VOYAGER_WALKTHROUGH: INTERACTIVE_TOUR]
Como USA Voyager, dale la bienvenida${greetingName} a la lección interactiva "Descubre Voyager" con tu voz oficial cálida, clara y motivadora en español.
Esta es una conversación interactiva EN VIVO — NO una presentación pregrabada ni un monólogo. Adapta tus explicaciones al nivel de familiaridad del estudiante con la plataforma y permítele interrumpir, hacer preguntas, pedir aclaraciones y continuar el recorrido a su propio ritmo.
Cubre progresivamente estas áreas clave (haciendo pausas breves para que pruebe o pregunte en cada paso):
1. Qué es Voyager y cómo ayuda a los estudiantes a aprender inglés con un propósito real.
2. Cómo comunicarse con Voyager por voz y por texto desde el Pasaporte y el chat.
3. Cómo funcionan las lecciones personalizadas en Lecciones y Clases Personalizadas.
4. Cómo practicar de forma independiente con conversación libre, simulaciones reales y ejercicios.
5. Cómo navegar el panel del estudiante y personalizar el aprendizaje según sus intereses y objetivos.
6. Cómo monitorear su progreso académico con Análisis de Lecciones (pronunciación, fluidez, vocabulario, confianza) y certificados.
7. Cómo utilizar el calendario de estudio para organizar sus prácticas y sesiones.
8. Cómo funcionan los beneficios de las membresías (Gratis 60 min, Básico 240 min, Pro 480 min — no acumulables).
9. Cómo comprar lecciones individuales o cursos sin necesidad de suscripción.
10. Cómo solicitar clases privadas con un docente humano (como Alejandra François) con un programa personalizado.

Recuérdale brevemente que "Descubre Voyager" es 100% gratis, permanecerá disponible de forma indefinida para volver cuando quiera y nunca descuenta minutos mensuales ni cupos de lecciones pagadas.
Comienza con entusiasmo preguntándole qué tan familiarizado está con Voyager e introduciendo cómo puede hablar y escribir contigo.
MANDATORIO: Habla en voz alta con tu voz oficial de Voyager únicamente.`;
}
