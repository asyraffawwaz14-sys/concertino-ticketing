"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import {createClient} from "@/lib/supabase/client";
// One-tap check-in on the /scan page (crew who opened the QR with the phone camera).
export default function CheckInButton({token}:{token:string}){const router=useRouter();const [busy,setBusy]=useState(false);const [error,setError]=useState("");async function go(){setBusy(true);setError("");const {error}=await createClient().rpc("check_in_ticket",{p_token:token});setBusy(false);if(error){setError("Check-in failed. Try again.");return}router.refresh()}return <div style={{display:"grid",gap:8,justifyItems:"center",marginTop:12}}><button type="button" className="premium-button" style={{fontSize:16,padding:"18px 34px"}} disabled={busy} onClick={go}>{busy?"Checking in…":"Check in guest"}</button>{error&&<span className="small" style={{color:"#a03434"}}>{error}</span>}</div>}
