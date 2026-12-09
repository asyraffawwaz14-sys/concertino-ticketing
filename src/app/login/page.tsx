
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Nav from "@/components/NavClient";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Mail,
  LockKeyhole,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function Login() {
  const router = useRouter();
  const supabase = createClient();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [next, setNext] = useState("/account");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = params.get("next");
    if (target && target.startsWith("/") && !target.startsWith("//")) {
      setNext(target);
    }

    const error = params.get("error");
    if (error === "invalid_link") {
      setMessage("That link is invalid. Please request a new one.");
    } else if (error === "verification_failed") {
      setMessage("Verification failed or the link has expired.");
    }
  }, []);

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setMessage(error.message);
        return;
      }

      router.replace(next);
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
          <span className="section-kicker">WELCOME BACK</span>

          <h1>
            Let the music
            <br />
            <em>find you.</em>
          </h1>

          <p>Your concert journey, all in one place.</p>
          <span className="auth-aside-mark">𝄞</span>
        </div>

        <section className="auth-panel">
          <span className="section-kicker">YOUR ACCOUNT</span>
          <h2>Sign in</h2>

          <p>
            New to Concertino?{" "}
            <Link href="/register">Create an account</Link>
          </p>

          <form onSubmit={handleLogin}>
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

            <label htmlFor="password">Password</label>

            <div className="input-wrap">
              <LockKeyhole size={18} />

              <input
                id="password"
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />

              <button
                type="button"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? (
                  <EyeOff size={18} />
                ) : (
                  <Eye size={18} />
                )}
              </button>
            </div>

            <Link href="/forgot-password" className="small" style={{ alignSelf: "flex-end", color: "#8c4a4e", textDecoration: "underline" }}>
              Forgot password?
            </Link>

            <button
              type="submit"
              className="premium-button full-button"
              disabled={loading}
            >
              {loading ? "Signing in..." : "Continue"}
              <ArrowRight size={18} />
            </button>

            {message && (
              <p className="demo-message" role="alert">
                {message}
              </p>
            )}
          </form>

          <p className="auth-note">
            Secure authentication powered by Supabase.
          </p>
        </section>
      </main>
    </>
  );
}
