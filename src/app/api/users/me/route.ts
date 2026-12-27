import { Diet } from "@prisma/client";
import { z } from "zod";
import { normalizeAllergens, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

const dietSchema = z
  .string()
  .transform((val) => val.trim().toUpperCase())
  .pipe(z.nativeEnum(Diet));

// Strictly allow only editable profile fields — identity always comes from the auth token.
const updateProfileSchema = z
  .object({
    address: z.string().trim().min(1, "Address cannot be empty.").optional(),
    city: z.string().trim().min(1, "City cannot be empty.").optional(),
    diet: dietSchema.optional(),
    allergens: z.array(z.string()).optional(),
    defaultBudget: z
      .number()
      .int("Default budget must be a whole number.")
      .positive("Default budget must be at least 1.")
      .optional(),
  })
  .refine(
    (data) =>
      data.address !== undefined ||
      data.city !== undefined ||
      data.diet !== undefined ||
      data.allergens !== undefined ||
      data.defaultBudget !== undefined,
    { message: "Provide at least one profile field to update." },
  );

function publicUser(user: {
  id: string;
  email: string;
  address: string;
  city: string;
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
  isEvalUser: boolean;
}) {
  return {
    id: user.id,
    email: user.email,
    address: user.address,
    city: user.city,
    diet: user.diet,
    allergens: user.allergens,
    defaultBudget: user.defaultBudget,
    isEvalUser: user.isEvalUser,
  };
}

export async function GET(req: Request) {
  const auth = await requireUser(req);
  if (auth.response) return auth.response;

  return Response.json({ user: publicUser(auth.user) });
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const body = await req.json().catch(() => null);
    const parsed = updateProfileSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "Invalid profile update payload.",
          details: parsed.error.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
        { status: 400 },
      );
    }

    const updateData: {
      address?: string;
      city?: string;
      diet?: Diet;
      allergens?: string[];
      defaultBudget?: number;
    } = {};

    if (parsed.data.address !== undefined) updateData.address = parsed.data.address;
    if (parsed.data.city !== undefined) updateData.city = parsed.data.city;
    if (parsed.data.diet !== undefined) updateData.diet = parsed.data.diet;
    if (parsed.data.allergens !== undefined) {
      updateData.allergens = normalizeAllergens(parsed.data.allergens);
    }
    if (parsed.data.defaultBudget !== undefined) {
      updateData.defaultBudget = parsed.data.defaultBudget;
    }

    // Always scope update strictly to the authenticated user's own row (never trust body userId/id)
    const updated = await prisma.user.update({
      where: { id: auth.user.id },
      data: updateData,
    });

    return Response.json({ user: publicUser(updated) });
  } catch (err) {
    console.error("[PATCH /api/users/me]", err);
    return Response.json({ error: "Internal server error updating profile." }, { status: 500 });
  }
}
