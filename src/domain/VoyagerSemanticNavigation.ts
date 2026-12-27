/**
 * USA Voyager — Semantic Role-Scoped Navigation & Contextual Help Engine
 *
 * Security & Accessibility Guarantees:
 *  - Navigating NEVER grants permissions, NEVER alters server auth, and NEVER exposes
 *    cross-tenant or another user's records.
 *  - Strict role & tenant allowlist across Student, Teacher, Institutional Admin, and Global Owner.
 *  - Minor/commercial boundary: minors (<18 or unverified age) are blocked from commercial checkout/
 *    membership calculator destinations and offered safe educational routes instead.
 *  - Distinguishes read-only explanations from edit actions; NEVER triggers purchases,
 *    permission changes, or sensitive mutations.
 *  - Supports Back (volver), Cancel (cancelar), Repeat (repetir), and accessible keyboard focus.
 */

export type NavigationRole = 'student' | 'teacher' | 'admin' | 'owner';

export type ExtendedVoiceSection =
  // Original 12 VoiceAssistantSection IDs (100% preserved)
  | 'personal'
  | 'interests'
  | 'time'
  | 'availability'
  | 'payments'
  | 'certificates'
  | 'analysis'
  | 'lessons'
  | 'calendar'
  | 'messaging'
  | 'chat'
  | 'conversations'
  // Exact Student sub-tabs
  | 'analysis_global'
  | 'analysis_details'
  | 'analysis_suggestions'
  | 'lessons_suggestions'
  | 'lessons_assigned'
  | 'lessons_in_progress'
  | 'lessons_completed'
  | 'membership_agreements'
  // Exact Teacher views & tabs
  | 'teacher_profile'
  | 'teacher_availability'
  | 'teacher_proposals'
  | 'teacher_commercial'
  | 'teacher_students'
  | 'teacher_student_homework'
  | 'teacher_student_feedback'
  | 'teacher_student_plan'
  | 'teacher_student_metrics'
  // Exact Institutional Admin views & tabs (strictly own institution)
  | 'admin_infographics'
  | 'admin_overview'
  | 'admin_financial'
  | 'admin_teachers'
  | 'admin_classes'
  | 'admin_students'
  // Exact Global Owner views (strictly verified SUPER_ADMIN only)
  | 'owner_infographics'
  | 'owner_overview'
  | 'owner_economy'
  | 'owner_governance'
  | 'owner_system';

export interface NavigationDestinationSpec {
  id: ExtendedVoiceSection;
  allowedRoles: readonly NavigationRole[];
  requiresAdultCommercial?: boolean;
  requiresAssignedInstitution?: boolean;
  requiresVerifiedSuperAdmin?: boolean;
  interactionMode: 'read' | 'edit_safe';
  domAnchorId: string;
  rightPanelTab: 'roadmap' | 'certificates' | 'membership' | 'chat' | 'conversations' | 'teachers' | 'admin';
  subTabKey?: string;
  labelEs: string;
  labelEn: string;
  whatItIsEs: string;
  whatItIsEn: string;
  whatItIsForEs: string;
  whatItIsForEn: string;
  howToUseEs: string;
  howToUseEn: string;
  synonyms: readonly string[];
}

export const NAVIGATION_CATALOG: readonly NavigationDestinationSpec[] = [
  // ── STUDENT PROFILE & LEARNING ────────────────────────────────────────────
  {
    id: 'personal',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'edit_safe',
    domAnchorId: 'voyager-personal-info-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'personal',
    labelEs: 'Información Personal → Datos',
    labelEn: 'Personal Information → Details',
    whatItIsEs: 'La pestaña Datos dentro de tu tarjeta de Información Personal.',
    whatItIsEn: 'The Details tab inside your Personal Information card.',
    whatItIsForEs: 'Ver y actualizar tu nombre, país, nivel de inglés y meta principal.',
    whatItIsForEn: 'View and update your name, country, English level, and main goal.',
    howToUseEs: 'Solo consulta los campos o pulsa el icono de editar cuando quieras cambiar un dato.',
    howToUseEn: 'Review your fields or tap the edit icon whenever you want to update a detail.',
    synonyms: ['mis datos', 'mi perfil', 'informacion personal', 'datos personales', 'my details', 'my profile', 'personal info'],
  },
  {
    id: 'interests',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'edit_safe',
    domAnchorId: 'voyager-personal-info-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'interests',
    labelEs: 'Información Personal → Intereses',
    labelEn: 'Personal Information → Interests',
    whatItIsEs: 'La pestaña Intereses de tu perfil.',
    whatItIsEn: 'The Interests tab in your profile.',
    whatItIsForEs: 'Personalizar tus temas de práctica (viajes, negocios, música, cívica, etc.).',
    whatItIsForEn: 'Personalize your practice topics (travel, business, music, civics, etc.).',
    howToUseEs: 'Toca un interés sugerido o pulsa + para añadir uno propio.',
    howToUseEn: 'Tap a suggested topic or press + to add your own interest.',
    synonyms: ['mis intereses', 'intereses', 'temas favoritos', 'my interests', 'interests'],
  },
  {
    id: 'availability',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'edit_safe',
    domAnchorId: 'voyager-personal-info-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'availability',
    labelEs: 'Información Personal → Disponibilidad',
    labelEn: 'Personal Information → Availability',
    whatItIsEs: 'La pestaña Disponibilidad de tu perfil.',
    whatItIsEn: 'The Availability tab in your profile.',
    whatItIsForEs: 'Indicar los días y horarios en que puedes estudiar inglés.',
    whatItIsForEn: 'Indicate the days and time windows when you can study English.',
    howToUseEs: 'Activa tus días disponibles y ajusta la hora de inicio y fin.',
    howToUseEn: 'Toggle your available days and set your start and end times.',
    synonyms: ['mi disponibilidad', 'disponibilidad', 'horarios de estudio', 'my availability', 'availability', 'schedule windows'],
  },
  {
    id: 'time',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-personal-info-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'time',
    labelEs: 'Información Personal → Tiempo',
    labelEn: 'Personal Information → Time',
    whatItIsEs: 'La pestaña Tiempo semanal de estudio.',
    whatItIsEn: 'The weekly study Time tab.',
    whatItIsForEs: 'Revisar tu meta de horas por semana y el tiempo real invertido.',
    whatItIsForEn: 'Review your weekly study hour goal and actual time invested.',
    howToUseEs: 'Consulta tu progreso semanal o ajusta tu meta de horas cuando lo necesites.',
    howToUseEn: 'Check your weekly progress or update your hour goal when needed.',
    synonyms: ['mi tiempo', 'tiempo de estudio', 'horas semanales', 'my time', 'study time', 'weekly hours'],
  },
  {
    id: 'analysis',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-analysis-progress-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'global',
    labelEs: 'Análisis de Lecciones → Calificación',
    labelEn: 'Lesson Analysis → Score',
    whatItIsEs: 'La sección de Análisis de Lecciones y Calificación.',
    whatItIsEn: 'The Lesson Analysis & Score section.',
    whatItIsForEs: 'Consultar tu desempeño real demostrado en fluidez, pronunciación, gramática y vocabulario.',
    whatItIsForEn: 'Review your demonstrated performance in fluency, pronunciation, grammar, and vocabulary.',
    howToUseEs: 'Cambia entre Calificación, Análisis y Sugerencias usando las pestañas de la ficha.',
    howToUseEn: 'Switch between Score, Analysis, and Suggestions using the folder tabs.',
    synonyms: ['analisis', 'calificacion', 'mi progreso', 'mis notas', 'analysis', 'my score', 'grades'],
  },
  {
    id: 'analysis_details',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-analysis-progress-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'analysis',
    labelEs: 'Análisis de Lecciones → Análisis',
    labelEn: 'Lesson Analysis → Detailed Analysis',
    whatItIsEs: 'La pestaña de Análisis detallado por habilidades.',
    whatItIsEn: 'The detailed skill Analysis tab.',
    whatItIsForEs: 'Ver fortalezas y áreas concretas de mejora en cada habilidad del inglés.',
    whatItIsForEn: 'View strengths and specific improvement areas across English skills.',
    howToUseEs: 'Revisa las gráficas circulares o pulsa la bocina para escuchar una explicación.',
    howToUseEn: 'Inspect the circular charts or tap the speaker icon for an explanation.',
    synonyms: ['analisis detallado', 'detalle de analisis', 'detailed analysis', 'skill breakdown'],
  },
  {
    id: 'analysis_suggestions',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-analysis-progress-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'suggestions',
    labelEs: 'Análisis de Lecciones → Sugerencias',
    labelEn: 'Lesson Analysis → Suggestions',
    whatItIsEs: 'La pestaña Sugerencias dentro de Análisis de Lecciones.',
    whatItIsEn: 'The Suggestions tab inside Lesson Analysis.',
    whatItIsForEs: 'Descubrir prácticas y clases recomendadas según tu desempeño e intereses.',
    whatItIsForEn: 'Discover recommended practice and classes based on your performance and interests.',
    howToUseEs: 'Explora las tarjetas sugeridas y abre cualquiera para practicar.',
    howToUseEn: 'Browse the suggested cards and open any card to start practicing.',
    synonyms: [
      'sugerencias de analisis',
      'recomendaciones de analisis',
      'analysis suggestions',
      'suggestions in analysis',
      'sugerencias',
      'suggestions',
    ],
  },
  {
    id: 'lessons',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-lessons-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'assigned',
    labelEs: 'Lecciones',
    labelEn: 'Lessons',
    whatItIsEs: 'Tu biblioteca de Lecciones organizadas por pestañas.',
    whatItIsEn: 'Your Lessons library organized by tabs.',
    whatItIsForEs: 'Encontrar tus lecciones sugeridas, asignadas, en proceso y completadas.',
    whatItIsForEn: 'Find your suggested, assigned, in-progress, and completed lessons.',
    howToUseEs: 'Elige una pestaña y pulsa cualquier lección para practicar con Voyager.',
    howToUseEn: 'Pick a tab and click any lesson to practice with Voyager.',
    synonyms: ['mis lecciones', 'lecciones', 'clases', 'my lessons', 'lessons'],
  },
  {
    id: 'lessons_suggestions',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-lessons-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'suggestions',
    labelEs: 'Lecciones → Sugerencias',
    labelEn: 'Lessons → Suggestions',
    whatItIsEs: 'La pestaña Sugerencias dentro de Lecciones.',
    whatItIsEn: 'The Suggestions tab inside Lessons.',
    whatItIsForEs: 'Descubrir clases y lecciones sugeridas según tus intereses y nivel.',
    whatItIsForEn: 'Discover suggested classes and lessons tailored to your interests and level.',
    howToUseEs: 'Explora las sugerencias y pulsa cualquiera para comenzar a practicar.',
    howToUseEn: 'Browse suggested lessons and click any to start practicing.',
    synonyms: [
      'sugerencias de clases',
      'sugerencias de lecciones',
      'recomendaciones de clases',
      'clases sugeridas',
      'lecciones sugeridas',
      'class suggestions',
      'lesson suggestions',
      'suggested lessons',
    ],
  },
  {
    id: 'lessons_assigned',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-lessons-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'assigned',
    labelEs: 'Lecciones → Asignadas',
    labelEn: 'Lessons → Assigned',
    whatItIsEs: 'La pestaña Asignadas dentro de Lecciones.',
    whatItIsEn: 'The Assigned tab inside Lessons.',
    whatItIsForEs: 'Ver las tareas y lecciones asignadas por tu docente o por Voyager.',
    whatItIsForEn: 'See lessons assigned by your teacher or recommended by Voyager.',
    howToUseEs: 'Pulsa cualquier tarjeta asignada para comenzar la práctica.',
    howToUseEn: 'Click any assigned card to start practicing.',
    synonyms: ['lecciones asignadas', 'mis lecciones asignadas', 'tareas asignadas', 'assigned lessons', 'my assigned lessons'],
  },
  {
    id: 'lessons_in_progress',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-lessons-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'to_complete',
    labelEs: 'Lecciones → En proceso',
    labelEn: 'Lessons → In Progress',
    whatItIsEs: 'La pestaña En proceso dentro de Lecciones.',
    whatItIsEn: 'The In Progress tab inside Lessons.',
    whatItIsForEs: 'Retomar las lecciones que ya empezaste pero aún no completas.',
    whatItIsForEn: 'Resume lessons you started but have not finished yet.',
    howToUseEs: 'Selecciona cualquier lección en curso para continuar donde te quedaste.',
    howToUseEn: 'Select any ongoing lesson to pick up where you left off.',
    synonyms: ['lecciones en proceso', 'en proceso', 'pendientes', 'in progress lessons', 'lessons in progress'],
  },
  {
    id: 'lessons_completed',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-lessons-section',
    rightPanelTab: 'roadmap',
    subTabKey: 'completed',
    labelEs: 'Lecciones → Completadas',
    labelEn: 'Lessons → Completed',
    whatItIsEs: 'La pestaña Completadas dentro de Lecciones.',
    whatItIsEn: 'The Completed tab inside Lessons.',
    whatItIsForEs: 'Revisar tu historial de lecciones terminadas y repasar cuando quieras.',
    whatItIsForEn: 'Review your finished lesson history and revisit anytime.',
    howToUseEs: 'Abre cualquier lección completada para repasar notas o volver a practicar.',
    howToUseEn: 'Open any completed lesson to review or practice again.',
    synonyms: ['lecciones completadas', 'completadas', 'terminadas', 'completed lessons', 'finished lessons'],
  },
  {
    id: 'certificates',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-certificates-section',
    rightPanelTab: 'certificates',
    labelEs: 'Certificados',
    labelEn: 'Certificates',
    whatItIsEs: 'La sección de Certificados oficiales de USA Voyager.',
    whatItIsEn: 'The USA Voyager Certificates section.',
    whatItIsForEs: 'Ver tu progreso hacia cada certificado y descargar los que ya completaste.',
    whatItIsForEn: 'Track your progress toward each certificate and download earned ones.',
    howToUseEs: 'Revisa los requisitos pendientes o abre la vista previa del certificado.',
    howToUseEn: 'Review remaining milestones or open your certificate preview.',
    synonyms: ['certificados', 'mis certificados', 'diplomas', 'certificates', 'my certificates'],
  },
  {
    id: 'calendar',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-activity-calendar-section',
    rightPanelTab: 'roadmap',
    labelEs: 'Calendario',
    labelEn: 'Calendar',
    whatItIsEs: 'Tu Calendario de actividades y clases.',
    whatItIsEn: 'Your activity and class Calendar.',
    whatItIsForEs: 'Ver tus sesiones programadas, tareas y recordatorios por mes, semana o día.',
    whatItIsForEn: 'See scheduled sessions, tasks, and reminders by month, week, or day.',
    howToUseEs: 'Toca cualquier fecha para ver tus actividades o crear un recordatorio de estudio.',
    howToUseEn: 'Tap any date to view activities or add a study reminder.',
    synonyms: ['calendario', 'mi calendario', 'agenda', 'calendar', 'my calendar'],
  },
  {
    id: 'messaging',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-messaging-section',
    rightPanelTab: 'roadmap',
    labelEs: 'Mensajes',
    labelEn: 'Messages',
    whatItIsEs: 'Tu buzón de Mensajes dentro de Voyager.',
    whatItIsEn: 'Your in-app Messages inbox.',
    whatItIsForEs: 'Comunicarte con tu docente asignado o revisar avisos importantes.',
    whatItIsForEn: 'Communicate with your assigned teacher or read important updates.',
    howToUseEs: 'Abre una conversación para leer o responder con un mensaje breve.',
    howToUseEn: 'Open a thread to read or send a quick reply.',
    synonyms: ['mensajes', 'mis mensajes', 'mensajeria', 'buzon', 'messages', 'messaging', 'inbox'],
  },
  {
    id: 'chat',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-chat-workspace',
    rightPanelTab: 'chat',
    labelEs: 'Charla en vivo',
    labelEn: 'Live Chat (Charla)',
    whatItIsEs: 'El espacio de Charla directa con Voyager.',
    whatItIsEn: 'The live Charla conversation workspace with Voyager.',
    whatItIsForEs: 'Practicar inglés hablando o escribiendo con tu tutor Voyager.',
    whatItIsForEn: 'Practice English by speaking or typing with your Voyager tutor.',
    howToUseEs: 'Escribe en la caja de texto o usa el micrófono del Pasaporte cuando desees practicar.',
    howToUseEn: 'Type in the message box or tap the Passport microphone when you wish to practice.',
    synonyms: ['charla', 'ir a charla', 'chat', 'conversacion', 'live chat', 'practice chat'],
  },
  {
    id: 'conversations',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'voyager-conversations-workspace',
    rightPanelTab: 'conversations',
    labelEs: 'Charlas guardadas',
    labelEn: 'Saved Conversations',
    whatItIsEs: 'Tu historial de charlas guardadas y completadas.',
    whatItIsEn: 'Your history of saved and completed conversations.',
    whatItIsForEs: 'Retomar conversaciones anteriores o revisar lo que practicaste.',
    whatItIsForEn: 'Resume prior conversations or review what you practiced.',
    howToUseEs: 'Elige una conversación de la lista para abrirla.',
    howToUseEn: 'Pick a conversation from the list to open it.',
    synonyms: ['charlas guardadas', 'mis charlas', 'historial de charlas', 'saved conversations', 'conversations'],
  },
  {
    id: 'payments',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    requiresAdultCommercial: true,
    interactionMode: 'edit_safe',
    domAnchorId: 'voyager-membership-workspace',
    rightPanelTab: 'membership',
    subTabKey: 'membership',
    labelEs: 'Membresía y Calculadora',
    labelEn: 'Membership & Calculator',
    whatItIsEs: 'La calculadora de Membresía personalizada de USA Voyager.',
    whatItIsEn: 'The USA Voyager custom Membership calculator.',
    whatItIsForEs: 'Ajustar horas de Voyager, lecciones y clases con docente según tu presupuesto y horario.',
    whatItIsForEn: 'Adjust Voyager hours, lessons, and teacher classes to fit your budget and schedule.',
    howToUseEs: 'Mueve las palancas o indícamelo para probar combinaciones en borrador; nada se cobra automáticamente.',
    howToUseEn: 'Move the levers or tell me what to adjust as a draft; nothing is charged automatically.',
    synonyms: ['calculadora', 'membresia', 'mi membresia', 'pagos', 'precios', 'planes', 'calculator', 'membership', 'payments', 'pricing'],
  },
  {
    id: 'membership_agreements',
    allowedRoles: ['student', 'teacher', 'admin', 'owner'],
    requiresAdultCommercial: true,
    interactionMode: 'read',
    domAnchorId: 'voyager-membership-workspace',
    rightPanelTab: 'membership',
    subTabKey: 'agreements',
    labelEs: 'Membresía → Acuerdos y Propuesta',
    labelEn: 'Membership → Agreements & Proposal',
    whatItIsEs: 'La pestaña de Acuerdos y Propuesta en Membresía.',
    whatItIsEn: 'The Agreements & Proposal tab inside Membership.',
    whatItIsForEs: 'Revisar el resumen claro de tu borrador de plan, horarios disponibles y condiciones antes de decidir.',
    whatItIsForEn: 'Review your draft plan summary, available hours, and terms before deciding.',
    howToUseEs: 'Lee cada punto con calma; puedes ajustar cualquier dato o cancelar sin compromiso.',
    howToUseEn: 'Review each point calmly; you can adjust anything or step away with zero obligation.',
    synonyms: ['acuerdos', 'propuesta comercial', 'mi propuesta', 'agreements', 'proposal'],
  },

  // ── TEACHER ROLE DESTINATIONS ─────────────────────────────────────────────
  {
    id: 'teacher_profile',
    allowedRoles: ['teacher', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'teacher-info-section',
    rightPanelTab: 'teachers',
    subTabKey: 'datos',
    labelEs: 'Portal Docente → Perfil y Especialidades',
    labelEn: 'Teacher Portal → Profile & Specialties',
    whatItIsEs: 'Tu ficha docente con datos y especialidades.',
    whatItIsEn: 'Your teacher profile card with details and specialties.',
    whatItIsForEs: 'Mostrar tu perfil profesional, bio y especialidades de enseñanza.',
    whatItIsForEn: 'Display your professional profile, bio, and teaching specialties.',
    howToUseEs: 'Revisa tus datos o cambia a la pestaña Disponibilidad para ver tus horarios.',
    howToUseEn: 'Review your profile or switch to the Availability tab to inspect schedules.',
    synonyms: ['perfil docente', 'mis especialidades', 'panel docente', 'teacher profile', 'teacher portal'],
  },
  {
    id: 'teacher_availability',
    allowedRoles: ['teacher', 'owner'],
    interactionMode: 'edit_safe',
    domAnchorId: 'teacher-info-section',
    rightPanelTab: 'teachers',
    subTabKey: 'disponibilidad',
    labelEs: 'Portal Docente → Horarios y Disponibilidad',
    labelEn: 'Teacher Portal → Schedule & Availability',
    whatItIsEs: 'La pestaña de disponibilidad semanal docente.',
    whatItIsEn: 'The teacher weekly availability tab.',
    whatItIsForEs: 'Definir tus ventanas horarias reales para clases grupales e individuales.',
    whatItIsForEn: 'Define your real open windows for group and private classes.',
    howToUseEs: 'Activa los días en que enseñas y ajusta los horarios disponibles.',
    howToUseEn: 'Enable your teaching days and adjust open time windows.',
    synonyms: ['horarios docente', 'disponibilidad docente', 'teacher availability', 'teacher schedule'],
  },
  {
    id: 'teacher_proposals',
    allowedRoles: ['teacher', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'teacher-ops-section',
    rightPanelTab: 'teachers',
    subTabKey: 'proposals',
    labelEs: 'Portal Docente → Solicitudes y Clases',
    labelEn: 'Teacher Portal → Class Requests',
    whatItIsEs: 'La pestaña de solicitudes de clases y propuestas de horario.',
    whatItIsEn: 'The class requests and schedule proposals tab.',
    whatItIsForEs: 'Revisar solicitudes de estudiantes, proponer horarios y confirmar clases.',
    whatItIsForEn: 'Review student requests, propose times, and confirm classes.',
    howToUseEs: 'Abre una solicitud para revisar disponibilidad y confirmar o proponer otro horario.',
    howToUseEn: 'Open a request to check availability and confirm or propose an alternative time.',
    synonyms: ['solicitudes de clases', 'propuestas de horario', 'teacher proposals', 'class requests'],
  },
  {
    id: 'teacher_students',
    allowedRoles: ['teacher', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'teacher-students-section',
    rightPanelTab: 'teachers',
    subTabKey: 'lista',
    labelEs: 'Portal Docente → Estudiantes Asignados',
    labelEn: 'Teacher Portal → Assigned Students',
    whatItIsEs: 'La lista exclusiva de tus estudiantes asignados.',
    whatItIsEn: 'Your exclusive list of assigned students.',
    whatItIsForEs: 'Consultar el progreso, tareas y expediente únicamente de tus alumnos asignados.',
    whatItIsForEn: 'Inspect progress, homework, and records for your assigned learners only.',
    howToUseEs: 'Selecciona un estudiante para abrir su expediente pedagógico.',
    howToUseEn: 'Select a student to open their pedagogical record.',
    synonyms: ['mis alumnos', 'estudiantes asignados', 'lista de estudiantes', 'assigned students', 'my students'],
  },
  {
    id: 'teacher_student_homework',
    allowedRoles: ['teacher', 'owner'],
    interactionMode: 'edit_safe',
    domAnchorId: 'teacher-students-section',
    rightPanelTab: 'teachers',
    subTabKey: 'homework',
    labelEs: 'Expediente Docente → Lecciones y Tareas',
    labelEn: 'Teacher Record → Lessons & Homework',
    whatItIsEs: 'La subpestaña de tareas y lecciones del estudiante seleccionado.',
    whatItIsEn: 'The homework and lessons sub-tab for the selected student.',
    whatItIsForEs: 'Asignar o revisar lecciones y actividades personalizadas.',
    whatItIsForEn: 'Assign or review personalized lessons and tasks.',
    howToUseEs: 'Revisa tareas pendientes o crea una nueva asignación con fecha sugerida.',
    howToUseEn: 'Review pending tasks or create a new assignment with a target date.',
    synonyms: ['tareas del estudiante', 'lecciones docente', 'student homework', 'assign homework'],
  },
  {
    id: 'teacher_student_metrics',
    allowedRoles: ['teacher', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'teacher-students-section',
    rightPanelTab: 'teachers',
    subTabKey: 'metrics',
    labelEs: 'Expediente Docente → Evaluación y Progreso',
    labelEn: 'Teacher Record → Assessment & Progress',
    whatItIsEs: 'La vista de evaluación y progreso real del estudiante.',
    whatItIsEn: 'The student assessment and real progress view.',
    whatItIsForEs: 'Consultar evidencia por habilidad y registrar correcciones docentes auditables.',
    whatItIsForEn: 'Review skill evidence and record auditable teacher grade adjustments.',
    howToUseEs: 'Revisa los indicadores por habilidad antes de comentar o calificar.',
    howToUseEn: 'Review per-skill indicators before commenting or adjusting grades.',
    synonyms: ['evaluacion docente', 'progreso del alumno', 'student metrics', 'teacher assessment'],
  },
  {
    id: 'teacher_student_plan',
    allowedRoles: ['teacher', 'owner'],
    interactionMode: 'read',
    domAnchorId: 'teacher-students-section',
    rightPanelTab: 'teachers',
    subTabKey: 'plan',
    labelEs: 'Expediente Docente → Recomendaciones IA y Plan',
    labelEn: 'Teacher Record → AI Recommendations & Plan',
    whatItIsEs: 'El borrador de plan y recomendaciones sugeridas por Voyager.',
    whatItIsEn: 'The draft study plan and recommendations suggested by Voyager.',
    whatItIsForEs: 'Que el docente interprete, ajuste o apruebe propuestas de la IA según cada alumno.',
    whatItIsForEn: 'Let the teacher interpret, adapt, or approve AI suggestions for each learner.',
    howToUseEs: 'Revisa las sugerencias de Voyager y decide cuáles mantener o adaptar.',
    howToUseEn: 'Review Voyager’s suggestions and decide which ones to keep or adapt.',
    synonyms: ['recomendaciones ia', 'plan del estudiante', 'ai recommendations', 'study plan teacher'],
  },

  // ── INSTITUTIONAL ADMIN DESTINATIONS (OWN INSTITUTION ONLY) ──────────────
  {
    id: 'admin_infographics',
    allowedRoles: ['admin', 'owner'],
    requiresAssignedInstitution: true,
    interactionMode: 'read',
    domAnchorId: 'admin-infographics-institutional',
    rightPanelTab: 'admin',
    subTabKey: 'all',
    labelEs: 'Administración → Infografías y Métricas',
    labelEn: 'Administration → Infographics & Metrics',
    whatItIsEs: 'Los 7 gráficos circulares de métricas de tu institución.',
    whatItIsEn: 'The 7 circular metrics infographics for your institution.',
    whatItIsForEs: 'Consultar procedencia, inscripciones, modalidades, género y edades de tu institución.',
    whatItIsForEn: 'Review origin, enrollments, modalities, gender, and age brackets for your institution.',
    howToUseEs: 'Usa las pestañas superiores o el filtro para explorar cada gráfica.',
    howToUseEn: 'Use the top tabs or search bar to explore each chart.',
    synonyms: ['graficas admin', 'infografias admin', 'metricas institucionales', 'admin metrics', 'admin infographics'],
  },
  {
    id: 'admin_overview',
    allowedRoles: ['admin', 'owner'],
    requiresAssignedInstitution: true,
    interactionMode: 'read',
    domAnchorId: 'institutional-admin-view',
    rightPanelTab: 'admin',
    subTabKey: 'overview',
    labelEs: 'Administración → Panorama Institucional',
    labelEn: 'Administration → Institutional Overview',
    whatItIsEs: 'La pestaña Panorama claro de tu institución.',
    whatItIsEn: 'The Clear Overview tab for your institution.',
    whatItIsForEs: 'Ver en lenguaje sencillo qué está pasando en tu institución sin mezclar datos ajenos.',
    whatItIsForEn: 'See in plain language what is happening in your institution without cross-tenant data.',
    howToUseEs: 'Lee el resumen y cambia a Detalle financiero solo si lo necesitas.',
    howToUseEn: 'Read the brief and switch to Financial Details only when needed.',
    synonyms: ['panorama institucional', 'panel institucional', 'admin overview', 'institutional overview'],
  },
  {
    id: 'admin_teachers',
    allowedRoles: ['admin', 'owner'],
    requiresAssignedInstitution: true,
    interactionMode: 'read',
    domAnchorId: 'institutional-admin-view',
    rightPanelTab: 'admin',
    subTabKey: 'teachers',
    labelEs: 'Administración → Equipo Docente',
    labelEn: 'Administration → Teaching Team',
    whatItIsEs: 'La pestaña Docentes de tu institución.',
    whatItIsEn: 'The Teachers tab for your institution.',
    whatItIsForEs: 'Consultar el equipo docente autorizado dentro de tu organización.',
    whatItIsForEn: 'Inspect the authorized teaching team within your organization.',
    howToUseEs: 'Revisa los perfiles asignados exclusivamente a tu institución.',
    howToUseEn: 'Review teacher profiles scoped exclusively to your institution.',
    synonyms: ['equipo docente', 'docentes institucion', 'admin teachers', 'teaching team'],
  },
  {
    id: 'admin_classes',
    allowedRoles: ['admin', 'owner'],
    requiresAssignedInstitution: true,
    interactionMode: 'read',
    domAnchorId: 'institutional-admin-view',
    rightPanelTab: 'admin',
    subTabKey: 'classes',
    labelEs: 'Administración → Clases y Operaciones',
    labelEn: 'Administration → Classes & Operations',
    whatItIsEs: 'La pestaña Clases y propuestas de tu institución.',
    whatItIsEn: 'The Classes & Proposals tab for your institution.',
    whatItIsForEs: 'Supervisar clases y solicitudes autorizadas dentro de tu institución.',
    whatItIsForEn: 'Monitor authorized classes and requests within your institution.',
    howToUseEs: 'Consulta el estado de las clases programadas en tu institución.',
    howToUseEn: 'Review the status of scheduled classes in your institution.',
    synonyms: ['clases institucionales', 'operaciones admin', 'admin classes', 'institutional operations'],
  },
  {
    id: 'admin_students',
    allowedRoles: ['admin', 'owner'],
    requiresAssignedInstitution: true,
    interactionMode: 'read',
    domAnchorId: 'institutional-admin-view',
    rightPanelTab: 'admin',
    subTabKey: 'students',
    labelEs: 'Administración → Alumnos de tu Institución',
    labelEn: 'Administration → Institutional Students',
    whatItIsEs: 'La pestaña Alumnos de tu institución.',
    whatItIsEn: 'The Students tab for your institution.',
    whatItIsForEs: 'Consultar el conteo e inscripciones exclusivas de tu institución.',
    whatItIsForEn: 'Review enrollments scoped exclusively to your institution.',
    howToUseEs: 'Visualiza los registros vinculados al identificador de tu institución.',
    howToUseEn: 'View records linked strictly to your institution identifier.',
    synonyms: ['alumnos institucion', 'estudiantes institucion', 'admin students', 'institutional students'],
  },

  // ── GLOBAL OWNER DESTINATIONS (VERIFIED SUPER_ADMIN ONLY) ────────────────
  {
    id: 'owner_overview',
    allowedRoles: ['owner'],
    requiresVerifiedSuperAdmin: true,
    interactionMode: 'read',
    domAnchorId: 'global-owner-view',
    rightPanelTab: 'admin',
    subTabKey: 'overview',
    labelEs: 'Propietario Global → Visión General',
    labelEn: 'Global Owner → Global Overview',
    whatItIsEs: 'La vista consolidada exclusiva del Propietario Global.',
    whatItIsEn: 'The exclusive consolidated view for the Global Owner.',
    whatItIsForEs: 'Supervisar métricas globales verificadas y gobernanza de plataforma.',
    whatItIsForEn: 'Monitor verified platform-wide metrics and governance.',
    howToUseEs: 'Alterna entre las infografías globales, visión general y gobernanza.',
    howToUseEn: 'Switch between global infographics, overview, and governance.',
    synonyms: ['vista global', 'propietario global', 'global owner', 'global overview'],
  },
  {
    id: 'owner_governance',
    allowedRoles: ['owner'],
    requiresVerifiedSuperAdmin: true,
    interactionMode: 'read',
    domAnchorId: 'global-owner-view',
    rightPanelTab: 'admin',
    subTabKey: 'governance',
    labelEs: 'Propietario Global → Gobernanza y Accesos',
    labelEn: 'Global Owner → Governance & Access',
    whatItIsEs: 'El panel de gobernanza y límites de acceso del Propietario Global.',
    whatItIsEn: 'The Global Owner governance and access boundaries panel.',
    whatItIsForEs: 'Verificar aislamiento institucional, roles y reglas activas.',
    whatItIsForEn: 'Verify institutional isolation, role scopes, and active boundaries.',
    howToUseEs: 'Consulta las políticas activas; ningún permiso cambia automáticamente por voz.',
    howToUseEn: 'Review active boundaries; no permission changes automatically by voice.',
    synonyms: ['gobernanza', 'accesos globales', 'governance', 'global access'],
  },
];

const DEST_BY_ID = new Map<ExtendedVoiceSection, NavigationDestinationSpec>(
  NAVIGATION_CATALOG.map((d) => [d.id, d])
);

export interface NavigationCallerContext {
  role: NavigationRole;
  isAuthenticated: boolean;
  isVerifiedSuperAdmin?: boolean;
  institutionId?: string | null;
  isAdultVerified?: boolean;
  isMinor?: boolean;
  lang?: 'EN' | 'ES';
}

export interface SemanticNavigationResolution {
  status: 'allowed' | 'denied' | 'control' | 'ambiguous' | 'not_found';
  controlAction?: 'back' | 'cancel' | 'repeat';
  destination?: NavigationDestinationSpec;
  suggestedAlternative?: NavigationDestinationSpec;
  message: string;
  neverGrantsPermission: true;
}

function normalizeText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getDestinationById(id: ExtendedVoiceSection): NavigationDestinationSpec | undefined {
  return DEST_BY_ID.get(id);
}

/**
 * Checks whether a caller is authorized to open a destination.
 * Navigating NEVER escalates privileges or exposes cross-tenant data.
 */
export function authorizeNavigationDestination(
  destination: NavigationDestinationSpec,
  caller: NavigationCallerContext
): { authorized: boolean; reasonEs: string; reasonEn: string; fallbackId: ExtendedVoiceSection } {
  if (!caller.isAuthenticated) {
    return {
      authorized: false,
      reasonEs: 'Necesitas iniciar sesión con una cuenta autorizada para abrir esta sección.',
      reasonEn: 'You need to sign in with an authorized account to open this section.',
      fallbackId: 'chat',
    };
  }

  if (destination.requiresVerifiedSuperAdmin && (!caller.isVerifiedSuperAdmin || caller.role !== 'owner')) {
    return {
      authorized: false,
      reasonEs: 'Esta vista global es exclusiva del Propietario Global verificado. Te muestro tu vista autorizada.',
      reasonEn: 'This global view is restricted to the verified Global Owner. Let me offer your authorized view.',
      fallbackId: caller.role === 'admin' ? 'admin_overview' : caller.role === 'teacher' ? 'teacher_profile' : 'personal',
    };
  }

  if (!destination.allowedRoles.includes(caller.role)) {
    return {
      authorized: false,
      reasonEs: `Tu rol actual (${caller.role}) no tiene permiso para abrir «${destination.labelEs}». Navegar no concede permisos adicionales.`,
      reasonEn: `Your current role (${caller.role}) is not authorized to open "${destination.labelEn}". Navigating never grants extra permissions.`,
      fallbackId:
        caller.role === 'teacher'
          ? 'teacher_profile'
          : caller.role === 'admin'
          ? 'admin_overview'
          : 'personal',
    };
  }

  if (destination.requiresAssignedInstitution && caller.role === 'admin' && !caller.institutionId) {
    // Institutional admin without assigned institution may still open overview/infographics in honest empty/demo view,
    // NEVER cross-tenant or global records.
    if (destination.id !== 'admin_overview' && destination.id !== 'admin_infographics') {
      return {
        authorized: false,
        reasonEs:
          'Tu cuenta administrativa aún no tiene una institución asignada en el servidor, por lo que no se muestran directorios institucionales.',
        reasonEn:
          'Your administrator account does not have a server-assigned institution yet, so institutional rosters are unavailable.',
        fallbackId: 'admin_overview',
      };
    }
  }

  if (destination.requiresAdultCommercial && (caller.isMinor || !caller.isAdultVerified)) {
    return {
      authorized: false,
      reasonEs:
        'La sección de Membresía y Calculadora está reservada para un adulto verificado (padre, madre o tutor). Podemos ir a tus Lecciones o a Charla.',
      reasonEn:
        'Membership & Calculator is reserved for a verified adult (parent or legal guardian). We can open your Lessons or Chat instead.',
      fallbackId: 'lessons_assigned',
    };
  }

  return {
    authorized: true,
    reasonEs: 'Autorizado.',
    reasonEn: 'Authorized.',
    fallbackId: destination.id,
  };
}

/**
 * Resolves a natural Spanish or English navigation request into a role-authorized destination.
 */
export function resolveSemanticNavigation(params: {
  utterance: string;
  caller: NavigationCallerContext;
}): SemanticNavigationResolution {
  const { utterance, caller } = params;
  const isEn = caller.lang === 'EN';
  const norm = normalizeText(utterance);

  // Navigation control verbs: back / cancel / repeat
  if (/^(volver|regresar|atras|anterior|go back|back)$/.test(norm)) {
    return {
      status: 'control',
      controlAction: 'back',
      message: isEn ? 'Going back to the previous section.' : 'Volviendo a la sección anterior.',
      neverGrantsPermission: true,
    };
  }
  if (/^(cancelar|cancel|cerrar|dejar asi|olvida eso)$/.test(norm)) {
    return {
      status: 'control',
      controlAction: 'cancel',
      message: isEn ? 'Navigation cancelled.' : 'Navegación cancelada.',
      neverGrantsPermission: true,
    };
  }
  if (/^(repetir|repite|repeat|otra vez)$/.test(norm)) {
    return {
      status: 'control',
      controlAction: 'repeat',
      message: isEn ? 'Repeating the current section guidance.' : 'Repitiendo la explicación de esta sección.',
      neverGrantsPermission: true,
    };
  }

  // Score matching across catalog synonyms (prefer longest/most specific phrase match)
  let bestMatch: { spec: NavigationDestinationSpec; score: number } | null = null;
  for (const spec of NAVIGATION_CATALOG) {
    if (norm === spec.id) {
      bestMatch = { spec, score: 1000 };
      break;
    }
    for (const syn of spec.synonyms) {
      const nSyn = normalizeText(syn);
      if (norm === nSyn) {
        const s = 500 + nSyn.length;
        if (!bestMatch || s > bestMatch.score) bestMatch = { spec, score: s };
      } else if (norm.includes(nSyn)) {
        const s = 100 + nSyn.length;
        if (!bestMatch || s > bestMatch.score) bestMatch = { spec, score: s };
      }
    }
  }

  if (!bestMatch) {
    return {
      status: 'not_found',
      message: isEn
        ? 'I did not find a matching screen in Voyager. Tell me if you want your Details, Lessons, Analysis, Calendar, Certificates, Messages, or Chat.'
        : 'No encontré esa pantalla en Voyager. Dime si deseas ir a Datos, Lecciones, Análisis, Sugerencias, Calendario, Certificados, Mensajes o Charla.',
      neverGrantsPermission: true,
    };
  }

  const authCheck = authorizeNavigationDestination(bestMatch.spec, caller);
  if (!authCheck.authorized) {
    const fallback = DEST_BY_ID.get(authCheck.fallbackId);
    return {
      status: 'denied',
      destination: bestMatch.spec,
      suggestedAlternative: fallback,
      message: isEn ? authCheck.reasonEn : authCheck.reasonEs,
      neverGrantsPermission: true,
    };
  }

  return {
    status: 'allowed',
    destination: bestMatch.spec,
    message: isEn
      ? `Opened ${bestMatch.spec.labelEn}.`
      : `Abrí ${bestMatch.spec.labelEs}.`,
    neverGrantsPermission: true,
  };
}

export interface ContextualHelpResponse {
  status: 'answered' | 'clarify';
  sectionId?: ExtendedVoiceSection;
  readOnlyDistinction: string;
  whatItIs: string;
  whatItIsFor: string;
  howToUse: string;
  spokenSummary: string;
}

/**
 * Answers "¿qué es esto?" / "explícame este botón" based strictly on the current
 * visible section or control context—never invents nonexistent features or triggers edits.
 */
export function resolveContextualHelp(params: {
  question: string;
  visibleSectionId?: ExtendedVoiceSection | null;
  focusedControlLabel?: string | null;
  lang?: 'EN' | 'ES';
}): ContextualHelpResponse {
  const isEn = params.lang === 'EN';
  const normQ = normalizeText(params.question);

  // Check if user named a specific visible section inside their question
  let spec = params.visibleSectionId ? DEST_BY_ID.get(params.visibleSectionId) : undefined;
  if (!spec) {
    for (const candidate of NAVIGATION_CATALOG) {
      if (candidate.synonyms.some((s) => normQ.includes(normalizeText(s)))) {
        spec = candidate;
        break;
      }
    }
  }

  if (!spec && !params.focusedControlLabel) {
    return {
      status: 'clarify',
      readOnlyDistinction: isEn ? 'Read-only explanation (no changes made).' : 'Explicación de solo lectura (sin realizar cambios).',
      whatItIs: '',
      whatItIsFor: '',
      howToUse: '',
      spokenSummary: isEn
        ? 'Which button or section on your screen would you like me to explain?'
        : '¿Qué botón o sección de tu pantalla te gustaría que te explique?',
    };
  }

  if (spec) {
    const whatItIs = isEn ? spec.whatItIsEn : spec.whatItIsEs;
    const whatItIsFor = isEn ? spec.whatItIsForEn : spec.whatItIsForEs;
    const howToUse = isEn ? spec.howToUseEn : spec.howToUseEs;
    const readOnlyDistinction =
      spec.interactionMode === 'read'
        ? isEn
          ? 'Read-only view (nothing is modified by looking here).'
          : 'Vista de solo lectura (no modifica ningún dato al consultarla).'
        : isEn
        ? 'You can review this safely first; changes only apply when you explicitly edit or save.'
        : 'Puedes consultarlo con tranquilidad; solo cambia si eliges editar o guardar expresamente.';

    return {
      status: 'answered',
      sectionId: spec.id,
      readOnlyDistinction,
      whatItIs,
      whatItIsFor,
      howToUse,
      spokenSummary: `${whatItIs} ${whatItIsFor} ${howToUse}`,
    };
  }

  const label = String(params.focusedControlLabel || '').trim();
  return {
    status: 'answered',
    readOnlyDistinction: isEn ? 'Read-only explanation (button not pressed).' : 'Explicación de solo lectura (no se activó el botón).',
    whatItIs: isEn ? `This control is "${label}".` : `Este control es «${label}».`,
    whatItIsFor: isEn
      ? 'It lets you inspect or adjust this specific part of your current screen.'
      : 'Te permite consultar o ajustar esta parte específica de tu pantalla actual.',
    howToUse: isEn
      ? 'Press it with your mouse or Enter/Space only when you are ready.'
      : 'Púlsalo con el ratón o con Enter/Espacio solo cuando decidas usarlo.',
    spokenSummary: isEn
      ? `This control is "${label}". Press it only when you want to activate that option; I have not pressed it for you.`
      : `Este control es «${label}». Púlsalo solo cuando decidas usarlo; no lo he activado por ti.`,
  };
}

/**
 * Stateful navigation history manager supporting back / cancel / repeat
 * plus clean reset on logout or account/role switch.
 */
export class SemanticNavigationHistory {
  private stack: ExtendedVoiceSection[] = [];
  private scopeKey = '';

  syncScope(scopeKey: string): void {
    if (this.scopeKey !== scopeKey) {
      this.scopeKey = scopeKey;
      this.stack = [];
    }
  }

  push(section: ExtendedVoiceSection): void {
    if (this.stack[this.stack.length - 1] !== section) {
      this.stack.push(section);
    }
  }

  back(): ExtendedVoiceSection | null {
    if (this.stack.length <= 1) return null;
    this.stack.pop();
    return this.stack[this.stack.length - 1] ?? null;
  }

  current(): ExtendedVoiceSection | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  clear(): void {
    this.stack = [];
  }
}

/**
 * Accessible DOM focus helper for keyboard & screen-reader continuity after voice/tour navigation.
 */
export function focusAccessibleSectionTarget(domAnchorId: string): boolean {
  if (typeof document === 'undefined' || !domAnchorId) return false;
  const el = document.getElementById(domAnchorId);
  if (!el) return false;
  if (!el.hasAttribute('tabindex')) {
    el.setAttribute('tabindex', '-1');
  }
  try {
    el.focus({ preventScroll: true });
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return true;
  } catch {
    return false;
  }
}
