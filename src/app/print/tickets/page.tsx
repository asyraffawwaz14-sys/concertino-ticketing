import { notFound, redirect } from "next/navigation";
import PrintButton from "@/components/PrintButton";
import PrintTicket from "@/components/PrintTicket";
import { eventImageUrl, getCurrentRole, getSiteSettings, getTicketsToPrint } from "@/lib/data";
import { serverOrigin } from "@/lib/origin";
import "./print.css";

export const metadata = { title: "Print tickets | Concertino Jakarta", robots: { index: false } };

// ?order=<order id> prints a whole order, ?ticket=<ticket id> one ticket, and ?ticket=<id>&all=1 the whole
// order that ticket belongs to (crew know tickets, not orders).
export default async function PrintTickets({ searchParams }: { searchParams: Promise<{ order?: string; ticket?: string; all?: string }> }) {
  const { order, ticket, all } = await searchParams;
  if (!(await getCurrentRole())) {
    const query = new URLSearchParams(Object.entries({ order, ticket, all }).filter((e): e is [string, string] => typeof e[1] === "string"));
    redirect(`/login?next=${encodeURIComponent(`/print/tickets?${query}`)}`);
  }

  const [tickets, site, origin] = await Promise.all([
    getTicketsToPrint({ orderId: order, ticketId: ticket, wholeOrder: all === "1" }),
    getSiteSettings(),
    serverOrigin(),
  ]);
  if (tickets.length === 0) notFound();

  return (
    <>
      <div className="print-bar">
        <p>
          <strong>{tickets.length} ticket{tickets.length === 1 ? "" : "s"}, {tickets.length === 1 ? "1 A5 page" : `${tickets.length} A5 pages`}.</strong>{" "}
          In the print window choose paper size A5, scale 100% and one page per sheet.
        </p>
        <PrintButton />
      </div>
      <main className="print-sheets">
        {tickets.map((t) => (
          <PrintTicket key={t.id} ticket={t} origin={origin} logoUrl={eventImageUrl(site.logo_path)} />
        ))}
      </main>
    </>
  );
}
