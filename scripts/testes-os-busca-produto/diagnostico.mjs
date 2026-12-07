// node diagnostico.mjs <hook-empacotado.mjs>  → tabela dos 6 cenários
import { rodar } from "./cenarios.mjs";
const { useProdutos } = await import(process.argv[2]);
const original = console.log; const err = console.error; const warn = console.warn;
console.log = () => {}; console.error = () => {}; console.warn = () => {};
const res = await rodar(useProdutos);
console.log = original; console.error = err; console.warn = warn;
for (const [k, v] of Object.entries(res)) console.log(k.padEnd(16), JSON.stringify(v));
