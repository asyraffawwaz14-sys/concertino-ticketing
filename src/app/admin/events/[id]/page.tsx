import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Nav from "@/components/Nav";
import EventForm from "@/components/EventForm";
import TierEditor from "@/components/TierEditor";
import AdminSeatGrid from "@/components/AdminSeatGrid";
import RowLayoutEditor from "@/components/RowLayoutEditor";
import EventImageEditor from "@/components/EventImageEditor";
import EarlyBirdEditor from "@/components/EarlyBirdEditor";
import GroupOfferEditor from "@/components/GroupOfferEditor";
import BundleOfferEditor from "@/components/BundleOfferEditor";
import { getCurrentRole, getEventForAdmin, getSeatMap, getVenues, jakartaParts, formatEventDate } from "@/lib/data";
import { ArrowLeft, ArrowUpRight } from "lucide-react";

export const metadata = { title: "Edit event | Concertino Jakarta" };

export default async function AdminEvent({ params }: { params: Promise<{ id: string }> }) {
  const role = await getCurrentRole();
  if (!role) redirect("/login?next=/admin");
  if (role !== "admin") redirect("/account?denied=admin");

  const { id } = await params;
  const [event, venues] = await Promise.all([getEventForAdmin(id), getVenues()]);
  if (!event) notFound();
  const seats = await getSeatMap(event.id);

  const stats: Record<string, { total: number; sold: number; held: number; blocked: number }> = {};
  for (const s of seats) {
    const row = (stats[s.tierId] ??= { total: 0, sold: 0, held: 0, blocked: 0 });
    row.total += 1;
    if (s.status === "sold") row.sold += 1;
    else if (s.status === "held") row.held += 1;
    else if (s.status === "blocked") row.blocked += 1;
  }

  const start = jakartaParts(event.starts_at);
  const doors = jakartaParts(event.doors_open_at);
  const unpriced = event.ticket_tiers.filter((t) => !t.invitation_only && t.price <= 0).length;

  return (
    <>
      <Nav />
      <main className="shell section">
        <Link href="/admin" className="text-link" style={{ color: "#743b42" }}>
          <ArrowLeft size={16} /> Admin
        </Link>
        <div className="flex" style={{ justifyContent: "space-between", marginTop: 18 }}>
          <div>
            <div className="eyebrow">EDIT EVENT</div>
            <h2 style={{ marginBottom: 4 }}>{event.subtitle ?? event.title}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {event.title} · {formatEventDate(event.starts_at, event.time_tba)} · {event.venue?.name ?? "Venue TBA"}
            </p>
          </div>
          <div className="flex" style={{ gap: 10 }}>
            <span className={`badge ${event.status === "published" ? "paid" : event.status === "cancelled" ? "conflict" : "closed"}`} style={{ textTransform: "uppercase" }}>
              {event.status}
            </span>
            <Link href={`/events/${event.slug}/seats`} className="text-link" style={{ color: "#743b42" }}>
              Preview <ArrowUpRight size={15} />
            </Link>
          </div>
        </div>

        {event.status !== "published" && unpriced > 0 && (
          <div className="draft-banner">
            {unpriced} paid categor{unpriced === 1 ? "y has" : "ies have"} no price yet. Set prices below before publishing.
          </div>
        )}

        <section className="panel" style={{ marginTop: 24 }}>
          <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Details & publishing</h3>
          <EventForm
            venues={venues}
            initial={{
              id: event.id,
              title: event.title,
              subtitle: event.subtitle ?? "",
              description: event.description ?? "",
              date: start.date,
              time: event.time_tba ? "" : start.time,
              doorsTime: event.time_tba ? "" : doors.time,
              timeTba: event.time_tba,
              venueId: event.venue_id ?? "",
              maxSeats: event.max_seats_per_order,
              status: event.status,
            }}
          />
        </section>

        <section className="panel" style={{ marginTop: 24 }}>
          <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Show image</h3>
          <EventImageEditor eventId={event.id} slug={event.slug} imagePath={event.image_path} />
        </section>

        <section className="panel" style={{ marginTop: 24 }}>
          <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Categories & prices</h3>
          {/* Keyed on the tier and seat set so the editors reset after adds, deletes and layout changes. */}
          <TierEditor key={event.ticket_tiers.map((t) => t.id).join()} eventId={event.id} tiers={event.ticket_tiers} stats={stats} />
        </section>

        <section className="panel" style={{ marginTop: 24 }}>
          <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Early-bird discount</h3>
          <EarlyBirdEditor
            key={`${event.early_bird_percent}:${event.early_bird_starts_at}:${event.early_bird_ends_at}`}
            eventId={event.id}
            tiers={event.ticket_tiers}
            enabled={event.early_bird_percent !== null}
            initial={{
              percent: event.early_bird_percent ?? 15,
              startDate: jakartaParts(event.early_bird_starts_at).date,
              startTime: jakartaParts(event.early_bird_starts_at).time,
              endDate: jakartaParts(event.early_bird_ends_at).date,
              endTime: jakartaParts(event.early_bird_ends_at).time || "23:59",
            }}
          />
        </section>

        <section className="panel" style={{ marginTop: 24 }}>
          <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Group offer</h3>
          <GroupOfferEditor
            key={`${event.group_min_tickets}:${event.group_percent}:${event.max_seats_per_order}`}
            eventId={event.id}
            maxSeats={event.max_seats_per_order}
            initial={{ min: event.group_min_tickets, percent: event.group_percent }}
          />
        </section>

        <section className="panel" style={{ marginTop: 24 }}>
          <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Buy X get Y free</h3>
          <BundleOfferEditor
            key={`${event.bundle_buy}:${event.bundle_free}:${event.max_seats_per_order}`}
            eventId={event.id}
            maxSeats={event.max_seats_per_order}
            initial={{ buy: event.bundle_buy, free: event.bundle_free }}
          />
        </section>

        <section className="panel" style={{ marginTop: 24 }}>
          <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Seat layout</h3>
          <RowLayoutEditor
            key={seats.map((s) => `${s.id}:${s.tierId}`).join()}
            eventId={event.id}
            venueId={event.venue_id}
            seats={seats}
            tiers={event.ticket_tiers}
          />
        </section>

        <section className="panel" style={{ marginTop: 24 }}>
          <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Block seats</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            Hold back seats for crew, cameras or anything else. Blocked seats show as unavailable to buyers until you release them.
          </p>
          <AdminSeatGrid eventId={event.id} seats={seats} tiers={event.ticket_tiers} markers={event.venue?.layout?.markers ?? []} />
        </section>
      </main>
    </>
  );
}
