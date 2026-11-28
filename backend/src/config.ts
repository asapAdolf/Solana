import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

function cargarLlave(raw: string | undefined): Keypair {
  if (!raw) throw new Error("Falta AGENT_SECRET_KEY (corre `npm run agente:nuevo -w @pacto/backend`).");
  const t = raw.trim();
  const bytes = t.startsWith("[") ? Uint8Array.from(JSON.parse(t)) : bs58.decode(t);
  return Keypair.fromSecretKey(bytes);
}

export const config = {
  port: Number(process.env.PORT ?? 8787),
  corsOrigins: (process.env.CORS_ORIGINS ?? "*").split(",").map((s) => s.trim()),
  rpcUrl: process.env.RPC_URL ?? "https://api.devnet.solana.com",
  agente: cargarLlave(process.env.AGENT_SECRET_KEY),
  firecrawlKey: process.env.FIRECRAWL_API_KEY ?? "",
  umbral: Number(process.env.UMBRAL_CONFIANZA ?? 0.8),
  detectarInyeccion: (process.env.DETECTAR_INYECCION ?? "true") !== "false",
  intervaloMs: Number(process.env.INTERVALO_MS ?? 20_000),
  elevenKey: process.env.ELEVENLABS_API_KEY ?? "",
  elevenVoice: process.env.ELEVENLABS_VOICE_ID ?? "",
  elevenModel: process.env.ELEVENLABS_MODEL_ID ?? "eleven_multilingual_v2",
  dataDir: process.env.DATA_DIR ?? "./data",
};
