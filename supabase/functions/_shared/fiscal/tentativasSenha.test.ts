// deno test supabase/functions/_shared/fiscal/tentativasSenha.test.ts
// Anti força bruta na função do certificado. A contagem em si (5/hora, 10/dia,
// concorrência) é do banco: producao-d3-pglite.mjs e vagas-d3-postgres.mjs.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { criarHandler } from "../../fiscal-certificado-enviar/enviarCertificado.ts";
import { ADMIN, CONFIG_ID, configMatriz, DONO_LIBERADO, montarDeps, provedorFake, segredoCifrado } from "../testes/fiscalFake.ts";
import type { DependenciasFiscais } from "./acesso.ts";
import type { MotivoErroProvedor } from "./provedor.ts";
import { erroProvedor } from "./spedy.ts";
import { horarioBrasilia, resultadoDaTentativa, type TentativasSenha, tentativasSenhaReais } from "./tentativasSenha.ts";

const SENHA = "senha-isca-987";

function contador(limite = 5) {
  const linhas: { user: string; ambiente: string; resultado: string }[] = [];
  const t: TentativasSenha = {
    registrar: (user, ambiente) => {
      const n = linhas.filter((l) => l.user === user && ["pendente", "senha_errada"].includes(l.resultado)).length;
      if (n >= limite) return Promise.resolve({ permitido: false, id: null, tentarEm: "2026-12-28T18:40:00Z" });
      linhas.push({ user, ambiente, resultado: "pendente" });
      return Promise.resolve({ permitido: true, id: linhas.length - 1, tentarEm: null });
    },
    concluir: (id, r) => (linhas[id].resultado = r, Promise.resolve()),
  };
  return { t, linhas };
}

async function montar(uid: string, certificado: Error | undefined, tentativasSenha: TentativasSenha | undefined) {
  const p = provedorFake({ certificado });
  const { deps, logs } = montarDeps({
    fiscal_config: [configMatriz({ user_id: uid, spedy_company_id: "emp-1" })],
    fiscal_segredos: [{ id: "s", config_id: CONFIG_ID, api_key_cifrada: await segredoCifrado() }],
  }, p.provedor);
  const h = criarHandler({ ...deps, tentativasSenha } as DependenciasFiscais);
  const enviar = (extra?: { semSenha?: boolean }) => {
    const form = new FormData();
    form.append("certificado", new Blob(["pfx-falso"]), "loja.pfx");
    if (!extra?.semSenha) form.append("senha", SENHA);
    return h(new Request("http://local/x", { method: "POST", headers: { Authorization: `Bearer ${uid === ADMIN ? "token-admin" : "token-dono"}` }, body: form }));
  };
  return { enviar, logs, envios: () => p.chamadas.filter((c) => c.metodo === "enviarCertificado").length };
}

Deno.test("dono: 5 senhas erradas passam; a 6ª dá 429 com horário de Brasília e NÃO chega ao emissor", async () => {
  const c = contador();
  const m = await montar(DONO_LIBERADO, erroProvedor("senha_certificado", false, 400), c.t);
  for (let i = 0; i < 5; i++) assertEquals((await m.enviar()).status, 400);
  const r = await m.enviar();
  const corpo = await r.json();
  assertEquals([r.status, corpo.motivo, m.envios()], [429, "muitas_tentativas", 5]);
  assert(corpo.error.includes("28/12 às 15:40"), corpo.error);
  assert(c.linhas.every((l) => l.user === DONO_LIBERADO && l.ambiente === "homologacao" && l.resultado === "senha_errada"));
  assert(!JSON.stringify([m.logs, corpo, c.linhas]).includes(SENHA));
});

Deno.test("formulário incompleto não gasta tentativa; acerto conclui como ok", async () => {
  const c = contador();
  const m = await montar(DONO_LIBERADO, undefined, c.t);
  assertEquals((await m.enviar({ semSenha: true })).status, 400);
  assertEquals(c.linhas.length, 0);
  assertEquals((await m.enviar()).status, 200);
  assertEquals(c.linhas.map((l) => l.resultado), ["ok"]);
});

Deno.test("admin isento: 20 senhas erradas seguidas, nada registrado", async () => {
  const c = contador();
  const m = await montar(ADMIN, erroProvedor("senha_certificado", false, 400), c.t);
  for (let i = 0; i < 20; i++) assertEquals((await m.enviar()).status, 400);
  assertEquals([c.linhas.length, m.envios()], [0, 20]);
});

Deno.test("falha fechada para o dono: sem o recurso, erro ao registrar ou resposta estranha -> 503/429 sem chamar o emissor", async () => {
  const ruins: (TentativasSenha | undefined)[] = [
    undefined,
    { registrar: () => Promise.reject(new Error("rpc")), concluir: () => Promise.resolve() },
    { registrar: () => Promise.resolve({ permitido: true, id: null, tentarEm: null }), concluir: () => Promise.resolve() },
    { registrar: () => Promise.resolve({ permitido: "sim" as unknown as boolean, id: 1, tentarEm: null }), concluir: () => Promise.resolve() },
  ];
  for (const t of ruins) {
    const m = await montar(DONO_LIBERADO, undefined, t);
    assert([429, 503].includes((await m.enviar()).status));
    assertEquals(m.envios(), 0);
  }
});

Deno.test("não gravou o resultado: a resposta ao usuário não muda (fica pendente, que conta)", async () => {
  const c = contador();
  const m = await montar(DONO_LIBERADO, undefined, { ...c.t, concluir: () => Promise.reject(new Error("rpc")) });
  assertEquals((await m.enviar()).status, 200);
  assertEquals(c.linhas[0].resultado, "pendente");
});

Deno.test("o que conta: senha errada e recusa sem motivo claro; emissor fora do ar ou certificado vencido não contam", () => {
  const r = (m: MotivoErroProvedor) => resultadoDaTentativa(erroProvedor(m, false));
  assertEquals([resultadoDaTentativa(null), r("senha_certificado"), r("validacao"), r("resposta_invalida"), resultadoDaTentativa(new Error("x"))], ["ok", "senha_errada", null, null, null]);
  for (const m of ["indisponivel", "rede", "tempo_esgotado", "chave_invalida", "certificado_vencido", "certificado_outro_cnpj"] as const) assertEquals(r(m), "outro", m);
});

Deno.test("RPC real: nomes e parâmetros batem com a migration; erro lança; horário ilegível vira null", async () => {
  const chamadas: unknown[] = [];
  const t = tentativasSenhaReais({
    rpc: (fn, args) => (chamadas.push([fn, args]), Promise.resolve({ data: [{ permitido: true, tentativa_id: 7, tentar_em: null }], error: null })),
  });
  assertEquals(await t.registrar("u", "homologacao"), { permitido: true, id: 7, tentarEm: null });
  await t.concluir(7, "ok");
  assertEquals(chamadas, [
    ["fiscal_certificado_tentar", { p_user_id: "u", p_ambiente: "homologacao" }],
    ["fiscal_certificado_concluir", { p_id: 7, p_resultado: "ok" }],
  ]);
  const fora = tentativasSenhaReais({ rpc: () => Promise.resolve({ data: null, error: { message: "x" } }) });
  assertEquals(await fora.registrar("u", "homologacao").then(() => "ok", () => "lançou"), "lançou");
  assertEquals([horarioBrasilia(null), horarioBrasilia("lixo")], [null, null]);
});
