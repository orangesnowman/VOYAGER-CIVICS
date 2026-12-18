import express from "express";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { WebSocketServer, WebSocket } from "ws";
import { ActivityHandling, EndSensitivity, GoogleGenAI, LiveServerMessage, Modality } from "@google/genai";
import { googleWorkspace } from "./src/services/googleWorkspace";
import { resolveServerCallerAuthority } from "./server/security/ageAuthority";
import { sanitizeVerifiedName } from "./src/services/userIdentityService";
import {
  DISCOVER_VOYAGER_BASELINE,
  compileSystemPrompt,
  evaluateDiscoverVoyagerEntitlements,
  isToolAuthorizedForSession,
  isValidContextDomain,
  isValidConversationMode,
  resolveServiceBasedEntitlements,
  type CompiledSessionPolicy,
  type ContextDomain,
  type ConversationMode,
  type FeedbackLevel,
  type UiLanguage,
  type VoiceSpeed,
} from "./src/constitution/index";
import { serverCommercialWorkflowStore } from "./server/security/commercialWorkflowStore";
import {
  DEFAULT_CUSTOM_MEMBERSHIP_SELECTION,
  DISCOVER_VOYAGER_DEFAULT_SELECTION,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  calculateCustomMembershipPrice,
  sanitizeCustomMembershipSelection,
} from "./src/config/membershipPricingConfig";
import {
  type AuthenticatedCaller,
  attachOptionalAuth,
  authorizeServerSuperAdminRoleSwitch,
  consumeWsTicket,
  getClientIp,
  isAllowedRequestOrigin,
  issueWsTicket,
  requireAuth,
  requireRole,
} from "./server/security/auth";
import {
  acquireWsSlot,
  checkSlidingRateLimit,
  createRateLimiter,
  getServerMonthlyUsage,
  isServerNonBillablePrompt,
  logSecurityEvent,
  recordServerUsageSeconds,
  releaseWsSlot,
  setServerMonthlyAllowance,
} from "./server/security/rateLimiter";
import {
  evaluateThirdPartyApprovalGate,
  findPaymentIntentByIdempotencyKey,
  getServerPaymentIntent,
  hasProcessedStripeWebhookEvent,
  isSimulatedPaymentsAllowed,
  markServerPaymentIntentStatus,
  markStripeWebhookEventProcessed,
  recordServerPaymentIntent,
  resolveAuthoritativePaymentAmount,
  verifyStripeWebhookSignature,
} from "./server/security/paymentGuard";
import {
  hashIdentifierForLog,
  logToFile,
} from "./server/security/serverLogger";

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

// Bounded, rotating, PII/transcript-free server logger is imported from ./server/security/serverLogger.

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
  app.set("trust proxy", 1);

  // Baseline security response headers (iframe-compatible for AI Studio preview)
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), geolocation=()");
    if (req.secure || req.headers["x-forwarded-proto"] === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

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

  // Preserve existing logs across restarts; bounded rotation in serverLogger enforces size caps.
  logToFile(`Server starting up on ${HOST}:${PORT}...`);

  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  server.on("upgrade", (request, socket, head) => {
    try {
      const url = new URL(request.url || "", "http://localhost");
      logToFile(`Upgrade request received for: ${url.pathname}`);
      if (url.pathname === "/api/live") {
        const ip = getClientIp(request);
        const ticket = url.searchParams.get("ticket");
        const verified = consumeWsTicket(ticket, ip);

        if (!verified) {
          logSecurityEvent("WS_AUTH_REJECTED", { path: url.pathname, ip });
          socket.write(
            "HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n" +
              JSON.stringify({ error: "Valid authenticated session ticket required.", code: "WS_AUTH_REQUIRED" })
          );
          socket.destroy();
          return;
        }

        const principalKey = verified.caller.isGuest
          ? `guest:${ip}`
          : `uid:${verified.caller.uid}`;
        const maxConcurrent = verified.caller.isGuest ? 1 : verified.caller.isAdmin ? 4 : 2;

        if (!acquireWsSlot(principalKey, maxConcurrent)) {
          logSecurityEvent("WS_CONCURRENCY_EXCEEDED", {
            principalKey,
            role: verified.caller.role,
          });
          socket.write(
            "HTTP/1.1 429 Too Many Requests\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n" +
              JSON.stringify({ error: "Too many concurrent live voice connections.", code: "WS_CONCURRENCY_LIMIT" })
          );
          socket.destroy();
          return;
        }

        (request as any).__voyagerWsAuth = {
          caller: verified.caller,
          isNonBillableOnboarding: verified.isNonBillableOnboarding,
          principalKey,
          ip,
        };

        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
        });
      } else {
        socket.destroy();
      }
    } catch (err: any) {
      logToFile(`Upgrade handling error: ${err.message || err}`);
      socket.destroy();
    }
  });

  wss.on("connection", async (clientWs, request) => {
    const wsAuth = (request as any).__voyagerWsAuth as
      | { caller: AuthenticatedCaller; isNonBillableOnboarding: boolean; principalKey: string; ip: string }
      | undefined;

    if (!wsAuth || !wsAuth.caller) {
      safeSend(clientWs, { error: "Unauthorized WebSocket connection." });
      safeClose(clientWs);
      return;
    }

    const { caller, isNonBillableOnboarding, principalKey } = wsAuth;
    let slotReleased = false;
    const releaseSlotOnce = () => {
      if (!slotReleased) {
        slotReleased = true;
        releaseWsSlot(principalKey);
      }
    };

    const reqUrl = new URL(request?.url || "", "http://localhost");
    const initialLang: UiLanguage = reqUrl.searchParams.get("lang") === "ES" ? "ES" : "EN";
    const sanitizeParam = (v: string | null, maxLen = 200) =>
      String(v || "").replace(/[\r\n\0]/g, " ").trim().slice(0, maxLen);

    const isCleanProfileDemo = reqUrl.searchParams.get("cleanProfileDemo") === "1";

    // Identity comes strictly from verified server ticket & authenticated profile.
    // Guest sessions NEVER accept an untrusted URL userName (prevents cached/cross-user name leakage).
    let sessionUserName: string | null = caller.isGuest
      ? null
      : (sanitizeVerifiedName(reqUrl.searchParams.get("userName")) || sanitizeVerifiedName(caller.name));
    if (isCleanProfileDemo) {
      sessionUserName = null;
    }
    const userEmail = caller.isGuest ? "" : caller.email;
    let sessionUserLevel = isCleanProfileDemo ? "" : sanitizeParam(reqUrl.searchParams.get("userLevel"), 40);
    let sessionUserGoal = isCleanProfileDemo ? "" : sanitizeParam(reqUrl.searchParams.get("userGoal"), 160);
    const planFocus = isCleanProfileDemo ? "" : sanitizeParam(reqUrl.searchParams.get("planFocus"), 80);
    const reviewWords = isCleanProfileDemo ? "" : sanitizeParam(reqUrl.searchParams.get("reviewWords"), 240);
    const simType = isCleanProfileDemo ? "" : sanitizeParam(reqUrl.searchParams.get("simType"), 60);
    const simId = isCleanProfileDemo ? "" : sanitizeParam(reqUrl.searchParams.get("simId"), 80);
    const simTitle = isCleanProfileDemo ? "" : sanitizeParam(reqUrl.searchParams.get("simTitle"), 120);
    const simLevel = sanitizeParam(reqUrl.searchParams.get("simLevel"), 40);
    const simStep = sanitizeParam(reqUrl.searchParams.get("simStep"), 20);
    const simTotal = sanitizeParam(reqUrl.searchParams.get("simTotal"), 20);
    const rawActiveTab = sanitizeParam(reqUrl.searchParams.get("activeTab"), 60) || "home";
    const isInitialChatTab = rawActiveTab === "chat";
    let sessionLessonTitle: string | null = isInitialChatTab
      ? sanitizeParam(reqUrl.searchParams.get("lessonTitle"), 140) || null
      : null;
    let sessionLessonId: string | null = isInitialChatTab
      ? sanitizeParam(reqUrl.searchParams.get("lessonId"), 80) || null
      : null;
    let sessionLessonLevel: string | null = isInitialChatTab
      ? sanitizeParam(reqUrl.searchParams.get("lessonLevel"), 40) || null
      : null;
    let sessionLessonObjective: string | null = isInitialChatTab
      ? sanitizeParam(reqUrl.searchParams.get("lessonObjective"), 240) || null
      : null;
    let sessionLessonInstructions: string | null = isInitialChatTab
      ? sanitizeParam(reqUrl.searchParams.get("lessonInstructions"), 400) || null
      : null;

    const rawDomainParam = sanitizeParam(reqUrl.searchParams.get("domain"), 40);
    const rawModeParam = sanitizeParam(reqUrl.searchParams.get("mode"), 40);
    const rawSpeedParam = sanitizeParam(reqUrl.searchParams.get("voiceSpeed"), 20);
    const rawFeedbackParam = sanitizeParam(reqUrl.searchParams.get("feedbackLevel"), 20);
    const rawClientAge = Number(reqUrl.searchParams.get("userAge"));
    const initialClientAgeHint =
      Number.isFinite(rawClientAge) && rawClientAge > 0 && rawClientAge <= 120
        ? Math.floor(rawClientAge)
        : null;
    const initialAcademicTone = reqUrl.searchParams.get("academicTone") === "1";

    const isUnauthenticatedGuest = caller.uid.startsWith("guest_") || !caller.email;
    let sessionLang: UiLanguage = isUnauthenticatedGuest && rawActiveTab === "home" ? "ES" : initialLang;
    let sessionRequestedDomain: ContextDomain =
      rawActiveTab === "home" && rawDomainParam === "GUIDED_LESSON"
        ? "EDUCATION_CHAT"
        : isValidContextDomain(rawDomainParam)
          ? rawDomainParam
          : sessionLessonTitle
            ? "GUIDED_LESSON"
            : simTitle && rawActiveTab === "simulations"
              ? "ROLEPLAY_SIM"
              : "EDUCATION_CHAT";
    let sessionConversationMode: ConversationMode =
      isUnauthenticatedGuest && rawActiveTab === "home"
        ? "SPANISH"
        : isValidConversationMode(rawModeParam)
          ? rawModeParam
          : "ADAPTIVE";
    let sessionVoiceSpeed: VoiceSpeed =
      rawSpeedParam === "slow" || rawSpeedParam === "fast" ? rawSpeedParam : "normal";
    let sessionFeedbackLevel: FeedbackLevel =
      rawFeedbackParam === "gentle" || rawFeedbackParam === "detailed"
        ? rawFeedbackParam
        : "balanced";
    let sessionClientAgeHint: number | null = isCleanProfileDemo ? null : initialClientAgeHint;
    let pendingProposedOnboardingAge: number | null = null;
    let confirmedOnboardingAge: number | null = isCleanProfileDemo ? null : initialClientAgeHint;
    let confirmedOnboardingWeeklyHours: number | null = null;
    let pendingProposedScheduleDays: Array<{ dayOfWeek: number; enabled: boolean; startTime: string; endTime: string }> | null = null;
    let sessionAcademicTone: boolean = isCleanProfileDemo ? false : initialAcademicTone;
    let sessionActiveTab: string | null = rawActiveTab;
    let sessionCustomContextSummary: string | null = null;

    // Resolve server-authoritative age & commercial eligibility (fail-closed).
    // In Clean Profile Demo mode, start with a blank slate (verifiedAge: null) so prior profile age does not leak into the demo.
    const rawCallerAuthority = await resolveServerCallerAuthority(caller);
    const callerAuthority = isCleanProfileDemo
      ? { ...rawCallerAuthority, verifiedAge: null }
      : rawCallerAuthority;

    logToFile(
      `Client connected to server WebSocket wrapper. Role: ${caller.role}, Acct: ${hashIdentifierForLog(caller.uid)}, Language: ${sessionLang}, ActiveTab: ${sessionActiveTab}, RequestedDomain: ${sessionRequestedDomain}, CommercialEligible: ${callerAuthority.commercialEligible}, HasLesson: ${Boolean(sessionLessonTitle)}`
    );

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      logToFile("Error: GEMINI_API_KEY is not set in environment variables!");
      safeSend(clientWs, { error: "GEMINI_API_KEY is not configured on the server." });
      releaseSlotOnce();
      safeClose(clientWs);
      return;
    }

    logToFile("Initializing GoogleGenAI for authenticated live session...");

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
    let hasCompletedInitialSetup = false;
    let pendingTextsDuringTransition: string[] = [];
    let lastUserTranscription = "";
    let lastModelTranscription = "";
    let clientIsPaused = false;
    let ignoreModelTurnUntilUserSpeaks = false;

    const buildSessionPolicy = (): CompiledSessionPolicy => {
      const studyPlanParts: string[] = [];
      if (planFocus) studyPlanParts.push(`Primary focus dimension: ${planFocus}`);
      if (reviewWords) studyPlanParts.push(`Target vocabulary for natural modeling (never interrupt with unsolicited drills): ${reviewWords}`);

      const activeLessonPromptParts: string[] = [];
      if (sessionLessonTitle && sessionActiveTab === "chat") {
        activeLessonPromptParts.push(`Lesson ID: ${sessionLessonId || "active"}, CEFR Level: ${sessionLessonLevel || "B1/B2"}`);
        if (sessionLessonObjective) activeLessonPromptParts.push(`Objective: ${sessionLessonObjective}`);
        if (sessionLessonInstructions) activeLessonPromptParts.push(`Exercises: ${sessionLessonInstructions}`);
        activeLessonPromptParts.push(
          "Stay focused on this guided lesson, actively drive exercises forward, expect English answers during practice, and conclude with a constructive spoken American letter grade (A+ to F, 0-100, passing 70%) explaining strengths, areas to improve, and next steps."
        );
      }

      const activeRoleplayPromptParts: string[] = [];
      if (simTitle) {
        activeRoleplayPromptParts.push(
          `Scenario Type: ${simType || "Scenario"}, Target CEFR: ${simLevel || "B1"}${simStep ? `, Checkpoint ${simStep} of ${simTotal}` : ""}`
        );
        activeRoleplayPromptParts.push(
          "Act as the realistic American English counterpart while preserving your single Voyager identity and Puck voice. Allow multiple natural conversational paths and deliver constructive spoken feedback when the scenario finishes."
        );
      }

      const operationalToolsGuidance = [
        "AUTHORIZED PERSONAL ASSISTANT TOOL RULES:",
        "1. Study Schedule & Voyager Calendar (update_weekly_availability & create_calendar_task): Verify specific day(s)/date(s), start & end time (24h HH:MM), and recurrence before calling the tool. Call get_current_time first for relative dates.",
        "2. Profile & Interests (update_student_profile): Update personal info and interests directly when requested. Support progressive personalization naturally during CHARLA (with the user's permission, never during onboarding): you may gently refine broad interests into specifics over time (e.g., Deportes -> Fútbol -> equipo favorito; Música -> Rock -> artista favorito; Tecnología -> Inteligencia artificial; Arte -> Fotografía) to tailor English lessons, vocabulary, conversations, and exercises.",
        "3. Welcome Questionnaire in CHARLA (propose_welcome_questionnaire_answer): When guiding the user through the Welcome Questionnaire inside CHARLA, NEVER record or guess their name from voice—politely ask them to type their name in the chat card so it is captured accurately. Enforce mandatory age-based profile rules: 12 or younger auto-assigns Student (ESTUDIO) and skips profile selection directly to «¿En qué nivel estás?» (Primaria or Secundaria ONLY — NEVER mention Universidad for ages 15 and younger); 13–17 allows ONLY Student (ESTUDIO) and Traveler (VIAJANTE); 18+ allows Student (ESTUDIO), Professional (PROFESSIONAL), Traveler (VIAJANTE), and Teacher (DOCENTES). After EVERY choice the student makes, ALWAYS confirm their choice aloud in Voyager's voice before asking the next question. ALWAYS wait for explicit user approval before registering into their Datos profile.",
        "4. Custom Lesson Creation (create_custom_lesson): Create tailored lessons on request; set startImmediately=true only when explicitly asked.",
        "5. App Navigation (navigate_app_section): Open any requested section cleanly.",
      ];

      // Pre-compile to inspect whether commercial CRM tools are strictly authorized
      const draftPolicy = compileSystemPrompt({
        caller: callerAuthority,
        requestedDomain: sessionRequestedDomain,
        conversationMode: sessionConversationMode,
        selectedLang: sessionLang,
        voiceSpeed: sessionVoiceSpeed,
        feedbackLevel: sessionFeedbackLevel,
        learner: {
          displayName: sessionUserName,
          cefrLevel: (sessionActiveTab === "chat" ? sessionLessonLevel : null) || simLevel || sessionUserLevel || null,
          clientAgeHint: sessionClientAgeHint,
          learningGoal: sessionUserGoal || null,
          isAcademicOrAdvanced: sessionAcademicTone,
        },
        activity: {
          activeTab: sessionActiveTab,
          activeLessonTitle: sessionActiveTab === "chat" ? sessionLessonTitle : null,
          activeLessonPrompt: activeLessonPromptParts.join(" ") || null,
          activeRoleplayTitle: sessionActiveTab === "simulations" ? simTitle || null : null,
          activeRoleplayPrompt: sessionActiveTab === "simulations" ? activeRoleplayPromptParts.join(" ") || null : null,
          activeLearningPlan: studyPlanParts.join("\n") || null,
          customContextSummary: sessionCustomContextSummary,
        },
      });

      const isProfileOnboardingActive =
        isCleanProfileDemo ||
        Boolean(sessionCustomContextSummary && sessionCustomContextSummary.includes("ACTIVE WELCOME QUESTIONNAIRE"));

      const supplementalParts: string[] = [];
      if (isProfileOnboardingActive) {
        const activeOnboardingName = sessionUserName
          ? `The user's confirmed name is "${sessionUserName}" — address them ONLY by this name (never by any other name or prior account name).`
          : "The user has NOT typed their name yet — do NOT guess, invent, or use any account name.";
        supplementalParts.push(
          [
            "PROFILE-CREATION-ONLY MODE (NEW CLIENT WELCOME QUESTIONNAIRE — NOT TEACHING YET):",
            `- ${activeOnboardingName}`,
            "- You are NOT teaching English right now. You are ONLY creating a new client's profile step by step through the Welcome Questionnaire.",
            "- NEVER ask open-ended tutoring or topic questions (e.g., NEVER say '¿Hay algo en específico que tengas en mente para empezar hoy?', '¿Qué quieres practicar hoy?', or '¿Prefieres que te proponga un tema?').",
            "- Do NOT mention any prior account profile, goals, or travel/conversation history. Do NOT ask the user to click the Google logo right now.",
            "- NEVER give English lessons, grammar tips, vocabulary explanations, pronunciation drills, roleplays, or membership pitches.",
            "- PRONUNCIATION: Whenever you say \"Voyager\" (including inside Spanish sentences like \"Soy Voyager\"), ALWAYS pronounce it in crisp American English (\"VOY-uh-jer\", /ˈvɔɪ.ə.dʒər/ — English \"v\", \"oy\", English \"j\", American \"er\"), NEVER with Spanish phonetics (never \"bo-ya-her\" or \"vo-ya-her\").",
            "- EXACT QUESTIONNAIRE SEQUENCE (ALWAYS follow in strict order, never skip or invent steps):",
            "  1) First & Last Name (VOICE INPUT IS DISABLED FOR THIS STEP — user MUST type both first and last name in the card and click Confirmar nombre for spelling accuracy. NEVER ask '¿Cómo te llamas?', NEVER accept or acknowledge a spoken name, NEVER say '¡Perfecto, anotado!', NEVER say 'La voz se activará automáticamente para las demás preguntas' or mention voice activating automatically, and NEVER move to Step 2 Age until the client submits the typed name).",
            "  2) Age (MUST REPEAT TO CONFIRM: ask how old they are; when they tell you, call propose_welcome_questionnaire_answer({ age }) WITHOUT approvePending, then ALWAYS repeat the exact number back aloud to confirm—e.g. '¿Escuché bien, 12 años? ¿Es correcto?'. ONLY after they explicitly confirm yes, call propose_welcome_questionnaire_answer({ approvePending: true })).",
            "  3) MANDATORY AGE-BASED PROFILE ROUTING (enforced strictly by the app):",
            "     - Age 12 or younger: Student [ESTUDIO] is AUTOMATICALLY assigned and the profile-selection step is SKIPPED completely. NEVER ask whether they are a student, teacher, professional, or traveler. Proceed DIRECTLY to «¿En qué nivel estás?» with ONLY 2 options: Primaria [ELEMENTARY_SCHOOL] or Secundaria [HIGH_SCHOOL] (NEVER mention Universidad).",
            "     - Age 13 to 17: Display and mention ONLY 2 options: Estudiante [ESTUDIO] and Viajero [VIAJANTE]. NEVER mention or offer Docente or Profesional.",
            "     - Age 18 or older: Display and mention all 4 options: Estudiante [ESTUDIO], Profesional [PROFESSIONAL], Viajero [VIAJANTE], and Docente [DOCENTES].",
            "  4a) If Estudiante [ESTUDIO]: School Level — ask «¿En qué nivel estás?» (for age <= 15: ONLY 1. Primaria [ELEMENTARY_SCHOOL], 2. Secundaria [HIGH_SCHOOL] — NEVER mention Universidad; for age 16+: 1. Primaria [ELEMENTARY_SCHOOL], 2. Secundaria [HIGH_SCHOOL], 3. Universidad [COLLEGE_UNIVERSITY]) -> Academic Goal (ACADEMIC_SUCCESS 'Mejores calificaciones' / STUDY_ABROAD / IMPROVE_CONVERSATION / GENERAL_KNOWLEDGE) -> 4 Personal Interests (personalInterests + approvePending=true) -> Step 7 Availability -> Step 8 Weekly Schedule -> Step 9 English Level -> Review & Approval.",
            "  4b) If Profesional [PROFESSIONAL] (18+ ONLY): Professional Goal (CONSEGUIR_EMPLEO / COMUNICARME_TRABAJO / CRECER_PROFESIONAL) -> Professional Interest (EMPRENDEDOR / GERENCIA / MERCADEO / VENTAS) -> 4 Personal Interests (personalInterests + approvePending=true) -> Step 7 Availability -> Step 8 Weekly Schedule -> Step 9 English Level -> Review & Approval.",
            "  4c) If Viajero [VIAJANTE] (13+ ONLY): Travel Focus (EXPLORAR / AMISTAD / CULTURA) -> 4 Personal Interests (personalInterests + approvePending=true) -> Step 7 Availability -> Step 8 Weekly Schedule -> Step 9 English Level -> Review & Approval.",
            "  4d) If Docente [DOCENTES] (18+ ONLY): Organization (INDEPENDIENTE / ACADEMIA / ESCUELA / EMPRESA) -> Modality (PERSONALMENTE / EN_LINEA / HIBRIDO) -> 4 Personal Interests (personalInterests + approvePending=true) -> Step 7 Availability -> Step 8 Weekly Schedule -> Review & Approval (SKIP English Level for teachers).",
            "  - STEP 7 AVAILABILITY (STRICT): Ask ONLY this exact simple question: «¿Cuántas horas a la semana tienes disponibles para estudiar inglés?» Expect a simple number (e.g. 3 or 5), call propose_welcome_questionnaire_answer({ weeklyHours, approvePending: true }), confirm the total aloud in Voyager's voice, and tell them they can change it later. NEVER list preset hour cards and NEVER collect specific days or times in this step.",
            "  - STEP 8 WEEKLY SCHEDULE (STRICT): Ask ONLY one question: «¿Qué días y en qué horarios podrías estudiar?» Allow different times for each day and multiple blocks in a day if needed. If they are unsure, give gentle child-friendly follow-ups (e.g., after school or weekends? afternoon or evening?). Convert their answers into scheduleDays and call propose_welcome_questionnaire_answer({ scheduleDays }) WITHOUT approvePending first so it displays as a clear weekly schedule with the total weekly hours; prompt them to confirm it matches their availability before saving, and end by saying they can change it later. Once they confirm yes, call propose_welcome_questionnaire_answer({ approvePending: true }).",
            "  - STEP 9 ENGLISH LEVEL (STRICT): Ask «¿Cómo dominas el inglés?» with ONLY these exact 4 options in order, NO A1–C2 classifications, NO 'No estoy seguro', NO extra explanations: 1) Estoy comenzando [STARTING_OUT], 2) Frases y palabras [PHRASES_AND_WORDS], 3) Conversaciones cotidianas [EVERYDAY_CONVERSATIONS], 4) Puedo tener conversaciones [CAN_HOLD_CONVERSATIONS].",
            "- ALWAYS CONFIRM ALOUD: After EVERY selection the student makes (whether by tapping an option on screen or speaking), ALWAYS confirm their specific choice aloud through Voyager's voice warmly before moving to the next question.",
            "- For Age and Weekly Schedule: ALWAYS propose first (without approvePending), verify/confirm with the user aloud, and ONLY send approvePending=true after they confirm yes. For all multiple-choice options, personalInterests, and weeklyHours, call propose_welcome_questionnaire_answer with that value AND approvePending=true immediately.",
            "- NEVER repeat already-confirmed steps or start over from Step 1. Always move directly to the next unanswered step.",
            "- Keep every turn warm, focused, and concise (1–2 short sentences).",
          ].join("\n")
        );
      } else if (draftPolicy.effectiveDomain === "CRM_SALES" && draftPolicy.commercialAllowed) {
        supplementalParts.push(
          [
            "AUTHORIZED ADULT CRM_SALES COMMERCIAL GUIDANCE (DEMO PILOT ONLY — ZERO REAL BILLING):",
            `- Billing cycles: monthly, semiannual (${Math.round(MEMBERSHIP_ADMIN_PRICING_CONFIG.semiannualDiscountRate * 100)}% off), annual (${Math.round(MEMBERSHIP_ADMIN_PRICING_CONFIG.annualDiscountRate * 100)}% off).`,
            `- Base provisional demo rates (USD/mo): voyagerHours (1-20; 1 free hr + English diagnostic always included; $${MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.additionalVoyagerHour}/extra hr), personalizedLessons ($${MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.personalizedLesson}/lesson), groupTeacherHours ($${MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.groupTeacherHour}/hr), privateTeacherHours ($${MEMBERSHIP_ADMIN_PRICING_CONFIG.unitRatesUsd.privateTeacherHour}/hr).`,
            `- Authorized complimentary pilot bonus caps: +${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusVoyagerHours} Voyager hrs, +${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusPersonalizedLessons} personalized lessons, +${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusElectives} electives, +${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusGroupTeacherHours} group teacher hr, +${MEMBERSHIP_ADMIN_PRICING_CONFIG.authorizedDemoBonusCaps.maxBonusPrivateTeacherHours} private teacher hr. Never invent extra cash discounts.`,
            "- Use configure_custom_membership, update_commercial_agreements, coordinate_commercial_schedule, schedule_intro_consultation_or_handoff, and reset_membership_calculator transparently without pressure. Always disclose when teacher availability is a Demo simulation vs live Google Calendar.",
            "- AVAILABLE HOURS FIRST IN MEMBERSHIP, CALENDAR ONLY AFTER CHECKOUT: Whenever the user tells you their available days or hours during Membership, IMMEDIATELY call update_commercial_agreements with availableDays and availableTimeWindows so their hours appear right under 'Horario disponible' / 'Available schedule' in the Membership card FIRST. Never claim their availability or proposed schedule was already added to their Calendar during negotiation—clearly note that it appears here in Membership first and will only be recorded onto their Calendar once the membership goes through.",
            "- NATURAL CALCULATOR RESET: Understand any natural-language intention to start over or wipe the membership calculator clean (in Spanish or English, without requiring specific keywords or commands). If the user's intention is crystal clear, call reset_membership_calculator with confirmedByUser=true. If the user's intention is ambiguous, warmly ask for confirmation first (do NOT reset until confirmed). You may also proactively suggest starting over when helpful (e.g., repeated schedule conflicts, budget mismatch, or tangled negotiations), but ALWAYS obtain explicit user confirmation before calling reset_membership_calculator(confirmedByUser=true). After any reset (manual or voice), completely discard all previous calculator selections, temporary schedules, objections, and negotiation context—never reintroduce or bring them back.",
          ].join("\n")
        );
      } else if (
        draftPolicy.effectiveDomain === "EDUCATION_CHAT" ||
        draftPolicy.effectiveDomain === "GUIDED_LESSON" ||
        draftPolicy.effectiveDomain === "PLATFORM_GUIDE"
      ) {
        supplementalParts.push(operationalToolsGuidance.join("\n"));
      }

      if (!isProfileOnboardingActive && isUnauthenticatedGuest && sessionActiveTab === "home") {
        supplementalParts.push(
          [
            "UNAUTHENTICATED GUEST HOMEPAGE DEMO CHARLA (INTENT-AWARE):",
            "- Speak in warm, natural Spanish by default (or demonstrate natural American English briefly if the visitor practices English with you).",
            "- You ALREADY KNOW the visitor's intent: they are visiting USA Voyager to learn or improve their American English and see a live demo of what Voyager can do.",
            "- NEVER ask generic questions like '¿En qué te gustaría trabajar hoy?' or 'What would you like to do today?'.",
            "- Open by identifying yourself briefly as Voyager, stating your purpose (their American English tutor), inviting them to tap the Google logo on the passport to begin, and reassuring them that their information is completely private and will never be shared with anyone else.",
            "- When the visitor replies by voice or text, engage naturally right here in the live demo CHARLA so they can see what Voyager can do (concise, helpful responses written live in the chat), while smoothly guiding them to tap the Google logo on the passport to personalize their experience.",
            "- Never invent or guess the visitor's name.",
          ].join("\n")
        );
      }

      return compileSystemPrompt({
        caller: callerAuthority,
        requestedDomain: sessionRequestedDomain,
        conversationMode: sessionConversationMode,
        selectedLang: sessionLang,
        voiceSpeed: sessionVoiceSpeed,
        feedbackLevel: sessionFeedbackLevel,
        learner: {
          displayName: sessionUserName,
          cefrLevel: (sessionActiveTab === "chat" ? sessionLessonLevel : null) || simLevel || sessionUserLevel || null,
          clientAgeHint: sessionClientAgeHint,
          learningGoal: sessionUserGoal || null,
          isAcademicOrAdvanced: sessionAcademicTone,
        },
        activity: {
          activeTab: sessionActiveTab,
          activeLessonTitle: sessionActiveTab === "chat" ? sessionLessonTitle : null,
          activeLessonPrompt: activeLessonPromptParts.join(" ") || null,
          activeRoleplayTitle: sessionActiveTab === "simulations" ? simTitle || null : null,
          activeRoleplayPrompt: sessionActiveTab === "simulations" ? activeRoleplayPromptParts.join(" ") || null : null,
          activeLearningPlan: studyPlanParts.join("\n") || null,
          customContextSummary: sessionCustomContextSummary,
        },
        supplementalContext: supplementalParts.join("\n\n") || null,
      });
    };

    let activeCompiledPolicy: CompiledSessionPolicy = buildSessionPolicy();

    async function connectSession(modelName: string): Promise<any> {
      activeCompiledPolicy = buildSessionPolicy();
      const allowedToolsSet = new Set(activeCompiledPolicy.allowedToolNames);
      logToFile(
        `Connecting to Gemini Live API model=${modelName}, effectiveDomain=${activeCompiledPolicy.effectiveDomain}, mode=${sessionConversationMode}, commercialAllowed=${activeCompiledPolicy.commercialAllowed}, ageTier=${activeCompiledPolicy.ageTier}, vadSilenceMs=${activeCompiledPolicy.vadConfig.silenceDurationMs}, tools=${activeCompiledPolicy.allowedToolNames.length}`
      );
      const connectedTime = Date.now();

      const allFunctionDeclarations = [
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
                  description: "Record the learner's language learning progress metrics, confidence scores, newly learned vocabulary words, accent coaching patterns, or completed missions. When delivering formal grades, assessments, or achievements, ALWAYS explain results constructively out loud (strengths, areas for improvement, and next steps).",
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
                  name: "propose_welcome_questionnaire_answer",
                  description: "Record an answer inside the conversational Welcome Questionnaire in CHARLA. For AGE: first call with { age } WITHOUT approvePending and REPEAT the exact age back aloud to verify; only call { approvePending: true } after the user confirms yes. For WEEKLY SCHEDULE (scheduleDays): first call with { scheduleDays } WITHOUT approvePending (multiple blocks on the same day and different times per day are supported), read back the clear schedule + total weekly hours and prompt confirmation that it matches availability; only call { approvePending: true } after the user confirms yes. For multiple-choice options, personalInterests (up to 4), and weeklyHours: set approvePending=true so the answer is recorded immediately. NEVER use this tool to set or guess the user's first or last name. For final saving at review_approval, only set approveAll=true after the user explicitly approves their full profile summary.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      age: { type: "INTEGER" as any, description: "Proposed learner age (5-120) spoken by the user. Repeat aloud to verify before sending approvePending=true." },
                      track: { type: "STRING" as any, description: "Proposed user track respecting mandatory age rules: age <=12 skips track (auto ESTUDIO); age 13-17 ONLY 'ESTUDIO' (Student) or 'VIAJANTE' (Traveler); age 18+ 'ESTUDIO', 'PROFESSIONAL', 'VIAJANTE', or 'DOCENTES'." },
                      schoolLevel: { type: "STRING" as any, description: "For Student track: 'ELEMENTARY_SCHOOL' (Primaria), 'HIGH_SCHOOL' (Secundaria), or 'COLLEGE_UNIVERSITY' (Universidad)." },
                      academicGoal: { type: "STRING" as any, description: "For Student track: 'ACADEMIC_SUCCESS', 'STUDY_ABROAD', 'IMPROVE_CONVERSATION', or 'GENERAL_KNOWLEDGE'." },
                      travelerGoal: { type: "STRING" as any, description: "For Traveler track (13+): 'EXPLORAR' (Explore), 'AMISTAD' (Friendship), or 'CULTURA' (Culture)." },
                      personalInterests: {
                        type: "ARRAY" as any,
                        description: "Up to 4 personal interests (each max 4 words).",
                        items: { type: "STRING" as any }
                      },
                      weeklyHours: { type: "INTEGER" as any, description: "Weekly available hours (1-40; if the user gives a range like 3-5, pass the rounded midpoint e.g. 4)." },
                      scheduleDays: {
                        type: "ARRAY" as any,
                        description: "List of available days and time blocks (multiple blocks on the same day and different times per day are supported).",
                        items: {
                          type: "OBJECT" as any,
                          properties: {
                            dayOfWeek: { type: "INTEGER" as any, description: "0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 5=Friday, 6=Saturday." },
                            enabled: { type: "BOOLEAN" as any, description: "True if user is available on this day." },
                            startTime: { type: "STRING" as any, description: "Start time in 24h HH:MM format (e.g. '18:00')." },
                            endTime: { type: "STRING" as any, description: "End time in 24h HH:MM format (e.g. '19:00')." }
                          },
                          required: ["dayOfWeek", "startTime", "endTime"]
                        }
                      },
                      profSubGoal: { type: "STRING" as any, description: "For Professional track: 'CONSEGUIR_EMPLEO', 'COMUNICARME_TRABAJO', or 'CRECER_PROFESIONAL'." },
                      profInterest: { type: "STRING" as any, description: "For Professional track: 'EMPRENDEDOR', 'GERENCIA', 'MERCADEO', or 'VENTAS'." },
                      teacherOrg: { type: "STRING" as any, description: "For Teacher track: 'INDEPENDIENTE', 'ACADEMIA', 'ESCUELA', or 'EMPRESA'." },
                      teacherModality: { type: "STRING" as any, description: "For Teacher track: 'PERSONALMENTE', 'EN_LINEA', or 'HIBRIDO'." },
                      englishLevel: { type: "STRING" as any, description: "Self-reported preliminary English level (NO A1-C2): 'STARTING_OUT' (Estoy comenzando), 'PHRASES_AND_WORDS' (Frases y palabras), 'EVERYDAY_CONVERSATIONS' (Conversaciones cotidianas), or 'CAN_HOLD_CONVERSATIONS' (Puedo tener conversaciones)." },
                      approvePending: { type: "BOOLEAN" as any, description: "Set true to confirm/commit a pending age or pending weekly schedule after the user says yes, or immediately on multiple-choice/personalInterests/weeklyHours answers." },
                      approveAll: { type: "BOOLEAN" as any, description: "Set true ONLY when the user is on the final review step and explicitly approves saving all answers to their Datos profile." }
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
                  description: "Live-write and update the Membership «Horario disponible» (availableDays & availableTimeWindows) and «Acuerdos» proposal with the student's organized requirements and agreements (never a raw transcript). Call IMMEDIATELY whenever learning the student's available days/hours, objectives, interests, budget, schedule preferences, objections, closing mode, or verbal modification requests. Available hours appear FIRST in Membership and are ONLY recorded onto the student's Calendar AFTER the membership goes through.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      studentObjectives: { type: "STRING" as any, description: "Concise summary of the student's English learning goals." },
                      personalInterests: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Personal hobbies or topics of interest." },
                      professionalInterests: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Career, industry, or professional topics." },
                      budgetText: { type: "STRING" as any, description: "Stated budget range or preference (e.g. '$30/mes')." },
                      budgetMonthlyUsd: { type: "NUMBER" as any, description: "Optional numeric monthly budget estimate in USD." },
                      availableDays: { type: "ARRAY" as any, items: { type: "STRING" as any }, description: "Days the student is available (e.g. ['Lunes', 'Miércoles']). Shown first in Membership Horario disponible." },
                      availableTimeWindows: { type: "STRING" as any, description: "Student's available time windows (e.g. '6:00 PM - 8:00 PM' or 'Mañana (8–12)'). Shown first in Membership Horario disponible." },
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
                  description: "Check teacher availability (real Google Calendar when connected, or clearly labeled Demo simulation), verify recurring weeks, and update the Membership «Horario disponible» & «Acuerdos» draft with Green/Yellow/Red status (does NOT write to the student's Calendar until after the membership goes through). Creates a non-destructive schedule reorganization request when the client can only attend a busy slot.",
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
                },
                {
                  name: "reset_membership_calculator",
                  description: "Reset the Membership Calculator back to its initial $0 Discover Voyager starting state (1 free monthly Voyager hour + free English diagnostic, 0 paid services, 0 bonuses), clearing all temporary schedules, availability selections, objections, warning indicators, pending negotiations, temporary agreements, and calculator-specific conversational context while preserving personal profile, active membership, purchased hours, completed payments, and finalized agreements. Call ONLY when the user clearly intends to start over OR has explicitly confirmed starting over (confirmedByUser MUST be true). If the user's intent is ambiguous or you are proactively suggesting a fresh start, ask for confirmation FIRST before calling this tool.",
                  parameters: {
                    type: "OBJECT" as any,
                    properties: {
                      confirmedByUser: {
                        type: "BOOLEAN" as any,
                        description: "MUST be true only when the user has clearly expressed intent to reset/start over or explicitly confirmed your confirmation question or suggestion. Set false if confirmation is still needed."
                      },
                      reason: {
                        type: "STRING" as any,
                        description: "Brief context for the reset (e.g., 'clear_user_intent', 'user_confirmed_ambiguous', 'user_confirmed_voyager_suggestion')."
                      }
                    },
                    required: ["confirmedByUser"]
                  }
                }
      ];

      const filteredFunctionDeclarations = allFunctionDeclarations.filter((decl) =>
        allowedToolsSet.has(decl.name)
      );

      const newSession = await ai.live.connect({
        model: modelName,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: activeCompiledPolicy.voiceName } },
          },
          realtimeInputConfig: {
            automaticActivityDetection: {
              disabled: false,
              endOfSpeechSensitivity:
                activeCompiledPolicy.vadConfig.endOfSpeechSensitivity === "END_SENSITIVITY_LOW"
                  ? EndSensitivity.END_SENSITIVITY_LOW
                  : EndSensitivity.END_SENSITIVITY_HIGH,
              silenceDurationMs: activeCompiledPolicy.vadConfig.silenceDurationMs,
              prefixPaddingMs: activeCompiledPolicy.vadConfig.prefixPaddingMs,
            },
            activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
          },
          systemInstruction: activeCompiledPolicy.systemInstruction,
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools:
            filteredFunctionDeclarations.length > 0
              ? [{ functionDeclarations: filteredFunctionDeclarations }]
              : undefined,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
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
              const isReconnectSetup = hasCompletedInitialSetup;
              hasCompletedInitialSetup = true;
              logToFile(`Gemini setupComplete received (reconnected=${isReconnectSetup}). Session is ready. Notifying client.`);
              safeSend(clientWs, {
                status: "connected",
                model: modelName,
                ...(isReconnectSetup ? { reconnected: true } : {}),
              });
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
                  // Interface Language Sovereignty (Article 1 §1.7): NEVER emit languageSwitch mutations.
                  // Strip any residual [SWITCH_LANG] tags defensively.
                  delta = delta
                    .replace(/\[?SWITCH[-_ ]?LANG:?\s*[A-Z]*\]?/gi, "")
                    .replace(/\(?switch[-_ ]?lang\)?/gi, "");

                  if (delta.trim() && !clientIsPaused && !ignoreModelTurnUntilUserSpeaks) {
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
                  const argKeys = call.args && typeof call.args === "object" ? Object.keys(call.args as Record<string, unknown>).join(",") : "";
                  logToFile(`Received toolCall from Gemini: ${call.name} (ID: ${call.id}) argKeys=[${argKeys}]`);
                  const toolAuth = isToolAuthorizedForSession({
                    toolName: call.name || "",
                    effectiveDomain: activeCompiledPolicy.effectiveDomain,
                    commercialAllowed: activeCompiledPolicy.commercialAllowed,
                    allowedToolNames: activeCompiledPolicy.allowedToolNames,
                  });
                  if (!toolAuth.authorized) {
                    logSecurityEvent(toolAuth.code, {
                      uid: caller.uid,
                      role: caller.role,
                      toolName: call.name,
                      effectiveDomain: activeCompiledPolicy.effectiveDomain,
                      commercialAllowed: activeCompiledPolicy.commercialAllowed,
                    });
                    responses.push({
                      name: call.name,
                      id: call.id,
                      response: {
                        output: {
                          success: false,
                          blocked: true,
                          code: toolAuth.code,
                          message:
                            "This action is not authorized in the current context or requires a verified adult (18+) account.",
                        },
                      },
                    });
                    continue;
                  }
                  let result;
                  try {
                    if (call.name === "map_show_location") {
                      const args = call.args as any;
                      const placeName = args.placeName as string;
                      const latitude = args.latitude as number;
                      const longitude = args.longitude as number;
                      const description = args.description as string || "";
                      
                      logToFile(`Tool call map_show_location executed (hasCoords=${Number.isFinite(latitude) && Number.isFinite(longitude)})`);
                      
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
                      
                      logToFile(`Tool call map_draw_route executed (travelMode=${travelMode})`);
                      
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
                      logToFile(`Tool call search_web executed (queryChars=${typeof query === "string" ? query.length : 0})`);
                      const searchResults = await performWebSearch(query);
                      result = { success: true, query, results: searchResults };
                    } else if (call.name === "update_user_progress") {
                      const args = call.args as any;
                      const { grammar, pronunciation, confidence, naturalness, learnedWords = [], accentTips = "", completedMissionId = "" } = args;
                      
                      logToFile(`Tool call update_user_progress executed (wordsCount=${Array.isArray(learnedWords) ? learnedWords.length : 0})`);
                      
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
                      
                      logToFile(`Tool call google_calendar_book_meeting executed (durationMinutes=${durationMinutes}, hasAttendee=${Boolean(attendeeEmail)})`);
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

                      logToFile(`Tool call update_weekly_availability executed (daysCount=${payload.days?.length ?? 0}, hasWeeklyGoal=${payload.weeklyGoalHours !== undefined})`);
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

                      logToFile(`Tool call update_student_profile executed (fields=[${Object.keys(payload).join(",")}])`);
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
                    } else if (call.name === "propose_welcome_questionnaire_answer") {
                      const args = (call.args as any) || {};
                      const payload: Record<string, any> = {};
                      if (args.age !== undefined && Number.isFinite(Number(args.age))) {
                        const clampedAge = Math.max(5, Math.min(120, Math.round(Number(args.age))));
                        payload.age = clampedAge;
                      }
                      if (args.weeklyHours !== undefined && Number.isFinite(Number(args.weeklyHours))) {
                        const clampedHours = Math.max(1, Math.min(40, Math.round(Number(args.weeklyHours))));
                        payload.weeklyHours = clampedHours;
                      }
                      if (Array.isArray(args.personalInterests) && args.personalInterests.length > 0) {
                        const cleanedInterests = args.personalInterests
                          .filter((item: any) => typeof item === "string" && item.trim().length > 0)
                          .map((item: string) => item.trim().replace(/\s+/g, " ").split(" ").slice(0, 4).join(" "))
                          .slice(0, 4);
                        if (cleanedInterests.length > 0) {
                          payload.personalInterests = cleanedInterests;
                        }
                      }
                      if (Array.isArray(args.scheduleDays) && args.scheduleDays.length > 0) {
                        const cleanedDays = args.scheduleDays
                          .filter((d: any) => d && Number.isInteger(Number(d.dayOfWeek)) && Number(d.dayOfWeek) >= 0 && Number(d.dayOfWeek) <= 6)
                          .map((d: any) => ({
                            dayOfWeek: Number(d.dayOfWeek),
                            enabled: d.enabled !== false,
                            startTime: typeof d.startTime === "string" && d.startTime.trim() ? d.startTime.trim() : "18:00",
                            endTime: typeof d.endTime === "string" && d.endTime.trim() ? d.endTime.trim() : "19:00",
                          }));
                        if (cleanedDays.length > 0) {
                          payload.scheduleDays = cleanedDays;
                        }
                      }
                      const allowedStrings: Record<string, readonly string[]> = {
                        track: ["ESTUDIO", "PROFESSIONAL", "VIAJANTE", "DOCENTES"],
                        schoolLevel: ["ELEMENTARY_SCHOOL", "HIGH_SCHOOL", "COLLEGE_UNIVERSITY"],
                        academicGoal: ["ACADEMIC_SUCCESS", "STUDY_ABROAD", "IMPROVE_CONVERSATION", "GENERAL_KNOWLEDGE"],
                        travelerGoal: ["EXPLORAR", "AMISTAD", "CULTURA"],
                        profSubGoal: ["CONSEGUIR_EMPLEO", "COMUNICARME_TRABAJO", "CRECER_PROFESIONAL"],
                        profInterest: ["EMPRENDEDOR", "GERENCIA", "MERCADEO", "VENTAS"],
                        teacherOrg: ["INDEPENDIENTE", "ACADEMIA", "ESCUELA", "EMPRESA"],
                        teacherModality: ["PERSONALMENTE", "EN_LINEA", "HIBRIDO"],
                        englishLevel: [
                          "STARTING_OUT",
                          "PHRASES_AND_WORDS",
                          "EVERYDAY_CONVERSATIONS",
                          "CAN_HOLD_CONVERSATIONS",
                        ],
                      };
                      const legacyEnglishMap: Record<string, string> = {
                        BEGINNER: "STARTING_OUT",
                        INTERMEDIATE: "EVERYDAY_CONVERSATIONS",
                        ADVANCED: "CAN_HOLD_CONVERSATIONS",
                      };
                      for (const [field, allowed] of Object.entries(allowedStrings)) {
                        if (typeof args[field] === "string") {
                          const rawNorm = args[field].trim().toUpperCase();
                          const normalized = field === "englishLevel" && legacyEnglishMap[rawNorm] ? legacyEnglishMap[rawNorm] : rawNorm;
                          if (allowed.includes(normalized)) {
                            payload[field] = normalized;
                          }
                        }
                      }
                      if (args.approvePending === true) payload.approvePending = true;
                      if (args.approveAll === true) payload.approveAll = true;

                      // Track proposed vs confirmed onboarding age, weekly hours, and weekly schedule on the server
                      let justConfirmedAge: number | null = null;
                      let justConfirmedSchedule = false;
                      if (payload.weeklyHours !== undefined) {
                        confirmedOnboardingWeeklyHours = payload.weeklyHours;
                      }
                      if (payload.age !== undefined) {
                        pendingProposedOnboardingAge = payload.age;
                        // Never allow first-mention auto-confirm for age
                        delete payload.approvePending;
                      } else if (payload.scheduleDays) {
                        pendingProposedScheduleDays = payload.scheduleDays;
                        // Never allow first-mention auto-confirm for schedule: display schedule + total hours for confirmation first
                        delete payload.approvePending;
                      } else if (
                        payload.approvePending === true &&
                        Object.keys(payload).length === 1 &&
                        pendingProposedOnboardingAge !== null
                      ) {
                        justConfirmedAge = pendingProposedOnboardingAge;
                        confirmedOnboardingAge = pendingProposedOnboardingAge;
                        sessionClientAgeHint = pendingProposedOnboardingAge;
                        pendingProposedOnboardingAge = null;
                      } else if (
                        payload.approvePending === true &&
                        Object.keys(payload).length === 1 &&
                        pendingProposedScheduleDays !== null
                      ) {
                        justConfirmedSchedule = true;
                        pendingProposedScheduleDays = null;
                      }

                      // Deterministic server-side enforcement of mandatory age-based track & school-level eligibility
                      const effectiveOnboardingAge = confirmedOnboardingAge ?? sessionClientAgeHint;
                      const allowUniversityForAge = effectiveOnboardingAge === null || effectiveOnboardingAge >= 16;
                      let trackRejectedForAge = false;
                      let trackRejectionMessage = "";
                      if (payload.track !== undefined && effectiveOnboardingAge !== null) {
                        if (effectiveOnboardingAge <= 12) {
                          delete payload.track;
                          trackRejectedForAge = true;
                          trackRejectionMessage =
                            "Age is 12 or younger: Student (ESTUDIO) is AUTOMATICALLY assigned and the profile-selection step is SKIPPED. NEVER ask whether they are a student, teacher, professional, or traveler. Immediately ask ONLY: «¿En qué nivel estás?» (1. Primaria, 2. Secundaria — NEVER mention Universidad).";
                        } else if (
                          effectiveOnboardingAge >= 13 &&
                          effectiveOnboardingAge <= 17 &&
                          payload.track !== "ESTUDIO" &&
                          payload.track !== "VIAJANTE"
                        ) {
                          delete payload.track;
                          trackRejectedForAge = true;
                          trackRejectionMessage =
                            "REJECTED BY APPLICATION LOGIC: For ages 13–17, ONLY Estudiante (ESTUDIO) and Viajero (VIAJANTE) are allowed. Docente and Profesional are strictly unavailable. Ask the user to choose ONLY between Estudiante and Viajero.";
                        }
                      }
                      if (payload.schoolLevel === "COLLEGE_UNIVERSITY" && !allowUniversityForAge) {
                        delete payload.schoolLevel;
                        trackRejectedForAge = true;
                        trackRejectionMessage =
                          "REJECTED BY APPLICATION LOGIC: For ages 15 and younger, ONLY Primaria (ELEMENTARY_SCHOOL) and Secundaria (HIGH_SCHOOL) are available — NEVER mention Universidad. Ask ONLY: «¿En qué nivel estás?» (Primaria o Secundaria).";
                      }

                      logToFile(
                        `Tool call propose_welcome_questionnaire_answer executed (fields=[${Object.keys(payload).join(",")}]${trackRejectedForAge ? ", trackRejectedByAgeRule=true" : ""})`
                      );

                      if (trackRejectedForAge && Object.keys(payload).filter((k) => k !== "approvePending").length === 0) {
                        result = {
                          success: false,
                          error: "DISALLOWED_TRACK_FOR_AGE",
                          message: trackRejectionMessage,
                        };
                      } else {
                        safeSend(clientWs, {
                          voiceAssistantAction: {
                            type: "propose_welcome_questionnaire_answer",
                            payload,
                          },
                        });

                        let nextStepGuidance =
                          "Answer selected and recorded! Warmly confirm the student's choice aloud in Voyager's voice, then move directly to the next unanswered questionnaire step.";
                        if (payload.approveAll) {
                          nextStepGuidance =
                            "User explicitly approved saving all Welcome Questionnaire answers to their Datos profile. Warmly confirm their profile is ready aloud in 1 short sentence.";
                        } else if (payload.age !== undefined) {
                          nextStepGuidance =
                            `Age (${payload.age}) proposed — NOT confirmed yet! You MUST repeat the exact age (${payload.age}) aloud clearly to verify before moving on (e.g. "¿Escuché bien, ${payload.age} años? ¿Es correcto?"). Do NOT ask about profile or school level yet. Wait for the user's explicit confirmation; once they say yes, call propose_welcome_questionnaire_answer({ approvePending: true }).`;
                        } else if (payload.scheduleDays) {
                          const totalMinutes = (payload.scheduleDays as Array<{ enabled?: boolean; startTime: string; endTime: string }>)
                            .filter((d) => d.enabled !== false)
                            .reduce((sum, d) => {
                              const [sh, sm] = String(d.startTime || "18:00").split(":").map(Number);
                              const [eh, em] = String(d.endTime || "19:00").split(":").map(Number);
                              const mins = (eh * 60 + em) - (sh * 60 + sm);
                              return sum + (Number.isFinite(mins) && mins > 0 ? mins : 0);
                            }, 0);
                          const hrs = Math.floor(totalMinutes / 60);
                          const rem = totalMinutes % 60;
                          const totalText =
                            hrs === 0
                              ? `${rem} minutos`
                              : rem === 0
                                ? hrs === 1
                                  ? "1 hora"
                                  : `${hrs} horas`
                                : `${hrs} h ${rem} min`;
                          const availCompare =
                            confirmedOnboardingWeeklyHours !== null
                              ? ` Compare against their stated weekly availability (${confirmedOnboardingWeeklyHours} hours/week).`
                              : "";
                          nextStepGuidance =
                            `Weekly schedule proposed on screen — NOT saved yet! Read back their clear weekly schedule and total weekly hours (${totalText} por semana).${availCompare} Prompt them to confirm it matches their availability before saving, and end by reminding them they can change it later. Once they confirm yes, call propose_welcome_questionnaire_answer({ approvePending: true }).`;
                        } else if (payload.approvePending === true && Object.keys(payload).length === 1) {
                          if (justConfirmedAge !== null && justConfirmedAge <= 12) {
                            nextStepGuidance =
                              `Age (${justConfirmedAge}) confirmed! MANDATORY RULE FOR AGE <= 12: Student (ESTUDIO) is AUTOMATICALLY assigned and profile selection is SKIPPED. NEVER mention Teacher, Professional, Traveler, or Universidad. Confirm their age (${justConfirmedAge} años) aloud warmly in 2–4 words and wait — the session is immediately advancing to «¿En qué nivel estás?» (Primaria o Secundaria ONLY).`;
                          } else if (justConfirmedAge !== null && justConfirmedAge >= 13 && justConfirmedAge <= 17) {
                            nextStepGuidance =
                              `Age (${justConfirmedAge}) confirmed! MANDATORY RULE FOR AGES 13–17: ONLY Estudiante and Viajero are allowed — NEVER mention Docente or Profesional. Confirm their age (${justConfirmedAge} años) aloud warmly in 2–4 words and wait — the session is immediately advancing to the profile step.`;
                          } else if (justConfirmedAge !== null && justConfirmedAge >= 18) {
                            nextStepGuidance =
                              `Age (${justConfirmedAge}) confirmed! Confirm their age (${justConfirmedAge} años) aloud warmly in 2–4 words and wait — the session is immediately advancing to the 4-option profile step (Estudiante, Profesional, Viajero, Docente).`;
                          } else if (justConfirmedSchedule) {
                            nextStepGuidance =
                              "Weekly schedule confirmed and saved! First confirm their saved schedule aloud warmly and remind them briefly they can change it later. If the user is a Teacher (DOCENTES), skip English Level and invite them to review and confirm their profile summary ('Ok, guarda mis datos'). Otherwise, immediately ask ONLY: «¿Cómo dominas el inglés?» with ONLY these exact 4 options (NO A1–C2, NO 'No estoy seguro', NO explanations): 1) Estoy comenzando, 2) Frases y palabras, 3) Conversaciones cotidianas, 4) Puedo tener conversaciones.";
                          } else {
                            nextStepGuidance =
                              "Pending answer confirmed! Say ONLY a very short 2–3 word confirmation aloud (e.g. '¡Perfecto, anotado!') and wait — the session is immediately advancing and will cue you for the next step right away. Do NOT ask open-ended tutoring questions.";
                          }
                        } else if (payload.track === "ESTUDIO") {
                          const schoolLevelOpts = allowUniversityForAge
                            ? "1) Primaria, 2) Secundaria, 3) Universidad"
                            : "1) Primaria, 2) Secundaria (NEVER mention Universidad)";
                          nextStepGuidance =
                            `Track ESTUDIO (Estudiante) selected! First confirm their choice aloud in Voyager's voice (e.g. '¡Perfecto, elegiste Estudiante!'), then immediately ask ONLY: «¿En qué nivel estás?» with ONLY these options: ${schoolLevelOpts}.`;
                        } else if (payload.schoolLevel) {
                          const schoolLabelMap: Record<string, string> = {
                            ELEMENTARY_SCHOOL: "Primaria",
                            HIGH_SCHOOL: "Secundaria",
                            COLLEGE_UNIVERSITY: "Universidad",
                          };
                          const pickedSchool = schoolLabelMap[String(payload.schoolLevel)] || String(payload.schoolLevel);
                          nextStepGuidance =
                            `School level (${pickedSchool}) selected! First warmly confirm their choice ("${pickedSchool}") aloud in Voyager's voice, then immediately ask ONLY the next step (Academic Goal) and briefly describe the 4 options aloud: 1) Mejores calificaciones, 2) Estudiar en el Extranjero, 3) Mejorar Conversación, 4) Cultura general.`;
                        } else if (payload.track === "VIAJANTE") {
                          nextStepGuidance =
                            "Track VIAJANTE (Viajero) selected! First warmly confirm their choice ('Viajero') aloud in Voyager's voice, then immediately ask ONLY the next step (Travel Focus) and briefly describe the 3 options aloud: 1) Explorar, 2) Amistad, 3) Cultura.";
                        } else if (payload.academicGoal || payload.travelerGoal || payload.profInterest || payload.teacherModality) {
                          nextStepGuidance =
                            "Goal/context selected! First warmly confirm their chosen goal aloud in Voyager's voice, then immediately ask ONLY the next step (Personal Interests): invite them to pick up to 4 general interests from the 6 age-appropriate suggestions shown on screen (or tell you their own). Do NOT ask follow-up sub-questions during onboarding. As soon as they answer, call propose_welcome_questionnaire_answer({ personalInterests: [...], approvePending: true }).";
                        } else if (payload.personalInterests) {
                          nextStepGuidance =
                            `Personal interests (${(payload.personalInterests as string[]).join(", ")}) recorded! First warmly confirm their chosen interests aloud in Voyager's voice, then ask ONLY this exact simple question (Step 7 Availability — do NOT ask for days or times in this step): «¿Cuántas horas a la semana tienes disponibles para estudiar inglés?» Expect a simple number; as soon as they answer, call propose_welcome_questionnaire_answer({ weeklyHours: <number>, approvePending: true }).`;
                        } else if (payload.weeklyHours !== undefined) {
                          nextStepGuidance =
                            `Weekly availability (${payload.weeklyHours} ${payload.weeklyHours === 1 ? "hora" : "horas"} a la semana) recorded! First confirm this exact total aloud in Voyager's voice and tell them they can change it later. Then ask ONLY this single question (Step 8 Weekly Schedule): «¿Qué días y en qué horarios podrías estudiar?» Allow different times per day and multiple blocks per day; offer child-friendly follow-ups if they are unsure; then call propose_welcome_questionnaire_answer({ scheduleDays: [...] }) WITHOUT approvePending first so we show the schedule and total weekly hours for confirmation.`;
                        } else if (payload.track === "PROFESSIONAL") {
                          nextStepGuidance =
                            "Track PROFESSIONAL (Profesional) selected! First warmly confirm their choice ('Profesional') aloud in Voyager's voice, then immediately ask ONLY the next step (Professional Goal) and briefly describe the 3 options aloud: 1) Conseguir empleo, 2) Comunicarme mejor en mi trabajo, 3) Crecer profesionalmente.";
                        } else if (payload.profSubGoal) {
                          nextStepGuidance =
                            "Professional goal selected! First warmly confirm their chosen goal aloud in Voyager's voice, then immediately ask ONLY the next step (Area of Interest) and briefly describe the 4 options aloud: 1) Emprendedor, 2) Gerencia, 3) Mercadeo, 4) Ventas.";
                        } else if (payload.track === "DOCENTES") {
                          nextStepGuidance =
                            "Track DOCENTES (Docente) selected! First warmly confirm their choice ('Docente') aloud in Voyager's voice, then immediately ask ONLY the next step (Teacher Organization) and briefly describe the 4 options aloud: 1) Independiente, 2) Academia, 3) Escuela, 4) Empresa.";
                        } else if (payload.teacherOrg) {
                          nextStepGuidance =
                            "Teacher organization selected! First warmly confirm their chosen organization aloud in Voyager's voice, then immediately ask ONLY the next step (Teaching Modality) and briefly describe the 3 options aloud: 1) Personalmente (presencial), 2) En línea, 3) Híbrido (presencial y en línea).";
                        } else if (payload.englishLevel) {
                          nextStepGuidance =
                            "Preliminary English level selected! First warmly confirm their chosen English level aloud in Voyager's voice. ALL profile questions are now complete — briefly invite the user to review their profile summary on screen and click 'Ok, guarda mis datos' (or edit any field).";
                        }

                        result = {
                          success: true,
                          selected: payload,
                          message: nextStepGuidance,
                        };
                      }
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

                        logToFile(`Tool call create_custom_lesson executed (startImmediately=${payload.startImmediately}, fields=[${Object.keys(payload).join(",")}])`);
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

                        logToFile(`Tool call create_calendar_task executed (taskCount=${batchTasks.length > 0 ? batchTasks.length : 1})`);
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

                      logToFile(`Tool call configure_custom_membership executed (fields=[${Object.keys(clientPatch).join(",")}], cycle=${validatedSelection.billingCycle}, currency=${validatedSelection.currency})`);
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
                        message: "Updated the Membership «Horario disponible» and «Acuerdos» draft live on screen (NOT written to the student's Calendar yet—it will be recorded on the Calendar only after the membership goes through). Continue the conversation naturally without reciting the whole list unless the client asks.",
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
                        message: `Evaluated teacher availability and updated the Membership «Horario disponible» & «Acuerdos» draft for ${args.dayName || args.dateKey || "proposed day"} at ${args.startTime || "proposed time"} (kept in Membership first; will only be recorded on the student's Calendar once the membership goes through). Be transparent if teacher availability is currently Demo simulation vs live Google Calendar, clearly distinguish confirmed (green) vs pending teacher confirmation (yellow) vs conflict/reorganization request (red), and never claim an existing class was altered without consent.`,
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
                    } else if (call.name === "reset_membership_calculator") {
                      const args = (call.args as any) || {};
                      const confirmedByUser = args.confirmedByUser === true;
                      const reason = typeof args.reason === "string" ? args.reason.trim().slice(0, 160) : undefined;

                      if (!confirmedByUser) {
                        logToFile("Tool call reset_membership_calculator blocked pending explicit confirmation");
                        result = {
                          success: false,
                          resetExecuted: false,
                          requiresConfirmation: true,
                          message: "Confirmation required before resetting the calculator. Warmly ask the user to confirm whether they want to clear the current calculator selections, temporary schedules, objections, and pending proposal to start from scratch. Do not reset until they confirm.",
                        };
                      } else {
                        const cleanDefault = sanitizeCustomMembershipSelection(DISCOVER_VOYAGER_DEFAULT_SELECTION);
                        sessionMembershipState = cleanDefault;
                        const breakdown = calculateCustomMembershipPrice(cleanDefault);

                        logToFile(`Tool call reset_membership_calculator executed (isFreeTier=${breakdown.isFreeTier})`);
                        safeSend(clientWs, {
                          voiceAssistantAction: {
                            type: "reset_membership_calculator",
                            payload: {
                              confirmedByUser: true,
                              reason: reason || "voice_reset_confirmed",
                            },
                          },
                        });

                        result = {
                          success: true,
                          resetExecuted: true,
                          requiresConfirmation: false,
                          restoredSelection: cleanDefault,
                          pricing: {
                            formattedPrice: breakdown.formattedPrice,
                            billingCycle: cleanDefault.billingCycle,
                            currency: cleanDefault.currency,
                            isFreeTier: breakdown.isFreeTier,
                            freeBenefitsIncluded: "English diagnostic + 1 free monthly hour with Voyager",
                          },
                          message: "Membership calculator reset complete! Restored to the initial $0 Discover Voyager state (1 free monthly hour with Voyager + free English diagnostic; 0 paid services; all temporary schedules, availability selections, objections, warning indicators, and pending negotiations cleared; personal info, active membership, purchased hours, payments, and finalized agreements preserved). Completely forget all previous calculator selections, schedules, objections, and negotiations—never bring them back—and warmly invite the user to design a fresh plan from scratch.",
                        };
                      }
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
                
                const responseSummary = responses
                  .map((r: any) => `${r.name}:${r.response?.error ? "err" : "ok"}`)
                  .join(",");
                logToFile(`Sending toolResponse back to Gemini (count=${responses.length}, tools=[${responseSummary}])`);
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

    // Server-side session usage accounting & quota guard (preserves non-billable interactions)
    let sessionIsNonBillable =
      isNonBillableOnboarding ||
      sessionLessonId === "foundational-discover-voyager" ||
      sessionLessonId === "foundational-english-placement";
    let lastUsageTickMs = Date.now();
    const sessionStartedMs = Date.now();
    const GUEST_MAX_SESSION_MS = 10 * 60 * 1000; // 10 minutes cap for unauthenticated public onboarding

    const flushSessionUsage = (checkQuota: boolean) => {
      const now = Date.now();
      const deltaSec = Math.floor((now - lastUsageTickMs) / 1000);
      if (deltaSec <= 0) return;
      lastUsageTickMs = now;

      if (clientIsPaused) return;

      if (caller.isGuest) {
        if (now - sessionStartedMs > GUEST_MAX_SESSION_MS) {
          logSecurityEvent("WS_GUEST_SESSION_CAP", { principalKey });
          safeSend(clientWs, {
            sessionEnded: true,
            info:
              sessionLang === "ES"
                ? "La sesión de introducción para invitados finalizó. Inicia sesión gratis para continuar con Voyager."
                : "Guest onboarding session limit reached. Sign in free to continue with Voyager.",
          });
          safeClose(clientWs);
        }
        return;
      }

      const updated = recordServerUsageSeconds(caller.uid, deltaSec, sessionIsNonBillable);
      if (
        checkQuota &&
        !sessionIsNonBillable &&
        !caller.isAdmin &&
        updated.activeEducationalSeconds >= updated.monthlyLimitSeconds
      ) {
        logSecurityEvent("WS_QUOTA_EXCEEDED", {
          uid: caller.uid,
          usedSeconds: updated.activeEducationalSeconds,
          limitSeconds: updated.monthlyLimitSeconds,
        });
        safeSend(clientWs, {
          sessionEnded: true,
          isQuotaNotice: true,
          info:
            sessionLang === "ES"
              ? "Has alcanzado tu límite mensual de práctica educativa con Voyager. Las interacciones informativas y el diagnóstico siguen siendo gratuitas."
              : "You have reached your monthly educational Voyager allowance. Informational guidance and assessments remain free.",
        });
        safeClose(clientWs);
      }
    };

    const usageTimer = setInterval(() => {
      flushSessionUsage(true);
    }, 15_000);

    let clientAudioFrames = 0;
    clientWs.on("message", async (data) => {
      try {
        const rawStr = data.toString();
        if (rawStr.length > 260_000) {
          logSecurityEvent("WS_OVERSIZED_MESSAGE", { principalKey, size: rawStr.length });
          safeSend(clientWs, { error: "Message payload exceeds allowed size." });
          return;
        }
        const payload = JSON.parse(rawStr);
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
          return;
        }
        if (payload.pause === true) {
          flushSessionUsage(false);
          clientIsPaused = true;
          ignoreModelTurnUntilUserSpeaks = true;
          logToFile("[Server WS] Client requested silent pause. Suppressed audio/text streaming.");
          return;
        }
        if (payload.resume === true) {
          lastUsageTickMs = Date.now();
          clientIsPaused = false;
          ignoreModelTurnUntilUserSpeaks = false;
          logToFile("[Server WS] Client requested silent resume. Ready for fresh user speech.");
          return;
        }
        if (payload.contextUpdate && typeof payload.contextUpdate === "object") {
          const cu = payload.contextUpdate as Record<string, unknown>;
          const prevPolicy = activeCompiledPolicy;

          if (cu.selectedLang === "EN" || cu.selectedLang === "ES") {
            sessionLang = cu.selectedLang;
          }
          if (isValidContextDomain(cu.domain)) {
            sessionRequestedDomain = cu.domain;
          }
          if (isValidConversationMode(cu.mode)) {
            sessionConversationMode = cu.mode;
          }
          if (cu.voiceSpeed === "slow" || cu.voiceSpeed === "normal" || cu.voiceSpeed === "fast") {
            sessionVoiceSpeed = cu.voiceSpeed;
          }
          if (
            cu.feedbackLevel === "gentle" ||
            cu.feedbackLevel === "balanced" ||
            cu.feedbackLevel === "detailed"
          ) {
            sessionFeedbackLevel = cu.feedbackLevel;
          }
          const prevClientAgeHint = sessionClientAgeHint;
          if (typeof cu.clientAgeHint === "number" && Number.isFinite(cu.clientAgeHint)) {
            const flooredAge = Math.floor(cu.clientAgeHint);
            sessionClientAgeHint = flooredAge;
            confirmedOnboardingAge = flooredAge;
            pendingProposedOnboardingAge = null;
          }
          if (typeof cu.userGoal === "string") {
            sessionUserGoal = cu.userGoal.replace(/[\r\n\0]/g, " ").trim().slice(0, 160);
          }
          if (typeof cu.userLevel === "string") {
            sessionUserLevel = cu.userLevel.replace(/[\r\n\0]/g, " ").trim().slice(0, 40);
          }
          if (typeof cu.academicTone === "boolean") {
            sessionAcademicTone = cu.academicTone;
          }
          const prevLessonTitle = sessionLessonTitle;
          if (typeof cu.activeTab === "string") {
            sessionActiveTab = cu.activeTab.replace(/[\r\n\0]/g, " ").trim().slice(0, 60) || null;
          }
          if (cu.clearActiveLesson === true || (sessionActiveTab && sessionActiveTab !== "chat")) {
            sessionLessonTitle = null;
            sessionLessonId = null;
            sessionLessonLevel = null;
            sessionLessonObjective = null;
            sessionLessonInstructions = null;
          }
          if (sessionActiveTab === "chat" && typeof cu.activeLessonTitle === "string") {
            const cleanedTitle = cu.activeLessonTitle.replace(/[\r\n\0]/g, " ").trim().slice(0, 140);
            sessionLessonTitle = cleanedTitle || null;
            sessionLessonId =
              typeof cu.activeLessonId === "string"
                ? cu.activeLessonId.replace(/[\r\n\0]/g, " ").trim().slice(0, 80) || null
                : sessionLessonId;
            sessionLessonLevel =
              typeof cu.activeLessonLevel === "string"
                ? cu.activeLessonLevel.replace(/[\r\n\0]/g, " ").trim().slice(0, 40) || null
                : sessionLessonLevel;
            sessionLessonObjective =
              typeof cu.activeLessonObjective === "string"
                ? cu.activeLessonObjective.replace(/[\r\n\0]/g, " ").trim().slice(0, 240) || null
                : sessionLessonObjective;
            sessionLessonInstructions =
              typeof cu.activeLessonInstructions === "string"
                ? cu.activeLessonInstructions.replace(/[\r\n\0]/g, " ").trim().slice(0, 400) || null
                : sessionLessonInstructions;
          }
          if (typeof cu.customContextSummary === "string") {
            sessionCustomContextSummary =
              cu.customContextSummary.replace(/[\r\n\0]/g, " ").trim().slice(0, 800) || null;
          }
          const isOnboardingContextActive =
            isCleanProfileDemo ||
            Boolean(sessionCustomContextSummary && sessionCustomContextSummary.includes("ACTIVE WELCOME QUESTIONNAIRE"));
          if ((!caller.isGuest || isOnboardingContextActive) && "verifiedDisplayName" in cu) {
            sessionUserName =
              typeof cu.verifiedDisplayName === "string"
                ? sanitizeVerifiedName(cu.verifiedDisplayName)
                : null;
          }

          const calculatorResetRequested = cu.resetMembershipCalculator === true;
          if (calculatorResetRequested) {
            sessionMembershipState = sanitizeCustomMembershipSelection(DISCOVER_VOYAGER_DEFAULT_SELECTION);
            logToFile("[Server WS] Manual membership calculator reset synced: sessionMembershipState restored to $0 Discover Voyager baseline.");
          }

          const nextPolicy = buildSessionPolicy();
          const toolsChanged =
            prevPolicy.allowedToolNames.join(",") !== nextPolicy.allowedToolNames.join(",");
          const lessonBoundaryChanged = prevLessonTitle !== sessionLessonTitle;
          const ageHintChanged = prevClientAgeHint !== sessionClientAgeHint;
          const hardBoundaryChanged =
            prevPolicy.effectiveDomain !== nextPolicy.effectiveDomain ||
            prevPolicy.commercialAllowed !== nextPolicy.commercialAllowed ||
            prevPolicy.ageTier !== nextPolicy.ageTier ||
            ageHintChanged ||
            prevPolicy.vadConfig.silenceDurationMs !== nextPolicy.vadConfig.silenceDurationMs ||
            toolsChanged ||
            lessonBoundaryChanged;

          if (hardBoundaryChanged && !isTransitioning) {
            isTransitioning = true;
            try {
              if (session) {
                try {
                  session.close();
                } catch {}
                session = null;
              }
              session = await connectSession(currentModel);
              safeSend(clientWs, {
                policyUpdated: {
                  effectiveDomain: activeCompiledPolicy.effectiveDomain,
                  commercialAllowed: activeCompiledPolicy.commercialAllowed,
                  domainDowngraded: activeCompiledPolicy.domainDowngraded,
                  downgradeReason: activeCompiledPolicy.downgradeReason,
                  reconnected: true,
                },
              });
            } catch (reconnErr: any) {
              logToFile(`Policy boundary reconnect failed: ${reconnErr?.message || reconnErr}`);
            } finally {
              isTransitioning = false;
            }
            if (session && pendingTextsDuringTransition.length > 0) {
              const queued = pendingTextsDuringTransition.splice(0, pendingTextsDuringTransition.length);
              for (const queuedText of queued) {
                try {
                  session.sendClientContent({
                    turns: [{ role: "user", parts: [{ text: queuedText }] }],
                    turnComplete: true,
                  });
                } catch (flushErr: any) {
                  logToFile(`Failed to flush queued text after reconnect: ${flushErr?.message || flushErr}`);
                }
              }
            }
          } else {
            activeCompiledPolicy = nextPolicy;
            if (session && !isTransitioning) {
              try {
                const resetNote = calculatorResetRequested
                  ? " [MEMBERSHIP_CALCULATOR_RESET_COMPLETE] The user just clicked 'Comenzar de cero' (Start over) to reset the Membership Calculator back to its initial $0 Discover Voyager state (1 free monthly Voyager hour + free English diagnostic, 0 paid services, 0 bonuses). All temporary schedules, availability selections, objections, warning indicators, pending negotiations, and temporary agreements have been cleared (while personal profile, active membership, purchased hours, completed payments, and finalized agreements remain preserved). Discard ALL previous calculator selections, temporary schedules, objections, and negotiation context—NEVER reintroduce or assume them on future turns."
                  : "";
                const customCtxNote = sessionCustomContextSummary
                  ? ` | Session Context: ${sessionCustomContextSummary}`
                  : "";
                session.sendClientContent({
                  turns: [
                    {
                      role: "user",
                      parts: [
                        {
                          text: `[CONSTITUTIONAL_SESSION_UPDATE] Active Domain: ${nextPolicy.effectiveDomain} | UI Language: ${sessionLang} | Mode: ${sessionConversationMode} | Voice Pacing: ${sessionVoiceSpeed} | Feedback Depth: ${sessionFeedbackLevel} | Verified User Name: ${sessionUserName || "Not available (use neutral greeting; NEVER invent or substitute a name)"}.${customCtxNote}${resetNote} Apply these rules immediately on your next turn without announcing this update.`,
                        },
                      ],
                    },
                  ],
                  turnComplete: false,
                });
              } catch {}
            }
            safeSend(clientWs, {
              policyUpdated: {
                effectiveDomain: activeCompiledPolicy.effectiveDomain,
                commercialAllowed: activeCompiledPolicy.commercialAllowed,
                domainDowngraded: activeCompiledPolicy.domainDowngraded,
                downgradeReason: activeCompiledPolicy.downgradeReason,
                reconnected: false,
              },
            });
          }
          return;
        }
        if (isTransitioning && typeof payload.text === "string" && payload.text.trim().length > 0) {
          pendingTextsDuringTransition.push(payload.text.trim());
          return;
        }
        if (session && !isTransitioning) {
          if (typeof payload.audio === "string" && payload.audio.length > 0) {
            if (clientIsPaused) {
              return;
            }
            if (payload.audio.length > 200_000) {
              logSecurityEvent("WS_OVERSIZED_AUDIO_FRAME", { principalKey });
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
          } else if (typeof payload.text === "string" && payload.text.trim().length > 0) {
            const textRate = checkSlidingRateLimit("ws_text", principalKey, 60_000, 60);
            if (!textRate.allowed) {
              logSecurityEvent("WS_TEXT_RATE_LIMIT", { principalKey });
              safeSend(clientWs, { error: "Message rate limit exceeded. Please wait a moment." });
              return;
            }
            const cleanText = payload.text.slice(0, 24_000);
            if (isServerNonBillablePrompt(cleanText)) {
              flushSessionUsage(false);
              sessionIsNonBillable = true;
            }
            ignoreModelTurnUntilUserSpeaks = false;
            logToFile(`Relaying client text input to Gemini (${cleanText.length} chars).`);
            session.sendClientContent({
              turns: [
                {
                  role: "user",
                  parts: [{ text: cleanText }]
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
      clearInterval(usageTimer);
      releaseSlotOnce();
    });

    clientWs.on("close", () => {
      clearInterval(usageTimer);
      flushSessionUsage(false);
      releaseSlotOnce();
      console.log("Client closed server WebSocket wrapper");
      if (session) {
        try {
          session.close();
        } catch (e) {}
      }
    });
  });

  const LEADS_FILE = path.join(process.cwd(), "leads.json");
  const REVIEWS_FILE = path.join(process.cwd(), "reviews.json");
  const PAYMENTS_FILE = path.join(process.cwd(), "payments.json");
  const COMMERCIAL_OPPS_FILE = path.join(process.cwd(), "commercial_opportunities_demo.json");

  const loadJsonArraySafe = (filePath: string): any[] => {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8") || "[]");
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore corrupted file
    }
    return [];
  };

  const writeJsonPrivate = (filePath: string, data: unknown): void => {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), { encoding: "utf-8", mode: 0o600 });
  };

  const loadCommercialOpps = (): any[] => loadJsonArraySafe(COMMERCIAL_OPPS_FILE);
  const persistCommercialOpps = (list: any[]) => {
    try {
      writeJsonPrivate(COMMERCIAL_OPPS_FILE, list.slice(0, 200));
    } catch (err: any) {
      logToFile(`Warning persisting commercial opportunities: ${err?.message || err}`);
    }
  };

  // Rate limiters by endpoint sensitivity
  const publicLeadRateLimit = createRateLimiter({ name: "public_leads", windowMs: 15 * 60_000, maxRequests: 6 });
  const publicReviewRateLimit = createRateLimiter({ name: "public_reviews", windowMs: 15 * 60_000, maxRequests: 10 });
  const guestTicketRateLimit = createRateLimiter({ name: "guest_ws_ticket", windowMs: 15 * 60_000, maxRequests: 12 });
  const authTicketRateLimit = createRateLimiter({ name: "auth_ws_ticket", windowMs: 15 * 60_000, maxRequests: 30 });
  const paymentRateLimit = createRateLimiter({ name: "payments", windowMs: 15 * 60_000, maxRequests: 15 });
  const commercialRateLimit = createRateLimiter({ name: "commercial", windowMs: 15 * 60_000, maxRequests: 40 });
  const generalApiRateLimit = createRateLimiter({ name: "general_api", windowMs: 60_000, maxRequests: 60 });
  const exportRateLimit = createRateLimiter({ name: "user_export", windowMs: 15 * 60_000, maxRequests: 5 });

  // Stripe Webhook endpoint MUST be mounted BEFORE express.json() to preserve raw payload bytes for HMAC verification
  app.post(
    "/api/webhooks/stripe",
    express.raw({ type: "application/json", limit: "128kb" }),
    (req, res) => {
      try {
        const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || "";
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ""), "utf8");
        const sigHeader = req.headers["stripe-signature"] as string | undefined;

        const verification = verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret);
        if (!verification.valid) {
          res.status(400).json({ error: verification.error || "Invalid webhook signature." });
          return;
        }

        const event = JSON.parse(rawBody.toString("utf8"));
        const eventId = typeof event?.id === "string" ? event.id : "";
        if (!eventId) {
          res.status(400).json({ error: "Missing Stripe event ID." });
          return;
        }

        // Idempotent event handling
        if (hasProcessedStripeWebhookEvent(eventId)) {
          res.status(200).json({ received: true, idempotentReplay: true });
          return;
        }

        const eventType = String(event?.type || "");
        const intentObj = event?.data?.object;
        const intentId = typeof intentObj?.id === "string" ? intentObj.id : "";

        if (eventType === "payment_intent.succeeded" && intentId) {
          const existingIntent = getServerPaymentIntent(intentId);
          if (existingIntent && existingIntent.status !== "succeeded") {
            const receiptId = `REC-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
            markServerPaymentIntentStatus(intentId, "succeeded", receiptId);
            const payments = loadJsonArraySafe(PAYMENTS_FILE);
            if (!payments.some((p) => p?.id === intentId)) {
              payments.push({
                id: intentId,
                receiptId,
                ownerUid: existingIntent.uid,
                recipient: "USA Voyager",
                customerEmail: existingIntent.email,
                amount: existingIntent.amountDecimal,
                currency: existingIntent.currency.toUpperCase(),
                description: existingIntent.description,
                status: "succeeded",
                verifiedViaWebhook: true,
                isDemo: false,
                createdAt: new Date().toISOString(),
              });
              writeJsonPrivate(PAYMENTS_FILE, payments);
            }
          }
          logSecurityEvent("STRIPE_WEBHOOK_PAYMENT_SUCCEEDED", { eventId, intentId });
        } else if (eventType === "payment_intent.payment_failed" && intentId) {
          markServerPaymentIntentStatus(intentId, "failed");
          logSecurityEvent("STRIPE_WEBHOOK_PAYMENT_FAILED", { eventId, intentId });
        }

        markStripeWebhookEventProcessed(eventId);
        res.status(200).json({ received: true });
      } catch (err: any) {
        logSecurityEvent("STRIPE_WEBHOOK_ERROR", { error: err?.message || "parse_error" });
        res.status(400).json({ error: "Invalid webhook payload." });
      }
    }
  );

  app.use(express.json({ limit: "256kb" }));

  // ───────────────────────────────────────────────────────────────────────────
  // AUTHENTICATION, RBAC & SIGNED WEBSOCKET TICKET ENDPOINTS
  // ───────────────────────────────────────────────────────────────────────────

  app.get("/api/auth/me", generalApiRateLimit, requireAuth, (req, res) => {
    const caller = req.caller!;
    const usage = getServerMonthlyUsage(caller.uid);
    res.json({
      authenticated: true,
      uid: caller.uid,
      email: caller.email,
      emailVerified: caller.emailVerified,
      name: caller.name,
      role: caller.role,
      isAdmin: caller.isAdmin,
      isSuperAdmin: caller.isSuperAdmin,
      isInstitutionalAdmin: caller.isInstitutionalAdmin,
      institutionId: caller.institutionId,
      isTeacher: caller.isTeacher,
      usage,
    });
  });

  // Phase 3.1: Server-verified & audited role-context switching (SUPER_ADMIN ONLY)
  app.post("/api/auth/role-context", generalApiRateLimit, requireAuth, (req, res) => {
    const caller = req.caller!;
    const requestedContext = typeof req.body?.roleContext === "string" ? req.body.roleContext : "";
    const decision = authorizeServerSuperAdminRoleSwitch(caller, requestedContext, getClientIp(req));
    if (!decision.allowed) {
      res.status(403).json({
        error: "Role context switching is strictly restricted to the Super Administrator.",
        code: decision.reason,
      });
      return;
    }
    res.json({
      success: true,
      activeRoleContext: decision.normalizedContext,
      actorRole: caller.role,
      auditedAt: new Date().toISOString(),
    });
  });

  app.post("/api/auth/ws-ticket", authTicketRateLimit, requireAuth, (req, res) => {
    const caller = req.caller!;
    const isNonBillableOnboarding = req.body?.isNonBillable === true;
    const issued = issueWsTicket({
      caller,
      ip: getClientIp(req),
      isNonBillableOnboarding,
    });
    res.json({
      ticket: issued.ticket,
      expiresAt: issued.expiresAt,
      role: caller.role,
    });
  });

  app.post("/api/auth/guest-ws-ticket", guestTicketRateLimit, (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      logSecurityEvent("GUEST_WS_ORIGIN_BLOCKED", { ip: getClientIp(req) });
      res.status(403).json({ error: "Cross-origin guest session request rejected." });
      return;
    }
    const ip = getClientIp(req);
    const guestCaller: AuthenticatedCaller = {
      uid: `guest_${Buffer.from(ip).toString("base64url").slice(0, 16)}`,
      email: "",
      emailVerified: false,
      name: "Guest Learner",
      role: "GUEST",
      isAdmin: false,
      isSuperAdmin: false,
      isInstitutionalAdmin: false,
      institutionId: null,
      isTeacher: false,
      isGuest: true,
    };
    const issued = issueWsTicket({
      caller: guestCaller,
      ip,
      isNonBillableOnboarding: true,
    });
    res.json({
      ticket: issued.ticket,
      expiresAt: issued.expiresAt,
      role: "GUEST",
      maxSessionMinutes: 10,
    });
  });

  app.get("/api/user/usage", generalApiRateLimit, requireAuth, (req, res) => {
    const caller = req.caller!;
    res.json({
      success: true,
      usage: getServerMonthlyUsage(caller.uid),
    });
  });

  app.get("/api/user/export", exportRateLimit, requireAuth, (req, res) => {
    const caller = req.caller!;
    const emailLower = caller.email.toLowerCase();
    const myOpps = loadCommercialOpps().filter(
      (o) =>
        o?.ownerUid === caller.uid ||
        (emailLower && caller.emailVerified && String(o?.studentEmail || "").toLowerCase() === emailLower)
    );
    const myPayments = loadJsonArraySafe(PAYMENTS_FILE).filter(
      (p) =>
        p?.ownerUid === caller.uid ||
        (emailLower && caller.emailVerified && String(p?.customerEmail || "").toLowerCase() === emailLower)
    );
    const myLeads = loadJsonArraySafe(LEADS_FILE).filter(
      (l) => emailLower && caller.emailVerified && String(l?.email || "").toLowerCase() === emailLower
    );
    logSecurityEvent("USER_DATA_EXPORTED", { uid: caller.uid });
    res.json({
      exportedAt: new Date().toISOString(),
      account: {
        uid: caller.uid,
        email: caller.email,
        role: caller.role,
      },
      usage: getServerMonthlyUsage(caller.uid),
      commercialOpportunities: myOpps,
      payments: myPayments,
      leads: myLeads,
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // LEADS & REVIEWS (RESTRICTED PUBLIC SUBMISSION + ADMIN-ONLY READ)
  // ───────────────────────────────────────────────────────────────────────────

  app.post("/api/leads", publicLeadRateLimit, attachOptionalAuth, (req, res) => {
    try {
      if (!isAllowedRequestOrigin(req)) {
        logSecurityEvent("LEAD_ORIGIN_BLOCKED", { ip: getClientIp(req) });
        res.status(403).json({ error: "Cross-origin lead submission rejected." });
        return;
      }

      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({ error: "Invalid request payload." });
        return;
      }

      const safeName = typeof body.name === "string" ? body.name.replace(/[<>]/g, "").trim().slice(0, 120) : "";
      const safeEmail = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 160) : "";
      if (!safeName || !safeEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail)) {
        res.status(400).json({ error: "A valid name and email address are required." });
        return;
      }

      const safeCompany = typeof body.company === "string" ? body.company.replace(/[<>]/g, "").trim().slice(0, 120) : "";
      const safePhone = typeof body.phone === "string" ? body.phone.replace(/[^\d+\-() ]/g, "").trim().slice(0, 32) : "";
      const safeNotes = typeof body.notes === "string" ? body.notes.replace(/[<>]/g, "").trim().slice(0, 1000) : "";
      const safeTranscript = Array.isArray(body.chatTranscript)
        ? body.chatTranscript.slice(-40).map((m: any) => ({
            sender: typeof m?.sender === "string" ? m.sender.slice(0, 20) : "user",
            text: typeof m?.text === "string" ? m.text.slice(0, 600) : "",
          }))
        : [];

      const leads = loadJsonArraySafe(LEADS_FILE);
      const newLead = {
        id: `lead_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ownerUid: req.caller?.uid || null,
        name: safeName,
        email: safeEmail,
        company: safeCompany,
        phone: safePhone,
        notes: safeNotes,
        chatTranscript: safeTranscript,
        createdAt: new Date().toISOString(),
      };

      leads.push(newLead);
      writeJsonPrivate(LEADS_FILE, leads);
      logToFile(`Lead captured [${newLead.id}]`);

      const alertSubject = `New Lead Captured: ${safeName}`;
      const alertText = `A new contact lead has been captured by USA VOYAGER:\n\nName: ${safeName}\nEmail: ${safeEmail}\nCompany: ${safeCompany || "N/A"}\nPhone: ${safePhone || "N/A"}\nNotes: ${safeNotes || "N/A"}`;
      googleWorkspace.gmailSendAlert(alertSubject, alertText).catch((err: any) => {
        logToFile(`Gmail lead alert failed: ${err.message || err}`);
      });

      res.status(201).json({
        success: true,
        lead: {
          id: newLead.id,
          name: newLead.name,
          createdAt: newLead.createdAt,
        },
      });
    } catch (error: any) {
      logToFile(`Error capturing lead: ${error.message || error}`);
      res.status(500).json({ error: "Internal server error while saving lead." });
    }
  });

  app.post("/api/reviews", publicReviewRateLimit, attachOptionalAuth, (req, res) => {
    try {
      if (!isAllowedRequestOrigin(req)) {
        res.status(403).json({ error: "Cross-origin review submission rejected." });
        return;
      }

      const body = req.body;
      const numericRating = Number(body?.rating);
      if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
        res.status(400).json({ error: "Rating must be an integer between 1 and 5." });
        return;
      }

      const safeComment = typeof body?.comment === "string" ? body.comment.replace(/[<>]/g, "").trim().slice(0, 1200) : "";
      const safeTranscript = Array.isArray(body?.chatTranscript)
        ? body.chatTranscript.slice(-40).map((m: any) => ({
            sender: typeof m?.sender === "string" ? m.sender.slice(0, 20) : "user",
            text: typeof m?.text === "string" ? m.text.slice(0, 600) : "",
          }))
        : [];

      const reviews = loadJsonArraySafe(REVIEWS_FILE);
      const newReview = {
        id: `review_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ownerUid: req.caller?.uid || null,
        rating: numericRating,
        comment: safeComment,
        chatTranscript: safeTranscript,
        createdAt: new Date().toISOString(),
      };

      reviews.push(newReview);
      writeJsonPrivate(REVIEWS_FILE, reviews);
      logToFile(`Captured review [${newReview.id}]: Rating ${numericRating}/5`);

      const alertSubject = `New USA VOYAGER Conversation Feedback (Rating: ${numericRating}/5)`;
      const alertText = `A user has ended their conversation with USA VOYAGER and submitted feedback:\n\nRating: ${numericRating}/5 Stars\nComment: ${safeComment || "N/A"}\n\nTranscript Preview:\n${safeTranscript.map((m: any) => `[${m.sender?.toUpperCase() || ""}] ${m.text || ""}`).join("\n")}`;
      googleWorkspace.gmailSendAlert(alertSubject, alertText).catch((err: any) => {
        logToFile(`Gmail feedback alert failed: ${err.message || err}`);
      });

      res.status(201).json({
        success: true,
        review: { id: newReview.id, rating: newReview.rating, createdAt: newReview.createdAt },
      });
    } catch (error: any) {
      logToFile(`Error capturing review: ${error.message || error}`);
      res.status(500).json({ error: "Internal server error while saving review." });
    }
  });

  // Strictly restricted to verified ADMIN and SUPER_ADMIN roles
  app.get("/api/leads", generalApiRateLimit, requireAuth, requireRole("ADMIN", "SUPER_ADMIN"), (_req, res) => {
    try {
      res.json({ leads: loadJsonArraySafe(LEADS_FILE) });
    } catch (error: any) {
      logToFile(`Error getting leads: ${error.message || error}`);
      res.status(500).json({ error: "Internal server error while retrieving leads." });
    }
  });

  // ───────────────────────────────────────────────────────────────────────────
  // MEMBERSHIP CALCULATOR CONFIG & VALIDATION
  // ───────────────────────────────────────────────────────────────────────────

  app.get("/api/membership/config", generalApiRateLimit, (_req, res) => {
    res.json({
      success: true,
      config: MEMBERSHIP_ADMIN_PRICING_CONFIG,
    });
  });

  app.post("/api/membership/calculate", generalApiRateLimit, (req, res) => {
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

  app.post("/api/membership/save-demo-selection", commercialRateLimit, requireAuth, (req, res) => {
    try {
      const caller = req.caller!;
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
        `Demo custom membership confirmed [${confirmationId}] acct=${hashIdentifierForLog(caller.uid)} => ${pricing.formattedPrice} (no real charge)`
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

  // ───────────────────────────────────────────────────────────────────────────
  // COMMERCIAL OPPORTUNITIES & ACTIVATION (RBAC + OWNERSHIP + APPROVAL GATE)
  // ───────────────────────────────────────────────────────────────────────────

  app.get("/api/commercial/opportunities", generalApiRateLimit, requireAuth, (req, res) => {
    const caller = req.caller!;
    const all = loadCommercialOpps();

    // Super Administrator (Federico Sandoval) has global visibility (Phase 3.7 / Phase 5)
    if (caller.isSuperAdmin) {
      res.json({
        success: true,
        isDemo: true,
        scope: "GLOBAL_SUPER_ADMIN",
        opportunities: all,
      });
      return;
    }

    // Institutional Administrator: strict institutional tenant isolation (Phase 3.6 / Phase 5)
    if (caller.isInstitutionalAdmin || caller.isAdmin) {
      if (!caller.institutionId) {
        res.json({
          success: true,
          isDemo: true,
          scope: "INSTITUTIONAL_ISOLATED",
          opportunities: [],
        });
        return;
      }
      const scoped = all.filter((o) => o?.institutionId === caller.institutionId);
      res.json({
        success: true,
        isDemo: true,
        scope: "INSTITUTIONAL_ISOLATED",
        institutionId: caller.institutionId,
        opportunities: scoped,
      });
      return;
    }

    // Teachers: only opportunities assigned to them or matching their verified institution
    if (caller.isTeacher) {
      const emailLower = caller.email.toLowerCase();
      const teacherScoped = all.filter(
        (o) =>
          o?.teacherUid === caller.uid ||
          (emailLower && String(o?.teacherEmail || "").toLowerCase() === emailLower) ||
          (caller.institutionId && o?.institutionId === caller.institutionId)
      );
      res.json({
        success: true,
        isDemo: true,
        scope: "TEACHER_SCOPED",
        opportunities: teacherScoped,
      });
      return;
    }

    // Students may ONLY read their own opportunities (strict cross-account isolation)
    const emailLower = caller.email.toLowerCase();
    const own = all.filter(
      (o) =>
        o?.ownerUid === caller.uid ||
        (emailLower && caller.emailVerified && String(o?.studentEmail || "").toLowerCase() === emailLower)
    );
    res.json({
      success: true,
      isDemo: true,
      scope: "STUDENT_SELF",
      opportunities: own,
    });
  });

  app.post("/api/commercial/opportunities", commercialRateLimit, requireAuth, (req, res) => {
    try {
      const caller = req.caller!;
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({ success: false, error: "Invalid opportunity payload." });
        return;
      }

      const id =
        typeof body.id === "string" && /^[a-zA-Z0-9_-]{3,80}$/.test(body.id)
          ? body.id
          : `opp-${Date.now().toString(36)}`;

      const existing = loadCommercialOpps();
      const idx = existing.findIndex((o) => o?.id === id);
      const prevRecord = idx >= 0 ? existing[idx] : null;

      // Cross-account protection: students can only create or modify their own opportunities
      if (!caller.isTeacher && !caller.isAdmin && prevRecord) {
        const ownsByUid = prevRecord.ownerUid && prevRecord.ownerUid === caller.uid;
        const ownsByVerifiedEmail =
          caller.emailVerified &&
          caller.email &&
          String(prevRecord.studentEmail || "").toLowerCase() === caller.email.toLowerCase();
        if (!ownsByUid && !ownsByVerifiedEmail) {
          logSecurityEvent("CROSS_ACCOUNT_OPPORTUNITY_BLOCKED", {
            uid: caller.uid,
            targetOpportunityId: id,
          });
          res.status(403).json({ success: false, error: "You are not authorized to modify this opportunity." });
          return;
        }
      }

      const cleanProposal = sanitizeCustomMembershipSelection(body.proposalSnapshot || body.agreements?.selectedServices);
      const pricingBreakdown = calculateCustomMembershipPrice(cleanProposal);

      // Only verified teachers/admins may set teacherNotes or mark third-party approval as verified
      const safeTeacherNotes =
        caller.isTeacher || caller.isAdmin
          ? typeof body.teacherNotes === "string"
            ? body.teacherNotes.replace(/[<>]/g, "").trim().slice(0, 400)
            : prevRecord?.teacherNotes
          : prevRecord?.teacherNotes;

      const safeApprovalVerified =
        caller.isAdmin || caller.isTeacher
          ? body.approvalVerified === true || prevRecord?.approvalVerified === true
          : prevRecord?.approvalVerified === true;

      const safeRecord = {
        ...body,
        id,
        ownerUid: prevRecord?.ownerUid || (caller.isTeacher || caller.isAdmin ? body.ownerUid || null : caller.uid),
        studentName:
          typeof body.studentName === "string"
            ? body.studentName.replace(/[<>]/g, "").trim().slice(0, 120)
            : caller.name || "Estudiante Voyager",
        studentEmail:
          caller.isTeacher || caller.isAdmin
            ? typeof body.studentEmail === "string"
              ? body.studentEmail.trim().toLowerCase().slice(0, 160)
              : prevRecord?.studentEmail || ""
            : caller.email,
        teacherName:
          typeof body.teacherName === "string"
            ? body.teacherName.replace(/[<>]/g, "").trim().slice(0, 120)
            : "Alejandra François",
        handoffReason:
          typeof body.handoffReason === "string"
            ? body.handoffReason.replace(/[<>]/g, "").trim().slice(0, 300)
            : undefined,
        teacherNotes: safeTeacherNotes,
        approvalVerified: safeApprovalVerified,
        institutionId:
          prevRecord?.institutionId ??
          caller.institutionId ??
          (caller.isSuperAdmin && typeof body.institutionId === "string" ? body.institutionId.slice(0, 80) : null),
        proposalSnapshot: cleanProposal,
        pricingBreakdown,
        updatedAt: new Date().toISOString(),
        isDemo: true,
      };

      const next = idx >= 0 ? existing.map((o, i) => (i === idx ? safeRecord : o)) : [safeRecord, ...existing];
      persistCommercialOpps(next);

      res.json({ success: true, isDemo: true, opportunity: safeRecord });
    } catch (error: any) {
      logToFile(`Error saving commercial opportunity: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to save commercial opportunity." });
    }
  });

  app.post("/api/commercial/activate", paymentRateLimit, requireAuth, (req, res) => {
    try {
      const caller = req.caller!;
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({ success: false, error: "Invalid activation payload." });
        return;
      }

      const closingMode = ["full_sale", "partial_sale", "assisted_sale"].includes(body.closingMode)
        ? body.closingMode
        : "full_sale";

      const opp = body.opportunity && typeof body.opportunity === "object" ? body.opportunity : null;
      const selection = sanitizeCustomMembershipSelection(
        opp?.proposalSnapshot || body.customSelection || opp?.agreements?.selectedServices
      );
      const serverBreakdown = calculateCustomMembershipPrice(selection);

      // Server-side minor & third-party approval enforcement for paid activation
      if (!serverBreakdown.isFreeTier && closingMode !== "assisted_sale") {
        const approvalCheck = evaluateThirdPartyApprovalGate({
          requiresApproval: body.requiresApproval ?? opp?.agreements?.approvalContext?.requiresApproval,
          proposalStatus: body.proposalStatus ?? opp?.agreements?.proposalStatus,
          approverRole: body.approverRole ?? opp?.agreements?.approvalContext?.approverRole,
          studentAge: typeof body.studentAge === "number" ? body.studentAge : undefined,
          approvalVerified: caller.isAdmin && body.approvalVerified === true,
          existingOpportunities: loadCommercialOpps(),
          uid: caller.uid,
          email: caller.email,
        });

        if (!approvalCheck.allowed) {
          logSecurityEvent("APPROVAL_GATE_BLOCKED", {
            route: "/api/commercial/activate",
            uid: caller.uid,
            code: approvalCheck.code,
          });
          res.status(403).json({
            success: false,
            code: approvalCheck.code,
            error: approvalCheck.reason,
          });
          return;
        }

        // Phase 5 §5.6 Mandatory Availability Validation Blocking Gate for teacher-led services
        const includesTeacherLed =
          (selection.groupTeacherHours || 0) > 0 || (selection.privateTeacherHours || 0) > 0;
        if (includesTeacherLed) {
          const explicitConflictOrUnverified =
            body.unresolvedSchedulingConflict === true || body.schedulingVerified === false;
          const validationId =
            typeof body.availabilityValidationId === "string" ? body.availabilityValidationId.trim() : "";
          const storedValidation = validationId
            ? serverCommercialWorkflowStore.getSnapshot().availabilityValidations[validationId]
            : null;
          if (
            explicitConflictOrUnverified ||
            (validationId && (!storedValidation || !storedValidation.canProceedToPayment))
          ) {
            logSecurityEvent("MANDATORY_AVAILABILITY_BLOCK", {
              route: "/api/commercial/activate",
              uid: caller.uid,
              validationId: validationId || "none",
            });
            res.status(409).json({
              success: false,
              code: "MANDATORY_AVAILABILITY_CONFLICT_BLOCK",
              error:
                storedValidation?.blockingReason ||
                "Teacher-led services require verified, conflict-free schedule availability before activation.",
            });
            return;
          }
        }

        // Prevent simulated activation of paid memberships in production unless explicitly permitted
        if (!isSimulatedPaymentsAllowed() && !body.verifiedPaymentIntentId) {
          logSecurityEvent("PRODUCTION_SIMULATION_BLOCKED", {
            route: "/api/commercial/activate",
            uid: caller.uid,
          });
          res.status(403).json({
            success: false,
            code: "LIVE_PAYMENT_REQUIRED",
            error: "Verified live Stripe payment is required to activate a paid membership in production.",
          });
          return;
        }
      }

      const confirmationId =
        typeof body.confirmationId === "string" && /^[a-zA-Z0-9_-]{3,80}$/.test(body.confirmationId)
          ? body.confirmationId
          : `DEMO-${Date.now().toString(36)}`;

      const activationIdempotencyKey =
        typeof body.idempotencyKey === "string" && /^[a-zA-Z0-9_:-]{6,120}$/.test(body.idempotencyKey)
          ? body.idempotencyKey
          : null;
      if (activationIdempotencyKey && serverCommercialWorkflowStore.hasProcessedIdempotencyKey(activationIdempotencyKey)) {
        res.json({
          success: true,
          replayed: true,
          isDemo: !body.verifiedPaymentIntentId,
          confirmationId,
          closingMode,
          pricing: serverBreakdown,
          activatedAt: new Date().toISOString(),
        });
        return;
      }

      if (opp) {
        const id =
          typeof opp.id === "string" && /^[a-zA-Z0-9_-]{3,80}$/.test(opp.id)
            ? opp.id
            : `opp-${Date.now().toString(36)}`;
        const existing = loadCommercialOpps();
        const idx = existing.findIndex((o) => o?.id === id);
        const prevRecord = idx >= 0 ? existing[idx] : null;
        if (!caller.isTeacher && !caller.isAdmin && prevRecord?.ownerUid && prevRecord.ownerUid !== caller.uid) {
          res.status(403).json({ success: false, error: "Not authorized to activate another user's opportunity." });
          return;
        }
        const safeOpp = {
          ...opp,
          id,
          ownerUid: prevRecord?.ownerUid || caller.uid,
          institutionId: prevRecord?.institutionId ?? caller.institutionId ?? null,
          studentEmail: caller.isTeacher || caller.isAdmin ? opp.studentEmail || prevRecord?.studentEmail : caller.email,
          proposalSnapshot: selection,
          pricingBreakdown: serverBreakdown,
          closingMode,
          updatedAt: new Date().toISOString(),
          isDemo: !body.verifiedPaymentIntentId,
        };
        const next = idx >= 0 ? existing.map((o, i) => (i === idx ? safeOpp : o)) : [safeOpp, ...existing];
        persistCommercialOpps(next);
      }

      // Update server-authoritative monthly usage allowance for this user
      setServerMonthlyAllowance(caller.uid, Math.max(1, selection.voyagerHours) * 3600);

      logToFile(`Commercial program activated [${confirmationId}] acct=${hashIdentifierForLog(caller.uid)} mode=${closingMode}`);
      res.json({
        success: true,
        isDemo: !body.verifiedPaymentIntentId,
        realChargeProcessed: Boolean(body.verifiedPaymentIntentId),
        confirmationId,
        closingMode,
        pricing: serverBreakdown,
        entitlements: resolveServiceBasedEntitlements({ activeSelection: selection }),
        activatedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      logToFile(`Error activating commercial program: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to record commercial activation." });
    }
  });

  // ───────────────────────────────────────────────────────────────────────────
  // PHASE 5 — COMMERCIAL WORKFLOW, SCHEDULING LOCKS, LIFECYCLE, OBJECTIONS & BI
  // ───────────────────────────────────────────────────────────────────────────

  app.post("/api/commercial/scheduling/validate", commercialRateLimit, requireAuth, (req, res) => {
    try {
      const caller = req.caller!;
      const body = req.body;
      if (!body || typeof body !== "object" || !Array.isArray(body.proposedSlots)) {
        res.status(400).json({ success: false, error: "proposedSlots array is required." });
        return;
      }
      const proposalId =
        typeof body.proposalId === "string" && body.proposalId.trim().length > 0
          ? body.proposalId.trim().slice(0, 80)
          : `prop_draft_${caller.uid}`;
      const teacherAvailabilityById =
        body.teacherAvailabilityById && typeof body.teacherAvailabilityById === "object"
          ? body.teacherAvailabilityById
          : {};
      const groupCapacities =
        body.groupCapacities && typeof body.groupCapacities === "object" ? body.groupCapacities : undefined;

      const result = serverCommercialWorkflowStore.validateAndReserveSchedule({
        customerUid: caller.uid,
        proposalId,
        proposedSlots: body.proposedSlots,
        teacherAvailabilityById,
        groupCapacities,
        acquireHolds: body.acquireHolds !== false,
      });

      const statusCode = result.validation.canProceedToAgreement ? 200 : 409;
      res.status(statusCode).json({
        success: result.validation.canProceedToAgreement,
        validation: result.validation,
        acquiredLocks: result.acquiredLocks,
        lockError: result.lockError ?? null,
      });
    } catch (error: any) {
      logToFile(`Error validating commercial schedule: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to validate scheduling availability." });
    }
  });

  app.post("/api/commercial/proposals", commercialRateLimit, requireAuth, async (req, res) => {
    try {
      const caller = req.caller!;
      const authority = await resolveServerCallerAuthority(caller);
      const body = req.body;
      if (!body || typeof body !== "object" || !body.selection) {
        res.status(400).json({ success: false, error: "selection is required to create a proposal." });
        return;
      }
      const result = serverCommercialWorkflowStore.createProposal({
        caller: authority,
        customerName: typeof body.customerName === "string" ? body.customerName : caller.name || "USA Voyager Member",
        customerEmail: typeof body.customerEmail === "string" ? body.customerEmail : caller.email || "",
        beneficiaryUid: typeof body.beneficiaryUid === "string" ? body.beneficiaryUid : caller.uid,
        beneficiaryAge: typeof body.beneficiaryAge === "number" ? body.beneficiaryAge : null,
        institutionId: caller.institutionId ?? null,
        selection: sanitizeCustomMembershipSelection(body.selection),
        proposedSlots: Array.isArray(body.proposedSlots) ? body.proposedSlots : [],
      });
      if ("errorCode" in result) {
        res.status(result.errorCode === "COMMERCIAL_FIREWALL_BLOCKED" ? 403 : 400).json({
          success: false,
          code: result.errorCode,
          error: result.reason,
        });
        return;
      }
      res.status(201).json({ success: true, proposal: result.proposal });
    } catch (error: any) {
      logToFile(`Error creating commercial proposal: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to create commercial proposal." });
    }
  });

  app.post("/api/commercial/agreements", commercialRateLimit, requireAuth, async (req, res) => {
    try {
      const caller = req.caller!;
      const authority = await resolveServerCallerAuthority(caller);
      const body = req.body;
      if (!body || typeof body !== "object" || typeof body.proposalId !== "string") {
        res.status(400).json({ success: false, error: "proposalId is required." });
        return;
      }
      const result = serverCommercialWorkflowStore.createAgreement({
        proposalId: body.proposalId,
        caller: authority,
        explicitCustomerAcceptance: body.explicitCustomerAcceptance === true,
        explicitRecurringPaymentAuthorized: body.explicitRecurringPaymentAuthorized === true,
        guardianConsentVerified: caller.isAdmin && body.guardianConsentVerified === true,
        availabilityValidationId:
          typeof body.availabilityValidationId === "string" ? body.availabilityValidationId : null,
      });
      if ("errorCode" in result) {
        const statusCode =
          result.errorCode === "COMMERCIAL_FIREWALL_BLOCKED" ||
          result.errorCode === "ADULT_GUARDIAN_AUTHORIZATION_REQUIRED" ||
          result.errorCode === "PROPOSAL_OWNERSHIP_MISMATCH"
            ? 403
            : result.errorCode.includes("AVAILABILITY")
              ? 409
              : 400;
        res.status(statusCode).json({
          success: false,
          code: result.errorCode,
          error: result.reason,
        });
        return;
      }
      res.status(201).json({ success: true, agreement: result.agreement });
    } catch (error: any) {
      logToFile(`Error creating binding agreement: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to create binding commercial agreement." });
    }
  });

  app.post("/api/commercial/agreements/:agreementId/fulfill", paymentRateLimit, requireAuth, (req, res) => {
    try {
      const caller = req.caller!;
      const agreementId = req.params.agreementId;
      const body = req.body || {};
      const existingAgreement = serverCommercialWorkflowStore
        .getSnapshot()
        .agreements.find((a) => a.agreementId === agreementId);
      if (!existingAgreement) {
        res.status(404).json({ success: false, error: "Agreement not found." });
        return;
      }
      if (existingAgreement.customerUid !== caller.uid && !caller.isSuperAdmin) {
        res.status(403).json({ success: false, error: "Not authorized to fulfill this agreement." });
        return;
      }

      const idempotencyKey =
        typeof body.idempotencyKey === "string" && body.idempotencyKey.trim().length >= 6
          ? body.idempotencyKey.trim().slice(0, 120)
          : `fulfill:${agreementId}`;

      // Server-side verification ONLY — never trust client payment success claims
      let paymentVerificationSource:
        | "stripe_server_verified"
        | "sandbox_demo_server_verified"
        | "zero_cost_discover_voyager"
        | "unverified_client_claim" = "unverified_client_claim";
      let verifiedPaymentId = "";
      let serverVerifiedAmountCents = 0;

      if (existingAgreement.totalAmountCents === 0) {
        paymentVerificationSource = "zero_cost_discover_voyager";
        verifiedPaymentId = "FREE_DISCOVER_VOYAGER";
        serverVerifiedAmountCents = 0;
      } else if (typeof body.paymentIntentId === "string" && body.paymentIntentId.trim()) {
        const storedIntent = getServerPaymentIntent(body.paymentIntentId.trim());
        if (storedIntent && storedIntent.status === "succeeded" && storedIntent.uid === existingAgreement.customerUid) {
          paymentVerificationSource = storedIntent.isLiveStripe
            ? "stripe_server_verified"
            : isSimulatedPaymentsAllowed()
              ? "sandbox_demo_server_verified"
              : "unverified_client_claim";
          verifiedPaymentId = storedIntent.paymentIntentId;
          serverVerifiedAmountCents = storedIntent.amountCents;
        }
      }

      const result = serverCommercialWorkflowStore.fulfillAgreement({
        agreementId,
        paymentVerificationSource,
        verifiedPaymentId,
        serverVerifiedAmountCents,
        idempotencyKey,
      });

      if ("errorCode" in result) {
        res.status(result.errorCode === "UNVERIFIED_CLIENT_PAYMENT_REJECTED" ? 402 : 409).json({
          success: false,
          code: result.errorCode,
          error: result.reason,
        });
        return;
      }

      if (result.fulfillment) {
        setServerMonthlyAllowance(
          existingAgreement.customerUid,
          Math.max(1, result.fulfillment.entitlements.voyagerPracticeHoursMonthly) * 3600
        );
      }

      res.json({
        success: true,
        replayed: result.replayed,
        fulfillment: result.fulfillment,
      });
    } catch (error: any) {
      logToFile(`Error fulfilling agreement: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to fulfill commercial agreement." });
    }
  });

  app.post("/api/commercial/objections", commercialRateLimit, requireAuth, (req, res) => {
    try {
      const caller = req.caller!;
      const body = req.body;
      if (!body || typeof body !== "object" || typeof body.message !== "string" || !body.message.trim()) {
        res.status(400).json({ success: false, error: "message is required." });
        return;
      }
      const selectedLang: UiLanguage = body.selectedLang === "ES" ? "ES" : "EN";
      const record = serverCommercialWorkflowStore.recordObjection({
        customerUid: caller.uid,
        institutionId: caller.institutionId ?? null,
        message: body.message.trim().slice(0, 800),
        selectedLang,
      });
      res.json({ success: true, objection: record });
    } catch (error: any) {
      logToFile(`Error logging commercial objection: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to record commercial objection." });
    }
  });

  app.get("/api/membership/lifecycle", generalApiRateLimit, requireAuth, (req, res) => {
    const caller = req.caller!;
    const subscription = serverCommercialWorkflowStore.getSubscription(caller.uid);
    const usage = getServerMonthlyUsage(caller.uid);
    const entitlements = evaluateDiscoverVoyagerEntitlements({
      uid: caller.uid,
      monthKey: usage.monthKey,
      activeEducationalSecondsUsed: usage.activeEducationalSeconds,
      informationalAndCommercialSecondsUsed: usage.informationalSeconds,
      purchasedVoyagerHoursMonthly: Math.max(0, Math.round(usage.monthlyLimitSeconds / 3600) - 1),
    });
    res.json({
      success: true,
      discoverVoyager: DISCOVER_VOYAGER_BASELINE,
      entitlements,
      subscription,
    });
  });

  app.post("/api/membership/lifecycle", commercialRateLimit, requireAuth, async (req, res) => {
    try {
      const caller = req.caller!;
      const authority = await resolveServerCallerAuthority(caller);
      const body = req.body;
      if (!body || typeof body !== "object" || typeof body.action !== "string") {
        res.status(400).json({ success: false, error: "action is required." });
        return;
      }

      if (body.action === "authorize") {
        const result = serverCommercialWorkflowStore.authorizeSubscription({
          customerUid: caller.uid,
          beneficiaryUid: typeof body.beneficiaryUid === "string" ? body.beneficiaryUid : caller.uid,
          beneficiaryAge:
            typeof body.beneficiaryAge === "number" ? body.beneficiaryAge : authority.verifiedAge,
          caller: authority,
          authorizingAdultUid: caller.uid,
          guardianConsentVerified: caller.isAdmin && body.guardianConsentVerified === true,
          institutionId: caller.institutionId ?? null,
          selection: sanitizeCustomMembershipSelection(body.selection),
          explicitRecurringConsent: body.explicitRecurringConsent === true,
          termsDisclosed: body.termsDisclosed === true,
        });
        if ("errorCode" in result) {
          res.status(403).json({ success: false, code: result.errorCode, error: result.reason });
          return;
        }
        res.json({ success: true, subscription: result.subscription });
        return;
      }

      const targetUid =
        typeof body.customerUid === "string" && (caller.isSuperAdmin || caller.isInstitutionalAdmin)
          ? body.customerUid
          : caller.uid;

      let mutation: any;
      if (body.action === "modify") {
        mutation = {
          type: "modify",
          newSelection: sanitizeCustomMembershipSelection(body.selection),
          reason: typeof body.reason === "string" ? body.reason.slice(0, 240) : undefined,
        };
      } else if (body.action === "pause" || body.action === "resume" || body.action === "cancel") {
        mutation = {
          type: body.action,
          reason: typeof body.reason === "string" ? body.reason.slice(0, 240) : undefined,
        };
      } else if (body.action === "confirm_material_change") {
        mutation = {
          type: "confirm_material_change",
          explicitConsent: body.explicitConsent === true,
          reason: typeof body.reason === "string" ? body.reason.slice(0, 240) : undefined,
        };
      } else {
        res.status(400).json({ success: false, error: "Unsupported membership lifecycle action." });
        return;
      }

      const result = serverCommercialWorkflowStore.mutateSubscription({
        customerUid: targetUid,
        caller: authority,
        action: mutation,
      });
      if ("errorCode" in result) {
        res.status(result.errorCode === "UNAUTHORIZED_MEMBERSHIP_MUTATION" ? 403 : 400).json({
          success: false,
          code: result.errorCode,
          error: result.reason,
        });
        return;
      }
      res.json({ success: true, subscription: result.subscription });
    } catch (error: any) {
      logToFile(`Error mutating membership lifecycle: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to update membership lifecycle." });
    }
  });

  app.get("/api/commercial/reports", generalApiRateLimit, requireAuth, async (req, res) => {
    try {
      const caller = req.caller!;
      const authority = await resolveServerCallerAuthority(caller);
      const requestedInstitutionId =
        typeof req.query.institutionId === "string" && req.query.institutionId.trim()
          ? req.query.institutionId.trim().slice(0, 80)
          : null;

      const decision = serverCommercialWorkflowStore.generateIntelligenceReport({
        caller: authority,
        requestedInstitutionId,
      });

      if (!decision.allowed || !decision.report) {
        logSecurityEvent("COMMERCIAL_REPORT_ACCESS_DENIED", {
          uid: caller.uid,
          reason: decision.reason,
          requestedInstitutionId: requestedInstitutionId || "none",
        });
        res.status(403).json({
          success: false,
          code: decision.reason,
          error: "You are not authorized to access this commercial intelligence report.",
        });
        return;
      }

      res.json({
        success: true,
        report: decision.report,
        auditId: decision.auditEntry.auditId,
      });
    } catch (error: any) {
      logToFile(`Error generating commercial intelligence report: ${error?.message || error}`);
      res.status(500).json({ success: false, error: "Failed to generate commercial report." });
    }
  });

  // ───────────────────────────────────────────────────────────────────────────
  // PAYMENT PROCESSING (SERVER-AUTHORITATIVE PRICING + APPROVAL GATE + IDEMPOTENCY)
  // ───────────────────────────────────────────────────────────────────────────

  app.post("/api/create-payment-intent", paymentRateLimit, requireAuth, async (req, res) => {
    try {
      const caller = req.caller!;
      const body = req.body || {};

      // 1. Enforce server-side minor & third-party approval gate
      const approvalCheck = evaluateThirdPartyApprovalGate({
        requiresApproval: body.requiresApproval ?? body.approvalContext?.requiresApproval,
        proposalStatus: body.proposalStatus,
        approverRole: body.approverRole ?? body.approvalContext?.approverRole,
        studentAge: typeof body.studentAge === "number" ? body.studentAge : undefined,
        approvalVerified: caller.isAdmin && body.approvalVerified === true,
        existingOpportunities: loadCommercialOpps(),
        uid: caller.uid,
        email: caller.email,
      });

      if (!approvalCheck.allowed) {
        logSecurityEvent("APPROVAL_GATE_BLOCKED", {
          route: "/api/create-payment-intent",
          uid: caller.uid,
          code: approvalCheck.code,
        });
        res.status(403).json({
          error: approvalCheck.reason,
          code: approvalCheck.code,
        });
        return;
      }

      // 2. Compute authoritative price exclusively on the server (reject client manipulation)
      const clientAmountCents =
        body.amount !== undefined && body.amount !== null ? Math.round(Number(body.amount)) : undefined;

      const authoritative = resolveAuthoritativePaymentAmount({
        customSelection: body.customSelection,
        optionType: typeof body.optionType === "string" ? body.optionType : undefined,
        closingMode: typeof body.closingMode === "string" ? body.closingMode : undefined,
        refundPolicyAcceptedForUnconfirmed: body.refundPolicyAcceptedForUnconfirmed === true,
        currency: typeof body.currency === "string" ? body.currency : "usd",
        clientAmountCents,
        itemCount: typeof body.itemCount === "number" ? body.itemCount : undefined,
      });

      if (!authoritative.valid) {
        logSecurityEvent("PAYMENT_MANIPULATION_BLOCKED", {
          route: "/api/create-payment-intent",
          uid: caller.uid,
          submittedAmountCents: clientAmountCents,
          expectedAmountCents: authoritative.amountCents,
          optionType: body.optionType,
          reason: authoritative.error,
        });
        res.status(400).json({
          error: authoritative.error || "Invalid payment amount or selection.",
          code: "PAYMENT_AMOUNT_INVALID",
          expectedAmountCents: authoritative.amountCents,
        });
        return;
      }

      if (authoritative.amountCents <= 0) {
        res.status(400).json({
          error: "Free selections ($0) do not require payment processing.",
          code: "ZERO_AMOUNT_NO_PAYMENT_NEEDED",
        });
        return;
      }

      // 3. Idempotency check
      const idempotencyKey =
        typeof body.idempotencyKey === "string" && /^[a-zA-Z0-9_-]{8,128}$/.test(body.idempotencyKey)
          ? body.idempotencyKey
          : undefined;
      if (idempotencyKey) {
        const existingIntent = findPaymentIntentByIdempotencyKey(caller.uid, idempotencyKey);
        if (existingIntent) {
          res.json({
            paymentIntentId: existingIntent.paymentIntentId,
            amountCents: existingIntent.amountCents,
            currency: existingIntent.currency,
            isLiveStripe: existingIntent.isLiveStripe,
            idempotentReplay: true,
          });
          return;
        }
      }

      const safeCustomerName = caller.name || (typeof body.customerName === "string" ? body.customerName.trim().slice(0, 100) : "Voyager Student");
      const safeCustomerEmail = caller.email || (typeof body.customerEmail === "string" ? body.customerEmail.trim().slice(0, 120) : "");
      const safeOptionType = typeof body.optionType === "string" ? body.optionType.trim().slice(0, 40) : authoritative.source;

      const secretKey = process.env.STRIPE_SECRET_KEY;
      if (secretKey) {
        try {
          const form = new URLSearchParams();
          form.set("amount", String(authoritative.amountCents));
          form.set("currency", authoritative.currency);
          form.set("description", authoritative.description || "USA Voyager Membership");
          if (safeCustomerEmail) form.set("receipt_email", safeCustomerEmail);
          form.set("metadata[uid]", caller.uid);
          form.set("metadata[customerName]", safeCustomerName);
          form.set("metadata[optionType]", safeOptionType);
          form.set("metadata[provider]", "USA Voyager");

          const headers: Record<string, string> = {
            Authorization: `Bearer ${secretKey}`,
            "Content-Type": "application/x-www-form-urlencoded",
          };
          if (idempotencyKey) {
            headers["Idempotency-Key"] = `voyager_${caller.uid}_${idempotencyKey}`;
          }

          const stripeRes = await fetch("https://api.stripe.com/v1/payment_intents", {
            method: "POST",
            headers,
            body: form.toString(),
          });
          const paymentIntent: any = await stripeRes.json();
          if (!stripeRes.ok || !paymentIntent?.id) {
            throw new Error(paymentIntent?.error?.message || `Stripe HTTP ${stripeRes.status}`);
          }

          recordServerPaymentIntent({
            paymentIntentId: paymentIntent.id,
            uid: caller.uid,
            email: safeCustomerEmail,
            amountCents: authoritative.amountCents,
            amountDecimal: authoritative.amountDecimal,
            currency: authoritative.currency,
            description: authoritative.description,
            optionType: safeOptionType,
            isLiveStripe: true,
            status: "created",
            idempotencyKey,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });

          logToFile(`Created live Stripe PaymentIntent [${paymentIntent.id}] acct=${hashIdentifierForLog(caller.uid)} amountCents=${authoritative.amountCents}`);
          res.json({
            clientSecret: paymentIntent.client_secret,
            paymentIntentId: paymentIntent.id,
            amountCents: authoritative.amountCents,
            currency: authoritative.currency,
            isLiveStripe: true,
          });
          return;
        } catch (stripeErr: any) {
          logSecurityEvent("STRIPE_API_ERROR", { uid: caller.uid, error: stripeErr?.message });
          if (!isSimulatedPaymentsAllowed()) {
            res.status(502).json({ error: "Payment gateway temporarily unavailable.", code: "STRIPE_UNAVAILABLE" });
            return;
          }
        }
      }

      // Block simulated payments in production environments
      if (!isSimulatedPaymentsAllowed()) {
        logSecurityEvent("PRODUCTION_SIMULATION_BLOCKED", {
          route: "/api/create-payment-intent",
          uid: caller.uid,
        });
        res.status(503).json({
          error: "Live payment processor is not configured for production.",
          code: "LIVE_STRIPE_REQUIRED",
        });
        return;
      }

      // Authorized Demo / Development simulation bound strictly to server-verified intent ledger
      const mockPaymentIntentId = `pi_voyager_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const mockClientSecret = `${mockPaymentIntentId}_secret_${Math.random().toString(36).substring(2, 7)}`;

      recordServerPaymentIntent({
        paymentIntentId: mockPaymentIntentId,
        uid: caller.uid,
        email: safeCustomerEmail,
        amountCents: authoritative.amountCents,
        amountDecimal: authoritative.amountDecimal,
        currency: authoritative.currency,
        description: authoritative.description,
        optionType: safeOptionType,
        isLiveStripe: false,
        status: "created",
        idempotencyKey,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      logToFile(`Generated Demo PaymentIntent [${mockPaymentIntentId}] acct=${hashIdentifierForLog(caller.uid)} amountCents=${authoritative.amountCents}`);
      res.json({
        clientSecret: mockClientSecret,
        paymentIntentId: mockPaymentIntentId,
        amountCents: authoritative.amountCents,
        currency: authoritative.currency,
        isLiveStripe: false,
        isDemo: true,
        message: "Operating in non-production demo payment mode (no real charge processed).",
      });
    } catch (error: any) {
      logToFile(`Error creating payment intent: ${error.message}`);
      res.status(500).json({ error: "Failed to initialize payment process." });
    }
  });

  app.post("/api/confirm-payment", paymentRateLimit, requireAuth, async (req, res) => {
    try {
      const caller = req.caller!;
      const body = req.body || {};
      const paymentIntentId = typeof body.paymentIntentId === "string" ? body.paymentIntentId.trim() : "";

      if (!paymentIntentId || !/^pi_[a-zA-Z0-9_]+$/.test(paymentIntentId)) {
        res.status(400).json({ error: "A valid server-issued paymentIntentId is required.", code: "INVALID_INTENT_ID" });
        return;
      }

      // 1. Re-verify third-party/minor approval gate on confirmation
      const approvalCheck = evaluateThirdPartyApprovalGate({
        requiresApproval: body.requiresApproval ?? body.approvalContext?.requiresApproval,
        proposalStatus: body.proposalStatus,
        approverRole: body.approverRole ?? body.approvalContext?.approverRole,
        studentAge: typeof body.studentAge === "number" ? body.studentAge : undefined,
        approvalVerified: caller.isAdmin && body.approvalVerified === true,
        existingOpportunities: loadCommercialOpps(),
        uid: caller.uid,
        email: caller.email,
      });

      if (!approvalCheck.allowed) {
        logSecurityEvent("APPROVAL_GATE_BLOCKED", {
          route: "/api/confirm-payment",
          uid: caller.uid,
          code: approvalCheck.code,
        });
        res.status(403).json({ error: approvalCheck.reason, code: approvalCheck.code });
        return;
      }

      // 2. Verify intent exists in server-side ledger and belongs to caller
      let intentRecord = getServerPaymentIntent(paymentIntentId);

      // Preserve demo custom-membership invoice notification flow ONLY in non-production demo mode when customSelection is supplied and validated
      if (!intentRecord && isSimulatedPaymentsAllowed() && body.customSelection && paymentIntentId.startsWith("pi_demo_")) {
        const authoritative = resolveAuthoritativePaymentAmount({
          customSelection: body.customSelection,
          clientAmountCents:
            body.amount !== undefined ? Math.round(Number(body.amount) * 100) : undefined,
        });
        if (authoritative.valid) {
          intentRecord = {
            paymentIntentId,
            uid: caller.uid,
            email: caller.email,
            amountCents: authoritative.amountCents,
            amountDecimal: authoritative.amountDecimal,
            currency: authoritative.currency,
            description: authoritative.description,
            optionType: "custom_membership_demo",
            isLiveStripe: false,
            status: "created",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          recordServerPaymentIntent(intentRecord);
        }
      }

      if (!intentRecord) {
        logSecurityEvent("PAYMENT_UNKNOWN_INTENT_BLOCKED", {
          uid: caller.uid,
          paymentIntentId,
        });
        res.status(404).json({
          error: "Payment intent not found. Initialize payment via /api/create-payment-intent first.",
          code: "INTENT_NOT_FOUND",
        });
        return;
      }

      if (intentRecord.uid !== caller.uid && !caller.isAdmin) {
        logSecurityEvent("CROSS_ACCOUNT_PAYMENT_BLOCKED", {
          uid: caller.uid,
          ownerUid: intentRecord.uid,
          paymentIntentId,
        });
        res.status(403).json({ error: "Not authorized to confirm this payment intent.", code: "FORBIDDEN" });
        return;
      }

      // 3. Reject simulated payments in production
      if (!intentRecord.isLiveStripe && !isSimulatedPaymentsAllowed()) {
        logSecurityEvent("PRODUCTION_SIMULATION_BLOCKED", {
          route: "/api/confirm-payment",
          uid: caller.uid,
          paymentIntentId,
        });
        res.status(403).json({
          error: "Simulated payments cannot activate paid memberships in production.",
          code: "LIVE_PAYMENT_REQUIRED",
        });
        return;
      }

      // 4. Reject client-side amount tampering
      if (body.amount !== undefined && body.amount !== null) {
        const submittedCents = Math.round(Number(body.amount) * 100);
        if (!Number.isFinite(submittedCents) || Math.abs(submittedCents - intentRecord.amountCents) > 1) {
          logSecurityEvent("PAYMENT_MANIPULATION_BLOCKED", {
            route: "/api/confirm-payment",
            uid: caller.uid,
            submittedCents,
            expectedCents: intentRecord.amountCents,
          });
          res.status(400).json({
            error: "Submitted confirmation amount does not match server payment intent.",
            code: "PAYMENT_AMOUNT_MISMATCH",
          });
          return;
        }
      }

      // 5. Idempotency: return existing receipt if already confirmed
      if (intentRecord.status === "succeeded") {
        const existingPayments = loadJsonArraySafe(PAYMENTS_FILE);
        const existingReceipt = existingPayments.find((p) => p?.id === paymentIntentId);
        res.json({
          success: true,
          idempotentReplay: true,
          receiptId: intentRecord.receiptId,
          receipt: existingReceipt || {
            id: paymentIntentId,
            receiptId: intentRecord.receiptId,
            amount: intentRecord.amountDecimal,
            currency: intentRecord.currency.toUpperCase(),
            status: "succeeded",
          },
        });
        return;
      }

      // 6. If live Stripe intent, verify actual Stripe payment status server-side
      if (intentRecord.isLiveStripe && process.env.STRIPE_SECRET_KEY) {
        const verifyRes = await fetch(
          `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`,
          {
            method: "GET",
            headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
          }
        );
        const stripePi: any = await verifyRes.json();
        if (!verifyRes.ok || stripePi?.status !== "succeeded") {
          res.status(402).json({
            error: "Stripe payment has not succeeded yet.",
            code: "STRIPE_PAYMENT_NOT_SUCCEEDED",
            stripeStatus: stripePi?.status || "unknown",
          });
          return;
        }
      }

      const safeLast4 = typeof body.cardLast4 === "string" ? body.cardLast4.replace(/\D/g, "").slice(-4) : "";
      const allowedBrands = new Set(["Visa", "Mastercard", "Amex", "Discover"]);
      const safeBrand = typeof body.cardBrand === "string" && allowedBrands.has(body.cardBrand) ? body.cardBrand : "Visa";
      const safeName = caller.name || (typeof body.customerName === "string" ? body.customerName.trim().slice(0, 100) : "Estudiante");
      const safeEmail = caller.email || intentRecord.email || "";
      const safeDescription = intentRecord.description || "Membresía USA Voyager";
      const safeItemTitle = typeof body.itemTitle === "string" && body.itemTitle.trim() ? body.itemTitle.trim().slice(0, 120) : safeDescription;

      const payments = loadJsonArraySafe(PAYMENTS_FILE);
      const receiptId = `REC-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const record = {
        id: paymentIntentId,
        receiptId,
        ownerUid: caller.uid,
        recipient: "USA Voyager",
        customerName: safeName,
        customerEmail: safeEmail,
        cardLast4: safeLast4.length === 4 ? safeLast4 : "4242",
        cardBrand: safeBrand,
        amount: intentRecord.amountDecimal,
        currency: intentRecord.currency.toUpperCase(),
        description: safeDescription,
        itemTitle: safeItemTitle,
        status: "succeeded",
        isDemo: !intentRecord.isLiveStripe,
        realChargeProcessed: intentRecord.isLiveStripe,
        createdAt: new Date().toISOString(),
      };

      payments.push(record);
      writeJsonPrivate(PAYMENTS_FILE, payments);
      markServerPaymentIntentStatus(paymentIntentId, "succeeded", receiptId);

      logToFile(
        `Payment recorded acct=${hashIdentifierForLog(caller.uid)}: ${record.amount} ${record.currency} [Receipt: ${receiptId}, live=${intentRecord.isLiveStripe}]`
      );

      const alertSubject = `💳 Pago Recibido USA Voyager: $${record.amount.toFixed(2)} ${record.currency} - ${safeItemTitle}`;
      const alertText = `Nuevo pago procesado para USA Voyager:\n\nReceptor: USA Voyager\nCliente: ${safeName}\nEmail: ${safeEmail}\nPlan: ${safeItemTitle}\nMonto: $${record.amount.toFixed(2)} ${record.currency}\nID Transacción: ${record.id}\nNo. Recibo: ${receiptId}\nTarjeta: ${record.cardBrand} **** ${record.cardLast4}\nModo: ${intentRecord.isLiveStripe ? "LIVE STRIPE" : "DEMO"}\nFecha: ${new Date().toLocaleString()}`;

      googleWorkspace.gmailSendAlert(alertSubject, alertText).catch((err: any) => {
        logToFile(`Gmail payment alert failed: ${err.message || err}`);
      });

      res.json({ success: true, receiptId, receipt: record });
    } catch (error: any) {
      logToFile(`Error confirming payment: ${error.message}`);
      res.status(500).json({ error: "Failed to confirm payment." });
    }
  });

  app.get("/api/payments/my-receipts", generalApiRateLimit, requireAuth, (req, res) => {
    const caller = req.caller!;
    const all = loadJsonArraySafe(PAYMENTS_FILE);
    if (caller.isAdmin) {
      res.json({ success: true, receipts: all });
      return;
    }
    const emailLower = caller.email.toLowerCase();
    const own = all.filter(
      (p) =>
        p?.ownerUid === caller.uid ||
        (emailLower && caller.emailVerified && String(p?.customerEmail || "").toLowerCase() === emailLower)
    );
    res.json({ success: true, receipts: own });
  });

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

  if (process.env.NODE_ENV !== "production") {
    let viteServer: any = null;
    let viteInitError: any = null;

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

    const viteReady = import("vite")
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: false,
            ws: false,
            watch: null,
          },
          appType: "spa",
        })
      )
      .then((vite) => {
        viteServer = vite;
        logToFile("Vite dev middleware initialized.");
        return vite;
      })
      .catch((err) => {
        viteInitError = err;
        logToFile(`Vite initialization error: ${err?.stack || err}`);
        console.error("Vite initialization error:", err);
        throw err;
      });

    app.use(async (req, res, next) => {
      try {
        const vite = viteServer || (await viteReady);
        if (vite) {
          return vite.middlewares(req, res, next);
        }
        next(viteInitError);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  server.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
  });
}

startServer();
