"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { LiveOrderStatus } from "@/app/(genie)/components/CartPanel";
import {
  MenuResultsStrip,
  type MenuDishItem,
} from "@/app/(genie)/components/MenuResultsStrip";
import { OrderConfirmationCard } from "@/app/(genie)/components/OrderConfirmationCard";
import {
  RestaurantResultsStrip,
  type RestaurantSearchItem,
} from "@/app/(genie)/components/RestaurantResultsStrip";
import { ToolCallTrace } from "@/app/(genie)/components/ToolCallTrace";

export interface QueuedChatPrompt {
  id: number;
  text: string;
}

export interface QuickAction {
  id: string;
  label: string;
  prompt: string;
}

export interface ChatPanelProps {
  token: string;
  chatSessionId?: number;
  cartItemCount?: number;
  liveOrder: LiveOrderStatus | null;
  queuedPrompt?: QueuedChatPrompt | null;
  onQueuedPromptHandled?: () => void;
  onStreamingChange?: (streaming: boolean) => void;
  onCartUpdated: () => void;
  onOrderPlaced: (orderId: string) => void;
  onNewChat?: () => void;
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

interface PlaceOrderSuccess {
  orderId: string;
  status: string;
  totalPrice: number;
  restaurantName: string;
  itemCount: number;
}

function extractPlaceOrderSuccess(output: unknown): PlaceOrderSuccess | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  if (obj.error === true) return null;
  if (typeof obj.orderId !== "string") return null;
  return {
    orderId: obj.orderId,
    status: typeof obj.status === "string" ? obj.status : "PLACED",
    totalPrice: typeof obj.totalPrice === "number" ? obj.totalPrice : 0,
    restaurantName:
      typeof obj.restaurantName === "string" ? obj.restaurantName : "Restaurant",
    itemCount: typeof obj.itemCount === "number" ? obj.itemCount : 0,
  };
}

function extractSearchRestaurants(output: unknown): RestaurantSearchItem[] {
  if (!output || typeof output !== "object") return [];
  const obj = output as Record<string, unknown>;
  if (obj.error === true || !Array.isArray(obj.restaurants)) return [];

  return obj.restaurants
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .filter(
      (item) =>
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.cuisine === "string",
    )
    .map((item) => ({
      id: item.id as string,
      name: item.name as string,
      city: typeof item.city === "string" ? item.city : undefined,
      cuisine: item.cuisine as string,
      rating: typeof item.rating === "number" ? item.rating : 0,
      eta: typeof item.eta === "number" ? item.eta : 0,
      priceBand: typeof item.priceBand === "number" ? item.priceBand : undefined,
      matchingDishCount:
        typeof item.matchingDishCount === "number" ? item.matchingDishCount : undefined,
      description: typeof item.description === "string" ? item.description : undefined,
    }));
}

function extractMenuResult(
  output: unknown,
): { restaurantName?: string; dishes: MenuDishItem[] } {
  if (!output || typeof output !== "object") return { dishes: [] };
  const obj = output as Record<string, unknown>;
  if (obj.error === true || !Array.isArray(obj.dishes)) return { dishes: [] };

  const restaurant =
    obj.restaurant && typeof obj.restaurant === "object"
      ? (obj.restaurant as Record<string, unknown>)
      : null;
  const restaurantName =
    restaurant && typeof restaurant.name === "string" ? restaurant.name : undefined;

  const dishes = obj.dishes
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .filter(
      (item) =>
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.price === "number",
    )
    .map((item): MenuDishItem => ({
      id: item.id as string,
      name: item.name as string,
      vegType:
        item.vegType === "EGG"
          ? "EGG"
          : item.vegType === "NONVEG"
            ? "NONVEG"
            : "VEG",
      jainFriendly: typeof item.jainFriendly === "boolean" ? item.jainFriendly : undefined,
      spiceLevel: typeof item.spiceLevel === "number" ? item.spiceLevel : undefined,
      allergens: Array.isArray(item.allergens)
        ? item.allergens.filter((a): a is string => typeof a === "string")
        : undefined,
      price: item.price as number,
      prepMinutes: typeof item.prepMinutes === "number" ? item.prepMinutes : undefined,
      rating: typeof item.rating === "number" ? item.rating : undefined,
    }));

  return { restaurantName, dishes };
}

export function getQuickActions(messages: UIMessage[], cartItemCount: number): QuickAction[] {
  if (messages.length === 0) return [];

  let lastCompletedTool: string | null = null;
  let hasPendingPreview = false;

  for (const message of messages) {
    for (const part of message.parts) {
      const toolPart = extractToolPart(part);
      if (!toolPart || toolPart.state !== "output-available") continue;
      const outObj =
        toolPart.output && typeof toolPart.output === "object"
          ? (toolPart.output as Record<string, unknown>)
          : null;
      if (outObj?.error === true) continue;

      lastCompletedTool = toolPart.toolName;
      if (toolPart.toolName === "preview_order") {
        hasPendingPreview = true;
      } else if (
        toolPart.toolName === "place_order" ||
        toolPart.toolName === "view_cart" ||
        toolPart.toolName === "add_to_cart" ||
        toolPart.toolName === "search_restaurants" ||
        toolPart.toolName === "get_menu"
      ) {
        hasPendingPreview = false;
      }
    }
  }

  // Order preview state takes top priority so users can step back safely
  if (hasPendingPreview && cartItemCount > 0) {
    return [
      {
        id: "back-to-cart",
        label: "Back to cart",
        prompt: "Show me my cart instead of placing the order yet",
      },
      {
        id: "explore-others",
        label: "Explore other restaurants",
        prompt: "Show me other open restaurants in my city",
      },
      {
        id: "cheaper",
        label: "Find cheaper options",
        prompt: "Show me cheaper options under ₹250 in my city",
      },
    ];
  }

  // Non-empty cart
  if (cartItemCount > 0) {
    return [
      {
        id: "explore-others",
        label: "Explore other restaurants",
        prompt: "Show me other open restaurants in my city",
      },
      {
        id: "cheaper",
        label: "Find cheaper options",
        prompt: "Show me cheaper options under ₹250 in my city",
      },
      {
        id: "view-cart",
        label: "View cart",
        prompt: "What's in my cart right now?",
      },
      {
        id: "preview-order",
        label: "Preview order",
        prompt: "Preview my order",
      },
    ];
  }

  // Viewing a restaurant menu (empty cart)
  if (lastCompletedTool === "get_menu") {
    return [
      {
        id: "explore-others",
        label: "Explore other restaurants",
        prompt: "Show me other open restaurants in my city",
      },
      {
        id: "cheaper",
        label: "Find cheaper options",
        prompt: "Show me cheaper options under ₹250 in my city",
      },
      {
        id: "view-cart",
        label: "View cart",
        prompt: "What's in my cart right now?",
      },
    ];
  }

  // Restaurant results or default active conversation
  return [
    {
      id: "explore-others",
      label: "Explore other restaurants",
      prompt: "Show me other open restaurants in my city",
    },
    {
      id: "change-budget",
      label: "Change budget",
      prompt: "Help me search with a lower or different budget — ask me my max price",
    },
    {
      id: "view-cart",
      label: "View cart",
      prompt: "What's in my cart right now?",
    },
  ];
}

export function ChatPanel({
  token,
  chatSessionId = 0,
  cartItemCount = 0,
  liveOrder,
  queuedPrompt,
  onQueuedPromptHandled,
  onStreamingChange,
  onCartUpdated,
  onOrderPlaced,
  onNewChat,
}: ChatPanelProps) {
  const [inputValue, setInputValue] = useState("");
  const seenToolCallsRef = useRef<Set<string>>(new Set());
  const handledPromptIdRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const nearBottomRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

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
    id: `genie-${token.slice(-12)}-${chatSessionId}`,
    transport,
  });

  const quickActions = useMemo(
    () => getQuickActions(messages, cartItemCount),
    [messages, cartItemCount],
  );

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

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = distanceFromBottom < 160;
  }, []);

  // Auto-scroll when messages/tool calls/status update and user is near bottom
  useEffect(() => {
    if (nearBottomRef.current) {
      scrollToBottom("smooth");
    }
  }, [messages, status, liveOrder?.status, scrollToBottom]);

  // Also observe streamed content height growth (text tokens, expanded cards, images)
  useEffect(() => {
    const contentEl = contentRef.current;
    if (!contentEl || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (nearBottomRef.current) {
        scrollToBottom("auto");
      }
    });
    observer.observe(contentEl);
    return () => observer.disconnect();
  }, [scrollToBottom]);

  // Auto-resize composer textarea cleanly up to max-h-32
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [inputValue]);

  const sendPrompt = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isStreaming) return;
      nearBottomRef.current = true;
      await sendMessage({ text: trimmed });
    },
    [isStreaming, sendMessage],
  );

  // Sync streaming state upward so external cards (CartPanel) disable cleanly while busy
  useEffect(() => {
    onStreamingChange?.(isStreaming);
  }, [isStreaming, onStreamingChange]);

  // Execute prompts triggered by cards outside ChatPanel (CartPanel item/order cards) via the SAME send path
  useEffect(() => {
    if (!queuedPrompt) return;
    if (handledPromptIdRef.current === queuedPrompt.id) return;
    if (isStreaming) return;
    handledPromptIdRef.current = queuedPrompt.id;
    onQueuedPromptHandled?.();
    void sendPrompt(queuedPrompt.text);
  }, [queuedPrompt, isStreaming, onQueuedPromptHandled, sendPrompt]);

  const submitCurrentMessage = useCallback(async () => {
    const text = inputValue.trim();
    if (!text || isStreaming) return;
    setInputValue("");
    await sendPrompt(text);
  }, [inputValue, isStreaming, sendPrompt]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await submitCurrentMessage();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submitCurrentMessage();
    }
  }

  return (
    <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-stone-800/90 bg-stone-950/90 shadow-xl shadow-black/30">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-5 py-5"
      >
        <div
          ref={contentRef}
          className={messages.length === 0 ? "flex h-full flex-col" : "space-y-5"}
        >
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
                  disabled={isStreaming}
                  onClick={() => void sendPrompt(item.prompt)}
                  className="group cursor-pointer rounded-xl border border-stone-800 bg-stone-900/60 p-3 text-left transition hover:border-orange-500/50 hover:bg-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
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
                className={`genie-enter flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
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
                        const toolKey = toolPart.toolCallId || `${message.id}-tool-${idx}`;
                        const restaurants =
                          toolPart.toolName === "search_restaurants" &&
                          toolPart.state === "output-available"
                            ? extractSearchRestaurants(toolPart.output)
                            : [];
                        const menuResult =
                          toolPart.toolName === "get_menu" &&
                          toolPart.state === "output-available"
                            ? extractMenuResult(toolPart.output)
                            : { restaurantName: undefined, dishes: [] };
                        const placedOrder =
                          toolPart.toolName === "place_order" &&
                          toolPart.state === "output-available"
                            ? extractPlaceOrderSuccess(toolPart.output)
                            : null;

                        return (
                          <div key={toolKey}>
                            <ToolCallTrace
                              toolName={toolPart.toolName}
                              input={toolPart.input}
                              output={toolPart.output}
                              state={toolPart.state}
                              errorText={toolPart.errorText}
                            />
                            {restaurants.length > 0 && (
                              <RestaurantResultsStrip
                                restaurants={restaurants}
                                disabled={isStreaming}
                                onSelectRestaurant={(restaurant) =>
                                  void sendPrompt(`Show me the menu for ${restaurant.name}`)
                                }
                              />
                            )}
                            {menuResult.dishes.length > 0 && (
                              <MenuResultsStrip
                                restaurantName={menuResult.restaurantName}
                                dishes={menuResult.dishes}
                                disabled={isStreaming}
                                onSelectDish={(dish, restaurantName) =>
                                  void sendPrompt(
                                    restaurantName
                                      ? `Add ${dish.name} from ${restaurantName} to my cart`
                                      : `Add ${dish.name} to my cart`,
                                  )
                                }
                              />
                            )}
                            {placedOrder && (
                              <OrderConfirmationCard
                                orderId={placedOrder.orderId}
                                token={token}
                                initialRestaurantName={placedOrder.restaurantName}
                                initialTotalPrice={placedOrder.totalPrice}
                                initialItemCount={placedOrder.itemCount}
                                initialStatus={placedOrder.status}
                                liveOrder={liveOrder}
                                disabled={isStreaming}
                                onTrackOrder={(orderId) =>
                                  void sendPrompt(`What's the status of my order ${orderId}?`)
                                }
                                onReorderDish={(dishName, restaurantName) =>
                                  void sendPrompt(
                                    `Add ${dishName} from ${restaurantName} to my cart`,
                                  )
                                }
                              />
                            )}
                          </div>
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
          <div className="genie-enter flex items-center gap-2.5 px-1 text-xs text-stone-400">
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
          <div className="genie-enter rounded-xl border border-red-500/40 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200">
            <span className="font-semibold">Error:</span> {error.message}
          </div>
        )}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-stone-800/80 bg-stone-900/35 px-4 py-3"
      >
        {quickActions.length > 0 && (
          <div
            role="toolbar"
            aria-label="Quick actions"
            className="genie-enter mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            {onNewChat && (
              <button
                type="button"
                onClick={onNewChat}
                title="Start a fresh conversation (keeps your cart and orders)"
                className="shrink-0 cursor-pointer whitespace-nowrap rounded-full border border-orange-500/40 bg-orange-500/10 px-3 py-1 text-[11px] font-medium text-orange-200 transition hover:border-orange-400/70 hover:bg-orange-500/20 hover:text-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 active:scale-[0.98]"
              >
                + New Chat
              </button>
            )}
            {quickActions.map((action) => (
              <button
                key={action.id}
                type="button"
                disabled={isStreaming}
                onClick={() => void sendPrompt(action.prompt)}
                className="shrink-0 cursor-pointer whitespace-nowrap rounded-full border border-stone-700/80 bg-stone-900/80 px-3 py-1 text-[11px] font-medium text-stone-300 transition hover:border-orange-500/55 hover:bg-stone-800 hover:text-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-stone-700/80 bg-stone-900/90 p-1.5 transition focus-within:border-orange-500/70 focus-within:ring-2 focus-within:ring-orange-500/20">
          <textarea
            ref={textareaRef}
            rows={1}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder='Try: "order something spicy under ₹300" or "make it two"...'
            disabled={isStreaming}
            className="max-h-32 flex-1 resize-none overflow-y-auto bg-transparent px-2.5 py-1.5 text-sm leading-relaxed text-stone-100 placeholder-stone-500 focus:outline-none disabled:opacity-60"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={() => void stop()}
              className="mb-0.5 rounded-lg border border-stone-600 bg-stone-800 px-4 py-1.5 text-xs font-semibold text-stone-100 transition hover:bg-stone-700"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputValue.trim()}
              className="mb-0.5 rounded-lg bg-gradient-to-r from-orange-600 to-amber-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:from-orange-500 hover:to-amber-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Send
            </button>
          )}
        </div>
        <p className="mt-1.5 px-1 text-[10px] text-stone-500">
          Enter to send · Shift+Enter for new line · Click any tool trace pill above to inspect raw JSON input and output.
        </p>
      </form>
    </section>
  );
}
