"use client";

import { useState } from "react";

export interface MenuDishItem {
  id: string;
  name: string;
  vegType: "VEG" | "EGG" | "NONVEG";
  jainFriendly?: boolean;
  spiceLevel?: number;
  allergens?: string[];
  price: number;
  prepMinutes?: number;
  rating?: number;
}

const VEG_DOT_STYLE: Record<
  MenuDishItem["vegType"],
  { border: string; dot: string; label: string }
> = {
  VEG: { border: "border-emerald-500/80", dot: "bg-emerald-400", label: "Veg" },
  EGG: { border: "border-amber-500/80", dot: "bg-amber-400", label: "Egg" },
  NONVEG: { border: "border-red-500/80", dot: "bg-red-400", label: "Non-Veg" },
};

export interface MenuResultsStripProps {
  restaurantName?: string;
  dishes: MenuDishItem[];
  disabled?: boolean;
  onSelectDish?: (dish: MenuDishItem, restaurantName?: string) => void;
}

export function MenuResultsStrip({
  restaurantName,
  dishes,
  disabled = false,
  onSelectDish,
}: MenuResultsStripProps) {
  const [showAll, setShowAll] = useState(false);
  if (dishes.length === 0) return null;

  const INITIAL_COUNT = 6;
  const visible = showAll ? dishes : dishes.slice(0, INITIAL_COUNT);
  const remaining = dishes.length - INITIAL_COUNT;

  return (
    <div className="genie-enter my-1.5 space-y-1.5">
      <div className="grid gap-1.5 sm:grid-cols-2">
        {visible.map((dish) => {
          const veg = VEG_DOT_STYLE[dish.vegType] ?? VEG_DOT_STYLE.VEG;
          const isInteractive = Boolean(onSelectDish);

          return (
            <button
              key={dish.id}
              type="button"
              disabled={disabled || !isInteractive}
              onClick={() => onSelectDish?.(dish, restaurantName)}
              title={
                restaurantName
                  ? `Add ${dish.name} from ${restaurantName} to cart`
                  : `Add ${dish.name} to cart`
              }
              className="group flex w-full cursor-pointer flex-col justify-between rounded-xl border border-stone-800/90 bg-stone-950/75 px-3 py-2 text-left transition hover:border-orange-500/50 hover:bg-stone-900/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <div className="flex w-full items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  <span
                    title={veg.label}
                    className={`mt-1 flex h-3 w-3 shrink-0 items-center justify-center rounded-[2px] border ${veg.border}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${veg.dot}`} />
                  </span>
                  <p className="truncate text-xs font-semibold text-stone-100 group-hover:text-orange-200">
                    {dish.name}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-stone-100">
                  ₹{dish.price}
                </span>
              </div>

              <div className="mt-1.5 flex w-full flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  {dish.jainFriendly && (
                    <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-200">
                      Jain
                    </span>
                  )}
                  {typeof dish.spiceLevel === "number" && dish.spiceLevel > 0 && (
                    <span className="text-stone-400">
                      {"🌶".repeat(Math.min(3, Math.ceil(dish.spiceLevel / 2)))} {dish.spiceLevel}/5
                    </span>
                  )}
                  {typeof dish.rating === "number" && (
                    <span className="tabular-nums text-amber-300">★ {dish.rating.toFixed(1)}</span>
                  )}
                  {typeof dish.prepMinutes === "number" && (
                    <span className="tabular-nums text-stone-500">· {dish.prepMinutes}m</span>
                  )}
                </div>
                <span className="shrink-0 text-[10px] font-medium text-stone-500 transition group-hover:text-orange-300">
                  + Add
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {remaining > 0 && (
        <button
          type="button"
          onClick={() => setShowAll((prev) => !prev)}
          className="cursor-pointer px-1 text-[11px] font-medium text-stone-400 transition hover:text-orange-300"
        >
          {showAll ? "Show fewer dishes" : `Show ${remaining} more dish${remaining === 1 ? "" : "es"}`}
        </button>
      )}
    </div>
  );
}
