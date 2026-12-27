import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { syncOrderStatus } from "@/lib/simulator";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const { id } = await context.params;
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        restaurant: {
          select: {
            id: true,
            name: true,
            city: true,
            cuisine: true,
            isOpen: true,
          },
        },
        items: {
          include: {
            dish: {
              select: {
                id: true,
                name: true,
                vegType: true,
                prepMinutes: true,
              },
            },
          },
        },
      },
    });

    if (!order) {
      return Response.json({ error: `Order "${id}" not found.` }, { status: 404 });
    }

    if (order.userId !== auth.user.id) {
      return Response.json({ error: "Forbidden: you cannot access this order." }, { status: 403 });
    }

    const progress = await syncOrderStatus(order);
    return Response.json({
      order: {
        ...order,
        status: progress.status,
      },
      progress,
    });
  } catch (err) {
    console.error("[GET /api/orders/[id]]", err);
    return Response.json({ error: "Internal server error loading order." }, { status: 500 });
  }
}
