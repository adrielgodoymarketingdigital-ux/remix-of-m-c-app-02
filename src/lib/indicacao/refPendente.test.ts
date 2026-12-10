// node --test src/lib/indicacao/refPendente.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  VALIDADE_REF_DIAS,
  codigoDaQuery,
  interpretarGuardado,
  normalizarCodigo,
  respostaEncerraRef,
} from "./refPendente.ts";

const DIA = 24 * 60 * 60 * 1000;
const AGORA = Date.UTC(2026, 11, 10, 12, 0, 0);

test("normaliza para maiúsculas e aceita só o alfabeto sem 0/O/1/I/L", () => {
  assert.equal(normalizarCodigo(" abc234 "), "ABC234");
  assert.equal(normalizarCodigo("ABCDE0"), null); // zero
  assert.equal(normalizarCodigo("ABCDEO"), null); // O
  assert.equal(normalizarCodigo("ABCDE1"), null); // um
  assert.equal(normalizarCodigo("ABCDEI"), null); // I
  assert.equal(normalizarCodigo("abcdel"), null); // l → L
  assert.equal(normalizarCodigo("ABC23"), null); // curto
  assert.equal(normalizarCodigo("ABC2345"), null); // longo
  assert.equal(normalizarCodigo(null), null);
});

test("lê o ?ref= da query string", () => {
  assert.equal(codigoDaQuery("?ref=xyz789&utm_source=wa"), "XYZ789");
  assert.equal(codigoDaQuery("?utm_source=wa"), null);
  assert.equal(codigoDaQuery("?ref=<script>"), null);
  assert.equal(codigoDaQuery(""), null);
});

test("guardado válido dentro da validade", () => {
  const texto = JSON.stringify({ codigo: "ABC234", salvoEm: AGORA - 5 * DIA });
  assert.deepEqual(interpretarGuardado(texto, AGORA), { codigo: "ABC234", salvoEm: AGORA - 5 * DIA });
});

test(`vence com ${VALIDADE_REF_DIAS} dias`, () => {
  const quase = JSON.stringify({ codigo: "ABC234", salvoEm: AGORA - (VALIDADE_REF_DIAS * DIA - 1) });
  const vencido = JSON.stringify({ codigo: "ABC234", salvoEm: AGORA - VALIDADE_REF_DIAS * DIA });
  assert.notEqual(interpretarGuardado(quase, AGORA), null);
  assert.equal(interpretarGuardado(vencido, AGORA), null);
});

test("descarta guardado corrompido, inválido ou do futuro", () => {
  assert.equal(interpretarGuardado(null, AGORA), null);
  assert.equal(interpretarGuardado("{", AGORA), null);
  assert.equal(interpretarGuardado('"ABC234"', AGORA), null);
  assert.equal(interpretarGuardado(JSON.stringify({ codigo: "ABC000", salvoEm: AGORA }), AGORA), null);
  assert.equal(interpretarGuardado(JSON.stringify({ codigo: "ABC234", salvoEm: "ontem" }), AGORA), null);
  assert.equal(interpretarGuardado(JSON.stringify({ codigo: "ABC234", salvoEm: AGORA + DIA }), AGORA), null);
});

test("só respostas definitivas apagam o ref guardado", () => {
  assert.equal(respostaEncerraRef("ok"), true);
  assert.equal(respostaEncerraRef("ja_vinculado"), true);
  assert.equal(respostaEncerraRef("nao_vinculado"), true);
  assert.equal(respostaEncerraRef("nao_autenticado"), false);
  assert.equal(respostaEncerraRef(null), false);
  assert.equal(respostaEncerraRef("outra"), false);
});
