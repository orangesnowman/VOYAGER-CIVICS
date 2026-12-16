/**
 * Server-Side Authoritative Age & Commercial Eligibility Resolver
 * Enforces Article 1 Constitutional Safeguard #1:
 * - Independently resolves verified user age on the server from Firestore (`users/{uid}`)
 * - NEVER trusts client-supplied age to grant commercial access
 * - Fails CLOSED (`verifiedAge: null, commercialEligible: false`) if caller is a guest,
 *   if age is missing/invalid, if age < 18, or if Firestore IAM read fails (e.g., before T-06).
 *
 * Uses the official Firestore v1 REST API with GCP metadata / service-account OAuth2 tokens
 * so the server does not require the 65 MB firebase-admin / gRPC dependency tree.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readFirebaseProjectId, type AuthenticatedCaller } from "./auth";
import { logSecurityEvent } from "./rateLimiter";
import type { CallerAuthority, CallerRole } from "../../src/constitution/types";

let cachedDatabaseId: string | null = null;
let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

function readFirestoreDatabaseId(): string {
  if (cachedDatabaseId !== null) {
    return cachedDatabaseId || "(default)";
  }
  if (process.env.FIREBASE_DATABASE_ID && process.env.FIREBASE_DATABASE_ID.trim()) {
    cachedDatabaseId = process.env.FIREBASE_DATABASE_ID.trim();
    return cachedDatabaseId;
  }
  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf-8"));
      if (parsed?.firestoreDatabaseId && typeof parsed.firestoreDatabaseId === "string") {
        cachedDatabaseId = parsed.firestoreDatabaseId.trim();
        return cachedDatabaseId || "(default)";
      }
    }
  } catch {
    cachedDatabaseId = "";
  }
  cachedDatabaseId = "";
  return "(default)";
}

async function getGoogleCloudAccessToken(): Promise<string | null> {
  const now = Date.now();
  if (cachedAccessToken && cachedAccessToken.expiresAtMs > now + 30_000) {
    return cachedAccessToken.token;
  }

  // 1. Optional GOOGLE_APPLICATION_CREDENTIALS service account JSON
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credPath && fs.existsSync(credPath)) {
    try {
      const sa = JSON.parse(fs.readFileSync(credPath, "utf-8"));
      if (sa?.client_email && sa?.private_key) {
        const iat = Math.floor(now / 1000);
        const exp = iat + 3600;
        const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
        const claim = Buffer.from(
          JSON.stringify({
            iss: sa.client_email,
            scope: "https://www.googleapis.com/auth/datastore",
            aud: sa.token_uri || "https://oauth2.googleapis.com/token",
            iat,
            exp,
          })
        ).toString("base64url");
        const signer = crypto.createSign("RSA-SHA256");
        signer.update(`${header}.${claim}`);
        signer.end();
        const sig = signer.sign(sa.private_key, "base64url");
        const assertion = `${header}.${claim}.${sig}`;
        const tokenRes = await fetch(sa.token_uri || "https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion,
          }),
        });
        if (tokenRes.ok) {
          const body = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
          if (body.access_token) {
            cachedAccessToken = {
              token: body.access_token,
              expiresAtMs: now + (body.expires_in || 3600) * 1000,
            };
            return body.access_token;
          }
        }
      }
    } catch {
      // Fall through to metadata server
    }
  }

  // 2. Cloud Run / GCE Metadata server
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const metaRes = await fetch(
        "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
        {
          headers: { "Metadata-Flavor": "Google" },
          signal: controller.signal,
        }
      );
      if (metaRes.ok) {
        const body = (await metaRes.json()) as { access_token?: string; expires_in?: number };
        if (body.access_token) {
          cachedAccessToken = {
            token: body.access_token,
            expiresAtMs: now + (body.expires_in || 3600) * 1000,
          };
          return body.access_token;
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Non-GCP local dev environment without credentials -> fail closed
  }

  return null;
}

function decodeFirestoreValue(val: any): unknown {
  if (!val || typeof val !== "object") return undefined;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("stringValue" in val) return String(val.stringValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("timestampValue" in val) return String(val.timestampValue);
  if ("nullValue" in val) return null;
  if ("mapValue" in val && val.mapValue?.fields) {
    return decodeFirestoreFields(val.mapValue.fields);
  }
  if ("arrayValue" in val && Array.isArray(val.arrayValue?.values)) {
    return val.arrayValue.values.map(decodeFirestoreValue);
  }
  return undefined;
}

function decodeFirestoreFields(fields: Record<string, any> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== "object") return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

function mapCallerRole(role: AuthenticatedCaller["role"]): CallerRole {
  if (role === "SUPER_ADMIN") return "super_admin";
  if (role === "INSTITUTIONAL_ADMIN") return "institutional_admin";
  if (role === "ADMIN") return "admin";
  if (role === "TEACHER") return "teacher";
  if (role === "GUEST") return "guest";
  return "student";
}

function parseAgeFromProfileDoc(data: Record<string, unknown> | undefined): number | null {
  if (!data) return null;

  const numericCandidates = [data.age, (data.profile as any)?.age, (data.personalInfo as any)?.age];
  for (const candidate of numericCandidates) {
    const parsed = typeof candidate === "number" ? candidate : Number(candidate);
    if (Number.isFinite(parsed) && parsed >= 3 && parsed <= 120) {
      return Math.floor(parsed);
    }
  }

  const dobCandidates = [
    data.birthDate,
    data.dateOfBirth,
    data.dob,
    (data.profile as any)?.birthDate,
  ];
  for (const dob of dobCandidates) {
    if (typeof dob === "string" && dob.trim()) {
      const dt = new Date(dob);
      if (!Number.isNaN(dt.getTime())) {
        const now = new Date();
        let age = now.getUTCFullYear() - dt.getUTCFullYear();
        const m = now.getUTCMonth() - dt.getUTCMonth();
        if (m < 0 || (m === 0 && now.getUTCDate() < dt.getUTCDate())) {
          age -= 1;
        }
        if (age >= 3 && age <= 120) return age;
      }
    }
  }

  return null;
}

/**
 * Resolves authoritative CallerAuthority from verified Firebase caller + Firestore user record.
 * Strictly fail-closed on any missing credential, guest account, minor (< 18), or IAM/network error.
 */
export async function resolveServerCallerAuthority(
  caller: AuthenticatedCaller
): Promise<CallerAuthority> {
  const baseAuthority: CallerAuthority = {
    uid: caller.uid || null,
    role: mapCallerRole(caller.role),
    isAdmin: Boolean(caller.isAdmin || caller.isSuperAdmin || caller.isInstitutionalAdmin),
    isSuperAdmin: Boolean(caller.isSuperAdmin),
    isInstitutionalAdmin: Boolean(caller.isInstitutionalAdmin),
    institutionId: caller.institutionId ?? null,
    isTeacher: Boolean(caller.isTeacher),
    isGuest: Boolean(caller.isGuest),
    verifiedAge: null,
    commercialEligible: false,
    ageVerificationSource: "none",
  };

  // Guests and accounts without a UID can NEVER be commercially eligible
  if (caller.isGuest || !caller.uid) {
    return baseAuthority;
  }

  try {
    const projectId = readFirebaseProjectId();
    if (!projectId) {
      return baseAuthority;
    }

    const accessToken = await getGoogleCloudAccessToken();
    if (!accessToken) {
      return baseAuthority;
    }

    const databaseId = readFirestoreDatabaseId();
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(caller.uid)}`;

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });

    if (res.status === 404) {
      return baseAuthority;
    }
    if (!res.ok) {
      throw new Error(`firestore_http_${res.status}`);
    }

    const doc = (await res.json()) as { fields?: Record<string, any> };
    const decodedData = decodeFirestoreFields(doc.fields);
    const verifiedAge = parseAgeFromProfileDoc(decodedData);
    if (verifiedAge === null) {
      return baseAuthority;
    }

    return {
      ...baseAuthority,
      verifiedAge,
      commercialEligible: verifiedAge >= 18,
      ageVerificationSource: "firestore",
    };
  } catch (err: any) {
    // Fail-closed: if Firestore IAM (Phase 1 T-06) is not yet granted or read fails,
    // commercialEligible remains strictly false.
    logSecurityEvent("SERVER_AGE_LOOKUP_FAIL_CLOSED", {
      uid: caller.uid,
      reason: err?.code || err?.message || "firestore_read_unavailable",
    });
    return baseAuthority;
  }
}
