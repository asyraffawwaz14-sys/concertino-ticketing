import {redirect} from "next/navigation";
import AdminDemo from "@/components/AdminDemo";
import {getCurrentRole} from "@/lib/data";
export default async function Admin(){const role=await getCurrentRole();if(!role)redirect("/login?next=/admin");if(role!=="admin")redirect("/account?denied=admin");return <AdminDemo/>}
