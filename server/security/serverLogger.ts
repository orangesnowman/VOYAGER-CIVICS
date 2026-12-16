import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Bounded, PII-free server logger for USA Voyager.
 *
 * Guarantees:
 * 1. Never writes learner/tutor transcript snippets, raw audio/base64 payloads,
 *    emails, phone numbers, or secret tokens to server logs.
 * 2. Enforces explicit per-line, per-file, and rotation-count limits so disk usage
 *    remains strictly bounded (default: 1 MiB active file + up to 3 rotated files = 4 MiB max).
 * 3. Supports managed cloud logging (structured stdout when running on Cloud Run / K_SERVICE
 *    or when VOYAGER_MANAGED_LOGGING=1) without unbounded local log files.
 * 4. Never deletes pre-existing log files on startup or module load.
 */

export const SERVER_LOG_PATH = path.join(os.tmpdir(), "voyager-server.log");

function parseBoundedEnvInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export const SERVER_LOG_LIMITS = {
  /** Maximum size in bytes of the active log file before rotating (default 1 MiB). */
  MAX_FILE_BYTES: parseBoundedEnvInt(process.env.VOYAGER_LOG_MAX_BYTES, 1_048_576, 4_096, 10_485_760),
  /** Maximum number of rotated backup files retained (.1 .. .N, default 3 => 4 MiB total max). */
  MAX_ROTATED_FILES: parseBoundedEnvInt(process.env.VOYAGER_LOG_MAX_ROTATED_FILES, 3, 1, 10),
  /** Hard per-line character limit so no single event can bloat logs. */
  MAX_LINE_CHARS: 512,
} as const;

/**
 * Returns a non-reversible, pseudonymous account tag for technical correlation
 * without logging raw UIDs, emails, or personal identifiers.
 */
export function hashIdentifierForLog(id: string | null | undefined): string {
  if (!id || typeof id !== "string") return "guest";
  const trimmed = id.trim();
  if (!trimmed || trimmed.startsWith("guest:")) return "guest";
  const digest = crypto.createHash("sha256").update(trimmed).digest("hex").slice(0, 10);
  return `acct_${digest}`;
}

/**
 * Defense-in-depth sanitizer for every server log message.
 * Strips newlines, redacts PII/secrets/transcripts/base64 blobs, and caps length.
 */
export function sanitizeServerLogMessage(raw: string, maxChars: number = SERVER_LOG_LIMITS.MAX_LINE_CHARS): string {
  const safeInput = typeof raw === "string" ? raw : String(raw ?? "");
  let clean = safeInput
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  // Defense-in-depth: never allow raw Gemini transcript/audio JSON payloads into logs
  if (
    /"(inputTranscription|outputTranscription|userTranscription|inlineData|chatTranscript)"\s*:/i.test(clean)
  ) {
    clean = clean.replace(
      /"(inputTranscription|outputTranscription|userTranscription|inlineData|chatTranscript)"\s*:[\s\S]*$/i,
      "[REDACTED_TRANSCRIPT_OR_MEDIA]"
    );
  }

  // Redact email addresses
  clean = clean.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]");

  // Redact common bearer tokens / API keys
  clean = clean.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED_TOKEN]");
  clean = clean.replace(/\b(AIza[0-9A-Za-z_-]{20,}|sk_(live|test)_[0-9A-Za-z]{12,}|ya29\.[0-9A-Za-z._-]{16,})\b/g, "[REDACTED_SECRET]");

  // Redact phone-number-like sequences (10+ digits with separators)
  clean = clean.replace(/(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}(?!\w)/g, "[REDACTED_PHONE]");

  // Redact long base64-like payloads (e.g. accidental audio/image buffers)
  clean = clean.replace(/[A-Za-z0-9+/]{80,}={0,2}/g, "[REDACTED_BASE64]");

  if (clean.length > maxChars) {
    clean = `${clean.slice(0, Math.max(0, maxChars - 3))}...`;
  }

  return clean;
}

export interface BoundedLoggerOptions {
  logPath?: string;
  maxFileBytes?: number;
  maxRotatedFiles?: number;
  maxLineChars?: number;
  /** When true, emit structured JSON to stdout instead of local file rotation (e.g. Cloud Run). */
  managedLogging?: boolean;
  /** Mirror sanitized output to console.log (default true). */
  echoConsole?: boolean;
}

export interface BoundedServerLogger {
  log: (message: string) => void;
  getConfig: () => {
    logPath: string;
    maxFileBytes: number;
    maxRotatedFiles: number;
    maxLineChars: number;
    managedLogging: boolean;
  };
}

function rotateLogFiles(logPath: string, maxRotatedFiles: number): void {
  // Prune only the oldest archive slot when rotating past maxRotatedFiles
  const oldestPath = `${logPath}.${maxRotatedFiles}`;
  try {
    if (fs.existsSync(oldestPath)) {
      fs.unlinkSync(oldestPath);
    }
  } catch {
    // Non-fatal
  }

  for (let i = maxRotatedFiles - 1; i >= 1; i--) {
    const src = `${logPath}.${i}`;
    const dst = `${logPath}.${i + 1}`;
    try {
      if (fs.existsSync(src)) {
        fs.renameSync(src, dst);
      }
    } catch {
      // Non-fatal
    }
  }

  try {
    if (fs.existsSync(logPath)) {
      fs.renameSync(logPath, `${logPath}.1`);
    }
  } catch {
    // Non-fatal
  }
}

export function createBoundedFileLogger(options: BoundedLoggerOptions = {}): BoundedServerLogger {
  const logPath = options.logPath || SERVER_LOG_PATH;
  const maxFileBytes = Math.max(256, options.maxFileBytes ?? SERVER_LOG_LIMITS.MAX_FILE_BYTES);
  const maxRotatedFiles = Math.max(1, options.maxRotatedFiles ?? SERVER_LOG_LIMITS.MAX_ROTATED_FILES);
  const maxLineChars = Math.max(64, options.maxLineChars ?? SERVER_LOG_LIMITS.MAX_LINE_CHARS);
  const managedLogging =
    options.managedLogging ??
    (process.env.VOYAGER_MANAGED_LOGGING === "1" || Boolean(process.env.K_SERVICE));
  const echoConsole = options.echoConsole ?? true;

  return {
    getConfig: () => ({
      logPath,
      maxFileBytes,
      maxRotatedFiles,
      maxLineChars,
      managedLogging,
    }),

    log: (message: string) => {
      const timestamp = new Date().toISOString();
      const sanitized = sanitizeServerLogMessage(message, maxLineChars);

      if (managedLogging) {
        // Managed platform logging (Cloud Run / Cloud Logging captures stdout with platform retention)
        const structured = JSON.stringify({
          ts: timestamp,
          service: "voyager-server",
          severity: "INFO",
          msg: sanitized,
        });
        process.stdout.write(`${structured}\n`);
        return;
      }

      const line = `[${timestamp}] ${sanitized}\n`;
      const lineBytes = Buffer.byteLength(line, "utf8");

      try {
        if (fs.existsSync(logPath)) {
          const stats = fs.statSync(logPath);
          if (stats.size + lineBytes > maxFileBytes) {
            rotateLogFiles(logPath, maxRotatedFiles);
          }
        }
        fs.appendFileSync(logPath, line, { encoding: "utf8", mode: 0o600 });
      } catch (err) {
        console.error("Failed to write bounded server log:", err);
      }

      if (echoConsole) {
        console.log(sanitized);
      }
    },
  };
}

const defaultServerLogger = createBoundedFileLogger();

export function logToFile(message: string): void {
  defaultServerLogger.log(message);
}
