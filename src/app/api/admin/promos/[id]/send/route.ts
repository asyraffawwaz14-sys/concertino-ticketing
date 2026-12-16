import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { formatEventDate, formatRupiah, getCurrentRole, type PromoCode } from "@/lib/data";
import { invitationEmail } from "@/lib/emails";
import { mailConfigured, sendMail } from "@/lib/mailer";
import { publicOrigin } from "@/lib/origin";
import { whatsappLink, whatsappNumber } from "@/lib/whatsapp";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

// One plain address only: no commas, spaces or angle brackets, so a single call reaches a single person.
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

// Admin emails an invitation or promo code to a guest. With preview: true it only returns the email.
// With channel: "whatsapp" nothing is sent from here: it returns a link that opens WhatsApp with the message
// filled in, and opened: true logs that the admin followed it.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if ((await getCurrentRole()) !== "admin") return fail("Admins only.", 403);

  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const to = str(body.to).toLowerCase();
  const name = str(body.name).slice(0, 120);
  const message = str(body.message).slice(0, 2000);
  if (!name) return fail("Enter the guest's name.");

  const supabase = await createClient();
  const [{ data: promoRow }, { data: eventRow }, { count: uses }] = await Promise.all([
    supabase.from("promo_codes").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("events")
      .select("id, slug, title, subtitle, starts_at, time_tba, venue:venues(name, city)")
      .eq("id", str(body.eventId))
      .eq("status", "published")
      .maybeSingle(),
    supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("promo_code_id", id)
      .or(`status.eq.paid,and(status.eq.pending,expires_at.gt.${new Date().toISOString()})`),
  ]);
  const promo = promoRow as PromoCode | null;
  const event = eventRow as unknown as {
    id: string;
    slug: string;
    title: string;
    subtitle: string | null;
    starts_at: string | null;
    time_tba: boolean;
    venue: { name: string; city: string } | null;
  } | null;

  if (!promo) return fail("This code no longer exists.", 404);
  if (!event) return fail("Choose a published show.");
  if (promo.event_id && promo.event_id !== event.id) return fail("This code is for a different show.");
  if (!promo.active) return fail("This code is deactivated. Activate it first.");
  if (promo.valid_until && Date.parse(promo.valid_until) <= Date.now()) return fail("This code has expired.");
  if (promo.max_uses && (uses ?? 0) >= promo.max_uses) return fail("This code has already been fully used.");

  const seats = promo.max_seats_per_order;
  const { whatsapp, ...mail } = invitationEmail({
    name,
    message,
    code: promo.code,
    free: promo.kind === "free",
    benefit:
      promo.kind === "free"
        ? seats
          ? `${seats === 1 ? "1 complimentary seat" : `up to ${seats} complimentary seats`}`
          : "complimentary seats"
        : `${promo.kind === "percent" ? `${promo.value}%` : formatRupiah(promo.value)} off your tickets${seats ? ` (up to ${seats} seat${seats === 1 ? "" : "s"})` : ""}`,
    excludesVvip: promo.kind === "free" && !promo.includes_vvip,
    validUntil: promo.valid_until ? formatEventDate(promo.valid_until) : null,
    event: {
      title: event.title,
      subtitle: event.subtitle,
      when: formatEventDate(event.starts_at, event.time_tba),
      venue: event.venue ? `${event.venue.name}, ${event.venue.city}` : "Venue to be announced",
    },
    link: `${publicOrigin(request)}/events/${event.slug}/seats?invite=${encodeURIComponent(promo.code)}`,
  });

  if (body.channel === "whatsapp") {
    const number = whatsappNumber(str(body.to));
    if (!number) return fail("Enter a valid WhatsApp number, for example 0812 3456 7890.");
    if (body.opened === true) {
      const { error } = await supabase.from("promo_code_emails").insert({ promo_code_id: promo.id, sent_to: `+${number}` });
      if (error) console.error("WhatsApp invitation not logged", error);
    }
    return NextResponse.json({ text: whatsapp, link: whatsappLink(number, whatsapp), number: `+${number}` });
  }

  if (body.preview === true) return NextResponse.json({ subject: mail.subject, html: mail.html });

  if (to.length > 254 || !EMAIL.test(to)) return fail("Enter one valid email address.");
  if (!mailConfigured()) return fail("Email isn't set up on this server.", 503);
  try {
    await sendMail({ to, ...mail });
  } catch (e) {
    console.error(`invitation email failed for code ${promo.id}`, e);
    return fail("The email couldn't be sent. Try again.", 502);
  }
  const { error } = await supabase.from("promo_code_emails").insert({ promo_code_id: promo.id, sent_to: to });
  if (error) console.error("invitation email sent but not logged", error);
  return NextResponse.json({ sent: true });
}
