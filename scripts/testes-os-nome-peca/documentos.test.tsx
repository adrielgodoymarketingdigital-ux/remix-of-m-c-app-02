// Documento "separado": o nome editado da peça separada é o que sai na impressão
// e nos PDFs (eles já usam p.nome; nada nos documentos mudou). "Só o total"
// continua escondendo a peça. Uso: bash scripts/testes-os-nome-peca/run.sh
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { ImpressaoA4Padrao } from "@/components/ordens/ImpressaoA4Padrao";
import { ImpressaoA4Tech } from "@/components/ordens/ImpressaoA4Tech";
import { ImpressaoCupom80mm } from "@/components/ordens/ImpressaoCupom80mm";
import { OSPrintLayout } from "@/components/ordens/OSPrintLayout";
import { gerarOrdemServicoCupom80mmPDF, gerarOrdemServicoPDF } from "@/lib/gerarOrdemServicoPDF";
import { renomearPecaSeparada } from "@/lib/ordemServico/separarPecaOS";
import type { OrdemServico } from "@/hooks/useOrdensServico";
import type { ConfiguracaoLoja, LayoutOSConfig } from "@/types/configuracao-loja";

const ANTIGO = "Peca - Troca de Bateria iPhone 13 1 Linha";
const NOVO = "Bateria iPhone 13 Original";

const produtosAntes = [
  { id: "avulso-1", nome: ANTIGO, tipo: "peca" as const, quantidade: 1, preco_unitario: 150, custo_unitario: 90, preco_total: 150, avulso: true, separado_da_linha: "0" },
  { id: "prod-1", nome: "Pelicula 3D", tipo: "produto" as const, quantidade: 1, preco_unitario: 30, custo_unitario: 5, preco_total: 30 },
];
// O mesmo caminho da tela: renomear no estado da OS.
const r = renomearPecaSeparada(produtosAntes, "avulso-1", NOVO);
assert.ok(r.ok);
const produtos = r.ok ? r.produtos : [];

const ordem = {
  id: "os-1", numero_os: "123", status: "entregue", total: 280,
  avarias: {
    servicos_realizados: [{ id: "s1", nome: "Troca de bateria", preco: 100, custo: 0, peca_valor: 0, lucro: 100, custo_confirmado: true }],
    produtos_utilizados: produtos,
  },
  dispositivo_tipo: "Celular", dispositivo_marca: "Apple", dispositivo_modelo: "iPhone 13",
  defeito_relatado: "Bateria viciada", created_at: "2026-12-20T12:00:00Z", data_saida: "2026-12-21T12:00:00Z",
  cliente: { nome: "Cliente Teste", telefone: null, cpf: null },
} as unknown as OrdemServico;

const BASE: LayoutOSConfig = {
  mostrar_logo_impressao: false, mostrar_checklist: false, mostrar_avarias: false, mostrar_senha: false,
  mostrar_assinaturas: false, mostrar_termos_condicoes: false,
};
const layout = (juntar: boolean): LayoutOSConfig => ({ ...BASE, ...(juntar ? { juntar_peca_separada_recibo: true } : {}) });
const loja = (juntar: boolean) => ({ nome_loja: "Loja Teste", layout_os_config: layout(juntar) }) as unknown as ConfiguracaoLoja;

function conferir(nome: string, separado: string, total: string) {
  assert.ok(separado.includes(NOVO), `${nome} separado: mostra o nome editado`);
  assert.ok(!separado.includes(ANTIGO), `${nome} separado: sem o nome antigo`);
  assert.ok(!total.includes(NOVO), `${nome} só o total: peça junto do serviço (regra intocada)`);
  assert.ok(total.includes("Pelicula 3D"), `${nome} só o total: produto do cadastro continua`);
}

test("A4 Padrão", () => {
  const h = (j: boolean) => renderToStaticMarkup(<ImpressaoA4Padrao ordem={ordem} configuracaoLoja={loja(j)} layoutConfig={layout(j)} termoGarantia="" />);
  conferir("A4 Padrão", h(false), h(true));
});

test("A4 Tech", () => {
  const h = (j: boolean) => renderToStaticMarkup(<ImpressaoA4Tech ordem={ordem} configuracaoLoja={loja(j)} layoutConfig={layout(j)} termoGarantia="" />);
  conferir("A4 Tech", h(false), h(true));
});

test("Cupom 80mm (impressão)", () => {
  const h = (j: boolean) => renderToStaticMarkup(<ImpressaoCupom80mm ordem={ordem} configuracaoLoja={loja(j)} />);
  conferir("Cupom 80mm", h(false), h(true));
});

test("OSPrintLayout", () => {
  const h = (j: boolean) => renderToStaticMarkup(<OSPrintLayout ordem={ordem} configuracaoLoja={loja(j)} layoutConfig={layout(j)} termoGarantia="" />);
  conferir("OSPrintLayout", h(false), h(true));
});

test("PDF completo (o mesmo enviado por WhatsApp)", async () => {
  const t = async (j: boolean) => (await gerarOrdemServicoPDF(ordem, loja(j))).text();
  conferir("PDF A4", await t(false), await t(true));
});

test("PDF cupom 80mm", async () => {
  const t = async (j: boolean) => (await gerarOrdemServicoCupom80mmPDF(ordem, loja(j))).text();
  conferir("PDF 80mm", await t(false), await t(true));
});
