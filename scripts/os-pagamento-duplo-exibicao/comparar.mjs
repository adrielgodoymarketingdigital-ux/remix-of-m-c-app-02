// Compara antes (origin/main) × depois (esta branch) das impressões geradas por gerar.tsx e medidas por medir.mjs.
//   node comparar.mjs <pasta-antes> <pasta-depois>
// Falha (exit 1) se:
//   - OS de UMA forma (uma-*, uma-pix-*) mudar em qualquer HTML (A4, cupom, OSPrintLayout) ou no PDF do jsPDF;
//   - qualquer impressão passar a ter mais folhas (Android, desktop, jsPDF) ou mais corte no desktop;
//   - o cupom 80 mm sair em mais de 1 folha ou com linha da forma passando da largura;
//   - OS de duas formas não mostrar as duas formas no texto da forma.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const [antes, depois] = process.argv.slice(2);
const ler = (p) => JSON.parse(readFileSync(p, "utf8"));
const mA = ler(path.join(antes, "medidas.json"));
const mD = ler(path.join(depois, "medidas.json"));
const jA = ler(path.join(antes, "jspdf.json"));
const jD = ler(path.join(depois, "jspdf.json"));
const erros = [];
const umaForma = (nome) => /__uma(-pix)?-\d+$/.test(nome);

// 1) OS de uma forma: HTML idêntico (todas as impressões, inclusive OSPrintLayout)
let iguais = 0;
for (const arq of readdirSync(path.join(depois, "html")).sort()) {
  const nome = arq.replace(/\.html$/, "");
  if (!umaForma(nome)) continue;
  const a = readFileSync(path.join(antes, "html", arq), "utf8");
  const d = readFileSync(path.join(depois, "html", arq), "utf8");
  if (a === d) iguais++;
  else erros.push(`HTML mudou na OS de uma forma: ${arq}`);
}
// jsPDF de uma forma: mesmos bytes, tirando datas e ID do arquivo
const semCarimbo = (b) => b.toString("latin1").replace(/\/(CreationDate|ModDate) \([^)]*\)/g, "").replace(/\/ID \[[^\]]*\]/g, "");
let pdfsIguais = 0;
for (const arq of readdirSync(path.join(depois, "pdf")).sort()) {
  if (!/__uma(-pix)?-\d+\.pdf$/.test(arq)) continue;
  if (semCarimbo(readFileSync(path.join(antes, "pdf", arq))) === semCarimbo(readFileSync(path.join(depois, "pdf", arq)))) pdfsIguais++;
  else erros.push(`PDF jsPDF mudou na OS de uma forma: ${arq}`);
}

// 2) Folhas e corte
const linhas = [];
for (const nome of Object.keys(mD).sort()) {
  const a = mA[nome];
  const d = mD[nome];
  if (!a) { erros.push(`sem medida antes: ${nome}`); continue; }
  if (d.cupom) {
    if (d.cupom.paginas !== 1) erros.push(`cupom em ${d.cupom.paginas} folhas: ${nome}`);
    if (d.cupom.estouroLargura) erros.push(`cupom: linha da forma passa da largura: ${nome}`);
    if (d.cupom.paginas > a.cupom.paginas) erros.push(`cupom com mais folhas: ${nome}`);
    linhas.push([nome, "cupom", a.cupom.paginas, d.cupom.paginas, a.cupom.alturaConteudoMm, d.cupom.alturaConteudoMm, a.cupom.textoForma, d.cupom.textoForma]);
    continue;
  }
  for (const via of ["desktop", "android"]) {
    const x = a[via];
    const y = d[via];
    if (y.paginas > x.paginas) erros.push(`${via}: ${x.paginas} → ${y.paginas} folhas em ${nome}`);
    if (via === "desktop" && y.cortadoMm > x.cortadoMm + 0.01) erros.push(`desktop: corte ${x.cortadoMm} → ${y.cortadoMm} mm em ${nome}`);
    if (y.estouroLargura) erros.push(`${via}: texto da forma passa da largura em ${nome}`);
    linhas.push([nome, via, x.paginas, y.paginas, x.alturaConteudoMm, y.alturaConteudoMm, x.textoForma, y.textoForma]);
  }
}
for (const chave of Object.keys(jD).sort()) {
  const a = jA[chave];
  const d = jD[chave];
  if (d.erro) erros.push(`jsPDF quebrou: ${chave}: ${d.erro}`);
  else if (a?.paginas !== undefined && d.paginas > a.paginas) erros.push(`jsPDF: ${a.paginas} → ${d.paginas} folhas em ${chave}`);
}

// 3) Duas formas: o texto traz as duas
for (const [nome, via, , , , , , texto] of linhas) {
  if (!/__(duas|entrada|longa)-\d+$/.test(nome)) continue;
  if (!texto || !texto.includes("+") || !texto.includes(" em ")) erros.push(`${via}: forma sem as duas partes em ${nome}: ${texto}`);
}

// 4) PDF térmico do jsPDF: com duas formas, uma linha por forma logo após o título (texto sem compressão)
const linhasPdfForma = (arq) => {
  const t = readFileSync(arq).toString("latin1");
  const i = t.indexOf("(PAGAMENTO) Tj");
  if (i < 0) return null;
  const j = t.indexOf("(TOTAL) Tj", i);
  return [...t.slice(i + 14, j < 0 ? undefined : j).matchAll(/\((.*)\) Tj/g)].map((m) => m[1].replace(/\xa0/g, " "));
};
const amostraPdf = [];
for (const arq of readdirSync(path.join(depois, "pdf")).sort()) {
  const m = /^cupom__(duas|entrada|longa)-\d+\.pdf$/.exec(arq);
  if (!m) continue;
  const l = linhasPdfForma(path.join(depois, "pdf", arq));
  if (!l || l.length !== 2 || !l.every((x) => x.includes(" em ")) || !l[1].startsWith("+ ")) erros.push(`jsPDF cupom: forma fora do esperado em ${arq}: ${JSON.stringify(l)}`);
  if (/-08\.pdf$/.test(arq)) amostraPdf.push(`  ${arq.padEnd(26)} ${JSON.stringify(linhasPdfForma(path.join(antes, "pdf", arq)))} → ${JSON.stringify(l)}`);
}

// Resumo
const soma = (via, i) => linhas.filter((l) => l[1] === via).reduce((s, l) => s + l[i], 0);
console.log(`OS de uma forma: ${iguais} HTML idênticos, ${pdfsIguais} PDFs jsPDF idênticos (sem carimbo de data)`);
for (const via of ["desktop", "android", "cupom"]) {
  const n = linhas.filter((l) => l[1] === via).length;
  const maisAlto = linhas.filter((l) => l[1] === via && l[5] > l[4] + 0.01);
  console.log(`${via}: ${n} impressões, folhas ${soma(via, 2)} → ${soma(via, 3)}; ${maisAlto.length} ficaram mais altas` +
    (maisAlto.length ? ` (máx +${Math.max(...maisAlto.map((l) => l[5] - l[4])).toFixed(2)} mm)` : ""));
}
const jsN = Object.keys(jD).length;
console.log(`jsPDF: ${jsN} PDFs, folhas ${Object.values(jA).reduce((s, x) => s + (x.paginas ?? 0), 0)} → ${Object.values(jD).reduce((s, x) => s + (x.paginas ?? 0), 0)}`);
console.log("\nTexto da forma (amostra -08):");
for (const [nome, via, , , , , ta, td] of linhas) {
  if (!/-08$/.test(nome) || via === "android") continue;
  console.log(`  ${nome.padEnd(32)} ${via.padEnd(8)} antes: ${JSON.stringify(ta)}  →  depois: ${JSON.stringify(td)}`);
}
console.log("\nPDF térmico do jsPDF (linhas após PAGAMENTO, amostra -08):");
for (const l of amostraPdf) console.log(l);
if (erros.length) {
  console.log(`\n${erros.length} PROBLEMA(S):`);
  for (const e of erros.slice(0, 60)) console.log("  - " + e);
  process.exit(1);
}
console.log("\nOK: nenhuma regressão.");
