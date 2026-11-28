"use client";

import Link from "next/link";
import dynamic from "next/dynamic";

const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false }
);

export default function Header() {
  return (
    <header className="border-b border-stone-200 bg-white/80 backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="text-2xl font-black tracking-tight text-stone-900">Pacto</span>
          <span className="hidden text-sm text-stone-500 sm:inline">acuerdos que se cobran solos</span>
        </Link>
        <nav className="flex items-center gap-3">
          <Link
            href="/nuevo"
            className="rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700"
          >
            Nuevo pacto
          </Link>
          <WalletMultiButton style={{ height: 40, borderRadius: 9999, fontSize: 14 }} />
        </nav>
      </div>
    </header>
  );
}
