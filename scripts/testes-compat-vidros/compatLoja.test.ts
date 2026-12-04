// deno test --no-check --allow-read --allow-env scripts/testes-compat-vidros/
// Compatibilidade da PRÓPRIA loja somada aos oficiais: roda as funções reais de
// src/lib/compatibilidade/compatibilidadeLoja.ts junto com a busca de
// compatibilidade.ts (o que a tela usa para montar o seletor e o resultado).
import { assert, assertEquals, assertFalse, assertThrows } from "jsr:@std/assert@1";
import {
  GrupoComModelos,
  ehErroColunaTipoAusente,
  encontrarCompativeis,
  montarOpcoesMarcaModelo,
} from "../../src/lib/compatibilidade/compatibilidade.ts";
import {
  HINT_ERRO_LOJA,
  LIMITE_GRUPOS_LOJA,
  LIMITE_MODELOS_POR_GRUPO,
  ehErroTabelaLojaAusente,
  interpretarRespostaGruposLoja,
  mensagemErroLoja,
  modeloEmGrupoDaLoja,
  modeloJaNoGrupo,
  unirGruposOficiaisELoja,
  validarMarcaModelo,
  validarNomeGrupo,
} from "../../src/lib/compatibilidade/compatibilidadeLoja.ts";

let seq = 0;
const grupo = (nome: string, pares: [string, string][], tipo = "pelicula"): GrupoComModelos => {
  const id = `g${++seq}`;
  return { id, nome, tipo, modelos: pares.map(([marca, modelo]) => ({ id: `m${++seq}`, grupo_id: id, marca, modelo })) };
};

// ── União oficiais + loja ──────────────────────────────────────────────────

Deno.test("união: oficiais primeiro, depois os da loja, com daLoja", () => {
  const of = grupo("Oficial 6.1", [["Apple", "iPhone 12"], ["Apple", "iPhone 12 Pro"]]);
  const lj = grupo("Minha 6.1", [["Apple", "iPhone 12"], ["Apple", "iPhone 13"]]);
  const unidos = unirGruposOficiaisELoja([of], [lj]);
  assertEquals(unidos.map((g) => [g.nome, g.daLoja]), [["Oficial 6.1", false], ["Minha 6.1", true]]);
});

Deno.test("modelo nos dois: resultado mostra os dois grupos e os compatíveis sem repetir", () => {
  const of = grupo("Oficial 6.1", [["Apple", "iPhone 12"], ["Apple", "iPhone 12 Pro"]]);
  const lj = grupo("Minha 6.1", [["Apple", "iPhone 12"], ["Apple", "iPhone 12 Pro"], ["Apple", "iPhone 13"]]);
  const r = encontrarCompativeis(unirGruposOficiaisELoja([of], [lj]), "Apple", "iPhone 12");
  assertEquals(r.grupos.map((g) => g.nome), ["Oficial 6.1", "Minha 6.1"]);
  assertEquals(r.grupos.map((g) => g.daLoja), [false, true]);
  assertEquals(r.compativeis, [
    { marca: "Apple", modelo: "iPhone 12 Pro" },
    { marca: "Apple", modelo: "iPhone 13" },
  ]);
});

Deno.test("modelo só na loja: encontrado, só com o grupo da loja", () => {
  const of = grupo("Oficial", [["Samsung", "A10"], ["Samsung", "A10s"]]);
  const lj = grupo("Minha Moto", [["Motorola", "G10"], ["Motorola", "G20"]]);
  const r = encontrarCompativeis(unirGruposOficiaisELoja([of], [lj]), "Motorola", "G10");
  assertEquals(r.grupos.map((g) => g.nome), ["Minha Moto"]);
  assertEquals(r.compativeis, [{ marca: "Motorola", modelo: "G20" }]);
  assert(modeloEmGrupoDaLoja(r.grupos, "Motorola", "G20"));
});

Deno.test("sem grupos da loja: busca igual à de antes (só oficiais)", () => {
  const of = grupo("Oficial", [["Samsung", "A10"], ["Samsung", "A10s"]]);
  const antes = encontrarCompativeis([of], "Samsung", "A10");
  const depois = encontrarCompativeis(unirGruposOficiaisELoja([of], []), "Samsung", "A10");
  assertEquals(depois.compativeis, antes.compativeis);
  assertEquals(depois.grupos.map((g) => g.id), antes.grupos.map((g) => g.id));
  assertFalse(modeloEmGrupoDaLoja(depois.grupos, "Samsung", "A10s"));
});

Deno.test("modelo repetido DENTRO do mesmo grupo sai uma vez só; entre grupos não mexe", () => {
  const lj = grupo("Minha", [["Apple", "iPhone 12"], ["Apple", "iPhone 12"], ["Apple", "iPhone 13"]]);
  const of = grupo("Oficial", [["Apple", "iPhone 12"]]);
  const unidos = unirGruposOficiaisELoja([of], [lj]);
  assertEquals(unidos[1].modelos.map((m) => m.modelo), ["iPhone 12", "iPhone 13"]);
  assertEquals(unidos[0].modelos.length, 1);
});

Deno.test("seletor: marcas/modelos da loja entram nas opções, sem repetir", () => {
  const of = grupo("Oficial", [["Apple", "iPhone 12"]]);
  const lj = grupo("Minha", [["Apple", "iPhone 12"], ["Xiaomi", "Redmi 9"]]);
  const opcoes = montarOpcoesMarcaModelo(unirGruposOficiaisELoja([of], [lj]));
  assertEquals(opcoes.marcas, ["Apple", "Xiaomi"]);
  assertEquals(opcoes.modelosPorMarca.Apple, ["iPhone 12"]);
  assertEquals(opcoes.modelosPorMarca.Xiaomi, ["Redmi 9"]);
});

Deno.test("não altera os grupos recebidos (oficiais seguem sem daLoja)", () => {
  const of = grupo("Oficial", [["Apple", "iPhone 12"], ["Apple", "iPhone 12"]]);
  unirGruposOficiaisELoja([of], []);
  assertEquals(of.modelos.length, 2);
  assertFalse("daLoja" in of);
});

// ── Fallback: tabelas da loja ainda não existem ───────────────────────────

const ERRO_SEM_TABELA = {
  code: "PGRST205",
  message: "Could not find the table 'public.compatibilidade_grupos_loja' in the schema cache",
  hint: "Perhaps you meant the table 'public.grupos_compatibilidade_pelicula'",
};

Deno.test("fallback: tabela ausente vira 'indisponível', sem erro", () => {
  assertEquals(interpretarRespostaGruposLoja({ data: null, error: ERRO_SEM_TABELA }), { disponivel: false, grupos: [] });
  assertEquals(
    interpretarRespostaGruposLoja({ data: null, error: { code: "42P01", message: 'relation "public.compatibilidade_grupos_loja" does not exist' } }),
    { disponivel: false, grupos: [] },
  );
  assertEquals(
    interpretarRespostaGruposLoja({
      data: null,
      error: { code: "PGRST200", message: "Could not find a relationship between 'compatibilidade_grupos_loja' and 'compatibilidade_modelos_loja' in the schema cache" },
    }),
    { disponivel: false, grupos: [] },
  );
});

Deno.test("fallback: outro erro NÃO é engolido", () => {
  assertThrows(() => interpretarRespostaGruposLoja({ data: null, error: { code: "PGRST205", message: "Could not find the table 'public.outra'" } }));
  assertThrows(() => interpretarRespostaGruposLoja({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }));
  assertFalse(ehErroTabelaLojaAusente({ code: "42501", message: "permission denied for table compatibilidade_grupos_loja" }));
  assertFalse(ehErroTabelaLojaAusente(null));
});

Deno.test("fallback não confunde com o erro da coluna tipo das oficiais (e vice-versa)", () => {
  assertFalse(ehErroColunaTipoAusente(ERRO_SEM_TABELA));
  assertFalse(ehErroTabelaLojaAusente({ code: "42703", message: "column grupos_compatibilidade_pelicula.tipo does not exist" }));
});

Deno.test("sucesso: normaliza tipo e modelos", () => {
  const r = interpretarRespostaGruposLoja({
    data: [
      { id: "a", nome: "A", tipo: "vidro", modelos: [{ id: "m", grupo_id: "a", marca: "X", modelo: "Y" }] },
      { id: "b", nome: "B", tipo: "qualquer", modelos: null },
    ],
    error: null,
  });
  assert(r.disponivel);
  assertEquals(r.grupos.map((g) => [g.id, g.tipo, g.modelos.length]), [["a", "vidro", 1], ["b", "pelicula", 0]]);
  assertEquals(interpretarRespostaGruposLoja({ data: null, error: null }), { disponivel: true, grupos: [] });
});

// ── Validações de texto (iguais às do banco) ──────────────────────────────

Deno.test("nome do grupo: trim, não vazio, até 80", () => {
  assertEquals(validarNomeGrupo("  Película 6.1  "), { ok: true, valor: "Película 6.1" });
  assertEquals(validarNomeGrupo("   ").ok, false);
  assertEquals(validarNomeGrupo("").ok, false);
  assertEquals(validarNomeGrupo("x".repeat(80)), { ok: true, valor: "x".repeat(80) });
  assertEquals(validarNomeGrupo("x".repeat(81)).ok, false);
  assertEquals(validarNomeGrupo(`  ${"x".repeat(80)}  `).ok, true, "espaços nas pontas não contam");
});

Deno.test("marca/modelo: trim, não vazios, até 60 cada", () => {
  assertEquals(validarMarcaModelo(" Apple ", " iPhone 12 "), { ok: true, marca: "Apple", modelo: "iPhone 12" });
  assertEquals(validarMarcaModelo("Apple", "  ").ok, false);
  assertEquals(validarMarcaModelo("", "iPhone").ok, false);
  assertEquals(validarMarcaModelo("m".repeat(60), "n".repeat(60)).ok, true);
  assertEquals(validarMarcaModelo("m".repeat(61), "x").ok, false);
  assertEquals(validarMarcaModelo("x", "n".repeat(61)).ok, false);
});

Deno.test("modelo já no grupo: mesma comparação do UNIQUE depois do trim", () => {
  const g = grupo("G", [["Apple", "iPhone 12"]]);
  assert(modeloJaNoGrupo(g, " Apple", "iPhone 12 "));
  assertFalse(modeloJaNoGrupo(g, "apple", "iPhone 12"), "maiúscula diferente é outro texto (como no banco)");
});

Deno.test("limites iguais aos do banco", () => {
  assertEquals(LIMITE_GRUPOS_LOJA, 200);
  assertEquals(LIMITE_MODELOS_POR_GRUPO, 50);
  const sql = Deno.readTextFileSync(new URL("../../supabase/migrations/20261204120000_compatibilidade_por_loja.sql", import.meta.url));
  assert(sql.includes(`IF v_total >= ${LIMITE_GRUPOS_LOJA} THEN`));
  assert(sql.includes(`IF v_total >= ${LIMITE_MODELOS_POR_GRUPO} THEN`));
  assert(sql.includes(`HINT = '${HINT_ERRO_LOJA}'`));
});

// ── Mensagens de erro ─────────────────────────────────────────────────────

Deno.test("mensagens: limite do banco aparece como veio; duplicado e RLS em português", () => {
  assertEquals(
    mensagemErroLoja({ code: "23514", message: "Limite de 200 grupos por loja atingido.", hint: HINT_ERRO_LOJA }),
    "Limite de 200 grupos por loja atingido.",
  );
  assertEquals(
    mensagemErroLoja({ code: "23514", message: "Limite de 50 modelos por grupo atingido.", hint: HINT_ERRO_LOJA }),
    "Limite de 50 modelos por grupo atingido.",
  );
  assertEquals(mensagemErroLoja({ code: "23505", message: "duplicate key value violates unique constraint" }), "Esse modelo já está neste grupo.");
  assertEquals(
    mensagemErroLoja({ code: "42501", message: 'new row violates row-level security policy for table "compatibilidade_grupos_loja"' }),
    "Só o dono da loja pode alterar a compatibilidade da loja.",
  );
  assert(mensagemErroLoja(ERRO_SEM_TABELA)?.includes("ainda não está disponível"));
  assertEquals(mensagemErroLoja({ code: "57014", message: "timeout" }), null);
  assertEquals(mensagemErroLoja(null), null);
});
