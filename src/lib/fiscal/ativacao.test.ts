// node --test src/lib/fiscal/ativacao.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  certificadoOk,
  dadosAlterados,
  envioParcial,
  type EstadoAtivacao,
  exigeSuporte,
  mensagemParaDono,
  PASSOS_ATIVACAO,
  passoAtual,
  passoVizinho,
} from "./ativacao.ts";
import ptBR from "../../locales/pt-BR/configuracoes.ts";
import es from "../../locales/es/configuracoes.ts";

const PRONTO: EstadoAtivacao = {
  termosAceitos: true, dadosCompletos: true, conectada: true,
  certificadoStatus: "valido", certificadoValidade: "2027-11-20", hoje: "2026-12-28",
};

test("passoAtual: todas as combinações abrem no primeiro passo em aberto", () => {
  for (const termosAceitos of [true, false]) {
    for (const dadosCompletos of [true, false]) {
      for (const conectada of [true, false]) {
        for (const certificadoStatus of ["valido", "vencido", "inativo", "nao_enviado", null]) {
          const esperado = !termosAceitos
            ? "termos"
            : !(dadosCompletos && conectada)
              ? "empresa"
              : certificadoStatus !== "valido"
                ? "certificado"
                : "conclusao";
          assert.equal(passoAtual({ ...PRONTO, termosAceitos, dadosCompletos, conectada, certificadoStatus }), esperado);
        }
      }
    }
  }
});

test("certificado: vale até o dia do vencimento; depois volta ao passo do certificado", () => {
  assert.equal(certificadoOk({ ...PRONTO, certificadoValidade: "2026-12-28" }), true);
  assert.equal(certificadoOk({ ...PRONTO, certificadoValidade: "2026-12-27" }), false);
  assert.equal(certificadoOk({ ...PRONTO, certificadoValidade: null }), false);
  assert.equal(passoAtual({ ...PRONTO, certificadoValidade: "2026-12-27" }), "certificado");
});

test("passoVizinho: anda na ordem e para nas pontas", () => {
  assert.deepEqual(PASSOS_ATIVACAO.map((p) => passoVizinho(p, 1)), ["empresa", "certificado", "verificacao", "csc", "conclusao", "conclusao"]);
  assert.equal(passoVizinho("termos", -1), "termos");
  assert.equal(passoVizinho("conclusao", -1), "csc");
});

test("envioParcial: só regime, CNAE e município; vazio vira null", () => {
  assert.deepEqual(envioParcial({ regime_tributario: "mei", cnae: " 9511-8/00 ", codigo_ibge_municipio: "" }), {
    regime_tributario: "mei", cnae: "9511-8/00", codigo_ibge_municipio: null,
  });
});

test("dadosAlterados: pontuação do CNAE não conta como mudança", () => {
  const f = { regime_tributario: "mei", cnae: "9511-8/00", codigo_ibge_municipio: "3550308" };
  assert.equal(dadosAlterados(f, { ...f, cnae: "9511800" }), false);
  assert.equal(dadosAlterados({ ...f, regime_tributario: "simples_nacional" }, f), true);
  assert.equal(dadosAlterados({ regime_tributario: "", cnae: "", codigo_ibge_municipio: "" }, null), false);
});

test("erros: 'fale com o suporte' trava a repetição; 'Acesso negado' ganha explicação", () => {
  assert.equal(exigeSuporte("Já existe uma conexão em andamento. Precisa de intervenção do suporte."), true);
  assert.equal(exigeSuporte("Aguarde um minuto e tente de novo."), false);
  assert.match(mensagemParaDono("Acesso negado"), /Fale com o suporte/);
  assert.equal(mensagemParaDono("Outro erro."), "Outro erro.");
});

test("textos: cada passo tem título e explicação em pt-BR e es", () => {
  for (const loc of [ptBR, es]) {
    for (const p of PASSOS_ATIVACAO) {
      assert.ok(loc.ativacaoFiscal.passos[p].titulo);
      assert.ok(loc.ativacaoFiscal.passos[p].descricao);
    }
  }
});
