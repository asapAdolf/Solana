"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import type { PublicKey } from "@solana/web3.js";
import { ETIQUETAS, estadoDe, formatoUsdc, getProgram, type CuentaPacto } from "@/lib/pacto";

export default function Inicio() {
  const { connection } = useConnection();
  const program = useMemo(() => getProgram(connection), [connection]);
  const [pactos, setPactos] = useState<{ publicKey: PublicKey; account: CuentaPacto }[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let vivo = true;
    const cargar = () =>
      program.account.pact
        .all()
        .then((ps) => vivo && setPactos(ps.sort((a, b) => b.account.createdAt.cmp(a.account.createdAt))))
        .catch((e) => vivo && setError(String(e?.message ?? e)));
    cargar();
    const t = setInterval(cargar, 10_000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [program]);

  return (
    <div className="space-y-10">
      <section className="space-y-4 pt-4">
        <h1 className="text-4xl font-black leading-tight sm:text-5xl">
          Págale a alguien <span className="text-emerald-600">cuando algo pase</span>.
        </h1>
        <p className="max-w-2xl text-lg text-stone-600">
          Escribe la condición en español sobre cualquier página pública: &ldquo;cuando se mergee el PR&rdquo;,
          &ldquo;cuando la app aparezca en la tienda&rdquo;. El dinero queda en un escrow en Solana. Un agente
          revisa la página con Firecrawl y, si se cumple, libera el pago. Si no, te lo regresa.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <span className="rounded-full bg-white px-3 py-1 shadow-sm">🔍 La IA verifica</span>
          <span className="rounded-full bg-white px-3 py-1 shadow-sm">🔒 Solana paga</span>
          <span className="rounded-full bg-white px-3 py-1 shadow-sm">🎙️ Créalo hablando</span>
        </div>
        <Link
          href="/nuevo"
          className="inline-block rounded-full bg-emerald-600 px-6 py-3 font-semibold text-white hover:bg-emerald-500"
        >
          Crear un pacto
        </Link>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Pactos recientes</h2>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!pactos && !error && <p className="text-stone-500">Cargando desde Solana…</p>}
        {pactos?.length === 0 && <p className="text-stone-500">Todavía no hay pactos. Crea el primero.</p>}
        <ul className="grid gap-3">
          {pactos?.map(({ publicKey, account }) => {
            const e = ETIQUETAS[estadoDe(account)];
            return (
              <li key={publicKey.toBase58()}>
                <Link
                  href={`/pacto/${publicKey.toBase58()}`}
                  className="block rounded-2xl border border-stone-200 bg-white p-4 shadow-sm transition hover:border-stone-400"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium">&ldquo;{account.condition}&rdquo;</p>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${e.clase}`}>
                      {e.texto}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-sm text-stone-500">
                    {formatoUsdc(account.amount)} USDC · {account.url}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
