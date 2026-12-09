import type { Metadata } from "next";
import AnnouncementBar from "@/components/AnnouncementBar";
import "./globals.css";
export const metadata: Metadata = {title:"Concertino Jakarta | Ticketing",description:"Discover and reserve your concert experience"};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><AnnouncementBar/>{children}</body></html>}
