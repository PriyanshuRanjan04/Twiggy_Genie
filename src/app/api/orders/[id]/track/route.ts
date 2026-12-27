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
          },
        },
        items: {
          include: {
            dish: {
              select: {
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
      return Response.json({ error: "Forbidden: you cannot track this order." }, { status: 403 });
    }

    const progress = await syncOrderStatus(order);
    return Response.json({
      orderId: order.id,
      status: progress.status,
      nextStatus: progress.nextStatus,
      restaurantName: order.restaurant.name,
      totalPrice: order.totalPrice,
      elapsedSeconds: progress.elapsedSeconds,
      estimatedMinutesRemaining: progress.estimatedMinutesRemaining,
      isTerminal: progress.isTerminal,
      updatedAt: order.updatedAt,
    });
  } catch (err) {
    console.error("[GET /api/orders/[id]/track]", err);
    return Response.json({ error: "Internal server error tracking order." }, { status: 500 });
  }
}
