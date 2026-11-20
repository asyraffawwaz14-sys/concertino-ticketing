"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Status = "draft" | "published" | "cancelled";

export type EventFormValues = {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  date: string;
  time: string;
  doorsTime: string;
  timeTba: boolean;
  venueId: string;
  maxSeats: number;
  status: Status;
};

// "2026-12-19" + "19:30" in Jakarta time → ISO timestamp.
const toIso = (date: string, time: string) => (date ? new Date(`${date}T${time || "00:00"}:00+07:00`).toISOString() : null);

const ERRORS: Record<string, string> = {
  unpriced_tiers: "Set a price for every paid category before publishing.",
};

export default function EventForm({ initial, venues }: { initial: EventFormValues; venues: { id: string; name: string; city: string }[] }) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const set = <K extends keyof EventFormValues>(key: K, value: EventFormValues[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function save(nextStatus?: Status) {
    setBusy(true);
    setMessage(null);
    const status = nextStatus ?? form.status;
    const { error } = await createClient()
      .from("events")
      .update({
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        description: form.description.trim() || null,
        starts_at: toIso(form.date, form.timeTba ? "12:00" : form.time),
        doors_open_at: form.timeTba || !form.doorsTime ? null : toIso(form.date, form.doorsTime),
        time_tba: form.timeTba,
        venue_id: form.venueId || null,
        max_seats_per_order: form.maxSeats,
        status,
      })
      .eq("id", form.id);
    setBusy(false);

    if (error) {
      const code = Object.keys(ERRORS).find((k) => error.message.includes(k));
      setMessage({ ok: false, text: code ? ERRORS[code] : "Couldn't save the event." });
      return;
    }
    set("status", status);
    setMessage({
      ok: true,
      text: status === "published" ? "Published — the show is now on sale." : status === "draft" ? "Saved as draft." : "Saved. The show is marked cancelled.",
    });
    router.refresh();
  }

  return (
    <form
      className="settings-form"
      style={{ maxWidth: "none" }}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label>
        Title
        <input required value={form.title} onChange={(e) => set("title", e.target.value)} />
      </label>
      <label>
        Subtitle (e.g. Matinee performance)
        <input value={form.subtitle} onChange={(e) => set("subtitle", e.target.value)} />
      </label>
      <label>
        Description
        <textarea rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} />
      </label>
      <div className="promo-row">
        <label style={{ flex: 1 }}>
          Date
          <input type="date" required value={form.date} onChange={(e) => set("date", e.target.value)} />
        </label>
        <label style={{ flex: 1 }}>
          Starts (WIB)
          <input type="time" value={form.time} disabled={form.timeTba} onChange={(e) => set("time", e.target.value)} />
        </label>
        <label style={{ flex: 1 }}>
          Doors open (WIB)
          <input type="time" value={form.doorsTime} disabled={form.timeTba} onChange={(e) => set("doorsTime", e.target.value)} />
        </label>
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 400 }}>
        <input type="checkbox" checked={form.timeTba} onChange={(e) => set("timeTba", e.target.checked)} />
        Time to be announced (show the date only)
      </label>
      <div className="promo-row">
        <label style={{ flex: 2 }}>
          Venue
          <select value={form.venueId} onChange={(e) => set("venueId", e.target.value)}>
            <option value="">To be announced</option>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}, {v.city}
              </option>
            ))}
          </select>
        </label>
        <label style={{ flex: 1 }}>
          Max seats per buyer
          <input type="number" min={1} max={20} value={form.maxSeats} onChange={(e) => set("maxSeats", Number(e.target.value) || 1)} />
        </label>
      </div>

      <div className="flex" style={{ gap: 10 }}>
        <button type="submit" className="premium-button" disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </button>
        {form.status !== "published" && (
          <button type="button" className="btn btn-gold" disabled={busy} onClick={() => save("published")}>
            Save & publish
          </button>
        )}
        {form.status === "published" && (
          <button type="button" className="btn btn-outline" style={{ color: "#743b42" }} disabled={busy} onClick={() => save("draft")}>
            Unpublish (back to draft)
          </button>
        )}
        {form.status !== "cancelled" && (
          <button
            type="button"
            className="text-button"
            style={{ color: "#a03434", marginLeft: "auto" }}
            disabled={busy}
            onClick={() => {
              if (window.confirm("Mark this show as cancelled? It will stop selling; existing tickets stay valid until you handle refunds.")) save("cancelled");
            }}
          >
            Cancel show
          </button>
        )}
      </div>
      {message && (
        <p className="demo-message" role="status" style={message.ok ? undefined : { borderLeftColor: "#ba4444", color: "#a03434" }}>
          {message.text}
        </p>
      )}
    </form>
  );
}
