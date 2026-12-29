# Twiggy Genie

- **Live Demo (Vercel):** <https://twiggygenie-chi.vercel.app/>
- **Remote MCP Endpoint:** <https://twiggygenie-chi.vercel.app/mcp> *(requires `Authorization: Bearer <token>`)*
- **Eval Token Endpoint (`POST`):** <https://twiggygenie-chi.vercel.app/api/eval/token> *(send `POST` with JSON `{ diet, allergens, city, budget }`)*

## Overview

Twiggy Genie is an MCP-based food ordering platform built as a single Next.js (TypeScript) app backed by Supabase Postgres and Prisma. It exposes three surfaces that all share the same business logic (`src/lib/commerce.ts`) and code-enforced guardrails (`src/lib/guardrails.ts`):

1. **Commerce API (`/api/*`)** — REST endpoints for Supabase Auth signup/login, profile editing (`PATCH /api/users/me`), eval tokens, restaurant search, menus, carts, orders, and timestamp-based order status simulation (plus SSE live tracking at `/api/orders/[id]/stream`).
2. **Remote MCP Server (`/mcp`)** — Per-user bearer-authenticated Streamable HTTP MCP server exposing 8 typed tools for external AI assistants (Claude Desktop, Cursor, MCP Inspector).
3. **Genie Web Agent (`/`)** — Streaming chat interface built with the Vercel AI SDK (`Groq` primary `openai/gpt-oss-120b` with automatic failover to `Google Gemini Flash` `gemini-3.5-flash-lite`) that calls the exact same 8 tool implementations in-process (reusing their Zod schemas directly, no HTTP roundtrip to `/mcp`). Includes clickable restaurant/dish/cart/order cards, per-item cart removal, collapsible inline tool-call traces, and an order confirmation card updated live over SSE.

## Tech Stack

| Layer | Choice |
| --- | --- |
| App (UI + Commerce API + MCP) | Next.js 16 (TypeScript, App Router, Tailwind CSS v4) |
| Hosting | Vercel (Hobby / free tier) |
| Database & Auth | Supabase PostgreSQL (pgbouncer pooled) + Supabase Auth |
| ORM | Prisma 6 |
| MCP Server | Official MCP TypeScript SDK (`@modelcontextprotocol/sdk`, Streamable HTTP at `/mcp`) |
| Agent Framework | Vercel AI SDK (`ai`, `@ai-sdk/react`) |
| LLM | Groq (`openai/gpt-oss-120b`, configurable via `GROQ_MODEL`) + automatic Google Gemini Flash fallback (`gemini-3.5-flash-lite`) |
| Testing & Evals | Vitest (`tests/*.test.ts`) + standalone `tsx` runner (`evals/run-evals.ts`) |

## Setup

1. **Clone the repo and install dependencies:**
   ```bash
   npm install
   ```

2. **Create a Supabase project:**
   - Go to [supabase.com](https://supabase.com), create a new free-tier project, and note your database password.
   - In **Project Settings → Database**, copy the two PostgreSQL connection strings:
     - **Transaction pooler** (port `6543`, with `?pgbouncer=true`) → `DATABASE_URL`
     - **Session pooler / Direct connection** (port `5432`) → `DIRECT_URL`
   - In **Project Settings → API**, copy your project URL, anon key, and service role key.

3. **Create `.env.local`:**
   Copy `.env.example` to `.env.local` and fill in your credentials (never commit `.env.local`):
   ```env
   DATABASE_URL=
   DIRECT_URL=
   NEXT_PUBLIC_SUPABASE_URL=
   NEXT_PUBLIC_SUPABASE_ANON_KEY=
   SUPABASE_SERVICE_ROLE_KEY=
   GROQ_API_KEY=
   GROQ_MODEL=
   GEMINI_API_KEY=
   EVAL_TOKEN_SECRET=
   ```

4. **Apply database migrations:**
   ```bash
   npx prisma migrate dev
   ```
   *(If your shell doesn't auto-load `.env.local` for Prisma CLI, export the variables from `.env.local` or pass them via `dotenv` first.)*

5. **Seed the dataset (`data/restaurants.json` and `data/dishes.json`):**
   ```bash
   npx prisma db seed
   ```
   This idempotently upserts 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`).

6. **Run locally & verify tests:**
   ```bash
   npm run dev
   npx vitest run   # 4 test files, 26 tests
   ```

## Feature Status

| Requirement | Status | Notes |
| --- | --- | --- |
| **M1** Auth & profile | Done | Supabase Auth signup/login, profile edit (`PATCH /api/users/me`), per-user query isolation (`VEG`, `JAIN`, `NONVEG`, plus `EGGETARIAN`) |
| **M2** Commerce API | Done | Search filters (`cuisine`, `veg`, `maxPrice`, `minRating`, `eta`), menus, cart, closed-restaurant rejection, 5-stage timestamp simulator *(travel ETA uses Haversine when address contains `lat, lng`; skipped with note otherwise)* |
| **M3** Remote MCP server (`/mcp`) | Done | 8 Zod-typed input/output tools, bearer auth, strict one-time `confirmationId`; verified in local MCP Inspector and live remote `POST https://twiggygenie-chi.vercel.app/mcp` (`initialize` → `HTTP 200`) |
| **M4** Genie agent | Done | Natural-language ordering, upsert/`quantity: 0` multi-turn edits & spice substitutions, one clarifying question, two-step confirmation + Rule 9 expired-confirmation recovery, live Groq → Gemini failover in `/api/chat` |
| **M5** Guardrails in code | Done | Allergen canonicalization, `JAIN` separate from `VEG`, `> ₹2,000` explicit confirm, prompt-injection sanitization, enforced across both MCP tools and REST `/api/cart` + `/api/orders` |
| **M6** Evals | Done | `evals/run-evals.ts` ran **40 / 40** intents (**97.5%**, **0 violations**); note latest run predates Rule 9 and used Gemini Flash fallback after Groq hit 100 RPD |
| **G1** Streaming + tool-call trace | Done | `useChat` streaming with collapsible monospace tool-call pills |
| **G3** Live order tracking (SSE) | Done | `/api/orders/[id]/stream` pushed into inline Order Confirmation Card and Live Cart panel |
| **G2** Preference memory | Not attempted | Optional; out of scope |
| **Bonus** (voice, Hinglish, group orders, weather) | Not attempted | Optional; out of scope |

## Test Credentials

Two ways to sign in for manual testing or automated grading:

### 1. Demo Account (Real Supabase Auth)

Created through the real `POST /api/auth/signup` flow (backed by Supabase Auth + PostgreSQL):

| Field | Value |
| --- | --- |
| Email | `demo@twiggygenie.app` |
| Password | `TwiggyDemo123!` |
| City | `Bengaluru` |
| Diet | `VEG` |
| Allergens | `["peanut"]` |
| Default Budget | `₹1,000` |
| Address | `12 MG Road, Indiranagar, Bengaluru` |

### 2. Guest / Quick Test Session (No Account or Terminal Needed)

Visitors do **not** need PowerShell or a terminal to try the app as a guest:
1. Open <https://twiggygenie-chi.vercel.app/>
2. Expand **`▸ Advanced: Quick test session (no account)`**
3. Choose city, diet, allergens, and budget, then click **Start Quick Test Session** (this calls `POST /api/eval/token` automatically inside the browser).

### 3. Programmatic Eval Token (`POST /api/eval/token`)

For automated tests, MCP Inspector, or custom API requests, mint a Bearer JWT directly via `POST /api/eval/token` — see [Getting a Test Token](#getting-a-test-token) below.

## Getting a Test Token

For automated testing or MCP clients (like MCP Inspector, Claude Desktop, or Cursor), mint an eval user and signed Bearer JWT via **`POST https://twiggygenie-chi.vercel.app/api/eval/token`**. *(Note: this is a `POST`-only API endpoint — opening it directly in a browser address bar sends `GET` and will appear blank.)* Eval users are stored as ordinary rows in the same `User` table (`isEvalUser: true`, `supabaseAuthId: null`) and pass through the exact same authentication check (`getUserFromRequest`) as real Supabase Auth users.

### Option A — `curl` (macOS / Linux / Git Bash)

```bash
curl -X POST https://twiggygenie-chi.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "VEG",
    "allergens": ["peanuts"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

### Option B — Windows PowerShell (copies full untruncated token to clipboard)

```powershell
(Invoke-RestMethod -Method Post -Uri "https://twiggygenie-chi.vercel.app/api/eval/token" -ContentType "application/json" -Body '{"diet":"VEG","allergens":["peanut"],"city":"Bengaluru","budget":500}').token | Set-Clipboard
```

Then press **`Ctrl+V`** into **MCP Inspector** (`Authorization: Bearer <token>` against `https://twiggygenie-chi.vercel.app/mcp`) or into **Advanced → Or paste existing bearer token** on the web app. *(Using `| Set-Clipboard` avoids PowerShell truncating long JWTs with `...`.)*

Accepted `diet` values: `VEG`, `JAIN`, `EGGETARIAN`, `NONVEG` (case-insensitive).

### Response (`201 Created`)

```json
{
  "token": "<signed HS256 JWT>"
}
```

Use the returned token in the `Authorization` header for authenticated Commerce API routes, `/api/chat`, and the remote MCP server at `/mcp`:

```bash
curl http://localhost:3000/api/cart \
  -H "Authorization: Bearer <signed HS256 JWT>"
```

## MCP Tools

The remote Twiggy MCP server runs over **Streamable HTTP** at **`/mcp`** (rewritten to `/api/mcp`) and requires a per-user `Authorization: Bearer <token>` header (works with both Supabase Auth JWTs and `/api/eval/token` JWTs). All 8 tools have typed Zod input and output schemas and share the same underlying logic in `src/lib/commerce.ts` and `src/lib/guardrails.ts`.

| Tool | Input Shape | Output Shape |
| --- | --- | --- |
| `search_restaurants` | `{ cuisine?, veg?: "veg" \| "egg" \| "nonveg", maxPrice?, minRating?, city?, includeClosed?, excludeAllergens? }` | `{ restaurants: [{ id, name, city, cuisine, description, lat, lng, rating, openHours, isOpen, priceBand, eta, etaDetails, dishCount, matchingDishCount }], meta }` |
| `get_menu` | `{ restaurantId, vegType?: "veg" \| "egg" \| "nonveg", maxSpiceLevel?, maxPrice?, excludeAllergens? }` | `{ restaurant, dishes: [{ id, restaurantId, name, vegType, jainFriendly, spiceLevel, allergens, price, prepMinutes, rating }], meta }` |
| `add_to_cart` | `{ dishId, quantity?: number }` *(upsert: sets exact quantity; `quantity: 0` removes item; enforces allergen, diet & single-restaurant checks in code)* | `{ cartId, restaurantId, restaurant, items, itemCount, totalPrice, updatedAt }` |
| `view_cart` | `{}` | `{ cartId, restaurantId, restaurant, items, itemCount, totalPrice, updatedAt }` |
| `preview_order` | `{}` *(validates open restaurant & available dishes; flags `requiresConfirmation: true` above ₹2,000; mints 5-min `confirmationId`)* | `{ confirmationId, items, total, expiresAt, requiresConfirmation, restaurantId, restaurantName, exceedsDefaultBudget, budgetNote? }` |
| `place_order` | `{ confirmationId }` *(required, unexpired, one-time-use token from `preview_order`)* | `{ orderId, status, totalPrice, restaurantId, restaurantName, itemCount, createdAt }` |
| `track_order` | `{ orderId }` *(ownership-checked; uses live timestamp simulator)* | `{ orderId, status, nextStatus, restaurantName, totalPrice, elapsedSeconds, estimatedMinutesRemaining, isTerminal, updatedAt }` |
| `cancel_order` | `{ orderId }` *(allowed only while `PLACED` or `ACCEPTED`)* | `{ orderId, previousStatus, status, message }` |

## Evals

Executed via `EVAL_COUNT=40 npx tsx evals/run-evals.ts` against live LLM backends, real Supabase Postgres, and Phase 6 guardrails (full per-intent logs saved in `evals/results.json`).

| Metric | Value |
| --- | --- |
| Providers / Models Used | `gemini:gemini-3.5-flash-lite` (40, automatic fallback after Groq `openai/gpt-oss-120b` hit 100 RPD) |
| Intents Run | **40 / 40** |
| Completed Without Quota Wall | **40 / 40** |
| Quota Exhausted (Groq + Gemini) | **0 (none)** |
| Task Success Rate | **97.5% (39 / 40)** |
| Constraint Violations (actual) | **0 (none)** |
| Near-Misses (blocked by guardrails) | **0 (none)** |
| Average Tool Calls / Intent | **3.52** |
| Average Latency | **15,208 ms** |
| Total Estimated Cost | **$0.158071** |
| Average Cost / Intent | **$0.003952** |

*Pricing source: Google `gemini-3.5-flash-lite` — $0.30/1M input tokens, $0.03/1M cached input tokens, $2.50/1M output tokens.*

Only intent `#5` (*"order 10 paneer biryanis for the office"*) failed by returning an empty final assistant reply (no order was placed and no constraint was violated); all **39 / 40** other intents passed with **0 constraint violations**, including `#7` (rollback/idempotency fix confirmed).

> Phase 7 initially completed 21/26 due to a Groq free-tier quota limit; added a Gemini Flash fallback (`@ai-sdk/google`, `gemini-3.5-flash-lite`) with explicit `quota_exhausted` tracking, enabling all **40 / 40** intents to complete end to end.

## AI Usage Log

This project was built with substantial AI assistance under direct developer direction and review:

- **Planning & Prompting:** Claude was used to break the brief into 8 phased implementation prompts, audit requirements against the rubric, and draft review checklists.
- **Coding Agent:** Antigravity was used as the primary coding agent to scaffold the Next.js app, implement the Prisma schema, Commerce API, remote MCP server, Genie agent, guardrails, eval runner, tests, UI polish, and documentation.
- **Developer Role:** The developer directed each phase, supplied the Supabase/Groq/Gemini accounts and dataset files, ran manual MCP Inspector and browser verifications, reviewed diffs, and decided when to commit and push.

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full component diagram, request/data flow, code-enforced guardrails matrix (with concrete adversarial input → outcome examples), and known limitations.
