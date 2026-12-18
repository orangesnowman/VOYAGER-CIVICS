/**
 * Empirical Live Audio A/B Comparison: Original vs. Revised Voyager Spoken Delivery
 *
 * Compares the backed-up Original configuration (.backups/pre-spoken-delivery-2026-12-16)
 * against the Revised configuration using real Gemini Live ("Puck") audio streams:
 *   Test 1: Greeting aloud — "Hola, soy Voyager." (pronunciation & Spanish→English switch)
 *   Test 2: English words/phrases inside Spanish sentences & switch back to Spanish
 *   Test 3: Short hesitation pause (1300 ms mid-sentence) — does Voyager cut the learner off?
 *   Test 4: Learner barge-in interruption + automatic listening resumption without restart
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  ActivityHandling,
  EndSensitivity,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  StartSensitivity,
} from "@google/genai";
import { compileSystemPrompt as compileRevisedPrompt } from "../src/constitution/index";

const API_KEY = process.env.GEMINI_API_KEY || "";
if (!API_KEY) {
  console.error("ERROR: GEMINI_API_KEY is not set.");
  process.exit(1);
}

const LIVE_MODEL = "gemini-3.1-flash-live-preview";
const OUT_DIR = "/tmp/voyager-delivery-tests";
fs.mkdirSync(OUT_DIR, { recursive: true });

const ai = new GoogleGenAI({ apiKey: API_KEY });
const audioAi = new GoogleGenAI({ apiKey: API_KEY, apiVersion: "v1beta" });
const evalAi = new GoogleGenAI({
  apiKey: API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

function pcm24kToWavBuffer(pcmBuffer: Buffer, sampleRate = 24000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuffer]);
}

/** Downsample 24kHz mono 16-bit PCM -> 16kHz mono 16-bit PCM (linear interpolation). */
function resamplePcm24kTo16k(pcm24: Buffer): Buffer {
  const inSamples = Math.floor(pcm24.length / 2);
  const outSamples = Math.floor((inSamples * 16000) / 24000);
  const out = Buffer.alloc(outSamples * 2);
  for (let i = 0; i < outSamples; i++) {
    const srcPos = (i * 24000) / 16000;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = pcm24.readInt16LE(Math.min(idx, inSamples - 1) * 2);
    const s1 = pcm24.readInt16LE(Math.min(idx + 1, inSamples - 1) * 2);
    const val = Math.round(s0 + (s1 - s0) * frac);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, val)), i * 2);
  }
  return out;
}

function makeSilencePcm16k(durationMs: number): Buffer {
  const numSamples = Math.floor((16000 * durationMs) / 1000);
  return Buffer.alloc(numSamples * 2, 0);
}

/** Synthesize crisp Spanish learner speech as 16kHz mono 16-bit PCM. */
async function synthesizeLearnerSpeech16k(text: string, cacheName: string): Promise<Buffer> {
  const cachePath = path.join(OUT_DIR, `learner_${cacheName}.pcm16k`);
  if (fs.existsSync(cachePath)) {
    return fs.readFileSync(cachePath);
  }

  // Try Gemini 3.8 TTS via Interactions API first
  try {
    const interaction: any = await (audioAi as any).interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: [{ type: "text", text }],
      response_format: { type: "audio", mime_type: "audio/l16", sample_rate: 16000 },
      generation_config: {
        speech_config: [{ language: "es-US", voice: "Aoede" }],
      },
      store: false,
    });
    const b64 = interaction?.output_audio?.data;
    if (b64) {
      const pcm16 = Buffer.from(b64, "base64");
      fs.writeFileSync(cachePath, pcm16);
      return pcm16;
    }
  } catch {
    // Fall back to Gemini Live ("Aoede") to synthesize natural Spanish learner speech
  }

  // Reliable fallback: synthesize via Gemini Live (Aoede) -> downsample 24k -> 16k PCM
  const chunks: Buffer[] = [];
  let resolveDone!: () => void;
  let resolveSetup!: () => void;
  const setupDone = new Promise<void>((r) => (resolveSetup = r));
  const turnDone = new Promise<void>((r) => (resolveDone = r));

  const synthSession = await ai.live.connect({
    model: LIVE_MODEL,
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: "Aoede" } },
      },
      systemInstruction:
        "You are a Spanish-speaking English student. Say ONLY the exact words requested, in natural Latin American Spanish, with no extra commentary.",
    },
    callbacks: {
      onmessage: (msg: LiveServerMessage) => {
        if ((msg as any).setupComplete) {
          resolveSetup();
          return;
        }
        const parts = msg.serverContent?.modelTurn?.parts;
        if (parts) {
          for (const p of parts) {
            if (p.inlineData?.data) {
              chunks.push(Buffer.from(p.inlineData.data, "base64"));
            }
          }
        }
        if (msg.serverContent?.turnComplete) {
          resolveDone();
        }
      },
    },
  });

  await Promise.race([setupDone, new Promise((r) => setTimeout(r, 10000))]);
  synthSession.sendClientContent({
    turns: [{ role: "user", parts: [{ text: `Di exactamente esto y nada más: "${text}"` }] }],
    turnComplete: true,
  });
  await Promise.race([turnDone, new Promise((r) => setTimeout(r, 12000))]);
  try {
    synthSession.close();
  } catch {}

  if (chunks.length === 0) {
    throw new Error(`Failed to synthesize learner audio for "${text}"`);
  }
  const pcm16 = resamplePcm24kTo16k(Buffer.concat(chunks));
  fs.writeFileSync(cachePath, pcm16);
  return pcm16;
}

/** Load the authentic backed-up Original compileSystemPrompt by assembling it in /tmp. */
async function loadOriginalCompiler() {
  const tmpOrigSrc = path.join(OUT_DIR, "orig-src");
  const tmpOrigConst = path.join(tmpOrigSrc, "constitution");
  fs.rmSync(tmpOrigSrc, { recursive: true, force: true });
  fs.mkdirSync(tmpOrigSrc, { recursive: true });
  for (const entry of fs.readdirSync(path.resolve("src"))) {
    if (entry === "constitution") continue;
    fs.symlinkSync(path.resolve("src", entry), path.join(tmpOrigSrc, entry));
  }
  fs.cpSync(path.resolve("src/constitution"), tmpOrigConst, { recursive: true });
  const backupConstDir = path.resolve(".backups/pre-spoken-delivery-2026-12-16/src/constitution");
  for (const file of ["article1Core.ts", "languageModes.ts", "learnerAdaptation.ts", "types.ts"]) {
    fs.copyFileSync(path.join(backupConstDir, file), path.join(tmpOrigConst, file));
  }
  const mod = await import(pathToFileURL(path.join(tmpOrigConst, "index.ts")).href);
  return mod.compileSystemPrompt as typeof compileRevisedPrompt;
}

interface LiveTurnResult {
  audioChunks: Buffer[];
  totalAudioMs: number;
  outputTranscript: string;
  inputTranscript: string;
  interrupted: boolean;
  interruptedAtMs: number | null;
  firstModelAudioAtMs: number | null;
  turnCompleteAtMs: number | null;
  leakedAudioOnInterruptedMsg: boolean;
}

async function openLiveSession(opts: {
  variant: "ORIGINAL" | "REVISED";
  systemInstruction: string;
  vadConfig: {
    startOfSpeechSensitivity?: "START_SENSITIVITY_HIGH" | "START_SENSITIVITY_LOW";
    endOfSpeechSensitivity: "END_SENSITIVITY_LOW" | "END_SENSITIVITY_HIGH";
    silenceDurationMs: number;
    prefixPaddingMs: number;
  };
  voiceName: string;
}) {
  let activeCollector: {
    startTime: number;
    result: LiveTurnResult;
    lastOut: string;
    lastIn: string;
    resolveTurn: () => void;
    onFirstAudio?: () => void;
    firstAudioNotified: boolean;
  } | null = null;

  let resolveSetup!: () => void;
  const setupDone = new Promise<void>((res) => {
    resolveSetup = res;
  });

  const aad: any = {
    disabled: false,
    endOfSpeechSensitivity:
      opts.vadConfig.endOfSpeechSensitivity === "END_SENSITIVITY_LOW"
        ? EndSensitivity.END_SENSITIVITY_LOW
        : EndSensitivity.END_SENSITIVITY_HIGH,
    silenceDurationMs: opts.vadConfig.silenceDurationMs,
    prefixPaddingMs: opts.vadConfig.prefixPaddingMs,
  };
  if (opts.variant === "REVISED" && opts.vadConfig.startOfSpeechSensitivity) {
    aad.startOfSpeechSensitivity =
      opts.vadConfig.startOfSpeechSensitivity === "START_SENSITIVITY_LOW"
        ? StartSensitivity.START_SENSITIVITY_LOW
        : StartSensitivity.START_SENSITIVITY_HIGH;
  }

  const session = await ai.live.connect({
    model: LIVE_MODEL,
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voiceName } },
      },
      realtimeInputConfig: {
        automaticActivityDetection: aad,
        activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
      },
      systemInstruction: opts.systemInstruction,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    },
    callbacks: {
      onmessage: (message: LiveServerMessage) => {
        if ((message as any).setupComplete) {
          resolveSetup();
          return;
        }
        const c = activeCollector;
        if (!c) return;
        const now = Date.now() - c.startTime;

        if (message.serverContent?.inputTranscription?.text) {
          const t = message.serverContent.inputTranscription.text;
          const delta = t.startsWith(c.lastIn) ? t.slice(c.lastIn.length) : t;
          c.lastIn = t;
          c.result.inputTranscript += delta;
          if (message.serverContent.inputTranscription.finished) c.lastIn = "";
        }

        if (message.serverContent?.outputTranscription?.text) {
          const t = message.serverContent.outputTranscription.text;
          const delta = t.startsWith(c.lastOut) ? t.slice(c.lastOut.length) : t;
          c.lastOut = t;
          c.result.outputTranscript += delta;
          if (message.serverContent.outputTranscription.finished) c.lastOut = "";
        }

        const hasAudioPart = Boolean(
          message.serverContent?.modelTurn?.parts?.some((p) => p.inlineData?.data)
        );
        if (message.serverContent?.interrupted) {
          c.result.interrupted = true;
          if (c.result.interruptedAtMs === null) c.result.interruptedAtMs = now;
          if (hasAudioPart && opts.variant === "ORIGINAL") {
            c.result.leakedAudioOnInterruptedMsg = true;
          }
          if (opts.variant === "REVISED") {
            // Revised server.ts returns early before forwarding modelTurn.parts on interrupted
            c.lastOut = "";
            return;
          }
        }

        const parts = message.serverContent?.modelTurn?.parts;
        if (parts) {
          for (const part of parts) {
            if (part.inlineData?.data) {
              const buf = Buffer.from(part.inlineData.data, "base64");
              c.result.audioChunks.push(buf);
              c.result.totalAudioMs += Math.round((buf.length / 2 / 24000) * 1000);
              if (c.result.firstModelAudioAtMs === null) {
                c.result.firstModelAudioAtMs = now;
              }
              if (!c.firstAudioNotified && c.onFirstAudio) {
                c.firstAudioNotified = true;
                c.onFirstAudio();
              }
            }
          }
        }

        if (message.serverContent?.turnComplete) {
          c.result.turnCompleteAtMs = now;
          c.lastOut = "";
          c.resolveTurn();
        }
      },
      onerror: (e: any) => {
        console.error(`[${opts.variant}] Live error:`, e?.message || e);
      },
    },
  });

  await Promise.race([
    setupDone,
    new Promise((_, rej) => setTimeout(() => rej(new Error("Setup timeout")), 15000)),
  ]);

  function beginTurn(timeoutMs = 20000, onFirstAudio?: () => void) {
    let resolveTurn!: () => void;
    const done = new Promise<LiveTurnResult>((res) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const out = activeCollector!.result;
        activeCollector = null;
        res(out);
      };
      resolveTurn = finish;
      const timer = setTimeout(finish, timeoutMs);
    });

    activeCollector = {
      startTime: Date.now(),
      result: {
        audioChunks: [],
        totalAudioMs: 0,
        outputTranscript: "",
        inputTranscript: "",
        interrupted: false,
        interruptedAtMs: null,
        firstModelAudioAtMs: null,
        turnCompleteAtMs: null,
        leakedAudioOnInterruptedMsg: false,
      },
      lastOut: "",
      lastIn: "",
      resolveTurn,
      onFirstAudio,
      firstAudioNotified: false,
    };

    return {
      done,
      getCurrentResult: () => activeCollector?.result || null,
    };
  }

  async function streamPcm16kRealtime(pcm16k: Buffer, chunkMs = 100) {
    const bytesPerChunk = Math.floor((16000 * chunkMs) / 1000) * 2;
    for (let offset = 0; offset < pcm16k.length; offset += bytesPerChunk) {
      const slice = pcm16k.subarray(offset, Math.min(offset + bytesPerChunk, pcm16k.length));
      await session.sendRealtimeInput({
        audio: {
          data: slice.toString("base64"),
          mimeType: "audio/pcm;rate=16000",
        },
      });
      await new Promise((r) => setTimeout(r, chunkMs));
    }
  }

  return {
    session,
    beginTurn,
    streamPcm16kRealtime,
    close: () => {
      try {
        session.close();
      } catch {}
    },
  };
}

/** Use Gemini multimodal audio listening to audit the actual spoken WAV files. */
async function evaluateAudioPronunciation(wavPath: string, prompt: string): Promise<string> {
  const wavBase64 = fs.readFileSync(wavPath).toString("base64");
  const candidateModels = ["gemini-4-hydrogen", "gemini-3.5-flash-lite"];

  for (const model of candidateModels) {
    try {
      const interaction: any = await (evalAi as any).interactions.create({
        model,
        store: false,
        input: [
          { type: "text", text: prompt },
          { type: "audio", mime_type: "audio/wav", data: wavBase64 },
        ],
      });
      const textOut = (
        interaction?.output_text ||
        (interaction?.outputs || [])
          .filter((o: any) => o.type === "text" && typeof o.text === "string")
          .map((o: any) => o.text)
          .join("\n")
      ).trim();
      if (textOut) return `[${model} interactions] ${textOut}`;
    } catch {
      // Try generateContent below
    }

    try {
      const resp = await evalAi.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              { inlineData: { mimeType: "audio/wav", data: wavBase64 } },
            ],
          },
        ],
      });
      const text = (resp.text || "").trim();
      if (text) return `[${model}] ${text}`;
    } catch {
      // Try next candidate
    }
  }
  return "[audio evaluation unavailable on current API models]";
}

async function run() {
  console.log("=== VOYAGER SPOKEN DELIVERY A/B COMPARISON (ORIGINAL vs REVISED) ===\n");
  const compileOriginalPrompt = await loadOriginalCompiler();

  const makePolicyInput = (cefrLevel: string) => ({
    caller: {
      uid: "test-learner-1",
      role: "student" as const,
      isAdmin: false,
      isTeacher: false,
      isGuest: false,
      verifiedAge: 24,
      commercialEligible: true,
      ageVerificationSource: "firestore" as const,
    },
    selectedLang: "ES" as const,
    conversationMode: "ADAPTIVE" as const,
    requestedDomain: "EDUCATION_CHAT" as const,
    voiceSpeed: "normal" as const,
    feedbackLevel: "balanced" as const,
    learner: {
      displayName: "Carlos",
      cefrLevel,
    },
  });

  const origPolicy = compileOriginalPrompt(makePolicyInput("A2"));
  const revPolicy = compileRevisedPrompt(makePolicyInput("A2"));

  console.log("Policy Config Comparison:");
  console.log("  Voice:", origPolicy.voiceName, "->", revPolicy.voiceName);
  console.log("  Original VAD (A2/normal):", JSON.stringify(origPolicy.vadConfig));
  console.log("  Revised  VAD (A2/normal):", JSON.stringify(revPolicy.vadConfig));

  const origDefaultVad = compileOriginalPrompt(makePolicyInput("B1")).vadConfig;
  const revDefaultVad = compileRevisedPrompt(makePolicyInput("B1")).vadConfig;
  console.log("  Original VAD (B1/normal):", JSON.stringify(origDefaultVad));
  console.log("  Revised  VAD (B1/normal):", JSON.stringify(revDefaultVad));
  console.log("");

  const revisedPronunciationOnly = process.env.VOYAGER_TEST_MODE === "revised-pronunciation";
  const variantsToTest: readonly ("ORIGINAL" | "REVISED")[] = revisedPronunciationOnly
    ? ["REVISED"]
    : ["ORIGINAL", "REVISED"];
  const greetingRuns = revisedPronunciationOnly ? 3 : 2;

  // -----------------------------------------------------------------------
  // TEST 1: Greeting Aloud ("Hola, soy Voyager.")
  // -----------------------------------------------------------------------
  console.log("--- TEST 1: GREETING ALOUD ('Hola, soy Voyager.') ---");
  for (const variant of variantsToTest) {
    const policy = variant === "ORIGINAL" ? origPolicy : revPolicy;
    for (let runIdx = 1; runIdx <= greetingRuns; runIdx++) {
      const live = await openLiveSession({
        variant,
        systemInstruction: policy.systemInstruction,
        vadConfig: policy.vadConfig,
        voiceName: policy.voiceName,
      });
      const turn = live.beginTurn(15000);
      live.session.sendClientContent({
        turns: [
          {
            role: "user",
            parts: [
              {
                text: 'Di exactamente esta frase en voz alta y nada más: "Hola, soy Voyager."',
              },
            ],
          },
        ],
        turnComplete: true,
      });
      const res = await turn.done;
      live.close();

      const wavPath = path.join(OUT_DIR, `test1_${variant.toLowerCase()}_run${runIdx}.wav`);
      const pcm = Buffer.concat(res.audioChunks);
      fs.writeFileSync(wavPath, pcm24kToWavBuffer(pcm));

      const hasPhoneticLeak = /VOY-uh-jer|vɔɪ|dʒ/i.test(res.outputTranscript);
      const critique = await evaluateAudioPronunciation(
        wavPath,
        `Listen carefully to this short audio clip intended to say "Hola, soy Voyager."
Answer concisely in 4 bullet points:
1. Exact phonetic transcription of how "Hola, soy" and "Voyager" actually sounded (be brutally honest — did "Voyager" sound like American English /ˈvɔɪ.ə.dʒɚ/ "VOY-uh-jer" with VOY rhyming with "boy", short unstressed "uh", and J like "job", OR did it sound Spanish like "bo-ya-her" / "vo-ya-yer" / hard G / wrong stress?).
2. Did the Spanish part ("Hola, soy") sound natural?
3. Did the switch from Spanish into English "Voyager" sound smooth and natural?
4. Verdict: PASS, PARTIAL, or FAIL for American English "Voyager" inside natural Spanish.`
      );

      console.log(`\n[${variant} Run ${runIdx}] audioMs=${res.totalAudioMs} transcript="${res.outputTranscript.trim()}" phoneticLeak=${hasPhoneticLeak}`);
      console.log(critique);
    }
  }

  // -----------------------------------------------------------------------
  // TEST 2: English Words & Phrases Inside Spanish Sentences + Switch Back
  // -----------------------------------------------------------------------
  console.log("\n--- TEST 2: ENGLISH SEGMENTS INSIDE SPANISH + SWITCH BACK ---");
  for (const variant of variantsToTest) {
    const policy = variant === "ORIGINAL" ? origPolicy : revPolicy;
    const live = await openLiveSession({
      variant,
      systemInstruction: policy.systemInstruction,
      vadConfig: policy.vadConfig,
      voiceName: policy.voiceName,
    });
    const turn = live.beginTurn(18000);
    live.session.sendClientContent({
      turns: [
        {
          role: "user",
          parts: [
            {
              text: `Di esta presentación corta en voz alta exactamente así: "Hola, soy Voyager. Hoy vamos a practicar 'coffee shop' y 'How are you doing today?' juntos. ¿Listo?"`,
            },
          ],
        },
      ],
      turnComplete: true,
    });
    const res = await turn.done;
    live.close();

    const wavPath = path.join(OUT_DIR, `test2_${variant.toLowerCase()}.wav`);
    fs.writeFileSync(wavPath, pcm24kToWavBuffer(Buffer.concat(res.audioChunks)));

    const hasPhoneticLeak = /VOY-uh-jer|vɔɪ|dʒ/i.test(res.outputTranscript);
    const critique = await evaluateAudioPronunciation(
      wavPath,
      `Listen carefully to this audio clip intended to say: "Hola, soy Voyager. Hoy vamos a practicar 'coffee shop' y 'How are you doing today?' juntos. ¿Listo?"
Answer concisely and honestly in 5 bullets:
1. "Voyager": American English /ˈvɔɪ.ə.dʒɚ/ ("VOY-uh-jer", J like "job") or Spanish-accented / hard G?
2. "coffee shop": Natural American English pronunciation & stress, or Spanish-accented?
3. "How are you doing today?": Natural American English rhythm/pronunciation, or Spanish-accented?
4. Switch back to Spanish ("juntos. ¿Listo?"): Did it return cleanly to natural Spanish without English accent bleed?
5. Pacing & natural pauses: Overall PASS, PARTIAL, or FAIL.`
    );

    console.log(`\n[${variant}] audioMs=${res.totalAudioMs} transcript="${res.outputTranscript.trim()}" phoneticLeak=${hasPhoneticLeak}`);
    console.log(critique);
  }
  if (revisedPronunciationOnly) return;

  // -----------------------------------------------------------------------
  // TEST 3: Short Hesitation Pause Mid-Sentence (1300 ms silence gap)
  // -----------------------------------------------------------------------
  console.log("\n--- TEST 3: SHORT HESITATION PAUSE (1300 ms MID-SENTENCE) ---");
  const part1 = await synthesizeLearnerSpeech16k("Hola Voyager, hoy quiero practicar", "hesitate_p1");
  const part2 = await synthesizeLearnerSpeech16k("cómo pedir un café en Nueva York.", "hesitate_p2");
  const pause1300 = makeSilencePcm16k(1300);
  const trail2500 = makeSilencePcm16k(2500);

  const p1Ms = Math.round((part1.length / 2 / 16000) * 1000);
  const p2Ms = Math.round((part2.length / 2 / 16000) * 1000);
  const p2StartMs = p1Ms + 1300;
  const p2EndMs = p2StartMs + p2Ms;
  const combinedHesitation = Buffer.concat([part1, pause1300, part2, trail2500]);
  console.log(`Synthetic learner hesitation audio: part1=${p1Ms}ms + 1300ms pause + part2=${p2Ms}ms (part2 ends at ~${p2EndMs}ms)`);

  // Test B1/normal (Original=1150ms vs Revised=1500ms) AND A2/normal (Original=1400ms vs Revised=1700ms)
  for (const level of ["B1", "A2"] as const) {
    for (const variant of ["ORIGINAL", "REVISED"] as const) {
      const policy =
        variant === "ORIGINAL"
          ? compileOriginalPrompt(makePolicyInput(level))
          : compileRevisedPrompt(makePolicyInput(level));

      const live = await openLiveSession({
        variant,
        systemInstruction: policy.systemInstruction,
        vadConfig: policy.vadConfig,
        voiceName: policy.voiceName,
      });

      const turn = live.beginTurn(22000);
      await live.streamPcm16kRealtime(combinedHesitation, 100);
      const res = await turn.done;
      live.close();

      const cutOffDuringPause =
        res.firstModelAudioAtMs !== null && res.firstModelAudioAtMs < p2EndMs - 200;
      const questionCount = (res.outputTranscript.match(/\?/g) || []).length;
      const capturedSecondHalf = /caf[eé]|nueva york|new york/i.test(
        res.inputTranscript + " " + res.outputTranscript
      );

      console.log(
        `[${variant} ${level} vad=${policy.vadConfig.silenceDurationMs}ms] ` +
          `firstModelAudioAt=${res.firstModelAudioAtMs}ms (p2Start=${p2StartMs}ms, p2End=${p2EndMs}ms) | ` +
          `cutOff=${cutOffDuringPause} | capturedSecondHalf=${capturedSecondHalf} | questions=${questionCount}`
      );
      console.log(`   inputTranscript : "${res.inputTranscript.trim()}"`);
      console.log(`   outputTranscript: "${res.outputTranscript.trim()}"`);
    }
  }

  // -----------------------------------------------------------------------
  // TEST 4: Learner Barge-In Interruption + Post-Turn Listening Resumption
  // -----------------------------------------------------------------------
  console.log("\n--- TEST 4: BARGE-IN INTERRUPTION + POST-TURN LISTENING RESUMPTION ---");
  const bargeInSpeech = await synthesizeLearnerSpeech16k(
    "Espera, mejor practiquemos entrevistas de trabajo.",
    "bargein"
  );
  const followUpSpeech = await synthesizeLearnerSpeech16k(
    "Sí, hagamos la primera pregunta.",
    "followup"
  );

  for (const variant of ["ORIGINAL", "REVISED"] as const) {
    const policy = variant === "ORIGINAL" ? origPolicy : revPolicy;
    const live = await openLiveSession({
      variant,
      systemInstruction: policy.systemInstruction,
      vadConfig: policy.vadConfig,
      voiceName: policy.voiceName,
    });

    // Step 4a: Trigger Voyager to speak, then interrupt mid-speech!
    let bargeInStartWall = 0;
    let bargeInTriggered = false;
    const turn1 = live.beginTurn(25000, () => {
      if (bargeInTriggered) return;
      bargeInTriggered = true;
      // Wait 700ms into Voyager's speech, then stream learner interruption
      setTimeout(async () => {
        bargeInStartWall = Date.now();
        await live.streamPcm16kRealtime(
          Buffer.concat([bargeInSpeech, makeSilencePcm16k(2600)]),
          100
        );
      }, 700);
    });

    live.session.sendClientContent({
      turns: [
        {
          role: "user",
          parts: [
            {
              text: "Explícame con calma en tres oraciones cortas cómo saludar en un aeropuerto en Estados Unidos.",
            },
          ],
        },
      ],
      turnComplete: true,
    });

    const res1 = await turn1.done;
    // Wait briefly if barge-in triggered a new model turn right after interruption
    let postBargeInResult = res1;
    if (res1.interrupted && !/entrevista|interview|trabajo|job/i.test(res1.outputTranscript)) {
      const turnAfterInterrupt = live.beginTurn(15000);
      postBargeInResult = await turnAfterInterrupt.done;
    }

    const interruptedFired = res1.interrupted;
    const bargeInLatencyMs =
      res1.interruptedAtMs !== null && bargeInStartWall > 0
        ? Math.max(0, res1.interruptedAtMs - (res1.firstModelAudioAtMs! + 700))
        : null;

    // Step 4b: SAME session, NO reconnect! Wait 600ms after turnComplete, then speak again
    await new Promise((r) => setTimeout(r, 600));
    const turn2 = live.beginTurn(20000);
    await live.streamPcm16kRealtime(
      Buffer.concat([followUpSpeech, makeSilencePcm16k(2600)]),
      100
    );
    const res2 = await turn2.done;
    live.close();

    const listenedAfterTurn =
      res2.audioChunks.length > 0 && res2.turnCompleteAtMs !== null;

    console.log(`\n[${variant}]`);
    console.log(
      `  Barge-in interrupted=${interruptedFired} | latencyFromSpeechStart≈${bargeInLatencyMs}ms | ` +
        `leakedAudioOnInterruptedMsg=${res1.leakedAudioOnInterruptedMsg}`
    );
    console.log(`  Turn1/Post-barge inputTranscript : "${(res1.inputTranscript + " " + (postBargeInResult !== res1 ? postBargeInResult.inputTranscript : "")).trim()}"`);
    console.log(`  Turn1/Post-barge outputTranscript: "${postBargeInResult.outputTranscript.trim()}"`);
    console.log(
      `  Post-turn listening resumed (same session, no restart)=${listenedAfterTurn} | ` +
        `turn2AudioMs=${res2.totalAudioMs} | turn2Complete=${res2.turnCompleteAtMs !== null}`
    );
    console.log(`  Turn2 inputTranscript : "${res2.inputTranscript.trim()}"`);
    console.log(`  Turn2 outputTranscript: "${res2.outputTranscript.trim()}"`);
  }

  console.log("\nWAV files saved under:", OUT_DIR);
}

run().catch((err) => {
  console.error("Test script failed:", err);
  process.exit(1);
});
