// Textos, documento e impressão (sem React). Mesmo comando de regras.test.ts.
import assert from "node:assert/strict";
import pt from "../../src/locales/pt-BR/relatorioDoDia.ts";
import es from "../../src/locales/es/relatorioDoDia.ts";
import { PERMISSOES_DEFAULT } from "../../src/types/funcionario.ts";

type Arvore = { [k: string]: string | Arvore };
const folhas = (o: Arvore, p = ""): [string, string][] => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[p + k, v] as [string, string]] : folhas(v, `${p}${k}.`)));
const variaveis = (t: string) => [...t.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

Deno.test("pt-BR e es: mesmas chaves e mesmas variáveis, nada vazio", () => {
  const a = folhas(pt as Arvore), b = new Map(folhas(es as Arvore));
  assert.deepEqual([...b.keys()].sort(), a.map(([k]) => k).sort());
  for (const [k, v] of a) { assert.ok(v.trim() && b.get(k)!.trim(), k); assert.deepEqual(variaveis(b.get(k)!), variaveis(v), k); }
});

Deno.test("nenhum texto fala de custo, lucro, margem ou DRE", () => {
  for (const t of [pt, es]) for (const [k, v] of folhas(t as Arvore)) assert.ok(!/cust|cost|lucr|ganan|utilidad|margem|margen|\bDRE\b/i.test(v), `${k}: ${v}`);
});

Deno.test("o relatório não pede coluna de custo nem de lucro ao banco", async () => {
  const semComentario = (await Deno.readTextFile("src/hooks/useRelatorioDoDia.ts")).replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
  assert.ok(!/cust|lucro|margem/i.test(semComentario));
});

Deno.test("permissão nova nasce desligada, separada de Relatórios", () => {
  assert.equal(PERMISSOES_DEFAULT.modulos.relatorio_do_dia, false);
  assert.ok("relatorios" in PERMISSOES_DEFAULT.modulos);
});
