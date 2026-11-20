import {redirect} from "next/navigation";
import CheckinDemo from "@/components/CheckinDemo";
import {getCurrentRole} from "@/lib/data";
export default async function Checkin(){const role=await getCurrentRole();if(!role)redirect("/login?next=/check-in");if(role!=="admin"&&role!=="crew")redirect("/account?denied=check-in");return <CheckinDemo/>}
