/** Documento A4 da impressão do Relatório do dia (HTML isolado, preto no branco). */
import { getPrintScript } from "@/lib/print-utils";
import { colunasDaLista, type DocumentoRelatorio, type Secao } from "./documento";

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CSS = `
@page { size: A4 portrait; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; line-height: 1.35; color: #000; background: #fff; }
@media screen { body { padding: 12mm; } }
header { display: flex; justify-content: space-between; gap: 8mm; align-items: flex-end; border-bottom: 1.5pt solid #000; padding-bottom: 3mm; }
h1 { font-size: 17pt; margin: 0; } h2 { font-size: 12pt; margin: 6mm 0 2mm; break-after: avoid; }
p { margin: 0; } .loja { font-weight: bold; font-size: 12pt; } .dir { text-align: right; } .peq { font-size: 9pt; color: #333; }
.cartoes { display: flex; gap: 3mm; margin-top: 4mm; } .cartao { flex: 1; border: 1pt solid #888; border-radius: 2mm; padding: 2.5mm; }
.cartao strong { display: block; font-size: 14pt; margin: 1mm 0; white-space: nowrap; }
.conferir { border: 1.5pt solid #000; border-radius: 2mm; padding: 3mm; margin-top: 5mm; } .conferir h2 { margin-top: 0; }
.conferir li { list-style: none; padding-left: 7mm; text-indent: -7mm; margin-bottom: 1.5mm; break-inside: avoid; } .conferir ul { margin: 0; padding: 0; }
.quadradinho { display: inline-block; width: 3.6mm; height: 3.6mm; border: 1pt solid #000; margin-right: 3.4mm; vertical-align: -0.5mm; text-indent: 0; }
table { width: 100%; border-collapse: collapse; } th { text-align: left; border-bottom: 1pt solid #000; font-size: 9pt; }
th, td { padding: 1.3mm 1.5mm; vertical-align: top; } td { border-bottom: 0.5pt solid #bbb; overflow-wrap: anywhere; } tr { break-inside: avoid; }
.num { text-align: right; white-space: nowrap; } .total td { font-weight: bold; border-top: 1pt solid #000; border-bottom: 0; }
.caixa { break-inside: avoid; margin-bottom: 4mm; } .nota { margin-top: 1.5mm; }
`;

const linha = (celulas: string[], numericas: number[], tag = "td", classe = "") =>
  `<tr${classe && ` class="${classe}"`}>${celulas.map((c, i) => `<${tag}${numericas.includes(i) ? ' class="num"' : ""}>${esc(c)}</${tag}>`).join("")}</tr>`;

function htmlSecao(s: Secao, d: DocumentoRelatorio): string {
  const titulo = `<h2>${esc(s.titulo)}</h2>`;
  if (s.tipo === "quadro") {
    return `${titulo}<table><thead>${linha(s.colunas, [1, 2, 3], "th")}</thead><tbody>${s.linhas.map((l) => linha(l, [1, 2, 3])).join("")}${linha(s.total, [1, 2, 3], "td", "total")}</tbody></table>`;
  }
  if (s.tipo === "caixa") {
    if (!s.caixas.length) return `${titulo}<p>${esc(s.vazio)}</p>`;
    return titulo + s.caixas.map((c) =>
      `<div class="caixa"><p class="peq">${esc(c.titulo)}</p><table><tbody>${c.linhas.map((l) => linha([l.rotulo, l.valor], [1])).join("")}${linha([c.esperado.rotulo, c.esperado.valor], [1], "td", "total")}${c.fechamento.map((l) => linha([l.rotulo, l.valor], [1])).join("")}</tbody></table>${c.notas.map((n) => `<p class="peq nota">${esc(n)}</p>`).join("")}</div>`).join("");
  }
  if (!s.linhas.length) return `${titulo}<p>${esc(s.vazio ?? "")}</p>`;
  const colunas = colunasDaLista(s.linhas), ultima = colunas.length - 1;
  const total = `<tr class="total"><td colspan="${ultima}">${esc(d.colunas.total)}</td><td class="num">${esc(s.total)}</td></tr>`;
  return `${titulo}<table><thead>${linha(colunas.map((c) => d.colunas[c]), [ultima], "th")}</thead><tbody>${s.linhas.map((l) => linha(colunas.map((c) => l[c] ?? ""), [ultima])).join("")}${total}</tbody></table>${s.nota ? `<p class="peq nota">${esc(s.nota)}</p>` : ""}`;
}

export function documentoImpressao(d: DocumentoRelatorio, idioma: string): string {
  const itens = d.conferir.itens.length
    ? `<ul>${d.conferir.itens.map((i) => `<li><span class="quadradinho"></span>${esc(i.texto)}</li>`).join("")}</ul>`
    : `<p>${esc(d.conferir.vazio)}</p>`;
  return `<!DOCTYPE html>
<html lang="${esc(idioma)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(`${d.titulo} - ${d.dia}`)}</title><style>${CSS}</style></head>
<body>
<header><div><h1>${esc(d.titulo)}</h1><p>${esc(d.dia)}</p></div><div class="dir"><p class="loja">${esc(d.loja)}</p><p class="peq">${esc(d.gerado)}</p></div></header>
<div class="cartoes">${d.cartoes.map((c) => `<div class="cartao"><p class="peq">${esc(c.rotulo)}</p><strong>${esc(c.valor)}</strong><p class="peq">${esc(c.ajuda)}</p></div>`).join("")}</div>
<div class="conferir"><h2>${esc(d.conferir.titulo)}</h2>${itens}</div>
${d.secoes.map((s) => htmlSecao(s, d)).join("\n")}
<p class="peq" style="margin-top:6mm">${esc(d.rodapeQuem)}</p>
${getPrintScript()}
</body></html>`;
}
