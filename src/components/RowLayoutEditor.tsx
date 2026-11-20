"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { SeatCell } from "@/lib/seats";
import type { Tier } from "@/lib/data";

type Row = {
  label: string;
  order: number;
  left: number;
  right: number;
  tierId: string | null; // null when the row mixes categories
  locked: number; // sold, held or in checkout
};

const ERRORS: Record<string, string> = {
  row_in_use: "This row has sold or held seats, so its seats can't be changed.",
  invalid_seat_count: "Use 0–40 seats per side, with at least one seat in the row.",
  invalid_row_label: "Row names use letters or numbers (up to 6), e.g. K or VVIP.",
  not_admin: "Admins only.",
};

function errorText(message: string, fallback: string) {
  const code = Object.keys(ERRORS).find((k) => message.includes(k));
  return code ? ERRORS[code] : fallback;
}

export default function RowLayoutEditor({ eventId, venueId, seats, tiers }: { eventId: string; venueId: string | null; seats: SeatCell[]; tiers: Tier[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const initial = useMemo<Row[]>(() => {
    const byRow = new Map<string, SeatCell[]>();
    for (const s of seats) byRow.set(s.row, [...(byRow.get(s.row) ?? []), s]);
    return [...byRow.entries()]
      .map(([label, cells]) => {
        const tierIds = new Set(cells.map((c) => c.tierId));
        return {
          label,
          order: cells[0].rowOrder,
          left: cells.filter((c) => c.section !== "Right").length,
          right: cells.filter((c) => c.section === "Right").length,
          tierId: tierIds.size === 1 ? cells[0].tierId : null,
          locked: cells.filter((c) => c.status === "sold" || c.status === "held").length,
        };
      })
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  }, [seats]);

  const [rows, setRows] = useState(initial);
  const [draft, setDraft] = useState({ label: "", left: 11, right: 9 });
  const edit = (label: string, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.label === label ? { ...x, ...patch } : x)));
  const total = rows.reduce((n, r) => n + r.left + r.right, 0);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string, fail: string) {
    setBusy(true);
    setMessage(null);
    const { error } = await fn();
    setBusy(false);
    if (error) {
      setMessage({ ok: false, text: errorText(error.message, fail) });
      return false;
    }
    setMessage({ ok: true, text: ok });
    router.refresh();
    return true;
  }

  const supabase = () => createClient();

  if (!venueId) return <p className="small muted">Choose a venue for this show first.</p>;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p className="small muted" style={{ margin: 0 }}>
        Seat counts belong to the venue, so they change every show held there. Categories are per show. Rows with sold or held seats are locked.
      </p>
      <div className="table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>ROW</th>
              <th>CATEGORY</th>
              <th>LEFT</th>
              <th>RIGHT</th>
              <th>SEATS</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const original = initial.find((x) => x.label === r.label)!;
              const countsChanged = original.left !== r.left || original.right !== r.right;
              return (
                <tr key={r.label}>
                  <td><strong>{r.label}</strong>{r.locked > 0 && <div className="small muted">{r.locked} sold/held</div>}</td>
                  <td>
                    <select
                      className="field"
                      style={{ minWidth: 150 }}
                      value={r.tierId ?? ""}
                      disabled={busy}
                      onChange={(e) =>
                        run(
                          () => supabase().rpc("admin_assign_row_tier", { p_event_id: eventId, p_row_label: r.label, p_tier_id: e.target.value }),
                          `Row ${r.label} updated.`,
                          `Couldn't change row ${r.label}.`
                        )
                      }
                    >
                      {r.tierId === null && <option value="">Mixed</option>}
                      {tiers.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input className="field" type="number" min={0} max={40} value={r.left} disabled={r.locked > 0} onChange={(e) => edit(r.label, { left: Number(e.target.value) || 0 })} style={{ width: 70 }} />
                  </td>
                  <td>
                    <input className="field" type="number" min={0} max={40} value={r.right} disabled={r.locked > 0} onChange={(e) => edit(r.label, { right: Number(e.target.value) || 0 })} style={{ width: 70 }} />
                  </td>
                  <td>{r.left + r.right}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {countsChanged && (
                      <button
                        type="button"
                        className="btn btn-gold"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () => supabase().rpc("admin_set_row", { p_venue_id: venueId, p_row_label: r.label, p_row_order: r.order, p_left: r.left, p_right: r.right }),
                            `Row ${r.label} now has ${r.left + r.right} seats.`,
                            `Couldn't change row ${r.label}.`
                          )
                        }
                      >
                        Save seats
                      </button>
                    )}{" "}
                    {r.locked === 0 && (
                      <button
                        type="button"
                        className="text-button"
                        style={{ color: "#a03434", marginLeft: 0 }}
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`Delete row ${r.label} from this venue (all shows)?`))
                            run(() => supabase().rpc("admin_delete_row", { p_venue_id: venueId, p_row_label: r.label }), `Row ${r.label} deleted.`, `Couldn't delete row ${r.label}.`);
                        }}
                      >
                        Delete row
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} style={{ textAlign: "right" }}><strong>Total seats</strong></td>
              <td><strong>{total}</strong></td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <form
        className="promo-row"
        style={{ alignItems: "end", borderTop: "1px solid #eee3d5", paddingTop: 16 }}
        onSubmit={async (e) => {
          e.preventDefault();
          const order = Math.max(0, ...rows.map((r) => r.order)) + 1;
          const ok = await run(
            () => supabase().rpc("admin_set_row", { p_venue_id: venueId, p_row_label: draft.label, p_row_order: order, p_left: draft.left, p_right: draft.right }),
            `Row ${draft.label.toUpperCase()} added at the back.`,
            "Couldn't add the row."
          );
          if (ok) setDraft({ label: "", left: 11, right: 9 });
        }}
      >
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          New row
          <input className="field" required value={draft.label} onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value.toUpperCase() }))} placeholder="K" style={{ width: 80 }} />
        </label>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Left
          <input className="field" type="number" min={0} max={40} value={draft.left} onChange={(e) => setDraft((d) => ({ ...d, left: Number(e.target.value) || 0 }))} style={{ width: 70 }} />
        </label>
        <label className="small" style={{ display: "grid", gap: 6, fontWeight: 700 }}>
          Right
          <input className="field" type="number" min={0} max={40} value={draft.right} onChange={(e) => setDraft((d) => ({ ...d, right: Number(e.target.value) || 0 }))} style={{ width: 70 }} />
        </label>
        <button type="submit" className="btn btn-outline" style={{ color: "#743b42" }} disabled={busy || !draft.label.trim()}>
          Add row at the back
        </button>
      </form>

      {message && (
        <p className="demo-message" role="status" style={message.ok ? undefined : { borderLeftColor: "#ba4444", color: "#a03434" }}>
          {message.text}
        </p>
      )}
    </div>
  );
}
