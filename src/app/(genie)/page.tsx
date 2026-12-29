"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import { EditProfileModal } from "@/app/(genie)/components/EditProfileModal";

const STORAGE_TOKEN_KEY = "twiggy_genie_token";
const STORAGE_PROFILE_KEY = "twiggy_genie_profile";

export default function GeniePage() {
  const [token, setToken] = useState<string>("");
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const [cart, setCart] = useState<CartState | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);
  const [liveOrder, setLiveOrder] = useState<LiveOrderStatus | null>(null);
  const [queuedPrompt, setQueuedPrompt] = useState<QueuedChatPrompt | null>(null);
  const [isChatStreaming, setIsChatStreaming] = useState(false);
  const [chatSessionId, setChatSessionId] = useState(0);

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
      setChatSessionId((prev) => prev + 1);
      setShowProfileMenu(false);
      setShowEditProfileModal(false);
      setToastMessage(null);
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
      setShowProfileMenu(false);
      setShowEditProfileModal(false);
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

  const handleNewChat = useCallback(() => {
    setChatSessionId((prev) => prev + 1);
    setQueuedPrompt(null);
    setIsChatStreaming(false);
  }, []);

  const handleProfileSaved = useCallback((updatedUser: AuthenticatedUser) => {
    setUser(updatedUser);
    setShowEditProfileModal(false);
    setToastMessage("Profile updated! Guardrails now use your new settings.");
    try {
      localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(updatedUser));
    } catch {
      // ignore storage errors
    }
  }, []);

  // Auto-dismiss success toast after 3.5s
  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 3500);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Close profile dropdown on outside click or Escape
  useEffect(() => {
    if (!showProfileMenu) return;
    function handleOutsideClick(e: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setShowProfileMenu(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [showProfileMenu]);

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

      <header className="relative z-30 flex flex-wrap items-center justify-between gap-3 border-b border-stone-800/80 bg-stone-950/75 px-5 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-sm font-bold text-white shadow-md shadow-orange-950/50">
            T
          </div>
          <h1 className="text-base font-semibold tracking-tight text-white">Twiggy Genie</h1>
        </div>

        {isAuthenticated && user && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleNewChat}
              title="Start a fresh conversation (keeps your cart and orders)"
              className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-stone-700/80 bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-200 transition hover:border-orange-500/50 hover:bg-stone-800 hover:text-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 active:scale-[0.98]"
            >
              <span aria-hidden>+</span>
              <span>New Chat</span>
            </button>

            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={showProfileMenu}
                onClick={() => setShowProfileMenu((prev) => !prev)}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-stone-700/80 bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-200 transition hover:border-orange-500/50 hover:bg-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50"
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-orange-500/20 text-[10px] font-semibold text-orange-300">
                  {(user.isEvalUser ? "T" : user.email[0] ?? "U").toUpperCase()}
                </span>
                <span>{user.isEvalUser ? "Test Session" : user.email.split("@")[0]}</span>
                <span className="text-[10px] text-stone-400">
                  {showProfileMenu ? "▴" : "▾"}
                </span>
              </button>

              {showProfileMenu && (
                <div
                  role="menu"
                  className="genie-enter absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden rounded-xl border border-stone-800 bg-stone-950 p-1.5 shadow-2xl shadow-black/70"
                >
                  <div className="border-b border-stone-800/80 px-2.5 py-2">
                    <p className="truncate text-xs font-medium text-stone-100">
                      {user.isEvalUser ? "Quick test session" : user.email}
                    </p>
                    <p className="mt-0.5 truncate text-[10px] text-stone-400">
                      {user.city} · {user.diet} · ₹{user.defaultBudget}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowProfileMenu(false);
                      setShowEditProfileModal(true);
                    }}
                    className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-stone-200 transition hover:bg-stone-800 hover:text-white"
                  >
                    <span>✎</span>
                    <span>Edit Profile</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSignOut()}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-red-300 transition hover:bg-red-950/40 hover:text-red-200"
                  >
                    <span>↪</span>
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Brief success toast after saving profile */}
      {toastMessage && (
        <div
          role="status"
          className="genie-enter fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border border-emerald-500/45 bg-emerald-950/90 px-4 py-2.5 text-xs font-medium text-emerald-100 shadow-2xl shadow-black/50 backdrop-blur-sm"
        >
          <span className="text-emerald-300">✓</span>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Edit Profile modal */}
      {isAuthenticated && user && showEditProfileModal && (
        <EditProfileModal
          token={token}
          user={user}
          onClose={() => setShowEditProfileModal(false)}
          onSaved={handleProfileSaved}
          onSignOut={() => handleSignOut()}
        />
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
              key={chatSessionId}
              chatSessionId={chatSessionId}
              cartItemCount={cart?.itemCount ?? 0}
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
