import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ad Studio — Local Creative Draft & Export Engine",
  description:
    "Ingest brand kits, deconstruct winning ads, and export layered PSD + SVG creative drafts.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
