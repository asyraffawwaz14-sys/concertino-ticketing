"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Tier } from "@/lib/data";

type Values = { percent: number; startDate: string; startTime: string; endDate: string; endTime: string };

// Date and time inputs are Jakarta time (WIB).
const toIso = (date: string, time: string) => (date ? new Date(`${date}T${time || "00:00"}:00+07:00`).toISOString() : null);
const rupiah = (n: number) => `Rp${n.toLocaleString("id-ID")}`;
const discounted = (price: number, pct: number) => Math.round((price * (100 - pct)) / 100);

export default function EarlyBirdEditor({ eventId, tiers, initial, enabled }: { eventId: string; tiers: Tier[]; initial: Values; enabled: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState<Values>(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const set = <K extends keyof Values>(k: K, v: Values[K]) => setForm((f) => ({ ...f, [k]: v }));

  const startIso = toIso(form.startDate, form.startTime);
  const endIso = toIso(form.endDate, form.endTime);
  const now = Date.now();
  const status = !enabled
    ? "Off"
    : initial.endDate && now >= Date.parse(toIso(initial.endDate, initial.endTime)!)
      ? "Ended"
      : initial.startDate && now < Date.parse(toIso(initial.startDate, initial.startTime)!)
        ? "Scheduled"
        : "Running now";

  async function save(on: boolean) {
    setMessage(null);
    if (on) {
      if (!(form.percent >= 1 && form.percent <= 90)) return setMessage({ ok: false, text: "Use a discount between 1% and 90%." });
      if (!endIso) return setMessage({ ok: false, text: "Set when the discount ends." });
      if (startIso && Date.parse(startIso) >= Date.parse(endIso)) return setMessage({ ok: false, text: "The end must be after the start." });
    }
    setBusy(true);
    const { error } = await createClient()
      .from("events")
      .update(
        on
          ? { early_bird_percent: form.percent, early_bird_starts_at: startIso, early_bird_ends_at: endIso }
          : { early_bird_percent: null, early_bird_starts_at: null, early_bird_ends_at: null }
      )
      .eq("id", eventId);
    setBusy(false);
    if (error) return setMessage({ ok: false, text: "Couldn't save the discount." });
    setMessage({ ok: true, text: on ? "Discount saved. Prices on the site update automatically within its dates." : "Discount turned off." });
    router.refresh();
  }

  const paid = tiers.filter((t) => !t.invitation_only && t.price > 0);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p className="small muted" style={{ margin: 0 }}>
        A percentage off every paid category for a limited time. Buyers see the old price struck through; checkout charges the discounted price.
        Promo codes still apply on top. Status: <strong>{status}</strong>
      </p>
      <div className="promo-row" style={{ alignItems: "end" }}>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Discount (%)
          <input className="field" type="number" min={1} max={90} value={form.percent} onChange={(e) => set("percent", Number(e.target.value) || 0)} style={{ width: 90 }} />
        </label>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Starts (WIB, optional)
          <span className="flex" style={{ gap: 6 }}>
            <input className="field" type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
            <input className="field" type="time" value={form.startTime} onChange={(e) => set("startTime", e.target.value)} style={{ width: 110 }} />
          </span>
        </label>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Ends (WIB)
          <span className="flex" style={{ gap: 6 }}>
            <input className="field" type="date" value={form.endDate} onChange={(e) => set("endDate", e.target.value)} />
            <input className="field" type="time" value={form.endTime} onChange={(e) => set("endTime", e.target.value)} style={{ width: 110 }} />
          </span>
        </label>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Leave the start empty to begin as soon as you save.</p>

      {paid.length > 0 && form.percent >= 1 && form.percent <= 90 && (
        <div className="flex" style={{ gap: 18, flexWrap: "wrap" }}>
          {paid.map((t) => (
            <span key={t.id} className="small">
              <i className="dot" style={{ background: t.color }} /> {t.name}: <s className="muted">{rupiah(t.price)}</s>{" "}
              <strong>{rupiah(discounted(t.price, form.percent))}</strong>
            </span>
          ))}
        </div>
      )}

      <div className="flex" style={{ gap: 10 }}>
        <button type="button" className="premium-button" disabled={busy} onClick={() => save(true)}>
          {busy ? "Saving…" : enabled ? "Save discount" : "Turn on discount"}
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
