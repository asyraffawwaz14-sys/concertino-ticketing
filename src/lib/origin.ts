import type { NextRequest } from "next/server";

// Behind Hostinger's proxy `request.url` holds the internal bind address
// (e.g. https://0.0.0.0:3000), so derive the public origin from forwarded headers.
export function publicOrigin(request: NextRequest) {
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return new URL(request.url).origin;

  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ??
    new URL(request.url).protocol.replace(":", "");

  return `${proto}://${host.split(",")[0].trim()}`;
}

// Same as publicOrigin, for server components (no request object, only headers()).
export async function serverOrigin() {
  const { headers } = await import("next/headers");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim() ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host.split(",")[0].trim()}`;
}
