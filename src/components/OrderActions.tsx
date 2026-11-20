"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const ERRORS: Record<string, string> = {
  order_not_cancellable: "Only paid orders can be cancelled. Use Reject for pending ones.",
  order_not_found: "This order no longer exists.",
  not_admin: "Admins only.",
};

function errorText(message: string, fallback: string) {
  const code = Object.keys(ERRORS).find((k) => message.includes(k));
  return code ? ERRORS[code] : fallback;
}

// Cancel keeps the order on record (tickets voided, seats back on sale); Delete is for test orders.
export default function OrderActions({ orderId, code, canCancel }: { orderId: string; code: string; canCancel: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");

  async function run(fn: string, args: Record<string, unknown>, fail: string) {
    setBusy(true);
    setMessage("");
    const { error } = await createClient().rpc(fn, args);
    setBusy(false);
    if (error) {
      setMessage(errorText(error.message, fail));
      return;
    }
    setCancelling(false);
    router.refresh();
  }

  function remove() {
    const typed = window.prompt(
      `Delete ${code} permanently?\n\nFor test orders only: the order and its e-tickets are erased and the seats freed. This can't be undone.\n\nType the order code to confirm:`
    );
    if (typed === null) return;
    if (typed.trim().toUpperCase() !== code) {
      setMessage("Code didn't match. Nothing was deleted.");
      return;
    }
    run("admin_delete_order", { p_order_id: orderId }, "Couldn't delete this order.");
  }

  if (cancelling) {
    return (
      <div style={{ display: "grid", gap: 8, minWidth: 220 }}>
        <input
          className="field"
          placeholder="Reason, e.g. refunded (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          style={{ maxWidth: "none" }}
        />
        <div className="flex" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn"
            style={{ background: "#ba4444", color: "#fff" }}
            disabled={busy}
            onClick={() => run("admin_cancel_order", { p_order_id: orderId, p_note: note }, "Couldn't cancel this order.")}
          >
            Confirm cancel
          </button>
          <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} onClick={() => setCancelling(false)}>
            Back
          </button>
        </div>
        <span className="small muted">Tickets stop working at the door and the seats go back on sale.</span>
        {message && <span className="small" style={{ color: "#a03434" }}>{message}</span>}
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 6, justifyItems: "start" }}>
      <div className="flex" style={{ gap: 12 }}>
        {canCancel && (
          <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} disabled={busy} onClick={() => setCancelling(true)}>
            Cancel order
          </button>
        )}
        <button type="button" className="text-button" style={{ color: "#a03434", marginLeft: 0 }} disabled={busy} onClick={remove}>
          Delete (test)
        </button>
      </div>
      {message && <span className="small" style={{ color: "#a03434" }}>{message}</span>}
    </div>
  );
}
