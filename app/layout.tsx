import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Sans_Telugu } from "next/font/google";
import { I18nProvider, NetworkStatus } from "@/modules/platform/client";
import { SessionProvider } from "@/modules/identity/client";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const telugu = Noto_Sans_Telugu({ variable: "--font-telugu", subsets: ["telugu"], weight: ["400", "600"] });

export const metadata: Metadata = {
  title: "Projections ERP",
  description: "Monthly sales projections and master data for temples and other businesses",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${telugu.variable} h-full antialiased`}>
      <body className="h-full">
        <I18nProvider>
          <SessionProvider>
            {children}
            <NetworkStatus />
          </SessionProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
