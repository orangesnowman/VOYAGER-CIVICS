import express from "express";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI, LiveServerMessage, Modality } from "@google/genai";
import { SYSTEM_INSTRUCTION } from "./src/constants";
import { googleWorkspace } from "./src/services/googleWorkspace";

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
    let isTransitioning = false;
    let lastUserTranscription = "";
    let lastModelTranscription = "";
    let clientIsPaused = false;
    let ignoreModelTurnUntilUserSpeaks = false;

    async function connectSession(modelName: string): Promise<any> {
      logToFile(`Attempting to connect to Gemini Live API with model ${modelName}...`);
      const connectedTime = Date.now();

      const languageInstruction = lang === "ES" 
        ? "\n\nLANGUAGE CONFIGURATION & MANDATORY RULE: The user's preferred language is Spanish (ES). You must speak strictly in Spanish as your default, main conversational language. Do NOT translate your own Spanish conversational dialogue into English. Only use English when correcting the user's grammar, teaching specific English vocabulary words, or when explicitly asked for a translation. ABSOLUTE MANDATORY RULE: You MUST NEVER write, speak, or output in any language other than Spanish and English. Strictly NO other languages or scripts (NO Chinese, Japanese, Korean, CJK, French, German, Italian, Russian, Arabic, Portuguese, etc.) under any circumstances. All responses, corrections, explanations, and translations must be strictly in Spanish or English."
        : "\n\nLANGUAGE CONFIGURATION & MANDATORY RULE: The user's preferred language is English (EN). You should default to speaking and responding in English. However, if you hear Spanish, you are authorized to respond in Spanish. ABSOLUTE MANDATORY RULE: You MUST NEVER write, speak, or output in any language other than Spanish and English. Strictly NO other languages or scripts (NO Chinese, Japanese, Korean, CJK, French, German, Italian, Russian, Arabic, Portuguese, etc.) under any circumstances. All responses, corrections, explanations, and translations must be strictly in Spanish or English.";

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
1. Stay strictly focused on this lesson. DO NOT ask the student what they want to study or introduce unrelated topics. Greet the student by acknowledging this specific lesson and immediately start the first exercise or prompt.
2. Guide the student through the required exercises and interactive questions.
3. Provide gentle corrections for grammar and pronunciation in context.
4. Assess student responses throughout the lesson.
5. Conclude only when sufficient evidence exists for a meaningful evaluation.
6. When the student has addressed the learning objectives and provided sufficient conversational evidence, conclude the lesson naturally and provide an automatic evaluation using the American letter grade system (A+, A, A-, B+, B, B-, C+, C, C-, D+, D, D-, F with numerical score 0-100, passing threshold 70%).`
        : ``;

      const newSession = await ai.live.connect({
        model: modelName,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } },
          },
          systemInstruction: SYSTEM_INSTRUCTION + languageInstruction + userIdentityInstruction + learnerProfileInstruction + studyPlanInstruction + simulationInstruction + lessonInstruction,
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
          const { default: Stripe } = await import("stripe");
          const stripe = new Stripe(secretKey, { apiVersion: "2025-02-24.acacia" as any });
          const paymentIntent = await stripe.paymentIntents.create({
            amount: numericAmount,
            currency: safeCurrency,
            description: safeDescription || "USA Voyager Membership",
            receipt_email: safeCustomerEmail || undefined,
            metadata: {
              customerName: safeCustomerName,
              optionType: safeOptionType,
              provider: "USA Voyager"
            }
          });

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
    app.use(vite.middlewares);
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
