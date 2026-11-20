import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { notifyProofReceived } from "@/lib/notify";
import { publicOrigin } from "@/lib/origin";

// Records an uploaded transfer proof (already stored in payment-proofs/<user id>/…) and emails the buyer
// and the admin team. Runs as the signed-in buyer, so RLS and submit_payment_proof's own checks apply.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { path } = (await request.json().catch(() => ({}))) as { path?: string };
  if (!path) return NextResponse.json({ error: "Missing file." }, { status: 400 });

  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_payment_proof", { p_order_id: id, p_path: path });
  if (error) {
    const message = error.message.includes("order_not_payable")
      ? "This order can no longer be paid. Please choose your seats again."
      : "We couldn't save your proof. Please try again.";
    return NextResponse.json({ error: message }, { status: 409 });
  }

  await notifyProofReceived(supabase, id, publicOrigin(request));
  return NextResponse.json({ ok: true });
}
