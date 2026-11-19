import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { publicOrigin } from "@/lib/origin";

const OTP_TYPES: EmailOtpType[] = [
  "signup",
  "email",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
];

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = publicOrigin(request);

  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const next = searchParams.get("next");

  if (!code && (!token_hash || !type || !OTP_TYPES.includes(type))) {
    return NextResponse.redirect(
      new URL("/login?error=invalid_link", origin)
    );
  }

  // Only allow same-site relative paths to avoid open redirects.
  const destination =
    next && next.startsWith("/") && !next.startsWith("//")
      ? next
      : "/account?verified=true";

  const response = NextResponse.redirect(new URL(destination, origin));

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookies) {
          cookies.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  // Supabase's default email template sends a PKCE `code`; custom templates send `token_hash`.
  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : await supabase.auth.verifyOtp({ token_hash: token_hash!, type: type! });

  if (error) {
    return NextResponse.redirect(
      new URL("/login?error=verification_failed", origin)
    );
  }

  return response;
}
