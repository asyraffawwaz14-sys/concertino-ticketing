import { createHash, timingSafeEqual } from "node:crypto";

// Server-only Midtrans helpers. Docs: https://docs.midtrans.com/reference/snap-api
const isProduction = process.env.MIDTRANS_IS_PRODUCTION === "true";
const SNAP_URL = isProduction
  ? "https://app.midtrans.com/snap/v1/transactions"
  : "https://app.sandbox.midtrans.com/snap/v1/transactions";
const API_URL = isProduction ? "https://api.midtrans.com/v2" : "https://api.sandbox.midtrans.com/v2";

export const PAYMENT_WINDOW_MINUTES = 15;

function serverKey() {
  const key = process.env.MIDTRANS_SERVER_KEY;
  if (!key) throw new Error("MIDTRANS_SERVER_KEY is not set");
  return key;
}

export function paymentsConfigured() {
  return Boolean(process.env.MIDTRANS_SERVER_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function authHeader() {
  return `Basic ${Buffer.from(`${serverKey()}:`).toString("base64")}`;
}

export type SnapItem = { id: string; price: number; quantity: number; name: string };

// "2026-11-20 19:05:00 +0700": the format Midtrans expects for expiry.start_time.
function jakartaTimestamp(iso: string) {
  const d = new Date(new Date(iso).getTime() + 7 * 60 * 60 * 1000);
  return `${d.toISOString().slice(0, 19).replace("T", " ")} +0700`;
}

export async function createSnapTransaction(input: {
  orderCode: string;
  total: number;
  items: SnapItem[];
  customer: { email: string; name: string };
  createdAt: string;
  finishUrl: string;
}) {
  const res = await fetch(SNAP_URL, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: authHeader() },
    body: JSON.stringify({
      transaction_details: { order_id: input.orderCode, gross_amount: input.total },
      item_details: input.items.map((i) => ({ ...i, name: i.name.slice(0, 50) })),
      customer_details: { first_name: input.customer.name.slice(0, 50), email: input.customer.email },
      // Matches the seat lock in create_order, so a payment can't succeed after the seats are freed.
      expiry: { start_time: jakartaTimestamp(input.createdAt), unit: "minute", duration: PAYMENT_WINDOW_MINUTES },
      callbacks: { finish: input.finishUrl },
    }),
    cache: "no-store",
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.redirect_url) {
    throw new Error(`Midtrans ${res.status}: ${JSON.stringify(body.error_messages ?? body)}`);
  }
  return { token: body.token as string, redirectUrl: body.redirect_url as string };
}

export type MidtransNotification = {
  order_id: string;
  status_code: string;
  gross_amount: string;
  signature_key: string;
  transaction_status: string;
  fraud_status?: string;
  payment_type?: string;
};

// signature_key = SHA512(order_id + status_code + gross_amount + server key)
export function verifySignature(n: MidtransNotification) {
  if (!n.order_id || !n.status_code || !n.gross_amount || !n.signature_key) return false;
  const expected = createHash("sha512").update(n.order_id + n.status_code + n.gross_amount + serverKey()).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(n.signature_key);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Re-read the transaction from Midtrans rather than trusting the notification body alone.
export async function getTransactionStatus(orderCode: string): Promise<MidtransNotification> {
  const res = await fetch(`${API_URL}/${encodeURIComponent(orderCode)}/status`, {
    headers: { Accept: "application/json", Authorization: authHeader() },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Midtrans status ${res.status}`);
  return res.json();
}

export type FinalStatus = "paid" | "expired" | "cancelled" | "failed";

// null means "nothing to do yet" (still pending, under fraud review, or a refund we don't handle here).
export function toOrderStatus(n: Pick<MidtransNotification, "transaction_status" | "fraud_status">): FinalStatus | null {
  switch (n.transaction_status) {
    case "settlement":
      return "paid";
    case "capture":
      return n.fraud_status === "accept" ? "paid" : null;
    case "expire":
      return "expired";
    case "cancel":
      return "cancelled";
    case "deny":
    case "failure":
      return "failed";
    default:
      return null;
  }
}
