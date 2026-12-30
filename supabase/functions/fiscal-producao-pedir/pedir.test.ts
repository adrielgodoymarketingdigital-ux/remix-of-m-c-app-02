// deno test supabase/functions/fiscal-producao-pedir/pedir.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { AVISO_PEDIDO, type AvisoAdmin } from "../_shared/fiscal/avisosAdmin.ts";
import { MARCADOR_TITULAR } from "../_shared/fiscal/acesso.ts";
import { hashTermos, VERSAO_TERMOS_FISCAIS } from "../_shared/fiscal/termosFiscais.ts";
import { CADASTRO_PRONTO, CONFIG_PRONTA } from "../_shared/testes/ativacaoFake.ts";
import { configMatriz, DONO_LIBERADO, type Linha, lojaMatriz, montarDeps, postJson, provedorFake } from "../_shared/testes/fiscalFake.ts";
import { criarHandler, MSG_PEDIR } from "./pedir.ts";

const HASH = await hashTermos();

function montar(o: { cfg?: Linha; loja?: Linha; seg?: Linha; semAceite?: boolean; resposta?: string | Error; real?: Linha } = {}) {
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [configMatriz({ user_id: DONO_LIBERADO, ...CONFIG_PRONTA, spedy_company_id: "emp-teste", certificado_status: "valido", certificado_validade: "2027-05-01", ...o.cfg })],
    configuracoes_loja: [lojaMatriz({ user_id: DONO_LIBERADO, ...CADASTRO_PRONTO, ...o.loja })],
    fiscal_segredos: [{ id: "s1", config_id: "cfg-matriz", api_key_cifrada: "v1:x", ...o.seg }],
    fiscal_aceites: o.semAceite ? [] : [{ user_id: DONO_LIBERADO, versao: VERSAO_TERMOS_FISCAIS, hash_sha256: HASH }],
    fiscal_empresas_producao: o.real ? [o.real] : [],
  };
  const p = provedorFake();
  const { deps, logs } = montarDeps(tabelas, p.provedor);
  const pedidos: [string, string[]][] = [];
  const avisos: AvisoAdmin[] = [];
  const handler = criarHandler({
    ...deps,
    pedir: (u, t) => {
      pedidos.push([u, t]);
      return o.resposta instanceof Error ? Promise.reject(o.resposta) : Promise.resolve(o.resposta ?? "criado");
    },
    avisos: { alertasNovos: () => Promise.resolve([]), enviar: (a) => (avisos.push(a), Promise.resolve()), depois: () => {} },
  });
  const chamar = async (corpo: unknown = { tipos: ["nfse"] }, token = "token-dono") => {
    const r = await handler(postJson(token, corpo));
    return { status: r.status, corpo: await r.json() };
  };
  return { chamar, pedidos, avisos, chamadas: p.chamadas, logs };
}

Deno.test("pronto: cria o pedido do usuário do TOKEN, avisa o admin uma vez e nunca chama o emissor", async () => {
  const m = montar({ seg: { csc_id: "1", csc_token_cifrado: "v1:c" } });
  const r = await m.chamar({ tipos: ["nfe", "nfse", "nfce"], user_id: "outro" });
  assertEquals(r, { status: 200, corpo: { status: "pendente", novo: true } });
  assertEquals(m.pedidos, [[DONO_LIBERADO, ["nfse", "nfce", "nfe"]]]);
  assertEquals(m.avisos, [AVISO_PEDIDO]);
  assertEquals(m.chamadas.length, 0);
});

Deno.test("já pendente: 200 sem avisar de novo", async () => {
  const m = montar({ resposta: "ja_pendente" });
  assertEquals((await m.chamar()).corpo, { status: "pendente", novo: false });
  assertEquals(m.avisos.length, 0);
});

Deno.test("quem não pode: admin, sem plano, funcionário, gerente, sem token e a titular", async () => {
  const m = montar();
  for (const t of ["token-admin", "token-lojista", "token-funcionario", "token-gerente"]) assertEquals((await m.chamar(undefined, t)).status, 403, t);
  assertEquals((await m.chamar(undefined, "")).status, 401);
  assertEquals(m.pedidos.length, 0);
  const tit = montar({ seg: { api_key_cifrada: MARCADOR_TITULAR } });
  assertEquals((await tit.chamar()).corpo.motivo, "so_dono");
  assertEquals(tit.pedidos.length, 0);
});

Deno.test("cada pendência é recusada com o nome dela e nada vai ao banco", async () => {
  const casos: [Parameters<typeof montar>[0], string[], RegExp][] = [
    [{ semAceite: true }, ["nfse"], /termos/],
    [{ cfg: { spedy_company_id: null } }, ["nfse"], /Conectar a loja/],
    [{ cfg: { certificado_validade: "2026-12-15" } }, ["nfse"], /Certificado/],
    [{ cfg: { nfse_revisado_contador: false } }, ["nfce"], /contador/],
    [{ cfg: { nfse_codigo_tributacao_nacional: null } }, ["nfse"], /tributação nacional/],
    [{ loja: { tipo_documento: "cpf" } }, ["nfse"], /CNPJ/],
    [{}, ["nfce"], /CSC/],
  ];
  for (const [o, tipos, texto] of casos) {
    const m = montar(o);
    const r = await m.chamar({ tipos });
    assertEquals([r.status, r.corpo.motivo], [400, "pendencias"], String(texto));
    assert(r.corpo.faltando.some((f: string) => texto.test(f)), String(texto));
    assertEquals(m.pedidos.length, 0);
  }
  assertEquals((await montar().chamar({ tipos: ["nfe"] })).status, 200, "NF-e não precisa de CSC");
});

Deno.test("tipos inválidos: 400", async () => {
  const m = montar();
  for (const c of [{}, { tipos: [] }, { tipos: ["nfse", "boleto"] }, { tipos: "nfse" }, null]) assertEquals((await m.chamar(c)).corpo.motivo, "tipos");
  assertEquals(m.pedidos.length, 0);
});

Deno.test("recusas do banco viram mensagem clara; resposta estranha ou erro = 500, sem aviso", async () => {
  for (const [resposta, status] of [["falta_teste", 400], ["sem_acesso", 403], ["bloqueada", 409], ["ja_liberada", 409], ["sem_cnpj", 400], ["", 500]] as const) {
    const m = montar({ resposta });
    const r = await m.chamar();
    assertEquals(r.status, status, resposta);
    assertEquals(m.avisos.length, 0);
    if (resposta === "falta_teste") assertEquals(r.corpo.faltando, [MSG_PEDIR.teste]);
  }
  assertEquals((await montar({ resposta: new Error("fora") }).chamar()).status, 500);
});

Deno.test("loja já ativa pedindo produtos: vale o certificado da empresa REAL", async () => {
  const real = { id: "r1", config_id: "cfg-matriz", user_id: DONO_LIBERADO, cnpj: "11222333000181", estado: "ativa", spedy_company_id: "emp-real", api_key_cifrada: "v2:producao:x", certificado_status: "valido", certificado_validade: "2027-08-01" };
  const cfg = { ambiente: "producao", certificado_validade: "2026-01-01" };
  assertEquals((await montar({ cfg, real }).chamar({ tipos: ["nfe"] })).status, 200);
  assertEquals((await montar({ cfg, real: { ...real, certificado_validade: "2026-12-01" } }).chamar({ tipos: ["nfe"] })).status, 400);
});
