// deno test --no-check scripts/testes-termo-compra/
// Funções reais de src/lib/origem/termoCompraCadastro.ts (termo gerado logo após
// "Registrar compra" em Origem de Dispositivos) com banco/storage FALSOS. Caso real
// (dez/2026): vendedor criado dentro do diálogo não estava na lista da página e o
// termo era pulado em silêncio (sem ícone verde "Termo"). Dados 100% fictícios.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  gravarTermoDaCompra,
  MENSAGEM_TERMO_NAO_SALVO_NA_COMPRA,
  mensagemTermoNaoGerado,
  motivoDaFalta,
  reunirDadosTermoCompra,
  type DependenciasGravarTermo,
  type DependenciasReunirTermo,
} from "../../src/lib/origem/termoCompraCadastro.ts";

type Pessoa = { id: string; nome: string };
type Aparelho = { id: string; modelo: string };
type Loja = { nome_loja: string };

const vendedorA: Pessoa = { id: "p-a", nome: "Vendedor Ficticio A" };
const vendedorNovo: Pessoa = { id: "p-novo", nome: "Vendedor Ficticio Novo" };
const aparelho: Aparelho = { id: "d-1", modelo: "Modelo Ficticio" };
const loja: Loja = { nome_loja: "Loja Ficticia" };

function deps(o: Partial<DependenciasReunirTermo<Pessoa, Aparelho, Loja>> = {}) {
  const leituras: string[] = [];
  const base: DependenciasReunirTermo<Pessoa, Aparelho, Loja> = {
    pessoasDaTela: [vendedorA],
    dispositivosDaTela: [aparelho],
    lojaDaTela: loja,
    buscarPessoa: async (id) => { leituras.push(`pessoa:${id}`); return id === vendedorNovo.id ? vendedorNovo : null; },
    buscarDispositivo: async (id) => { leituras.push(`aparelho:${id}`); return null; },
    buscarLoja: async () => { leituras.push("loja"); return null; },
    ...o,
  };
  // Envolve as leituras passadas em `o` para também contar.
  return {
    leituras,
    deps: {
      ...base,
      buscarPessoa: async (id: string) => { if (o.buscarPessoa) leituras.push(`pessoa:${id}`); return base.buscarPessoa(id); },
      buscarDispositivo: async (id: string) => { if (o.buscarDispositivo) leituras.push(`aparelho:${id}`); return base.buscarDispositivo(id); },
      buscarLoja: async () => { if (o.buscarLoja) leituras.push("loja"); return base.buscarLoja(); },
    },
  };
}

Deno.test("vendedor já na lista da página: igual a hoje, sem ler o banco", async () => {
  const { deps: d, leituras } = deps();
  const r = await reunirDadosTermoCompra({ pessoaId: "p-a", dispositivoId: "d-1" }, d);
  assert(r.ok);
  assertEquals(r.pessoa, vendedorA);
  assertEquals(r.dispositivo, aparelho);
  assertEquals(r.loja, loja);
  assertEquals(leituras, []);
  assertEquals(r.erros, []);
});

Deno.test("vendedor criado no diálogo (fora da lista) mas no banco: termo é gerado", async () => {
  const { deps: d, leituras } = deps();
  const r = await reunirDadosTermoCompra({ pessoaId: "p-novo", dispositivoId: "d-1" }, d);
  assert(r.ok);
  assertEquals(r.pessoa, vendedorNovo);
  assertEquals(leituras, ["pessoa:p-novo"]);
});

Deno.test("vendedor inexistente: motivo claro, sem exceção", async () => {
  const { deps: d } = deps();
  const r = await reunirDadosTermoCompra({ pessoaId: "p-inexistente", dispositivoId: "d-1" }, d);
  assert(!r.ok);
  assertEquals(r.faltando, ["vendedor"]);
  assertEquals(r.motivo, "dados do vendedor não encontrados");
  assertEquals(
    mensagemTermoNaoGerado(r.motivo),
    "Compra registrada, mas não foi possível gerar o termo: dados do vendedor não encontrados. Use o botão Gerar na lista de compras.",
  );
});

Deno.test("leitura do vendedor lança erro: vira motivo + erro para o log, sem exceção", async () => {
  const falha = new Error("rede caiu");
  const { deps: d } = deps({ buscarPessoa: async () => { throw falha; } });
  const r = await reunirDadosTermoCompra({ pessoaId: "p-x", dispositivoId: "d-1" }, d);
  assert(!r.ok);
  assertEquals(r.faltando, ["vendedor"]);
  assertEquals(r.erros, [{ etapa: "ler vendedor", erro: falha }]);
});

Deno.test("dados da loja não carregados: lê do banco e gera", async () => {
  const { deps: d, leituras } = deps({ lojaDaTela: null, buscarLoja: async () => loja });
  const r = await reunirDadosTermoCompra({ pessoaId: "p-a", dispositivoId: "d-1" }, d);
  assert(r.ok);
  assertEquals(r.loja, loja);
  assertEquals(leituras, ["loja"]);
});

Deno.test("dados da loja não carregados e leitura falha: motivo claro", async () => {
  const falha = new Error("sem permissão");
  const semLoja = await reunirDadosTermoCompra({ pessoaId: "p-a", dispositivoId: "d-1" }, deps({ lojaDaTela: undefined }).deps);
  assert(!semLoja.ok);
  assertEquals(semLoja.motivo, "dados da loja não carregados");

  const comErro = await reunirDadosTermoCompra(
    { pessoaId: "p-a", dispositivoId: "d-1" },
    deps({ lojaDaTela: null, buscarLoja: async () => { throw falha; } }).deps,
  );
  assert(!comErro.ok);
  assertEquals(comErro.faltando, ["loja"]);
  assertEquals(comErro.erros, [{ etapa: "ler dados da loja", erro: falha }]);
});

Deno.test("aparelho fora da lista: lido do banco (como já era)", async () => {
  const outro: Aparelho = { id: "d-copia", modelo: "Copia Ficticia" };
  const { deps: d, leituras } = deps({ buscarDispositivo: async (id) => (id === "d-copia" ? outro : null) });
  const r = await reunirDadosTermoCompra({ pessoaId: "p-a", dispositivoId: "d-copia" }, d);
  assert(r.ok);
  assertEquals(r.dispositivo, outro);
  assertEquals(leituras, ["aparelho:d-copia"]);
});

Deno.test("faltando tudo: motivo lista os três na ordem", async () => {
  const r = await reunirDadosTermoCompra(
    { pessoaId: "p-?", dispositivoId: null },
    deps({ pessoasDaTela: [], dispositivosDaTela: [], lojaDaTela: null }).deps,
  );
  assert(!r.ok);
  assertEquals(r.faltando, ["vendedor", "aparelho", "loja"]);
  assertEquals(r.motivo, "dados do vendedor não encontrados, aparelho não encontrado e dados da loja não carregados");
  assertEquals(motivoDaFalta(["aparelho", "loja"]), "aparelho não encontrado e dados da loja não carregados");
});

// ---------- gravar: storage → termo_pdf_url → download ----------

function gravar(o: Partial<DependenciasGravarTermo<string>> = {}) {
  const passos: string[] = [];
  const d: DependenciasGravarTermo<string> = {
    salvar: async (pdf, id) => { passos.push(`salvar:${pdf}:${id}`); return "https://storage/ficticio.pdf"; },
    atualizarTermo: async (id, url) => { passos.push(`atualizar:${id}:${url}`); return 1; },
    baixar: (pdf) => { passos.push(`baixar:${pdf}`); },
    ...o,
  };
  return { passos, d };
}

Deno.test("gravar: caminho feliz mantém a ordem storage → compra → download", async () => {
  const { passos, d } = gravar();
  const r = await gravarTermoDaCompra("PDF", "c-1", d);
  assertEquals(r, { situacao: "salvo", url: "https://storage/ficticio.pdf" });
  assertEquals(passos, ["salvar:PDF:c-1", "atualizar:c-1:https://storage/ficticio.pdf", "baixar:PDF"]);
});

Deno.test("gravar: erro no update de termo_pdf_url → aviso, PDF ainda baixado, sem exceção", async () => {
  const falha = { message: "permission denied", code: "42501" };
  const { passos, d } = gravar({ atualizarTermo: async () => { throw falha; } });
  const r = await gravarTermoDaCompra("PDF", "c-1", d);
  assertEquals(r.situacao, "nao_salvo_na_compra");
  assert(r.situacao === "nao_salvo_na_compra" && r.erro === falha);
  assertEquals(passos, ["salvar:PDF:c-1", "baixar:PDF"]);
  assertEquals(MENSAGEM_TERMO_NAO_SALVO_NA_COMPRA, "O termo foi baixado, mas não ficou salvo na compra; use Gerar na lista");
});

Deno.test("gravar: update sem linha atualizada (0) também avisa", async () => {
  const { d } = gravar({ atualizarTermo: async () => 0 });
  const r = await gravarTermoDaCompra("PDF", "c-1", d);
  assertEquals(r.situacao, "nao_salvo_na_compra");
});

Deno.test("gravar: storage falha → não baixa nem grava (como antes)", async () => {
  const falha = new Error("bucket");
  const { passos, d } = gravar({ salvar: async () => { throw falha; } });
  const r = await gravarTermoDaCompra("PDF", "c-1", d);
  assertEquals(r, { situacao: "falha_storage", erro: falha });
  assertEquals(passos, []);
});
