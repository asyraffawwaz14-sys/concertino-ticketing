import {redirect} from "next/navigation";
import {getPublishedEvents} from "@/lib/data";
// Old links pointed at a single demo seat map; send them to the next published event.
export default async function Seats(){const [next]=await getPublishedEvents();redirect(next?`/events/${next.slug}/seats`:"/")}
