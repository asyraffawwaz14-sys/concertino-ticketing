"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Tier } from "@/lib/data";

type Stats = Record<string, { total: number; sold: number; held: number; blocked: number }>;

export default function TierEditor({ eventId, tiers, stats }: { eventId: string; tiers: Tier[]; stats: Stats }) {
  const router = useRouter();
  const [rows, setRows] = useState(tiers);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [draft, setDraft] = useState({ name: "", price: 0, color: "#7a5c99", invitationOnly: false });

  async function addTier(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const { error } = await createClient()
      .from("ticket_tiers")
      .insert({
        event_id: eventId,
        name: draft.name.trim(),
        price: draft.price,
        color: draft.color,
        invitation_only: draft.invitationOnly,
        sort_order: Math.max(0, ...tiers.map((t) => t.sort_order)) + 1,
      });
    setBusy(false);
    if (error) {
      setMessage({
        ok: false,
        text: error.code === "23505" ? "A category with that name already exists." : error.message.includes("unpriced_tiers") ? "Give the new category a price above Rp0 (this show is published)." : "Couldn't add the category.",
      });
      return;
    }
    setDraft({ name: "", price: 0, color: "#7a5c99", invitationOnly: false });
    setMessage({ ok: true, text: "Category added. Assign it to rows under Seat layout." });
    router.refresh();
  }

  async function removeTier(t: Tier) {
    if (!window.confirm(`Delete the category "${t.name}"?`)) return;
    setBusy(true);
    setMessage(null);
    const { error } = await createClient().rpc("admin_delete_tier", { p_tier_id: t.id });
    setBusy(false);
    if (error) {
      setMessage({ ok: false, text: error.message.includes("tier_in_use") ? "Move its rows to another category first." : "Couldn't delete the category." });
      return;
    }
    router.refresh();
  }

  const update = (id: string, patch: Partial<Tier>) => setRows((r) => r.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const dirty = rows.filter((r) => {
    const o = tiers.find((t) => t.id === r.id)!;
    return o.name !== r.name || o.price !== r.price || o.color !== r.color || o.invitation_only !== r.invitation_only;
  });

  async function save() {
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    for (const t of dirty) {
      const { error } = await supabase
        .from("ticket_tiers")
        .update({ name: t.name.trim(), price: t.price, color: t.color, invitation_only: t.invitation_only })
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
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const s = stats[t.id] ?? { total: 0, sold: 0, held: 0, blocked: 0 };
              return (
                <tr key={t.id}>
                  <td>
                    <input className="field" value={t.name} onChange={(e) => update(t.id, { name: e.target.value })} style={{ minWidth: 170 }} />
                    <label className="small muted" style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6, fontWeight: 400 }}>
                      <input type="checkbox" checked={t.invitation_only} onChange={(e) => update(t.id, { invitation_only: e.target.checked })} />
                      Invitation only (needs a VVIP code)
                    </label>
                  </td>
                  <td>
                    <input
                      className="field"
                      type="number"
                      min={0}
                      step={1000}
                      value={t.price}
                      onChange={(e) => update(t.id, { price: Math.max(0, Number(e.target.value) || 0) })}
                      style={{ width: 140 }}
                      aria-label={`Price for ${t.name}`}
                    />
                    {t.price > 0 && <div className="small muted">Rp{t.price.toLocaleString("id-ID")}</div>}
                    {t.invitation_only && (
                      <div className="small muted">Ticket value; guests still need a VVIP code, which waives it.</div>
                    )}
                  </td>
                  <td>
                    <input type="color" value={t.color} onChange={(e) => update(t.id, { color: e.target.value })} aria-label={`Colour for ${t.name}`} />
                  </td>
                  <td>{s.total}</td>
                  <td>{s.sold}</td>
                  <td>{s.held}</td>
                  <td>{s.blocked}</td>
                  <td><strong>{s.total - s.sold - s.held - s.blocked}</strong></td>
                  <td>
                    {s.total === 0 && (
                      <button type="button" className="text-button" style={{ color: "#a03434", marginLeft: 0 }} disabled={busy} onClick={() => removeTier(t)}>
                        Delete
                      </button>
                    )}
                  </td>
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

      <form className="promo-row" style={{ alignItems: "end", borderTop: "1px solid #eee3d5", paddingTop: 16 }} onSubmit={addTier}>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700, flex: 2, minWidth: 160 }}>
          New category
          <input className="field" required value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="e.g. Silver" style={{ maxWidth: "none" }} />
        </label>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700, flex: 1, minWidth: 120 }}>
          Price (Rp)
          <input className="field" type="number" min={0} step={1000} value={draft.price} onChange={(e) => setDraft((d) => ({ ...d, price: Math.max(0, Number(e.target.value) || 0) }))} />
        </label>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Colour
          <input type="color" value={draft.color} onChange={(e) => setDraft((d) => ({ ...d, color: e.target.value }))} />
        </label>
        <label className="small" style={{ display: "flex", gap: 6, alignItems: "center", paddingBottom: 10 }}>
          <input type="checkbox" checked={draft.invitationOnly} onChange={(e) => setDraft((d) => ({ ...d, invitationOnly: e.target.checked }))} />
          Invitation only
        </label>
        <button type="submit" className="btn btn-outline" style={{ color: "#743b42" }} disabled={busy || !draft.name.trim()}>
          Add category
        </button>
      </form>
    </div>
  );
}
