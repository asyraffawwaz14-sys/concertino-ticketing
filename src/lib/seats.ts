// Shared by the server page and the client seat map, so no server-only imports here.

export type SeatStatus = "available" | "held" | "sold" | "blocked";

export type SeatCell = {
  id: string;
  section: string;
  row: string;
  rowOrder: number;
  number: number;
  status: SeatStatus;
  tierId: string;
  mine: boolean;
  heldUntil: string | null;
};

// Shape returned by the get_seat_map database function.
export type SeatMapRow = {
  seat_id: string;
  section: string;
  row_label: string;
  row_order: number;
  seat_number: number;
  tier_id: string;
  status: SeatStatus;
  mine: boolean;
  held_until: string | null;
};

export function toSeatCells(rows: SeatMapRow[]): SeatCell[] {
  return rows
    .map((r) => ({
      id: r.seat_id,
      section: r.section,
      row: r.row_label,
      rowOrder: r.row_order ?? 0,
      number: r.seat_number,
      status: r.status,
      tierId: r.tier_id,
      mine: r.mine,
      heldUntil: r.held_until,
    }))
    .sort((a, b) => a.rowOrder - b.rowOrder || a.row.localeCompare(b.row) || a.number - b.number);
}

const HOLD_ERRORS: Record<string, string> = {
  not_authenticated: "Please sign in to hold seats.",
  seat_unavailable: "Some of those seats were just taken. The map has been refreshed.",
  too_many_seats: "You've reached the seat limit for this event.",
  event_not_on_sale: "Tickets for this event are not on sale.",
  no_seats: "Choose at least one seat.",
  invitation_required: "VVIP seats are by invitation only. Enter your VVIP invitation code before checkout.",
  price_not_set: "Tickets for this show aren't on sale yet.",
  checkout_in_progress: "You have a payment in progress for this event. Finish or let it expire before changing seats.",
};

export function holdErrorMessage(message: string) {
  const code = Object.keys(HOLD_ERRORS).find((k) => message.includes(k));
  return code ? HOLD_ERRORS[code] : "Something went wrong. Please try again.";
}

export type PromoPreview = {
  code: string;
  category: "invitation" | "kol" | "sponsor" | "media" | "promo";
  kind: "percent" | "fixed" | "free";
  discount: number;
  subtotal: number;
  total: number;
  max_seats: number | null;
};

export const PROMO_CATEGORY_LABEL: Record<PromoPreview["category"], string> = {
  invitation: "Invitation",
  kol: "KOL invitation",
  sponsor: "Sponsor",
  media: "Media",
  promo: "Promo",
};

export function promoErrorMessage(message: string) {
  const limit = message.match(/promo_seat_limit:(\d+)/);
  if (limit) return `This code covers up to ${limit[1]} seat${limit[1] === "1" ? "" : "s"}. Release some seats to use it.`;
  if (message.includes("promo_invalid")) return "That code isn't valid for this event.";
  if (message.includes("promo_expired")) return "That code has expired.";
  if (message.includes("promo_used_up")) return "That code has already been fully used.";
  if (message.includes("promo_already_used")) return "You've already used this code.";
  if (message.includes("promo_not_for_vvip")) return "This code can't be used for VVIP seats. Release the VVIP seats or use a VVIP invitation code.";
  return null;
}
