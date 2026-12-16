/**
 * Synthetic verification suite for Voyager conversation memory consolidation
 * and bounded, PII/transcript-free server logging.
 *
 * Tests:
 * 1. Repeated sessions (15 sessions): BEFORE vs AFTER size & in-place summary update
 * 2. Unusually long conversation (120 verbose turns): BEFORE vs AFTER context bounding
 * 3. Account switching (Account A -> Account B -> Guest -> Account A) + history preservation
 * 4. Opening a lesson does NOT load full chatHistory or savedChats into tutor context
 * 5. Production-style server logging: zero transcript/PII leaks, bounded rotation, existing log preserved
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// In-memory localStorage mock for Node test execution
function createMockLocalStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
    key(index: number): string | null {
      return Array.from(store.keys())[index] ?? null;
    },
    get length(): number {
      return store.size;
    },
  };
}

const mockStorage = createMockLocalStorage();
(globalThis as any).localStorage = mockStorage;

import {
  ConversationMemory as AfterConversationMemory,
  LEARNER_MEMORY_LIMITS,
  formatBoundedRecentTurnsForTutor,
  type TutorRecentTurnInput,
} from "../src/domain/ConversationMemory";
import { ConversationModePolicy } from "../src/domain/ConversationModePolicy";
import {
  SERVER_LOG_LIMITS,
  SERVER_LOG_PATH,
  createBoundedFileLogger,
  hashIdentifierForLog,
  sanitizeServerLogMessage,
} from "../server/security/serverLogger";

async function loadBeforeConversationMemory(): Promise<any> {
  const backupPath = path.resolve(
    ".backups/pre-memory-consolidation-2026-12-16/src/domain/ConversationMemory.ts"
  );
  const src = fs.readFileSync(backupPath, "utf8");
  const absRoot = path.resolve("src");
  const rewritten = src.replace(
    /from\s+['"]\.\.\/([^'"]+)['"]/g,
    (_m, rel: string) => {
      const target = path.resolve(absRoot, rel);
      const withExt = fs.existsSync(`${target}.ts`) ? `${target}.ts` : `${target}/index.ts`;
      return `from ${JSON.stringify(pathToFileURL(withExt).href)}`;
    }
  );
  const cacheDir = path.resolve("node_modules/.cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const tmpFile = path.join(cacheDir, `voyager-before-mem-${Date.now()}.ts`);
  fs.writeFileSync(tmpFile, rewritten, "utf8");
  try {
    const mod = await import(pathToFileURL(tmpFile).href);
    return mod.ConversationMemory;
  } finally {
    try {
      fs.unlinkSync(tmpFile);
    } catch {}
  }
}

const BeforeConversationMemory = await loadBeforeConversationMemory();

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string): void {
  if (condition) {
    passed++;
    console.log(`  [PASS] ${label}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("\n=== TEST 1: Repeated Sessions (15 Synthetic Sessions) — BEFORE vs AFTER ===");
{
  // BEFORE baseline
  mockStorage.clear();
  const beforeMem = new BeforeConversationMemory();
  beforeMem.resetForAccountBoundary("uid-repeat-test");

  const syntheticGoals = [
    "Pass my US citizenship interview next spring",
    "Speak fluently during weekly software engineering standups",
    "Order food and navigate airports confidently while traveling",
    "Improve pronunciation of American R and TH sounds",
    "Present quarterly metrics clearly to executives in English",
    "Write concise follow-up emails after client meetings",
  ];
  const syntheticInterests = [
    "Soccer",
    "Travel",
    "Cooking",
    "Technology",
    "Cinema",
    "History",
  ];

  for (let s = 1; s <= 15; s++) {
    beforeMem.addGoal(syntheticGoals[(s - 1) % syntheticGoals.length]);
    beforeMem.addInterest(syntheticInterests[(s - 1) % syntheticInterests.length]);
    beforeMem.addPreference(`Prefers session feedback style #${s}`);
    beforeMem.recordDemonstratedMastery(
      `Demonstrated clear past-tense narration in session ${s}`
    );
    beforeMem.recordRecurringDifficulty(
      `Needs reinforcement on vowel contrast set ${s}`
    );
    beforeMem.recordEffectiveMethodology(
      `Short role-play drills with immediate phrasing recap #${s}`
    );
    beforeMem.addConversationSummary(
      `Session ${s}: Practiced realistic dialogue on topic #${s} with follow-up comprehension checks and vocabulary drill.`
    );
  }
  const beforePrompt = beforeMem.getMemoryPayloadForPrompt();
  const beforeSummaryCount = beforeMem.getPreviousConversations().length;
  const beforePedCount = beforeMem.getPedagogicalHistory().length;
  const beforeStorageBytes = Array.from(mockStorage.store.values()).reduce(
    (sum, v) => sum + Buffer.byteLength(v, "utf8"),
    0
  );

  // AFTER consolidated implementation
  mockStorage.clear();
  const afterMem = new AfterConversationMemory();
  afterMem.resetForAccountBoundary("uid-repeat-test");

  for (let s = 1; s <= 15; s++) {
    afterMem.addGoal(syntheticGoals[(s - 1) % syntheticGoals.length]);
    afterMem.addInterest(syntheticInterests[(s - 1) % syntheticInterests.length]);
    afterMem.addPreference(`Prefers session feedback style #${s}`);
    afterMem.recordDemonstratedMastery(
      `Demonstrated clear past-tense narration in session ${s}`
    );
    afterMem.recordRecurringDifficulty(
      `Needs reinforcement on vowel contrast set ${s}`
    );
    afterMem.recordEffectiveMethodology(
      `Short role-play drills with immediate phrasing recap #${s}`
    );
    afterMem.addConversationSummary(
      `Practiced realistic dialogue on topic #${s} with comprehension checks.`
    );
  }
  afterMem.updateLearnerSummary(
    {
      preferences: ["Prefers gentle inline corrections", "Prefers concise replies"],
    },
    { expectedUid: "uid-repeat-test" }
  );

  const afterPrompt = afterMem.getMemoryPayloadForPrompt("uid-repeat-test");
  const afterSummaryCount = afterMem.getPreviousConversations().length;
  const afterPedCount = afterMem.getPedagogicalHistory().length;
  const afterSummary = afterMem.getLearnerSummary();
  const afterStorageBytes = Array.from(mockStorage.store.values()).reduce(
    (sum, v) => sum + Buffer.byteLength(v, "utf8"),
    0
  );

  console.log(
    `  [METRIC] Repeated Sessions (15): summaryCount BEFORE=${beforeSummaryCount} -> AFTER=${afterSummaryCount}`
  );
  console.log(
    `  [METRIC] Repeated Sessions (15): pedagogicalHistory BEFORE=${beforePedCount} -> AFTER=${afterPedCount}`
  );
  console.log(
    `  [METRIC] Repeated Sessions (15): promptChars BEFORE=${beforePrompt.length} -> AFTER=${afterPrompt.length} (cap=${LEARNER_MEMORY_LIMITS.MAX_SUMMARY_PROMPT_CHARS})`
  );
  console.log(
    `  [METRIC] Repeated Sessions (15): storageBytes BEFORE=${beforeStorageBytes} -> AFTER=${afterStorageBytes}`
  );

  assert(afterSummaryCount === 1, "Single in-place session summary retained (count === 1)");
  assert(afterPedCount === 1, "Single in-place pedagogical note retained (count === 1)");
  assert(
    afterPrompt.length <= LEARNER_MEMORY_LIMITS.MAX_SUMMARY_PROMPT_CHARS,
    `Consolidated summary prompt stays within ${LEARNER_MEMORY_LIMITS.MAX_SUMMARY_PROMPT_CHARS} chars`,
    `got ${afterPrompt.length}`
  );
  assert(
    afterSummary.learningGoals.length > 0 && afterSummary.learningGoals.length <= LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD,
    "Learning goals preserved and bounded"
  );
  assert(
    afterSummary.currentProgress.length > 0 && afterSummary.currentProgress.length <= LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD,
    "Current progress preserved and bounded"
  );
  assert(
    afterSummary.areasToPractice.length > 0 && afterSummary.areasToPractice.length <= LEARNER_MEMORY_LIMITS.MAX_ITEMS_PER_FIELD,
    "Areas to practice preserved and bounded"
  );
  assert(
    afterSummary.preferences.some((p) => p.includes("gentle inline corrections")),
    "Relevant learner preferences preserved in summary"
  );
  assert(
    afterSummary.latestFocusNote.includes("topic #15") && !afterSummary.latestFocusNote.includes("topic #1 "),
    "Summary updated in place to latest session focus"
  );
  assert(
    afterPrompt.includes("PASSIVE BACKGROUND MEMORY ONLY") && afterPrompt.includes("DO NOT AUTO-RESUME"),
    "Passive background memory framing preserved"
  );
}

console.log("\n=== TEST 2: Unusually Long Conversation (120 Verbose Turns) — BEFORE vs AFTER ===");
{
  const syntheticTurns: TutorRecentTurnInput[] = [];
  for (let i = 1; i <= 120; i++) {
    const isUser = i % 2 === 1;
    if (isUser) {
      syntheticTurns.push({
        sender: "user",
        text: `Turn ${i}: I want to practice speaking clearly about project milestone ${i} because I have an important international presentation next week and I really love discussing technology, travel, and leadership topic ${i} in detail with specific examples.`,
      });
    } else {
      syntheticTurns.push({
        sender: "assistant",
        text: `Great job on turn ${i}! Notice how you phrased the timeline clearly. Let's refine the transition verb and try one shorter version using natural American English rhythm for scenario ${i}.`,
      });
    }
  }
  const rawTranscriptChars = syntheticTurns.reduce((sum, t) => sum + t.text.length, 0);

  // BEFORE
  mockStorage.clear();
  const beforeLong = new BeforeConversationMemory();
  beforeLong.resetForAccountBoundary("uid-long-conv");
  for (const t of syntheticTurns) {
    if (t.sender === "user") {
      beforeLong.extractLearnerContext(t.text);
    }
  }
  for (let k = 1; k <= 20; k++) {
    beforeLong.recordDemonstratedMastery(`Mastered concise phrasing milestone #${k}`);
    beforeLong.recordRecurringDifficulty(`Difficulty pattern #${k} with conditionals and clauses`);
  }
  const beforeLongPrompt = beforeLong.getMemoryPayloadForPrompt();
  const beforeStorageBytes = Array.from(mockStorage.store.values()).reduce(
    (sum, v) => sum + Buffer.byteLength(v, "utf8"),
    0
  );

  // AFTER
  mockStorage.clear();
  const afterLong = new AfterConversationMemory();
  afterLong.resetForAccountBoundary("uid-long-conv");
  for (const t of syntheticTurns) {
    if (t.sender === "user") {
      afterLong.extractLearnerContext(t.text, "uid-long-conv");
    }
  }
  for (let k = 1; k <= 20; k++) {
    afterLong.recordDemonstratedMastery(`Mastered concise phrasing milestone #${k}`);
    afterLong.recordRecurringDifficulty(`Difficulty pattern #${k} with conditionals and clauses`);
  }
  const afterSummaryOnly = afterLong.getMemoryPayloadForPrompt("uid-long-conv");
  const boundedRecent = formatBoundedRecentTurnsForTutor(syntheticTurns);
  const afterCombined = afterLong.getMemoryPayloadForPrompt("uid-long-conv", syntheticTurns);
  const afterStorageBytes = Array.from(mockStorage.store.values()).reduce(
    (sum, v) => sum + Buffer.byteLength(v, "utf8"),
    0
  );

  const boundedTurnLines = boundedRecent
    .split("\n")
    .filter((l) => l.startsWith("- Learner:") || l.startsWith("- Tutor:"));

  console.log(`  [METRIC] Long Conversation (120 turns): rawTranscriptChars=${rawTranscriptChars}`);
  console.log(
    `  [METRIC] Long Conversation (120 turns): summaryPromptChars BEFORE=${beforeLongPrompt.length} -> AFTER=${afterSummaryOnly.length} (cap=${LEARNER_MEMORY_LIMITS.MAX_SUMMARY_PROMPT_CHARS})`
  );
  console.log(
    `  [METRIC] Long Conversation (120 turns): recentTurnsForTutor BEFORE=${rawTranscriptChars} (unbounded) -> AFTER=${boundedRecent.length} chars across ${boundedTurnLines.length} turns (caps=${LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_FOR_TUTOR} turns / ${LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_PROMPT_CHARS} chars)`
  );
  console.log(
    `  [METRIC] Long Conversation (120 turns): combinedTutorMemoryChars=${afterCombined.length} (cap=${LEARNER_MEMORY_LIMITS.MAX_TOTAL_TUTOR_MEMORY_CONTEXT_CHARS})`
  );
  console.log(
    `  [METRIC] Long Conversation (120 turns): storageBytes BEFORE=${beforeStorageBytes} -> AFTER=${afterStorageBytes}`
  );

  assert(
    afterSummaryOnly.length <= LEARNER_MEMORY_LIMITS.MAX_SUMMARY_PROMPT_CHARS,
    "Long conversation summary prompt stays within 900-char limit"
  );
  assert(
    boundedTurnLines.length === LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_FOR_TUTOR,
    `Recent turns capped at exactly ${LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_FOR_TUTOR} turns`
  );
  assert(
    boundedRecent.length <= LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_PROMPT_CHARS,
    `Recent turns text stays within ${LEARNER_MEMORY_LIMITS.MAX_RECENT_TURNS_PROMPT_CHARS} chars`
  );
  assert(
    afterCombined.length <= LEARNER_MEMORY_LIMITS.MAX_TOTAL_TUTOR_MEMORY_CONTEXT_CHARS,
    `Combined memory + recent turns stays within ${LEARNER_MEMORY_LIMITS.MAX_TOTAL_TUTOR_MEMORY_CONTEXT_CHARS} chars`
  );
  assert(
    boundedRecent.includes("Turn 119") && !boundedRecent.includes("Turn 1:"),
    "Recent turns keep only the newest turns and drop old turns"
  );
}

console.log("\n=== TEST 3: Account Switching (Account A -> Account B -> Guest -> Account A) & History Preservation ===");
{
  mockStorage.clear();

  // Separate persisted history stores (mirroring LiveAgent savedChats & chatHistory)
  const accountASavedChats = [
    { id: "chat_a_1", title: "USCIS Civics Mock 1", messages: [{ sender: "user", text: "HIST_A_CIVICS_ORIGINAL" }] },
    { id: "chat_a_2", title: "Airport Check-in", messages: [{ sender: "user", text: "HIST_A_AIRPORT_ORIGINAL" }] },
  ];
  const accountAChatHistory = Array.from({ length: 40 }, (_, i) => ({
    id: `m_a_${i}`,
    sender: i % 2 === 0 ? "user" : "assistant",
    text: `HIST_A_TURN_${i + 1}`,
  }));
  const accountBSavedChats = [
    { id: "chat_b_1", title: "Backend Interview Prep", messages: [{ sender: "user", text: "HIST_B_INTERVIEW_ORIGINAL" }] },
  ];

  // Store separate history snapshots as immutable baseline strings
  const beforeAccountASavedJson = JSON.stringify(accountASavedChats);
  const beforeAccountAHistoryJson = JSON.stringify(accountAChatHistory);
  const beforeAccountBSavedJson = JSON.stringify(accountBSavedChats);
  mockStorage.setItem("voyager_saved_chats_uid-account-a", beforeAccountASavedJson);
  mockStorage.setItem("voyager_chat_history_uid-account-a", beforeAccountAHistoryJson);
  mockStorage.setItem("voyager_saved_chats_uid-account-b", beforeAccountBSavedJson);

  const mem = new AfterConversationMemory();

  // Sign in Account A
  mem.resetForAccountBoundary("uid-account-a");
  mem.updateLearnerSummary(
    {
      learningGoals: ["Pass USCIS citizenship interview"],
      currentProgress: ["Mastered 60 civics questions"],
      areasToPractice: ["Pronunciation of constitutional terms"],
      preferences: ["Prefers slow clear speech"],
      latestFocusNote: "Practiced USCIS Civics Mock 1 (15 min)",
    },
    { expectedUid: "uid-account-a" }
  );
  const promptA1 = mem.getMemoryPayloadForPrompt("uid-account-a");

  // Switch to Account B
  mem.resetForAccountBoundary("uid-account-b");
  const promptBEmpty = mem.getMemoryPayloadForPrompt("uid-account-b");
  assert(
    !promptBEmpty.includes("USCIS") && !promptBEmpty.includes("citizenship"),
    "Account B immediately sees zero memory from Account A after switch"
  );

  mem.updateLearnerSummary(
    {
      learningGoals: ["Prepare for senior backend interview"],
      currentProgress: ["Completed STAR behavioral practice"],
      areasToPractice: ["Concise system design explanations"],
      preferences: ["Prefers direct technical feedback"],
      latestFocusNote: "Practiced Backend Interview Prep (25 min)",
    },
    { expectedUid: "uid-account-b" }
  );
  const promptB = mem.getMemoryPayloadForPrompt("uid-account-b");

  // Fail-closed check: querying Account B instance with Account A's UID must return ""
  const mismatchPrompt = mem.getMemoryPayloadForPrompt("uid-account-a");
  assert(mismatchPrompt === "", "Fail-closed: mismatched expectedUid returns empty memory payload");

  // Sign out to guest
  mem.resetForAccountBoundary(null);
  const guestPrompt = mem.getMemoryPayloadForPrompt(null);
  assert(guestPrompt === "", "Signed-out guest receives empty memory payload with zero leakage");

  // Sign back into Account A
  mem.resetForAccountBoundary("uid-account-a");
  const promptA2 = mem.getMemoryPayloadForPrompt("uid-account-a");

  assert(
    promptA1.includes("USCIS citizenship interview") && promptA2.includes("USCIS citizenship interview"),
    "Account A learning goals restored cleanly after returning from Account B & sign-out"
  );
  assert(
    !promptA2.includes("senior backend interview") && !promptA2.includes("STAR behavioral"),
    "Account A contains zero contamination from Account B"
  );
  assert(
    promptB.includes("senior backend interview") && !promptB.includes("USCIS"),
    "Account B retains its own scoped memory without Account A contamination"
  );
  assert(
    mockStorage.getItem("voyager_saved_chats_uid-account-a") === beforeAccountASavedJson &&
      mockStorage.getItem("voyager_chat_history_uid-account-a") === beforeAccountAHistoryJson &&
      mockStorage.getItem("voyager_saved_chats_uid-account-b") === beforeAccountBSavedJson,
    "Existing separate savedChats and chatHistory remain 100% untouched across memory updates & account switches"
  );
}

console.log("\n=== TEST 4: Opening a Lesson Does NOT Load Full History Into Tutor Context ===");
{
  const sentinelOldHistory = "HIST_SENTINEL_NEVER_INJECT_INTO_LESSON_999";
  const sentinelSavedChat = "SAVED_CHAT_SENTINEL_NEVER_INJECT_888";

  const guidedLessonState = {
    id: "lesson-ordering-coffee",
    title: "Ordering at a Coffee Shop",
    objective: "Practice polite requests and follow-up questions in a cafe.",
    instructions: "Guide the learner through ordering a drink and pastry.",
    level: "A2",
    estimatedMinutes: 15,
    currentStep: 1,
    totalSteps: 4,
    progressPercentage: 0,
    startedAt: new Date().toISOString(),
  };

  const lessonSystemPrompt = ConversationModePolicy.getLessonSystemInstructions(
    guidedLessonState,
    "EN"
  );

  // Verify lesson system prompt doesn't embed chat history
  assert(
    !lessonSystemPrompt.includes(sentinelOldHistory) && !lessonSystemPrompt.includes(sentinelSavedChat),
    "Lesson system instructions contain zero chatHistory or savedChats entries"
  );

  // Static verification of LiveAgent.tsx handleStartLessonInChat & useConversationSession.ts
  const liveAgentSrc = fs.readFileSync(path.resolve("src/components/LiveAgent.tsx"), "utf8");
  const startLessonIdx = liveAgentSrc.indexOf("const handleStartLessonInChat");
  const exitLessonIdx = liveAgentSrc.indexOf("const handleExitGuidedLesson");
  const startLessonBlock =
    startLessonIdx >= 0 && exitLessonIdx > startLessonIdx
      ? liveAgentSrc.slice(startLessonIdx, exitLessonIdx)
      : "";
  const startLessonCodeOnly = startLessonBlock.replace(/\/\/[^\n]*/g, "");

  assert(
    startLessonBlock.length > 0 &&
      !startLessonCodeOnly.includes("savedChats") &&
      !startLessonCodeOnly.includes("chatHistory") &&
      !startLessonCodeOnly.includes("loadChatHistory") &&
      startLessonCodeOnly.includes("ConversationModePolicy.getLessonSystemInstructions"),
    "LiveAgent.handleStartLessonInChat does not load chatHistory or savedChats into tutor context"
  );

  const sessionHookSrc = fs.readFileSync(
    path.resolve("src/components/useConversationSession.ts"),
    "utf8"
  );
  const sessionHookCodeOnly = sessionHookSrc.replace(/\/\/[^\n]*/g, "");
  assert(
    !sessionHookCodeOnly.includes("savedChats") &&
      !sessionHookCodeOnly.includes("loadChatHistoryFromFirestore") &&
      sessionHookCodeOnly.includes("memory.getMemoryPayloadForPrompt(currentAuthUid)"),
    "useConversationSession injects only UID-scoped bounded learner summary, never full history"
  );
}

console.log("\n=== TEST 5: Server Logging — Zero Transcript/PII Leaks & Bounded Rotation ===");
{
  // 5A. Static audit of server.ts
  const serverSrc = fs.readFileSync(path.resolve("server.ts"), "utf8");
  const logCalls = serverSrc
    .split("\n")
    .filter((line) => line.includes("logToFile("));

  const forbiddenPatterns = [
    /Sending user voice transcription delta/,
    /Sending model voice transcription delta/,
    /Received message from Gemini Live API:\s*\$\{JSON\.stringify/,
    /Sending text back to client:\s*\$\{text\}/,
    /args:\s*\$\{JSON\.stringify\(call\.args\)\}/,
    /Sending toolResponse back to Gemini:\s*\$\{JSON\.stringify\(responses\)\}/,
    /maskEmail\(/,
    /UID:\s*\$\{caller\.uid\}/,
    /uid=\$\{caller\.uid\}/,
  ];
  const violatingLines = logCalls.filter((line) =>
    forbiddenPatterns.some((re) => re.test(line))
  );

  assert(
    violatingLines.length === 0,
    "Static audit: zero transcript/PII logToFile calls remain in server.ts",
    violatingLines.join(" | ")
  );

  // 5B. Sanitizer & pseudonymous account hashing checks
  const acctTag = hashIdentifierForLog("firebase_real_uid_12345");
  assert(
    acctTag.startsWith("acct_") && !acctTag.includes("12345") && acctTag.length === 15,
    "Account identifiers are hashed to non-reversible pseudonymous tags"
  );
  assert(hashIdentifierForLog(null) === "guest", "Unauthenticated caller logs as 'guest'");

  const dirtySample =
    'Contact maria.garcia@example.com or 555-867-5309 Bearer sk_live_secret1234567890 {"outputTranscription":{"text":"Learner private transcript snippet"}} ' +
    "A".repeat(120);
  const cleaned = sanitizeServerLogMessage(dirtySample);
  assert(
    !cleaned.includes("maria.garcia@example.com") &&
      !cleaned.includes("555-867-5309") &&
      !cleaned.includes("sk_live_secret1234567890") &&
      !cleaned.includes("Learner private transcript snippet") &&
      !cleaned.includes("A".repeat(80)) &&
      cleaned.length <= SERVER_LOG_LIMITS.MAX_LINE_CHARS,
    "Defense-in-depth sanitizer strips emails, phones, tokens, transcript JSON, and base64 blobs"
  );

  // 5C. Isolated bounded rotation test (never touches /tmp/voyager-server.log)
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "voyager-log-test-"));
  const testLogPath = path.join(testDir, "synthetic-server.log");
  const testMaxBytes = 1024;
  const testMaxRotated = 3;

  try {
    const logger = createBoundedFileLogger({
      logPath: testLogPath,
      maxFileBytes: testMaxBytes,
      maxRotatedFiles: testMaxRotated,
      echoConsole: false,
      managedLogging: false,
    });

    // Write 80 synthetic technical + attempted-leak events
    for (let i = 1; i <= 80; i++) {
      logger.log(
        `Session event #${i} acct=${hashIdentifierForLog(`user_${i}`)} model=gemini-live status=ok`
      );
    }
    // Attempted leak line to verify sanitizer in file output too
    logger.log(
      'Diagnostic probe email=student@domain.test phone=212-555-0199 payload={"inputTranscription":{"text":"LEARNER_SECRET_TEXT"}}'
    );

    const files = fs.readdirSync(testDir).sort();
    const totalBytesOnDisk = files.reduce(
      (sum, f) => sum + fs.statSync(path.join(testDir, f)).size,
      0
    );
    const activeBytes = fs.statSync(testLogPath).size;
    const allLogText = files
      .map((f) => fs.readFileSync(path.join(testDir, f), "utf8"))
      .join("\n");

    console.log(
      `  [METRIC] Log Rotation Test (81 lines, cap=${testMaxBytes}B x ${testMaxRotated} rotated): filesOnDisk=${files.length} [${files.join(", ")}], activeBytes=${activeBytes}, totalBytes=${totalBytesOnDisk} (ceiling=${testMaxBytes * (testMaxRotated + 1)}B)`
    );

    assert(
      files.length <= testMaxRotated + 1 && files.includes("synthetic-server.log.1"),
      "Bounded rotation creates archives and caps total file count at active + MAX_ROTATED_FILES"
    );
    assert(
      activeBytes <= testMaxBytes && totalBytesOnDisk <= testMaxBytes * (testMaxRotated + 1),
      "Active and total rotated log sizes remain strictly within byte limits"
    );
    assert(
      !allLogText.includes("student@domain.test") &&
        !allLogText.includes("212-555-0199") &&
        !allLogText.includes("LEARNER_SECRET_TEXT"),
      "Rotated log files contain zero emails, phone numbers, or transcript snippets"
    );
  } finally {
    fs.rmSync(testDir, { recursive: true, force: true });
  }

  // 5D. Confirm pre-existing /tmp/voyager-server.log was NOT deleted
  const existingLogExists = fs.existsSync(SERVER_LOG_PATH);
  const existingLogSize = existingLogExists ? fs.statSync(SERVER_LOG_PATH).size : 0;
  console.log(
    `  [METRIC] Existing ${SERVER_LOG_PATH}: exists=${existingLogExists}, sizeBytes=${existingLogSize} (preserved, NOT deleted)`
  );
  assert(existingLogExists, "Pre-existing /tmp/voyager-server.log was preserved and not deleted");
}

console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed > 0) {
  process.exit(1);
}
