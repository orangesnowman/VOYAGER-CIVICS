/**
 * Server-Side Authoritative Age & Commercial Eligibility Resolver
 * Enforces Article 1 Constitutional Safeguard #1:
 * - Independently resolves verified user age on the server from Firestore (`users/{uid}`)
 * - NEVER trusts client-supplied age to grant commercial access
 * - Fails CLOSED (`verifiedAge: null, commercialEligible: false`) if caller is a guest,
 *   if age is missing/invalid, if age < 18, or if Firestore IAM read fails (e.g., before T-06).
 */

import fs from "node:fs";
import path from "node:path";
import { getFirestore } from "firebase-admin/firestore";
import { getFirebaseAdminApp, type AuthenticatedCaller } from "./auth";
import { logSecurityEvent } from "./rateLimiter";
import type { CallerAuthority, CallerRole } from "../../src/constitution/types";

let cachedDatabaseId: string | null = null;

function readFirestoreDatabaseId(): string | undefined {
  if (cachedDatabaseId !== null) {
    return cachedDatabaseId || undefined;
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
        return cachedDatabaseId || undefined;
      }
    }
  } catch {
    cachedDatabaseId = "";
  }
  cachedDatabaseId = "";
  return undefined;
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
    const adminApp = getFirebaseAdminApp();
    const databaseId = readFirestoreDatabaseId();
    const db = databaseId ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);
    const snap = await db.collection("users").doc(caller.uid).get();

    if (!snap.exists) {
      return baseAuthority;
    }

    const verifiedAge = parseAgeFromProfileDoc(snap.data() as Record<string, unknown>);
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
