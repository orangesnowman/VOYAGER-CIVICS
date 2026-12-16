import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Request, Response, NextFunction } from "express";
import { logSecurityEvent } from "./rateLimiter";

export interface DecodedIdToken {
  uid: string;
  sub: string;
  aud: string;
  iss: string;
  iat: number;
  exp: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  firebase?: Record<string, unknown>;
  [key: string]: unknown;
}

export type VoyagerRole =
  | "SUPER_ADMIN"
  | "INSTITUTIONAL_ADMIN"
  | "ADMIN"
  | "TEACHER"
  | "STUDENT"
  | "GUEST";

export interface AuthenticatedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  role: VoyagerRole;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isInstitutionalAdmin: boolean;
  institutionId: string | null;
  isTeacher: boolean;
  isGuest: boolean;
  tokenIssuedAt?: number;
}

declare global {
  namespace Express {
    interface Request {
      caller?: AuthenticatedCaller;
    }
  }
}

let cachedProjectId: string | null = null;

export function readFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_PROJECT_ID.trim()) {
    cachedProjectId = process.env.FIREBASE_PROJECT_ID.trim();
    return cachedProjectId;
  }
  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf-8"));
      if (parsed?.projectId && parsed.projectId !== "remixed-project-id") {
        cachedProjectId = String(parsed.projectId).trim();
        return cachedProjectId;
      }
    }
  } catch (err: any) {
    logSecurityEvent("FIREBASE_CONFIG_READ_ERROR", { error: err?.message || "unknown" });
  }
  return "";
}

const FIREBASE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedPublicCerts: Record<string, string> = {};
let certsExpiresAtMs = 0;

async function fetchFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certsExpiresAtMs > now && Object.keys(cachedPublicCerts).length > 0) {
    return cachedPublicCerts;
  }
  const res = await fetch(FIREBASE_CERTS_URL, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`certs_http_${res.status}`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number.parseInt(maxAgeMatch[1], 10)) : 3600;
  cachedPublicCerts = certs;
  certsExpiresAtMs = now + maxAgeSec * 1000;
  return certs;
}

function decodeBase64UrlJson(segment: string): Record<string, any> | null {
  try {
    const json = Buffer.from(segment, "base64url").toString("utf8");
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseEmailSet(envValue: string | undefined, defaults: string[]): Set<string> {
  const raw = envValue && envValue.trim().length > 0 ? envValue : defaults.join(",");
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.includes("@"))
  );
}

const VALID_INSTITUTION_ID_REGEX = /^[A-Za-z0-9_-]{2,64}$/;

export function sanitizeInstitutionId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return VALID_INSTITUTION_ID_REGEX.test(trimmed) ? trimmed : null;
}

function parseInstitutionalAdminMap(envValue: string | undefined): Map<string, string> {
  const result = new Map<string, string>();
  if (!envValue || !envValue.trim()) return result;
  for (const pair of envValue.split(",")) {
    const idx = pair.indexOf(":");
    if (idx <= 0) continue;
    const email = pair.slice(0, idx).trim().toLowerCase();
    const institutionId = sanitizeInstitutionId(pair.slice(idx + 1));
    if (email.includes("@") && institutionId) {
      result.set(email, institutionId);
    }
  }
  return result;
}

/**
 * Resolves server-authoritative institutionId strictly from verified Firebase Custom Claims
 * or verified server-side VOYAGER_INSTITUTIONAL_ADMIN_MAP (requires email_verified === true).
 */
export function resolveAuthoritativeInstitutionId(decoded: DecodedIdToken): string | null {
  const claimInstitution = sanitizeInstitutionId((decoded as any).institutionId);
  if (claimInstitution) return claimInstitution;

  const email = String(decoded.email || "").trim().toLowerCase();
  if (email && decoded.email_verified === true) {
    const map = parseInstitutionalAdminMap(process.env.VOYAGER_INSTITUTIONAL_ADMIN_MAP);
    const mapped = map.get(email);
    if (mapped) return mapped;
  }

  return null;
}

/**
 * Server-authoritative RBAC resolver (Phase 1 + Phase 3.1/3.6/3.9).
 * Never trusts client-supplied role declarations, localStorage flags, or partial email prefixes.
 * Privileged roles strictly require verified emails or verified Firebase custom claims.
 */
export function resolveAuthoritativeRole(decoded: DecodedIdToken): VoyagerRole {
  const email = String(decoded.email || "").trim().toLowerCase();
  const emailVerified = decoded.email_verified === true;

  // 1. Check verified Firebase Custom Claims if present (set via IAM/Admin SDK)
  const claimRole = typeof (decoded as any).role === "string"
    ? String((decoded as any).role).trim().toUpperCase()
    : "";
  if (claimRole === "SUPER_ADMIN") return "SUPER_ADMIN";
  if (claimRole === "INSTITUTIONAL_ADMIN" || (decoded as any).institutionalAdmin === true) {
    return "INSTITUTIONAL_ADMIN";
  }
  if (claimRole === "ADMIN" || (decoded as any).admin === true) return "ADMIN";
  if (claimRole === "TEACHER" || (decoded as any).teacher === true) return "TEACHER";

  // 2. Check server-side environment allowlists (strict exact match + email_verified === true)
  if (email && emailVerified) {
    const superAdmins = parseEmailSet(process.env.VOYAGER_SUPER_ADMIN_EMAILS, [
      "theorangesnowman@gmail.com",
    ]);
    if (superAdmins.has(email)) return "SUPER_ADMIN";

    const institutionalAdmins = parseInstitutionalAdminMap(
      process.env.VOYAGER_INSTITUTIONAL_ADMIN_MAP
    );
    if (institutionalAdmins.has(email)) return "INSTITUTIONAL_ADMIN";

    const admins = parseEmailSet(process.env.VOYAGER_ADMIN_EMAILS, []);
    if (admins.has(email)) return "ADMIN";

    const teachers = parseEmailSet(process.env.VOYAGER_TEACHER_EMAILS, [
      "alejandra@usavoyager.com",
    ]);
    if (teachers.has(email)) return "TEACHER";
  }

  return "STUDENT";
}

export function buildCallerFromDecodedToken(decoded: DecodedIdToken): AuthenticatedCaller {
  const role = resolveAuthoritativeRole(decoded);
  const institutionId = resolveAuthoritativeInstitutionId(decoded);
  const isSuperAdmin = role === "SUPER_ADMIN";
  const isInstitutionalAdmin = role === "INSTITUTIONAL_ADMIN";
  return {
    uid: decoded.uid,
    email: String(decoded.email || "").trim().toLowerCase(),
    emailVerified: decoded.email_verified === true,
    name: String(decoded.name || "").trim(),
    role,
    isSuperAdmin,
    isInstitutionalAdmin,
    institutionId,
    isAdmin: isSuperAdmin || isInstitutionalAdmin || role === "ADMIN",
    isTeacher: role === "TEACHER" || isInstitutionalAdmin || role === "ADMIN" || isSuperAdmin,
    isGuest: false,
    tokenIssuedAt: decoded.iat,
  };
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== "string") return null;
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=+/]*)$/);
  return match ? match[1] : null;
}

/**
 * Cryptographically verifies a Firebase ID token (RS256 signature + expiry + audience + issuer)
 * against Google's official Secure Token X.509 public certificates using native Node crypto.
 * Requires zero IAM and zero heavyweight Admin SDK runtime dependencies.
 */
export async function verifyFirebaseIdToken(token: string): Promise<AuthenticatedCaller | null> {
  if (!token || token.length < 40 || token.length > 8192) {
    return null;
  }
  try {
    const projectId = readFirebaseProjectId();
    if (!projectId) {
      throw new Error("missing_project_id");
    }

    const parts = token.split(".");
    if (parts.length !== 3) {
      return null;
    }
    const [headerB64, payloadB64, signatureB64] = parts;
    const header = decodeBase64UrlJson(headerB64);
    const payload = decodeBase64UrlJson(payloadB64);
    if (!header || !payload) {
      return null;
    }

    if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
      return null;
    }

    let certs = await fetchFirebasePublicCerts(false);
    let certPem = certs[header.kid];
    if (!certPem) {
      certs = await fetchFirebasePublicCerts(true);
      certPem = certs[header.kid];
    }
    if (!certPem) {
      logSecurityEvent("AUTH_TOKEN_INVALID", { code: "unknown_kid" });
      return null;
    }

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureValid = verifier.verify(certPem, Buffer.from(signatureB64, "base64url"));
    if (!signatureValid) {
      logSecurityEvent("AUTH_TOKEN_INVALID", { code: "invalid_signature" });
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIssuer = `https://securetoken.google.com/${projectId}`;
    const sub = typeof payload.sub === "string" ? payload.sub : "";

    if (
      payload.aud !== projectId ||
      payload.iss !== expectedIssuer ||
      !sub ||
      sub.length > 128 ||
      typeof payload.exp !== "number" ||
      payload.exp <= nowSec - 60 ||
      typeof payload.iat !== "number" ||
      payload.iat > nowSec + 300 ||
      (typeof payload.auth_time === "number" && payload.auth_time > nowSec + 300)
    ) {
      logSecurityEvent("AUTH_TOKEN_INVALID", { code: "invalid_claims" });
      return null;
    }

    const decoded: DecodedIdToken = {
      ...(payload as Record<string, unknown>),
      uid: sub,
      sub,
      aud: payload.aud,
      iss: payload.iss,
      iat: payload.iat,
      exp: payload.exp,
      auth_time: typeof payload.auth_time === "number" ? payload.auth_time : undefined,
      email: typeof payload.email === "string" ? payload.email : undefined,
      email_verified: payload.email_verified === true,
      name: typeof payload.name === "string" ? payload.name : undefined,
    };

    return buildCallerFromDecodedToken(decoded);
  } catch (err: any) {
    logSecurityEvent("AUTH_TOKEN_INVALID", {
      code: err?.code || err?.message || "invalid_token",
    });
    return null;
  }
}

export function getClientIp(req: Request | { headers?: any; socket?: any }): string {
  const fwd = req.headers?.["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || "unknown").slice(0, 64);
}

/**
 * Express middleware: requires a cryptographically verified Firebase ID token.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    logSecurityEvent("AUTH_MISSING_TOKEN", {
      method: req.method,
      path: req.path,
      ip: getClientIp(req),
    });
    res.status(401).json({
      error: "Authentication required. Provide a valid Bearer Firebase ID token.",
      code: "AUTH_REQUIRED",
    });
    return;
  }

  const caller = await verifyFirebaseIdToken(token);
  if (!caller) {
    logSecurityEvent("AUTH_REJECTED", {
      method: req.method,
      path: req.path,
      ip: getClientIp(req),
    });
    res.status(401).json({
      error: "Invalid or expired authentication token.",
      code: "INVALID_TOKEN",
    });
    return;
  }

  req.caller = caller;
  next();
}

/**
 * Express middleware: attaches verified caller if Authorization header is present,
 * otherwise proceeds without failing (used only for explicitly authorized public onboarding routes).
 */
export async function attachOptionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);
  if (token) {
    const caller = await verifyFirebaseIdToken(token);
    if (caller) {
      req.caller = caller;
    }
  }
  next();
}

/**
 * Express middleware factory: enforces server-side RBAC role membership.
 */
export function requireRole(...allowedRoles: VoyagerRole[]) {
  const allowed = new Set<VoyagerRole>(allowedRoles);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.caller) {
      res.status(401).json({ error: "Authentication required.", code: "AUTH_REQUIRED" });
      return;
    }
    if (!allowed.has(req.caller.role)) {
      logSecurityEvent("RBAC_DENIED", {
        uid: req.caller.uid,
        role: req.caller.role,
        requiredRoles: allowedRoles,
        method: req.method,
        path: req.path,
        ip: getClientIp(req),
      });
      res.status(403).json({
        error: "Insufficient permissions for this resource.",
        code: "FORBIDDEN",
      });
      return;
    }
    next();
  };
}

/**
 * Phase 3.6 & 3.9: Server-side institutional isolation middleware (fail-closed).
 * - SUPER_ADMIN may access any institution.
 * - INSTITUTIONAL_ADMIN may access ONLY their own server-verified institutionId.
 * - All other callers or cross-institution requests are denied with HTTP 403 and audited.
 */
export function requireInstitutionAccess(
  extractTargetInstitutionId: (req: Request) => string | null | undefined
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const caller = req.caller;
    if (!caller) {
      res.status(401).json({ error: "Authentication required.", code: "AUTH_REQUIRED" });
      return;
    }
    if (caller.isSuperAdmin) {
      next();
      return;
    }
    const targetInst = sanitizeInstitutionId(extractTargetInstitutionId(req));
    if (!caller.isInstitutionalAdmin || !caller.institutionId || !targetInst || caller.institutionId !== targetInst) {
      logSecurityEvent("INSTITUTION_ISOLATION_DENIED", {
        uid: caller.uid,
        role: caller.role,
        callerInstitutionId: caller.institutionId,
        targetInstitutionId: targetInst || "missing_or_invalid",
        method: req.method,
        path: req.path,
        ip: getClientIp(req),
      });
      res.status(403).json({
        error: "Access restricted to your verified institution.",
        code: "INSTITUTION_ISOLATION_DENIED",
      });
      return;
    }
    next();
  };
}

/**
 * Phase 3.1: Server-side verification for administrative role-context switching.
 * Strictly permits ONLY server-verified SUPER_ADMIN; logs every allow/deny attempt.
 */
export function authorizeServerSuperAdminRoleSwitch(
  caller: AuthenticatedCaller | undefined,
  requestedContext: string,
  ip: string
): { allowed: boolean; normalizedContext?: "STUDENT" | "TEACHER" | "INSTITUTIONAL_ADMIN" | "SUPER_ADMIN"; reason: string } {
  const normalized = String(requestedContext || "").trim().toUpperCase();
  const validContexts = new Set(["STUDENT", "TEACHER", "INSTITUTIONAL_ADMIN", "SUPER_ADMIN"]);
  if (!caller || caller.isGuest) {
    logSecurityEvent("ROLE_CONTEXT_SWITCH_DENIED", { reason: "AUTH_REQUIRED", requestedContext: normalized, ip });
    return { allowed: false, reason: "AUTH_REQUIRED" };
  }
  if (!caller.isSuperAdmin || caller.role !== "SUPER_ADMIN") {
    logSecurityEvent("ROLE_CONTEXT_SWITCH_DENIED", {
      uid: caller.uid,
      role: caller.role,
      requestedContext: normalized,
      reason: "SUPER_ADMIN_ONLY",
      ip,
    });
    return { allowed: false, reason: "ROLE_CONTEXT_SWITCH_RESTRICTED_TO_SUPER_ADMIN" };
  }
  if (!validContexts.has(normalized)) {
    logSecurityEvent("ROLE_CONTEXT_SWITCH_DENIED", {
      uid: caller.uid,
      requestedContext: normalized,
      reason: "INVALID_ROLE_CONTEXT",
      ip,
    });
    return { allowed: false, reason: "INVALID_ROLE_CONTEXT" };
  }
  logSecurityEvent("ROLE_CONTEXT_SWITCH_AUTHORIZED", {
    uid: caller.uid,
    role: caller.role,
    targetContext: normalized,
    ip,
  });
  return {
    allowed: true,
    normalizedContext: normalized as "STUDENT" | "TEACHER" | "INSTITUTIONAL_ADMIN" | "SUPER_ADMIN",
    reason: "SUPER_ADMIN_CONTEXT_SWITCH_AUTHORIZED",
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// SIGNED SINGLE-USE WEBSOCKET TICKETS (FOR /api/live)
// ─────────────────────────────────────────────────────────────────────────────

const WS_TICKET_SECRET =
  process.env.WS_TICKET_SECRET && process.env.WS_TICKET_SECRET.length >= 24
    ? process.env.WS_TICKET_SECRET
    : crypto.randomBytes(32).toString("hex");

const WS_TICKET_TTL_MS = 60_000; // 60 seconds single-use ticket

interface IssuedWsTicket {
  id: string;
  caller: AuthenticatedCaller;
  ip: string;
  expiresAt: number;
  used: boolean;
  isNonBillableOnboarding: boolean;
}

const issuedWsTickets = new Map<string, IssuedWsTicket>();

// Periodic cleanup of expired tickets
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of issuedWsTickets.entries()) {
    if (entry.used || entry.expiresAt <= now) {
      issuedWsTickets.delete(key);
    }
  }
}, 60_000).unref();

function signTicketId(ticketId: string): string {
  const mac = crypto
    .createHmac("sha256", WS_TICKET_SECRET)
    .update(ticketId)
    .digest("base64url");
  return `${ticketId}.${mac}`;
}

function verifyTicketSignature(signedTicket: string): string | null {
  if (!signedTicket || typeof signedTicket !== "string") return null;
  const parts = signedTicket.split(".");
  if (parts.length !== 2) return null;
  const [ticketId, providedMac] = parts;
  if (!ticketId || !providedMac) return null;
  const expectedMac = crypto
    .createHmac("sha256", WS_TICKET_SECRET)
    .update(ticketId)
    .digest("base64url");
  const a = Buffer.from(providedMac);
  const b = Buffer.from(expectedMac);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return ticketId;
}

export function issueWsTicket(params: {
  caller: AuthenticatedCaller;
  ip: string;
  isNonBillableOnboarding?: boolean;
}): { ticket: string; expiresAt: number } {
  const ticketId = crypto.randomBytes(20).toString("base64url");
  const expiresAt = Date.now() + WS_TICKET_TTL_MS;
  issuedWsTickets.set(ticketId, {
    id: ticketId,
    caller: params.caller,
    ip: params.ip,
    expiresAt,
    used: false,
    isNonBillableOnboarding: Boolean(params.isNonBillableOnboarding),
  });
  return {
    ticket: signTicketId(ticketId),
    expiresAt,
  };
}

export function consumeWsTicket(
  signedTicket: string | null | undefined,
  requestIp: string
): { caller: AuthenticatedCaller; isNonBillableOnboarding: boolean } | null {
  if (!signedTicket) return null;
  const ticketId = verifyTicketSignature(signedTicket);
  if (!ticketId) return null;

  const entry = issuedWsTickets.get(ticketId);
  if (!entry || entry.used || entry.expiresAt <= Date.now()) {
    issuedWsTickets.delete(ticketId);
    return null;
  }

  // Bind guest tickets strictly to originating IP
  if (entry.caller.isGuest && entry.ip !== requestIp) {
    logSecurityEvent("WS_TICKET_IP_MISMATCH", {
      expectedIp: entry.ip,
      actualIp: requestIp,
    });
    return null;
  }

  entry.used = true;
  issuedWsTickets.delete(ticketId);
  return {
    caller: entry.caller,
    isNonBillableOnboarding: entry.isNonBillableOnboarding,
  };
}

/**
 * Verifies same-origin for browser-initiated public onboarding requests (guest WS ticket, leads).
 */
export function isAllowedRequestOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser / same-origin fetch without Origin header
  try {
    const parsedOrigin = new URL(origin);
    const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    if (hostHeader && parsedOrigin.host.toLowerCase() === hostHeader.toLowerCase()) {
      return true;
    }
    if (process.env.APP_URL) {
      const appUrl = new URL(process.env.APP_URL);
      if (parsedOrigin.host.toLowerCase() === appUrl.host.toLowerCase()) {
        return true;
      }
    }
    if (
      process.env.NODE_ENV !== "production" &&
      (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1")
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
