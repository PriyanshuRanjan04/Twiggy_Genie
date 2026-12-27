import { createHmac, timingSafeEqual } from "node:crypto";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSupabaseServerClient } from "@/lib/supabase";

const DEFAULT_EVAL_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

interface EvalTokenPayload {
  sub: string;
  type: "eval";
  iat: number;
  exp: number;
}

function getEvalTokenSecret(): string {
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

function signHmacSha256(data: string, secret: string): string {
  return base64UrlEncode(createHmac("sha256", secret).update(data).digest());
}

/**
 * Normalizes allergen strings to lowercase, trimmed, unique values.
 */
export function normalizeAllergens(allergens: string[]): string[] {
  return [...new Set(allergens.map((a) => a.trim().toLowerCase()).filter(Boolean))];
}

/**
 * Mints a signed HS256 JWT for an eval user created via POST /api/eval/token.
 */
export function signEvalToken(
  userId: string,
  expiresInSeconds: number = DEFAULT_EVAL_TOKEN_TTL_SECONDS,
): string {
  const secret = getEvalTokenSecret();
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const payload: EvalTokenPayload = {
    sub: userId,
    type: "eval",
    iat: now,
    exp: now + expiresInSeconds,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${header}.${encodedPayload}`;
  const signature = signHmacSha256(signingInput, secret);
  return `${signingInput}.${signature}`;
}

/**
 * Verifies an HS256 eval token. Returns `{ userId }` if valid, otherwise `null`.
 */
export function verifyEvalToken(token: string): { userId: string } | null {
  try {
    const secret = process.env.EVAL_TOKEN_SECRET;
    if (!secret) return null;

    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [encodedHeader, encodedPayload, providedSignature] = parts;
    if (!encodedHeader || !encodedPayload || !providedSignature) return null;

    const header = JSON.parse(base64UrlDecode(encodedHeader)) as { alg?: string; typ?: string };
    if (header.alg !== "HS256") return null;

    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expectedSignature = signHmacSha256(signingInput, secret);

    const expectedBuf = Buffer.from(expectedSignature, "utf8");
    const providedBuf = Buffer.from(providedSignature, "utf8");
    if (expectedBuf.length !== providedBuf.length) return null;
    if (!timingSafeEqual(expectedBuf, providedBuf)) return null;

    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as Partial<EvalTokenPayload>;
    if (payload.type !== "eval") return null;
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    if (typeof payload.exp !== "number") return null;
    if (Math.floor(Date.now() / 1000) >= payload.exp) return null;

    return { userId: payload.sub };
  } catch {
    return null;
  }
}

/**
 * Extracts a Bearer token from the Authorization header.
 */
export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token || null;
}

/**
 * Resolves a bearer token (either a custom eval-token JWT or a Supabase Auth JWT)
 * to its matching Prisma User row. Returns null if invalid or not found.
 */
export async function getUserFromToken(token: string): Promise<User | null> {
  // 1. Check custom eval token first
  const evalPayload = verifyEvalToken(token);
  if (evalPayload) {
    return prisma.user.findUnique({ where: { id: evalPayload.userId } });
  }

  // 2. Otherwise verify as a Supabase Auth JWT
  try {
    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) return null;

    return prisma.user.findUnique({
      where: { supabaseAuthId: data.user.id },
    });
  } catch {
    return null;
  }
}

/**
 * Single auth check path used by all Commerce API routes and MCP tools.
 * Reads Authorization: Bearer <token>, verifies Supabase JWT or eval token,
 * and returns the matching Prisma User row (or null if missing/invalid).
 */
export async function getUserFromRequest(req: Request): Promise<User | null> {
  const token = extractBearerToken(req);
  if (!token) return null;
  return getUserFromToken(token);
}

/**
 * Convenience helper for API route handlers that require authentication.
 */
export async function requireUser(
  req: Request,
): Promise<{ user: User; response?: never } | { user?: never; response: Response }> {
  const user = await getUserFromRequest(req);
  if (!user) {
    return {
      response: Response.json(
        { error: "Unauthorized: valid Bearer token required." },
        { status: 401 },
      ),
    };
  }
  return { user };
}
