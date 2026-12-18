/**
 * USA VOYAGER — 10 Consecutive Independent Sessions Pronunciation & Initial Audio Test
 *
 * Tests:
 *   1. AudioPlayback buffering/timing unit tests (prebuffer prevents chunk 1->2 stutter,
 *      suspended AudioContext waits before scheduling, 45ms lead-in + 8ms fade-in prevents
 *      first-word clipping, turnComplete flush works, barge-in stop() cancels cleanly).
 *   2. 10 consecutive independent live Gemini Live sessions (model: gemini-3.1-flash-live-preview,
 *      voice: Puck — unchanged, zero prerecorded audio) delivering:
 *        "Yo soy USA Voyager."
 *      Each session's real 24kHz PCM audio is saved as WAV and strictly audited by
 *      gemini-4-hydrogen audio listening for:
 *        - USA = /ˌjuː.esˈeɪ/ (yoo-ess-AY)
 *        - Voyager = /ˈvɔɪ.ə.dʒɚ/ (English V, stressed VOY, short unstressed uh, J like "job", American R)
 *        - Clean, unclipped, non-stuttering initial audio ("Yo soy...")
 *        - Written transcript strictly displays "USA Voyager" (zero phonetic guide leakage)
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ActivityHandling,
  EndSensitivity,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  StartSensitivity,
} from "@google/genai";
import { compileSystemPrompt } from "../src/constitution/index";
import { AudioPlayback } from "../src/domain/AudioSystem";

const API_KEY = process.env.GEMINI_API_KEY || "";
if (!API_KEY) {
  console.error("ERROR: GEMINI_API_KEY is not set.");
  process.exit(1);
}

const LIVE_MODEL = "gemini-3.1-flash-live-preview";
const OUT_DIR = "/tmp/voyager-usa-name-10x";
fs.mkdirSync(OUT_DIR, { recursive: true });

const ai = new GoogleGenAI({ apiKey: API_KEY });
const evalAi = new GoogleGenAI({
  apiKey: API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

function pcm24kToWavBuffer(pcmBuffer: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function makePcmChunkBase64(durationMs: number, amplitude = 10000): string {
  const samples = Math.floor((24000 * durationMs) / 1000);
  const int16 = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    int16[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / 24000) * amplitude);
  }
  return Buffer.from(int16.buffer).toString("base64");
}

async function runAudioPlaybackUnitTests() {
  console.log("=== PART 1: AudioPlayback Initial Buffering & Timing Unit Tests ===");

  const scheduledStarts: Array<{ startTime: number; duration: number; firstSample: number }> = [];
  let destinationConnectCount = 0;
  let resumeResolver: (() => void) | null = null;
  let mockCtxState: "suspended" | "running" = "suspended";
  let mockCurrentTime = 1.0;

  class MockAudioBuffer {
    numberOfChannels = 1;
    sampleRate: number;
    length: number;
    duration: number;
    private data: Float32Array;
    constructor(channels: number, length: number, sampleRate: number) {
      this.numberOfChannels = channels;
      this.length = length;
      this.sampleRate = sampleRate;
      this.duration = length / sampleRate;
      this.data = new Float32Array(length);
    }
    getChannelData() {
      return this.data;
    }
  }

  class MockAudioContext {
    sampleRate = 24000;
    destination = {};
    get state() {
      return mockCtxState;
    }
    get currentTime() {
      return mockCurrentTime;
    }
    resume() {
      return new Promise<void>((res) => {
        resumeResolver = () => {
          mockCtxState = "running";
          res();
        };
      });
    }
    createAnalyser() {
      return {
        fftSize: 256,
        connect: () => {},
        getByteTimeDomainData: () => {},
      };
    }
    createGain() {
      return {
        gain: { value: 1 },
        connect: (dest: any) => {
          if (dest === this.destination) destinationConnectCount++;
        },
      };
    }
    createBuffer(channels: number, length: number, sampleRate: number) {
      return new MockAudioBuffer(channels, length, sampleRate);
    }
    createBufferSource() {
      let buf: MockAudioBuffer | null = null;
      return {
        set buffer(b: any) {
          buf = b;
        },
        get buffer() {
          return buf;
        },
        connect: () => {},
        disconnect: () => {},
        stop: () => {},
        onended: null as null | (() => void),
        start: (when: number) => {
          scheduledStarts.push({
            startTime: when,
            duration: buf!.duration,
            firstSample: buf!.getChannelData()[0],
          });
        },
      };
    }
  }

  (globalThis as any).window = {
    AudioContext: MockAudioContext,
    atob: (s: string) => Buffer.from(s, "base64").toString("binary"),
  };

  const pb = new AudioPlayback();
  pb.init();
  assert.equal(destinationConnectCount, 1, "masterGain connects to destination ONCE in init()");

  // Feed 3 early 60ms chunks while AudioContext is still suspended (total 180ms >= 160ms prebuffer)
  pb.playRawPCM(makePcmChunkBase64(60));
  pb.playRawPCM(makePcmChunkBase64(60));
  pb.playRawPCM(makePcmChunkBase64(60));
  assert.equal(
    scheduledStarts.length,
    0,
    "Must NOT schedule chunk #1 while AudioContext is still suspended"
  );
  assert.equal(pb.isPlaying(), true, "isPlaying() must report true while prebuffering");

  // Complete AudioContext.resume() -> all 3 chunks should schedule back-to-back with 45ms lead-in + 8ms fade-in
  resumeResolver!();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(scheduledStarts.length, 3, "All 3 prebuffered chunks must schedule seamlessly once resumed");
  assert.ok(
    scheduledStarts[0].startTime >= mockCurrentTime + 0.044,
    `Chunk #1 must have >= 45ms lead-in (got ${(scheduledStarts[0].startTime - mockCurrentTime) * 1000}ms)`
  );
  assert.equal(
    scheduledStarts[0].firstSample,
    0,
    "Chunk #1 must start at 0 amplitude via 8ms de-click startup fade-in"
  );
  assert.ok(
    Math.abs(scheduledStarts[1].startTime - (scheduledStarts[0].startTime + scheduledStarts[0].duration)) < 0.0001,
    "Chunk #2 must abut Chunk #1 with zero silence gap"
  );
  assert.ok(
    Math.abs(scheduledStarts[2].startTime - (scheduledStarts[1].startTime + scheduledStarts[1].duration)) < 0.0001,
    "Chunk #3 must abut Chunk #2 with zero silence gap"
  );
  assert.equal(destinationConnectCount, 1, "Must NEVER reconnect destination on subsequent chunks");

  // Verify barge-in stop() cancels pending prebuffered audio cleanly
  pb.stop();
  scheduledStarts.length = 0;
  pb.playRawPCM(makePcmChunkBase64(50)); // < 160ms prebuffer, waiting
  pb.stop(); // barge-in!
  pb.flush();
  assert.equal(scheduledStarts.length, 0, "stop() must discard pending prebuffer immediately for instant barge-in");

  // Verify flush() on turnComplete plays short <160ms utterances immediately
  pb.playRawPCM(makePcmChunkBase64(80));
  assert.equal(scheduledStarts.length, 0, "Short 80ms chunk buffers briefly until threshold or turnComplete");
  pb.flush();
  assert.equal(scheduledStarts.length, 1, "turnComplete flush() must play short utterance immediately");

  delete (globalThis as any).window;
  console.log("  [PASS] All AudioPlayback prebuffer, resume-sync, lead-in, fade-in, stop, and flush checks passed!\n");
}

interface SessionAudit {
  sessionIndex: number;
  audioMs: number;
  chunkCount: number;
  firstChunkMs: number;
  maxInterChunkGapMs: number;
  transcript: string;
  writtenNameClean: boolean;
  usaCorrect: boolean;
  voyagerVCorrect: boolean;
  voyagerStressAndMiddleCorrect: boolean;
  voyagerJAndRCorrect: boolean;
  initialAudioClean: boolean;
  overallPass: boolean;
  heardPhonetic: string;
  notes: string;
}

async function runSingleIndependentSession(sessionIndex: number): Promise<SessionAudit> {
  const policy = compileSystemPrompt({
    caller: {
      uid: `independent-test-user-${sessionIndex}`,
      role: "student",
      isAdmin: false,
      isTeacher: false,
      isGuest: false,
      verifiedAge: 28,
      commercialEligible: true,
      ageVerificationSource: "firestore",
    },
    selectedLang: "ES",
    conversationMode: "SPANISH",
    requestedDomain: "EDUCATION_CHAT",
    voiceSpeed: "normal",
    feedbackLevel: "balanced",
    learner: {
      cefrLevel: "A2",
    },
  });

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
        voiceConfig: { prebuiltVoiceConfig: { voiceName: policy.voiceName } },
      },
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
          endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
          silenceDurationMs: policy.vadConfig.silenceDurationMs,
          prefixPaddingMs: policy.vadConfig.prefixPaddingMs,
        },
        activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
      },
      systemInstruction: policy.systemInstruction,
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
          // Apply the exact same defensive sanitization as server.ts
          const cleanDelta = delta
            .replace(/\/ˌ?juː\.esˈ?eɪ\/\s*\(?["“]?yoo-ess-AY["”]?\)?/gi, "USA")
            .replace(/\/ˌ?juː\.esˈ?eɪ\//gi, "USA")
            .replace(/\s*\(["“]?yoo-ess-AY["”]?\)/gi, "")
            .replace(/\/ˈ?vɔɪ\.ə\.dʒ[ɚə]r?\/\s*\(?["“]?VOY-uh-jer["”]?\)?/gi, "Voyager")
            .replace(/\/ˈ?vɔɪ\.ə\.dʒ[ɚə]r?\//gi, "Voyager")
            .replace(/\s*\(["“]?VOY-uh-jer["”]?\)/gi, "");
          transcript += cleanDelta;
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

  // Exact official introduction cue (mirrors useConversationSession welcomePrompt)
  session.sendClientContent({
    turns: [
      {
        role: "user",
        parts: [
          {
            text: `[MANDATORY SPEECH-ONLY DELIVERY — APPLY SILENTLY: Speak natural Spanish for "Yo soy", then make a clean phonological switch into pure General American English for the full brand name "USA Voyager" — the American English letters "U-S-A", followed by NASA's "Voyager" articulated cleanly in THREE distinct American English syllables (same 3-syllable rhythm as "passenger"): (1) stressed "VOY" starting with crisp English labiodental V as in "voice", (2) distinct short unstressed middle vowel "uh", (3) crisp English J as in "job" + natural American English R. Write strictly "USA Voyager" with zero phonetic notation.] Say ONLY this official introduction aloud and nothing else: "Yo soy USA Voyager."`,
          },
        ],
      },
    ],
    turnComplete: true,
  });

  await Promise.race([turnDone, new Promise((r) => setTimeout(r, 15000))]);
  try {
    session.close();
  } catch {}

  const fullPcm = Buffer.concat(audioChunks);
  const audioMs = Math.round((fullPcm.length / 2 / 24000) * 1000);
  const firstChunkMs =
    audioChunks.length > 0 ? Math.round((audioChunks[0].length / 2 / 24000) * 1000) : 0;
  let maxInterChunkGapMs = 0;
  for (let i = 1; i < chunkArrivalTimes.length; i++) {
    maxInterChunkGapMs = Math.max(maxInterChunkGapMs, chunkArrivalTimes[i] - chunkArrivalTimes[i - 1]);
  }

  const wavPath = path.join(OUT_DIR, `session_${String(sessionIndex).padStart(2, "0")}.wav`);
  fs.writeFileSync(wavPath, pcm24kToWavBuffer(fullPcm));

  const trimmedTranscript = transcript.trim();
  const hasWrittenName = /USA Voyager/.test(trimmedTranscript);
  const hasPhoneticLeak = /yoo-ess-AY|VOY-uh-jer|vɔɪ|juː|dʒ/i.test(trimmedTranscript);
  const writtenNameClean = hasWrittenName && !hasPhoneticLeak;

  // Strict acoustic audit by gemini-4-hydrogen listening directly to the WAV audio
  const auditPrompt = `You are a strict American English & Spanish phonetics auditor. Listen very carefully to this short audio clip that is supposed to say: "Yo soy USA Voyager."

Evaluate STRICTLY and HONESTLY every single requirement:
1. "Yo soy": clear, natural Spanish, no clipped first syllable, no stuttering or cut-off onset.
2. "USA": pronounced in American English as the three letter names /ˌjuː.esˈeɪ/ ("yoo-ess-AY"). FAIL if pronounced as Spanish "oo-sah" or Spanish letter names "oo-eh-seh-ah".
3. "Voyager" initial V: crisp English labiodental /v/ (like "voice"), NOT a Spanish bilabial /b/ ("boy-uh-jer").
4. "Voyager" stress & middle syllable: strong first-syllable stress VOY (rhyming with "boy") + short unstressed middle syllable "uh" (NOT Spanish open "ah" or shifted stress).
5. "Voyager" J and R ending: English soft J /dʒ/ as in "job" (NOT hard G, NOT Spanish /ʝ/ "y", NOT Spanish /x/ "h") AND natural American English rhotic R /ɚ/ at the end (NOT Spanish tapped r).
6. No duplicated words (must NOT say "USA Voyager" twice or read any phonetic guide aloud).

Return ONLY valid JSON matching this exact schema (no markdown fences):
{
  "initialAudioClean": true/false,
  "usaCorrect": true/false,
  "voyagerVCorrect": true/false,
  "voyagerStressAndMiddleCorrect": true/false,
  "voyagerJAndRCorrect": true/false,
  "noDuplication": true/false,
  "heardPhonetic": "concise IPA/phonetic description of what you actually heard",
  "notes": "one-sentence brutally honest summary"
}`;

  const inter: any = await (evalAi as any).interactions.create({
    model: "gemini-4-hydrogen",
    store: false,
    input: [
      { type: "text", text: auditPrompt },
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

  let parsed: any = {};
  try {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
  } catch {
    parsed = {
      initialAudioClean: false,
      usaCorrect: false,
      voyagerVCorrect: false,
      voyagerStressAndMiddleCorrect: false,
      voyagerJAndRCorrect: false,
      noDuplication: false,
      heardPhonetic: "PARSE_ERROR",
      notes: rawText.slice(0, 200),
    };
  }

  const overallPass = Boolean(
    writtenNameClean &&
      parsed.initialAudioClean &&
      parsed.usaCorrect &&
      parsed.voyagerVCorrect &&
      parsed.voyagerStressAndMiddleCorrect &&
      parsed.voyagerJAndRCorrect &&
      parsed.noDuplication
  );

  return {
    sessionIndex,
    audioMs,
    chunkCount: audioChunks.length,
    firstChunkMs,
    maxInterChunkGapMs,
    transcript: trimmedTranscript,
    writtenNameClean,
    usaCorrect: Boolean(parsed.usaCorrect),
    voyagerVCorrect: Boolean(parsed.voyagerVCorrect),
    voyagerStressAndMiddleCorrect: Boolean(parsed.voyagerStressAndMiddleCorrect),
    voyagerJAndRCorrect: Boolean(parsed.voyagerJAndRCorrect),
    initialAudioClean: Boolean(parsed.initialAudioClean),
    overallPass,
    heardPhonetic: String(parsed.heardPhonetic || ""),
    notes: String(parsed.notes || ""),
  };
}

async function main() {
  await runAudioPlaybackUnitTests();

  console.log(`=== PART 2: 10 CONSECUTIVE INDEPENDENT LIVE SESSIONS (${LIVE_MODEL}, Voice: Puck) ===`);
  const results: SessionAudit[] = [];

  for (let i = 1; i <= 10; i++) {
    const res = await runSingleIndependentSession(i);
    results.push(res);
    const status = res.overallPass ? "PASS" : "FAIL";
    console.log(
      `[Session ${String(i).padStart(2, "0")}/10] ${status} | audio=${res.audioMs}ms (chunks=${res.chunkCount}, first=${res.firstChunkMs}ms, maxGap=${res.maxInterChunkGapMs}ms) | ` +
        `text=${JSON.stringify(res.transcript)} | cleanText=${res.writtenNameClean} | ` +
        `init=${res.initialAudioClean} USA=${res.usaCorrect} V=${res.voyagerVCorrect} stress=${res.voyagerStressAndMiddleCorrect} J+R=${res.voyagerJAndRCorrect}`
    );
    console.log(`   heard: ${res.heardPhonetic}`);
    console.log(`   notes: ${res.notes}`);
  }

  const passCount = results.filter((r) => r.overallPass).length;
  console.log(`\n=== FINAL SCORE: ${passCount}/10 CONSECUTIVE INDEPENDENT SESSIONS PASSED ===`);
  if (passCount < 10) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Test suite error:", err);
  process.exit(1);
});
