export const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8787";
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL ?? "https://api.devnet.solana.com";
export const USDC_MINT =
  process.env.NEXT_PUBLIC_USDC_MINT ?? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const USDC_DECIMALS = 6;
export const ELEVENLABS_AGENT_ID = process.env.NEXT_PUBLIC_ELEVENLABS_AGENT_ID ?? "";

/**
 * Libreta de contactos para poder decir "págale a Ana" por voz.
 * NEXT_PUBLIC_CONTACTOS='{"Ana":"<pubkey>","Beto":"<pubkey>"}'
 */
export const CONTACTOS: Record<string, string> = (() => {
  try {
    return JSON.parse(process.env.NEXT_PUBLIC_CONTACTOS ?? "{}");
  } catch {
    return {};
  }
})();

export const explorer = (kind: "tx" | "address", id: string) =>
  `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;
