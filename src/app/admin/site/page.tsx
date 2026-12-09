import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import SiteSettingsForm from "@/components/SiteSettingsForm";
import { getCurrentRole, getSiteSettings, jakartaParts } from "@/lib/data";
import { ArrowLeft, ArrowUpRight } from "lucide-react";

export const metadata = { title: "Homepage & announcement | Concertino Jakarta" };

export default async function AdminSite() {
  const role = await getCurrentRole();
  if (!role) redirect("/login?next=/admin/site");
  if (role !== "admin") redirect("/account?denied=admin");
  const site = await getSiteSettings();
  const ends = jakartaParts(site.announcement_ends_at);

  return (
    <>
      <Nav />
      <main className="shell section">
        <Link href="/admin" className="text-link" style={{ color: "#743b42" }}>
          <ArrowLeft size={16} /> Admin
        </Link>
        <div className="flex" style={{ justifyContent: "space-between", marginTop: 18 }}>
          <div>
            <div className="eyebrow">WEBSITE</div>
            <h2 style={{ marginBottom: 4 }}>Homepage & announcement</h2>
            <p className="muted" style={{ margin: 0 }}>Changes show on the live site as soon as you save.</p>
          </div>
          <Link href="/" className="text-link" style={{ color: "#743b42" }}>
            View homepage <ArrowUpRight size={15} />
          </Link>
        </div>
        <SiteSettingsForm initial={site} endDate={ends.date} endTime={ends.time} />
      </main>
    </>
  );
}
