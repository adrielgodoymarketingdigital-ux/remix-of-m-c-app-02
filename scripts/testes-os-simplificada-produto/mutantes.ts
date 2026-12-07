// deno run --allow-read --allow-write --allow-run --allow-env scripts/testes-os-simplificada-produto/mutantes.ts
//
// Mutantes da OS Simplificada com peça/produto: cada um é aplicado numa CÓPIA
// dos arquivos (pasta temporária; o repositório não é tocado) e os testes Deno
// desta pasta têm que FALHAR. Mutante vivo = teste fraco.

const raiz = new URL("../../", import.meta.url);
const LIB = "src/lib/ordemServico/totaisOSSimplificada.ts";
const DIALOG = "src/components/ordens/DialogOrdemServicoSimplificada.tsx";
const ARQUIVOS = [
  LIB,
  DIALOG,
  "src/lib/ordemServico/totaisPecasOS.ts",
  "src/components/ordens/ordem-servico-wizard/handleSubmitOrdemServico.ts",
  "src/locales/pt-BR/servicos.ts",
  "src/locales/es/servicos.ts",
  "scripts/testes-os-simplificada-produto/deno.json",
  "scripts/testes-os-simplificada-produto/totais.test.ts",
  "scripts/testes-os-simplificada-produto/fiacao.test.ts",
];

interface Mutante { nome: string; arquivo: string; de: string; para: string }

const MUTANTES: Mutante[] = [
  // função de totais
  { nome: "produtos fora do subtotal", arquivo: LIB, de: "const subtotal = totalServicos + totalProdutos;", para: "const subtotal = totalServicos;" },
  { nome: "subtotal subtrai produtos", arquivo: LIB, de: "const subtotal = totalServicos + totalProdutos;", para: "const subtotal = totalServicos - totalProdutos;" },
  { nome: "desconto ignorado", arquivo: LIB, de: "const total = Math.max(0, subtotal - num(e.desconto));", para: "const total = Math.max(0, subtotal);" },
  { nome: "total pode ficar negativo", arquivo: LIB, de: "const total = Math.max(0, subtotal - num(e.desconto));", para: "const total = subtotal - num(e.desconto);" },
  { nome: "desconto em dobro", arquivo: LIB, de: "const total = Math.max(0, subtotal - num(e.desconto));", para: "const total = Math.max(0, subtotal - 2 * num(e.desconto));" },
  { nome: "produto pelo preço unitário (ignora quantidade)", arquivo: LIB, de: "sum + num(p.preco_total), 0);", para: "sum + num((p as { preco_unitario?: number }).preco_unitario ?? p.preco_total), 0);" },
  { nome: "serviço sem peça repassada (preco cru)", arquivo: LIB, de: "e.servicos.reduce((sum, s) => sum + valorLinhaServico(s), 0);", para: "e.servicos.reduce((sum, s) => sum + (Number(s.preco) || 0), 0);" },
  { nome: "entrada conta com interruptor desligado", arquivo: LIB, de: "const entrada = e.mostrarEntrada ? num(e.valorEntrada) : 0;", para: "const entrada = num(e.valorEntrada);" },
  { nome: "saldo ignora entrada", arquivo: LIB, de: "const saldo = e.mostrarEntrada ? Math.max(0, total - entrada) : total;", para: "const saldo = total;" },
  { nome: "saldo pode ficar negativo", arquivo: LIB, de: "const saldo = e.mostrarEntrada ? Math.max(0, total - entrada) : total;", para: "const saldo = e.mostrarEntrada ? total - entrada : total;" },
  { nome: "saldo pelo subtotal", arquivo: LIB, de: "const saldo = e.mostrarEntrada ? Math.max(0, total - entrada) : total;", para: "const saldo = e.mostrarEntrada ? Math.max(0, subtotal - entrada) : subtotal;" },
  { nome: "custo do produto sem quantidade", arquivo: LIB, de: "num(p.custo_unitario) * (num(p.quantidade) || 1)", para: "num(p.custo_unitario)" },
  { nome: "quantidade 0 zera custo", arquivo: LIB, de: "num(p.custo_unitario) * (num(p.quantidade) || 1)", para: "num(p.custo_unitario) * num(p.quantidade)" },
  { nome: "custo sem os serviços", arquivo: LIB, de: "const custo = custoServicos + custoProdutos;", para: "const custo = custoProdutos;" },
  { nome: "custo sem os produtos", arquivo: LIB, de: "const custo = custoServicos + custoProdutos;", para: "const custo = custoServicos;" },
  { nome: "lucro antes do desconto", arquivo: LIB, de: "lucro: total - custo }", para: "lucro: subtotal - custo }" },
  { nome: "num deixa NaN passar", arquivo: LIB, de: "return Number.isFinite(n) ? n : 0;", para: "return n;" },
  { nome: "grava estoque_disponivel", arquivo: LIB, de: "    preco_editado: p.preco_editado,\n  }));", para: "    preco_editado: p.preco_editado,\n    estoque_disponivel: 0,\n  }) as LinhaProdutoSimplificada);" },
  { nome: "não grava custo_unitario", arquivo: LIB, de: "    custo_unitario: p.custo_unitario,\n    preco_total: p.preco_total,", para: "    preco_total: p.preco_total," },
  { nome: "não grava preco_cadastro", arquivo: LIB, de: "    preco_cadastro: p.preco_cadastro,\n", para: "" },
  // dialog
  { nome: "dialog: total sem produtos", arquivo: DIALOG, de: "    produtos: formData.produtos,\n    desconto: formData.desconto,", para: "    produtos: [],\n    desconto: formData.desconto," },
  { nome: "dialog: produtos_utilizados [] em OS só serviço", arquivo: DIALOG, de: "produtos_utilizados: formData.produtos.length > 0\n          ? produtosUtilizadosParaGravar(formData.produtos)\n          : undefined,", para: "produtos_utilizados: produtosUtilizadosParaGravar(formData.produtos)," },
  { nome: "dialog: sem baixa de estoque", arquivo: DIALOG, de: "        await baixarEstoqueNovaOS(\n", para: "        void (\n" },
  { nome: "dialog: dados_pagamento só com serviço", arquivo: DIALOG, de: "if (subtotal > 0 || formData.formaPagamento", para: "if (formData.servicos.length > 0 || formData.formaPagamento" },
  { nome: "dialog: saldo antigo sem produtos", arquivo: DIALOG, de: "          entrada: entradaPaga,\n          saldo,", para: "          entrada: entradaPaga,\n          saldo: total," },
  { nome: "dialog: ResumoFinanceiro sem produtos", arquivo: DIALOG, de: "            produtos={formData.produtos}", para: "" },
  { nome: "dialog: seletor de produto some", arquivo: DIALOG, de: "              <SelecionadorProduto\n", para: "              <div data-x\n" },
  { nome: "dialog: forma de pagamento fora da baixa", arquivo: DIALOG, de: "{ userId: effectiveUserId, numeroOS, clienteId, formaPagamento: formData.formaPagamento }", para: "{ userId: effectiveUserId, numeroOS, clienteId }" },
];

async function rodar(dir: string): Promise<boolean> {
  const p = new Deno.Command("deno", {
    args: ["test", "--no-check", "--allow-read", "--config", "scripts/testes-os-simplificada-produto/deno.json", "scripts/testes-os-simplificada-produto/"],
    cwd: dir, stdout: "null", stderr: "null",
  });
  return (await p.output()).success;
}

async function copiar(dir: string, mut?: Mutante) {
  for (const a of ARQUIVOS) {
    const destino = `${dir}/${a}`;
    await Deno.mkdir(destino.slice(0, destino.lastIndexOf("/")), { recursive: true });
    let texto = await Deno.readTextFile(new URL(a, raiz));
    if (mut && mut.arquivo === a) {
      if (!texto.includes(mut.de)) throw new Error(`mutante "${mut.nome}" não achou o trecho em ${a}`);
      texto = texto.replace(mut.de, () => mut.para);
    }
    await Deno.writeTextFile(destino, texto);
  }
}

const base = await Deno.makeTempDir({ prefix: "mutantes-os-simplificada-" });
try {
  await copiar(base);
  if (!(await rodar(base))) throw new Error("os testes falham SEM mutante — corrija antes");
  console.log("sem mutante: testes passam");

  const vivos: string[] = [];
  for (const m of MUTANTES) {
    const dir = await Deno.makeTempDir({ prefix: "mutante-" });
    try {
      await copiar(dir, m);
      const passou = await rodar(dir);
      console.log(`${passou ? "VIVO  " : "morto "} ${m.nome}`);
      if (passou) vivos.push(m.nome);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  }
  console.log(`\n${MUTANTES.length - vivos.length}/${MUTANTES.length} mutantes mortos`);
  if (vivos.length) {
    console.log("vivos:", vivos.join("; "));
    Deno.exit(1);
  }
} finally {
  await Deno.remove(base, { recursive: true });
}
