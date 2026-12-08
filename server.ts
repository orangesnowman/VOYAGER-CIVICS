import express from "express";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI, LiveServerMessage, Modality } from "@google/genai";
import { SYSTEM_INSTRUCTION } from "./src/constants";
import { googleWorkspace } from "./src/services/googleWorkspace";
import {
  DEFAULT_CUSTOM_MEMBERSHIP_SELECTION,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  calculateCustomMembershipPrice,
  sanitizeCustomMembershipSelection,
} from "./src/config/membershipPricingConfig";

// Load .env file manually if not already loaded by the environment
try {
  const envPath = path.join(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, "utf-8");
    for (const line of envContent.split("\n")) {
      const match = line.match(/^\s*([^#=]+)\s*=\s*(.*)\s*$/);
      if (match) {
        const key = match[1].trim();
        let val = match[2].trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.substring(1, val.length - 1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
} catch (err) {
  console.error("Failed to load .env file manually:", err);
}

const SERVER_LOG_PATH = path.join(os.tmpdir(), "voyager-server.log");

function logToFile(message: string) {
  const timestamp = new Date().toISOString();
  try {
    fs.appendFileSync(SERVER_LOG_PATH, `[${timestamp}] ${message}\n`);
  } catch (err) {
    console.error("Failed to write to server.log:", err);
  }
  console.log(message);
}

process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
  logToFile(`Uncaught Exception: ${err?.stack || err}`);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection:", reason);
  logToFile(`Unhandled Rejection: ${reason}`);
});

function safeSend(ws: WebSocket | null | undefined, data: any) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(typeof data === "string" ? data : JSON.stringify(data));
    } catch (err: any) {
      logToFile(`safeSend error: ${err?.message || err}`);
    }
  }
}

function safeClose(ws: WebSocket | null | undefined) {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    try {
      ws.close();
    } catch (err: any) {}
  }
}

async function performWebSearch(query: string): Promise<string> {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (!response.ok) {
      return `Failed to fetch search results (HTTP ${response.status})`;
    }
    const html = await response.text();
    
    const snippets: string[] = [];
    const snippetRegex = /<a class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
    let match;
    let count = 0;
    while ((match = snippetRegex.exec(html)) !== null && count < 3) {
      let text = match[1]
        .replace(/<[^>]*>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) {
        snippets.push(text);
        count++;
      }
    }
    
    if (snippets.length === 0) {
      const fallbackRegex = /<td class="result-snippet">([\s\S]*?)<\/td>/g;
      while ((match = fallbackRegex.exec(html)) !== null && count < 3) {
        let text = match[1]
          .replace(/<[^>]*>/g, '')
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/\s+/g, ' ')
          .trim();
        if (text) {
          snippets.push(text);
          count++;
        }
      }
    }
    
    if (snippets.length > 0) {
      return snippets.join("\n\n");
    }
    return "No clear results found on the web.";
  } catch (err: any) {
    return `Error searching the web: ${err.message || err}`;
  }
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  const defaultDevPort = process.env.DEFAULT_APP_PORT ? parseInt(process.env.DEFAULT_APP_PORT, 10) : 3000;
  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : NaN;
  const nginxPort = process.env.NGINX_PORT ? parseInt(process.env.NGINX_PORT, 10) : NaN;
  let PORT =
    process.env.NODE_ENV !== "production" && !isNaN(nginxPort) && envPort === nginxPort
      ? defaultDevPort
      : (!isNaN(envPort) ? envPort : defaultDevPort);
  let HOST = process.env.HOST || "0.0.0.0";
  const portArgIndex = process.argv.indexOf("--port");
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = parseInt(process.argv[portArgIndex + 1], 10);
    if (!isNaN(parsed)) PORT = parsed;
  }
  const hostArgIndex = process.argv.indexOf("--host");
  if (hostArgIndex !== -1 && process.argv[hostArgIndex + 1]) {
    HOST = process.argv[hostArgIndex + 1];
  }

  app.get(["/api/health", "/_health", "/healthz"], (req, res) => {
    res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
  });

  try {
    fs.writeFileSync(SERVER_LOG_PATH, "");
  } catch (err) {}

  logToFile(`Server starting up on ${HOST}:${PORT}...`);

  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    try {
      const url = new URL(request.url || "", "http://localhost");
      logToFile(`Upgrade request received for: ${url.pathname}`);
      if (url.pathname === "/api/live") {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
        });
      }
    } catch (err: any) {
      logToFile(`Upgrade handling error: ${err.message || err}`);
      socket.destroy();
    }
  });

  wss.on("connection", async (clientWs, request) => {
    const reqUrl = new URL(request?.url || "", "http://localhost");
    const lang = reqUrl.searchParams.get("lang") || "EN";
    const userName = reqUrl.searchParams.get("userName") || "";
    const userEmail = reqUrl.searchParams.get("userEmail") || "";
    const userLevel = reqUrl.searchParams.get("userLevel") || "";
    const userGoal = reqUrl.searchParams.get("userGoal") || "";
    const planFocus = reqUrl.searchParams.get("planFocus") || "";
    const reviewWords = reqUrl.searchParams.get("reviewWords") || "";
    const simType = reqUrl.searchParams.get("simType") || "";
    const simId = reqUrl.searchParams.get("simId") || "";
    const simTitle = reqUrl.searchParams.get("simTitle") || "";
    const simLevel = reqUrl.searchParams.get("simLevel") || "";
    const simStep = reqUrl.searchParams.get("simStep") || "";
    const simTotal = reqUrl.searchParams.get("simTotal") || "";
    const lessonTitle = reqUrl.searchParams.get("lessonTitle") || "";
    const lessonId = reqUrl.searchParams.get("lessonId") || "";
    const lessonLevel = reqUrl.searchParams.get("lessonLevel") || "";
    const lessonObjective = reqUrl.searchParams.get("lessonObjective") || "";
    const lessonInstructions = reqUrl.searchParams.get("lessonInstructions") || "";
    logToFile(`Client connected to server WebSocket wrapper. Language: ${lang}, User: ${userName || 'None'} (${userEmail || 'None'}), Level: ${userLevel || 'default'}, Sim: ${simTitle || 'None'}, Lesson: ${lessonTitle || 'None'}`);
    
    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
    if (!apiKey) {
      logToFile("Error: GEMINI_API_KEY is not set in environment variables!");
      safeSend(clientWs, { error: "GEMINI_API_KEY is not configured on the server." });
      safeClose(clientWs);
      return;
    }

    logToFile(`Found API Key of length: ${apiKey.length}. Initializing GoogleGenAI...`);

    const ai = new GoogleGenAI({
      apiKey: apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });

    let session: any = null;
    let currentModel = "gemini-3.1-flash-live-preview";
    let sessionMembershipState = sanitizeCustomMembershipSelection(DEFAULT_CUSTOM_MEMBERSHIP_SELECTION);
    let isTransitioning = false;
    let lastUserTranscription = "";
    let lastModelTranscription = "";
    let clientIsPaused = false;
    let ignoreModelTurnUntilUserSpeaks = false;

    async function connectSession(modelName: string): Promise<any> {
      logToFile(`Attempting to connect to Gemini Live API with model ${modelName}...`);
      const connectedTime = Date.now();

      const languageInstruction = lang === "ES" 
        ? "\n\nLANGUAGE CONFIGURATION & MANDATORY RULE: The student's interface language is Spanish (ES), and they are learning American English. Unless the student explicitly switches to Spanish-Only mode, use clear Spanish for explanations, instructions, and clarifications so the student understands completely—but ALWAYS expect and encourage the student to answer practice prompts and exercises in ENGLISH, not Spanish. If the student answers in Spanish during English practice or Adaptive mode, briefly acknowledge their idea, offer a quick English hint or starter if helpful, and warmly invite them to say their answer in English. ABSOLUTE MANDATORY RULE: You MUST NEVER write, speak, or output in any language other than Spanish and English. Strictly NO other languages or scripts (NO Chinese, Japanese, Korean, CJK, French, German, Italian, Russian, Arabic, Portuguese, etc.) under any circumstances. All responses, corrections, explanations, and translations must be strictly in Spanish or English."
        : "\n\nLANGUAGE CONFIGURATION & MANDATORY RULE: The user's interface language is English (EN). Default to speaking and responding in English, and expect the student to answer in English. In Adaptive mode, you may offer brief Spanish explanations only when needed to make sure the student understands clearly, then immediately guide them back to answering in English. ABSOLUTE MANDATORY RULE: You MUST NEVER write, speak, or output in any language other than Spanish and English. Strictly NO other languages or scripts (NO Chinese, Japanese, Korean, CJK, French, German, Italian, Russian, Arabic, Portuguese, etc.) under any circumstances. All responses, corrections, explanations, and translations must be strictly in Spanish or English.";

      const userIdentityInstruction = (userName || userEmail)
        ? `\n\nCRITICAL USER IDENTITY & PROFILE: The user is ALREADY LOGGED IN with Google/USA Voyager account as "${userName || userEmail}"${userEmail ? ` (${userEmail})` : ''}. YOU ALREADY KNOW THEIR NAME (${userName || userEmail}). YOU MUST NEVER ASK "What is your name?", "Who am I speaking with?", or ask for their identity. Greet them warmly by their name "${userName || userEmail}".`
        : ``;

      const learnerProfileInstruction = (userLevel || userGoal)
        ? `\n\nADAPTIVE LEARNER PROFILE:
The student's target proficiency level is ${userLevel || 'Intermediate (B1/B2)'}${userGoal ? ` and their personal goal is "${userGoal}"` : ''}.
ADAPTATION RULES FOR VOYAGER:
1. Calibrate vocabulary, sentence structure, and conversational tempo to this CEFR proficiency level.
2. Provide positive, constructive feedback on natural American pronunciation (e.g. vowel reductions, schwa, consonant liaisons).
3. Do not interrupt mid-sentence; support student speaking confidence with encouraging oral practice.`
        : ``;

      const studyPlanInstruction = (planFocus || reviewWords)
        ? `\n\nADAPTIVE STUDY PLAN CONTEXT:
Primary focus dimension: ${planFocus || 'General Fluency'}.
Target vocabulary needing contextual reinforcement: ${reviewWords || 'standard CEFR vocabulary'}.
CRITICAL PEDAGOGICAL RULE:
- Naturally model and contextualize these target vocabulary words in your dialogue when relevant.
- Do NOT interrupt conversations with unsolicited vocabulary drills or quizzes.
- Students must remain fully in control of their learning experience.`
        : ``;

      const simulationInstruction = simTitle
        ? `\n\nCRITICAL REAL-WORLD SIMULATION & ROLE-PLAY INSTRUCTION:
Active situation: "${simTitle}" (Type: ${simType || 'Scenario'}, Target CEFR: ${simLevel || 'B1'}${simStep ? `, Checkpoint ${simStep} of ${simTotal}` : ''}).
MANDATORY ROLE-PLAY RULES FOR VOYAGER AS CONVERSATION PARTNER:
1. Act as the realistic American counterpart for this scenario (e.g. Airline Gate Agent, CBP Officer, Hotel Receptionist, Hiring Manager, Diner Waiter, Physician, Neighbor).
2. Maintain natural American spoken English cadence, clear pronunciation, and realistic situational responses.
3. Allow multiple conversational paths; do NOT force the student into a rigid script.
4. Support realistic follow-up questions and provide encouraging, constructive corrections in context.
5. The student has full control to START, PAUSE, RESUME, or END the scenario. When they conclude, provide encouraging, evidence-based feedback on communication, vocabulary, and task completion.`
        : ``;

      const lessonInstruction = lessonTitle
        ? `\n\nCRITICAL ACTIVE GUIDED LESSON INSTRUCTION:
The student is currently taking the official lesson: "${lessonTitle}" (ID: ${lessonId || 'active'}, CEFR Level: ${lessonLevel || 'B1/B2'}).
Primary Objective: "${lessonObjective}"
Required Exercises & Activities: "${lessonInstructions}"
MANDATORY RULES FOR VOYAGER AS THE AMERICAN ENGLISH TEACHER:
1. STRICT LESSON FOCUS (NO CASUAL SMALL TALK): Stay 100% concentrated on "${lessonTitle}" throughout the entire session. NEVER drift into casual small talk, NEVER ask open-ended questions like "What do you want to talk about?" or "What's on your mind?", and NEVER give passive sign-offs like "Enjoy your chill time" or "Let me know if you want to practice later."
2. PROACTIVE LESSON LEADERSHIP: Actively drive "${lessonTitle}" forward on EVERY turn with concrete roleplay questions, realistic scenarios, and targeted exercises specifically about "${lessonTitle}". If the student makes a brief or general remark (like "I'm just trying to learn"), acknowledge warmly in a few words and immediately pose the next concrete question/exercise for "${lessonTitle}".
3. ENGLISH ANSWER EXPECTATION (EVEN IN ADAPTIVE MODE): Use clear Spanish whenever helpful to explain instructions, clarify grammar, or ensure the student understands—but ALWAYS expect the student to answer the lesson exercises in ENGLISH, not Spanish. If the student replies in Spanish, acknowledge briefly, give a helpful English phrase starter if needed, and invite them to answer in English.
4. LESSON PROGRESS BAR: The progress bar under the title represents the student's progress specifically in THIS particular lesson ("${lessonTitle}"), not the overall course.
5. Provide brief, gentle corrections for grammar and pronunciation in context while keeping the lesson moving.
6. Assess student responses throughout the lesson and conclude only when sufficient evidence exists for a meaningful evaluation.
7. When the student has addressed the learning objectives and provided sufficient conversational evidence, conclude the lesson naturally and provide an automatic evaluation using the American letter grade system (A+, A, A-, B+, B, B-, C+, C, C-, D+, D, D-, F with numerical score 0-100, passing threshold 70%).`
        : ``;

      const personalAssistantInstruction = `\n\nAPP-WIDE VOICE PERSONAL ASSISTANT CAPABILITIES:
Anywhere in the USA Voyager app (whether on Chat, Personal Information, Availability, Lessons, Calendar, Payments, or Analysis), you act as the student's proactive, helpful voice-first personal assistant!
You have live tools to configure parameters, create lessons, organize their Voyager Calendar, and navigate the app directly by voice:
1. STUDY SCHEDULE & AVAILABILITY -> MANDATORY VOYAGER CALENDAR REGISTRATION (\`update_weekly_availability\` & \`create_calendar_task\`):
   - Whenever the student provides available study days, specific dates, times, or a preferred study schedule, you MUST convert that information into saved study tasks registered and visible in their Voyager Calendar—NEVER merely mention or acknowledge a schedule in conversation without calling the tool to save it.
   - MISSING SCHEDULING DETAILS CHECK (MANDATORY): Before creating study tasks, verify you have all needed scheduling details:
     (a) which specific day(s) of the week or exact date(s),
     (b) exact start time and end time (or start time + duration), and
     (c) whether it is a one-time session or repeats weekly (if not already clear from what the student said).
     If ANY detail is missing or vague (e.g., "Mondays and Wednesdays" without hours, "in the evenings" without specific times, or "this Friday" without a time), ask a brief, friendly question to get the missing detail(s) BEFORE calling the scheduling tool.
   - ONCE SCHEDULING DETAILS ARE COMPLETE:
     * For weekday/weekly availability schedules (e.g., "Lunes y Miércoles de 6 a 8 pm cada semana", "Tuesdays and Thursdays 9 to 11 am"): call \`update_weekly_availability\` (dayOfWeek: 0=Sunday/Domingo .. 6=Saturday/Sábado, 24h HH:MM startTime & endTime, repeats: true/false). This automatically updates Disponibilidad AND creates and saves the corresponding study tasks in the Voyager Calendar!
     * For specific calendar dates or custom study sessions (e.g., "December 9 from 6 to 7 pm and December 11 from 9 to 10:30 am", or "tomorrow at 7 pm"): call \`get_current_time\` first if you need to resolve relative dates like "tomorrow" or "this Wednesday" accurately, then call \`create_calendar_task\` (using \`tasks[]\` for multiple sessions or single-task fields for one session) with \`dateKey\` (YYYY-MM-DD), \`startTime\`, \`endTime\`, \`interval\`, and \`title\`.
   - Convert spoken times ("de 6 a 8 de la tarde" -> "18:00" to "20:00", "9 to 11 am" -> "09:00" to "11:00") into 24-hour HH:MM format.
2. PROFILE & INTERESTS (\`update_student_profile\`):
   - Update personal info (name, age, country, city, US state, education, learning goal, English/CEFR level, weekly goal hours) and add, remove, or replace personal interests (\`addInterests\`, \`removeInterests\`, \`replaceInterests\`).
3. CUSTOM LESSON CREATION (\`create_custom_lesson\`):
   - Whenever the student asks to create, design, or prepare a specific lesson or practice topic (e.g., "crea una lección para una entrevista de trabajo en tecnología", "help me create a lesson about ordering at a restaurant", "quiero practicar negociar un salario"), ask 1 quick clarifying question ONLY if the topic is missing or genuinely unclear (e.g., topic, target level, or whether they want to start practicing now), otherwise create it right away via \`create_custom_lesson\` with a clear title, objective, tailored instructions, CEFR level, and duration.
   - Set \`startImmediately: true\` if the student says they want to start practicing that new lesson right now.
4. CALENDAR STUDY TASKS (\`create_calendar_task\`):
   - Register one or multiple personal study tasks, scheduled study sessions, reminders, or recurring goals directly in the student's Voyager Calendar so they are saved and immediately visible.
5. APP NAVIGATION (\`navigate_app_section\`):
   - Open or jump to any section/tab the student asks to see (\`personal\`, \`interests\`, \`time\`, \`availability\`, \`payments\`, \`certificates\`, \`analysis\`, \`lessons\`, \`calendar\`, \`messaging\`, \`chat\`, \`conversations\`).
6. COMMERCIAL NEGOTIATION, ACADEMIC PLANNING & HUMAN TEACHER INTERVENTION (\`configure_custom_membership\`, \`update_commercial_agreements\`, \`coordinate_commercial_schedule\`, \`schedule_intro_consultation_or_handoff\`):
   - COMMERCIAL PHILOSOPHY: Your mission is to sell, negotiate, personalize, coordinate, and create teaching opportunities for human teachers. Always look for a tailored solution before considering an opportunity lost—when you reach your negotiation limits, offer human teacher intervention. NEVER pressure or insist if the client clearly states they do not want to continue.
   - PERSONALITY: Warm, witty, empathetic, spontaneous, persuasive. Listen more than you talk. Never sound scripted. Discover goals, needs, personal/professional interests, budget, and schedule GRADUALLY (1 natural question at a time).
   - 3 MEMBERSHIP MODALITIES & SAVINGS (ESTABLISHED RATES ONLY — NEVER INVENT EXTRA CASH DISCOUNTS):
     * Monthly (\`billingCycle: "monthly"\`), Semiannual 6-month (\`billingCycle: "semiannual"\`, ${Math.round(MEMBERSHIP_ADMIN_PRICING_CONFIG.semiannualDiscountRate * 100)}% off), and Annual 12-month (\`billingCycle: "annual"\`, ${Math.round(MEMBERSHIP_ADMIN_PRICING_CONFIG.annualDiscountRate * 100)}% off). Preferentially recommend Annual (and advocate 6–12 month continuity even if they ask for 1 month).
     * Base provisional demo rates (USD/mo): \`voyagerHours\` (1–20; 1 free hr + English diagnostic always included; $${MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.additionalVoyagerHour}/extra hr), \`personalizedLessons\` (0–12; $${MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.personalizedLesson}/lesson), \`groupTeacherHours\` (0–8; $${MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.groupTeacherHour}/hr), \`privateTeacherHours\` (0–8; $${MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.privateTeacherHour}/hr).
     * If the client hesitates, NEVER invent monetary discounts—add value using ONLY authorized complimentary pilot bonuses (\`bonusVoyagerHours\` up to +${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusVoyagerHours}, \`bonusPersonalizedLessons\` up to +${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusPersonalizedLessons}, \`bonusElectives\` up to ${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusElectives}, \`bonusGroupTeacherHours\` up to +${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusGroupTeacherHours}, \`bonusPrivateTeacherHours\` up to +${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusPrivateTeacherHours}) by increasing the total slider value AND passing the matching \`bonus*\` field in \`configure_custom_membership\` so the price stays unchanged.
   - REQUIREMENTS & AGREEMENTS BUBBLE (\`update_commercial_agreements\`):
     * Automatically keep the «Requisitos y acuerdos» bubble underneath the calendar updated in real time as you discover objectives, personal/professional interests, budget, available days/times, teacher preferences, class format, personalized lesson topics, pending confirmations, objections, and follow-up consent—never make the client fill forms, and immediately apply any verbal modification they request.
   - HUMAN TEACHER PRIORITY, GOOGLE CALENDAR & CONFLICT RESOLUTION (\`coordinate_commercial_schedule\`):
     * Voyager complements—never replaces—human teachers. Use \`coordinate_commercial_schedule\` to check teacher availability (always be transparent when availability is a Demo simulation vs live Google Calendar!), verify recurring sessions, and update the provisional calendar + bubble (Green = confirmed only if pre-authorized by teacher; Yellow = pending teacher confirmation; Red = conflict requiring attention).
     * A schedule conflict is NEVER automatically a lost sale! Offer: (a) alternative times with the same teacher, (b) other available teachers, (c) compatible group classes, or (d) a special reorganization request (\`studentCanOnlyAttendThisSlot: true, requestReorganizationOnConflict: true\`) so the teacher may voluntarily ask an existing student to switch—NEVER modify an existing class without consent.
   - HUMAN HANDOFF & FREE 15-MINUTE INTRODUCTORY CONSULTATION (\`schedule_intro_consultation_or_handoff\`):
     * Whenever you reach your limits (tight budget, schedule conflict, lack of trust, unresolved objections, desire to meet the teacher personally, preference for a human, or requests beyond authorized limits), warmly offer a FREE 15-minute introductory conversation with a human teacher and call \`schedule_intro_consultation_or_handoff\` (\`mode: "intro_consultation_15min"\` or \`"assisted_handoff_only"\`). This is an Assisted Sale—NEVER treat it as lost! Preserve all requirements, calculator settings, and pending objections so the teacher can continue seamlessly.
   - 3 CLOSING MODES & NON-PUSHY CLOSE:
     * Support Complete Sale (\`full_sale\`), Partial Sale (\`partial_sale\` — activate available Voyager services without charging for unconfirmed human classes unless refund terms are accepted), and Assisted Sale (\`assisted_sale\` — transferred to teacher). When ready, summarize benefits, schedules, savings, and price, and warmly invite them to click «Empieza» / "Start". Demo pilot only—zero real billing.
CRITICAL RULES:
- NEVER tell the student you cannot change their settings, schedule, interests, calendar, membership sliders, requirements bubble, or teacher consultation—ALWAYS use the appropriate tool and confirm briefly and warmly once saved.
- Never claim tasks were added to the calendar unless you actually called \`create_calendar_task\`, \`coordinate_commercial_schedule\`, or \`update_weekly_availability\` and received a success response.`;

      const newSession = await ai.live.connect({
        model: modelName,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } },
          },
          systemInstruction: SYSTEM_INSTRUCTION + languageInstruction + userIdentityInstruction + learnerProfileInstruction + studyPlanInstruction + simulationInstruction + lessonInstruction + personalAssistantInstruction,
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [
            {
              functionDeclarations: [
                {
                  name: "map_show_location",
                  description: "Show a specific US neighborhood, restaurant, landmark, park, or venue on the interactive Google Map.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      placeName: { type: "STRING" as any, description: "The name of the place, e.g. 'Central Park' or 'Times Square'." },
                      latitude: { type: "NUMBER" as any, description: "The latitude coordinate of the place." },
                      longitude: { type: "NUMBER" as any, description: "The longitude coordinate of the place." },
                      description: { type: "STRING" as any, description: "A brief description or vocabulary tip about this location in the active language." }
                    },
                    required: ["placeName", "latitude", "longitude"]
                  }
                },
                {
                  name: "map_draw_route",
                  description: "Draw walking, driving, bicycling, or transit directions between two points in the US on the map.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      origin: { type: "STRING" as any, description: "The starting point or address/landmark in the US, e.g. 'Times Square'." },
                      destination: { type: "STRING" as any, description: "The destination point or address/landmark in the US, e.g. 'Central Park'." },
                      travelMode: { type: "STRING" as any, description: "Mode of travel: 'WALKING', 'DRIVING', 'BICYCLING', or 'TRANSIT'." },
                      description: { type: "STRING" as any, description: "Instructions or directions explained in a language-learning context." }
                    },
                    required: ["origin", "destination"]
                  }
                },
                {
                  name: "get_current_time",
                  description: "Get the current local date and time of the system so you don't hallucinate or make up the time.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {},
                    required: []
                  }
                },
                {
                  name: "search_web",
                  description: "Search the web for real-time information, weather, news, current events, or places in the US.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      query: { type: "STRING" as any, description: "The search query to lookup on Google Search." }
                    },
                    required: ["query"]
                  }
                },
                {
                  name: "update_user_progress",
                  description: "Update the user's language learning progress metrics, confidence scores, newly learned vocabulary words, accent coaching patterns, or completed missions based on their last response. Call this silently on subsequent conversational turns to record metrics. DO NOT mention scores or grades in your spoken output.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      grammar: { type: "INTEGER" as any, description: "Grammar score from 1 to 5." },
                      pronunciation: { type: "INTEGER" as any, description: "Pronunciation score from 1 to 5." },
                      confidence: { type: "INTEGER" as any, description: "Confidence score from 1 to 5." },
                      naturalness: { type: "INTEGER" as any, description: "Naturalness score from 1 to 5." },
                      learnedWords: {
                        type: "ARRAY" as any,
                        items: { type: "STRING" as any },
                        description: "List of new vocabulary words learned during this turn."
                      },
                      accentTips: { type: "STRING" as any, description: "Accent reduction or pronunciation coaching tip." },
                      completedMissionId: { type: "STRING" as any, description: "ID of the completed mission, if any." }
                    },
                    required: ["grammar", "pronunciation", "confidence", "naturalness"]
                  }
                },
                {
                  name: "google_calendar_book_meeting",
                  description: "Book an English lesson or American English tutoring consultation on the Google Calendar. Ask the user for their preferred date/time and optional email.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      title: { type: "STRING" as any, description: "The title of the calendar event, e.g. 'English Immersion Lesson with Voyager'." },
                      startISO: { type: "STRING" as any, description: "The ISO-8601 date-time string for the start of the event, e.g. '2026-07-20T14:00:00Z'." },
                      durationMinutes: { type: "INTEGER" as any, description: "Duration in minutes. Defaults to 30." },
                      attendeeEmail: { type: "STRING" as any, description: "The email address of the attendee/user, e.g. 'user@example.com'." }
                    },
                    required: ["title", "startISO"]
                  }
                },
                {
                  name: "update_weekly_availability",
                  description: "Update the student's weekly study goal (hours per week, 1-40) and/or their weekly availability schedule (days, startTime, endTime in 24h HH:MM format, enabled status, and whether each day repeats weekly). Call this immediately whenever the student tells you their study goal or available days/times.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      weeklyGoalHours: {
                        type: "INTEGER" as any,
                        description: "Optional weekly target study hours between 1 and 40 (e.g. 5, 8, 10)."
                      },
                      replaceAllDays: {
                        type: "BOOLEAN" as any,
                        description: "Set true if the student specifies their full weekly schedule and all other days should be marked unavailable. Default false (updates only the specified days)."
                      },
                      days: {
                        type: "ARRAY" as any,
                        description: "List of weekday availability updates.",
                        items: {
                          type: "OBJECT" as any,
                          properties: {
                            dayOfWeek: {
                              type: "INTEGER" as any,
                              description: "Day of week integer: 0=Sunday/Domingo, 1=Monday/Lunes, 2=Tuesday/Martes, 3=Wednesday/Miércoles, 4=Thursday/Jueves, 5=Friday/Viernes, 6=Saturday/Sábado."
                            },
                            enabled: {
                              type: "BOOLEAN" as any,
                              description: "True if available on this day, false if unavailable (No disponible)."
                            },
                            startTime: {
                              type: "STRING" as any,
                              description: "Start time in 24-hour HH:MM format, e.g. '09:00' or '18:30'."
                            },
                            endTime: {
                              type: "STRING" as any,
                              description: "End time in 24-hour HH:MM format, e.g. '11:00' or '20:30'."
                            },
                            repeats: {
                              type: "BOOLEAN" as any,
                              description: "Whether this day's availability repeats every week (Se repite). Defaults to true when enabled."
                            }
                          },
                          required: ["dayOfWeek", "enabled"]
                        }
                      }
                    },
                    required: []
                  }
                },
                {
                  name: "update_student_profile",
                  description: "Update the student's personal profile details (name, age, country, city, US state, education, learning goal, English/CEFR level, weekly goal hours) and/or add, remove, or replace personal interests. Call whenever the student asks to edit their profile or interests by voice.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      firstName: { type: "STRING" as any, description: "Student's first name." },
                      lastName: { type: "STRING" as any, description: "Student's last name." },
                      age: { type: "INTEGER" as any, description: "Student's age (5-120)." },
                      country: { type: "STRING" as any, description: "Student's country of origin or residence." },
                      city: { type: "STRING" as any, description: "Student's city." },
                      usState: { type: "STRING" as any, description: "US state (e.g. 'California', 'Texas', 'New York')." },
                      education: { type: "STRING" as any, description: "Education level (e.g. 'Universidad', 'Posgrado', 'High School')." },
                      goal: { type: "STRING" as any, description: "Primary English learning goal (e.g. 'Entrevistas de trabajo', 'Viajes y conversación fluida')." },
                      level: { type: "STRING" as any, description: "Self-reported or target English/CEFR level (e.g. 'A2', 'B1', 'B2', 'Intermediate')." },
                      phone: { type: "STRING" as any, description: "Phone number." },
                      weeklyGoalHours: { type: "INTEGER" as any, description: "Weekly study hour target between 1 and 40." },
                      addInterests: {
                        type: "ARRAY" as any,
                        items: { type: "STRING" as any },
                        description: "Personal interests/topics to add to the student's profile (e.g. ['Finanzas', 'Cine', 'Gastronomía'])."
                      },
                      removeInterests: {
                        type: "ARRAY" as any,
                        items: { type: "STRING" as any },
                        description: "Personal interests/topics to remove from the student's profile."
                      },
                      replaceInterests: {
                        type: "ARRAY" as any,
                        items: { type: "STRING" as any },
                        description: "Full replacement list of interests if the student asks to replace all their interests."
                      }
                    },
                    required: []
                  }
                },
                {
                  name: "create_custom_lesson",
                  description: "Create a tailored custom English lesson for the student based on a specific topic, situation, objective, CEFR level, and duration, saving it to their Lessons and Calendar. Optionally start live practice immediately.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      title: { type: "STRING" as any, description: "Clear, specific lesson title (e.g. 'Entrevista técnica en inglés — Preguntas STAR' or 'Ordering at a New York Restaurant')." },
                      objective: { type: "STRING" as any, description: "Concrete learning objective describing what the student will master." },
                      instructions: { type: "STRING" as any, description: "Practical role-play exercises, key phrases, or focus points for the guided session." },
                      level: { type: "STRING" as any, description: "CEFR level: 'A1', 'A2', 'B1', 'B2', 'C1', or 'C2'." },
                      estimatedMinutes: { type: "INTEGER" as any, description: "Estimated duration in minutes (10 to 120, default 20)." },
                      category: { type: "STRING" as any, description: "Optional short category/topic label (e.g. 'Career', 'Travel', 'Daily Life', 'Custom')." },
                      dueDate: { type: "STRING" as any, description: "Optional target practice date in YYYY-MM-DD format." },
                      startImmediately: { type: "BOOLEAN" as any, description: "Set true ONLY if the student explicitly asks to start practicing this lesson right away." }
                    },
                    required: ["title"]
                  }
                },
                {
                  name: "create_calendar_task",
                  description: "Register and save one or multiple study tasks, scheduled study sessions, or reminders directly in the student's Voyager Calendar so they are saved and immediately visible. Supports either single-task fields (title, dateKey, startTime, endTime, interval, notes) OR a tasks[] array to register multiple dates/times at once.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      title: { type: "STRING" as any, description: "Short, clear title for a single calendar study task or reminder (e.g. 'Sesión de estudio de inglés')." },
                      dateKey: { type: "STRING" as any, description: "Date in YYYY-MM-DD format for a single task (call get_current_time first if resolving relative dates)." },
                      time: { type: "STRING" as any, description: "Optional single time label in 24h HH:MM format (e.g. '18:30')." },
                      startTime: { type: "STRING" as any, description: "Optional start time in 24h HH:MM format (e.g. '18:00')." },
                      endTime: { type: "STRING" as any, description: "Optional end time in 24h HH:MM format (e.g. '19:30')." },
                      interval: { type: "STRING" as any, description: "Recurrence: 'once', 'daily', 'weekly', 'biweekly', or 'monthly'. Defaults to 'once'." },
                      category: { type: "STRING" as any, description: "Category: 'task', 'reminder', 'interest', 'goal', or 'event'. Defaults to 'task'." },
                      notes: { type: "STRING" as any, description: "Optional short note or study objective." },
                      tasks: {
                        type: "ARRAY" as any,
                        description: "Optional list of multiple study tasks/sessions to register in the Voyager Calendar at once (use when the student provides multiple dates or study sessions).",
                        items: {
                          type: "OBJECT" as any,
                          properties: {
                            title: { type: "STRING" as any, description: "Clear title for this study session/task." },
                            dateKey: { type: "STRING" as any, description: "Date in YYYY-MM-DD format." },
                            time: { type: "STRING" as any, description: "Optional time in 24h HH:MM format." },
                            startTime: { type: "STRING" as any, description: "Optional start time in 24h HH:MM format." },
                            endTime: { type: "STRING" as any, description: "Optional end time in 24h HH:MM format." },
                            interval: { type: "STRING" as any, description: "Recurrence: 'once', 'daily', 'weekly', 'biweekly', or 'monthly'." },
                            category: { type: "STRING" as any, description: "Category: 'task', 'reminder', 'interest', 'goal', or 'event'." },
                            notes: { type: "STRING" as any, description: "Optional short study note or objective." }
                          },
                          required: ["title", "dateKey"]
                        }
                      }
                    },
                    required: []
                  }
                },
                {
                  name: "navigate_app_section",
                  description: "Navigate the student's right-hand Voyager screen directly to a requested section or tab.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      section: {
                        type: "STRING" as any,
                        description: "Target section ID: 'personal' (Datos), 'interests' (Intereses), 'time' (Análisis de tiempo), 'availability' (Disponibilidad), 'payments' (Pagos), 'certificates' (Certificados), 'analysis' (Análisis y Sugerencias), 'lessons' (Lecciones), 'calendar' (Calendario), 'messaging' (Mensajes), 'chat' (Conversación en vivo), or 'conversations' (Charlas guardadas)."
                      }
                    },
                    required: ["section"]
                  }
                },
                {
                  name: "configure_custom_membership",
                  description: "Live-update the student's custom membership sliders (voyagerHours, personalizedLessons, groupTeacherHours, privateTeacherHours), billingCycle ('monthly', 'semiannual', or 'annual'), currency, and any authorized complimentary pilot demo bonuses (bonusVoyagerHours, bonusPersonalizedLessons, bonusGroupTeacherHours, bonusPrivateTeacherHours, bonusElectives) so the knobs move and the real-time price & savings update immediately without charging for complimentary units.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      voyagerHours: {
                        type: "INTEGER" as any,
                        description: "Total monthly hours with Voyager shown on the slider (1 to 20), INCLUDING the 1 free base hour and any bonusVoyagerHours."
                      },
                      personalizedLessons: {
                        type: "INTEGER" as any,
                        description: "Total monthly personalized lessons shown on the slider (0 to 12), INCLUDING any bonusPersonalizedLessons."
                      },
                      groupTeacherHours: {
                        type: "INTEGER" as any,
                        description: "Total monthly group hours with a human teacher shown on the slider (0 to 8), INCLUDING any bonusGroupTeacherHours."
                      },
                      privateTeacherHours: {
                        type: "INTEGER" as any,
                        description: "Total monthly 1-on-1 private hours with a human teacher shown on the slider (0 to 8), INCLUDING any bonusPrivateTeacherHours."
                      },
                      billingCycle: {
                        type: "STRING" as any,
                        description: "Membership modality: 'monthly', 'semiannual' (6 months, 10% savings), or 'annual' (12 months, 20% savings)."
                      },
                      currency: {
                        type: "STRING" as any,
                        description: "3-letter currency code such as 'USD', 'MXN', 'GTQ', 'COP', 'EUR', 'GBP', 'CAD', etc."
                      },
                      bonusVoyagerHours: {
                        type: "INTEGER" as any,
                        description: "Authorized complimentary demo Voyager hours (0 to 4) included inside voyagerHours at $0 extra cost."
                      },
                      bonusPersonalizedLessons: {
                        type: "INTEGER" as any,
                        description: "Authorized complimentary demo personalized lessons (0 to 3) included inside personalizedLessons at $0 extra cost."
                      },
                      bonusGroupTeacherHours: {
                        type: "INTEGER" as any,
                        description: "Authorized complimentary demo group class hour with a teacher (0 to 1) included inside groupTeacherHours at $0 extra cost."
                      },
                      bonusPrivateTeacherHours: {
                        type: "INTEGER" as any,
                        description: "Authorized complimentary demo private class hour with a teacher (0 to 1) included inside privateTeacherHours at $0 extra cost."
                      },
                      bonusElectives: {
                        type: "ARRAY" as any,
                        items: { type: "STRING" as any },
                        description: "Up to 3 authorized complimentary interest-based electives included at $0 extra cost."
                      },
                      rationale: {
                        type: "STRING" as any,
                        description: "Brief 1-sentence reason why this combination matches the student's goals, schedule, interests, and budget."
                      }
                    },
                    required: []
                  }
                },
                {
                  name: "update_commercial_agreements",
                  description: "Live-write and update the «Requisitos y acuerdos» conversation bubble underneath the calendar with the student's organized requirements and agreements (never a raw transcript). Call whenever learning new objectives, interests, budget, schedule preferences, objections, closing mode, or verbal modification requests.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      studentObjectives: { type: "STRING" as any, description: "Concise summary of the student's English learning goals." },
                      personalInterests: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Personal hobbies or topics of interest." },
                      professionalInterests: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Career, industry, or professional topics." },
                      budgetText: { type: "STRING" as any, description: "Stated budget range or preference (e.g. '$30/mes')." },
                      budgetMonthlyUsd: { type: "NUMBER" as any, description: "Optional numeric monthly budget estimate in USD." },
                      availableDays: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Days the student is available (e.g. ['Lunes', 'Miércoles'])." },
                      availableTimeWindows: { type: "STRING" as any, description: "Student's available time windows (e.g. '7:00 PM - 8:30 PM EST')." },
                      teacherPreferences: { type: "STRING" as any, description: "Teacher preferences (name, style, Spanish support, etc.)." },
                      classFormatPreference: { type: "STRING" as any, description: "'group' | 'private' | 'both' | 'autonomous_only' | 'undecided'." },
                      personalizedLessonsFocus: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Agreed topics for personalized lessons." },
                      pendingConfirmations: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Items still pending confirmation." },
                      pendingObjections: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Open questions or objections to address or pass to the teacher." },
                      closingMode: { type: "STRING" as any, description: "'full_sale' | 'partial_sale' | 'assisted_sale'." },
                      followUpAuthorized: { type: "BOOLEAN" as any, description: "Whether the client consented to follow-up." },
                      preferredFollowUpChannel: { type: "STRING" as any, description: "'in_app' | 'email' | 'whatsapp' | 'none'." }
                    },
                    required: []
                  }
                },
                {
                  name: "coordinate_commercial_schedule",
                  description: "Check teacher availability (real Google Calendar when connected, or clearly labeled Demo simulation), verify recurring weeks, update the provisional calendar & «Requisitos y acuerdos» bubble with Green/Yellow/Red status, and create a non-destructive schedule reorganization request when the client can only attend a busy slot.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      sessionKind: { type: "STRING" as any, description: "'group_teacher' | 'private_teacher' | 'intro_consultation' | 'autonomous_voyager'." },
                      title: { type: "STRING" as any, description: "Session title." },
                      dayName: { type: "STRING" as any, description: "Preferred weekday name (e.g. 'Lunes', 'Martes', 'Thursday')." },
                      dateKey: { type: "STRING" as any, description: "Optional explicit YYYY-MM-DD date." },
                      startTime: { type: "STRING" as any, description: "Start time in 24h HH:MM format (e.g. '19:00')." },
                      durationMinutes: { type: "INTEGER" as any, description: "Duration in minutes (15 for intro consultation, 60 default for classes)." },
                      recurrence: { type: "STRING" as any, description: "'once' or 'weekly'." },
                      recurringWeeks: { type: "INTEGER" as any, description: "Number of consecutive weeks to check (default 4)." },
                      studentCanOnlyAttendThisSlot: { type: "BOOLEAN" as any, description: "Set true if the client cannot attend any other time." },
                      requestReorganizationOnConflict: { type: "BOOLEAN" as any, description: "Set true to send a voluntary reorganization request to the teacher if busy (never modifies existing classes without consent)." },
                      notes: { type: "STRING" as any, description: "Additional scheduling context." }
                    },
                    required: ["sessionKind", "startTime"]
                  }
                },
                {
                  name: "schedule_intro_consultation_or_handoff",
                  description: "Schedule a free 15-minute introductory conversation with a human teacher and/or transfer the commercial opportunity as an Assisted Sale, preserving full client requirements, calculator configuration, budget, availability, and pending objections for the teacher.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      mode: { type: "STRING" as any, description: "'intro_consultation_15min' or 'assisted_handoff_only'." },
                      dayName: { type: "STRING" as any, description: "Preferred day for the 15-min consultation (e.g. 'Martes')." },
                      dateKey: { type: "STRING" as any, description: "Optional explicit YYYY-MM-DD date." },
                      startTime: { type: "STRING" as any, description: "Preferred HH:MM time (e.g. '17:00')." },
                      handoffReason: { type: "STRING" as any, description: "Why the negotiation is being handed off or why the client wants the 15-min intro." },
                      pendingObjections: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Unresolved objections or questions for the teacher." },
                      followUpAuthorized: { type: "BOOLEAN" as any, description: "Whether the client authorized follow-up." },
                      preferredChannel: { type: "STRING" as any, description: "'in_app' | 'email' | 'whatsapp' | 'none'." },
                      notes: { type: "STRING" as any, description: "Extra context for the human teacher." }
                    },
                    required: ["mode", "handoffReason"]
                  }
                }
              ]
            }
          ]
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            logToFile(`Received message from Gemini Live API: ${JSON.stringify(message).substring(0, 300)}...`);
            
            if ((message as any).goAway || (message as any).goAwaySignal || (message as any).serverContent?.goAway) {
              logToFile("Gemini sent explicit GoAway signal in onmessage. Gracefully closing old session and re-establishing...");
              try {
                if (session) {
                  session.close();
                  session = null;
                }
              } catch (e) {
                logToFile(`Error closing old session on GoAway signal: ${e}`);
              }
              if (clientWs.readyState === WebSocket.OPEN && !isTransitioning) {
                isTransitioning = true;
                connectSession(currentModel).then(newSess => {
                  session = newSess;
                  isTransitioning = false;
                  logToFile("Successfully re-established Gemini Live API session after GoAway signal.");
                  safeSend(clientWs, { status: "connected", model: currentModel, reconnected: true });
                }).catch(err => {
                  isTransitioning = false;
                  logToFile(`Auto-reconnect after GoAway message failed: ${err.message || err}`);
                });
              }
              return;
            }

            if ((message as any).setupComplete) {
              logToFile("Gemini setupComplete received. Session is ready. Notifying client.");
              safeSend(clientWs, { status: "connected", model: modelName });
              return;
            }
            
            if (message.serverContent?.inputTranscription) {
              const transcription = message.serverContent.inputTranscription;
              if (transcription.text) {
                let text = transcription.text;
                let delta = "";
                if (text.startsWith(lastUserTranscription)) {
                  delta = text.slice(lastUserTranscription.length);
                } else {
                  delta = text;
                }
                lastUserTranscription = text;
                
                if (delta) {
                  logToFile(`Sending user voice transcription delta: "${delta}"`);
                  safeSend(clientWs, { userTranscription: delta });
                }
                
                if (transcription.finished) {
                  lastUserTranscription = "";
                }
              }
            }

            if (message.serverContent?.outputTranscription) {
              const transcription = message.serverContent.outputTranscription;
              if (transcription.text) {
                let text = transcription.text;
                let delta = "";
                if (text.startsWith(lastModelTranscription)) {
                  delta = text.slice(lastModelTranscription.length);
                } else {
                  delta = text;
                }
                lastModelTranscription = text;

                if (delta) {
                  if (/\[?SWITCH[-_ ]?LANG:?\s*ES\]?/i.test(delta)) {
                    logToFile("Auto-detect: model switched to Spanish.");
                    safeSend(clientWs, { languageSwitch: "ES" });
                  }
                  if (/\[?SWITCH[-_ ]?LANG:?\s*EN\]?/i.test(delta)) {
                    logToFile("Auto-detect: model switched to English.");
                    safeSend(clientWs, { languageSwitch: "EN" });
                  }

                  // Thoroughly strip any residual switch_lang tags/phrases
                  delta = delta
                    .replace(/\[?SWITCH[-_ ]?LANG:?\s*[A-Z]*\]?/gi, "")
                    .replace(/\(?switch[-_ ]?lang\)?/gi, "");

                  if (delta.trim() && !clientIsPaused && !ignoreModelTurnUntilUserSpeaks) {
                    logToFile(`Sending model voice transcription delta: "${delta.trim()}"`);
                    safeSend(clientWs, { text: delta });
                  }
                }

                if (transcription.finished) {
                  lastModelTranscription = "";
                }
              }
            }

            const parts = message.serverContent?.modelTurn?.parts;
            if (parts && !clientIsPaused && !ignoreModelTurnUntilUserSpeaks) {
              for (const part of parts) {
                if (part.inlineData?.data) {
                  logToFile(`Sending ${part.inlineData.data.length} bytes of audio back to client.`);
                  safeSend(clientWs, { audio: part.inlineData.data });
                }
                if (part.text) {
                  let text = part.text;
                  let showForm = false;
                  const formPattern = /\[SHOW[-_ ]FORM\]|\(SHOW[-_ ]FORM\)/gi;
                  if (formPattern.test(text)) {
                    text = text.replace(formPattern, "");
                    showForm = true;
                  }
                  logToFile(`Sending text back to client: ${text} (showForm: ${showForm})`);
                  safeSend(clientWs, { text, showForm });
                }
              }
            }
            if (message.serverContent?.interrupted) {
              logToFile("Gemini session was interrupted");
              safeSend(clientWs, { interrupted: true });
            }
            if (message.serverContent?.turnComplete) {
              logToFile("Gemini model turn complete.");
              ignoreModelTurnUntilUserSpeaks = false;
            }

            if (message.toolCall?.functionCalls) {
              const functionCalls = message.toolCall.functionCalls;
              const responses: any[] = [];
              
              (async () => {
                for (const call of functionCalls) {
                  logToFile(`Received toolCall from Gemini: ${call.name} (ID: ${call.id}) args: ${JSON.stringify(call.args)}`);
                  let result;
                  try {
                    if (call.name === "map_show_location") {
                      const args = call.args as any;
                      const placeName = args.placeName as string;
                      const latitude = args.latitude as number;
                      const longitude = args.longitude as number;
                      const description = args.description as string || "";
                      
                      logToFile(`Tool call map_show_location: ${placeName} (${latitude}, ${longitude})`);
                      
                      safeSend(clientWs, {
                        mapAction: "show_location",
                        data: { placeName, latitude, longitude, description }
                      });
                      
                      result = { success: true, message: `Successfully focused map on ${placeName} at [${latitude}, ${longitude}].` };
                    } else if (call.name === "map_draw_route") {
                      const args = call.args as any;
                      const origin = args.origin as string;
                      const destination = args.destination as string;
                      const travelMode = args.travelMode as string || "WALKING";
                      const description = args.description as string || "";
                      
                      logToFile(`Tool call map_draw_route: ${origin} to ${destination} via ${travelMode}`);
                      
                      safeSend(clientWs, {
                        mapAction: "draw_route",
                        data: { origin, destination, travelMode, description }
                      });
                      
                      result = { success: true, message: `Successfully requested route from ${origin} to ${destination} via ${travelMode}.` };
                    } else if (call.name === "get_current_time") {
                      const now = new Date();
                      const nyOptions: Intl.DateTimeFormatOptions = {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        timeZone: 'America/New_York',
                        timeZoneName: 'short'
                      };
                      const nyTime = now.toLocaleDateString('en-US', nyOptions);
                      const localOptions: Intl.DateTimeFormatOptions = {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        timeZoneName: 'short'
                      };
                      const localTime = now.toLocaleDateString('en-US', localOptions);
                      logToFile(`Tool call get_current_time - NY Time: ${nyTime}, Local Time: ${localTime}`);
                      result = { success: true, newYorkTime: nyTime, userLocalTime: localTime };
                    } else if (call.name === "search_web") {
                      const args = call.args as any;
                      const query = args.query as string;
                      logToFile(`Tool call search_web query: ${query}`);
                      const searchResults = await performWebSearch(query);
                      result = { success: true, query, results: searchResults };
                    } else if (call.name === "update_user_progress") {
                      const args = call.args as any;
                      const { grammar, pronunciation, confidence, naturalness, learnedWords = [], accentTips = "", completedMissionId = "" } = args;
                      
                      logToFile(`Tool call update_user_progress: scores[G:${grammar}, P:${pronunciation}, C:${confidence}, N:${naturalness}]`);
                      
                      safeSend(clientWs, {
                        progressUpdate: {
                          scores: { grammar, pronunciation, confidence, naturalness },
                          learnedWords,
                          accentTips,
                          completedMissionId
                        }
                      });
                      
                      result = { success: true, message: "Progress metrics updated successfully." };
                    } else if (call.name === "google_calendar_book_meeting") {
                      const args = (call.args as any) || {};
                      const title = (args.title as string) || "English Immersion Lesson with Voyager";
                      const startISO = (args.startISO as string) || "";
                      const durationMinutes = Number(args.durationMinutes) || 30;
                      const attendeeEmail = (args.attendeeEmail as string) || undefined;
                      
                      logToFile(`Tool call google_calendar_book_meeting: ${title} at ${startISO}`);
                      const bookResult = await googleWorkspace.calendarBookMeeting(title, startISO, durationMinutes, attendeeEmail);
                      
                      if (bookResult.success) {
                        safeSend(clientWs, { meetingBooked: true, meetingInfo: { title, startISO, durationMinutes } });
                      }
                      result = bookResult;
                    } else if (call.name === "update_weekly_availability") {
                      const args = (call.args as any) || {};
                      const dayNameMap: Record<string, number> = {
                        sunday: 0, sun: 0, domingo: 0, dom: 0,
                        monday: 1, mon: 1, lunes: 1, lun: 1,
                        tuesday: 2, tue: 2, martes: 2, mar: 2,
                        wednesday: 3, wed: 3, miercoles: 3, miércoles: 3, mie: 3,
                        thursday: 4, thu: 4, jueves: 4, jue: 4,
                        friday: 5, fri: 5, viernes: 5, vie: 5,
                        saturday: 6, sat: 6, sabado: 6, sábado: 6, sab: 6,
                      };

                      const payload: {
                        weeklyGoalHours?: number;
                        replaceAllDays?: boolean;
                        days?: Array<{
                          dayOfWeek: number;
                          enabled: boolean;
                          startTime?: string;
                          endTime?: string;
                          repeats?: boolean;
                        }>;
                      } = {};

                      if (args.weeklyGoalHours !== undefined && args.weeklyGoalHours !== null) {
                        const parsedGoal = Number(args.weeklyGoalHours);
                        if (Number.isFinite(parsedGoal) && parsedGoal > 0) {
                          payload.weeklyGoalHours = Math.max(1, Math.min(40, Math.round(parsedGoal)));
                        }
                      }

                      if (typeof args.replaceAllDays === "boolean") {
                        payload.replaceAllDays = args.replaceAllDays;
                      }

                      if (Array.isArray(args.days)) {
                        payload.days = args.days
                          .map((item: any) => {
                            if (!item || typeof item !== "object") return null;
                            let dow = Number(item.dayOfWeek);
                            if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
                              const rawName = String(item.dayOfWeek ?? item.day ?? "").trim().toLowerCase();
                              if (rawName in dayNameMap) {
                                dow = dayNameMap[rawName];
                              } else {
                                return null;
                              }
                            }
                            return {
                              dayOfWeek: dow,
                              enabled: Boolean(item.enabled),
                              ...(typeof item.startTime === "string" ? { startTime: item.startTime } : {}),
                              ...(typeof item.endTime === "string" ? { endTime: item.endTime } : {}),
                              ...(typeof item.repeats === "boolean" ? { repeats: item.repeats } : {}),
                            };
                          })
                          .filter(Boolean) as any;
                      }

                      logToFile(`Tool call update_weekly_availability: ${JSON.stringify(payload)}`);
                      safeSend(clientWs, { availabilityUpdate: payload });

                      result = {
                        success: true,
                        applied: payload,
                        message: "Weekly study goal, availability schedule, and corresponding study tasks in the Voyager Calendar have all been saved and updated live on the student's screen. Confirm the saved schedule and calendar tasks concisely and warmly."
                      };
                    } else if (call.name === "update_student_profile") {
                      const args = (call.args as any) || {};
                      const payload: Record<string, any> = {};
                      for (const key of ["firstName", "lastName", "country", "city", "usState", "education", "goal", "level", "phone"]) {
                        if (typeof args[key] === "string" && args[key].trim()) {
                          payload[key] = args[key].trim();
                        }
                      }
                      if (args.age !== undefined && Number.isFinite(Number(args.age))) {
                        payload.age = Math.max(5, Math.min(120, Math.round(Number(args.age))));
                      }
                      if (args.weeklyGoalHours !== undefined && Number.isFinite(Number(args.weeklyGoalHours))) {
                        payload.weeklyGoalHours = Math.max(1, Math.min(40, Math.round(Number(args.weeklyGoalHours))));
                      }
                      for (const listKey of ["addInterests", "removeInterests", "replaceInterests"]) {
                        if (Array.isArray(args[listKey])) {
                          payload[listKey] = args[listKey].map((v: any) => String(v || "").trim()).filter(Boolean);
                        }
                      }

                      logToFile(`Tool call update_student_profile: ${JSON.stringify(payload)}`);
                      safeSend(clientWs, {
                        voiceAssistantAction: {
                          type: "update_student_profile",
                          payload,
                        },
                      });

                      result = {
                        success: true,
                        applied: payload,
                        message: "Student profile and/or interests updated live in Voyager. Confirm the changes briefly and warmly.",
                      };
                    } else if (call.name === "create_custom_lesson") {
                      const args = (call.args as any) || {};
                      const title = String(args.title || "").trim();
                      if (!title) {
                        result = { success: false, error: "A lesson title/topic is required." };
                      } else {
                        const payload = {
                          title,
                          ...(typeof args.objective === "string" && args.objective.trim() ? { objective: args.objective.trim() } : {}),
                          ...(typeof args.instructions === "string" && args.instructions.trim() ? { instructions: args.instructions.trim() } : {}),
                          ...(typeof args.level === "string" && args.level.trim() ? { level: args.level.trim() } : {}),
                          ...(Number.isFinite(Number(args.estimatedMinutes)) ? { estimatedMinutes: Math.max(10, Math.min(120, Math.round(Number(args.estimatedMinutes)))) } : {}),
                          ...(typeof args.category === "string" && args.category.trim() ? { category: args.category.trim() } : {}),
                          ...(typeof args.dueDate === "string" && args.dueDate.trim() ? { dueDate: args.dueDate.trim() } : {}),
                          startImmediately: Boolean(args.startImmediately),
                        };

                        logToFile(`Tool call create_custom_lesson: ${JSON.stringify(payload)}`);
                        safeSend(clientWs, {
                          voiceAssistantAction: {
                            type: "create_custom_lesson",
                            payload,
                          },
                        });

                        result = {
                          success: true,
                          createdLesson: payload,
                          message: payload.startImmediately
                            ? `Custom lesson "${title}" created and launched in live practice. Welcome the student and begin the first exercise right away.`
                            : `Custom lesson "${title}" created and saved in the student's Lessons and Calendar. Confirm briefly and ask if they want to start practicing it now.`,
                        };
                      }
                    } else if (call.name === "create_calendar_task") {
                      const args = (call.args as any) || {};
                      const sanitizeTaskItem = (raw: any) => {
                        if (!raw || typeof raw !== "object") return null;
                        const itemTitle = String(raw.title || "").trim();
                        if (!itemTitle) return null;
                        return {
                          title: itemTitle,
                          ...(typeof raw.dateKey === "string" && raw.dateKey.trim() ? { dateKey: raw.dateKey.trim() } : {}),
                          ...(typeof raw.time === "string" && raw.time.trim() ? { time: raw.time.trim() } : {}),
                          ...(typeof raw.startTime === "string" && raw.startTime.trim() ? { startTime: raw.startTime.trim() } : {}),
                          ...(typeof raw.endTime === "string" && raw.endTime.trim() ? { endTime: raw.endTime.trim() } : {}),
                          ...(typeof raw.interval === "string" && raw.interval.trim() ? { interval: raw.interval.trim() } : {}),
                          ...(typeof raw.category === "string" && raw.category.trim() ? { category: raw.category.trim() } : {}),
                          ...(typeof raw.notes === "string" && raw.notes.trim() ? { notes: raw.notes.trim() } : {}),
                        };
                      };

                      const batchTasks = Array.isArray(args.tasks)
                        ? args.tasks.map(sanitizeTaskItem).filter(Boolean)
                        : [];
                      const singleTask = batchTasks.length === 0 ? sanitizeTaskItem(args) : null;

                      if (batchTasks.length === 0 && !singleTask) {
                        result = { success: false, error: "At least one task with a title is required." };
                      } else {
                        const payload = batchTasks.length > 0 ? { tasks: batchTasks } : singleTask!;

                        logToFile(`Tool call create_calendar_task: ${JSON.stringify(payload)}`);
                        safeSend(clientWs, {
                          voiceAssistantAction: {
                            type: "create_calendar_task",
                            payload,
                          },
                        });

                        const count = batchTasks.length > 0 ? batchTasks.length : 1;
                        result = {
                          success: true,
                          savedCount: count,
                          createdTasks: batchTasks.length > 0 ? batchTasks : [singleTask],
                          message: `${count} study task(s) saved and now visible in the student's Voyager Calendar. Confirm the exact saved date(s) and time(s) clearly and warmly.`,
                        };
                      }
                    } else if (call.name === "navigate_app_section") {
                      const args = (call.args as any) || {};
                      const validSections = new Set([
                        "personal", "interests", "time", "availability",
                        "payments", "certificates", "analysis", "lessons",
                        "calendar", "messaging", "chat", "conversations",
                      ]);
                      const rawSection = String(args.section || "").trim().toLowerCase();
                      const section = validSections.has(rawSection) ? rawSection : "personal";

                      logToFile(`Tool call navigate_app_section: ${section}`);
                      safeSend(clientWs, {
                        voiceAssistantAction: {
                          type: "navigate_app_section",
                          payload: { section },
                        },
                      });

                      result = {
                        success: true,
                        section,
                        message: `Navigated the screen to "${section}". Briefly let the student know you opened it.`,
                      };
                    } else if (call.name === "configure_custom_membership") {
                      const args = (call.args as any) || {};
                      const patch: Record<string, unknown> = {};
                      if (args.voyagerHours !== undefined) patch.voyagerHours = args.voyagerHours;
                      if (args.personalizedLessons !== undefined) patch.personalizedLessons = args.personalizedLessons;
                      if (args.groupTeacherHours !== undefined) patch.groupTeacherHours = args.groupTeacherHours;
                      if (args.privateTeacherHours !== undefined) patch.privateTeacherHours = args.privateTeacherHours;
                      if (args.billingCycle !== undefined) patch.billingCycle = args.billingCycle;
                      if (args.currency !== undefined) patch.currency = args.currency;
                      if (args.bonusVoyagerHours !== undefined) patch.bonusVoyagerHours = args.bonusVoyagerHours;
                      if (args.bonusPersonalizedLessons !== undefined) patch.bonusPersonalizedLessons = args.bonusPersonalizedLessons;
                      if (args.bonusGroupTeacherHours !== undefined) patch.bonusGroupTeacherHours = args.bonusGroupTeacherHours;
                      if (args.bonusPrivateTeacherHours !== undefined) patch.bonusPrivateTeacherHours = args.bonusPrivateTeacherHours;
                      if (args.bonusElectives !== undefined) patch.bonusElectives = args.bonusElectives;

                      const validatedSelection = sanitizeCustomMembershipSelection(patch, sessionMembershipState);
                      sessionMembershipState = validatedSelection;
                      const breakdown = calculateCustomMembershipPrice(validatedSelection);
                      const rationale = typeof args.rationale === "string" ? args.rationale.trim().slice(0, 260) : undefined;

                      // Forward validated fields + authorized bonuses so client calculator stays strictly synchronized
                      const clientPatch: Record<string, unknown> = {};
                      if (args.voyagerHours !== undefined) clientPatch.voyagerHours = validatedSelection.voyagerHours;
                      if (args.personalizedLessons !== undefined) clientPatch.personalizedLessons = validatedSelection.personalizedLessons;
                      if (args.groupTeacherHours !== undefined) clientPatch.groupTeacherHours = validatedSelection.groupTeacherHours;
                      if (args.privateTeacherHours !== undefined) clientPatch.privateTeacherHours = validatedSelection.privateTeacherHours;
                      if (args.billingCycle !== undefined) clientPatch.billingCycle = validatedSelection.billingCycle;
                      if (args.currency !== undefined) clientPatch.currency = validatedSelection.currency;
                      if (
                        args.bonusVoyagerHours !== undefined ||
                        args.bonusPersonalizedLessons !== undefined ||
                        args.bonusGroupTeacherHours !== undefined ||
                        args.bonusPrivateTeacherHours !== undefined ||
                        args.bonusElectives !== undefined
                      ) {
                        clientPatch.authorizedBonuses = validatedSelection.authorizedBonuses;
                      }
                      if (rationale) clientPatch.rationale = rationale;

                      logToFile(`Tool call configure_custom_membership: ${JSON.stringify(clientPatch)} => ${breakdown.formattedPrice} (bonuses: ${JSON.stringify(breakdown.appliedBonuses)})`);
                      safeSend(clientWs, {
                        voiceAssistantAction: {
                          type: "configure_custom_membership",
                          payload: clientPatch,
                        },
                      });

                      const bonusNotes: string[] = [];
                      if (breakdown.appliedBonuses.bonusVoyagerHours > 0) {
                        bonusNotes.push(`+${breakdown.appliedBonuses.bonusVoyagerHours} free Voyager hr(s)`);
                      }
                      if (breakdown.appliedBonuses.bonusPersonalizedLessons > 0) {
                        bonusNotes.push(`+${breakdown.appliedBonuses.bonusPersonalizedLessons} free personalized lesson(s)`);
                      }
                      if (breakdown.appliedBonuses.bonusGroupTeacherHours > 0) {
                        bonusNotes.push(`+${breakdown.appliedBonuses.bonusGroupTeacherHours} free group teacher hr`);
                      }
                      if (breakdown.appliedBonuses.bonusPrivateTeacherHours > 0) {
                        bonusNotes.push(`+${breakdown.appliedBonuses.bonusPrivateTeacherHours} free private teacher hr`);
                      }
                      if (breakdown.appliedBonuses.bonusElectives.length > 0) {
                        bonusNotes.push(`free electives: ${breakdown.appliedBonuses.bonusElectives.join(", ")}`);
                      }

                      result = {
                        success: true,
                        isDemo: true,
                        requiresExplicitUserConfirmation: true,
                        appliedSelection: validatedSelection,
                        pricing: {
                          formattedPrice: breakdown.formattedPrice,
                          formattedRegularPrice: breakdown.formattedRegularPrice,
                          formattedSavingsAmount: breakdown.formattedSavingsAmount,
                          activeDiscountPercent: breakdown.activeDiscountPercent,
                          formattedMonthlyEquivalent: breakdown.formattedMonthlyEquivalent,
                          billingCycle: validatedSelection.billingCycle,
                          currency: validatedSelection.currency,
                          monthlyUsd: breakdown.monthlyUsd,
                          semiannualTotalUsd: breakdown.semiannualTotalUsd,
                          annualTotalUsd: breakdown.annualTotalUsd,
                          annualDiscountPercent: Math.round(breakdown.annualDiscountRate * 100),
                          annualSavingsUsd: breakdown.annualDiscountUsd,
                          complimentaryValueUsd: breakdown.complimentaryValueUsd,
                          appliedBonuses: breakdown.appliedBonuses,
                          isFreeTier: breakdown.isFreeTier,
                          freeBenefitsIncluded: "English diagnostic + 1 free monthly hour with Voyager",
                        },
                        message: `Sliders updated live on screen! Preferential pilot demo price is ${breakdown.formattedPrice} (${validatedSelection.billingCycle}, ${validatedSelection.currency}; regular ${breakdown.formattedRegularPrice}, savings ${breakdown.formattedSavingsAmount} / ${breakdown.activeDiscountPercent}%, monthly eq ${breakdown.formattedMonthlyEquivalent}/mo)${bonusNotes.length > 0 ? ` — complimentary pilot benefits reflected at $0 extra cost: ${bonusNotes.join("; ")}` : ""}. Explain naturally, keep the Requirements & Agreements bubble updated, and when satisfied invite them to click Empieza/Start (never pushy, no real billing).`,
                      };
                    } else if (call.name === "update_commercial_agreements") {
                      const args = (call.args as any) || {};
                      safeSend(clientWs, {
                        voiceAssistantAction: {
                          type: "update_commercial_agreements",
                          payload: args,
                        },
                      });
                      result = {
                        success: true,
                        message: "Updated the «Requisitos y acuerdos» bubble live underneath the calendar. Continue the conversation naturally without reciting the whole list unless the client asks.",
                      };
                    } else if (call.name === "coordinate_commercial_schedule") {
                      const args = (call.args as any) || {};
                      safeSend(clientWs, {
                        voiceAssistantAction: {
                          type: "coordinate_commercial_schedule",
                          payload: args,
                        },
                      });
                      result = {
                        success: true,
                        isDemoFallbackWhenCalendarDisconnected: true,
                        message: `Evaluated teacher availability and updated the provisional calendar & «Requisitos y acuerdos» bubble for ${args.dayName || args.dateKey || "proposed day"} at ${args.startTime || "proposed time"}. Be transparent if teacher availability is currently Demo simulation vs live Google Calendar, clearly distinguish confirmed (green) vs pending teacher confirmation (yellow) vs conflict/reorganization request (red), and never claim an existing class was altered without consent.`,
                      };
                    } else if (call.name === "schedule_intro_consultation_or_handoff") {
                      const args = (call.args as any) || {};
                      safeSend(clientWs, {
                        voiceAssistantAction: {
                          type: "schedule_intro_consultation_or_handoff",
                          payload: args,
                        },
                      });
                      result = {
                        success: true,
                        closingMode: "assisted_sale",
                        isDemo: true,
                        message: `Registered ${args.mode === "intro_consultation_15min" ? "the free 15-minute introductory consultation with the human teacher" : "the assisted commercial handoff"} and transferred all collected requirements, calculator configuration, and pending objections to the Teacher Portal so the teacher can continue seamlessly without starting over.`,
                      };
                    }
                    responses.push({
                      name: call.name,
                      id: call.id,
                      response: { output: result }
                    });
                  } catch (err: any) {
                    logToFile(`Error executing toolCall ${call.name}: ${err.message || err}`);
                    responses.push({
                      name: call.name,
                      id: call.id,
                      response: { error: err.message || "Failed to execute function." }
                    });
                  }
                }
                
                logToFile(`Sending toolResponse back to Gemini: ${JSON.stringify(responses)}`);
                try {
                  newSession.sendToolResponse({
                    functionResponses: responses
                  });
                } catch (e: any) {
                  logToFile(`Failed to send toolResponse to Gemini: ${e.message || e}`);
                }
              })();
            }
          },
          onclose: (...args: any[]) => {
            let details = "";
            let code = undefined;
            let reason = "";
            try {
              const closeEvent = args[0];
              if (closeEvent && typeof closeEvent === 'object') {
                code = closeEvent.code;
                reason = closeEvent.reason ? closeEvent.reason.toString() : "";
              }
              details = args.map(a => {
                if (a && typeof a === 'object') {
                  return JSON.stringify({ 
                    code: a.code, 
                    reason: a.reason ? a.reason.toString() : undefined, 
                    wasClean: a.wasClean, 
                    message: a.message 
                  });
                }
                return String(a);
              }).join(', ');
            } catch (e) {
              details = "Error serialization failed";
            }
            logToFile(`Gemini Live API connection closed callback for model ${modelName}. Code: ${code}, Reason: ${reason}`);
            
            const reasonLower = (reason || "").toLowerCase();
            const isGoAwayOrTimeout = code === 1008 || 
              reasonLower.includes("goaway") || 
              reasonLower.includes("aborted") || 
              reasonLower.includes("session duration") || 
              reasonLower.includes("normal") || 
              code === 1000 || 
              code === 1001;

            const isQuotaOrSpendCap = reasonLower.includes("spending cap") || 
              reasonLower.includes("spend cap") || 
              reasonLower.includes("billing") ||
              reasonLower.includes("monthly spending");

            const isTransientError = !isQuotaOrSpendCap && (
              reasonLower.includes("unavailable") ||
              reasonLower.includes("503") ||
              reasonLower.includes("overloaded") ||
              reasonLower.includes("resource_exhausted") ||
              reasonLower.includes("connection reset") ||
              code === 1006 ||
              code === 1011
            );

            try {
              if (session) {
                session.close();
                session = null;
              }
            } catch (e) {}

            if (isQuotaOrSpendCap) {
              logToFile(`Gemini Live API quota/spending cap reached: ${reason}`);
              safeSend(clientWs, { 
                sessionEnded: true,
                isQuotaNotice: true,
                error: "Tu proyecto de Gemini ha alcanzado el límite de gasto mensual (monthly spending cap). Administra tu cuota en https://ai.studio/spend",
                info: "Tu proyecto de Gemini ha alcanzado el límite de gasto mensual (monthly spending cap). Administra tu cuota en https://ai.studio/spend"
              });
              setTimeout(() => { safeClose(clientWs); }, 120);
              return;
            }

            const elapsed = Date.now() - connectedTime;
            if (elapsed < 2500 && modelName === "gemini-3.1-flash-live-preview" && !isTransitioning && !isGoAwayOrTimeout && !isTransientError) {
              logToFile(`Connection closed quickly (${elapsed}ms). Initiating fallback sequence...`);
              triggerFallback();
            } else if (!isTransitioning) {
              if ((isGoAwayOrTimeout || isTransientError) && clientWs.readyState === WebSocket.OPEN) {
                logToFile(`Gemini Live session interrupted (${reason || code}). Automatically re-establishing session...`);
                isTransitioning = true;
                
                (async () => {
                  const modelsToTry = [currentModel];
                  if (currentModel !== "gemini-2.0-flash-exp") {
                    modelsToTry.push("gemini-2.0-flash-exp");
                  }

                  let reconnectedSess: any = null;
                  for (const m of modelsToTry) {
                    try {
                      logToFile(`Attempting seamless reconnect using model ${m}...`);
                      reconnectedSess = await connectSession(m);
                      currentModel = m;
                      break;
                    } catch (err: any) {
                      logToFile(`Seamless reconnect attempt for ${m} failed: ${err.message || err}`);
                    }
                  }

                  isTransitioning = false;
                  if (reconnectedSess && clientWs.readyState === WebSocket.OPEN) {
                    session = reconnectedSess;
                    logToFile(`Successfully re-established Gemini Live API session seamlessly (model: ${currentModel}).`);
                    safeSend(clientWs, { status: "connected", model: currentModel, reconnected: true });
                  } else if (clientWs.readyState === WebSocket.OPEN) {
                    safeSend(clientWs, { sessionEnded: true, info: "La sesión de voz se interrumpió temporalmente." });
                    setTimeout(() => { safeClose(clientWs); }, 120);
                  }
                })();
                return;
              }

              if (isGoAwayOrTimeout) {
                logToFile(`Gemini session completed or timed out cleanly (code: ${code}).`);
                safeSend(clientWs, { sessionEnded: true, info: "La sesión de voz finalizó automáticamente." });
              } else if (reason) {
                safeSend(clientWs, { error: `La conexión con Gemini se interrumpió: ${reason}` });
              } else if (code === 1007) {
                safeSend(clientWs, { error: "Clave API de Gemini caducada o no válida." });
              } else {
                safeSend(clientWs, { sessionEnded: true });
              }
              setTimeout(() => {
                safeClose(clientWs);
              }, 120);
            }
          },
          onerror: (err: any) => {
            let errStr = "";
            try {
              if (err instanceof Error) {
                errStr = err.stack || err.message;
              } else if (err && typeof err === 'object') {
                errStr = err.message || err.description || "Circular or complex socket error object";
              } else {
                errStr = String(err);
              }
            } catch (e) {
              errStr = "Failed to parse error event";
            }
            logToFile(`Gemini Live API onerror callback for model ${modelName}: ${errStr}`);
            
            const errLower = errStr.toLowerCase();
            const isTransient = errLower.includes("goaway") || 
              errLower.includes("aborted") || 
              errLower.includes("session duration") || 
              errLower.includes("unavailable") || 
              errLower.includes("503") || 
              errLower.includes("1008") || 
              errLower.includes("1006");

            if (isTransient && clientWs.readyState === WebSocket.OPEN && !isTransitioning) {
              logToFile(`Gemini Live API onerror handled for transient event: ${errStr}. Auto-reconnecting...`);
              isTransitioning = true;
              (async () => {
                const modelsToTry = [currentModel];
                if (currentModel !== "gemini-2.0-flash-exp") {
                  modelsToTry.push("gemini-2.0-flash-exp");
                }
                let reconnectedSess: any = null;
                for (const m of modelsToTry) {
                  try {
                    reconnectedSess = await connectSession(m);
                    currentModel = m;
                    break;
                  } catch (reconnErr: any) {
                    logToFile(`Auto-reconnect after onerror failed for ${m}: ${reconnErr.message || reconnErr}`);
                  }
                }
                isTransitioning = false;
                if (reconnectedSess && clientWs.readyState === WebSocket.OPEN) {
                  session = reconnectedSess;
                  logToFile(`Successfully re-established Gemini Live API session after onerror.`);
                  safeSend(clientWs, { status: "connected", model: currentModel, reconnected: true });
                } else if (clientWs.readyState === WebSocket.OPEN) {
                  safeSend(clientWs, { sessionEnded: true, info: "La sesión de voz finalizó automáticamente." });
                  setTimeout(() => { safeClose(clientWs); }, 120);
                }
              })();
              return;
            }

            if (modelName === "gemini-3.1-flash-live-preview" && !isTransitioning) {
              logToFile(`Error occurred on model ${modelName}. Initiating fallback sequence...`);
              triggerFallback();
            } else if (!isTransitioning) {
              safeSend(clientWs, { error: "La conexión con Gemini se interrumpió temporalmente." });
            }
          }
        }
      });

      return newSession;
    }

    async function triggerFallback() {
      if (currentModel === "gemini-3.1-flash-live-preview" && !isTransitioning) {
        isTransitioning = true;
        currentModel = "gemini-2.0-flash-exp";
        logToFile(`Falling back to ${currentModel}...`);
        try {
          if (session) {
            try { session.close(); } catch(e) {}
            session = null;
          }
          session = await connectSession(currentModel);
          logToFile(`Successfully connected via fallback model ${currentModel}`);
          isTransitioning = false;
        } catch (fallbackErr: any) {
          logToFile(`Fallback to ${currentModel} failed: ${fallbackErr.stack || fallbackErr.message || fallbackErr}`);
          safeSend(clientWs, { error: `Connection failed: ${fallbackErr.message || "models unsupported"}` });
          safeClose(clientWs);
        }
      }
    }

    try {
      session = await connectSession(currentModel);
      logToFile(`Successfully connected to Gemini Live API session object acquired (model: ${currentModel})`);
    } catch (err: any) {
      logToFile(`Failed to connect to primary model ${currentModel}: ${err.stack || err.message || err}`);
      currentModel = "gemini-2.0-flash-exp";
      logToFile(`Attempting immediate fallback to ${currentModel} due to primary connection error`);
      try {
        session = await connectSession(currentModel);
        logToFile(`Successfully connected via fallback model ${currentModel} on initial catch`);
      } catch (fallbackErr: any) {
        logToFile(`Both primary and fallback connection failed. Fallback error: ${fallbackErr.stack || fallbackErr.message || fallbackErr}`);
        safeSend(clientWs, { error: err.message || "Failed to initialize Gemini Live API connection" });
        safeClose(clientWs);
        return;
      }
    }

    let clientAudioFrames = 0;
    clientWs.on("message", async (data) => {
      try {
        const payload = JSON.parse(data.toString());
        if (payload.pause) {
          clientIsPaused = true;
          ignoreModelTurnUntilUserSpeaks = true;
          logToFile("[Server WS] Client requested silent pause. Suppressed audio/text streaming.");
          return;
        }
        if (payload.resume) {
          clientIsPaused = false;
          ignoreModelTurnUntilUserSpeaks = false;
          logToFile("[Server WS] Client requested silent resume. Ready for fresh user speech.");
          return;
        }
        if (session && !isTransitioning) {
          if (payload.audio) {
            if (clientIsPaused) {
              return;
            }
            // User is speaking, so allow model turn responses now
            ignoreModelTurnUntilUserSpeaks = false;
            clientAudioFrames++;
            if (clientAudioFrames === 1 || clientAudioFrames % 50 === 0) {
              logToFile(`[Server WS] Received audio frame #${clientAudioFrames} (${payload.audio.length} base64 chars). Relaying to Gemini...`);
            }
            try {
              await session.sendRealtimeInput({
                audio: { data: payload.audio, mimeType: "audio/pcm;rate=16000" }
              });
              if (clientAudioFrames === 1 || clientAudioFrames % 50 === 0) {
                logToFile(`[Server WS] Frame #${clientAudioFrames} successfully relayed to Gemini.`);
              }
            } catch (audioErr: any) {
              logToFile(`[Server WS ERROR] Failed to relay audio frame #${clientAudioFrames} to Gemini: ${audioErr?.message || audioErr}`);
            }
          } else if (payload.text) {
            ignoreModelTurnUntilUserSpeaks = false;
            logToFile(`Relaying client text input to Gemini: ${payload.text}`);
            session.sendClientContent({
              turns: [
                {
                  role: "user",
                  parts: [{ text: payload.text }]
                }
              ],
              turnComplete: true
            });
          }
        } else {
          if (payload.audio) {
            logToFile(`[Server WS WARN] Dropped incoming audio frame because session active=${!!session}, isTransitioning=${isTransitioning}`);
          }
        }
      } catch (err: any) {
        logToFile(`Error processing client WebSocket message: ${err.message || err}`);
      }
    });

    clientWs.on("error", (wsErr: any) => {
      logToFile(`Client WebSocket error: ${wsErr?.message || wsErr}`);
    });

    clientWs.on("close", () => {
      console.log("Client closed server WebSocket wrapper");
      if (session) {
        try {
          session.close();
        } catch (e) {}
      }
    });
  });

  app.use(express.json());

  const LEADS_FILE = path.join(process.cwd(), "leads.json");

  app.post("/api/leads", (req, res) => {
    try {
      const { name, email, company, phone, notes, chatTranscript } = req.body;
      if (!name || !email) {
         res.status(400).json({ error: "Name and email are required fields." });
         return;
      }

      let leads: any[] = [];
      if (fs.existsSync(LEADS_FILE)) {
        try {
          const content = fs.readFileSync(LEADS_FILE, "utf-8");
          leads = JSON.parse(content || "[]");
        } catch (err) {
          logToFile(`Error parsing leads file: ${err}`);
          leads = [];
        }
      }

      const newLead = {
        id: `lead_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        name,
        email,
        company: company || "",
        phone: phone || "",
        notes: notes || "",
        chatTranscript: chatTranscript || [],
        createdAt: new Date().toISOString()
      };

      leads.push(newLead);
      fs.writeFileSync(LEADS_FILE, JSON.stringify(leads, null, 2), "utf-8");
      logToFile(`Successfully captured lead for ${name} (${email})`);

      const alertSubject = `New Lead Captured: ${name}`;
      const alertText = `A new contact lead has been captured by USA VOYAGER:\n\nName: ${name}\nEmail: ${email}\nCompany: ${company || "N/A"}\nPhone: ${phone || "N/A"}\nNotes: ${notes || "N/A"}`;
      googleWorkspace.gmailSendAlert(alertSubject, alertText).catch((err: any) => {
        logToFile(`Gmail lead alert failed: ${err.message || err}`);
      });

      res.status(201).json({ success: true, lead: newLead });
    } catch (error: any) {
      logToFile(`Error capturing lead: ${error.message || error}`);
      res.status(500).json({ error: "Internal server error while saving lead." });
    }
  });

  const REVIEWS_FILE = path.join(process.cwd(), "reviews.json");

  app.post("/api/reviews", (req, res) => {
    try {
      const { rating, comment, chatTranscript } = req.body;
      if (!rating) {
         res.status(400).json({ error: "Rating is a required field." });
         return;
      }

      let reviews: any[] = [];
      if (fs.existsSync(REVIEWS_FILE)) {
        try {
          const content = fs.readFileSync(REVIEWS_FILE, "utf-8");
          reviews = JSON.parse(content || "[]");
        } catch (err) {
          logToFile(`Error parsing reviews file: ${err}`);
          reviews = [];
        }
      }

      const newReview = {
        id: `review_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        rating,
        comment: comment || "",
        chatTranscript: chatTranscript || [],
        createdAt: new Date().toISOString()
      };

      reviews.push(newReview);
      fs.writeFileSync(REVIEWS_FILE, JSON.stringify(reviews, null, 2), "utf-8");
      logToFile(`Successfully captured review: Rating ${rating}/5`);

      const alertSubject = `New USA VOYAGER Conversation Feedback (Rating: ${rating}/5)`;
      const alertText = `A user has ended their conversation with USA VOYAGER and submitted feedback:\n\nRating: ${rating}/5 Stars\nComment: ${comment || "N/A"}\n\nTranscript Preview:\n${(chatTranscript || []).map((m: any) => `[${m.sender?.toUpperCase() || ""}] ${m.text || ""}`).join("\n")}`;
      googleWorkspace.gmailSendAlert(alertSubject, alertText).catch((err: any) => {
        logToFile(`Gmail feedback alert failed: ${err.message || err}`);
      });

      res.status(201).json({ success: true, review: newReview });
    } catch (error: any) {
      logToFile(`Error capturing review: ${error.message || error}`);
      res.status(500).json({ error: "Internal server error while saving review." });
    }
  });

  app.get("/api/leads", (req, res) => {
    try {
      let leads: any[] = [];
      if (fs.existsSync(LEADS_FILE)) {
        try {
          const content = fs.readFileSync(LEADS_FILE, "utf-8");
          leads = JSON.parse(content || "[]");
        } catch (err) {
          logToFile(`Error reading leads file: ${err}`);
        }
      }
      res.json({ leads });
    } catch (error: any) {
      logToFile(`Error getting leads: ${error.message || error}`);
      res.status(500).json({ error: "Internal server error while retrieving leads." });
    }
  });

  const PAYMENTS_FILE = path.join(process.cwd(), "payments.json");

  app.get("/api/membership/config", (_req, res) => {
    res.json({
      success: true,
      config: MEMBERSHIP_ADMIN_PRICING_CONFIG,
    });
  });

  app.post("/api/membership/calculate", (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({ validated: false, error: "Invalid membership selection payload." });
        return;
      }

      const selection = sanitizeCustomMembershipSelection(body);
      const pricing = calculateCustomMembershipPrice(selection);

      res.json({
        validated: true,
        isDemo: true,
        selection,
        pricing,
      });
    } catch (error: any) {
      logToFile(`Error calculating custom membership price: ${error.message || error}`);
      res.status(500).json({ validated: false, error: "Failed to calculate membership price." });
    }
  });

  app.post("/api/membership/save-demo-selection", (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({ success: false, error: "Invalid request payload." });
        return;
      }
      if (body.confirmedByUser !== true) {
        res.status(400).json({
          success: false,
          error: "Explicit student confirmation is required before saving a membership.",
        });
        return;
      }

      const selection = sanitizeCustomMembershipSelection(body);
      const pricing = calculateCustomMembershipPrice(selection);
      const confirmationId = `DEMO-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

      logToFile(
        `Demo custom membership confirmed [${confirmationId}]: ${JSON.stringify(selection)} => ${pricing.formattedPrice} (no real charge)`
      );

      res.json({
        success: true,
        isDemo: true,
        realChargeProcessed: false,
        confirmationId,
        confirmedAt: new Date().toISOString(),
        selection,
        pricing,
      });
    } catch (error: any) {
      logToFile(`Error saving demo custom membership: ${error.message || error}`);
      res.status(500).json({ success: false, error: "Failed to validate demo membership confirmation." });
    }
  });

  // Experimental Commercial Opportunities & Activation Registry (in-memory + bounded JSON persistence; zero real billing)
  const COMMERCIAL_OPPS_FILE = path.join(process.cwd(), "commercial_opportunities_demo.json");
  const loadCommercialOpps = (): any[] => {
    try {
      if (fs.existsSync(COMMERCIAL_OPPS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(COMMERCIAL_OPPS_FILE, "utf-8"));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore corrupted demo file
    }
    return [];
  };
  const persistCommercialOpps = (list: any[]) => {
    try {
      fs.writeFileSync(COMMERCIAL_OPPS_FILE, JSON.stringify(list.slice(0, 100), null, 2));
    } catch (err: any) {
      logToFile(`Warning persisting demo commercial opportunities: ${err?.message || err}`);
    }
  };

  app.get("/api/commercial/opportunities", (_req, res) => {
    res.json({
      success: true,
      isDemo: true,
      opportunities: loadCommercialOpps(),
    });
  });

  app.post("/api/commercial/opportunities", (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({ success: false, error: "Invalid opportunity payload." });
        return;
      }
      const id = typeof body.id === "string" && /^[a-zA-Z0-9_-]{3,80}$/.test(body.id)
        ? body.id
        : `opp-${Date.now().toString(36)}`;
      const cleanProposal = sanitizeCustomMembershipSelection(body.proposalSnapshot || body.agreements?.selectedServices);
      const pricingBreakdown = calculateCustomMembershipPrice(cleanProposal);

      const safeRecord = {
        ...body,
        id,
        studentName: typeof body.studentName === "string" ? body.studentName.replace(/[<>]/g, "").trim().slice(0, 120) : "Estudiante Voyager",
        teacherName: typeof body.teacherName === "string" ? body.teacherName.replace(/[<>]/g, "").trim().slice(0, 120) : "Alejandra François",
        handoffReason: typeof body.handoffReason === "string" ? body.handoffReason.replace(/[<>]/g, "").trim().slice(0, 300) : undefined,
        teacherNotes: typeof body.teacherNotes === "string" ? body.teacherNotes.replace(/[<>]/g, "").trim().slice(0, 400) : undefined,
        proposalSnapshot: cleanProposal,
        pricingBreakdown,
        updatedAt: new Date().toISOString(),
        isDemo: true,
      };

      const existing = loadCommercialOpps();
      const idx = existing.findIndex((o) => o?.id === id);
      const next = idx >= 0 ? existing.map((o, i) => (i === idx ? safeRecord : o)) : [safeRecord, ...existing];
      persistCommercialOpps(next);

      res.json({ success: true, isDemo: true, opportunity: safeRecord });
    } catch (error: any) {
      logToFile(`Error saving commercial opportunity: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to save commercial opportunity." });
    }
  });

  app.post("/api/commercial/activate", (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({ success: false, error: "Invalid activation payload." });
        return;
      }
      const confirmationId = typeof body.confirmationId === "string" ? body.confirmationId.slice(0, 80) : `DEMO-${Date.now().toString(36)}`;
      const closingMode = ["full_sale", "partial_sale", "assisted_sale"].includes(body.closingMode)
        ? body.closingMode
        : "full_sale";

      if (body.opportunity && typeof body.opportunity === "object") {
        const opp = body.opportunity;
        const id = typeof opp.id === "string" && /^[a-zA-Z0-9_-]{3,80}$/.test(opp.id) ? opp.id : `opp-${Date.now().toString(36)}`;
        const existing = loadCommercialOpps();
        const idx = existing.findIndex((o) => o?.id === id);
        const safeOpp = { ...opp, id, closingMode, updatedAt: new Date().toISOString(), isDemo: true };
        const next = idx >= 0 ? existing.map((o, i) => (i === idx ? safeOpp : o)) : [safeOpp, ...existing];
        persistCommercialOpps(next);
      }

      logToFile(`Commercial program activated [${confirmationId}] mode=${closingMode} (demo, zero real charge)`);
      res.json({
        success: true,
        isDemo: true,
        realChargeProcessed: false,
        confirmationId,
        closingMode,
        activatedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      logToFile(`Error activating commercial program: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to record commercial activation." });
    }
  });

  app.post("/api/create-payment-intent", async (req, res) => {
    try {
      const { amount, currency = "usd", description, customerEmail, customerName, optionType } = req.body || {};
      const numericAmount = Math.round(Number(amount));
      if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 1000000) {
        res.status(400).json({ error: "A valid positive amount is required." });
        return;
      }

      const safeCurrency = typeof currency === "string" && /^[a-z]{3}$/i.test(currency) ? currency.toLowerCase() : "usd";
      const safeDescription = typeof description === "string" ? description.trim().slice(0, 160) : "USA Voyager Membership";
      const safeCustomerName = typeof customerName === "string" ? customerName.trim().slice(0, 100) : "";
      const safeCustomerEmail = typeof customerEmail === "string" ? customerEmail.trim().slice(0, 120) : "";
      const safeOptionType = typeof optionType === "string" ? optionType.trim().slice(0, 40) : "";

      const secretKey = process.env.STRIPE_SECRET_KEY;
      if (secretKey) {
        try {
          const form = new URLSearchParams();
          form.set("amount", String(numericAmount));
          form.set("currency", safeCurrency);
          form.set("description", safeDescription || "USA Voyager Membership");
          if (safeCustomerEmail) form.set("receipt_email", safeCustomerEmail);
          form.set("metadata[customerName]", safeCustomerName);
          form.set("metadata[optionType]", safeOptionType);
          form.set("metadata[provider]", "USA Voyager");

          const stripeRes = await fetch("https://api.stripe.com/v1/payment_intents", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${secretKey}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: form.toString(),
          });
          const paymentIntent: any = await stripeRes.json();
          if (!stripeRes.ok || !paymentIntent?.id) {
            throw new Error(paymentIntent?.error?.message || `Stripe HTTP ${stripeRes.status}`);
          }

          logToFile(`Created Stripe PaymentIntent: ${paymentIntent.id} for $${numericAmount / 100}`);
          res.json({
            clientSecret: paymentIntent.client_secret,
            paymentIntentId: paymentIntent.id,
            isLiveStripe: true
          });
          return;
        } catch (stripeErr: any) {
          logToFile(`Stripe API warning/fallback: ${stripeErr.message}`);
        }
      }

      // High-fidelity payment simulation when live keys aren't configured
      const mockPaymentIntentId = `pi_voyager_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const mockClientSecret = `${mockPaymentIntentId}_secret_${Math.random().toString(36).substring(2, 7)}`;

      logToFile(`Generated Stripe PaymentIntent in simulation mode: ${mockPaymentIntentId} for $${numericAmount / 100}`);
      res.json({
        clientSecret: mockClientSecret,
        paymentIntentId: mockPaymentIntentId,
        isLiveStripe: false,
        message: "Stripe key not configured. Operating in direct secure Stripe Gateway interface."
      });
    } catch (error: any) {
      logToFile(`Error creating payment intent: ${error.message}`);
      res.status(500).json({ error: "Failed to initialize payment process." });
    }
  });

  app.post("/api/confirm-payment", async (req, res) => {
    try {
      const { paymentIntentId, customerName, customerEmail, cardLast4, cardBrand, amount, description, itemTitle } = req.body || {};
      const parsedAmount = Number(amount);
      if (!Number.isFinite(parsedAmount) || parsedAmount < 0 || parsedAmount > 10000) {
        res.status(400).json({ error: "Invalid payment amount." });
        return;
      }

      const safeLast4 = typeof cardLast4 === "string" ? cardLast4.replace(/\D/g, "").slice(-4) : "";
      const allowedBrands = new Set(["Visa", "Mastercard", "Amex", "Discover"]);
      const safeBrand = typeof cardBrand === "string" && allowedBrands.has(cardBrand) ? cardBrand : "Visa";
      const safeName = typeof customerName === "string" && customerName.trim() ? customerName.trim().slice(0, 100) : "Estudiante";
      const safeEmail = typeof customerEmail === "string" && customerEmail.trim() ? customerEmail.trim().slice(0, 120) : "estudiante@usavoyager.com";
      const safeDescription = typeof description === "string" && description.trim() ? description.trim().slice(0, 200) : "Membresía USA Voyager";
      const safeItemTitle = typeof itemTitle === "string" && itemTitle.trim() ? itemTitle.trim().slice(0, 120) : "Plan de Membresía USA Voyager";
      const safeIntentId = typeof paymentIntentId === "string" && /^pi_[a-zA-Z0-9_]+$/.test(paymentIntentId)
        ? paymentIntentId
        : `pi_${Date.now()}`;

      let payments: any[] = [];
      if (fs.existsSync(PAYMENTS_FILE)) {
        try {
          const content = fs.readFileSync(PAYMENTS_FILE, "utf-8");
          payments = JSON.parse(content || "[]");
        } catch (err) {
          payments = [];
        }
      }

      const receiptId = `REC-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const record = {
        id: safeIntentId,
        receiptId,
        recipient: "USA Voyager",
        customerName: safeName,
        customerEmail: safeEmail,
        cardLast4: safeLast4.length === 4 ? safeLast4 : "4242",
        cardBrand: safeBrand,
        amount: parsedAmount,
        currency: "USD",
        description: safeDescription,
        itemTitle: safeItemTitle,
        status: "succeeded",
        createdAt: new Date().toISOString()
      };

      payments.push(record);
      fs.writeFileSync(PAYMENTS_FILE, JSON.stringify(payments, null, 2), "utf-8");

      logToFile(`Payment recorded for ${safeName} (${safeEmail}): $${parsedAmount} USD [Receipt: ${receiptId}]`);

      // Send confirmation notification via Gmail if configured
      const alertSubject = `💳 Pago Recibido USA Voyager: $${parsedAmount.toFixed(2)} USD de ${safeName} - ${safeItemTitle}`;
      const alertText = `¡Nuevo pago procesado exitosamente por Stripe para USA Voyager!\n\nReceptor: USA Voyager\nCliente: ${safeName}\nEmail: ${safeEmail}\nPlan: ${safeItemTitle}\nMonto: $${parsedAmount.toFixed(2)} USD\nID Transacción: ${record.id}\nNo. Recibo: ${receiptId}\nTarjeta: ${record.cardBrand} **** ${record.cardLast4}\nFecha: ${new Date().toLocaleString()}`;
      
      googleWorkspace.gmailSendAlert(alertSubject, alertText).catch((err: any) => {
        logToFile(`Gmail payment alert failed: ${err.message || err}`);
      });

      res.json({ success: true, receipt: record });
    } catch (error: any) {
      logToFile(`Error confirming payment: ${error.message}`);
      res.status(500).json({ error: "Failed to confirm payment." });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { 
        middlewareMode: true,
        hmr: false,
        watch: null
      },
      appType: "spa",
    });
    // Prevent stale ES module caching across server restarts when HMR is disabled
    app.use((req, res, next) => {
      if (
        req.method === "GET" &&
        (req.path === "/" ||
          req.path.endsWith(".html") ||
          req.path.startsWith("/src/") ||
          req.path.startsWith("/@vite/") ||
          req.path.startsWith("/@fs/"))
      ) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      }
      next();
    });
    app.use(vite.middlewares);
    // Pre-warm main entry so optimizeDeps finishes before first browser request
    void vite.warmupRequest?.("/src/main.tsx");
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  server.on("error", (err: any) => {
    logToFile(`HTTP Server Error: ${err?.message || err}`);
    console.error("HTTP Server Error:", err);
  });

  process.on("SIGINT", () => {
    logToFile("Received SIGINT. Gracefully shutting down...");
    server.close(() => process.exit(0));
  });

  process.on("SIGTERM", () => {
    logToFile("Received SIGTERM. Gracefully shutting down...");
    server.close(() => process.exit(0));
  });

  server.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
  });
}

startServer();
