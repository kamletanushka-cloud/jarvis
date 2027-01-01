import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "J.A.R.V.I.S. — Iron Man AI by Tanushka Kamle",
  description:
    "J.A.R.V.I.S. is an Iron Man-inspired AI assistant powered by Google Gemini, built with Next.js by Tanushka Kamle. Cinema, beauty and code protocols included.",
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