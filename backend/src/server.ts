import Fastify from "fastify";
import cors from "@fastify/cors";
import { PublicKey } from "@solana/web3.js";
import { config } from "./config.js";
import { Agente } from "./agente.js";
import { program } from "./solana.js";
import { hablar } from "./voz.js";

const app = Fastify({ logger: true });
await app.register(cors, { origin: config.corsOrigins.includes("*") ? true : config.corsOrigins });

const agente = new Agente((msg, extra) => app.log.info(extra ?? {}, msg));
const cacheVoz = new Map<string, Buffer>();

function llave(s: string): PublicKey | null {
  try {
    return new PublicKey(s);
  } catch {
    return null;
  }
}

app.get("/health", async () => ({ ok: true }));

/** La web usa esto para saber qué llave poner como agente verificador. */
app.get("/config", async () => ({
  agente: config.agente.publicKey.toBase58(),
  programa: program.programId.toBase58(),
  intervaloMs: config.intervaloMs,
}));

app.get<{ Params: { pacto: string } }>("/pactos/:pacto/evidencia", async (req, reply) => {
  if (!llave(req.params.pacto)) return reply.code(400).send({ error: "Dirección inválida" });
  return { revisiones: agente.bitacora.de(req.params.pacto) };
});

/** Fuerza una revisión inmediata (útil en la demo). */
app.post<{ Params: { pacto: string } }>("/pactos/:pacto/verificar", async (req, reply) => {
  const pk = llave(req.params.pacto);
  if (!pk) return reply.code(400).send({ error: "Dirección inválida" });
  const r = await agente.revisar(pk);
  if (!r) return reply.code(409).send({ error: "Ya se está revisando o el pacto no está activo" });
  return r;
});

/**
 * Voz de ElevenLabs que anuncia el estado del pacto. El texto lo arma el servidor a partir
 * del estado on-chain, para que el endpoint no sirva como TTS gratis para cualquiera.
 */
app.get<{ Params: { pacto: string } }>("/pactos/:pacto/anuncio", async (req, reply) => {
  const pk = llave(req.params.pacto);
  if (!pk) return reply.code(400).send({ error: "Dirección inválida" });
  const cuenta = await program.account.pact.fetchNullable(pk);
  if (!cuenta) return reply.code(404).send({ error: "No existe el pacto" });
  const monto = (cuenta.amount.toNumber() / 1e6).toLocaleString("es-MX", { maximumFractionDigits: 2 });
  const estado = Object.keys(cuenta.status)[0];
  const texto =
    estado === "released"
      ? `Pacto cumplido. Verifiqué la página y la condición se cumplió. Ya se pagaron ${monto} dólares al beneficiario.`
      : estado === "active"
        ? `Pacto activo. Hay ${monto} dólares en garantía. Sigo vigilando la página.`
        : `El pacto se cerró y se regresaron ${monto} dólares al creador.`;
  let mp3 = cacheVoz.get(texto);
  if (!mp3) {
    mp3 = await hablar(texto);
    cacheVoz.set(texto, mp3);
  }
  return reply
    .header("content-type", "audio/mpeg")
    .header("cache-control", "public, max-age=86400")
    .send(mp3);
});

await app.listen({ port: config.port, host: "0.0.0.0" });
app.log.info(`Agente verificador: ${config.agente.publicKey.toBase58()}`);
agente.iniciar();

for (const s of ["SIGINT", "SIGTERM"] as const) {
  process.on(s, async () => {
    agente.detener();
    await app.close();
    process.exit(0);
  });
}
