import { requireUser } from "@/lib/auth";
import { CommerceError, getOrderForUser } from "@/lib/commerce";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const { id } = await context.params;
    const result = await getOrderForUser(auth.user, id);
    return Response.json(result);
  } catch (err) {
    if (err instanceof CommerceError) {
      return Response.json(
        { error: err.message, code: err.code, ...(err.details ?? {}) },
        { status: err.status },
      );
    }
    console.error("[GET /api/orders/[id]]", err);
    return Response.json({ error: "Internal server error loading order." }, { status: 500 });
  }
}
