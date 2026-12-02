"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// Percent off when one order has at least `min` tickets. Doesn't stack with the early bird: checkout
// applies whichever is larger.
export default function GroupOfferEditor({
  eventId,
  maxSeats,
  initial,
}: {
  eventId: string;
  maxSeats: number;
  initial: { min: number | null; percent: number | null };
}) {
  const router = useRouter();
  const enabled = initial.min !== null && initial.percent !== null;
  const [min, setMin] = useState(initial.min ?? 8);
  const [percent, setPercent] = useState(initial.percent ?? 20);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(on: boolean) {
    setMessage(null);
    if (on && !(min >= 2 && min <= 50)) return setMessage({ ok: false, text: "Minimum tickets must be between 2 and 50." });
    if (on && !(percent >= 1 && percent <= 90)) return setMessage({ ok: false, text: "Use a discount between 1% and 90%." });
    setBusy(true);
    const supabase = createClient();
    const patch: Record<string, number | null> = on ? { group_min_tickets: min, group_percent: percent } : { group_min_tickets: null, group_percent: null };
    // A group of `min` must fit in one order.
    if (on && maxSeats < min) patch.max_seats_per_order = min;
    const { error } = await supabase.from("events").update(patch).eq("id", eventId);
    setBusy(false);
    if (error) return setMessage({ ok: false, text: "Couldn't save the group offer." });
    setMessage({
      ok: true,
      text: on
        ? `Group offer saved.${maxSeats < min ? ` The per-order seat limit was raised to ${min} so a group fits in one order.` : ""}`
        : "Group offer turned off.",
    });
    router.refresh();
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p className="small muted" style={{ margin: 0 }}>
        Percent off every ticket when one order has at least the minimum number of tickets. It doesn&apos;t stack with the early bird; checkout applies the
        larger discount. Status: <strong>{enabled ? "On" : "Off"}</strong> · Per-order limit: {maxSeats} seats
      </p>
      <div className="promo-row" style={{ alignItems: "end" }}>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Minimum tickets
          <input className="field" type="number" min={2} max={50} value={min} onChange={(e) => setMin(Number(e.target.value) || 0)} style={{ width: 100 }} />
        </label>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Discount (%)
          <input className="field" type="number" min={1} max={90} value={percent} onChange={(e) => setPercent(Number(e.target.value) || 0)} style={{ width: 100 }} />
        </label>
        <button type="button" className="premium-button" disabled={busy} onClick={() => save(true)}>
          {busy ? "Saving…" : enabled ? "Save group offer" : "Turn on group offer"}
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
