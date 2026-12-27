"use client";

import { useState } from "react";

export interface ToolCallTraceProps {
  toolName: string;
  input: unknown;
  output: unknown;
  state: string;
  errorText?: string;
}

const TOOL_ICONS: Record<string, string> = {
  search_restaurants: "🔍",
  get_menu: "📋",
  add_to_cart: "🛒",
  view_cart: "🧺",
  preview_order: "🧾",
  place_order: "✅",
  track_order: "📍",
  cancel_order: "✖",
};

function formatArgs(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const entries = Object.entries(input as Record<string, unknown>).filter(
    ([, v]) => v !== undefined && v !== null && v !== "",
  );
  if (entries.length === 0) return "";
  return entries
    .map(([k, v]) => {
      if (typeof v === "string") return `${k}: "${v}"`;
      if (Array.isArray(v)) return `${k}: [${v.join(", ")}]`;
      return `${k}: ${String(v)}`;
    })
    .join(", ");
}

function summarizeOutput(toolName: string, output: unknown): { text: string; isError: boolean } {
  if (output === undefined || output === null) {
    return { text: "done", isError: false };
  }

  if (typeof output === "object") {
    const obj = output as Record<string, unknown>;
    if (obj.error === true) {
      const code = typeof obj.code === "string" ? obj.code : "ERROR";
      const message = typeof obj.message === "string" ? obj.message : "Tool returned an error.";
      return { text: `${code}: ${message}`, isError: true };
    }

    if (toolName === "search_restaurants" && Array.isArray(obj.restaurants)) {
      const count = obj.restaurants.length;
      return { text: `${count} restaurant${count === 1 ? "" : "s"}`, isError: false };
    }

    if (toolName === "get_menu" && Array.isArray(obj.dishes)) {
      const count = obj.dishes.length;
      return { text: `${count} dish${count === 1 ? "" : "es"}`, isError: false };
    }

    if (toolName === "add_to_cart" || toolName === "view_cart") {
      const count = typeof obj.itemCount === "number" ? obj.itemCount : 0;
      const total = typeof obj.totalPrice === "number" ? obj.totalPrice : 0;
      return { text: `${count} item${count === 1 ? "" : "s"} · ₹${total}`, isError: false };
    }

    if (toolName === "preview_order") {
      const total = typeof obj.total === "number" ? obj.total : 0;
      const needsConfirm = obj.requiresConfirmation === true;
      return {
        text: needsConfirm ? `₹${total} · confirm > ₹2,000` : `₹${total} · awaiting confirm`,
        isError: false,
      };
    }

    if (toolName === "place_order") {
      const status = typeof obj.status === "string" ? obj.status : "PLACED";
      const orderId = typeof obj.orderId === "string" ? obj.orderId.slice(0, 8) : "";
      return { text: orderId ? `${status} (#${orderId})` : status, isError: false };
    }

    if (toolName === "track_order") {
      const status = typeof obj.status === "string" ? obj.status : "UNKNOWN";
      const eta =
        typeof obj.estimatedMinutesRemaining === "number"
          ? ` · ~${obj.estimatedMinutesRemaining}m left`
          : "";
      return { text: `${status}${eta}`, isError: false };
    }

    if (toolName === "cancel_order") {
      const status = typeof obj.status === "string" ? obj.status : "CANCELLED";
      return { text: status, isError: false };
    }
  }

  return { text: "done", isError: false };
}

export function ToolCallTrace({ toolName, input, output, state, errorText }: ToolCallTraceProps) {
  const [expanded, setExpanded] = useState(false);
  const icon = TOOL_ICONS[toolName] ?? "🔧";
  const args = formatArgs(input);
  const isRunning = state === "input-streaming" || state === "input-available";
  const isOutputError = state === "output-error";
  const summary = !isRunning && !isOutputError ? summarizeOutput(toolName, output) : null;
  const hasError = isOutputError || Boolean(summary?.isError);

  return (
    <div
      className={`my-1.5 overflow-hidden rounded-lg border font-mono text-[11px] transition ${
        hasError
          ? "border-red-500/35 bg-red-950/25 text-red-200"
          : "border-stone-800 bg-stone-950/80 text-stone-300"
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left transition hover:bg-white/[0.03]"
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span className="shrink-0">{hasError ? "⚠️" : icon}</span>
          <span className="font-semibold text-stone-100">{toolName}</span>
          <span className="truncate text-stone-500">({args || ""})</span>
          <span className="text-stone-600">→</span>
          {isRunning ? (
            <span className="inline-flex items-center gap-1 italic text-amber-300">
              running
              <span className="inline-flex gap-0.5">
                <span className="genie-dot h-1 w-1 rounded-full bg-amber-300" />
                <span className="genie-dot h-1 w-1 rounded-full bg-amber-300" />
                <span className="genie-dot h-1 w-1 rounded-full bg-amber-300" />
              </span>
            </span>
          ) : isOutputError ? (
            <span className="text-red-300">{errorText ?? "Tool error"}</span>
          ) : (
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                summary?.isError
                  ? "bg-red-500/15 text-red-300"
                  : "bg-emerald-500/10 text-emerald-300"
              }`}
            >
              {summary?.text}
            </span>
          )}
        </span>
        <span className="shrink-0 text-[10px] text-stone-500">{expanded ? "▲" : "▼"}</span>
      </button>

      {expanded && (
        <div className="border-t border-stone-800/80 bg-black/40 p-2.5 text-[10px] leading-relaxed text-stone-400">
          <div className="mb-1.5">
            <span className="mb-0.5 block font-sans text-[10px] font-medium uppercase tracking-wider text-stone-500">
              Input
            </span>
            <pre className="overflow-x-auto whitespace-pre-wrap break-words text-stone-300">
              {JSON.stringify(input ?? {}, null, 2)}
            </pre>
          </div>
          {!isRunning && (
            <div>
              <span className="mb-0.5 block font-sans text-[10px] font-medium uppercase tracking-wider text-stone-500">
                Output
              </span>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-stone-300">
                {JSON.stringify(output ?? { error: errorText }, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
