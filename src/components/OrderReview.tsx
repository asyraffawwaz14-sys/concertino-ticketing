"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";

export default function OrderReview({ orderId, code }: { orderId: string; code: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");

  async function review(approve: boolean) {
    setBusy(true);
    setMessage("");
    // The server route reviews the order and emails the buyer (e-tickets or rejection).
    const res = await fetch(`/api/admin/orders/${orderId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approve, note }),
    });
    const body = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
    if (!res.ok) {
      setMessage(body.error ?? "Couldn't update this order.");
      setBusy(false);
      return;
    }
    const data = body.status;
    if (approve && data === "conflict") {
      setMessage(`${code}: a seat was no longer available. Order marked for refund.`);
    }
    setRejecting(false);
    setBusy(false);
    router.refresh();
  }

  if (rejecting) {
    return (
      <div style={{ display: "grid", gap: 8, minWidth: 220 }}>
        <input
          className="field"
          placeholder="Reason shown to the buyer (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          style={{ maxWidth: "none" }}
        />
        <div className="flex" style={{ gap: 8 }}>
          <button type="button" className="btn" style={{ background: "#ba4444", color: "#fff" }} disabled={busy} onClick={() => review(false)}>
            Confirm reject
          </button>
          <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} onClick={() => setRejecting(false)}>
            Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div className="flex" style={{ gap: 8 }}>
        <button type="button" className="btn btn-gold" disabled={busy} onClick={() => review(true)}>
          <Check size={14} /> Confirm paid
        </button>
        <button type="button" className="btn btn-outline" style={{ color: "#743b42" }} disabled={busy} onClick={() => setRejecting(true)}>
          <X size={14} /> Reject
        </button>
      </div>
      {message && <span className="small" style={{ color: "#a03434" }}>{message}</span>}
    </div>
  );
}
