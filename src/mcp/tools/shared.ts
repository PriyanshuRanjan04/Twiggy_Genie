import { CommerceError } from "@/lib/commerce";

export function mcpSuccess<T extends Record<string, unknown>>(payload: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

export function mcpError(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            error: err.message,
            code: err.code,
            ...(err.details ?? {}),
          }),
        },
      ],
    };
  }

  const message = err instanceof Error ? err.message : "Unexpected tool error.";
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error: message,
          code: "INTERNAL_ERROR",
        }),
      },
    ],
  };
}
