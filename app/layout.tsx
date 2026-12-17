import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SWRegister } from "@/components/SWRegister";

export const metadata: Metadata = {
  title: "Mais Cuidados · Prontuário da família",
  description: "Consultas, exames e documentos de quem você cuida, compartilhados com a família.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Mais Cuidados", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#237566",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh">
        <SWRegister />
        {children}
      </body>
    </html>
  );
}
