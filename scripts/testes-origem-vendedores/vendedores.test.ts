// deno test --no-check scripts/testes-origem-vendedores/
// Roda as funções reais de src/lib/origem/vendedores.ts (lista de vendedores da
// tela Origem de Dispositivos) e de src/lib/origem/comprasDispositivos.ts (filtro
// de empresa/filial). Caso real (dez/2026): o card mostrava "20 origens" e não
// havia tela que listasse os vendedores; um cliente tinha 21 vendedores e só 1
// compra salva. Dados 100% fictícios.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  acoesDoVendedor,
  aparelhosDaCompra,
  comprasDoVendedor,
  contarPorFiltro,
  filtrarResumos,
  resumirVendedores,
  totalPago,
  vendedorAtivo,
  type CompraDoVendedor,
} from "../../src/lib/origem/vendedores.ts";
import { compraPassaNoFiltroEmpresa, filtroEmpresaCompras } from "../../src/lib/origem/comprasDispositivos.ts";

const pessoaA = { id: "p-a", nome: "Vendedor Ficticio A", telefone: "(00) 90000-0001", ativo: true, empresa_id: "matriz" };
const pessoaB = { id: "p-b", nome: "Vendedor Ficticio B", telefone: null, ativo: true, empresa_id: null };
const pessoaC = { id: "p-c", nome: "Vendedor Ficticio C", telefone: null, ativo: false, empresa_id: "filial-1" };

const compra = (o: Partial<CompraDoVendedor> & { id: string; empresa_id?: string | null }): CompraDoVendedor & { empresa_id?: string | null } => ({
  data_compra: "2026-12-01",
  valor_pago: 0,
  forma_pagamento: "pix",
  condicao_aparelho: "usado",
  ...o,
});

const compras = [
  compra({ id: "c1", pessoa_id: "p-a", valor_pago: 1000.1, data_compra: "2026-11-02", dispositivo_id: "d1", empresa_id: "matriz",
    dispositivos: { id: "d1", marca: "Marca X", modelo: "Modelo 1", imei: "000000000000001" },
    aparelhos: [{ id: "d1", marca: "Marca X", modelo: "Modelo 1", imei: "000000000000001" }] }),
  // Mesma compra com 3 aparelhos (principal + 2 adicionais com compra_id).
  compra({ id: "c2", pessoa_id: "p-a", valor_pago: "450.20", data_compra: "2026-12-05", dispositivo_id: "d2", empresa_id: null,
    dispositivos: { id: "d2", marca: "Marca Y", modelo: "Modelo 2", imei: "000000000000002" },
    aparelhos: [
      { id: "d4", marca: "Marca Y", modelo: "Modelo 2", imei: null, numero_serie: "SERIE-4" },
      { id: "d2", marca: "Marca Y", modelo: "Modelo 2", imei: "000000000000002" },
      { id: "d3", marca: "Marca Y", modelo: "Modelo 2", imei: "000000000000003" },
    ] }),
  // Compra de fornecedor: não conta para nenhum vendedor.
  compra({ id: "c3", pessoa_id: null, valor_pago: 999, dispositivo_id: "d5", empresa_id: "matriz" }),
  compra({ id: "c4", pessoa_id: "p-c", valor_pago: 200, dispositivo_id: "d6", empresa_id: "filial-1",
    dispositivos: { id: "d6", marca: "Marca Z", modelo: "Modelo 3" }, aparelhos: [] }),
];

Deno.test("contagem de compras e valor total por vendedor (soma em centavos, valor em texto aceito)", () => {
  const r = resumirVendedores([pessoaA, pessoaB, pessoaC], compras);
  assertEquals(r.map((x) => x.pessoa.id), ["p-a", "p-b", "p-c"]);
  const a = r[0];
  assertEquals(a.quantidadeCompras, 2);
  assertEquals(a.quantidadeAparelhos, 4);
  assertEquals(a.valorTotal, 1450.3);
  assertEquals(a.semCompras, false);
  assertEquals(r[2].quantidadeCompras, 1);
  assertEquals(r[2].valorTotal, 200);
});

Deno.test("vendedor sem compras continua na lista, marcado como sem compras", () => {
  const r = resumirVendedores([pessoaA, pessoaB], compras);
  const b = r.find((x) => x.pessoa.id === "p-b")!;
  assertEquals(b.semCompras, true);
  assertEquals(b.quantidadeCompras, 0);
  assertEquals(b.valorTotal, 0);
  assertEquals(comprasDoVendedor(compras, "p-b"), []);
  assertEquals(totalPago(comprasDoVendedor(compras, "p-b")), 0);
});

Deno.test("cenário do caso real: 21 vendedores e 1 compra → 20 sem compras", () => {
  const pessoas = Array.from({ length: 21 }, (_, i) => ({ id: `v${i}`, nome: `Vendedor ${i}`, ativo: true }));
  const r = resumirVendedores(pessoas, [compra({ id: "x", pessoa_id: "v7", valor_pago: 300 })]);
  assertEquals(r.length, 21);
  assertEquals(r.filter((x) => x.semCompras).length, 20);
});

Deno.test("aparelhos adicionais da mesma compra: principal primeiro, sem repetir", () => {
  const c2 = compras[1];
  assertEquals(aparelhosDaCompra(c2).map((a) => a.id), ["d2", "d4", "d3"]);
});

Deno.test("compra antiga sem compra_id gravado mostra o principal pelo join", () => {
  const c4 = compras[3];
  assertEquals(aparelhosDaCompra(c4).map((a) => a.id), ["d6"]);
  assertEquals(aparelhosDaCompra(compra({ id: "vazia", pessoa_id: "p-a" })), []);
});

Deno.test("compras do vendedor da mais recente para a mais antiga e total do detalhe", () => {
  const lista = comprasDoVendedor(compras, "p-a");
  assertEquals(lista.map((c) => c.id), ["c2", "c1"]);
  assertEquals(totalPago(lista), 1450.3);
});

Deno.test("filtro por empresa: matriz vê a matriz e as sem empresa; filial só a filial", () => {
  const pessoas = [pessoaA, pessoaB, pessoaC];
  const aplicar = (empresaId: string | null, isFilial: boolean) => {
    const f = filtroEmpresaCompras(empresaId, isFilial);
    const ps = pessoas.filter((p) => compraPassaNoFiltroEmpresa(p.empresa_id, f));
    const cs = compras.filter((c) => compraPassaNoFiltroEmpresa((c as { empresa_id?: string | null }).empresa_id, f));
    return resumirVendedores(ps, cs);
  };

  const matriz = aplicar("matriz", false);
  assertEquals(matriz.map((r) => r.pessoa.id), ["p-a", "p-b"]);
  assertEquals(matriz[0].quantidadeCompras, 2); // c1 (matriz) + c2 (sem empresa)
  assertEquals(matriz[0].valorTotal, 1450.3);

  const filial = aplicar("filial-1", true);
  assertEquals(filial.map((r) => r.pessoa.id), ["p-c"]);
  assertEquals(filial[0].quantidadeCompras, 1);
  assertEquals(filial[0].valorTotal, 200);

  // A filial nunca soma compra da matriz nem a sem empresa.
  const filialComPessoaDaMatriz = resumirVendedores([pessoaA], compras.filter((c) =>
    compraPassaNoFiltroEmpresa((c as { empresa_id?: string | null }).empresa_id, filtroEmpresaCompras("filial-1", true))));
  assertEquals(filialComPessoaDaMatriz[0].semCompras, true);
});

Deno.test("ativo nulo conta como ativo; abas Ativos / Sem compras / Inativos", () => {
  assert(vendedorAtivo({ ativo: null }));
  assert(vendedorAtivo({ ativo: true }));
  assert(!vendedorAtivo({ ativo: false }));
  const r = resumirVendedores([pessoaA, pessoaB, pessoaC, { id: "p-d", nome: "D", ativo: null }], compras);
  assertEquals(filtrarResumos(r, "ativos").map((x) => x.pessoa.id), ["p-a", "p-b", "p-d"]);
  assertEquals(filtrarResumos(r, "sem_compras").map((x) => x.pessoa.id), ["p-b", "p-d"]);
  // Inativo com compra não aparece em "Sem compras" nem em "Ativos".
  assertEquals(filtrarResumos(r, "inativos").map((x) => x.pessoa.id), ["p-c"]);
  assertEquals(contarPorFiltro(r), { ativos: 3, sem_compras: 2, inativos: 1 });
});

Deno.test("vendedor com compras nunca pode ser excluído; só inativado (compras ficam)", () => {
  const comCompras = acoesDoVendedor({ ativo: true }, 3);
  assertEquals(comCompras.podeExcluir, false);
  assertEquals(comCompras.podeInativar, true);
  assertEquals(comCompras.podeReativar, false);
  assert(comCompras.avisoInativar.includes("3 compras registradas continuam"));
  assert(acoesDoVendedor({ ativo: true }, 1).avisoInativar.includes("A compra registrada continua"));

  // Nem sem compras há exclusão definitiva: o app só inativa.
  assertEquals(acoesDoVendedor({ ativo: true }, 0).podeExcluir, false);

  const inativo = acoesDoVendedor({ ativo: false }, 2);
  assertEquals(inativo.podeInativar, false);
  assertEquals(inativo.podeReativar, true);
  assertEquals(inativo.podeExcluir, false);
});
