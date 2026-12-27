"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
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
  {
    icon: "🌶️",
    label: "Spicy & Budget",
    prompt: "Order something spicy veg under ₹350 in Bengaluru",
  },
  {
    icon: "🥘",
    label: "Top Rated",
    prompt: "Show me top-rated South Indian restaurants",
  },
  {
    icon: "🧺",
    label: "Check Cart",
    prompt: "What's in my cart right now?",
  },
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
  const lastMessage = messages[messages.length - 1];
  const waitingForFirstToken =
    status === "submitted" ||
    (status === "streaming" &&
      (!lastMessage || lastMessage.role !== "assistant" || lastMessage.parts.length === 0));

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
    <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-stone-800/90 bg-stone-950/90 shadow-xl shadow-black/30">
      <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-6 px-4 text-center">
            <div className="flex flex-col items-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-600 text-xl font-bold text-white shadow-lg shadow-orange-900/40">
                G
              </div>
              <h2 className="text-xl font-semibold tracking-tight text-stone-100">
                What are you craving today?
              </h2>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-stone-400">
                Describe your cuisine, spice level, budget, or diet. Genie searches live menus,
                explains every tool call inline, and enforces your allergen and confirmation rules
                in code.
              </p>
            </div>
            <div className="grid w-full max-w-xl gap-2.5 sm:grid-cols-3">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.prompt}
                  type="button"
                  onClick={() => void sendMessage({ text: item.prompt })}
                  className="group rounded-xl border border-stone-800 bg-stone-900/60 p-3 text-left transition hover:border-orange-500/50 hover:bg-stone-900"
                >
                  <span className="text-base">{item.icon}</span>
                  <p className="mt-1.5 text-xs font-semibold text-stone-100 group-hover:text-orange-300">
                    {item.label}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-snug text-stone-400">{item.prompt}</p>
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
                className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
              >
                {!isUser && (
                  <div className="mt-5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-amber-600 text-xs font-bold text-white shadow-sm">
                    G
                  </div>
                )}
                <div
                  className={`flex flex-col ${
                    isUser ? "max-w-[75%] items-end" : "max-w-[min(85%,48rem)] items-start"
                  }`}
                >
                  <span className="mb-1 px-1 text-[10px] font-medium uppercase tracking-wider text-stone-500">
                    {isUser ? "You" : "Genie"}
                  </span>
                  <div
                    className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      isUser
                        ? "rounded-tr-sm bg-gradient-to-br from-orange-600 to-amber-600 text-white shadow-md shadow-orange-950/40"
                        : "w-full rounded-tl-sm border border-stone-800/90 bg-stone-900/75 text-stone-100"
                    }`}
                  >
                    {message.parts.map((part, idx) => {
                      if (part.type === "text") {
                        if (isUser) {
                          return (
                            <p
                              key={`${message.id}-text-${idx}`}
                              className="mt-1 whitespace-pre-wrap first:mt-0"
                            >
                              {part.text}
                            </p>
                          );
                        }

                        return (
                          <div
                            key={`${message.id}-text-${idx}`}
                            className="mt-2 space-y-2 first:mt-0 [&_p]:leading-relaxed"
                          >
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={{
                                p: ({ children }) => <p className="text-stone-100">{children}</p>,
                                strong: ({ children }) => (
                                  <strong className="font-semibold text-white">{children}</strong>
                                ),
                                em: ({ children }) => (
                                  <em className="italic text-stone-200">{children}</em>
                                ),
                                h1: ({ children }) => (
                                  <h3 className="text-base font-semibold text-white">{children}</h3>
                                ),
                                h2: ({ children }) => (
                                  <h3 className="text-sm font-semibold text-white">{children}</h3>
                                ),
                                h3: ({ children }) => (
                                  <h4 className="text-sm font-semibold text-stone-100">
                                    {children}
                                  </h4>
                                ),
                                ul: ({ children }) => (
                                  <ul className="list-disc space-y-1 pl-5 text-stone-100">
                                    {children}
                                  </ul>
                                ),
                                ol: ({ children }) => (
                                  <ol className="list-decimal space-y-1 pl-5 text-stone-100">
                                    {children}
                                  </ol>
                                ),
                                li: ({ children }) => <li className="leading-snug">{children}</li>,
                                code: ({ children }) => (
                                  <code className="rounded bg-stone-800 px-1 py-0.5 font-mono text-xs text-amber-200">
                                    {children}
                                  </code>
                                ),
                                pre: ({ children }) => (
                                  <pre className="overflow-x-auto rounded-lg border border-stone-800 bg-black/40 p-2.5 font-mono text-xs text-stone-200">
                                    {children}
                                  </pre>
                                ),
                                table: ({ children }) => (
                                  <div className="my-2 overflow-x-auto rounded-lg border border-stone-800">
                                    <table className="w-full border-collapse text-left text-xs">
                                      {children}
                                    </table>
                                  </div>
                                ),
                                thead: ({ children }) => (
                                  <thead className="bg-stone-950/80 text-stone-300">
                                    {children}
                                  </thead>
                                ),
                                th: ({ children }) => (
                                  <th className="border-b border-stone-800 px-2.5 py-1.5 font-semibold">
                                    {children}
                                  </th>
                                ),
                                td: ({ children }) => (
                                  <td className="border-b border-stone-800/60 px-2.5 py-1.5 text-stone-200">
                                    {children}
                                  </td>
                                ),
                                a: ({ href, children }) => (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-orange-300 underline hover:text-orange-200"
                                  >
                                    {children}
                                  </a>
                                ),
                              }}
                            >
                              {part.text}
                            </ReactMarkdown>
                          </div>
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
              </div>
            );
          })
        )}

        {isStreaming && (
          <div className="flex items-center gap-2.5 px-1 text-xs text-stone-400">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-stone-800 bg-stone-900">
              <span className="inline-flex gap-0.5">
                <span className="genie-dot h-1.5 w-1.5 rounded-full bg-orange-400" />
                <span className="genie-dot h-1.5 w-1.5 rounded-full bg-orange-400" />
                <span className="genie-dot h-1.5 w-1.5 rounded-full bg-orange-400" />
              </span>
            </span>
            <span>
              {waitingForFirstToken ? "Genie is thinking…" : "Genie is streaming a reply…"}
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200">
            <span className="font-semibold">Error:</span> {error.message}
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-stone-800/80 bg-stone-900/35 px-4 py-3"
      >
        <div className="flex items-center gap-2 rounded-xl border border-stone-700/80 bg-stone-900/90 p-1.5 transition focus-within:border-orange-500/70 focus-within:ring-2 focus-within:ring-orange-500/20">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder='Try: "order something spicy under ₹300" or "make it two"...'
            disabled={isStreaming}
            className="flex-1 bg-transparent px-2.5 py-1.5 text-sm text-stone-100 placeholder-stone-500 focus:outline-none disabled:opacity-60"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={() => void stop()}
              className="rounded-lg border border-stone-600 bg-stone-800 px-4 py-1.5 text-xs font-semibold text-stone-100 transition hover:bg-stone-700"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputValue.trim()}
              className="rounded-lg bg-gradient-to-r from-orange-600 to-amber-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:from-orange-500 hover:to-amber-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Send
            </button>
          )}
        </div>
        <p className="mt-1.5 px-1 text-[10px] text-stone-500">
          Click any tool trace pill above to inspect raw JSON input and output.
        </p>
      </form>
    </section>
  );
}
