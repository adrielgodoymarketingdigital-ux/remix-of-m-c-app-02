// Gera as impressões da OS com dados FICTÍCIOS (sem banco, sem rede) para a prova
// do texto da forma de pagamento nas impressões (Fase 3 do pagamento em duas formas e
// fix "nome da forma de pagamento e entrada").
// Empacotado pelo run.sh (esbuild) duas vezes: com o src da origin/main e com o de agora.
//
//   node gerar.mjs <pasta-saida>
//
// Saída: html/<modelo>__<os>.html  (A4 Padrão, Tech, Personalizado n0-n3, cupom 80 mm, OSPrintLayout)
//        pdf/<a4|cupom>__<os>.pdf  (jsPDF: gerarOrdemServicoPDF completo e cupom 80 mm)
//        jspdf.json                páginas de cada PDF (ou o erro)
//
// OS (pagamento):
//   uma                1 forma (dinheiro)              → só a linha da forma muda (dinheiro → Dinheiro)
//   uma-pix            1 forma (pix)                   → só a linha da forma muda (pix → PIX)
//   duas               120 = 70 dinheiro + 50 pix
//   entrada            total 200, entrada 80 pix; saldo 120 = 70 dinheiro + 50 pix
//   entrada-uma        total 120, entrada 50 pix; saldo 70 dinheiro
//   entrada-sem-forma  total 120, entrada 50 SEM forma gravada (OS Simplificada); saldo 70 pix
//   longa              99.999,99 = 50.000,00 crédito parcelado + 49.999,99 a prazo
//   longa-entrada      199.999,98 = entrada 99.999,99 crédito parcelado + 50.000,00 crédito parcelado
//                      + 49.999,99 a prazo (pior largura)
// Densidade: n itens (serviços + peças) de 0 a 40, termo longo — atravessa o limite da folha.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { OrdemServico } from "@/hooks/useOrdensServico";
import type { ConfiguracaoLoja, LayoutOSConfig } from "@/types/configuracao-loja";
import type { AvariasOS, ProdutoUtilizado, ServicoRealizado } from "@/types/ordem-servico";
import { ImpressaoA4Padrao } from "@/components/ordens/ImpressaoA4Padrao";
import { ImpressaoA4Tech } from "@/components/ordens/ImpressaoA4Tech";
import { ImpressaoA4Personalizado } from "@/components/ordens/recibo-personalizado/ImpressaoA4Personalizado";
import { ImpressaoCupom80mm } from "@/components/ordens/ImpressaoCupom80mm";
import { OSPrintLayout } from "@/components/ordens/OSPrintLayout";
import { getCupom80mmOSPrintDocCSS } from "@/lib/paper-size-utils";
import { gerarOrdemServicoPDF, gerarOrdemServicoCupom80mmPDF } from "@/lib/gerarOrdemServicoPDF";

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

const SAIDA = path.resolve(process.argv[2] ?? "saida-pagamento-duplo-exibicao");
mkdirSync(path.join(SAIDA, "html"), { recursive: true });
mkdirSync(path.join(SAIDA, "pdf"), { recursive: true });
const jspdf: Record<string, { paginas?: number; erro?: string; texto?: string }> = {};
const contarPaginas = (bytes: Uint8Array) => (Buffer.from(bytes).toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;
async function pdfs(nomeOS: string, os: OrdemServico, loja: ConfiguracaoLoja) {
  const gerar = {
    a4: async () => new Uint8Array(await (await gerarOrdemServicoPDF(os, loja, "completo", {})).arrayBuffer()),
    cupom: async () => new Uint8Array(await (await gerarOrdemServicoCupom80mmPDF(os, loja, [])).arrayBuffer()),
  };
  for (const [tipo, fn] of Object.entries(gerar)) {
    const chave = `${tipo}__${nomeOS}`;
    try {
      const bytes = await fn();
      writeFileSync(path.join(SAIDA, "pdf", `${chave}.pdf`), bytes);
      jspdf[chave] = { paginas: contarPaginas(bytes) };
    } catch (e) {
      jspdf[chave] = { erro: String((e as Error)?.message ?? e) };
    }
  }
}

type Cliente = NonNullable<OrdemServico["cliente"]>;
const CLIENTE: Cliente = {
  id: "cli-ficticio",
  nome: "Maria Aparecida dos Santos Oliveira",
  telefone: "11987654321",
  cpf: "12345678909",
  endereco: "Rua das Flores", numero: "120", bairro: "Centro", cidade: "Campinas", estado: "SP", cep: null,
} as Cliente;

const TERMO_LONGO = Array.from({ length: 14 }, (_, i) =>
  `${i + 1}. A garantia cobre exclusivamente o serviço e as peças descritas nesta ordem, pelo prazo indicado, não cobrindo quedas, contato com líquidos, mau uso ou intervenção de terceiros.`,
).join("\n");

function servicos(n: number): ServicoRealizado[] {
  return Array.from({ length: n }, (_, i) => ({ id: `s${i}`, nome: `Serviço fictício número ${i + 1} com descrição`, preco: 50 + i, custo: 0, lucro: 50 + i }));
}
function produtos(n: number): ProdutoUtilizado[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, nome: `Peça fictícia ${i + 1}`, tipo: "peca", quantidade: 1, preco_unitario: 30, custo_unitario: 10, preco_total: 30,
  }));
}

interface Pagamento {
  total: number;
  forma: string;
  entrada?: number;
  formaEntrada?: string;
  segunda?: { forma: string; valor: number };
}
const PAGAMENTOS: Record<string, Pagamento> = {
  uma: { total: 120, forma: "dinheiro" },
  "uma-pix": { total: 120, forma: "pix" },
  duas: { total: 120, forma: "dinheiro", segunda: { forma: "pix", valor: 50 } },
  entrada: { total: 200, forma: "dinheiro", entrada: 80, formaEntrada: "pix", segunda: { forma: "pix", valor: 50 } },
  "entrada-uma": { total: 120, forma: "dinheiro", entrada: 50, formaEntrada: "pix" },
  "entrada-sem-forma": { total: 120, forma: "pix", entrada: 50 },
  longa: { total: 99999.99, forma: "credito_parcelado", segunda: { forma: "a_prazo", valor: 49999.99 } },
  "longa-entrada": {
    total: 199999.98, forma: "credito_parcelado", entrada: 99999.99, formaEntrada: "credito_parcelado",
    segunda: { forma: "a_prazo", valor: 49999.99 },
  },
};

function ordem(p: Pagamento, itens: number): OrdemServico {
  const avarias: AvariasOS = {
    checklist: { entrada: { tela: true, bateria: false, camera: true, wifi: true, bluetooth: false, alto_falante: true }, saida: {} },
    avarias_visuais: [],
    servicos_realizados: servicos(Math.ceil(itens / 2)),
    produtos_utilizados: produtos(Math.floor(itens / 2)),
    custos_adicionais: [],
    dados_pagamento: {
      forma: p.forma, desconto: 0, subtotal: p.total, total: p.total,
      ...(p.entrada ? { entrada: p.entrada, saldo: p.total - p.entrada } : {}),
      ...(p.formaEntrada ? { forma_pagamento_entrada: p.formaEntrada } : {}),
      ...(p.segunda ? { segunda_forma: p.segunda.forma, valor_segunda_forma: p.segunda.valor } : {}),
      ...(p.forma === "credito_parcelado" ? { parcelas: 3 } : {}),
    },
  } as unknown as AvariasOS;
  return {
    id: "os-ficticia",
    numero_os: "4321",
    created_at: "2026-12-08T13:00:00.000Z",
    data_saida: null,
    defeito_relatado: "Tela quebrada, não liga",
    total: p.total,
    status: "Entregue",
    forma_pagamento: p.forma,
    ...(p.segunda ? { segunda_forma_pagamento: p.segunda.forma, valor_segunda_forma: p.segunda.valor } : {}),
    dispositivo_modelo: "iPhone 14 Pro",
    dispositivo_imei: "356938035643809",
    dispositivo_tipo: "Smartphone",
    dispositivo_marca: "Apple",
    dispositivo_cor: "Preto",
    dispositivo_numero_serie: null,
    cliente_id: "cli-ficticio",
    funcionario_id: null,
    tipo_servico_id: null,
    tempo_garantia: 90,
    cliente: CLIENTE,
    avarias,
  } as unknown as OrdemServico;
}

const LAYOUT: LayoutOSConfig = {
  mostrar_logo_impressao: false,
  mostrar_checklist: true,
  mostrar_avarias: true,
  mostrar_senha: true,
  mostrar_assinaturas: true,
  mostrar_termos_condicoes: true,
  mostrar_fotos_impressao: false,
  termo_garantia: TERMO_LONGO,
} as LayoutOSConfig;

const LOJA = {
  id: "loja-ficticia",
  nome_loja: "Loja Fictícia de Teste",
  cnpj: "00.000.000/0001-00",
  endereco: "Rua Exemplo, 123 - São Paulo",
  telefone: "11999999999",
  logo_url: undefined,
  layout_os_config: LAYOUT,
} as unknown as ConfiguracaoLoja;

const ITENS = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40];
let total = 0;
for (const [nomePag, pag] of Object.entries(PAGAMENTOS)) {
  for (const n of ITENS) {
    const nomeOS = `${nomePag}-${String(n).padStart(2, "0")}`;
    const os = ordem(pag, n);
    const props = { ordem: os, configuracaoLoja: LOJA, layoutConfig: LAYOUT, termoGarantia: TERMO_LONGO };
    const html: Record<string, string> = {
      padrao: renderToStaticMarkup(<ImpressaoA4Padrao {...props} />),
      tech: renderToStaticMarkup(<ImpressaoA4Tech {...props} />),
      osprint: renderToStaticMarkup(<OSPrintLayout {...props} />),
    };
    for (const nivel of [0, 1, 2, 3] as const) {
      html[`personalizado-n${nivel}`] = renderToStaticMarkup(
        <ImpressaoA4Personalizado {...props} compactacao={{ nivel, agrupamento: "nenhum" }} />,
      );
    }
    const cupom = renderToStaticMarkup(<ImpressaoCupom80mm ordem={os} configuracaoLoja={LOJA} config80mm={{}} />);
    html.cupom = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${getCupom80mmOSPrintDocCSS()}</style></head><body><div id="print-root">${cupom}</div></body></html>`;
    for (const [modelo, corpo] of Object.entries(html)) writeFileSync(path.join(SAIDA, "html", `${modelo}__${nomeOS}.html`), corpo);
    await pdfs(nomeOS, os, LOJA);
    total++;
  }
}
writeFileSync(path.join(SAIDA, "jspdf.json"), JSON.stringify(jspdf, null, 2));
console.log(`gerado: ${total} OS em ${SAIDA}`);
