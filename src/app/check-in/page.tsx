import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import AutoRefresh from "@/components/AutoRefresh";
import CheckInConsole from "@/components/CheckInConsole";
import { getCurrentRole, getEventsForStaff, getDoorStats, formatEventDate } from "@/lib/data";
import { RESULT_LOOK, jakartaTime } from "@/lib/checkin";

export const metadata = { title: "Door check-in | Concertino Jakarta" };

const LOG_LABEL: Record<string, string> = {
  ...Object.fromEntries(Object.entries(RESULT_LOOK).map(([k, v]) => [k, v.title])),
  undone: "UNDONE",
};

export default async function CheckIn({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  const role = await getCurrentRole();
  if (!role) redirect("/login?next=/check-in");
  if (role !== "admin" && role !== "crew") redirect("/account?denied=check-in");

  const events = (await getEventsForStaff()).filter((e) => e.status !== "cancelled");
  const requested = (await searchParams).event;
  const current = events.find((e) => e.id === requested) ?? events.find((e) => e.status === "published") ?? events[0];

  if (!current) {
    return (
      <>
        <Nav />
        <main className="shell section"><div className="notice">No shows to check in yet.</div></main>
      </>
    );
  }

  const stats = await getDoorStats(current.id);
  const showLabel = current.subtitle ?? current.title;
  const pct = stats.total ? Math.round((stats.checkedIn / stats.total) * 100) : 0;

  return (
    <>
      <Nav />
      <AutoRefresh everyMs={15000} />
      <main className="shell section">
        <div className="eyebrow">DOOR CHECK-IN</div>
        <h2 style={{ marginBottom: 6 }}>{showLabel}</h2>
        <p className="muted" style={{ marginTop: 0 }}>{formatEventDate(current.starts_at, current.time_tba)}</p>
        <Link href={`/check-in/guests?event=${current.id}`} className="text-link" style={{ color: "#743b42" }}>
          Guest without an e-ticket? Open the seat list
        </Link>

        {events.length > 1 && (
          <nav className="admin-tabs" aria-label="Choose show">
            {events.map((e) => (
              <Link key={e.id} href={`/check-in?event=${e.id}`} className={e.id === current.id ? "active" : ""}>
                {e.subtitle ?? e.title}
                {e.status === "draft" ? " (draft)" : ""}
              </Link>
            ))}
          </nav>
        )}

        <div className="checkin-layout">
          <section className="panel">
            <CheckInConsole key={current.id} eventId={current.id} showLabel={showLabel} isAdmin={role === "admin"} />
          </section>

          <aside className="panel">
            <div className="checkin-count">
              <strong>{stats.checkedIn}</strong>
              <span>/ {stats.total} guests in</span>
            </div>
            <div className="checkin-bar" aria-hidden><span style={{ width: `${pct}%` }} /></div>
            <table className="admin-table" style={{ marginTop: 16 }}>
              <tbody>
                {stats.tiers.map((t) => (
                  <tr key={t.name}>
                    <td><i className="dot" style={{ background: t.color }} />{t.name}</td>
                    <td style={{ textAlign: "right" }}>{t.checkedIn} / {t.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {stats.total === 0 && <p className="small muted">No tickets issued for this show yet.</p>}

            <h3 className="serif" style={{ fontSize: 20, margin: "26px 0 8px" }}>Recent scans</h3>
            {stats.recent.length === 0 ? (
              <p className="small muted">Nothing scanned yet.</p>
            ) : (
              <ul className="checkin-log">
                {stats.recent.map((r) => (
                  <li key={r.id} className={`log-${r.result}`}>
                    <span className="small muted">{jakartaTime(r.created_at)}</span>
                    <strong>{LOG_LABEL[r.result] ?? r.result}</strong>
                    <span className="small">{[r.seat, r.guest].filter(Boolean).join(" · ") || "—"}</span>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      </main>
    </>
  );
}
