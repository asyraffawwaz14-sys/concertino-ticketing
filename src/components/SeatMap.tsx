"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock3, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { holdErrorMessage, toSeatCells, type SeatCell, type SeatMapRow } from "@/lib/seats";
import type { Tier } from "@/lib/data";

const REFRESH_MS = 15_000;

type Props = {
  eventId: string;
  slug: string;
  initialSeats: SeatCell[];
  tiers: Tier[];
  maxSeats: number;
  signedIn: boolean;
};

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

export default function SeatMap({ eventId, slug, initialSeats, tiers, maxSeats, signedIn }: Props) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [seats, setSeats] = useState(initialSeats);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const tierById = useMemo(() => new Map(tiers.map((t) => [t.id, t])), [tiers]);
  const held = seats.filter((s) => s.mine);
  const heldUntil = held.reduce<string | null>((min, s) => (!min || (s.heldUntil && s.heldUntil < min) ? s.heldUntil : min), null);
  const secondsLeft = useCountdown(heldUntil);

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
      router.push(`/login?next=${encodeURIComponent(`/events/${slug}/seats`)}`);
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

  async function checkout() {
    setBusy(true);
    setMessage("");
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId }),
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
  const priceOf = (s: SeatCell) => tierById.get(s.tierId)?.price ?? 0;
  const pickedSeats = seats.filter((s) => picked.includes(s.id));
  const total = [...held, ...pickedSeats].reduce((sum, s) => sum + priceOf(s), 0);
  const clock = secondsLeft !== null ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}` : "";

  return (
    <div className="panel">
      <p className="seatmap-hint muted small">Swipe sideways to see every block →</p>
      <div className="seatmap-scroll">
        <div className="seatmap">
          <div className="stage">STAGE</div>
          {rows.map(({ row, blocks }) => (
            <div key={row} className="seat-row">
              <strong className="row-label">{row}</strong>
              {blocks.map((cells) => (
                <div key={cells[0].section} className="seat-block">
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
                </div>
              ))}
              <strong className="row-label">{row}</strong>
            </div>
          ))}
        </div>
      </div>

      <div className="legend">
        {tiers.map((t) => (
          <span key={t.id}>
            <i className="dot" style={{ background: t.color }} />
            {t.name} · Rp{t.price.toLocaleString("id-ID")}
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

      <hr style={{ border: 0, borderTop: "1px solid #e8dccb", margin: "25px 0" }} />

      <div className="flex" style={{ justifyContent: "space-between" }}>
        <div>
          <div className="muted small">Your seats (max {maxSeats})</div>
          <strong>{[...held, ...pickedSeats].map(label).join(", ") || "None"}</strong>
        </div>
        <div>
          <div className="muted small">Estimated total</div>
          <strong>Rp{total.toLocaleString("id-ID")}</strong>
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
          {held.length ? `CHECKOUT · Rp${held.reduce((sum, s) => sum + priceOf(s), 0).toLocaleString("id-ID")}` : "CHECKOUT"}
        </button>
      </div>
      <p className="muted small">Hold your seats first, then check out. Held seats are reserved for 10 minutes, and until your payment deadline once you check out. Tap a dark seat to release it.</p>
    </div>
  );
}
