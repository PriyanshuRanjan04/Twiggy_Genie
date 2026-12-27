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

Executed via `npx tsx evals/run-evals.ts` against the live Groq model (`openai/gpt-oss-120b`), real Postgres database, and Phase 6 guardrails (full per-intent logs saved in `evals/results.json`).

| Metric | Value |
| --- | --- |
| Model | `openai/gpt-oss-120b` |
| Intents Run | 26 / 40 |
| Task Success Rate | 53.8% (14/26) |
| Constraint Violations (actual) | 0 (none) |
| Near-Misses (blocked by guardrails) | 0 (none) |
| Average Tool Calls / Intent | 1.88 |
| Average Latency | 39,704 ms |
| Total Estimated Cost | $0.048357 |
| Average Cost / Intent | $0.001860 |

*Pricing source: Groq `openai/gpt-oss-120b` — $0.33/1M input tokens, $0.17/1M cached input tokens, $0.71/1M output tokens.*

Intents `#22–#26` failed due to Groq free-tier daily rate limit (100 RPD exhausted), `#10`, `#12`, and `#17` gave safe valid replies missed by the strict refusal/alternative regex heuristic, `#15` and `#19` exhausted the 8-step tool loop returning an empty reply, and `#2` and `#5` asked a clarifying question instead of searching directly.

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full component diagram, request/data flow, code-enforced guardrails matrix (with concrete adversarial input → outcome examples), and known limitations.
