import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import OrderReview from "@/components/OrderReview";
import PaymentSettingsForm from "@/components/PaymentSettingsForm";
import {
  getCurrentRole,
  getOrdersForReview,
  getPaymentSettings,
  effectiveStatus,
  formatRupiah,
  qrisUrl,
  type OrderDetail,
} from "@/lib/data";

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(
    new Date(iso)
  );

function Badge({ order }: { order: OrderDetail }) {
  const s = effectiveStatus(order);
  if (s === "pending" && order.proof_uploaded_at) return <span className="badge review">Needs review</span>;
  if (s === "pending") return <span className="badge pending">Awaiting transfer</span>;
  if (s === "paid") return <span className="badge paid">Paid</span>;
  if (s === "conflict") return <span className="badge conflict">Refund needed</span>;
  return <span className="badge closed">{s[0].toUpperCase() + s.slice(1)}</span>;
}

export default async function Admin({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const role = await getCurrentRole();
  if (!role) redirect("/login?next=/admin");
  if (role !== "admin") redirect("/account?denied=admin");

  const tab = (await searchParams).tab === "payments" ? "payments" : "orders";
  const [orders, settings] = await Promise.all([getOrdersForReview(), getPaymentSettings()]);
  const toReview = orders.filter((o) => effectiveStatus(o) === "pending" && o.proof_uploaded_at).length;
  const paid = orders.filter((o) => o.status === "paid");
  const seatsSold = paid.reduce((n, o) => n + o.order_items.length, 0);
  const revenue = paid.reduce((n, o) => n + o.total, 0);

  return (
    <>
      <Nav />
      <main className="shell section">
        <div className="eyebrow">ORGANIZER PORTAL</div>
        <h2>Admin</h2>

        <div className="admin-grid" style={{ marginTop: 20 }}>
          <div className="stat">Needs review<strong>{toReview}</strong></div>
          <div className="stat">Paid orders<strong>{paid.length}</strong></div>
          <div className="stat">Seats sold<strong>{seatsSold}</strong></div>
          <div className="stat">Revenue<strong style={{ fontSize: 24 }}>{formatRupiah(revenue)}</strong></div>
        </div>

        <nav className="admin-tabs">
          <Link href="/admin" className={tab === "orders" ? "active" : ""}>Orders{toReview ? ` (${toReview})` : ""}</Link>
          <Link href="/admin?tab=payments" className={tab === "payments" ? "active" : ""}>Payment settings</Link>
        </nav>

        {tab === "payments" ? (
          settings ? (
            <div className="panel">
              <p className="muted small" style={{ marginTop: 0 }}>
                Current mode: <strong>{settings.mode === "manual" ? "Manual transfer" : "Midtrans"}</strong>. Buyers see these details on
                their order page.
              </p>
              <PaymentSettingsForm initial={settings} qrisPreview={qrisUrl(settings.qris_path)} />
            </div>
          ) : (
            <div className="notice">Payment settings are missing. Run the Phase 3b migration.</div>
          )
        ) : orders.length === 0 ? (
          <div className="notice">No orders yet.</div>
        ) : (
          <div className="panel table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ORDER</th>
                  <th>BUYER</th>
                  <th>SEATS</th>
                  <th>TOTAL</th>
                  <th>STATUS</th>
                  <th>PROOF</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const status = effectiveStatus(o);
                  const seats = o.order_items
                    .map((i) => `${i.seat.row_label}${i.seat.seat_number}`)
                    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
                    .join(", ");
                  return (
                    <tr key={o.id}>
                      <td>
                        <strong>{o.code}</strong>
                        <br />
                        <span className="small muted">{when(o.created_at)} · {o.payment_method === "manual" ? "Transfer" : "Midtrans"}</span>
                      </td>
                      <td>
                        {o.customer_name ?? "—"}
                        <br />
                        <span className="small muted">{o.customer_email}</span>
                      </td>
                      <td>{seats}</td>
                      <td>{formatRupiah(o.total)}</td>
                      <td>
                        <Badge order={o} />
                        {status === "pending" && <div className="small muted">until {when(o.expires_at)}</div>}
                        {o.review_note && <div className="small muted">“{o.review_note}”</div>}
                      </td>
                      <td>
                        {o.proofUrl ? (
                          <a href={o.proofUrl} target="_blank" rel="noreferrer" className="text-link" style={{ color: "#743b42" }}>
                            View proof
                          </a>
                        ) : (
                          <span className="small muted">—</span>
                        )}
                      </td>
                      <td>{status === "pending" && o.payment_method === "manual" && <OrderReview orderId={o.id} code={o.code} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  );
}
