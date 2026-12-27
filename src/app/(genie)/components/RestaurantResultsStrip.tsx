"use client";

import { useState } from "react";

export interface RestaurantSearchItem {
  id: string;
  name: string;
  city?: string;
  cuisine: string;
  rating: number;
  eta: number;
  priceBand?: number;
  matchingDishCount?: number;
  description?: string;
}

interface CuisineChipStyle {
  border: string;
  bg: string;
  dot: string;
  text: string;
}

const CUISINE_STYLES: Array<{ match: string; style: CuisineChipStyle }> = [
  {
    match: "south indian",
    style: {
      border: "border-emerald-500/45",
      bg: "bg-emerald-500/10",
      dot: "bg-emerald-400",
      text: "text-emerald-200",
    },
  },
  {
    match: "north indian",
    style: {
      border: "border-orange-500/45",
      bg: "bg-orange-500/10",
      dot: "bg-orange-400",
      text: "text-orange-200",
    },
  },
  {
    match: "chinese",
    style: {
      border: "border-amber-500/45",
      bg: "bg-amber-500/10",
      dot: "bg-amber-400",
      text: "text-amber-200",
    },
  },
  {
    match: "street food",
    style: {
      border: "border-rose-500/45",
      bg: "bg-rose-500/10",
      dot: "bg-rose-400",
      text: "text-rose-200",
    },
  },
  {
    match: "dessert",
    style: {
      border: "border-fuchsia-500/45",
      bg: "bg-fuchsia-500/10",
      dot: "bg-fuchsia-400",
      text: "text-fuchsia-200",
    },
  },
  {
    match: "biryani",
    style: {
      border: "border-sky-500/45",
      bg: "bg-sky-500/10",
      dot: "bg-sky-400",
      text: "text-sky-200",
    },
  },
  {
    match: "italian",
    style: {
      border: "border-violet-500/45",
      bg: "bg-violet-500/10",
      dot: "bg-violet-400",
      text: "text-violet-200",
    },
  },
];

const FALLBACK_STYLES: CuisineChipStyle[] = [
  {
    border: "border-cyan-500/45",
    bg: "bg-cyan-500/10",
    dot: "bg-cyan-400",
    text: "text-cyan-200",
  },
  {
    border: "border-lime-500/45",
    bg: "bg-lime-500/10",
    dot: "bg-lime-400",
    text: "text-lime-200",
  },
  {
    border: "border-teal-500/45",
    bg: "bg-teal-500/10",
    dot: "bg-teal-400",
    text: "text-teal-200",
  },
];

function getCuisineChipStyle(cuisine: string): CuisineChipStyle {
  const lower = cuisine.toLowerCase();
  const matched = CUISINE_STYLES.find((entry) => lower.includes(entry.match));
  if (matched) return matched.style;

  let hash = 0;
  for (let i = 0; i < lower.length; i++) {
    hash = (hash * 31 + lower.charCodeAt(i)) % FALLBACK_STYLES.length;
  }
  return FALLBACK_STYLES[Math.abs(hash)];
}

export interface RestaurantResultsStripProps {
  restaurants: RestaurantSearchItem[];
  disabled?: boolean;
  onSelectRestaurant?: (restaurant: RestaurantSearchItem) => void;
}

export function RestaurantResultsStrip({
  restaurants,
  disabled = false,
  onSelectRestaurant,
}: RestaurantResultsStripProps) {
  const [showAll, setShowAll] = useState(false);
  if (restaurants.length === 0) return null;

  const INITIAL_COUNT = 4;
  const visible = showAll ? restaurants : restaurants.slice(0, INITIAL_COUNT);
  const remaining = restaurants.length - INITIAL_COUNT;

  return (
    <div className="genie-enter my-1.5 space-y-1.5">
      <div className="grid gap-1.5 sm:grid-cols-2">
        {visible.map((restaurant) => {
          const chip = getCuisineChipStyle(restaurant.cuisine);
          const priceIndicator =
            typeof restaurant.priceBand === "number" && restaurant.priceBand >= 1
              ? "₹".repeat(Math.min(4, restaurant.priceBand))
              : null;

          return (
            <button
              key={restaurant.id}
              type="button"
              disabled={disabled || !onSelectRestaurant}
              onClick={() => onSelectRestaurant?.(restaurant)}
              title={`Show menu for ${restaurant.name}`}
              className="group flex w-full cursor-pointer flex-col rounded-xl border border-stone-800/90 bg-stone-950/75 px-3 py-2 text-left transition hover:border-orange-500/50 hover:bg-stone-900/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <div className="flex w-full items-start justify-between gap-2">
                <p className="truncate text-xs font-semibold text-stone-100 group-hover:text-orange-200">
                  {restaurant.name}
                </p>
                <span className="shrink-0 text-[11px] font-medium tabular-nums text-amber-300">
                  ★ {restaurant.rating.toFixed(1)}
                </span>
              </div>

              <div className="mt-1.5 flex w-full flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${chip.border} ${chip.bg} ${chip.text}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${chip.dot}`} />
                    {restaurant.cuisine}
                  </span>
                  <span className="text-[10px] tabular-nums text-stone-400">
                    {restaurant.eta} min
                  </span>
                  {priceIndicator && (
                    <span className="text-[10px] font-medium text-stone-500">
                      · {priceIndicator}
                    </span>
                  )}
                </div>
                <span className="shrink-0 text-[10px] font-medium text-stone-500 transition group-hover:text-orange-300">
                  Menu →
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
          {showAll ? "Show fewer restaurants" : `Show ${remaining} more restaurant${remaining === 1 ? "" : "s"}`}
        </button>
      )}
    </div>
  );
}
