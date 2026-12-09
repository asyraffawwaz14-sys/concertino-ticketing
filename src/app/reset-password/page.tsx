"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Nav from "@/components/NavClient";
import { ArrowRight, Eye, EyeOff, LockKeyhole } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function ResetPassword() {
  const router = useRouter();
  const supabase = createClient();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;

    if (password !== confirm) {
      setMessage("Passwords do not match.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        setMessage(error.message);
        return;
      }

      router.replace("/account?password=updated");
      router.refresh();
    } catch {
      setMessage("Unable to connect. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Nav />

      <main className="auth-page">
        <div className="auth-aside">
          <span className="section-kicker">ACCOUNT HELP</span>

          <h1>
            Back in
            <br />
            <em>tune.</em>
          </h1>

          <p>Choose a new password for your account.</p>
          <span className="auth-aside-mark">𝄞</span>
        </div>

        <section className="auth-panel">
          <span className="section-kicker">NEW PASSWORD</span>
          <h2>Set password</h2>

          <form onSubmit={handleSubmit}>
            <label htmlFor="password">New password</label>

            <div className="input-wrap">
              <LockKeyhole size={18} />
              <input
                id="password"
                type={visible ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            <label htmlFor="confirm">Confirm password</label>

            <div className="input-wrap">
              <LockKeyhole size={18} />
              <input
                id="confirm"
                type={visible ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={8}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="premium-button full-button"
              disabled={loading}
            >
              {loading ? "Saving..." : "Save password"}
              <ArrowRight size={18} />
            </button>

            {message && (
              <p className="demo-message" role="alert">
                {message}
              </p>
            )}
          </form>
        </section>
      </main>
    </>
  );
}
