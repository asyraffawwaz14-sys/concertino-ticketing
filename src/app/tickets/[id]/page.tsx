import Link from "next/link";
import { notFound } from "next/navigation";
import TicketCard from "@/components/TicketCard";
import { getMyTicket } from "@/lib/data";
import { serverOrigin } from "@/lib/origin";
import { ArrowLeft } from "lucide-react";

export const metadata = { title: "Ticket | Concertino Jakarta" };

// Full-screen single ticket for the door: no nav, maximum QR size.
export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [ticket, origin] = await Promise.all([getMyTicket(id), serverOrigin()]);
  if (!ticket) notFound();

  return (
    <main className="ticket-screen">
      <Link href="/tickets" className="text-link ticket-back">
        <ArrowLeft size={16} /> All tickets
      </Link>
      <TicketCard ticket={ticket} origin={origin} />
      <p className="small muted" style={{ textAlign: "center" }}>Turn up your screen brightness when scanning.</p>
    </main>
  );
}
