"use client";

import { useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { apiPost } from "@/lib/apiClient";
import { formatPEN } from "@/lib/money";
import { db } from "@/lib/firebase/client";
import { Input } from "@/components/ui/fields";
import { Button } from "@/components/ui/button";
import { parseTrackingUrl } from "@/lib/trackingUrl";

type TrackResponse = {
  orderId: string;
  publicCode: string;
  status: string;
  customer?: { name?: string; email?: string; phone?: string };
  reservedUntilMs: number | null;
  itemsSnapshots: {
    nameSnapshot: string;
    qty: number;
    unitPriceSnapshot: number;
    variantSnapshot?: { id?: string; model?: string; size?: string; color?: string };
  }[];
  totals: { subtotal: number; discountAmount?: number; shippingCost?: number; totalToPay: number } | null;
  couponCode?: string;
  shipping?:
    | {
        method: "LIMA_DELIVERY";
        receiverName: string;
        receiverDni: string;
        receiverPhone: string;
        district: string;
        addressLine1: string;
        reference?: string;
      }
    | {
        method: "AGENCIA_PROVINCIA";
        receiverName: string;
        receiverDni: string;
        receiverPhone: string;
        department: string;
        province: string;
        agencyName: string;
        agencyAddress: string;
        reference?: string;
      };
  payment: { operationCode?: string; method?: string; paymentSentAt?: any };
};

const STATUS_STYLE: Record<string, { dot: string; badge: string; label: string }> = {
  PENDING_VALIDATION: { dot: "bg-amber-500", badge: "bg-amber-50 text-amber-700 border-amber-200", label: "Pendiente de validación" },
  SCHEDULED: { dot: "bg-slate-400", badge: "bg-[var(--ink-3)] text-[var(--paper-2)] border-[var(--ash-2)]", label: "Reservado · pendiente de pago" },
  PAYMENT_SENT: { dot: "bg-blue-500", badge: "bg-blue-50 text-blue-700 border-blue-200", label: "Pago reportado" },
  PAID: { dot: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "Pago confirmado" },
  PREPARING: { dot: "bg-violet-500", badge: "bg-violet-50 text-violet-700 border-violet-200", label: "Preparando pedido" },
  SHIPPED: { dot: "bg-violet-500", badge: "bg-violet-50 text-violet-700 border-violet-200", label: "En camino" },
  DELIVERED: { dot: "bg-emerald-600", badge: "bg-emerald-100 text-emerald-800 border-emerald-300", label: "Entregado" },
  CANCELLED: { dot: "bg-rose-500", badge: "bg-rose-50 text-rose-700 border-rose-200", label: "Cancelado" },
  EXPIRED: { dot: "bg-rose-400", badge: "bg-rose-50 text-rose-600 border-rose-200", label: "Vencido" },
  CANCELLED_EXPIRED: { dot: "bg-rose-400", badge: "bg-rose-50 text-rose-600 border-rose-200", label: "Reserva vencida" },
};

function StatusPill({ status }: { status: string }) {
  const s = STATUS_STYLE[status] ?? { dot: "bg-slate-400", badge: "bg-[var(--ink-3)] text-[var(--paper-2)] border-[var(--ash-2)]", label: status };
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${s.badge}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${s.dot}`} />
      <span className="min-w-0">{s.label}</span>
    </span>
  );
}

function shippingLabel(shipping: TrackResponse["shipping"]): string {
  if (!shipping) return "";
  if (shipping.method === "LIMA_DELIVERY") {
    return `Delivery Lima — ${shipping.district} (Recibe: ${shipping.receiverName})`;
  }
  return `Agencia provincia — ${shipping.department}, ${shipping.province} (${shipping.agencyName}) — Recoge: ${shipping.receiverName}`;
}

function onlyDigits(v: string): string {
  return v.replace(/\D+/g, "");
}

function shippingAddressText(shipping: TrackResponse["shipping"]): string {
  if (!shipping) return "-";
  if (shipping.method === "LIMA_DELIVERY") {
    return `${shipping.district} - ${shipping.addressLine1}${shipping.reference ? ` (Ref: ${shipping.reference})` : ""}`;
  }
  return `${shipping.department}, ${shipping.province} - Agencia ${shipping.agencyName} (${shipping.agencyAddress})${shipping.reference ? ` (Ref: ${shipping.reference})` : ""}`;
}

function TrackPageInner() {
  const [trackingUrl, setTrackingUrl] = useState("");
  const [publicCode, setPublicCode] = useState("");
  const [trackingToken, setTrackingToken] = useState("");
  const [data, setData] = useState<TrackResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [copyMsg, setCopyMsg] = useState<string | null>(null);
  const [recent, setRecent] = useState<Array<{ publicCode: string; trackingToken: string; ts: number }>>([]);
  const [businessWhatsapp, setBusinessWhatsapp] = useState("");

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (data?.status !== "SCHEDULED") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [data?.status, data?.reservedUntilMs]);
  const expired = data?.status === "CANCELLED_EXPIRED" || (data?.status === "SCHEDULED" && Boolean(data.reservedUntilMs) && now >= data.reservedUntilMs!);

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyMsg(`${label} copiado.`);
      setTimeout(() => setCopyMsg(null), 1800);
    } catch {
      setCopyMsg("No se pudo copiar. Inténtalo de nuevo.");
      setTimeout(() => setCopyMsg(null), 1800);
    }
  }

  async function load(nextPublicCode?: string, nextTrackingToken?: string) {
    const code = (nextPublicCode ?? publicCode).trim();
    const token = (nextTrackingToken ?? trackingToken).trim();

    setBusy(true);
    setError(null);
    setData(null);
    try {
      const res = await apiPost<TrackResponse>("/api/track", { publicCode: code, trackingToken: token });
      setData(res);
    } catch {
      setError("No pudimos encontrar tu pedido. Revisa el número y el código de seguimiento.");
    } finally {
      setBusy(false);
    }
  }

  function applyTrackingUrl() {
    if (!trackingUrl.trim()) return;
    const tracking = parseTrackingUrl(trackingUrl);
    if (!tracking) {
      setError("El enlace de seguimiento no es válido.");
      return;
    }
    setError(null);
    setPublicCode(tracking.publicCode);
    setTrackingToken(tracking.trackingToken);
    void load(tracking.publicCode, tracking.trackingToken);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qCode = params.get("publicCode") ?? "";
    const qToken = params.get("trackingToken") ?? "";
    if (!qCode || !qToken) return;

    setPublicCode(qCode);
    setTrackingToken(qToken);
    void load(qCode, qToken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("odera_recent_tracking");
      const list = raw ? (JSON.parse(raw) as Array<{ publicCode: string; trackingToken: string; ts: number }>) : [];
      setRecent(Array.isArray(list) ? list.slice(0, 5) : []);
    } catch {
      setRecent([]);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const snap = await getDoc(doc(db, "settings", "store"));
        if (!mounted || !snap.exists()) return;
        const raw = String(snap.data()?.publicWhatsapp ?? "");
        if (!raw) return;
        if (raw.startsWith("http://") || raw.startsWith("https://")) {
          setBusinessWhatsapp(raw);
          return;
        }
        const digits = onlyDigits(raw);
        if (digits) setBusinessWhatsapp(`https://wa.me/${digits}`);
      } catch {
        // ignore
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const waText = useMemo(() => {
    if (!data) return "";
    const name = data.customer?.name ?? data.shipping?.receiverName ?? "-";
    const phone = data.customer?.phone ?? data.shipping?.receiverPhone ?? "-";
    const address = shippingAddressText(data.shipping);
    const paymentMethod = data.payment?.method ?? "-";
    const items = (data.itemsSnapshots ?? [])
      .map((it) => `- ${it.nameSnapshot} x${it.qty} (S/ ${(Number(it.unitPriceSnapshot) * Number(it.qty)).toFixed(2)})`)
      .join("\n");
    const total = data.totals?.totalToPay ?? 0;
    return [
      `Pedido: ${data.publicCode}`,
      `Código de seguimiento: ${trackingToken || "-"}`,
      `Nombre: ${name}`,
      `Teléfono: ${phone}`,
      `Dirección: ${address}`,
      `Método de pago: ${paymentMethod}`,
      "",
      "Productos:",
      items || "-",
      "",
      `Total: S/ ${Number(total).toFixed(2)}`,
      "",
      "Adjunto mi comprobante",
    ].join("\n");
  }, [data, trackingToken]);

  const waHref = useMemo(() => {
    if (!businessWhatsapp || !waText) return "";
    if (businessWhatsapp.includes("wa.me/")) return `${businessWhatsapp}?text=${encodeURIComponent(waText)}`;
    return businessWhatsapp;
  }, [businessWhatsapp, waText]);

  return (
    <div className="shopping-flow mx-auto max-w-4xl px-4 py-8 flex flex-col gap-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl md:text-3xl font-display font-bold text-[var(--paper)]">Seguimiento de pedido</h1>
        <p className="text-sm text-[var(--ash)] mt-1">Consulta el estado de tu compra con tu número de pedido y código de seguimiento.</p>
      </div>

      {/* Search Form */}
      <div className="rounded-2xl border border-[var(--ash-2)] bg-[var(--ink-2)] shadow-[var(--shadow-card)] p-5 flex flex-col gap-4">
        {recent.length ? (
          <div className="flex flex-col gap-2">
            <label className="text-xs font-semibold uppercase tracking-widest text-[var(--ash)]">Pedidos recientes</label>
            <div className="flex flex-wrap gap-2">
              {recent.map((r) => (
                <button
                  key={`${r.publicCode}:${r.trackingToken}`}
                  type="button"
                  onClick={() => {
                    setPublicCode(r.publicCode);
                    setTrackingToken(r.trackingToken);
                    void load(r.publicCode, r.trackingToken);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[var(--ash-2)] bg-[var(--surface-muted)] text-xs font-semibold text-[var(--paper-2)] hover:border-[var(--ash)] hover:bg-[var(--surface-hover)] transition-all duration-150"
                >
                  {r.publicCode}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="track-url" className="text-sm font-medium text-[var(--paper-2)]">Pegar enlace de seguimiento (opcional)</label>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <Input id="track-url" value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} placeholder="https://.../t/OD-0001/código-de-seguimiento" uiSize="sm" className="min-w-0 max-sm:text-base" />
            <Button type="button" variant="secondary" size="sm" onClick={applyTrackingUrl} className="shrink-0 whitespace-nowrap max-sm:w-24">Cargar</Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="track-public-code" className="text-sm font-medium text-[var(--paper-2)]">Número de pedido (ejemplo: OD-1234)</label>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <Input id="track-public-code" value={publicCode} onChange={(e) => setPublicCode(e.target.value)} uiSize="sm" className="min-w-0 max-sm:text-base" />
            <Button type="button" variant="secondary" size="sm" onClick={() => copyText(publicCode, "Número")} className="shrink-0 whitespace-nowrap max-sm:w-24">Copiar</Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="track-token" className="text-sm font-medium text-[var(--paper-2)]">Código de seguimiento</label>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <Input id="track-token" value={trackingToken} onChange={(e) => setTrackingToken(e.target.value)} uiSize="sm" className="min-w-0 font-mono max-sm:text-base" />
            <Button type="button" variant="secondary" size="sm" onClick={() => copyText(trackingToken, "Código")} className="shrink-0 whitespace-nowrap max-sm:w-24">Copiar</Button>
          </div>
        </div>

        <Button type="button" onClick={() => load()} disabled={busy} size="md">
          {busy ? "Buscando..." : "Consultar pedido"}
        </Button>

        {copyMsg ? (
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
            <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>
            {copyMsg}
          </div>
        ) : null}
        {error ? (
          <div className="flex items-center gap-2 text-sm text-destructive bg-rose-50 border border-rose-200 rounded-xl px-3 py-2.5">
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
            {error}
          </div>
        ) : null}
      </div>

      {/* Order Result */}
      {data ? (
        <div className="rounded-2xl border border-[var(--ash-2)] bg-[var(--ink-2)] shadow-[var(--shadow-card)] overflow-hidden fade-in-up">
          <div className="flex flex-col items-start justify-between gap-3 px-5 py-4 border-b border-[var(--ash-2)] sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-sm font-bold text-[var(--paper)] bg-[var(--ink-3)] px-2.5 py-1 rounded-lg">{data.publicCode}</span>
            </div>
            <StatusPill status={data.status} />
          </div>

          <div className="p-5 flex flex-col gap-3">
            {data.shipping ? <p className="text-sm text-[var(--ash)]">Envío: {shippingLabel(data.shipping)}</p> : null}

            {data.reservedUntilMs && (data.status === "SCHEDULED" || data.status === "CANCELLED_EXPIRED") ? (
              <p className="text-sm text-[var(--ash)]">
                Reserva vigente hasta: {new Date(data.reservedUntilMs).toLocaleString("es-PE", { timeZone: "America/Lima" })}{expired ? " (vencida)" : ""}
              </p>
            ) : null}

            <div className="border-t border-[var(--ash-2)] pt-3 flex flex-col gap-1.5 text-sm">
              {data.itemsSnapshots?.map((it, idx) => {
                const vText = [
                  it.variantSnapshot?.model && `Modelo: ${it.variantSnapshot.model}`,
                  it.variantSnapshot?.size && `Talla: ${it.variantSnapshot.size}`,
                  it.variantSnapshot?.color && `Color: ${it.variantSnapshot.color}`,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <div key={idx} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <span className="min-w-0 break-words text-[var(--paper-2)]">
                      {it.nameSnapshot} x {it.qty}
                      {vText ? <span className="block text-xs text-[var(--ash)]">{vText}</span> : null}
                    </span>
                    <span className="whitespace-nowrap text-right font-medium text-[var(--paper)] tabular-nums">{formatPEN(it.unitPriceSnapshot * it.qty)}</span>
                  </div>
                );
              })}
            </div>

            {data.totals ? (
              <div className="border-t border-[var(--ash-2)] pt-3 flex flex-col gap-1 text-sm">
                <div className="flex justify-between gap-3"><span className="text-[var(--ash)]">Subtotal</span><span className="shrink-0 whitespace-nowrap tabular-nums">{formatPEN(data.totals.subtotal)}</span></div>
                <div className="flex justify-between gap-3"><span className="text-[var(--ash)]">Descuento</span><span className="shrink-0 whitespace-nowrap tabular-nums">{data.totals.discountAmount ? `-${formatPEN(data.totals.discountAmount)}` : formatPEN(0)}</span></div>
                <div className="flex justify-between gap-3"><span className="text-[var(--ash)]">Envío</span><span className="shrink-0 whitespace-nowrap tabular-nums">{data.totals.shippingCost ? formatPEN(data.totals.shippingCost) : "Gratis"}</span></div>
                <div className="flex justify-between gap-3 font-semibold text-[var(--paper)]"><span>Total</span><span className="shrink-0 whitespace-nowrap tabular-nums">{formatPEN(data.totals.totalToPay)}</span></div>
                {data.couponCode ? (
                  <div className="text-xs font-semibold text-emerald-700 mt-1">Cupón aplicado: {data.couponCode}</div>
                ) : null}
              </div>
            ) : null}

            <div className="border-t border-[var(--ash-2)] pt-3">
              <p className="text-xs font-semibold uppercase tracking-widest text-[var(--ash)] mb-2">Notificar por WhatsApp</p>
              {waHref ? (
                <a href={waHref} target="_blank" rel="noreferrer" className="btn-brand inline-flex w-full min-w-0 items-center gap-2 text-center max-sm:px-3 max-sm:text-[13px] max-sm:tracking-[0.035em] sm:w-auto">
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3Zm5.2 12.7c-.2.6-1.2 1.1-1.7 1.2-.5.1-1.1.1-1.8-.1-.4-.1-.9-.3-1.6-.6-2.8-1.2-4.6-4-4.7-4.2-.1-.2-1.1-1.4-1.1-2.7 0-1.3.7-1.9.9-2.2.3-.3.6-.4.8-.4h.6c.2 0 .5 0 .7.5.2.5.8 1.9.9 2 .1.2.1.4 0 .6-.1.2-.2.4-.3.5-.1.2-.3.4-.4.5-.1.1-.2.3-.1.5.1.2.4.8 1 1.3.7.7 1.3 1 1.5 1.1.2.1.4.1.6-.1.2-.2.8-.9 1-1.2.2-.3.4-.3.6-.2.2.1 1.5.7 1.8.9.3.2.4.2.5.4.1.2.1.9-.1 1.5Z" />
                  </svg>
                  <span className="min-w-0">Enviar mensaje por WhatsApp</span>
                </a>
              ) : (
                <p className="text-xs text-[var(--ash)]">WhatsApp no disponible por el momento.</p>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {data?.status === "SCHEDULED" && !expired ? (
        <div className="rounded-2xl border border-[var(--ash-2)] bg-[var(--ink-2)] p-5 flex flex-col gap-3">
          <p className="text-sm text-[var(--ash)]">Tu pedido está reservado. Completa el pago antes de que venza la reserva.</p>
          <a
            href={`/checkout/pago?publicCode=${encodeURIComponent(data.publicCode)}&trackingToken=${encodeURIComponent(trackingToken)}`}
            className="btn-brand self-start"
          >
            Completar pago
          </a>
        </div>
      ) : null}

      {data && (data.status === "PAYMENT_SENT" || data.status === "PENDING_VALIDATION") ? <p className="text-sm text-[var(--ash)]">Comprobante recibido. Tu pago está pendiente de validación; no necesitas enviarlo otra vez.</p> : null}
    </div>
  );
}

export default function TrackPage() {
  return <TrackPageInner />;
}
