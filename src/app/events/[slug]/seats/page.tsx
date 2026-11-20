import Link from "next/link";
import {notFound} from "next/navigation";
import Nav from "@/components/Nav";
import SeatMap from "@/components/SeatMap";
import {getEventBySlug,getSeatMap,formatEventDate} from "@/lib/data";
import {ArrowLeft} from "lucide-react";
export default async function EventSeats({params}:{params:Promise<{slug:string}>}){const {slug}=await params;const event=await getEventBySlug(slug);if(!event)notFound();const seats=await getSeatMap(event.id);return <><Nav/><main className="shell section"><Link href={`/events/${event.slug}`} className="text-link" style={{color:"#743b42"}}><ArrowLeft size={16}/> {event.title}</Link><div className="eyebrow" style={{marginTop:24}}>SEAT RESERVATION</div><h2>Choose your seats</h2><p className="muted">{formatEventDate(event.starts_at)} · {event.venue?.name??"Venue to be announced"}</p>{seats.length?<SeatMap seats={seats} tiers={event.ticket_tiers} maxSeats={event.max_seats_per_order}/>:<div className="notice">The seat map for this event will be available soon.</div>}</main></>}
