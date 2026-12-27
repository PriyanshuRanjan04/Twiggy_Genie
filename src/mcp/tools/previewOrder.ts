import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { User } from "@prisma/client";
import { z } from "zod";
import { previewOrderForUser } from "@/lib/commerce";
import { cartItemOutputSchema } from "@/mcp/tools/addToCart";
import { mcpError, mcpSuccess } from "@/mcp/tools/shared";

export const previewOrderInputSchema = z.object({});

export const previewOrderOutputSchema = z.object({
  confirmationId: z.string(),
  items: z.array(cartItemOutputSchema),
  total: z.number(),
  expiresAt: z.string(),
  requiresConfirmation: z.boolean(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  exceedsDefaultBudget: z.boolean(),
  budgetNote: z.string().optional(),
});

export async function runPreviewOrder(user: User) {
  // Defense-in-depth: re-verify open restaurant + allergen/diet guardrails across the FULL cart
  const preview = await previewOrderForUser(user, {
    requireOpenRestaurant: true,
    enforceGuardrails: true,
  });
  return {
    confirmationId: preview.confirmationId,
    items: preview.items,
    total: preview.total,
    expiresAt: preview.expiresAt,
    requiresConfirmation: preview.requiresConfirmation,
    restaurantId: preview.restaurantId,
    restaurantName: preview.restaurantName,
    exceedsDefaultBudget: preview.exceedsDefaultBudget,
    ...(preview.budgetNote ? { budgetNote: preview.budgetNote } : {}),
  };
}

export function registerPreviewOrderTool(server: McpServer, user: User) {
  server.registerTool(
    "preview_order",
    {
      title: "Preview Order",
      description:
        "Validate the current cart (non-empty, restaurant open, dishes available), check budget guardrail (> ₹2,000 sets requiresConfirmation: true), and mint a 5-minute confirmationId required by place_order.",
      inputSchema: previewOrderInputSchema,
      outputSchema: previewOrderOutputSchema,
    },
    async () => {
      try {
        const result = await runPreviewOrder(user);
        return mcpSuccess(result);
      } catch (err) {
        return mcpError(err);
      }
    },
  );
}
