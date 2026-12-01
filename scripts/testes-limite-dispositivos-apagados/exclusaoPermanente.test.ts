// TZ=UTC deno test --no-check scripts/testes-limite-dispositivos-apagados/
// TZ=America/Sao_Paulo deno test --no-check scripts/testes-limite-dispositivos-apagados/
// Regras puras da exclusão permanente de aparelho (src/lib/dispositivos/exclusaoPermanente.ts):
// carência de 30 min (igual ao trigger do banco), bloqueio por histórico e mensagens.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import {
  AVISO_LIXEIRA_VAGA,
  CARENCIA_FANTASMA_MINUTOS,
  ehErroDeVinculo,
  exclusaoOcupaVaga,
  MENSAGEM_BLOQUEIO_EXCLUSAO,
  MENSAGEM_ERRO_VERIFICACAO,
  motivoBloqueioExclusao,
  resultadoVerificacao,
  textoVagaNaConfirmacao,
} from "../../src/lib/dispositivos/exclusaoPermanente.ts";

Deno.test(`fuso da máquina: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`, () => {});

const AGORA = new Date("2026-12-01T14:00:00-03:00");
const ha = (min: number) => new Date(AGORA.getTime() - min * 60_000).toISOString();

Deno.test("carência é 30 min e igual à do trigger da migration", () => {
  assertEquals(CARENCIA_FANTASMA_MINUTOS, 30);
  const sql = Deno.readTextFileSync(new URL("../../supabase/migrations/20261201120000_limite_dispositivos_fantasma_exclusao.sql", import.meta.url));
  assertMatch(sql, new RegExp(`c_carencia constant interval := interval '${CARENCIA_FANTASMA_MINUTOS} minutes'`));
});

Deno.test("29 min: dentro da carência, não ocupa vaga", () => {
  assertEquals(exclusaoOcupaVaga(ha(29), AGORA), false);
  assertEquals(exclusaoOcupaVaga(ha(29.99), AGORA), false);
  assertEquals(exclusaoOcupaVaga(ha(0), AGORA), false);
});

Deno.test("31 min: fora da carência, ocupa vaga", () => {
  assertEquals(exclusaoOcupaVaga(ha(31), AGORA), true);
  assertEquals(exclusaoOcupaVaga(ha(60 * 24 * 400), AGORA), true);
});

Deno.test("30 min exatos: ocupa (o trigger só pula created_at > now() - 30 min)", () => {
  assertEquals(exclusaoOcupaVaga(ha(30), AGORA), true);
});

Deno.test("sem data ou data inválida: ocupa (como o aparelho vivo sem data conta no total)", () => {
  assertEquals(exclusaoOcupaVaga(null, AGORA), true);
  assertEquals(exclusaoOcupaVaga(undefined, AGORA), true);
  assertEquals(exclusaoOcupaVaga("", AGORA), true);
  assertEquals(exclusaoOcupaVaga("não é data", AGORA), true);
});

Deno.test("data com fuso de Brasília ou UTC dá o mesmo resultado", () => {
  assertEquals(exclusaoOcupaVaga("2026-12-01T13:31:00-03:00", AGORA), false); // 29 min
  assertEquals(exclusaoOcupaVaga("2026-12-01T16:31:00+00:00", AGORA), false); // mesmo instante
  assertEquals(exclusaoOcupaVaga("2026-12-01T16:29:00Z", AGORA), true); // 31 min
});

Deno.test("texto da confirmação conforme a carência", () => {
  assertEquals(textoVagaNaConfirmacao(ha(31), AGORA), "A vaga que ele ocupa no limite do plano não é liberada.");
  assertEquals(textoVagaNaConfirmacao(ha(29), AGORA), "Cadastrado há menos de 30 minutos: a exclusão não conta no limite do plano.");
});

Deno.test("mensagens curtas e na forma combinada", () => {
  assertEquals(MENSAGEM_BLOQUEIO_EXCLUSAO, "Este aparelho tem venda ou OS ligada e fica na lixeira para preservar o histórico.");
  assertEquals(AVISO_LIXEIRA_VAGA, "Excluir permanentemente não libera vaga do plano.");
  assert(MENSAGEM_BLOQUEIO_EXCLUSAO.length <= 90);
});

Deno.test("bloqueio: qualquer venda, troca ou IMEI vendido ligado", () => {
  assertEquals(motivoBloqueioExclusao({ vendas: 0, trocas: 0, imeisVendidos: 0 }), null);
  assertEquals(motivoBloqueioExclusao({ vendas: 1, trocas: 0, imeisVendidos: 0 }), MENSAGEM_BLOQUEIO_EXCLUSAO);
  assertEquals(motivoBloqueioExclusao({ vendas: 0, trocas: 1, imeisVendidos: 0 }), MENSAGEM_BLOQUEIO_EXCLUSAO);
  assertEquals(motivoBloqueioExclusao({ vendas: 0, trocas: 0, imeisVendidos: 2 }), MENSAGEM_BLOQUEIO_EXCLUSAO);
});

const c = (count: number | null, error: unknown = null) => ({ count, error });

Deno.test("conferência: liberado só com as três contagens zeradas e sem erro", () => {
  assertEquals(resultadoVerificacao({ vendas: c(0), trocas: c(0), imeisVendidos: c(0) }), { estado: "liberado" });
  assertEquals(resultadoVerificacao({ vendas: c(3), trocas: c(0), imeisVendidos: c(0) }), { estado: "bloqueado", mensagem: MENSAGEM_BLOQUEIO_EXCLUSAO });
  assertEquals(resultadoVerificacao({ vendas: c(0), trocas: c(1), imeisVendidos: c(0) }).estado, "bloqueado");
  assertEquals(resultadoVerificacao({ vendas: c(0), trocas: c(0), imeisVendidos: c(1) }).estado, "bloqueado");
});

Deno.test("conferência com erro ou sem número: não exclui", () => {
  const erro = { estado: "erro", mensagem: MENSAGEM_ERRO_VERIFICACAO };
  assertEquals(resultadoVerificacao({ vendas: c(0, { code: "42501" }), trocas: c(0), imeisVendidos: c(0) }), erro);
  assertEquals(resultadoVerificacao({ vendas: c(0), trocas: c(null), imeisVendidos: c(0) }), erro);
  // erro ganha de bloqueio: a mensagem certa é "tente de novo"
  assertEquals(resultadoVerificacao({ vendas: c(5), trocas: c(0), imeisVendidos: c(0, new Error("rede")) }), erro);
});

Deno.test("erro de FK (23503) vira a mensagem de bloqueio; outros não", () => {
  assertEquals(ehErroDeVinculo({ code: "23503", message: "violates foreign key constraint" }), true);
  assertEquals(ehErroDeVinculo({ code: "42501" }), false);
  assertEquals(ehErroDeVinculo(new Error("23503")), false);
  assertEquals(ehErroDeVinculo(null), false);
  assertEquals(ehErroDeVinculo("23503"), false);
});
