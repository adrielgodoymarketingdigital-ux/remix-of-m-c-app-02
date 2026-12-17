// Perfil da loja com CPF (loja sem CNPJ). Rodar: bash scripts/testes-perfil-cpf/testar.sh
// CPFs e CNPJs de exemplo, inventados (válidos só pelos dígitos verificadores).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import i18next from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import { cpfValido, soDigitosCpf } from "@/lib/cpf";
import {
  documentoLojaExibicao,
  linhaDocumentoLoja,
  tipoDocumentoLoja,
  valorDocumentoLoja,
  varsTermoDocumentoLoja,
} from "@/lib/documentoLoja";
import {
  criarResolverPerfil,
  dadosPerfilParaSalvar,
  type FormPerfilLoja,
} from "@/lib/configuracaoLoja/perfilLojaForm";
import { validarConfiguracaoParaRecibos } from "@/lib/configuracaoLoja/validarParaRecibos";
import { pendenciasConexao } from "@/lib/fiscal/consultaCnpj";
import { linhasDadosLoja } from "@/lib/recibo/cabecalhoRecibo";
import { montarBodyReciboOS, type DadosReciboOS } from "@/lib/ordemServico/reciboOS";
import { gerarReciboRecebimentoHtml } from "@/lib/contas/reciboRecebimentoHtml";
import { formatarTermoDispositivo, LAYOUT_PADRAO } from "@/lib/termo-garantia-utils";
import { previaTextoGarantia } from "@/lib/garantias/previa";
import { montarReciboVenda, type EntradaReciboVenda } from "@/lib/vendas/reciboVendaModelo";
import { ReciboVendaNovo } from "@/components/vendas/recibo-novo/ReciboVendaNovo";
import { FormularioPerfilLoja } from "@/components/configuracoes/FormularioPerfilLoja";
import { ImpressaoCupom80mm } from "@/components/ordens/ImpressaoCupom80mm";
import { ImpressaoA4Padrao } from "@/components/ordens/ImpressaoA4Padrao";
import { AvisoPerfilCpf } from "@/components/fiscal/AvisoPerfilCpf";
import { MemoryRouter } from "react-router-dom";
import type { ConfiguracaoLoja } from "@/types/configuracao-loja";
import type { OrdemServico } from "@/hooks/useOrdensServico";

const CPF = "52998224725";
const CPF_MASC = "529.982.247-25";
const CNPJ = "11222333000181";
const CNPJ_MASC = "11.222.333/0001-81";

await i18next.use(initReactI18next).init({
  lng: "pt-BR",
  fallbackLng: "pt-BR",
  ns: ["configuracoes"],
  defaultNS: "configuracoes",
  resources: { "pt-BR": { configuracoes: configuracoesPtBR } },
  interpolation: { escapeValue: false },
});
const t = (k: string) => i18next.t(k, { ns: "configuracoes" });

// Linha de configuracoes_loja antes da migration (sem tipo_documento/cpf) e depois.
const LOJA_BASE: ConfiguracaoLoja = {
  id: "loja-1",
  nome_loja: "Loja Exemplo",
  razao_social: "Loja Exemplo LTDA",
  cnpj: CNPJ,
  telefone: "11999990000",
  email: "contato@exemplo.teste",
  endereco: "Rua A, 1",
  cep: "01001000",
  logradouro: "Rua A",
  numero: "1",
  bairro: "Centro",
  cidade: "São Paulo",
  estado: "SP",
};
const LOJA_CNPJ_POS_MIGRATION: ConfiguracaoLoja = { ...LOJA_BASE, tipo_documento: "cnpj", cpf: null };
// CPF escolhido depois de já ter CNPJ: o cnpj antigo fica na linha, mas não vale.
const LOJA_CPF: ConfiguracaoLoja = { ...LOJA_BASE, razao_social: "", tipo_documento: "cpf", cpf: CPF };

const FORM_BASE: FormPerfilLoja = {
  tipo_documento: "cnpj",
  nome_loja: "Loja Exemplo",
  razao_social: "Loja Exemplo LTDA",
  cnpj: CNPJ_MASC,
  cpf: "",
  cep: "01001-000",
  logradouro: "Rua A",
  numero: "1",
  complemento: "",
  bairro: "Centro",
  cidade: "São Paulo",
  estado: "SP",
  telefone: "(11) 99999-0000",
  whatsapp: "",
  email: "contato@exemplo.teste",
  inscricao_estadual: "",
  inscricao_municipal: "",
  site: "",
  horario_funcionamento: "",
  instagram: "",
  facebook: "",
};

const resolver = criarResolverPerfil(t);
const validar = async (valores: FormPerfilLoja) =>
  resolver(valores, undefined, { fields: {}, shouldUseNativeValidation: false });

// ── CPF ────────────────────────────────────────────────────────────────────

test("cpfValido: CPFs válidos (com e sem máscara)", () => {
  assert.equal(cpfValido(CPF), true);
  assert.equal(cpfValido(CPF_MASC), true);
  assert.equal(cpfValido("111.444.777-35"), true);
  assert.equal(soDigitosCpf(CPF_MASC), CPF);
});

test("cpfValido: dígito verificador errado, tamanho errado, vazio", () => {
  assert.equal(cpfValido("529.982.247-24"), false);
  assert.equal(cpfValido("529.982.247-15"), false);
  assert.equal(cpfValido("5299822472"), false);
  assert.equal(cpfValido("529982247250"), false);
  assert.equal(cpfValido(""), false);
  assert.equal(cpfValido(null), false);
  assert.equal(cpfValido(CNPJ), false);
});

test("cpfValido: todos os dígitos iguais são inválidos", () => {
  for (let d = 0; d <= 9; d++) assert.equal(cpfValido(String(d).repeat(11)), false, `${d} repetido`);
  assert.equal(cpfValido("111.111.111-11"), false);
});

// ── Formulário: validação + o que o Salvar grava ───────────────────────────

test("formulário com CPF e SEM razão social: valida e grava cpf (só dígitos) + tipo_documento", async () => {
  const valores: FormPerfilLoja = { ...FORM_BASE, tipo_documento: "cpf", cpf: CPF_MASC, razao_social: "" };
  const r = await validar(valores);
  assert.deepEqual(r.errors, {});
  const gravado: Array<Partial<ConfiguracaoLoja>> = [];
  const onSalvar = async (d: Partial<ConfiguracaoLoja>) => (gravado.push(d), true);
  assert.equal(await onSalvar(dadosPerfilParaSalvar(r.values as FormPerfilLoja, LOJA_CNPJ_POS_MIGRATION)), true);
  const d = gravado[0];
  assert.equal(d.tipo_documento, "cpf");
  assert.equal(d.cpf, CPF);
  assert.equal(d.razao_social, "");
  // A coluna cnpj não recebe CPF e nem é tocada.
  assert.equal("cnpj" in d, false);
  assert.equal(d.cep, "01001000");
  assert.equal(d.telefone, "11999990000");
});

test("formulário com CPF inválido ou todos iguais: erro no campo cpf (mensagem pt-BR)", async () => {
  for (const cpf of ["529.982.247-24", "111.111.111-11", "123"]) {
    const r = await validar({ ...FORM_BASE, tipo_documento: "cpf", cpf, razao_social: "" });
    assert.equal(r.errors.cpf?.message, "CPF inválido", cpf);
    assert.equal(r.errors.razao_social, undefined);
  }
});

test("formulário com CNPJ: mesmas regras de antes (razão social e CNPJ obrigatórios)", async () => {
  const ok = await validar(FORM_BASE);
  assert.deepEqual(ok.errors, {});
  const r = await validar({ ...FORM_BASE, razao_social: "", cnpj: "11.222" });
  assert.equal(r.errors.razao_social?.message, "Razão social é obrigatória");
  assert.equal(r.errors.cnpj?.message, "CNPJ inválido");
  // CPF preenchido no estado do formulário não conta com o tipo em CNPJ.
  const comCpfLixo = await validar({ ...FORM_BASE, cpf: "123" });
  assert.deepEqual(comCpfLixo.errors, {});
});

test("formulário com CNPJ grava exatamente o objeto de antes (sem colunas novas antes da migration)", async () => {
  const r = await validar(FORM_BASE);
  const v = r.values as FormPerfilLoja;
  // Como o onSubmit antigo montava: {...data, cnpj/cep/telefone sem máscara, whatsapp ou undefined}.
  const { tipo_documento: _t, cpf: _c, ...dataAntiga } = v;
  const antes = {
    ...dataAntiga,
    cnpj: v.cnpj!.replace(/\D/g, ""),
    cep: v.cep.replace(/\D/g, ""),
    telefone: v.telefone.replace(/\D/g, ""),
    whatsapp: v.whatsapp ? v.whatsapp.replace(/\D/g, "") : undefined,
  };
  // Linha lida sem a coluna (migration não aplicada): nenhum campo novo vai no update.
  assert.deepEqual(dadosPerfilParaSalvar(v, LOJA_BASE), antes);
  // Migration aplicada: só acrescenta tipo_documento='cnpj'; cpf não é tocado.
  assert.deepEqual(dadosPerfilParaSalvar(v, LOJA_CNPJ_POS_MIGRATION), { ...antes, tipo_documento: "cnpj" });
});

// ── Render do formulário ───────────────────────────────────────────────────

const renderForm = (configuracao: ConfiguracaoLoja, temFiscal = true) => {
  (globalThis as { __temFiscal?: boolean }).__temFiscal = temFiscal;
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18next}>
      <FormularioPerfilLoja configuracao={configuracao} onSalvar={async () => true} />
    </I18nextProvider>,
  );
};

test("tela com CNPJ salvo: rótulos, máscara e botão Buscar dados como antes; seletor em CNPJ", () => {
  for (const loja of [LOJA_BASE, LOJA_CNPJ_POS_MIGRATION]) {
    const html = renderForm(loja);
    assert.match(html, /Tipo de documento/);
    assert.match(html, /CNPJ \(empresa\)/);
    assert.match(html, /CNPJ \*/);
    assert.match(html, /Razão Social \*/);
    assert.match(html, /placeholder="00\.000\.000\/0000-00"/);
    assert.match(html, /Buscar dados/);
    assert.doesNotMatch(html, /data-testid="perfil-cpf"/);
    assert.doesNotMatch(html, /Nome completo/);
  }
  assert.doesNotMatch(renderForm(LOJA_BASE, false), /Buscar dados/);
});

test("tela com CPF salvo: campo CPF com máscara, 'Nome completo', sem Buscar dados na Receita", () => {
  const html = renderForm(LOJA_CPF);
  assert.match(html, /CPF \(pessoa física\)/);
  assert.match(html, /CPF \*/);
  assert.match(html, /data-testid="perfil-cpf"/);
  assert.match(html, /placeholder="000\.000\.000-00"/);
  assert.match(html, new RegExp(`value="${CPF_MASC.replace(/\./g, "\\.")}"`));
  assert.match(html, /Nome completo/);
  assert.doesNotMatch(html, /Razão Social \*/);
  assert.doesNotMatch(html, /Buscar dados/);
  assert.doesNotMatch(html, /CNPJ \*/);
});

// ── Documento nas impressões ───────────────────────────────────────────────

test("linhaDocumentoLoja: CNPJ igual a antes (formatado ou como gravado); CPF sempre formatado", () => {
  assert.equal(linhaDocumentoLoja(LOJA_BASE), `CNPJ: ${CNPJ_MASC}`);
  assert.equal(linhaDocumentoLoja(LOJA_BASE, false), `CNPJ: ${CNPJ}`);
  assert.equal(linhaDocumentoLoja(LOJA_CNPJ_POS_MIGRATION), `CNPJ: ${CNPJ_MASC}`);
  assert.equal(linhaDocumentoLoja({ ...LOJA_BASE, cnpj: "" }), "");
  assert.equal(linhaDocumentoLoja(LOJA_CPF), `CPF: ${CPF_MASC}`);
  assert.equal(linhaDocumentoLoja(LOJA_CPF, false), `CPF: ${CPF_MASC}`);
  // Perfil em CPF sem CPF: nada (nunca cai no cnpj antigo).
  assert.equal(linhaDocumentoLoja({ ...LOJA_CPF, cpf: null }), "");
  assert.equal(tipoDocumentoLoja({ tipo_documento: "qualquer" }), "cnpj");
  assert.equal(valorDocumentoLoja(LOJA_CPF), CPF);
  assert.equal(documentoLojaExibicao(LOJA_CPF), CPF_MASC);
});

test("cabeçalho dos recibos de venda: 'CPF: ...' com perfil CPF, 'CNPJ: ...' como antes", () => {
  assert.deepEqual(linhasDadosLoja(LOJA_BASE, ["cnpj", "telefone"]), [`CNPJ: ${CNPJ_MASC}`, "Tel: 11999990000"]);
  assert.deepEqual(linhasDadosLoja(LOJA_CPF, ["cnpj", "telefone"]), [`CPF: ${CPF_MASC}`, "Tel: 11999990000"]);
});

const ORDEM = {
  id: "os-1",
  numero_os: "123",
  status: "pendente",
  created_at: "2026-12-17T12:00:00Z",
  data_saida: null,
  dispositivo_marca: "Apple",
  dispositivo_modelo: "iPhone 13",
  defeito_relatado: "Tela quebrada",
  total: 100,
  avarias: null,
  cliente: { nome: "Cliente Exemplo", cpf: "11144477735", telefone: "11988887777" },
} as unknown as OrdemServico;

test("impressão da OS (cupom 80mm e A4): mostra CPF da loja; com CNPJ igual a antes", () => {
  const cupomCpf = renderToStaticMarkup(<ImpressaoCupom80mm ordem={ORDEM} configuracaoLoja={LOJA_CPF} />);
  assert.match(cupomCpf, new RegExp(`CPF: ${CPF_MASC.replace(/\./g, "\\.")}`));
  assert.doesNotMatch(cupomCpf, /CNPJ/);
  const cupomCnpj = renderToStaticMarkup(<ImpressaoCupom80mm ordem={ORDEM} configuracaoLoja={LOJA_BASE} />);
  assert.match(cupomCnpj, new RegExp(`CNPJ: ${CNPJ_MASC.replace(/[./]/g, "\\$&")}`));

  const a4Cpf = renderToStaticMarkup(<ImpressaoA4Padrao ordem={ORDEM} configuracaoLoja={LOJA_CPF} layoutConfig={LAYOUT_PADRAO} termoGarantia="" /> as ReactElement);
  assert.match(a4Cpf, new RegExp(`CPF: ${CPF_MASC.replace(/\./g, "\\.")}`));
  assert.doesNotMatch(a4Cpf, /CNPJ/);
  const a4Cnpj = renderToStaticMarkup(<ImpressaoA4Padrao ordem={ORDEM} configuracaoLoja={LOJA_BASE} layoutConfig={LAYOUT_PADRAO} termoGarantia="" /> as ReactElement);
  assert.match(a4Cnpj, new RegExp(`CNPJ: ${CNPJ_MASC.replace(/[./]/g, "\\$&")}`));
});

test("recibo da OS e recibo de recebimento: CPF/CNPJ conforme o tipo", () => {
  const base: Omit<DadosReciboOS, "loja"> = {
    numeroOS: "123", itens: ["Troca de tela"], emitidoEm: "17/12/2026 10:00",
    recebido: 100, aReceber: 0, vencimentoSaldo: null,
  };
  const comCpf = montarBodyReciboOS({ ...base, loja: { nome_loja: "Loja", cnpj: CNPJ, cpf: CPF, tipo_documento: "cpf" } }, null);
  assert.match(comCpf, new RegExp(`CPF: ${CPF_MASC.replace(/\./g, "\\.")}`));
  assert.doesNotMatch(comCpf, /CNPJ/);
  const comCnpj = montarBodyReciboOS({ ...base, loja: { nome_loja: "Loja", cnpj: CNPJ } }, null);
  assert.match(comCnpj, new RegExp(`CNPJ: ${CNPJ_MASC.replace(/[./]/g, "\\$&")}`));

  const dadosRec = {
    referencia: "OS 123", numeroRecibo: "ABC", valorPagamento: 10, dataPagamento: "2026-12-17",
    valorTotalConta: 10, totalPago: 10, saldoRestante: 0, formato: "a4" as const,
  };
  assert.match(gerarReciboRecebimentoHtml({ ...dadosRec, loja: { nome_loja: "Loja", tipo_documento: "cpf", cpf: CPF } }), /CPF: 529\.982\.247-25/);
  assert.match(gerarReciboRecebimentoHtml({ ...dadosRec, loja: { nome_loja: "Loja", cnpj: CNPJ } }), /CNPJ: 11\.222\.333\/0001-81/);
});

test("termo de garantia: 'CNPJ: {{loja_cnpj}}' vira 'CPF: ...' com perfil CPF; CNPJ igual a antes", () => {
  const texto = "Loja: {{loja}}\nCNPJ: {{loja_cnpj}}";
  assert.equal(
    formatarTermoDispositivo(texto, { loja: "Loja", ...varsTermoDocumentoLoja(LOJA_CPF) }),
    `Loja: Loja\nCPF: ${CPF_MASC}`,
  );
  const antes = formatarTermoDispositivo(texto, { loja: "Loja", loja_cnpj: CNPJ });
  assert.equal(antes, `Loja: Loja\nCNPJ: ${CNPJ_MASC}`);
  assert.equal(formatarTermoDispositivo(texto, { loja: "Loja", ...varsTermoDocumentoLoja(LOJA_BASE) }), antes);
  assert.match(previaTextoGarantia(texto, 3, LOJA_CPF), /CPF: 529\.982\.247-25/);
  assert.match(previaTextoGarantia(texto, 3, LOJA_BASE), /CNPJ: 11\.222\.333\/0001-81/);
});

// ── Validações de "dados da loja" e fiscal ─────────────────────────────────

test("recibos: perfil CPF sem razão social não fica 'incompleto'; CNPJ continua exigindo", () => {
  assert.equal(validarConfiguracaoParaRecibos(LOJA_CPF).camposFaltando.includes("Razão social"), false);
  assert.equal(validarConfiguracaoParaRecibos(LOJA_CPF).valido, true);
  assert.deepEqual(validarConfiguracaoParaRecibos({ ...LOJA_BASE, razao_social: "" }).camposFaltando, ["Razão social"]);
  assert.equal(validarConfiguracaoParaRecibos(LOJA_BASE).percentual, 100);
});

test("fiscal: perfil em CPF vira pendência de CNPJ (o cnpj antigo da linha não vale); CNPJ igual a antes", () => {
  const cfg = { regime_tributario: "simples_nacional", codigo_ibge_municipio: "3550308" };
  assert.deepEqual(pendenciasConexao(LOJA_BASE, cfg), []);
  assert.deepEqual(pendenciasConexao(LOJA_CNPJ_POS_MIGRATION, cfg), []);
  const p = pendenciasConexao({ ...LOJA_CPF, razao_social: "Fulano" }, cfg);
  assert.deepEqual(p, [{ item: "CNPJ (o perfil da loja está como CPF)", onde: "Dados da loja" }]);
});

test("tela Fiscal com perfil CPF: aviso claro em português com caminho para o Perfil da loja", () => {
  const html = renderToStaticMarkup(<MemoryRouter><AvisoPerfilCpf /></MemoryRouter>);
  assert.match(html, /Para emitir nota fiscal é preciso ter CNPJ/);
  assert.match(html, /href="\/configuracoes"/);
});

test("recibo novo de venda: perfil CPF mostra 'CPF: ...'; CNPJ sem campo novo no modelo", () => {
  const entrada = (loja: ConfiguracaoLoja): EntradaReciboVenda => ({
    loja,
    cliente: null,
    itens: [{ tipo: "produto", nome: "Capinha", quantidade: 1, bruto: 30 }],
    data: "2026-12-17T13:00:00Z",
    descontoManual: 0,
    descontoCupom: 0,
    pagamento: { primeira: { forma: "pix", nome: "PIX" } },
  } as unknown as EntradaReciboVenda);
  const mCpf = montarReciboVenda(entrada(LOJA_CPF));
  assert.deepEqual(mCpf.loja, { nome: "Loja Exemplo", cnpj: CPF, documentoRotulo: "CPF" });
  const mCnpj = montarReciboVenda(entrada(LOJA_BASE));
  assert.deepEqual(mCnpj.loja, { nome: "Loja Exemplo", cnpj: CNPJ });
  assert.deepEqual(montarReciboVenda(entrada(LOJA_CNPJ_POS_MIGRATION)).loja, mCnpj.loja);
  const html = renderToStaticMarkup(<ReciboVendaNovo modelo={mCpf} />);
  assert.match(html, /CPF: 529\.982\.247-25/);
  assert.match(renderToStaticMarkup(<ReciboVendaNovo modelo={mCnpj} />), /CNPJ: 11\.222\.333\/0001-81/);
});
