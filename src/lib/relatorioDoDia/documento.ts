/**
 * Conteúdo do Relatório do dia já em texto, no idioma e na moeda da conta. A tela,
 * o PDF e a impressão desenham este mesmo objeto: o que se vê é o que sai no papel.
 */
import type { RelatorioDoDia } from "@/hooks/useRelatorioDoDia";
import { GRUPOS_FIXOS, type ItemConferir, type VendaDoDia } from "./regras";

export type Traduzir = (chave: string, valores?: Record<string, string | number>) => string;

export interface FormatosDocumento {
  moeda: (valor: number) => string;
  /** Dia de calendário "AAAA-MM-DD". */
  data: (dia: string) => string;
  hora: (instante: string) => string;
  dataHora: (instante: string) => string;
}

export interface LinhaLista {
  hora?: string;
  descricao: string;
  forma?: string;
  quem?: string;
  valor: string;
}

export interface CaixaDoc {
  titulo: string;
  linhas: { rotulo: string; valor: string }[];
  esperado: { rotulo: string; valor: string };
  fechamento: { rotulo: string; valor: string }[];
  notas: string[];
}

export type Secao =
  | { id: "porForma"; tipo: "quadro"; titulo: string; colunas: string[]; linhas: string[][]; total: string[] }
  | { id: "caixa"; tipo: "caixa"; titulo: string; caixas: CaixaDoc[]; vazio: string }
  | { id: string; tipo: "lista"; titulo: string; linhas: LinhaLista[]; total: string; nota?: string; vazio?: string };

export interface DocumentoRelatorio {
  titulo: string;
  loja: string;
  dia: string;
  gerado: string;
  cartoes: { id: string; rotulo: string; valor: string; ajuda: string }[];
  conferir: { titulo: string; vazio: string; itens: { codigo: string; nivel: ItemConferir["nivel"]; texto: string }[] };
  secoes: Secao[];
  colunas: Record<"hora" | "descricao" | "forma" | "quem" | "valor" | "total", string>;
  rodapeQuem: string;
}

const MAXIMO_DE_OS = 8;

export function montarDocumento(r: RelatorioDoDia, t: Traduzir, f: FormatosDocumento): DocumentoRelatorio {
  const nomeUsuario = (id: string | null) =>
    !id ? t("quem.ninguem") : r.nomePorUsuario[id] ?? (id === r.donoId ? t("quem.dono") : t("quem.outro"));
  const nomeFuncionario = (id: string | null) => (id && r.nomePorFuncionario[id]) || t("quem.ninguem");
  /** Os nomes do quadro por forma, para a lista e o quadro falarem igual. */
  const nomeDaForma = (chave: string, nome: string = r.nomesForma[chave] ?? chave) =>
    GRUPOS_FIXOS.some((g) => g === chave) ? t(`formas.${chave}`) : nome;
  const soma = (lista: readonly { valor: number }[]) => f.moeda(lista.reduce((s, i) => s + i.valor, 0));

  const linhaVenda = (v: VendaDoDia): LinhaLista => {
    // Uma forma só: o valor já está na coluna ao lado.
    const partes = [
      ...v.formas.map((p) => ({ nome: nomeDaForma(p.chave, p.nome), valor: p.valor })),
      ...(v.troca > 0 ? [{ nome: t("formas.troca"), valor: v.troca }] : []),
    ];
    return {
      hora: v.data ? f.hora(v.data) : "",
      descricao: v.itens.map((i) => `${i.quantidade > 1 ? `${i.quantidade}x ` : ""}${i.nome || t("item")}`).join(", "),
      forma: partes.length > 1 ? partes.map((p) => `${p.nome} ${f.moeda(p.valor)}`).join(" + ") : partes[0]?.nome ?? "",
      quem: nomeFuncionario(v.funcionarioId),
      valor: f.moeda(v.valor),
    };
  };

  const { totais } = r;
  const formasUsadas = r.porForma.filter((l) => l.grupo !== "a_receber" || l.total !== 0);

  const secoes: Secao[] = [
    {
      id: "porForma",
      tipo: "quadro",
      titulo: t("secoes.porForma"),
      colunas: [t("colunas.forma"), t("colunas.vendas"), t("colunas.os"), t("colunas.total")],
      linhas: [
        ...formasUsadas.map((l) => [l.grupo ? t(`formas.${l.grupo}`) : l.nome, f.moeda(l.vendas), f.moeda(l.os), f.moeda(l.total)]),
        ...(totais.trocas > 0 ? [[t("formas.troca"), f.moeda(totais.trocas), f.moeda(0), f.moeda(totais.trocas)]] : []),
      ],
      total: [t("colunas.total"), f.moeda(totais.vendido), f.moeda(totais.recebidoOS), f.moeda(totais.total)],
    },
    {
      id: "caixa",
      tipo: "caixa",
      titulo: t("secoes.caixa"),
      vazio: t("vazio.caixa"),
      caixas: r.caixas.map((c) => ({
        titulo: t(c.aberto ? "caixa.aberto" : "caixa.fechado", {
          abertura: f.dataHora(c.abertura),
          fechamento: c.fechamento ? f.dataHora(c.fechamento) : "",
          quem: nomeUsuario(c.aberturaPor),
        }),
        linhas: [
          { rotulo: t("caixa.saldoInicial"), valor: f.moeda(c.saldoInicial) },
          { rotulo: `+ ${t("caixa.dinheiro")}`, valor: f.moeda(c.dinheiro) },
          { rotulo: `+ ${t("caixa.suprimentos")}`, valor: f.moeda(c.suprimentos) },
          { rotulo: `- ${t("caixa.sangrias")}`, valor: f.moeda(c.sangrias) },
          ...(c.devolucoes > 0 ? [{ rotulo: `- ${t("caixa.devolucoes")}`, valor: f.moeda(c.devolucoes) }] : []),
        ],
        esperado: { rotulo: t(c.aberto ? "caixa.esperadoAgora" : "caixa.esperado"), valor: f.moeda(c.esperado) },
        fechamento: c.contado === null ? [] : [
          { rotulo: t("caixa.contado"), valor: f.moeda(c.contado) },
          { rotulo: t("caixa.diferenca"), valor: f.moeda(c.diferenca ?? 0) },
        ],
        notas: [
          ...(c.desdeOutroDia ? [t("caixa.desdeOutroDia")] : []),
          ...(r.caixaDeTodasAsLojas ? [t("caixa.todasAsLojas")] : []),
        ],
      })),
    },
    { id: "vendas", tipo: "lista", titulo: t("secoes.vendas"), linhas: r.vendas.map(linhaVenda), total: f.moeda(totais.vendasPdv), vazio: t("vazio.vendas") },
  ];

  const listas: (Extract<Secao, { tipo: "lista" }>)[] = [
    { id: "avulsas", tipo: "lista", titulo: t("secoes.avulsas"), linhas: r.avulsas.map(linhaVenda), total: f.moeda(totais.avulsas) },
    {
      id: "os",
      tipo: "lista",
      titulo: t("secoes.os"),
      linhas: r.os.map((o) => ({
        descricao: [t(`os.${o.parte}`, { numero: o.numeroOs }), o.cliente].filter(Boolean).join(" - "),
        forma: nomeDaForma(o.forma),
        quem: nomeFuncionario(o.funcionarioId),
        valor: f.moeda(o.valor),
      })),
      total: f.moeda(totais.recebidoOS),
      vazio: t("vazio.os"),
    },
    {
      id: "movimentacoes",
      tipo: "lista",
      titulo: t("secoes.movimentacoes"),
      linhas: r.movimentacoes.map((m) => ({
        hora: f.hora(m.created_at),
        descricao: [t(m.tipo === "sangria" ? "tipos.sangria" : "tipos.suprimento"), m.motivo].filter(Boolean).join(": "),
        quem: nomeUsuario(m.user_id),
        valor: f.moeda(m.tipo === "sangria" ? -Number(m.valor) : Number(m.valor)),
      })),
      total: soma(r.movimentacoes.map((m) => ({ valor: m.tipo === "sangria" ? -Number(m.valor) : Number(m.valor) }))),
    },
    {
      id: "lancamentos",
      tipo: "lista",
      titulo: t("secoes.lancamentos"),
      nota: t("notas.lancamentos"),
      linhas: r.lancamentos.map((l) => ({
        descricao: [t(`tipos.${l.tipo}`), l.descricao].filter(Boolean).join(": "),
        quem: nomeUsuario(l.criadoPor),
        valor: f.moeda(l.tipo === "saida" ? -l.valor : l.valor),
      })),
      total: soma(r.lancamentos.map((l) => ({ valor: l.tipo === "saida" ? -l.valor : l.valor }))),
    },
    {
      id: "outros",
      tipo: "lista",
      titulo: t("secoes.outros"),
      nota: t("notas.outros"),
      linhas: r.outrosRecebimentos.map((o) => ({
        descricao: o.descricao,
        forma: o.forma ? nomeDaForma(o.forma) : t("quem.ninguem"),
        valor: f.moeda(o.valor),
      })),
      total: soma(r.outrosRecebimentos),
    },
    {
      id: "servicos",
      tipo: "lista",
      titulo: t("secoes.servicos"),
      nota: t("notas.servicos"),
      linhas: r.servicosAvulsos.map((s) => ({ hora: f.hora(s.data), descricao: s.nome, quem: nomeFuncionario(s.funcionarioId), valor: f.moeda(s.valor) })),
      total: soma(r.servicosAvulsos),
    },
  ];
  // Seção sem nada só aparece quando a ausência é informação (vendas e OS).
  secoes.push(...listas.filter((s) => s.linhas.length > 0 || s.vazio));

  const textoConferir = (i: ItemConferir) => {
    if (i.codigo === "diferencaCaixa") {
      return t((i.valor ?? 0) > 0 ? "conferir.diferencaSobra" : "conferir.diferencaFalta", { valor: f.moeda(Math.abs(i.valor ?? 0)) });
    }
    const os = i.os.length > MAXIMO_DE_OS ? `${i.os.slice(0, MAXIMO_DE_OS).join(", ")}...` : i.os.join(", ");
    return t(`conferir.${i.codigo}`, { count: i.quantidade, valor: f.moeda(i.valor ?? 0), os });
  };

  const quando = f.dataHora(r.geradoEm);
  return {
    titulo: t("titulo"),
    loja: [r.config?.nome_loja, r.nomeFilial].filter((n, i, todos) => n && todos.indexOf(n) === i).join(" - "),
    dia: t("cabecalho.dia", { dia: f.data(r.dia) }),
    gerado: r.geradoPor ? t("cabecalho.gerado", { nome: r.geradoPor, quando }) : t("cabecalho.geradoSemNome", { quando }),
    cartoes: [
      { id: "total", rotulo: t("totais.total"), valor: f.moeda(totais.total), ajuda: t("totais.totalAjuda") },
      { id: "vendido", rotulo: t("totais.vendido"), valor: f.moeda(totais.vendido), ajuda: t("totais.vendidoAjuda", { pdv: f.moeda(totais.vendasPdv), avulsas: f.moeda(totais.avulsas) }) },
      { id: "os", rotulo: t("totais.os"), valor: f.moeda(totais.recebidoOS), ajuda: t("totais.osAjuda", { count: r.os.length }) },
      ...(totais.aReceber > 0 ? [{ id: "aReceber", rotulo: t("totais.aReceber"), valor: f.moeda(totais.aReceber), ajuda: t("totais.aReceberAjuda") }] : []),
    ],
    conferir: {
      titulo: t("secoes.conferir"),
      vazio: t("vazio.conferir"),
      itens: r.conferir.map((i) => ({ codigo: i.codigo, nivel: i.nivel, texto: textoConferir(i) })),
    },
    secoes,
    colunas: {
      hora: t("colunas.hora"),
      descricao: t("colunas.descricao"),
      forma: t("colunas.forma"),
      quem: t("colunas.quem"),
      valor: t("colunas.valor"),
      total: t("colunas.total"),
    },
    rodapeQuem: t("notas.quem"),
  };
}

export type ColunaLista = "hora" | "descricao" | "forma" | "quem" | "valor";

/** Colunas que têm algo a mostrar nesta lista. */
export function colunasDaLista(linhas: readonly LinhaLista[]): ColunaLista[] {
  return (["hora", "descricao", "forma", "quem", "valor"] as const).filter((c) => c === "descricao" || c === "valor" || linhas.some((l) => l[c] !== undefined));
}
