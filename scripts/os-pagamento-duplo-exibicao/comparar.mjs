// Compara antes (origin/main) × depois (esta branch) das impressões geradas por gerar.tsx e medidas por medir.mjs.
//   node comparar.mjs <pasta-antes> <pasta-depois>
// Falha (exit 1) se:
//   - OS de UMA forma (uma-*, uma-pix-*): qualquer diferença além da linha da forma (código cru → nome
//     amigável, exatamente 1 troca por documento) em HTML (A4, cupom, OSPrintLayout) ou PDF do jsPDF;
//     ou se a altura do conteúdo / número de folhas mudar;
//   - qualquer impressão passar a ter mais folhas (Android, desktop, jsPDF) ou mais corte no desktop;
//   - o cupom 80 mm sair em mais de 1 folha ou com linha da forma passando da largura;
//   - OS de duas formas não mostrar as partes no texto, ou OS com entrada não começar pela entrada.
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
// Forma crua (antes) → nome amigável (depois) das OS de uma forma do gerar.tsx. Mesmo tamanho em bytes,
// então no PDF do jsPDF nem os deslocamentos do xref mudam.
const NOME = { dinheiro: "Dinheiro", pix: "PIX" };
const formaCrua = (nome) => (/__uma-pix-\d+/.test(nome) ? "pix" : "dinheiro");
const trocarUmaVez = (texto, de, para, onde) => {
  const partes = texto.split(de);
  if (partes.length !== 2) {
    erros.push(`${onde}: esperava 1 ocorrência de ${JSON.stringify(de)}, achei ${partes.length - 1}`);
    return texto;
  }
  return partes.join(para);
};

// 1) OS de uma forma: o HTML de antes, trocando só a linha da forma (">pix<" → ">PIX<"), é igual ao de depois
let iguais = 0;
for (const arq of readdirSync(path.join(depois, "html")).sort()) {
  const nome = arq.replace(/\.html$/, "");
  if (!umaForma(nome)) continue;
  const cru = formaCrua(nome);
  const a = trocarUmaVez(readFileSync(path.join(antes, "html", arq), "utf8"), `>${cru}<`, `>${NOME[cru]}<`, `HTML antes ${arq}`);
  const d = readFileSync(path.join(depois, "html", arq), "utf8");
  if (a === d) iguais++;
  else erros.push(`HTML da OS de uma forma mudou além da linha da forma: ${arq}`);
}
// jsPDF de uma forma: mesmos bytes, tirando datas/ID do arquivo e a linha da forma no cupom
const semCarimbo = (t) => t.replace(/\/(CreationDate|ModDate) \([^)]*\)/g, "").replace(/\/ID \[[^\]]*\]/g, "");
let pdfsIguais = 0;
for (const arq of readdirSync(path.join(depois, "pdf")).sort()) {
  if (!/__uma(-pix)?-\d+\.pdf$/.test(arq)) continue;
  const cru = formaCrua(arq.replace(/\.pdf$/, ""));
  let a = readFileSync(path.join(antes, "pdf", arq)).toString("latin1");
  if (arq.startsWith("cupom__")) a = trocarUmaVez(a, `(${cru}) Tj`, `(${NOME[cru]}) Tj`, `PDF antes ${arq}`);
  if (semCarimbo(a) === semCarimbo(readFileSync(path.join(depois, "pdf", arq)).toString("latin1"))) pdfsIguais++;
  else erros.push(`PDF jsPDF da OS de uma forma mudou além da linha da forma: ${arq}`);
}

// 2) Folhas e corte
const linhas = [];
for (const nome of Object.keys(mD).sort()) {
  const a = mA[nome];
  const d = mD[nome];
  if (!a) { erros.push(`sem medida antes: ${nome}`); continue; }
  if (umaForma(nome)) {
    for (const [via, x, y] of d.cupom ? [["cupom", a.cupom, d.cupom]] : [["desktop", a.desktop, d.desktop], ["android", a.android, d.android]]) {
      if (Math.abs(y.alturaConteudoMm - x.alturaConteudoMm) > 0.01 || y.paginas !== x.paginas) {
        erros.push(`${via}: OS de uma forma mudou de altura/folhas (${x.alturaConteudoMm} mm/${x.paginas} → ${y.alturaConteudoMm} mm/${y.paginas}) em ${nome}`);
      }
    }
  }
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

// 3) Duas formas / entrada: o texto traz as partes; com entrada, a entrada vem primeiro
const COM_ENTRADA = /__(entrada|entrada-uma|entrada-sem-forma|longa-entrada)-\d+$/;
for (const [nome, via, , , , , , textoMedido] of linhas) {
  const texto = (textoMedido ?? "").replace(/^PAGAMENTO /, ""); // no cupom o título vem junto
  if (umaForma(nome)) {
    if (!["Dinheiro", "PIX"].includes(texto)) erros.push(`${via}: OS de uma forma sem o nome amigável em ${nome}: ${texto}`);
    continue;
  }
  if (!texto || !texto.includes("+") || !texto.includes(" em ")) erros.push(`${via}: forma sem as partes em ${nome}: ${texto}`);
  if (COM_ENTRADA.test(nome) && !texto.startsWith("Entrada ")) erros.push(`${via}: entrada não aparece primeiro em ${nome}: ${texto}`);
}

// 4) PDF térmico do jsPDF: com duas formas, uma linha por forma logo após o título (texto sem compressão)
const linhasPdfForma = (arq) => {
  const t = readFileSync(arq).toString("latin1");
  const i = t.indexOf("(PAGAMENTO) Tj");
  if (i < 0) return null;
  const j = t.indexOf("(TOTAL) Tj", i);
  return [...t.slice(i + 14, j < 0 ? undefined : j).matchAll(/\((.*)\) Tj/g)].map((m) => m[1].replace(/\xa0/g, " "));
};
// Linhas esperadas após o título, por OS (uma parte por linha; a entrada primeiro).
const LINHAS_PDF = { duas: 2, entrada: 3, "entrada-uma": 2, "entrada-sem-forma": 2, longa: 2, "longa-entrada": 3 };
const amostraPdf = [];
for (const arq of readdirSync(path.join(depois, "pdf")).sort()) {
  const m = /^cupom__(duas|entrada|entrada-uma|entrada-sem-forma|longa|longa-entrada)-\d+\.pdf$/.exec(arq);
  if (!m) continue;
  const l = linhasPdfForma(path.join(depois, "pdf", arq));
  const ok = l && l.length === LINHAS_PDF[m[1]] && l.slice(1).every((x) => x.startsWith("+ ") && x.includes(" em "))
    && (m[1].includes("entrada") ? l[0].startsWith("Entrada ") : l[0].includes(" em "));
  if (!ok) erros.push(`jsPDF cupom: forma fora do esperado em ${arq}: ${JSON.stringify(l)}`);
  if (/-08\.pdf$/.test(arq)) amostraPdf.push(`  ${arq.padEnd(26)} ${JSON.stringify(linhasPdfForma(path.join(antes, "pdf", arq)))} → ${JSON.stringify(l)}`);
}

// Resumo
const soma = (via, i) => linhas.filter((l) => l[1] === via).reduce((s, l) => s + l[i], 0);
console.log(`OS de uma forma: ${iguais} HTML e ${pdfsIguais} PDFs jsPDF iguais ao antes trocando SÓ a linha da forma (cru → nome amigável); alturas e folhas iguais`);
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
