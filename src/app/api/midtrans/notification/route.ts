import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyTickets } from "@/lib/notify";
import { publicOrigin } from "@/lib/origin";
import {
  getTransactionStatus,
  paymentsConfigured,
  toOrderStatus,
  verifySignature,
  type MidtransNotification,
} from "@/lib/midtrans";

// Midtrans HTTP notification endpoint. Set it in the Midtrans dashboard:
// Settings → Payment → Notification URL → https://<domain>/api/midtrans/notification
export async function POST(request: NextRequest) {
  if (!paymentsConfigured()) {
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as MidtransNotification | null;
  if (!body || !verifySignature(body)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  // Trust Midtrans' own record over the notification payload.
  let status: MidtransNotification;
  try {
    status = await getTransactionStatus(body.order_id);
  } catch (e) {
    console.error("midtrans status", body.order_id, e);
    // 5xx makes Midtrans retry later.
    return NextResponse.json({ error: "status lookup failed" }, { status: 502 });
  }

  const next = toOrderStatus(status);
  if (!next) {
    return NextResponse.json({ ok: true, ignored: status.transaction_status });
  }

  const admin = createAdminClient()!;

  const { data: order } = await admin.from("orders").select("id, total").eq("code", body.order_id).maybeSingle();
  if (!order) {
    // Not ours (e.g. a Midtrans dashboard test). Acknowledge so Midtrans stops retrying.
    return NextResponse.json({ ok: true, ignored: "unknown order" });
  }
  if (next === "paid" && Math.round(Number(status.gross_amount)) !== order.total) {
    console.error("midtrans amount mismatch", body.order_id, status.gross_amount, order.total);
    return NextResponse.json({ error: "amount mismatch" }, { status: 400 });
  }

  const { data: result, error } = await admin.rpc("finalize_order", {
    p_code: body.order_id,
    p_status: next,
    p_payment_type: status.payment_type ?? null,
  });

  if (error) {
    console.error("finalize_order", body.order_id, error);
    return NextResponse.json({ error: "finalize failed" }, { status: 500 });
  }

  if (result === "paid") await notifyTickets(admin, order.id, publicOrigin(request));
  return NextResponse.json({ ok: true, status: result });
}
