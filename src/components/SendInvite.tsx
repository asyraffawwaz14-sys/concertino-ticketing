"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Show = { id: string; label: string };

// Emails one code to one guest from Concertino Jakarta, after a preview.
export default function SendInvite({ promoId, code, label, shows, sentTo }: { promoId: string; code: string; label: string; shows: Show[]; sentTo: string[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [to, setTo] = useState("");
  const [name, setName] = useState(label);
  const [note, setNote] = useState("");
  const [eventId, setEventId] = useState(shows[0]?.id ?? "");
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function post(isPreview: boolean) {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/admin/promos/${promoId}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to, name, message: note, eventId, preview: isPreview }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok || !data) {
      setError(data?.error ?? "Couldn't reach the server. Check whether the email arrived before trying again.");
      return;
    }
    if (isPreview) {
      setPreview(data);
      return;
    }
    setDone(`Sent to ${to}.`);
    setPreview(null);
    setTo("");
    router.refresh();
  }

  if (shows.length === 0) return null;
  const again = sentTo.includes(to.trim().toLowerCase());

  return (
    <>
      <button
        type="button"
        className="text-button"
        style={{ color: "#743b42", marginLeft: 0 }}
        onClick={() => {
          setDone("");
          setError("");
          setPreview(null);
          dialog.current?.showModal();
        }}
      >
        Send by email
      </button>
      <dialog ref={dialog} className="invite-dialog" aria-label={`Send code ${code} by email`}>
        <h3 className="serif" style={{ fontSize: 24, margin: 0 }}>Send {code}</h3>
        {preview ? (
          <>
            <p className="small" style={{ margin: 0 }}>
              To <strong>{to}</strong>
              <br />
              Subject <strong>{preview.subject}</strong>
            </p>
            <iframe title="Email preview" sandbox="" srcDoc={preview.html} />
            {again && <p className="small" style={{ color: "#a03434", margin: 0 }}>This code was already sent to this address.</p>}
            <div className="flex" style={{ gap: 12 }}>
              <button type="button" className="btn btn-gold" disabled={busy} onClick={() => post(false)}>
                {busy ? "Sending…" : "Send email"}
              </button>
              <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} disabled={busy} onClick={() => setPreview(null)}>
                Back
              </button>
            </div>
          </>
        ) : (
          <form
            className="settings-form"
            onSubmit={(e) => {
              e.preventDefault();
              setDone("");
              post(true);
            }}
          >
            <label>
              Guest email
              <input type="email" required maxLength={254} value={to} onChange={(e) => setTo(e.target.value)} placeholder="guest@example.com" autoComplete="off" />
            </label>
            <label>
              Guest name
              <input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
            </label>
            {shows.length > 1 && (
              <label>
                Show
                <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
                  {shows.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Personal message (optional)
              <textarea rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Shown at the top of the email" />
            </label>
            <div className="flex" style={{ gap: 12 }}>
              <button type="submit" className="btn btn-gold" disabled={busy}>{busy ? "Loading…" : "Preview email"}</button>
              <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} onClick={() => dialog.current?.close()}>
                Close
              </button>
            </div>
          </form>
        )}
        {done && <p className="small" role="status" style={{ color: "#1f6e47", margin: 0 }}>{done}</p>}
        {error && <p className="small" role="alert" style={{ color: "#a03434", margin: 0 }}>{error}</p>}
      </dialog>
    </>
  );
}
