import { VegType, type Prisma } from "@prisma/client";
import { getUserFromRequest, normalizeAllergens } from "@/lib/auth";
import { prisma } from "@/lib/db";

function parseVegType(raw: string | null): VegType | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase().replaceAll("-", "").replaceAll("_", "");
  if (normalized === "veg") return VegType.VEG;
  if (normalized === "egg") return VegType.EGG;
  if (normalized === "nonveg") return VegType.NONVEG;
  return null;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const url = new URL(req.url);
    const user = await getUserFromRequest(req);

    const restaurant = await prisma.restaurant.findUnique({ where: { id } });
    if (!restaurant) {
      return Response.json({ error: `Restaurant "${id}" not found.` }, { status: 404 });
    }

    const vegRaw = url.searchParams.get("vegType") ?? url.searchParams.get("veg");
    const vegType = parseVegType(vegRaw);
    if (vegRaw && !vegType) {
      return Response.json(
        { error: `Invalid vegType filter "${vegRaw}". Expected veg, egg, or nonveg.` },
        { status: 400 },
      );
    }

    const maxSpiceRaw = url.searchParams.get("maxSpiceLevel");
    const maxSpiceLevel = maxSpiceRaw !== null ? Number(maxSpiceRaw) : null;
    if (maxSpiceRaw !== null && (!Number.isInteger(maxSpiceLevel) || maxSpiceLevel! < 0 || maxSpiceLevel! > 5)) {
      return Response.json(
        { error: "maxSpiceLevel must be an integer between 0 and 5." },
        { status: 400 },
      );
    }

    const maxPriceRaw = url.searchParams.get("maxPrice");
    const maxPrice = maxPriceRaw !== null ? Number(maxPriceRaw) : null;
    if (maxPriceRaw !== null && (!Number.isFinite(maxPrice) || maxPrice! <= 0)) {
      return Response.json({ error: "maxPrice must be a positive number." }, { status: 400 });
    }

    const excludeAllergensParam = url.searchParams.get("excludeAllergens");
    const excludedAllergens =
      excludeAllergensParam !== null
        ? normalizeAllergens(excludeAllergensParam.split(","))
        : user
          ? normalizeAllergens(user.allergens)
          : [];

    const where: Prisma.DishWhereInput = { restaurantId: id };
    if (vegType) where.vegType = vegType;
    if (maxSpiceLevel !== null) where.spiceLevel = { lte: maxSpiceLevel };
    if (maxPrice !== null) where.price = { lte: Math.floor(maxPrice) };

    const dishes = await prisma.dish.findMany({
      where,
      orderBy: [{ rating: "desc" }, { id: "asc" }],
    });

    const excludedSet = new Set(excludedAllergens);
    const filteredDishes =
      excludedSet.size > 0
        ? dishes.filter((d) => !d.allergens.some((a) => excludedSet.has(a.toLowerCase())))
        : dishes;

    return Response.json({
      restaurant,
      dishes: filteredDishes,
      meta: {
        count: filteredDishes.length,
        excludedAllergens,
      },
    });
  } catch (err) {
    console.error("[GET /api/restaurants/[id]/menu]", err);
    return Response.json({ error: "Internal server error loading menu." }, { status: 500 });
  }
}
