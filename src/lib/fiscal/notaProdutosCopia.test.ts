// node --test src/lib/fiscal/notaProdutosCopia.test.ts
// A tela e o servidor decidem "O que falta" com o MESMO arquivo, copiado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("notaProdutosOS.ts do servidor é idêntico ao da tela", () => {
  const ler = (c: string) => readFileSync(new URL(c, import.meta.url), "utf8");
  assert.equal(ler("../../../supabase/functions/_shared/fiscal/notaProdutosOS.ts"), ler("./notaProdutosOS.ts"));
});
