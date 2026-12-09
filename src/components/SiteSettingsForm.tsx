"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { SiteSettings } from "@/lib/data";

const BUCKET = "event-images";
const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];
const publicUrl = (path: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;

type Text = Omit<SiteSettings, "logo_path" | "announcement_on" | "announcement_ends_at" | "announcement_link"> & { announcement_link: string };

const FIELDS: { key: keyof Text; label: string; hint?: string; long?: boolean }[] = [
  { key: "hero_kicker", label: "Hero: small line above the title" },
  { key: "hero_title", label: "Hero: title", hint: "Press Enter for a new line. Put *stars* around words to show them in gold italics.", long: true },
  { key: "hero_text", label: "Hero: paragraph", long: true },
  { key: "hero_button", label: "Hero: button text" },
  { key: "ticker_text", label: "Moving strip", hint: "Separate phrases with ✦" },
  { key: "discover_kicker", label: "Shows section: small line" },
  { key: "discover_title", label: "Shows section: title", hint: "*stars* for gold italics." },
  { key: "discover_text", label: "Shows section: text" },
  { key: "footer_text", label: "Footer text" },
];

function Message({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return (
    <p className="demo-message" role="status" style={m.ok ? undefined : { borderLeftColor: "#ba4444", color: "#a03434" }}>
      {m.text}
    </p>
  );
}

export default function SiteSettingsForm({ initial, endDate, endTime }: { initial: SiteSettings; endDate: string; endTime: string }) {
  const router = useRouter();
  const [text, setText] = useState<Text>({ ...initial, announcement_link: initial.announcement_link ?? "" });
  const [annOn, setAnnOn] = useState(initial.announcement_on);
  const [annEnd, setAnnEnd] = useState({ date: endDate, time: endTime || "23:59" });
  const [logo, setLogo] = useState(initial.logo_path);
  const [busy, setBusy] = useState<"" | "text" | "ann" | "logo">("");
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string } | null>>({});
  const set = (k: keyof Text, v: string) => setText((t) => ({ ...t, [k]: v }));

  async function save(section: "text" | "ann") {
    setMsg((m) => ({ ...m, [section]: null }));
    let patch: Record<string, unknown>;
    if (section === "text") {
      const empty = FIELDS.find((f) => !text[f.key].trim());
      if (empty) return setMsg((m) => ({ ...m, text: { ok: false, text: `"${empty.label}" can't be empty.` } }));
      patch = Object.fromEntries(FIELDS.map((f) => [f.key, text[f.key].trim()]));
    } else {
      const link = text.announcement_link.trim();
      if (annOn && !text.announcement_text.trim()) return setMsg((m) => ({ ...m, ann: { ok: false, text: "Write the announcement first." } }));
      if (link && !/^(\/|https?:\/\/)/.test(link))
        return setMsg((m) => ({ ...m, ann: { ok: false, text: "The link must start with / (a page on this site) or https://." } }));
      patch = {
        announcement_on: annOn,
        announcement_text: text.announcement_text.trim(),
        announcement_link: link || null,
        announcement_ends_at: annEnd.date ? new Date(`${annEnd.date}T${annEnd.time || "23:59"}:00+07:00`).toISOString() : null,
      };
    }
    setBusy(section);
    const { error } = await createClient().from("site_settings").update(patch).eq("id", 1);
    setBusy("");
    setMsg((m) => ({ ...m, [section]: error ? { ok: false, text: "Couldn't save. Please try again." } : { ok: true, text: "Saved. The live site is updated." } }));
    if (!error) router.refresh();
  }

  async function uploadLogo(file: File) {
    if (!TYPES.includes(file.type)) return setMsg((m) => ({ ...m, logo: { ok: false, text: "Use a PNG (transparent works best), JPG or WEBP." } }));
    if (file.size > MAX_BYTES) return setMsg((m) => ({ ...m, logo: { ok: false, text: "The logo must be under 2 MB." } }));
    setBusy("logo");
    const supabase = createClient();
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `site-logo-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type });
    if (upErr) {
      setBusy("");
      return setMsg((m) => ({ ...m, logo: { ok: false, text: "Upload failed. Please try again." } }));
    }
    const { error } = await supabase.from("site_settings").update({ logo_path: path }).eq("id", 1);
    if (error) {
      await supabase.storage.from(BUCKET).remove([path]);
      setBusy("");
      return setMsg((m) => ({ ...m, logo: { ok: false, text: "Couldn't save the logo." } }));
    }
    if (logo) await supabase.storage.from(BUCKET).remove([logo]);
    setLogo(path);
    setBusy("");
    setMsg((m) => ({ ...m, logo: { ok: true, text: "Logo saved. It now shows in the top bar of every page." } }));
    router.refresh();
  }

  async function removeLogo() {
    if (!logo || !window.confirm("Remove the logo and go back to the text name?")) return;
    setBusy("logo");
    const supabase = createClient();
    const { error } = await supabase.from("site_settings").update({ logo_path: null }).eq("id", 1);
    if (!error) await supabase.storage.from(BUCKET).remove([logo]);
    setBusy("");
    if (error) return setMsg((m) => ({ ...m, logo: { ok: false, text: "Couldn't remove the logo." } }));
    setLogo(null);
    setMsg((m) => ({ ...m, logo: { ok: true, text: "Logo removed." } }));
    router.refresh();
  }

  const ended = initial.announcement_on && initial.announcement_ends_at && Date.parse(initial.announcement_ends_at) <= Date.now();

  return (
    <>
      <section className="panel" style={{ marginTop: 24 }}>
        <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Announcement bar</h3>
        <div className="site-form">
          <p className="small muted" style={{ margin: 0 }}>
            A gold strip at the top of every page, e.g. &quot;Early bird 20% ends 12 December!&quot;. Status:{" "}
            <strong>{!initial.announcement_on ? "Off" : ended ? "Ended (hidden)" : "Showing"}</strong>
          </p>
          <label className="flex" style={{ display: "flex", gap: 8, fontWeight: 700 }}>
            <input type="checkbox" checked={annOn} onChange={(e) => setAnnOn(e.target.checked)} /> Show the announcement
          </label>
          <label>
            Text
            <input className="field" maxLength={160} value={text.announcement_text} onChange={(e) => set("announcement_text", e.target.value)} placeholder="Early bird 20% off every category until 12 December" />
          </label>
          <label>
            Link (optional)
            <input className="field" value={text.announcement_link} onChange={(e) => set("announcement_link", e.target.value)} placeholder="/events/december-2026-evening" />
            <span className="muted" style={{ fontWeight: 400 }}>A page on this site starts with /, another website with https://</span>
          </label>
          <label>
            Hide automatically after (WIB, optional)
            <span className="flex" style={{ gap: 6 }}>
              <input className="field" type="date" value={annEnd.date} onChange={(e) => setAnnEnd((a) => ({ ...a, date: e.target.value }))} style={{ maxWidth: 180 }} />
              <input className="field" type="time" value={annEnd.time} onChange={(e) => setAnnEnd((a) => ({ ...a, time: e.target.value }))} style={{ maxWidth: 120 }} />
            </span>
          </label>
          {text.announcement_text.trim() && (
            <div className="announcement-bar" style={{ borderRadius: 6 }}>
              {text.announcement_text}
              {text.announcement_link.trim() ? " →" : ""}
            </div>
          )}
          <div>
            <button type="button" className="premium-button" disabled={busy !== ""} onClick={() => save("ann")}>
              {busy === "ann" ? "Saving…" : "Save announcement"}
            </button>
          </div>
          <Message m={msg.ann ?? null} />
        </div>
      </section>

      <section className="panel" style={{ marginTop: 24 }}>
        <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Logo</h3>
        <div className="site-form">
          <p className="small muted" style={{ margin: 0 }}>
            Replaces the &quot;CONCERTINO JAKARTA&quot; text in the top bar. A light-coloured PNG with a transparent background works best on the dark bar. Up
            to 2 MB; it shows at most 46 px tall.
          </p>
          <div className="logo-preview">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={publicUrl(logo)} alt="Current logo" />
            ) : (
              <span className="brand">
                CONCERTINO<small>JAKARTA</small>
              </span>
            )}
          </div>
          <div className="flex" style={{ gap: 12 }}>
            <label className={`btn btn-gold${busy ? " is-disabled" : ""}`} style={{ cursor: busy ? "wait" : "pointer", display: "inline-flex", fontSize: 13 }}>
              <ImagePlus size={15} /> {busy === "logo" ? "Uploading…" : logo ? "Replace logo" : "Upload logo"}
              <input
                type="file"
                accept={TYPES.join(",")}
                disabled={busy !== ""}
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) uploadLogo(file);
                }}
              />
            </label>
            {logo && (
              <button type="button" className="text-button" style={{ color: "#a03434", marginLeft: 0 }} disabled={busy !== ""} onClick={removeLogo}>
                <Trash2 size={14} /> Remove
              </button>
            )}
          </div>
          <Message m={msg.logo ?? null} />
        </div>
      </section>

      <section className="panel" style={{ marginTop: 24 }}>
        <h3 className="serif" style={{ fontSize: 24, marginTop: 0 }}>Homepage text</h3>
        <div className="site-form">
          {FIELDS.map((f) => (
            <label key={f.key}>
              {f.label}
              {f.long ? (
                <textarea className="field" value={text[f.key]} onChange={(e) => set(f.key, e.target.value)} />
              ) : (
                <input className="field" value={text[f.key]} onChange={(e) => set(f.key, e.target.value)} />
              )}
              {f.hint && <span className="muted" style={{ fontWeight: 400 }}>{f.hint}</span>}
            </label>
          ))}
          <div>
            <button type="button" className="premium-button" disabled={busy !== ""} onClick={() => save("text")}>
              {busy === "text" ? "Saving…" : "Save homepage text"}
            </button>
          </div>
          <Message m={msg.text ?? null} />
        </div>
      </section>
    </>
  );
}
