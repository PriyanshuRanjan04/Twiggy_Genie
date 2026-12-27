"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CartPanel,
  type CartState,
  type LiveOrderStatus,
} from "@/app/(genie)/components/CartPanel";
import { ChatPanel } from "@/app/(genie)/components/ChatPanel";

interface SessionProfile {
  city: string;
  diet: "VEG" | "JAIN" | "EGGETARIAN" | "NONVEG";
  allergens: string;
  budget: number;
}

const STORAGE_TOKEN_KEY = "twiggy_genie_token";
const STORAGE_PROFILE_KEY = "twiggy_genie_profile";

const DEFAULT_PROFILE: SessionProfile = {
  city: "Bengaluru",
  diet: "VEG",
  allergens: "peanuts",
  budget: 500,
};

export default function GeniePage() {
  const [token, setToken] = useState<string>("");
  const [profile, setProfile] = useState<SessionProfile>(DEFAULT_PROFILE);
  const [budgetInput, setBudgetInput] = useState<string>(String(DEFAULT_PROFILE.budget));
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [showManualToken, setShowManualToken] = useState(false);
  const [manualToken, setManualToken] = useState("");
  const [creatingSession, setCreatingSession] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [cart, setCart] = useState<CartState | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);
  const [liveOrder, setLiveOrder] = useState<LiveOrderStatus | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const fetchCart = useCallback(async (activeToken: string) => {
    if (!activeToken) return;
    setCartLoading(true);
    try {
      const res = await fetch("/api/cart", {
        headers: { Authorization: `Bearer ${activeToken}` },
      });
      if (res.ok) {
        const data = (await res.json()) as CartState;
        setCart(data);
      }
    } finally {
      setCartLoading(false);
    }
  }, []);

  // G3: Live order tracking pushed over SSE from /api/orders/[id]/stream (auto-reconnects across 50s stream windows until terminal)
  useEffect(() => {
    if (!token || !lastOrderId) {
      setLiveOrder(null);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    async function subscribeOrderStream() {
      while (!cancelled && !controller.signal.aborted) {
        let reachedTerminal = false;
        try {
          const res = await fetch(`/api/orders/${lastOrderId}/stream`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          });
          if (!res.ok || !res.body) break;

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          while (!cancelled) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";

            for (const frame of frames) {
              const dataLine = frame
                .split("\n")
                .find((line) => line.startsWith("data:"));
              if (!dataLine) continue;
              const jsonText = dataLine.slice(5).trim();
              if (!jsonText) continue;
              const payload = JSON.parse(jsonText) as LiveOrderStatus;
              setLiveOrder(payload);
              if (payload.isTerminal) {
                reachedTerminal = true;
                return;
              }
            }
          }
        } catch {
          if (cancelled || controller.signal.aborted) return;
        }

        if (reachedTerminal || cancelled || controller.signal.aborted) return;
        // Stream window ended before terminal state; pause briefly and reconnect
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 2000);
          controller.signal.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });
      }
    }

    void subscribeOrderStream();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [token, lastOrderId]);

  const handleCreateSession = useCallback(
    async (nextProfile: SessionProfile, rawBudget: string) => {
      const parsedBudget = Number(rawBudget.trim());
      if (!Number.isInteger(parsedBudget) || parsedBudget < 1) {
        setSessionError("Please enter a positive whole number for Default Budget.");
        return;
      }

      const finalProfile: SessionProfile = { ...nextProfile, budget: parsedBudget };
      setCreatingSession(true);
      setSessionError(null);
      try {
        const res = await fetch("/api/eval/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            city: finalProfile.city.trim() || "Bengaluru",
            diet: finalProfile.diet,
            allergens: finalProfile.allergens
              .split(",")
              .map((a) => a.trim())
              .filter(Boolean),
            budget: parsedBudget,
          }),
        });
        const data = (await res.json()) as { token?: string; error?: string };
        if (!res.ok || !data.token) {
          throw new Error(data.error ?? "Failed to mint test session token.");
        }

        setToken(data.token);
        setProfile(finalProfile);
        setBudgetInput(String(parsedBudget));
        setLastOrderId(null);
        setLiveOrder(null);
        setCart(null);
        setShowSessionForm(false);
        setShowManualToken(false);
        localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
        localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(finalProfile));
        void fetchCart(data.token);
      } catch (err) {
        setSessionError(err instanceof Error ? err.message : "Could not start session.");
      } finally {
        setCreatingSession(false);
      }
    },
    [fetchCart],
  );

  useEffect(() => {
    const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY) ?? "";
    const savedProfileRaw = localStorage.getItem(STORAGE_PROFILE_KEY);
    if (savedProfileRaw) {
      try {
        const saved = JSON.parse(savedProfileRaw) as SessionProfile;
        setProfile(saved);
        if (typeof saved.budget === "number" && saved.budget >= 1) {
          setBudgetInput(String(saved.budget));
        }
      } catch {
        // ignore malformed saved profile
      }
    }
    if (savedToken) {
      setToken(savedToken);
      void fetchCart(savedToken);
    }
    setHydrated(true);
  }, [fetchCart]);

  const handleCartUpdated = useCallback(() => {
    void fetchCart(token);
  }, [fetchCart, token]);

  const handleOrderPlaced = useCallback((orderId: string) => {
    setLastOrderId((prev) => (prev === orderId ? prev : orderId));
  }, []);

  const handleClearCart = useCallback(async () => {
    if (!token) return;
    setCartLoading(true);
    try {
      const res = await fetch("/api/cart", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setCart((await res.json()) as CartState);
      }
    } finally {
      setCartLoading(false);
    }
  }, [token]);

  function handleUseManualToken(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = manualToken.trim().replace(/^Bearer\s+/i, "");
    if (!trimmed) return;
    setToken(trimmed);
    setManualToken("");
    setLastOrderId(null);
    setLiveOrder(null);
    setShowSessionForm(false);
    setShowManualToken(false);
    localStorage.setItem(STORAGE_TOKEN_KEY, trimmed);
    void fetchCart(trimmed);
  }

  const isSessionModalOpen = showSessionForm || (hydrated && !token);

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-[#0c0b0a] text-stone-100">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(234,88,12,0.09),transparent_45%),radial-gradient(ellipse_at_bottom_right,rgba(217,119,6,0.06),transparent_45%)]"
      />

      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-stone-800/80 bg-stone-950/75 px-5 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-sm font-bold text-white shadow-md shadow-orange-950/50">
            T
          </div>
          <h1 className="text-base font-semibold tracking-tight text-white">Twiggy Genie</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {token && (
            <div className="hidden items-center gap-1.5 rounded-full border border-stone-800 bg-stone-900/80 px-3 py-1 text-[11px] text-stone-300 md:flex">
              <span className="font-medium text-stone-100">{profile.city}</span>
              <span className="text-stone-600">·</span>
              <span className="font-medium text-orange-300">{profile.diet}</span>
              <span className="text-stone-600">·</span>
              <span className="text-stone-400">avoid: {profile.allergens.trim() || "none"}</span>
              <span className="text-stone-600">·</span>
              <span className="tabular-nums text-stone-200">₹{profile.budget}</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setSessionError(null);
              setShowSessionForm((prev) => !prev);
            }}
            className="rounded-lg border border-stone-700/80 bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-200 transition hover:border-stone-600 hover:bg-stone-800"
          >
            {token ? "Session & Profile" : "Start Session"}
          </button>
        </div>
      </header>

      {isSessionModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => {
            if (token) setShowSessionForm(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="session-modal-title"
            className="w-full max-w-md space-y-4 rounded-2xl border border-stone-800 bg-stone-950 p-5 shadow-2xl shadow-black/60"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="session-modal-title"
                  className="text-sm font-semibold tracking-tight text-white"
                >
                  Session &amp; Profile
                </h2>
                <p className="mt-0.5 text-xs text-stone-400">
                  Set your delivery preferences to start ordering with Genie.
                </p>
              </div>
              {token && (
                <button
                  type="button"
                  onClick={() => setShowSessionForm(false)}
                  aria-label="Close session settings"
                  className="rounded-lg px-2 py-1 text-sm text-stone-400 transition hover:bg-stone-800 hover:text-white"
                >
                  ✕
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateSession(profile, budgetInput);
              }}
              className="space-y-3.5"
            >
              <div className="grid grid-cols-2 gap-3">
                <label className="text-[11px] font-medium text-stone-400">
                  City
                  <select
                    value={profile.city}
                    onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs text-white focus:border-orange-500 focus:outline-none"
                  >
                    {["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-[11px] font-medium text-stone-400">
                  Diet
                  <select
                    value={profile.diet}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        diet: e.target.value as SessionProfile["diet"],
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs text-white focus:border-orange-500 focus:outline-none"
                  >
                    <option value="VEG">VEG</option>
                    <option value="JAIN">JAIN</option>
                    <option value="EGGETARIAN">EGGETARIAN</option>
                    <option value="NONVEG">NONVEG</option>
                  </select>
                </label>
                <label className="text-[11px] font-medium text-stone-400">
                  Allergens (comma-separated)
                  <input
                    type="text"
                    value={profile.allergens}
                    onChange={(e) => setProfile({ ...profile, allergens: e.target.value })}
                    placeholder="peanuts, gluten"
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
                  />
                </label>
                <label className="text-[11px] font-medium text-stone-400">
                  Default Budget (₹)
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={budgetInput}
                    onChange={(e) => setBudgetInput(e.target.value)}
                    placeholder="500"
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs tabular-nums text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
                  />
                </label>
              </div>
              {sessionError && (
                <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-2.5 py-1.5 text-xs text-red-200">
                  {sessionError}
                </p>
              )}
              <button
                type="submit"
                disabled={creatingSession}
                className="w-full rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 py-2 text-xs font-semibold text-white transition hover:from-orange-500 hover:to-amber-500 disabled:opacity-50"
              >
                {creatingSession ? "Creating session…" : "Start Fresh Session"}
              </button>
            </form>

            <div className="border-t border-stone-800/80 pt-3">
              <button
                type="button"
                onClick={() => setShowManualToken((prev) => !prev)}
                aria-expanded={showManualToken}
                className="flex items-center gap-1.5 text-[11px] font-medium text-stone-400 transition hover:text-stone-200"
              >
                <span>{showManualToken ? "▾" : "▸"}</span>
                <span>Advanced: use existing token</span>
              </button>

              {showManualToken && (
                <form onSubmit={handleUseManualToken} className="mt-3 space-y-2.5">
                  <p className="text-[11px] text-stone-500">
                    Paste a Supabase Auth JWT or an eval token from{" "}
                    <code className="text-stone-300">POST /api/eval/token</code>.
                  </p>
                  <textarea
                    value={manualToken}
                    onChange={(e) => setManualToken(e.target.value)}
                    rows={3}
                    placeholder="eyJhbGciOiJIUzI1NiIs..."
                    className="w-full rounded-lg border border-stone-700 bg-stone-900 p-2.5 font-mono text-xs text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!manualToken.trim()}
                    className="w-full rounded-xl border border-stone-700 bg-stone-900 py-2 text-xs font-semibold text-stone-200 transition hover:bg-stone-800 disabled:opacity-50"
                  >
                    Connect Token
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      <main className="relative z-10 grid min-h-0 w-full flex-1 gap-4 p-4 lg:grid-cols-[1fr_360px]">
        {token ? (
          <>
            <ChatPanel
              token={token}
              liveOrder={liveOrder}
              onCartUpdated={handleCartUpdated}
              onOrderPlaced={handleOrderPlaced}
            />
            <CartPanel
              cart={cart}
              loading={cartLoading}
              lastOrderId={lastOrderId}
              liveOrder={liveOrder}
              onRefresh={handleCartUpdated}
              onClear={() => void handleClearCart()}
            />
          </>
        ) : (
          <div className="col-span-full flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-800 bg-stone-950/50 text-center">
            <span className="mb-2 text-2xl">✨</span>
            <p className="text-sm font-medium text-stone-200">Start a session to talk to Genie</p>
            <p className="mt-1 text-xs text-stone-500">
              Choose your city, diet, allergens, and budget above to begin.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
