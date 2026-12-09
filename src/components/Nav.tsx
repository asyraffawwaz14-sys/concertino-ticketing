import NavClient from "@/components/NavClient";
import { eventImageUrl, getSiteSettings } from "@/lib/data";

// Server wrapper so the logo is in the first paint (no flash of the text brand).
export default async function Nav() {
  const site = await getSiteSettings();
  return <NavClient logoUrl={eventImageUrl(site.logo_path)} />;
}
