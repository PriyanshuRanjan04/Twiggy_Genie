import { z } from "zod";
import { requireUser } from "@/lib/auth";
import {
  addDishToCartForUser,
  CommerceError,
  getCartForUser,
  previewOrderForUser,
  removeOrClearCartForUser,
} from "@/lib/commerce";

const addToCartSchema = z.object({
  dishId: z.string().trim().min(1, "dishId is required."),
  quantity: z.number().int().positive("quantity must be a positive integer.").default(1),
});

export async function GET(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const cart = await getCartForUser(auth.user.id);
    return Response.json(cart);
  } catch (err) {
    if (err instanceof CommerceError) {
      return Response.json(
        { error: err.message, code: err.code, ...(err.details ?? {}) },
        { status: err.status },
      );
    }
    console.error("[GET /api/cart]", err);
    return Response.json({ error: "Internal server error loading cart." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const body = await req.json().catch(() => null);
    const parsed = addToCartSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "Invalid cart item payload.",
          details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        { status: 400 },
      );
    }

    const updated = await addDishToCartForUser(
      auth.user,
      parsed.data.dishId,
      parsed.data.quantity,
      { enforceGuardrails: true },
    );
    return Response.json(updated, { status: 201 });
  } catch (err) {
    if (err instanceof CommerceError) {
      return Response.json(
        { error: err.message, code: err.code, ...(err.details ?? {}) },
        { status: err.status },
      );
    }
    console.error("[POST /api/cart]", err);
    return Response.json({ error: "Internal server error updating cart." }, { status: 500 });
  }
}

/**
 * Generates a short-lived (5-minute) confirmation token for the current cart
 * using the shared previewOrderForUser logic.
 */
export async function PATCH(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const preview = await previewOrderForUser(auth.user, { enforceGuardrails: true });
    return Response.json(preview);
  } catch (err) {
    if (err instanceof CommerceError) {
      return Response.json(
        { error: err.message, code: err.code, ...(err.details ?? {}) },
        { status: err.status },
      );
    }
    console.error("[PATCH /api/cart]", err);
    return Response.json({ error: "Internal server error confirming cart." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const url = new URL(req.url);
    let dishId = url.searchParams.get("dishId")?.trim() || null;

    if (!dishId) {
      const body = await req.json().catch(() => null);
      if (body && typeof body.dishId === "string" && body.dishId.trim()) {
        dishId = body.dishId.trim();
      }
    }

    const updated = await removeOrClearCartForUser(auth.user.id, dishId);
    return Response.json(updated);
  } catch (err) {
    if (err instanceof CommerceError) {
      return Response.json(
        { error: err.message, code: err.code, ...(err.details ?? {}) },
        { status: err.status },
      );
    }
    console.error("[DELETE /api/cart]", err);
    return Response.json({ error: "Internal server error clearing cart." }, { status: 500 });
  }
}
