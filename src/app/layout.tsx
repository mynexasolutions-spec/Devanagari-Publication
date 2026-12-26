import type { Metadata } from "next";
import "./fonts/fonts.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "देवनागरी Books - India's Trusted Publication for Competitive Exams",
  description:
    "High-quality books for MPPSC, Judiciary, Civil Judge, Hindi Grammar, Essay Writing and Law — prepared by experienced educators.",
  keywords: [
    "Devanagari Books",
    "MPPSC Books",
    "Judiciary Exam Books",
    "Civil Judge Books",
    "Hindi Grammar",
    "Indian Polity",
    "IPC Books",
    "Competitive Exam Books",
  ],
  icons: {
    icon: "/favicon.ico",
    apple: "/devanagari_logo.jpeg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="hi"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col font-sans bg-[#FBFBFC] text-[#1D2129]">
        {children}
      </body>
    </html>
  );
}
