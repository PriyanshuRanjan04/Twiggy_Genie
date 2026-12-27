"use client";

import { useEffect, useState } from "react";
import type { LiveOrderStatus } from "@/app/(genie)/components/CartPanel";

export const ORDER_STAGES = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "On the way" },
  { key: "DELIVERED", label: "Delivered" },
] as const;

interface OrderItemSummary {
  id: string;
  dishId: string;
  quantity: number;
  priceAtOrder: number;
  dish: {
    id: string;
    name: string;
    vegType: "VEG" | "EGG" | "NONVEG";
  };
}

interface OrderApiResponse {
  order?: {
    id: string;
    status: string;
    totalPrice: number;
    restaurant: {
      id: string;
      name: string;
      city: string;
      cuisine?: string;
    };
    items: OrderItemSummary[];
  };
  progress?: {
    status: string;
    estimatedMinutesRemaining: number;
    isTerminal: boolean;
  };
}

const VEG_DOT_STYLE: Record<"VEG" | "EGG" | "NONVEG", { border: string; dot: string; label: string }> = {
  VEG: { border: "border-emerald-500/80", dot: "bg-emerald-400", label: "Veg" },
  EGG: { border: "border-amber-500/80", dot: "bg-amber-400", label: "Egg" },
  NONVEG: { border: "border-red-500/80", dot: "bg-red-400", label: "Non-Veg" },
};

export interface OrderConfirmationCardProps {
  orderId: string;
  token: string;
  initialRestaurantName: string;
  initialTotalPrice: number;
  initialItemCount: number;
  initialStatus: string;
  liveOrder: LiveOrderStatus | null;
  disabled?: boolean;
  onTrackOrder?: (orderId: string) => void;
  onReorderDish?: (dishName: string, restaurantName: string) => void;
}

export function OrderConfirmationCard({
  orderId,
  token,
  initialRestaurantName,
  initialTotalPrice,
  initialItemCount,
  initialStatus,
  liveOrder,
  disabled = false,
  onTrackOrder,
  onReorderDish,
}: OrderConfirmationCardProps) {
  const [details, setDetails] = useState<OrderApiResponse["order"] | null>(null);
  const [fetchedProgress, setFetchedProgress] = useState<OrderApiResponse["progress"] | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function loadOrder() {
      try {
        const res = await fetch(`/api/orders/${orderId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as OrderApiResponse;
        if (!cancelled && data.order) {
          setDetails(data.order);
          if (data.progress) {
            setFetchedProgress(data.progress);
          }
        }
      } catch {
        // fallback gracefully to place_order tool output summary
      } finally {
        if (!cancelled) setLoadingDetails(false);
      }
    }
    void loadOrder();
    return () => {
      cancelled = true;
    };
  }, [orderId, token]);

  const matchesLive = liveOrder?.orderId === orderId;
  const currentStatus = matchesLive
    ? liveOrder.status
    : (fetchedProgress?.status ?? details?.status ?? initialStatus);
  const isCancelled = currentStatus === "CANCELLED";
  const isDelivered = currentStatus === "DELIVERED";
  const isTerminal = matchesLive ? liveOrder.isTerminal : isDelivered || isCancelled;
  const etaMinutes = matchesLive
    ? liveOrder.estimatedMinutesRemaining
    : fetchedProgress?.estimatedMinutesRemaining;

  const restaurantName =
    (matchesLive ? liveOrder.restaurantName : null) ??
    details?.restaurant.name ??
    initialRestaurantName;
  const totalPrice = details?.totalPrice ?? initialTotalPrice;
  const items = details?.items ?? [];
  const activeStageIdx = ORDER_STAGES.findIndex((s) => s.key === currentStatus);

  return (
    <div
      className={`genie-enter my-2 overflow-hidden rounded-2xl border shadow-lg transition-colors ${
        isCancelled
          ? "border-red-500/40 bg-gradient-to-br from-red-950/35 via-stone-950 to-stone-950 shadow-red-950/20"
          : "border-emerald-500/40 bg-gradient-to-br from-emerald-950/45 via-stone-950 to-stone-950 shadow-emerald-950/25"
      }`}
    >
      {/* Header (clickable to ask status in chat) */}
      <button
        type="button"
        disabled={disabled || !onTrackOrder}
        onClick={() => onTrackOrder?.(orderId)}
        title={`Ask Genie for status of order ${orderId}`}
        className="group flex w-full cursor-pointer items-start justify-between gap-3 border-b border-white/10 px-4 py-3.5 text-left transition hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <div className="flex items-center gap-3">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${
              isCancelled
                ? "border-red-400/50 bg-red-500/20 text-red-300"
                : "border-emerald-400/50 bg-emerald-500/20 text-emerald-300"
            }`}
          >
            {isCancelled ? (
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            )}
          </div>
          <div>
            <h3
              className={`text-sm font-semibold tracking-tight ${
                isCancelled ? "text-red-200" : "text-emerald-200"
              }`}
            >
              {isCancelled
                ? "Order Cancelled"
                : isDelivered
                  ? "Order Delivered!"
                  : "Order Placed!"}
            </h3>
            <p className="mt-0.5 text-xs text-stone-300 group-hover:text-white">
              {restaurantName}
              {onTrackOrder && (
                <span className="ml-1.5 text-[10px] font-medium text-emerald-300/70 transition group-hover:text-orange-300">
                  · Track in chat →
                </span>
              )}
            </p>
          </div>
        </div>

        <span
          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            isCancelled
              ? "border-red-500/40 bg-red-500/15 text-red-200"
              : isDelivered
                ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
                : "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
          }`}
        >
          {currentStatus.replaceAll("_", " ")}
        </span>
      </button>

      {/* Order metadata & items */}
      <div className="space-y-3 px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-stone-400">
            Order ID
            <code className="rounded-md border border-stone-700/80 bg-stone-900/90 px-1.5 py-0.5 font-mono text-[10px] text-stone-200">
              {orderId}
            </code>
          </span>
          {!isTerminal && typeof etaMinutes === "number" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-900/80 px-2 py-0.5 text-[10px] font-medium text-amber-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
              ~{etaMinutes} min remaining
            </span>
          )}
        </div>

        <div className="rounded-xl border border-stone-800/90 bg-black/30 px-3 py-2.5">
          {items.length > 0 ? (
            <ul className="space-y-1">
              {items.map((item) => {
                const vegStyle = VEG_DOT_STYLE[item.dish.vegType];
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={disabled || !onReorderDish}
                      onClick={() => onReorderDish?.(item.dish.name, restaurantName)}
                      title={`Add ${item.dish.name} from ${restaurantName} to cart again`}
                      className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          title={vegStyle.label}
                          className={`flex h-3 w-3 shrink-0 items-center justify-center rounded-[2px] border ${vegStyle.border}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${vegStyle.dot}`} />
                        </span>
                        <span className="truncate text-stone-100 group-hover:text-orange-200">
                          {item.dish.name}
                        </span>
                        <span className="shrink-0 tabular-nums text-stone-400">
                          × {item.quantity}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="hidden text-[10px] font-medium text-orange-300 group-hover:inline">
                          + Add
                        </span>
                        <span className="font-medium tabular-nums text-stone-200">
                          ₹{item.priceAtOrder * item.quantity}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-stone-400">
              {loadingDetails
                ? "Loading ordered items…"
                : `${initialItemCount} item${initialItemCount === 1 ? "" : "s"} from ${restaurantName}`}
            </p>
          )}

          <div className="mt-2.5 flex items-center justify-between border-t border-stone-800/80 pt-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-stone-400">
              Total Paid
            </span>
            <span className="text-sm font-bold tabular-nums text-white">₹{totalPrice}</span>
          </div>
        </div>

        {/* 5-Stage Real-Time SSE Progress Stepper */}
        <div className="pt-1">
          <div className="flex items-center justify-between gap-1.5">
            {ORDER_STAGES.map((stage, idx) => {
              const isCompleted = !isCancelled && activeStageIdx > idx;
              const isCurrent = !isCancelled && activeStageIdx === idx;
              return (
                <div key={stage.key} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                  <div className="relative flex w-full items-center">
                    <span
                      className={`h-1.5 w-full rounded-full transition-all duration-300 ${
                        isCancelled
                          ? "bg-red-500/45"
                          : isCompleted
                            ? "bg-emerald-400"
                            : isCurrent
                              ? "bg-gradient-to-r from-emerald-400 to-amber-300 shadow-[0_0_8px_rgba(52,211,153,0.45)]"
                              : "bg-stone-800"
                      }`}
                    />
                  </div>
                  <span
                    className={`truncate text-[10px] font-medium transition-colors duration-300 ${
                      isCancelled
                        ? "text-red-300/70"
                        : isCurrent
                          ? "font-semibold text-emerald-200"
                          : isCompleted
                            ? "text-emerald-400/90"
                            : "text-stone-500"
                    }`}
                  >
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-center text-[11px] text-stone-400">
            {isCancelled
              ? "This order was cancelled."
              : isDelivered
                ? "Delivered! Enjoy your meal."
                : matchesLive
                  ? "Live updates connected · status advances automatically"
                  : "Tracking order status…"}
          </p>
        </div>
      </div>
    </div>
  );
}
