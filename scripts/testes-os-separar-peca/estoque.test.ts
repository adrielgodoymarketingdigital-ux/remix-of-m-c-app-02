// Estoque da OS com peça avulsa (separada do serviço para a NFS-e): nunca baixa,
// devolve nem estorna. Cliente Supabase falso (build.mjs). Uso: node scripts/testes-os-separar-peca/build.mjs
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { estornarEstoqueOS, sincronizarEstoqueEdicaoOS, type ItemOSEstoque } from "@/lib/ordemServico/estoqueItensOS";
import { chamadas } from "./supabaseFalso";

const ctx = { userId: "u1", numeroOS: "100", clienteId: null };
const avulsa: ItemOSEstoque = { id: "avulso-0b7c", tipo: "peca", quantidade: 1, preco_unitario: 180, preco_total: 180, custo_unitario: 120, avulso: true };
const doCadastro: ItemOSEstoque = { id: "peca-cad-1", tipo: "peca", quantidade: 1, preco_unitario: 50, preco_total: 50, custo_unitario: 20 };

beforeEach(() => { chamadas.length = 0; });

test("peça avulsa entrando na OS (edição): nenhuma chamada a vendas/pecas/produtos", async () => {
  await sincronizarEstoqueEdicaoOS(ctx, [], [avulsa]);
  assert.deepEqual(chamadas, []);
});

test("peça avulsa saindo da OS ou mudando de quantidade: nada de estoque", async () => {
  await sincronizarEstoqueEdicaoOS(ctx, [avulsa], []);
  await sincronizarEstoqueEdicaoOS(ctx, [avulsa], [{ ...avulsa, quantidade: 3 }]);
  // Só o prefixo do id já basta (marca perdida por algum caminho de gravação).
  await sincronizarEstoqueEdicaoOS(ctx, [], [{ ...avulsa, avulso: undefined }]);
  assert.deepEqual(chamadas, []);
});

test("estorno da OS ignora a peça avulsa; item do cadastro segue o fluxo de sempre", async () => {
  assert.equal(await estornarEstoqueOS("u1", "100", [avulsa]), 0);
  assert.equal(chamadas.filter((c) => c.tabela !== "vendas").length, 0);
  chamadas.length = 0;
  await sincronizarEstoqueEdicaoOS(ctx, [avulsa], [avulsa, doCadastro]);
  // Só o item do cadastro gerou a linha "utilizado na OS" e a baixa.
  const inserts = chamadas.filter((c) => c.op === "insert");
  assert.equal(inserts.length, 1);
  assert.equal((inserts[0].dados as { peca_id: string }).peca_id, "peca-cad-1");
  assert.ok(chamadas.some((c) => c.tabela === "pecas" && c.op === "update"));
});
