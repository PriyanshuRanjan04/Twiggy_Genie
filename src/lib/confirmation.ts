import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const DEFAULT_CONFIRMATION_TTL_SECONDS = 5 * 60; // 5 minutes

export interface CartConfirmationPayload {
  jti: string;
  type: "cart_confirm";
  userId: string;
  cartId: string;
  restaurantId: string;
  totalPrice: number;
  iat: number;
  exp: number;
}

function getSecret(): string {
  const secret = process.env.EVAL_TOKEN_SECRET;
  if (!secret) {
    throw new Error("Missing required environment variable: EVAL_TOKEN_SECRET");
  }
  return secret;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(input: string): string {
  const normalized = input.replaceAll("-", "+").replaceAll("_", "/");
  const padding = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padding), "base64").toString("utf8");
}

function sign(data: string, secret: string): string {
  return base64UrlEncode(createHmac("sha256", secret).update(data).digest());
}

/**
 * Creates a short-lived signed confirmation token (default 5 minutes) for a finalized cart.
 * Phase 4's preview_order MCP tool will build on this helper.
 */
export function createCartConfirmation(params: {
  userId: string;
  cartId: string;
  restaurantId: string;
  totalPrice: number;
  ttlSeconds?: number;
}): { confirmationId: string; confirmationExpiresAt: Date } {
  const secret = getSecret();
  const ttlSeconds = params.ttlSeconds ?? DEFAULT_CONFIRMATION_TTL_SECONDS;
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + ttlSeconds;

  const payload: CartConfirmationPayload = {
    jti: randomUUID(),
    type: "cart_confirm",
    userId: params.userId,
    cartId: params.cartId,
    restaurantId: params.restaurantId,
    totalPrice: params.totalPrice,
    iat: nowSec,
    exp: expSec,
  };

  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = sign(encodedPayload, secret);
  return {
    confirmationId: `cfm_${encodedPayload}.${signature}`,
    confirmationExpiresAt: new Date(expSec * 1000),
  };
}

export type VerifyConfirmationResult =
  | { valid: true; payload: CartConfirmationPayload }
  | { valid: false; reason: "invalid" | "expired" | "forbidden" };

/**
 * Verifies a cart confirmation token's signature, expiry, and owning user.
 */
export function verifyCartConfirmation(
  confirmationId: string,
  expectedUserId: string,
): VerifyConfirmationResult {
  try {
    const secret = process.env.EVAL_TOKEN_SECRET;
    if (!secret || !confirmationId.startsWith("cfm_")) {
      return { valid: false, reason: "invalid" };
    }

    const tokenBody = confirmationId.slice(4);
    const parts = tokenBody.split(".");
    if (parts.length !== 2) return { valid: false, reason: "invalid" };

    const [encodedPayload, providedSignature] = parts;
    if (!encodedPayload || !providedSignature) return { valid: false, reason: "invalid" };

    const expectedSignature = sign(encodedPayload, secret);
    const expectedBuf = Buffer.from(expectedSignature, "utf8");
    const providedBuf = Buffer.from(providedSignature, "utf8");
    if (expectedBuf.length !== providedBuf.length) return { valid: false, reason: "invalid" };
    if (!timingSafeEqual(expectedBuf, providedBuf)) return { valid: false, reason: "invalid" };

    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as Partial<CartConfirmationPayload>;
    if (
      payload.type !== "cart_confirm" ||
      typeof payload.jti !== "string" ||
      typeof payload.userId !== "string" ||
      typeof payload.cartId !== "string" ||
      typeof payload.restaurantId !== "string" ||
      typeof payload.totalPrice !== "number" ||
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number"
    ) {
      return { valid: false, reason: "invalid" };
    }

    if (payload.userId !== expectedUserId) {
      return { valid: false, reason: "forbidden" };
    }

    if (Math.floor(Date.now() / 1000) >= payload.exp) {
      return { valid: false, reason: "expired" };
    }

    return { valid: true, payload: payload as CartConfirmationPayload };
  } catch {
    return { valid: false, reason: "invalid" };
  }
}
