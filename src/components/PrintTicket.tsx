import QRCode from "qrcode";
import { ticketScanUrl } from "@/components/TicketCard";
import { formatEventDate, jakartaParts, type PrintableTicket } from "@/lib/data";

// One A5 portrait page with one ticket. Mostly white, so it prints well without borderless paper.
export default async function PrintTicket({ ticket, origin, logoUrl }: { ticket: PrintableTicket; origin: string; logoUrl: string | null }) {
  const { event, seat } = ticket;
  const svg = await QRCode.toString(ticketScanUrl(origin, ticket.token), {
    type: "svg",
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#000000", light: "#ffffff" },
  });
  const label = seat ? `${seat.row_label}${seat.row_label === "VVIP" ? " " : ""}${seat.seat_number}` : "—";
  const doors = event && !event.time_tba ? jakartaParts(event.doors_open_at).time : "";
  const venue = event?.venue;

  return (
    <article className="print-page" aria-label={`Ticket for seat ${label}`}>
      <div className="print-ticket">
        <header>
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="Concertino Jakarta" />
          ) : (
            <div className="print-brand">CONCERTINO<small>JAKARTA</small></div>
          )}
        </header>
        <section className="print-event">
          <h2>{event?.title}</h2>
          {event?.subtitle && <p className="print-show">{event.subtitle}</p>}
          <p>
            <strong>{formatEventDate(event?.starts_at ?? null, event?.time_tba)}</strong>
            {doors && ` · Doors open ${doors}`}
          </p>
          <p>
            {venue ? `${venue.name}, ${venue.city}` : "Venue to be announced"}
            {venue?.address && <small>{venue.address}</small>}
          </p>
        </section>
        <dl className="print-facts">
          <div>
            <dt>SEAT</dt>
            <dd>{label}</dd>
          </div>
          <div>
            <dt>CATEGORY</dt>
            <dd><i style={{ background: ticket.tier?.color }} />{ticket.tier?.name}</dd>
          </div>
          <div className="print-guest">
            <dt>GUEST</dt>
            <dd>{ticket.guest_name ?? "—"}</dd>
          </div>
        </dl>
        <section className="print-code">
          <div className="print-qr" role="img" aria-label={`QR code for seat ${label}`} dangerouslySetInnerHTML={{ __html: svg }} />
          <strong>ADMIT ONE</strong>
          {ticket.order && <span>{ticket.order.code}</span>}
        </section>
        <footer>Show this QR code at the entrance. It admits one guest, once. Don&apos;t share a photo of it.</footer>
      </div>
    </article>
  );
}
