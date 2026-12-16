// deno test supabase/functions/fiscal-status-sincronizar/
// Sincronização do status do certificado com token, banco e emissor simulados.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { erroProvedor } from "../_shared/fiscal/spedy.ts";
import {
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

Deno.test("ambiente diferente de homologação: recusado", async () => {
  const { handler, chamadas } = montar(await tabelasConectadas({ ambiente: "producao" }));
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
