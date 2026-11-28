"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { explorer } from "@/lib/config";
import {
  ETIQUETAS,
  estadoDe,
  formatoUsdc,
  getProgram,
  revisiones as obtenerRevisiones,
  urlAnuncio,
  verificarAhora,
  type CuentaPacto,
  type Estado,
  type Revision,
} from "@/lib/pacto";

const corta = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

function Llave({ k }: { k: PublicKey | string }) {
  const s = typeof k === "string" ? k : k.toBase58();
  return (
    <a className="font-mono underline decoration-stone-300" href={explorer("address", s)} target="_blank" rel="noreferrer">
      {corta(s)}
    </a>
  );
}

export default function PaginaPacto({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const direccion = useMemo(() => {
    try {
      return new PublicKey(id);
    } catch {
      return null;
    }
  }, [id]);
  const { connection } = useConnection();
  const program = useMemo(() => getProgram(connection), [connection]);

  const [cuenta, setCuenta] = useState<CuentaPacto | null>(null);
  const [revs, setRevs] = useState<Revision[]>([]);
  const [noExiste, setNoExiste] = useState(false);
  const [verificando, setVerificando] = useState(false);
  const [celebrar, setCelebrar] = useState(false);
  const estadoPrevio = useRef<Estado | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const anunciar = () => {
    audio.current?.pause();
    audio.current = new Audio(`${urlAnuncio(id)}?t=${Date.now()}`);
    audio.current.play().catch(() => {});
  };

  useEffect(() => {
    if (!direccion) return;
    let vivo = true;
    const cargar = async () => {
      const c = await program.account.pact.fetchNullable(direccion).catch(() => null);
      if (!vivo) return;
      if (!c) return setNoExiste(true);
      setCuenta(c);
      const e = estadoDe(c);
      // Si estando en la página el pacto pasa de activo a cumplido: celebrar y anunciar con voz.
      if (estadoPrevio.current === "active" && e === "released") {
        setCelebrar(true);
        anunciar();
      }
      estadoPrevio.current = e;
      setRevs(await obtenerRevisiones(id));
    };
    cargar();
    const t = setInterval(cargar, 4000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direccion, program, id]);

  if (!direccion || noExiste) return <p className="text-stone-500">No existe ese pacto.</p>;
  if (!cuenta) return <p className="text-stone-500">Cargando pacto desde Solana…</p>;

  const estado = estadoDe(cuenta);
  const etiqueta = ETIQUETAS[estado];
  const deadline = new Date(cuenta.deadline.toNumber() * 1000);
  const ultima = revs.find((r) => !r.error);
  const txFinal = revs.find((r) => r.tx)?.tx;

  return (
    <div className="space-y-6">
      <div
        className={`space-y-4 rounded-3xl border bg-white p-6 shadow-sm ${
          estado === "released" ? "border-emerald-400" : "border-stone-200"
        } ${celebrar ? "pulso-verde" : ""}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${etiqueta.clase}`}>{etiqueta.texto}</span>
          <span className="text-3xl font-black">{formatoUsdc(cuenta.amount)} USDC</span>
        </div>

        <p className="text-2xl font-bold leading-snug">&ldquo;{cuenta.condition}&rdquo;</p>
        <p className="text-sm">
          Página:{" "}
          <a className="break-all underline" href={cuenta.url} target="_blank" rel="noreferrer">
            {cuenta.url}
          </a>
        </p>

        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-stone-500">Creador</dt>
            <dd><Llave k={cuenta.creator} /></dd>
          </div>
          <div>
            <dt className="text-stone-500">Beneficiario</dt>
            <dd><Llave k={cuenta.beneficiary} /></dd>
          </div>
          <div>
            <dt className="text-stone-500">Agente</dt>
            <dd><Llave k={cuenta.agent} /></dd>
          </div>
          <div>
            <dt className="text-stone-500">Fecha límite</dt>
            <dd>{deadline.toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2">
          {estado === "active" && (
            <button
              onClick={async () => {
                setVerificando(true);
                await verificarAhora(id).catch(() => {});
                setRevs(await obtenerRevisiones(id));
                setVerificando(false);
              }}
              disabled={verificando}
              className="rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50"
            >
              {verificando ? "El agente está revisando la página…" : "🔍 Verificar ahora"}
            </button>
          )}
          <button onClick={anunciar} className="rounded-full border border-stone-300 px-4 py-2 text-sm font-semibold hover:bg-stone-100">
            🔊 Escuchar estado
          </button>
          <a
            href={explorer("address", id)}
            target="_blank"
            rel="noreferrer"
            className="rounded-full border border-stone-300 px-4 py-2 text-sm font-semibold hover:bg-stone-100"
          >
            Ver cuenta en Solana Explorer
          </a>
          {txFinal && (
            <a
              href={explorer("tx", txFinal)}
              target="_blank"
              rel="noreferrer"
              className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
            >
              Ver transacción del pago
            </a>
          )}
        </div>
      </div>

      {ultima && (
        <section className="space-y-2 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
          <h2 className="font-bold">Lo que vio el agente</h2>
          {ultima.evidencia && (
            <blockquote className="border-l-4 border-emerald-500 pl-3 italic">&ldquo;{ultima.evidencia}&rdquo;</blockquote>
          )}
          <p className="text-sm text-stone-700">{ultima.razonamiento}</p>
          {ultima.bloqueadoPorInyeccion && (
            <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
              ⚠️ La página intentó manipular al agente (prompt injection). Firecrawl lo detectó y no se liberó el pago.
            </p>
          )}
          <p className="text-xs text-stone-500">
            Confianza {Math.round(ultima.confianza * 100)}% · Revisado{" "}
            {new Date(ultima.revisadoEn).toLocaleTimeString("es-MX")}
            {ultima.hash && <> · sha256 <span className="font-mono">{ultima.hash.slice(0, 16)}…</span></>}
          </p>
          {estado === "released" && (
            <p className="text-xs text-stone-500">
              El hash de esta evidencia quedó guardado on-chain en el pacto, así que cualquiera puede comprobar qué vio
              el agente antes de pagar.
            </p>
          )}
        </section>
      )}

      {revs.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">Bitácora del agente</h2>
          <ul className="space-y-1 text-sm">
            {revs.slice(0, 10).map((r, i) => (
              <li key={i} className="flex gap-2">
                <span className="shrink-0 font-mono text-stone-400">{new Date(r.revisadoEn).toLocaleTimeString("es-MX")}</span>
                <span className={r.error ? "text-red-600" : r.cumplida ? "text-emerald-700" : "text-stone-600"}>
                  {r.error ? `Error: ${r.error}` : r.cumplida ? "✅ Se cumplió" : r.razonamiento || "Aún no se cumple"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
