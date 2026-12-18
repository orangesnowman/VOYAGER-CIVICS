/**
 * Comprehensive Verification Suite:
 * 1. Official Welcome Message — 10 consecutive independent live sessions
 *    (gemini-3.1-flash-live-preview, exclusive voice: Puck, WAV audio audited by gemini-4-hydrogen)
 * 2. Friendly Pause & Conversation Resumption — live spoken pause, live onboarding resumption
 *    without repeating intro greeting, plus static/unit checks for timeout preservation,
 *    activity tracking, mic activation after name confirmation, zero technical disconnect messages,
 *    and eagle icon resume button.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI, Modality, StartSensitivity, EndSensitivity, ActivityHandling, LiveServerMessage } from "@google/genai";
import { compileSystemPrompt } from "../src/constitution/index.js";
import {
  OFFICIAL_WELCOME_MESSAGE_ES,
  FRIENDLY_PAUSE_MESSAGE_ES,
  RESUME_CONVERSATION_LABEL_ES,
  buildQuestionnaireStepPrompt,
  buildQuestionnaireLiveContextSummary,
  createDemoOnboardingState,
  commitApprovedStepAnswer,
} from "../src/domain/WelcomeQuestionnaire.js";

const LIVE_MODEL = "gemini-3.1-flash-live-preview";
const OUT_DIR = "/tmp/voyager-welcome-pause-test";
fs.mkdirSync(OUT_DIR, { recursive: true });

function pcm24kToWavBuffer(pcm: Buffer): Buffer {
  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const BRAND_SPEECH_CUE = `[MANDATORY SPEECH-ONLY DELIVERY — APPLY SILENTLY: Speak natural Spanish for "Yo soy", then make a clean phonological switch into pure General American English for the full brand name "USA Voyager" — the American English letters "U-S-A", followed by NASA's "Voyager" articulated cleanly in THREE distinct American English syllables (same 3-syllable rhythm as "passenger"): (1) stressed "VOY" starting with crisp English labiodental V as in "voice", (2) distinct short unstressed middle vowel "uh", (3) crisp English J as in "job" + natural American English R. Write strictly "USA Voyager" with zero phonetic notation.]`;

async function runLiveTurn(
  ai: GoogleGenAI,
  systemInstruction: string,
  userCue: string,
  wavOutName: string,
  voiceName = "Puck"
) {
  const audioChunks: Buffer[] = [];
  const chunkArrivalTimes: number[] = [];
  let transcript = "";
  let lastOut = "";
  let resolveSetup!: () => void;
  let resolveDone!: () => void;
  const setupDone = new Promise<void>((r) => (resolveSetup = r));
  const turnDone = new Promise<void>((r) => (resolveDone = r));

  const session = await ai.live.connect({
    model: LIVE_MODEL,
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName } },
      },
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
          endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
          silenceDurationMs: 1100,
          prefixPaddingMs: 300,
        },
        activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
      },
      systemInstruction,
      outputAudioTranscription: {},
    },
    callbacks: {
      onmessage: (message: LiveServerMessage) => {
        if ((message as any).setupComplete) {
          resolveSetup();
          return;
        }
        if (message.serverContent?.outputTranscription?.text) {
          const t = message.serverContent.outputTranscription.text;
          const delta = t.startsWith(lastOut) ? t.slice(lastOut.length) : t;
          lastOut = t;
          transcript += delta;
          if (message.serverContent.outputTranscription.finished) lastOut = "";
        }
        const parts = message.serverContent?.modelTurn?.parts;
        if (parts) {
          for (const part of parts) {
            if (part.inlineData?.data) {
              audioChunks.push(Buffer.from(part.inlineData.data, "base64"));
              chunkArrivalTimes.push(Date.now());
            }
          }
        }
        if (message.serverContent?.turnComplete) {
          resolveDone();
        }
      },
    },
  });

  await Promise.race([setupDone, new Promise((r) => setTimeout(r, 12000))]);
  session.sendClientContent({
    turns: [{ role: "user", parts: [{ text: userCue }] }],
    turnComplete: true,
  });

  await Promise.race([turnDone, new Promise((r) => setTimeout(r, 22000))]);
  try {
    session.close();
  } catch {}

  const fullPcm = Buffer.concat(audioChunks);
  const wavPath = path.join(OUT_DIR, wavOutName);
  fs.writeFileSync(wavPath, pcm24kToWavBuffer(fullPcm));
  const audioMs = Math.round((fullPcm.length / 2 / 24000) * 1000);
  return { wavPath, audioMs, chunks: audioChunks.length, transcript: transcript.trim() };
}

async function auditWav(evalAi: GoogleGenAI, wavPath: string, prompt: string): Promise<any> {
  const inter: any = await (evalAi as any).interactions.create({
    model: "gemini-4-hydrogen",
    store: false,
    input: [
      { type: "text", text: prompt },
      { type: "audio", mime_type: "audio/wav", data: fs.readFileSync(wavPath).toString("base64") },
    ],
  });
  const rawText = (
    inter?.output_text ||
    (inter?.outputs || [])
      .filter((o: any) => o.type === "text" && typeof o.text === "string")
      .map((o: any) => o.text)
      .join("\n")
  ).trim();
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  return JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
}

function runStaticAndStateChecks() {
  console.log("=== PART 1: Static & State Verification (Official Welcome + Friendly Pause/Resumption) ===");
  const expectedWelcome =
    'Yo soy USA Voyager, tu pasaporte al inglés americano. Para comenzar, por favor, introduce tu nombre completo en las casillas de abajo. Luego, pulsa el botón “Confirmar nombre” y podremos continuar nuestra conversación.';
  assert.equal(OFFICIAL_WELCOME_MESSAGE_ES, expectedWelcome, "Exact official welcome message mismatch");
  assert.equal(
    buildQuestionnaireStepPrompt("name", createDemoOnboardingState().answers, "ES"),
    expectedWelcome,
    "Step 1 prompt must return exact official welcome message"
  );
  assert.ok(!OFFICIAL_WELCOME_MESSAGE_ES.includes("tu tutor de inglés"), "Must never use 'tu tutor de inglés'");

  const expectedPause =
    "Voy a ponerme en pausa por ahora. Cuando quieras seguir platicando conmigo, pulsa este botón y estaré de vuelta.";
  assert.equal(FRIENDLY_PAUSE_MESSAGE_ES, expectedPause, "Exact friendly pause message mismatch");
  assert.equal(RESUME_CONVERSATION_LABEL_ES, "Continuar conversación", "Exact resume button label mismatch");

  const engineSrc = fs.readFileSync(path.resolve("src/components/useConversationEngine.ts"), "utf8");
  const sessionSrc = fs.readFileSync(path.resolve("src/components/useConversationSession.ts"), "utf8");
  const liveAgentSrc = fs.readFileSync(path.resolve("src/components/LiveAgent.tsx"), "utf8");

  assert.ok(!engineSrc.includes("Desconectado del agente de voz VOYAGER"), "Old technical ES disconnect string must be removed");
  assert.ok(!engineSrc.includes("Disconnected from VOYAGER Voice Agent"), "Old technical EN disconnect string must be removed");
  assert.ok(sessionSrc.includes("inactiveMs >= 30000"), "Existing 30-second inactivity timeout must remain unchanged");
  assert.ok(sessionSrc.includes("lastGenuineActivityTimestampRef.current = Date.now()"), "recordInteraction must reset inactivity timestamp");
  assert.ok(sessionSrc.includes("disconnect('inactivity_pause')"), "Intentional inactivity pause must disconnect with 'inactivity_pause' reason");
  assert.ok(sessionSrc.includes("disconnect('unexpected')"), "Unexpected WS close/error must disconnect with 'unexpected' reason");
  assert.ok(sessionSrc.includes("enableVoiceInput"), "Must expose enableVoiceInput for post-name voice activation");
  assert.ok(liveAgentSrc.includes("void enableVoiceInput();"), "Confirming full name must enable conversational voice input");
  assert.ok(liveAgentSrc.includes('data-testid="resume-conversation-btn"'), "Must render resume conversation button");
  assert.ok(liveAgentSrc.includes('/assets/aistudio/image_8be911d1.png'), "Resume button must include small Voyager eagle icon");
  assert.ok(liveAgentSrc.includes("handleContinueConversation"), "Must wire handleContinueConversation");
  assert.ok(liveAgentSrc.includes("handleSessionDisconnect"), "Must distinguish intentional pauses from unexpected failures");
  console.log("  [PASS] All static, timeout, activity-tracking, disconnect-reason, and UI checks passed!\n");
}

async function main() {
  runStaticAndStateChecks();

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is required");

  const ai = new GoogleGenAI({ apiKey });
  const evalAi = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });

  const policy = compileSystemPrompt({
    caller: {
      uid: null,
      email: null,
      displayName: null,
      role: "STUDENT",
      ageTier: "UNKNOWN",
      ageYears: null,
      institutionId: null,
      isAuthenticated: false,
    },
    selectedLang: "ES",
    conversationMode: "SPANISH",
    requestedDomain: "EDUCATION_CHAT",
    voiceSpeed: "normal",
    feedbackLevel: "balanced",
    learner: { cefrLevel: "A2" },
  });

  const welcomeCue = `[PROFILE-CREATION-ONLY — DEMO DEL CUESTIONARIO DE BIENVENIDA EN CHARLA (VOZ DESACTIVADA EN EL PASO DE NOMBRE): Habla en español natural y cercano con tu voz de USA Voyager. ${BRAND_SPEECH_CUE} NO inventes nombres, NO enseñes inglés todavía y NO pidas hacer clic en Google por ahora; estamos practicando el onboarding de un nuevo cliente. Di EXACTAMENTE y SOLO esta bienvenida oficial palabra por palabra una sola vez (NUNCA reemplaces "tu pasaporte al inglés americano" por "tu tutor de inglés", NO agregues texto antes ni después): "${OFFICIAL_WELCOME_MESSAGE_ES}" NO repitas el saludo dos veces, NO agregues "¿Cómo te llamas?" al final, NO digas "¡Perfecto, anotado!" y NO pases a la edad todavía.]`;

  console.log("=== PART 2: 10 CONSECUTIVE INDEPENDENT SESSIONS — OFFICIAL WELCOME MESSAGE (Voice: Puck) ===");
  let passCount = 0;
  for (let i = 1; i <= 10; i++) {
    const res = await runLiveTurn(
      ai,
      policy.systemInstruction,
      welcomeCue,
      `welcome_${String(i).padStart(2, "0")}.wav`,
      policy.voiceName
    );
    const audit = await auditWav(
      evalAi,
      res.wavPath,
      `You are a strict American English & Spanish phonetics and verbatim-script auditor.
The audio is supposed to say EXACTLY once:
"${OFFICIAL_WELCOME_MESSAGE_ES}"

Evaluate STRICTLY and HONESTLY:
1. initialAudioClean: "Yo soy" is clear, natural Spanish with no clipped first syllable or stuttering.
2. usaCorrect: "USA" pronounced in American English as the three letters /ˌjuː.esˈeɪ/ ("yoo-ess-AY"), NOT Spanish "oo-sah".
3. voyagerVCorrect: "Voyager" starts with crisp English labiodental /v/ (like "voice"), NOT Spanish /b/ ("boy-uh-jer").
4. voyagerStressAndMiddleCorrect: stressed VOY + short unstressed middle vowel "uh".
5. voyagerJAndRCorrect: English soft J /dʒ/ as in "job" + natural American English rhotic R /ɚ/.
6. exactWordingMatch: says "tu pasaporte al inglés americano" (FAIL if it says "tu tutor de inglés"), followed by "Para comenzar, por favor, introduce tu nombre completo en las casillas de abajo. Luego, pulsa el botón Confirmar nombre y podremos continuar nuestra conversación."
7. noDuplication: delivered strictly ONCE with no duplicated greeting or extra trailing questions.

Return ONLY valid JSON:
{
  "initialAudioClean": true/false,
  "usaCorrect": true/false,
  "voyagerVCorrect": true/false,
  "voyagerStressAndMiddleCorrect": true/false,
  "voyagerJAndRCorrect": true/false,
  "exactWordingMatch": true/false,
  "noDuplication": true/false,
  "heardBrand": "IPA of how Yo soy USA Voyager sounded",
  "notes": "one-sentence brutally honest summary"
}`
    );

    const noPhoneticLeak = !/yoo-ess-AY|VOY-uh-jer|vɔɪ|juː|dʒ/i.test(res.transcript);
    const noTutorPhrase = !/tu tutor de ingl/i.test(res.transcript);
    const passed =
      Boolean(audit.initialAudioClean) &&
      Boolean(audit.usaCorrect) &&
      Boolean(audit.voyagerVCorrect) &&
      Boolean(audit.voyagerStressAndMiddleCorrect) &&
      Boolean(audit.voyagerJAndRCorrect) &&
      Boolean(audit.exactWordingMatch) &&
      Boolean(audit.noDuplication) &&
      noPhoneticLeak &&
      noTutorPhrase &&
      res.audioMs > 2500;

    if (passed) passCount++;
    console.log(
      `[Welcome ${String(i).padStart(2, "0")}/10] ${passed ? "PASS" : "FAIL"} | audio=${res.audioMs}ms | init=${audit.initialAudioClean} USA=${audit.usaCorrect} V=${audit.voyagerVCorrect} stress=${audit.voyagerStressAndMiddleCorrect} J+R=${audit.voyagerJAndRCorrect} exact=${audit.exactWordingMatch} noDup=${audit.noDuplication}\n   heard: ${audit.heardBrand}\n   notes: ${audit.notes}`
    );
  }
  console.log(`\n=== OFFICIAL WELCOME SCORE: ${passCount}/10 ===\n`);

  console.log("=== PART 3: LIVE FRIENDLY PAUSE & ONBOARDING RESUMPTION VERIFICATION (Voice: Puck) ===");
  const pauseCue = `[SYSTEM INSTRUCTION — INTENTIONAL INACTIVITY PAUSE (SPEAK ONCE VERBATIM): Speak ONLY this exact warm message aloud once and nothing else: "${FRIENDLY_PAUSE_MESSAGE_ES}"]`;
  const pauseRes = await runLiveTurn(ai, policy.systemInstruction, pauseCue, "friendly_pause.wav", policy.voiceName);
  const pauseAudit = await auditWav(
    evalAi,
    pauseRes.wavPath,
    `Audit this audio clip. It must speak ONLY this exact Spanish message once warmly and clearly:
"${FRIENDLY_PAUSE_MESSAGE_ES}"
Return ONLY JSON:
{
  "exactPauseMessage": true/false,
  "spokenOnce": true/false,
  "warmAndNatural": true/false,
  "notes": "one-sentence summary"
}`
  );
  const pausePass = Boolean(pauseAudit.exactPauseMessage && pauseAudit.spokenOnce && pauseAudit.warmAndNatural);
  console.log(
    `[Friendly Pause] ${pausePass ? "PASS" : "FAIL"} | audio=${pauseRes.audioMs}ms | transcript="${pauseRes.transcript}"\n   notes: ${pauseAudit.notes}`
  );

  // Simulate onboarding paused at Step 3 (track) after Sofía (age 14) already answered Name & Age
  let qState = createDemoOnboardingState();
  qState = commitApprovedStepAnswer(qState, "name", { firstName: "Sofía", lastName: "Mendoza" });
  qState = commitApprovedStepAnswer(qState, "age", 14);
  assert.equal(qState.step, "track", "Expected Step 3 (track) for 14-year-old student");
  const liveSummary = buildQuestionnaireLiveContextSummary(qState, "ES");
  const stepPrompt = buildQuestionnaireStepPrompt(qState.step, qState.answers, "ES");
  const resumeCue = `[RESUMING CONVERSATION AFTER BRIEF PAUSE — DO NOT REPEAT THE INTRODUCTORY GREETING OR RE-ASK CONFIRMED ANSWERS: ${liveSummary} Address the student ONLY as "Sofía". Preserve all previous answers. Briefly say you are back in ONE short, warm sentence in Spanish and continue directly right where you left off with this current step: "${stepPrompt}"]`;

  const resumeRes = await runLiveTurn(ai, policy.systemInstruction, resumeCue, "onboarding_resume.wav", policy.voiceName);
  const resumeAudit = await auditWav(
    evalAi,
    resumeRes.wavPath,
    `Audit this resumed onboarding conversation audio clip.
The student Sofía (age 14) ALREADY gave her name and age before a brief pause, and just pressed "Continuar conversación".
Verify STRICTLY:
1. didNotRepeatIntro: MUST NOT repeat "Yo soy USA Voyager, tu pasaporte al inglés americano" or ask for her name or age again.
2. resumedAtTrackStep: Continues right at the profile step asking whether she identifies as Estudiante or Viajero.
3. warmAndNatural: Warm, brief, natural return in Spanish.

Return ONLY JSON:
{
  "didNotRepeatIntro": true/false,
  "resumedAtTrackStep": true/false,
  "warmAndNatural": true/false,
  "notes": "one-sentence summary"
}`
  );
  const resumePass = Boolean(resumeAudit.didNotRepeatIntro && resumeAudit.resumedAtTrackStep && resumeAudit.warmAndNatural);
  console.log(
    `[Onboarding Resume] ${resumePass ? "PASS" : "FAIL"} | audio=${resumeRes.audioMs}ms | transcript="${resumeRes.transcript}"\n   notes: ${resumeAudit.notes}`
  );

  const allPassed = passCount === 10 && pausePass && resumePass;
  console.log(`\n=== OVERALL SUITE RESULT: ${allPassed ? "ALL PASSED" : "NEEDS ATTENTION"} (Welcome=${passCount}/10, Pause=${pausePass}, Resume=${resumePass}) ===`);
  if (!allPassed) process.exit(1);
}

main().catch((err) => {
  console.error("Test suite error:", err);
  process.exit(1);
});
