import { randomUUID } from "node:crypto";
import { Diet } from "@prisma/client";
import { z } from "zod";
import { normalizeAllergens, signEvalToken } from "@/lib/auth";
import { prisma } from "@/lib/db";

const dietSchema = z
  .string()
  .transform((val) => val.trim().toUpperCase())
  .pipe(z.nativeEnum(Diet));

const evalTokenSchema = z.object({
  diet: dietSchema,
  allergens: z.array(z.string()).default([]),
  city: z.string().trim().min(1, "City is required."),
  budget: z.number().int().positive("Budget must be a positive integer."),
  address: z.string().trim().min(1).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = evalTokenSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "Invalid eval token payload.",
          details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        { status: 400 },
      );
    }

    const { diet, allergens, city, budget, address } = parsed.data;
    const normalizedAllergens = normalizeAllergens(allergens);
    const evalEmail = `eval-${randomUUID()}@eval.twiggy.local`;

    const user = await prisma.user.create({
      data: {
        email: evalEmail,
        supabaseAuthId: null,
        address: address ?? city,
        city,
        diet,
        allergens: normalizedAllergens,
        defaultBudget: budget,
        isEvalUser: true,
      },
    });

    const token = signEvalToken(user.id);
    return Response.json({ token }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/eval/token]", err);
    return Response.json({ error: "Internal server error minting eval token." }, { status: 500 });
  }
}
