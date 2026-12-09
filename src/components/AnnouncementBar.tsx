import Link from "next/link";
import { announcementVisible, getSiteSettings } from "@/lib/data";

// Thin strip above every page, turned on and edited in /admin/site.
export default async function AnnouncementBar() {
  const site = await getSiteSettings();
  if (!announcementVisible(site)) return null;
  const link = site.announcement_link;
  return (
    <div className="announcement-bar" role="region" aria-label="Announcement">
      <div className="shell">
        {link ? (
          link.startsWith("/") ? (
            <Link href={link}>{site.announcement_text} →</Link>
          ) : (
            <a href={link} target="_blank" rel="noopener noreferrer">{site.announcement_text} →</a>
          )
        ) : (
          <span>{site.announcement_text}</span>
        )}
      </div>
    </div>
  );
}
