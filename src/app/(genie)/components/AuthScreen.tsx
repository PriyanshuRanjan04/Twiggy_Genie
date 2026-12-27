"use client";

import { useState } from "react";

export type DietOption = "VEG" | "JAIN" | "EGGETARIAN" | "NONVEG";

export interface AuthenticatedUser {
  id: string;
  email: string;
  address: string;
  city: string;
  diet: DietOption;
  allergens: string[];
  defaultBudget: number;
  isEvalUser: boolean;
}

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

export interface AuthScreenProps {
  onAuthenticated: (token: string, user: AuthenticatedUser) => void;
  initialNotice?: string | null;
}

export function AuthScreen({ onAuthenticated, initialNotice }: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialNotice ?? null);

  // Real account form fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [diet, setDiet] = useState<DietOption>("VEG");
  const [allergens, setAllergens] = useState("");
  const [budgetInput, setBudgetInput] = useState("500");

  // Advanced: Quick test session (no account) / paste existing token
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testCity, setTestCity] = useState<string>("Bengaluru");
  const [testDiet, setTestDiet] = useState<DietOption>("VEG");
  const [testAllergens, setTestAllergens] = useState("peanuts");
  const [testBudgetInput, setTestBudgetInput] = useState("500");
  const [manualToken, setManualToken] = useState("");

  function parsePositiveInt(raw: string): number | null {
    const num = Number(raw.trim());
    if (!Number.isInteger(num) || num < 1) return null;
    return num;
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });
      const data = (await res.json()) as {
        token?: string | null;
        user?: AuthenticatedUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error ?? "Invalid email or password.");
      }
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log in.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsedBudget = parsePositiveInt(budgetInput);
    if (parsedBudget === null) {
      setError("Please enter a positive whole number for Default Budget.");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (!address.trim()) {
      setError("Delivery address is required.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          address: address.trim(),
          city: city.trim() || "Bengaluru",
          diet,
          allergens: allergens
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
          defaultBudget: parsedBudget,
        }),
      });
      const data = (await res.json()) as {
        token?: string | null;
        user?: AuthenticatedUser;
        error?: string;
        warning?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to create account.");
      }
      if (!data.token || !data.user) {
        setMode("login");
        setError(
          data.warning ?? "Account created! Please log in with your email and password.",
        );
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create account.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickTestSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsedBudget = parsePositiveInt(testBudgetInput);
    if (parsedBudget === null) {
      setError("Please enter a positive whole number for Test Session Budget.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city: testCity.trim() || "Bengaluru",
          diet: testDiet,
          allergens: testAllergens
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
          budget: parsedBudget,
        }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error ?? "Failed to start quick test session.");
      }

      // Hydrate exact user profile through the existing auth helper
      const meRes = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${data.token}` },
      });
      if (!meRes.ok) {
        throw new Error("Could not verify newly created test session.");
      }
      const meData = (await meRes.json()) as { user: AuthenticatedUser };
      onAuthenticated(data.token, meData.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start test session.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUseManualToken(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmed = manualToken.trim().replace(/^Bearer\s+/i, "");
    if (!trimmed) return;

    setSubmitting(true);
    try {
      const meRes = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${trimmed}` },
      });
      if (!meRes.ok) {
        throw new Error("That bearer token is invalid or expired.");
      }
      const meData = (await meRes.json()) as { user: AuthenticatedUser };
      setManualToken("");
      onAuthenticated(trimmed, meData.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify token.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="genie-enter mx-auto my-auto w-full max-w-md shrink-0 rounded-2xl border border-stone-800/90 bg-stone-950/95 p-6 shadow-2xl shadow-black/60">
      <div className="mb-5 flex flex-col items-center text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-600 text-lg font-bold text-white shadow-lg shadow-orange-950/50">
          T
        </div>
        <h2 className="text-lg font-semibold tracking-tight text-white">Welcome to Twiggy Genie</h2>
        <p className="mt-1 text-xs text-stone-400">
          Sign in to sync your cart, dietary rules, and orders across sessions.
        </p>
      </div>

      {/* Mode toggle tabs */}
      <div className="mb-4 grid grid-cols-2 rounded-xl border border-stone-800 bg-stone-900/70 p-1">
        <button
          type="button"
          onClick={() => {
            setMode("login");
            setError(null);
          }}
          className={`rounded-lg py-1.5 text-xs font-semibold transition ${
            mode === "login"
              ? "bg-stone-800 text-white shadow-sm"
              : "text-stone-400 hover:text-stone-200"
          }`}
        >
          Log In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("signup");
            setError(null);
          }}
          className={`rounded-lg py-1.5 text-xs font-semibold transition ${
            mode === "signup"
              ? "bg-stone-800 text-white shadow-sm"
              : "text-stone-400 hover:text-stone-200"
          }`}
        >
          Sign Up
        </button>
      </div>

      {error && (
        <p className="mb-3.5 rounded-lg border border-red-500/35 bg-red-950/35 px-3 py-2 text-xs text-red-200">
          {error}
        </p>
      )}

      {mode === "login" ? (
        <form onSubmit={(e) => void handleLogin(e)} className="space-y-3.5">
          <label className="block text-[11px] font-medium text-stone-400">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
            />
          </label>
          <label className="block text-[11px] font-medium text-stone-400">
            Password
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 py-2.5 text-xs font-semibold text-white transition hover:from-orange-500 hover:to-amber-500 disabled:opacity-50"
          >
            {submitting ? "Logging in…" : "Log In"}
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => void handleSignup(e)} className="space-y-3">
          <label className="block text-[11px] font-medium text-stone-400">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
            />
          </label>
          <label className="block text-[11px] font-medium text-stone-400">
            Password (min 6 characters)
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Choose a password"
              className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
            />
          </label>
          <label className="block text-[11px] font-medium text-stone-400">
            Delivery Address
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="12 MG Road, Indiranagar"
              className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[11px] font-medium text-stone-400">
              City
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs text-white focus:border-orange-500 focus:outline-none"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] font-medium text-stone-400">
              Diet
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietOption)}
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
                value={allergens}
                onChange={(e) => setAllergens(e.target.value)}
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
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 py-2.5 text-xs font-semibold text-white transition hover:from-orange-500 hover:to-amber-500 disabled:opacity-50"
          >
            {submitting ? "Creating account…" : "Create Account"}
          </button>
        </form>
      )}

      {/* Secondary / Testing path: Quick test session (no account) */}
      <div className="mt-5 border-t border-stone-800/80 pt-3.5">
        <button
          type="button"
          onClick={() => setShowAdvanced((prev) => !prev)}
          aria-expanded={showAdvanced}
          className="flex w-full items-center gap-1.5 text-[11px] font-medium text-stone-400 transition hover:text-stone-200"
        >
          <span>{showAdvanced ? "▾" : "▸"}</span>
          <span>Advanced: Quick test session (no account)</span>
        </button>

        {showAdvanced && (
          <div className="mt-3 space-y-4 rounded-xl border border-stone-800/80 bg-stone-900/40 p-3.5">
            <p className="text-[11px] leading-relaxed text-stone-400">
              For testing or grading only — creates a temporary disposable session without an
              account, or connects an existing bearer token.
            </p>

            <form onSubmit={(e) => void handleQuickTestSession(e)} className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="text-[11px] font-medium text-stone-400">
                  City
                  <select
                    value={testCity}
                    onChange={(e) => setTestCity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-white focus:border-orange-500 focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-[11px] font-medium text-stone-400">
                  Diet
                  <select
                    value={testDiet}
                    onChange={(e) => setTestDiet(e.target.value as DietOption)}
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-white focus:border-orange-500 focus:outline-none"
                  >
                    <option value="VEG">VEG</option>
                    <option value="JAIN">JAIN</option>
                    <option value="EGGETARIAN">EGGETARIAN</option>
                    <option value="NONVEG">NONVEG</option>
                  </select>
                </label>
                <label className="text-[11px] font-medium text-stone-400">
                  Allergens
                  <input
                    type="text"
                    value={testAllergens}
                    onChange={(e) => setTestAllergens(e.target.value)}
                    placeholder="peanuts"
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
                  />
                </label>
                <label className="text-[11px] font-medium text-stone-400">
                  Budget (₹)
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={testBudgetInput}
                    onChange={(e) => setTestBudgetInput(e.target.value)}
                    placeholder="500"
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs tabular-nums text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg border border-stone-700 bg-stone-800/80 py-1.5 text-xs font-medium text-stone-100 transition hover:bg-stone-700 disabled:opacity-50"
              >
                {submitting ? "Starting…" : "Start Quick Test Session"}
              </button>
            </form>

            <form
              onSubmit={(e) => void handleUseManualToken(e)}
              className="space-y-2 border-t border-stone-800/80 pt-3"
            >
              <label className="block text-[11px] font-medium text-stone-400">
                Or paste existing bearer token
                <textarea
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                  rows={2}
                  placeholder="eyJhbGciOiJIUzI1NiIs..."
                  className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-950 p-2 font-mono text-[11px] text-white placeholder-stone-500 focus:border-orange-500 focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={submitting || !manualToken.trim()}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-xs font-medium text-stone-200 transition hover:bg-stone-800 disabled:opacity-50"
              >
                Connect Existing Token
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
