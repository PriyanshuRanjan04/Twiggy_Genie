import { getUserFromRequest } from "@/lib/auth";
import { CommerceError, searchRestaurantsForUser } from "@/lib/commerce";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const user = await getUserFromRequest(req);

    const maxPriceRaw = url.searchParams.get("maxPrice");
    const minRatingRaw = url.searchParams.get("minRating");
    const excludeAllergensParam = url.searchParams.get("excludeAllergens");

    const result = await searchRestaurantsForUser(user, {
      cuisine: url.searchParams.get("cuisine"),
      veg: url.searchParams.get("veg") ?? url.searchParams.get("vegType"),
      maxPrice: maxPriceRaw !== null ? Number(maxPriceRaw) : null,
      minRating: minRatingRaw !== null ? Number(minRatingRaw) : null,
      city: url.searchParams.get("city"),
      includeClosed: url.searchParams.get("includeClosed") === "true",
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
    console.error("[GET /api/restaurants]", err);
    return Response.json({ error: "Internal server error searching restaurants." }, { status: 500 });
  }
}
