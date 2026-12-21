import type { SessionUser } from '../../shared/types.js';
import type { EventWithAvailability } from './service.js';

export interface StorefrontPurchaseSlotContext {
  event: EventWithAvailability;
  user: SessionUser | null;
}

export type StorefrontPurchaseSlotRenderer = (
  ctx: StorefrontPurchaseSlotContext
) => string;

export interface ManagementExtensionContext {
  event: EventWithAvailability;
  user: SessionUser;
  checkinMessage?: string | null;
  checkinOk?: boolean | null;
}

export type ManagementSectionProvider = (
  ctx: ManagementExtensionContext
) => Promise<string> | string;

export interface ManagementExtensions {
  dashboard?: ManagementSectionProvider | null;
  checkin?: ManagementSectionProvider | null;
  cancellation?: ManagementSectionProvider | null;
}

export interface ResolvedManagementSections {
  dashboardHtml: string;
  checkinHtml: string;
  cancellationHtml: string;
}

let storefrontPurchaseSlot: StorefrontPurchaseSlotRenderer | null = null;
let managementExtensions: ManagementExtensions = {};

export function registerStorefrontPurchaseSlot(
  renderer: StorefrontPurchaseSlotRenderer | null
): void {
  storefrontPurchaseSlot = renderer;
}

export function getStorefrontPurchaseSlot(): StorefrontPurchaseSlotRenderer | null {
  return storefrontPurchaseSlot;
}

export function setManagementExtensions(
  partial: Partial<ManagementExtensions>
): void {
  managementExtensions = {
    ...managementExtensions,
    ...partial
  };
}

export function registerManagementExtension(
  slot: keyof ManagementExtensions,
  provider: ManagementSectionProvider | null
): void {
  managementExtensions = {
    ...managementExtensions,
    [slot]: provider
  };
}

export function getManagementExtensions(): Readonly<ManagementExtensions> {
  return managementExtensions;
}

export async function resolveManagementSections(
  ctx: ManagementExtensionContext
): Promise<ResolvedManagementSections> {
  const [dashboardHtml, checkinHtml, cancellationHtml] = await Promise.all([
    managementExtensions.dashboard ? managementExtensions.dashboard(ctx) : '',
    managementExtensions.checkin ? managementExtensions.checkin(ctx) : '',
    managementExtensions.cancellation
      ? managementExtensions.cancellation(ctx)
      : ''
  ]);

  return {
    dashboardHtml,
    checkinHtml,
    cancellationHtml
  };
}
