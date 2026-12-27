import { requireUser } from "@/lib/auth";

/**
 * Lightweight session-validation ("whoami") endpoint that delegates directly
 * to the existing Phase 3 `requireUser` auth helper (no new auth logic).
 */
export async function GET(req: Request) {
  const auth = await requireUser(req);
  if (auth.response) return auth.response;

  const { user } = auth;
  return Response.json({
    user: {
      id: user.id,
      email: user.email,
      address: user.address,
      city: user.city,
      diet: user.diet,
      allergens: user.allergens,
      defaultBudget: user.defaultBudget,
      isEvalUser: user.isEvalUser,
    },
  });
}
