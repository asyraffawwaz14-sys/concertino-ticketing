"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { RESULT_LOOK, jakartaTime, type CheckInResult } from "@/lib/checkin";
import type { SeatGuest } from "@/lib/data";

const seatLabel = (s: SeatGuest) => `${s.row_label}${s.row_label === "VVIP" ? " " : ""}${s.seat_number}`;
// Invited guests often use an account without a name; the code's "For" label says who was invited.
const bookedAs = (s: SeatGuest) => (s.invitation ? s.promo_label : null) ?? s.buyer_name ?? s.buyer_email;
const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, "");

const FILTERS = {
  // Blocked seats without a name (crew, cameras) stay under "Blocked" only.
  guests: { label: "Guests", match: (s: SeatGuest) => s.status !== "available" && (s.status !== "blocked" || s.guest_name !== null) },
  invitation: { label: "Invitations", match: (s: SeatGuest) => s.invitation },
  waiting: { label: "Not arrived", match: (s: SeatGuest) => s.status === "sold" },
  arrived: { label: "Arrived", match: (s: SeatGuest) => s.status === "checked_in" },
  blocked: { label: "Blocked", match: (s: SeatGuest) => s.status === "blocked" },
  available: { label: "Empty", match: (s: SeatGuest) => s.status === "available" },
} as const;
type Filter = keyof typeof FILTERS;

const BADGE: Record<SeatGuest["status"], [string, string]> = {
  available: ["closed", "Empty"],
  held: ["pending", "Not paid yet"],
  sold: ["paid", "Valid ticket"],
  checked_in: ["review", "Arrived"],
  blocked: ["closed", "Blocked"],
};

const STATUS_TEXT: Record<SeatGuest["status"], string> = {
  available: "Empty",
  held: "Not paid yet",
  sold: "Valid ticket",
  checked_in: "Arrived",
  blocked: "Blocked",
};

// Every seat as a CSV file that Excel and Google Sheets open, with a BOM so names keep their accents.
function downloadCsv(seats: SeatGuest[], show: string) {
  const time = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Jakarta", dateStyle: "short", timeStyle: "short" }) : "";
  // A leading = + - @ would make a spreadsheet run the cell as a formula.
  const cell = (v: string | number | null) => {
    const text = String(v ?? "");
    return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
  };
  const rows = [
    ["Seat", "Row", "Number", "Category", "Status", "Guest name", "Booked as", "Buyer name", "Buyer email", "Order", "Invitation", "Code", "Code for", "Arrived at (WIB)"],
    ...seats.map((s) => [
      seatLabel(s),
      s.row_label,
      s.seat_number,
      s.tier,
      STATUS_TEXT[s.status],
      s.guest_name,
      s.status === "available" ? "" : bookedAs(s),
      s.buyer_name,
      s.buyer_email,
      s.order_code,
      s.invitation ? "Yes" : "",
      s.promo_code,
      s.promo_label,
      time(s.checked_in_at),
    ]),
  ];
  const csv = "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: `seat-list-${show.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${new Date().toISOString().slice(0, 10)}.csv`,
  });
  a.click();
  URL.revokeObjectURL(url);
}

// Finds a guest by name, email, seat or order code, and admits them without their QR code.
export default function SeatList({ eventId, show, seats, isAdmin }: { eventId: string; show: string; seats: SeatGuest[]; isAdmin: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("guests");
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ seat: string; text: string } | null>(null);

  // A search looks through every seat, whatever the filter.
  const q = normalize(query);
  const shown = seats.filter((s) =>
    q
      ? [seatLabel(s), s.guest_name, s.buyer_name, s.buyer_email, s.order_code, s.promo_code, s.promo_label].some(
          (v) => v && normalize(v).includes(q)
        )
      : FILTERS[filter].match(s)
  );

  const ticketsIn = (orderCode: string | null) => seats.filter((s) => s.ticket_id && s.order_code === orderCode).length;

  async function checkIn(s: SeatGuest) {
    const who = s.guest_name ?? bookedAs(s);
    if (!window.confirm(`Check in seat ${seatLabel(s)} for ${who}?\n\nNo QR code is scanned, so check the guest's ID or order email first.`)) return;
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const { data: ticket } = await supabase.from("tickets").select("token").eq("id", s.ticket_id!).maybeSingle();
    const { data, error } = ticket
      ? await supabase.rpc("check_in_ticket", { p_token: ticket.token, p_event_id: eventId })
      : { data: null, error: true };
    setBusy(false);
    const result = (data as CheckInResult | null)?.result;
    if (error || !result) setMessage({ seat: s.seat_id, text: "Check-in failed. Try again." });
    else if (result !== "checked_in") setMessage({ seat: s.seat_id, text: RESULT_LOOK[result].title });
    router.refresh();
  }

  async function undo(s: SeatGuest) {
    setBusy(true);
    setMessage(null);
    const { error } = await createClient().rpc("undo_check_in", { p_ticket_id: s.ticket_id });
    setBusy(false);
    if (error) setMessage({ seat: s.seat_id, text: "Couldn't undo the check-in." });
    router.refresh();
  }

  async function saveName(s: SeatGuest) {
    setBusy(true);
    setMessage(null);
    const { error } = await createClient().rpc("admin_set_seat_guest", { p_event_id: eventId, p_seat_id: s.seat_id, p_name: name });
    setBusy(false);
    if (error) {
      setMessage({
        seat: s.seat_id,
        text: error.message.includes("seat_not_taken") ? "This seat no longer has a ticket. Nothing was saved." : "Couldn't save the name.",
      });
      return;
    }
    setEditing(null);
    router.refresh();
  }

  return (
    <div className="panel" style={{ marginTop: 18 }}>
      <div className="flex" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <span className="small muted">{seats.length} seats · {seats.filter((s) => s.ticket_id).length} tickets</span>
        <button type="button" className="btn btn-outline" style={{ color: "#743b42", padding: "9px 14px" }} onClick={() => downloadCsv(seats, show)}>
          <Download size={15} style={{ marginRight: 6 }} /> Export seat list (CSV)
        </button>
      </div>
      <input
        className="field"
        type="search"
        style={{ maxWidth: "none", width: "100%" }}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search name, email, seat (A5) or order code"
        aria-label="Search guests"
        autoComplete="off"
      />
      <div className="admin-tabs seat-filters" role="group" aria-label="Filter seats">
        {(Object.keys(FILTERS) as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            className={!q && f === filter ? "active" : ""}
            aria-pressed={!q && f === filter}
            onClick={() => {
              setFilter(f);
              setQuery("");
            }}
          >
            {FILTERS[f].label} ({seats.filter(FILTERS[f].match).length})
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="muted">{q ? `No seat matches “${query.trim()}”.` : "No seats here."}</p>
      ) : (
        <ul className="seat-list">
          {shown.map((s) => {
            const [tone, text] = BADGE[s.status];
            const buyer = bookedAs(s);
            const canName = isAdmin && (s.ticket_id !== null || s.status === "blocked");
            return (
              <li key={s.seat_id}>
                <div className="seat-list-seat">
                  <strong>{seatLabel(s)}</strong>
                  <span className="small muted"><i className="dot" style={{ background: s.tier_color }} />{s.tier}</span>
                </div>
                <div className="seat-list-guest">
                  {editing === s.seat_id ? (
                    <form
                      className="promo-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveName(s);
                      }}
                    >
                      <input
                        className="field"
                        style={{ textTransform: "none", letterSpacing: 0 }}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={buyer ?? "Guest name"}
                        aria-label={`Guest name for seat ${seatLabel(s)}`}
                        maxLength={120}
                        autoFocus
                      />
                      <button type="submit" className="btn btn-gold" disabled={busy}>Save</button>
                      <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} onClick={() => setEditing(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <strong>{s.guest_name ?? buyer ?? (s.status === "available" ? "—" : "No name")}</strong>
                  )}
                  {s.order_code && (
                    <span className="small muted">
                      {s.buyer_name && s.buyer_name !== (s.guest_name ?? buyer) ? `Booked by ${s.buyer_name} · ` : ""}
                      {s.buyer_email} · {s.order_code}
                    </span>
                  )}
                  {(s.invitation || s.promo_code) && (
                    <span className="small">
                      {s.invitation ? "Invitation" : "Code"}
                      {s.promo_label ? `: ${s.promo_label}` : ""}
                      {s.promo_code ? ` (${s.promo_code})` : ""}
                    </span>
                  )}
                </div>
                <div className="seat-list-actions">
                  <span className={`badge ${tone}`}>
                    {text}
                    {s.checked_in_at ? ` ${jakartaTime(s.checked_in_at)}` : ""}
                  </span>
                  {s.status === "sold" && s.ticket_id && (
                    <button type="button" className="btn btn-gold" disabled={busy} onClick={() => checkIn(s)}>Check in</button>
                  )}
                  {isAdmin && s.status === "checked_in" && (
                    <button type="button" className="text-button" style={{ color: "#a03434", marginLeft: 0 }} disabled={busy} onClick={() => undo(s)}>
                      Undo check-in
                    </button>
                  )}
                  {s.ticket_id && (
                    <a href={`/print/tickets?ticket=${s.ticket_id}`} target="_blank" rel="noreferrer" className="text-button" style={{ color: "#743b42", marginLeft: 0 }}>
                      Print
                    </a>
                  )}
                  {s.ticket_id && ticketsIn(s.order_code) > 1 && (
                    <a href={`/print/tickets?ticket=${s.ticket_id}&all=1`} target="_blank" rel="noreferrer" className="text-button" style={{ color: "#743b42", marginLeft: 0 }}>
                      Print order ({ticketsIn(s.order_code)})
                    </a>
                  )}
                  {canName && editing !== s.seat_id && (
                    <button
                      type="button"
                      className="text-button"
                      style={{ color: "#743b42", marginLeft: 0 }}
                      onClick={() => {
                        setName(s.guest_name ?? "");
                        setEditing(s.seat_id);
                      }}
                    >
                      {s.guest_name ? "Edit name" : "Add guest name"}
                    </button>
                  )}
                  {message?.seat === s.seat_id && <span className="small" role="status" style={{ color: "#a03434" }}>{message.text}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
