import crypto from 'node:crypto';
import { config } from '../../config.js';
import { pool } from '../../db/pool.js';

export type GatewayFinalStatus = 'confirmed' | 'declined';

export interface GatewayBehavior {
  finalStatus: GatewayFinalStatus;
  minMs: number;
  maxMs: number;
}

export interface ScheduledGatewayPayment {
  finalStatus: GatewayFinalStatus;
  delayMs: number;
}

const CARD_NUMBER_REGEX = /^\d{16}$/;
const pendingTimers = new Set<NodeJS.Timeout>();

export function isValidCardNumber(cardNumber: string): boolean {
  return typeof cardNumber === 'string' && CARD_NUMBER_REGEX.test(cardNumber);
}

export function resolveGatewayBehavior(cardNumber: string): GatewayBehavior {
  const fastMinMs = config.gatewayFastMinMs;
  const fastMaxMs = Math.max(fastMinMs, config.gatewayFastMaxMs);
  const slowMinMs = config.gatewaySlowMinMs;
  const slowMaxMs = Math.max(slowMinMs, config.gatewaySlowMaxMs);

  const suffix = cardNumber.slice(-4);

  switch (suffix) {
    case '0001':
      return {
        finalStatus: 'confirmed',
        minMs: fastMinMs,
        maxMs: fastMaxMs
      };
    case '0002':
      return {
        finalStatus: 'declined',
        minMs: fastMinMs,
        maxMs: fastMaxMs
      };
    case '0003':
      return {
        finalStatus: 'confirmed',
        minMs: slowMinMs,
        maxMs: slowMaxMs
      };
    case '0004':
      return {
        finalStatus: 'declined',
        minMs: slowMinMs,
        maxMs: slowMaxMs
      };
    default:
      return {
        finalStatus: 'declined',
        minMs: fastMinMs,
        maxMs: fastMaxMs
      };
  }
}

function pickRandomDelayMs(minMs: number, maxMs: number): number {
  const safeMin = Math.max(0, Math.floor(minMs));
  const safeMax = Math.max(safeMin, Math.floor(maxMs));
  if (safeMin === safeMax) {
    return safeMin;
  }
  return crypto.randomInt(safeMin, safeMax + 1);
}

async function applyGatewayResult(
  ticketId: string,
  finalStatus: GatewayFinalStatus
): Promise<void> {
  try {
    await pool.query(
      `UPDATE tickets
       SET status = $1, updated_at = NOW()
       WHERE id = $2 AND status = 'pending'`,
      [finalStatus, ticketId]
    );
  } catch (err) {
    if (config.nodeEnv !== 'test') {
      console.error(
        `[catraca:gateway] Failed to update ticket ${ticketId} to ${finalStatus}:`,
        err
      );
    }
  }
}

export function scheduleGatewayPayment(
  ticketId: string,
  cardNumber: string
): ScheduledGatewayPayment {
  const behavior = resolveGatewayBehavior(cardNumber);
  const delayMs = pickRandomDelayMs(behavior.minMs, behavior.maxMs);

  const timer = setTimeout(() => {
    pendingTimers.delete(timer);
    void applyGatewayResult(ticketId, behavior.finalStatus);
  }, delayMs);

  pendingTimers.add(timer);

  return {
    finalStatus: behavior.finalStatus,
    delayMs
  };
}

export function clearPendingGatewayTimers(): void {
  for (const timer of pendingTimers) {
    clearTimeout(timer);
  }
  pendingTimers.clear();
}

export function getPendingGatewayTimerCount(): number {
  return pendingTimers.size;
}
