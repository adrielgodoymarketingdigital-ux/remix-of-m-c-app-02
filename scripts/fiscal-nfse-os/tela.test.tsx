// Render da NFS-e da OS (fase 4 fiscal) sem navegador, banco nem rede: seção
// "NFS-e (serviço)" da tela Fiscal, painel da OS e as regras do navegador.
// Empacotado pelo testar-tela.sh (esbuild, alias @ -> src) e rodado com node --test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import configuracoesEs from "@/locales/es/configuracoes";
import { AmbienteStatusFiscal } from "@/components/fiscal/AmbienteStatusFiscal";
import { type CamposNfseForm, SecaoNfse, type SecaoNfseProps } from "@/components/fiscal/SecaoNfse";
import { PainelNfseOS, type PainelNfseOSProps } from "@/components/fiscal/PainelNfseOS";
import {
  acoesNfse,
  checklistNfse,
  erroCodigosNfse,
  fiscalConectado,
  MSG_CODIGO_MUNICIPAL,
  MSG_CODIGO_TRIBUTACAO,
  type NotaNfseOS,
} from "@/lib/fiscal/nfse";

await i18n.use(initReactI18next).init({
  lng: "pt-BR",
  fallbackLng: "pt-BR",
  resources: { "pt-BR": { configuracoes: configuracoesPtBR }, es: { configuracoes: configuracoesEs } },
  interpolation: { escapeValue: false },
});

const FORM: CamposNfseForm = {
  nfse_codigo_tributacao_nacional: "",
  nfse_codigo_servico_municipal: "",
  nfse_codigo_nbs: "",
  nfse_item_lista_servico: "",
  nfse_aliquota_simples: "",
  nfse_revisado_contador: false,
  nfse_atividade_simples: "",
};
const SALVA = {
  spedy_company_id: "emp-falsa-1", certificado_status: "valido", certificado_validade: "2027-03-09",
  regime_tributario: "simples_nacional", nfse_codigo_tributacao_nacional: "14.01.01", nfse_aliquota_simples: 6, nfse_revisado_contador: true,
};
const secao = (p: Partial<SecaoNfseProps>) =>
  renderToStaticMarkup(
    <SecaoNfse
      form={FORM}
      onAlterar={() => {}}
      regime="simples_nacional"
      desabilitado={false}
      salva={null}
      hoje="2026-12-16"
      info={{ dados: null, consultando: false, erro: null, onConsultar: () => {} }}
      {...p}
    />,
  );

test("Seção NFS-e: campos sem valor sugerido, alíquota com o nome e a ajuda pedidos", () => {
  const html = secao({});
  assert.match(html, /NFS-e \(serviço\)/);
  assert.match(html, /Alíquota do Simples Nacional sobre serviços \(%\)/);
  assert.match(html, /Confirme com seu contador; revise quando o faturamento mudar de faixa/);
  assert.match(html, /Obrigatória no Simples Nacional/);
  assert.doesNotMatch(html, /placeholder=/);
  // Campos de texto vazios (o checkbox do Radix tem um input oculto com value="on").
  const preenchidos = (html.match(/<input[^>]*>/g) ?? []).filter((t) => !t.includes('type="checkbox"') && /value="[^"]+"/.test(t));
  assert.deepEqual(preenchidos, [], "nenhum campo vem preenchido");
  assert.match(html, /O contador revisou estes dados da NFS-e/);
  // Sem conexão: botão de consultar desligado.
  assert.match(html, /Conecte a loja ao emissor/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>.*Consultar emissor/);
});

test("Seção NFS-e: MEI não mostra 'obrigatória'; checklist reflete o que está salvo", () => {
  assert.doesNotMatch(secao({ regime: "mei" }), /Obrigatória no Simples Nacional/);
  const vazio = secao({ salva: null });
  assert.equal((vazio.match(/data-ok="false"/g) ?? []).length, 4);
  const pronto = secao({ salva: SALVA });
  assert.equal((pronto.match(/data-ok="true"/g) ?? []).length, 5);
});

test("Seção NFS-e: dados do emissor só leitura, aviso de sequência e de ambiente fora de homologação", () => {
  const dados = {
    empresa: { ambiente: "simulation", metodoEmissao: "annfs", serie: "1", proximoNumero: 15 },
    municipio: { codigoIbge: "3503307", nome: "Araras", uf: "SP", provedores: [{ codigo: "sigissWeb", nome: "Sigiss Web", regimes: ["regimeNormal"], metodoEmissao: "normal", autenticacao: "userName" }] },
    erros: {},
  };
  const html = secao({ salva: SALVA, info: { dados, consultando: false, erro: null, onConsultar: () => {} } });
  assert.match(html, /Simulação \(não vale como teste\)/);
  assert.match(html, /Emissor Nacional/);
  assert.match(html, />15</);
  assert.match(html, /ajuste a sequência no painel do emissor antes de emitir/);
  assert.match(html, /precisa estar em Homologação/);
  assert.match(html, /Sigiss Web.*exige login da prefeitura/);
  assert.doesNotMatch(html, /<input[^>]*(série|serie)/i, "série e número não são editáveis");
  const homolog = secao({ salva: SALVA, info: { dados: { ...dados, empresa: { ...dados.empresa, ambiente: "development" } }, consultando: false, erro: null, onConsultar: () => {} } });
  assert.match(homolog, />Homologação</);
  assert.doesNotMatch(homolog, /precisa estar em Homologação/);
});

test("Seção NFS-e (4.1): ajuda dos 6 dígitos; código inválido aparece no campo; formato livre aceito", () => {
  assert.match(secao({}), /6 dígitos, só números\. Confirme com seu contador\./);
  const ruim = secao({ form: { ...FORM, nfse_codigo_tributacao_nacional: "14.01", nfse_codigo_servico_municipal: "0001" } });
  assert.match(ruim, /data-testid="erro-nfse_codigo_tributacao_nacional"[^>]*>Código de tributação nacional: deve ter 6 dígitos, só números\./);
  assert.match(ruim, /data-testid="erro-nfse_codigo_servico_municipal"[^>]*>Código do serviço no município: deve ter 3 dígitos, só números\./);
  const bom = secao({ form: { ...FORM, nfse_codigo_tributacao_nacional: "01.07.01", nfse_codigo_servico_municipal: "0.01" } });
  assert.doesNotMatch(bom, /data-testid="erro-/);
  // NBS e item da lista seguem sem validação rígida.
  assert.doesNotMatch(secao({ form: { ...FORM, nfse_codigo_nbs: "1.2205", nfse_item_lista_servico: "14.01" } }), /data-testid="erro-/);
});

test("Regras do navegador (4.1): códigos da NFS-e e checklist com 6 dígitos", () => {
  const f = (trib: string, mun = "") => erroCodigosNfse({ nfse_codigo_tributacao_nacional: trib, nfse_codigo_servico_municipal: mun });
  for (const ok of ["010701", "01.07.01", " 01 07 01 ", ""]) assert.equal(f(ok), null, ok);
  for (const ruim of ["14.01", "1401011", "14A101"]) assert.equal(f(ruim), MSG_CODIGO_TRIBUTACAO, ruim);
  assert.equal(f("010701", "1"), MSG_CODIGO_MUNICIPAL);
  assert.equal(f("010701", "0.01"), null);
  assert.equal(checklistNfse({ ...SALVA, nfse_codigo_tributacao_nacional: "14.01" }, "2026-12-16")[2].ok, false);
  assert.equal(checklistNfse({ ...SALVA, nfse_codigo_tributacao_nacional: "010701" }, "2026-12-16")[2].ok, true);
});

test("Seção NFS-e (4.1): série ou próximo número vazios no emissor mostram o aviso (só leitura)", () => {
  const AVISO = /A empresa no emissor ainda não tem série e número\. Configure antes da primeira emissão\./;
  const comEmpresa = (empresa: { serie: string | null; proximoNumero: number | null }) =>
    secao({
      salva: SALVA,
      info: { dados: { empresa: { ambiente: "development", metodoEmissao: "annfs", ...empresa }, municipio: null, erros: {} }, consultando: false, erro: null, onConsultar: () => {} },
    });
  for (const vazio of [{ serie: null, proximoNumero: 15 }, { serie: "  ", proximoNumero: 15 }, { serie: "1", proximoNumero: null }, { serie: null, proximoNumero: null }]) {
    assert.match(comEmpresa(vazio), AVISO, JSON.stringify(vazio));
  }
  assert.doesNotMatch(comEmpresa({ serie: "1", proximoNumero: 15 }), AVISO);
  // Número 0 é valor informado, não vazio.
  assert.doesNotMatch(comEmpresa({ serie: "1", proximoNumero: 0 }), AVISO);
  // Sem leitura do emissor, não há o que avisar.
  assert.doesNotMatch(secao({ salva: SALVA }), AVISO);
});

const NOTA: NotaNfseOS = {
  id: "n1", status: "processando", tentativa: 1, numero: null, motivo_erro: null, incerto: false, xml_url: null, pdf_url: null, created_at: "2026-12-16",
};
const painel = (p: Partial<PainelNfseOSProps>) =>
  renderToStaticMarkup(
    <PainelNfseOS
      nota={null}
      carregando={false}
      erroCarregar={false}
      emitindo={false}
      atualizando={false}
      baixando={null}
      confirmando={false}
      onConfirmando={() => {}}
      onConfirmarEmissao={() => {}}
      onAtualizar={() => {}}
      onBaixar={() => {}}
      {...p}
    />,
  );

test("Painel da OS: sem nota oferece Emitir; processando oferece Atualizar", () => {
  const sem = painel({});
  assert.match(sem, />Emitir NFS-e</);
  assert.doesNotMatch(sem, /Atualizar status|Baixar/);
  const proc = painel({ nota: NOTA });
  assert.match(proc, /data-status="processando"/);
  assert.match(proc, /Atualizar status/);
  assert.doesNotMatch(proc, /Emitir NFS-e|Tentar de novo/);
});

test("Painel da OS: rejeitada mostra o motivo em português e Tentar de novo", () => {
  const html = painel({ nota: { ...NOTA, status: "rejeitada", tentativa: 2, motivo_erro: "A prefeitura recusou a nota. Veja o detalhe e corrija o cadastro." } });
  assert.match(html, /Rejeitada/);
  assert.match(html, /A prefeitura recusou a nota/);
  assert.match(html, /Tentativa 2/);
  assert.match(html, /Tentar de novo/);
});

test("Painel da OS: autorizada com arquivos baixa PDF e XML; sem arquivos pede Atualizar", () => {
  const ok = painel({ nota: { ...NOTA, status: "autorizada", numero: "14", xml_url: "u/n1.xml", pdf_url: "u/n1.pdf" } });
  assert.match(ok, /Autorizada/);
  assert.match(ok, /Nº 14/);
  assert.match(ok, /Baixar PDF/);
  assert.match(ok, /Baixar XML/);
  assert.doesNotMatch(ok, /Atualizar status|Tentar de novo/);
  const pend = painel({ nota: { ...NOTA, status: "autorizada", numero: "14" } });
  assert.match(pend, /Atualizar status/);
});

test("Regras do navegador: checklist, conexão e ações", () => {
  assert.deepEqual(checklistNfse({ ...SALVA, regime_tributario: "mei" }, "2026-12-16").map((i) => i.item), ["conexao", "certificado", "codigos", "revisado"]);
  assert.equal(checklistNfse({ ...SALVA, certificado_validade: "2026-12-01" }, "2026-12-16")[1].ok, false);
  assert.equal(fiscalConectado({ spedy_company_id: "e", ambiente: "homologacao" }), true);
  assert.equal(fiscalConectado({ spedy_company_id: "e", ambiente: "producao" }), false);
  assert.equal(fiscalConectado(null), false);
  assert.deepEqual(acoesNfse({ ...NOTA, status: "erro" }), { emitir: false, atualizar: false, tentarDeNovo: true, baixar: false });
  // Cancelada: "Emitir NFS-e" volta (reemissão com nova tentativa no servidor).
  assert.deepEqual(acoesNfse({ ...NOTA, status: "cancelada" }), { emitir: true, atualizar: false, tentarDeNovo: false, baixar: false });
});

// ---------------------------------------------------------------------------
// Reforma tributária: seletor da atividade do Simples e avisos da OS
// ---------------------------------------------------------------------------

test("Seção NFS-e (reforma): atividade do Simples só no Simples Nacional, sem opção pré-escolhida", () => {
  const sn = secao({ regime: "simples_nacional" });
  assert.match(sn, /data-testid="campo-atividade-simples"/);
  assert.match(sn, /Atividade do Simples Nacional \(NFS-e\)/);
  assert.match(sn, /Escolha com seu contador\. O MecApp não sugere nenhuma opção/);
  assert.match(sn, /Obrigatória para ME\/EPP a partir de 25\/12\/2026/);
  // Nenhuma atividade vem marcada. (O Radix Select não desenha o texto do item escolhido
  // no render sem navegador; o "Não informada" do gatilho só aparece no navegador.)
  assert.doesNotMatch(sn, /Serviços do Anexo III/);
  for (const regime of ["mei", "lucro_presumido", ""]) {
    assert.doesNotMatch(secao({ regime }), /campo-atividade-simples/, regime);
  }
});

test("Seção NFS-e (reforma): checklist do Simples ganha o item da atividade", () => {
  const sem = secao({ salva: SALVA });
  assert.match(sem, /Atividade do Simples Nacional escolhida/);
  assert.equal((sem.match(/data-ok="false"/g) ?? []).length, 1);
  const com = secao({ salva: { ...SALVA, nfse_atividade_simples: "servicesAnnexIII" } });
  assert.equal((com.match(/data-ok="true"/g) ?? []).length, 6);
});

test("Painel da OS (reforma): aviso de atividade aparece com Emitir/Tentar de novo e não trava o botão", () => {
  const html = painel({ avisos: ["atividadeSimples"] });
  assert.match(html, /data-testid="nfse-os-aviso-atividadeSimples"/);
  assert.match(html, /Configure a atividade do Simples Nacional da sua loja/);
  // Aviso de atividade não trava: quem bloqueia é o servidor (relógio do aparelho pode estar errado).
  assert.doesNotMatch(html, /<button[^>]*disabled=""[^>]*data-testid="nfse-os-emitir"/);
  const rejeitada = painel({ nota: { ...NOTA, status: "rejeitada" }, avisos: ["atividadeSimples"] });
  assert.match(rejeitada, /nfse-os-aviso-atividadeSimples/);
});

test("Painel da OS (reforma): sem avisos nada aparece; nota autorizada ou processando não mostra aviso", () => {
  assert.doesNotMatch(painel({}), /nfse-os-aviso-/);
  assert.doesNotMatch(painel({ avisos: [] }), /nfse-os-aviso-/);
  assert.doesNotMatch(painel({ nota: NOTA, avisos: ["atividadeSimples"] }), /nfse-os-aviso-/);
  assert.doesNotMatch(painel({ nota: { ...NOTA, status: "autorizada" }, avisos: ["atividadeSimples"] }), /nfse-os-aviso-/);
  // Tomador também só com Emitir/Tentar de novo à vista.
  const pedir = { tipo: "pedir", bloqueia: true, semCliente: false } as const;
  assert.doesNotMatch(painel({ nota: { ...NOTA, status: "autorizada" }, tomador: pedir }), /nfse-os-tomador/);
});

// ---------------------------------------------------------------------------
// Ambiente da config: produção (ligada pelo suporte) x homologação
// ---------------------------------------------------------------------------

const dadosEmissor = (ambiente: string) => ({
  empresa: { ambiente, metodoEmissao: "annfs", serie: "1", proximoNumero: 15 },
  municipio: null,
  erros: {},
});
const comEmissor = (ambienteConfig: string | undefined, ambienteEmissor: string) =>
  secao({ salva: { ...SALVA, ambiente: ambienteConfig }, info: { dados: dadosEmissor(ambienteEmissor), consultando: false, erro: null, onConsultar: () => {} } });

test("Seção NFS-e: config em produção + emissor production é coerente (sem aviso); descrição de produção", () => {
  const html = comEmissor("producao", "production");
  assert.match(html, />Produção</);
  assert.doesNotMatch(html, /precisa estar em/);
  assert.match(html, /Ambiente de produção: notas têm valor fiscal/);
  assert.doesNotMatch(html, /Ambiente de testes \(homologação\)/);
});

test("Seção NFS-e: só avisa quando config e emissor divergem, com o ambiente certo no texto", () => {
  assert.match(comEmissor("producao", "development"), /precisa estar em Produção/);
  assert.match(comEmissor("producao", "simulation"), /precisa estar em Produção/);
  assert.match(comEmissor("homologacao", "production"), /precisa estar em Homologação/);
  assert.match(comEmissor(undefined, "production"), /precisa estar em Homologação/);
  assert.doesNotMatch(comEmissor("homologacao", "development"), /precisa estar em/);
  assert.doesNotMatch(comEmissor(undefined, "development"), /precisa estar em/);
});

const ambienteHtml = (ambiente: string | null | undefined, ativo?: boolean | null) =>
  renderToStaticMarkup(<AmbienteStatusFiscal ambiente={ambiente} ativo={ativo} />);

test("Ambiente e status: mostra o ambiente REAL da config, só leitura", () => {
  const prod = ambienteHtml("producao", true);
  assert.match(prod, /data-ambiente="producao"/);
  assert.match(prod, /Produção: liberada só para contas autorizadas/);
  assert.match(prod, /id="fiscal-ambiente"[^>]*><span[^>]*>Produção<\/span>/, "o select mostra Produção");
  assert.match(ambienteHtml("homologacao"), /id="fiscal-ambiente"[^>]*><span[^>]*>Homologação<\/span>/);
  assert.doesNotMatch(prod, /ainda não estão disponíveis/);
  for (const ambiente of ["homologacao", null, undefined, "production"]) {
    const h = ambienteHtml(ambiente);
    assert.match(h, /data-ambiente="homologacao"/);
    assert.match(h, /Produção e ativação ainda não estão disponíveis\./);
    assert.doesNotMatch(h, /liberada só para contas autorizadas/);
  }
});

test("Ambiente e status: select e 'Emissão ativa' desabilitados; nenhum botão troca o ambiente", () => {
  const tag = (html: string, id: string) => html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`))?.[0] ?? "";
  for (const html of [ambienteHtml("producao", true), ambienteHtml("homologacao", false)]) {
    assert.match(tag(html, "fiscal-ambiente"), /disabled=""/);
    assert.match(tag(html, "fiscal-ativo"), /disabled=""/);
    assert.match(html, /Emissão ativa/);
    assert.equal((html.match(/<button/g) ?? []).length, 2, "só o select e o switch, ambos desabilitados");
  }
});

test("Ambiente e status (es): textos traduzidos", async () => {
  await i18n.changeLanguage("es");
  try {
    assert.match(ambienteHtml("producao"), /Producción: habilitada solo para cuentas autorizadas/);
    assert.match(ambienteHtml("homologacao"), /Ambiente y estado/);
    assert.match(comEmissor("producao", "development"), /debe estar en Producción/);
  } finally {
    await i18n.changeLanguage("pt-BR");
  }
});
