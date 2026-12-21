// deno test supabase/functions/fiscal-status-sincronizar/
// Sincronização do status do certificado com token, banco e emissor simulados.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { erroProvedor } from "../_shared/fiscal/spedy.ts";
import {
  ADMIN,
  CHAVE_EMPRESA_FALSA,
  CHAVE_TITULAR_FALSA,
  CONFIG_ID,
  configMatriz,
  type Linha,
  montarDeps,
  postJson,
  provedorFake,
  segredoCifrado,
  TITULAR_ID_FALSO,
} from "../_shared/testes/fiscalFake.ts";
import { MARCADOR_TITULAR } from "../_shared/fiscal/acesso.ts";
import type { AcessoProducaoNfse } from "../_shared/fiscal/nfseAcesso.ts";
import type { EstadoEmpresa } from "../_shared/fiscal/provedor.ts";
import { provedorNfseFake } from "../_shared/testes/nfseFake.ts";
import { criarHandler } from "./sincronizarStatus.ts";

async function tabelasConectadas(cfg: Linha = {}): Promise<Record<string, Linha[]>> {
  return {
    fiscal_config: [configMatriz({ spedy_company_id: "emp-falsa-1", certificado_validade: "2026-01-01", certificado_status: "valido", ...cfg })],
    fiscal_segredos: [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: await segredoCifrado() }],
  };
}

function montar(tabelas: Record<string, Linha[]>, roteiro: Parameters<typeof provedorFake>[0] = {}) {
  const p = provedorFake(roteiro);
  const { deps, logs } = montarDeps(tabelas, p.provedor);
  return { handler: criarHandler(deps), chamadas: p.chamadas, logs };
}

Deno.test("sem token, token inválido e não admin: 401/403", async () => {
  const { handler, chamadas } = montar(await tabelasConectadas());
  assertEquals((await handler(postJson())).status, 401);
  assertEquals((await handler(postJson("token-que-nao-vale"))).status, 401);
  assertEquals((await handler(postJson("token-lojista"))).status, 403);
  assertEquals(chamadas.length, 0);
});

Deno.test("produção sem acesso de produção nas dependências: 409 producao_nao_liberada, nada chamado", async () => {
  const { handler, chamadas } = montar(await tabelasConectadas({ ambiente: "producao" }));
  const r = await handler(postJson("token-admin"));
  assertEquals([r.status, (await r.json()).motivo], [409, "producao_nao_liberada"]);
  assertEquals(chamadas.length, 0);
});

Deno.test("ambiente desconhecido: recusado sem chamar o emissor", async () => {
  const { handler, chamadas } = montar(await tabelasConectadas({ ambiente: "production" }));
  assertEquals((await handler(postJson("token-admin"))).status, 403);
  assertEquals(chamadas.length, 0);
});

Deno.test("lê com a chave da empresa e atualiza só validade e status; chave não vaza", async () => {
  const tabelas = await tabelasConectadas();
  const { handler, chamadas, logs } = montar(tabelas);
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 200);
  const texto = await r.text();
  assert(!texto.includes(CHAVE_EMPRESA_FALSA));
  assertEquals(chamadas.map((c) => c.metodo), ["lerEmpresa"]);
  assertEquals(chamadas[0].args, ["emp-falsa-1", CHAVE_EMPRESA_FALSA]);
  assertEquals([tabelas.fiscal_config[0].certificado_validade, tabelas.fiscal_config[0].certificado_status], ["2027-03-09", "valido"]);
  assert(!logs.join("\n").includes(CHAVE_EMPRESA_FALSA));
});

Deno.test("sem certificado no emissor: status nao_enviado e validade nula", async () => {
  const tabelas = await tabelasConectadas();
  const { handler } = montar(tabelas, { ler: { certificado: null } });
  assertEquals((await handler(postJson("token-admin"))).status, 200);
  assertEquals([tabelas.fiscal_config[0].certificado_validade, tabelas.fiscal_config[0].certificado_status], [null, "nao_enviado"]);
});

Deno.test("não conectada: 409; emissor com erro: 502 sem alterar o banco", async () => {
  assertEquals((await montar({ fiscal_config: [configMatriz()], fiscal_segredos: [] }).handler(postJson("token-admin"))).status, 409);
  const tabelas = await tabelasConectadas();
  const { handler } = montar(tabelas, { ler: erroProvedor("limite", false, 429) });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 502);
  assert((await r.json()).error.includes("Aguarde"));
  assertEquals(tabelas.fiscal_config[0].certificado_status, "valido");
});

Deno.test("titular: marcador lê o estado com a chave do secret da titular, sem vazar a chave", async () => {
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [configMatriz({ spedy_company_id: TITULAR_ID_FALSO, certificado_status: "nao_enviado" })],
    fiscal_segredos: [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR }],
  };
  const { handler, chamadas, logs } = montar(tabelas);
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 200);
  assert(!(await r.text()).includes(CHAVE_TITULAR_FALSA));
  assertEquals(chamadas[0].args, [TITULAR_ID_FALSO, CHAVE_TITULAR_FALSA]);
  assertEquals(tabelas.fiscal_config[0].certificado_status, "valido");
  assert(!logs.join("\n").includes(CHAVE_TITULAR_FALSA));
});

// ---------------------------------------------------------------------------
// Config da matriz em PRODUÇÃO (só leitura no emissor)
// ---------------------------------------------------------------------------

const CHAVE_PROD_FALSA = "chave-prod-falsa-7777";
const PROD_TITULAR_ID = "titular-prod-falsa-1";

async function montarProducao(op: {
  ambiente?: "homologacao" | "producao";
  companyId?: string;
  segredo?: string;
  producao?: Partial<AcessoProducaoNfse> | null;
  lerProd?: () => Promise<EstadoEmpresa>;
} = {}) {
  const ambiente = op.ambiente ?? "producao";
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [configMatriz({
      ambiente,
      spedy_company_id: op.companyId ?? (ambiente === "producao" ? PROD_TITULAR_ID : TITULAR_ID_FALSO),
      certificado_validade: "2026-01-01",
      certificado_status: "vencido",
    })],
    fiscal_segredos: [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: op.segredo ?? MARCADOR_TITULAR }],
    notas_fiscais_eventos: [],
  };
  const sandbox = provedorFake();
  const chamadasProd: unknown[][] = [];
  const producao: AcessoProducaoNfse | undefined = op.producao === null ? undefined : {
    nfse: provedorNfseFake().provedor,
    chaveTitular: () => CHAVE_PROD_FALSA,
    titularId: () => PROD_TITULAR_ID,
    usuariosLiberados: () => ` ${ADMIN} `,
    empresa: {
      lerEmpresa: (id, chave) => {
        chamadasProd.push([id, chave]);
        return op.lerProd ? op.lerProd() : Promise.resolve({ certificado: { validade: "2027-08-01", ativo: true, documentoTitular: null } });
      },
    },
    ...op.producao,
  };
  const { deps: base, logs } = montarDeps(tabelas, sandbox.provedor);
  const handler = criarHandler({ ...base, producao });
  return { handler, tabelas, sandbox: sandbox.chamadas, chamadasProd, logs };
}

Deno.test("produção liberada: lê o certificado na PRODUÇÃO (id/chave da titular de produção) e atualiza só validade/status", async () => {
  const m = await montarProducao();
  const r = await m.handler(postJson("token-admin"));
  const texto = await r.text();
  assertEquals(r.status, 200, texto);
  assertEquals(m.sandbox.length, 0);
  assertEquals(m.chamadasProd, [[PROD_TITULAR_ID, CHAVE_PROD_FALSA]]);
  const cfg = m.tabelas.fiscal_config[0];
  assertEquals([cfg.certificado_validade, cfg.certificado_status], ["2027-08-01", "valido"]);
  // Ambiente, ativo e vínculo intactos.
  assertEquals([cfg.ambiente, cfg.spedy_company_id], ["producao", PROD_TITULAR_ID]);
  assertEquals(JSON.parse(texto).config.ambiente, "producao");
  for (const segredo of [CHAVE_PROD_FALSA, CHAVE_TITULAR_FALSA, CHAVE_EMPRESA_FALSA]) {
    assert(!texto.includes(segredo));
    assert(!m.logs.join("\n").includes(segredo));
  }
});

Deno.test("produção sem liberação (fora da lista, lista vazia, sem acesso): 409 producao_nao_liberada, nada chamado nem alterado", async () => {
  for (const producao of [{ usuariosLiberados: () => "outro-user" }, { usuariosLiberados: () => "" }, null]) {
    const m = await montarProducao({ producao });
    const r = await m.handler(postJson("token-admin"));
    assertEquals([r.status, (await r.json()).motivo], [409, "producao_nao_liberada"]);
    assertEquals([m.sandbox.length, m.chamadasProd.length], [0, 0]);
    assertEquals(m.tabelas.fiscal_config[0].certificado_status, "vencido");
  }
});

Deno.test("produção liberada sem secrets ou sem o leitor de produção: 500 producao_nao_configurada, nada chamado", async () => {
  for (const producao of [{ chaveTitular: () => "" }, { titularId: () => "" }, { empresa: undefined }]) {
    const m = await montarProducao({ producao });
    const r = await m.handler(postJson("token-admin"));
    assertEquals([r.status, (await r.json()).motivo], [500, "producao_nao_configurada"]);
    assertEquals([m.sandbox.length, m.chamadasProd.length], [0, 0]);
    assertEquals(m.tabelas.fiscal_config[0].certificado_status, "vencido");
  }
});

Deno.test("produção: só modo titular de produção (chave cifrada ou titular do sandbox: 409, nada chamado)", async () => {
  const cifrada = await montarProducao({ segredo: await segredoCifrado() });
  const r1 = await cifrada.handler(postJson("token-admin"));
  assertEquals([r1.status, (await r1.json()).motivo], [409, "producao_so_titular"]);
  assertEquals([cifrada.sandbox.length, cifrada.chamadasProd.length], [0, 0]);
  const titularSandbox = await montarProducao({ companyId: TITULAR_ID_FALSO });
  assertEquals((await titularSandbox.handler(postJson("token-admin"))).status, 409);
  assertEquals([titularSandbox.sandbox.length, titularSandbox.chamadasProd.length], [0, 0]);
});

Deno.test("produção: erro do emissor vira 502 sem alterar o banco", async () => {
  const m = await montarProducao({ lerProd: () => Promise.reject(erroProvedor("indisponivel", true, 503)) });
  assertEquals((await m.handler(postJson("token-admin"))).status, 502);
  assertEquals(m.tabelas.fiscal_config[0].certificado_status, "vencido");
});

Deno.test("homologação com acesso de produção presente: igual a antes (só sandbox)", async () => {
  const m = await montarProducao({ ambiente: "homologacao" });
  assertEquals((await m.handler(postJson("token-admin"))).status, 200);
  assertEquals(m.chamadasProd.length, 0);
  assertEquals(m.sandbox[0].args, [TITULAR_ID_FALSO, CHAVE_TITULAR_FALSA]);
});
