// deno test supabase/functions/fiscal-empresa-criar/
// Fluxo de fiscal-empresa-criar com token, has_role, banco e emissor simulados.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { bancoFake } from "../_shared/testes/bancoFake.ts";
import {
  ADMIN,
  CHAVE_EMPRESA_FALSA,
  CHAVE_MESTRA_TESTE,
  CHAVE_TITULAR_FALSA,
  CNPJ_TITULAR_FALSO,
  CONFIG_ID,
  configMatriz,
  DONO_LIBERADO,
  type Linha,
  lojaMatriz,
  montarDeps,
  postJson,
  provedorFake,
  segredoCifrado,
  TITULAR_ID_FALSO,
} from "../_shared/testes/fiscalFake.ts";
import { MARCADOR_TITULAR, MSG } from "../_shared/fiscal/acesso.ts";
import { MSG_TITULAR, vincularTitular } from "./vincularTitular.ts";
import { decifrar, ErroCifra, importarChaveMestra } from "../_shared/fiscal/cifra.ts";
import { erroProvedor } from "../_shared/fiscal/spedy.ts";
import { criarHandler, MSG_CRIAR } from "./criarEmpresa.ts";
import { montarDadosEmpresa } from "./montarDados.ts";

const tabelasBase = (cfg: Linha = {}, loja: Linha = {}): Record<string, Linha[]> => ({
  fiscal_config: [configMatriz(cfg)],
  configuracoes_loja: [lojaMatriz(loja)],
  fiscal_segredos: [],
});

function montar(tabelas = tabelasBase(), roteiro: Parameters<typeof provedorFake>[0] = {}, extra = {}) {
  const p = provedorFake(roteiro);
  const { deps, logs } = montarDeps(tabelas, p.provedor, extra);
  return { handler: criarHandler(deps), tabelas, chamadas: p.chamadas, logs };
}

/** Só as chamadas que CRIAM empresa (a consulta da titular vem antes, sempre). */
const criacoes = (chamadas: { metodo: string; args: unknown[] }[]) => chamadas.filter((c) => c.metodo === "criarEmpresa");

const semChaveNosLogs = (logs: string[]) => assert(!logs.join("\n").includes(CHAVE_EMPRESA_FALSA), "chave apareceu no log");

Deno.test("sem token, token inválido e não admin: 401/403, nada gravado e emissor não chamado", async () => {
  const { handler, tabelas, chamadas } = montar();
  assertEquals((await handler(postJson())).status, 401);
  assertEquals((await handler(postJson("token-que-nao-vale"))).status, 401);
  assertEquals((await handler(postJson("token-lojista"))).status, 403);
  assertEquals(chamadas.length, 0);
  assertEquals(tabelas.fiscal_segredos.length, 0);
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, null);
});

Deno.test("produção: recusado com o aviso de configuração manual, sem chamar o emissor nem gravar", async () => {
  for (const cfg of [{ ambiente: "producao" }, { ambiente: "producao", spedy_company_id: "titular-prod-1" }]) {
    const { handler, tabelas, chamadas } = montar(tabelasBase(cfg));
    const r = await handler(postJson("token-admin"));
    const corpo = await r.json();
    assertEquals([r.status, corpo.error, corpo.motivo], [403, MSG.configuracaoManualProducao, "producao_manual"]);
    assertEquals(corpo.error, "Em produção, o certificado e a empresa são configurados à mão. Fale com o suporte.");
    assertEquals(chamadas.length, 0);
    assertEquals(tabelas.fiscal_segredos.length, 0);
    assertEquals(tabelas.fiscal_config[0].ambiente, "producao");
  }
});

Deno.test("ambiente desconhecido: continua recusado como 'só homologação', sem chamar o emissor", async () => {
  const { handler, chamadas } = montar(tabelasBase({ ambiente: "teste" }));
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 403);
  assert((await r.json()).error.includes("homologação"));
  assertEquals(chamadas.length, 0);
});

Deno.test("sem configuração fiscal salva: 400", async () => {
  const { handler, chamadas } = montar({ fiscal_config: [], configuracoes_loja: [lojaMatriz()], fiscal_segredos: [] });
  assertEquals((await handler(postJson("token-admin"))).status, 400);
  assertEquals(chamadas.length, 0);
});

Deno.test("caminho feliz: chave cifrada ANTES do vínculo; id gravado; chave nunca volta nem vai ao log", async () => {
  const ordem: string[] = [];
  const tabelas = tabelasBase();
  const base = bancoFake(tabelas);
  const db = {
    from: (t: string) => {
      const b = base.from(t);
      const up = b.update;
      b.update = (p: Linha) => (ordem.push(`${t}:${Object.keys(p).join(",")}`), up(p));
      return b;
    },
  };
  const { handler, chamadas, logs } = montar(tabelas, {}, { db });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 200);
  const texto = await r.text();
  assert(!texto.includes(CHAVE_EMPRESA_FALSA), "chave voltou ao navegador");
  assertEquals(JSON.parse(texto).config.spedy_company_id, "emp-falsa-1");

  assertEquals(ordem, ["fiscal_segredos:api_key_cifrada", "fiscal_config:spedy_company_id,certificado_status"]);
  const cifrada = String(tabelas.fiscal_segredos[0].api_key_cifrada);
  assert(cifrada.startsWith("v1:") && !cifrada.includes(CHAVE_EMPRESA_FALSA));
  assertEquals(await decifrar(cifrada, await importarChaveMestra(CHAVE_MESTRA_TESTE), CONFIG_ID), CHAVE_EMPRESA_FALSA);
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, "emp-falsa-1");

  // Dados enviados vêm do banco (CNPJ só dígitos), não do corpo.
  const enviado = criacoes(chamadas)[0].args[0] as { cnpj: string; regime: string; endereco: { codigoIbge: string } };
  assertEquals([enviado.cnpj, enviado.regime, enviado.endereco.codigoIbge], ["12345678000190", "simples_nacional", "3550308"]);
  semChaveNosLogs(logs);
});

Deno.test("idempotente: já conectada -> devolve o estado e NÃO chama o emissor", async () => {
  const { handler, chamadas, tabelas } = montar(tabelasBase({ spedy_company_id: "emp-existente" }));
  for (let i = 0; i < 2; i++) {
    const r = await handler(postJson("token-admin"));
    assertEquals(r.status, 200);
    const corpo = await r.json();
    assertEquals([corpo.jaConectada, corpo.config.spedy_company_id], [true, "emp-existente"]);
  }
  assertEquals(chamadas.length, 0);
  assertEquals(tabelas.fiscal_segredos.length, 0);
});

Deno.test("segunda chamada depois de conectar não cria outra empresa", async () => {
  const { handler, chamadas } = montar();
  assertEquals((await handler(postJson("token-admin"))).status, 200);
  assertEquals((await handler(postJson("token-admin"))).status, 200);
  assertEquals(chamadas.filter((c) => c.metodo === "criarEmpresa").length, 1);
});

Deno.test("dados faltando: 400 com a lista, sem chamar o emissor", async () => {
  const { handler, chamadas } = montar(tabelasBase({ regime_tributario: null, codigo_ibge_municipio: null }, { cnpj: "123", razao_social: "" }));
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 400);
  const corpo = await r.json();
  assertEquals(corpo.faltando.length, 4);
  assert(corpo.faltando.some((f: string) => f.startsWith("CNPJ")));
  assertEquals(chamadas.length, 0);
  // Sem cadastro da loja.
  const sem = montar({ fiscal_config: [configMatriz()], configuracoes_loja: [], fiscal_segredos: [] });
  assertEquals((await sem.handler(postJson("token-admin"))).status, 400);
});

Deno.test("montarDadosEmpresa: CNPJ repetido inválido; nome fantasia cai na razão social; UF/CEP normalizados", () => {
  const r = montarDadosEmpresa(configMatriz(), lojaMatriz({ nome_loja: "", cep: "01000-000", estado: "sp" }));
  assert(r.ok);
  if (r.ok) assertEquals([r.dados.nomeFantasia, r.dados.endereco.cep, r.dados.endereco.uf], ["Loja Teste Ltda", "01000000", "SP"]);
  assertEquals(montarDadosEmpresa(configMatriz(), lojaMatriz({ cnpj: "11111111111111" })).ok, false);
});

Deno.test("emissor recusou com certeza (400): erro amigável, reserva desfeita, pode tentar de novo", async () => {
  const { handler, tabelas, chamadas } = montar(tabelasBase(), { criar: erroProvedor("validacao", false, 400) });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 400);
  assertEquals(tabelas.fiscal_segredos[0].api_key_cifrada, null);
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, null);
  // Nova tentativa chama de novo.
  await handler(postJson("token-admin"));
  assertEquals(criacoes(chamadas).length, 2);
});

Deno.test("resultado incerto (tempo esgotado): reserva mantida e nova tentativa recusada sem chamar o emissor", async () => {
  const { handler, tabelas, chamadas, logs } = montar(tabelasBase(), { criar: erroProvedor("tempo_esgotado", true) });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 502);
  assert((await r.json()).error.includes("Não tente de novo"));
  assert(String(tabelas.fiscal_segredos[0].api_key_cifrada).startsWith("reserva:"));
  assert(logs.some((l) => l.includes("INTERVENCAO")));
  const r2 = await handler(postJson("token-admin"));
  assertEquals([r2.status, (await r2.json()).error], [409, MSG_CRIAR.emAndamento]);
  assertEquals(criacoes(chamadas).length, 1);
});

Deno.test("falha ao gravar a chave: erro de intervenção explícito, vínculo NÃO gravado, log sem a chave", async () => {
  const tabelas = tabelasBase();
  const db = bancoFake(tabelas, (t, op, p) => (t === "fiscal_segredos" && op === "update" && String(p.api_key_cifrada).startsWith("v1:") ? "disco cheio" : null));
  const { handler, logs } = montar(tabelas, {}, { db });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 500);
  const corpo = await r.json();
  assertEquals(corpo.error, MSG_CRIAR.chaveNaoSalva);
  assertEquals(corpo.spedy_company_id, "emp-falsa-1");
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, null);
  assert(logs.some((l) => l.includes("INTERVENCAO") && l.includes("emp-falsa-1")));
  semChaveNosLogs(logs);
});

Deno.test("falha ao gravar o vínculo depois da chave: intervenção; próxima chamada não cria outra", async () => {
  const tabelas = tabelasBase();
  const db = bancoFake(tabelas, (t, op) => (t === "fiscal_config" && op === "update" ? "falha simulada" : null));
  const { handler, chamadas, logs } = montar(tabelas, {}, { db });
  const r = await handler(postJson("token-admin"));
  assertEquals([r.status, (await r.json()).error], [500, MSG_CRIAR.vinculoNaoSalvo]);
  assert(String(tabelas.fiscal_segredos[0].api_key_cifrada).startsWith("v1:"));
  const r2 = await handler(postJson("token-admin"));
  assertEquals([r2.status, (await r2.json()).error], [409, MSG_CRIAR.chaveSemVinculo]);
  assertEquals(criacoes(chamadas).length, 1);
  semChaveNosLogs(logs);
});

Deno.test("chave mestra ausente/inválida: falha fechada ANTES de chamar o emissor, nada gravado", async () => {
  const { handler, tabelas, chamadas } = montar(tabelasBase(), {}, { chaveMestra: () => Promise.reject(new ErroCifra("FISCAL_CIPHER_KEY não configurada")) });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 500);
  assertEquals(criacoes(chamadas).length, 0);
  assertEquals(tabelas.fiscal_segredos.length, 0);
});

Deno.test("duas abas: a reserva barra a segunda (23505 no insert) sem chamar o emissor", async () => {
  const tabelas = tabelasBase();
  const base = bancoFake(tabelas);
  const db = {
    from: (t: string) => {
      const b = base.from(t);
      if (t === "fiscal_segredos") {
        b.insert = () => ({ then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: "23505", message: "duplicate" } }).then(ok) });
      }
      return b;
    },
  };
  const { handler, chamadas } = montar(tabelas, {}, { db });
  const r = await handler(postJson("token-admin"));
  assertEquals([r.status, (await r.json()).error], [409, MSG_CRIAR.emAndamento]);
  assertEquals(criacoes(chamadas).length, 0);
});

Deno.test("linha de segredo já existente sem chave: reserva por update condicional e grava normalmente", async () => {
  const tabelas = tabelasBase();
  tabelas.fiscal_segredos.push({ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: null, csc_id: "1" });
  const { handler } = montar(tabelas);
  assertEquals((await handler(postJson("token-admin"))).status, 200);
  assertEquals(tabelas.fiscal_segredos.length, 1);
  assert(String(tabelas.fiscal_segredos[0].api_key_cifrada).startsWith("v1:"));
  assertEquals(tabelas.fiscal_segredos[0].csc_id, "1");
});

Deno.test("já existe chave cifrada sem vínculo: 409 de intervenção, emissor não chamado", async () => {
  const tabelas = tabelasBase();
  tabelas.fiscal_segredos.push({ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: await segredoCifrado() });
  const { handler, chamadas } = montar(tabelas);
  assertEquals((await handler(postJson("token-admin"))).status, 409);
  assertEquals(chamadas.length, 0);
});

Deno.test("OPTIONS responde CORS; GET é 405", async () => {
  const { handler } = montar();
  assertEquals((await handler(new Request("http://local/x", { method: "OPTIONS" }))).status, 200);
  assertEquals((await handler(new Request("http://local/x", { method: "GET" }))).status, 405);
});

// ---------------------------------------------------------------------------
// Modo titular: CNPJ da matriz igual ao da empresa titular (como o emissor responde).

/** Loja cujo CNPJ (formatado, como o usuário digita) é o mesmo da titular falsa. */
const lojaTitular = (extra: Linha = {}) => lojaMatriz({ cnpj: "11.222.333/0001-81", razao_social: "Titular Exemplo Ltda", ...extra });
const tabelasTitular = (cfg: Linha = {}): Record<string, Linha[]> => ({
  fiscal_config: [configMatriz(cfg)],
  configuracoes_loja: [lojaTitular()],
  fiscal_segredos: [],
});
/** Nada de chave da titular, chave da empresa, CNPJ nem razão social no log. */
const logLimpo = (logs: string[]) => {
  const t = logs.join("\n");
  for (const m of [CHAVE_TITULAR_FALSA, CHAVE_EMPRESA_FALSA, CNPJ_TITULAR_FALSO, "11.222.333", "12345678000190", "Titular Exemplo", "Loja Teste Ltda"]) {
    assert(!t.includes(m), `log vazou: ${m.slice(0, 6)}...`);
  }
};

Deno.test("titular: CNPJ igual vincula a titular SEM chamar criarEmpresa; marcador, não chave", async () => {
  const { handler, tabelas, chamadas, logs } = montar(tabelasTitular());
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 200);
  const texto = await r.text();
  const corpo = JSON.parse(texto);
  assertEquals([corpo.modoTitular, corpo.aviso, corpo.config.spedy_company_id, corpo.config.certificado_status], [true, MSG_TITULAR.vinculada, TITULAR_ID_FALSO, "nao_enviado"]);
  assert(!texto.includes(CHAVE_TITULAR_FALSA) && !texto.includes(MARCADOR_TITULAR));

  assertEquals(chamadas.map((c) => c.metodo), ["lerEmpresaTitular"]);
  assertEquals(chamadas[0].args, [TITULAR_ID_FALSO]);
  assertEquals(tabelas.fiscal_segredos.length, 1);
  assertEquals(tabelas.fiscal_segredos[0].api_key_cifrada, MARCADOR_TITULAR);
  assertEquals([tabelas.fiscal_config[0].spedy_company_id, tabelas.fiscal_config[0].certificado_status], [TITULAR_ID_FALSO, "nao_enviado"]);
  assertEquals([tabelas.fiscal_config[0].ambiente, tabelas.fiscal_config[0].ativo], ["homologacao", false]);
  assert(!JSON.stringify(tabelas).includes(CHAVE_TITULAR_FALSA), "chave da titular gravada no banco");
  logLimpo(logs);
});

Deno.test("titular: CNPJ diferente consulta a titular e segue o fluxo normal (cria a empresa adicional)", async () => {
  const { handler, tabelas, chamadas, logs } = montar();
  assertEquals((await handler(postJson("token-admin"))).status, 200);
  assertEquals(chamadas.map((c) => c.metodo), ["lerEmpresaTitular", "criarEmpresa"]);
  assert(String(tabelas.fiscal_segredos[0].api_key_cifrada).startsWith("v1:"));
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, "emp-falsa-1");
  logLimpo(logs);
});

Deno.test("titular: secret SPEDY_SANDBOX_TITULAR_ID ausente/vazio falha fechado, sem consultar nem criar", async () => {
  for (const vazio of ["", "   "]) {
    for (const tabelas of [tabelasTitular(), tabelasBase()]) {
      const { handler, chamadas } = montar(tabelas, {}, { titularId: () => vazio });
      const r = await handler(postJson("token-admin"));
      assertEquals([r.status, (await r.json()).error], [500, MSG.titularNaoConfigurada]);
      assertEquals(chamadas.length, 0);
      assertEquals(tabelas.fiscal_segredos.length, 0);
      assertEquals(tabelas.fiscal_config[0].spedy_company_id, null);
    }
  }
});

Deno.test("titular: consulta da titular falhando não reserva nem cria nada; dá para tentar de novo", async () => {
  const erros = [erroProvedor("tempo_esgotado", true), erroProvedor("indisponivel", true, 503), erroProvedor("chave_invalida", false, 401), erroProvedor("resposta_invalida", false)];
  for (const erro of erros) {
    for (const tabelas of [tabelasTitular(), tabelasBase()]) {
      const { handler, chamadas, logs } = montar(tabelas, { titular: erro });
      const r = await handler(postJson("token-admin"));
      assertEquals(r.status, 502, erro.motivo);
      const msg = (await r.json()).error as string;
      assert(msg.includes("Nada foi criado"), msg);
      assertEquals(chamadas.map((c) => c.metodo), ["lerEmpresaTitular"]);
      assertEquals(tabelas.fiscal_segredos.length, 0);
      assertEquals(tabelas.fiscal_config[0].spedy_company_id, null);
      assert(logs.some((l) => l.includes(erro.motivo)), "log sem o motivo");
      logLimpo(logs);
    }
  }
});

Deno.test("titular: não admin recebe 403 e nada é consultado nem gravado (handler e vincularTitular direto)", async () => {
  const { handler, tabelas, chamadas } = montar(tabelasTitular());
  assertEquals((await handler(postJson("token-lojista"))).status, 403);
  assertEquals(chamadas.length, 0);
  assertEquals(tabelas.fiscal_segredos.length, 0);

  // Defesa em profundidade: mesmo chamado direto, vincularTitular confere has_role.
  const t2 = tabelasTitular();
  const { deps } = montarDeps(t2, provedorFake().provedor, { ehAdmin: () => Promise.resolve(false) });
  const r = await vincularTitular(deps, { userId: ADMIN, config: t2.fiscal_config[0], segredo: null, titularId: TITULAR_ID_FALSO });
  assertEquals(r.status, 403);
  assertEquals(t2.fiscal_segredos.length, 0);
  assertEquals(t2.fiscal_config[0].spedy_company_id, null);
});

Deno.test("titular: produção bloqueada antes de consultar a titular", async () => {
  const { handler, tabelas, chamadas } = montar(tabelasTitular({ ambiente: "producao" }));
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 403);
  assertEquals((await r.json()).error, MSG.configuracaoManualProducao);
  assertEquals(chamadas.length, 0);
  assertEquals(tabelas.fiscal_segredos.length, 0);
});

Deno.test("titular: clicar duas vezes (em sequência e ao mesmo tempo) vincula uma vez só e nunca cria", async () => {
  const seq = montar(tabelasTitular());
  assertEquals((await seq.handler(postJson("token-admin"))).status, 200);
  const r2 = await seq.handler(postJson("token-admin"));
  assertEquals([r2.status, (await r2.json()).jaConectada], [200, true]);
  assertEquals(seq.chamadas.map((c) => c.metodo), ["lerEmpresaTitular"]);
  assertEquals(seq.tabelas.fiscal_segredos.length, 1);

  // Banco real: fiscal_segredos.config_id é único (23505). O bancoFake não impõe isso.
  const tPar = tabelasTitular();
  const basePar = bancoFake(tPar);
  const dbUnico = {
    from: (t: string) => {
      const b = basePar.from(t);
      if (t === "fiscal_segredos") {
        const ins = b.insert;
        // Confere na EXECUÇÃO (then), como o banco, não na montagem da consulta.
        b.insert = (p: Linha) => ({
          then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) =>
            tPar.fiscal_segredos.some((x) => x.config_id === p.config_id)
              ? Promise.resolve({ data: null, error: { code: "23505", message: "duplicate" } }).then(ok, erro)
              : ins(p).then(ok, erro),
        });
      }
      return b;
    },
  };
  const par = montar(tPar, {}, { db: dbUnico });
  const rs = await Promise.all([par.handler(postJson("token-admin")), par.handler(postJson("token-admin"))]);
  assertEquals(rs.map((r) => r.status), [200, 200]);
  assertEquals(par.chamadas.filter((c) => c.metodo === "criarEmpresa").length, 0);
  assertEquals(par.tabelas.fiscal_segredos.length, 1);
  assertEquals(par.tabelas.fiscal_segredos[0].api_key_cifrada, MARCADOR_TITULAR);
  assertEquals(par.tabelas.fiscal_config[0].spedy_company_id, TITULAR_ID_FALSO);
});

Deno.test("titular: insert do marcador em conflito (outra aba) aceita o marcador já gravado; reserva alheia -> 409", async () => {
  for (const [valorNoBanco, status] of [[MARCADOR_TITULAR, 200], ["reserva:2026-12-16T00:00:00.000Z", 409]] as const) {
    const tabelas = tabelasTitular();
    const base = bancoFake(tabelas);
    const db = {
      from: (t: string) => {
        const b = base.from(t);
        if (t === "fiscal_segredos") {
          b.insert = () => {
            tabelas.fiscal_segredos.push({ id: "seg-x", config_id: CONFIG_ID, api_key_cifrada: valorNoBanco });
            return { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: "23505", message: "duplicate" } }).then(ok) };
          };
        }
        return b;
      },
    };
    const { handler, chamadas } = montar(tabelas, {}, { db });
    assertEquals((await handler(postJson("token-admin"))).status, status);
    assertEquals(chamadas.filter((c) => c.metodo === "criarEmpresa").length, 0);
  }
});

Deno.test("titular: linha livre depois de recusa 4xx anterior (reserva desfeita) vincula normalmente", async () => {
  // 1ª tentativa: emissor recusou o POST (400) e a reserva foi desfeita.
  const tabelas = tabelasTitular();
  const antes = montar(tabelas, { titular: { id: TITULAR_ID_FALSO, cnpj: "99888777000166" }, criar: erroProvedor("validacao", false, 400) });
  assertEquals((await antes.handler(postJson("token-admin"))).status, 400);
  assertEquals(tabelas.fiscal_segredos[0].api_key_cifrada, null);
  // 2ª tentativa, agora reconhecendo a titular: ocupa a linha existente com o marcador.
  const depois = montar(tabelas);
  assertEquals((await depois.handler(postJson("token-admin"))).status, 200);
  assertEquals(depois.chamadas.map((c) => c.metodo), ["lerEmpresaTitular"]);
  assertEquals(tabelas.fiscal_segredos.length, 1);
  assertEquals(tabelas.fiscal_segredos[0].api_key_cifrada, MARCADOR_TITULAR);
});

Deno.test("titular: reserva de tentativa anterior com resultado incerto -> 409, sem consultar nem criar", async () => {
  const tabelas = tabelasTitular();
  tabelas.fiscal_segredos.push({ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: "reserva:2026-12-16T00:00:00.000Z" });
  const { handler, chamadas } = montar(tabelas);
  const r = await handler(postJson("token-admin"));
  assertEquals([r.status, (await r.json()).error], [409, MSG_CRIAR.emAndamento]);
  assertEquals(chamadas.length, 0);
});

Deno.test("titular: vínculo falhou -> 500, marcador fica e a nova tentativa completa sem criar", async () => {
  const tabelas = tabelasTitular();
  const falha = montar(tabelas, {}, { db: bancoFake(tabelas, (t, op) => (t === "fiscal_config" && op === "update" ? "falha simulada" : null)) });
  const r = await falha.handler(postJson("token-admin"));
  assertEquals([r.status, (await r.json()).error], [500, MSG_TITULAR.vinculoNaoSalvo]);
  assertEquals(tabelas.fiscal_segredos[0].api_key_cifrada, MARCADOR_TITULAR);
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, null);
  const ok = montar(tabelas);
  assertEquals((await ok.handler(postJson("token-admin"))).status, 200);
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, TITULAR_ID_FALSO);
  assertEquals(ok.chamadas.filter((c) => c.metodo === "criarEmpresa").length, 0);
});

Deno.test("titular: marcador sem vínculo e CNPJ da loja mudou -> 409 de intervenção, nada criado", async () => {
  const tabelas = tabelasBase();
  tabelas.fiscal_segredos.push({ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR });
  const { handler, chamadas } = montar(tabelas);
  const r = await handler(postJson("token-admin"));
  assertEquals([r.status, (await r.json()).error], [409, MSG_CRIAR.titularCnpjMudou]);
  assertEquals(chamadas.filter((c) => c.metodo === "criarEmpresa").length, 0);
  assertEquals(tabelas.fiscal_segredos[0].api_key_cifrada, MARCADOR_TITULAR);
});

Deno.test("recusa 400 do POST continua com a mensagem genérica; log leva motivo e status HTTP", async () => {
  const { handler, logs } = montar(tabelasBase(), { criar: erroProvedor("validacao", false, 400) });
  const r = await handler(postJson("token-admin"));
  assertEquals([r.status, (await r.json()).error], [400, erroProvedor("validacao", false).message]);
  assert(logs.some((l) => l.startsWith("emissor recusou a criação") && l.includes('"motivo":"validacao"') && l.includes('"status":400')));
  logLimpo(logs);
});

Deno.test("perfil da loja em CPF: não conecta, nunca usa o cpf nem o cnpj antigo, sem chamar o emissor", async () => {
  // cnpj antigo válido sobrou na linha + cpf preenchido: com tipo_documento='cpf' nenhum dos dois vira CNPJ.
  const loja = { tipo_documento: "cpf", cpf: "52998224725" };
  const r = montarDadosEmpresa(configMatriz(), lojaMatriz(loja));
  assertEquals(r.ok, false);
  if (!r.ok) assert(r.faltando.some((f) => f.includes("é preciso ter CNPJ")));

  const { handler, chamadas } = montar(tabelasBase({}, loja));
  const resp = await handler(postJson("token-admin"));
  assertEquals(resp.status, 400);
  const corpo = await resp.json();
  assert(corpo.faltando.some((f: string) => f.includes("perfil da loja está como CPF")));
  assertEquals(chamadas.length, 0);
});

Deno.test("perfil em CNPJ (tipo_documento='cnpj' ou ausente, antes da migration): igual a antes", () => {
  const semColuna = montarDadosEmpresa(configMatriz(), lojaMatriz());
  const comColuna = montarDadosEmpresa(configMatriz(), lojaMatriz({ tipo_documento: "cnpj", cpf: "52998224725" }));
  assert(semColuna.ok && comColuna.ok);
  assertEquals(comColuna, semColuna);
});

Deno.test("vagas de teste cheias: o dono é parado antes de reservar e de criar; admin e erro de leitura seguem", async () => {
  const doDono = () => ({ fiscal_config: [configMatriz({ user_id: DONO_LIBERADO })], configuracoes_loja: [lojaMatriz({ user_id: DONO_LIBERADO })], fiscal_segredos: [] as Linha[] });
  const cheia = montar(doDono(), {}, { vagaLivre: () => Promise.resolve(false) });
  const r = await cheia.handler(postJson("token-dono"));
  assertEquals([r.status, (await r.json()).error], [409, MSG_CRIAR.semVaga]);
  assertEquals([criacoes(cheia.chamadas).length, cheia.tabelas.fiscal_segredos.length], [0, 0]);

  for (const vagaLivre of [() => Promise.resolve(true), () => Promise.reject(new Error("fora"))]) {
    const m = montar(doDono(), {}, { vagaLivre });
    assertEquals((await m.handler(postJson("token-dono"))).status, 200);
    assertEquals(criacoes(m.chamadas).length, 1);
  }
  const admin = montar(undefined, {}, { vagaLivre: () => Promise.resolve(false) });
  assertEquals((await admin.handler(postJson("token-admin"))).status, 200);

  // Já conectada não precisa de vaga.
  const ja = montar({ ...doDono(), fiscal_config: [configMatriz({ user_id: DONO_LIBERADO, spedy_company_id: "emp-1" })] }, {}, { vagaLivre: () => Promise.resolve(false) });
  assertEquals((await ja.handler(postJson("token-dono"))).status, 200);
});
