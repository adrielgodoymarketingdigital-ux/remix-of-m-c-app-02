// node scripts/os-pagamento-duplo/rodar-mutantes.mjs
// Mutantes do lado TypeScript: aplica cada defeito no arquivo, roda os testes
// Deno desta pasta e EXIGE que falhem; o arquivo original é sempre restaurado.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CAIXA = join(raiz, "src/lib/caixa/servicosCaixa.ts");
const PAGTO = join(raiz, "src/lib/ordemServico/pagamentoOS.ts");
const FATUR = join(raiz, "src/lib/vendasFinanceiras.ts");

const MUTANTES = [
  ["caixa sem o rateio (saldo todo na 1ª forma)", CAIXA,
    "fatiasDoSaldoOS(formaSaldo, saldoNominalOS(ordem), segunda)",
    "fatiasDoSaldoOS(formaSaldo, saldoNominalOS(ordem), null)"],
  ["duplicação clássica: total na 1ª forma E a 2ª de novo", CAIXA,
    `distribuirRecebidoNasFatias(
      entradaContada > 0 ? saldoContado : faturavel,
      fatiasDoSaldoOS(formaSaldo, saldoNominalOS(ordem), segunda),
    )`,
    `[{ forma: formaSaldo, valor: entradaContada > 0 ? saldoContado : faturavel, posicao: 1 as const },
      { forma: segunda.forma, valor: segunda.valor, posicao: 2 as const }]`],
  ["rateio do saldo sem descontar a 2ª da 1ª", PAGTO,
    "return ratearDuasFormas(s, v);",
    "return { primeira: s, segunda: v };"],
  ["2ª forma sem limite no saldo", PAGTO,
    "const v = Math.min(Math.max(0, numero(valorSegunda)), s);",
    "const v = Math.max(0, numero(valorSegunda));"],
  ["fatia a prazo recebe antes da fatia paga", PAGTO,
    "const ordem = [...fatias.filter((f) => !ehFormaAPrazoOS(f.forma)), ...fatias.filter((f) => ehFormaAPrazoOS(f.forma))];",
    "const ordem = [...fatias];"],
  ["faturável ignora a fatia a prazo pendente", FATUR,
    "if (formaSegunda && valorSegunda > 0 && dadosPagamento?.saldo_cancelado !== true) {",
    "if (false && formaSegunda && valorSegunda > 0 && dadosPagamento?.saldo_cancelado !== true) {"],
  ["faturável desconta a 2ª mesmo quando ela não é a prazo", FATUR,
    "const fatiaAPrazo = segundaAPrazo ? fatiaSegunda : saldo - fatiaSegunda;",
    "const fatiaAPrazo = fatiaSegunda;"],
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
