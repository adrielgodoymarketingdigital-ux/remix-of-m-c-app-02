// node scripts/os-pagamento-duplo/rodar-mutantes-tela.mjs
// Mutantes da FASE 2 (tela): aplica cada defeito, roda os testes Deno desta
// pasta e EXIGE que falhem; o arquivo original é sempre restaurado.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TELA = join(raiz, "src/lib/ordemServico/pagamentoDuploTelaOS.ts");
const CONTA = join(raiz, "src/lib/ordemServico/contaParteAPrazoOS.core.ts");

const MUTANTES = [
  ["remover o rateio: restante na 1ª forma = saldo inteiro", TELA,
    "return segunda ? ratearSaldoOS(saldo, segunda.valor).primeira : Math.max(0, saldo);",
    "return Math.max(0, saldo);"],
  ["remover o rateio da taxa: cada forma paga sobre o saldo inteiro", TELA,
    "return fatiasDoSaldoOS(p.formaPrimeira, p.saldo, segundaFormaDoEstadoOS(p.estado)).map((f) => ({",
    "return fatiasDoSaldoOS(p.formaPrimeira, p.saldo, segundaFormaDoEstadoOS(p.estado)).map((f) => ({ ...f, valor: p.saldo })).map((f) => ({"],
  ["gravar a 2ª forma sem a 1ª (validação aceita 1ª vazia)", TELA,
    "  const erros = validarPagamentoDuploOS({\n    formaPrimeira,",
    "  const erros = validarPagamentoDuploOS({\n    formaPrimeira: formaPrimeira || \"dinheiro\","],
  ["interruptor ligado e vazio passa sem erro", TELA,
    "  if (!segundaFormaDoEstadoOS(estado)) {\n    return [",
    "  if (false) {\n    return ["],
  ["duplicar a taxa: lança todas as partes de novo", TELA,
    "  return novas.filter((c) => !contaTaxaJaLancada(daOS, c));",
    "  return novas;"],
  ["duplicar a taxa: ignora a taxa antiga de uma conta só", TELA,
    "  if (daOS.some((c) => !descricoesNovas.has(c.descricao ?? \"\"))) return [];",
    ""],
  ["desligada manda colunas nulas (payload diferente do de antes)", TELA,
    "  return tinha ? { segunda_forma_pagamento: null, valor_segunda_forma: null } : {};",
    "  return { segunda_forma_pagamento: null, valor_segunda_forma: null };"],
  ["de 2 formas para 1 não limpa as colunas", TELA,
    "  return tinha ? { segunda_forma_pagamento: null, valor_segunda_forma: null } : {};",
    "  return {};"],
  ["desligada copia o objeto e acrescenta chaves vazias", TELA,
    "  if (!segunda && !temChave) return atual;",
    "  if (!segunda && !temChave) return { ...atual, segunda_forma: undefined };"],
  ["vencimento a prazo ignora a 2ª forma", TELA,
    "  return segundaFormaDoEstadoOS(estado)?.forma === \"a_prazo\";",
    "  return false;"],
  ["conta modelo B: não registra a parte paga (modelo novo)", CONTA,
    "registrar: centavos(Math.max(0, recebido - numero(pendente.valor_pago))),",
    "registrar: 0,"],
  ["conta modelo B: valor = saldo e valor_pago = entrada (modelo antigo)", CONTA,
    "atualizar: { valor: aPrazo, valor_pago: recebido, ...datas },",
    "atualizar: { valor: total, valor_pago: 0, ...datas },"],
  ["conta: A literal no modelo antigo (valor = total)", CONTA,
    "atualizar: { valor: aPrazo, valor_pago: recebido, ...datas },",
    "atualizar: { valor: total, valor_pago: recebido, ...datas },"],
  ["conta: registra de novo na reentrega (não idempotente)", CONTA,
    "registrar: centavos(Math.max(0, recebido - numero(pendente.valor_pago))),",
    "registrar: recebido,"],
  ["conta: pagamento antes do valor (trigger decide status com valor velho)", CONTA,
    "      // Primeiro o valor (total): o trigger do pagamento decide o status com ele.\n      const { error } = await cliente.from(\"contas\").update(plano.atualizar).eq(\"id\", plano.contaId);\n      if (error) return { status: \"erro\", etapa: \"atualizar\", mensagem: mensagemDe(error) };\n      if (plano.registrar > 0.005) {",
    "      if (plano.registrar > 0.005) {"],
];

const rodarTestes = () =>
  spawnSync("deno", ["test", "--no-check", "--allow-read", "--allow-env", "--config", "scripts/os-pagamento-duplo/deno.json", "scripts/os-pagamento-duplo/"], {
    cwd: raiz,
    encoding: "utf8",
  });

const base = rodarTestes();
if (base.status !== 0) {
  console.log("Os testes já falham SEM mutante — corrija antes:\n" + base.stdout.slice(-2000));
  process.exit(1);
}

let sobreviventes = 0;
for (const [nome, arquivo, de, para] of MUTANTES) {
  const original = readFileSync(arquivo, "utf8");
  if (original.split(de).length !== 2) {
    console.log(`  ERRO  mutante "${nome}": trecho não encontrado (ou repetido)`);
    sobreviventes++;
    continue;
  }
  try {
    writeFileSync(arquivo, original.replace(de, para));
    const r = rodarTestes();
    const falhou = r.status !== 0;
    const quantos = (r.stdout.match(/(\d+) failed/) ?? [])[1] ?? "?";
    console.log(`  ${falhou ? "ok   " : "FALHA"} mutante ${falhou ? "pego" : "SOBREVIVEU"}: ${nome}${falhou ? ` (${quantos} teste(s) falharam)` : ""}`);
    if (!falhou) sobreviventes++;
  } finally {
    writeFileSync(arquivo, original);
  }
}
console.log(sobreviventes ? `\n${sobreviventes} mutante(s) sobreviveram` : `\n${MUTANTES.length}/${MUTANTES.length} mutantes pegos`);
process.exit(sobreviventes ? 1 : 0);
