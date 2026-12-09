"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// "Buy X get Y free": in every X+Y tickets of one order, the Y cheapest are free (repeats).
// Doesn't stack with the early bird or group offer: checkout uses whichever total is lowest.
export default function BundleOfferEditor({
  eventId,
  maxSeats,
  initial,
}: {
  eventId: string;
  maxSeats: number;
  initial: { buy: number | null; free: number | null };
}) {
  const router = useRouter();
  const enabled = initial.buy !== null && initial.free !== null;
  const [buy, setBuy] = useState(initial.buy ?? 3);
  const [free, setFree] = useState(initial.free ?? 1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(on: boolean) {
    setMessage(null);
    if (on && !(buy >= 1 && buy <= 20)) return setMessage({ ok: false, text: "\"Buy\" must be between 1 and 20." });
    if (on && !(free >= 1 && free <= 10)) return setMessage({ ok: false, text: "\"Free\" must be between 1 and 10." });
    const size = buy + free;
    if (on && size > 20) return setMessage({ ok: false, text: "Buy + free can't be more than 20 tickets." });
    setBusy(true);
    const patch: Record<string, number | null> = on ? { bundle_buy: buy, bundle_free: free } : { bundle_buy: null, bundle_free: null };
    // One full set must fit in one order.
    if (on && maxSeats < size) patch.max_seats_per_order = size;
    const { error } = await createClient().from("events").update(patch).eq("id", eventId);
    setBusy(false);
    if (error) return setMessage({ ok: false, text: "Couldn't save the offer." });
    setMessage({
      ok: true,
      text: on
        ? `Offer saved: buy ${buy} get ${free} free.${maxSeats < size ? ` The per-order seat limit was raised to ${size} so a full set fits in one order.` : ""}`
        : "Offer turned off.",
    });
    router.refresh();
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p className="small muted" style={{ margin: 0 }}>
        In every {buy + free} tickets of one order, the {free} cheapest {free === 1 ? "is" : "are"} free, and it repeats (e.g. {2 * (buy + free)} tickets ={" "}
        {2 * free} free). It doesn&apos;t stack with the early bird or group offer; checkout uses whichever gives the lower total. Status:{" "}
        <strong>{enabled ? `On (buy ${initial.buy} get ${initial.free})` : "Off"}</strong> · Per-order limit: {maxSeats} seats
      </p>
      <div className="promo-row" style={{ alignItems: "end" }}>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Buy
          <input className="field" type="number" min={1} max={20} value={buy} onChange={(e) => setBuy(Number(e.target.value) || 0)} style={{ width: 90 }} />
        </label>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Get free
          <input className="field" type="number" min={1} max={10} value={free} onChange={(e) => setFree(Number(e.target.value) || 0)} style={{ width: 90 }} />
        </label>
        <button type="button" className="premium-button" disabled={busy} onClick={() => save(true)}>
          {busy ? "Saving…" : enabled ? "Save offer" : "Turn on offer"}
        </button>
        {enabled && (
          <button type="button" className="btn btn-outline" style={{ color: "#743b42" }} disabled={busy} onClick={() => save(false)}>
            Turn off
          </button>
        )}
      </div>
      {message && (
        <p className="demo-message" role="status" style={message.ok ? undefined : { borderLeftColor: "#ba4444", color: "#a03434" }}>
          {message.text}
        </p>
      )}
    </div>
  );
}
