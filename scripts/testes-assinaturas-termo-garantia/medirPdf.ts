// deno run -A --no-check --config scripts/testes-assinaturas-termo-garantia/deno.json \
//   scripts/testes-assinaturas-termo-garantia/medirPdf.ts [ref-git]
// PDF A4 do recibo de venda / termo de garantia de dispositivo nos cenários de
// cenariosPdf.ts: nº de folhas e se as assinaturas ficam sozinhas, ANTES
// (gerarReciboVendaPDF.ts da ref, padrão origin/main) e DEPOIS (a árvore atual).
import { fromFileUrl, join } from "jsr:@std/path@1";
import { docsCriados, limparRegistro } from "./jspdfInstrumentado.ts";
import { analisarPdf, type AnalisePdf } from "./analisePdf.ts";
import { todosCenarios } from "./cenariosPdf.ts";
import { gerarReciboVendaPDF as gerarDepois } from "../../src/lib/gerarReciboVendaPDF.ts";

type Gerar = typeof gerarDepois;
const AQUI = fromFileUrl(new URL(".", import.meta.url));
const REF = Deno.args[0] ?? "origin/main";

async function gitShow(ref: string, caminho: string): Promise<string | null> {
  const { code, stdout } = await new Deno.Command("git", { args: ["--no-pager", "show", `${ref}:${caminho}`], cwd: AQUI, stderr: "null" }).output();
  return code === 0 ? new TextDecoder().decode(stdout) : null;
}

/**
 * gerarReciboVendaPDF da ref. O módulo de compactação (níveis, escalas) também
 * vem da ref quando ela o tem — senão o "antes" usaria as escalas da árvore atual.
 */
export async function carregarReferencia(ref: string): Promise<Gerar> {
  const fonte = await gitShow(ref, "src/lib/gerarReciboVendaPDF.ts");
  if (fonte === null) throw new Error(`${ref} sem src/lib/gerarReciboVendaPDF.ts`);
  const marca = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const arquivo = join(AQUI, `.referencia-${marca}.ts`);
  const arquivoCompactacao = join(AQUI, `.referencia-${marca}-compactacao.ts`);
  const compactacao = await gitShow(ref, "src/lib/recibo/compactacaoReciboVendaA4.ts");
  let codigo = fonte;
  if (compactacao !== null) {
    await Deno.writeTextFile(arquivoCompactacao, compactacao);
    codigo = fonte.replaceAll('"@/lib/recibo/compactacaoReciboVendaA4"', `"./.referencia-${marca}-compactacao.ts"`);
  }
  await Deno.writeTextFile(arquivo, codigo);
  try {
    return (await import(`file://${arquivo}`)).gerarReciboVendaPDF;
  } finally {
    await Deno.remove(arquivo);
    if (compactacao !== null) await Deno.remove(arquivoCompactacao);
  }
}

/** SAIDA_PDF=<pasta>: grava também os PDFs (antes-<cenário>.pdf / depois-<cenário>.pdf). */
const SAIDA_PDF = Deno.env.get("SAIDA_PDF");

export async function medir(gerar: Gerar, dados: Parameters<Gerar>[0], arquivo?: string): Promise<AnalisePdf & { docs: number }> {
  limparRegistro();
  const blob = await gerar(dados);
  if (SAIDA_PDF && arquivo) await Deno.writeFile(join(SAIDA_PDF, arquivo), new Uint8Array(await blob.arrayBuffer()));
  const docs = docsCriados.length;
  return { ...analisarPdf(docsCriados[docs - 1]), docs };
}

/** Nível de compactação pelo passo das linhas do termo (ESCALAS_PDF_A4: 4 / 3,5 / 3,1 / 3,25). */
export const nivelPeloPasso = (passo: number) => (passo >= 3.95 ? 0 : passo >= 3.45 ? 1 : passo >= 3.2 ? 3 : 2);

if (import.meta.main) {
  const gerarAntes = await carregarReferencia(REF);
  const sn = (b: boolean) => (b ? "SIM" : "não");
  console.log(`| cenário | ANTES folhas | ANTES assinatura sozinha? | DEPOIS folhas | DEPOIS assinatura sozinha? | DEPOIS nível | DEPOIS linhas do termo junto | fonte termo (pt) | textos iguais? |`);
  console.log(`|---|---|---|---|---|---|---|---|---|`);
  let problemas = 0;
  for (const c of todosCenarios()) {
    const a = await medir(gerarAntes, c.dados, `antes-${c.id}.pdf`);
    const d = await medir(gerarDepois, c.dados, `depois-${c.id}.pdf`);
    const iguais = JSON.stringify(a.textos) === JSON.stringify(d.textos);
    if (d.assinaturaSozinha || d.folhaSoRodape || !iguais || d.maiorYConteudo > 280 || d.fonteTermoPt < 7) problemas++;
    console.log(`| ${c.id} | ${a.folhas} | ${sn(a.assinaturaSozinha)}${a.assinaturaSozinha ? ` (folha ${a.folhaAssinaturas})` : ""} | ${d.folhas} | ${sn(d.assinaturaSozinha)} | ${nivelPeloPasso(d.passoTermoMm)}${d.folhas > 1 ? " + junto" : ""} | ${d.linhasTermoNaFolhaAssinaturas} | ${d.fonteTermoPt} | ${iguais ? "sim" : "NÃO"} |`);
  }
  console.log(problemas ? `\n${problemas} cenário(s) com problema` : "\nOK: assinatura nunca sozinha, nenhuma folha só com rodapé, nenhum texto sumiu, termo >= 7 pt");
  Deno.exit(problemas ? 1 : 0);
}
