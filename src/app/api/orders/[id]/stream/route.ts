import { requireUser } from "@/lib/auth";
import { CommerceError, trackOrderForUser } from "@/lib/commerce";

const POLL_INTERVAL_MS = 5_000;
const MAX_STREAM_DURATION_MS = 50_000; // safely under Vercel Hobby 60s limit

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * G3: Server-Sent Events (SSE) endpoint pushing live simulated order status updates
 * into the Genie UI until the order reaches a terminal state or the stream window closes.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;

  // Validate existence and ownership before opening the SSE stream
  let initialStatus;
  try {
    initialStatus = await trackOrderForUser(auth.user, id);
  } catch (err) {
    if (err instanceof CommerceError) {
      return Response.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    console.error("[GET /api/orders/[id]/stream]", err);
    return Response.json({ error: "Internal server error." }, { status: 500 });
  }

  const encoder = new TextEncoder();
  const startedAt = Date.now();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      try {
        send(initialStatus);
        if (initialStatus.isTerminal) {
          controller.close();
          return;
        }

        let lastStatus = initialStatus.status;
        while (!req.signal.aborted && Date.now() - startedAt < MAX_STREAM_DURATION_MS) {
          await sleep(POLL_INTERVAL_MS, req.signal);
          if (req.signal.aborted) break;

          const current = await trackOrderForUser(auth.user, id);
          if (
            current.status !== lastStatus ||
            current.estimatedMinutesRemaining !== initialStatus.estimatedMinutesRemaining ||
            current.isTerminal
          ) {
            send(current);
            lastStatus = current.status;
          } else {
            // Keep-alive SSE comment
            controller.enqueue(encoder.encode(`: keep-alive\n\n`));
          }

          if (current.isTerminal) break;
        }
      } catch {
        // client disconnected or transient error — close cleanly
      } finally {
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
