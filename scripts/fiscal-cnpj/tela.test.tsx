// Preenchimento por CNPJ (Dados da loja + tela Fiscal), sem navegador, banco nem
// rede: regras da prévia, fluxo busca -> prévia -> confirmação com funções falsas,
// e render das peças da tela. Empacotado pelo testar-tela.sh (esbuild, alias @ -> src)
// e rodado com node --test. CNPJs de exemplo, inventados (nenhum real).
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";
import { cnpjCom14Digitos, cnpjValido, formatarCnpj } from "@/lib/fiscal/cnpj";
import {
  alternarSelecao,
  buscarPrevia,
  confirmarPrevia,
  MSG_FALHA_CONSULTA,
  pendenciasConexao,
  previaFiscal,
  previaLoja,
  selecaoInicial,
  separarEscolha,
  type DadosCnpjConsulta,
  type Escolha,
} from "@/lib/fiscal/consultaCnpj";
import { PreviaDadosCnpj } from "@/components/fiscal/PreviaDadosCnpj";
import { EmpresaPeloCnpj, type EmpresaPeloCnpjProps } from "@/components/fiscal/EmpresaPeloCnpj";
import { PendenciasConexao } from "@/components/fiscal/PendenciasConexao";

const CNPJ = "11222333000181";

const DADOS: DadosCnpjConsulta = {
  razaoSocial: "EMPRESA EXEMPLO DE TESTE LTDA",
  nomeFantasia: "LOJA EXEMPLO",
  email: "contato@exemplo.teste",
  cep: "01001000",
  logradouro: "Rua das Flores",
  numero: "100",
  complemento: null,
  bairro: "Centro",
  cidade: "Cidade Exemplo",
  uf: "SP",
  codigoIbge: "3550308",
  cnaePrincipal: "9511800",
  regimeSugerido: "simples_nacional",
  fonte: "brasilapi",
  consultadoEm: "2026-12-16T12:00:00.000Z",
};

const html = (el: ReactElement) => renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);

// ── CNPJ ──
test("cnpjValido: verificadores, máscara e repetidos (mesmos casos da Edge Function)", () => {
  assert.equal(cnpjValido(CNPJ), true);
  assert.equal(cnpjValido("11.222.333/0001-81"), true);
  assert.equal(cnpjValido("11222333000182"), false);
  assert.equal(cnpjValido("11111111111111"), false);
  assert.equal(cnpjValido("1122233300018"), false);
  assert.equal(cnpjValido(""), false);
  assert.equal(cnpjValido(null), false);
  assert.equal(cnpjCom14Digitos("11.222.333/0001-82"), true, "fiscal-empresa-criar só exige 14 dígitos");
  assert.equal(formatarCnpj(CNPJ), "11.222.333/0001-81");
});

// ── Regras da prévia ──
test("prévia da loja: campo vazio vem marcado; campo com outro valor vem destacado e desmarcado", () => {
  const itens = previaLoja({ razao_social: "OUTRA RAZAO", nome_loja: "Minha Loja", email: "", cep: "", logradouro: "rua das flores" }, DADOS);
  const porCampo = Object.fromEntries(itens.map((i) => [i.campo, i]));
  assert.equal(porCampo.razao_social.conflito, true);
  assert.equal(porCampo.razao_social.atualTexto, "OUTRA RAZAO");
  assert.equal(porCampo.nome_loja.conflito, false, "'Minha Loja' (padrão) conta como vazio");
  assert.equal(porCampo.cep.novoTexto, "01001-000");
  assert.equal(porCampo.logradouro, undefined, "igual sem diferenciar maiúsculas: não aparece");
  assert.equal(porCampo.complemento, undefined, "a Receita não trouxe: não aparece");
  const sel = selecaoInicial(itens);
  assert.ok(!sel.includes("loja.razao_social"));
  assert.ok(sel.includes("loja.cep") && sel.includes("loja.nome_loja") && sel.includes("loja.email"));
});

test("nome fantasia e e-mail: só propostos se o campo estiver vazio", () => {
  const itens = previaLoja({ nome_loja: "Minha Assistência", email: "dono@exemplo.teste" }, DADOS);
  assert.ok(!itens.some((i) => i.campo === "nome_loja" || i.campo === "email"));
});

test("prévia fiscal: regime só MEI/Simples, CNAE comparado só pelos dígitos", () => {
  const itens = previaFiscal({ regime_tributario: "", cnae: "9511-8/00", codigo_ibge_municipio: "" }, DADOS);
  assert.deepEqual(itens.map((i) => i.campo), ["regime_tributario", "codigo_ibge_municipio"]);
  assert.equal(itens[0].novoTexto, "Simples Nacional");
  const semRegime = previaFiscal({}, { ...DADOS, regimeSugerido: null });
  assert.ok(!semRegime.some((i) => i.campo === "regime_tributario"), "não adivinha Presumido/Real");
  const trocaRegime = previaFiscal({ regime_tributario: "lucro_presumido" }, DADOS);
  assert.equal(trocaRegime.find((i) => i.campo === "regime_tributario")?.conflito, true);
});

// ── Fluxo: buscar não grava; aplicar só com confirmação; falha mantém o manual ──
test("buscar mostra a prévia e NÃO grava nada", async () => {
  let gravacoes = 0;
  const estado = await buscarPrevia(CNPJ, () => Promise.resolve(DADOS), (d) => previaLoja({}, d));
  assert.equal(estado.fase, "previa");
  assert.equal(gravacoes, 0);
  // Só confirmarPrevia grava, e só com o que está marcado.
  const escolhas: Escolha[] = [];
  const ok = await confirmarPrevia(estado, (e) => {
    gravacoes++;
    escolhas.push(e);
    return Promise.resolve(true);
  });
  assert.equal(ok, true);
  assert.equal(gravacoes, 1);
  assert.equal(escolhas[0].loja.razao_social, DADOS.razaoSocial);
});

test("aplicar: campo com outro valor só muda se o usuário marcar", async () => {
  const atual = { razao_social: "OUTRA RAZAO", cep: "" };
  const estado = await buscarPrevia(CNPJ, () => Promise.resolve(DADOS), (d) => previaLoja(atual, d));
  assert.equal(estado.fase, "previa");
  if (estado.fase !== "previa") return;
  const semMarcar = separarEscolha(estado.itens, estado.selecionados);
  assert.equal(semMarcar.loja.razao_social, undefined);
  assert.equal(semMarcar.loja.cep, "01001000");
  const marcado = alternarSelecao(estado.selecionados, "loja.razao_social");
  assert.equal(separarEscolha(estado.itens, marcado).loja.razao_social, DADOS.razaoSocial);
  const desmarcadoCep = alternarSelecao(estado.selecionados, "loja.cep");
  assert.equal(separarEscolha(estado.itens, desmarcadoCep).loja.cep, undefined);
});

test("falha da busca: estado de erro com a mensagem, nada gravado e o formulário intacto", async () => {
  const form = { razao_social: "Minha razão", cep: "12345-678" };
  const copia = { ...form };
  const erro = await buscarPrevia(CNPJ, () => Promise.reject(new Error("CNPJ não encontrado na Receita.")), (d) => previaLoja(form, d));
  assert.deepEqual(erro, { fase: "erro", mensagem: "CNPJ não encontrado na Receita." });
  assert.deepEqual(form, copia);
  let gravou = false;
  assert.equal(await confirmarPrevia(erro, () => { gravou = true; return Promise.resolve(true); }), false);
  assert.equal(gravou, false);
  const semMensagem = await buscarPrevia(CNPJ, () => Promise.reject(new Error("")), () => []);
  assert.deepEqual(semMensagem, { fase: "erro", mensagem: MSG_FALHA_CONSULTA });
  assert.match(MSG_FALHA_CONSULTA, /manualmente/);
});

// ── Render ──
test("prévia: título, 'nada gravado', destaque do campo diferente e aviso do regime", () => {
  const itens = [...previaLoja({ razao_social: "OUTRA RAZAO" }, DADOS), ...previaFiscal({}, DADOS)];
  const h = html(
    <PreviaDadosCnpj dados={DADOS} itens={itens} selecionados={selecaoInicial(itens)} onAlternar={() => {}}
      onAplicar={() => {}} onCancelar={() => {}} mostrarRegime />,
  );
  assert.match(h, /Encontramos estes dados\. Aplicar\?/);
  assert.match(h, /Nada foi gravado ainda/);
  assert.match(h, /data-chave="loja.razao_social" data-conflito="sim"/);
  assert.match(h, /já tinha outro valor/);
  assert.match(h, /line-through">OUTRA RAZAO/);
  assert.match(h, /Regime vindo da Receita, confirme com o seu contador\./);
  assert.doesNotMatch(h, /não indica MEI nem Simples/);
  // Checkbox do campo diferente desmarcado; do campo vazio, marcado.
  assert.match(h, /id="previa-loja-razao_social"[^>]*data-state="unchecked"|data-state="unchecked"[^>]*id="previa-loja-razao_social"/);
  assert.match(h, /id="previa-loja-cep"[^>]*data-state="checked"|data-state="checked"[^>]*id="previa-loja-cep"/);
});

test("prévia sem regime pela Receita: pede para escolher com o contador", () => {
  const d = { ...DADOS, regimeSugerido: null };
  const h = html(<PreviaDadosCnpj dados={d} itens={previaFiscal({}, d)} selecionados={[]} onAlternar={() => {}}
    onAplicar={() => {}} onCancelar={() => {}} mostrarRegime />);
  assert.match(h, /confirme com o seu contador/);
  assert.match(h, /não indica MEI nem Simples Nacional/);
  assert.match(h, /<button[^>]*disabled=""[^>]*>.*Aplicar/, "nada marcado: Aplicar desligado");
});

const baseEmpresa: EmpresaPeloCnpjProps = {
  cnpjLoja: null, razaoSocialLoja: null, cnpjDigitado: "", onCnpjDigitado: () => {}, buscando: false,
  desabilitado: false, erroBusca: null, onBuscar: () => {},
};

test("tela Fiscal com CNPJ na loja: resumo somente leitura, link para Dados da loja e busca fiscal", () => {
  const h = html(<EmpresaPeloCnpj {...baseEmpresa} cnpjLoja={CNPJ} razaoSocialLoja="EMPRESA EXEMPLO DE TESTE LTDA" />);
  assert.match(h, /data-modo="resumo"/);
  assert.match(h, /11\.222\.333\/0001-81/);
  assert.match(h, /EMPRESA EXEMPLO DE TESTE LTDA/);
  assert.match(h, /href="\/configuracoes"[^>]*>.*editar em Dados da loja/);
  assert.match(h, /Buscar dados fiscais pelo CNPJ/);
  assert.doesNotMatch(h, /id="fiscal-cnpj"/, "sem campo editável de CNPJ");
});

test("tela Fiscal sem CNPJ na loja: campo para digitar; Buscar só com CNPJ válido", () => {
  const vazio = html(<EmpresaPeloCnpj {...baseEmpresa} />);
  assert.match(vazio, /data-modo="digitar"/);
  assert.match(vazio, /id="fiscal-cnpj"/);
  assert.match(vazio, /<button[^>]*disabled=""[^>]*>.*Buscar/);
  const invalido = html(<EmpresaPeloCnpj {...baseEmpresa} cnpjDigitado="11.222.333/0001-82" />);
  assert.match(invalido, /CNPJ inválido/);
  const valido = html(<EmpresaPeloCnpj {...baseEmpresa} cnpjDigitado="11.222.333/0001-81" />);
  assert.doesNotMatch(valido, /<button[^>]*disabled=""[^>]*>.*Buscar/);
});

test("falha da busca na tela: mensagem e o campo continua editável", () => {
  const h = html(<EmpresaPeloCnpj {...baseEmpresa} cnpjDigitado="11.222.333/0001-81"
    erroBusca="O serviço de consulta de CNPJ não respondeu agora. Preencha os dados manualmente." />);
  assert.match(h, /data-testid="erro-busca-cnpj"/);
  assert.match(h, /Preencha os dados manualmente/);
  assert.match(h, /continuam editáveis à mão/);
  assert.doesNotMatch(h, /id="fiscal-cnpj"[^>]*disabled/);
});

test("o que falta para conectar: cada item com o lugar onde corrigir", () => {
  assert.deepEqual(pendenciasConexao(null, null).map((p) => p.item),
    ["Razão social", "CNPJ com 14 dígitos", "Regime tributário", "Código IBGE do município"]);
  assert.deepEqual(pendenciasConexao({ razao_social: "X", cnpj: CNPJ }, { regime_tributario: "mei", codigo_ibge_municipio: "3550308" }), []);
  assert.deepEqual(pendenciasConexao({ razao_social: "X", cnpj: "123" }, { regime_tributario: "outro", codigo_ibge_municipio: "355030" }).map((p) => p.onde),
    ["Dados da loja", "Fiscal", "Fiscal"]);
  const h = html(<PendenciasConexao pendencias={pendenciasConexao({ razao_social: "", cnpj: CNPJ }, { regime_tributario: "mei" })} />);
  assert.match(h, /Falta para conectar ao emissor/);
  assert.match(h, /Razão social:.*href="\/configuracoes"[^>]*>corrija em Configurações › Dados da loja/);
  assert.match(h, /Código IBGE do município:.*preencha em Dados da empresa/);
  assert.equal(html(<PendenciasConexao pendencias={[]} />), "");
});
