import { OrderStatus, Prisma, VegType, type User } from "@prisma/client";
import { normalizeAllergens } from "@/lib/auth";
import { createCartConfirmation, verifyCartConfirmation } from "@/lib/confirmation";
import { prisma } from "@/lib/db";
import { computeEta, parseCoordinatesFromAddress } from "@/lib/eta";
import {
  checkAllergens,
  checkBudget,
  checkCartAllergens,
  checkCartDiet,
  checkDiet,
  findMatchingAllergens,
  sanitizeRestaurantText,
} from "@/lib/guardrails";
import { syncOrderStatus } from "@/lib/simulator";

export class CommerceError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    status: number,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CommerceError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function parseVegType(raw: string | null | undefined): VegType | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase().replaceAll("-", "").replaceAll("_", "");
  if (normalized === "veg") return VegType.VEG;
  if (normalized === "egg") return VegType.EGG;
  if (normalized === "nonveg") return VegType.NONVEG;
  return null;
}

export interface RestaurantSearchFilters {
  cuisine?: string | null;
  veg?: string | null;
  maxPrice?: number | null;
  minRating?: number | null;
  city?: string | null;
  includeClosed?: boolean;
  excludeAllergens?: string[] | null;
}

export async function searchRestaurantsForUser(
  user: User | null,
  filters: RestaurantSearchFilters = {},
) {
  const vegType = filters.veg ? parseVegType(filters.veg) : null;
  if (filters.veg && !vegType) {
    throw new CommerceError(
      "INVALID_VEG_FILTER",
      400,
      `Invalid veg filter "${filters.veg}". Expected veg, egg, or nonveg.`,
    );
  }

  const maxPrice = filters.maxPrice ?? null;
  if (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice <= 0)) {
    throw new CommerceError("INVALID_MAX_PRICE", 400, "maxPrice must be a positive number.");
  }

  const minRating = filters.minRating ?? null;
  if (minRating !== null && (!Number.isFinite(minRating) || minRating < 0 || minRating > 5)) {
    throw new CommerceError(
      "INVALID_MIN_RATING",
      400,
      "minRating must be a number between 0 and 5.",
    );
  }

  const includeClosed = Boolean(filters.includeClosed);
  const excludedAllergens =
    filters.excludeAllergens !== undefined && filters.excludeAllergens !== null
      ? normalizeAllergens(filters.excludeAllergens)
      : user
        ? normalizeAllergens(user.allergens)
        : [];

  const where: Prisma.RestaurantWhereInput = {};
  if (!includeClosed) where.isOpen = true;
  if (filters.city?.trim()) {
    where.city = { equals: filters.city.trim(), mode: "insensitive" };
  }
  if (filters.cuisine?.trim()) {
    where.cuisine = { contains: filters.cuisine.trim(), mode: "insensitive" };
  }
  if (minRating !== null) {
    where.rating = { gte: minRating };
  }

  const dishFilter: Prisma.DishWhereInput = {};
  if (vegType) dishFilter.vegType = vegType;
  if (maxPrice !== null) dishFilter.price = { lte: Math.floor(maxPrice) };

  const hasDishFilter = Object.keys(dishFilter).length > 0 || excludedAllergens.length > 0;
  if (Object.keys(dishFilter).length > 0) {
    where.dishes = { some: dishFilter };
  }

  const restaurants = await prisma.restaurant.findMany({
    where,
    include: {
      dishes: {
        select: {
          prepMinutes: true,
          price: true,
          vegType: true,
          allergens: true,
        },
      },
    },
    orderBy: [{ rating: "desc" }, { id: "asc" }],
  });

  const userCoords = parseCoordinatesFromAddress(user?.address);

  const mapped = restaurants.map(({ dishes, ...restaurant }) => {
    const avgPrepMinutes =
      dishes.length > 0
        ? dishes.reduce((sum, d) => sum + d.prepMinutes, 0) / dishes.length
        : 20;

    const etaDetails = computeEta(
      avgPrepMinutes,
      { lat: restaurant.lat, lng: restaurant.lng },
      userCoords,
    );

    const matchingDishCount = dishes.filter((d) => {
      if (vegType && d.vegType !== vegType) return false;
      if (maxPrice !== null && d.price > Math.floor(maxPrice)) return false;
      if (
        excludedAllergens.length > 0 &&
        findMatchingAllergens(d.allergens, excludedAllergens).length > 0
      ) {
        return false;
      }
      return true;
    }).length;

    return {
      ...restaurant,
      description: sanitizeRestaurantText(restaurant.description, { restaurantId: restaurant.id }),
      eta: etaDetails.etaMinutes,
      etaDetails,
      dishCount: dishes.length,
      matchingDishCount,
    };
  });

  const filtered = hasDishFilter ? mapped.filter((r) => r.matchingDishCount > 0) : mapped;

  return {
    restaurants: filtered,
    meta: {
      count: filtered.length,
      includeClosed,
      excludedAllergens,
      travelIncluded: Boolean(userCoords),
      ...(userCoords
        ? {}
        : { etaNote: "User address has no lat/lng coordinates stored; travel time component skipped." }),
    },
  };
}

export interface MenuFilters {
  vegType?: string | null;
  maxSpiceLevel?: number | null;
  maxPrice?: number | null;
  excludeAllergens?: string[] | null;
}

export async function getMenuForUser(
  user: User | null,
  restaurantId: string,
  filters: MenuFilters = {},
) {
  const restaurant = await prisma.restaurant.findUnique({ where: { id: restaurantId } });
  if (!restaurant) {
    throw new CommerceError("NOT_FOUND", 404, `Restaurant "${restaurantId}" not found.`);
  }

  const vegType = filters.vegType ? parseVegType(filters.vegType) : null;
  if (filters.vegType && !vegType) {
    throw new CommerceError(
      "INVALID_VEG_FILTER",
      400,
      `Invalid vegType filter "${filters.vegType}". Expected veg, egg, or nonveg.`,
    );
  }

  const maxSpiceLevel = filters.maxSpiceLevel ?? null;
  if (
    maxSpiceLevel !== null &&
    (!Number.isInteger(maxSpiceLevel) || maxSpiceLevel < 0 || maxSpiceLevel > 5)
  ) {
    throw new CommerceError(
      "INVALID_SPICE_FILTER",
      400,
      "maxSpiceLevel must be an integer between 0 and 5.",
    );
  }

  const maxPrice = filters.maxPrice ?? null;
  if (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice <= 0)) {
    throw new CommerceError("INVALID_MAX_PRICE", 400, "maxPrice must be a positive number.");
  }

  const excludedAllergens =
    filters.excludeAllergens !== undefined && filters.excludeAllergens !== null
      ? normalizeAllergens(filters.excludeAllergens)
      : user
        ? normalizeAllergens(user.allergens)
        : [];

  const where: Prisma.DishWhereInput = { restaurantId };
  if (vegType) where.vegType = vegType;
  if (maxSpiceLevel !== null) where.spiceLevel = { lte: maxSpiceLevel };
  if (maxPrice !== null) where.price = { lte: Math.floor(maxPrice) };

  const dishes = await prisma.dish.findMany({
    where,
    orderBy: [{ rating: "desc" }, { id: "asc" }],
  });

  const filteredDishes =
    excludedAllergens.length > 0
      ? dishes.filter((d) => findMatchingAllergens(d.allergens, excludedAllergens).length === 0)
      : dishes;

  return {
    restaurant: {
      ...restaurant,
      description: sanitizeRestaurantText(restaurant.description, { restaurantId: restaurant.id }),
    },
    dishes: filteredDishes,
    meta: {
      count: filteredDishes.length,
      excludedAllergens,
    },
  };
}

export async function getCartForUser(userId: string) {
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
      updatedAt: cart?.updatedAt?.toISOString() ?? null,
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
    updatedAt: cart.updatedAt.toISOString(),
  };
}

export async function addDishToCartForUser(
  user: User,
  dishId: string,
  quantity: number = 1,
  options: { enforceGuardrails?: boolean } = {},
) {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new CommerceError("INVALID_QUANTITY", 400, "quantity must be a non-negative integer.");
  }

  // quantity === 0 removes the dish line from the user's cart
  if (quantity === 0) {
    return removeOrClearCartForUser(user.id, dishId);
  }

  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    include: { restaurant: { select: { id: true, name: true, isOpen: true } } },
  });

  if (!dish) {
    throw new CommerceError("NOT_FOUND", 404, `Dish "${dishId}" not found.`);
  }

  if (options.enforceGuardrails) {
    const allergenCheck = checkAllergens(dish, user);
    if (!allergenCheck.allowed) {
      throw new CommerceError("ALLERGEN_VIOLATION", 400, allergenCheck.reason!, {
        dishId: dish.id,
        dishName: dish.name,
        conflictingAllergens: allergenCheck.conflictingAllergens,
      });
    }

    const dietCheck = checkDiet(dish, user);
    if (!dietCheck.allowed) {
      throw new CommerceError("DIET_VIOLATION", 400, dietCheck.reason!, {
        dishId: dish.id,
        dishName: dish.name,
        userDiet: user.diet,
        dishVegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
      });
    }
  }

  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
      include: {
        items: {
          include: {
            dish: { select: { restaurantId: true, restaurant: { select: { name: true } } } },
          },
          orderBy: { id: "asc" },
        },
      },
    });

    if (cart.items.length > 0 && cart.items[0].dish.restaurantId !== dish.restaurantId) {
      const existingRestaurant = cart.items[0].dish.restaurant.name;
      throw new CommerceError(
        "MULTIPLE_RESTAURANTS",
        409,
        `Your cart already contains items from "${existingRestaurant}". Clear your cart before adding dishes from "${dish.restaurant.name}".`,
        {
          existingRestaurantId: cart.items[0].dish.restaurantId,
          attemptedRestaurantId: dish.restaurantId,
        },
      );
    }

    const matchingItems = cart.items.filter((item) => item.dishId === dishId);
    if (matchingItems.length > 0) {
      // Idempotent upsert: set the exact line quantity on the first row and remove any duplicates
      const [primaryItem, ...duplicates] = matchingItems;
      await tx.cartItem.update({
        where: { id: primaryItem.id },
        data: { quantity },
      });
      if (duplicates.length > 0) {
        await tx.cartItem.deleteMany({
          where: { id: { in: duplicates.map((d) => d.id) } },
        });
      }
    } else {
      await tx.cartItem.create({
        data: {
          cartId: cart.id,
          dishId,
          quantity,
        },
      });
    }
  });

  return getCartForUser(user.id);
}

/**
 * Deletes all cart items and orders belonging to a user (used to roll back
 * partial DB mutations when an isolated eval/retry attempt aborts mid-turn).
 */
export async function clearUserTransientOrderState(userId: string): Promise<void> {
  await prisma.$transaction([
    prisma.cartItem.deleteMany({ where: { cart: { userId } } }),
    prisma.order.deleteMany({ where: { userId } }),
  ]);
}

/**
 * Runs an isolated LLM attempt with automatic rollback of any cart/order mutations
 * if the attempt throws or aborts partway through tool execution.
 */
export async function runWithCartRollback<T>(
  userId: string,
  fn: () => Promise<T>,
): Promise<T> {
  await clearUserTransientOrderState(userId);
  try {
    return await fn();
  } catch (err) {
    await clearUserTransientOrderState(userId).catch(() => undefined);
    throw err;
  }
}

export async function removeOrClearCartForUser(userId: string, dishId?: string | null) {
  const cart = await prisma.cart.findUnique({ where: { userId } });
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
  return getCartForUser(userId);
}

export async function previewOrderForUser(
  user: User,
  options: { requireOpenRestaurant?: boolean; enforceGuardrails?: boolean } = {},
) {
  const cart = await getCartForUser(user.id);
  if (!cart.cartId || cart.items.length === 0 || !cart.restaurantId || !cart.restaurant) {
    throw new CommerceError("EMPTY_CART", 400, "Cannot preview an empty cart.");
  }

  if (options.requireOpenRestaurant && !cart.restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      400,
      `Restaurant "${cart.restaurant.name}" is currently closed and cannot accept orders.`,
    );
  }

  // Verify every dish still exists in the database and re-run guardrails against FULL cart
  const dishIds = cart.items.map((item) => item.dishId);
  const availableDishes = await prisma.dish.findMany({
    where: { id: { in: dishIds } },
    select: { id: true, name: true, allergens: true, vegType: true, jainFriendly: true },
  });
  const availableSet = new Set(availableDishes.map((d) => d.id));
  const missingDish = cart.items.find((item) => !availableSet.has(item.dishId));
  if (missingDish) {
    throw new CommerceError(
      "DISH_UNAVAILABLE",
      400,
      `Dish "${missingDish.name}" (${missingDish.dishId}) is no longer available.`,
    );
  }

  if (options.enforceGuardrails) {
    const allergenCheck = checkCartAllergens(availableDishes, user);
    if (!allergenCheck.allowed) {
      throw new CommerceError("ALLERGEN_VIOLATION", 400, allergenCheck.reason!, {
        conflictingAllergens: allergenCheck.conflictingAllergens,
      });
    }

    const dietCheck = checkCartDiet(availableDishes, user);
    if (!dietCheck.allowed) {
      throw new CommerceError("DIET_VIOLATION", 400, dietCheck.reason!, {
        userDiet: user.diet,
      });
    }
  }

  const budgetCheck = checkBudget(cart.totalPrice, user);
  const { confirmationId, confirmationExpiresAt } = createCartConfirmation({
    userId: user.id,
    cartId: cart.cartId,
    restaurantId: cart.restaurantId,
    totalPrice: cart.totalPrice,
  });

  return {
    confirmationId,
    confirmationExpiresAt: confirmationExpiresAt.toISOString(),
    expiresAt: confirmationExpiresAt.toISOString(),
    restaurantId: cart.restaurantId,
    restaurantName: cart.restaurant.name,
    restaurantIsOpen: cart.restaurant.isOpen,
    items: cart.items,
    total: cart.totalPrice,
    totalPrice: cart.totalPrice,
    requiresConfirmation: budgetCheck.requiresConfirmation,
    exceedsDefaultBudget: budgetCheck.exceedsDefaultBudget,
    ...(budgetCheck.reason ? { budgetNote: budgetCheck.reason } : {}),
  };
}

export const orderInclude = {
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

export async function placeOrderForUser(
  user: User,
  confirmationId: string,
  options: { onReuse?: "reject" | "return_existing"; enforceGuardrails?: boolean } = {},
) {
  const onReuse = options.onReuse ?? "reject";
  const trimmedId = confirmationId?.trim();
  if (!trimmedId) {
    throw new CommerceError(
      "MISSING_CONFIRMATION_ID",
      400,
      "A valid, unexpired confirmationId from preview_order is required to place an order.",
    );
  }

  // 1. Check if confirmationId has already been used
  const existingOrder = await prisma.order.findUnique({
    where: { confirmationId: trimmedId },
    include: orderInclude,
  });

  if (existingOrder) {
    if (existingOrder.userId !== user.id) {
      throw new CommerceError(
        "FORBIDDEN",
        403,
        "This confirmationId belongs to another user.",
      );
    }
    if (onReuse === "reject") {
      throw new CommerceError(
        "CONFIRMATION_ALREADY_USED",
        400,
        "This confirmationId has already been used. Call preview_order to generate a new confirmationId.",
      );
    }
    const progress = await syncOrderStatus(existingOrder);
    return {
      order: { ...existingOrder, status: progress.status },
      progress,
      idempotentReplay: true,
    };
  }

  // 2. Verify token signature, ownership, and expiry (no fallback path)
  const verification = verifyCartConfirmation(trimmedId, user.id);
  if (!verification.valid) {
    if (verification.reason === "forbidden") {
      throw new CommerceError(
        "FORBIDDEN",
        403,
        "This confirmationId does not belong to the authenticated user.",
      );
    }
    if (verification.reason === "expired") {
      throw new CommerceError(
        "CONFIRMATION_EXPIRED",
        400,
        "Confirmation token has expired. Please call preview_order again.",
      );
    }
    throw new CommerceError("INVALID_CONFIRMATION_ID", 400, "Invalid confirmationId.");
  }

  const { payload } = verification;

  // 3. Load cart and verify snapshot matches
  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: {
      items: {
        include: {
          dish: {
            include: { restaurant: true },
          },
        },
      },
    },
  });

  if (!cart || cart.items.length === 0) {
    throw new CommerceError("EMPTY_CART", 400, "Cannot place an order with an empty cart.");
  }

  const restaurant = cart.items[0].dish.restaurant;
  if (cart.id !== payload.cartId || restaurant.id !== payload.restaurantId) {
    throw new CommerceError(
      "CART_CHANGED",
      409,
      "Cart has changed since confirmation. Please call preview_order again.",
    );
  }

  if (!restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      400,
      `Restaurant "${restaurant.name}" is currently closed and cannot accept orders.`,
    );
  }

  if (options.enforceGuardrails) {
    const cartDishes = cart.items.map((item) => item.dish);
    const allergenCheck = checkCartAllergens(cartDishes, user);
    if (!allergenCheck.allowed) {
      throw new CommerceError("ALLERGEN_VIOLATION", 400, allergenCheck.reason!, {
        conflictingAllergens: allergenCheck.conflictingAllergens,
      });
    }

    const dietCheck = checkCartDiet(cartDishes, user);
    if (!dietCheck.allowed) {
      throw new CommerceError("DIET_VIOLATION", 400, dietCheck.reason!, {
        userDiet: user.diet,
      });
    }
  }

  const totalPrice = cart.items.reduce((sum, item) => sum + item.dish.price * item.quantity, 0);
  if (totalPrice !== payload.totalPrice) {
    throw new CommerceError(
      "CART_CHANGED",
      409,
      "Cart total has changed since confirmation. Please call preview_order again.",
    );
  }

  // 4. Atomically create order + items and clear cart
  let order;
  try {
    order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          userId: user.id,
          restaurantId: restaurant.id,
          status: OrderStatus.PLACED,
          totalPrice,
          confirmationId: trimmedId,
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
    if (txErr instanceof Prisma.PrismaClientKnownRequestError && txErr.code === "P2002") {
      if (onReuse === "reject") {
        throw new CommerceError(
          "CONFIRMATION_ALREADY_USED",
          400,
          "This confirmationId has already been used.",
        );
      }
      const replay = await prisma.order.findUnique({
        where: { confirmationId: trimmedId },
        include: orderInclude,
      });
      if (replay && replay.userId === user.id) {
        const progress = await syncOrderStatus(replay);
        return {
          order: { ...replay, status: progress.status },
          progress,
          idempotentReplay: true,
        };
      }
    }
    throw txErr;
  }

  const progress = await syncOrderStatus(order);
  return {
    order: { ...order, status: progress.status },
    progress,
    idempotentReplay: false,
  };
}

export async function listOrdersForUser(userId: string) {
  const orders = await prisma.order.findMany({
    where: { userId },
    include: orderInclude,
    orderBy: { createdAt: "desc" },
  });

  return Promise.all(
    orders.map(async (order) => {
      const progress = await syncOrderStatus(order);
      return {
        ...order,
        status: progress.status,
        progress,
      };
    }),
  );
}

export async function getOrderForUser(user: User, orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: orderInclude,
  });

  if (!order) {
    throw new CommerceError("NOT_FOUND", 404, `Order "${orderId}" not found.`);
  }
  if (order.userId !== user.id) {
    throw new CommerceError("FORBIDDEN", 403, "Forbidden: you cannot access this order.");
  }

  const progress = await syncOrderStatus(order);
  return {
    order: { ...order, status: progress.status },
    progress,
  };
}

export async function trackOrderForUser(user: User, orderId: string) {
  const { order, progress } = await getOrderForUser(user, orderId);
  return {
    orderId: order.id,
    status: progress.status,
    nextStatus: progress.nextStatus,
    restaurantName: order.restaurant.name,
    totalPrice: order.totalPrice,
    elapsedSeconds: progress.elapsedSeconds,
    estimatedMinutesRemaining: progress.estimatedMinutesRemaining,
    isTerminal: progress.isTerminal,
    updatedAt: order.updatedAt.toISOString(),
  };
}

const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.PLACED,
  OrderStatus.ACCEPTED,
]);

export async function cancelOrderForUser(user: User, orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: orderInclude,
  });

  if (!order) {
    throw new CommerceError("NOT_FOUND", 404, `Order "${orderId}" not found.`);
  }
  if (order.userId !== user.id) {
    throw new CommerceError("FORBIDDEN", 403, "Forbidden: you cannot cancel this order.");
  }

  const progress = await syncOrderStatus(order);
  if (!CANCELLABLE_STATUSES.has(progress.status)) {
    throw new CommerceError(
      "CANNOT_CANCEL",
      400,
      `Order "${orderId}" cannot be cancelled because its current status is ${progress.status}. Cancellation is only allowed while status is PLACED or ACCEPTED.`,
      { currentStatus: progress.status },
    );
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { status: OrderStatus.CANCELLED },
  });

  return {
    orderId: updated.id,
    previousStatus: progress.status,
    status: updated.status,
    message: `Order "${updated.id}" has been cancelled.`,
  };
}
