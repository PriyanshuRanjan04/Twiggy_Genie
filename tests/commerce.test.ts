import { randomUUID } from "node:crypto";
import path from "node:path";
import { config as loadEnv } from "dotenv";
import { OrderStatus } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

loadEnv({ path: path.resolve(process.cwd(), ".env.local") });

import { GET as getCart, POST as postCart, PATCH as patchCart, DELETE as deleteCart } from "@/app/api/cart/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as mintEvalToken } from "@/app/api/eval/token/route";
import { GET as listOrders, POST as createOrder } from "@/app/api/orders/route";
import { GET as getOrder } from "@/app/api/orders/[id]/route";
import { GET as trackOrder } from "@/app/api/orders/[id]/track/route";
import { GET as searchRestaurants } from "@/app/api/restaurants/route";
import { GET as getMenu } from "@/app/api/restaurants/[id]/menu/route";
import { PATCH as patchMyProfile } from "@/app/api/users/me/route";
import { getUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { computeOrderProgress } from "@/lib/simulator";
import { getSupabaseServerClient } from "@/lib/supabase";

const createdUserIds: string[] = [];
const createdSupabaseAuthIds: string[] = [];

function jsonRequest(url: string, init: { method?: string; body?: unknown; token?: string } = {}) {
  const headers = new Headers();
  if (init.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (init.token) {
    headers.set("Authorization", `Bearer ${init.token}`);
  }
  return new Request(url, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

describe("Twiggy Genie Commerce API (Phase 3)", () => {
  let openRestaurants: Array<{ id: string; city: string; dishes: Array<{ id: string; price: number }> }> = [];
  let closedRestaurant: { id: string; dishes: Array<{ id: string }> } | null = null;
  let evalToken = "";
  let evalUserId = "";

  beforeAll(async () => {
    const safeDishWhere = {
      vegType: "VEG" as const,
      NOT: { allergens: { hasSome: ["gluten", "tree_nut"] } },
    };

    openRestaurants = await prisma.restaurant.findMany({
      where: {
        isOpen: true,
        dishes: { some: safeDishWhere },
      },
      take: 2,
      orderBy: { id: "asc" },
      select: {
        id: true,
        city: true,
        dishes: {
          where: safeDishWhere,
          take: 2,
          orderBy: { id: "asc" },
          select: { id: true, price: true },
        },
      },
    });

    closedRestaurant = await prisma.restaurant.findFirst({
      where: {
        isOpen: false,
        dishes: { some: safeDishWhere },
      },
      select: {
        id: true,
        dishes: {
          where: safeDishWhere,
          take: 1,
          select: { id: true },
        },
      },
    });

    expect(openRestaurants.length).toBeGreaterThanOrEqual(2);
    expect(closedRestaurant).not.toBeNull();
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }

    if (createdSupabaseAuthIds.length > 0) {
      const supabaseAdmin = getSupabaseServerClient();
      for (const authId of createdSupabaseAuthIds) {
        await supabaseAdmin.auth.admin.deleteUser(authId).catch(() => undefined);
      }
    }

    await prisma.$disconnect();
  });

  it("supports signup and login linked to Supabase Auth and Prisma User", async () => {
    const email = `test-commerce-${randomUUID()}@twiggy.test`;
    const password = "TestPassword123!";

    const signupRes = await signup(
      jsonRequest("http://localhost/api/auth/signup", {
        method: "POST",
        body: {
          email,
          password,
          address: "12.9716, 77.5946",
          city: "Bengaluru",
          diet: "VEG",
          allergens: ["peanuts"],
          defaultBudget: 400,
        },
      }),
    );

    expect(signupRes.status).toBe(201);
    const signupBody = await signupRes.json();
    expect(signupBody.user?.email).toBe(email);
    expect(signupBody.user?.supabaseAuthId).toBeTruthy();
    expect(signupBody.user?.isEvalUser).toBe(false);
    expect(signupBody.token).toBeTruthy();

    createdUserIds.push(signupBody.user.id);
    createdSupabaseAuthIds.push(signupBody.user.supabaseAuthId);

    const loginRes = await login(
      jsonRequest("http://localhost/api/auth/login", {
        method: "POST",
        body: { email, password },
      }),
    );

    expect(loginRes.status).toBe(200);
    const loginBody = await loginRes.json();
    expect(loginBody.token).toBeTruthy();
    expect(loginBody.user.id).toBe(signupBody.user.id);

    const resolvedUser = await getUserFromRequest(
      jsonRequest("http://localhost/api/cart", { token: loginBody.token }),
    );
    expect(resolvedUser?.id).toBe(signupBody.user.id);

    const badLoginRes = await login(
      jsonRequest("http://localhost/api/auth/login", {
        method: "POST",
        body: { email, password: "wrong-password" },
      }),
    );
    expect(badLoginRes.status).toBe(401);
  });

  it("mints an eval token and authenticates through the same auth path", async () => {
    const res = await mintEvalToken(
      jsonRequest("http://localhost/api/eval/token", {
        method: "POST",
        body: {
          diet: "veg",
          allergens: ["gluten", "tree_nut"],
          city: "Bengaluru",
          budget: 600,
        },
      }),
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(typeof body.token).toBe("string");
    evalToken = body.token;

    const user = await getUserFromRequest(
      jsonRequest("http://localhost/api/cart", { token: evalToken }),
    );
    expect(user).not.toBeNull();
    expect(user!.isEvalUser).toBe(true);
    expect(user!.supabaseAuthId).toBeNull();
    expect(user!.allergens).toEqual(["gluten", "tree_nut"]);
    evalUserId = user!.id;
    createdUserIds.push(evalUserId);

    const unauthCartRes = await getCart(jsonRequest("http://localhost/api/cart"));
    expect(unauthCartRes.status).toBe(401);

    const badTokenRes = await getCart(
      jsonRequest("http://localhost/api/cart", { token: "invalid.jwt.token" }),
    );
    expect(badTokenRes.status).toBe(401);
  });

  it("filters restaurants and menus while excluding closed restaurants and user allergens", async () => {
    const searchRes = await searchRestaurants(
      jsonRequest(`http://localhost/api/restaurants?city=Bengaluru&veg=veg`, { token: evalToken }),
    );
    expect(searchRes.status).toBe(200);
    const searchBody = await searchRes.json();

    expect(searchBody.restaurants.length).toBeGreaterThan(0);
    expect(searchBody.restaurants.every((r: { isOpen: boolean }) => r.isOpen)).toBe(true);
    expect(searchBody.meta.excludedAllergens).toEqual(["gluten", "tree_nut"]);
    expect(searchBody.meta.travelIncluded).toBe(false);
    expect(searchBody.meta.etaNote).toBeTruthy();
    expect(typeof searchBody.restaurants[0].eta).toBe("number");

    const withClosedRes = await searchRestaurants(
      jsonRequest("http://localhost/api/restaurants?includeClosed=true"),
    );
    const withClosedBody = await withClosedRes.json();
    expect(withClosedBody.restaurants.some((r: { isOpen: boolean }) => !r.isOpen)).toBe(true);

    const menuRes = await getMenu(
      jsonRequest("http://localhost/api/restaurants/R001/menu", { token: evalToken }),
      { params: Promise.resolve({ id: "R001" }) },
    );
    expect(menuRes.status).toBe(200);
    const menuBody = await menuRes.json();
    expect(menuBody.meta.excludedAllergens).toEqual(["gluten", "tree_nut"]);

    for (const dish of menuBody.dishes as Array<{ allergens: string[] }>) {
      const lower = dish.allergens.map((a) => a.toLowerCase());
      expect(lower).not.toContain("gluten");
      expect(lower).not.toContain("tree_nut");
    }
  });

  it("restricts cart items to a single restaurant until cleared", async () => {
    const firstDish = openRestaurants[0].dishes[0];
    const secondRestaurantDish = openRestaurants[1].dishes[0];

    const addFirst = await postCart(
      jsonRequest("http://localhost/api/cart", {
        method: "POST",
        token: evalToken,
        body: { dishId: firstDish.id, quantity: 2 },
      }),
    );
    expect(addFirst.status).toBe(201);
    const firstCart = await addFirst.json();
    expect(firstCart.restaurantId).toBe(openRestaurants[0].id);
    expect(firstCart.totalPrice).toBe(firstDish.price * 2);

    const addSecond = await postCart(
      jsonRequest("http://localhost/api/cart", {
        method: "POST",
        token: evalToken,
        body: { dishId: secondRestaurantDish.id, quantity: 1 },
      }),
    );
    expect(addSecond.status).toBe(409);

    const clearRes = await deleteCart(
      jsonRequest("http://localhost/api/cart", {
        method: "DELETE",
        token: evalToken,
      }),
    );
    expect(clearRes.status).toBe(200);
    const cleared = await clearRes.json();
    expect(cleared.items).toEqual([]);

    const addSecondAfterClear = await postCart(
      jsonRequest("http://localhost/api/cart", {
        method: "POST",
        token: evalToken,
        body: { dishId: secondRestaurantDish.id, quantity: 1 },
      }),
    );
    expect(addSecondAfterClear.status).toBe(201);
    const updatedCart = await addSecondAfterClear.json();
    expect(updatedCart.restaurantId).toBe(openRestaurants[1].id);
  });

  it("rejects orders for closed restaurants and handles confirmation + idempotency", async () => {
    // Clear cart first
    await deleteCart(jsonRequest("http://localhost/api/cart", { method: "DELETE", token: evalToken }));

    // Missing confirmationId rejected
    const missingConfirmRes = await createOrder(
      jsonRequest("http://localhost/api/orders", {
        method: "POST",
        token: evalToken,
        body: {},
      }),
    );
    expect(missingConfirmRes.status).toBe(400);

    // Closed restaurant rejected
    await postCart(
      jsonRequest("http://localhost/api/cart", {
        method: "POST",
        token: evalToken,
        body: { dishId: closedRestaurant!.dishes[0].id, quantity: 1 },
      }),
    );
    const closedConfirmRes = await patchCart(
      jsonRequest("http://localhost/api/cart", { method: "PATCH", token: evalToken }),
    );
    expect(closedConfirmRes.status).toBe(200);
    const closedConfirm = await closedConfirmRes.json();
    expect(closedConfirm.restaurantIsOpen).toBe(false);

    const closedOrderRes = await createOrder(
      jsonRequest("http://localhost/api/orders", {
        method: "POST",
        token: evalToken,
        body: { confirmationId: closedConfirm.confirmationId },
      }),
    );
    expect(closedOrderRes.status).toBe(400);

    // Clear and place a valid order from an open restaurant
    await deleteCart(jsonRequest("http://localhost/api/cart", { method: "DELETE", token: evalToken }));
    const openDish = openRestaurants[0].dishes[0];
    await postCart(
      jsonRequest("http://localhost/api/cart", {
        method: "POST",
        token: evalToken,
        body: { dishId: openDish.id, quantity: 1 },
      }),
    );

    const confirmRes = await patchCart(
      jsonRequest("http://localhost/api/cart", { method: "PATCH", token: evalToken }),
    );
    expect(confirmRes.status).toBe(200);
    const { confirmationId } = await confirmRes.json();

    const orderRes = await createOrder(
      jsonRequest("http://localhost/api/orders", {
        method: "POST",
        token: evalToken,
        body: { confirmationId },
      }),
    );
    expect(orderRes.status).toBe(201);
    const orderBody = await orderRes.json();
    expect(orderBody.idempotentReplay).toBe(false);
    expect(orderBody.order.totalPrice).toBe(openDish.price);

    // Reusing the same confirmationId returns the same order
    const replayRes = await createOrder(
      jsonRequest("http://localhost/api/orders", {
        method: "POST",
        token: evalToken,
        body: { confirmationId },
      }),
    );
    expect(replayRes.status).toBe(200);
    const replayBody = await replayRes.json();
    expect(replayBody.idempotentReplay).toBe(true);
    expect(replayBody.order.id).toBe(orderBody.order.id);

    // Fetch order list, detail, and track endpoints
    const listRes = await listOrders(jsonRequest("http://localhost/api/orders", { token: evalToken }));
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.orders.length).toBeGreaterThanOrEqual(1);

    const detailRes = await getOrder(
      jsonRequest(`http://localhost/api/orders/${orderBody.order.id}`, { token: evalToken }),
      { params: Promise.resolve({ id: orderBody.order.id }) },
    );
    expect(detailRes.status).toBe(200);

    const trackRes = await trackOrder(
      jsonRequest(`http://localhost/api/orders/${orderBody.order.id}/track`, { token: evalToken }),
      { params: Promise.resolve({ id: orderBody.order.id }) },
    );
    expect(trackRes.status).toBe(200);
    const trackBody = await trackRes.json();
    expect(trackBody.orderId).toBe(orderBody.order.id);
    expect(typeof trackBody.estimatedMinutesRemaining).toBe("number");
  });

  it("advances simulated order status across elapsed timestamps", () => {
    const createdAt = new Date("2026-01-01T12:00:00Z");
    const order = { id: "sim-order-1", status: OrderStatus.PLACED, createdAt };

    const atStart = computeOrderProgress(order, 20, new Date("2026-01-01T12:00:10Z"));
    expect(atStart.status).toBe(OrderStatus.PLACED);

    const atLate = computeOrderProgress(order, 20, new Date("2026-01-01T13:00:00Z"));
    expect(atLate.status).toBe(OrderStatus.DELIVERED);
    expect(atLate.isTerminal).toBe(true);
    expect(atLate.estimatedMinutesRemaining).toBe(0);

    const cancelled = computeOrderProgress(
      { ...order, status: OrderStatus.CANCELLED },
      20,
      new Date("2026-01-01T13:00:00Z"),
    );
    expect(cancelled.status).toBe(OrderStatus.CANCELLED);
    expect(cancelled.isTerminal).toBe(true);
  });

  it("ignores spoofed userId/id in PATCH /api/users/me and only updates the authenticated user", async () => {
    // Create a separate victim user whose profile must remain untouched
    const victim = await prisma.user.create({
      data: {
        email: `victim-${randomUUID()}@eval.twiggy.local`,
        supabaseAuthId: null,
        address: "Victim Original Address",
        city: "Mumbai",
        diet: "JAIN",
        allergens: ["peanut"],
        defaultBudget: 300,
        isEvalUser: true,
      },
    });
    createdUserIds.push(victim.id);

    // Tamper with userId/id/email/isEvalUser using evalToken (authenticated as evalUserId)
    const patchRes = await patchMyProfile(
      jsonRequest("http://localhost/api/users/me", {
        method: "PATCH",
        token: evalToken,
        body: {
          userId: victim.id,
          id: victim.id,
          email: "hacked@example.com",
          isEvalUser: false,
          defaultBudget: 1234,
          city: "Pune",
          allergens: ["Gluten"],
        },
      }),
    );
    expect(patchRes.status).toBe(200);
    const patchBody = await patchRes.json();
    expect(patchBody.user.id).toBe(evalUserId);
    expect(patchBody.user.defaultBudget).toBe(1234);
    expect(patchBody.user.city).toBe("Pune");
    expect(patchBody.user.allergens).toEqual(["gluten"]);
    expect(patchBody.user.email).not.toBe("hacked@example.com");
    expect(patchBody.user.isEvalUser).toBe(true);

    // Confirm victim's profile row was completely untouched
    const victimAfter = await prisma.user.findUnique({ where: { id: victim.id } });
    expect(victimAfter).not.toBeNull();
    expect(victimAfter!.address).toBe("Victim Original Address");
    expect(victimAfter!.city).toBe("Mumbai");
    expect(victimAfter!.diet).toBe("JAIN");
    expect(victimAfter!.allergens).toEqual(["peanut"]);
    expect(victimAfter!.defaultBudget).toBe(300);

    // Unauthenticated PATCH must be rejected with 401
    const unauthRes = await patchMyProfile(
      jsonRequest("http://localhost/api/users/me", {
        method: "PATCH",
        body: { defaultBudget: 999 },
      }),
    );
    expect(unauthRes.status).toBe(401);
  });

  it("rejects allergen-violating additions on REST POST /api/cart (parity with MCP add_to_cart)", async () => {
    const tokenRes = await mintEvalToken(
      jsonRequest("http://localhost/api/eval/token", {
        method: "POST",
        body: { diet: "VEG", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
      }),
    );
    const { token: allergenToken } = await tokenRes.json();
    const resolved = await getUserFromRequest(
      jsonRequest("http://localhost/api/cart", { token: allergenToken }),
    );
    if (resolved) createdUserIds.push(resolved.id);

    const peanutDish = await prisma.dish.findFirst({
      where: {
        vegType: "VEG",
        allergens: { has: "peanut" },
        restaurant: { isOpen: true },
      },
    });
    expect(peanutDish).not.toBeNull();

    const blockedRes = await postCart(
      jsonRequest("http://localhost/api/cart", {
        method: "POST",
        token: allergenToken,
        body: { dishId: peanutDish!.id, quantity: 1 },
      }),
    );
    expect(blockedRes.status).toBe(400);
    const blockedBody = await blockedRes.json();
    expect(blockedBody.code).toBe("ALLERGEN_VIOLATION");
  });
});
