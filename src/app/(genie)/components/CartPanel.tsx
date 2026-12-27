"use client";

import { ORDER_STAGES } from "@/app/(genie)/components/OrderConfirmationCard";

export interface CartItemView {
  id: string;
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
  vegType: "VEG" | "EGG" | "NONVEG";
}

export interface CartState {
  cartId: string | null;
  restaurantId: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    isOpen: boolean;
  } | null;
  items: CartItemView[];
  itemCount: number;
  totalPrice: number;
}

export interface LiveOrderStatus {
  orderId: string;
  status: string;
  nextStatus: string | null;
  restaurantName: string;
  estimatedMinutesRemaining: number;
  isTerminal: boolean;
}

export interface CartPanelProps {
  cart: CartState | null;
  loading: boolean;
  lastOrderId: string | null;
  liveOrder: LiveOrderStatus | null;
  chatBusy?: boolean;
  onRefresh: () => void;
  onClear: () => void;
  onSendPrompt?: (text: string) => void;
}

const VEG_STYLE: Record<
  CartItemView["vegType"],
  { border: string; dot: string; label: string }
> = {
  VEG: { border: "border-emerald-500/80", dot: "bg-emerald-400", label: "Veg" },
  EGG: { border: "border-amber-500/80", dot: "bg-amber-400", label: "Egg" },
  NONVEG: { border: "border-red-500/80", dot: "bg-red-400", label: "Non-Veg" },
};

export function CartPanel({
  cart,
  loading,
  lastOrderId,
  liveOrder,
  chatBusy = false,
  onRefresh,
  onClear,
  onSendPrompt,
}: CartPanelProps) {
  const items = cart?.items ?? [];
  const totalPrice = cart?.totalPrice ?? 0;
  const overThreshold = totalPrice > 2000;

  const activeOrderStatus = liveOrder?.status ?? null;
  const activeStepIdx = activeOrderStatus
    ? ORDER_STAGES.findIndex((s) => s.key === activeOrderStatus)
    : -1;

  return (
    <aside className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-stone-800/90 bg-stone-950/90 shadow-xl shadow-black/30">
      <div className="flex items-center justify-between border-b border-stone-800/80 bg-stone-900/40 px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-stone-100">Live Cart</h2>
            {(cart?.itemCount ?? 0) > 0 && (
              <span className="rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-orange-300">
                {cart?.itemCount}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-xs text-stone-400">
            {cart?.restaurant ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {cart.restaurant.name}
              </span>
            ) : (
              "Ready for your order"
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="rounded-lg border border-stone-700/80 bg-stone-900 px-2.5 py-1 text-[11px] font-medium text-stone-300 transition hover:border-stone-600 hover:bg-stone-800 disabled:opacity-50"
        >
          {loading ? "Syncing…" : "Refresh"}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3.5">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-3 py-8 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-stone-800 bg-stone-900/70 text-xl">
              🍽️
            </div>
            <p className="text-sm font-medium text-stone-200">Your cart is empty</p>
            <p className="mt-1 text-xs leading-relaxed text-stone-500">
              Ask Genie for something spicy, vegetarian, or Jain — safe dishes sync here live as
              they are added.
            </p>
            <div className="mt-4 rounded-lg border border-stone-800/80 bg-stone-900/40 px-3 py-2 text-[11px] text-stone-400">
              Guardrails active: allergen, diet &amp; ₹2,000 confirmation checks enforced in code.
            </div>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {items.map((item) => {
              const style = VEG_STYLE[item.vegType];
              return (
                <li
                  key={item.id}
                  className="flex items-start gap-2 rounded-xl border border-stone-800/80 bg-stone-900/50 p-2 transition hover:border-orange-500/40 hover:bg-stone-900/80"
                >
                  <button
                    type="button"
                    disabled={chatBusy || !onSendPrompt}
                    onClick={() =>
                      onSendPrompt?.(
                        `I want to change the quantity of ${item.name} in my cart (currently ${item.quantity}).`,
                      )
                    }
                    title={`Ask Genie to update or remove ${item.name}`}
                    className="group min-w-0 flex-1 cursor-pointer rounded-lg p-1 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          title={style.label}
                          className={`mt-1 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${style.border}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-stone-100 group-hover:text-orange-200">
                            {item.name}
                          </p>
                          <p className="mt-0.5 text-xs tabular-nums text-stone-400">
                            ₹{item.price} <span className="text-stone-600">×</span>{" "}
                            <span className="font-semibold text-stone-200">{item.quantity}</span>
                            {onSendPrompt && (
                              <span className="ml-2 text-[10px] font-medium text-stone-500 transition group-hover:text-orange-300">
                                Edit in chat →
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-stone-100">
                        ₹{item.lineTotal}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={chatBusy || !onSendPrompt}
                    onClick={() => onSendPrompt?.(`Remove ${item.name} from my cart`)}
                    aria-label={`Remove ${item.name} from cart`}
                    title={`Remove ${item.name}`}
                    className="mt-1 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent text-stone-500 transition hover:border-red-500/45 hover:bg-red-950/40 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <svg
                      className="h-3.5 w-3.5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 6h18" />
                      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                      <path d="M10 11v6" />
                      <path d="M14 11v6" />
                    </svg>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t border-stone-800/80 bg-stone-900/30 p-4">
        {overThreshold && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-xs leading-snug text-amber-200">
            <span className="mt-0.5 shrink-0">⚠️</span>
            <span>
              Total exceeds <strong className="font-semibold">₹2,000</strong>. Genie will ask for
              explicit confirmation before ordering.
            </span>
          </div>
        )}

        <div className="flex items-baseline justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-stone-400">
            Subtotal ({cart?.itemCount ?? 0})
          </span>
          <span className="text-xl font-bold tabular-nums tracking-tight text-white">
            ₹{totalPrice}
          </span>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="w-full rounded-xl border border-stone-700/80 bg-stone-900/70 py-2 text-xs font-medium text-stone-300 transition hover:border-red-500/45 hover:bg-red-950/30 hover:text-red-200"
          >
            Clear Cart
          </button>
        )}

        {(liveOrder || lastOrderId) && (
          <button
            type="button"
            disabled={chatBusy || !onSendPrompt}
            onClick={() => {
              const orderId = liveOrder?.orderId ?? lastOrderId;
              if (orderId) {
                onSendPrompt?.(`What's the status of my order ${orderId}?`);
              }
            }}
            title="Ask Genie for the latest status of this order"
            className="genie-enter group w-full cursor-pointer rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-3 text-left text-xs transition hover:border-emerald-400/60 hover:bg-emerald-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-emerald-300 group-hover:text-emerald-200">
                {liveOrder?.status === "DELIVERED"
                  ? "Order Delivered!"
                  : liveOrder?.status === "CANCELLED"
                    ? "Order Cancelled"
                    : liveOrder
                      ? "Live Order Tracking"
                      : "Order Placed!"}
              </span>
              {liveOrder && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                  {liveOrder.status.replaceAll("_", " ")}
                </span>
              )}
            </div>
            <p className="mt-1 truncate font-mono text-[10px] text-emerald-200/80">
              #{liveOrder?.orderId ?? lastOrderId}
            </p>
            {liveOrder && (
              <>
                <div className="mt-2.5 flex gap-1">
                  {ORDER_STAGES.map((stage, i) => (
                    <div key={stage.key} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                      <span
                        title={stage.label}
                        className={`h-1.5 w-full rounded-full transition-all duration-300 ${
                          liveOrder.status === "CANCELLED"
                            ? "bg-red-500/60"
                            : i <= activeStepIdx
                              ? "bg-emerald-400"
                              : "bg-stone-800"
                        }`}
                      />
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-stone-400">
                  <span className="truncate">
                    {liveOrder.isTerminal
                      ? liveOrder.status === "DELIVERED"
                        ? "Delivered! Enjoy your meal."
                        : "Order cancelled."
                      : `~${liveOrder.estimatedMinutesRemaining} min remaining · ${liveOrder.restaurantName}`}
                  </span>
                  {onSendPrompt && (
                    <span className="shrink-0 text-[10px] font-medium text-emerald-300/75 transition group-hover:text-orange-300">
                      Track →
                    </span>
                  )}
                </p>
              </>
            )}
          </button>
        )}
      </div>
    </aside>
  );
}
