"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AuthScreen,
  type AuthenticatedUser,
} from "@/app/(genie)/components/AuthScreen";
import {
  CartPanel,
  type CartState,
  type LiveOrderStatus,
} from "@/app/(genie)/components/CartPanel";
import {
  ChatPanel,
  type QueuedChatPrompt,
} from "@/app/(genie)/components/ChatPanel";

const STORAGE_TOKEN_KEY = "twiggy_genie_token";
const STORAGE_PROFILE_KEY = "twiggy_genie_profile";

export default function GeniePage() {
  const [token, setToken] = useState<string>("");
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);

  const [cart, setCart] = useState<CartState | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);
  const [liveOrder, setLiveOrder] = useState<LiveOrderStatus | null>(null);
  const [queuedPrompt, setQueuedPrompt] = useState<QueuedChatPrompt | null>(null);
  const [isChatStreaming, setIsChatStreaming] = useState(false);

  const clearSessionStorage = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_TOKEN_KEY);
      localStorage.removeItem(STORAGE_PROFILE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSignOut = useCallback(
    (notice?: string) => {
      clearSessionStorage();
      setToken("");
      setUser(null);
      setCart(null);
      setLastOrderId(null);
      setLiveOrder(null);
      setQueuedPrompt(null);
      setIsChatStreaming(false);
      setShowProfileModal(false);
      setAuthNotice(notice ?? null);
    },
    [clearSessionStorage],
  );

  const fetchCart = useCallback(async (activeToken: string) => {
    if (!activeToken) return;
    setCartLoading(true);
    try {
      const res = await fetch("/api/cart", {
        headers: { Authorization: `Bearer ${activeToken}` },
      });
      if (res.status === 401) {
        handleSignOut("Your session expired. Please log in again.");
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as CartState;
        setCart(data);
      }
    } finally {
      setCartLoading(false);
    }
  }, [handleSignOut]);

  const handleAuthenticated = useCallback(
    (nextToken: string, nextUser: AuthenticatedUser) => {
      setToken(nextToken);
      setUser(nextUser);
      setAuthNotice(null);
      setLastOrderId(null);
      setLiveOrder(null);
      setCart(null);
      setShowProfileModal(false);
      try {
        localStorage.setItem(STORAGE_TOKEN_KEY, nextToken);
        localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(nextUser));
      } catch {
        // ignore storage errors
      }
      void fetchCart(nextToken);
    },
    [fetchCart],
  );

  // Restore and validate any persisted session on initial load via GET /api/auth/me
  useEffect(() => {
    let cancelled = false;

    async function restoreSession() {
      let savedToken = "";
      try {
        savedToken = localStorage.getItem(STORAGE_TOKEN_KEY) ?? "";
      } catch {
        savedToken = "";
      }

      if (!savedToken) {
        if (!cancelled) setRestoringSession(false);
        return;
      }

      try {
        const res = await fetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${savedToken}` },
        });
        if (!res.ok) {
          if (!cancelled) {
            handleSignOut("Your previous session expired. Please log in again.");
          }
          return;
        }
        const data = (await res.json()) as { user: AuthenticatedUser };
        if (!cancelled && data.user) {
          setToken(savedToken);
          setUser(data.user);
          try {
            localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(data.user));
          } catch {
            // ignore storage errors
          }
          void fetchCart(savedToken);
        }
      } catch {
        if (!cancelled) {
          handleSignOut("Could not verify your saved session. Please log in again.");
        }
      } finally {
        if (!cancelled) setRestoringSession(false);
      }
    }

    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, [fetchCart, handleSignOut]);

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

  const handleCartUpdated = useCallback(() => {
    void fetchCart(token);
  }, [fetchCart, token]);

  const handleOrderPlaced = useCallback((orderId: string) => {
    setLastOrderId((prev) => (prev === orderId ? prev : orderId));
  }, []);

  const handleSendChatPrompt = useCallback((text: string) => {
    setQueuedPrompt({ id: Date.now() + Math.random(), text });
  }, []);

  const handleQueuedPromptHandled = useCallback(() => {
    setQueuedPrompt(null);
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

  const isAuthenticated = Boolean(token && user);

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

        {isAuthenticated && user && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="hidden items-center gap-1.5 rounded-full border border-stone-800 bg-stone-900/80 px-3 py-1 text-[11px] text-stone-300 md:flex">
              <span className="font-medium text-stone-100">{user.city}</span>
              <span className="text-stone-600">·</span>
              <span className="font-medium text-orange-300">{user.diet}</span>
              <span className="text-stone-600">·</span>
              <span className="text-stone-400">
                avoid: {user.allergens.length > 0 ? user.allergens.join(", ") : "none"}
              </span>
              <span className="text-stone-600">·</span>
              <span className="tabular-nums text-stone-200">₹{user.defaultBudget}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="rounded-lg border border-stone-700/80 bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-200 transition hover:border-stone-600 hover:bg-stone-800"
            >
              {user.isEvalUser ? "Test Session" : user.email.split("@")[0]}
            </button>

            <button
              type="button"
              onClick={() => handleSignOut()}
              className="rounded-lg border border-stone-700/80 bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-300 transition hover:border-red-500/50 hover:bg-red-950/30 hover:text-red-200"
            >
              Sign Out
            </button>
          </div>
        )}
      </header>

      {/* Account & Profile modal (when already logged in) */}
      {isAuthenticated && user && showProfileModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setShowProfileModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-modal-title"
            className="genie-enter w-full max-w-md space-y-4 rounded-2xl border border-stone-800 bg-stone-950 p-5 shadow-2xl shadow-black/60"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="account-modal-title"
                  className="text-sm font-semibold tracking-tight text-white"
                >
                  Session &amp; Profile
                </h2>
                <p className="mt-0.5 text-xs text-stone-400">
                  {user.isEvalUser ? "Quick test session (no account)" : user.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                aria-label="Close profile dialog"
                className="rounded-lg px-2 py-1 text-sm text-stone-400 transition hover:bg-stone-800 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 rounded-xl border border-stone-800 bg-stone-900/50 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-stone-400">Account type</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    user.isEvalUser
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  {user.isEvalUser ? "Quick Test" : "Registered"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-stone-400">City</span>
                <span className="font-medium text-stone-100">{user.city}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-stone-400">Diet</span>
                <span className="font-medium text-orange-300">{user.diet}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-stone-400">Allergens</span>
                <span className="font-medium text-stone-100">
                  {user.allergens.length > 0 ? user.allergens.join(", ") : "none"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-stone-400">Default budget</span>
                <span className="font-medium tabular-nums text-stone-100">
                  ₹{user.defaultBudget}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="shrink-0 text-stone-400">Address</span>
                <span className="text-right font-medium text-stone-200">{user.address}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleSignOut()}
              className="w-full rounded-xl border border-red-500/40 bg-red-950/30 py-2 text-xs font-semibold text-red-200 transition hover:border-red-500/70 hover:bg-red-950/50"
            >
              Sign Out
            </button>
          </div>
        </div>
      )}

      <main className="relative z-10 flex min-h-0 w-full flex-1 flex-col p-4">
        {restoringSession ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-stone-800 bg-stone-900">
              <span className="inline-flex gap-0.5">
                <span className="genie-dot h-1.5 w-1.5 rounded-full bg-orange-400" />
                <span className="genie-dot h-1.5 w-1.5 rounded-full bg-orange-400" />
                <span className="genie-dot h-1.5 w-1.5 rounded-full bg-orange-400" />
              </span>
            </span>
            <p className="text-xs text-stone-400">Restoring your session…</p>
          </div>
        ) : isAuthenticated ? (
          <div className="grid min-h-0 w-full flex-1 gap-4 lg:grid-cols-[1fr_360px]">
            <ChatPanel
              token={token}
              liveOrder={liveOrder}
              queuedPrompt={queuedPrompt}
              onQueuedPromptHandled={handleQueuedPromptHandled}
              onStreamingChange={setIsChatStreaming}
              onCartUpdated={handleCartUpdated}
              onOrderPlaced={handleOrderPlaced}
            />
            <CartPanel
              cart={cart}
              loading={cartLoading}
              lastOrderId={lastOrderId}
              liveOrder={liveOrder}
              chatBusy={isChatStreaming}
              onRefresh={handleCartUpdated}
              onClear={() => void handleClearCart()}
              onSendPrompt={handleSendChatPrompt}
            />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-2 py-6">
            <AuthScreen
              onAuthenticated={handleAuthenticated}
              initialNotice={authNotice}
            />
          </div>
        )}
      </main>
    </div>
  );
}
