// node --test src/lib/fiscal/pdvNota.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { acaoInicial, type CamadasNotaVenda, corpoEmissaoVenda, lerPdvAoFechar, notaImpedeCancelarVenda, notaVendaDisponivel, seloDaNota } from "./pdvNota.ts";

const dono: CamadasNotaVenda = {
  visivel: true, isAdmin: false, ambiente: "producao", naMatriz: true, certificado: { status: "valido", validade: "2027-01-05" }, hoje: "2027-01-05",
  termosAceitos: true, limiteAtingido: false, produtosLiberados: true, empresaRealAtiva: true,
};

test("disponível só com todas as camadas; cada uma sozinha desliga", () => {
  assert.equal(notaVendaDisponivel(dono), true);
  const faltas: Partial<CamadasNotaVenda>[] = [
    { visivel: false }, { ambiente: null }, { naMatriz: false }, { certificado: { status: "vencido", validade: "2030-01-01" } },
    { certificado: { status: "valido", validade: "2027-01-04" } }, { certificado: { status: "valido", validade: null } },
    { termosAceitos: false }, { limiteAtingido: true }, { produtosLiberados: false }, { empresaRealAtiva: false },
  ];
  for (const f of faltas) assert.equal(notaVendaDisponivel({ ...dono, ...f }), false, JSON.stringify(f));
});
test("homologação não pede a liberação de produção; admin não depende de termos, limite nem empresa da loja", () => {
  assert.equal(notaVendaDisponivel({ ...dono, ambiente: "homologacao", produtosLiberados: false, empresaRealAtiva: false }), true);
  const admin = { ...dono, isAdmin: true, termosAceitos: false, limiteAtingido: true, empresaRealAtiva: false };
  assert.equal(notaVendaDisponivel(admin), true);
  assert.equal(notaVendaDisponivel({ ...admin, produtosLiberados: false }), false);
});
test("cartão inicial segue a loja; emitir com pendência não vira outra escolha", () => {
  assert.deepEqual([acaoInicial("perguntar", true), acaoInicial("emitir", true), acaoInicial("emitir", false), acaoInicial("so_fechar", true)], [null, "nota", null, "so_fechar"]);
  assert.deepEqual([undefined, null, "x", "emitir"].map(lerPdvAoFechar), ["perguntar", "perguntar", "perguntar", "emitir"]);
});
test("corpo: só o grupo; confirmarNotaReal só em produção e confirmado", () => {
  assert.deepEqual(corpoEmissaoVenda("g", "producao", true), { grupo_venda: "g", confirmarNotaReal: true });
  for (const [a, e] of [["producao", false], ["homologacao", true]] as const) assert.deepEqual(corpoEmissaoVenda("g", a, e), { grupo_venda: "g" });
});
test("selo e bloqueio do cancelamento", () => {
  assert.deepEqual([null, "processando", "autorizada", "rejeitada", "erro", "cancelada"].map((s) => seloDaNota(s as never)), ["sem_nota", "processando", "autorizada", "rejeitada", "rejeitada", "cancelada"]);
  assert.deepEqual([null, "processando", "autorizada", "rejeitada", "erro", "cancelada"].map(notaImpedeCancelarVenda), [false, true, true, false, false, false]);
});
