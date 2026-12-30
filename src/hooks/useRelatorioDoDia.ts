import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ConfiguracaoLoja } from "@/types/configuracao-loja";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { useCaixa } from "@/hooks/useCaixa";
import { buscarConfiguracaoLojaPorEmpresa } from "@/hooks/useConfiguracaoLoja";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useNomesFormaPagamento } from "@/hooks/useNomesFormaPagamento";
import { useIdentidadeLeitura } from "@/hooks/useResolvedUserId";
import { COLUNAS_VENDAS_CAIXA } from "@/lib/caixa/vendasDoCaixa";
import { dataBrasiliaISO, limitesDiaBrasilia } from "@/lib/dataBrasilia";
import { consultarComSegundaFormaOS } from "@/lib/ordemServico/colunasPagamentoDuploOS";
import { isContaOSQuitada, mapaStatusContaPorOS } from "@/lib/ordemServico/quitarContaReceberDaOS";
import {
  itensConferir,
  montarAvulsas,
  montarCaixa,
  montarVendas,
  recebimentosDeOS,
  resumirPorForma,
  totalizar,
  type CaixaDoDia,
  type CaixaLido,
  type ItemConferir,
  type LinhaOS,
  type LinhaResumoForma,
  type LinhaVendaDoDia,
  type MovimentacaoLida,
  type NomesFormas,
  type OSAberta,
  type RecebimentoOS,
  type TotaisCaixaAberto,
  type TotaisDoDia,
  type VendaDoDia,
} from "@/lib/relatorioDoDia/regras";

export interface OutroRecebimento {
  id: string;
  descricao: string;
  forma: string | null;
  valor: number;
}

export interface LancamentoManual {
  id: string;
  tipo: "entrada" | "saida";
  descricao: string | null;
  valor: number;
  criadoPor: string | null;
}

export interface ServicoAvulsoDoDia {
  id: string;
  data: string;
  nome: string;
  valor: number;
  funcionarioId: string | null;
}

export interface RelatorioDoDia {
  dia: string;
  geradoEm: string;
  geradoPor: string | null;
  config: ConfiguracaoLoja | null;
  nomeFilial: string | null;
  totais: TotaisDoDia;
  porForma: LinhaResumoForma[];
  vendas: VendaDoDia[];
  avulsas: VendaDoDia[];
  os: RecebimentoOS[];
  movimentacoes: MovimentacaoLida[];
  lancamentos: LancamentoManual[];
  outrosRecebimentos: OutroRecebimento[];
  servicosAvulsos: ServicoAvulsoDoDia[];
  caixas: CaixaDoDia[];
  /** O caixa é um só por dono: com filiais, ele soma todas as lojas. */
  caixaDeTodasAsLojas: boolean;
  conferir: ItemConferir[];
  /** loja_funcionarios.id → nome. */
  nomePorFuncionario: Record<string, string>;
  /** auth user id → nome (só da equipe). */
  nomePorUsuario: Record<string, string>;
  donoId: string;
  /** Nomes das formas de pagamento no idioma da tela. */
  nomesForma: NomesFormas;
}

interface Filtro {
  userId: string;
  empresaId: string | null;
  isFilial: boolean;
  dia: string;
}

/** Sem custo_unitario, de propósito: o relatório nunca pede custo ao banco. */
const COLUNAS_VENDA = `${COLUNAS_VENDAS_CAIXA}, id, data, grupo_venda, tipo, quantidade, parcela_numero, cancelada, funcionario_id, produtos(nome), pecas(nome), dispositivos(marca, modelo)` as const;
const COLUNAS_OS = "id, numero_os, total, forma_pagamento, avarias, created_at, data_caixa, data_saida, status, funcionario_id";
/** Status do serviço avulso que o Extrato conta como feito. */
const STATUS_AVULSO_FEITO = ["finalizado", "entregue", "garantia"];

/** Dados da resposta, ou o erro lançado: o relatório sai inteiro ou não sai. */
function ler<T>(r: { data: T | null; error: { message?: string | null } | null }): T {
  if (r.error) throw r.error;
  return r.data as T;
}

const lojaDaVisao = ({ empresaId, isFilial }: Filtro) =>
  !empresaId ? null : isFilial ? `empresa_id.eq.${empresaId}` : `empresa_id.eq.${empresaId},empresa_id.is.null`;

async function carregarVendas(f: Filtro): Promise<LinhaVendaDoDia[]> {
  const { inicioISO, fimISO } = limitesDiaBrasilia(f.dia);
  let q = supabase.from("vendas").select(COLUNAS_VENDA).eq("user_id", f.userId).is("deleted_at", null)
    .gte("data", inicioISO).lte("data", fimISO).order("data");
  const loja = lojaDaVisao(f);
  if (loja) q = q.or(loja);
  return ler(await q);
}

async function carregarOS(f: Filtro) {
  const { inicioISO, fimISO } = limitesDiaBrasilia(f.dia);
  const loja = lojaDaVisao(f);

  const entregues = async () => ler(await consultarComSegundaFormaOS<LinhaOS>((extras) => {
    let q = supabase.from("ordens_servico").select(`${COLUNAS_OS}${extras}, clientes(nome)`)
      .eq("user_id", f.userId).eq("status", "entregue").is("deleted_at", null).eq("data_caixa", f.dia).order("numero_os");
    if (loja) q = q.or(loja);
    return q;
  })) ?? [];

  // data_saida é gravada como hora local sem fuso: o dia é o que está escrito nela.
  const semDataCaixa = async () => {
    let q = supabase.from("ordens_servico").select("numero_os")
      .eq("user_id", f.userId).eq("status", "entregue").is("deleted_at", null).is("data_caixa", null)
      .gte("data_saida", `${f.dia}T00:00:00Z`).lte("data_saida", `${f.dia}T23:59:59.999Z`);
    if (loja) q = q.or(loja);
    return ler(await q);
  };

  const abertasNoDia = async () => {
    // Colunas em string: o tipo inferido de um caminho jsonb estoura o limite do TypeScript.
    const colunas: string = "numero_os, status, data_caixa, pagamento:avarias->dados_pagamento";
    let q = supabase.from("ordens_servico").select(colunas)
      .eq("user_id", f.userId).is("deleted_at", null).gte("created_at", inicioISO).lte("created_at", fimISO);
    if (loja) q = q.or(loja);
    const linhas = ler(await q) as unknown as (Omit<OSAberta, "entrada"> & { pagamento: { entrada?: number | string | null } | null })[];
    return linhas.map(({ pagamento, ...o }): OSAberta => ({ ...o, entrada: Number(pagamento?.entrada) || 0 }));
  };

  const [lista, sem, abertas] = await Promise.all([entregues(), semDataCaixa(), abertasNoDia()]);
  const numeros = [...new Set(lista.map((o) => o.numero_os).filter((n): n is string => !!n))];
  const contas = numeros.length
    ? ler(await supabase.from("contas").select("os_numero, status").eq("user_id", f.userId).eq("tipo", "receber").in("os_numero", numeros))
    : [];
  return { entregues: lista, semDataCaixa: sem, abertasNoDia: abertas, statusConta: mapaStatusContaPorOS(contas) };
}

/** Caixas abertos neste dia, ou que ainda estavam abertos nele. */
async function carregarCaixas(f: Filtro, totaisDoAberto: (id: string) => Promise<TotaisCaixaAberto | null>) {
  const { inicioISO, fimISO } = limitesDiaBrasilia(f.dia);
  const lidos: CaixaLido[] = ler(await supabase.from("caixas").select("*").eq("proprietario_id", f.userId)
    .lte("data_abertura", fimISO).or(`status.eq.aberto,data_fechamento.gte.${inicioISO}`).order("data_abertura"));

  const colunas = "id, caixa_id, user_id, tipo, valor, motivo, created_at";
  const [dosCaixas, doDia] = await Promise.all([
    lidos.length ? supabase.from("caixa_movimentacoes").select(colunas).in("caixa_id", lidos.map((c) => c.id)).then(ler) : [],
    // Também as do dia feitas num caixa que já tinha sido fechado antes.
    supabase.from("caixa_movimentacoes").select(`${colunas}, caixas!inner(id, proprietario_id, status, data_fechamento)`)
      .eq("caixas.proprietario_id", f.userId).gte("created_at", inicioISO).lte("created_at", fimISO).order("created_at").then(ler),
  ]);
  const caixas = await Promise.all(lidos.map(async (c) =>
    montarCaixa(c, dosCaixas, f.dia, c.status === "aberto" ? await totaisDoAberto(c.id) : null)));
  return { lidos, caixas, movimentacoes: doDia as MovimentacaoLida[], caixasDasMovimentacoes: doDia.map((m) => m.caixas) };
}

/** Contas a receber quitadas no dia (vendas a prazo, OS antigas, contas lançadas à mão). */
async function carregarOutrosRecebimentos(f: Filtro, osContadas: ReadonlySet<string>): Promise<OutroRecebimento[]> {
  const loja = lojaDaVisao(f);
  let pagamentos = supabase.from("pagamentos_contas")
    .select("id, valor, forma_pagamento, contas!inner(nome, tipo, status, os_numero)")
    .eq("user_id", f.userId).eq("data_pagamento", f.dia).eq("estornado", false).eq("contas.tipo", "receber").order("created_at");
  // Contas de antes do histórico de pagamentos: a baixa fica na própria conta.
  let antigas = supabase.from("contas").select("id, nome, valor, valor_pago, forma_pagamento, status, os_numero")
    .eq("user_id", f.userId).eq("tipo", "receber").eq("status", "recebido").eq("data_pagamento", f.dia).eq("usa_historico_pagamentos", false).order("created_at");
  if (loja) { pagamentos = pagamentos.or(loja); antigas = antigas.or(loja); }
  const [novos, velhas] = await Promise.all([pagamentos.then(ler), antigas.then(ler)]);

  // OS entregue hoje com a conta quitada: o valor já está em "Ordens de serviço".
  const jaNaOS = (c: { os_numero: string | null; status: string | null }) => !!c.os_numero && osContadas.has(c.os_numero) && isContaOSQuitada(c);
  return [
    ...novos.filter((p) => !jaNaOS(p.contas)).map((p) => ({ id: p.id, descricao: p.contas.nome, forma: p.forma_pagamento, valor: Number(p.valor) || 0 })),
    // Na conta de OS, valor_pago pode ser só a entrada.
    ...velhas.filter((c) => !jaNaOS(c)).map((c) => ({ id: c.id, descricao: c.nome, forma: c.forma_pagamento, valor: Number((!c.os_numero && c.valor_pago) || c.valor) || 0 })),
  ];
}

async function carregarLancamentos(f: Filtro): Promise<LancamentoManual[]> {
  // Retirada, aplicação e rendimento do dono (natureza preenchida) são privados dele: ficam só no Extrato.
  let q = supabase.from("extrato_lancamentos_manuais").select("id, tipo, valor, motivo, criado_por")
    .eq("user_id", f.userId).eq("data", f.dia).is("natureza", null).order("created_at");
  const loja = lojaDaVisao(f);
  if (loja) q = q.or(loja);
  return ler(await q).map((l) => ({ id: l.id, tipo: l.tipo === "saida" ? "saida" : "entrada", descricao: l.motivo, valor: Number(l.valor) || 0, criadoPor: l.criado_por }));
}

async function carregarServicosAvulsos(f: Filtro): Promise<ServicoAvulsoDoDia[]> {
  const { inicioISO, fimISO } = limitesDiaBrasilia(f.dia);
  let q = supabase.from("servicos_avulsos").select("id, nome, preco, funcionario_id, created_at")
    .eq("user_id", f.userId).in("status", STATUS_AVULSO_FEITO).gt("preco", 0).gte("created_at", inicioISO).lte("created_at", fimISO).order("created_at");
  const loja = lojaDaVisao(f);
  if (loja) q = q.or(loja);
  return ler(await q).map((s) => ({ id: s.id, data: s.created_at, nome: s.nome, valor: Number(s.preco) || 0, funcionarioId: s.funcionario_id }));
}

async function carregarAvulsas(f: Filtro) {
  const { inicioISO, fimISO } = limitesDiaBrasilia(f.dia);
  // vendas_avulsas não tem loja: aparece em todas, como em Relatórios e no Extrato.
  return ler(await supabase.from("vendas_avulsas").select("id, created_at, descricao, valor, forma_pagamento, funcionario_id")
    .eq("user_id", f.userId).is("deleted_at", null).gte("created_at", inicioISO).lte("created_at", fimISO).order("created_at"));
}

const nomeDaFilial = async (f: Filtro) =>
  f.isFilial && f.empresaId ? (await supabase.from("empresas").select("nome").eq("id", f.empresaId).maybeSingle()).data?.nome ?? null : null;

async function nomeDeQuemGera(equipe: { funcionario_user_id: string | null; nome: string }[]): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const daEquipe = equipe.find((p) => p.funcionario_user_id === user.id)?.nome;
  if (daEquipe) return daEquipe;
  const { data } = await supabase.from("profiles").select("nome").eq("user_id", user.id).maybeSingle();
  return data?.nome || user.email || null;
}

export function useRelatorioDoDia(dia: string) {
  const { userId, empresaId, isFilial, carregando } = useIdentidadeLeitura();
  const { carregando: carregandoPermissoes, isFuncionario } = useFuncionarioPermissoes();
  const { empresas } = useEmpresa();
  const { calcularTotaisDoCaixa } = useCaixa();
  const nomesForma = useNomesFormaPagamento();

  return useQuery({
    queryKey: ["relatorio-do-dia", userId, empresaId, isFilial, dia, nomesForma.curto.dinheiro],
    enabled: !!userId && !carregando && !carregandoPermissoes,
    // Números de caixa: sempre lidos na hora.
    staleTime: 0,
    gcTime: 0,
    queryFn: async (): Promise<RelatorioDoDia> => {
      const f: Filtro = { userId: userId!, empresaId, isFilial, dia };
      const nomes: NomesFormas = { ...nomesForma.curto, transferencia: nomesForma.transferencia, outro: nomesForma.naoInformada };
      const [linhas, linhasAvulsas, os, caixa, lancamentos, servicosAvulsos, equipe, config, nomeFilial] = await Promise.all([
        carregarVendas(f),
        carregarAvulsas(f),
        carregarOS(f),
        carregarCaixas(f, calcularTotaisDoCaixa),
        carregarLancamentos(f),
        carregarServicosAvulsos(f),
        supabase.from("loja_funcionarios").select("id, nome, funcionario_user_id").eq("loja_user_id", f.userId).then(ler),
        buscarConfiguracaoLojaPorEmpresa(empresaId),
        nomeDaFilial(f),
      ]);
      const recebimentos = recebimentosDeOS(os.entregues, os.statusConta, dia);
      const [outrosRecebimentos, geradoPor] = await Promise.all([
        carregarOutrosRecebimentos(f, new Set(recebimentos.map((r) => r.numeroOs))),
        nomeDeQuemGera(equipe),
      ]);

      const vendas = montarVendas(linhas.filter((l) => l.cancelada !== true), nomes);
      const avulsas = montarAvulsas(linhasAvulsas, nomes);
      return {
        dia,
        geradoEm: new Date().toISOString(),
        geradoPor,
        config,
        nomeFilial,
        totais: totalizar(vendas, avulsas, recebimentos),
        porForma: resumirPorForma([...vendas, ...avulsas], recebimentos, nomes),
        vendas,
        avulsas,
        os: recebimentos,
        movimentacoes: caixa.movimentacoes,
        lancamentos,
        outrosRecebimentos,
        servicosAvulsos,
        caixas: caixa.caixas,
        caixaDeTodasAsLojas: caixa.caixas.length > 0 && (isFilial || empresas.length > 0 || (isFuncionario && !!empresaId)),
        conferir: itensConferir({
          dia,
          hoje: dataBrasiliaISO(),
          vendas,
          avulsas,
          canceladas: linhas.filter((l) => l.cancelada === true),
          recebimentosOS: recebimentos,
          entregues: os.entregues,
          statusConta: os.statusConta,
          entreguesSemDataCaixa: os.semDataCaixa,
          abertasNoDia: os.abertasNoDia,
          caixas: caixa.caixas,
          caixasLidos: caixa.lidos,
          movimentacoes: caixa.movimentacoes,
          caixasDasMovimentacoes: caixa.caixasDasMovimentacoes,
          outrosRecebimentos,
          servicosAvulsos,
          temEquipe: equipe.length > 0,
        }),
        nomePorFuncionario: Object.fromEntries(equipe.map((p) => [p.id, p.nome])),
        nomePorUsuario: Object.fromEntries(equipe.filter((p) => p.funcionario_user_id).map((p) => [p.funcionario_user_id, p.nome])),
        donoId: f.userId,
        nomesForma: nomes,
      };
    },
  });
}
