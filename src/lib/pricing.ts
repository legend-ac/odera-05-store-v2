import { shippingCostFor } from "@/lib/shipping";

export type PriceableProduct = {
  price: number;
  onSale?: boolean;
  salePrice?: number | null;
};

/** Returns the active unit price, preferring the sale price when an offer is active. */
export function effectiveUnitPrice(product: PriceableProduct): number {
  if (product.onSale && typeof product.salePrice === "number" && Number.isFinite(product.salePrice)) {
    return product.salePrice;
  }
  return Number.isFinite(product.price) ? product.price : 0;
}

/** Computes a line subtotal rounded to centavos. */
export function calculateLineSubtotal(unitPrice: number, qty: number): number {
  if (!Number.isFinite(unitPrice) || !Number.isFinite(qty) || unitPrice < 0 || qty < 0) return 0;
  return Math.round(unitPrice * qty * 100) / 100;
}

/** Sums line subtotals rounded to centavos. */
export function calculateSubtotal(lines: Array<{ unitPrice: number; qty: number }>): number {
  const sum = lines.reduce((acc, line) => acc + calculateLineSubtotal(line.unitPrice, line.qty), 0);
  return Math.round(sum * 100) / 100;
}

/** Calculates a percentage coupon discount clamped to [0, 100] and rounded to centavos. */
export function calculateCouponDiscount(subtotal: number, discountPercent: number): number {
  if (!Number.isFinite(subtotal) || subtotal <= 0) return 0;
  const pct = Math.max(0, Math.min(100, Number.isFinite(discountPercent) ? discountPercent : 0));
  return Math.round(subtotal * (pct / 100) * 100) / 100;
}

/** Computes discount, shipping (evaluated on subtotal before discount), and final total. */
export function calculateOrderTotals(params: {
  subtotal: number;
  couponValid: boolean;
  discountPercent: number;
  freeShippingFrom: unknown;
}): {
  subtotal: number;
  discountAmount: number;
  shippingCost: number;
  totalToPay: number;
} {
  const subtotal = Number.isFinite(params.subtotal) ? Math.max(0, Math.round(params.subtotal * 100) / 100) : 0;
  const discountAmount = params.couponValid ? calculateCouponDiscount(subtotal, params.discountPercent) : 0;
  const subtotalAfterDiscount = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);
  const shippingCost = shippingCostFor(subtotal, params.freeShippingFrom);
  const totalToPay = Math.round((subtotalAfterDiscount + shippingCost) * 100) / 100;
  return { subtotal, discountAmount, shippingCost, totalToPay };
}
