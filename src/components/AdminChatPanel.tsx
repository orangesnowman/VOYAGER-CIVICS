import React, { useState, useRef, useEffect } from 'react';
import { 
  Send, 
  Bot, 
  User, 
  Sparkles, 
  ShieldCheck, 
  BarChart3, 
  TrendingUp, 
  Users, 
  DollarSign, 
  Zap, 
  Cpu, 
  HelpCircle, 
  Trash2, 
  MessageSquare,
  Award,
  Globe2,
  Lock,
  ChevronRight,
  BookOpen
} from 'lucide-react';
import { AdminRoleSwitcherBar } from './AdminRoleSwitcherBar';
import { useAdminRoleSim } from '../services/adminRoleSimProvider';

interface AdminChatMessage {
  id: string;
  sender: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: string;
  category?: 'finance' | 'students' | 'teachers' | 'ai_system' | 'strategy' | 'general';
  dataCard?: {
    title: string;
    metrics: { label: string; value: string; trend?: string }[];
  };
}

interface AdminChatPanelProps {
  selectedLang: 'EN' | 'ES';
  onNavigateTab?: (tab: string) => void;
  onAskVoyager?: (text: string) => void;
  isConnected?: boolean;
}

const INITIAL_ADMIN_KNOWLEDGE_MESSAGES: Record<'EN' | 'ES', AdminChatMessage[]> = {
  ES: [
    {
      id: 'admin_welcome_es',
      sender: 'assistant',
      text: '¡Hola! Bienvenido al Canal de Consulta Ejecutiva sobre Administración de USA Voyager. Nota de transparencia: las cifras mostradas en este panel corresponden actualmente a **Datos Simulados de Desarrollo** (no a registros financieros o de producción en vivo). Puedo ayudarte a revisar la arquitectura, flujos y diagnósticos indicando siempre qué datos reales aún no están conectados.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      category: 'general',
      dataCard: {
        title: '📊 RESUMEN DE MÉTRICAS (DATOS SIMULADOS DE DESARROLLO)',
        metrics: [
          { label: 'Ingresos (Simulado)', value: '$18,440 USD', trend: 'Demo Dev' },
          { label: 'Estudiantes (Simulado)', value: '1,248 Alumnos', trend: 'Demo Dev' },
          { label: 'Citas La Profe (Simulado)', value: '38% Conv.', trend: 'Demo Dev' },
          { label: 'Gemini Live (Puck)', value: 'Activo', trend: 'Proxy Servidor' }
        ]
      }
    }
  ],
  EN: [
    {
      id: 'admin_welcome_en',
      sender: 'assistant',
      text: 'Hello! Welcome to the USA Voyager Executive Admin Intelligence Chat. Transparency notice: the metrics displayed in this panel are currently **Development / Simulated Data** (not verified live production records). I can assist you with architecture, diagnostics, and planning while always distinguishing simulated figures from live database telemetry.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      category: 'general',
      dataCard: {
        title: '📊 PLATFORM METRICS SUMMARY (DEVELOPMENT / SIMULATED DATA)',
        metrics: [
          { label: 'Revenue (Simulated)', value: '$18,440 USD', trend: 'Dev Sample' },
          { label: 'Students (Simulated)', value: '1,248 Learners', trend: 'Dev Sample' },
          { label: 'La Profe (Simulated)', value: '38% Conv.', trend: 'Dev Sample' },
          { label: 'Gemini Live (Puck)', value: 'Active', trend: 'Server Proxy' }
        ]
      }
    }
  ]
};

export const AdminChatPanel: React.FC<AdminChatPanelProps> = ({
  selectedLang,
  onNavigateTab,
  onAskVoyager,
  isConnected = false
}) => {
  const isEn = selectedLang === 'EN';
  const [simulatedRole] = useAdminRoleSim();
  const [messages, setMessages] = useState<AdminChatMessage[]>(() => INITIAL_ADMIN_KNOWLEDGE_MESSAGES[selectedLang]);
  const [inputText, setInputText] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  // Executive knowledge prompt presets
  const ADMIN_TOPIC_CHIPS = [
    {
      id: 'revenue',
      labelEn: '💰 Revenue & ARPU Breakdown',
      labelEs: '💰 Desglose de Ingresos y ARPU',
      queryEn: 'Can you give me a full breakdown of revenue by country, active subscription plans, and average revenue per user (ARPU)?',
      queryEs: '¿Puedes darme un desglose completo de ingresos por país, planes de suscripción activos y el ingreso promedio por usuario (ARPU)?'
    },
    {
      id: 'students',
      labelEn: '🎓 Student Civics 128 Retention',
      labelEs: '🎓 Retención y Cívica 128',
      queryEn: 'What are the current student retention metrics, streak averages, and mastery levels for the Civics 128 naturalization questions?',
      queryEs: '¿Cuáles son las métricas actuales de retención de estudiantes, promedio de racha y niveles de dominio en las 128 preguntas de Cívica?'
    },
    {
      id: 'teachers',
      labelEn: '👩‍🏫 La Profe Diagnostics & ROI',
      labelEs: '👩‍🏫 Citas La Profe $29 y Conversión',
      queryEn: 'How are the $29 USD 1-on-1 diagnostic sessions performing, and what is the conversion rate to the $199/mo Teacher VIP package?',
      queryEs: '¿Cómo están rindiendo las citas diagnósticas de $29 USD 1-a-1 con La Profe y cuál es la tasa de conversión al paquete VIP de $199/mes?'
    },
    {
      id: 'ai_engine',
      labelEn: '⚡ Gemini Live API & Voice Engine',
      labelEs: '⚡ Motor IA Gemini Live y Latencia',
      queryEn: 'Explain the technical architecture of the AI voice engine, including Gemini Live Puck voice parameters, latency, and Firestore sync.',
      queryEs: 'Explica la arquitectura técnica del motor de voz IA, incluyendo los parámetros de la voz Puck de Gemini Live, latencia y sincronización con Firestore.'
    },
    {
      id: 'latam_strategy',
      labelEn: '🌎 LATAM Scaling Strategy',
      labelEs: '🌎 Estrategia de Expansión LATAM',
      queryEn: 'What are the recommended top 3 executive strategies to double our student base in Mexico, Colombia, and Costa Rica?',
      queryEs: '¿Cuáles son las 3 principales estrategias ejecutivas recomendadas para duplicar la base de alumnos en México, Colombia y Costa Rica?'
    },
    {
      id: 'security_rules',
      labelEn: '🛡️ Security Rules & Role RBAC',
      labelEs: '🛡️ Reglas de Seguridad y Permisos',
      queryEn: 'How are user roles (Admin, Student, Teacher) and Firestore security rules enforced across the platform?',
      queryEs: '¿Cómo están estructurados los roles de usuario (Admin, Estudiante, Profesor) y las reglas de seguridad de Firestore en la plataforma?'
    }
  ];

  const handleSendMessage = (textToSend?: string) => {
    const rawText = textToSend || inputText;
    if (!rawText.trim()) return;

    const userMsg: AdminChatMessage = {
      id: `admin_msg_${Date.now()}`,
      sender: 'user',
      text: rawText.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMsg]);
    if (!textToSend) setInputText('');
    setIsTyping(true);

    // If live voice is active, also trigger Voyager voice response
    if (onAskVoyager && isConnected) {
      onAskVoyager(`[ADMIN CONSULTANT QUERY: ${rawText.trim()}]`);
    }

    setTimeout(() => {
      const response = generateAdminKnowledgeResponse(rawText, selectedLang, simulatedRole);
      setMessages(prev => [...prev, response]);
      setIsTyping(false);
    }, 800);
  };

  const handleClearChat = () => {
    setMessages([INITIAL_ADMIN_KNOWLEDGE_MESSAGES[selectedLang][0]]);
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-950 text-white h-full overflow-hidden animate-fade-in relative">
      {/* TOP HEADER */}
      <div className="bg-slate-900 border-b border-slate-800 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center font-black text-xl shadow-md">
            👑
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-black text-white uppercase tracking-wider">
                {isEn ? 'ADMIN KNOWLEDGE AI CONSULTANT' : 'CONSULTOR DE CONOCIMIENTO Y ADMINISTRACIÓN'}
              </h2>
              <span className="text-[10px] bg-amber-400/20 text-amber-300 px-2 py-0.5 rounded-full border border-amber-400/30 font-bold uppercase tracking-widest hidden sm:inline-block">
                {isEn ? 'EXECUTIVE ACCESS' : 'ACCESO EJECUTIVO'}
              </span>
            </div>
            <p className="text-xs text-slate-400 font-medium">
              {isEn 
                ? 'Dedicated exclusively to USA Voyager business intelligence, revenue, student metrics & system specs.' 
                : 'Canal dedicado exclusivamente a inteligencia de negocios, ingresos, métricas de alumnos y arquitectura de USA Voyager.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleClearChat}
            className="bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border border-slate-700 cursor-pointer"
            title={isEn ? 'Reset Chat' : 'Reiniciar Chat'}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isEn ? 'Clear Session' : 'Limpiar Chat'}</span>
          </button>
        </div>
      </div>

      {/* MODULAR ROLE SWITCHER BAR */}
      <div className="px-4 pt-3 bg-slate-950 shrink-0">
        <AdminRoleSwitcherBar selectedLang={selectedLang} onNavigateTab={onNavigateTab} />
      </div>

      {/* MESSAGES SCROLL AREA */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin scrollbar-thumb-slate-800 min-h-0">
        {/* EXCLUSIVE ADMIN SCOPE NOTICE */}
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3 flex items-start gap-2.5 text-xs text-amber-200">
          <Lock className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
          <div>
            <span className="font-bold uppercase tracking-wide text-amber-300">
              {isEn ? 'EXCLUSIVE ADMIN DOMAIN SCOPE: ' : 'ALCANCE EXCLUSIVO DEL CANAL DE ADMINISTRACIÓN: '}
            </span>
            <span>
              {isEn 
                ? 'This chat answers questions regarding USA Voyager business economics, student retention, teacher diagnostic ROI, Firestore schemas, and Gemini Live AI voice parameters.' 
                : 'Este chat responde preguntas sobre economía de negocio, retención de alumnos, retorno de citas diagnósticas, esquemas Firestore y parámetros de voz de Gemini Live.'}
            </span>
          </div>
        </div>

        {/* CHAT MESSAGES LIST */}
        {messages.map((msg) => {
          const isUser = msg.sender === 'user';
          return (
            <div
              key={msg.id}
              className={`flex items-start gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'} animate-fade-in`}
            >
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 shadow-none ${
                  isUser
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-gradient-to-br from-[#0D224A] to-blue-900 text-amber-300 border border-amber-400/40'
                }`}
              >
                {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
              </div>

              <div
                className={`max-w-[85%] sm:max-w-[78%] rounded-2xl p-4 text-xs sm:text-sm leading-relaxed shadow-none ${
                  isUser
                    ? 'bg-amber-400 text-slate-950 font-medium rounded-tr-none'
                    : 'bg-slate-900 border border-slate-800 text-slate-100 rounded-tl-none'
                }`}
              >
                <div className="flex items-center justify-between gap-3 mb-1.5 text-[10px] opacity-75 font-mono">
                  <span className="font-bold uppercase tracking-wider">
                    {isUser ? (isEn ? 'Administrator' : 'Administrador') : (isEn ? 'Executive AI Advisor' : 'Asesor IA Ejecutivo')}
                  </span>
                  <span>{msg.timestamp}</span>
                </div>

                <p className="whitespace-pre-line">{msg.text}</p>

                {/* DATA METRICS CARD IF INCLUDED */}
                {msg.dataCard && (
                  <div className="mt-3.5 bg-slate-950/80 border border-amber-400/30 rounded-xl p-3 text-white space-y-2">
                    <div className="text-[11px] font-black uppercase text-amber-300 tracking-wider flex items-center gap-1.5 border-b border-slate-800 pb-1.5">
                      <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
                      <span>{msg.dataCard.title}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {msg.dataCard.metrics.map((m, idx) => (
                        <div key={idx} className="bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                          <span className="text-[10px] font-bold text-slate-400 block uppercase truncate">{m.label}</span>
                          <span className="text-xs font-black text-amber-300 block">{m.value}</span>
                          {m.trend && <span className="text-[9.5px] font-bold text-emerald-400 block">{m.trend}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {isTyping && (
          <div className="flex items-center gap-2 text-amber-300 text-xs font-bold pl-11 animate-pulse">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>{isEn ? 'Consulting Voyager Executive Data Engine...' : 'Consultando Motor de Datos Ejecutivos Voyager...'}</span>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* TOPIC CHIPS SUGGESTIONS */}
      <div className="p-3 bg-slate-900/90 border-t border-slate-800 shrink-0">
        <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1">
          <Sparkles className="w-3 h-3 text-amber-400" />
          <span>{isEn ? 'ADMIN KNOWLEDGE TOPIC SHORTCUTS:' : 'TEMAS RELEVANTES DE ADMINISTRACIÓN:'}</span>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {ADMIN_TOPIC_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => handleSendMessage(isEn ? chip.queryEn : chip.queryEs)}
              className="bg-slate-800 hover:bg-slate-700 hover:border-amber-400/50 text-slate-200 text-xs px-3 py-1.5 rounded-xl border border-slate-700 transition-all font-semibold whitespace-nowrap cursor-pointer flex items-center gap-1 shrink-0"
            >
              <span>{isEn ? chip.labelEn : chip.labelEs}</span>
              <ChevronRight className="w-3 h-3 text-amber-400 opacity-60" />
            </button>
          ))}
        </div>
      </div>

      {/* INPUT FORM */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSendMessage();
        }}
        className="p-3.5 bg-slate-900 border-t border-slate-800 flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={
            isEn
              ? 'Ask anything about revenue, students, teachers, or platform specs...'
              : 'Pregunta sobre ingresos, alumnos, docentes o especificaciones del sistema...'
          }
          className="flex-1 bg-slate-950 border border-slate-800 focus:border-amber-400 text-white rounded-xl px-4 py-2.5 text-xs sm:text-sm outline-none transition-all placeholder:text-slate-500"
        />

        <button
          type="submit"
          disabled={!inputText.trim()}
          className="bg-amber-400 hover:bg-amber-500 disabled:opacity-40 text-slate-950 font-black text-xs sm:text-sm px-5 py-2.5 rounded-xl transition-all flex items-center gap-2 shadow-md cursor-pointer disabled:cursor-not-allowed shrink-0"
        >
          <span>{isEn ? 'Send' : 'Enviar'}</span>
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};

// Knowledge base logic generator
function generateAdminKnowledgeResponse(query: string, lang: 'EN' | 'ES', roleSim: string): AdminChatMessage {
  const q = query.toLowerCase();
  const isEn = lang === 'EN';
  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // Irrelevant or generic subject check
  const isGeneralLanguageQuery = q.includes('how do you say') || q.includes('como se dice') || q.includes('translate') || q.includes('grammar') || q.includes('english lesson');
  if (isGeneralLanguageQuery) {
    return {
      id: `admin_ans_${Date.now()}`,
      sender: 'assistant',
      text: isEn 
        ? '⚠️ Notice: As the USA Voyager Executive Admin Consultant, this chat channel is reserved exclusively for platform administration, business metrics, student diagnostics, and AI architecture. For general English language practice, please switch to the main CHARLA or Student Roadmap section.'
        : '⚠️ Nota: Como Consultor Ejecutivo de Administración de USA Voyager, este canal está reservado exclusivamente para métricas de negocio, administración de la plataforma, diagnósticos de alumnos y arquitectura de IA. Para práctica general de inglés, te sugiero pasar a la sección CHARLA o Ruta de Aprendizaje.',
      timestamp: nowStr,
      category: 'general'
    };
  }

  // Revenue / Finanzas Query
  if (q.includes('ingreso') || q.includes('revenue') || q.includes('arpu') || q.includes('venta') || q.includes('precio') || q.includes('finan')) {
    return {
      id: `admin_ans_${Date.now()}`,
      sender: 'assistant',
      text: isEn
        ? `📈 **REVENUE & ECONOMICS SAMPLE (DEVELOPMENT / SIMULATED DATA):**\n\nLive billing telemetry is not connected to this panel yet. The figures below are **simulated development placeholders** for UI preview only:\n\n• Simulated Monthly Revenue: **$18,440 USD** across 1,248 sample subscribers\n• Simulated ARPU: **$14.77 USD/mo** | Simulated Conversion: **22.4%**\n• Next Operational Step: Connect live Stripe & Firestore aggregation endpoints before making financial decisions.`
        : `📈 **MUESTRA DE INGRESOS Y ECONOMÍA (DATOS SIMULADOS DE DESARROLLO):**\n\nLa telemetría financiera en vivo aún no está conectada a este panel. Las cifras siguientes son **datos simulados de desarrollo** únicamente para vista previa:\n\n• Ingreso Mensual Simulado: **$18,440 USD** en 1,248 suscriptores de muestra\n• ARPU Simulado: **$14.77 USD/mes** | Conversión Simulada: **22.4%**\n• Siguiente Paso Operativo: Conectar agregaciones reales de Stripe y Firestore antes de tomar decisiones financieras.`,
      timestamp: nowStr,
      category: 'finance',
      dataCard: {
        title: isEn ? 'GEOGRAPHIC REVENUE SAMPLE (SIMULATED DATA)' : 'MUESTRA REGIONAL DE INGRESOS (DATOS SIMULADOS)',
        metrics: [
          { label: 'EEUU (Simulado)', value: '$7,749 USD', trend: 'Demo Dev' },
          { label: 'México (Simulado)', value: '$4,428 USD', trend: 'Demo Dev' },
          { label: 'Colombia (Simulado)', value: '$3,321 USD', trend: 'Demo Dev' },
          { label: 'Costa Rica (Simulado)', value: '$1,660 USD', trend: 'Demo Dev' }
        ]
      }
    };
  }

  // Students / Civics 128 Query
  if (q.includes('estudiante') || q.includes('student') || q.includes('cívica') || q.includes('civics') || q.includes('retención') || q.includes('racha')) {
    return {
      id: `admin_ans_${Date.now()}`,
      sender: 'assistant',
      text: isEn
        ? `🎓 **STUDENT & CIVICS SAMPLE (DEVELOPMENT / SIMULATED DATA):**\n\nLive cross-student Firestore aggregation is not wired to this chat widget yet. Values shown below are **simulated development placeholders**:\n\n• Simulated Cohort: **1,248 sample learners**, **73.4%** Civics mastery, **14-day** sample streak\n• Real Data Requirement: Enable live Firestore admin analytics queries (requires GCP IAM datastore access) to inspect real cohort retention.`
        : `🎓 **MUESTRA DE ESTUDIANTES Y CÍVICA (DATOS SIMULADOS DE DESARROLLO):**\n\nLa agregación en vivo de cohortes en Firestore aún no está conectada a este chat. Los valores siguientes son **datos simulados de desarrollo**:\n\n• Cohorte Simulada: **1,248 alumnos de muestra**, **73.4%** dominio cívico, racha de **14 días**\n• Requisito de Datos Reales: Habilitar consultas analíticas reales en Firestore (requiere permiso IAM de datastore en GCP) para medir retención real.`,
      timestamp: nowStr,
      category: 'students',
      dataCard: {
        title: isEn ? 'STUDENT RETENTION SAMPLE (SIMULATED DATA)' : 'MUESTRA DE RETENCIÓN (DATOS SIMULADOS)',
        metrics: [
          { label: 'Alumnos (Simulado)', value: '1,248', trend: 'Demo Dev' },
          { label: 'Cívica (Simulado)', value: '73.4%', trend: 'Demo Dev' },
          { label: 'Racha (Simulado)', value: '14 Días', trend: 'Demo Dev' },
          { label: 'Voz vs Texto', value: '64% / 36%', trend: 'Demo Dev' }
        ]
      }
    };
  }

  // Teacher / La Profe Query
  if (q.includes('docente') || q.includes('profes') || q.includes('teacher') || q.includes('cita') || q.includes('$29') || q.includes('la profe')) {
    return {
      id: `admin_ans_${Date.now()}`,
      sender: 'assistant',
      text: isEn
        ? `👩‍🏫 **TEACHER MODULE SAMPLE (DEVELOPMENT / SIMULATED DATA):**\n\nLive CRM conversion tracking is not yet wired here. The figures below are **simulated development placeholders**:\n\n• Simulated $29 Diagnostic → VIP Conversion: **38%** (2 sample pending slots)\n• Voice Architecture: Exclusive Gemini Live **Puck** voice persona (no browser TTS).`
        : `👩‍🏫 **MUESTRA DEL MÓDULO DOCENTE (DATOS SIMULADOS DE DESARROLLO):**\n\nEl seguimiento de conversión CRM en vivo aún no está conectado aquí. Las cifras siguientes son **datos simulados de desarrollo**:\n\n• Conversión Simulada de Cita $29 a VIP: **38%** (2 citas de muestra)\n• Arquitectura de Voz: Persona exclusiva **Puck** en Gemini Live (sin TTS de navegador).`,
      timestamp: nowStr,
      category: 'teachers',
      dataCard: {
        title: isEn ? 'TEACHER DIAGNOSTICS SAMPLE (SIMULATED DATA)' : 'MUESTRA DOCENTE (DATOS SIMULADOS)',
        metrics: [
          { label: 'Precio Ref.', value: '$29 USD', trend: 'Demo Dev' },
          { label: 'Conv. (Simulada)', value: '38%', trend: 'Demo Dev' },
          { label: 'Citas (Simuladas)', value: '2 Slots', trend: 'Demo Dev' },
          { label: 'Voz Voyager', value: 'Puck Live', trend: 'Configurado' }
        ]
      }
    };
  }

  // AI / System Query
  if (q.includes('gemini') || q.includes('live api') || q.includes('puck') || q.includes('latencia') || q.includes('sistema') || q.includes('firestore') || q.includes('ai')) {
    return {
      id: `admin_ans_${Date.now()}`,
      sender: 'assistant',
      text: isEn
        ? `⚡ **AI SYSTEM ARCHITECTURE STATUS:**\n\n• SDK & Proxy: **@google/genai** via authenticated server-side WebSocket proxy (\`/api/live\`)\n• Exclusive Voice Persona: **Puck** (Gemini Live; browser TTS prohibited)\n• Constitutional Policy Engine: Centralized 6-tier Article 1 compiler (\`src/constitution/\`) enforcing server-side domain & commercial separation\n• Latency Telemetry: Live end-to-end audio latency requires real microphone/audio testing and is not fabricated here.`
        : `⚡ **ESTADO DE ARQUITECTURA DE IA:**\n\n• SDK y Proxy: **@google/genai** mediante proxy WebSocket autenticado en servidor (\`/api/live\`)\n• Voz Exclusiva: **Puck** (Gemini Live; TTS del navegador prohibido)\n• Motor Constitucional: Compilador centralizado de 6 niveles del Artículo 1 (\`src/constitution/\`) con separación comercial verificada en servidor\n• Telemetría de Latencia: La latencia real de audio requiere pruebas empíricas con micrófono en vivo y no se inventa aquí.`,
      timestamp: nowStr,
      category: 'ai_system',
      dataCard: {
        title: isEn ? 'VOICE ENGINE & CONSTITUTIONAL STATUS' : 'MOTOR DE VOZ Y ESTADO CONSTITUCIONAL',
        metrics: [
          { label: 'Voz Exclusiva', value: 'Puck (Live)', trend: 'Sin TTS Navegador' },
          { label: 'Constitución', value: 'Art. 1 v1.0', trend: 'Activa' },
          { label: 'Latencia Real', value: 'Pendiente Test', trend: 'Requiere Audio' },
          { label: 'Seguridad', value: 'Fail-Closed', trend: 'RBAC + Edad' }
        ]
      }
    };
  }

  // Fallback Admin Subject Response
  return {
    id: `admin_ans_${Date.now()}`,
    sender: 'assistant',
    text: isEn
      ? `🏛️ **ADMIN BRIEFING NOTE FOR "${query}" (DEVELOPMENT / SIMULATED CONTEXT):**\n\n• Active View: ${roleSim === 'admin' ? 'Admin Mode' : `Simulated ${roleSim.toUpperCase()} View`}\n• Data Transparency: This local admin chat widget does not yet query live production Firestore tables or Stripe billing records. Ask about system architecture or connect live backend analytics endpoints to inspect real production metrics.`
      : `🏛️ **NOTA ADMINISTRATIVA PARA "${query}" (CONTEXTO DE DESARROLLO / SIMULADO):**\n\n• Vista Activa: ${roleSim === 'admin' ? 'Modo Administrador' : `Vista Simulada de ${roleSim.toUpperCase()}`}\n• Transparencia de Datos: Este chat administrativo local aún no consulta tablas reales de Firestore ni registros reales de Stripe en producción. Conecta los endpoints analíticos en vivo para revisar métricas reales.`,
    timestamp: nowStr,
    category: 'general'
  };
}
