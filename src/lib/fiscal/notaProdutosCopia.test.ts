// node --test src/lib/fiscal/notaProdutosCopia.test.ts
// A tela e o servidor decidem "O que falta" com os MESMOS arquivos, copiados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const arquivo of ["notaProdutosOS.ts", "notaProdutosVenda.ts"]) {
  test(`${arquivo} do servidor é idêntico ao da tela`, () => {
    const ler = (c: string) => readFileSync(new URL(c, import.meta.url), "utf8");
    assert.equal(ler(`../../../supabase/functions/_shared/fiscal/${arquivo}`), ler(`./${arquivo}`));
  });
}
