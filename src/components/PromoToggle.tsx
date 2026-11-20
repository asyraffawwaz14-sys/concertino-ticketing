"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import {createClient} from "@/lib/supabase/client";
// Deactivating a code stops new redemptions; existing orders and their seats are untouched.
export default function PromoToggle({id,active}:{id:string;active:boolean}){const router=useRouter();const [busy,setBusy]=useState(false);async function toggle(){setBusy(true);await createClient().from("promo_codes").update({active:!active}).eq("id",id);setBusy(false);router.refresh()}return <button type="button" className="text-button" style={{color:active?"#a03434":"#1f6e47",marginLeft:0}} disabled={busy} onClick={toggle}>{active?"Deactivate":"Activate"}</button>}
