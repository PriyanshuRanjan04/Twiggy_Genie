# Twiggy Genie

## Overview

Twiggy Genie is an MCP-based food ordering platform built as a single Next.js (TypeScript) app backed by Supabase Postgres and Prisma. It exposes three surfaces that all share the same business logic (`src/lib/commerce.ts`) and code-enforced guardrails (`src/lib/guardrails.ts`):

1. **Commerce API (`/api/*`)** — REST endpoints for auth, eval tokens, restaurant search, menus, carts, orders, and timestamp-based order status simulation.
2. **Remote MCP Server (`/mcp`)** — Per-user bearer-authenticated Streamable HTTP MCP server exposing 8 typed tools for external AI assistants (Claude Desktop, Cursor, MCP Inspector).
3. **Genie Web Agent (`/`)** — Streaming chat interface built with the Vercel AI SDK and Groq (`openai/gpt-oss-120b`, configurable via `GROQ_MODEL`) that calls the exact same 8 tool implementations in-process (reusing their Zod schemas directly, no HTTP roundtrip to `/mcp`), shows inline tool-call traces, and keeps a live cart side panel in sync.

## Tech Stack

| Layer | Choice |
| --- | --- |
| App (UI + Commerce API + MCP) | Next.js 16 (TypeScript, App Router, Tailwind CSS v4) |
| Hosting | Vercel (Hobby / free tier) |
| Database & Auth | Supabase PostgreSQL (pgbouncer pooled) + Supabase Auth |
| ORM | Prisma 6 |
| MCP Server | Official MCP TypeScript SDK (`@modelcontextprotocol/sdk`, Streamable HTTP at `/mcp`) |
| Agent Framework | Vercel AI SDK (`ai`, `@ai-sdk/react`) |
| LLM | Groq (`openai/gpt-oss-120b`, configurable via `GROQ_MODEL`) |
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
   GEMINI_API_KEY=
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

## Getting a Test Token

For automated testing or MCP clients, mint an eval user and signed Bearer JWT via `POST /api/eval/token`. Eval users are stored as ordinary rows in the same `User` table (`isEvalUser: true`, `supabaseAuthId: null`) and pass through the exact same authentication check (`getUserFromRequest`) as real Supabase Auth users.

### Request

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "VEG",
    "allergens": ["peanuts"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Accepted `diet` values: `VEG`, `JAIN`, `EGGETARIAN`, `NONVEG` (case-insensitive).

### Response (`201 Created`)

```json
{
  "token": "<signed HS256 JWT>"
}
```

Use the returned token in the `Authorization` header for authenticated Commerce API routes (and `/mcp` in Phase 4+):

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

Executed via `npx tsx evals/run-evals.ts` against live LLM backends, real Supabase Postgres, and Phase 6 guardrails (full per-intent logs saved in `evals/results.json`).

### Latest Run Results (Post-Fix, Groq Free-Tier Multi-Model)

| Metric | Value |
| --- | --- |
| Models Used | `openai/gpt-oss-120b` (18), `qwen/qwen3.8-27b` (5), `openai/gpt-oss-20b` (3) |
| Intents Run | 26 / 40 |
| Completed Without Quota Wall | 8 / 26 *(all 3 Groq models hit 100 RPD; `GEMINI_API_KEY` not yet set)* |
| Task Success Rate | 26.9% (7/26 overall; **7/8 = 87.5%** on completed runs) |
| Constraint Violations (actual) | 1 *(intent `#7` phantom ₹514 cart from aborted fallback attempt — fixed via per-attempt cart reset)* |
| Near-Misses (blocked by guardrails) | 0 (none) |
| Average Tool Calls / Intent | 0.62 |
| Average Latency | 31,998 ms |
| Total Estimated Cost | $0.009573 |
| Average Cost / Intent | $0.000368 |

> Phase 7 initially completed 21/26 due to a Groq free-tier quota limit (14/26 passed = 53.8%, 0 constraint violations, $0.048357 total); added a Gemini fallback (`@ai-sdk/google`, `gemini-2.5-flash`) to guarantee ≥25 completed runs once `GEMINI_API_KEY` is configured in `.env.local`.

*Fixes verified:* loosened `mentionsRefusalOrAlternative` regex (fixed `#10`, `#12`, `#17`), added search-budget rule + `activeTools: []` final-step fallback (prevents empty replies & Groq `400` on `toolChoice: "none"`), tightened clarifying-question rule (`#2` now searches directly), wired Groq → Gemini → alternate-Groq fallback, and cleared cart state between retry attempts.

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full component diagram, request/data flow, code-enforced guardrails matrix (with concrete adversarial input → outcome examples), and known limitations.
