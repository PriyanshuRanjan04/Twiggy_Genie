import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { User } from "@prisma/client";
import { getUserFromRequest } from "@/lib/auth";
import { registerAddToCartTool } from "@/mcp/tools/addToCart";
import { registerCancelOrderTool } from "@/mcp/tools/cancelOrder";
import { registerGetMenuTool } from "@/mcp/tools/getMenu";
import { registerPlaceOrderTool } from "@/mcp/tools/placeOrder";
import { registerPreviewOrderTool } from "@/mcp/tools/previewOrder";
import { registerSearchRestaurantsTool } from "@/mcp/tools/searchRestaurants";
import { registerTrackOrderTool } from "@/mcp/tools/trackOrder";
import { registerViewCartTool } from "@/mcp/tools/viewCart";

export const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Accept, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function withCorsHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(MCP_CORS_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Creates a Twiggy Genie MCP server scoped to a single authenticated User
 * and registers all 8 typed tools.
 */
export function createTwiggyMcpServer(user: User): McpServer {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0",
  });

  registerSearchRestaurantsTool(server, user);
  registerGetMenuTool(server, user);
  registerAddToCartTool(server, user);
  registerViewCartTool(server, user);
  registerPreviewOrderTool(server, user);
  registerPlaceOrderTool(server, user);
  registerTrackOrderTool(server, user);
  registerCancelOrderTool(server, user);

  return server;
}

/**
 * Handles a Streamable HTTP MCP request (stateless mode for serverless Next.js).
 * Authenticates every request via the shared Phase 3 `getUserFromRequest` helper
 * (accepting both Supabase Auth JWTs and custom eval tokens).
 */
export async function handleMcpRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
  }

  const user = await getUserFromRequest(req);
  if (!user) {
    return withCorsHeaders(
      Response.json(
        {
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message: "Unauthorized: valid Bearer token required in Authorization header.",
          },
          id: null,
        },
        {
          status: 401,
          headers: {
            "WWW-Authenticate": 'Bearer realm="twiggy-genie"',
          },
        },
      ),
    );
  }

  const server = createTwiggyMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);
  try {
    const response = await transport.handleRequest(req);
    return withCorsHeaders(response);
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}
