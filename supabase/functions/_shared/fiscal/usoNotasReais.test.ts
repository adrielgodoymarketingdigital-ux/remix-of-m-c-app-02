// deno test --allow-env --allow-net supabase/functions/_shared/fiscal/usoNotasReais.test.ts
// A ligação REAL com as RPCs do limite (nfseDependenciasReais), com fetch falso: nada sai para a rede.
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { conferirLimiteNotas } from "./limiteNotas.ts";
import { dependenciasNfseReais } from "./nfseDependenciasReais.ts";

const USUARIO = "00000000-0000-4000-8000-000000000001";

async function comRpc(respostas: Record<string, unknown>, fn: (d: ReturnType<typeof dependenciasNfseReais>, chamadas: string[]) => Promise<void>) {
  const original = globalThis.fetch;
  const chamadas: string[] = [];
  Deno.env.set("SUPABASE_URL", "http://banco.invalid");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "chave-falsa");
  globalThis.fetch = ((url: string | URL | Request) => {
    const nome = new URL(url instanceof Request ? url.url : String(url)).pathname.split("/").pop()!;
    chamadas.push(nome);
    return Promise.resolve(nome in respostas
      ? Response.json(respostas[nome])
      : Response.json({ message: "function not found" }, { status: 404 }));
  }) as typeof fetch;
  try {
    await fn(dependenciasNfseReais("teste"), chamadas);
  } finally {
    globalThis.fetch = original;
    Deno.env.delete("SUPABASE_URL");
    Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
  }
}

const decidir = (d: ReturnType<typeof dependenciasNfseReais>) => conferirLimiteNotas("dono", USUARIO, d);

Deno.test("sem limite: limite null do banco não vira 0; a nota sai com uma leitura só", async () => {
  await comRpc({ fiscal_uso_e_limite_v2: [{ usadas: 900, limite: null, sem_limite: true, mes: "2027-01-01" }] }, async (d, chamadas) => {
    assertEquals(await d.usoNotasMes(USUARIO), { usadas: 900, limite: null, semLimite: true });
    assertEquals(await decidir(d), { ok: true });
    assertEquals(chamadas, ["fiscal_uso_e_limite_v2", "fiscal_uso_e_limite_v2"]);
  });
});

Deno.test("com limite: 49 passa, 50 recusa com 429", async () => {
  for (const [usadas, status] of [[49, 0], [50, 429]]) {
    await comRpc({ fiscal_uso_e_limite_v2: [{ usadas, limite: 50, sem_limite: false }] }, async (d) => {
      const r = await decidir(d);
      assertEquals(r.ok ? 0 : r.status, status);
    });
  }
});

Deno.test("uso fora do ar ou vazio: só a consulta leve com true libera; migration não aplicada = 503", async () => {
  for (const uso of [{}, { fiscal_uso_e_limite_v2: [] }]) {
    await comRpc({ ...uso, fiscal_loja_sem_limite: true }, async (d) => assertEquals(await decidir(d), { ok: true }));
    for (const leve of [{ fiscal_loja_sem_limite: false }, { fiscal_loja_sem_limite: null }, {}]) {
      await comRpc({ ...uso, ...leve }, async (d) => {
        const r = await decidir(d);
        assertEquals(r.ok ? 0 : r.status, 503);
      });
    }
  }
  await comRpc({}, async (d) => { await assertRejects(() => d.lojaSemLimite(USUARIO)); });
});
