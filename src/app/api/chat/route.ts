import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  type LanguageModel,
  type ModelMessage,
  type UIMessage,
  type UIMessageChunk,
} from "ai";
import { DEFAULT_GROQ_MODEL, runGenieStream } from "@/agent/genie";
import { requireUser } from "@/lib/auth";

const GEMINI_MODEL_ID = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const GROQ_FALLBACK_MODELS = ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"].filter(
  (m) => m !== DEFAULT_GROQ_MODEL,
);

const RPD_COOLDOWN_MS = 5 * 60_000; // 5 min cooldown before re-checking daily quota
const TPM_COOLDOWN_MS = 20_000; // 20s cooldown on per-minute rate limits
const modelCooldownUntil = new Map<string, number>();

interface CandidateBackend {
  id: string;
  provider: "groq" | "gemini";
  create: () => LanguageModel;
}

function isUIMessageArray(messages: unknown[]): messages is UIMessage[] {
  return messages.every(
    (msg) =>
      typeof msg === "object" &&
      msg !== null &&
      "parts" in msg &&
      Array.isArray((msg as { parts: unknown }).parts),
  );
}

function isRateLimitOrQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /429|rate[_\s-]?limit|requests per day|tokens per minute|quota|resource[_\s-]?exhausted|\brpd\b|\btpm\b|too many requests/i.test(
    msg,
  );
}

function isDailyQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /requests per day|\brpd\b|daily quota/i.test(msg);
}

function buildBackendCandidates(): CandidateBackend[] {
  const now = Date.now();
  const candidates: CandidateBackend[] = [];

  const isCoolingDown = (modelId: string) => {
    const until = modelCooldownUntil.get(modelId);
    if (!until) return false;
    if (now >= until) {
      modelCooldownUntil.delete(modelId);
      return false;
    }
    return true;
  };

  if (!isCoolingDown(DEFAULT_GROQ_MODEL)) {
    candidates.push({
      id: DEFAULT_GROQ_MODEL,
      provider: "groq",
      create: () => groq(DEFAULT_GROQ_MODEL),
    });
  }

  // Primary fallback mirrored from evals/run-evals.ts: Gemini Flash via @ai-sdk/google
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey && !isCoolingDown(GEMINI_MODEL_ID)) {
    const googleProvider = createGoogleGenerativeAI({ apiKey: geminiKey });
    candidates.push({
      id: GEMINI_MODEL_ID,
      provider: "gemini",
      create: () => googleProvider(GEMINI_MODEL_ID),
    });
  }

  // Secondary fallback: alternate Groq models with separate daily RPD buckets
  for (const modelId of GROQ_FALLBACK_MODELS) {
    if (!isCoolingDown(modelId)) {
      candidates.push({
        id: modelId,
        provider: "groq",
        create: () => groq(modelId),
      });
    }
  }

  // If every candidate is currently cooling down, still try primary → Gemini once rather than giving up silently
  if (candidates.length === 0) {
    candidates.push({
      id: DEFAULT_GROQ_MODEL,
      provider: "groq",
      create: () => groq(DEFAULT_GROQ_MODEL),
    });
    if (geminiKey) {
      const googleProvider = createGoogleGenerativeAI({ apiKey: geminiKey });
      candidates.push({
        id: GEMINI_MODEL_ID,
        provider: "gemini",
        create: () => googleProvider(GEMINI_MODEL_ID),
      });
    }
  }

  return candidates;
}

function isSubstantiveChunk(chunk: UIMessageChunk): boolean {
  return (
    chunk.type !== "start" &&
    chunk.type !== "start-step" &&
    chunk.type !== "finish-step" &&
    chunk.type !== "finish" &&
    chunk.type !== "error"
  );
}

export async function POST(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const body = (await req.json().catch(() => null)) as { messages?: unknown } | null;
    if (!body || !Array.isArray(body.messages)) {
      return Response.json(
        { error: "Invalid request body: expected { messages: [...] }." },
        { status: 400 },
      );
    }

    const modelMessages: ModelMessage[] = isUIMessageArray(body.messages)
      ? await convertToModelMessages(body.messages)
      : (body.messages as ModelMessage[]);

    const candidates = buildBackendCandidates();

    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        let lastErrorMessage = "All configured LLM backends failed to respond.";

        for (let i = 0; i < candidates.length; i += 1) {
          const candidate = candidates[i];
          const hasNext = i < candidates.length - 1;
          let emittedContent = false;
          let bufferedPrelude: UIMessageChunk[] = [];
          let streamFailedWithQuota = false;

          try {
            const result = runGenieStream({
              user: auth.user,
              messages: modelMessages,
              model: candidate.create(),
              // Fail fast on 429/quota so live failover switches to Gemini immediately
              maxRetries: hasNext ? 0 : 1,
            });

            const uiStream = result.toUIMessageStream({
              onError: (error) => {
                if (isRateLimitOrQuotaError(error)) {
                  const cooldown = isDailyQuotaError(error) ? RPD_COOLDOWN_MS : TPM_COOLDOWN_MS;
                  modelCooldownUntil.set(candidate.id, Date.now() + cooldown);
                }
                console.error(
                  `[POST /api/chat stream error] ${candidate.provider}:${candidate.id}`,
                  error,
                );
                return error instanceof Error
                  ? error.message
                  : "Streaming error occurred while talking to the LLM.";
              },
            });

            const reader = uiStream.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;

              if (value.type === "error") {
                if (!emittedContent && hasNext && isRateLimitOrQuotaError(value.errorText)) {
                  streamFailedWithQuota = true;
                  lastErrorMessage = value.errorText;
                  console.warn(
                    `[POST /api/chat failover] ${candidate.provider}:${candidate.id} hit rate/quota limit; switching to fallback...`,
                  );
                  await reader.cancel().catch(() => undefined);
                  break;
                }
                writer.write(value);
                return;
              }

              if (!emittedContent && !isSubstantiveChunk(value)) {
                bufferedPrelude.push(value);
                continue;
              }

              if (!emittedContent) {
                emittedContent = true;
                for (const preludeChunk of bufferedPrelude) {
                  writer.write(preludeChunk);
                }
                bufferedPrelude = [];
              }

              writer.write(value);
            }

            if (streamFailedWithQuota) {
              continue; // try next candidate (Gemini Flash / alternate Groq model)
            }

            // Flush any prelude-only stream (rare empty response)
            for (const preludeChunk of bufferedPrelude) {
              writer.write(preludeChunk);
            }
            return;
          } catch (err) {
            lastErrorMessage = err instanceof Error ? err.message : String(err);
            if (!emittedContent && hasNext && isRateLimitOrQuotaError(err)) {
              const cooldown = isDailyQuotaError(err) ? RPD_COOLDOWN_MS : TPM_COOLDOWN_MS;
              modelCooldownUntil.set(candidate.id, Date.now() + cooldown);
              console.warn(
                `[POST /api/chat failover] ${candidate.provider}:${candidate.id} threw rate/quota error; switching to fallback...`,
              );
              continue;
            }
            console.error(
              `[POST /api/chat error] ${candidate.provider}:${candidate.id}`,
              err,
            );
            writer.write({ type: "error", errorText: lastErrorMessage });
            return;
          }
        }

        writer.write({ type: "error", errorText: lastErrorMessage });
      },
      onError: (error) => {
        console.error("[POST /api/chat outer stream error]", error);
        return error instanceof Error ? error.message : "Streaming error occurred in Genie chat.";
      },
    });

    return createUIMessageStreamResponse({ stream });
  } catch (err) {
    console.error("[POST /api/chat]", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Internal server error in Genie chat." },
      { status: 500 },
    );
  }
}
