import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { User } from "@prisma/client";
import { z } from "zod";
import { addDishToCartForUser } from "@/lib/commerce";
import { mcpError, mcpSuccess } from "@/mcp/tools/shared";

export const cartItemOutputSchema = z.object({
  id: z.string(),
  dishId: z.string(),
  name: z.string(),
  price: z.number(),
  quantity: z.number(),
  lineTotal: z.number(),
  vegType: z.enum(["VEG", "EGG", "NONVEG"]),
  allergens: z.array(z.string()),
  prepMinutes: z.number(),
  restaurantId: z.string(),
});

export const cartOutputSchema = z.object({
  cartId: z.string().nullable(),
  restaurantId: z.string().nullable(),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      isOpen: z.boolean(),
    })
    .nullable(),
  items: z.array(cartItemOutputSchema),
  itemCount: z.number(),
  totalPrice: z.number(),
  updatedAt: z.string().nullable(),
});

export const addToCartInputSchema = z.object({
  dishId: z.string().min(1).describe("Dish ID to add, update, or remove (e.g. D0001)."),
  quantity: z
    .number()
    .int()
    .min(0)
    .default(1)
    .describe("Exact quantity to set for this dish (replaces existing quantity). Pass 0 to remove the dish from the cart."),
});

export const addToCartOutputSchema = cartOutputSchema;

export type AddToCartInput = z.infer<typeof addToCartInputSchema>;

export async function runAddToCart(user: User, input: AddToCartInput) {
  // Upsert semantics: sets exact quantity; quantity 0 removes the dish.
  // Enforce allergen and diet guardrails in code (M5) for positive quantities.
  return addDishToCartForUser(user, input.dishId, input.quantity ?? 1, {
    enforceGuardrails: true,
  });
}

export function registerAddToCartTool(server: McpServer, user: User) {
  server.registerTool(
    "add_to_cart",
    {
      title: "Add to Cart",
      description:
        "Set the quantity for a dish in the user's cart (upsert: replaces any existing quantity; pass quantity: 0 to remove the dish). Enforces allergen, diet, and single-restaurant guardrails in code and returns a structured error if violated.",
      inputSchema: addToCartInputSchema,
      outputSchema: addToCartOutputSchema,
    },
    async (args) => {
      try {
        const result = await runAddToCart(user, args);
        return mcpSuccess(result);
      } catch (err) {
        return mcpError(err);
      }
    },
  );
}
