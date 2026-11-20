"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileImage, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = ["image/png", "image/jpeg", "image/webp", "application/pdf"];

export default function ProofUpload({ orderId, replace }: { orderId: string; replace?: boolean }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) {
      setMessage("Choose your transfer screenshot or PDF first.");
      return;
    }
    if (!ACCEPT.includes(file.type)) {
      setMessage("Please upload a PNG, JPG, WEBP or PDF.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage("That file is larger than 5 MB.");
      return;
    }

    setBusy(true);
    setMessage("");
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setMessage("Please sign in again.");
      setBusy(false);
      return;
    }

    // Storage policies only allow uploads under the caller's own folder.
    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const path = `${user.id}/${orderId}-${Date.now()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from("payment-proofs")
      .upload(path, file, { contentType: file.type });
    if (uploadError) {
      setMessage("Upload failed. Please try again.");
      setBusy(false);
      return;
    }

    // The server records the proof and sends the "we're verifying" emails.
    const res = await fetch(`/api/orders/${orderId}/proof`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(body.error ?? "We couldn't save your proof. Please try again.");
      setBusy(false);
      return;
    }

    setBusy(false);
    setFile(null);
    setMessage("Proof sent. We've emailed you a confirmation and will verify your payment shortly.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="proof-upload">
      <span className="small" style={{ fontWeight: 700 }}>
        {replace ? "Upload a different proof" : "1. Choose your transfer screenshot or PDF"}
      </span>
      {/* The native file input is visually hidden; the label acts as a large, obvious button. */}
      <label htmlFor="proof" className={`file-pick ${file ? "chosen" : ""}`}>
        <FileImage size={18} />
        <span>{file ? file.name : "Choose file"}</span>
        {file && <span className="small muted">{(file.size / 1024 / 1024).toFixed(1)} MB · tap to change</span>}
      </label>
      <input
        id="proof"
        type="file"
        className="visually-hidden"
        accept={ACCEPT.join(",")}
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          setMessage("");
        }}
      />
      {!replace && <span className="small" style={{ fontWeight: 700 }}>2. Send it to us</span>}
      <button type="submit" className="premium-button" disabled={busy}>
        {busy ? "Uploading…" : "Send proof"} <Upload size={16} />
      </button>
      {message && <p className="demo-message" role="alert">{message}</p>}
    </form>
  );
}
