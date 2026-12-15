"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Seat = { id: string; label: string; name: string };

// Lets the buyer put each ticket in a guest's name after checkout.
export default function GuestNames({ orderId, seats }: { orderId: string; seats: Seat[] }) {
  const router = useRouter();
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(seats.map((s) => [s.id, s.name])));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const { data, error } = await createClient().rpc("set_ticket_names", { p_order_id: orderId, p_names: names });
    setBusy(false);
    if (error) setMessage({ ok: false, text: "Couldn't save the names. Please try again." });
    else if (data < seats.length) setMessage({ ok: true, text: "Saved, except for guests who have already arrived." });
    else setMessage({ ok: true, text: "Names saved." });
    router.refresh();
  }

  return (
    <form className="guest-names" onSubmit={save}>
      <p className="small muted" style={{ margin: 0 }}>Our crew uses these names at the entrance. You can change them until the guest arrives.</p>
      {seats.map((s) => (
        <label key={s.id}>
          <span>Seat {s.label}</span>
          <input
            className="field"
            required
            value={names[s.id]}
            onChange={(e) => {
              setNames((n) => ({ ...n, [s.id]: e.target.value }));
              setMessage(null);
            }}
            placeholder="Guest name"
            maxLength={120}
            autoComplete="off"
          />
        </label>
      ))}
      <div className="flex" style={{ gap: 12 }}>
        <button type="submit" className="btn btn-gold" disabled={busy}>{busy ? "Saving…" : "Save names"}</button>
        {message && <span className="small" role="status" style={{ color: message.ok ? "#1f6e47" : "#a03434" }}>{message.text}</span>}
      </div>
    </form>
  );
}
