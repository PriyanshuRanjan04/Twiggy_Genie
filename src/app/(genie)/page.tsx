"use client";

import { useCallback, useEffect, useState } from "react";
import { CartPanel, type CartState } from "@/app/(genie)/components/CartPanel";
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
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [manualToken, setManualToken] = useState("");
  const [creatingSession, setCreatingSession] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [cart, setCart] = useState<CartState | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);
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

  const handleCreateSession = useCallback(async (nextProfile: SessionProfile) => {
    setCreatingSession(true);
    setSessionError(null);
    try {
      const res = await fetch("/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city: nextProfile.city.trim() || "Bengaluru",
          diet: nextProfile.diet,
          allergens: nextProfile.allergens
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
          budget: Number(nextProfile.budget) || 500,
        }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error ?? "Failed to mint test session token.");
      }

      setToken(data.token);
      setProfile(nextProfile);
      setLastOrderId(null);
      setCart(null);
      setShowSessionForm(false);
      localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
      localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(nextProfile));
      void fetchCart(data.token);
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : "Could not start session.");
    } finally {
      setCreatingSession(false);
    }
  }, [fetchCart]);

  useEffect(() => {
    const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY) ?? "";
    const savedProfileRaw = localStorage.getItem(STORAGE_PROFILE_KEY);
    if (savedProfileRaw) {
      try {
        setProfile(JSON.parse(savedProfileRaw) as SessionProfile);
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
    setShowSessionForm(false);
    localStorage.setItem(STORAGE_TOKEN_KEY, trimmed);
    void fetchCart(trimmed);
  }

  return (
    <div className="flex h-screen flex-col bg-neutral-950 text-neutral-100">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800 px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-600 text-sm font-bold text-white">
            T
          </div>
          <div>
            <h1 className="text-base font-semibold leading-tight text-white">Twiggy Genie</h1>
            <p className="text-xs text-neutral-400">
              MCP-powered food agent · Groq streaming · Code-enforced guardrails
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {token && (
            <span className="hidden rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1 text-xs text-neutral-300 sm:inline-block">
              {profile.city} · {profile.diet} · avoid:{" "}
              {profile.allergens.trim() || "none"} · ₹{profile.budget}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowSessionForm((prev) => !prev)}
            className="rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-neutral-200 transition hover:bg-neutral-800"
          >
            {token ? "Session / Profile" : "Start Session"}
          </button>
        </div>
      </header>

      {(showSessionForm || (hydrated && !token)) && (
        <div className="border-b border-neutral-800 bg-neutral-900/70 px-5 py-4">
          <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateSession(profile);
              }}
              className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-950 p-3.5"
            >
              <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-300">
                Create Eval User Session (POST /api/eval/token)
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="text-xs text-neutral-400">
                  City
                  <select
                    value={profile.city}
                    onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-xs text-white"
                  >
                    {["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-neutral-400">
                  Diet
                  <select
                    value={profile.diet}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        diet: e.target.value as SessionProfile["diet"],
                      })
                    }
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-xs text-white"
                  >
                    <option value="VEG">VEG</option>
                    <option value="JAIN">JAIN</option>
                    <option value="EGGETARIAN">EGGETARIAN</option>
                    <option value="NONVEG">NONVEG</option>
                  </select>
                </label>
                <label className="text-xs text-neutral-400">
                  Allergens (comma-separated)
                  <input
                    type="text"
                    value={profile.allergens}
                    onChange={(e) => setProfile({ ...profile, allergens: e.target.value })}
                    placeholder="peanuts, gluten"
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="text-xs text-neutral-400">
                  Default Budget (₹)
                  <input
                    type="number"
                    min={100}
                    value={profile.budget}
                    onChange={(e) =>
                      setProfile({ ...profile, budget: Number(e.target.value) || 500 })
                    }
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-xs text-white"
                  />
                </label>
              </div>
              {sessionError && <p className="text-xs text-red-300">{sessionError}</p>}
              <button
                type="submit"
                disabled={creatingSession}
                className="w-full rounded-lg bg-orange-600 py-1.5 text-xs font-medium text-white transition hover:bg-orange-500 disabled:opacity-50"
              >
                {creatingSession ? "Creating session…" : "Start Fresh Session"}
              </button>
            </form>

            <form
              onSubmit={handleUseManualToken}
              className="flex flex-col justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-950 p-3.5"
            >
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-300">
                  Or Paste Existing Bearer Token
                </h2>
                <p className="mt-1 text-xs text-neutral-500">
                  Paste a Supabase Auth JWT or an eval token from <code>POST /api/eval/token</code>.
                </p>
                <textarea
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                  rows={3}
                  placeholder="eyJhbGciOiJIUzI1NiIs..."
                  className="mt-2 w-full rounded border border-neutral-700 bg-neutral-900 p-2 font-mono text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={!manualToken.trim()}
                className="w-full rounded-lg border border-neutral-700 py-1.5 text-xs font-medium text-neutral-200 transition hover:bg-neutral-800 disabled:opacity-50"
              >
                Use Token
              </button>
            </form>
          </div>
        </div>
      )}

      <main className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 gap-4 p-4 lg:grid-cols-[1fr_320px]">
        {token ? (
          <>
            <ChatPanel
              token={token}
              onCartUpdated={handleCartUpdated}
              onOrderPlaced={setLastOrderId}
            />
            <CartPanel
              cart={cart}
              loading={cartLoading}
              lastOrderId={lastOrderId}
              onRefresh={handleCartUpdated}
              onClear={() => void handleClearCart()}
            />
          </>
        ) : (
          <div className="col-span-full flex items-center justify-center rounded-xl border border-dashed border-neutral-800 text-sm text-neutral-500">
            Start a test session above to begin chatting with Genie.
          </div>
        )}
      </main>
    </div>
  );
}
