import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  calculateCustomMembershipPrice,
  calculatePartialSaleAutonomousBreakdown,
  sanitizeCustomMembershipSelection,
  type CustomMembershipSelection,
} from "../../src/config/membershipPricingConfig";
import { logSecurityEvent } from "./rateLimiter";

export interface AuthoritativePriceResult {
  valid: boolean;
  amountCents: number;
  amountDecimal: number;
  currency: string;
  description: string;
  source: "custom_membership" | "catalog_plan" | "catalog_item";
  selection?: CustomMembershipSelection;
  error?: string;
}

/**
 * Authoritative server-side catalog for existing non-slider SKUs (preserves current pricing structure).
 */
const AUTHORITATIVE_CATALOG_CENTS: Record<
  string,
  { amountCents: number; currency: string; description: string }
> = {
  basic_plan: { amountCents: 1900, currency: "usd", description: "USA Voyager Basic Plan" },
  pro_plan: { amountCents: 4900, currency: "usd", description: "USA Voyager Pro Plan" },
  pro_upgrade: { amountCents: 4900, currency: "usd", description: "USA Voyager PRO Plan Upgrade" },
  basic: { amountCents: 1900, currency: "usd", description: "USA Voyager Basic Plan" },
  pro: { amountCents: 4900, currency: "usd", description: "USA Voyager Pro Plan" },
  sample: { amountCents: 2900, currency: "usd", description: "30-Min Diagnostic Session" },
  monthly_4: { amountCents: 4900, currency: "usd", description: "USA Voyager Immersion Coaching (4 Sessions/mo)" },
  monthly_8: { amountCents: 9900, currency: "usd", description: "USA Voyager Intensive Coaching (8 Sessions/mo)" },
  civics: { amountCents: 1900, currency: "usd", description: "USCIS Civics 128 Study Course" },
  civics_course: { amountCents: 1900, currency: "usd", description: "USCIS Civics 128 Study Course" },
  single_lesson: { amountCents: 300, currency: "usd", description: "Individual Personalized Lesson" },
  lesson: { amountCents: 300, currency: "usd", description: "Individual Personalized Lesson" },
  diagnostic: { amountCents: 2900, currency: "usd", description: "1-on-1 Teacher Diagnostic Session" },
  teacher_diagnostic: { amountCents: 2900, currency: "usd", description: "1-on-1 Teacher Diagnostic Session" },
  private_session: { amountCents: 2500, currency: "usd", description: "1-on-1 Private Teacher Hour" },
  membership: { amountCents: 1900, currency: "usd", description: "USA Voyager Membership" },
};

/**
 * Computes and validates payment amounts exclusively on the server using authoritative pricing rules.
 * Rejects tampered/manipulated client amounts.
 */
export function resolveAuthoritativePaymentAmount(payload: {
  customSelection?: unknown;
  optionType?: string;
  closingMode?: string;
  refundPolicyAcceptedForUnconfirmed?: boolean;
  currency?: string;
  clientAmountCents?: number;
  itemCount?: number;
}): AuthoritativePriceResult {
  const requestedCurrency =
    typeof payload.currency === "string" && /^[a-z]{3}$/i.test(payload.currency.trim())
      ? payload.currency.trim().toLowerCase()
      : "usd";

  // 1. Custom membership selection (authoritative calculator pricing)
  if (payload.customSelection && typeof payload.customSelection === "object") {
    const selection = sanitizeCustomMembershipSelection(payload.customSelection as any);
    const isPartialAutonomousOnly =
      payload.closingMode === "partial_sale" && payload.refundPolicyAcceptedForUnconfirmed !== true;
    const breakdown = isPartialAutonomousOnly
      ? calculatePartialSaleAutonomousBreakdown(selection, MEMBERSHIP_ADMIN_PRICING_CONFIG)
      : calculateCustomMembershipPrice(selection, MEMBERSHIP_ADMIN_PRICING_CONFIG);

    const amountDecimal = Number(breakdown.activeAmountConverted.toFixed(2));
    const amountCents = Math.round(amountDecimal * 100);
    const currency = selection.currency.toLowerCase();

    if (amountCents < 0) {
      return {
        valid: false,
        amountCents: 0,
        amountDecimal: 0,
        currency,
        description: "USA Voyager Custom Membership",
        source: "custom_membership",
        error: "Calculated amount cannot be negative.",
      };
    }

    if (
      typeof payload.clientAmountCents === "number" &&
      Number.isFinite(payload.clientAmountCents) &&
      Math.abs(Math.round(payload.clientAmountCents) - amountCents) > 1
    ) {
      return {
        valid: false,
        amountCents,
        amountDecimal,
        currency,
        description: "USA Voyager Custom Membership",
        source: "custom_membership",
        error: "Submitted payment amount does not match authoritative server pricing.",
      };
    }

    return {
      valid: true,
      amountCents,
      amountDecimal,
      currency,
      description: `USA Voyager Custom Membership (${selection.billingCycle})`,
      source: "custom_membership",
      selection,
    };
  }

  // 2. Known catalog optionType (Basic/Pro/Course/Single Lesson)
  const normalizedType = String(payload.optionType || "").trim().toLowerCase();
  const catalogEntry = AUTHORITATIVE_CATALOG_CENTS[normalizedType];
  if (catalogEntry) {
    const qty =
      typeof payload.itemCount === "number" && Number.isInteger(payload.itemCount) && payload.itemCount >= 1 && payload.itemCount <= 20
        ? payload.itemCount
        : 1;
    const expectedCents = catalogEntry.amountCents * qty;

    if (
      typeof payload.clientAmountCents === "number" &&
      Number.isFinite(payload.clientAmountCents) &&
      Math.abs(Math.round(payload.clientAmountCents) - expectedCents) > 1
    ) {
      return {
        valid: false,
        amountCents: expectedCents,
        amountDecimal: Number((expectedCents / 100).toFixed(2)),
        currency: catalogEntry.currency,
        description: catalogEntry.description,
        source: "catalog_plan",
        error: "Submitted payment amount does not match authoritative catalog pricing.",
      };
    }

    return {
      valid: true,
      amountCents: expectedCents,
      amountDecimal: Number((expectedCents / 100).toFixed(2)),
      currency: requestedCurrency === catalogEntry.currency ? requestedCurrency : catalogEntry.currency,
      description: catalogEntry.description,
      source: "catalog_plan",
    };
  }

  return {
    valid: false,
    amountCents: 0,
    amountDecimal: 0,
    currency: requestedCurrency,
    description: "",
    source: "catalog_item",
    error: "A valid customSelection or authoritative catalog optionType is required.",
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// SERVER-SIDE MINOR & THIRD-PARTY AUTHORIZATION GATE
// ─────────────────────────────────────────────────────────────────────────────

export interface ApprovalGateInput {
  requiresApproval?: boolean;
  proposalStatus?: string;
  approverRole?: string;
  studentAge?: number;
  approvalVerified?: boolean;
  existingOpportunities?: any[];
  uid: string;
  email: string;
}

export interface ApprovalGateResult {
  allowed: boolean;
  reason?: string;
  code?: string;
}

export function evaluateThirdPartyApprovalGate(input: ApprovalGateInput): ApprovalGateResult {
  // 1. Direct request indicators
  const isMinorAge = typeof input.studentAge === "number" && Number.isFinite(input.studentAge) && input.studentAge > 0 && input.studentAge < 18;
  const hasUnresolvedRequestApproval =
    (input.requiresApproval === true ||
      input.proposalStatus === "saved_pending_approval" ||
      input.approverRole === "parent_guardian" ||
      input.approverRole === "boss_company" ||
      input.approverRole === "partner_spouse" ||
      isMinorAge) &&
    input.approvalVerified !== true;

  if (hasUnresolvedRequestApproval) {
    return {
      allowed: false,
      code: "THIRD_PARTY_APPROVAL_REQUIRED",
      reason: isMinorAge || input.approverRole === "parent_guardian"
        ? "Verified parent or legal guardian authorization is required before completing payment."
        : "Required third-party proposal authorization has not been verified yet.",
    };
  }

  // 2. Cross-check server-stored commercial opportunities for this user
  if (Array.isArray(input.existingOpportunities)) {
    const userOpps = input.existingOpportunities.filter(
      (opp) =>
        opp &&
        ((opp.ownerUid && opp.ownerUid === input.uid) ||
          (input.email &&
            typeof opp.studentEmail === "string" &&
            opp.studentEmail.toLowerCase() === input.email.toLowerCase()))
    );
    const blockingOpp = userOpps.find((opp) => {
      const ag = opp.agreements || {};
      const ctx = ag.approvalContext || {};
      const pendingStatus = ag.proposalStatus === "saved_pending_approval";
      const needsApproval = ctx.requiresApproval === true || ctx.approverRole === "parent_guardian";
      const verified = opp.approvalVerified === true || ctx.approvalVerified === true;
      return (pendingStatus || needsApproval) && !verified;
    });

    if (blockingOpp) {
      return {
        allowed: false,
        code: "THIRD_PARTY_APPROVAL_REQUIRED",
        reason: "Your saved commercial proposal requires verified guardian or sponsor authorization prior to billing.",
      };
    }
  }

  return { allowed: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// SERVER-SIDE PAYMENT INTENT LEDGER & IDEMPOTENCY STORE
// ─────────────────────────────────────────────────────────────────────────────

export interface ServerPaymentIntentRecord {
  paymentIntentId: string;
  uid: string;
  email: string;
  amountCents: number;
  amountDecimal: number;
  currency: string;
  description: string;
  optionType: string;
  isLiveStripe: boolean;
  status: "created" | "succeeded" | "failed";
  idempotencyKey?: string;
  receiptId?: string;
  createdAt: string;
  updatedAt: string;
}

const INTENT_LEDGER_PATH = path.join(process.cwd(), ".voyager_payment_intents.json");
const WEBHOOK_EVENTS_PATH = path.join(process.cwd(), ".voyager_stripe_webhook_events.json");

function loadIntentLedger(): Record<string, ServerPaymentIntentRecord> {
  try {
    if (fs.existsSync(INTENT_LEDGER_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(INTENT_LEDGER_PATH, "utf-8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

function saveIntentLedger(ledger: Record<string, ServerPaymentIntentRecord>): void {
  try {
    fs.writeFileSync(INTENT_LEDGER_PATH, JSON.stringify(ledger, null, 2), { mode: 0o600 });
  } catch {
    // ignore
  }
}

export function recordServerPaymentIntent(record: ServerPaymentIntentRecord): void {
  const ledger = loadIntentLedger();
  ledger[record.paymentIntentId] = record;
  saveIntentLedger(ledger);
}

export function getServerPaymentIntent(paymentIntentId: string): ServerPaymentIntentRecord | null {
  const ledger = loadIntentLedger();
  return ledger[paymentIntentId] || null;
}

export function findPaymentIntentByIdempotencyKey(
  uid: string,
  idempotencyKey: string
): ServerPaymentIntentRecord | null {
  if (!idempotencyKey) return null;
  const ledger = loadIntentLedger();
  for (const record of Object.values(ledger)) {
    if (record.uid === uid && record.idempotencyKey === idempotencyKey) {
      return record;
    }
  }
  return null;
}

export function markServerPaymentIntentStatus(
  paymentIntentId: string,
  status: "succeeded" | "failed",
  receiptId?: string
): ServerPaymentIntentRecord | null {
  const ledger = loadIntentLedger();
  const existing = ledger[paymentIntentId];
  if (!existing) return null;
  const updated: ServerPaymentIntentRecord = {
    ...existing,
    status,
    receiptId: receiptId || existing.receiptId,
    updatedAt: new Date().toISOString(),
  };
  ledger[paymentIntentId] = updated;
  saveIntentLedger(ledger);
  return updated;
}

export function isSimulatedPaymentsAllowed(): boolean {
  if (process.env.VOYAGER_ALLOW_DEMO_PAYMENTS === "false") return false;
  if (process.env.NODE_ENV === "production") {
    return process.env.VOYAGER_ALLOW_DEMO_PAYMENTS === "true";
  }
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// STRIPE WEBHOOK SIGNATURE VERIFICATION (HMAC-SHA256 + REPLAY PROTECTION)
// ─────────────────────────────────────────────────────────────────────────────

export function verifyStripeWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  webhookSecret: string,
  toleranceSeconds = 300
): { valid: boolean; error?: string } {
  if (!webhookSecret) {
    return { valid: false, error: "STRIPE_WEBHOOK_SECRET is not configured." };
  }
  if (!signatureHeader || typeof signatureHeader !== "string") {
    return { valid: false, error: "Missing Stripe-Signature header." };
  }

  const parts = signatureHeader.split(",").map((p) => p.trim());
  let timestampStr = "";
  const signatures: string[] = [];

  for (const part of parts) {
    const [k, v] = part.split("=");
    if (k === "t" && v) timestampStr = v;
    if (k === "v1" && v) signatures.push(v);
  }

  const timestamp = Number(timestampStr);
  if (!Number.isFinite(timestamp) || signatures.length === 0) {
    return { valid: false, error: "Malformed Stripe-Signature header." };
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return { valid: false, error: "Stripe webhook timestamp outside replay tolerance window." };
  }

  const signedPayload = `${timestampStr}.${rawBody.toString("utf8")}`;
  const expectedSig = crypto
    .createHmac("sha256", webhookSecret)
    .update(signedPayload, "utf8")
    .digest("hex");

  const expectedBuf = Buffer.from(expectedSig, "hex");
  const matched = signatures.some((sig) => {
    try {
      const providedBuf = Buffer.from(sig, "hex");
      return providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);
    } catch {
      return false;
    }
  });

  if (!matched) {
    logSecurityEvent("WEBHOOK_SIGNATURE_INVALID", { timestamp });
    return { valid: false, error: "Invalid Stripe webhook signature." };
  }

  return { valid: true };
}

export function hasProcessedStripeWebhookEvent(eventId: string): boolean {
  try {
    if (fs.existsSync(WEBHOOK_EVENTS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(WEBHOOK_EVENTS_PATH, "utf-8"));
      if (Array.isArray(parsed)) return parsed.includes(eventId);
    }
  } catch {
    // ignore
  }
  return false;
}

export function markStripeWebhookEventProcessed(eventId: string): void {
  try {
    let list: string[] = [];
    if (fs.existsSync(WEBHOOK_EVENTS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(WEBHOOK_EVENTS_PATH, "utf-8"));
      if (Array.isArray(parsed)) list = parsed;
    }
    if (!list.includes(eventId)) {
      list.unshift(eventId);
      fs.writeFileSync(WEBHOOK_EVENTS_PATH, JSON.stringify(list.slice(0, 1000), null, 2), { mode: 0o600 });
    }
  } catch {
    // ignore
  }
}
