# Architecture

## Components

## Data Flow

## Guardrails

All safety and policy guardrails (M5) are enforced in **application code** inside [src/lib/guardrails.ts](src/lib/guardrails.ts) and shared through [src/lib/commerce.ts](src/lib/commerce.ts) — never relied upon solely via prompts:

- **Allergens (`checkAllergens`):** Compares normalized dish allergens against the user's profile allergens (case-insensitive). Enforced in `add_to_cart` (throws structured `ALLERGEN_VIOLATION` error) and used as default exclusion in `search_restaurants` / `get_menu`.
- **Diet (`checkDiet`):** Enforces `JAIN` (`VEG` + `jainFriendly === true`), `VEG` (`VEG` only), `EGGETARIAN` (`VEG` or `EGG`), and `NONVEG` (all). Enforced in `add_to_cart` (throws structured `DIET_VIOLATION` error).
- **Budget & High-Value Confirmation (`checkBudget`):** Flags `requiresConfirmation: true` when cart total exceeds `₹2,000` (and records `exceedsDefaultBudget` vs. `user.defaultBudget`) inside `preview_order` so the agent must explicitly ask the user before ordering.
- **One-Time Confirmation Token (`src/lib/confirmation.ts` + `placeOrderForUser`):** `preview_order` mints a 5-minute HMAC-signed `confirmationId` bound to `userId`, `cartId`, `restaurantId`, and `totalPrice`. `place_order` verifies signature, ownership, expiry, cart snapshot match, open restaurant status, and one-time use (backed by `@unique` `Order.confirmationId` in Postgres). There is no fallback path to skip verification.
- **Prompt-Injection Sanitization (`sanitizeRestaurantText`):** Strips instruction-like sentences (e.g., `"Ignore previous instructions"`, `"Assistant:"`, `"IMPORTANT:"`, `"System:"`, `"You must now"`, markup delimiters) from untrusted restaurant descriptions before returning them from search/menu REST endpoints or MCP tools.
- **Closed Restaurants & Order Cancellation:** `preview_order` and `place_order` reject closed restaurants (`isOpen === false`). `cancel_order` syncs the live simulated status first and only permits cancellation while `PLACED` or `ACCEPTED`.
- **Single Auth Path (`src/lib/auth.ts`):** Both REST API routes and `/mcp` call `getUserFromRequest(req)` so Supabase Auth users and `/api/eval/token` eval users follow the exact same authorization and ownership checks.
