import { AnchorProvider, BN, Program, type Wallet } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, getAccount } from "@solana/spl-token";
import idl from "@/idl/pacto.json";
import type { Pacto } from "@/idl/pacto";
import { BACKEND_URL, USDC_DECIMALS } from "./config";

export type Estado = "active" | "released" | "refunded" | "expired" | "cancelled";

export const ETIQUETAS: Record<Estado, { texto: string; clase: string }> = {
  active: { texto: "Activo: vigilando", clase: "bg-amber-100 text-amber-800" },
  released: { texto: "Cumplido: pagado", clase: "bg-emerald-100 text-emerald-800" },
  refunded: { texto: "Reembolsado", clase: "bg-slate-200 text-slate-700" },
  expired: { texto: "Vencido: reembolsado", clase: "bg-slate-200 text-slate-700" },
  cancelled: { texto: "Cancelado", clase: "bg-slate-200 text-slate-700" },
};

/** Programa de solo lectura (sin wallet) o con la wallet conectada. */
export function getProgram(connection: Connection, wallet?: Wallet) {
  const w =
    wallet ??
    ({
      publicKey: PublicKey.default,
      signTransaction: async () => {
        throw new Error("Conecta tu wallet");
      },
      signAllTransactions: async () => {
        throw new Error("Conecta tu wallet");
      },
    } as unknown as Wallet);
  return new Program<Pacto>(idl as Pacto, new AnchorProvider(connection, w, { commitment: "confirmed" }));
}

export type CuentaPacto = Awaited<ReturnType<ReturnType<typeof getProgram>["account"]["pact"]["fetch"]>>;

export const estadoDe = (c: CuentaPacto) => Object.keys(c.status)[0] as Estado;
export const aUsdc = (base: BN | number) => (typeof base === "number" ? base : base.toNumber()) / 10 ** USDC_DECIMALS;
export const formatoUsdc = (base: BN | number) =>
  aUsdc(base).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function saldoUsdc(connection: Connection, owner: PublicKey, mint: PublicKey) {
  try {
    const acc = await getAccount(connection, getAssociatedTokenAddressSync(mint, owner));
    return Number(acc.amount) / 10 ** USDC_DECIMALS;
  } catch {
    return 0;
  }
}

export interface NuevoPacto {
  beneficiario: PublicKey;
  agente: PublicKey;
  mint: PublicKey;
  montoUsdc: number;
  fechaLimite: Date;
  url: string;
  condicion: string;
}

export async function crearPacto(program: Program<Pacto>, p: NuevoPacto) {
  const creator = program.provider.publicKey!;
  const pactId = new BN(Date.now());
  const [pact] = PublicKey.findProgramAddressSync(
    [Buffer.from("pact"), creator.toBuffer(), pactId.toArrayLike(Buffer, "le", 8)],
    program.programId
  );
  const mintInfo = await program.provider.connection.getAccountInfo(p.mint);
  if (!mintInfo) throw new Error("No existe el mint de USDC configurado");

  const tx = await program.methods
    .createPact(
      pactId,
      new BN(Math.round(p.montoUsdc * 10 ** USDC_DECIMALS)),
      new BN(Math.floor(p.fechaLimite.getTime() / 1000)),
      p.url.trim(),
      p.condicion.trim()
    )
    .accountsPartial({
      creator,
      beneficiary: p.beneficiario,
      agent: p.agente,
      mint: p.mint,
      tokenProgram: mintInfo.owner,
    })
    .rpc();
  return { pact, tx };
}

// --- Backend del agente -----------------------------------------------------

export interface Revision {
  url: string;
  condicion: string;
  cumplida: boolean;
  confianza: number;
  evidencia: string;
  razonamiento: string;
  tituloPagina?: string;
  revisadoEn: string;
  bloqueadoPorInyeccion?: boolean;
  hash: string;
  tx?: string;
  error?: string;
}

export async function configAgente(): Promise<{ agente: string; programa: string; intervaloMs: number }> {
  const r = await fetch(`${BACKEND_URL}/config`);
  if (!r.ok) throw new Error("No se pudo contactar al agente verificador");
  return r.json();
}

export async function revisiones(pacto: string): Promise<Revision[]> {
  const r = await fetch(`${BACKEND_URL}/pactos/${pacto}/evidencia`, { cache: "no-store" });
  if (!r.ok) return [];
  return (await r.json()).revisiones;
}

export async function verificarAhora(pacto: string): Promise<Revision | { error: string }> {
  const r = await fetch(`${BACKEND_URL}/pactos/${pacto}/verificar`, { method: "POST" });
  return r.json();
}

export const urlAnuncio = (pacto: string) => `${BACKEND_URL}/pactos/${pacto}/anuncio`;
