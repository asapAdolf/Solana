import { AnchorProvider, Program, Wallet } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import idl from "./idl/pacto.json" with { type: "json" };
import type { Pacto } from "./idl/pacto.js";
import { config } from "./config.js";

export const connection = new Connection(config.rpcUrl, "confirmed");
export const provider = new AnchorProvider(connection, new Wallet(config.agente), {
  commitment: "confirmed",
});
export const program = new Program<Pacto>(idl as Pacto, provider);

/** Offsets de la cuenta Pact (ver program/programs/pacto/src/lib.rs). */
const OFFSET_AGENT = 8 + 32 * 2;
const OFFSET_STATUS = 8 + 32 * 4 + 8 * 5;

export type CuentaPacto = Awaited<ReturnType<typeof program.account.pact.fetch>>;

/** Pactos activos cuyo verificador es este agente. */
export async function pactosActivos() {
  return program.account.pact.all([
    { memcmp: { offset: OFFSET_AGENT, bytes: config.agente.publicKey.toBase58() } },
    { memcmp: { offset: OFFSET_STATUS, bytes: bs58.encode([0]) } },
  ]);
}

async function tokenProgramDe(mint: PublicKey) {
  const info = await connection.getAccountInfo(mint);
  if (!info) throw new Error(`No existe el mint ${mint.toBase58()}`);
  return info.owner;
}

export async function resolver(pacto: PublicKey, cuenta: CuentaPacto, cumplida: boolean, hash: Buffer) {
  return program.methods
    .resolve(cumplida, Array.from(hash))
    .accountsPartial({
      agent: config.agente.publicKey,
      pact: pacto,
      creator: cuenta.creator,
      beneficiary: cuenta.beneficiary,
      mint: cuenta.mint,
      tokenProgram: await tokenProgramDe(cuenta.mint),
    })
    .rpc();
}

export async function reembolsarVencido(pacto: PublicKey, cuenta: CuentaPacto) {
  return program.methods
    .refundExpired()
    .accountsPartial({
      caller: config.agente.publicKey,
      pact: pacto,
      creator: cuenta.creator,
      mint: cuenta.mint,
      tokenProgram: await tokenProgramDe(cuenta.mint),
    })
    .rpc();
}
