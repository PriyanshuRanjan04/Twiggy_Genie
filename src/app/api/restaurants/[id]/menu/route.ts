import { getUserFromRequest } from "@/lib/auth";
import { CommerceError, getMenuForUser } from "@/lib/commerce";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const url = new URL(req.url);
    const user = await getUserFromRequest(req);

    const maxSpiceRaw = url.searchParams.get("maxSpiceLevel");
    const maxPriceRaw = url.searchParams.get("maxPrice");
    const excludeAllergensParam = url.searchParams.get("excludeAllergens");

    const result = await getMenuForUser(user, id, {
      vegType: url.searchParams.get("vegType") ?? url.searchParams.get("veg"),
      maxSpiceLevel: maxSpiceRaw !== null ? Number(maxSpiceRaw) : null,
      maxPrice: maxPriceRaw !== null ? Number(maxPriceRaw) : null,
      excludeAllergens:
        excludeAllergensParam !== null ? excludeAllergensParam.split(",") : null,
    });

    return Response.json(result);
  } catch (err) {
    if (err instanceof CommerceError) {
      return Response.json(
        { error: err.message, code: err.code, ...(err.details ?? {}) },
        { status: err.status },
      );
    }
    console.error("[GET /api/restaurants/[id]/menu]", err);
    return Response.json({ error: "Internal server error loading menu." }, { status: 500 });
  }
}
