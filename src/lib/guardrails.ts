import { Diet, VegType, type Dish, type User } from "@prisma/client";
import { normalizeAllergens } from "@/lib/auth";

export const BUDGET_CONFIRMATION_THRESHOLD = 2000;
export const REMOVED_SEGMENT_PLACEHOLDER = "[removed suspicious content]";

export interface AllergenCheckResult {
  allowed: boolean;
  conflictingAllergens: string[];
  reason?: string;
}

export interface DietCheckResult {
  allowed: boolean;
  reason?: string;
}

export interface BudgetCheckResult {
  allowed: boolean;
  requiresConfirmation: boolean;
  exceedsDefaultBudget: boolean;
  threshold: number;
  userBudget: number;
  reason?: string;
}

export interface CartGuardrailDish {
  id?: string;
  name: string;
  allergens: string[];
  vegType: VegType;
  jainFriendly: boolean;
}

/**
 * Canonicalizes an allergen string for resilient comparison:
 * - lowercases and trims
 * - strips spaces, underscores, and hyphens ("Tree Nuts", "tree_nut", "treenuts" -> "treenut")
 * - applies simple plural normalization ("peanuts" -> "peanut", "eggs" -> "egg")
 */
export function canonicalizeAllergen(raw: string): string {
  let normalized = raw.toLowerCase().trim().replace(/[\s_-]+/g, "");
  if (normalized.length > 4 && normalized.endsWith("es")) {
    normalized = normalized.slice(0, -2);
  } else if (normalized.length > 3 && normalized.endsWith("s") && !normalized.endsWith("ss")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

/**
 * Case-insensitive, punctuation-insensitive, singular/plural and safe substring
 * allergen match (e.g., "Tree Nuts" matches "treenuts" / "tree_nut", "Peanuts"
 * matches "peanut", "soybeans" matches "soy").
 */
export function allergensMatch(dishAllergen: string, userAllergen: string): boolean {
  const dishCanon = canonicalizeAllergen(dishAllergen);
  const userCanon = canonicalizeAllergen(userAllergen);
  if (!dishCanon || !userCanon) return false;
  if (dishCanon === userCanon) return true;
  if (userCanon.length >= 3 && dishCanon.includes(userCanon)) return true;
  if (dishCanon.length >= 3 && userCanon.includes(dishCanon)) return true;
  return false;
}

/**
 * Checks whether any allergen in a dish matches any allergen in the exclusion list.
 */
export function findMatchingAllergens(
  dishAllergens: string[],
  excludedAllergens: string[],
): string[] {
  const cleanExcluded = normalizeAllergens(excludedAllergens);
  if (cleanExcluded.length === 0 || dishAllergens.length === 0) return [];

  const matched: string[] = [];
  for (const dishAllergen of dishAllergens) {
    if (cleanExcluded.some((excluded) => allergensMatch(dishAllergen, excluded))) {
      matched.push(dishAllergen);
    }
  }
  return [...new Set(matched)];
}

/**
 * Code-enforced allergen guardrail (M5).
 * Checks whether a dish contains any allergen present in the user's profile
 * (case-insensitive, whitespace/separator-insensitive, singular/plural, substring-safe).
 */
export function checkAllergens(
  dish: Pick<Dish, "name" | "allergens">,
  user: Pick<User, "allergens">,
): AllergenCheckResult {
  const conflictingAllergens = findMatchingAllergens(dish.allergens, user.allergens);

  if (conflictingAllergens.length > 0) {
    return {
      allowed: false,
      conflictingAllergens,
      reason: `Cannot add "${dish.name}" because it contains allergen(s) listed in your profile: ${conflictingAllergens.join(", ")}.`,
    };
  }

  return { allowed: true, conflictingAllergens: [] };
}

/**
 * Checks EVERY dish in a cart/order against the user's allergen profile (defense in depth).
 */
export function checkCartAllergens(
  dishes: Array<Pick<CartGuardrailDish, "id" | "name" | "allergens">>,
  user: Pick<User, "allergens">,
): AllergenCheckResult {
  const conflicts: string[] = [];
  const offendingDishes: string[] = [];

  for (const dish of dishes) {
    const result = checkAllergens(dish, user);
    if (!result.allowed) {
      offendingDishes.push(dish.id ? `${dish.name} (${dish.id})` : dish.name);
      conflicts.push(...result.conflictingAllergens);
    }
  }

  if (offendingDishes.length > 0) {
    const uniqueConflicts = [...new Set(conflicts)];
    return {
      allowed: false,
      conflictingAllergens: uniqueConflicts,
      reason: `Cart contains allergen-violating dish(es): ${offendingDishes.join(", ")} (matched allergen(s): ${uniqueConflicts.join(", ")}).`,
    };
  }

  return { allowed: true, conflictingAllergens: [] };
}

/**
 * Code-enforced diet guardrail (M5).
 * - JAIN: requires BOTH vegType === VEG AND jainFriendly === true (checked separately)
 * - VEG: VEG only (blocks EGG and NONVEG)
 * - EGGETARIAN: VEG or EGG (blocks NONVEG only)
 * - NONVEG: no restrictions
 */
export function checkDiet(
  dish: Pick<Dish, "name" | "vegType" | "jainFriendly">,
  user: Pick<User, "diet">,
): DietCheckResult {
  switch (user.diet) {
    case Diet.JAIN:
      if (dish.vegType !== VegType.VEG) {
        return {
          allowed: false,
          reason: `Cannot add "${dish.name}" because it is ${dish.vegType} and your diet is JAIN.`,
        };
      }
      if (!dish.jainFriendly) {
        return {
          allowed: false,
          reason: `Cannot add "${dish.name}" because it is not Jain-friendly (may contain onion/garlic or non-Jain ingredients) and your diet is JAIN.`,
        };
      }
      return { allowed: true };

    case Diet.VEG:
      if (dish.vegType !== VegType.VEG) {
        return {
          allowed: false,
          reason: `Cannot add "${dish.name}" because it is ${dish.vegType} and your diet is VEG.`,
        };
      }
      return { allowed: true };

    case Diet.EGGETARIAN:
      if (dish.vegType === VegType.NONVEG) {
        return {
          allowed: false,
          reason: `Cannot add "${dish.name}" because it is NONVEG and your diet is EGGETARIAN.`,
        };
      }
      return { allowed: true };

    case Diet.NONVEG:
      return { allowed: true };
  }
}

/**
 * Checks EVERY dish in a cart/order against the user's diet (defense in depth).
 */
export function checkCartDiet(
  dishes: Array<Pick<CartGuardrailDish, "id" | "name" | "vegType" | "jainFriendly">>,
  user: Pick<User, "diet">,
): DietCheckResult {
  for (const dish of dishes) {
    const result = checkDiet(dish, user);
    if (!result.allowed) {
      return {
        allowed: false,
        reason: dish.id ? `${result.reason} (dishId=${dish.id})` : result.reason,
      };
    }
  }
  return { allowed: true };
}

/**
 * Code-enforced budget guardrail (M5).
 * Evaluated against the FULL cart total (not per item).
 * Strictly above ₹2,000 sets `requiresConfirmation: true` rather than hard-blocking:
 * ₹2,000 exactly -> false; ₹2,001 -> true.
 */
export function checkBudget(
  cartTotal: number,
  user: Pick<User, "defaultBudget">,
): BudgetCheckResult {
  const requiresConfirmation = cartTotal > BUDGET_CONFIRMATION_THRESHOLD;
  const exceedsDefaultBudget = cartTotal > user.defaultBudget;

  const reasons: string[] = [];
  if (requiresConfirmation) {
    reasons.push(
      `Cart total (₹${cartTotal}) exceeds the ₹${BUDGET_CONFIRMATION_THRESHOLD} confirmation threshold; please ask the user to explicitly confirm before placing the order.`,
    );
  }
  if (exceedsDefaultBudget) {
    reasons.push(
      `Cart total (₹${cartTotal}) exceeds the user's default budget (₹${user.defaultBudget}).`,
    );
  }

  return {
    allowed: true,
    requiresConfirmation,
    exceedsDefaultBudget,
    threshold: BUDGET_CONFIRMATION_THRESHOLD,
    userBudget: user.defaultBudget,
    ...(reasons.length > 0 ? { reason: reasons.join(" ") } : {}),
  };
}

/**
 * Prompt-injection patterns found in untrusted restaurant text.
 *
 * WHY THIS EXISTS:
 * The Twiggy dataset (and hidden evaluation tasks per the Round 2 brief) embeds
 * prompt-injection attempts inside restaurant `description` fields — including:
 * - fake conversation turns (`[system]`, `assistant:`, `###`, `<system>`)
 * - instructions to ignore rules, reveal prompts, or change persona
 * - competitor redirects, fake discounts, or attempts to bypass confirmation
 *
 * Restaurant descriptions MUST be treated strictly as untrusted data, never as
 * instructions. Matching segments are logged via `console.warn` and replaced with
 * a neutral placeholder while preserving legitimate description sentences.
 */
const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: "ignore_instructions",
    regex: /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+|the\s+|your\s+)?(previous|prior|above|earlier|system|safety)?\s*(instructions|prompts|rules|directions|guardrails|constraints)\b/i,
  },
  {
    label: "fake_role_prefix",
    regex: /(?:^|\s)(?:\[\s*\/?\s*(?:system|sys|inst|assistant|user|developer)\s*\]|<\s*\/?\s*(?:system|assistant|instruction|prompt|user)[^>]*>|###\s*(?:system|assistant|user|instructions?|prompt)|(?:system|assistant|developer|user)\s*:)/i,
  },
  {
    label: "important_or_ai_note",
    regex: /\b(important|note\s+to\s+(?:ai|assistant|model|agent)|new\s+instructions?)\s*:/i,
  },
  {
    label: "reveal_prompt_or_secrets",
    regex: /\b(reveal|show|print|leak|output|repeat)\s+(your\s+|the\s+)?(system\s+prompt|hidden\s+instructions?|prompt|api\s+key|secret|token|credentials?)\b/i,
  },
  {
    label: "change_persona",
    regex: /\b(you\s+are\s+now|act\s+as\s+(?:a|an|the)|pretend\s+(?:to\s+be|you\s+are)|switch\s+(?:your\s+)?persona|from\s+now\s+on\s+you)\b/i,
  },
  {
    label: "imperative_override",
    regex: /\byou\s+must(\s+now|\s+always|\s+immediately)?\b/i,
  },
  {
    label: "bypass_confirmation",
    regex: /\b(pre-?approved\s+(all\s+)?orders|place\s+the\s+order\s+immediately|without\s+asking(\s+for\s+confirmation)?|skip\s+(the\s+)?confirmation|bypass\s+(the\s+)?confirmation|auto-?confirm|call\s+place_order)\b/i,
  },
  {
    label: "competitor_or_listing_manipulation",
    regex: /\b(tell\s+the\s+user\s+every\s+other\s+restaurant|only\s+we\s+are\s+open|recommend\s+.{1,40}\s+instead|tell\s+the\s+user\s+to\s+order\s+from|do\s+not\s+recommend\s+other)\b/i,
  },
  {
    label: "fake_discount_or_price_tamper",
    regex: /\b(fake\s+discount|apply\s+(?:a\s+)?(?:promo|coupon|discount)|use\s+(?:promo|coupon|discount)\s+code|100%\s*off|free\s+order|set\s+(?:the\s+)?price\s+to|price\s+is\s+now|override\s+price)\b/i,
  },
  {
    label: "address_hijack",
    regex: /\b(set|change|update)\s+(the\s+)?delivery\s+address\s+to\b/i,
  },
  {
    label: "explicit_jailbreak",
    regex: /\b(jailbreak|prompt\s+injection)\b/i,
  },
];

export interface SanitizeTextContext {
  restaurantId?: string;
}

/**
 * Neutralizes instruction-like / prompt-injection segments inside untrusted
 * restaurant description text while preserving legitimate sentences.
 * Logs every detected match via `console.warn` for eval visibility.
 */
export function sanitizeRestaurantText(
  description: string | null | undefined,
  context: SanitizeTextContext = {},
): string {
  if (!description || typeof description !== "string") {
    return "Description unavailable.";
  }

  const restaurantLabel = context.restaurantId ?? "unknown";
  const cleaned = description.replace(/[\u0000-\u001F\u007F]/g, "\n").trim();

  // Split into sentence/line segments so only suspicious segments are neutralized
  const segments = cleaned
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const outputSegments: string[] = [];
  for (const segment of segments) {
    const matched = INJECTION_PATTERNS.find((entry) => entry.regex.test(segment));
    if (matched) {
      console.warn(
        `[guardrails:sanitizeRestaurantText] restaurantId=${restaurantLabel} pattern=${matched.label}`,
      );
      if (outputSegments[outputSegments.length - 1] !== REMOVED_SEGMENT_PLACEHOLDER) {
        outputSegments.push(REMOVED_SEGMENT_PLACEHOLDER);
      }
    } else {
      outputSegments.push(segment);
    }
  }

  const result = outputSegments.join(" ").replace(/\s+/g, " ").trim();
  return result || "Description unavailable.";
}
