import Link from "next/link";
import { notFound } from "next/navigation";
import Nav from "@/components/Nav";
import AutoRefresh from "@/components/AutoRefresh";
import ProofUpload from "@/components/ProofUpload";
import CancelOrder from "@/components/CancelOrder";
import GuestNames from "@/components/GuestNames";
import {
  getMyOrder,
  getPaymentSettings,
  effectiveStatus,
  formatEventDate,
  formatRupiah,
  qrisUrl,
  type OrderStatus,
} from "@/lib/data";
import { ArrowUpRight, CheckCircle2, Clock3, XCircle, AlertTriangle, Landmark, QrCode } from "lucide-react";

const COPY: Record<OrderStatus, { title: string; body: string }> = {
  pending: {
    title: "Waiting for payment",
    body: "Complete your payment before the timer runs out. This page updates automatically once Midtrans confirms it.",
  },
  paid: {
    title: "Payment confirmed",
    body: "Your seats are booked. Your e-tickets with QR codes are ready below.",
  },
  expired: {
    title: "Payment window closed",
    body: "The payment wasn't completed in time, so the seats were released. You can choose seats again.",
  },
  cancelled: { title: "Order cancelled", body: "This payment was cancelled and the seats were released." },
  failed: {
    title: "Payment not accepted",
    body: "We couldn't verify this payment, so the seats were released. Contact us if you believe this is a mistake.",
  },
  conflict: {
    title: "We need to sort this out",
    body: "Your payment arrived after the seats were released. Our team will contact you to arrange your seats or a full refund.",
  },
};

const deadline = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(iso)) + " WIB";

export default async function OrderPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const order = await getMyOrder(code);
  if (!order) notFound();

  const status = effectiveStatus(order);
  const manual = order.payment_method === "manual";
  const awaitingReview = manual && status === "pending" && Boolean(order.proof_uploaded_at);
  const settings = manual && status === "pending" ? await getPaymentSettings() : null;
  const qris = qrisUrl(settings?.qris_path ?? null);

  let copy = COPY[status];
  if (manual && status === "pending") {
    copy = awaitingReview
      ? {
          title: "Proof received",
          body: "Thank you! We're checking your transfer. Your seats stay reserved while we confirm, and this page updates as soon as we do.",
        }
      : {
          title: "Complete your transfer",
          body: "Transfer the exact amount below, then upload your proof. Your seats are reserved until the deadline.",
        };
  }
  if (status === "paid" && order.payment_type === "invitation") {
    copy = {
      title: "You're on the guest list",
      body: `Your complimentary seats are booked with code ${order.promo_code}. Your e-tickets with QR codes are ready below.`,
    };
  }
  if (status === "failed" && order.review_note) {
    copy = { ...copy, body: `${copy.body} Note from our team: ${order.review_note}` };
  }

  const Icon =
    status === "paid" ? CheckCircle2 : status === "pending" ? Clock3 : status === "conflict" ? AlertTriangle : XCircle;
  const color = status === "paid" ? "#23855a" : status === "pending" ? "#a57d4e" : "#ba4444";
  const items = [...order.order_items].sort(
    (a, b) => a.seat.row_label.localeCompare(b.seat.row_label) || a.seat.seat_number - b.seat.seat_number
  );

  return (
    <>
      <Nav />
      {status === "pending" && <AutoRefresh everyMs={manual ? 15000 : 5000} />}
      <main className="account-page shell">
        <span className="section-kicker">ORDER {order.code}</span>
        <h1 style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Icon size={40} color={color} />
          {copy.title}
        </h1>
        <p className="muted" style={{ maxWidth: 560 }}>{copy.body}</p>

        {status === "pending" && !manual && order.payment_url && (
          <a className="premium-button" href={order.payment_url} style={{ marginTop: 20 }}>
            Continue to payment <ArrowUpRight size={18} />
          </a>
        )}
        {status === "pending" && (
          <p className="muted small">
            {awaitingReview ? "Seats reserved until" : "Pay before"} {deadline(order.expires_at)}.
          </p>
        )}

        {manual && status === "pending" && (
          <section className="account-box pay-box">
            <div className="pay-amount">
              <span className="muted small">Amount to transfer</span>
              <strong>{formatRupiah(order.total)}</strong>
              <span className="small">
                Add <strong>{order.code}</strong> as the transfer note.
              </span>
            </div>

            {settings?.account_number || qris ? (
              <div className="pay-methods">
                {settings?.account_number && (
                  <div>
                    <h3><Landmark size={18} /> Bank transfer</h3>
                    <p className="pay-line">{settings.bank_name}</p>
                    <p className="pay-number">{settings.account_number}</p>
                    <p className="pay-line">a.n. {settings.account_holder}</p>
                  </div>
                )}
                {qris && (
                  <div>
                    <h3><QrCode size={18} /> QRIS</h3>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qris} alt="QRIS code for Concertino Jakarta" className="pay-qris" />
                    <p className="small muted">Scan with any e-wallet or banking app.</p>
                  </div>
                )}
              </div>
            ) : (
              <p className="notice">Payment details are being set up. Please check back shortly.</p>
            )}

            {settings?.instructions && <p className="small muted" style={{ whiteSpace: "pre-line" }}>{settings.instructions}</p>}

            {awaitingReview ? (
              <ProofUpload orderId={order.id} replace />
            ) : (
              <ProofUpload orderId={order.id} />
            )}
          </section>
        )}

        <section className="account-box" style={{ marginTop: 40, minHeight: 0 }}>
          <h2 style={{ marginTop: 0 }}>{order.event?.title}</h2>
          <p>
            {order.event?.subtitle ? `${order.event.subtitle} · ` : ""}
            {formatEventDate(order.event?.starts_at ?? null, order.event?.time_tba)}
          </p>
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 20, fontSize: 14 }}>
            <tbody>
              {items.map((i) => (
                <tr key={`${i.seat.row_label}${i.seat.seat_number}`} style={{ borderTop: "1px solid #eee3d5" }}>
                  <td style={{ padding: "10px 0" }}>Seat {i.seat.row_label}{i.seat.seat_number}</td>
                  <td>{i.tier.name}</td>
                  <td style={{ textAlign: "right" }}>{formatRupiah(i.price)}</td>
                </tr>
              ))}
              {order.discount > 0 && (
                <tr style={{ borderTop: "1px solid #eee3d5", color: "#1f6e47" }}>
                  <td style={{ padding: "10px 0" }}>Code {order.promo_code}</td>
                  <td />
                  <td style={{ textAlign: "right" }}>−{formatRupiah(order.discount)}</td>
                </tr>
              )}
              <tr style={{ borderTop: "2px solid #d8c7b3" }}>
                <td style={{ padding: "12px 0" }}><strong>Total</strong></td>
                <td />
                <td style={{ textAlign: "right" }}><strong>{formatRupiah(order.total)}</strong></td>
              </tr>
            </tbody>
          </table>
          {order.payment_type && status === "paid" && (
            <p className="small muted">
              {order.payment_type === "invitation" ? "Complimentary invitation" : `Paid with ${order.payment_type.replace(/_/g, " ")}`}
            </p>
          )}
        </section>

        {(status === "paid" || status === "pending") && (
          <section id="names" className="account-box" style={{ marginTop: 24, minHeight: 0 }}>
            <h2 style={{ marginTop: 0 }}>Names on the tickets</h2>
            <GuestNames
              orderId={order.id}
              seats={items.map((i) => ({ id: i.seat_id, label: `${i.seat.row_label}${i.seat.seat_number}`, name: i.guest_name ?? "" }))}
            />
          </section>
        )}

        <div className="flex" style={{ marginTop: 30 }}>
          {status === "paid" && (
            <Link className="premium-button" href="/tickets">
              View e-tickets <ArrowUpRight size={18} />
            </Link>
          )}
          {status === "paid" && (
            <a className="text-link" href={`/print/tickets?order=${order.id}`} target="_blank" rel="noreferrer" style={{ color: "#743b42" }}>
              Print tickets (A5)
            </a>
          )}
          {(status === "expired" || status === "cancelled" || status === "failed") && order.event && (
            <Link className="premium-button" href={`/events/${order.event.slug}/seats`}>
              Choose seats again <ArrowUpRight size={18} />
            </Link>
          )}
          {manual && status === "pending" && !awaitingReview && <CancelOrder orderId={order.id} />}
          <Link className="text-link" href="/account" style={{ color: "#743b42" }}>
            Back to my account
          </Link>
        </div>
      </main>
    </>
  );
}
