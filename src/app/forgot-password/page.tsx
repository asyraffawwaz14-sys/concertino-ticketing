"use client";

import { useState } from "react";
import Link from "next/link";
import Nav from "@/components/NavClient";
import { ArrowRight, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function ForgotPassword() {
  const supabase = createClient();

  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;

    setLoading(true);
    setMessage("");

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        { redirectTo: `${window.location.origin}/auth/confirm?next=/reset-password` }
      );

      if (error) {
        setMessage(error.message);
        return;
      }

      // Same message whether or not the address exists, so accounts can't be probed.
      setSent(true);
      setMessage(
        "If an account exists for that email, a reset link is on its way."
      );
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
            A fresh
            <br />
            <em>overture.</em>
          </h1>

          <p>We&apos;ll help you back into your account.</p>
          <span className="auth-aside-mark">𝄞</span>
        </div>

        <section className="auth-panel">
          <span className="section-kicker">FORGOT PASSWORD</span>
          <h2>Reset password</h2>

          <p>
            Remembered it? <Link href="/login">Sign in</Link>
          </p>

          <form onSubmit={handleSubmit}>
            <label htmlFor="email">Email address</label>

            <div className="input-wrap">
              <Mail size={18} />
              <input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="premium-button full-button"
              disabled={loading || sent}
            >
              {loading ? "Sending..." : sent ? "Link sent" : "Send reset link"}
              <ArrowRight size={18} />
            </button>

            {message && (
              <p className="demo-message" role="status" aria-live="polite">
                {message}
              </p>
            )}
          </form>
        </section>
      </main>
    </>
  );
}
