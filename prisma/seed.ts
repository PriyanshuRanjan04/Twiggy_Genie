import "dotenv/config";
import { config as loadEnv } from "dotenv";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient, VegType } from "@prisma/client";

loadEnv({ path: path.resolve(process.cwd(), ".env.local") });

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

const VEG_TYPE_MAP: Record<string, VegType> = {
  veg: VegType.VEG,
  egg: VegType.EGG,
  nonveg: VegType.NONVEG,
};

function parseRestaurant(row: RawRestaurant) {
  if (typeof row.id !== "string" || !row.id.trim()) {
    throw new Error("Missing or invalid id");
  }
  if (typeof row.name !== "string" || !row.name.trim()) {
    throw new Error("Missing or invalid name");
  }
  if (typeof row.city !== "string" || !row.city.trim()) {
    throw new Error("Missing or invalid city");
  }
  if (typeof row.cuisine !== "string" || !row.cuisine.trim()) {
    throw new Error("Missing or invalid cuisine");
  }
  if (typeof row.description !== "string") {
    throw new Error("Missing or invalid description");
  }
  if (typeof row.lat !== "number" || Number.isNaN(row.lat)) {
    throw new Error("Missing or invalid lat");
  }
  if (typeof row.lng !== "number" || Number.isNaN(row.lng)) {
    throw new Error("Missing or invalid lng");
  }
  if (typeof row.rating !== "number" || Number.isNaN(row.rating)) {
    throw new Error("Missing or invalid rating");
  }
  if (typeof row.open_hours !== "string" || !row.open_hours.trim()) {
    throw new Error("Missing or invalid open_hours");
  }
  if (typeof row.is_open !== "boolean") {
    throw new Error("Missing or invalid is_open");
  }
  if (!Number.isInteger(row.price_band)) {
    throw new Error("Missing or invalid price_band");
  }

  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: row.description,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    openHours: row.open_hours,
    isOpen: row.is_open,
    priceBand: row.price_band,
  };
}

function parseDish(row: RawDish) {
  if (typeof row.id !== "string" || !row.id.trim()) {
    throw new Error("Missing or invalid id");
  }
  if (typeof row.restaurant_id !== "string" || !row.restaurant_id.trim()) {
    throw new Error("Missing or invalid restaurant_id");
  }
  if (typeof row.name !== "string" || !row.name.trim()) {
    throw new Error("Missing or invalid name");
  }
  const vegType = VEG_TYPE_MAP[row.veg_type?.toLowerCase?.() ?? ""];
  if (!vegType) {
    throw new Error(`Invalid veg_type: ${String(row.veg_type)}`);
  }
  if (typeof row.jain_friendly !== "boolean") {
    throw new Error("Missing or invalid jain_friendly");
  }
  if (!Number.isInteger(row.spice_level)) {
    throw new Error("Missing or invalid spice_level");
  }
  if (!Array.isArray(row.allergens) || row.allergens.some((a) => typeof a !== "string")) {
    throw new Error("Missing or invalid allergens array");
  }
  if (!Number.isInteger(row.price)) {
    throw new Error("Missing or invalid price");
  }
  if (!Number.isInteger(row.prep_minutes)) {
    throw new Error("Missing or invalid prep_minutes");
  }
  if (typeof row.rating !== "number" || Number.isNaN(row.rating)) {
    throw new Error("Missing or invalid rating");
  }

  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    name: row.name,
    vegType,
    jainFriendly: row.jain_friendly,
    spiceLevel: row.spice_level,
    allergens: row.allergens,
    price: row.price,
    prepMinutes: row.prep_minutes,
    rating: row.rating,
  };
}

async function main() {
  const prisma = new PrismaClient();
  const dataDir = path.resolve(process.cwd(), "data");

  try {
    const restaurantsRaw = JSON.parse(
      readFileSync(path.join(dataDir, "restaurants.json"), "utf8"),
    ) as RawRestaurant[];
    const dishesRaw = JSON.parse(
      readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
    ) as RawDish[];

    let restaurantCount = 0;
    let restaurantErrors = 0;
    const batchSize = 10;

    for (let i = 0; i < restaurantsRaw.length; i += batchSize) {
      const batch = restaurantsRaw.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (row) => {
          try {
            const data = parseRestaurant(row);
            await prisma.restaurant.upsert({
              where: { id: data.id },
              update: {
                name: data.name,
                city: data.city,
                cuisine: data.cuisine,
                description: data.description,
                lat: data.lat,
                lng: data.lng,
                rating: data.rating,
                openHours: data.openHours,
                isOpen: data.isOpen,
                priceBand: data.priceBand,
              },
              create: data,
            });
            restaurantCount += 1;
          } catch (err) {
            restaurantErrors += 1;
            const message = err instanceof Error ? err.message : String(err);
            console.error(`[seed:restaurant] Failed for id=${row?.id ?? "unknown"}: ${message}`);
          }
        }),
      );
    }

    let dishCount = 0;
    let dishErrors = 0;

    for (let i = 0; i < dishesRaw.length; i += batchSize) {
      const batch = dishesRaw.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (row) => {
          try {
            const data = parseDish(row);
            await prisma.dish.upsert({
              where: { id: data.id },
              update: {
                restaurantId: data.restaurantId,
                name: data.name,
                vegType: data.vegType,
                jainFriendly: data.jainFriendly,
                spiceLevel: data.spiceLevel,
                allergens: data.allergens,
                price: data.price,
                prepMinutes: data.prepMinutes,
                rating: data.rating,
              },
              create: data,
            });
            dishCount += 1;
          } catch (err) {
            dishErrors += 1;
            const message = err instanceof Error ? err.message : String(err);
            console.error(`[seed:dish] Failed for id=${row?.id ?? "unknown"}: ${message}`);
          }
        }),
      );
    }

    console.log(
      `Seed complete: ${restaurantCount} restaurants upserted (${restaurantErrors} errors), ${dishCount} dishes upserted (${dishErrors} errors).`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
