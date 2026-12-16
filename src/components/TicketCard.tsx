import Link from "next/link";
import QRCode from "qrcode";
import { formatEventDate, type Ticket } from "@/lib/data";

export function ticketScanUrl(origin: string, token: string) {
  return `${origin}/scan/${token}`;
}

// Server component: the QR is rendered to SVG on the server, so it stays crisp on screen and in print.
export default async function TicketCard({ ticket, origin, compact }: { ticket: Ticket; origin: string; compact?: boolean }) {
  const svg = await QRCode.toString(ticketScanUrl(origin, ticket.token), {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#2c1821", light: "#ffffff" },
  });
  const seat = ticket.seat ? `${ticket.seat.row_label}${ticket.seat.seat_number}` : "—";
  const used = ticket.status === "used";

  return (
    <article className={`ticket ${used ? "ticket-used" : ""} ${compact ? "ticket-compact" : ""}`}>
      <div className="ticket-main">
        <div className="ticket-brand">CONCERTINO<small>JAKARTA</small></div>
        <h3>{ticket.event?.title}</h3>
        {ticket.event?.subtitle && <p className="ticket-show">{ticket.event.subtitle}</p>}
        <p className="ticket-meta">{formatEventDate(ticket.event?.starts_at ?? null, ticket.event?.time_tba)}</p>
        <p className="ticket-meta">
          {ticket.event?.venue ? `${ticket.event.venue.name}, ${ticket.event.venue.city}` : "Venue to be announced"}
        </p>
        <dl className="ticket-facts">
          <div>
            <dt>SEAT</dt>
            <dd>{seat}</dd>
          </div>
          <div>
            <dt>CATEGORY</dt>
            <dd>
              <i className="dot" style={{ background: ticket.tier?.color }} />
              {ticket.tier?.name}
            </dd>
          </div>
          <div>
            <dt>GUEST</dt>
            <dd>{ticket.guest_name ?? "—"}</dd>
          </div>
        </dl>
        <p className="ticket-code">
          {ticket.order?.code}
          {ticket.order?.payment_type === "invitation" ? " · Invitation" : ""}
        </p>
      </div>
      <div className="ticket-stub">
        <div className="ticket-qr" role="img" aria-label={`QR code for seat ${seat}`} dangerouslySetInnerHTML={{ __html: svg }} />
        <span className="ticket-status">{used ? "CHECKED IN" : ticket.status === "void" ? "VOID" : "ADMIT ONE"}</span>
        {compact && (
          <Link href={`/tickets/${ticket.id}`} className="small" style={{ textDecoration: "underline" }}>
            Open full screen
          </Link>
        )}
        {compact && (
          <a href={`/print/tickets?ticket=${ticket.id}`} target="_blank" rel="noreferrer" className="small" style={{ textDecoration: "underline" }}>
            Print (A5)
          </a>
        )}
        {compact && !used && ticket.order && (
          <Link href={`/orders/${ticket.order.code}#names`} className="small" style={{ textDecoration: "underline" }}>
            Change name
          </Link>
        )}
      </div>
    </article>
  );
}
