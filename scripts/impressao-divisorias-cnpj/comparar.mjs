// Compara antes × depois (saída de medir.mjs + PDFs do jsPDF). Sai com erro se:
//  - qualquer impressão mudar de altura (> 0,01 mm), de corte ou de número de folhas;
//  - o caso sem CNPJ/CPF mudar de texto;
//  - o caso com CNPJ/CPF não sair formatado (ou ainda sair só com dígitos);
//  - nos PDFs do jsPDF, mudar a quantidade de folhas, o tamanho da folha ou a geometria das linhas.
// Também lista as cores de borda que mudaram (amostra com CNPJ e 8 itens).
//   node comparar.mjs <antes> <depois>
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const [dirA, dirD] = process.argv.slice(2);
const A = JSON.parse(readFileSync(path.join(dirA, "medidas.json"), "utf8"));
const D = JSON.parse(readFileSync(path.join(dirD, "medidas.json"), "utf8"));
const CNPJ_CRU = "12345678000195", CNPJ_FMT = "12.345.678/0001-95";
const CPF_CRU = "12345678909", CPF_FMT = "123.456.789-09";
const erros = [];
const linhas = [];

for (const nome of Object.keys(A).sort()) {
  if (!D[nome]) { erros.push(`${nome}: falta no depois`); continue; }
  for (const caminho of Object.keys(A[nome])) {
    const a = A[nome][caminho], d = D[nome][caminho];
    const id = `${nome} [${caminho}]`;
    const dAlt = Math.round((d.alturaConteudoMm - a.alturaConteudoMm) * 100) / 100;
    if (Math.abs(dAlt) > 0.01) erros.push(`${id}: altura ${a.alturaConteudoMm} → ${d.alturaConteudoMm} mm`);
    if (a.cortadoMm !== d.cortadoMm) erros.push(`${id}: corte ${a.cortadoMm} → ${d.cortadoMm} mm`);
    if (a.paginas !== d.paginas) erros.push(`${id}: folhas ${a.paginas} → ${d.paginas}`);
    let cnpj = "—";
    if (nome.endsWith("sem-cnpj") || /sem-cnpj-\d+$/.test(nome)) {
      if (a.texto !== d.texto) erros.push(`${id}: texto mudou sem CNPJ/CPF`);
      cnpj = "sem (texto idêntico)";
    } else {
      const temCnpjAntes = a.texto.includes(CNPJ_CRU) || a.texto.includes(CNPJ_FMT);
      const temCpfAntes = a.texto.includes(CPF_CRU) || a.texto.includes(CPF_FMT);
      if (temCnpjAntes && (!d.texto.includes(CNPJ_FMT) || d.texto.includes(CNPJ_CRU))) erros.push(`${id}: CNPJ não formatado`);
      if (temCpfAntes && (!d.texto.includes(CPF_FMT) || d.texto.includes(CPF_CRU))) erros.push(`${id}: CPF não formatado`);
      const sem = (t) => t.replaceAll(CNPJ_FMT, CNPJ_CRU).replaceAll(CPF_FMT, CPF_CRU);
      if (sem(a.texto) !== sem(d.texto)) erros.push(`${id}: texto mudou além do CNPJ/CPF`);
      cnpj = [temCnpjAntes ? `CNPJ ${a.texto.includes(CNPJ_CRU) ? "cru" : "fmt"}→fmt` : "sem CNPJ impresso", temCpfAntes ? `CPF ${a.texto.includes(CPF_CRU) ? "cru" : "fmt"}→fmt` : "sem CPF impresso"].join(", ");
    }
    linhas.push(`${id.padEnd(48)} ${String(a.alturaConteudoMm).padStart(7)} → ${String(d.alturaConteudoMm).padStart(7)} mm  folhas ${a.paginas}→${d.paginas}  ${cnpj}`);
  }
}

console.log("── Altura / folhas / CNPJ ──");
for (const l of linhas) console.log(l);

console.log("\n── Cores de borda que mudaram (com CNPJ, 8 itens / A4 e 80 mm) ──");
for (const nome of Object.keys(A).filter((n) => /com-cnpj(-08)?$/.test(n)).sort()) {
  for (const caminho of Object.keys(A[nome])) {
    const ba = A[nome][caminho].bordas, bd = D[nome][caminho].bordas;
    const sai = Object.keys(ba).filter((k) => !(k in bd) || bd[k] !== ba[k]);
    const entra = Object.keys(bd).filter((k) => !(k in ba) || ba[k] !== bd[k]);
    if (!sai.length && !entra.length) { console.log(`${nome} [${caminho}]: nenhuma borda mudou`); continue; }
    console.log(`${nome} [${caminho}]:`);
    for (const k of sai) console.log(`   - ${k} ×${ba[k]}`);
    for (const k of entra) console.log(`   + ${k} ×${bd[k]}`);
  }
}

// ── jsPDF: folhas, tamanho da folha, geometria (todo operador de desenho fora os de cor) e cores ──
console.log("\n── jsPDF ──");
const cor = /^[\d.]+ (G|g)$|^[\d.]+ [\d.]+ [\d.]+ (RG|rg)$/;
for (const arq of readdirSync(path.join(dirA, "pdf")).sort()) {
  const la = readFileSync(path.join(dirA, "pdf", arq), "latin1"), ld = readFileSync(path.join(dirD, "pdf", arq), "latin1");
  const caixa = (s) => (s.match(/\/MediaBox \[[^\]]*\]/g) ?? []).join(" ");
  const pag = (s) => (s.match(/\/Type \/Page\b(?!s)/g) ?? []).length;
  const geo = (s) => s.split("\n").filter((l) => /\s(m|l|re|S|f|B|w)$/.test(l) || /^(S|f|B|n)$/.test(l)).join("\n");
  const cores = (s) => { const c = {}; for (const l of s.split("\n")) if (cor.test(l) && /G$/.test(l)) c[l] = (c[l] ?? 0) + 1; return c; };
  const ok = pag(la) === pag(ld) && caixa(la) === caixa(ld) && geo(la) === geo(ld);
  if (!ok) erros.push(`jsPDF ${arq}: folhas/tamanho/geometria mudou`);
  const ca = cores(la), cd = cores(ld);
  const dif = [...new Set([...Object.keys(ca), ...Object.keys(cd)])].filter((k) => ca[k] !== cd[k]).map((k) => `${k} ${ca[k] ?? 0}→${cd[k] ?? 0}`);
  const cnpj = la.includes("CNPJ") ? (ld.includes(CNPJ_FMT) && !ld.includes(CNPJ_CRU) ? "CNPJ fmt" : "CNPJ NÃO fmt") : "sem CNPJ";
  if (cnpj === "CNPJ NÃO fmt") erros.push(`jsPDF ${arq}: CNPJ não formatado`);
  console.log(`${arq.padEnd(28)} folhas ${pag(la)}→${pag(ld)}  geometria ${geo(la) === geo(ld) ? "idêntica" : "MUDOU"}  ${cnpj}  traço: ${dif.join(", ") || "igual"}`);
}

if (erros.length) {
  console.error(`\n✖ ${erros.length} problema(s):\n  ` + erros.join("\n  "));
  process.exit(1);
}
console.log("\n✔ alturas, cortes e folhas iguais; CNPJ/CPF formatados; sem CNPJ, texto idêntico");
