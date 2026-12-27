import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createCartConfirmation } from "@/lib/confirmation";
import { prisma } from "@/lib/db";

const addToCartSchema = z.object({
  dishId: z.string().trim().min(1, "dishId is required."),
  quantity: z.number().int().positive("quantity must be a positive integer.").default(1),
});

async function loadFormattedCart(userId: string) {
  const cart = await prisma.cart.findUnique({
    where: { userId },
    include: {
      items: {
        include: {
          dish: {
            include: {
              restaurant: {
                select: {
                  id: true,
                  name: true,
                  city: true,
                  isOpen: true,
                },
              },
            },
          },
        },
        orderBy: { id: "asc" },
      },
    },
  });

  if (!cart || cart.items.length === 0) {
    return {
      cartId: cart?.id ?? null,
      restaurantId: null,
      restaurant: null,
      items: [],
      itemCount: 0,
      totalPrice: 0,
      updatedAt: cart?.updatedAt ?? null,
    };
  }

  const totalPrice = cart.items.reduce((sum, item) => sum + item.dish.price * item.quantity, 0);
  const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  const restaurant = cart.items[0].dish.restaurant;

  return {
    cartId: cart.id,
    restaurantId: restaurant.id,
    restaurant,
    items: cart.items.map((item) => ({
      id: item.id,
      dishId: item.dishId,
      name: item.dish.name,
      price: item.dish.price,
      quantity: item.quantity,
      lineTotal: item.dish.price * item.quantity,
      vegType: item.dish.vegType,
      allergens: item.dish.allergens,
      prepMinutes: item.dish.prepMinutes,
      restaurantId: item.dish.restaurantId,
    })),
    itemCount,
    totalPrice,
    updatedAt: cart.updatedAt,
  };
}

export async function GET(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const cart = await loadFormattedCart(auth.user.id);
    return Response.json(cart);
  } catch (err) {
    console.error("[GET /api/cart]", err);
    return Response.json({ error: "Internal server error loading cart." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const body = await req.json().catch(() => null);
    const parsed = addToCartSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "Invalid cart item payload.",
          details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        { status: 400 },
      );
    }

    const { dishId, quantity } = parsed.data;
    const dish = await prisma.dish.findUnique({
      where: { id: dishId },
      include: { restaurant: { select: { id: true, name: true } } },
    });

    if (!dish) {
      return Response.json({ error: `Dish "${dishId}" not found.` }, { status: 404 });
    }

    const cart = await prisma.cart.upsert({
      where: { userId: auth.user.id },
      update: {},
      create: { userId: auth.user.id },
      include: {
        items: {
          include: {
            dish: { select: { restaurantId: true, restaurant: { select: { name: true } } } },
          },
        },
      },
    });

    if (cart.items.length > 0 && cart.items[0].dish.restaurantId !== dish.restaurantId) {
      const existingRestaurant = cart.items[0].dish.restaurant.name;
      return Response.json(
        {
          error: `Your cart already contains items from "${existingRestaurant}". Clear your cart before adding dishes from "${dish.restaurant.name}".`,
          existingRestaurantId: cart.items[0].dish.restaurantId,
          attemptedRestaurantId: dish.restaurantId,
        },
        { status: 409 },
      );
    }

    const existingItem = cart.items.find((item) => item.dishId === dishId);
    if (existingItem) {
      await prisma.cartItem.update({
        where: { id: existingItem.id },
        data: { quantity: existingItem.quantity + quantity },
      });
    } else {
      await prisma.cartItem.create({
        data: {
          cartId: cart.id,
          dishId,
          quantity,
        },
      });
    }

    const updated = await loadFormattedCart(auth.user.id);
    return Response.json(updated, { status: 201 });
  } catch (err) {
    console.error("[POST /api/cart]", err);
    return Response.json({ error: "Internal server error updating cart." }, { status: 500 });
  }
}

/**
 * Generates a short-lived (5-minute) confirmation token for the current cart
 * so POST /api/orders can validate it before creating an order.
 */
export async function PATCH(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const cart = await loadFormattedCart(auth.user.id);
    if (!cart.cartId || cart.items.length === 0 || !cart.restaurantId) {
      return Response.json({ error: "Cannot finalize an empty cart." }, { status: 400 });
    }

    const { confirmationId, confirmationExpiresAt } = createCartConfirmation({
      userId: auth.user.id,
      cartId: cart.cartId,
      restaurantId: cart.restaurantId,
      totalPrice: cart.totalPrice,
    });

    return Response.json({
      confirmationId,
      confirmationExpiresAt,
      restaurantId: cart.restaurantId,
      restaurantIsOpen: cart.restaurant?.isOpen ?? false,
      totalPrice: cart.totalPrice,
      items: cart.items,
    });
  } catch (err) {
    console.error("[PATCH /api/cart]", err);
    return Response.json({ error: "Internal server error confirming cart." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireUser(req);
    if (auth.response) return auth.response;

    const url = new URL(req.url);
    let dishId = url.searchParams.get("dishId")?.trim() || null;

    if (!dishId) {
      const body = await req.json().catch(() => null);
      if (body && typeof body.dishId === "string" && body.dishId.trim()) {
        dishId = body.dishId.trim();
      }
    }

    const cart = await prisma.cart.findUnique({ where: { userId: auth.user.id } });
    if (cart) {
      if (dishId) {
        await prisma.cartItem.deleteMany({
          where: { cartId: cart.id, dishId },
        });
      } else {
        await prisma.cartItem.deleteMany({
          where: { cartId: cart.id },
        });
      }
    }

    const updated = await loadFormattedCart(auth.user.id);
    return Response.json(updated);
  } catch (err) {
    console.error("[DELETE /api/cart]", err);
    return Response.json({ error: "Internal server error clearing cart." }, { status: 500 });
  }
}
