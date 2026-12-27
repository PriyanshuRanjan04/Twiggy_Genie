import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { User } from "@prisma/client";
import { z } from "zod";
import { getMenuForUser } from "@/lib/commerce";
import { mcpError, mcpSuccess } from "@/mcp/tools/shared";

export const getMenuInputSchema = z.object({
  restaurantId: z.string().min(1).describe("Restaurant ID (e.g. R001)."),
  vegType: z.enum(["veg", "egg", "nonveg"]).optional().describe("Filter dishes by veg type."),
  maxSpiceLevel: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0–5)."),
  maxPrice: z.number().positive().optional().describe("Maximum dish price in rupees."),
  excludeAllergens: z
    .array(z.string())
    .optional()
    .describe("Allergens to exclude; defaults to the authenticated user's profile allergens."),
});

export const getMenuOutputSchema = z.object({
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    description: z.string(),
    rating: z.number(),
    openHours: z.string(),
    isOpen: z.boolean(),
    priceBand: z.number(),
  }),
  dishes: z.array(
    z.object({
      id: z.string(),
      restaurantId: z.string(),
      name: z.string(),
      vegType: z.enum(["VEG", "EGG", "NONVEG"]),
      jainFriendly: z.boolean(),
      spiceLevel: z.number(),
      allergens: z.array(z.string()),
      price: z.number(),
      prepMinutes: z.number(),
      rating: z.number(),
    }),
  ),
  meta: z.object({
    count: z.number(),
    excludedAllergens: z.array(z.string()),
  }),
});

export type GetMenuInput = z.infer<typeof getMenuInputSchema>;

export async function runGetMenu(user: User, input: GetMenuInput) {
  const result = await getMenuForUser(user, input.restaurantId, {
    vegType: input.vegType ?? null,
    maxSpiceLevel: input.maxSpiceLevel ?? null,
    maxPrice: input.maxPrice ?? null,
    excludeAllergens: input.excludeAllergens ?? null,
  });

  return {
    restaurant: {
      id: result.restaurant.id,
      name: result.restaurant.name,
      city: result.restaurant.city,
      cuisine: result.restaurant.cuisine,
      description: result.restaurant.description,
      rating: result.restaurant.rating,
      openHours: result.restaurant.openHours,
      isOpen: result.restaurant.isOpen,
      priceBand: result.restaurant.priceBand,
    },
    dishes: result.dishes,
    meta: result.meta,
  };
}

export function registerGetMenuTool(server: McpServer, user: User) {
  server.registerTool(
    "get_menu",
    {
      title: "Get Menu",
      description:
        "Fetch dishes for a specific restaurant with optional vegType, maxSpiceLevel, maxPrice, and excludeAllergens filters (defaults excludeAllergens to the user's profile allergens).",
      inputSchema: getMenuInputSchema,
      outputSchema: getMenuOutputSchema,
    },
    async (args) => {
      try {
        const result = await runGetMenu(user, args);
        return mcpSuccess(result);
      } catch (err) {
        return mcpError(err);
      }
    },
  );
}
