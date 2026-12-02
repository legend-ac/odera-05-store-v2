import { beforeEach, describe, expect, it, vi } from "vitest";
import { FieldPath, Timestamp } from "firebase-admin/firestore";

type StoreRecord = Record<string, any>;

const mem = vi.hoisted(() => {
  const collections = new Map<string, Map<string, StoreRecord>>();
  let autoId = 0;

  function ensureCollection(name: string): Map<string, StoreRecord> {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name)!;
  }

  function clone<T>(value: T): T {
    if (value === null || typeof value !== "object") return value;
    if (value instanceof Timestamp || value instanceof Date) return value;
    if (Array.isArray(value)) return value.map(clone) as unknown as T;
    const copy: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      copy[k] = clone(v);
    }
    return copy as T;
  }

  function reset(seedSettings?: StoreRecord) {
    collections.clear();
    autoId = 0;
    if (seedSettings) {
      ensureCollection("settings").set("store", clone(seedSettings));
    }
  }

  function makeRef(colName: string, docId?: string) {
    const id = docId ?? `auto-${++autoId}`;
    const path = `${colName}/${id}`;
    return {
      id,
      path,
      _colName: colName,
      async get() {
        const col = ensureCollection(colName);
        const data = col.get(id);
        return {
          id,
          exists: Boolean(data),
          ref: makeRef(colName, id),
          data: () => (data ? clone(data) : undefined),
          get: (field: string) => (data ? data[field] : undefined),
        };
      },
      async set(data: StoreRecord, opts?: { merge?: boolean }) {
        const col = ensureCollection(colName);
        const prev = opts?.merge ? col.get(id) ?? {} : {};
        col.set(id, { ...clone(prev), ...clone(data) });
      },
      async update(data: StoreRecord) {
        const col = ensureCollection(colName);
        const prev = col.get(id) ?? {};
        const next = clone(prev);
        for (const [k, v] of Object.entries(data)) {
          if (k.includes(".")) {
            const parts = k.split(".");
            let target = next;
            for (let i = 0; i < parts.length - 1; i++) {
              const part = parts[i]!;
              if (!target[part] || typeof target[part] !== "object") target[part] = {};
              target = target[part];
            }
            target[parts.at(-1)!] = clone(v);
          } else {
            next[k] = clone(v);
          }
        }
        col.set(id, next);
      },
    };
  }

  function makeQuery(
    colName: string,
    filters: Array<{ field: string; op: string; value: any }> = [],
    orders: Array<{ field: string | FieldPath; dir: "asc" | "desc" }> = [],
    limitCount?: number
  ) {
    return {
      where(field: string, op: string, value: any) {
        return makeQuery(colName, [...filters, { field, op, value }], orders, limitCount);
      },
      orderBy(field: string | FieldPath, dir: "asc" | "desc" = "asc") {
        return makeQuery(colName, filters, [...orders, { field, dir }], limitCount);
      },
      limit(n: number) {
        return makeQuery(colName, filters, orders, n);
      },
      startAfter() {
        return makeQuery(colName, filters, orders, limitCount);
      },
      async get() {
        const col = ensureCollection(colName);
        let docs = Array.from(col.entries()).map(([id, data]) => ({
          id,
          data: clone(data),
        }));
        for (const f of filters) {
          docs = docs.filter(({ data }) => {
            if (f.op === "==") return data[f.field] === f.value;
            if (f.op === "array-contains") return Array.isArray(data[f.field]) && data[f.field].includes(f.value);
            return false;
          });
        }
        for (const o of [...orders].reverse()) {
          docs.sort((a, b) => {
            const isDocId = o.field instanceof FieldPath || String(o.field) === "__name__";
            const av = isDocId ? a.id : a.data[String(o.field)];
            const bv = isDocId ? b.id : b.data[String(o.field)];
            const cmp = av < bv ? -1 : av > bv ? 1 : 0;
            return o.dir === "desc" ? -cmp : cmp;
          });
        }
        if (typeof limitCount === "number") docs = docs.slice(0, limitCount);
        const snapDocs = docs.map(({ id, data }) => ({
          id,
          exists: true,
          ref: makeRef(colName, id),
          data: () => clone(data),
        }));
        return {
          empty: snapDocs.length === 0,
          size: snapDocs.length,
          docs: snapDocs,
        };
      },
    };
  }

  return { collections, ensureCollection, makeRef, makeQuery, reset, clone };
});

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "admin-session-cookie" }) }),
}));
vi.mock("@/lib/server/adminSession", () => ({
  SESSION_COOKIE_NAME: "odera_session",
  verifyAdminSessionCookie: async () => ({ uid: "admin-test", email: "admin@odera05.test" }),
}));
vi.mock("@/lib/server/csrf", () => ({ assertCsrfHeader: async () => {} }));
vi.mock("@/lib/server/storageAdapter", () => ({ assertImageUrlAllowed: () => {} }));
vi.mock("@/lib/server/appCheckVerify", () => ({ verifyAppCheckIfEnabled: async () => {} }));
vi.mock("@/lib/server/rateLimit", () => ({ checkRateLimit: async () => ({ ok: true, resetAtMs: Date.now() + 60_000 }) }));
vi.mock("@/lib/server/ip", () => ({
  getRequestIp: () => "127.0.0.1",
  getUserAgent: () => "vitest-integration",
}));
vi.mock("@/lib/server/random", () => ({
  randomToken: (() => {
    let i = 0;
    return () => `TOK-INT-${String(++i).padStart(4, "0")}`;
  })(),
}));
vi.mock("@/lib/server/email", () => ({
  sendTransactionalEmail: async () => ({ ok: true }),
}));
vi.mock("@/lib/env", () => ({
  getServerEnv: () => ({ SMTP_USER: "ventas@odera05.test" }),
}));
vi.mock("@/lib/server/firebaseAdmin", () => ({
  adminDb: {
    collection: (name: string) => ({
      doc: (id?: string) => mem.makeRef(name, id),
      where: (field: string, op: string, value: any) => mem.makeQuery(name).where(field, op, value),
      orderBy: (field: string | FieldPath, dir?: "asc" | "desc") => mem.makeQuery(name).orderBy(field, dir),
      limit: (n: number) => mem.makeQuery(name).limit(n),
      get: () => mem.makeQuery(name).get(),
    }),
    doc: (path: string) => {
      const [col, id] = path.split("/");
      return mem.makeRef(col!, id!);
    },
    getAll: async (...refs: Array<{ get: () => Promise<any> }>) => Promise.all(refs.map((r) => r.get())),
    runTransaction: async (cb: (tx: any) => Promise<any>) => {
      // Snapshot the collections before executing so any thrown error rolls back cleanly.
      const backup = new Map<string, Map<string, StoreRecord>>();
      for (const [colName, colMap] of mem.collections.entries()) {
        const inner = new Map<string, StoreRecord>();
        for (const [docId, docData] of colMap.entries()) {
          inner.set(docId, mem.clone(docData));
        }
        backup.set(colName, inner);
      }
      const tx = {
        get: (target: { get: () => Promise<any> }) => target.get(),
        set: (ref: { set: (d: StoreRecord, o?: { merge?: boolean }) => Promise<void> }, data: StoreRecord, opts?: { merge?: boolean }) => {
          void ref.set(data, opts);
        },
        update: (ref: { update: (d: StoreRecord) => Promise<void> }, data: StoreRecord) => {
          void ref.update(data);
        },
      };
      try {
        return await cb(tx);
      } catch (err) {
        mem.collections.clear();
        for (const [k, v] of backup.entries()) mem.collections.set(k, v);
        throw err;
      }
    },
  },
}));

import { POST as upsertProduct } from "@/app/api/admin/products/upsert/route";
import { GET as listInventory } from "@/app/api/admin/inventory/route";
import { POST as updateOrderStatus } from "@/app/api/admin/orders/update-status/route";
import { GET as getCartProducts } from "@/app/api/products/cart/route";
import { POST as createOrder } from "@/app/api/create-order/route";
import { POST as trackOrder } from "@/app/api/track/route";
import { NextRequest } from "next/server";

async function registerSampleProduct(overrides: Partial<StoreRecord> = {}) {
  const payload = {
    productType: "ropa",
    audience: "hombre",
    slug: "polera-odera-varsity",
    status: "active",
    name: "Polera Odera Varsity",
    description: "Algodón franela reactiva",
    brand: "Odera",
    category: "Streetwear",
    price: 150,
    onSale: false,
    images: [{ url: "https://res.cloudinary.com/demo/image/upload/varsity.webp", isMain: true, order: 0 }],
    variants: [
      { id: "v-m-negro", model: "Varsity Classic", size: "M", color: "Negro", sku: "VAR-M-NEG", stock: 6 },
      { id: "v-l-negro", model: "Varsity Classic", size: "L", color: "Negro", sku: "VAR-L-NEG", stock: 4 },
      { id: "v-m-rojo", model: "Varsity Oversize", size: "M", color: "Rojo", sku: "VAR-M-ROJ", stock: 5 },
    ],
    ...overrides,
  };
  return upsertProduct(
    new Request("http://localhost/api/admin/products/upsert", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    })
  );
}

async function placeSaleOrder(items: Array<{ productId: string; variantId: string; qty: number }>, couponCode?: string) {
  return createOrder(
    new Request("http://localhost/api/create-order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        items,
        customer: { name: "María Pérez", email: "maria@odera05.test", phone: "999888777" },
        payment: { method: "YAPE" },
        shipping: {
          method: "LIMA_DELIVERY",
          receiverName: "María Pérez",
          receiverDni: "76543210",
          receiverPhone: "999888777",
          district: "San Miguel",
          addressLine1: "Av. La Marina 2450",
        },
        ...(couponCode ? { couponCode } : {}),
      }),
    })
  );
}

beforeEach(() => {
  mem.reset({
    storeName: "ODERA 05 STORE",
    homePromoEnabled: true,
    homePromo: {
      couponCode: "ODERA10",
      discountPercent: 10,
      freeShippingFrom: 200,
    },
  });
});

describe("Plan de Pruebas - 2. Pruebas de Integración (TI01 - TI04) + Fiabilidad", () => {
  it("TI02 - Producto e inventario: el producto registrado aparece inmediatamente en el inventario", async () => {
    const createRes = await registerSampleProduct();
    expect(createRes.status).toBe(200);

    const invRes = await listInventory(new Request("http://localhost/api/admin/inventory"));
    expect(invRes.status).toBe(200);
    const inv = await invRes.json();

    expect(inv.items).toHaveLength(1);
    expect(inv.items[0]).toMatchObject({
      id: "polera-odera-varsity",
      name: "Polera Odera Varsity",
      inventoryTotal: 15,
      inventoryState: "HEALTHY",
      status: "active",
    });
    expect(inv.items[0].variants).toHaveLength(3);

    const searchRes = await listInventory(new Request("http://localhost/api/admin/inventory?q=varsity"));
    const searchJson = await searchRes.json();
    expect(searchJson.items.map((x: any) => x.id)).toEqual(["polera-odera-varsity"]);
  });

  it("TI01 - Venta e inventario: al registrar una venta se descuenta el stock en inventario y carrito", async () => {
    await registerSampleProduct({
      slug: "zapatilla-odera-street",
      name: "Zapatilla Odera Street",
      productType: "zapatillas",
      variants: [{ id: "v-42-bla", size: "42", color: "Blanco", sku: "STR-42-BLA", stock: 8 }],
    });

    const saleRes = await placeSaleOrder([{ productId: "zapatilla-odera-street", variantId: "v-42-bla", qty: 3 }], "ODERA10");
    expect(saleRes.status).toBe(200);
    const order = await saleRes.json();
    // 3 * 150 = 450; 10% cupón = 45; envío gratis (>=200) = 0; total = 405
    expect(order).toMatchObject({
      publicCode: "OD-0001",
      discountAmount: 45,
      shippingCost: 0,
      totalToPay: 405,
    });

    const invRes = await listInventory(new Request("http://localhost/api/admin/inventory"));
    const inv = await invRes.json();
    expect(inv.items[0]).toMatchObject({
      id: "zapatilla-odera-street",
      inventoryTotal: 5,
      inventoryState: "HEALTHY",
    });
    expect(inv.items[0].variants[0].stock).toBe(5);

    const cartRes = await getCartProducts(new NextRequest("http://localhost/api/products/cart?ids=zapatilla-odera-street"));
    const cart = await cartRes.json();
    expect(cart.products[0].variants[0].stock).toBe(5);

    const stockLogs = Array.from(mem.ensureCollection("stockLogs").values());
    expect(stockLogs).toHaveLength(1);
    expect(stockLogs[0]).toMatchObject({
      productId: "zapatilla-odera-street",
      variantId: "v-42-bla",
      delta: -3,
      reason: "RESERVE",
    });
  });

  it("TI03 - Venta sin stock suficiente: rechaza la venta y deja intacto el inventario", async () => {
    await registerSampleProduct({
      slug: "gorra-odera-limitada",
      name: "Gorra Odera Limitada",
      productType: "accesorios",
      audience: "todos",
      variants: [{ id: "v-unica-neg", size: "Única", color: "Negro", stock: 2 }],
    });

    const failedSale = await placeSaleOrder([{ productId: "gorra-odera-limitada", variantId: "v-unica-neg", qty: 5 }]);
    expect(failedSale.status).toBe(409);
    await expect(failedSale.json()).resolves.toMatchObject({ error: "OUT_OF_STOCK" });

    // Verifica reversión atómica: ni orden ni movimiento ni modificación de stock
    expect(mem.ensureCollection("orders").size).toBe(0);
    expect(mem.ensureCollection("stockLogs").size).toBe(0);
    expect(mem.ensureCollection("counters").size).toBe(0);

    const invRes = await listInventory(new Request("http://localhost/api/admin/inventory"));
    const inv = await invRes.json();
    expect(inv.items[0].inventoryTotal).toBe(2);
    expect(inv.items[0].variants[0].stock).toBe(2);
  });

  it("TI04 - Stock por variante: descuenta únicamente la talla, modelo y color vendidos sin alterar otras variantes", async () => {
    await registerSampleProduct();

    const saleRes = await placeSaleOrder([{ productId: "polera-odera-varsity", variantId: "v-m-negro", qty: 2 }], "ODERA10");
    expect(saleRes.status).toBe(200);
    const sale = await saleRes.json();

    const invRes = await listInventory(new Request("http://localhost/api/admin/inventory"));
    const inv = await invRes.json();
    const variants = inv.items[0].variants;

    expect(variants).toEqual([
      { id: "v-m-negro", model: "Varsity Classic", size: "M", color: "Negro", sku: "VAR-M-NEG", stock: 4 },
      { id: "v-l-negro", model: "Varsity Classic", size: "L", color: "Negro", sku: "VAR-L-NEG", stock: 4 },
      { id: "v-m-rojo", model: "Varsity Oversize", size: "M", color: "Rojo", sku: "VAR-M-ROJ", stock: 5 },
    ]);
    expect(inv.items[0].inventoryTotal).toBe(13);

    const trackRes = await trackOrder(
      new Request("http://localhost/api/track", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ publicCode: sale.publicCode, trackingToken: sale.trackingToken }),
      })
    );
    expect(trackRes.status).toBe(200);
    const tracked = await trackRes.json();
    expect(tracked.itemsSnapshots[0]).toMatchObject({
      productId: "polera-odera-varsity",
      nameSnapshot: "Polera Odera Varsity",
      variantSnapshot: { id: "v-m-negro", model: "Varsity Classic", size: "M", color: "Negro" },
      qty: 2,
    });
    expect(tracked.totals).toEqual({
      subtotal: 300,
      discountAmount: 30,
      shippingCost: 0,
      totalToPay: 270,
    });
  });

  it("ISO-25010 Fiabilidad: múltiples ventas consecutivas nunca generan stock negativo y archivan al agotarse", async () => {
    await registerSampleProduct({
      slug: "zapatilla-fiabilidad",
      name: "Zapatilla Fiabilidad",
      productType: "zapatillas",
      variants: [{ id: "v-40-neg", size: "40", color: "Negro", stock: 10 }],
    });

    for (const qty of [2, 3, 2, 3]) {
      const res = await placeSaleOrder([{ productId: "zapatilla-fiabilidad", variantId: "v-40-neg", qty }]);
      expect(res.status).toBe(200);
    }

    const overflow = await placeSaleOrder([{ productId: "zapatilla-fiabilidad", variantId: "v-40-neg", qty: 1 }]);
    expect(overflow.status).toBe(409);

    const invRes = await listInventory(new Request("http://localhost/api/admin/inventory"));
    const inv = await invRes.json();
    expect(inv.items[0]).toMatchObject({
      id: "zapatilla-fiabilidad",
      inventoryTotal: 0,
      inventoryState: "OUT",
      status: "archived",
    });
    expect(inv.items[0].variants[0].stock).toBe(0);
    expect(mem.ensureCollection("orders").size).toBe(4);

    // Verifica además transición de estado y restitución de stock al cancelar desde administración
    const [firstOrderId] = Array.from(mem.ensureCollection("orders").keys());
    const cancelRes = await updateOrderStatus(
      new Request("http://localhost/api/admin/orders/update-status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderId: firstOrderId, nextStatus: "CANCELLED" }),
      })
    );
    expect(cancelRes.status).toBe(200);
    const invAfterCancel = await (await listInventory(new Request("http://localhost/api/admin/inventory"))).json();
    expect(invAfterCancel.items[0]).toMatchObject({
      inventoryTotal: 2,
      inventoryState: "LOW",
      status: "active",
    });

    const [secondOrderId] = Array.from(mem.ensureCollection("orders").keys()).slice(1);
    const paySentRes = await updateOrderStatus(
      new Request("http://localhost/api/admin/orders/update-status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderId: secondOrderId, nextStatus: "PAYMENT_SENT" }),
      })
    );
    expect(paySentRes.status).toBe(200);
    const paidRes = await updateOrderStatus(
      new Request("http://localhost/api/admin/orders/update-status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderId: secondOrderId, nextStatus: "PAID" }),
      })
    );
    expect(paidRes.status).toBe(200);
  });
});
