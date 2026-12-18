import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Source_Code_Pro, Wix_Madefor_Display } from "next/font/google";
import "./globals.css";

const wix = Wix_Madefor_Display({ variable: "--font-wix", subsets: ["latin"], weight: ["600", "700"] });
const instrument = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin"] });
const sourceCode = Source_Code_Pro({ variable: "--font-source-code", subsets: ["latin"], weight: ["500"] });

export const metadata: Metadata = {
  title: "KRD IMPORTACIONES S.A.C. — Sistema de Gestión",
  description: "Sistema integral de gestión empresarial de KRD IMPORTACIONES S.A.C.",
  icons: { icon: "/logo-mark.png" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// Aplica el tema guardado antes de pintar para evitar parpadeo.
const temaInicial = `try{var t=localStorage.getItem('krd-tema');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className={`${wix.variable} ${instrument.variable} ${sourceCode.variable} h-full`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: temaInicial }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
