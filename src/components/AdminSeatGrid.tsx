"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { blockLayout, SEAT_PX, SEAT_GAP_PX, type SeatCell } from "@/lib/seats";
import type { Tier, VenueMarker } from "@/lib/data";


// Admin view of the seat map: pick available or blocked seats and block/unblock them.
// Held, in-checkout and sold seats are shown but can't be selected.
export default function AdminSeatGrid({
  eventId,
  seats,
  tiers,
  markers = [],
}: {
  eventId: string;
  seats: SeatCell[];
  tiers: Tier[];
  markers?: VenueMarker[];
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const tierById = useMemo(() => new Map(tiers.map((t) => [t.id, t])), [tiers]);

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
      blocks: [...blocks.values()].sort((a, b) => a[0].number - b[0].number),
    }));
  }, [seats]);

  const selectable = (s: SeatCell) => s.status === "available" || s.status === "blocked";
  const toggle = (s: SeatCell) => setPicked((p) => (p.includes(s.id) ? p.filter((id) => id !== s.id) : [...p, s.id]));
  const pickedSeats = seats.filter((s) => picked.includes(s.id));
  const toBlock = pickedSeats.filter((s) => s.status === "available").map((s) => s.id);
  const toUnblock = pickedSeats.filter((s) => s.status === "blocked").map((s) => s.id);

  async function apply(block: boolean) {
    setBusy(true);
    setMessage("");
    const { data, error } = await createClient().rpc("admin_block_seats", {
      p_event_id: eventId,
      p_seat_ids: block ? toBlock : toUnblock,
      p_block: block,
    });
    setBusy(false);
    if (error) {
      setMessage("Couldn't update the seats.");
      return;
    }
    setMessage(`${data} seat${data === 1 ? "" : "s"} ${block ? "blocked" : "released"}.`);
    setPicked([]);
    router.refresh();
  }

  const label = (s: SeatCell) => `${s.row}${s.number}`;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="seatmap-scroll">
        <div className="seatmap">
          <div className="stage">STAGE</div>
          {rows.map(({ row, blocks }) => (
            <div key={row} className="seat-row">
              <strong className="row-label">{row}</strong>
              {blocks.map((cells) => (
                <div key={cells[0].section} {...blockOf(row, cells[0].section)}>
                  {cells.map((s) => {
                    const tier = tierById.get(s.tierId);
                    const isPicked = picked.includes(s.id);
                    const cls =
                      s.status === "blocked" ? "admin-blocked" : s.status === "sold" ? "sold" : s.status === "held" ? "admin-held" : "";
                    return (
                      <button
                        key={s.id}
                        type="button"
                        className={`seat mini ${cls} ${isPicked ? "selected" : ""}`}
                        style={s.status === "available" ? { background: tier?.color } : undefined}
                        disabled={!selectable(s) || busy}
                        aria-pressed={isPicked}
                        aria-label={`Seat ${label(s)}, ${tier?.name ?? ""}, ${s.status}`}
                        title={`${label(s)} · ${tier?.name ?? ""} · ${s.status}`}
                        onClick={() => toggle(s)}
                      >
                        {s.status === "blocked" ? "×" : s.number}
                      </button>
                    );
                  })}
                  {markers
                    .filter((m) => m.row === row && m.section === cells[0].section && m.placement !== "outside")
                    .map((m) => (
                      <div key={m.label} className="seat-marker" style={{ width: m.seats * SEAT_PX + (m.seats - 1) * SEAT_GAP_PX }}>
                        {m.label}
                      </div>
                    ))}
                </div>
              ))}
              <strong className="row-label">{row}</strong>
            </div>
          ))}
        </div>
      </div>

      <div className="legend" style={{ margin: 0 }}>
        <span><i className="dot" style={{ background: "#3a2a2f" }} />Blocked (×)</span>
        <span><i className="dot" style={{ background: "#ef7d2d" }} />Held / in checkout (striped)</span>
        <span><i className="dot" style={{ background: "#a9a5a4" }} />Sold</span>
      </div>

      <div className="flex" style={{ gap: 10 }}>
        <span className="small">
          {picked.length ? `Selected: ${pickedSeats.map(label).join(", ")}` : "Tap available seats to block them, or blocked seats (×) to release them."}
        </span>
      </div>
      <div className="flex" style={{ gap: 10 }}>
        <button type="button" className="btn btn-gold" disabled={busy || toBlock.length === 0} onClick={() => apply(true)}>
          Block {toBlock.length || ""} seat{toBlock.length === 1 ? "" : "s"}
        </button>
        <button type="button" className="btn btn-outline" style={{ color: "#743b42" }} disabled={busy || toUnblock.length === 0} onClick={() => apply(false)}>
          Release {toUnblock.length || ""} seat{toUnblock.length === 1 ? "" : "s"}
        </button>
        {picked.length > 0 && (
          <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} onClick={() => setPicked([])}>
            Clear selection
          </button>
        )}
      </div>
      {message && <p className="demo-message" role="status">{message}</p>}
    </div>
  );
}
