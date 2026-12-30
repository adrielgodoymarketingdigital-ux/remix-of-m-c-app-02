// Novembro de 2026 de uma loja inventada, com todos os casos que o DRE mostra.
export function lojaExemplo(userId = "eu") {
  let n = 0;
  const dia = (d) => `2026-11-${String(d).padStart(2, "0")}T15:00:00.000Z`;
  const base = { user_id: userId, empresa_id: null, deleted_at: null };
  const produto = (id, nome, custo) => ({ id, nome, custo, preco: 0 });
  const capinha = produto("p-capinha", "Capinha iPhone 13 transparente", 9), pelicula = produto("p-pelicula", "Película 3D", 4), carregador = produto("p-carregador", "Carregador Turbo 30W", 28), cabo = produto("p-cabo", "Cabo USB-C", 0), fone = produto("p-fone", "Fone Bluetooth", 45);
  const venda = (item, d, quantidade, total, custo_unitario, extra = {}) => ({
    ...base, id: `venda-${String(++n).padStart(3, "0")}`, cancelada: false, tipo: "produto", dispositivo_id: null, produto_id: item?.id ?? null, peca_id: null,
    produtos: item, dispositivos: null, pecas: null, quantidade, total, custo_unitario, valor_desconto_manual: 0, valor_desconto_cupom: 0, forma_pagamento: "pix", recebido: true,
    parcela_numero: null, total_parcelas: null, grupo_venda: `g${n}`, segunda_forma_pagamento: null, valor_segunda_forma: null, observacoes: item?.nome ?? null, data: dia(d), data_recebimento: null, ...extra,
  });
  const aparelho = (id, marca, modelo, d, total, custo, extra) => venda(null, d, 1, total, custo, { tipo: "dispositivo", dispositivo_id: id, dispositivos: { marca, modelo, custo, preco: total }, ...extra });
  const prazo = (k, recebimento) => aparelho("d3", "Samsung", "Galaxy A54", 8, 500, 350, { forma_pagamento: "a_receber", total_parcelas: 3, parcela_numero: k, grupo_venda: "g-prazo", recebido: !!recebimento, data_recebimento: recebimento });
  const os = (numero, d, total, servicos, usados = [], extra = {}) => ({
    ...base, id: `os-${numero}`, numero_os: numero, status: "entregue", total, forma_pagamento: "pix", data_saida: dia(d), created_at: dia(d), servico_id: null, servico: null, segunda_forma_pagamento: null, valor_segunda_forma: null,
    avarias: { servicos_realizados: servicos, produtos_utilizados: usados, custos_adicionais: [], ...extra },
  });
  const usado = (id, nome, tipo, quantidade, preco_total, custo_unitario) => ({ id, nome, tipo, quantidade, preco_total, custo_unitario });
  const conta = (nome, categoria, valor, d, extra = {}) => ({ ...base, id: `conta-${String(++n).padStart(3, "0")}`, os_numero: null, tipo: "pagar", status: "pago", nome, descricao: "", categoria, valor, data: `2026-11-${String(d).padStart(2, "0")}`, data_pagamento: null, compra_estoque: false, ...extra });
  const taxa = (bandeira, valor, d) => conta(`Taxa ${bandeira}`, "Taxa de Cartão", valor, d, { descricao: `Taxa 3% da bandeira ${bandeira} sobre a venda` });
  return {
    vendas: [
      venda(capinha, 3, 4, 160, 9), venda(capinha, 14, 6, 240, 10, { valor_desconto_manual: 15 }), venda(pelicula, 4, 12, 300, 4), venda(carregador, 9, 3, 269.7, 28),
      venda(cabo, 6, 5, 175, 0), venda(cabo, 22, 2, 70, null), venda(fone, 18, 1, 149.9, null),
      aparelho("d1", "Apple", "iPhone 13 128GB", 5, 3200, 2550), aparelho("d2", "Apple", "iPhone 13 128GB", 19, 3100, 2600), prazo(1, dia(8)), prazo(2, null), prazo(3, null),
      venda(null, 11, 1, 320, 190, { peca_id: "pc-tela-g22", pecas: { nome: "Tela Moto G22 (peça)", custo: 190 }, observacoes: "Tela Moto G22 (peça)" }),
      venda(capinha, 12, 10, 400, 9, { cancelada: true }), venda(capinha, 16, 1, 50, 9, { observacoes: "Peça/Produto utilizado na OS 1043" }),
    ],
    ordens_servico: [
      os("1041", 7, 480, [{ nome: "Troca de tela", custo: 0 }], [usado("pc-tela-a32", "Tela Galaxy A32", "peca", 1, 300, 165)]),
      os("1042", 13, 160, [{ nome: "Limpeza interna", custo: 10 }]),
      os("1043", 16, 230, [{ nome: "Troca de bateria", custo: 0 }], [usado("pc-bat-11", "Bateria iPhone 11", "peca", 1, 130, 72), usado("p-capinha", "Capinha iPhone 13 transparente", "produto", 1, 50, 9)]),
      os("1044", 21, 145, [{ nome: "Troca de conector", custo: 15 }], [], { custos_adicionais: [{ id: "f1", tipo: "frete", descricao: "Motoboy", valor: 25, repassar_cliente: true }] }),
      { ...os("1045", 23, 999, []), status: "cancelado" },
    ],
    servicos: [],
    servicos_avulsos: [{ ...base, id: "sa1", nome: "Formatação", preco: 90, custo: 0, status: "entregue", created_at: dia(10) }],
    vendas_avulsas: [{ ...base, id: "va1", descricao: "Suporte veicular", valor: 45, created_at: dia(17) }, { ...base, id: "va2", descricao: "Suporte veicular", valor: 45, created_at: dia(24) }],
    contas: [
      conta("Aluguel", "Aluguel", 1200, 1), conta("Energia", "Energia", 310.45, 10), conta("Internet", "Internet", 119.9, 12), conta("Contador", null, 250, 15),
      conta("Compra de capinhas", "Fornecedor", 800, 20, { compra_estoque: true }), taxa("Visa", 48.3, 5), taxa("Mastercard", 62.1, 19), taxa("Visa", 8.09, 9),
      conta("Aluguel de bancada", "Outros", 200, 25, { tipo: "receber", status: "recebido" }),
    ],
  };
}
