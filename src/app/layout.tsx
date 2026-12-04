import type { Metadata, Viewport } from "next";
import { Inter, Hind_Siliguri } from "next/font/google";
import { Toaster } from "sonner";
import { LanguageProvider } from "@/i18n/LanguageProvider";
import { getServerLang } from "@/i18n/server";
import { getDict } from "@/i18n";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const bangla = Hind_Siliguri({
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-bangla",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getServerLang());
  return {
    title: t.meta.title,
    description: t.meta.description,
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
    openGraph: {
      title: t.meta.title,
      description: t.meta.description,
      type: "website",
      images: [{ url: "/logo.png", width: 256, height: 256, alt: t.meta.title }],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f3d2e",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getServerLang();
  return (
    <html lang={lang} className={`${inter.variable} ${bangla.variable}`}>
      <body className="min-h-screen antialiased">
        <LanguageProvider initialLang={lang}>
          {children}
          <Toaster position="top-center" richColors closeButton={false} duration={1800} />
        </LanguageProvider>
      </body>
    </html>
  );
}
