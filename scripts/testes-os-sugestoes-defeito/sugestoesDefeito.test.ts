// bash scripts/testes-os-sugestoes-defeito/run.sh
// Funções puras de src/lib/ordemServico/sugestoesDefeito.ts (chips do campo Defeito Relatado).
import { assertEquals } from "jsr:@std/assert@1";
import {
  acrescentarItem,
  alternarItem,
  BUSCA_A_PARTIR_DE,
  CHAVES_SUGESTOES_PADRAO,
  ehTabelaAusente,
  filtrarChips,
  interpretarLeitura,
  itemPresente,
  LIMITE_TEXTO_DEFEITO,
  MAX_SUGESTOES_PROPRIAS,
  mesclarSugestoes,
  normalizar,
  removerItem,
  validarSugestao,
} from "../../src/lib/ordemServico/sugestoesDefeito.ts";
import ptBR from "../../src/locales/pt-BR/servicos.ts";
import es from "../../src/locales/es/servicos.ts";

Deno.test("campo vazio: o chip vira o texto", () => {
  assertEquals(alternarItem("", "Troca de tela"), { acao: "acrescentado", texto: "Troca de tela" });
  assertEquals(alternarItem("   ", "Não liga").texto, "Não liga");
});

Deno.test("campo com texto digitado à mão: acrescenta com ', '", () => {
  assertEquals(acrescentarItem("Cliente disse que caiu no chão", "Tela quebrada"), "Cliente disse que caiu no chão, Tela quebrada");
  assertEquals(acrescentarItem("Caiu na piscina.\nNão liga mais", "Molhou (oxidação)"), "Caiu na piscina.\nNão liga mais, Molhou (oxidação)");
});

Deno.test("dois chips em sequência", () => {
  let t = alternarItem("", "Troca de tela").texto;
  t = alternarItem(t, "Bateria danificada").texto;
  assertEquals(t, "Troca de tela, Bateria danificada");
  t = alternarItem(t, "Não liga").texto;
  assertEquals(t, "Troca de tela, Bateria danificada, Não liga");
});

Deno.test("toggle remove só o item certo (início, meio, fim)", () => {
  const t = "Troca de tela, Bateria danificada, Não liga";
  assertEquals(alternarItem(t, "Bateria danificada"), { acao: "removido", texto: "Troca de tela, Não liga" });
  assertEquals(removerItem(t, "Troca de tela"), "Bateria danificada, Não liga");
  assertEquals(removerItem(t, "Não liga"), "Troca de tela, Bateria danificada");
  assertEquals(removerItem("Troca de tela", "Troca de tela"), "");
  // texto digitado à mão fica intacto
  assertEquals(removerItem("Caiu no chão; Tela quebrada\nobs: urgente", "Tela quebrada"), "Caiu no chão; obs: urgente");
});

Deno.test("'tela' não casa com 'Troca de tela' nem com 'Touch'", () => {
  assertEquals(itemPresente("Troca de tela", "tela"), false);
  assertEquals(itemPresente("Touch não responde", "Touch"), false);
  assertEquals(itemPresente("Touch não responde, Tela", "tela"), true);
  // remover "tela" não mexe em "Troca de tela"
  assertEquals(removerItem("Troca de tela, tela", "Tela"), "Troca de tela");
  assertEquals(removerItem("Troca de tela", "tela"), "Troca de tela");
});

Deno.test("acentos e maiúsculas", () => {
  assertEquals(normalizar("  NÃO   Liga "), "nao liga");
  assertEquals(itemPresente("nao liga", "Não liga"), true);
  assertEquals(itemPresente("CÂMERA COM DEFEITO", "Câmera com defeito"), true);
  assertEquals(acrescentarItem("NAO LIGA", "Não liga"), "NAO LIGA");
  assertEquals(alternarItem("Tela quebrada, NAO LIGA", "Não liga"), { acao: "removido", texto: "Tela quebrada" });
});

Deno.test("limite de tamanho: não acrescenta e avisa", () => {
  const quase = "x".repeat(LIMITE_TEXTO_DEFEITO - 5);
  assertEquals(alternarItem(quase, "Troca de tela"), { acao: "limite", texto: quase });
  assertEquals(alternarItem("abc", "Troca de tela", 10), { acao: "limite", texto: "abc" });
  assertEquals(alternarItem("abc", "Troca", 10), { acao: "acrescentado", texto: "abc, Troca" });
  // remover sempre funciona, mesmo acima do limite
  const longo = "y".repeat(LIMITE_TEXTO_DEFEITO + 10) + ", Não liga";
  assertEquals(alternarItem(longo, "Não liga").acao, "removido");
});

Deno.test("duplicadas: não acrescenta de novo", () => {
  assertEquals(acrescentarItem("Troca de tela", "troca de tela"), "Troca de tela");
  assertEquals(removerItem("Não liga, Tela quebrada, nao liga", "Não liga"), "Tela quebrada");
});

Deno.test("vírgulas extras e espaços", () => {
  assertEquals(acrescentarItem("Tela quebrada, ", "Não liga"), "Tela quebrada, Não liga");
  assertEquals(acrescentarItem("Tela quebrada,,  ;  ", "Não liga"), "Tela quebrada, Não liga");
  assertEquals(acrescentarItem("Tela quebrada\n", "Não liga"), "Tela quebrada, Não liga");
  assertEquals(itemPresente(" ,  Não   liga ,, ", "Não liga"), true);
  assertEquals(removerItem("Tela quebrada,, Não liga ,", "Não liga"), "Tela quebrada");
  assertEquals(acrescentarItem("", "  Troca   de tela "), "Troca de tela");
  assertEquals(itemPresente("", ""), false);
});

const PADROES = [
  { chave: "troca_tela", texto: "Troca de tela" },
  { chave: "nao_liga", texto: "Não liga" },
  { chave: "bateria_danificada", texto: "Bateria danificada" },
];

Deno.test("ordem dos chips: próprias (recentes antes) e depois padrão", () => {
  const proprias = [
    { id: "a", texto: "Face ID", created_at: "2026-11-01T10:00:00Z" },
    { id: "b", texto: "Vidro traseiro", created_at: "2026-11-20T10:00:00Z" },
  ];
  assertEquals(mesclarSugestoes(PADROES, proprias, []).map((c) => c.id), ["p:b", "p:a", "d:troca_tela", "d:nao_liga", "d:bateria_danificada"]);
});

Deno.test("padrão oculta some e volta ao restaurar", () => {
  assertEquals(mesclarSugestoes(PADROES, [], ["nao_liga"]).map((c) => c.id), ["d:troca_tela", "d:bateria_danificada"]);
  assertEquals(mesclarSugestoes(PADROES, [], []).map((c) => c.id), ["d:troca_tela", "d:nao_liga", "d:bateria_danificada"]);
  // chave desconhecida gravada não quebra nada
  assertEquals(mesclarSugestoes(PADROES, [], ["chave_que_nao_existe"]).length, 3);
});

Deno.test("própria com o mesmo texto de uma padrão não duplica o chip", () => {
  const chips = mesclarSugestoes(PADROES, [{ id: "x", texto: "nao liga", created_at: "2026-11-01" }], []);
  assertEquals(chips.map((c) => c.id), ["p:x", "d:troca_tela", "d:bateria_danificada"]);
});

Deno.test("validação de nova sugestão", () => {
  const existentes = ["Troca de tela", "Não liga"];
  assertEquals(validarSugestao("  Face   ID  ", existentes, 0), { ok: true, texto: "Face ID" });
  assertEquals(validarSugestao("ab", existentes, 0), { ok: false, motivo: "curta" });
  assertEquals(validarSugestao("x".repeat(81), existentes, 0), { ok: false, motivo: "longa" });
  assertEquals(validarSugestao("x".repeat(80), existentes, 0).ok, true);
  assertEquals(validarSugestao("NAO LIGA", existentes, 0), { ok: false, motivo: "duplicada" });
  assertEquals(validarSugestao("Tela, bateria", existentes, 0), { ok: false, motivo: "separador" });
  assertEquals(validarSugestao("Tela; bateria", existentes, 0), { ok: false, motivo: "separador" });
  assertEquals(validarSugestao("Face ID", existentes, MAX_SUGESTOES_PROPRIAS), { ok: false, motivo: "limite" });
  // editando: o limite de quantidade não conta
  assertEquals(validarSugestao("Face ID", existentes, MAX_SUGESTOES_PROPRIAS, true).ok, true);
});

Deno.test("busca da lista expandida", () => {
  const chips = mesclarSugestoes(PADROES, [], []);
  assertEquals(filtrarChips(chips, "nao").map((c) => c.id), ["d:nao_liga"]);
  assertEquals(filtrarChips(chips, "  ").length, 3);
  assertEquals(BUSCA_A_PARTIR_DE, 13);
});

Deno.test("leitura: tabela ausente, erro qualquer, linhas", () => {
  assertEquals(ehTabelaAusente({ code: "PGRST205", message: "Could not find the table 'public.os_defeitos_sugeridos' in the schema cache" }), true);
  assertEquals(ehTabelaAusente({ code: "42P01", message: 'relation "public.os_defeitos_sugeridos" does not exist' }), true);
  assertEquals(ehTabelaAusente({ code: "42501", message: "permission denied" }), false);
  assertEquals(interpretarLeitura(null, { code: "PGRST205" }), { proprias: [], ocultas: [], tabelaDisponivel: false, falhou: true });
  assertEquals(interpretarLeitura(null, { code: "", message: "Failed to fetch" }).tabelaDisponivel, true);
  const l = interpretarLeitura([
    { id: "1", texto: "Face ID", padrao_chave: null, created_at: "2026-11-01" },
    { id: "2", texto: null, padrao_chave: "nao_liga", created_at: "2026-11-01" },
    { id: "3", texto: "   ", padrao_chave: null, created_at: "2026-11-01" },
  ], null);
  assertEquals(l.proprias.map((p) => p.id), ["1"]);
  assertEquals(l.ocultas, ["nao_liga"]);
});

Deno.test("i18n: toda chave padrão tem texto em pt-BR e es, sem separador e com 3 a 80 caracteres", () => {
  for (const chave of CHAVES_SUGESTOES_PADRAO) {
    for (const [idioma, textos] of [["pt-BR", ptBR.sugestoesDefeito.padrao], ["es", es.sugestoesDefeito.padrao]] as const) {
      const t = (textos as Record<string, string>)[chave];
      assertEquals(typeof t, "string", `${idioma}.${chave}`);
      assertEquals(/[,;\n]/.test(t), false, `${idioma}.${chave} sem separador`);
      assertEquals(t.length >= 3 && t.length <= 80, true, `${idioma}.${chave} tamanho`);
    }
  }
  assertEquals(Object.keys(ptBR.sugestoesDefeito.padrao).sort(), [...CHAVES_SUGESTOES_PADRAO].sort());
  // nenhuma padrão repete outra (sem acento/maiúscula)
  for (const textos of [ptBR.sugestoesDefeito.padrao, es.sugestoesDefeito.padrao]) {
    const n = Object.values(textos).map((t) => normalizar(t as string));
    assertEquals(new Set(n).size, n.length);
  }
});
