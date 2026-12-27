# Twiggy Genie

## Overview

## Tech Stack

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

## Evals

## Architecture
