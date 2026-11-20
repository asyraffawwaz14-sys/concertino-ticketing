import Link from "next/link";
import Nav from "@/components/Nav";
import TicketCard from "@/components/TicketCard";
import { getMyTickets } from "@/lib/data";
import { serverOrigin } from "@/lib/origin";
import { ArrowUpRight } from "lucide-react";

export const metadata = { title: "My tickets | Concertino Jakarta" };

export default async function Tickets() {
  const [tickets, origin] = await Promise.all([getMyTickets(), serverOrigin()]);

  return (
    <>
      <Nav />
      <main className="account-page shell">
        <span className="section-kicker">E-TICKETS</span>
        <h1>My tickets</h1>
        <p className="muted" style={{ maxWidth: 560 }}>
          Show the QR code at the entrance. One code admits one guest; it's checked once, so please don't share screenshots.
        </p>
        {tickets.length ? (
          <div className="ticket-list">
            {tickets.map((t) => (
              <TicketCard key={t.id} ticket={t} origin={origin} compact />
            ))}
          </div>
        ) : (
          <div className="empty-ticket" style={{ maxWidth: 520 }}>
            <p>No tickets yet.</p>
            <span>Tickets appear here as soon as a payment is confirmed or an invitation is claimed.</span>
            <Link href="/seats" className="text-link" style={{ color: "#743b42", marginTop: 12 }}>
              Choose seats <ArrowUpRight size={16} />
            </Link>
          </div>
        )}
      </main>
    </>
  );
}
