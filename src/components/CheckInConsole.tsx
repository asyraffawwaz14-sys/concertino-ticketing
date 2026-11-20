"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import QrScanner from "@/components/QrScanner";
import { RESULT_LOOK, extractToken, jakartaTime, type CheckInResult } from "@/lib/checkin";

export default function CheckInConsole({ eventId, showLabel, isAdmin }: { eventId: string; showLabel: string; isAdmin: boolean }) {
  const router = useRouter();
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState("");
  const [error, setError] = useState("");

  async function check(raw: string) {
    const token = extractToken(raw);
    setError("");
    if (!token) {
      setResult({ result: "invalid", ticket_id: null, checked_in_at: null, seat: null, tier: null, tier_color: null, guest: null, invitation: null, show: null });
      return;
    }
    setBusy(true);
    const { data, error } = await createClient().rpc("check_in_ticket", { p_token: token, p_event_id: eventId });
    setBusy(false);
    if (error) {
      setError(error.message.includes("not_staff") ? "Only crew and admins can check tickets in." : "Check-in failed. Try again.");
      return;
    }
    setResult(data as CheckInResult);
    // Short vibration as feedback on phones that support it.
    navigator.vibrate?.((data as CheckInResult).result === "checked_in" ? 80 : [60, 60, 60]);
    router.refresh();
  }

  async function undo(ticketId: string) {
    setBusy(true);
    await createClient().rpc("undo_check_in", { p_ticket_id: ticketId });
    setBusy(false);
    setResult(null);
    router.refresh();
  }

  const look = result ? RESULT_LOOK[result.result] : null;

  return (
    <div className="checkin-console">
      <QrScanner onDetect={check} paused={busy} />

      {result && look && (
        <div className={`checkin-result tone-${look.tone}`} role="status" aria-live="assertive">
          <strong className="checkin-title">{look.title}</strong>
          {result.seat && (
            <p className="checkin-seat">
              <i className="dot" style={{ background: result.tier_color ?? "#999" }} />
              Seat {result.seat} · {result.tier}
            </p>
          )}
          {result.guest && <p>{result.guest}{result.invitation ? " · Invitation" : ""}</p>}
          {result.result === "wrong_event" && <p>This ticket is for <strong>{result.show}</strong>, not {showLabel}.</p>}
          {result.result === "already_used" && result.checked_in_at && <p>First checked in at {jakartaTime(result.checked_in_at)} WIB.</p>}
          {result.result === "invalid" && <p>Unknown code. Send the guest to the ticketing desk.</p>}
          <div className="flex" style={{ gap: 10, justifyContent: "center" }}>
            <button type="button" className="btn btn-outline" style={{ color: "#2c1821" }} onClick={() => setResult(null)}>
              Next guest
            </button>
            {isAdmin && result.result === "checked_in" && result.ticket_id && (
              <button type="button" className="text-button" style={{ color: "#a03434", marginLeft: 0 }} disabled={busy} onClick={() => undo(result.ticket_id!)}>
                Undo check-in
              </button>
            )}
          </div>
        </div>
      )}

      <form
        className="promo-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim()) check(manual);
          setManual("");
        }}
      >
        <input
          className="field"
          style={{ flex: 1, maxWidth: "none", textTransform: "none", letterSpacing: 0 }}
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder="Or paste the ticket link / code"
          autoComplete="off"
        />
        <button type="submit" className="btn btn-outline" style={{ color: "#743b42" }} disabled={busy || !manual.trim()}>
          Check
        </button>
      </form>
      {error && <p className="small" style={{ color: "#a03434" }}>{error}</p>}
    </div>
  );
}
