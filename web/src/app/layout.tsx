import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Providers from "@/components/Providers";
import Header from "@/components/Header";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Pacto: acuerdos que se cobran solos",
  description:
    "Escrow en Solana con una condición en lenguaje natural. Un agente la verifica en la web con Firecrawl y libera el pago. La IA verifica, Solana paga.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-stone-50 text-stone-900">
        <Providers>
          <Header />
          <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">{children}</main>
          <footer className="py-6 text-center text-xs text-stone-400">
            Solana devnet · La IA verifica, Solana paga
          </footer>
        </Providers>
      </body>
    </html>
  );
}
