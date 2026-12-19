import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import AutoRefresh from "@/components/AutoRefresh";
import SeatList from "@/components/SeatList";
import { getCurrentRole, getEventsForStaff, getSeatList, formatEventDate } from "@/lib/data";
import { ArrowLeft } from "lucide-react";

export const metadata = { title: "Seat list | Concertino Jakarta", robots: { index: false } };

export default async function Guests({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  const role = await getCurrentRole();
  if (!role) redirect("/login?next=/check-in/guests");
  if (role !== "admin" && role !== "crew") redirect("/account?denied=check-in");

  const events = (await getEventsForStaff()).filter((e) => e.status !== "cancelled");
  const requested = (await searchParams).event;
  const current = events.find((e) => e.id === requested) ?? events.find((e) => e.status === "published") ?? events[0];
  const seats = current ? await getSeatList(current.id) : [];

  return (
    <>
      <Nav />
      <AutoRefresh everyMs={15000} />
      <main className="shell section">
        <Link href={current ? `/check-in?event=${current.id}` : "/check-in"} className="text-link" style={{ color: "#743b42" }}>
          <ArrowLeft size={16} /> Check-in
        </Link>
        <div className="eyebrow" style={{ marginTop: 18 }}>SEAT LIST</div>
        {current ? (
          <>
            <h2 style={{ marginBottom: 6 }}>{current.subtitle ?? current.title}</h2>
            <p className="muted" style={{ marginTop: 0 }}>{formatEventDate(current.starts_at, current.time_tba)}</p>
            {events.length > 1 && (
              <nav className="admin-tabs" aria-label="Choose show">
                {events.map((e) => (
                  <Link key={e.id} href={`/check-in/guests?event=${e.id}`} className={e.id === current.id ? "active" : ""}>
                    {e.subtitle ?? e.title}
                    {e.status === "draft" ? " (draft)" : ""}
                  </Link>
                ))}
              </nav>
            )}
            <SeatList key={current.id} eventId={current.id} show={current.subtitle ?? current.title} seats={seats} isAdmin={role === "admin"} />
          </>
        ) : (
          <div className="notice">No shows yet.</div>
        )}
      </main>
    </>
  );
}
