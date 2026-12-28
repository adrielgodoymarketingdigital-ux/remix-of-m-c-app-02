// Cenários de fiscal-producao-ativar: os mesmos para o banco em memória (suíte Deno) e
// para as funções SQL reais (scripts/testes-fiscal/ativacao-d3b-fluxo.test.ts).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { criarHandler, TEMPO_MAXIMO_MS } from "../../fiscal-producao-ativar/ativar.ts";
import { CHAVE_DO_CERTIFICADO } from "../fiscal/chaveCertificado.ts";
import { CNPJ_LOJA, CNPJ_TITULAR, EMPRESA_NOVA, type Falha, type LojaAtivacao, OUTRO_CNPJ, pedido } from "./ativacaoFake.ts";
import { pfxFake } from "./pfxFake.ts";
import { CHAVE_REAL, CHAVE_TITULAR_PROD, TITULAR_PROD } from "./producaoFake.ts";

const BASE = "https://api.spedy.com.br/v1";

export function rodarCenarios(onde: string, montarLoja: () => Promise<LojaAtivacao>) {
  const teste = (nome: string, fn: (l: LojaAtivacao, chamar: (o?: Parameters<typeof pedido>[0]) => Promise<{ status: number; corpo: Record<string, unknown> }>) => Promise<void>) =>
    Deno.test({
      name: `ativação [${onde}]: ${nome}`,
      sanitizeOps: false,
      sanitizeResources: false,
      fn: async () => {
        const l = await montarLoja();
        const antes = await l.titular();
        const textos: string[] = [];
        await fn(l, async (o) => {
          const r = await criarHandler(l.deps)(pedido(o));
          const t = await r.text();
          textos.push(t);
          return { status: r.status, corpo: JSON.parse(t) };
        });
        // Vale para TODO cenário:
        assertEquals(await l.titular(), antes, "a titular mudou");
        for (const c of l.spedy.chamadas) {
          assert(c.url.startsWith(`${BASE}/companies`), "fora da produção");
          assert(["GET", "POST", "PUT"].includes(c.metodo), `método ${c.metodo}`);
          assert(!(c.url.includes(TITULAR_PROD) && c.metodo !== "GET"), "escreveu na titular");
          if (c.url.endsWith("/certificates") && c.metodo === "POST") assertEquals(c.tipo, "own");
        }
        assert(l.spedy.criadas() <= 2);
        const saida = textos.join() + l.logs.join();
        for (const s of [CHAVE_REAL, CHAVE_TITULAR_PROD, "senha-ficticia", CNPJ_LOJA]) assert(!saida.includes(s), "vazou");
        assert(!textos.join().includes(EMPRESA_NOVA), "id do emissor na resposta");
      },
    });
  const nadaCriado = async (l: LojaAtivacao, vagas = 1) => {
    assertEquals(l.spedy.criadas(), 0);
    assertEquals(await l.vagas(), vagas);
    assertEquals(await l.ambiente(), "homologacao");
  };
  const ativada = async (l: LojaAtivacao) => {
    assertEquals((await l.linha())?.estado, "ativa");
    assertEquals(await l.ambiente(), "producao");
    assertEquals(await l.vagas(), 2);
  };

  teste("tudo certo: as chamadas exatas à Spedy, na ordem, com a chave certa", async (l, chamar) => {
    const r = await chamar({ serie: "001" });
    assertEquals(r, { status: 200, corpo: { ativa: true, renovado: false, certificado_validade: "2049-01-01", certificado_status: "valido" } });
    const cert = CHAVE_DO_CERTIFICADO === "titular" ? CHAVE_TITULAR_PROD : CHAVE_REAL;
    const e = `${BASE}/companies/${EMPRESA_NOVA}`;
    assertEquals(l.spedy.chamadas.map((c) => [c.metodo, c.url, c.chave]), [
      ["GET", `${BASE}/companies/${TITULAR_PROD}`, CHAVE_TITULAR_PROD],
      ["GET", `${BASE}/companies?page=1&pageSize=100`, CHAVE_TITULAR_PROD],
      ["POST", `${BASE}/companies`, CHAVE_TITULAR_PROD],
      ["GET", `${e}/settings`, CHAVE_TITULAR_PROD],
      ["PUT", `${e}/settings`, CHAVE_TITULAR_PROD],
      ["GET", `${e}/settings`, CHAVE_TITULAR_PROD],
      ["POST", `${e}/certificates`, cert],
      ["GET", `${e}/certificates`, cert],
    ]);
    assertEquals(l.spedy.chamadas[4].campos, ["serviceInvoice"]);
    assertEquals(l.spedy.settings, {
      serviceInvoice: { environmentType: "production", issueType: "annfs", series: "1", nextNumber: 43, sendCityTaxNumber: "no" },
      productInvoice: { series: "9" },
    });
    await ativada(l);
    assert(String((await l.linha())?.api_key_cifrada).startsWith("v2:producao:"));
  });

  teste("porta: admin, sem liberação, funcionário, gerente e sem login nunca chegam à Spedy", async (l, chamar) => {
    for (const [token, status] of [["token-admin", 403], ["token-lojista", 403], ["token-funcionario", 403], ["token-gerente", 403], ["x", 401]] as const) {
      assertEquals((await chamar({ token })).status, status, token);
    }
    assertEquals(l.spedy.chamadas, []);
    await nadaCriado(l);
  });

  teste("freio, bloqueio, termos e secret ausente: recusa ANTES de abrir o certificado", async (l, chamar) => {
    const errada = { senha: "outra" }; // se abrisse o arquivo, o motivo seria a senha
    l.freio.ligado = true;
    assertEquals((await chamar(errada)).corpo.motivo, "producao_desligada");
    l.freio.ligado = false;
    await l.liberar("bloqueada");
    assertEquals((await chamar(errada)).corpo.motivo, "producao_nao_liberada");
    await l.liberar("liberada");
    await l.aceitarTermos(false);
    assertEquals((await chamar(errada)).corpo.motivo, "termos_pendentes");
    await l.aceitarTermos(true);
    const { chaveTitular } = l.deps;
    l.deps.chaveTitular = () => " ";
    assertEquals((await chamar(errada)).status, 500);
    l.deps.chaveTitular = chaveTitular;
    await l.cnpjDoCadastro("123");
    assertEquals((await chamar(errada)).corpo.motivo, "dados_pendentes");
    assertEquals(l.spedy.chamadas, []);
    await nadaCriado(l);
  });

  teste("formulário: série, número e confirmação inválidos não gastam nada", async (l, chamar) => {
    for (const o of [{ serie: "0" }, { serie: "A1" }, { serie: "123456" }, { numero: "0" }, { numero: "-1" }, { numero: "1.5" }, { numero: "" }, { numero: "1234567890" }]) {
      assertEquals((await chamar(o)).corpo.motivo, "numeracao", JSON.stringify(o));
    }
    assertEquals((await chamar({ confirmar: "sim" })).corpo.motivo, "confirmacao");
    assertEquals(l.spedy.chamadas, []);
    await nadaCriado(l);
  });

  teste("certificado vencido, de outro CNPJ, lixo ou senha errada: nada vai à Spedy; a 6ª senha errada bloqueia", async (l, chamar) => {
    assertEquals((await chamar({ pfx: pfxFake({ cnpj: CNPJ_LOJA, vence: "2026-12-01T12:00:00Z" }) })).corpo.motivo, "certificado_vencido");
    assertEquals((await chamar({ pfx: pfxFake({ cnpj: OUTRO_CNPJ, vence: "2049-01-01T12:00:00Z" }) })).corpo.motivo, "certificado_outro_cnpj");
    assertEquals((await chamar({ pfx: new Uint8Array([1, 2, 3]) })).status, 400);
    for (let i = 0; i < 5; i++) assertEquals((await chamar({ senha: "errada" })).corpo.motivo, "certificado_senha");
    assertEquals((await chamar()).status, 429);
    assertEquals(l.spedy.chamadas, []);
    await nadaCriado(l);
  });

  teste("CNPJ da titular ou já existente na conta (em outra página): recusa sem gastar vaga", async (l, chamar) => {
    l.spedy.empresas[0].federalTaxNumber = CNPJ_LOJA;
    assertEquals((await chamar()).corpo.motivo, "cnpj_titular");
    l.spedy.empresas[0].federalTaxNumber = CNPJ_TITULAR;
    l.spedy.empresas.push({ id: "x", federalTaxNumber: OUTRO_CNPJ }, { id: "y", federalTaxNumber: "11.222.333/0001-81" });
    assertEquals((await chamar()).corpo.motivo, "cnpj_na_spedy");
    await nadaCriado(l);
  });

  teste("não deu para conferir o CNPJ: recusa sem gastar vaga", async (l, chamar) => {
    for (const rota of ["GET companies/id", "GET companies"]) {
      for (const f of [403, 500, "queda", "estranha"] as Falha[]) {
        l.spedy.falhas[rota] = f;
        assertEquals((await chamar()).corpo.motivo, "conferencia", `${rota} ${f}`);
      }
      delete l.spedy.falhas[rota];
    }
    // Lista maior do que a busca alcança: também recusa, em vez de supor que não existe.
    l.spedy.empresas.push(...Array.from({ length: 25 }, (_, i) => ({ id: `e${i}`, federalTaxNumber: OUTRO_CNPJ })));
    assertEquals((await chamar()).corpo.motivo, "conferencia");
    await nadaCriado(l);
  });

  teste("sem vaga e CNPJ trocado no cadastro: recusados sem criar", async (l, chamar) => {
    await l.teto(1);
    assertEquals((await chamar()).corpo.motivo, "sem_vaga");
    await l.teto(30);
    await l.cnpjDoCadastro(OUTRO_CNPJ);
    assertEquals((await chamar()).corpo.motivo, "certificado_outro_cnpj");
    assertEquals((await chamar({ pfx: pfxFake({ cnpj: OUTRO_CNPJ, vence: "2049-01-01T12:00:00Z" }) })).corpo.motivo, "cnpj_diferente");
    await nadaCriado(l);
  });

  for (const f of [400, 403] as Falha[]) {
    teste(`criação recusada com certeza (${f}): a vaga volta na hora e dá para tentar de novo`, async (l, chamar) => {
      l.spedy.falhas["POST companies"] = f;
      assertEquals((await chamar()).corpo.motivo, "criacao_recusada");
      assertEquals([await l.linha(), await l.vagas(), await l.ambiente()], [null, 1, "homologacao"]);
      l.spedy.falhas = Object.assign(l.spedy.falhas, { "POST companies": undefined });
      assertEquals((await chamar()).status, 200);
      await ativada(l);
    });
  }

  for (const f of [500, "queda", "feito_e_caiu", "estranha"] as Falha[]) {
    teste(`criação sem certeza (${f}): vaga incerta e o dono NUNCA cria de novo`, async (l, chamar) => {
      l.spedy.falhas["POST companies"] = f;
      assertEquals((await chamar()).corpo.motivo, "vaga_incerta");
      delete l.spedy.falhas["POST companies"];
      await l.vencerPrazo();
      for (let i = 0; i < 3; i++) assertEquals((await chamar()).corpo.motivo, "vaga_incerta");
      assertEquals([l.spedy.criadas(), (await l.linha())?.estado, await l.vagas(), await l.ambiente()], [1, "incerta", 2, "homologacao"]);
      assert(l.logs.some((x) => x.startsWith("INTERVENCAO")));
    });
  }

  for (const fora of [["fiscal_gravar_empresa_producao"], ["fiscal_gravar_empresa_producao", "fiscal_marcar_vaga_incerta"], ["fiscal_gravar_empresa_producao", "fiscal_marcar_vaga_incerta", "fiscal_producao_encerrar"]]) {
    teste(`empresa criada e o banco falha (${fora.length} de 3): incerta, sem segunda criação`, async (l, chamar) => {
      fora.forEach((x) => l.rpcFora.add(x));
      assertEquals((await chamar()).corpo.motivo, "vaga_incerta");
      l.rpcFora.clear();
      if (fora.length === 3) assertEquals((await chamar()).corpo.motivo, "em_andamento");
      await l.vencerPrazo();
      assertEquals((await chamar()).corpo.motivo, "vaga_incerta");
      assertEquals([l.spedy.criadas(), await l.vagas()], [1, 2]);
      assert(l.logs.some((x) => x.startsWith("INTERVENCAO") && x.includes(EMPRESA_NOVA)));
    });
  }

  const RETOMA: [string, Falha, string][] = [
    ["GET companies/id/settings", 403, "repita"], ["GET companies/id/settings", "queda", "repita"],
    ["PUT companies/id/settings", 400, "repita"], ["PUT companies/id/settings", "feito_e_caiu", "repita"], ["PUT companies/id/settings", "ignorou", "repita"],
    ["POST companies/id/certificates", 403, "repita"], ["POST companies/id/certificates", 500, "repita"], ["POST companies/id/certificates", "feito_e_caiu", "repita"],
    ["GET companies/id/certificates", 403, "repita"], ["GET companies/id/certificates", "queda", "repita"],
  ];
  for (const [rota, f, motivo] of RETOMA) {
    teste(`falha depois de criar (${rota} ${f}): não ativa; repetir continua sem criar outra`, async (l, chamar) => {
      l.spedy.falhas[rota] = f;
      assertEquals((await chamar()).corpo.motivo, motivo);
      assertEquals([(await l.linha())?.estado, (await l.linha())?.spedy_company_id, await l.ambiente()], ["reservada", EMPRESA_NOVA, "homologacao"]);
      delete l.spedy.falhas[rota];
      assertEquals((await chamar({ numero: "50" })).status, 200);
      assertEquals(l.spedy.criadas(), 1);
      assertEquals((l.spedy.settings.serviceInvoice as Record<string, unknown>).nextNumber, 50);
      await ativada(l);
    });
  }

  teste("a Spedy não confirma o certificado (vencido, de outro CNPJ, sem data, antigo ou nenhum): não ativa", async (l, chamar) => {
    const bom = l.spedy.aoReceber;
    for (const troca of [{ expirationAt: "2020-01-01T12:00:00Z" }, { holderFederalTaxNumber: OUTRO_CNPJ }, { expirationAt: null }, { expirationAt: "2027-06-01T12:00:00Z" }]) {
      l.spedy.aoReceber = { ...bom, ...troca };
      assertEquals((await chamar()).corpo.motivo, "repita", JSON.stringify(troca));
      assertEquals(await l.ambiente(), "homologacao");
    }
    l.spedy.aoReceber = bom;
    assertEquals((await chamar()).status, 200);
    assertEquals(l.spedy.criadas(), 1);
  });

  teste("bloqueada, CNPJ trocado ou freio puxado no meio: o fim recusa ou nada é criado", async (l, chamar) => {
    l.spedy.aoChamar = (rota) => { if (rota === "GET companies") l.freio.ligado = true; };
    assertEquals((await chamar()).corpo.motivo, "producao_desligada");
    await nadaCriado(l);
    l.freio.ligado = false;
    let feito: Promise<void> | null = null;
    l.spedy.aoChamar = (rota) => { if (rota === "PUT companies/id/settings") feito = l.liberar("bloqueada"); };
    assertEquals((await chamar()).corpo.motivo, "mudou");
    await feito;
    assertEquals([(await l.linha())?.estado, await l.ambiente()], ["reservada", "homologacao"]);
    l.spedy.aoChamar = () => {};
    assertEquals((await chamar()).corpo.motivo, "producao_nao_liberada");
    await l.liberar("liberada");
    assertEquals((await chamar()).status, 200);
    assertEquals(l.spedy.criadas(), 1);
  });

  teste("8 cliques ao mesmo tempo: UMA empresa criada", async (l, chamar) => {
    const r = await Promise.all(Array.from({ length: 8 }, () => chamar()));
    assertEquals(l.spedy.criadas(), 1);
    assertEquals(r.filter((x) => x.status === 200).length, 1);
    assert(r.filter((x) => x.status !== 200).every((x) => ["em_andamento", "cnpj_na_spedy", "muitas_tentativas"].includes(String(x.corpo.motivo))));
    await ativada(l);
  });

  teste("demorou demais: para entre os passos com a empresa salva; repetir continua", async (l, chamar) => {
    let agora = 0;
    l.deps.relogio = () => agora;
    l.spedy.aoChamar = (rota) => { if (rota === "POST companies") agora += TEMPO_MAXIMO_MS + 1; };
    assertEquals(await chamar().then((r) => [r.status, r.corpo.motivo]), [503, "repita"]);
    assertEquals((await l.linha())?.spedy_company_id, EMPRESA_NOVA);
    assertEquals((await chamar()).status, 200);
    assertEquals(l.spedy.criadas(), 1);
  });

  teste("renovar: loja ativa troca só o certificado, com freio e bloqueio; só com o CNPJ congelado", async (l, chamar) => {
    assertEquals((await chamar()).status, 200);
    const settings = JSON.stringify(l.spedy.settings);
    l.spedy.chamadas.length = 0;
    l.freio.ligado = true;
    await l.liberar("bloqueada");
    assertEquals((await chamar({ pfx: pfxFake({ cnpj: OUTRO_CNPJ, vence: "2049-01-01T12:00:00Z" }) })).corpo.motivo, "certificado_outro_cnpj");
    assertEquals(l.spedy.chamadas, []);
    l.spedy.falhas["POST companies/id/certificates"] = 500;
    assertEquals((await chamar()).status, 502);
    assertEquals((await l.linha())?.estado, "ativa");
    delete l.spedy.falhas["POST companies/id/certificates"];
    l.spedy.chamadas.length = 0;
    l.spedy.aoReceber = { ...l.spedy.aoReceber, expirationAt: "2049-06-01T12:00:00Z" };
    const r = await chamar({ serie: "", numero: "", confirmar: "" });
    assertEquals([r.status, r.corpo.renovado, r.corpo.certificado_validade], [200, true, "2049-06-01"]);
    assertEquals(l.spedy.chamadas.map((c) => `${c.metodo} ${c.url.slice(BASE.length)}`), [`POST /companies/${EMPRESA_NOVA}/certificates`, `GET /companies/${EMPRESA_NOVA}/certificates`]);
    assertEquals(JSON.stringify(l.spedy.settings), settings);
    await ativada(l);
  });

}
