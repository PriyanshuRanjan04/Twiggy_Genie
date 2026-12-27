import { convertToModelMessages, type ModelMessage, type UIMessage } from "ai";
import { runGenieStream } from "@/agent/genie";
import { requireUser } from "@/lib/auth";

function isUIMessageArray(messages: unknown[]): messages is UIMessage[] {
  return messages.every(
    (msg) =>
      typeof msg === "object" &&
      msg !== null &&
      "parts" in msg &&
      Array.isArray((msg as { parts: unknown }).parts),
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

    const result = runGenieStream({
      user: auth.user,
      messages: modelMessages,
    });

    return result.toUIMessageStreamResponse({
      onError: (error) => {
        console.error("[POST /api/chat stream error]", error);
        if (error instanceof Error) {
          return error.message;
        }
        return "Streaming error occurred while talking to Groq.";
      },
    });
  } catch (err) {
    console.error("[POST /api/chat]", err);
    return Response.json(
      { error: err instanceof Error ? err.message : "Internal server error in Genie chat." },
      { status: 500 },
    );
  }
}
