"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock3, Maximize2, Minus, Plus, Tag, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  holdErrorMessage,
  promoErrorMessage,
  toSeatCells,
  blockLayout,
  SEAT_PX,
  SEAT_GAP_PX,
  PROMO_CATEGORY_LABEL,
  type PromoPreview,
  type SeatCell,
  type SeatMapRow,
} from "@/lib/seats";
import type { Tier, VenueMarker } from "@/lib/data";

const REFRESH_MS = 15_000;

type Props = {
  eventId: string;
  slug: string;
  initialSeats: SeatCell[];
  tiers: Tier[];
  maxSeats: number;
  signedIn: boolean;
  markers?: VenueMarker[];
  /** Early-bird percentage running now, or null. */
  earlyBird?: number | null;
  /** Group offer: percent off when one order has at least `min` tickets. */
  groupOffer?: { min: number; percent: number } | null;
  /** Code from an invitation link: filled in and applied as soon as seats are held. */
  linkCode?: string | null;
  /** Account name, filled in for the first ticket. */
  myName?: string | null;
  /** Buy X get Y free: in every X+Y tickets the Y cheapest are free. */
  bundle?: { buy: number; free: number } | null;
};

const markerTitle = (label: string) => (label === "FOH" ? "Front of house (sound & lighting desk)" : label);


function useCountdown(until: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  if (!until) return null;
  return Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
}

const ZOOM_MIN = 0.3;
const ZOOM_MAX = 2;
// Next 10% step up or down, so a fitted zoom such as 37% goes to 40% / 30%.
const step = (z: number, dir: 1 | -1) =>
  Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, dir > 0 ? Math.floor(z * 10 + 1e-6) / 10 + 0.1 : Math.ceil(z * 10 - 1e-6) / 10 - 0.1));

export default function SeatMap({ eventId, slug, initialSeats, tiers, maxSeats, signedIn, markers = [], earlyBird = null, groupOffer = null, bundle = null, linkCode = null, myName = null }: Props) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [seats, setSeats] = useState(initialSeats);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [promoInput, setPromoInput] = useState(linkCode ?? "");
  const [promo, setPromo] = useState<PromoPreview | null>(null);
  const [promoMessage, setPromoMessage] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});

  const tierById = useMemo(() => new Map(tiers.map((t) => [t.id, t])), [tiers]);
  const held = seats.filter((s) => s.mine);
  const heldUntil = held.reduce<string | null>((min, s) => (!min || (s.heldUntil && s.heldUntil < min) ? s.heldUntil : min), null);
  const secondsLeft = useCountdown(heldUntil);
  const heldKey = held.map((s) => s.id).sort().join(",");

  // A preview is only valid for the exact seats it was computed on.
  useEffect(() => {
    setPromo(null);
    if (heldKey && linkCode && promoInput === linkCode) checkCode(linkCode);
    // Runs only when the held seats change; the typed code is read as it is at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldKey]);

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_seat_map", { p_event_id: eventId });
    if (error) return;
    const next = toSeatCells(data as SeatMapRow[]);
    setSeats(next);
    // Drop local picks that someone else grabbed in the meantime.
    const free = new Set(next.filter((s) => s.status === "available").map((s) => s.id));
    setPicked((p) => p.filter((id) => free.has(id)));
  }, [supabase, eventId]);

  useEffect(() => {
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    if (secondsLeft === 0) {
      setMessage("Your hold expired and the seats were released.");
      refresh();
    }
  }, [secondsLeft, refresh]);

  // Rows → blocks → seats, so aisles fall between blocks.
  const blockOf = useMemo(() => blockLayout(seats), [seats]);
  const rows = useMemo(() => {
    const byRow = new Map<string, Map<string, SeatCell[]>>();
    for (const s of seats) {
      const blocks = byRow.get(s.row) ?? new Map<string, SeatCell[]>();
      blocks.set(s.section, [...(blocks.get(s.section) ?? []), s]);
      byRow.set(s.row, blocks);
    }
    return [...byRow.entries()].map(([row, blocks]) => ({
      row,
      blocks: [...blocks.entries()].sort(([, a], [, b]) => a[0].number - b[0].number).map(([, cells]) => cells),
    }));
  }, [seats]);

  const room = maxSeats - held.length;

  // Zoom: phones open on the whole map (shrunk to fit); − / + go up to full size and beyond.
  const scrollRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const naturalWidth = useRef(0);
  const [zoom, setZoom] = useState(1);
  const fitZoom = useCallback(() => {
    // clientWidth includes the scroller's 8px side padding.
    const box = (scrollRef.current?.clientWidth ?? 0) - 16;
    if (box <= 0 || !naturalWidth.current) return 1;
    return Math.max(ZOOM_MIN, Math.min(1, Math.floor((box / naturalWidth.current) * 100) / 100));
  }, []);
  useLayoutEffect(() => {
    // Measured once at 100%, before any zoom is applied.
    if (mapRef.current) naturalWidth.current = mapRef.current.scrollWidth;
    setZoom(fitZoom());
  }, [fitZoom]);

  function toggle(seat: SeatCell) {
    setMessage("");
    if (seat.mine) {
      release([seat.id]);
      return;
    }
    setPicked((p) => (p.includes(seat.id) ? p.filter((id) => id !== seat.id) : p.length < room ? [...p, seat.id] : p));
  }

  async function hold() {
    if (!signedIn) {
      router.push(`/login?next=${encodeURIComponent(`/events/${slug}/seats${linkCode ? `?invite=${linkCode}` : ""}`)}`);
      return;
    }
    setBusy(true);
    setMessage("");
    const { error } = await supabase.rpc("hold_seats", { p_event_id: eventId, p_seat_ids: picked });
    if (error) setMessage(holdErrorMessage(error.message));
    else setPicked([]);
    await refresh();
    setBusy(false);
  }

  async function release(seatIds: string[] | null) {
    setBusy(true);
    const { data } = await supabase.rpc("release_seats", { p_event_id: eventId, p_seat_ids: seatIds });
    if (data === 0) setMessage("These seats are in checkout. Finish the payment or wait for it to expire.");
    await refresh();
    setBusy(false);
  }

  async function applyPromo(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = promoInput.trim();
    if (code) await checkCode(code);
  }

  async function checkCode(code: string) {
    setBusy(true);
    setPromoMessage("");
    const { data, error } = await supabase.rpc("check_promo", { p_event_id: eventId, p_code: code });
    if (error) {
      setPromo(null);
      setPromoMessage(promoErrorMessage(error.message) ?? "Couldn't check that code. Please try again.");
    } else {
      setPromo(data as PromoPreview);
    }
    setBusy(false);
  }

  // The first ticket defaults to the buyer; the others have to be filled in.
  const nameOf = (s: SeatCell) => names[s.id] ?? (s.id === held[0]?.id ? myName ?? "" : "");

  async function checkout() {
    const missing = held.filter((s) => !nameOf(s).trim());
    if (missing.length) {
      setMessage(`Enter a guest name for seat ${missing.map((s) => `${s.row}${s.number}`).join(", ")}.`);
      document.getElementById(`name-${missing[0].id}`)?.focus();
      return;
    }
    setBusy(true);
    setMessage("");
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId, promoCode: promo?.code ?? null, names: Object.fromEntries(held.map((s) => [s.id, nameOf(s).trim()])) }),
    });
    const body = (await res.json().catch(() => ({}))) as { url?: string; code?: string; error?: string };
    if (body.url) {
      window.location.href = body.url;
      return;
    }
    setMessage(body.error ?? "Checkout failed. Please try again.");
    if (body.code) router.push(`/orders/${body.code}`);
    await refresh();
    setBusy(false);
  }

  const label = (s: SeatCell) => `${s.row}${s.number}`;
  // What the buyer pays now: the early-bird price when one is running (the server charges the same).
  const pickedSeats = seats.filter((s) => picked.includes(s.id));
  const seatCount = held.length + pickedSeats.length;
  // Mirrors create_order: early bird and group offer don't stack, the larger one applies.
  const pctFor = (count: number) => Math.max(earlyBird ?? 0, groupOffer && count >= groupOffer.min ? groupOffer.percent : 0) || null;
  const groupActive = groupOffer !== null && seatCount >= groupOffer.min && groupOffer.percent > (earlyBird ?? 0);
  const priceAt = (s: SeatCell, pct: number | null) => {
    const t = tierById.get(s.tierId);
    if (!t) return 0;
    return pct && t.price > 0 ? Math.round((t.price * (100 - pct)) / 100) : t.price;
  };
  // Mirrors held_seat_prices: the percent total, or the bundle total (cheapest paid seats free) when lower.
  const freeCount = (count: number) => (bundle ? Math.floor(count / (bundle.buy + bundle.free)) * bundle.free : 0);
  const bundleSaving = (list: SeatCell[]) =>
    list
      .map((s) => priceAt(s, null))
      .filter((p) => p > 0)
      .sort((a, b) => a - b)
      .slice(0, freeCount(list.length))
      .reduce((n, p) => n + p, 0);
  const sum = (list: SeatCell[]) => {
    const pct = pctFor(list.length);
    const pctTotal = list.reduce((n, s) => n + priceAt(s, pct), 0);
    const bundleTotal = list.reduce((n, s) => n + priceAt(s, null), 0) - bundleSaving(list);
    return freeCount(list.length) > 0 && bundleTotal < pctTotal ? bundleTotal : pctTotal;
  };
  const allSeats = [...held, ...pickedSeats];
  const bundleWins = bundle !== null && freeCount(allSeats.length) > 0 && sum(allSeats) < allSeats.reduce((n, s) => n + priceAt(s, pctFor(allSeats.length)), 0);
  const total = sum([...held, ...pickedSeats]);
  const heldTotal = sum(held);
  // KOL codes replace every other offer (held_seat_prices does the same on the server).
  const kolApplied = promo?.category === "kol";
  const clock = secondsLeft !== null ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}` : "";

  return (
    <div className="panel">
      <div className="seatmap-zoom" role="group" aria-label="Zoom the seat map">
        <button type="button" onClick={() => setZoom((z) => step(z, -1))} disabled={zoom <= ZOOM_MIN} aria-label="Zoom out">
          <Minus size={16} />
        </button>
        <span aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => setZoom((z) => step(z, 1))} disabled={zoom >= ZOOM_MAX} aria-label="Zoom in">
          <Plus size={16} />
        </button>
        <button type="button" className="seatmap-fit" onClick={() => setZoom(fitZoom())} aria-label="Fit the whole seat map on screen">
          <Maximize2 size={14} /> Full map
        </button>
      </div>
      <div className="seatmap-scroll" ref={scrollRef}>
        <div ref={mapRef} style={{ zoom }} className={`seatmap ${markers.some((m) => m.placement === "outside") ? "has-outside" : ""}`}>
          <div className="stage">STAGE</div>
          {rows.map(({ row, blocks }) => (
            <div key={row} className="seat-row">
              <strong className="row-label">{row}</strong>
              {blocks.map((cells) => (
                <div key={cells[0].section} {...blockOf(row, cells[0].section)}>
                  {cells.map((s) => {
                    const tier = tierById.get(s.tierId);
                    const taken = s.status !== "available" && !s.mine;
                    const isPicked = picked.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-label={`Seat ${label(s)}${tier ? `, ${tier.name}` : ""}${s.mine ? ", held by you" : taken ? ", unavailable" : ""}`}
                        aria-pressed={isPicked || s.mine}
                        disabled={taken || busy}
                        onClick={() => toggle(s)}
                        className={`seat mini ${taken ? "sold" : ""} ${isPicked ? "selected" : ""} ${s.mine ? "mine" : ""}`}
                        style={taken || s.mine ? undefined : { background: tier?.color }}
                      >
                        {s.number}
                      </button>
                    );
                  })}
                  {markers
                    .filter((m) => m.row === row && m.section === cells[0].section)
                    .map((m) =>
                      m.placement === "outside" ? (
                        <div key={m.label} aria-hidden style={{ width: m.seats * SEAT_PX + (m.seats - 1) * SEAT_GAP_PX }} />
                      ) : (
                        <div
                          key={m.label}
                          className="seat-marker"
                          style={{ width: m.seats * SEAT_PX + (m.seats - 1) * SEAT_GAP_PX }}
                          title={markerTitle(m.label)}
                        >
                          {m.label}
                        </div>
                      )
                    )}
                </div>
              ))}
              <strong className="row-label row-label-end">
                {row}
                {markers
                  .filter((m) => m.row === row && m.placement === "outside")
                  .map((m) => (
                    <span key={m.label} className="seat-marker seat-marker-outside" title={markerTitle(m.label)}>
                      {m.label}
                    </span>
                  ))}
              </strong>
            </div>
          ))}
        </div>
      </div>

      <div className="legend">
        {tiers.map((t) => (
          <span key={t.id}>
            <i className="dot" style={{ background: t.color }} />
            {t.name} ·{" "}
            {t.invitation_only ? (
              "Invitation only"
            ) : t.price <= 0 ? (
              "Price to be announced"
            ) : t.sale_price != null ? (
              <>
                <s className="price-was">Rp{t.price.toLocaleString("id-ID")}</s> <strong>Rp{t.sale_price.toLocaleString("id-ID")}</strong>
              </>
            ) : (
              `Rp${t.price.toLocaleString("id-ID")}`
            )}
          </span>
        ))}
        <span><i className="dot" style={{ background: "#2c1821" }} />Held by you</span>
        <span><i className="dot" style={{ background: "#a9a5a4" }} />Unavailable</span>
      </div>

      {held.length > 0 && (
        <div className="hold-banner" role="status">
          <Clock3 size={18} />
          <span>
            {held.length} seat{held.length > 1 ? "s" : ""} held for you · <strong>{clock}</strong> left
          </span>
          <button type="button" className="text-button" onClick={() => release(null)} disabled={busy}>
            <X size={14} /> Release all
          </button>
        </div>
      )}

      {message && <p className="demo-message" role="alert">{message}</p>}

      {held.length > 0 && (
        <fieldset className="promo-box guest-names">
          <legend className="small">Names on the tickets</legend>
          <p className="small muted" style={{ margin: 0 }}>Who will sit in each seat? You can change the names later, until the guest arrives.</p>
          {held.map((s) => (
            <label key={s.id} htmlFor={`name-${s.id}`}>
              <span>Seat {label(s)}</span>
              <input
                id={`name-${s.id}`}
                className="field"
                value={nameOf(s)}
                onChange={(e) => setNames((n) => ({ ...n, [s.id]: e.target.value }))}
                placeholder="Guest name"
                maxLength={120}
                autoComplete="off"
              />
            </label>
          ))}
          {held.length > 1 && nameOf(held[0]).trim() && (
            <button
              type="button"
              className="text-button"
              style={{ color: "#743b42", marginLeft: 0, justifySelf: "start" }}
              onClick={() => setNames(Object.fromEntries(held.map((s) => [s.id, nameOf(held[0])])))}
            >
              Use “{nameOf(held[0]).trim()}” for every seat
            </button>
          )}
        </fieldset>
      )}

      {held.length > 0 && (
        <form className="promo-box" onSubmit={applyPromo}>
          <label htmlFor="promo" className="small" style={{ fontWeight: 700 }}>
            <Tag size={14} /> Promo or invitation code
          </label>
          <div className="promo-row">
            <input
              id="promo"
              className="field"
              value={promoInput}
              onChange={(e) => {
                setPromoInput(e.target.value.toUpperCase());
                setPromoMessage("");
              }}
              placeholder="e.g. KOL-NAME"
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={32}
            />
            {promo ? (
              <button type="button" className="btn btn-outline" style={{ color: "#743b42" }} onClick={() => { setPromo(null); setPromoInput(""); }}>
                Remove
              </button>
            ) : (
              <button type="submit" className="btn btn-outline" style={{ color: "#743b42" }} disabled={busy || !promoInput.trim()}>
                Apply
              </button>
            )}
          </div>
          {promo && (
            <p className="promo-applied" role="status">
              <strong>{promo.code}</strong> · {PROMO_CATEGORY_LABEL[promo.category]} ·{" "}
              {promo.total === 0 ? "Complimentary seats" : `−Rp${promo.discount.toLocaleString("id-ID")}`}
              {kolApplied && " · Other offers don't apply with this code."}
              {kolApplied && promo.total > heldTotal && ` Without it you'd pay Rp${heldTotal.toLocaleString("id-ID")}.`}
            </p>
          )}
          {promoMessage && <p className="small" style={{ color: "#a03434", margin: 0 }}>{promoMessage}</p>}
        </form>
      )}

      {bundle && !kolApplied && (
        <p className="group-offer-note" role="status">
          {bundleWins
            ? `Buy ${bundle.buy} get ${bundle.free} free applied: ${freeCount(seatCount)} free ticket${freeCount(seatCount) === 1 ? "" : "s"} (the cheapest).`
            : seatCount > 0 && freeCount(seatCount) === 0
              ? `Add ${bundle.buy + bundle.free - seatCount} more ticket${bundle.buy + bundle.free - seatCount === 1 ? "" : "s"} to get ${bundle.free} free (buy ${bundle.buy} get ${bundle.free}).`
              : seatCount > 0
                ? `Buy ${bundle.buy} get ${bundle.free} free: your current discount already gives a lower total, so that one is used.`
                : `Buy ${bundle.buy} get ${bundle.free} free: the cheapest ${bundle.free === 1 ? "ticket" : "tickets"} in every ${bundle.buy + bundle.free} ${bundle.free === 1 ? "is" : "are"} free.`}
          {bundle.buy + bundle.free > maxSeats && " (Not available yet: the per-order seat limit is lower.)"}
        </p>
      )}

      {groupOffer && groupOffer.percent > (earlyBird ?? 0) && !bundleWins && !kolApplied && (
        <p className="group-offer-note" role="status">
          {groupActive
            ? `Group offer applied: ${groupOffer.percent}% off for ${seatCount} tickets.`
            : seatCount > 0
              ? `Add ${groupOffer.min - seatCount} more ticket${groupOffer.min - seatCount === 1 ? "" : "s"} to get ${groupOffer.percent}% off (group offer, ${groupOffer.min}+ tickets).`
              : `Group offer: ${groupOffer.percent}% off when you buy ${groupOffer.min} or more tickets in one order.`}
          {groupOffer.min > maxSeats && " (Not available yet: the per-order seat limit is lower.)"}
        </p>
      )}

      <hr style={{ border: 0, borderTop: "1px solid #e8dccb", margin: "25px 0" }} />

      <div className="flex" style={{ justifyContent: "space-between" }}>
        <div>
          <div className="muted small">Your seats (max {maxSeats})</div>
          <strong>{[...held, ...pickedSeats].map(label).join(", ") || "None"}</strong>
        </div>
        <div>
          <div className="muted small">Estimated total</div>
          <strong>
            {promo && picked.length === 0 ? (
              <>
                <s className="muted" style={{ fontWeight: 400, marginRight: 6 }}>Rp{promo.subtotal.toLocaleString("id-ID")}</s>
                Rp{promo.total.toLocaleString("id-ID")}
              </>
            ) : (
              `Rp${total.toLocaleString("id-ID")}`
            )}
          </strong>
        </div>
      </div>

      <div className="flex" style={{ marginTop: 20 }}>
        <button
          type="button"
          className="btn btn-gold"
          onClick={hold}
          disabled={busy || picked.length === 0}
          style={picked.length === 0 ? { opacity: 0.55, cursor: "not-allowed" } : undefined}
        >
          {busy ? "PLEASE WAIT…" : signedIn ? `HOLD ${picked.length || ""} SEAT${picked.length === 1 ? "" : "S"} FOR 10 MIN` : "SIGN IN TO HOLD SEATS"}
        </button>
        <button
          type="button"
          className="btn btn-outline"
          onClick={checkout}
          disabled={busy || held.length === 0}
          style={{ color: "#6a2836", ...(held.length === 0 ? { opacity: 0.55, cursor: "not-allowed" } : {}) }}
        >
          {held.length === 0
            ? "CHECKOUT"
            : promo?.total === 0
              ? "CLAIM INVITATION"
              : `CHECKOUT · Rp${(promo ? promo.total : heldTotal).toLocaleString("id-ID")}`}
        </button>
      </div>
      <p className="muted small">Hold your seats first, then check out. Held seats are reserved for 10 minutes, and until your payment deadline once you check out. Tap a dark seat to release it.</p>
    </div>
  );
}
