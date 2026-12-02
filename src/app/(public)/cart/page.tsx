"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useCart } from "@/components/cart/CartProvider";
import { formatPEN } from "@/lib/money";
import ProductImage from "@/components/ProductImage";
import { DEFAULT_FREE_SHIPPING_FROM, shippingCostFor } from "@/lib/shipping";
import { calculateLineSubtotal, calculateSubtotal, effectiveUnitPrice } from "@/lib/pricing";

/* ── Style tokens ── */
const S = {
  ink:   "var(--ink)",
  ink2:  "var(--ink-2)",
  ink3:  "var(--ink-3)",
  paper: "var(--paper)",
  ash:   "var(--ash)",
  ash2:  "var(--ash-2)",
  red:   "var(--vermeil)",
  border:"1px solid var(--ash-2)",
};

type ProductData = {
  id: string;
  status: string;
  name: string;
  price: number;
  salePrice?: number;
  onSale: boolean;
  images?: { url: string; isMain: boolean; order?: number }[];
  variants: { id: string; model?: string; size?: string; color?: string; stock: number }[];
};

function getProductImages(p: ProductData): string[] {
  if (!p.images?.length) return [];
  const sorted = [...p.images].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const main = sorted.find((img) => img.isMain) ?? sorted[0];
  return [main?.url, ...sorted.map((image) => image.url)].filter((url): url is string => Boolean(url));
}

export default function CartPage() {
  const { items, removeItem, setQty, clear } = useCart();
  const [products, setProducts] = useState<Record<string, ProductData>>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [freeShippingFrom, setFreeShippingFrom] = useState(DEFAULT_FREE_SHIPPING_FROM);

  const uniqueProductIds = useMemo(
    () => Array.from(new Set(items.map((x) => x.productId))),
    [items]
  );

  useEffect(() => {
    if (!uniqueProductIds.length) { setProducts({}); setLoadError(null); return; }
    let mounted = true;
    const controller = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setLoadError(null);
        const response = await fetch(`/api/products/cart?ids=${encodeURIComponent(uniqueProductIds.join(","))}`, { signal: controller.signal, cache: "no-store" });
        const payload = await response.json().catch(() => null) as { products?: ProductData[]; shipping?: { freeShippingFrom: number } } | null;
        if (!response.ok || !payload?.products) throw new Error("CART_PRODUCTS_UNAVAILABLE");
        if (mounted) {
          setProducts(Object.fromEntries(payload.products.map((product) => [product.id, product])));
          if (payload.shipping) setFreeShippingFrom(payload.shipping.freeShippingFrom);
        }
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
        if (mounted) setLoadError("No pudimos actualizar los detalles del carrito. Recarga la página para intentarlo otra vez.");
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; controller.abort(); };
  }, [uniqueProductIds]);

  const lines = useMemo(() => {
    return items.map((it) => {
      const p = products[it.productId];
      const v = p?.variants?.find((x) => x.id === it.variantId);
      const unit = p ? effectiveUnitPrice(p) : 0;
      const subtotal = calculateLineSubtotal(unit, it.qty);
      const imageUrls = p ? getProductImages(p) : [];
      return { it, p, v, unit, subtotal, imageUrls };
    });
  }, [items, products]);

  const total = useMemo(() => calculateSubtotal(lines.map((x) => ({ unitPrice: x.unit, qty: x.it.qty }))), [lines]);
  const totalItems = useMemo(() => items.reduce((acc, x) => acc + x.qty, 0), [items]);
  const shippingCost = shippingCostFor(total, freeShippingFrom);
  const invalidItems = lines.some(({it, p, v}) => !p || p.status !== "active" || !v || v.stock < it.qty);

  return (
    <div style={{ background: S.ink, minHeight: "100vh" }}>

      {/* ── Breadcrumb ── */}
      <div style={{ background: S.ink2, borderBottom: S.border }}>
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
          <nav className="flex items-center gap-2" style={{ fontSize: "12px", color: S.ash }}>
            <Link href="/" className="hover:text-[var(--vermeil)] transition-colors">Inicio</Link>
            <span style={{ color: S.ash2 }}>›</span>
            <span style={{ color: S.paper, fontWeight: 600 }}>Carrito</span>
          </nav>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 flex flex-col gap-6">

        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1
              className="font-black leading-none"
              style={{
                fontFamily: "'Bebas Neue', 'Roboto Condensed', sans-serif",
                fontSize: "clamp(32px, 6vw, 48px)",
                letterSpacing: "0.06em",
                color: S.paper,
              }}
            >
              CARRITO DE COMPRAS
            </h1>
            <p style={{ fontSize: "13px", color: S.ash, marginTop: "6px" }}>
              {items.length
                ? `${totalItems} producto(s) listo${totalItems !== 1 ? "s" : ""} para continuar tu compra.`
                : "Tu carrito está vacío por ahora."}
            </p>
          </div>
          {items.length > 0 && (
            <button
              type="button"
              onClick={clear}
              className="font-bold uppercase transition-colors hover:text-[var(--vermeil)]"
              style={{
                fontSize: "11px",
                letterSpacing: "0.12em",
                padding: "8px 16px",
                border: S.border,
                borderRadius: "2px",
                color: S.ash,
                background: "transparent",
              }}
            >
              Vaciar carrito
            </button>
          )}
        </div>

        {/* Carrito vacío */}
        {!items.length && (
          <div
            className="flex flex-col items-center justify-center text-center py-20"
            style={{ background: S.ink2, border: S.border, borderRadius: "2px" }}
          >
            <div
              className="flex items-center justify-center mb-5"
              style={{ width: 64, height: 64, background: S.ink3, border: S.border, borderRadius: "2px" }}
            >
              <svg className="h-8 w-8" style={{ color: S.ash2 }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
              </svg>
            </div>
            <p className="font-black mb-1" style={{ fontFamily: "'Bebas Neue', 'Roboto Condensed', sans-serif", fontSize: "24px", letterSpacing: "0.08em", color: S.paper }}>
              CARRITO VACÍO
            </p>
            <p style={{ fontSize: "13px", color: S.ash, marginBottom: "20px", maxWidth: "280px" }}>
              Explora el catálogo y agrega tus favoritos.
            </p>
            <Link href="/catalog" prefetch={false} className="btn-brand" style={{ fontSize: "12px", padding: "10px 24px" }}>
              Ver catálogo →
            </Link>
          </div>
        )}

        {/* Cargando */}
        {loading && items.length > 0 && (
          <div
            className="flex items-center gap-3 px-4 py-3"
            style={{ background: S.ink2, border: S.border, borderRadius: "2px" }}
          >
            <div
              className="h-4 w-4 animate-spin shrink-0"
              style={{ border: "2px solid var(--ash-2)", borderTopColor: "var(--vermeil)", borderRadius: "50%" }}
            />
            <span style={{ fontSize: "13px", color: S.ash }}>Actualizando carrito...</span>
          </div>
        )}

        {loadError && (
          <div className="px-4 py-3" role="alert" style={{ background: "rgba(232,69,44,.08)", border: "1px solid rgba(232,69,44,.45)", borderRadius: "2px", color: "var(--error)", fontSize: "13px" }}>
            {loadError}
          </div>
        )}

        {items.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">

            {/* ── Lista de productos ── */}
            <div className="flex flex-col gap-3">
              {lines.map(({ it, p, v, unit, subtotal, imageUrls }, i) => (
                <div
                  key={`${it.productId}:${it.variantId}`}
                  className="grid grid-cols-[72px_minmax(0,1fr)] gap-3 p-4 sm:flex sm:gap-4"
                  style={{
                    background: S.ink2,
                    border: S.border,
                    borderRadius: "2px",
                    animationDelay: `${i * 60}ms`,
                  }}
                >
                  {/* Imagen */}
                  <div
                    className="relative h-[72px] w-[72px] shrink-0 overflow-hidden sm:h-[88px] sm:w-[88px]"
                    style={{ background: S.ink3, border: S.border, borderRadius: "2px" }}
                  >
                      <ProductImage
                        sources={imageUrls}
                        productId={it.productId}
                        imageWidth={220}
                        compact
                        alt={p?.name ?? "Producto"}
                        fill
                        unoptimized
                        sizes="88px"
                        className="object-contain p-1.5"
                      />
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                    <div>
                      <p className="font-semibold truncate" style={{ fontSize: "14px", color: S.paper }}>
                        {p?.name ?? it.productId}
                      </p>
                      {v && (
                        <p style={{ fontSize: "11px", color: S.ash, marginTop: "2px" }}>
                          {[v.model && `Modelo: ${v.model}`, v.size && `Talla: ${v.size}`, v.color && `Color: ${v.color}`].filter(Boolean).join(" · ") || v.id}
                        </p>
                      )}
                      {!loading && (!p || p.status !== "active" || !v || v.stock < it.qty) ? <p className="mt-2 text-xs" style={{color: "var(--error)"}}>{v && v.stock > 0 && p?.status === "active" ? `Solo quedan ${v.stock}. Reduce la cantidad para continuar.` : "Esta opción ya no está disponible. Retírala del carrito."}</p> : null}
                    </div>
                    <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3" style={{ fontSize: "13px" }}>
                      <span style={{ color: S.ash }}>Unitario: <span className="font-semibold" style={{ color: S.paper }}>{formatPEN(unit)}</span></span>
                      <span className="hidden sm:inline" style={{ color: "var(--ash-2)" }}>·</span>
                      <span className="font-black tabular-nums" style={{ color: "var(--vermeil)", fontFamily: "'Bebas Neue', 'Roboto Condensed', sans-serif", fontSize: "18px", letterSpacing: "0.04em" }}>
                        {formatPEN(subtotal)}
                      </span>
                    </div>
                  </div>

                  {/* Controles */}
                  <div className="col-span-2 flex items-center justify-between gap-2 sm:shrink-0 sm:flex-col sm:items-end">
                    {/* Qty */}
                    <div className="inline-flex items-center overflow-hidden" style={{ border: S.border, borderRadius: "2px", height: 32 }}>
                      <button
                        type="button"
                        onClick={() => setQty(it.productId, it.variantId, Math.max(1, it.qty - 1))}
                        className="flex items-center justify-center transition-colors"
                        style={{ width: 28, height: "100%", color: S.ash, fontSize: "16px", background: "transparent" }}
                        onMouseEnter={(e) => { (e.target as HTMLElement).style.background = S.ink3; }}
                        onMouseLeave={(e) => { (e.target as HTMLElement).style.background = "transparent"; }}
                      >−</button>
                      <span
                        className="flex items-center justify-center tabular-nums font-bold"
                        style={{ minWidth: 28, height: "100%", borderLeft: S.border, borderRight: S.border, color: S.paper, fontSize: "13px" }}
                      >
                        {it.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQty(it.productId, it.variantId, Math.min(50, v?.stock ?? 0, it.qty + 1))}
                        disabled={!v || p?.status !== "active" || it.qty >= Math.min(50, v.stock)}
                        className="flex items-center justify-center transition-colors disabled:opacity-30"
                        style={{ width: 28, height: "100%", color: S.ash, fontSize: "16px", background: "transparent" }}
                        onMouseEnter={(e) => { (e.target as HTMLElement).style.background = S.ink3; }}
                        onMouseLeave={(e) => { (e.target as HTMLElement).style.background = "transparent"; }}
                      >+</button>
                    </div>
                    {/* Quitar */}
                    <button
                      type="button"
                      onClick={() => removeItem(it.productId, it.variantId)}
                      className="font-semibold transition-colors hover:text-[var(--vermeil)]"
                      style={{ fontSize: "11px", color: S.ash, letterSpacing: "0.04em" }}
                    >
                      Quitar
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* ── Resumen ── */}
            <div
              className="flex flex-col gap-4 p-5 lg:sticky lg:top-20"
              style={{ background: S.ink2, border: S.border, borderRadius: "2px" }}
            >
              <p
                className="font-black"
                style={{
                  fontFamily: "'Bebas Neue', 'Roboto Condensed', sans-serif",
                  fontSize: "22px",
                  letterSpacing: "0.08em",
                  color: S.paper,
                }}
              >
                RESUMEN
              </p>

              <div className="flex flex-col gap-2" style={{ borderBottom: S.border, paddingBottom: "12px" }}>
                <div className="flex items-center justify-between" style={{ fontSize: "13px" }}>
                  <span style={{ color: S.ash }}>Productos</span>
                  <span className="font-semibold" style={{ color: S.paper }}>{totalItems}</span>
                </div>
                <div className="flex items-center justify-between" style={{ fontSize: "13px" }}>
                  <span style={{ color: S.ash }}>Envío</span>
                  <span style={{ color: S.paper }}>{loading ? "Calculando..." : shippingCost === 0 ? "Gratis" : formatPEN(shippingCost)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span style={{ fontSize: "13px", color: S.ash }}>Total sin cupón</span>
                <span
                  className="font-black tabular-nums"
                  style={{
                    fontFamily: "'Bebas Neue', 'Roboto Condensed', sans-serif",
                    fontSize: "28px",
                    letterSpacing: "0.04em",
                    color: S.paper,
                  }}
                >
                  {formatPEN(total + shippingCost)}
                </span>
              </div>

              <p style={{ fontSize: "12px", color: S.ash }}>
                Envío gratis desde {formatPEN(freeShippingFrom)} en productos antes del descuento. Los cupones promocionales (ej. ODERA10) se aplican al continuar al checkout. Confirmamos stock y total antes de que pagues.
              </p>

              {loading || loadError || invalidItems ? <p role="status" className="text-sm" style={{color: S.ash}}>{loading ? "Actualizando disponibilidad…" : "Revisa los productos indicados para continuar."}</p> : <Link
                href="/checkout"
                className="btn-brand justify-center w-full"
                style={{ fontSize: "13px", padding: "14px", textAlign: "center" }}
              >
                Continuar compra →
              </Link>}

              <Link
                href="/catalog" prefetch={false}
                className="text-center font-semibold transition-colors hover:text-[var(--vermeil)]"
                style={{ fontSize: "12px", color: S.ash, letterSpacing: "0.04em" }}
              >
                Seguir comprando
              </Link>

              {/* Trust strip — tema oscuro */}
              <div
                className="flex items-start gap-2.5 p-3"
                style={{ background: S.ink3, border: S.border, borderRadius: "2px" }}
              >
                <svg className="h-4 w-4 shrink-0 mt-0.5" style={{ color: "var(--vermeil)" }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                <p style={{ fontSize: "11px", color: S.ash, lineHeight: "1.5" }}>
                  Compra protegida · pedido registrado, validación de pago manual y seguimiento por número de pedido.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
