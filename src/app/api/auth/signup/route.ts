import { Diet } from "@prisma/client";
import { z } from "zod";
import { normalizeAllergens } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { createSupabaseAuthClient, getSupabaseServerClient } from "@/lib/supabase";

const dietSchema = z
  .string()
  .transform((val) => val.trim().toUpperCase())
  .pipe(z.nativeEnum(Diet));

const signupSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6, "Password must be at least 6 characters."),
  address: z.string().trim().min(1, "Address is required."),
  city: z.string().trim().min(1, "City is required."),
  diet: dietSchema,
  allergens: z.array(z.string()).default([]),
  defaultBudget: z.number().int().positive().default(500),
});

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = signupSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "Invalid signup payload.",
          details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        { status: 400 },
      );
    }

    const { email, password, address, city, diet, allergens, defaultBudget } = parsed.data;
    const normalizedEmail = email.toLowerCase();
    const normalizedAllergens = normalizeAllergens(allergens);

    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      return Response.json({ error: "A user with this email already exists." }, { status: 409 });
    }

    const supabaseAdmin = getSupabaseServerClient();
    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
    });

    if (createError || !created.user) {
      const status = createError?.message?.toLowerCase().includes("already") ? 409 : 400;
      return Response.json(
        { error: createError?.message ?? "Failed to create Supabase Auth user." },
        { status },
      );
    }

    const supabaseAuthId = created.user.id;
    let user;
    try {
      user = await prisma.user.create({
        data: {
          email: normalizedEmail,
          supabaseAuthId,
          address,
          city,
          diet,
          allergens: normalizedAllergens,
          defaultBudget,
          isEvalUser: false,
        },
      });
    } catch (dbErr) {
      // Avoid leaving an orphaned Supabase Auth user if the Postgres insert fails
      await supabaseAdmin.auth.admin.deleteUser(supabaseAuthId).catch(() => undefined);
      throw dbErr;
    }

    const supabaseAuth = createSupabaseAuthClient();
    const { data: signInData, error: signInError } = await supabaseAuth.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (signInError || !signInData.session) {
      return Response.json(
        {
          user,
          token: null,
          session: null,
          warning: "Account created, but automatic login failed. Please call /api/auth/login.",
        },
        { status: 201 },
      );
    }

    return Response.json(
      {
        token: signInData.session.access_token,
        session: {
          accessToken: signInData.session.access_token,
          refreshToken: signInData.session.refresh_token,
          expiresAt: signInData.session.expires_at,
        },
        user,
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[POST /api/auth/signup]", err);
    return Response.json({ error: "Internal server error during signup." }, { status: 500 });
  }
}
