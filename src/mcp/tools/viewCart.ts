import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { User } from "@prisma/client";
import { z } from "zod";
import { getCartForUser } from "@/lib/commerce";
import { cartOutputSchema } from "@/mcp/tools/addToCart";
import { mcpError, mcpSuccess } from "@/mcp/tools/shared";

export const viewCartInputSchema = z.object({});
export const viewCartOutputSchema = cartOutputSchema;

export async function runViewCart(user: User) {
  return getCartForUser(user.id);
}

export function registerViewCartTool(server: McpServer, user: User) {
  server.registerTool(
    "view_cart",
    {
      title: "View Cart",
      description: "Return the authenticated user's current cart items, restaurant info, and computed total.",
      inputSchema: viewCartInputSchema,
      outputSchema: viewCartOutputSchema,
    },
    async () => {
      try {
        const result = await runViewCart(user);
        return mcpSuccess(result);
      } catch (err) {
        return mcpError(err);
      }
    },
  );
}
