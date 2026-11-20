"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { PaymentSettings } from "@/lib/data";

export default function PaymentSettingsForm({ initial, qrisPreview }: { initial: PaymentSettings; qrisPreview: string | null }) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [qris, setQris] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const set = <K extends keyof PaymentSettings>(key: K, value: PaymentSettings[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    const supabase = createClient();

    let qrisPath = form.qris_path;
    if (qris) {
      const ext = qris.name.split(".").pop()?.toLowerCase() || "png";
      qrisPath = `qris-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("payment-assets").upload(qrisPath, qris, { contentType: qris.type });
      if (error) {
        setMessage("QRIS upload failed. Use a PNG, JPG or WEBP under 2 MB.");
        setBusy(false);
        return;
      }
    }

    const { error } = await supabase
      .from("payment_settings")
      .update({
        mode: form.mode,
        manual_window_minutes: form.manual_window_minutes,
        bank_name: form.bank_name?.trim() || null,
        account_number: form.account_number?.replace(/\s+/g, "") || null,
        account_holder: form.account_holder?.trim() || null,
        instructions: form.instructions?.trim() || null,
        qris_path: qrisPath,
      })
      .eq("id", true);

    setBusy(false);
    if (error) {
      setMessage("Couldn't save the settings.");
      return;
    }
    setQris(null);
    setMessage("Saved.");
    router.refresh();
  }

  return (
    <form className="settings-form" onSubmit={save}>
      <label>
        Payment method for new orders
        <select value={form.mode} onChange={(e) => set("mode", e.target.value as PaymentSettings["mode"])}>
          <option value="manual">Manual transfer (bank / QRIS, confirmed by admin)</option>
          <option value="midtrans">Midtrans (automatic; needs keys in Hostinger)</option>
        </select>
      </label>
      <label>
        Time to pay before seats are released (minutes)
        <input
          type="number"
          min={15}
          max={1440}
          value={form.manual_window_minutes}
          onChange={(e) => set("manual_window_minutes", Number(e.target.value) || 60)}
        />
        <span className="small muted" style={{ fontWeight: 400 }}>After the buyer uploads a proof, seats stay reserved for 48 hours.</span>
      </label>
      <label>
        Bank
        <input value={form.bank_name ?? ""} onChange={(e) => set("bank_name", e.target.value)} placeholder="e.g. BCA" />
      </label>
      <label>
        Account number
        <input inputMode="numeric" value={form.account_number ?? ""} onChange={(e) => set("account_number", e.target.value)} />
      </label>
      <label>
        Account holder name
        <input value={form.account_holder ?? ""} onChange={(e) => set("account_holder", e.target.value)} />
      </label>
      <label>
        QRIS image
        {qrisPreview && !qris && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qrisPreview} alt="Current QRIS" style={{ width: 160, border: "1px solid #e6d7c7", borderRadius: 8 }} />
        )}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setQris(e.target.files?.[0] ?? null)} />
      </label>
      <label>
        Extra instructions for buyers (optional)
        <textarea rows={3} value={form.instructions ?? ""} onChange={(e) => set("instructions", e.target.value)} />
      </label>
      <button type="submit" className="premium-button" disabled={busy}>{busy ? "Saving…" : "Save payment settings"}</button>
      {message && <p className="demo-message" role="status">{message}</p>}
    </form>
  );
}
