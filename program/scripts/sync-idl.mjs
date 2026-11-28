// Copia el IDL y los tipos generados por `anchor build` a /backend y /web.
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  ["target/idl/pacto.json", "pacto.json"],
  ["target/types/pacto.ts", "pacto.ts"],
];
for (const dest of ["../backend/src/idl", "../web/src/idl"]) {
  mkdirSync(join(root, dest), { recursive: true });
  for (const [src, name] of files) {
    const from = join(root, src);
    if (!existsSync(from)) throw new Error(`No existe ${src}. Corre \`anchor build\` primero.`);
    copyFileSync(from, join(root, dest, name));
  }
  console.log(`IDL copiado a ${dest}`);
}
