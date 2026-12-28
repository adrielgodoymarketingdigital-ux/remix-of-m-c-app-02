// node --test src/lib/fiscal/itemAvulsoFiscal.test.ts
// Fase 5B: regras do diálogo "Informar dados fiscais" do item avulso.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  codigoErroItemFiscal,
  normalizarNcm,
  notaEntradaDeBanco,
  notaEntradaParaBanco,
  notaEntradaParaEnviar,
  termoBuscaPeca,
  validarLinhaAvulso,
} from "./itemAvulsoFiscal.ts";

test("nota de entrada: 3 estados ida e volta", () => {
  assert.deepEqual([true, false, null, undefined].map(notaEntradaDeBanco), ["sim", "nao", "nao_informado", "nao_informado"]);
  assert.deepEqual((["sim", "nao", "nao_informado"] as const).map(notaEntradaParaBanco), [true, false, null]);
});

test("cadastro: nota de entrada só vai no payload quando mudou", () => {
  assert.deepEqual(notaEntradaParaEnviar(undefined, "nao_informado"), {});
  assert.deepEqual(notaEntradaParaEnviar(undefined, "sim"), { tem_nota_entrada: true });
  assert.deepEqual(notaEntradaParaEnviar(null, "nao_informado"), {});
  assert.deepEqual(notaEntradaParaEnviar(true, "sim"), {});
  assert.deepEqual(notaEntradaParaEnviar(true, "nao"), { tem_nota_entrada: false });
  assert.deepEqual(notaEntradaParaEnviar(false, "nao_informado"), { tem_nota_entrada: null });
});

test("NCM: pontos, espaços e hífens saem", () => {
  assert.equal(normalizarNcm("8517.13.00"), "85171300");
  assert.equal(normalizarNcm(" 8517 13-00 "), "85171300");
});

test("validarLinhaAvulso: ok normaliza; perfil vazio = null; nota em 3 estados", () => {
  assert.deepEqual(validarLinhaAvulso({ ncm: "8517.13.00", unidade: " un ", perfil_tributario_id: "p1", nota_entrada: "sim" }), {
    ok: true,
    dados: { modo: "linha", ncm: "85171300", unidade: "UN", perfil_tributario_id: "p1", tem_nota_entrada: true },
  });
  const r = validarLinhaAvulso({ ncm: "85171300", unidade: "PC", perfil_tributario_id: "", nota_entrada: "nao_informado" });
  assert.ok(r.ok && r.dados.modo === "linha" && r.dados.perfil_tributario_id === null && r.dados.tem_nota_entrada === null);
});

test("validarLinhaAvulso: NCM com 7/9 dígitos ou letra e unidade vazia/longa são recusados", () => {
  for (const ncm of ["8517130", "851713000", "8517130A", ""]) {
    const r = validarLinhaAvulso({ ncm, unidade: "UN", perfil_tributario_id: "", nota_entrada: "nao" });
    assert.ok("erros" in r && r.erros.includes("ncm"), ncm);
  }
  for (const unidade of ["", "UNIDADE", "U N", "Ç"]) {
    const r = validarLinhaAvulso({ ncm: "85171300", unidade, perfil_tributario_id: "", nota_entrada: "nao" });
    assert.ok("erros" in r && r.erros.join() === "unidade", unidade);
  }
});

test("erros do banco: código conhecido; resto = desconhecido", () => {
  assert.equal(codigoErroItemFiscal('os_item_fiscal:peca_invalida'), "peca_invalida");
  assert.equal(codigoErroItemFiscal('ERROR: os_item_fiscal:os_nao_encontrada (P0002)'), "os_nao_encontrada");
  assert.equal(codigoErroItemFiscal("os_item_fiscal:inventado"), "desconhecido");
  assert.equal(codigoErroItemFiscal("function os_item_avulso_dados_fiscais does not exist"), "desconhecido");
  assert.equal(codigoErroItemFiscal(null), "desconhecido");
});

test("busca de peça: tira curingas, exige 2 letras", () => {
  assert.equal(termoBuscaPeca("  tela  iphone "), "tela iphone");
  assert.equal(termoBuscaPeca("%_"), null);
  assert.equal(termoBuscaPeca("a"), null);
  assert.equal(termoBuscaPeca("50%"), "50");
});
