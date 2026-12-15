import type { SupabaseClient } from "@supabase/supabase-js";
import QRCode from "qrcode";
import { sendMail, mailConfigured } from "@/lib/mailer";
import { adminProofAlertEmail, proofReceivedEmail, rejectedEmail, ticketsEmail, type EmailOrder } from "@/lib/emails";
import { formatEventDate } from "@/lib/data";

// Server-only. Each function claims its email in order_emails first (so it's sent once), sends it, and
// releases the claim if sending fails. Errors are logged, never thrown: a mail outage must not break checkout.

type Kind = "proof_received" | "admin_proof_alert" | "tickets" | "rejected";

async function loadOrder(supabase: SupabaseClient, orderId: string) {
  const { data } = await supabase
    .from("orders")
    .select(
      "id, code, status, total, customer_name, customer_email, review_note, promo_code, payment_type, event:events(title, subtitle, starts_at, time_tba, venue:venues(name, city)), order_items(price, seat:seats(row_label, seat_number), tier:ticket_tiers(name))"
    )
    .eq("id", orderId)
    .maybeSingle();
  if (!data) return null;

  type Row = {
    id: string;
    code: string;
    status: string;
    total: number;
    customer_name: string | null;
    customer_email: string | null;
    review_note: string | null;
    promo_code: string | null;
    payment_type: string | null;
    event: { title: string; subtitle: string | null; starts_at: string | null; time_tba: boolean; venue: { name: string; city: string } | null } | null;
    order_items: { price: number; seat: { row_label: string; seat_number: number }; tier: { name: string } }[];
  };
  const r = data as unknown as Row;
  const order: EmailOrder = {
    code: r.code,
    total: r.total,
    customer_name: r.customer_name,
    customer_email: r.customer_email,
    review_note: r.review_note,
    promo_code: r.promo_code,
    payment_type: r.payment_type,
    event: r.event
      ? {
          title: r.event.title,
          subtitle: r.event.subtitle,
          when: formatEventDate(r.event.starts_at, r.event.time_tba),
          venue: r.event.venue ? `${r.event.venue.name}, ${r.event.venue.city}` : "Venue to be announced",
        }
      : null,
    items: r.order_items
      .map((i) => ({ seat: `${i.seat.row_label}${i.seat.seat_number}`, tier: i.tier.name, price: i.price }))
      .sort((a, b) => a.seat.localeCompare(b.seat, undefined, { numeric: true })),
  };
  return { id: r.id, status: r.status, order };
}

async function once(supabase: SupabaseClient, orderId: string, kind: Kind, send: () => Promise<boolean>) {
  if (!mailConfigured()) {
    console.warn(`mail skipped (SMTP not configured): ${kind} for ${orderId}`);
    return;
  }
  const { data: claimed, error } = await supabase.rpc("claim_order_email", { p_order_id: orderId, p_kind: kind });
  if (error || !claimed) return;
  try {
    await send();
  } catch (e) {
    console.error(`mail ${kind} failed for ${orderId}`, e);
    await supabase.rpc("release_order_email", { p_order_id: orderId, p_kind: kind });
  }
}

export async function notifyProofReceived(supabase: SupabaseClient, orderId: string, origin: string) {
  const loaded = await loadOrder(supabase, orderId);
  if (!loaded?.order.customer_email) return;
  const { order } = loaded;

  await once(supabase, orderId, "proof_received", async () => {
    const mail = proofReceivedEmail(order, origin);
    return sendMail({ to: order.customer_email!, ...mail });
  });

  const adminTo = process.env.ADMIN_NOTIFY_EMAIL ?? process.env.SMTP_USER;
  if (adminTo) {
    await once(supabase, orderId, "admin_proof_alert", async () => {
      const mail = adminProofAlertEmail(order, origin);
      return sendMail({ to: adminTo, ...mail });
    });
  }
}

export async function notifyTickets(supabase: SupabaseClient, orderId: string, origin: string) {
  const loaded = await loadOrder(supabase, orderId);
  if (!loaded || loaded.status !== "paid" || !loaded.order.customer_email) return;
  const { order } = loaded;

  await once(supabase, orderId, "tickets", async () => {
    const { data } = await supabase
      .from("tickets")
      .select("token, guest_name, seat:seats(row_label, seat_number), tier:ticket_tiers(name, color)")
      .eq("order_id", orderId)
      .neq("status", "void");
    type T = { token: string; guest_name: string | null; seat: { row_label: string; seat_number: number }; tier: { name: string; color: string } };
    const rows = ((data ?? []) as unknown as T[]).sort(
      (a, b) => a.seat.row_label.localeCompare(b.seat.row_label) || a.seat.seat_number - b.seat.seat_number
    );
    if (rows.length === 0) throw new Error("no tickets yet");

    // QR codes go in as inline (cid) images: Gmail and most clients block data: URIs.
    const attachments = await Promise.all(
      rows.map(async (t, i) => ({
        filename: `ticket-${t.seat.row_label}${t.seat.seat_number}.png`,
        content: await QRCode.toBuffer(`${origin}/scan/${t.token}`, { width: 400, margin: 1, color: { dark: "#2c1821", light: "#ffffff" } }),
        cid: `ticket-${i}@concertino`,
        contentType: "image/png",
      }))
    );
    const mail = ticketsEmail(
      order,
      rows.map((t, i) => ({ guest: t.guest_name, seat: `${t.seat.row_label}${t.seat.seat_number}`, tier: t.tier.name, tierColor: t.tier.color, cid: `ticket-${i}@concertino` })),
      origin
    );
    return sendMail({ to: order.customer_email!, ...mail, attachments });
  });
}

export async function notifyRejected(supabase: SupabaseClient, orderId: string, origin: string) {
  const loaded = await loadOrder(supabase, orderId);
  if (!loaded?.order.customer_email || loaded.status !== "failed") return;
  await once(supabase, orderId, "rejected", async () => {
    const mail = rejectedEmail(loaded.order, origin);
    return sendMail({ to: loaded.order.customer_email!, ...mail });
  });
}
