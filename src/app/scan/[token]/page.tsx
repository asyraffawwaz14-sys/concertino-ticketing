import Link from "next/link";
import Nav from "@/components/Nav";
import CheckInButton from "@/components/CheckInButton";
import { getCurrentRole, getTicketByToken, formatEventDate } from "@/lib/data";
import { CheckCircle2, XCircle, AlertTriangle, Ticket as TicketIcon } from "lucide-react";

export const metadata = { title: "Ticket check | Concertino Jakarta", robots: { index: false } };

// The URL inside every ticket QR. Staff see whether the ticket is valid; anyone else sees a neutral note,
// and RLS ensures they can't read ticket data even with the token.
export default async function Scan({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const role = await getCurrentRole();
  const staff = role === "admin" || role === "crew";

  if (!staff) {
    return (
      <>
        <Nav />
        <main className="account-page shell" style={{ textAlign: "center", maxWidth: 560 }}>
          <TicketIcon size={42} color="#a57d4e" />
          <h1>Concertino Jakarta e-ticket</h1>
          <p className="muted">Please show this QR code to our crew at the entrance.</p>
          {!role && (
            <p className="small muted">
              Crew member? <Link href={`/login?next=/scan/${token}`} style={{ textDecoration: "underline" }}>Sign in</Link> to verify.
            </p>
          )}
        </main>
      </>
    );
  }

  const ticket = await getTicketByToken(token);
  const state = !ticket ? "invalid" : ticket.status;
  const look = {
    valid: { Icon: CheckCircle2, color: "#23855a", bg: "#e4f4ea", title: "VALID TICKET" },
    used: { Icon: AlertTriangle, color: "#a3611b", bg: "#fff3df", title: "ALREADY CHECKED IN" },
    void: { Icon: XCircle, color: "#ba4444", bg: "#fdeaea", title: "TICKET VOID" },
    invalid: { Icon: XCircle, color: "#ba4444", bg: "#fdeaea", title: "NOT A VALID TICKET" },
  }[state];

  return (
    <>
      <Nav />
      <main className="account-page shell" style={{ maxWidth: 620 }}>
        <div className="scan-result" style={{ background: look.bg, borderColor: look.color }}>
          <look.Icon size={56} color={look.color} />
          <h1 style={{ color: look.color }}>{look.title}</h1>
          {ticket ? (
            <>
              <p className="scan-seat">
                Seat {ticket.seat?.row_label}
                {ticket.seat?.seat_number} · {ticket.tier?.name}
              </p>
              <p>{ticket.order?.customer_name ?? ticket.order?.customer_email}</p>
              <p className="small muted">
                <strong>{ticket.event?.subtitle ?? ticket.event?.title}</strong> · {formatEventDate(ticket.event?.starts_at ?? null, ticket.event?.time_tba)}
                <br />
                Order {ticket.order?.code}
                {ticket.order?.payment_type === "invitation" ? " · Invitation" : ""}
              </p>
              {ticket.status === "used" && ticket.checked_in_at && (
                <p className="small">
                  Checked in at{" "}
                  {new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(
                    new Date(ticket.checked_in_at)
                  )}{" "}
                  WIB
                </p>
              )}
            </>
          ) : (
            <p>This code doesn&apos;t match any Concertino ticket. Send the guest to the ticketing desk.</p>
          )}
        </div>
        {ticket?.status === "valid" && <CheckInButton token={token} />}
        <p className="small muted" style={{ marginTop: 20, textAlign: "center" }}>
          Working the door? Use the <a href="/check-in" style={{ textDecoration: "underline" }}>check-in console</a> to scan guests faster.
        </p>
      </main>
    </>
  );
}
