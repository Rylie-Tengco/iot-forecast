import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Humidity Monitor Dashboard",
  description: "Plain humidity dashboard built with Next.js and Tailwind CSS.",
  icons: {
    icon: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
