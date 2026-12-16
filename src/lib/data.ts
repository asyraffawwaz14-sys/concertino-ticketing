import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { toSeatCells, type SeatCell, type SeatMapRow } from "@/lib/seats";

export type Role = "customer" | "admin" | "crew";
export type { SeatStatus } from "@/lib/seats";

export type Tier = {
  id: string;
  name: string;
  price: number;
  color: string;
  sort_order: number;
  invitation_only: boolean;
  /** Price after a running early-bird discount; null when no discount applies. */
  sale_price?: number | null;
};

export type EarlyBird = { early_bird_percent: number | null; early_bird_starts_at: string | null; early_bird_ends_at: string | null };

/** The early-bird percentage running at `now`, or null. Mirrors public.active_early_bird for display. */
export function activeEarlyBird(e: EarlyBird, now = Date.now()): number | null {
  if (!e.early_bird_percent || !e.early_bird_ends_at) return null;
  if (now >= Date.parse(e.early_bird_ends_at)) return null;
  if (e.early_bird_starts_at && now < Date.parse(e.early_bird_starts_at)) return null;
  return e.early_bird_percent;
}

/** Mirrors public.sale_price: rounded to whole rupiah. */
export function discounted(price: number, pct: number | null) {
  return pct && price > 0 ? Math.round((price * (100 - pct)) / 100) : price;
}

/** What a buyer pays for a category right now. */
export const payPrice = (t: Tier) => t.sale_price ?? t.price;

// placement "outside": an area beside the seating (e.g. the FOH desk). The block keeps `seats` empty
// slots so its seats stay aligned with the rows above, and the label is drawn past the row's end.
export type VenueMarker = { row: string; section: string; label: string; seats: number; placement?: "inline" | "outside" };

export type EventSummary = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  starts_at: string | null;
  doors_open_at: string | null;
  time_tba: boolean;
  status: "draft" | "published" | "cancelled";
  max_seats_per_order: number;
  image_path: string | null;
  early_bird_percent: number | null;
  early_bird_starts_at: string | null;
  early_bird_ends_at: string | null;
  /** Early-bird percentage running now (computed on the server), or null. */
  early_bird_active: number | null;
  group_min_tickets: number | null;
  group_percent: number | null;
  bundle_buy: number | null;
  bundle_free: number | null;
  venue: { name: string; city: string; address: string | null; layout: { markers?: VenueMarker[] } | null } | null;
  ticket_tiers: Tier[];
};

export type { SeatCell };

const EVENT_FIELDS =
  "id, slug, title, subtitle, description, starts_at, doors_open_at, time_tba, status, max_seats_per_order, image_path, early_bird_percent, early_bird_starts_at, early_bird_ends_at, group_min_tickets, group_percent, bundle_buy, bundle_free, venue:venues(name, city, address, layout), ticket_tiers(id, name, price, color, sort_order, invitation_only)";

function sortTiers(event: EventSummary): EventSummary {
  const pct = activeEarlyBird(event);
  return {
    ...event,
    early_bird_active: pct,
    ticket_tiers: [...event.ticket_tiers]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((t) => ({ ...t, sale_price: pct && !t.invitation_only && t.price > 0 ? discounted(t.price, pct) : null })),
  };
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
    .maybeSingle(); // RLS hides drafts from everyone but staff, who can preview them

  if (error) throw error;
  return data ? sortTiers(data as unknown as EventSummary) : null;
}

export async function getSeatMap(eventId: string): Promise<SeatCell[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_seat_map", { p_event_id: eventId });

  if (error) throw error;
  return toSeatCells(data as SeatMapRow[]);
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

// Name of the signed-in account, to prefill the first ticket.
export async function getMyName(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
  return (data?.full_name as string | null | undefined) ?? null;
}

const JAKARTA = "Asia/Jakarta";

export function formatEventDate(iso: string | null, timeTba = false) {
  if (!iso) return "Date to be announced";
  if (timeTba) {
    return (
      new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: JAKARTA }).format(
        new Date(iso)
      ) + " · time to be announced"
    );
  }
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

export type OrderStatus = "pending" | "paid" | "expired" | "cancelled" | "failed" | "conflict";

export type OrderDetail = {
  id: string;
  code: string;
  status: OrderStatus;
  total: number;
  expires_at: string;
  payment_url: string | null;
  payment_type: string | null;
  paid_at: string | null;
  created_at: string;
  payment_method: "manual" | "midtrans";
  proof_path: string | null;
  proof_uploaded_at: string | null;
  review_note: string | null;
  customer_email: string | null;
  customer_name: string | null;
  subtotal: number;
  discount: number;
  promo_code: string | null;
  event: { slug: string; title: string; subtitle: string | null; starts_at: string | null; time_tba: boolean } | null;
  order_items: { price: number; seat_id: string; guest_name: string | null; seat: { row_label: string; seat_number: number }; tier: { name: string } }[];
};

const ORDER_FIELDS =
  "id, code, status, total, expires_at, payment_url, payment_type, paid_at, created_at, payment_method, proof_path, proof_uploaded_at, review_note, customer_email, customer_name, subtotal, discount, promo_code, event:events(slug, title, subtitle, starts_at, time_tba), order_items(price, seat_id, guest_name, seat:seats(row_label, seat_number), tier:ticket_tiers(name))";

// A pending order past its payment window is effectively expired, even before Midtrans tells us.
export function effectiveStatus(order: Pick<OrderDetail, "status" | "expires_at">): OrderStatus {
  return order.status === "pending" && new Date(order.expires_at) <= new Date() ? "expired" : order.status;
}

export async function getMyOrder(code: string): Promise<OrderDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("orders").select(ORDER_FIELDS).eq("code", code).maybeSingle();
  if (error) throw error;
  return data as unknown as OrderDetail | null;
}

export async function getMyOrders(): Promise<OrderDetail[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];
  // Filter explicitly: admins can read every order through RLS, but "my orders" means the caller's.
  const { data, error } = await supabase
    .from("orders")
    .select(ORDER_FIELDS)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return data as unknown as OrderDetail[];
}

export type PaymentSettings = {
  mode: "manual" | "midtrans";
  manual_window_minutes: number;
  bank_name: string | null;
  account_number: string | null;
  account_holder: string | null;
  qris_path: string | null;
  instructions: string | null;
};

export async function getPaymentSettings(): Promise<PaymentSettings | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("payment_settings")
    .select("mode, manual_window_minutes, bank_name, account_number, account_holder, qris_path, instructions")
    .maybeSingle();
  return data as PaymentSettings | null;
}

export function eventImageUrl(path: string | null | undefined) {
  return path ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/event-images/${path}` : null;
}

export function qrisUrl(path: string | null) {
  return path ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/payment-assets/${path}` : null;
}

// Admin view: manual payments waiting for review first, then the most recent orders.
export async function getOrdersForReview(): Promise<(OrderDetail & { proofUrl: string | null })[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("orders")
    .select(ORDER_FIELDS)
    .order("proof_uploaded_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;

  const orders = data as unknown as OrderDetail[];
  const paths = orders.map((o) => o.proof_path).filter((p): p is string => Boolean(p));
  const { data: signed } = paths.length
    ? await supabase.storage.from("payment-proofs").createSignedUrls(paths, 60 * 30)
    : { data: [] };
  const urlByPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));

  return orders.map((o) => ({ ...o, proofUrl: o.proof_path ? urlByPath.get(o.proof_path) ?? null : null }));
}

export type PromoCode = {
  id: string;
  code: string;
  label: string;
  category: "invitation" | "kol" | "sponsor" | "media" | "promo";
  kind: "percent" | "fixed" | "free";
  value: number;
  max_uses: number | null;
  max_seats_per_order: number | null;
  one_per_user: boolean;
  valid_until: string | null;
  active: boolean;
  notes: string | null;
  includes_vvip: boolean;
  event_id: string | null;
  created_at: string;
};

export type PromoWithUsage = PromoCode & {
  emails: { sent_to: string; sent_at: string }[];
  uses: number;
  seats: number;
  discountGiven: number;
  redemptions: { code: string; name: string | null; email: string | null; seats: string; status: OrderStatus }[];
};

// Admin only (RLS). Usage counts paid orders plus pending ones still inside their payment window.
export async function getPromoCodesWithUsage(): Promise<PromoWithUsage[]> {
  const supabase = await createClient();
  const [{ data: codes, error }, { data: orders }] = await Promise.all([
    supabase.from("promo_codes").select("*, emails:promo_code_emails(sent_to, sent_at)").order("created_at", { ascending: false }),
    supabase
      .from("orders")
      .select("code, status, expires_at, discount, promo_code_id, customer_name, customer_email, order_items(seat:seats(row_label, seat_number))")
      .not("promo_code_id", "is", null),
  ]);
  if (error) throw error;

  type Row = {
    code: string;
    status: OrderStatus;
    expires_at: string;
    discount: number;
    promo_code_id: string;
    customer_name: string | null;
    customer_email: string | null;
    order_items: { seat: { row_label: string; seat_number: number } }[];
  };
  const live = ((orders ?? []) as unknown as Row[]).filter((o) => {
    const s = effectiveStatus(o);
    return s === "paid" || s === "pending";
  });

  return (codes as (PromoCode & Pick<PromoWithUsage, "emails">)[]).map((c) => {
    const mine = live.filter((o) => o.promo_code_id === c.id);
    return {
      ...c,
      uses: mine.length,
      seats: mine.reduce((n, o) => n + o.order_items.length, 0),
      discountGiven: mine.filter((o) => o.status === "paid").reduce((n, o) => n + o.discount, 0),
      redemptions: mine.map((o) => ({
        code: o.code,
        name: o.customer_name,
        email: o.customer_email,
        seats: o.order_items.map((i) => `${i.seat.row_label}${i.seat.seat_number}`).join(", "),
        status: effectiveStatus(o),
      })),
    };
  });
}

export type TicketStatus = "valid" | "used" | "void";

export type Ticket = {
  id: string;
  token: string;
  status: TicketStatus;
  checked_in_at: string | null;
  created_at: string;
  /** Name on the ticket; falls back to the buyer. */
  guest_name: string | null;
  order: { code: string; customer_name: string | null; customer_email: string | null; payment_type: string | null } | null;
  event: { slug: string; title: string; subtitle: string | null; starts_at: string | null; time_tba: boolean; venue: { name: string; city: string } | null } | null;
  seat: { section: string; row_label: string; seat_number: number } | null;
  tier: { name: string; color: string } | null;
};

const TICKET_FIELDS =
  "id, token, status, checked_in_at, created_at, guest_name, order:orders(code, customer_name, customer_email, payment_type), event:events(slug, title, subtitle, starts_at, time_tba, venue:venues(name, city)), seat:seats(section, row_label, seat_number), tier:ticket_tiers(name, color)";

const bySeat = (a: Ticket, b: Ticket) =>
  (a.seat?.row_label ?? "").localeCompare(b.seat?.row_label ?? "") || (a.seat?.seat_number ?? 0) - (b.seat?.seat_number ?? 0);

export async function getMyTickets(): Promise<Ticket[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];
  // Explicit filter: staff can read every ticket through RLS.
  const { data, error } = await supabase.from("tickets").select(TICKET_FIELDS).eq("user_id", user.id).neq("status", "void");
  if (error) throw error;
  return (data as unknown as Ticket[]).sort(bySeat);
}

export async function getMyTicket(id: string): Promise<Ticket | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("tickets").select(TICKET_FIELDS).eq("id", id).eq("user_id", user.id).maybeSingle();
  return data as unknown as Ticket | null;
}

// Staff only: RLS returns nothing for other users, so a non-staff lookup is simply "not found".
export async function getTicketByToken(token: string): Promise<Ticket | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("tickets").select(TICKET_FIELDS).eq("token", token).maybeSingle();
  return data as unknown as Ticket | null;
}

export type EventAdminRow = { id: string; slug: string; title: string; subtitle: string | null; status: string; starts_at: string | null; time_tba: boolean };

// Staff see drafts through RLS; used by the admin event list.
export async function getEventsForStaff(): Promise<EventAdminRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("events")
    .select("id, slug, title, subtitle, status, starts_at, time_tba")
    .order("starts_at", { ascending: true, nullsFirst: false });
  return (data ?? []) as EventAdminRow[];
}

export type EventForAdmin = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  status: "draft" | "published" | "cancelled";
  starts_at: string | null;
  doors_open_at: string | null;
  time_tba: boolean;
  max_seats_per_order: number;
  venue_id: string | null;
  image_path: string | null;
  early_bird_percent: number | null;
  early_bird_starts_at: string | null;
  early_bird_ends_at: string | null;
  group_min_tickets: number | null;
  group_percent: number | null;
  bundle_buy: number | null;
  bundle_free: number | null;
  venue: { name: string; city: string; layout: { markers?: VenueMarker[] } | null } | null;
  ticket_tiers: Tier[];
};

// Admin only (RLS lets staff read drafts).
export async function getEventForAdmin(id: string): Promise<EventForAdmin | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("events")
    .select(
      "id, slug, title, subtitle, description, status, starts_at, doors_open_at, time_tba, max_seats_per_order, venue_id, image_path, early_bird_percent, early_bird_starts_at, early_bird_ends_at, group_min_tickets, group_percent, bundle_buy, bundle_free, venue:venues(name, city, layout), ticket_tiers(id, name, price, color, sort_order, invitation_only)"
    )
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const event = data as unknown as EventForAdmin;
  return { ...event, ticket_tiers: [...event.ticket_tiers].sort((a, b) => a.sort_order - b.sort_order) };
}

export async function getVenues(): Promise<{ id: string; name: string; city: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("venues").select("id, name, city").order("name");
  return data ?? [];
}

// Wall-clock date and time in Jakarta for form inputs ("2026-12-19", "19:30").
export function jakartaParts(iso: string | null) {
  if (!iso) return { date: "", time: "" };
  const d = new Date(new Date(iso).getTime() + 7 * 60 * 60 * 1000).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
}

export type DoorStats = {
  total: number;
  checkedIn: number;
  tiers: { name: string; color: string; total: number; checkedIn: number }[];
  recent: {
    id: number;
    result: string;
    created_at: string;
    ticket_id: string | null;
    seat: string | null;
    guest: string | null;
    tier: string | null;
  }[];
};

// Staff only (RLS): live door numbers for one show.
export async function getDoorStats(eventId: string): Promise<DoorStats> {
  const supabase = await createClient();
  const [{ data: tickets }, { data: log }] = await Promise.all([
    supabase.from("tickets").select("status, tier:ticket_tiers(name, color, sort_order)").eq("event_id", eventId).neq("status", "void"),
    supabase
      .from("check_ins")
      .select(
        "id, result, created_at, ticket_id, ticket:tickets(guest_name, seat:seats(row_label, seat_number), tier:ticket_tiers(name))"
      )
      .eq("event_id", eventId)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  type T = { status: string; tier: { name: string; color: string; sort_order: number } | null };
  const byTier = new Map<string, { name: string; color: string; sort: number; total: number; checkedIn: number }>();
  for (const t of (tickets ?? []) as unknown as T[]) {
    const key = t.tier?.name ?? "—";
    const row = byTier.get(key) ?? { name: key, color: t.tier?.color ?? "#999", sort: t.tier?.sort_order ?? 99, total: 0, checkedIn: 0 };
    row.total += 1;
    if (t.status === "used") row.checkedIn += 1;
    byTier.set(key, row);
  }
  const tiers = [...byTier.values()].sort((a, b) => a.sort - b.sort).map(({ name, color, total, checkedIn }) => ({ name, color, total, checkedIn }));

  type L = {
    id: number;
    result: string;
    created_at: string;
    ticket_id: string | null;
    ticket: {
      seat: { row_label: string; seat_number: number } | null;
      tier: { name: string } | null;
      guest_name: string | null;
    } | null;
  };
  const recent = ((log ?? []) as unknown as L[]).map((l) => ({
    id: l.id,
    result: l.result,
    created_at: l.created_at,
    ticket_id: l.ticket_id,
    seat: l.ticket?.seat ? `${l.ticket.seat.row_label}${l.ticket.seat.seat_number}` : null,
    guest: l.ticket?.guest_name ?? null,
    tier: l.ticket?.tier?.name ?? null,
  }));

  return {
    total: tiers.reduce((n, t) => n + t.total, 0),
    checkedIn: tiers.reduce((n, t) => n + t.checkedIn, 0),
    tiers,
    recent,
  };
}

export type TeamMember = { user_id: string; email: string; full_name: string | null; role: "admin" | "crew"; since: string | null };

// Admin only: who has admin or crew access.
export async function getTeam(): Promise<TeamMember[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_list_team");
  return (data ?? []) as TeamMember[];
}

// Homepage text, logo and announcement bar (one row, edited in /admin/site).
export type SiteSettings = {
  logo_path: string | null;
  hero_kicker: string;
  hero_title: string;
  hero_text: string;
  hero_button: string;
  ticker_text: string;
  discover_kicker: string;
  discover_title: string;
  discover_text: string;
  footer_text: string;
  announcement_on: boolean;
  announcement_text: string;
  announcement_link: string | null;
  announcement_ends_at: string | null;
};

export const DEFAULT_SITE: SiteSettings = {
  logo_path: null,
  hero_kicker: "THE ART OF LISTENING",
  hero_title: "Where music\nbecomes *memory.*",
  hero_text: "Step into an intimate world of extraordinary chamber music. Your next unforgettable evening begins here.",
  hero_button: "Explore tickets",
  ticker_text: "CHAMBER MUSIC ✦ TIMELESS EXPERIENCES ✦ JAKARTA",
  discover_kicker: "CURATED FOR YOU",
  discover_title: "Discover the *extraordinary.*",
  discover_text: "Every performance is a story waiting to be heard.",
  footer_text: "Made for the love of music",
  announcement_on: false,
  announcement_text: "",
  announcement_link: null,
  announcement_ends_at: null,
};

// Cached per request, so the layout, nav and page share one query. Falls back to the defaults.
export const getSiteSettings = cache(async (): Promise<SiteSettings> => {
  const supabase = await createClient();
  const { data } = await supabase.from("site_settings").select("*").eq("id", 1).maybeSingle();
  return data ? { ...DEFAULT_SITE, ...(data as Partial<SiteSettings>) } : DEFAULT_SITE;
});

export function announcementVisible(s: SiteSettings): boolean {
  return s.announcement_on && s.announcement_text.trim() !== "" && (!s.announcement_ends_at || Date.parse(s.announcement_ends_at) > Date.now());
}

export type SeatGuest = {
  seat_id: string;
  row_label: string;
  seat_number: number;
  tier: string;
  tier_color: string;
  status: "available" | "held" | "sold" | "blocked" | "checked_in";
  ticket_id: string | null;
  checked_in_at: string | null;
  order_code: string | null;
  buyer_name: string | null;
  buyer_email: string | null;
  invitation: boolean;
  promo_code: string | null;
  promo_label: string | null;
  guest_name: string | null;
};

// Staff only: every seat of a show with the person in it.
export async function getSeatList(eventId: string): Promise<SeatGuest[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_seat_list", { p_event_id: eventId });
  if (error) throw error;
  return data as SeatGuest[];
}

export type PrintableTicket = {
  id: string;
  order_id: string;
  token: string;
  status: TicketStatus;
  guest_name: string | null;
  /** Null for crew, who can't read orders. */
  order: { code: string } | null;
  event: {
    title: string;
    subtitle: string | null;
    starts_at: string | null;
    doors_open_at: string | null;
    time_tba: boolean;
    venue: { name: string; city: string; address: string | null } | null;
  } | null;
  seat: { row_label: string; seat_number: number } | null;
  tier: { name: string; color: string } | null;
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// One ticket, or every ticket of an order (given by the order, or by any ticket in it). RLS limits this to
// the holder's own tickets, or all tickets for staff.
export async function getTicketsToPrint(by: { orderId?: string; ticketId?: string; wholeOrder?: boolean }): Promise<PrintableTicket[]> {
  const supabase = await createClient();
  let { orderId } = by;
  if (by.ticketId && by.wholeOrder) {
    if (!UUID.test(by.ticketId)) return [];
    const { data } = await supabase.from("tickets").select("order_id").eq("id", by.ticketId).maybeSingle();
    orderId = data?.order_id;
  }
  const [column, value] = orderId ? ["order_id", orderId] : ["id", by.ticketId ?? ""];
  if (!UUID.test(value)) return [];

  const { data, error } = await supabase
    .from("tickets")
    .select(
      "id, order_id, token, status, guest_name, order:orders(code), event:events(title, subtitle, starts_at, doors_open_at, time_tba, venue:venues(name, city, address)), seat:seats(row_label, seat_number), tier:ticket_tiers(name, color)"
    )
    .eq(column, value)
    .neq("status", "void");
  if (error) throw error;
  return (data as unknown as PrintableTicket[]).sort(
    (a, b) =>
      (a.seat?.row_label ?? "").localeCompare(b.seat?.row_label ?? "") || (a.seat?.seat_number ?? 0) - (b.seat?.seat_number ?? 0)
  );
}
