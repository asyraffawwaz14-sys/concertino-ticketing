"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Tier } from "@/lib/data";

type Stats = Record<string, { total: number; sold: number; held: number; blocked: number }>;

export default function TierEditor({ tiers, stats }: { tiers: Tier[]; stats: Stats }) {
  const router = useRouter();
  const [rows, setRows] = useState(tiers);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const update = (id: string, patch: Partial<Tier>) => setRows((r) => r.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const dirty = rows.filter((r) => {
    const o = tiers.find((t) => t.id === r.id)!;
    return o.name !== r.name || o.price !== r.price || o.color !== r.color;
  });

  async function save() {
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    for (const t of dirty) {
      const { error } = await supabase
        .from("ticket_tiers")
        .update({ name: t.name.trim(), price: t.price, color: t.color })
        .eq("id", t.id);
      if (error) {
        setBusy(false);
        setMessage({
          ok: false,
          text: error.message.includes("unpriced_tiers")
            ? "A published show needs a price above Rp0 for every paid category."
            : error.code === "23505"
              ? "Two categories can't share the same name."
              : `Couldn't save ${t.name}.`,
        });
        return;
      }
    }
    setBusy(false);
    setMessage({ ok: true, text: "Categories saved. New orders use the new prices; existing orders keep theirs." });
    router.refresh();
  }

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>CATEGORY</th>
              <th>PRICE (RP)</th>
              <th>COLOUR</th>
              <th>SEATS</th>
              <th>SOLD</th>
              <th>HELD</th>
              <th>BLOCKED</th>
              <th>LEFT</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const s = stats[t.id] ?? { total: 0, sold: 0, held: 0, blocked: 0 };
              return (
                <tr key={t.id}>
                  <td>
                    <input className="field" value={t.name} onChange={(e) => update(t.id, { name: e.target.value })} style={{ minWidth: 170 }} />
                    {t.invitation_only && <div className="small muted" style={{ marginTop: 4 }}>Invitation only (VVIP codes)</div>}
                  </td>
                  <td>
                    {t.invitation_only ? (
                      <span className="small muted">—</span>
                    ) : (
                      <input
                        className="field"
                        type="number"
                        min={0}
                        step={1000}
                        value={t.price}
                        onChange={(e) => update(t.id, { price: Math.max(0, Number(e.target.value) || 0) })}
                        style={{ width: 140 }}
                      />
                    )}
                    {!t.invitation_only && t.price > 0 && <div className="small muted">Rp{t.price.toLocaleString("id-ID")}</div>}
                  </td>
                  <td>
                    <input type="color" value={t.color} onChange={(e) => update(t.id, { color: e.target.value })} aria-label={`Colour for ${t.name}`} />
                  </td>
                  <td>{s.total}</td>
                  <td>{s.sold}</td>
                  <td>{s.held}</td>
                  <td>{s.blocked}</td>
                  <td><strong>{s.total - s.sold - s.held - s.blocked}</strong></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex" style={{ gap: 10 }}>
        <button type="button" className="premium-button" disabled={busy || dirty.length === 0} onClick={save}>
          {busy ? "Saving…" : dirty.length ? `Save ${dirty.length} categor${dirty.length === 1 ? "y" : "ies"}` : "No changes"}
        </button>
      </div>
      {message && (
        <p className="demo-message" role="status" style={message.ok ? undefined : { borderLeftColor: "#ba4444", color: "#a03434" }}>
          {message.text}
        </p>
      )}
    </div>
  );
}
