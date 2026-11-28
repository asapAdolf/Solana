/**
 * Prepara la demo en devnet:
 *  - Crea un mint de "USDC de prueba" (6 decimales) si no se pasa USDC_MINT.
 *  - Le da tokens a las wallets que pases como argumentos.
 *  - Le da SOL de devnet al agente (si hay saldo en la wallet que paga).
 *
 * Uso:
 *   ANCHOR_WALLET=~/.config/solana/id.json npx ts-node scripts/setup-devnet.ts <wallet1> <wallet2> ...
 *   USDC_MINT=<mint existente> ... (solo funciona si tu wallet es la mint authority)
 */
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL, clusterApiUrl } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { readFileSync } from "fs";
import { homedir } from "os";

async function main() {
  const walletPath = (process.env.ANCHOR_WALLET ?? `${homedir()}/.config/solana/id.json`).replace("~", homedir());
  const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(walletPath, "utf8"))));
  const connection = new Connection(process.env.RPC_URL ?? clusterApiUrl("devnet"), "confirmed");
  console.log("Pagador:", payer.publicKey.toBase58(), (await connection.getBalance(payer.publicKey)) / LAMPORTS_PER_SOL, "SOL");

  const mint = process.env.USDC_MINT
    ? new PublicKey(process.env.USDC_MINT)
    : await createMint(connection, payer, payer.publicKey, null, 6);
  console.log("USDC de prueba (mint):", mint.toBase58());

  for (const w of process.argv.slice(2)) {
    const owner = new PublicKey(w);
    const ata = await getOrCreateAssociatedTokenAccount(connection, payer, mint, owner);
    await mintTo(connection, payer, mint, ata.address, payer, 1_000 * 10 ** 6);
    console.log(`+1,000 USDC -> ${w}`);
  }
  console.log("\nPon este mint en NEXT_PUBLIC_USDC_MINT (web) y USDC_MINT (backend).");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
