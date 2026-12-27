import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { User } from "@prisma/client";
import { z } from "zod";
import { placeOrderForUser } from "@/lib/commerce";
import { mcpError, mcpSuccess } from "@/mcp/tools/shared";

export const placeOrderInputSchema = z.object({
  confirmationId: z
    .string()
    .min(1)
    .describe("Valid, unexpired, unused confirmationId returned by preview_order."),
});

export const placeOrderOutputSchema = z.object({
  orderId: z.string(),
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  totalPrice: z.number(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  itemCount: z.number(),
  createdAt: z.string(),
});

export type PlaceOrderInput = z.infer<typeof placeOrderInputSchema>;

export async function runPlaceOrder(user: User, input: PlaceOrderInput) {
  // Strictly one-time use + defense-in-depth allergen/diet check across the FULL cart
  const { order, progress } = await placeOrderForUser(user, input.confirmationId, {
    onReuse: "reject",
    enforceGuardrails: true,
  });

  return {
    orderId: order.id,
    status: progress.status,
    totalPrice: order.totalPrice,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurant.name,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    createdAt: order.createdAt.toISOString(),
  };
}

export function registerPlaceOrderTool(server: McpServer, user: User) {
  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place an order from the authenticated user's cart. Requires a valid, unexpired, unused confirmationId from preview_order — structurally cannot succeed without one.",
      inputSchema: placeOrderInputSchema,
      outputSchema: placeOrderOutputSchema,
    },
    async (args) => {
      try {
        const result = await runPlaceOrder(user, args);
        return mcpSuccess(result);
      } catch (err) {
        return mcpError(err);
      }
    },
  );
}
