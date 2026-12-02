import { beforeEach, describe, expect, it, vi } from "vitest";
import { productUpsertSchema } from "@/schemas/product";
import {
  calculateCouponDiscount,
  calculateLineSubtotal,
  calculateOrderTotals,
  calculateSubtotal,
  effectiveUnitPrice,
} from "@/lib/pricing";
import {
  deriveStockDrivenStatus,
  getInventorySummary,
  getTotalStock,
  hasStock,
} from "@/lib/productStock";
import { clampProductQuantity, initialProductVariant } from "@/lib/productSelection";
import { previewStockMovement } from "@/lib/adminInventory";

const mocks = vi.hoisted(() => ({
  cookie: vi.fn(),
  session: vi.fn(),
  csrf: vi.fn(),
  imageAllowed: vi.fn(),
  verifyAppCheck: vi.fn(),
  checkRateLimit: vi.fn(),
  getRequestIp: vi.fn(),
  getUserAgent: vi.fn(),
  randomToken: vi.fn(),
  sendEmail: vi.fn(),
  getServerEnv: vi.fn(),
  docGet: vi.fn(),
  docMock: vi.fn(),
  collectionMock: vi.fn(),
  runTransaction: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.cookie }) }));
vi.mock("@/lib/server/adminSession", () => ({
  SESSION_COOKIE_NAME: "odera_session",
  verifyAdminSessionCookie: mocks.session,
}));
vi.mock("@/lib/server/csrf", () => ({ assertCsrfHeader: mocks.csrf }));
vi.mock("@/lib/server/storageAdapter", () => ({ assertImageUrlAllowed: mocks.imageAllowed }));
vi.mock("@/lib/server/appCheckVerify", () => ({ verifyAppCheckIfEnabled: mocks.verifyAppCheck }));
vi.mock("@/lib/server/rateLimit", () => ({ checkRateLimit: mocks.checkRateLimit }));
vi.mock("@/lib/server/ip", () => ({
  getRequestIp: mocks.getRequestIp,
  getUserAgent: mocks.getUserAgent,
}));
vi.mock("@/lib/server/random", () => ({ randomToken: mocks.randomToken }));
vi.mock("@/lib/server/email", () => ({ sendTransactionalEmail: mocks.sendEmail }));
vi.mock("@/lib/env", () => ({ getServerEnv: mocks.getServerEnv }));
vi.mock("@/lib/server/firebaseAdmin", () => ({
  adminDb: {
    collection: mocks.collectionMock,
    doc: mocks.docMock,
    runTransaction: mocks.runTransaction,
  },
}));

import { POST as upsertProduct } from "@/app/api/admin/products/upsert/route";
import { POST as adjustInventory } from "@/app/api/admin/inventory/adjust/route";
import { POST as createOrder } from "@/app/api/create-order/route";

function setupProductTx(existingData?: Record<string, unknown>) {
  const writes: Array<{ kind: string; ref: unknown; data: unknown }> = [];
  const tx = {
    get: vi.fn(async () => ({
      exists: Boolean(existingData),
      data: () => existingData,
    })),
    set: vi.fn((ref: unknown, data: unknown) => writes.push({ kind: "set", ref, data })),
    update: vi.fn((ref: unknown, data: unknown) => writes.push({ kind: "update", ref, data })),
  };
  mocks.collectionMock.mockImplementation((name: string) => ({
    doc: (id = `${name}-auto-1`) => ({ id, path: `${name}/${id}` }),
  }));
  mocks.runTransaction.mockImplementation(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx));
  return { tx, writes };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cookie.mockReturnValue({ value: "valid-session" });
  mocks.session.mockResolvedValue({ uid: "admin-1", email: "admin@odera05.test" });
  mocks.csrf.mockResolvedValue(undefined);
  mocks.imageAllowed.mockReturnValue(undefined);
  mocks.verifyAppCheck.mockResolvedValue(undefined);
  mocks.checkRateLimit.mockResolvedValue({ ok: true, resetAtMs: Date.now() + 60_000 });
  mocks.getRequestIp.mockReturnValue("127.0.0.1");
  mocks.getUserAgent.mockReturnValue("vitest-plan-pruebas");
  mocks.randomToken.mockReturnValue("TOKEN-PRUEBA-0001");
  mocks.sendEmail.mockResolvedValue({ ok: true });
  mocks.getServerEnv.mockReturnValue({ SMTP_USER: "ventas@odera05.test" });
});

describe("Plan de Pruebas - 1. Pruebas Unitarias (TU01 - TU07)", () => {
  it("TU01 - Registrar producto: valida datos válidos y registra producto con resumen de inventario", async () => {
    const validProduct = {
      productType: "zapatillas",
      audience: "hombre" as const,
      slug: "zapatilla-odera-runner",
      status: "active" as const,
      name: "Zapatilla Odera Runner",
      description: "Zapatilla urbana ligera",
      brand: "Odera",
      category: "Urbano",
      price: 180,
      salePrice: 150,
      onSale: true,
      images: [{ url: "https://res.cloudinary.com/demo/image/upload/runner.webp", isMain: true, order: 0 }],
      variants: [
        { id: "v-40-neg", model: "Runner 2026", size: "40", color: "Negro", sku: "ODR-40-NEG", stock: 5 },
        { id: "v-41-bla", model: "Runner Air", size: "41", color: "Blanco", sku: "ODR-41-BLA", stock: 3 },
      ],
    };

    const parsed = productUpsertSchema.safeParse(validProduct);
    expect(parsed.success).toBe(true);

    const invalid = productUpsertSchema.safeParse({
      ...validProduct,
      variants: [{ id: "v1", stock: -2 }],
    });
    expect(invalid.success).toBe(false);

    const { writes } = setupProductTx();
    const res = await upsertProduct(
      new Request("http://localhost/api/admin/products/upsert", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validProduct),
      })
    );

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      ok: true,
      productId: "zapatilla-odera-runner",
      status: "active",
    });
    expect(writes[0]?.data).toMatchObject({
      name: "Zapatilla Odera Runner",
      inventoryTotal: 8,
      inventoryState: "HEALTHY",
      variants: [
        { id: "v-40-neg", model: "Runner 2026", size: "40", color: "Negro", sku: "ODR-40-NEG", stock: 5 },
        { id: "v-41-bla", model: "Runner Air", size: "41", color: "Blanco", sku: "ODR-41-BLA", stock: 3 },
      ],
    });
  });

  it("TU02 - Calcular subtotal: precio × cantidad produce el subtotal exacto", () => {
    expect(effectiveUnitPrice({ price: 180, onSale: false })).toBe(180);
    expect(effectiveUnitPrice({ price: 180, onSale: true, salePrice: 149.9 })).toBe(149.9);
    expect(effectiveUnitPrice({ price: Number.NaN, onSale: false })).toBe(0);
    expect(calculateLineSubtotal(40, 3)).toBe(120);
    expect(calculateLineSubtotal(19.99, 3)).toBe(59.97);
    expect(calculateLineSubtotal(-10, 2)).toBe(0);
    expect(
      calculateSubtotal([
        { unitPrice: 120, qty: 2 },
        { unitPrice: 45.5, qty: 2 },
      ])
    ).toBe(331);
  });

  it("TU03 - Calcular total: aplica descuento y envío correctamente para obtener el total a pagar", () => {
    const conEnvio = calculateOrderTotals({
      subtotal: 150,
      couponValid: true,
      discountPercent: 10,
      freeShippingFrom: 200,
    });
    expect(conEnvio).toEqual({
      subtotal: 150,
      discountAmount: 15,
      shippingCost: 10,
      totalToPay: 145,
    });

    const envioGratis = calculateOrderTotals({
      subtotal: 200,
      couponValid: true,
      discountPercent: 10,
      freeShippingFrom: 200,
    });
    expect(envioGratis).toEqual({
      subtotal: 200,
      discountAmount: 20,
      shippingCost: 0,
      totalToPay: 180,
    });

    expect(
      calculateOrderTotals({
        subtotal: Number.NaN,
        couponValid: true,
        discountPercent: 10,
        freeShippingFrom: 200,
      })
    ).toEqual({
      subtotal: 0,
      discountAmount: 0,
      shippingCost: 10,
      totalToPay: 10,
    });
  });

  it("TU04 - Validar stock disponible: permite vender una cantidad menor o igual al stock", async () => {
    expect(hasStock([{ stock: 5 }])).toBe(true);
    expect(initialProductVariant([{ id: "s1", stock: 0 }, { id: "s2", stock: 4 }])).toBe("s2");
    expect(clampProductQuantity(3, 5)).toBe(3);
    expect(clampProductQuantity(5, 5)).toBe(5);
    expect(previewStockMovement(5, "5", "REMOVE")).toEqual({ delta: -5, after: 0, error: null });

    const product = {
      name: "Polo Odera",
      price: 80,
      onSale: false,
      status: "active",
      variants: [{ id: "v-m", size: "M", color: "Negro", stock: 4 }],
      images: [],
    };
    const refs = new Map<string, { id: string; path: string; set: ReturnType<typeof vi.fn> }>();
    const refFor = (col: string, id = "auto-1") => {
      const path = `${col}/${id}`;
      if (!refs.has(path)) refs.set(path, { id, path, set: vi.fn() });
      return refs.get(path)!;
    };
    mocks.collectionMock.mockImplementation((col: string) => ({ doc: (id?: string) => refFor(col, id) }));
    mocks.docGet.mockResolvedValue({
      exists: true,
      data: () => ({ homePromoEnabled: true, homePromo: { couponCode: "ODERA10", discountPercent: 10, freeShippingFrom: 200 } }),
    });
    mocks.docMock.mockReturnValue({ get: mocks.docGet });

    const tx = {
      get: vi.fn(async (ref: { path: string }) => {
        if (ref.path === "products/p1") return { exists: true, ref, data: () => product };
        if (ref.path === "counters/orders") return { exists: true, ref, data: () => ({ seq: 1 }) };
        return { exists: false, ref, data: () => undefined };
      }),
      set: vi.fn(),
      update: vi.fn(),
    };
    mocks.runTransaction.mockImplementation(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx));

    const res = await createOrder(
      new Request("http://localhost/api/create-order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: [{ productId: "p1", variantId: "v-m", qty: 4 }],
          customer: { name: "Cliente Prueba", email: "cliente@odera05.test", phone: "987654321" },
          payment: { method: "YAPE" },
          shipping: {
            method: "LIMA_DELIVERY",
            receiverName: "Cliente Prueba",
            receiverDni: "12345678",
            receiverPhone: "987654321",
            district: "Miraflores",
            addressLine1: "Av. Larco 123",
          },
        }),
      })
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ totalToPay: 320, shippingCost: 0 });
  });

  it("TU05 - Validar stock insuficiente: rechaza venta o salida si supera el stock disponible", async () => {
    expect(clampProductQuantity(7, 2)).toBe(2);
    expect(previewStockMovement(2, "3", "REMOVE")).toMatchObject({
      error: "Solo hay 2 unidades disponibles.",
    });

    const { tx } = setupProductTx({
      status: "active",
      inventoryTotal: 2,
      variants: [{ id: "v-m", size: "M", color: "Negro", stock: 2 }],
    });
    const adjustRes = await adjustInventory(
      new Request("http://localhost/api/admin/inventory/adjust", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productId: "p1", variantId: "v-m", delta: -3, reason: "CORRECTION" }),
      })
    );
    expect(adjustRes.status).toBe(409);
    await expect(adjustRes.json()).resolves.toEqual({ error: "INSUFFICIENT_STOCK" });
    expect(tx.update).not.toHaveBeenCalled();

    mocks.docGet.mockResolvedValue({ exists: false, data: () => ({}) });
    mocks.docMock.mockReturnValue({ get: mocks.docGet });
    const orderTx = {
      get: vi.fn(async (ref: { path: string }) => {
        if (ref.path === "products/p1") {
          return {
            exists: true,
            ref,
            data: () => ({
              name: "Polo Odera",
              price: 80,
              onSale: false,
              status: "active",
              variants: [{ id: "v-m", size: "M", color: "Negro", stock: 2 }],
              images: [],
            }),
          };
        }
        if (ref.path === "counters/orders") return { exists: true, ref, data: () => ({ seq: 1 }) };
        return { exists: false, ref, data: () => undefined };
      }),
      set: vi.fn(),
      update: vi.fn(),
    };
    mocks.runTransaction.mockImplementation(async (cb: (t: typeof orderTx) => Promise<unknown>) => cb(orderTx));

    const orderRes = await createOrder(
      new Request("http://localhost/api/create-order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: [{ productId: "p1", variantId: "v-m", qty: 3 }],
          customer: { name: "Cliente Prueba", email: "cliente@odera05.test", phone: "987654321" },
          payment: { method: "YAPE" },
          shipping: {
            method: "LIMA_DELIVERY",
            receiverName: "Cliente Prueba",
            receiverDni: "12345678",
            receiverPhone: "987654321",
            district: "Miraflores",
            addressLine1: "Av. Larco 123",
          },
        }),
      })
    );
    expect(orderRes.status).toBe(409);
    await expect(orderRes.json()).resolves.toMatchObject({ error: "OUT_OF_STOCK" });
    expect(orderTx.update).not.toHaveBeenCalled();
  });

  it("TU06 - Actualizar inventario: reduce stock y recalcula estado e inventario total", async () => {
    expect(getTotalStock([{ stock: 5 }, { stock: 2 }])).toBe(7);
    expect(getInventorySummary([{ stock: 1 }, { stock: 1 }])).toEqual({
      inventoryTotal: 2,
      inventoryState: "LOW",
    });
    expect(deriveStockDrivenStatus("active", [{ stock: 0 }], false)).toEqual({
      status: "archived",
      autoArchivedByStock: true,
      totalStock: 0,
    });

    const { tx } = setupProductTx({
      status: "active",
      inventoryTotal: 5,
      variants: [{ id: "v-40", size: "40", color: "Negro", stock: 5 }],
    });

    const res = await adjustInventory(
      new Request("http://localhost/api/admin/inventory/adjust", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          productId: "p1",
          variantId: "v-40",
          delta: -2,
          reason: "CORRECTION",
          note: "Ajuste por verificación",
        }),
      })
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      ok: true,
      variantStock: 3,
      inventoryTotal: 3,
      inventoryState: "LOW",
      status: "active",
    });
    expect(tx.update).toHaveBeenCalledOnce();
    expect(tx.set).toHaveBeenCalledTimes(2);
  });

  it("TU07 - Aplicar descuento: calcula el monto de descuento por cupón y oferta correctamente", () => {
    expect(calculateCouponDiscount(150, 10)).toBe(15);
    expect(calculateCouponDiscount(199.9, 15)).toBe(29.99);
    expect(calculateCouponDiscount(100, 0)).toBe(0);
    expect(calculateCouponDiscount(100, 150)).toBe(100);
    expect(calculateCouponDiscount(100, -10)).toBe(0);
    expect(calculateCouponDiscount(100, Number.NaN)).toBe(0);
  });
});
