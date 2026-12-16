"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Show = { id: string; label: string };

// Sends one code to one guest, after a preview: by email from Concertino Jakarta, or through the admin's own WhatsApp.
export default function SendInvite({ promoId, code, label, shows, sentTo }: { promoId: string; code: string; label: string; shows: Show[]; sentTo: string[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [via, setVia] = useState<"email" | "whatsapp">("email");
  const [to, setTo] = useState("");
  const [name, setName] = useState(label);
  const [note, setNote] = useState("");
  const [eventId, setEventId] = useState(shows[0]?.id ?? "");
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [chat, setChat] = useState<{ text: string; link: string; number: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function post(isPreview: boolean) {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/admin/promos/${promoId}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to, name, message: note, eventId, channel: via, preview: isPreview, opened: !isPreview }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok || !data) {
      setError(data?.error ?? "Couldn't reach the server. Check whether the message went out before trying again.");
      return;
    }
    if (isPreview) {
      if (via === "whatsapp") setChat(data);
      else setPreview(data);
      return;
    }
    setDone(via === "whatsapp" ? `WhatsApp opened for ${data.number}. Press send there to deliver it.` : `Sent to ${to}.`);
    setPreview(null);
    setChat(null);
    setTo("");
    router.refresh();
  }

  if (shows.length === 0) return null;
  const again = sentTo.includes(chat ? chat.number : to.trim().toLowerCase());
  const whatsapp = via === "whatsapp";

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
          setChat(null);
          dialog.current?.showModal();
        }}
      >
        Send code
      </button>
      <dialog ref={dialog} className="invite-dialog" aria-label={`Send code ${code}`}>
        <h3 className="serif" style={{ fontSize: 24, margin: 0 }}>Send {code}</h3>
        {chat ? (
          <>
            <p className="small" style={{ margin: 0 }}>
              To <strong>{chat.number}</strong>
            </p>
            <p className="small" style={{ margin: 0, padding: 14, background: "#f4efe9", whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "45vh", overflowY: "auto" }}>{chat.text}</p>
            <p className="small" style={{ margin: 0 }}>This opens WhatsApp with the message filled in. It goes out from your own number once you press send.</p>
            {again && <p className="small" style={{ color: "#a03434", margin: 0 }}>You already opened WhatsApp for this number with this code.</p>}
            <div className="flex" style={{ gap: 12 }}>
              <a className="btn btn-gold" href={chat.link} target="_blank" rel="noreferrer" onClick={() => post(false)}>
                Open WhatsApp
              </a>
              <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} onClick={() => setChat(null)}>
                Back
              </button>
            </div>
          </>
        ) : preview ? (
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
              Send by
              <select
                value={via}
                onChange={(e) => {
                  setVia(e.target.value as typeof via);
                  setTo("");
                  setError("");
                }}
              >
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </label>
            <label>
              {whatsapp ? "WhatsApp number" : "Guest email"}
              <input
                key={via}
                type={whatsapp ? "tel" : "email"}
                required
                maxLength={whatsapp ? 30 : 254}
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder={whatsapp ? "0812 3456 7890" : "guest@example.com"}
                autoComplete="off"
              />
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
              <textarea rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Shown at the top of the message" />
            </label>
            <div className="flex" style={{ gap: 12 }}>
              <button type="submit" className="btn btn-gold" disabled={busy}>{busy ? "Loading…" : whatsapp ? "Preview message" : "Preview email"}</button>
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
