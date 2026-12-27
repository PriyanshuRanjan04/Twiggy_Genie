import { createHash } from "node:crypto";
import { OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/db";

export const ORDER_LIFECYCLE: OrderStatus[] = [
  OrderStatus.PLACED,
  OrderStatus.ACCEPTED,
  OrderStatus.PREPARING,
  OrderStatus.OUT_FOR_DELIVERY,
  OrderStatus.DELIVERED,
];

export interface OrderProgress {
  status: OrderStatus;
  nextStatus: OrderStatus | null;
  elapsedSeconds: number;
  estimatedMinutesRemaining: number;
  isTerminal: boolean;
  stageThresholdsSeconds: Record<Exclude<OrderStatus, "CANCELLED">, number>;
}

/**
 * Deterministic jitter in [-0.2, +0.2] derived from orderId and stage index,
 * so each order has slightly varied but monotonic, repeatable stage timings.
 */
function deterministicJitter(orderId: string, stageIndex: number): number {
  const hash = createHash("sha256").update(`${orderId}:${stageIndex}`).digest();
  const ratio = hash[0] / 255; // 0..1
  return 0.8 + ratio * 0.4; // 0.8..1.2
}

/**
 * Computes the cumulative elapsed seconds needed to enter each lifecycle stage.
 * Roughly prepMinutes/4 per stage (with slight deterministic jitter).
 */
export function buildStageThresholdsSeconds(
  orderId: string,
  prepMinutes: number,
): Record<Exclude<OrderStatus, "CANCELLED">, number> {
  const safePrepMinutes = Math.max(4, prepMinutes);
  const baseStageSeconds = (safePrepMinutes / 4) * 60;

  const acceptedAt = Math.round(baseStageSeconds * deterministicJitter(orderId, 1));
  const preparingAt = acceptedAt + Math.round(baseStageSeconds * deterministicJitter(orderId, 2));
  const outForDeliveryAt =
    preparingAt + Math.round(baseStageSeconds * deterministicJitter(orderId, 3));
  const deliveredAt =
    outForDeliveryAt + Math.round(baseStageSeconds * deterministicJitter(orderId, 4));

  return {
    PLACED: 0,
    ACCEPTED: acceptedAt,
    PREPARING: preparingAt,
    OUT_FOR_DELIVERY: outForDeliveryAt,
    DELIVERED: deliveredAt,
  };
}

/**
 * Pure timestamp-based order-status computation (no background cron required).
 * Given an order's id, current stored status, createdAt timestamp, and prepMinutes,
 * returns the computed status and remaining delivery time.
 */
export function computeOrderProgress(
  order: { id: string; status: OrderStatus; createdAt: Date },
  prepMinutes: number = 20,
  now: Date = new Date(),
): OrderProgress {
  const stageThresholdsSeconds = buildStageThresholdsSeconds(order.id, prepMinutes);
  const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - order.createdAt.getTime()) / 1000));

  if (order.status === OrderStatus.CANCELLED) {
    return {
      status: OrderStatus.CANCELLED,
      nextStatus: null,
      elapsedSeconds,
      estimatedMinutesRemaining: 0,
      isTerminal: true,
      stageThresholdsSeconds,
    };
  }

  let computedStatus: OrderStatus = OrderStatus.PLACED;
  for (const stage of ORDER_LIFECYCLE) {
    if (stage === OrderStatus.CANCELLED) continue;
    if (elapsedSeconds >= stageThresholdsSeconds[stage]) {
      computedStatus = stage;
    }
  }

  // Never regress behind an already-persisted status
  const currentIdx = ORDER_LIFECYCLE.indexOf(order.status);
  const computedIdx = ORDER_LIFECYCLE.indexOf(computedStatus);
  const finalIdx = Math.max(currentIdx, computedIdx);
  const finalStatus = ORDER_LIFECYCLE[finalIdx] ?? OrderStatus.PLACED;
  const nextStatus = finalIdx < ORDER_LIFECYCLE.length - 1 ? ORDER_LIFECYCLE[finalIdx + 1] : null;

  const remainingSeconds =
    finalStatus === OrderStatus.DELIVERED
      ? 0
      : Math.max(0, stageThresholdsSeconds.DELIVERED - elapsedSeconds);

  return {
    status: finalStatus,
    nextStatus,
    elapsedSeconds,
    estimatedMinutesRemaining: Math.ceil(remainingSeconds / 60),
    isTerminal: finalStatus === OrderStatus.DELIVERED,
    stageThresholdsSeconds,
  };
}

/**
 * Evaluates an order's elapsed time and persists the advanced status if it changed.
 */
export async function syncOrderStatus(
  order: {
    id: string;
    status: OrderStatus;
    createdAt: Date;
    items: Array<{ dish: { prepMinutes: number } }>;
  },
  now: Date = new Date(),
): Promise<OrderProgress> {
  const prepMinutes =
    order.items.length > 0
      ? Math.max(...order.items.map((item) => item.dish.prepMinutes))
      : 20;

  const progress = computeOrderProgress(order, prepMinutes, now);

  if (progress.status !== order.status) {
    await prisma.order.update({
      where: { id: order.id },
      data: { status: progress.status },
    });
  }

  return progress;
}
