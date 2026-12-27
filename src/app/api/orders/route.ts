import { OrderStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { verifyCartConfirmation } from "@/lib/confirmation";
import { prisma } from "@/lib/db";
import { syncOrderStatus } from "@/lib/simulator";

const createOrderSchema = z.object({
  confirmationId: z.string().trim().min(1, "confirmationId is required."),
});

const orderInclude = {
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
} satisfies Prisma.OrderInclude;

export async function GET(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const orders = await prisma.order.findMany({
      where: { userId: auth.user.id },
      include: orderInclude,
      orderBy: { createdAt: "desc" },
    });

    const syncedOrders = await Promise.all(
      orders.map(async (order) => {
        const progress = await syncOrderStatus(order);
        return {
          ...order,
          status: progress.status,
          progress,
        };
      }),
    );

    return Response.json({ orders: syncedOrders });
  } catch (err) {
    console.error("[GET /api/orders]", err);
    return Response.json({ error: "Internal server error listing orders." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const body = await req.json().catch(() => null);
    const parsed = createOrderSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "A valid confirmationId is required to place an order.",
          details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        { status: 400 },
      );
    }

    const { confirmationId } = parsed.data;

    // 1. Idempotency: if this confirmationId was already used, return the existing order
    const existingOrder = await prisma.order.findUnique({
      where: { confirmationId },
      include: orderInclude,
    });

    if (existingOrder) {
      if (existingOrder.userId !== auth.user.id) {
        return Response.json(
          { error: "This confirmationId belongs to another user." },
          { status: 403 },
        );
      }
      const progress = await syncOrderStatus(existingOrder);
      return Response.json({
        order: { ...existingOrder, status: progress.status },
        progress,
        idempotentReplay: true,
      });
    }

    // 2. Verify confirmation token signature, ownership, and expiry
    const verification = verifyCartConfirmation(confirmationId, auth.user.id);
    if (!verification.valid) {
      if (verification.reason === "forbidden") {
        return Response.json(
          { error: "This confirmationId does not belong to the authenticated user." },
          { status: 403 },
        );
      }
      const message =
        verification.reason === "expired"
          ? "Confirmation token has expired. Please preview your cart again."
          : "Invalid confirmationId.";
      return Response.json({ error: message }, { status: 400 });
    }

    const { payload } = verification;

    // 3. Load current cart and verify it matches the confirmed snapshot
    const cart = await prisma.cart.findUnique({
      where: { userId: auth.user.id },
      include: {
        items: {
          include: {
            dish: {
              include: {
                restaurant: true,
              },
            },
          },
        },
      },
    });

    if (!cart || cart.items.length === 0) {
      return Response.json({ error: "Cannot place an order with an empty cart." }, { status: 400 });
    }

    const restaurant = cart.items[0].dish.restaurant;
    if (cart.id !== payload.cartId || restaurant.id !== payload.restaurantId) {
      return Response.json(
        { error: "Cart has changed since confirmation. Please confirm your cart again." },
        { status: 409 },
      );
    }

    if (!restaurant.isOpen) {
      return Response.json(
        { error: `Restaurant "${restaurant.name}" is currently closed and cannot accept orders.` },
        { status: 400 },
      );
    }

    const totalPrice = cart.items.reduce((sum, item) => sum + item.dish.price * item.quantity, 0);
    if (totalPrice !== payload.totalPrice) {
      return Response.json(
        { error: "Cart total has changed since confirmation. Please confirm your cart again." },
        { status: 409 },
      );
    }

    // 4. Atomically create the order + items and clear the cart
    let order;
    try {
      order = await prisma.$transaction(async (tx) => {
        const created = await tx.order.create({
          data: {
            userId: auth.user.id,
            restaurantId: restaurant.id,
            status: OrderStatus.PLACED,
            totalPrice,
            confirmationId,
            confirmationExpiresAt: new Date(payload.exp * 1000),
            items: {
              create: cart.items.map((item) => ({
                dishId: item.dishId,
                quantity: item.quantity,
                priceAtOrder: item.dish.price,
              })),
            },
          },
          include: orderInclude,
        });

        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
        return created;
      });
    } catch (txErr) {
      // Handle concurrent replay hitting the unique confirmationId constraint
      if (txErr instanceof Prisma.PrismaClientKnownRequestError && txErr.code === "P2002") {
        const replay = await prisma.order.findUnique({
          where: { confirmationId },
          include: orderInclude,
        });
        if (replay && replay.userId === auth.user.id) {
          const progress = await syncOrderStatus(replay);
          return Response.json({
            order: { ...replay, status: progress.status },
            progress,
            idempotentReplay: true,
          });
        }
      }
      throw txErr;
    }

    const progress = await syncOrderStatus(order);
    return Response.json(
      {
        order: { ...order, status: progress.status },
        progress,
        idempotentReplay: false,
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[POST /api/orders]", err);
    return Response.json({ error: "Internal server error creating order." }, { status: 500 });
  }
}
