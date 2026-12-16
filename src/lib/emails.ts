// Email templates. Inline styles and tables only, so they render in Gmail, Outlook and phone mail apps.

export type EmailOrder = {
  code: string;
  total: number;
  customer_name: string | null;
  customer_email: string | null;
  review_note: string | null;
  promo_code: string | null;
  payment_type: string | null;
  event: { title: string; subtitle: string | null; when: string; venue: string } | null;
  items: { seat: string; tier: string; price: number }[];
};

export type EmailTicket = { guest: string | null; seat: string; tier: string; tierColor: string; cid: string };

const rupiah = (n: number) => `Rp${n.toLocaleString("id-ID")}`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function shell(kicker: string, title: string, body: string) {
  return `<!doctype html><html><body style="margin:0;padding:0;background:#faf5ec;font-family:Arial,Helvetica,sans-serif;color:#292125">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf5ec;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e6d9c9">
<tr><td style="background:#2b1119;padding:24px;text-align:center">
<div style="font-family:Georgia,serif;letter-spacing:.2em;font-size:16px;color:#f1d4a3">CONCERTINO</div>
<div style="letter-spacing:.3em;font-size:9px;color:#f1d4a3;margin-top:4px">JAKARTA</div></td></tr>
<tr><td style="padding:32px 28px">
<div style="color:#a57d4e;font-size:11px;letter-spacing:.2em;font-weight:bold">${kicker}</div>
<h1 style="font-family:Georgia,serif;font-weight:normal;font-size:28px;margin:12px 0 16px;color:#391822">${title}</h1>
${body}
</td></tr>
<tr><td style="border-top:1px solid #efe4d6;padding:16px 28px;color:#98857a;font-size:11px;letter-spacing:.1em">CONCERTINO JAKARTA · Made for the love of music</td></tr>
</table></td></tr></table></body></html>`;
}

function button(href: string, label: string) {
  return `<a href="${href}" style="display:inline-block;background:#d5b17c;color:#25121b;padding:14px 24px;font-weight:bold;font-size:13px;letter-spacing:.04em;text-decoration:none">${label}</a>`;
}

function orderSummary(o: EmailOrder) {
  const rows = o.items
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-top:1px solid #eee3d5">Seat ${esc(i.seat)}</td><td style="padding:8px 0;border-top:1px solid #eee3d5">${esc(i.tier)}</td><td style="padding:8px 0;border-top:1px solid #eee3d5;text-align:right">${rupiah(i.price)}</td></tr>`
    )
    .join("");
  const ev = o.event;
  return `<p style="margin:0 0 4px;font-size:15px"><strong>${esc(ev?.title ?? "Concertino Jakarta")}</strong>${ev?.subtitle ? ` · ${esc(ev.subtitle)}` : ""}</p>
<p style="margin:0 0 14px;color:#6f6461;font-size:13px">${esc(ev?.when ?? "")} · ${esc(ev?.venue ?? "")}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:6px 0 4px">${rows}
<tr><td style="padding:10px 0;border-top:2px solid #d8c7b3"><strong>Total</strong></td><td style="border-top:2px solid #d8c7b3"></td><td style="padding:10px 0;border-top:2px solid #d8c7b3;text-align:right"><strong>${rupiah(o.total)}</strong></td></tr></table>
<p style="margin:6px 0 0;color:#98857a;font-size:12px">Order ${esc(o.code)}</p>`;
}

const greet = (o: EmailOrder) => `Hi ${esc(o.customer_name ?? "there")},`;

export function proofReceivedEmail(o: EmailOrder, origin: string) {
  const html = shell(
    "PAYMENT RECEIVED",
    "We're verifying your transfer",
    `<p style="line-height:1.7;color:#5f5552;font-size:15px;margin:0 0 18px">${greet(o)} thank you! We've received your payment proof. Our team will verify it shortly, and your <strong>seats stay reserved</strong> while we check. Your e-tickets will arrive by email as soon as the payment is confirmed.</p>
${orderSummary(o)}
<p style="margin:24px 0 0">${button(`${origin}/orders/${o.code}`, "View order status")}</p>`
  );
  const text = `${greet(o)}\n\nWe've received your payment proof for order ${o.code}. Our team will verify it shortly; your seats stay reserved. Your e-tickets will be emailed once the payment is confirmed.\n\nOrder status: ${origin}/orders/${o.code}`;
  return { subject: `Payment proof received · ${o.code}`, html, text };
}

export function adminProofAlertEmail(o: EmailOrder, origin: string) {
  const html = shell(
    "ACTION NEEDED",
    "New transfer to verify",
    `<p style="line-height:1.7;color:#5f5552;font-size:15px;margin:0 0 18px"><strong>${esc(o.customer_name ?? o.customer_email ?? "A buyer")}</strong>${o.customer_email ? ` (${esc(o.customer_email)})` : ""} uploaded a payment proof.</p>
${orderSummary(o)}
<p style="margin:24px 0 0">${button(`${origin}/admin`, "Review in admin")}</p>`
  );
  const text = `${o.customer_name ?? o.customer_email} uploaded a payment proof for ${o.code} (${rupiah(o.total)}). Review: ${origin}/admin`;
  return { subject: `Verify transfer · ${o.code} · ${rupiah(o.total)}`, html, text };
}

export function ticketsEmail(o: EmailOrder, tickets: EmailTicket[], origin: string) {
  const invitation = o.payment_type === "invitation";
  const cards = tickets
    .map(
      (t) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid #e3d3c0">
<tr><td style="background:#2b1119;color:#f7e9d9;padding:14px 18px">
<div style="font-size:10px;letter-spacing:.2em;color:#c9a36c">SEAT</div>
<div style="font-family:Georgia,serif;font-size:26px">${esc(t.seat)}</div>
<div style="font-size:13px;margin-top:4px"><span style="display:inline-block;width:10px;height:10px;background:${t.tierColor};margin-right:6px"></span>${esc(t.tier)}</div>
${t.guest ? `<div style="font-size:15px;margin-top:8px">${esc(t.guest)}</div>` : ""}
</td></tr>
<tr><td style="padding:16px;text-align:center"><img src="cid:${t.cid}" width="200" height="200" alt="Ticket QR for seat ${esc(t.seat)}" style="display:block;margin:0 auto;border:0">
<div style="font-size:10px;letter-spacing:.24em;font-weight:bold;margin-top:8px;color:#2c1821">ADMIT ONE</div></td></tr></table>`
    )
    .join("");
  const html = shell(
    invitation ? "YOU'RE ON THE GUEST LIST" : "PAYMENT CONFIRMED",
    "Your e-tickets are ready",
    `<p style="line-height:1.7;color:#5f5552;font-size:15px;margin:0 0 18px">${greet(o)} ${
      invitation ? `your complimentary seats are confirmed${o.promo_code ? ` (code ${esc(o.promo_code)})` : ""}.` : "your payment is confirmed and your seats are booked."
    } Show the QR code for each seat at the entrance. Each code admits one guest once, so please don't share it.</p>
${orderSummary(o)}
<div style="margin-top:24px">${cards}</div>
<p style="margin:8px 0 0">${button(`${origin}/tickets`, "Open my tickets")}</p>
<p style="line-height:1.6;color:#98857a;font-size:12px;margin:18px 0 0">Tip: your tickets are also always available under <strong>My tickets</strong> in your Concertino account.</p>`
  );
  const text = `${greet(o)}\n\nYour e-tickets for order ${o.code} are ready (${tickets.map((t) => `${t.seat} ${t.tier}${t.guest ? ` for ${t.guest}` : ""}`).join(", ")}). Open them at ${origin}/tickets and show each QR at the entrance.`;
  return { subject: `Your e-tickets · ${o.event?.subtitle ?? o.event?.title ?? "Concertino Jakarta"} · ${o.code}`, html, text };
}

export function rejectedEmail(o: EmailOrder, origin: string) {
  const html = shell(
    "PAYMENT NOT VERIFIED",
    "We couldn't confirm your payment",
    `<p style="line-height:1.7;color:#5f5552;font-size:15px;margin:0 0 18px">${greet(o)} we weren't able to verify the transfer for this order, so the seats have been released.${
      o.review_note ? `</p><p style="line-height:1.7;color:#5f5552;font-size:15px;margin:0 0 18px"><strong>Note from our team:</strong> ${esc(o.review_note)}` : ""
    }</p>
<p style="line-height:1.7;color:#5f5552;font-size:15px;margin:0 0 18px">If you believe this is a mistake, simply reply to this email with your transfer receipt.</p>
${orderSummary(o)}
<p style="margin:24px 0 0">${button(`${origin}/seats`, "Choose seats again")}</p>`
  );
  const text = `${greet(o)}\n\nWe couldn't verify the payment for order ${o.code}, so the seats were released.${o.review_note ? ` Note: ${o.review_note}` : ""} Reply to this email if you believe this is a mistake.`;
  return { subject: `Payment not verified · ${o.code}`, html, text };
}

export type InviteEmail = {
  name: string;
  message: string;
  code: string;
  free: boolean;
  /** e.g. "up to 2 complimentary seats" or "20% off your tickets" */
  benefit: string;
  excludesVvip: boolean;
  validUntil: string | null;
  event: { title: string; subtitle: string | null; when: string; venue: string };
  link: string;
};

export function invitationEmail(i: InviteEmail) {
  const p = `style="line-height:1.7;color:#5f5552;font-size:15px;margin:0 0 18px"`;
  const show = i.event.subtitle ?? i.event.title;
  const conditions = [i.excludesVvip ? "Not valid for VVIP seats." : "", i.validUntil ? `Please book before ${i.validUntil}.` : ""].filter(Boolean).join(" ");
  const steps = [
    "Sign in to your Concertino account, or create a free one.",
    "Open the button above again, choose your seats and hold them.",
    `Your code is filled in for you. If it isn't, enter ${i.code} and press Apply.`,
    i.free ? "Enter a name for each ticket and confirm. Your e-tickets arrive by email." : "Enter a name for each ticket and complete the payment. Your e-tickets arrive by email.",
  ];
  const html = shell(
    i.free ? "YOU'RE INVITED" : "A SPECIAL OFFER FOR YOU",
    i.free ? "Join us for an evening of music" : "Your personal code",
    `<p ${p}>Hi ${esc(i.name)},</p>
${i.message ? `<p ${p}>${esc(i.message).replace(/\r?\n/g, "<br>")}</p>` : ""}
<p ${p}>${i.free ? "Concertino Jakarta is delighted to offer you" : "Concertino Jakarta would like to offer you"} <strong>${esc(i.benefit)}</strong> for:</p>
<p style="margin:0 0 4px;font-size:15px"><strong>${esc(i.event.title)}</strong>${i.event.subtitle ? ` · ${esc(i.event.subtitle)}` : ""}</p>
<p style="margin:0 0 20px;color:#6f6461;font-size:13px">${esc(i.event.when)} · ${esc(i.event.venue)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><td style="background:#2b1119;padding:18px;text-align:center">
<div style="font-size:10px;letter-spacing:.2em;color:#c9a36c">YOUR CODE</div>
<div style="font-family:Georgia,serif;font-size:26px;letter-spacing:.06em;color:#f7e9d9;margin-top:6px">${esc(i.code)}</div></td></tr></table>
<p style="margin:0 0 20px">${button(esc(i.link), "Choose your seats")}</p>
<ol style="line-height:1.7;color:#5f5552;font-size:14px;margin:0 0 16px;padding-left:20px">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
<p style="line-height:1.6;color:#98857a;font-size:12px;margin:0">${conditions ? `${esc(conditions)} ` : ""}Seats are subject to availability. This code is personal, so please don't share it.</p>`
  );
  const text = `Hi ${i.name},\n\n${i.message ? `${i.message}\n\n` : ""}Concertino Jakarta would like to offer you ${i.benefit} for ${i.event.title}${i.event.subtitle ? ` · ${i.event.subtitle}` : ""}.\n${i.event.when} · ${i.event.venue}\n\nYour code: ${i.code}\nChoose your seats: ${i.link}\n\n${steps.map((s, n) => `${n + 1}. ${s}`).join("\n")}\n\n${conditions ? `${conditions} ` : ""}Seats are subject to availability. This code is personal, so please don't share it.`;
  // Same invitation for WhatsApp, where *…* is bold. Shorter, because it is read in a chat.
  const whatsapp = `Hi ${i.name},\n\n${i.message ? `${i.message}\n\n` : ""}${i.free ? "Concertino Jakarta is delighted to offer you" : "Concertino Jakarta would like to offer you"} *${i.benefit}* for:\n\n*${i.event.title}*${i.event.subtitle ? `\n${i.event.subtitle}` : ""}\n${i.event.when}\n${i.event.venue}\n\nYour code: *${i.code}*\nChoose your seats: ${i.link}\n\nSign in or create a free account first, then open the link again. Your code is filled in for you, and your e-tickets arrive by email.\n\n${conditions ? `${conditions} ` : ""}Seats are subject to availability. This code is personal, so please don't share it.`;
  return { whatsapp, subject: i.free ? `You're invited · ${show} · Concertino Jakarta` : `Your special code · ${show} · Concertino Jakarta`, html, text };
}
