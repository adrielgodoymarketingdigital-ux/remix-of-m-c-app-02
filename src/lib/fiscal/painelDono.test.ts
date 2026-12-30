// node --test --experimental-strip-types src/lib/fiscal/painelDono.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  etapaFinal, faltaParaPedir, modoFiscal, mostraCartaoAtive, type PainelDono, podePedirProdutos, progressoDono, tiposIniciais,
} from "./painelDono.ts";

const HOJE = "2027-01-10";
const P: PainelDono = {
  acesso: "liberado", por_plano: true, bloqueado: false, plano: "profissional", plano_motivo: "ok", conectada: true,
  certificado_status: "valido", certificado_validade: "2027-12-31", termosAceitos: true, csc: false, testes: ["nfse"],
  producao_situacao: "nao_liberada", empresa_real: null, tem_nota_real: false, pedido_status: null, pedido_tipos: [], pedido_motivo: null,
};
const fora = (x: Partial<PainelDono> = {}) => ({ ...P, acesso: "nao_liberado", plano: null, plano_motivo: "gratuito", ...x });

test("modo: visível manda; sem painel nada muda", () => {
  assert.equal(modoFiscal(true, null), "completo");
  for (const p of [null, undefined]) assert.equal(modoFiscal(false, p), "nenhum");
});

test("modo: aviso do plano para gratuito, teste, plano menor e vencido; nunca fora do Brasil, bloqueado, equipe ou chave desligada", () => {
  for (const plano_motivo of ["gratuito", "teste", "plano_menor", "vencido", "sem_assinatura"]) {
    assert.equal(modoFiscal(false, fora({ plano_motivo })), "aviso_plano", plano_motivo);
  }
  assert.equal(modoFiscal(false, fora({ plano_motivo: "fora_do_brasil" })), "nenhum");
  assert.equal(modoFiscal(false, fora({ bloqueado: true })), "nenhum");
  assert.equal(modoFiscal(false, fora({ por_plano: false })), "nenhum");
  for (const acesso of ["funcionario", "gerente"]) assert.equal(modoFiscal(false, fora({ acesso, tem_nota_real: true })), "nenhum");
});

test("modo: quem tem nota real e perdeu o acesso consulta, mesmo bloqueado ou com a chave desligada", () => {
  for (const x of [{ tem_nota_real: true }, { empresa_real: "ativa" }, { tem_nota_real: true, bloqueado: true }, { empresa_real: "ativa", por_plano: false }]) {
    assert.equal(modoFiscal(false, fora(x)), "consulta");
  }
  assert.equal(modoFiscal(false, fora({ empresa_real: "reservada" })), "aviso_plano");
});

test("etapa final, na ordem", () => {
  assert.equal(etapaFinal({ ...P, testes: [] }), "testar");
  assert.equal(etapaFinal(P), "pedir");
  assert.equal(etapaFinal({ ...P, pedido_status: "pendente" }), "analise");
  assert.equal(etapaFinal({ ...P, pedido_status: "recusado" }), "recusado");
  assert.equal(etapaFinal({ ...P, pedido_status: "aprovado", producao_situacao: "liberada_admin" }), "ativar");
  assert.equal(etapaFinal({ ...P, producao_situacao: "liberada_admin", empresa_real: "reservada" }), "ativar");
  assert.equal(etapaFinal({ ...P, empresa_real: "incerta", producao_situacao: "liberada_admin" }), "suporte");
  assert.equal(etapaFinal({ ...P, producao_situacao: "bloqueada", pedido_status: "pendente" }), "bloqueada");
  assert.equal(etapaFinal({ ...P, empresa_real: "ativa", producao_situacao: "bloqueada" }), "concluido");
});

test("passo X de 6: do zero até concluir", () => {
  const x = (p: Partial<PainelDono>) => progressoDono({ ...P, ...p }, HOJE);
  const zero = { termosAceitos: false, conectada: false, certificado_status: null, certificado_validade: null, testes: [] };
  assert.deepEqual(x(zero), { atual: 1, total: 6, chave: "termos" });
  assert.deepEqual(x({ ...zero, termosAceitos: true }), { atual: 2, total: 6, chave: "empresa" });
  assert.deepEqual(x({ ...zero, termosAceitos: true, conectada: true }), { atual: 3, total: 6, chave: "certificado" });
  assert.deepEqual(x({ certificado_validade: "2027-01-09" }), { atual: 3, total: 6, chave: "certificado" });
  assert.deepEqual(x({ testes: [] }), { atual: 6, total: 6, chave: "testar" });
  assert.deepEqual(x({}), { atual: 6, total: 6, chave: "pedir" });
  assert.equal(x({ empresa_real: "ativa", termosAceitos: false }), null);
});

test("cartão: só com a chave do plano ligada, no modo completo, até concluir", () => {
  assert.equal(mostraCartaoAtive("completo", P), true);
  assert.equal(mostraCartaoAtive("completo", { ...P, por_plano: false }), false);
  assert.equal(mostraCartaoAtive("completo", { ...P, empresa_real: "ativa" }), false);
  assert.equal(mostraCartaoAtive("completo", null), false, "admin e quem ainda carrega");
  assert.equal(mostraCartaoAtive("consulta", P), false);
});

test("pedir: o que falta, CSC só para NFC-e, e produtos depois do serviço", () => {
  const tudo = { termos: false, conexao: false, certificado: false, dados: false, teste: false, csc: false };
  assert.deepEqual(faltaParaPedir(P, true, true, ["nfse", "nfe"]), tudo);
  assert.deepEqual(faltaParaPedir(P, true, true, ["nfse", "nfce"]), { ...tudo, csc: true });
  assert.deepEqual(faltaParaPedir({ ...P, testes: [], termosAceitos: false }, false, false, ["nfse"]),
    { ...tudo, termos: true, certificado: true, dados: true, teste: true });
  assert.deepEqual(tiposIniciais([]), ["nfse"]);
  assert.deepEqual(tiposIniciais(["nfce"]), ["nfse", "nfce"]);
  const ativa = { ...P, empresa_real: "ativa" };
  assert.equal(podePedirProdutos(ativa, "nao_decidida"), true);
  assert.equal(podePedirProdutos(ativa, "bloqueada"), false);
  assert.equal(podePedirProdutos(ativa, null), false);
  assert.equal(podePedirProdutos({ ...ativa, pedido_status: "pendente" }, "nao_decidida"), false);
  assert.equal(podePedirProdutos(P, "nao_decidida"), false);
});
