// Gera as impressões da OS e das vendas com dados FICTÍCIOS (sem banco, sem rede) para a prova de
// "divisórias mais escuras e CNPJ formatado". Empacotado pelo run.sh (esbuild) duas vezes: com o src
// da origin/main (git archive) e com o de agora.
//
//   node gerar.mjs <pasta-saida> <pasta-src>
//
// Saída:
//   os/<modelo>__<caso>.html   corpo da OS A4 (Padrão, Tech, Personalizado n0/n2) — medir.mjs monta
//                              os dois caminhos do app (desktop e Android)
//   doc/<nome>__<caso>.html    documento completo: cupom 80 mm da OS, recibo da OS (A4/80 mm), recibo de
//                              recebimento (A4/80 mm), recibo novo de venda (A4), recibo antigo do PDV e da
//                              Reimpressão de Vendas (A4/80 mm, CSS tirado do próprio componente)
//   pdf/<a4|cupom>__<caso>.pdf jsPDF da OS
// Casos: com-cnpj (CNPJ e CPF gravados só com dígitos) e sem-cnpj; OS com 8 e 24 itens.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { OrdemServico } from "@/hooks/useOrdensServico";
import type { ConfiguracaoLoja, LayoutOSConfig } from "@/types/configuracao-loja";
import type { AvariasOS, ProdutoUtilizado, ServicoRealizado } from "@/types/ordem-servico";
import { ImpressaoA4Padrao } from "@/components/ordens/ImpressaoA4Padrao";
import { ImpressaoA4Tech } from "@/components/ordens/ImpressaoA4Tech";
import { ImpressaoA4Personalizado } from "@/components/ordens/recibo-personalizado/ImpressaoA4Personalizado";
import { ImpressaoCupom80mm } from "@/components/ordens/ImpressaoCupom80mm";
import { getCupom80mmOSPrintDocCSS, getThermalPrintCSS, resolvePaperSize } from "@/lib/paper-size-utils";
import { gerarOrdemServicoPDF, gerarOrdemServicoCupom80mmPDF } from "@/lib/gerarOrdemServicoPDF";
import { montarDocumentoReciboOS, type DadosReciboOS } from "@/lib/ordemServico/reciboOS";
import { gerarReciboRecebimentoHtml } from "@/lib/contas/reciboRecebimentoHtml";
import { ReciboVendaNovo } from "@/components/vendas/recibo-novo/ReciboVendaNovo";
import { documentoImpressaoReciboNovo } from "@/components/vendas/recibo-novo/impressaoReciboVendaNovo";
import { montarReciboVenda } from "@/lib/vendas/reciboVendaModelo";
import { entradaExemploRecibo, LOJA_EXEMPLO, CLIENTE_EXEMPLO } from "@/lib/vendas/reciboVendaExemplo";
import { cssCabecalhoRecibo, linhasDadosLoja, montarCabecalhoReciboHtml } from "@/lib/recibo/cabecalhoRecibo";
import { formatarTermoDispositivo } from "@/lib/termo-garantia-utils";

const AGORA_FIXO = new Date("2026-12-08T15:00:00.000Z").getTime();
const DataReal = Date;
class DataFixa extends DataReal {
  constructor(...args: ConstructorParameters<DateConstructor> | []) {
    if (args.length === 0) super(AGORA_FIXO);
    else super(...(args as ConstructorParameters<DateConstructor>));
  }
  static now() {
    return AGORA_FIXO;
  }
}
globalThis.Date = DataFixa as DateConstructor;

const SAIDA = path.resolve(process.argv[2] ?? "saida-divisorias-cnpj");
const SRC = path.resolve(process.argv[3] ?? "src");
for (const p of ["os", "doc", "pdf"]) mkdirSync(path.join(SAIDA, p), { recursive: true });

const CNPJ_DIGITOS = "12345678000195";
const CPF_DIGITOS = "12345678909";
const CASOS = { "com-cnpj": CNPJ_DIGITOS, "sem-cnpj": null } as const;

type Cliente = NonNullable<OrdemServico["cliente"]>;
const cliente = (comDoc: boolean): Cliente =>
  ({
    id: "cli-ficticio",
    nome: "Maria Aparecida dos Santos Oliveira",
    telefone: "11987654321",
    cpf: comDoc ? CPF_DIGITOS : null,
    endereco: "Rua das Flores", numero: "120", bairro: "Centro", cidade: "Campinas", estado: "SP", cep: null,
  }) as Cliente;

const TERMO = Array.from({ length: 8 }, (_, i) =>
  `${i + 1}. A garantia cobre exclusivamente o serviço e as peças descritas nesta ordem, pelo prazo indicado.`,
).join("\n");

const servicos = (n: number): ServicoRealizado[] =>
  Array.from({ length: n }, (_, i) => ({ id: `s${i}`, nome: `Serviço fictício número ${i + 1}`, preco: 50 + i, custo: 0, lucro: 50 + i }));
const produtos = (n: number): ProdutoUtilizado[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, nome: `Peça fictícia ${i + 1}`, tipo: "peca", quantidade: 1, preco_unitario: 30, custo_unitario: 10, preco_total: 30,
  }));

function ordem(itens: number, comDoc: boolean): OrdemServico {
  const avarias = {
    checklist: { entrada: { tela: true, bateria: false, camera: true, wifi: true }, saida: {} },
    avarias_visuais: [],
    servicos_realizados: servicos(Math.ceil(itens / 2)),
    produtos_utilizados: produtos(Math.floor(itens / 2)),
    custos_adicionais: [],
    dados_pagamento: { forma: "pix", desconto: 0, subtotal: 300, total: 300 },
  } as unknown as AvariasOS;
  return {
    id: "os-ficticia", numero_os: "4321", created_at: "2026-12-08T13:00:00.000Z", data_saida: null,
    defeito_relatado: "Tela quebrada, não liga", total: 300, status: "Entregue", forma_pagamento: "pix",
    dispositivo_modelo: "iPhone 14 Pro", dispositivo_imei: "356938035643809", dispositivo_tipo: "Smartphone",
    dispositivo_marca: "Apple", dispositivo_cor: "Preto", dispositivo_numero_serie: null,
    cliente_id: "cli-ficticio", funcionario_id: null, tipo_servico_id: null, tempo_garantia: 90,
    cliente: cliente(comDoc), avarias,
  } as unknown as OrdemServico;
}

const LAYOUT = {
  mostrar_logo_impressao: false, mostrar_checklist: true, mostrar_avarias: true, mostrar_senha: true,
  mostrar_assinaturas: true, mostrar_termos_condicoes: true, mostrar_fotos_impressao: false, termo_garantia: TERMO,
} as LayoutOSConfig;

const loja = (cnpj: string | null) =>
  ({
    id: "loja-ficticia", nome_loja: "Loja Fictícia de Teste", cnpj, endereco: "Rua Exemplo, 123 - São Paulo",
    telefone: "11999999999", logo_url: undefined, layout_os_config: LAYOUT,
  }) as unknown as ConfiguracaoLoja;

const semScript = (html: string) => html.replace(/<script>[\s\S]*?<\/script>/g, "");
const jspdf: Record<string, { paginas?: number; erro?: string }> = {};
const contarPaginas = (bytes: Uint8Array) => (Buffer.from(bytes).toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;
const escrever = (pasta: string, nome: string, conteudo: string) => writeFileSync(path.join(SAIDA, pasta, `${nome}.html`), conteudo);

// ── Recibos antigos do PDV e da Reimpressão: o CSS sai do próprio componente (template do <style>) ──
function cssDoComponente(arquivo: string, varTermica: string, formato: "a4" | "80mm"): string {
  const fonte = readFileSync(path.join(SRC, arquivo), "utf8");
  const ini = fonte.indexOf("<style>", fonte.indexOf("document.write(`<!DOCTYPE html>"));
  const fim = fonte.indexOf("</style>${scriptAlturaTermica", ini);
  if (ini < 0 || fim < 0) throw new Error(`<style> não encontrado em ${arquivo}`);
  const tpl = fonte.slice(ini + "<style>".length, fim);
  const cssTermico = getThermalPrintCSS(resolvePaperSize(formato));
  const f =new Function(varTermica, "formato", "cssCabecalhoRecibo", "cssTermico", "return `" + tpl + "`;");
  return f(formato !== "a4", formato, cssCabecalhoRecibo, cssTermico) as string;
}
// Estilos inline do JSX do PDV (o mesmo HTML vai para os dois formatos), lidos do fonte.
function inlinePDV() {
  const fonte = readFileSync(path.join(SRC, "components/pdv/DialogReciboPDV.tsx"), "utf8");
  const h3 = /<h3 style=\{\{ borderBottom: '([^']+)'/.exec(fonte)?.[1];
  const item = /borderBottom: index < dados\.itens\.length - 1 \? '([^']+)'/.exec(fonte)?.[1];
  if (!h3 || !item) throw new Error("estilo inline do PDV não encontrado");
  return { h3, item };
}
const TERMO_VENDA = "Aparelho vendido por {{loja}}, CNPJ {{loja_cnpj}}, ao cliente {{cliente}} (CPF {{cpf}}), com garantia de {{garantia_meses}}.";

function reciboAntigo(tipo: "pdv" | "reimpressao", formato: "a4" | "80mm", cnpj: string | null): string {
  const arquivo = tipo === "pdv" ? "components/pdv/DialogReciboPDV.tsx" : "components/vendas/DialogReimpressaoRecibo.tsx";
  const css = cssDoComponente(arquivo, tipo === "pdv" ? "isThermal" : "isThermalImpressao", formato);
  const l = loja(cnpj);
  const cab = montarCabecalhoReciboHtml({ logoSrc: null, nomeLoja: l.nome_loja, linhas: linhasDadosLoja(l) });
  const info = (r: string, v: string) => `<div class="recibo-info" style="display:flex;justify-content:space-between;margin:5px 0"><span>${r}</span><span>${v}</span></div>`;
  const cpf = cnpj ? CPF_DIGITOS : "";
  // O JSX do componente formata o CPF? (lido do fonte do lado medido: antes cru, depois formatado)
  const formata = /formatarDocumento\((dados\.cliente|clienteCompleto)\.cpf\)/.test(readFileSync(path.join(SRC, arquivo), "utf8"));
  const cpfExibido = cpf ? (formata ? cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : cpf) : "";
  let corpo = `<div class="recibo-header">${cab}<div class="recibo-titulo-bloco"><h2>RECIBO DE VENDA</h2><p>Nº VD-000101</p><p>Data: 08/12/2026 12:00</p></div></div>`;
  if (tipo === "pdv") {
    const s = inlinePDV();
    const itens = [1, 2, 3].map((i, idx) =>
      `<div class="item-venda" style="padding:8px 0;border-bottom:${idx < 2 ? s.item : "none"}"><div class="item-nome" style="font-weight:500">${i}. Item fictício ${i}</div><div class="item-detalhes"><span>1 x R$ 50,00</span><span>R$ 50,00</span></div></div>`).join("");
    corpo += `<div class="recibo-section"><h3 style="border-bottom:${s.h3};padding-bottom:5px;margin-bottom:10px">Dados do Cliente</h3>${info("Nome:", "Maria")}${cpfExibido ? info("CPF:", cpfExibido) : ""}</div>`;
    corpo += `<div class="recibo-section"><h3 style="border-bottom:${s.h3};padding-bottom:5px;margin-bottom:10px">Itens da Venda (3 itens)</h3>${itens}</div>`;
    corpo += `<div class="resumo-section" style="margin-top:20px;padding-top:15px;border-top:2px solid #000"><div class="resumo-linha total"><span>TOTAL</span><span>R$ 150,00</span></div></div>`;
    const termo = formatarTermoDispositivo(TERMO_VENDA, { loja: l.nome_loja, loja_cnpj: cnpj ?? undefined, cliente: "Maria", cpf: cpf || undefined, garantia_meses: "3 meses" });
    corpo += `<div class="termo-garantia-pdv-section" style="margin-top:20px"><h3>Termo de Garantia — iPhone</h3><div class="termo-garantia-pdv-texto">${termo}</div></div>`;
  } else {
    corpo += `<div class="recibo-section"><h3>Dados do Cliente</h3>${info("Nome:", "Maria")}${cpfExibido ? info("CPF:", cpfExibido) : ""}</div>`;
    corpo += `<div class="recibo-section"><h3>Itens</h3>${info("1x Item fictício", "R$ 50,00")}${info("2x Item fictício", "R$ 100,00")}</div>`;
    corpo += `<div class="recibo-total">${info("TOTAL", "R$ 150,00")}</div>`;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${corpo}</body></html>`;
}

for (const [caso, cnpj] of Object.entries(CASOS)) {
  const comDoc = cnpj !== null;
  const l = loja(cnpj);
  for (const n of [8, 24]) {
    const nome = `${caso}-${String(n).padStart(2, "0")}`;
    const os = ordem(n, comDoc);
    const props = { ordem: os, configuracaoLoja: l, layoutConfig: LAYOUT, termoGarantia: TERMO };
    escrever("os", `padrao__${nome}`, renderToStaticMarkup(<ImpressaoA4Padrao {...props} />));
    escrever("os", `tech__${nome}`, renderToStaticMarkup(<ImpressaoA4Tech {...props} />));
    for (const nivel of [0, 2] as const) {
      escrever("os", `personalizado-n${nivel}__${nome}`,
        renderToStaticMarkup(<ImpressaoA4Personalizado {...props} compactacao={{ nivel, agrupamento: "nenhum" }} />));
    }
    const cupom = renderToStaticMarkup(<ImpressaoCupom80mm ordem={os} configuracaoLoja={l} config80mm={{}} />);
    escrever("doc", `cupom-os__${nome}`,
      `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${getCupom80mmOSPrintDocCSS()}</style></head><body><div id="print-root">${cupom}</div></body></html>`);
    for (const [tipo, fn] of Object.entries({
      a4: async () => new Uint8Array(await (await gerarOrdemServicoPDF(os, l, "completo", {})).arrayBuffer()),
      cupom: async () => new Uint8Array(await (await gerarOrdemServicoCupom80mmPDF(os, l, [])).arrayBuffer()),
    })) {
      const chave = `${tipo}__${nome}`;
      try {
        const bytes = await fn();
        writeFileSync(path.join(SAIDA, "pdf", `${chave}.pdf`), bytes);
        jspdf[chave] = { paginas: contarPaginas(bytes) };
      } catch (e) {
        jspdf[chave] = { erro: String((e as Error)?.message ?? e) };
      }
    }
  }

  // Recibo da OS (Emitir recibo) e recibo de recebimento de conta
  const dadosOS: DadosReciboOS = {
    loja: { nome_loja: l.nome_loja, cnpj, telefone: "11999999999", endereco: "Rua Exemplo, 123 - São Paulo" },
    numeroOS: "4321", clienteNome: "Maria", dispositivo: "Apple iPhone 14 Pro", itens: ["Troca de tela", "Película"],
    emitidoEm: "08/12/2026 12:00", dataConclusao: "08/12/2026", recebido: 300, aReceber: 0, vencimentoSaldo: null,
  };
  for (const formato of ["a4", "80mm"] as const) {
    escrever("doc", `recibo-os-${formato}__${caso}`, semScript(montarDocumentoReciboOS(dadosOS, formato, null)));
    escrever("doc", `recebimento-${formato}__${caso}`, semScript(gerarReciboRecebimentoHtml({
      loja: { nome_loja: l.nome_loja, cnpj, endereco: "Rua Exemplo, 123", telefone: "11999999999" },
      clienteNome: "Maria", referencia: "OS #4321", osNumero: "4321", numeroRecibo: "ab12cd34", valorPagamento: 100,
      formaPagamento: "pix", dataPagamento: "2026-12-08", valorTotalConta: 300, totalPago: 100, saldoRestante: 200, formato,
    })));
    escrever("doc", `pdv-${formato}__${caso}`, reciboAntigo("pdv", formato, cnpj));
    escrever("doc", `reimpressao-${formato}__${caso}`, reciboAntigo("reimpressao", formato, cnpj));
  }
  // Recibo novo de venda (A4): com garantia (termo) e com troca
  for (const ex of ["com-garantia", "com-troca"] as const) {
    const entrada = entradaExemploRecibo(ex, { loja: { ...LOJA_EXEMPLO, logo_url: null, cnpj } });
    entrada.cliente = comDoc ? { ...CLIENTE_EXEMPLO, cpf: CPF_DIGITOS } : { ...CLIENTE_EXEMPLO, cpf: null };
    const html = renderToStaticMarkup(<ReciboVendaNovo modelo={montarReciboVenda(entrada)} />);
    escrever("doc", `venda-novo-${ex}__${caso}`, semScript(documentoImpressaoReciboNovo(html, "Recibo")));
  }
}
writeFileSync(path.join(SAIDA, "jspdf.json"), JSON.stringify(jspdf, null, 2));
console.log(`gerado em ${SAIDA}`);
