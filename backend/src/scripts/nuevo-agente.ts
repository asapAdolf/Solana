// Genera la llave del agente verificador. Guárdala en AGENT_SECRET_KEY y fondéala con SOL de devnet.
import { Keypair } from "@solana/web3.js";

const kp = Keypair.generate();
console.log("Llave pública del agente:", kp.publicKey.toBase58());
console.log("\nAGENT_SECRET_KEY=" + JSON.stringify(Array.from(kp.secretKey)));
console.log("\nFondéala con: solana airdrop 2 " + kp.publicKey.toBase58() + " --url devnet  (o https://faucet.solana.com)");
