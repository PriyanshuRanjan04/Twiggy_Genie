import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { User } from "@prisma/client";
import { z } from "zod";
import { trackOrderForUser } from "@/lib/commerce";
import { mcpError, mcpSuccess } from "@/mcp/tools/shared";

export const trackOrderInputSchema = z.object({
  orderId: z.string().min(1).describe("Order ID to track."),
});

export const trackOrderOutputSchema = z.object({
  orderId: z.string(),
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  nextStatus: z
    .enum([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ])
    .nullable(),
  restaurantName: z.string(),
  totalPrice: z.number(),
  elapsedSeconds: z.number(),
  estimatedMinutesRemaining: z.number(),
  isTerminal: z.boolean(),
  updatedAt: z.string(),
});

export type TrackOrderInput = z.infer<typeof trackOrderInputSchema>;

export async function runTrackOrder(user: User, input: TrackOrderInput) {
  return trackOrderForUser(user, input.orderId);
}

export function registerTrackOrderTool(server: McpServer, user: User) {
  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description:
        "Get live simulated delivery status and estimated minutes remaining for an order belonging to the authenticated user.",
      inputSchema: trackOrderInputSchema,
      outputSchema: trackOrderOutputSchema,
    },
    async (args) => {
      try {
        const result = await runTrackOrder(user, args);
        return mcpSuccess(result);
      } catch (err) {
        return mcpError(err);
      }
    },
  );
}
