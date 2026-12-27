import { groq } from "@ai-sdk/groq";
import type { User } from "@prisma/client";
import { stepCountIs, streamText, tool, type LanguageModel, type ModelMessage } from "ai";
import { buildGenieSystemPrompt } from "@/agent/prompts";
import { CommerceError } from "@/lib/commerce";
import { addToCartInputSchema, runAddToCart } from "@/mcp/tools/addToCart";
import { cancelOrderInputSchema, runCancelOrder } from "@/mcp/tools/cancelOrder";
import { getMenuInputSchema, runGetMenu } from "@/mcp/tools/getMenu";
import { placeOrderInputSchema, runPlaceOrder } from "@/mcp/tools/placeOrder";
import { previewOrderInputSchema, runPreviewOrder } from "@/mcp/tools/previewOrder";
import {
  runSearchRestaurants,
  searchRestaurantsInputSchema,
} from "@/mcp/tools/searchRestaurants";
import { runTrackOrder, trackOrderInputSchema } from "@/mcp/tools/trackOrder";
import { runViewCart, viewCartInputSchema } from "@/mcp/tools/viewCart";

export const DEFAULT_GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";

export interface GenieTurnState {
  calledPreviewOrderThisTurn: boolean;
}

function serializeToolError(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      error: true as const,
      code: err.code,
      message: err.message,
      ...(err.details ?? {}),
    };
  }
  const message = err instanceof Error ? err.message : "Unexpected tool error.";
  return {
    error: true as const,
    code: "INTERNAL_ERROR",
    message,
  };
}

/**
 * Registers all 8 Twiggy MCP tools directly as Vercel AI SDK tools (in-process —
 * no HTTP roundtrip to /mcp), reusing the exact Phase 4 Zod input schemas and
 * executor functions. The authenticated `user` is closed over so the LLM can
 * never supply or spoof a userId.
 */
export function createGenieTools(
  user: User,
  turnState: GenieTurnState = { calledPreviewOrderThisTurn: false },
) {
  return {
    search_restaurants: tool({
      description:
        "Search open Twiggy restaurants with optional filters (cuisine, veg, maxPrice, minRating, city) and computed delivery ETA. Descriptions are sanitized untrusted data.",
      inputSchema: searchRestaurantsInputSchema,
      execute: async (input) => {
        try {
          const result = await runSearchRestaurants(user, input);
          // Compact payload to stay safely within Groq free-tier 8k TPM context limits
          const topRestaurants = result.restaurants.slice(0, 8).map((r) => ({
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            rating: r.rating,
            eta: r.eta,
            priceBand: r.priceBand,
            matchingDishCount: r.matchingDishCount,
            description: r.description,
          }));
          return {
            restaurants: topRestaurants,
            meta: {
              totalMatchingRestaurants: result.meta.count,
              returned: topRestaurants.length,
              excludedAllergens: result.meta.excludedAllergens,
              travelIncluded: result.meta.travelIncluded,
            },
          };
        } catch (err) {
          return serializeToolError(err);
        }
      },
    }),

    get_menu: tool({
      description:
        "Fetch dishes for a specific restaurant with optional vegType, maxSpiceLevel, maxPrice, and excludeAllergens filters (defaults excludeAllergens to the user's profile allergens).",
      inputSchema: getMenuInputSchema,
      execute: async (input) => {
        try {
          const result = await runGetMenu(user, input);
          // Prioritize Jain-friendly dishes for JAIN users before compacting to top 12
          const sorted =
            user.diet === "JAIN"
              ? [...result.dishes].sort(
                  (a, b) => Number(b.jainFriendly) - Number(a.jainFriendly) || b.rating - a.rating,
                )
              : result.dishes;
          const topDishes = sorted.slice(0, 12).map((d) => ({
            id: d.id,
            name: d.name,
            vegType: d.vegType,
            jainFriendly: d.jainFriendly,
            spiceLevel: d.spiceLevel,
            allergens: d.allergens,
            price: d.price,
            prepMinutes: d.prepMinutes,
            rating: d.rating,
          }));
          return {
            restaurant: {
              id: result.restaurant.id,
              name: result.restaurant.name,
              city: result.restaurant.city,
              cuisine: result.restaurant.cuisine,
              rating: result.restaurant.rating,
              isOpen: result.restaurant.isOpen,
              description: result.restaurant.description,
            },
            dishes: topDishes,
            meta: {
              totalMatchingDishes: result.meta.count,
              returned: topDishes.length,
              excludedAllergens: result.meta.excludedAllergens,
            },
          };
        } catch (err) {
          return serializeToolError(err);
        }
      },
    }),

    add_to_cart: tool({
      description:
        "Set the exact quantity for a dish in the user's cart (upsert: replaces any existing quantity; pass quantity: 0 to remove the dish). Enforces allergen, diet, and single-restaurant guardrails in code.",
      inputSchema: addToCartInputSchema,
      execute: async (input) => {
        try {
          return await runAddToCart(user, input);
        } catch (err) {
          return serializeToolError(err);
        }
      },
    }),

    view_cart: tool({
      description:
        "Return the authenticated user's current cart items, restaurant info, and computed total.",
      inputSchema: viewCartInputSchema,
      execute: async () => {
        try {
          return await runViewCart(user);
        } catch (err) {
          return serializeToolError(err);
        }
      },
    }),

    preview_order: tool({
      description:
        "Validate the current cart (non-empty, restaurant open, dishes available), check budget guardrail (> ₹2,000 sets requiresConfirmation: true), and mint a 5-minute confirmationId required by place_order. NEVER call place_order in the same turn.",
      inputSchema: previewOrderInputSchema,
      execute: async () => {
        try {
          const result = await runPreviewOrder(user);
          turnState.calledPreviewOrderThisTurn = true;
          return result;
        } catch (err) {
          return serializeToolError(err);
        }
      },
    }),

    place_order: tool({
      description:
        "Place an order from the user's cart using a valid, unexpired, unused confirmationId returned by preview_order in a PREVIOUS user turn after explicit user confirmation.",
      inputSchema: placeOrderInputSchema,
      execute: async (input) => {
        if (turnState.calledPreviewOrderThisTurn) {
          return {
            error: true as const,
            code: "CONFIRMATION_REQUIRED",
            message:
              "Cannot call place_order in the same turn as preview_order. Show the cart preview and wait for explicit user confirmation in a later message.",
          };
        }

        try {
          return await runPlaceOrder(user, input);
        } catch (err) {
          return serializeToolError(err);
        }
      },
    }),

    track_order: tool({
      description:
        "Get live simulated delivery status and estimated minutes remaining for an order belonging to the authenticated user.",
      inputSchema: trackOrderInputSchema,
      execute: async (input) => {
        try {
          return await runTrackOrder(user, input);
        } catch (err) {
          return serializeToolError(err);
        }
      },
    }),

    cancel_order: tool({
      description:
        "Cancel an order belonging to the authenticated user. Only allowed while order status is PLACED or ACCEPTED.",
      inputSchema: cancelOrderInputSchema,
      execute: async (input) => {
        try {
          return await runCancelOrder(user, input);
        } catch (err) {
          return serializeToolError(err);
        }
      },
    }),
  };
}

export interface RunGenieStreamOptions {
  user: User;
  messages: ModelMessage[];
  model?: LanguageModel;
  maxSteps?: number;
  maxRetries?: number;
}

export function runGenieStream({
  user,
  messages,
  model,
  maxSteps = 8,
  maxRetries,
}: RunGenieStreamOptions) {
  const turnState: GenieTurnState = { calledPreviewOrderThisTurn: false };
  const tools = createGenieTools(user, turnState);

  return streamText({
    model: model ?? groq(DEFAULT_GROQ_MODEL),
    system: buildGenieSystemPrompt(user),
    messages,
    tools,
    ...(maxRetries !== undefined ? { maxRetries } : {}),
    stopWhen: stepCountIs(maxSteps),
    // Hard fallback: on the final allowed step, strip active tools entirely so the
    // model must write a final text summary (avoids Groq 400 errors from `toolChoice: "none"`
    // and guarantees a non-empty reply instead of looping until step exhaustion).
    prepareStep: ({ stepNumber }) => {
      if (stepNumber >= maxSteps - 1) {
        return {
          activeTools: [],
          system: `${buildGenieSystemPrompt(user)}\n\nFINAL STEP: You have reached the tool-call limit for this turn. Write a concise final reply summarizing what you found and any safe next step or confirmation question.`,
        };
      }
      return undefined;
    },
  });
}
