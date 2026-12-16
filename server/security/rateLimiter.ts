import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Request, Response, NextFunction } from "express";

const SECURITY_LOG_PATH = path.join(os.tmpdir(), "voyager-security-events.log");

const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|authorization|apikey|api_key|private_key|cardnumber|cvc|cvv|stripe-signature|clientsecret|client_secret)/i;

export function maskEmail(email: string): string {
  const cleaned = String(email || "").trim().toLowerCase();
  const at = cleaned.indexOf("@");
  if (at <= 1) return "***";
  return `${cleaned[0]}***${cleaned.slice(at)}`;
}

function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (value.length > 240) return `${value.slice(0, 240)}...[truncated]`;
    if (value.includes("@") && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      return maskEmail(value);
    }
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeForLog(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else if (k.toLowerCase().includes("email") && typeof v === "string") {
        out[k] = maskEmail(v);
      } else {
        out[k] = sanitizeForLog(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Structured security event logger that redacts credentials, secrets, and unnecessary PII.
 */
export function logSecurityEvent(eventType: string, details: Record<string, unknown> = {}): void {
  const entry = {
    ts: new Date().toISOString(),
    event: eventType,
    ...((sanitizeForLog(details) as Record<string, unknown>) || {}),
  };
  const line = JSON.stringify(entry);
  try {
    fs.appendFileSync(SECURITY_LOG_PATH, `${line}\n`);
  } catch {
    // Non-fatal if tmp log is unavailable
  }
  console.warn(`[SECURITY] ${line}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// SLIDING-WINDOW RATE LIMITER
// ─────────────────────────────────────────────────────────────────────────────

interface RateWindowBucket {
  timestamps: number[];
}

export interface RateLimitOptions {
  name: string;
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (req: Request) => string;
}

const allRateBuckets = new Map<string, Map<string, RateWindowBucket>>();

// Periodic stale bucket eviction to avoid unbounded memory growth
setInterval(() => {
  const now = Date.now();
  for (const store of allRateBuckets.values()) {
    for (const [key, bucket] of store.entries()) {
      bucket.timestamps = bucket.timestamps.filter((t) => now - t < 3_600_000);
      if (bucket.timestamps.length === 0) {
        store.delete(key);
      }
    }
  }
}, 120_000).unref();

function getStore(name: string): Map<string, RateWindowBucket> {
  let store = allRateBuckets.get(name);
  if (!store) {
    store = new Map();
    allRateBuckets.set(name, store);
  }
  return store;
}

export function checkSlidingRateLimit(
  storeName: string,
  key: string,
  windowMs: number,
  maxRequests: number
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const store = getStore(storeName);
  const now = Date.now();
  const windowStart = now - windowMs;
  let bucket = store.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    store.set(key, bucket);
  }
  bucket.timestamps = bucket.timestamps.filter((t) => t > windowStart);

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  bucket.timestamps.push(now);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function createRateLimiter(options: RateLimitOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const fwd = req.headers["x-forwarded-for"];
    const ip =
      typeof fwd === "string" && fwd.trim()
        ? fwd.split(",")[0].trim()
        : String(req.socket?.remoteAddress || "unknown");

    const key = options.keyGenerator
      ? options.keyGenerator(req)
      : req.caller?.uid
        ? `uid:${req.caller.uid}`
        : `ip:${ip}`;

    const result = checkSlidingRateLimit(options.name, key, options.windowMs, options.maxRequests);
    res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));

    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSeconds));
      logSecurityEvent("RATE_LIMIT_EXCEEDED", {
        limiter: options.name,
        method: req.method,
        path: req.path,
        key: key.startsWith("uid:") ? key : `ip:${ip}`,
        retryAfterSeconds: result.retryAfterSeconds,
      });
      res.status(429).json({
        error: "Too many requests. Please try again shortly.",
        code: "RATE_LIMIT_EXCEEDED",
        retryAfterSeconds: result.retryAfterSeconds,
      });
      return;
    }

    next();
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// SERVER-SIDE WEBSOCKET CONCURRENCY & USAGE ALLOWANCE ENFORCEMENT
// ─────────────────────────────────────────────────────────────────────────────

const activeWsCounts = new Map<string, number>();

export function acquireWsSlot(principalKey: string, maxConcurrent: number): boolean {
  const current = activeWsCounts.get(principalKey) || 0;
  if (current >= maxConcurrent) {
    return false;
  }
  activeWsCounts.set(principalKey, current + 1);
  return true;
}

export function releaseWsSlot(principalKey: string): void {
  const current = activeWsCounts.get(principalKey) || 0;
  if (current <= 1) {
    activeWsCounts.delete(principalKey);
  } else {
    activeWsCounts.set(principalKey, current - 1);
  }
}

export interface ServerMonthlyUsage {
  monthKey: string;
  activeEducationalSeconds: number;
  informationalSeconds: number;
  monthlyLimitSeconds: number;
  updatedAt: string;
}

const USAGE_LEDGER_PATH = path.join(process.cwd(), ".voyager_usage_ledger.json");

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

function readUsageLedger(): Record<string, ServerMonthlyUsage> {
  try {
    if (fs.existsSync(USAGE_LEDGER_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(USAGE_LEDGER_PATH, "utf-8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt ledger
  }
  return {};
}

function writeUsageLedger(ledger: Record<string, ServerMonthlyUsage>): void {
  try {
    fs.writeFileSync(USAGE_LEDGER_PATH, JSON.stringify(ledger, null, 2), { mode: 0o600 });
  } catch {
    // non-fatal
  }
}

/**
 * Authoritative server-side monthly usage lookup.
 * Default Free allowance = 3600s (60 min/mo); paid entitlements expand this cap.
 * Non-billable informational interactions (onboarding, Discover Voyager, placement test,
 * membership explanations, lesson intros) are tracked separately and NEVER deducted.
 */
export function getServerMonthlyUsage(
  uid: string,
  defaultMonthlyLimitSeconds = 3600
): ServerMonthlyUsage {
  const monthKey = getCurrentMonthKey();
  const ledger = readUsageLedger();
  const key = `${uid}:${monthKey}`;
  const existing = ledger[key];
  if (existing && existing.monthKey === monthKey) {
    return {
      ...existing,
      monthlyLimitSeconds: Math.max(existing.monthlyLimitSeconds || 0, defaultMonthlyLimitSeconds),
    };
  }
  return {
    monthKey,
    activeEducationalSeconds: 0,
    informationalSeconds: 0,
    monthlyLimitSeconds: defaultMonthlyLimitSeconds,
    updatedAt: new Date().toISOString(),
  };
}

export function setServerMonthlyAllowance(uid: string, monthlyLimitSeconds: number): void {
  const monthKey = getCurrentMonthKey();
  const ledger = readUsageLedger();
  const key = `${uid}:${monthKey}`;
  const current = getServerMonthlyUsage(uid, monthlyLimitSeconds);
  ledger[key] = {
    ...current,
    monthlyLimitSeconds: Math.max(3600, Math.round(monthlyLimitSeconds)),
    updatedAt: new Date().toISOString(),
  };
  writeUsageLedger(ledger);
}

export function recordServerUsageSeconds(
  uid: string,
  deltaSeconds: number,
  isNonBillable: boolean
): ServerMonthlyUsage {
  const safeDelta = Math.max(0, Math.min(3600, Math.round(deltaSeconds)));
  const monthKey = getCurrentMonthKey();
  const ledger = readUsageLedger();
  const key = `${uid}:${monthKey}`;
  const current = getServerMonthlyUsage(uid);
  const next: ServerMonthlyUsage = {
    ...current,
    activeEducationalSeconds: isNonBillable
      ? current.activeEducationalSeconds
      : current.activeEducationalSeconds + safeDelta,
    informationalSeconds: isNonBillable
      ? current.informationalSeconds + safeDelta
      : current.informationalSeconds,
    updatedAt: new Date().toISOString(),
  };
  ledger[key] = next;
  writeUsageLedger(ledger);
  return next;
}

/**
 * Checks whether a client-submitted prompt represents an authorized non-billable
 * informational, commercial consultation, onboarding, or diagnostic interaction (Phase 5 §5.1).
 * Never deducts from Discover Voyager's 1h/month educational practice balance.
 */
export function isServerNonBillablePrompt(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  return (
    text.includes("[NON_BILLABLE_SUPPORT_SESSION:") ||
    text.includes("[VOYAGER_INFO_SESSION:") ||
    text.includes("[LESSON_INTRODUCTION:") ||
    text.includes("[DISCOVER_VOYAGER_WALKTHROUGH:") ||
    text.includes("[ENGLISH_PLACEMENT_DIAGNOSTIC:") ||
    text.includes("[PRIVATE_TEACHER_QUESTIONNAIRE:") ||
    text.includes("[PRIVATE_LESSON_COORDINATION:") ||
    text.includes("[PLATFORM_SUPPORT_SESSION:") ||
    text.includes("[PROFILE_TOUR_SESSION:") ||
    text.includes("[COMMERCIAL_CONSULTATION:") ||
    text.includes("[VOYAGER_COMMERCIAL_ADVISOR:") ||
    text.includes("[MEMBERSHIP_INQUIRY:") ||
    text.includes("[MEMBERSHIP_CALCULATOR_GUIDE:") ||
    text.includes("[PRICING_AND_PROPOSAL_ASSISTANCE:") ||
    text.includes("[ACCOUNT_AND_BILLING_SUPPORT:")
  );
}
