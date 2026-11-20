import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSnapTransaction, paymentsConfigured } from "@/lib/midtrans";
import { publicOrigin } from "@/lib/origin";
import { holdErrorMessage } from "@/lib/seats";

type Order = {
  id: string;
  code: string;
  total: number;
  created_at: string;
  payment_url: string | null;
  payment_method: "manual" | "midtrans";
};

type Item = {
  price: number;
  seat: { row_label: string; seat_number: number };
  tier: { name: string };
};

export async function POST(request: NextRequest) {
  const { eventId } = (await request.json().catch(() => ({}))) as { eventId?: string };
  if (!eventId) {
    return NextResponse.json({ error: "Missing event." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in to check out." }, { status: 401 });
  }

  const { data: settings } = await supabase.from("payment_settings").select("mode").single();
  if (settings?.mode === "midtrans" && !paymentsConfigured()) {
    return NextResponse.json({ error: "Payments are not configured yet." }, { status: 503 });
  }

  const { data: order, error } = await supabase.rpc("create_order", { p_event_id: eventId }).single<Order>();
  if (error || !order) {
    const message = error?.message.includes("no_held_seats")
      ? "Your seat hold has expired. Please choose your seats again."
      : holdErrorMessage(error?.message ?? "");
    return NextResponse.json({ error: message }, { status: 409 });
  }

  // Manual transfer: the order page shows the bank details, QRIS and proof upload.
  if (order.payment_method === "manual") {
    return NextResponse.json({ code: order.code, url: `/orders/${order.code}` });
  }

  // Retrying checkout reuses the payment page Midtrans already issued for this order.
  if (order.payment_url) {
    return NextResponse.json({ code: order.code, url: order.payment_url });
  }

  const [{ data: items }, { data: event }] = await Promise.all([
    supabase
      .from("order_items")
      .select("price, seat:seats(row_label, seat_number), tier:ticket_tiers(name)")
      .eq("order_id", order.id),
    supabase.from("events").select("title").eq("id", eventId).single(),
  ]);

  const origin = publicOrigin(request);
  const name = (user.user_metadata?.full_name as string | undefined)?.trim() || user.email!.split("@")[0];

  try {
    const snap = await createSnapTransaction({
      orderCode: order.code,
      total: order.total,
      createdAt: order.created_at,
      customer: { email: user.email!, name },
      finishUrl: `${origin}/orders/${order.code}`,
      items: ((items ?? []) as unknown as Item[]).map((i) => ({
        id: `${i.seat.row_label}${i.seat.seat_number}`,
        price: i.price,
        quantity: 1,
        name: `${event?.title ?? "Concertino"} · ${i.tier.name} ${i.seat.row_label}${i.seat.seat_number}`,
      })),
    });

    const admin = createAdminClient()!;
    await admin
      .from("orders")
      .update({ payment_token: snap.token, payment_url: snap.redirectUrl })
      .eq("id", order.id)
      .is("payment_url", null);

    return NextResponse.json({ code: order.code, url: snap.redirectUrl });
  } catch (e) {
    console.error("checkout", order.code, e);
    return NextResponse.json(
      { error: "We couldn't reach the payment provider. Please try again in a moment.", code: order.code },
      { status: 502 }
    );
  }
}
