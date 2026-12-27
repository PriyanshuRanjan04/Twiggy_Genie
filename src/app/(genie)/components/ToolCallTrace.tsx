"use client";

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
  preview_order: "👁",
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
        text: needsConfirm ? `₹${total} · > ₹2,000 confirm required` : `₹${total} · ready to confirm`,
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
  const icon = TOOL_ICONS[toolName] ?? "🔧";
  const args = formatArgs(input);
  const isRunning = state === "input-streaming" || state === "input-available";
  const isOutputError = state === "output-error";
  const summary =
    !isRunning && !isOutputError ? summarizeOutput(toolName, output) : null;
  const hasError = isOutputError || Boolean(summary?.isError);

  return (
    <div
      className={`my-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md border px-2.5 py-1.5 font-mono text-xs ${
        hasError
          ? "border-red-500/30 bg-red-950/30 text-red-200"
          : "border-neutral-700/70 bg-neutral-900/70 text-neutral-300"
      }`}
    >
      <span className="shrink-0">
        {hasError ? "⚠️" : icon}{" "}
        <span className="font-semibold text-neutral-100">{toolName}</span>
        <span className="text-neutral-400">({args})</span>
      </span>
      <span className="text-neutral-500">→</span>
      {isRunning ? (
        <span className="italic text-amber-300">running…</span>
      ) : isOutputError ? (
        <span className="text-red-300">{errorText ?? "Tool error"}</span>
      ) : (
        <span className={summary?.isError ? "text-red-300" : "text-emerald-300"}>
          {summary?.text}
        </span>
      )}
    </div>
  );
}
