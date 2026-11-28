"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { ConversationProvider } from "@elevenlabs/react";
import AsistenteVoz, { type DatosPacto } from "@/components/AsistenteVoz";
import { CONTACTOS, USDC_MINT, explorer } from "@/lib/config";
import { configAgente, crearPacto, getProgram, saldoUsdc } from "@/lib/pacto";

const EJEMPLOS = [
  { url: "https://github.com/<org>/<repo>/pull/1", condicion: "El pull request aparece como Merged" },
  { url: "https://apps.apple.com/mx/app/<app>", condicion: "La app está publicada y se puede descargar" },
];

function enHoras(h: number) {
  const d = new Date(Date.now() + h * 3600_000);
  d.setSeconds(0, 0);
  return d;
}
const aInputLocal = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function resolverBeneficiario(texto: string): PublicKey | null {
  const t = texto.trim();
  const contacto = Object.entries(CONTACTOS).find(([n]) => n.toLowerCase() === t.toLowerCase());
  try {
    return new PublicKey(contacto ? contacto[1] : t);
  } catch {
    return null;
  }
}

export default function NuevoPacto() {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  const router = useRouter();
  const program = useMemo(() => getProgram(connection, wallet), [connection, wallet]);

  const [beneficiario, setBeneficiario] = useState("");
  const [monto, setMonto] = useState("20");
  const [url, setUrl] = useState("");
  const [condicion, setCondicion] = useState("");
  const [fecha, setFecha] = useState(aInputLocal(enHoras(48)));
  const [agente, setAgente] = useState<string>("");
  const [saldo, setSaldo] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    configAgente()
      .then((c) => setAgente(c.agente))
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!wallet) return setSaldo(null);
    saldoUsdc(connection, wallet.publicKey, new PublicKey(USDC_MINT)).then(setSaldo);
  }, [wallet, connection]);

  async function enviar(): Promise<string> {
    setError("");
    if (!wallet) throw new Error("Conecta tu wallet primero");
    if (!agente) throw new Error("No hay agente verificador disponible");
    const ben = resolverBeneficiario(beneficiario);
    if (!ben) throw new Error("El beneficiario no es una dirección de Solana válida ni un contacto conocido");
    const montoNum = Number(monto);
    if (!(montoNum > 0)) throw new Error("El monto debe ser mayor a cero");
    if (saldo !== null && montoNum > saldo) throw new Error(`Solo tienes ${saldo} USDC`);
    if (!/^https?:\/\//.test(url.trim())) throw new Error("La URL debe empezar con http:// o https://");
    if (!condicion.trim()) throw new Error("Escribe la condición");

    setEnviando(true);
    try {
      const { pact } = await crearPacto(program, {
        beneficiario: ben,
        agente: new PublicKey(agente),
        mint: new PublicKey(USDC_MINT),
        montoUsdc: montoNum,
        fechaLimite: new Date(fecha),
        url,
        condicion,
      });
      router.push(`/pacto/${pact.toBase58()}`);
      return pact.toBase58();
    } finally {
      setEnviando(false);
    }
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await enviar();
    } catch (err: any) {
      setError(String(err?.message ?? err));
    }
  };

  // Lo que el asistente de voz puede hacer en esta página.
  const enviarRef = useRef(enviar);
  enviarRef.current = enviar;
  const herramientas = useMemo(
    () => ({
      llenar: (d: DatosPacto) => {
        if (d.beneficiario) setBeneficiario(d.beneficiario);
        if (d.monto) setMonto(String(d.monto));
        if (d.url) setUrl(d.url);
        if (d.condicion) setCondicion(d.condicion);
        if (d.horas) setFecha(aInputLocal(enHoras(Number(d.horas))));
      },
      firmar: () => enviarRef.current(),
    }),
    []
  );

  const campo = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 focus:border-stone-900 focus:outline-none";

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_280px]">
      <form onSubmit={onSubmit} className="space-y-5">
        <h1 className="text-3xl font-black">Nuevo pacto</h1>

        <label className="block space-y-1">
          <span className="text-sm font-semibold">¿A quién le pagas?</span>
          <input
            className={campo}
            value={beneficiario}
            onChange={(e) => setBeneficiario(e.target.value)}
            placeholder={Object.keys(CONTACTOS)[0] ? `Dirección o contacto (${Object.keys(CONTACTOS).join(", ")})` : "Dirección de Solana"}
          />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-semibold">
            Monto en USDC {saldo !== null && <span className="font-normal text-stone-500">(tienes {saldo})</span>}
          </span>
          <input className={campo} type="number" min="0" step="0.01" value={monto} onChange={(e) => setMonto(e.target.value)} />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-semibold">Página pública que se va a revisar</span>
          <input className={campo} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={EJEMPLOS[0].url} maxLength={200} />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-semibold">Condición (en español, sobre esa página)</span>
          <textarea
            className={`${campo} min-h-24`}
            value={condicion}
            onChange={(e) => setCondicion(e.target.value)}
            placeholder={EJEMPLOS[0].condicion}
            maxLength={280}
          />
          <span className="text-xs text-stone-500">
            Si se cumple antes de la fecha límite, se paga. Si no, el dinero regresa a ti.
          </span>
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-semibold">Fecha límite</span>
          <input className={campo} type="datetime-local" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>

        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <button
          type="submit"
          disabled={enviando || !wallet}
          className="w-full rounded-full bg-emerald-600 py-3 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          {!wallet ? "Conecta tu wallet" : enviando ? "Firmando…" : `Bloquear ${monto || 0} USDC y crear pacto`}
        </button>

        <p className="text-xs text-stone-500">
          ¿Sin USDC de devnet? Pídelos en{" "}
          <a className="underline" href="https://faucet.circle.com" target="_blank" rel="noreferrer">faucet.circle.com</a>.
          {agente && (
            <>
              {" "}Agente verificador:{" "}
              <a className="underline" href={explorer("address", agente)} target="_blank" rel="noreferrer">
                {agente.slice(0, 4)}…{agente.slice(-4)}
              </a>
            </>
          )}
        </p>
      </form>

      <aside>
        <ConversationProvider>
          <AsistenteVoz herramientas={herramientas} />
        </ConversationProvider>
      </aside>
    </div>
  );
}
