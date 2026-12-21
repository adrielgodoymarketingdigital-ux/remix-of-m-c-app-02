// Render da seção "Conexão com o emissor" (etapa 3 fiscal) nos 3 estados, sem
// navegador, banco nem rede. Empacotado pelo testar-tela.sh (esbuild, alias @ -> src)
// e rodado com node --test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import configuracoesEs from "@/locales/es/configuracoes";
import { ConexaoEmissor, type ConexaoEmissorProps } from "@/components/fiscal/ConexaoEmissor";
import { diasAte, estadoConexao, formatarData, validarArquivoCertificado } from "@/lib/fiscal/conexaoEmissor";

await i18n.use(initReactI18next).init({
  lng: "pt-BR",
  fallbackLng: "pt-BR",
  resources: { "pt-BR": { configuracoes: configuracoesPtBR }, es: { configuracoes: configuracoesEs } },
  interpolation: { escapeValue: false },
});

const base: ConexaoEmissorProps = {
  config: null,
  habilitado: true,
  conectando: false,
  enviando: false,
  atualizando: false,
  erro: null,
  hoje: "2026-12-16",
  onConectar: () => {},
  onEnviarCertificado: () => Promise.resolve(true),
  onAtualizarStatus: () => {},
};
const render = (p: Partial<ConexaoEmissorProps>) => renderToStaticMarkup(<ConexaoEmissor {...base} {...p} />);
const cfg = (c: Partial<NonNullable<ConexaoEmissorProps["config"]>>) => ({
  spedy_company_id: null, certificado_validade: null, certificado_status: null, ...c,
});

test("Não conectado: botão Conectar, sem campos de certificado nem botão de emitir", () => {
  const html = render({ config: cfg({}) });
  assert.match(html, /data-estado="nao_conectado"/);
  assert.match(html, /Não conectado/);
  assert.match(html, />Conectar</);
  assert.doesNotMatch(html, /type="file"/);
  assert.doesNotMatch(html, /[Ee]mitir/);
});

test("Não conectado e desabilitado: mostra o motivo e o botão fica desligado", () => {
  const html = render({ config: null, habilitado: false, motivoDesabilitado: "Salve os dados da empresa acima antes de conectar." });
  assert.match(html, /Salve os dados da empresa/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>.*Conectar/);
});

test("Conectado, falta certificado: arquivo .pfx, senha e botão Enviar", () => {
  const html = render({ config: cfg({ spedy_company_id: "emp-falsa-1", certificado_status: "nao_enviado" }) });
  assert.match(html, /data-estado="falta_certificado"/);
  assert.match(html, /Conectado, falta o certificado/);
  assert.match(html, /type="file"[^>]*accept="\.pfx,\.p12/);
  assert.match(html, /type="password"/);
  assert.match(html, />Enviar</);
  assert.match(html, /não ficam guardados no MecApp/);
  assert.doesNotMatch(html, /[Ee]mitir/);
});

test("Certificado vencido volta para 'falta certificado' com a data", () => {
  const html = render({ config: cfg({ spedy_company_id: "emp-falsa-1", certificado_status: "vencido", certificado_validade: "2026-12-01" }) });
  assert.match(html, /data-estado="falta_certificado"/);
  assert.match(html, /venceu em 01\/12\/2026/);
});

test("Pronto: validade do certificado e botão Atualizar status", () => {
  const html = render({ config: cfg({ spedy_company_id: "emp-falsa-1", certificado_status: "valido", certificado_validade: "2027-03-09" }) });
  assert.match(html, /data-estado="pronto"/);
  assert.match(html, /Pronto/);
  assert.match(html, /09\/03\/2027/);
  assert.match(html, /Atualizar status/);
  assert.doesNotMatch(html, /Vence em/);
  assert.doesNotMatch(html, /type="file"/);
  assert.doesNotMatch(html, /[Ee]mitir/);
});

test("Pronto perto do vencimento: aviso de renovação", () => {
  const html = render({ config: cfg({ spedy_company_id: "emp-falsa-1", certificado_status: "valido", certificado_validade: "2026-12-26" }) });
  assert.match(html, /Vence em 10 dias/);
});

test("Erro com lista do que falta", () => {
  const html = render({ config: cfg({}), erro: { mensagem: "Faltam dados da loja para conectar ao emissor.", faltando: ["Razão social (Configurações › Dados da loja)"] } });
  assert.match(html, /Faltam dados da loja/);
  assert.match(html, /<li>Razão social/);
});

test("Ocupado: botões desligados e texto de andamento", () => {
  assert.match(render({ config: cfg({}), conectando: true }), /Conectando\.\.\./);
  assert.match(render({ config: cfg({ spedy_company_id: "e", certificado_status: "valido", certificado_validade: "2027-01-01" }), atualizando: true }), /Atualizando\.\.\./);
});

test("funções puras", () => {
  assert.equal(estadoConexao(null), "nao_conectado");
  assert.equal(estadoConexao(cfg({ spedy_company_id: "e", certificado_status: "inativo", certificado_validade: "2027-01-01" })), "falta_certificado");
  assert.equal(formatarData("2027-03-09"), "09/03/2027");
  assert.equal(diasAte("2026-12-26", "2026-12-16"), 10);
  assert.equal(validarArquivoCertificado(null, "x"), "Escolha o arquivo do certificado (.pfx).");
  assert.match(validarArquivoCertificado({ name: "a.jpg", size: 10 }, "x") ?? "", /\.pfx/);
  assert.match(validarArquivoCertificado({ name: "a.pfx", size: 200 * 1024 }, "x") ?? "", /grande/);
  assert.equal(validarArquivoCertificado({ name: "a.PFX", size: 10 }, ""), "Informe a senha do certificado.");
  assert.equal(validarArquivoCertificado({ name: "a.p12", size: 10 }, "x"), null);
});

test("Modo titular: aviso de vínculo sem empresa nova e segue para 'falta certificado'", () => {
  const html = render({ config: cfg({ spedy_company_id: "titular-falsa-1", certificado_status: "nao_enviado" }), vinculadaTitular: true });
  assert.match(html, /data-estado="falta_certificado"/);
  assert.match(html, /data-testid="conexao-emissor-titular"/);
  assert.match(html, /empresa titular da sua conta no emissor\. Foi vinculada sem criar uma empresa nova\./);
  assert.match(html, /type="file"/);
  assert.doesNotMatch(html, /conexao-emissor-erro/);
});

test("Sem modo titular (ou ainda não conectado): sem o aviso da titular", () => {
  assert.doesNotMatch(render({ config: cfg({ spedy_company_id: "emp-falsa-1", certificado_status: "nao_enviado" }) }), /conexao-emissor-titular/);
  assert.doesNotMatch(render({ config: cfg({}), vinculadaTitular: true }), /conexao-emissor-titular/);
});

// ---------------------------------------------------------------------------
// Ambiente da config (produção ligada pelo suporte)
// ---------------------------------------------------------------------------

test("Homologação (ou sem ambiente): texto de testes, igual a antes", () => {
  for (const ambiente of [undefined, null, "homologacao", "qualquer"]) {
    const html = render({ config: cfg({}), ambiente });
    assert.match(html, /Ambiente de testes \(homologação\)\. Nenhuma nota é emitida\./);
    assert.match(html, /data-ambiente="homologacao"/);
    assert.doesNotMatch(html, /valor fiscal/);
    assert.match(html, />Conectar</);
  }
});

test("Produção: diz que as notas têm valor fiscal e nunca 'Nenhuma nota é emitida'", () => {
  for (const config of [cfg({}), cfg({ spedy_company_id: "t-prod" }), cfg({ spedy_company_id: "t-prod", certificado_status: "valido", certificado_validade: "2027-03-09" })]) {
    const html = render({ config, ambiente: "producao" });
    assert.match(html, /Ambiente de produção: notas têm valor fiscal\./);
    assert.match(html, /data-ambiente="producao"/);
    assert.doesNotMatch(html, /Nenhuma nota é emitida/);
    assert.doesNotMatch(html, /homologação/i);
  }
});

test("Produção não conectada ou sem certificado: sem Conectar nem envio de certificado; aviso de configuração manual", () => {
  const nao = render({ config: cfg({}), ambiente: "producao" });
  assert.match(nao, /Em produção, o certificado e a empresa são configurados à mão\. Fale com o suporte\./);
  assert.doesNotMatch(nao, />Conectar</);
  const falta = render({ config: cfg({ spedy_company_id: "t-prod" }), ambiente: "producao" });
  assert.match(falta, /configurados à mão/);
  assert.doesNotMatch(falta, /type="file"/);
  assert.doesNotMatch(falta, /type="password"/);
  assert.doesNotMatch(falta, />Enviar</);
  assert.match(falta, /Atualizar status/, "só conferir (leitura)");
});

test("Produção pronta: validade e Atualizar status, sem o aviso manual", () => {
  const html = render({ config: cfg({ spedy_company_id: "t-prod", certificado_status: "valido", certificado_validade: "2027-03-09" }), ambiente: "producao" });
  assert.match(html, /data-estado="pronto"/);
  assert.match(html, /Atualizar status/);
  assert.doesNotMatch(html, /configurados à mão/);
});

test("es: textos de ambiente traduzidos", async () => {
  await i18n.changeLanguage("es");
  try {
    assert.match(render({ config: cfg({}), ambiente: "producao" }), /Ambiente de producción: las notas tienen valor fiscal\./);
    assert.match(render({ config: cfg({}), ambiente: "producao" }), /se configuran manualmente/);
    assert.match(render({ config: cfg({}) }), /Ambiente de pruebas \(homologación\)\. No se emite ninguna nota\./);
  } finally {
    await i18n.changeLanguage("pt-BR");
  }
});
