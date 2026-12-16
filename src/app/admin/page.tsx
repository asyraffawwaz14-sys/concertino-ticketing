import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import OrderReview from "@/components/OrderReview";
import OrderActions from "@/components/OrderActions";
import PaymentSettingsForm from "@/components/PaymentSettingsForm";
import PromoForm from "@/components/PromoForm";
import PromoToggle from "@/components/PromoToggle";
import SendInvite from "@/components/SendInvite";
import TeamManager from "@/components/TeamManager";
import { createClient } from "@/lib/supabase/server";
import { PROMO_CATEGORY_LABEL } from "@/lib/seats";
import {
  getCurrentRole,
  getOrdersForReview,
  getPaymentSettings,
  getPromoCodesWithUsage,
  getEventsForStaff,
  getTeam,
  formatEventDate,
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

  const requested = (await searchParams).tab;
  const tab = requested === "payments" || requested === "promos" || requested === "team" ? requested : "orders";
  const [orders, settings, promos, events] = await Promise.all([
    getOrdersForReview(),
    getPaymentSettings(),
    getPromoCodesWithUsage(),
    getEventsForStaff(),
  ]);
  const team = tab === "team" ? await getTeam() : [];
  const myEmail = tab === "team" ? (await (await createClient()).auth.getUser()).data.user?.email ?? null : null;
  const toReview = orders.filter((o) => effectiveStatus(o) === "pending" && o.proof_uploaded_at).length;
  const paid = orders.filter((o) => o.status === "paid");
  const seatsSold = paid.reduce((n, o) => n + o.order_items.length, 0);
  const revenue = paid.reduce((n, o) => n + o.total, 0);
  const invites = paid.filter((o) => o.payment_type === "invitation");
  const inviteSeats = invites.reduce((n, o) => n + o.order_items.length, 0);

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
          <div className="stat">Invitation seats<strong>{inviteSeats}</strong></div>
        </div>

        <div className="admin-events">
          {events.map((e) => (
            <Link key={e.id} href={`/admin/events/${e.id}`} className="admin-event">
              <span className={`badge ${e.status === "published" ? "paid" : "closed"}`}>{e.status}</span>
              <strong>{e.subtitle ?? e.title}</strong>
              <span className="small muted">{formatEventDate(e.starts_at, e.time_tba)}</span>
              <span className="small" style={{ color: "#743b42", textDecoration: "underline" }}>Edit event →</span>
            </Link>
          ))}
        </div>

        <nav className="admin-tabs">
          <Link href="/admin" className={tab === "orders" ? "active" : ""}>Orders{toReview ? ` (${toReview})` : ""}</Link>
          <Link href="/admin?tab=promos" className={tab === "promos" ? "active" : ""}>Promo & invitations</Link>
          <Link href="/admin?tab=payments" className={tab === "payments" ? "active" : ""}>Payment settings</Link>
          <Link href="/admin?tab=team" className={tab === "team" ? "active" : ""}>Team</Link>
          <Link href="/check-in/guests">Seat list</Link>
          <Link href="/admin/site">Homepage & announcement</Link>
        </nav>

        {tab === "team" ? (
          <div className="panel">
            <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Team access</h3>
            <TeamManager team={team} myEmail={myEmail} />
          </div>
        ) : tab === "promos" ? (
          <div style={{ display: "grid", gap: 24 }}>
            <div className="panel">
              <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>New code</h3>
              <PromoForm eventId={null} />
            </div>
            <div className="panel table-scroll">
              {promos.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>No codes yet.</p>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>CODE</th>
                      <th>FOR</th>
                      <th>BENEFIT</th>
                      <th>USED</th>
                      <th>SEATS</th>
                      <th>REDEEMED BY</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {promos.map((p) => {
                      const expired = p.valid_until && new Date(p.valid_until) <= new Date();
                      return (
                        <tr key={p.id} style={p.active && !expired ? undefined : { opacity: 0.55 }}>
                          <td>
                            <strong style={{ letterSpacing: ".04em" }}>{p.code}</strong>
                            <br />
                            <span className="badge closed">{PROMO_CATEGORY_LABEL[p.category]}</span>
                            {p.includes_vvip && <span className="badge review" style={{ marginLeft: 4 }}>VVIP</span>}
                          </td>
                          <td>
                            {p.label}
                            {p.notes && <div className="small muted">{p.notes}</div>}
                          </td>
                          <td>
                            {p.kind === "free" ? "Free seats" : p.kind === "percent" ? `${p.value}% off` : `${formatRupiah(p.value)} off`}
                            <div className="small muted">
                              {p.max_seats_per_order ? `up to ${p.max_seats_per_order} seat${p.max_seats_per_order > 1 ? "s" : ""}` : "any seats"}
                              {p.valid_until ? ` · until ${when(p.valid_until)}` : ""}
                            </div>
                          </td>
                          <td>
                            {p.uses}
                            {p.max_uses ? ` / ${p.max_uses}` : ""}
                          </td>
                          <td>
                            {p.seats}
                            {p.discountGiven > 0 && <div className="small muted">{formatRupiah(p.discountGiven)} waived</div>}
                          </td>
                          <td>
                            {p.redemptions.length === 0 ? (
                              <span className="small muted">—</span>
                            ) : (
                              p.redemptions.map((r) => (
                                <div key={r.code} className="small">
                                  {r.name ?? r.email} · {r.seats}
                                  {r.status === "pending" && <span className="muted"> (pending)</span>}
                                </div>
                              ))
                            )}
                          </td>
                          <td>
                            {expired ? (
                              <span className="small muted">Expired</span>
                            ) : (
                              <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
                                {p.active && (p.max_uses === null || p.uses < p.max_uses) && (
                                  <SendInvite
                                    promoId={p.id}
                                    code={p.code}
                                    label={p.label}
                                    shows={events
                                      .filter((e) => e.status === "published" && (!p.event_id || p.event_id === e.id))
                                      .map((e) => ({ id: e.id, label: e.subtitle ?? e.title }))}
                                    sentTo={p.emails.map((m) => m.sent_to)}
                                  />
                                )}
                                <PromoToggle id={p.id} active={p.active} />
                              </div>
                            )}
                            {[...p.emails]
                              .sort((a, b) => b.sent_at.localeCompare(a.sent_at))
                              .map((m) => (
                                <div key={m.sent_at} className="small muted">{m.sent_to.startsWith("+") ? "WhatsApp opened for" : "Emailed"} {m.sent_to} · {when(m.sent_at)}</div>
                              ))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ) : tab === "payments" ? (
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
                        <span className="small muted">
                          {when(o.created_at)} · {o.payment_type === "invitation" ? "Invitation" : o.payment_method === "manual" ? "Transfer" : "Midtrans"}
                        </span>
                      </td>
                      <td>
                        {o.customer_name ?? "—"}
                        <br />
                        <span className="small muted">{o.customer_email}</span>
                      </td>
                      <td>
                        {seats}
                        {o.order_items
                          .filter((i) => i.guest_name)
                          .map((i) => (
                            <div key={i.seat_id} className="small muted">{i.seat.row_label}{i.seat.seat_number}: {i.guest_name}</div>
                          ))}
                      </td>
                      <td>{formatRupiah(o.total)}</td>
                      <td>
                        <Badge order={o} />
                        {status === "pending" && <div className="small muted">until {when(o.expires_at)}</div>}
                        {o.review_note && <div className="small muted">“{o.review_note}”</div>}
                        {o.promo_code && (
                          <div className="small muted">
                            Code {o.promo_code}
                            {o.discount > 0 && o.total > 0 ? ` (−${formatRupiah(o.discount)})` : ""}
                          </div>
                        )}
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
                      <td>
                        <div style={{ display: "grid", gap: 10 }}>
                          {status === "pending" && o.payment_method === "manual" && <OrderReview orderId={o.id} code={o.code} />}
                          {status === "paid" && (
                            <a href={`/print/tickets?order=${o.id}`} target="_blank" rel="noreferrer" className="small" style={{ color: "#743b42", textDecoration: "underline" }}>
                              Print tickets (A5)
                            </a>
                          )}
                          <OrderActions orderId={o.id} code={o.code} canCancel={status === "paid" || status === "conflict"} />
                        </div>
                      </td>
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
