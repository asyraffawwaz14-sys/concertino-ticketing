import { createClient } from "@/lib/supabase/server";

export type Role = "customer" | "admin" | "crew";
export type SeatStatus = "available" | "held" | "sold" | "blocked";

export type Tier = {
  id: string;
  name: string;
  price: number;
  color: string;
  sort_order: number;
};

export type EventSummary = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  starts_at: string | null;
  doors_open_at: string | null;
  max_seats_per_order: number;
  venue: { name: string; city: string; address: string | null } | null;
  ticket_tiers: Tier[];
};

export type SeatCell = {
  id: string;
  row: string;
  number: number;
  status: SeatStatus;
  tierId: string;
};

const EVENT_FIELDS =
  "id, slug, title, subtitle, description, starts_at, doors_open_at, max_seats_per_order, venue:venues(name, city, address), ticket_tiers(id, name, price, color, sort_order)";

function sortTiers(event: EventSummary): EventSummary {
  return { ...event, ticket_tiers: [...event.ticket_tiers].sort((a, b) => a.sort_order - b.sort_order) };
}

export async function getPublishedEvents(): Promise<EventSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .select(EVENT_FIELDS)
    .eq("status", "published")
    .order("starts_at", { ascending: true, nullsFirst: false });

  if (error) throw error;
  return (data as unknown as EventSummary[]).map(sortTiers);
}

export async function getEventBySlug(slug: string): Promise<EventSummary | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .select(EVENT_FIELDS)
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();

  if (error) throw error;
  return data ? sortTiers(data as unknown as EventSummary) : null;
}

export async function getSeatMap(eventId: string): Promise<SeatCell[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("event_seats")
    .select("status, tier_id, seat:seats(id, row_label, seat_number)")
    .eq("event_id", eventId);

  if (error) throw error;

  type Row = { status: SeatStatus; tier_id: string; seat: { id: string; row_label: string; seat_number: number } };
  return (data as unknown as Row[])
    .map((r) => ({ id: r.seat.id, row: r.seat.row_label, number: r.seat.seat_number, status: r.status, tierId: r.tier_id }))
    .sort((a, b) => a.row.localeCompare(b.row) || a.number - b.number);
}

export async function getCurrentRole(): Promise<Role | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  return (data?.role as Role | undefined) ?? "customer";
}

const JAKARTA = "Asia/Jakarta";

export function formatEventDate(iso: string | null) {
  if (!iso) return "Date to be announced";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: JAKARTA,
  }).format(new Date(iso)) + " WIB";
}

export function formatRupiah(amount: number) {
  return `Rp${amount.toLocaleString("id-ID")}`;
}
