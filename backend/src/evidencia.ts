import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Veredicto } from "@pacto/scraper";

export interface Revision extends Veredicto {
  /** sha256 de la evidencia en hex (lo que se ancla on-chain si se resuelve). */
  hash: string;
  /** Firma de la transacción si esta revisión resolvió el pacto. */
  tx?: string;
  error?: string;
}

/** Bitácora de revisiones por pacto, persistida en un JSON. Suficiente para el hackathon. */
export class Bitacora {
  private datos: Record<string, Revision[]> = {};
  private archivo: string;

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    this.archivo = join(dir, "evidencia.json");
    if (existsSync(this.archivo)) this.datos = JSON.parse(readFileSync(this.archivo, "utf8"));
  }

  agregar(pacto: string, r: Revision) {
    (this.datos[pacto] ??= []).unshift(r);
    this.datos[pacto] = this.datos[pacto].slice(0, 50);
    writeFileSync(this.archivo, JSON.stringify(this.datos, null, 2));
  }

  de(pacto: string): Revision[] {
    return this.datos[pacto] ?? [];
  }
}
