"use client";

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

export interface CartPanelProps {
  cart: CartState | null;
  loading: boolean;
  lastOrderId: string | null;
  onRefresh: () => void;
  onClear: () => void;
}

const VEG_BADGE: Record<CartItemView["vegType"], string> = {
  VEG: "border-emerald-500 text-emerald-400",
  EGG: "border-amber-500 text-amber-400",
  NONVEG: "border-red-500 text-red-400",
};

export function CartPanel({ cart, loading, lastOrderId, onRefresh, onClear }: CartPanelProps) {
  const items = cart?.items ?? [];
  const totalPrice = cart?.totalPrice ?? 0;
  const overThreshold = totalPrice > 2000;

  return (
    <aside className="flex h-full flex-col rounded-xl border border-neutral-800 bg-neutral-950/90 p-4">
      <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-neutral-100">Live Cart</h2>
          <p className="text-xs text-neutral-400">
            {cart?.restaurant ? cart.restaurant.name : "No items added yet"}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="rounded-md border border-neutral-700 px-2 py-1 text-xs text-neutral-300 transition hover:bg-neutral-800 disabled:opacity-50"
        >
          {loading ? "Syncing…" : "Refresh"}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto py-3">
        {items.length === 0 ? (
          <p className="py-8 text-center text-xs text-neutral-500">
            Your cart is empty. Ask Genie to search restaurants and add a dish.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-neutral-800/80 bg-neutral-900/50 p-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-block rounded border px-1 text-[10px] font-medium leading-4 ${VEG_BADGE[item.vegType]}`}
                    >
                      {item.vegType}
                    </span>
                    <span className="truncate text-sm font-medium text-neutral-100">
                      {item.name}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-neutral-400">
                    ₹{item.price} × {item.quantity}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold text-neutral-100">
                  ₹{item.lineTotal}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2.5 border-t border-neutral-800 pt-3">
        {overThreshold && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-2 text-xs text-amber-200">
            Total exceeds ₹2,000 — Genie must ask for explicit confirmation before placing this
            order.
          </div>
        )}

        <div className="flex items-center justify-between text-sm">
          <span className="text-neutral-400">Total ({cart?.itemCount ?? 0} items)</span>
          <span className="text-base font-bold text-white">₹{totalPrice}</span>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="w-full rounded-lg border border-neutral-700 py-1.5 text-xs font-medium text-neutral-300 transition hover:border-red-500/50 hover:bg-red-950/30 hover:text-red-200"
          >
            Clear Cart
          </button>
        )}

        {lastOrderId && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-2 text-xs text-emerald-200">
            Latest order placed: <span className="font-mono">{lastOrderId}</span>
          </div>
        )}
      </div>
    </aside>
  );
}
