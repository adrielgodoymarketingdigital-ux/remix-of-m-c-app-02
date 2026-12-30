// deno test supabase/functions/_shared/fiscal/avisosAdmin.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { type AlertaCapacidade, type AvisoAdmin, comAvisoCapacidade, type DependenciasAviso, textoAlerta } from "./avisosAdmin.ts";

const post = () => new Request("http://local/x", { method: "POST" });
function montar(alertas: AlertaCapacidade[] | Error, extra: Partial<DependenciasAviso> = {}) {
  const enviados: AvisoAdmin[] = [];
  const tarefas: Promise<void>[] = [];
  const logs: string[] = [];
  let leituras = 0;
  const deps: DependenciasAviso = {
    alertasNovos: () => {
      leituras++;
      return alertas instanceof Error ? Promise.reject(alertas) : Promise.resolve(alertas);
    },
    enviar: (a) => (enviados.push(a), Promise.resolve()),
    depois: (t) => void tarefas.push(t),
    log: (p) => logs.push(p),
    ...extra,
  };
  return { deps, enviados, tarefas, logs, leituras: () => leituras };
}
const alerta = (percentual: number): AlertaCapacidade => ({ assunto: "notas", percentual, usadas: percentual * 10, total: 1000 });

Deno.test("resposta 200 sai igual e o aviso vai depois; erro ou OPTIONS não confere nada", async () => {
  const m = montar([alerta(80), alerta(100)]);
  const r = await comAvisoCapacidade(() => Promise.resolve(new Response("nota", { status: 200 })), m.deps)(post());
  assertEquals([r.status, await r.text()], [200, "nota"]);
  await Promise.all(m.tarefas);
  assertEquals(m.enviados.map((e) => e.title), ["Notas reais do mês: 80%", "Notas reais do mês: limite atingido"]);
  for (const status of [400, 409, 500]) await comAvisoCapacidade(() => Promise.resolve(new Response("", { status })), m.deps)(post());
  await comAvisoCapacidade(() => Promise.resolve(new Response("", { status: 200 })), m.deps)(new Request("http://local/x", { method: "OPTIONS" }));
  assertEquals(m.leituras(), 1);
});

Deno.test("banco, push ou agendador com defeito: a nota já emitida responde 200 do mesmo jeito", async () => {
  const ok = () => Promise.resolve(new Response("nota", { status: 200 }));
  for (const m of [
    montar(new Error("fora")),
    montar([alerta(95)], { enviar: () => Promise.reject(new Error("push fora")) }),
    montar([alerta(95)], { depois: () => { throw new Error("sem agendador"); } }),
  ]) {
    assertEquals((await comAvisoCapacidade(ok, m.deps)(post())).status, 200);
    await Promise.all(m.tarefas);
    assertEquals(m.logs.length, 1);
  }
});

Deno.test("texto: passar das notas não fala em bloqueio; vaga cheia diz o que fazer; link do painel", () => {
  assert(/Nenhuma loja foi bloqueada/.test(textoAlerta(alerta(100)).body));
  assert(/Peça mais vagas/.test(textoAlerta({ assunto: "vagas_teste", percentual: 100, usadas: 30, total: 30 }).body));
  assertEquals(textoAlerta(alerta(80)).url, "/admin/fiscal-liberacao");
});
