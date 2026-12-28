// deno test supabase/functions/_shared/fiscal/cifraProducao.test.ts
// Cifra v2 (produção) x v1 (teste): uma nunca abre a outra, nem com o rótulo
// trocado à mão. Valores FALSOS.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { cifrar, cifrarProducao, decifrar, decifrarProducao, type DonoChaveProducao, ErroCifra, importarChaveMestra, pareceCifrado } from "./cifra.ts";
import { CHAVE_MESTRA_TESTE } from "../testes/fiscalFake.ts";

const SEGREDO = "chave-prod-loja-falsa-1234";
const DONO: DonoChaveProducao = { configId: "cfg-1", lojaId: "loja-1", empresaId: "emp-1" };
const mestra = () => importarChaveMestra(CHAVE_MESTRA_TESTE);

Deno.test("v2: ida e volta; formato v2:producao; texto aberto nunca aparece; IV novo a cada vez", async () => {
  const k = await mestra();
  const a = await cifrarProducao(SEGREDO, k, DONO);
  const b = await cifrarProducao(SEGREDO, k, DONO);
  assert(/^v2:producao:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/.test(a));
  assert(a !== b && !a.includes(SEGREDO));
  assertEquals(await decifrarProducao(a, k, DONO), SEGREDO);
});

Deno.test("chave de TESTE não abre em produção; chave de PRODUÇÃO não abre como teste", async () => {
  const k = await mestra();
  const teste = await cifrar(SEGREDO, k, DONO.configId);
  const prod = await cifrarProducao(SEGREDO, k, DONO);
  await assertRejects(() => decifrarProducao(teste, k, DONO), ErroCifra);
  await assertRejects(() => decifrar(prod, k, DONO.configId), ErroCifra);
  assertEquals(pareceCifrado(prod), false); // chaveDaEmpresa (sandbox) nem tenta
});

Deno.test("rótulo trocado à mão falha nos dois sentidos", async () => {
  const k = await mestra();
  const teste = await cifrar(SEGREDO, k, DONO.configId);
  const prod = await cifrarProducao(SEGREDO, k, DONO);
  await assertRejects(() => decifrarProducao(teste.replace(/^v1:/, "v2:producao:"), k, DONO), ErroCifra);
  for (const contexto of [DONO.configId, "v2", `v2:${JSON.stringify(["producao", "cfg-1", "loja-1"])}`]) {
    await assertRejects(() => decifrar(prod.replace(/^v2:producao:/, "v1:"), k, contexto), ErroCifra);
  }
});

Deno.test("v2 amarrada a config, loja e empresa: trocar qualquer um falha; campo vazio nem cifra", async () => {
  const k = await mestra();
  const prod = await cifrarProducao(SEGREDO, k, DONO);
  for (const campo of ["configId", "lojaId", "empresaId"] as const) {
    await assertRejects(() => decifrarProducao(prod, k, { ...DONO, [campo]: "outro" }), ErroCifra);
    await assertRejects(() => cifrarProducao(SEGREDO, k, { ...DONO, [campo]: "" }), ErroCifra);
  }
  // Campos "emendados" não se confundem.
  const c = await cifrarProducao(SEGREDO, k, { configId: "a", lojaId: "b", empresaId: "c" });
  await assertRejects(() => decifrarProducao(c, k, { configId: "a\",\"b", lojaId: "c", empresaId: "" }), ErroCifra);
  await assertRejects(() => cifrarProducao("", k, DONO), ErroCifra);
});

Deno.test("v2: lixo, marcador da titular, adulterado e outra chave mestra recusados; o erro não traz o segredo", async () => {
  const k = await mestra();
  const prod = await cifrarProducao(SEGREDO, k, DONO);
  const outra = await importarChaveMestra(btoa(String.fromCharCode(...new Uint8Array(32).fill(7))));
  for (const v of ["titular:v1", "reserva:2026", "", null, undefined, 1, "v2:producao:", "v2:producao:a:b:c", "v2:homologacao:" + prod.slice(12), prod.slice(0, -4) + "AAA="]) {
    const e = await assertRejects(() => decifrarProducao(v, k, DONO), ErroCifra);
    assert(!e.message.includes(SEGREDO) && !(typeof v === "string" && v.length > 20 && e.message.includes(v)));
  }
  await assertRejects(() => decifrarProducao(prod, outra, DONO), ErroCifra);
});
