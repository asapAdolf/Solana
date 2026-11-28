/**
 * El agente verificador: revisa los pactos activos, verifica la condición con Firecrawl y,
 * si se cumple, firma `resolve` on-chain. Pasada la fecha límite, reembolsa al creador.
 *
 * El agente nunca tiene el dinero: el programa solo le permite pagar al beneficiario fijado
 * o regresar los fondos al creador.
 */
import { PublicKey } from "@solana/web3.js";
import { Verificador, hashEvidencia } from "@pacto/scraper";
import { config } from "./config.js";
import { Bitacora, type Revision } from "./evidencia.js";
import { pactosActivos, program, resolver, reembolsarVencido, type CuentaPacto } from "./solana.js";

export class Agente {
  private verificador: Verificador;
  readonly bitacora: Bitacora;
  private ocupados = new Set<string>();
  private timer?: NodeJS.Timeout;

  constructor(private log: (msg: string, extra?: object) => void) {
    this.verificador = new Verificador({
      apiKey: config.firecrawlKey,
      umbral: config.umbral,
      detectarInyeccion: config.detectarInyeccion,
    });
    this.bitacora = new Bitacora(config.dataDir);
  }

  iniciar() {
    const ciclo = async () => {
      try {
        await this.revisarTodos();
      } catch (e) {
        this.log("Error en el ciclo del agente", { error: String(e) });
      }
      this.timer = setTimeout(ciclo, config.intervaloMs);
    };
    void ciclo();
  }

  detener() {
    clearTimeout(this.timer);
  }

  async revisarTodos() {
    const pactos = await pactosActivos();
    for (const p of pactos) await this.revisar(p.publicKey, p.account);
  }

  /** Revisa un pacto. Devuelve la revisión hecha, o null si ya se estaba revisando o no está activo. */
  async revisar(pacto: PublicKey, cuenta?: CuentaPacto): Promise<Revision | null> {
    const id = pacto.toBase58();
    if (this.ocupados.has(id)) return null;
    this.ocupados.add(id);
    try {
      cuenta ??= await program.account.pact.fetch(pacto);
      if (!("active" in cuenta.status)) return null;
      if (!cuenta.agent.equals(config.agente.publicKey)) {
        throw new Error("Este pacto tiene otro agente verificador");
      }

      const ahora = Math.floor(Date.now() / 1000);
      if (ahora > cuenta.deadline.toNumber()) {
        const tx = await reembolsarVencido(pacto, cuenta);
        const r: Revision = {
          url: cuenta.url,
          condicion: cuenta.condition,
          cumplida: false,
          confianza: 1,
          evidencia: "",
          razonamiento: "Venció la fecha límite sin que se cumpliera la condición. Se regresó el dinero al creador.",
          revisadoEn: new Date().toISOString(),
          hash: "",
          tx,
        };
        this.bitacora.agregar(id, r);
        this.log("Pacto vencido, reembolsado", { pacto: id, tx });
        return r;
      }

      const v = await this.verificador.verificar(cuenta.url, cuenta.condition);
      const hash = hashEvidencia(v);
      const r: Revision = { ...v, hash: hash.toString("hex") };
      if (v.cumplida) {
        r.tx = await resolver(pacto, cuenta, true, hash);
        this.log("Condición cumplida, pago liberado", { pacto: id, tx: r.tx });
      } else {
        this.log("La condición aún no se cumple", { pacto: id, confianza: v.confianza });
      }
      this.bitacora.agregar(id, r);
      return r;
    } catch (e: any) {
      const r: Revision = {
        url: cuenta?.url ?? "",
        condicion: cuenta?.condition ?? "",
        cumplida: false,
        confianza: 0,
        evidencia: "",
        razonamiento: "",
        revisadoEn: new Date().toISOString(),
        hash: "",
        error: String(e?.message ?? e),
      };
      this.bitacora.agregar(id, r);
      this.log("Error revisando pacto", { pacto: id, error: r.error });
      return r;
    } finally {
      this.ocupados.delete(id);
    }
  }
}
