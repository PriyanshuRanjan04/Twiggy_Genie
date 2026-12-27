import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSupabaseAuthClient } from "@/lib/supabase";

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1, "Password is required."),
});

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "Invalid login payload.",
          details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        { status: 400 },
      );
    }

    const email = parsed.data.email.toLowerCase();
    const { password } = parsed.data;

    const supabaseAuth = createSupabaseAuthClient();
    const { data, error } = await supabaseAuth.auth.signInWithPassword({ email, password });

    if (error || !data.session || !data.user) {
      return Response.json({ error: "Invalid email or password." }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { supabaseAuthId: data.user.id },
    });

    if (!user) {
      return Response.json(
        { error: "Authenticated account has no matching user profile." },
        { status: 404 },
      );
    }

    return Response.json({
      token: data.session.access_token,
      session: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at,
      },
      user,
    });
  } catch (err) {
    console.error("[POST /api/auth/login]", err);
    return Response.json({ error: "Internal server error during login." }, { status: 500 });
  }
}
