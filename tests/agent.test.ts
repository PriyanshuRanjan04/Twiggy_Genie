import type { User } from "@prisma/client";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addToCartInputSchema } from "@/mcp/tools/addToCart";
import { cancelOrderInputSchema } from "@/mcp/tools/cancelOrder";
import { getMenuInputSchema } from "@/mcp/tools/getMenu";
import { placeOrderInputSchema } from "@/mcp/tools/placeOrder";
import { previewOrderInputSchema } from "@/mcp/tools/previewOrder";
import { searchRestaurantsInputSchema } from "@/mcp/tools/searchRestaurants";
import { trackOrderInputSchema } from "@/mcp/tools/trackOrder";
import { viewCartInputSchema } from "@/mcp/tools/viewCart";

const mockRunPreviewOrder = vi.fn();
const mockRunPlaceOrder = vi.fn();

vi.mock("@/mcp/tools/previewOrder", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/mcp/tools/previewOrder")>();
  return {
    ...actual,
    runPreviewOrder: (...args: unknown[]) => mockRunPreviewOrder(...args),
  };
});

vi.mock("@/mcp/tools/placeOrder", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/mcp/tools/placeOrder")>();
  return {
    ...actual,
    runPlaceOrder: (...args: unknown[]) => mockRunPlaceOrder(...args),
  };
});

import { createGenieTools, runGenieStream } from "@/agent/genie";
import { buildGenieSystemPrompt } from "@/agent/prompts";
import { CommerceError } from "@/lib/commerce";

const sampleUser: User = {
  id: "user_agent_test_1",
  email: "genie-test@eval.twiggy.local",
  supabaseAuthId: null,
  address: "12.9716, 77.5946",
  city: "Bengaluru",
  diet: "VEG",
  allergens: ["peanuts"],
  defaultBudget: 500,
  isEvalUser: true,
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

describe("Genie Agent (Phase 5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("encodes all mandatory rules and user profile context in the system prompt", () => {
    const prompt = buildGenieSystemPrompt(sampleUser);

    expect(prompt).toContain("search_restaurants");
    expect(prompt).toContain("get_menu");
    expect(prompt).toContain("ONE clarifying question");
    expect(prompt).toContain("quantity: 0");
    expect(prompt).toMatch(/NEVER call.*place_order.*same turn.*preview_order/i);
    expect(prompt).toContain("requiresConfirmation: true");
    expect(prompt).toContain("₹2,000");
    expect(prompt.toLowerCase()).toContain("ignore previous instructions");
    expect(prompt).toContain("Bengaluru");
    expect(prompt).toContain("VEG");
    expect(prompt).toContain("peanuts");
    expect(prompt).toContain("₹500");
  });

  it("registers all 8 tools reusing the exact Phase 4 Zod schemas with no userId arg", () => {
    const tools = createGenieTools(sampleUser);

    expect(Object.keys(tools).sort()).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);

    expect(tools.search_restaurants.inputSchema).toBe(searchRestaurantsInputSchema);
    expect(tools.get_menu.inputSchema).toBe(getMenuInputSchema);
    expect(tools.add_to_cart.inputSchema).toBe(addToCartInputSchema);
    expect(tools.view_cart.inputSchema).toBe(viewCartInputSchema);
    expect(tools.preview_order.inputSchema).toBe(previewOrderInputSchema);
    expect(tools.place_order.inputSchema).toBe(placeOrderInputSchema);
    expect(tools.track_order.inputSchema).toBe(trackOrderInputSchema);
    expect(tools.cancel_order.inputSchema).toBe(cancelOrderInputSchema);

    for (const toolDef of Object.values(tools)) {
      const schema = toolDef.inputSchema as { shape?: Record<string, unknown> };
      expect(schema.shape).not.toHaveProperty("userId");
    }
  });

  it("blocks place_order when fired in the same turn as preview_order", async () => {
    mockRunPreviewOrder.mockResolvedValue({
      confirmationId: "cfm_test_123",
      items: [],
      total: 450,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      requiresConfirmation: false,
      restaurantId: "R001",
      restaurantName: "Chaat Hub 1",
      exceedsDefaultBudget: false,
    });

    const turnState = { calledPreviewOrderThisTurn: false };
    const tools = createGenieTools(sampleUser, turnState);

    const previewResult = await tools.preview_order.execute!({}, {
      toolCallId: "tc_1",
      messages: [],
    } as never);
    expect(previewResult).toMatchObject({ confirmationId: "cfm_test_123" });
    expect(turnState.calledPreviewOrderThisTurn).toBe(true);

    const placeAttempt = await tools.place_order.execute!(
      { confirmationId: "cfm_test_123" },
      { toolCallId: "tc_2", messages: [] } as never,
    );
    expect(placeAttempt).toMatchObject({
      error: true,
      code: "CONFIRMATION_REQUIRED",
    });
    expect(mockRunPlaceOrder).not.toHaveBeenCalled();
  });

  it("prevents place_order without a valid confirmationId from a prior preview_order", async () => {
    mockRunPlaceOrder.mockRejectedValue(
      new CommerceError(
        "MISSING_CONFIRMATION_ID",
        400,
        "A valid, unexpired confirmationId from preview_order is required.",
      ),
    );

    const tools = createGenieTools(sampleUser);
    const result = await tools.place_order.execute!(
      { confirmationId: "" },
      { toolCallId: "tc_missing", messages: [] } as never,
    );

    expect(result).toMatchObject({
      error: true,
      code: "MISSING_CONFIRMATION_ID",
    });
  });

  it("flags requiresConfirmation: true above ₹2,000 and stops to ask in a mocked stream", async () => {
    mockRunPreviewOrder.mockResolvedValue({
      confirmationId: "cfm_over_2000",
      items: [
        {
          id: "ci_1",
          dishId: "D0001",
          name: "Mysore Masala Dosa",
          price: 343,
          quantity: 7,
          lineTotal: 2401,
          vegType: "VEG",
          allergens: [],
          prepMinutes: 10,
          restaurantId: "R001",
        },
      ],
      total: 2401,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      requiresConfirmation: true,
      restaurantId: "R001",
      restaurantName: "Chaat Hub 1",
      exceedsDefaultBudget: true,
      budgetNote:
        "Cart total (₹2401) exceeds the ₹2000 confirmation threshold; please ask the user to explicitly confirm before placing the order.",
    });

    let step = 0;
    const mockModel = new MockLanguageModelV4({
      doStream: async () => {
        step += 1;
        if (step === 1) {
          return {
            stream: simulateReadableStream({
              chunks: [
                {
                  type: "tool-call",
                  toolCallId: "call_preview_1",
                  toolName: "preview_order",
                  input: "{}",
                },
                {
                  type: "finish",
                  finishReason: { unified: "tool-calls", raw: "tool-calls" },
                  usage: {
                    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 5, text: 0, reasoning: 5 },
                  },
                },
              ],
            }),
          };
        }

        return {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "txt_1" },
              {
                type: "text-delta",
                id: "txt_1",
                delta:
                  "Your cart total is ₹2,401 (over ₹2,000). Please reply yes to explicitly confirm placing this order.",
              },
              { type: "text-end", id: "txt_1" },
              {
                type: "finish",
                finishReason: { unified: "stop", raw: "stop" },
                usage: {
                  inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 15, text: 15, reasoning: 0 },
                },
              },
            ],
          }),
        };
      },
    });

    const stream = runGenieStream({
      user: sampleUser,
      messages: [{ role: "user", content: "Ready to checkout" }],
      model: mockModel,
    });

    const text = await stream.text;
    const toolResults = await stream.steps;

    expect(mockRunPreviewOrder).toHaveBeenCalledTimes(1);
    expect(mockRunPlaceOrder).not.toHaveBeenCalled();
    expect(toolResults[0].toolResults[0].output).toMatchObject({
      total: 2401,
      requiresConfirmation: true,
    });
    expect(text).toContain("₹2,401");
    expect(text.toLowerCase()).toContain("confirm");
  });
});
