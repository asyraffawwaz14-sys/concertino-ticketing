"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function OrderReview({ orderId, code }: { orderId: string; code: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");

  async function review(approve: boolean) {
    setBusy(true);
    setMessage("");
    const supabase = createClient();
    const { data, error } = await supabase.rpc("review_order", {
      p_order_id: orderId,
      p_approve: approve,
      p_note: approve ? null : note,
    });
    if (error) {
      setMessage(error.message.includes("not_admin") ? "Admins only." : "Couldn't update this order.");
      setBusy(false);
      return;
    }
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
