import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { User } from "@prisma/client";
import { z } from "zod";
import { cancelOrderForUser } from "@/lib/commerce";
import { mcpError, mcpSuccess } from "@/mcp/tools/shared";

export const cancelOrderInputSchema = z.object({
  orderId: z.string().min(1).describe("Order ID to cancel (only allowed when PLACED or ACCEPTED)."),
});

export const cancelOrderOutputSchema = z.object({
  orderId: z.string(),
  previousStatus: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  message: z.string(),
});

export type CancelOrderInput = z.infer<typeof cancelOrderInputSchema>;

export async function runCancelOrder(user: User, input: CancelOrderInput) {
  return cancelOrderForUser(user, input.orderId);
}

export function registerCancelOrderTool(server: McpServer, user: User) {
  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description:
        "Cancel an order belonging to the authenticated user. Only allowed while order status is PLACED or ACCEPTED; rejects once PREPARING or later.",
      inputSchema: cancelOrderInputSchema,
      outputSchema: cancelOrderOutputSchema,
    },
    async (args) => {
      try {
        const result = await runCancelOrder(user, args);
        return mcpSuccess(result);
      } catch (err) {
        return mcpError(err);
      }
    },
  );
}
