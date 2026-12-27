"use client";

import { useState } from "react";
import type {
  AuthenticatedUser,
  DietOption,
} from "@/app/(genie)/components/AuthScreen";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

export interface EditProfileModalProps {
  token: string;
  user: AuthenticatedUser;
  onClose: () => void;
  onSaved: (updatedUser: AuthenticatedUser) => void;
  onSignOut: () => void;
}

export function EditProfileModal({
  token,
  user,
  onClose,
  onSaved,
  onSignOut,
}: EditProfileModalProps) {
  const [address, setAddress] = useState(user.address);
  const [city, setCity] = useState(user.city);
  const [diet, setDiet] = useState<DietOption>(user.diet);
  const [allergens, setAllergens] = useState(user.allergens.join(", "));
  const [budgetInput, setBudgetInput] = useState(String(user.defaultBudget));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cityOptions = CITIES.includes(city as (typeof CITIES)[number])
    ? [...CITIES]
    : [city, ...CITIES];

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsedBudget = Number(budgetInput.trim());
    if (!Number.isInteger(parsedBudget) || parsedBudget < 1) {
      setError("Please enter a positive whole number for Default Budget.");
      return;
    }

    if (!address.trim()) {
      setError("Delivery address cannot be empty.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/users/me", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          address: address.trim(),
          city: city.trim() || user.city,
          diet,
          allergens: allergens
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
          defaultBudget: parsedBudget,
        }),
      });

      const data = (await res.json()) as {
        user?: AuthenticatedUser;
        error?: string;
      };

      if (!res.ok || !data.user) {
        throw new Error(data.error ?? "Failed to save profile changes.");
      }

      onSaved(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile changes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-profile-modal-title"
        className="genie-enter my-auto w-full max-w-md shrink-0 space-y-4 rounded-2xl border border-stone-800 bg-stone-950 p-5 shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2
                id="edit-profile-modal-title"
                className="text-sm font-semibold tracking-tight text-white"
              >
                Edit Profile
              </h2>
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
            <p className="mt-0.5 text-xs text-stone-400">
              {user.isEvalUser ? "Changes apply immediately to your session." : user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit profile dialog"
            className="cursor-pointer rounded-lg px-2 py-1 text-sm text-stone-400 transition hover:bg-stone-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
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
                {cityOptions.map((c) => (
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

          {error && (
            <p className="rounded-lg border border-red-500/35 bg-red-950/35 px-3 py-2 text-xs text-red-200">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 cursor-pointer rounded-xl border border-stone-700 bg-stone-900 py-2 text-xs font-medium text-stone-200 transition hover:bg-stone-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 cursor-pointer rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 py-2 text-xs font-semibold text-white transition hover:from-orange-500 hover:to-amber-500 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </form>

        <div className="border-t border-stone-800/80 pt-3">
          <button
            type="button"
            onClick={onSignOut}
            className="w-full cursor-pointer rounded-xl border border-red-500/35 bg-red-950/25 py-2 text-xs font-semibold text-red-200 transition hover:border-red-500/60 hover:bg-red-950/45"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
