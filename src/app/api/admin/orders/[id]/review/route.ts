import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { notifyRejected, notifyTickets } from "@/lib/notify";
import { publicOrigin } from "@/lib/origin";

// Admin approves or rejects a manual transfer, then emails the buyer their e-tickets or the rejection.
// review_order itself checks that the caller is an admin.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { approve, note } = (await request.json().catch(() => ({}))) as { approve?: boolean; note?: string | null };

  const supabase = await createClient();
  const { data: status, error } = await supabase.rpc("review_order", {
    p_order_id: id,
    p_approve: Boolean(approve),
    p_note: approve ? null : note ?? null,
  });
  if (error) {
    return NextResponse.json(
      { error: error.message.includes("not_admin") ? "Admins only." : "Couldn't update this order." },
      { status: error.message.includes("not_admin") ? 403 : 400 }
    );
  }

  const origin = publicOrigin(request);
  if (status === "paid") await notifyTickets(supabase, id, origin);
  if (status === "failed") await notifyRejected(supabase, id, origin);
  return NextResponse.json({ status });
}
