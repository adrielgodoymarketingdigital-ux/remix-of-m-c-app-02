// deno test --no-check --allow-read scripts/testes-acompanhamento-etapas/
// Linha do tempo dos links de acompanhamento (src/lib/acompanhamento/etapasAcompanhamento.ts).
// Caso real (dez/2026): o link mostrava "Aguard. Peça", status que não existe no
// menu de OS — e uma OS "finalizado" acendia justamente essa etapa.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  ETAPAS_ACOMPANHAMENTO, ETAPA_PADRAO_DESCONHECIDO, STATUS_FILTRO_ORDEM,
  etapaDoStatus, larguraProgresso, slugsFiltroStatus,
} from "../../src/lib/acompanhamento/etapasAcompanhamento.ts";

const rotulo = (status: string | null) => ETAPAS_ACOMPANHAMENTO[etapaDoStatus(status) - 1]?.label ?? "(nenhuma)";

Deno.test("4 etapas, sem 'Aguard. Peça'", () => {
  assertEquals(ETAPAS_ACOMPANHAMENTO.map((e) => e.label), ["Recebida", "Em Reparo", "Pronto", "Entregue"]);
  assert(!ETAPAS_ACOMPANHAMENTO.some((e) => /pe[cç]a/i.test(e.label)));
});

Deno.test("cada status do menu de OS (STATUS_PADRAO) cai na etapa certa", () => {
  assertEquals(rotulo("aguardando_aprovacao"), "Recebida");
  assertEquals(rotulo("em_andamento"), "Em Reparo");
  assertEquals(rotulo("finalizado"), "Pronto");
  assertEquals(rotulo("aguardando_retirada"), "Pronto");
  assertEquals(rotulo("entregue"), "Entregue");
  assertEquals(rotulo("garantia"), "Pronto");
  assertEquals(etapaDoStatus("cancelada"), 0);
  assertEquals(etapaDoStatus("estornado"), 0);
});

Deno.test("legado: 'aberta' = Recebida; 'aguardando_peca' antigo = Em Reparo", () => {
  assertEquals(rotulo("aberta"), "Recebida");
  assertEquals(etapaDoStatus("aguardando_peca"), 2);
  assertEquals(rotulo("aguardando_peca"), "Em Reparo");
});

Deno.test("status personalizado desconhecido, vazio ou nulo: fallback Recebida, nunca quebra", () => {
  assertEquals(ETAPA_PADRAO_DESCONHECIDO, 1);
  for (const s of ["em_teste_loja", "Aguardando peça", "", "   ", null, "constructor", "toString", "__proto__"]) {
    assertEquals(etapaDoStatus(s), 1, String(s));
    assertEquals(rotulo(s), "Recebida");
  }
  assertEquals(etapaDoStatus(undefined), 1);
});

Deno.test("largura da linha: sempre 0..100 (antes, etapa 0 dava -25%)", () => {
  assertEquals([0, 1, 2, 3, 4, 5, -3].map((e) => Math.round(larguraProgresso(e) * 100) / 100), [0, 0, 33.33, 66.67, 100, 100, 0]);
  for (const s of ["cancelada", "estornado", "x", "entregue"]) {
    const w = larguraProgresso(etapaDoStatus(s));
    assert(w >= 0 && w <= 100);
  }
});

Deno.test("filtro do link por cliente: sem aguardando_peca fixo; status presente nas OS vira opção", () => {
  assert(!(STATUS_FILTRO_ORDEM as readonly string[]).includes("aguardando_peca"));
  assertEquals(slugsFiltroStatus([]), [...STATUS_FILTRO_ORDEM]);
  assertEquals(slugsFiltroStatus(["em_andamento", null, "aguardando_peca", "minha_etapa", "aguardando_peca", "estornado"]), [
    ...STATUS_FILTRO_ORDEM, "aguardando_peca", "minha_etapa", "estornado",
  ]);
});
