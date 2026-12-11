"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Shuffle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PROMO_CATEGORY_LABEL } from "@/lib/seats";

type Category = keyof typeof PROMO_CATEGORY_LABEL;
type Kind = "free" | "percent" | "fixed";

// Readable but hard to guess: prefix + 6 chars without look-alikes (0/O, 1/I).
function generateCode(prefix: string) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const tail = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `${prefix}-${tail}`;
}

const PREFIX: Record<Category, string> = { invitation: "INV", kol: "KOL", sponsor: "SPN", media: "MED", promo: "PRM" };

export default function PromoForm({ eventId }: { eventId: string | null }) {
  const router = useRouter();
  const [category, setCategory] = useState<Category>("kol");
  const [kind, setKind] = useState<Kind>("free");
  const [code, setCode] = useState(() => generateCode("KOL"));
  const [label, setLabel] = useState("");
  const [value, setValue] = useState(0);
  const [maxUses, setMaxUses] = useState<number | "">(1);
  const [maxSeats, setMaxSeats] = useState<number | "">(2);
  const [validUntil, setValidUntil] = useState("");
  const [onePerUser, setOnePerUser] = useState(true);
  const [includesVvip, setIncludesVvip] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function pickCategory(next: Category) {
    setCategory(next);
    setCode(generateCode(PREFIX[next]));
    // Invitations default to free seats; promos to a percentage discount.
    if (next === "promo") {
      setKind("percent");
      setValue(10);
      setMaxUses("");
      setMaxSeats("");
    } else {
      setKind("free");
      setValue(0);
      setMaxUses(1);
      setMaxSeats(2);
    }
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error } = await supabase.from("promo_codes").insert({
      code: code.trim().toUpperCase(),
      label: label.trim(),
      category,
      kind,
      value: kind === "free" ? 0 : value,
      event_id: eventId,
      max_uses: maxUses === "" ? null : maxUses,
      max_seats_per_order: maxSeats === "" ? null : maxSeats,
      one_per_user: onePerUser,
      includes_vvip: kind === "free" && includesVvip,
      valid_until: validUntil ? new Date(`${validUntil}T23:59:59+07:00`).toISOString() : null,
      notes: notes.trim() || null,
      created_by: user?.id ?? null,
    });
    setBusy(false);
    if (error) {
      setMessage(
        error.code === "23505"
          ? "That code already exists. Generate another one."
          : error.code === "23514"
            ? "Check the values: codes use A–Z, 0–9 and dashes (3–32 characters); percentages are 1–100."
            : "Couldn't create the code."
      );
      return;
    }
    setMessage(`Created ${code}. Use “Send by email” in the list below to send it to ${label || "the guest"}.`);
    setLabel("");
    setNotes("");
    setCode(generateCode(PREFIX[category]));
    router.refresh();
  }

  return (
    <form className="settings-form" onSubmit={save}>
      <label>
        Type
        <select value={category} onChange={(e) => pickCategory(e.target.value as Category)}>
          {Object.entries(PROMO_CATEGORY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        {category === "kol" && (
          <span className="muted" style={{ fontWeight: 400 }}>KOL codes don&apos;t combine with other offers (early bird, group, buy X get Y free).</span>
        )}
      </label>
      <label>
        Who is it for?
        <input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. @username (KOL), Media partner X" />
      </label>
      <label>
        Code
        <div className="promo-row">
          <input
            required
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ""))}
            maxLength={32}
            style={{ flex: 1, letterSpacing: ".06em" }}
          />
          <button type="button" className="btn btn-outline" style={{ color: "#743b42" }} onClick={() => setCode(generateCode(PREFIX[category]))}>
            <Shuffle size={14} /> New
          </button>
        </div>
      </label>
      <label>
        Benefit
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          <option value="free">Free seats (invitation)</option>
          <option value="percent">Percentage off</option>
          <option value="fixed">Fixed amount off (Rp)</option>
        </select>
      </label>
      {kind !== "free" && (
        <label>
          {kind === "percent" ? "Percent off (1–100)" : "Amount off (Rp)"}
          <input type="number" min={1} max={kind === "percent" ? 100 : undefined} required value={value} onChange={(e) => setValue(Number(e.target.value))} />
        </label>
      )}
      <div className="promo-row">
        <label style={{ flex: 1 }}>
          Max uses (blank = unlimited)
          <input type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value ? Number(e.target.value) : "")} />
        </label>
        <label style={{ flex: 1 }}>
          Seats per use (blank = up to 6)
          <input type="number" min={1} max={20} value={maxSeats} onChange={(e) => setMaxSeats(e.target.value ? Number(e.target.value) : "")} />
        </label>
      </div>
      <label>
        Valid until (optional)
        <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
      </label>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 400 }}>
        <input type="checkbox" checked={onePerUser} onChange={(e) => setOnePerUser(e.target.checked)} />
        One use per account
      </label>
      {kind === "free" && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 400 }}>
          <input type="checkbox" checked={includesVvip} onChange={(e) => setIncludesVvip(e.target.checked)} />
          Can claim VVIP invitation seats
        </label>
      )}
      <label>
        Internal notes (optional)
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Instagram collab, contact via WhatsApp" />
      </label>
      <button type="submit" className="premium-button" disabled={busy}>{busy ? "Creating…" : "Create code"}</button>
      {message && <p className="demo-message" role="status">{message}</p>}
    </form>
  );
}
