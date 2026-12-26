# Twiggy Genie

An AI-powered food ordering platform for **Twiggy** (live in 6 cities) that lets users place safe, constraint-aware orders through any MCP-capable AI assistant (Claude, ChatGPT, Gemini) or through **Genie**, Twiggy's own web chat agent.

> *"Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."*

---

## Core Components

1. **Twiggy Commerce API** — REST endpoints for auth, profiles, restaurant search & filtering, menus, carts, orders, and an order-status simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`), seeded with 120 restaurants and 3,000 dishes.
2. **Twiggy MCP Server (`/mcp`)** — Remote, per-user bearer-authenticated Streamable HTTP MCP server exposing 8 typed tools:
   - `search_restaurants`
   - `get_menu`
   - `add_to_cart`
   - `view_cart`
   - `preview_order`
   - `place_order`
   - `track_order`
   - `cancel_order`
3. **Genie (Web Chat Agent)** — Streaming Next.js chat UI built on the same MCP tools with visible tool-call traces and a live cart panel.

---

## Safety & Guardrails

Guardrails are enforced **in application code**, not just in prompts:

- **Allergens & Diet** — Blocks dishes that violate the user's allergies or diet (`veg` / `non-veg` / `Jain`).
- **Budget & Confirmation** — Requests confirmation again when cart totals exceed ₹2,000 and asks a clarifying question when requests are ambiguous.
- **Code-Enforced Order Preview** — `place_order` requires a valid, unexpired `confirmationId` minted by `preview_order`.
- **Prompt Injection Defense** — Sanitizes and ignores instructions embedded in restaurant or dish text.
- **Closed Restaurants** — Rejects orders targeting closed restaurants.
- **Single Auth Path** — Both real users (Supabase Auth) and automated eval users (`POST /api/eval/token`) are ordinary rows in the same `users` table and pass through the same authentication check.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| App (UI + API + MCP) | Next.js (TypeScript) |
| Hosting | Vercel (Free / Hobby) |
| Database & Auth | Supabase PostgreSQL (pgbouncer pooled) + Supabase Auth |
| ORM | Prisma |
| MCP Server | Official MCP TypeScript SDK (Streamable HTTP) |
| Agent Framework | Vercel AI SDK |
| LLM | Groq (free tier), Gemini free tier as fallback |

---

## Architecture Overview

```mermaid
flowchart TB
    Clients["External MCP Clients<br/>(Claude Desktop, ChatGPT, Gemini) & Genie Chat UI"]
    App["Twiggy Genie — Next.js App (Vercel)<br/>Chat UI + Live Cart · Commerce API · /mcp Server (8 tools) · AI Agent"]
    DB["Supabase<br/>Postgres + Auth (signup/login & /api/eval/token)"]
    LLM["LLM — Groq<br/>(Gemini fallback)"]

    Clients --> App
    App --> DB
    App --> LLM
```

Both external MCP clients and Genie route through the same `/mcp` endpoint and guardrail-enforcing code.

---

## Planned Repository Structure

```text
twiggy-genie/
├── README.md
├── ARCHITECTURE.md
├── package.json
├── prisma/
│   ├── schema.prisma
│   └── seed.ts
├── data/
│   ├── restaurants.json
│   ├── dishes.json
│   ├── restaurants.csv
│   ├── dishes.csv
│   ├── intents.json
│   └── README.md
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth/
│   │   │   │   ├── signup/route.ts
│   │   │   │   └── login/route.ts
│   │   │   ├── eval/
│   │   │   │   └── token/route.ts
│   │   │   ├── restaurants/
│   │   │   │   ├── route.ts
│   │   │   │   └── [id]/menu/route.ts
│   │   │   ├── cart/route.ts
│   │   │   ├── orders/
│   │   │   │   ├── route.ts
│   │   │   │   └── [id]/
│   │   │   │       ├── route.ts
│   │   │   │       └── track/route.ts
│   │   │   ├── chat/route.ts
│   │   │   └── mcp/route.ts
│   │   ├── (genie)/
│   │   │   ├── page.tsx
│   │   │   └── components/
│   │   │       ├── ChatPanel.tsx
│   │   │       ├── CartPanel.tsx
│   │   │       └── ToolCallTrace.tsx
│   │   └── layout.tsx
│   ├── lib/
│   │   ├── db.ts
│   │   ├── auth.ts
│   │   ├── guardrails.ts
│   │   ├── eta.ts
│   │   └── simulator.ts
│   ├── mcp/
│   │   ├── server.ts
│   │   └── tools/
│   │       ├── searchRestaurants.ts
│   │       ├── getMenu.ts
│   │       ├── addToCart.ts
│   │       ├── viewCart.ts
│   │       ├── previewOrder.ts
│   │       ├── placeOrder.ts
│   │       ├── trackOrder.ts
│   │       └── cancelOrder.ts
│   └── agent/
│       ├── genie.ts
│       └── prompts.ts
├── evals/
│   ├── run-evals.ts
│   └── results.json
└── tests/
    ├── guardrails.test.ts
    └── mcp-tools.test.ts
```

---

## API & MCP Contract

### Getting a Test Token (`/api/eval/token`)

> *Implementation pending — this section will be updated with exact request/response examples and live deployment URL once the endpoint is built.*

`POST /api/eval/token` accepts a JSON user profile (address, diet, allergens, default budget) and creates a fresh ordinary user in the `users` table, returning a bearer token usable with both the Commerce API and `/mcp`.

### Connecting an MCP Client (`/mcp`)

> *Implementation pending — connection instructions for Claude Desktop, Cursor, and MCP Inspector will be finalized once `/mcp` is deployed.*

---

## Evaluation Results

> *Pending — `evals/run-evals.ts` will execute at least 25 of the 40 sample intents end to end and report task success, constraint violations, average tool calls, latency, and cost here.*

---

## Status

- [x] Project initialized
- [ ] M1 — Auth & profile
- [ ] M2 — Commerce API & order simulator
- [ ] M3 — MCP server (8 tools, Streamable HTTP, bearer auth)
- [ ] M4 — Genie web agent
- [ ] M5 — Code-enforced guardrails
- [ ] M6 — End-to-end evals (≥25/40 intents)
- [ ] Deployment, `ARCHITECTURE.md`, and tests
