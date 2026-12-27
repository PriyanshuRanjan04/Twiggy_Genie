import { VegType, type Prisma } from "@prisma/client";
import { getUserFromRequest, normalizeAllergens } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { computeEta, parseCoordinatesFromAddress } from "@/lib/eta";

function parseVegType(raw: string | null): VegType | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase().replaceAll("-", "").replaceAll("_", "");
  if (normalized === "veg") return VegType.VEG;
  if (normalized === "egg") return VegType.EGG;
  if (normalized === "nonveg") return VegType.NONVEG;
  return null;
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const user = await getUserFromRequest(req);

    const cuisine = url.searchParams.get("cuisine")?.trim() || null;
    const vegRaw = url.searchParams.get("veg") ?? url.searchParams.get("vegType");
    const vegType = parseVegType(vegRaw);
    const maxPriceRaw = url.searchParams.get("maxPrice");
    const minRatingRaw = url.searchParams.get("minRating");
    const city = url.searchParams.get("city")?.trim() || null;
    const includeClosed = url.searchParams.get("includeClosed") === "true";

    if (vegRaw && !vegType) {
      return Response.json(
        { error: `Invalid veg filter "${vegRaw}". Expected veg, egg, or nonveg.` },
        { status: 400 },
      );
    }

    const maxPrice = maxPriceRaw ? Number(maxPriceRaw) : null;
    if (maxPriceRaw && (!Number.isFinite(maxPrice) || maxPrice! <= 0)) {
      return Response.json({ error: "maxPrice must be a positive number." }, { status: 400 });
    }

    const minRating = minRatingRaw ? Number(minRatingRaw) : null;
    if (minRatingRaw && (!Number.isFinite(minRating) || minRating! < 0 || minRating! > 5)) {
      return Response.json({ error: "minRating must be a number between 0 and 5." }, { status: 400 });
    }

    const excludeAllergensParam = url.searchParams.get("excludeAllergens");
    const excludedAllergens =
      excludeAllergensParam !== null
        ? normalizeAllergens(excludeAllergensParam.split(","))
        : user
          ? normalizeAllergens(user.allergens)
          : [];

    const where: Prisma.RestaurantWhereInput = {};
    if (!includeClosed) {
      where.isOpen = true;
    }
    if (city) {
      where.city = { equals: city, mode: "insensitive" };
    }
    if (cuisine) {
      where.cuisine = { contains: cuisine, mode: "insensitive" };
    }
    if (minRating !== null) {
      where.rating = { gte: minRating };
    }

    const dishFilter: Prisma.DishWhereInput = {};
    if (vegType) dishFilter.vegType = vegType;
    if (maxPrice !== null) dishFilter.price = { lte: Math.floor(maxPrice) };
    if (excludedAllergens.length > 0) {
      dishFilter.NOT = { allergens: { hasSome: excludedAllergens } };
    }

    const hasDishFilter = Object.keys(dishFilter).length > 0;
    if (hasDishFilter) {
      where.dishes = { some: dishFilter };
    }

    const restaurants = await prisma.restaurant.findMany({
      where,
      include: {
        dishes: {
          select: {
            prepMinutes: true,
            price: true,
            vegType: true,
            allergens: true,
          },
        },
      },
      orderBy: [{ rating: "desc" }, { id: "asc" }],
    });

    const userCoords = parseCoordinatesFromAddress(user?.address);
    const excludedSet = new Set(excludedAllergens);

    const results = restaurants.map(({ dishes, ...restaurant }) => {
      const avgPrepMinutes =
        dishes.length > 0
          ? dishes.reduce((sum, d) => sum + d.prepMinutes, 0) / dishes.length
          : 20;

      const etaInfo = computeEta(
        avgPrepMinutes,
        { lat: restaurant.lat, lng: restaurant.lng },
        userCoords,
      );

      const matchingDishCount = dishes.filter((d) => {
        if (vegType && d.vegType !== vegType) return false;
        if (maxPrice !== null && d.price > Math.floor(maxPrice)) return false;
        if (excludedSet.size > 0 && d.allergens.some((a) => excludedSet.has(a.toLowerCase()))) {
          return false;
        }
        return true;
      }).length;

      return {
        ...restaurant,
        eta: etaInfo.etaMinutes,
        etaDetails: etaInfo,
        dishCount: dishes.length,
        matchingDishCount,
      };
    });

    const filteredResults = hasDishFilter
      ? results.filter((r) => r.matchingDishCount > 0)
      : results;

    return Response.json({
      restaurants: filteredResults,
      meta: {
        count: filteredResults.length,
        includeClosed,
        excludedAllergens,
        travelIncluded: Boolean(userCoords),
        ...(userCoords
          ? {}
          : { etaNote: "User address has no lat/lng coordinates stored; travel time component skipped." }),
      },
    });
  } catch (err) {
    console.error("[GET /api/restaurants]", err);
    return Response.json({ error: "Internal server error searching restaurants." }, { status: 500 });
  }
}
