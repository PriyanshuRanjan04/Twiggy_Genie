"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { ToolCallTrace } from "@/app/(genie)/components/ToolCallTrace";

export interface ChatPanelProps {
  token: string;
  onCartUpdated: () => void;
  onOrderPlaced: (orderId: string) => void;
}

interface ExtractedToolPart {
  toolCallId: string;
  toolName: string;
  state: string;
  input: unknown;
  output: unknown;
  errorText?: string;
}

function extractToolPart(part: UIMessage["parts"][number]): ExtractedToolPart | null {
  if (part.type === "dynamic-tool") {
    return {
      toolCallId: part.toolCallId,
      toolName: part.toolName,
      state: part.state,
      input: part.input,
      output: "output" in part ? part.output : undefined,
      errorText: "errorText" in part ? part.errorText : undefined,
    };
  }

  if (part.type.startsWith("tool-")) {
    const raw = part as Record<string, unknown>;
    return {
      toolCallId: typeof raw.toolCallId === "string" ? raw.toolCallId : "",
      toolName: part.type.slice("tool-".length),
      state: typeof raw.state === "string" ? raw.state : "output-available",
      input: raw.input,
      output: raw.output,
      errorText: typeof raw.errorText === "string" ? raw.errorText : undefined,
    };
  }

  return null;
}

const STARTER_PROMPTS = [
  "Order something spicy veg under ₹300 in Bengaluru",
  "Show me top-rated South Indian restaurants",
  "What's in my cart right now?",
];

export function ChatPanel({ token, onCartUpdated, onOrderPlaced }: ChatPanelProps) {
  const [inputValue, setInputValue] = useState("");
  const seenToolCallsRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }),
    [token],
  );

  const { messages, sendMessage, status, error, stop } = useChat({
    id: `genie-${token.slice(-12)}`,
    transport,
  });

  const isStreaming = status === "submitted" || status === "streaming";

  // Refresh live cart whenever add_to_cart or place_order completes
  useEffect(() => {
    let shouldRefreshCart = false;
    for (const message of messages) {
      for (const part of message.parts) {
        const toolPart = extractToolPart(part);
        if (!toolPart || !toolPart.toolCallId) continue;
        if (toolPart.state !== "output-available") continue;
        if (seenToolCallsRef.current.has(toolPart.toolCallId)) continue;

        seenToolCallsRef.current.add(toolPart.toolCallId);

        if (toolPart.toolName === "add_to_cart" || toolPart.toolName === "place_order") {
          shouldRefreshCart = true;
        }

        if (
          toolPart.toolName === "place_order" &&
          toolPart.output &&
          typeof toolPart.output === "object" &&
          "orderId" in toolPart.output &&
          typeof (toolPart.output as { orderId?: unknown }).orderId === "string"
        ) {
          onOrderPlaced((toolPart.output as { orderId: string }).orderId);
        }
      }
    }

    if (shouldRefreshCart) {
      onCartUpdated();
    }
  }, [messages, onCartUpdated, onOrderPlaced]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, status]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = inputValue.trim();
    if (!text || isStreaming) return;
    setInputValue("");
    await sendMessage({ text });
  }

  return (
    <section className="flex h-full flex-col rounded-xl border border-neutral-800 bg-neutral-950/90">
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
            <div>
              <h2 className="text-lg font-semibold text-white">Chat with Genie</h2>
              <p className="mt-1 max-w-md text-xs text-neutral-400">
                Ask for food by cuisine, spice, budget, or diet. Allergens and confirmation rules
                are enforced directly in code.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage({ text: prompt })}
                  className="rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs text-neutral-200 transition hover:border-orange-500/60 hover:bg-neutral-800"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message) => {
            const isUser = message.role === "user";
            return (
              <div
                key={message.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                <span className="mb-1 text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                  {isUser ? "You" : "Genie"}
                </span>
                <div
                  className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    isUser
                      ? "bg-orange-600 text-white"
                      : "border border-neutral-800 bg-neutral-900 text-neutral-100"
                  }`}
                >
                  {message.parts.map((part, idx) => {
                    if (part.type === "text") {
                      return (
                        <p key={`${message.id}-text-${idx}`} className="whitespace-pre-wrap">
                          {part.text}
                        </p>
                      );
                    }

                    const toolPart = extractToolPart(part);
                    if (toolPart) {
                      return (
                        <ToolCallTrace
                          key={toolPart.toolCallId || `${message.id}-tool-${idx}`}
                          toolName={toolPart.toolName}
                          input={toolPart.input}
                          output={toolPart.output}
                          state={toolPart.state}
                          errorText={toolPart.errorText}
                        />
                      );
                    }

                    return null;
                  })}
                </div>
              </div>
            );
          })
        )}

        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
            Error: {error.message}
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-neutral-800 p-3">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder='Try: "order something spicy under ₹300" or "make it two"...'
            disabled={isStreaming}
            className="flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-white placeholder-neutral-500 focus:border-orange-500 focus:outline-none disabled:opacity-60"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={() => void stop()}
              className="rounded-lg border border-neutral-700 px-4 py-2 text-sm font-medium text-neutral-200 transition hover:bg-neutral-800"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputValue.trim()}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-orange-500 disabled:opacity-50"
            >
              Send
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
