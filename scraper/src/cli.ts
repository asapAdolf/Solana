// Prueba rápida: npm run probar -w @pacto/scraper -- "<url>" "<condición>"
import { Verificador, hashEvidencia } from "./index.js";

const [url, condicion] = process.argv.slice(2);
if (!url || !condicion) {
  console.error('Uso: npm run probar -- "<url>" "<condición>"');
  process.exit(1);
}
const v = new Verificador({ apiKey: process.env.FIRECRAWL_API_KEY ?? "" });
const r = await v.verificar(url, condicion);
console.log(JSON.stringify(r, null, 2));
console.log("sha256:", hashEvidencia(r).toString("hex"));
