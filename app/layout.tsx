import type { Metadata, Viewport } from "next";
import "./globals.css";

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#070b1a",
};

export const metadata: Metadata = {
  title: "Nova — Cosmic AI Chatbot by Tanushka Kamle",
  description:
    "Nova is a friendly AI chatbot powered by Google Gemini, built with Next.js by Tanushka Kamle. Movie, beauty and code modes included.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}