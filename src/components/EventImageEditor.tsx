"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const BUCKET = "event-images";
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

const publicUrl = (path: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;

// One poster per show, used on the homepage card and the event page.
export default function EventImageEditor({ eventId, slug, imagePath }: { eventId: string; slug: string; imagePath: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [preview, setPreview] = useState<string | null>(imagePath ? publicUrl(imagePath) : null);

  async function upload(file: File) {
    if (!TYPES.includes(file.type)) return setMessage({ ok: false, text: "Use a JPG, PNG or WEBP image." });
    if (file.size > MAX_BYTES) return setMessage({ ok: false, text: "The image must be under 5 MB." });

    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    // A new name each time, so browsers and the CDN never show a stale cached poster.
    const path = `${slug}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type });
    if (upErr) {
      setBusy(false);
      return setMessage({ ok: false, text: "Upload failed. Please try again." });
    }
    const { error } = await supabase.from("events").update({ image_path: path }).eq("id", eventId);
    if (error) {
      await supabase.storage.from(BUCKET).remove([path]);
      setBusy(false);
      return setMessage({ ok: false, text: "Couldn't save the image to this show." });
    }
    if (imagePath) await supabase.storage.from(BUCKET).remove([imagePath]);
    setPreview(publicUrl(path));
    setBusy(false);
    setMessage({ ok: true, text: "Image saved. It now shows on the homepage and the event page." });
    router.refresh();
  }

  async function remove() {
    if (!imagePath || !window.confirm("Remove this show's image?")) return;
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const { error } = await supabase.from("events").update({ image_path: null }).eq("id", eventId);
    if (error) {
      setBusy(false);
      return setMessage({ ok: false, text: "Couldn't remove the image." });
    }
    await supabase.storage.from(BUCKET).remove([imagePath]);
    setPreview(null);
    setBusy(false);
    setMessage({ ok: true, text: "Image removed." });
    router.refresh();
  }

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p className="small muted" style={{ margin: 0 }}>
        Landscape works best, e.g. 1600 × 900 px (16:9). JPG, PNG or WEBP up to 5 MB. The homepage card crops to fit, so keep text away from the edges.
      </p>
      <div className="event-image-preview">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Current show image" />
        ) : (
          <span className="small muted">No image yet. The card shows the default design.</span>
        )}
      </div>
      <div className="flex" style={{ gap: 12 }}>
        <label className={`btn btn-gold${busy ? " is-disabled" : ""}`} style={{ cursor: busy ? "wait" : "pointer" }}>
          <ImagePlus size={15} /> {busy ? "Uploading…" : preview ? "Replace image" : "Upload image"}
          <input
            type="file"
            accept={TYPES.join(",")}
            disabled={busy}
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) upload(file);
            }}
          />
        </label>
        {imagePath && (
          <button type="button" className="text-button" style={{ color: "#a03434", marginLeft: 0 }} disabled={busy} onClick={remove}>
            <Trash2 size={14} /> Remove
          </button>
        )}
      </div>
      {message && (
        <p className="demo-message" role="status" style={message.ok ? undefined : { borderLeftColor: "#ba4444", color: "#a03434" }}>
          {message.text}
        </p>
      )}
    </div>
  );
}
