// "Mostrar só o total no recibo": cada documento do cliente, ligado e desligado.
// Render sem navegador (react-dom/server) e PDFs reais do jsPDF (texto sem compressão).
// Uso: node scripts/testes-os-separar-peca/build.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { ImpressaoA4Padrao } from "@/components/ordens/ImpressaoA4Padrao";
import { ImpressaoA4Tech } from "@/components/ordens/ImpressaoA4Tech";
import { ImpressaoCupom80mm } from "@/components/ordens/ImpressaoCupom80mm";
import { OSPrintLayout } from "@/components/ordens/OSPrintLayout";
import { ImpressaoA4Personalizado } from "@/components/ordens/recibo-personalizado/ImpressaoA4Personalizado";
import { montarDadosReciboOSPersonalizado } from "@/lib/ordemServico/reciboOSPersonalizadoModelo";
import { montarDadosReciboOS, montarBodyReciboOS } from "@/lib/ordemServico/reciboOS";
import { gerarOrdemServicoCupom80mmPDF, gerarOrdemServicoPDF } from "@/lib/gerarOrdemServicoPDF";
import type { OrdemServico } from "@/hooks/useOrdensServico";
import type { ConfiguracaoLoja, LayoutOSConfig } from "@/types/configuracao-loja";

// OS depois de "Separar a peça": serviço 120 (mão de obra) + peça avulsa 180 + película do cadastro 30.
const avarias = {
  servicos_realizados: [
    { id: "s1", nome: "Troca de tela", preco: 120, custo: 0, peca_valor: 0, lucro: 120, custo_confirmado: true },
    { id: "s2", nome: "Limpeza interna", preco: 50, custo: 0, lucro: 50 },
  ],
  produtos_utilizados: [
    { id: "avulso-1", nome: "Tela iPhone 11 avulsa", tipo: "peca", quantidade: 1, preco_unitario: 180, custo_unitario: 120, preco_total: 180, avulso: true, separado_da_linha: "0" },
    { id: "prod-1", nome: "Pelicula 3D", tipo: "produto", quantidade: 1, preco_unitario: 30, custo_unitario: 5, preco_total: 30 },
  ],
};
const ordem = {
  id: "os-1", numero_os: "123", status: "entregue", total: 380, avarias,
  dispositivo_tipo: "Celular", dispositivo_marca: "Apple", dispositivo_modelo: "iPhone 11",
  defeito_relatado: "Tela quebrada", created_at: "2026-12-20T12:00:00Z", data_saida: "2026-12-21T12:00:00Z",
  cliente: { nome: "Cliente Teste", telefone: null, cpf: null },
} as unknown as OrdemServico;

const BASE: LayoutOSConfig = {
  mostrar_logo_impressao: false, mostrar_checklist: false, mostrar_avarias: false, mostrar_senha: false,
  mostrar_assinaturas: false, mostrar_termos_condicoes: false,
};
const layout = (juntar: boolean): LayoutOSConfig => ({ ...BASE, ...(juntar ? { juntar_peca_separada_recibo: true } : {}) });
const loja = (juntar: boolean) => ({ nome_loja: "Loja Teste", layout_os_config: layout(juntar) }) as unknown as ConfiguracaoLoja;

const PECA = "Tela iPhone 11 avulsa";
// Sem letras: separadores de milhar/espaço variam entre ambientes.
const tem = (texto: string, valor: string) => texto.replace(/\s|&nbsp;/g, "").includes(valor.replace(/\s/g, ""));

/** Desligada: peça em linha própria e serviço 120. Ligada: sem a peça, serviço 300. Total 380 nos dois. */
function conferir(nome: string, desligado: string, ligado: string, opcoes: { total?: boolean; valores?: boolean } = {}) {
  const { total = true, valores = true } = opcoes;
  assert.ok(desligado.includes(PECA), `${nome} desligado: mostra a peça`);
  assert.ok(!ligado.includes(PECA), `${nome} ligado: esconde a peça`);
  assert.ok(ligado.includes("Pelicula 3D"), `${nome} ligado: produto do cadastro continua`);
  assert.ok(ligado.includes("Troca de tela"), `${nome} ligado: serviço continua`);
  if (valores) {
    assert.ok(tem(desligado, "120,00"), `${nome} desligado: mão de obra 120`);
    assert.ok(tem(ligado, "300,00"), `${nome} ligado: serviço 300`);
    assert.ok(!tem(desligado, "300,00"), `${nome} desligado: sem 300`);
  }
  if (total) {
    assert.ok(tem(desligado, "380,00"), `${nome} desligado: total 380`);
    assert.ok(tem(ligado, "380,00"), `${nome} ligado: total 380`);
  }
}

test("A4 Padrão", () => {
  const r = (j: boolean) => renderToStaticMarkup(<ImpressaoA4Padrao ordem={ordem} configuracaoLoja={loja(j)} layoutConfig={layout(j)} termoGarantia="" />);
  conferir("A4 Padrão", r(false), r(true));
});

test("A4 Tech", () => {
  const r = (j: boolean) => renderToStaticMarkup(<ImpressaoA4Tech ordem={ordem} configuracaoLoja={loja(j)} layoutConfig={layout(j)} termoGarantia="" />);
  conferir("A4 Tech", r(false), r(true));
});

test("Cupom 80mm (impressão)", () => {
  const r = (j: boolean) => renderToStaticMarkup(<ImpressaoCupom80mm ordem={ordem} configuracaoLoja={loja(j)} />);
  conferir("Cupom 80mm", r(false), r(true));
});

test("OSPrintLayout", () => {
  const r = (j: boolean) => renderToStaticMarkup(<OSPrintLayout ordem={ordem} configuracaoLoja={loja(j)} layoutConfig={layout(j)} termoGarantia="" />);
  conferir("OSPrintLayout", r(false), r(true));
});

test("Recibo A4 personalizado (modelo e render)", () => {
  const d = (j: boolean) => montarDadosReciboOSPersonalizado(ordem, layout(j));
  assert.deepEqual(d(false).produtos.map((p) => p.nome), [PECA, "Pelicula 3D"]);
  assert.deepEqual(d(true).produtos.map((p) => p.nome), ["Pelicula 3D"]);
  assert.deepEqual(d(true).servicos.map((s) => s.preco), [300, 50]);
  const r = (j: boolean) => renderToStaticMarkup(<ImpressaoA4Personalizado ordem={ordem} configuracaoLoja={loja(j)} layoutConfig={layout(j)} termoGarantia="" />);
  conferir("A4 personalizado", r(false), r(true));
});

test("Recibo de pagamento da OS (lista só nomes): peça avulsa não vira item com a opção", () => {
  const rec = { recebido: 380, aReceber: 0, vencimentoSaldo: null };
  const d = (j: boolean) => montarDadosReciboOS(ordem, rec as never, { nome_loja: "Loja Teste" }, null, [], j);
  assert.deepEqual(d(false).itens, ["Troca de tela", "Limpeza interna", PECA, "Pelicula 3D"]);
  assert.deepEqual(d(true).itens, ["Troca de tela", "Limpeza interna", "Pelicula 3D"]);
  // Padrão do parâmetro = desligado (chamadas antigas não mudam).
  assert.deepEqual(montarDadosReciboOS(ordem, rec as never, { nome_loja: "Loja Teste" }).itens, d(false).itens);
  assert.ok(montarBodyReciboOS(d(false), null).includes(PECA));
  assert.ok(!montarBodyReciboOS(d(true), null).includes(PECA));
});

test("PDF completo (o mesmo enviado por WhatsApp)", async () => {
  const r = async (j: boolean) => (await gerarOrdemServicoPDF(ordem, loja(j))).text();
  conferir("PDF A4", await r(false), await r(true));
});

test("PDF cupom 80mm", async () => {
  const r = async (j: boolean) => (await gerarOrdemServicoCupom80mmPDF(ordem, loja(j))).text();
  conferir("PDF 80mm", await r(false), await r(true));
});
