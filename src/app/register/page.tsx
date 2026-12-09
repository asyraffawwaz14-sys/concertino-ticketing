
"use client";

import { useState } from "react";
import Link from "next/link";
import Nav from "@/components/NavClient";
import {
  ArrowRight,
  Eye,
  EyeOff,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function Register() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const supabase = createClient();

  async function handleRegister(
    e: React.FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (loading) return;

    setLoading(true);
    setMessage("");
    setSuccess(false);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            full_name: name.trim(),
          },
          emailRedirectTo: `${window.location.origin}/auth/confirm`,
        },
      });

      if (error) {
        setMessage(error.message);
        return;
      }

      if (data.session) {
        setSuccess(true);
        setMessage(
          "Account created successfully! You can now access your account."
        );
      } else {
        setSuccess(true);
        setMessage(
          "Registration received! Please check your email to verify your account."
        );
      }

    } catch {
      setMessage(
        "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Nav />

      <main className="auth-page">
        <div className="auth-aside">
          <span className="section-kicker">
            JOIN THE EXPERIENCE
          </span>

          <h1>
            Your next chapter
            <br />
            <em>starts here.</em>
          </h1>

          <p>
            Be part of Concertino Jakarta&apos;s
            growing community.
          </p>

          <span className="auth-aside-mark">𝄞</span>
        </div>

        <section className="auth-panel">
          <span className="section-kicker">
            BECOME A MEMBER
          </span>

          <h2>Create account</h2>

          <p>
            Already registered?{" "}
            <Link href="/login">Sign in</Link>
          </p>

          <form onSubmit={handleRegister}>
            <label htmlFor="name">
              Full name
            </label>

            <div className="input-wrap">
              <input
                id="name"
                type="text"
                placeholder="Your full name"
                autoComplete="name"
                required
                minLength={2}
                maxLength={100}
                value={name}
                onChange={(e) =>
                  setName(e.target.value)
                }
              />
            </div>

            <label htmlFor="email">
              Email address
            </label>

            <div className="input-wrap">
              <input
                id="email"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                required
                value={email}
                onChange={(e) =>
                  setEmail(e.target.value)
                }
              />
            </div>

            <label htmlFor="password">
              Create password
            </label>

            <div className="input-wrap">
              <input
                id="password"
                type={visible ? "text" : "password"}
                minLength={8}
                placeholder="Minimum 8 characters"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) =>
                  setPassword(e.target.value)
                }
              />

              <button
                type="button"
                aria-label={
                  visible
                    ? "Hide password"
                    : "Show password"
                }
                onClick={() =>
                  setVisible(!visible)
                }
              >
                {visible ? (
                  <EyeOff size={18} />
                ) : (
                  <Eye size={18} />
                )}
              </button>
            </div>

            <button
              type="submit"
              className="premium-button full-button"
              disabled={loading || success}
            >
              {loading
                ? "Creating account..."
                : success
                ? "Registration submitted"
                : "Create account"}

              <ArrowRight size={18} />
            </button>

            {message && (
              <p
                className="demo-message"
                role="status"
                aria-live="polite"
                style={{
                  color: success
                    ? "#2d8a57"
                    : "#b84242",
                }}
              >
                {message}
              </p>
            )}
          </form>

          <p className="auth-note">
            Your concert journey starts here.
          </p>
        </section>
      </main>
    </>
  );
}
