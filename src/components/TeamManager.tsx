"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { TeamMember } from "@/lib/data";

type Role = "admin" | "crew" | "customer";

const ERRORS: Record<string, string> = {
  user_not_found: "No account uses that email yet. Ask them to register on the site first, then add them here.",
  last_admin: "You can't remove the last admin. Make someone else admin first.",
  not_admin: "Only admins can change roles.",
};

const ROLE_HELP: Record<Exclude<Role, "customer">, string> = {
  crew: "Door check-in only",
  admin: "Full access: orders, events, payments, team",
};

export default function TeamManager({ team, myEmail }: { team: TeamMember[]; myEmail: string | null }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<Role, "customer">>("crew");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function setRoleFor(target: string, next: Role) {
    setBusy(true);
    setMessage(null);
    const { error } = await createClient().rpc("admin_set_role", { p_email: target, p_role: next });
    setBusy(false);
    if (error) {
      const code = Object.keys(ERRORS).find((k) => error.message.includes(k));
      setMessage({ ok: false, text: code ? ERRORS[code] : "Couldn't update the role." });
      return false;
    }
    setMessage({
      ok: true,
      text: next === "customer" ? `${target} no longer has staff access.` : `${target} is now ${next}. They'll see the new menu after refreshing.`,
    });
    router.refresh();
    return true;
  }

  return (
    <div style={{ display: "grid", gap: 22 }}>
      <form
        className="settings-form"
        style={{ maxWidth: "none" }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (await setRoleFor(email.trim(), role)) setEmail("");
        }}
      >
        <div className="promo-row" style={{ alignItems: "end" }}>
          <label style={{ flex: 2, minWidth: 220 }}>
            Email of their Concertino account
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="crew@example.com" />
          </label>
          <label style={{ flex: 1, minWidth: 160 }}>
            Role
            <select value={role} onChange={(e) => setRole(e.target.value as "admin" | "crew")}>
              <option value="crew">Crew — {ROLE_HELP.crew}</option>
              <option value="admin">Admin — {ROLE_HELP.admin}</option>
            </select>
          </label>
          <button type="submit" className="premium-button" disabled={busy || !email.trim()} style={{ alignSelf: "end" }}>
            <UserPlus size={16} /> Add to team
          </button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          They need to register and verify their email on the site first. Crew see only the check-in console.
        </p>
      </form>

      {message && (
        <p className="demo-message" role="status" style={message.ok ? undefined : { borderLeftColor: "#ba4444", color: "#a03434" }}>
          {message.text}
        </p>
      )}

      <div className="table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>MEMBER</th>
              <th>ROLE</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {team.map((m) => {
              const isMe = myEmail?.toLowerCase() === m.email.toLowerCase();
              return (
                <tr key={m.user_id}>
                  <td>
                    <strong>{m.full_name ?? m.email.split("@")[0]}</strong>
                    {isMe && <span className="small muted"> (you)</span>}
                    <div className="small muted">{m.email}</div>
                  </td>
                  <td>
                    <span className={`badge ${m.role === "admin" ? "review" : "closed"}`} style={{ textTransform: "uppercase" }}>
                      {m.role}
                    </span>
                    <div className="small muted">{ROLE_HELP[m.role]}</div>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {m.role === "crew" ? (
                      <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} disabled={busy} onClick={() => setRoleFor(m.email, "admin")}>
                        Make admin
                      </button>
                    ) : (
                      <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} disabled={busy} onClick={() => setRoleFor(m.email, "crew")}>
                        Make crew
                      </button>
                    )}{" "}
                    ·{" "}
                    <button
                      type="button"
                      className="text-button"
                      style={{ color: "#a03434", marginLeft: 0 }}
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Remove staff access for ${m.email}?`)) setRoleFor(m.email, "customer");
                      }}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
