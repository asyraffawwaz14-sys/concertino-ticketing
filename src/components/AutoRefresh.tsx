"use client";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
// Re-renders the server page on an interval, e.g. while waiting for a payment notification.
export default function AutoRefresh({everyMs=5000}:{everyMs?:number}){const router=useRouter();useEffect(()=>{const t=setInterval(()=>router.refresh(),everyMs);return ()=>clearInterval(t)},[router,everyMs]);return null}
