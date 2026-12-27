import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { CommerceError, listOrdersForUser, placeOrderForUser } from "@/lib/commerce";

const createOrderSchema = z.object({
  confirmationId: z.string().trim().min(1, "confirmationId is required."),
});

export async function GET(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const orders = await listOrdersForUser(auth.user.id);
    return Response.json({ orders });
  } catch (err) {
    if (err instanceof CommerceError) {
      return Response.json(
        { error: err.message, code: err.code, ...(err.details ?? {}) },
        { status: err.status },
      );
    }
    console.error("[GET /api/orders]", err);
    return Response.json({ error: "Internal server error listing orders." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const body = await req.json().catch(() => null);
    const parsed = createOrderSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "A valid confirmationId is required to place an order.",
          details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        { status: 400 },
      );
    }

    const result = await placeOrderForUser(auth.user, parsed.data.confirmationId, {
      onReuse: "return_existing",
      enforceGuardrails: true,
    });

    return Response.json(result, { status: result.idempotentReplay ? 200 : 201 });
  } catch (err) {
    if (err instanceof CommerceError) {
      return Response.json(
        { error: err.message, code: err.code, ...(err.details ?? {}) },
        { status: err.status },
      );
    }
    console.error("[POST /api/orders]", err);
    return Response.json({ error: "Internal server error creating order." }, { status: 500 });
  }
}
