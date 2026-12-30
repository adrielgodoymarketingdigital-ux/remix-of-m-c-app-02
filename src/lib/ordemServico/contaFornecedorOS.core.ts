import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Conta A PAGAR do fornecedor de um serviço da OS (peça ou serviço terceirizado):
 * regra única da OS completa (criar/editar) e da OS Simplificada (criar).
 *
 * - A conta nasce só ao SALVAR a OS, com os_numero e no usuário dono da loja. O
 *   id dela fica na linha do serviço (peca_conta_id): é por ele que a edição
 *   acha a conta. OS antiga, sem o id: nome exato (o de agora ou o de antes).
 * - A data da conta a pagar é a coluna `data` (nunca data_vencimento).
 * - Conta paga: nada muda e nenhuma outra é criada. Paga em parte: só a data.
 * - Conta aberta: só vai o que MUDOU nesta edição da OS. Assim, corrigir a conta
 *   no menu Contas não é desfeito ao salvar a OS por outro motivo.
 * - Conta solta (o antigo botão "Novo" criava sem os_numero): ligada à OS só
 *   quando não há dúvida nenhuma (acharContaSolta). Na dúvida, cria a nova.
 *
 * Em dois passos: preparar (só leitura, antes de gravar a OS, para o id ir na
 * linha) e gravar (depois que a OS foi salva). OS que não salvou = nenhuma conta.
 */

export type ClienteContasFornecedor = Pick<SupabaseClient, "from">;

/** O que a regra lê da linha de serviço (formulário ou avarias.servicos_realizados). */
export interface LinhaServicoFornecedor {
  id?: string;
  nome: string;
  custo?: number | null;
  peca_valor?: number | null;
  peca_nome?: string | null;
  peca_fornecedor_id?: string | null;
  peca_fornecedor_nome?: string | null;
  peca_status_pagamento?: string | null;
  peca_data_pagamento?: string | null;
  peca_conta_id?: string | null;
  linha_id?: string;
  linha_os?: { linha_id?: string };
}

interface ContaPagar {
  id: string;
  nome: string;
  valor: number | string;
  status: string | null;
  valor_pago: number | string | null;
  fornecedor_id: string | null;
  empresa_id: string | null;
  created_at: string | null;
}

/** Colunas da conta que a OS define. */
export interface CamposContaFornecedor {
  nome: string;
  valor: number;
  data: string;
  fornecedor_id: string | null;
  descricao: string;
}

export type AcaoContaFornecedor =
  | { tipo: "nenhuma" }
  | { tipo: "criar"; contaId: string; campos: CamposContaFornecedor }
  | { tipo: "atualizar"; contaId: string; campos: Partial<CamposContaFornecedor> }
  | { tipo: "vincular"; contaId: string; campos: Partial<CamposContaFornecedor>; empresaIdAtual: string | null; seFalhar: CamposContaFornecedor };

export interface PlanoContasFornecedor {
  acoes: AcaoContaFornecedor[];
  /** Id da conta de cada linha (mesma ordem das linhas), para gravar em peca_conta_id. */
  contaIdPorLinha: Array<string | undefined>;
  /** Motivos de não ter ligado uma conta solta (só console de desenvolvimento). */
  avisos: string[];
  erro?: string;
}

export interface DestinoContas {
  numeroOS: string;
  /** Dono da loja (effectiveUserId), nunca o funcionário logado. */
  userId: string;
  empresaId: string | null;
}

const COLUNAS = "id, nome, valor, status, valor_pago, fornecedor_id, empresa_id, created_at";
const PREFIXO = "Peça: ";
const UM_DIA = 24 * 60 * 60 * 1000;

const mensagemDe = (e: unknown): string =>
  e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);

const valorDaLinha = (l: LinhaServicoFornecedor): number => Number(l.peca_valor ?? l.custo ?? 0) || 0;
const nomePeca = (l: LinhaServicoFornecedor): string => l.peca_nome || l.nome;
const nomeSolto = (l: LinhaServicoFornecedor): string =>
  `${PREFIXO}${nomePeca(l)}${l.peca_fornecedor_nome ? ` - ${l.peca_fornecedor_nome}` : ""}`;
const mesmoValor = (a: unknown, b: unknown): boolean => Math.abs(Number(a) - Number(b)) < 0.005;
const chave = (l: LinhaServicoFornecedor): string => l.linha_os?.linha_id || l.linha_id || l.id || "";

/** Linha que gera conta: "A Pagar" com valor maior que zero (a regra de sempre). */
export function linhaGeraConta(l: LinhaServicoFornecedor): boolean {
  return l.peca_status_pagamento === "a_pagar" && valorDaLinha(l) > 0;
}

export function nomeContaFornecedor(l: LinhaServicoFornecedor, numeroOS: string): string {
  return `${nomeSolto(l)} (OS ${numeroOS})`;
}

export function camposDaLinha(l: LinhaServicoFornecedor, numeroOS: string, hoje: string): CamposContaFornecedor {
  return {
    nome: nomeContaFornecedor(l, numeroOS),
    valor: valorDaLinha(l),
    data: l.peca_data_pagamento || hoje,
    fornecedor_id: l.peca_fornecedor_id || null,
    descricao: `Peça "${nomePeca(l)}" utilizada no serviço "${l.nome}" - OS ${numeroOS}`,
  };
}

const estaPaga = (c: ContaPagar): boolean => c.status !== null && c.status !== "pendente";
const pagaEmParte = (c: ContaPagar): boolean => !estaPaga(c) && Number(c.valor_pago ?? 0) > 0;

/** O que mandar para uma conta que já existe (vazio = não mexer). */
export function camposParaAtualizar(
  conta: ContaPagar,
  agora: LinhaServicoFornecedor,
  antes: LinhaServicoFornecedor | undefined,
  numeroOS: string,
  hoje: string,
): Partial<CamposContaFornecedor> {
  if (estaPaga(conta)) return {};
  const novos = camposDaLinha(agora, numeroOS, hoje);
  // Antes desta edição a linha não gerava conta: não há com o que comparar, vai tudo.
  const velhos = antes && linhaGeraConta(antes) ? camposDaLinha(antes, numeroOS, hoje) : null;
  const mudou: Partial<CamposContaFornecedor> = {};
  // Sem data na linha, a data da conta fica como está (não vira "hoje").
  if (agora.peca_data_pagamento && novos.data !== velhos?.data) mudou.data = novos.data;
  if (pagaEmParte(conta)) return mudou;
  if (novos.nome !== velhos?.nome) mudou.nome = novos.nome;
  if (!velhos || !mesmoValor(novos.valor, velhos.valor)) mudou.valor = novos.valor;
  if (novos.fornecedor_id !== velhos?.fornecedor_id) mudou.fornecedor_id = novos.fornecedor_id;
  if (novos.descricao !== velhos?.descricao) mudou.descricao = novos.descricao;
  return mudou;
}

/** OS nova: uma conta para cada linha "A Pagar". Não consulta o banco. */
export function prepararContasNovaOS(
  linhas: LinhaServicoFornecedor[],
  novoId: () => string,
): Array<string | undefined> {
  return linhas.map((l) => (linhaGeraConta(l) ? novoId() : undefined));
}

/** Plano da OS nova, montado depois que ela tem número. */
export function planoContasNovaOS(
  linhas: LinhaServicoFornecedor[],
  contaIdPorLinha: Array<string | undefined>,
  numeroOS: string,
  hoje: string,
): PlanoContasFornecedor {
  return {
    contaIdPorLinha,
    avisos: [],
    acoes: linhas.map((l, i): AcaoContaFornecedor => {
      const contaId = contaIdPorLinha[i];
      return contaId ? { tipo: "criar", contaId, campos: camposDaLinha(l, numeroOS, hoje) } : { tipo: "nenhuma" };
    }),
  };
}

type ResultadoContaSolta = { conta: ContaPagar } | { motivo: string | null };

/**
 * Conta solta desta linha. TODAS as condições: exatamente uma conta a pagar, em
 * aberto, sem os_numero, com o mesmo nome, fornecedor e valor, criada até 24 h
 * antes da OS. E nenhuma outra OS do período com o mesmo serviço: a conta podia
 * ser dela. Qualquer dúvida ou erro de leitura = não liga.
 */
async function acharContaSolta(
  cliente: ClienteContasFornecedor,
  linha: LinhaServicoFornecedor,
  p: { osId: string; numeroOS: string; userId: string; empresaId: string | null; osCriadaEm: string | null },
): Promise<ResultadoContaSolta> {
  // Hora em que a OS foi salva. ordens_servico.created_at é a "data de entrada"
  // do formulário (nasce antes do serviço e pode ser mudada), então vale a da
  // conta a receber criada junto com a OS; sem ela, a data de entrada.
  const { data: receber, error: erroReceber } = await cliente
    .from("contas")
    .select("created_at")
    .eq("user_id", p.userId)
    .eq("os_numero", p.numeroOS)
    .eq("tipo", "receber");
  if (erroReceber) return { motivo: `não foi possível ler a hora da OS (${mensagemDe(erroReceber)})` };
  const horas = ((receber ?? []) as Array<{ created_at: string | null }>)
    .map((c) => Date.parse(c.created_at ?? ""))
    .filter(Number.isFinite);
  const salvaEm = horas.length > 0 ? Math.min(...horas) : Date.parse(p.osCriadaEm ?? "");
  if (!Number.isFinite(salvaEm)) return { motivo: "OS sem hora de criação" };

  const { data, error } = await cliente
    .from("contas")
    .select(COLUNAS)
    .eq("user_id", p.userId)
    .eq("tipo", "pagar")
    .eq("status", "pendente")
    .is("os_numero", null)
    .eq("nome", nomeSolto(linha))
    .gte("created_at", new Date(salvaEm - UM_DIA).toISOString())
    .lte("created_at", new Date(salvaEm).toISOString());
  if (error) return { motivo: `não foi possível ler as contas soltas (${mensagemDe(error)})` };
  const candidatas = ((data ?? []) as ContaPagar[]).filter(
    (c) =>
      !pagaEmParte(c) &&
      mesmoValor(c.valor, valorDaLinha(linha)) &&
      (c.fornecedor_id ?? null) === (linha.peca_fornecedor_id || null) &&
      (!c.empresa_id || !p.empresaId || c.empresa_id === p.empresaId),
  );
  if (candidatas.length === 0) return { motivo: "nenhuma conta solta igual a esta" };
  if (candidatas.length > 1) return { motivo: `${candidatas.length} contas soltas iguais` };

  // Outra OS do mesmo período com o mesmo serviço e sem conta própria.
  const criada = Date.parse(candidatas[0].created_at ?? "");
  const { data: outras, error: erroOutras } = await cliente
    .from("ordens_servico")
    .select("id, servicos:avarias->servicos_realizados")
    .eq("user_id", p.userId)
    .neq("id", p.osId)
    .contains("avarias", { servicos_realizados: [{ nome: linha.nome }] })
    .gte("created_at", new Date(criada - 2 * UM_DIA).toISOString())
    .lte("created_at", new Date(criada + UM_DIA).toISOString());
  if (erroOutras) return { motivo: `não foi possível conferir outras OS (${mensagemDe(erroOutras)})` };
  const disputa = ((outras ?? []) as unknown as Array<{ servicos: LinhaServicoFornecedor[] | null }>).some((os) =>
    (os.servicos ?? []).some((s) => s?.nome === linha.nome && !linhaGeraConta(s)),
  );
  if (disputa) return { motivo: "outra OS do período tem o mesmo serviço" };
  return { conta: candidatas[0] };
}

export interface ParametrosEdicaoContas extends DestinoContas {
  osId: string;
  osCriadaEm: string | null;
  /** Linhas que serão gravadas. */
  linhas: LinhaServicoFornecedor[];
  /** Linhas da OS no banco antes desta edição. */
  linhasAntes: LinhaServicoFornecedor[];
  hoje: string;
  novoId: () => string;
}

/** Edição da OS: decide o que fazer com a conta de cada linha. Só leitura. */
export async function prepararContasEdicaoOS(
  cliente: ClienteContasFornecedor,
  p: ParametrosEdicaoContas,
): Promise<PlanoContasFornecedor> {
  const contaIdPorLinha = p.linhas.map((l) => l.peca_conta_id || undefined);
  const plano: PlanoContasFornecedor = { acoes: p.linhas.map(() => ({ tipo: "nenhuma" })), contaIdPorLinha, avisos: [] };
  if (!p.linhas.some(linhaGeraConta)) return plano;

  const { data, error } = await cliente
    .from("contas")
    .select(COLUNAS)
    .eq("user_id", p.userId)
    .eq("os_numero", p.numeroOS)
    .eq("tipo", "pagar")
    .order("created_at", { ascending: true });
  // Sem saber o que já existe não dá para criar sem risco de duplicar.
  if (error) return { ...plano, erro: mensagemDe(error) };
  const contas = ((data ?? []) as ContaPagar[]).filter((c) => c.nome.startsWith(PREFIXO));

  const usadas = new Set<string>();
  const contaDaLinha: Array<ContaPagar | undefined> = p.linhas.map(() => undefined);
  const antes = p.linhas.map((l) => p.linhasAntes.find((a) => chave(a) !== "" && chave(a) === chave(l)));
  // Cada critério passa por todas as linhas antes do próximo: quem casa pelo id
  // tem preferência sobre quem casa só pelo nome.
  const casar = (criterio: (i: number, c: ContaPagar) => boolean) => {
    p.linhas.forEach((l, i) => {
      if (!linhaGeraConta(l) || contaDaLinha[i]) return;
      const achada = contas.find((c) => !usadas.has(c.id) && criterio(i, c));
      if (!achada) return;
      contaDaLinha[i] = achada;
      usadas.add(achada.id);
    });
  };
  casar((i, c) => c.id === p.linhas[i].peca_conta_id);
  casar((i, c) => c.nome === nomeContaFornecedor(p.linhas[i], p.numeroOS));
  // Peça ou fornecedor trocado nesta edição: a conta ainda tem o nome de antes.
  casar((i, c) => {
    const a = antes[i];
    return !!a && linhaGeraConta(a) && c.nome === nomeContaFornecedor(a, p.numeroOS);
  });

  for (let i = 0; i < p.linhas.length; i++) {
    const linha = p.linhas[i];
    if (!linhaGeraConta(linha)) continue;
    const conta = contaDaLinha[i];
    if (conta) {
      contaIdPorLinha[i] = conta.id;
      const campos = camposParaAtualizar(conta, linha, antes[i], p.numeroOS, p.hoje);
      if (Object.keys(campos).length > 0) plano.acoes[i] = { tipo: "atualizar", contaId: conta.id, campos };
      continue;
    }

    const campos = camposDaLinha(linha, p.numeroOS, p.hoje);
    const anterior = antes[i];
    // Conta solta só existe para linha que ainda não tinha conta pela OS.
    if (!linha.peca_conta_id && !(anterior && linhaGeraConta(anterior))) {
      const solta = await acharContaSolta(cliente, linha, p);
      if ("conta" in solta && !usadas.has(solta.conta.id)) {
        usadas.add(solta.conta.id);
        contaIdPorLinha[i] = solta.conta.id;
        plano.acoes[i] = {
          tipo: "vincular",
          contaId: solta.conta.id,
          campos: camposParaAtualizar(solta.conta, linha, undefined, p.numeroOS, p.hoje),
          empresaIdAtual: solta.conta.empresa_id,
          seFalhar: campos,
        };
        continue;
      }
      plano.avisos.push(
        `OS ${p.numeroOS}, "${linha.nome}": conta solta não vinculada (${"motivo" in solta ? solta.motivo : "já usada por outra linha"}); criando conta nova.`,
      );
    }
    const contaId = p.novoId();
    contaIdPorLinha[i] = contaId;
    plano.acoes[i] = { tipo: "criar", contaId, campos };
  }
  return plano;
}

/** Grava o plano. Chamar só depois que a OS foi salva. Devolve os erros. */
export async function gravarContasFornecedor(
  cliente: ClienteContasFornecedor,
  plano: PlanoContasFornecedor,
  d: DestinoContas,
): Promise<string[]> {
  const erros: string[] = plano.erro ? [plano.erro] : [];
  const inserir = async (campos: CamposContaFornecedor, id?: string) => {
    const { error } = await cliente.from("contas").insert({
      ...(id ? { id } : {}),
      ...campos,
      tipo: "pagar",
      status: "pendente",
      recorrente: false,
      categoria: "Fornecedores",
      os_numero: d.numeroOS,
      user_id: d.userId,
      empresa_id: d.empresaId,
    });
    if (error) erros.push(mensagemDe(error));
  };

  for (const acao of plano.acoes) {
    if (acao.tipo === "criar") {
      await inserir(acao.campos, acao.contaId);
    } else if (acao.tipo === "atualizar") {
      // Só conta em aberto: se foi paga entre a leitura e agora, não muda.
      const { error } = await cliente
        .from("contas")
        .update(acao.campos)
        .eq("id", acao.contaId)
        .eq("user_id", d.userId)
        .eq("status", "pendente");
      if (error) erros.push(mensagemDe(error));
    } else if (acao.tipo === "vincular") {
      // Confere de novo na gravação: ainda solta e em aberto.
      const { data, error } = await cliente
        .from("contas")
        .update({ ...acao.campos, os_numero: d.numeroOS, empresa_id: acao.empresaIdAtual ?? d.empresaId })
        .eq("id", acao.contaId)
        .eq("user_id", d.userId)
        .eq("status", "pendente")
        .is("os_numero", null)
        .select("id");
      if (error) erros.push(mensagemDe(error));
      // Outra OS ligou antes: esta fica com a própria conta (achada depois pelo nome).
      else if (!data || data.length === 0) await inserir(acao.seFalhar);
    }
  }
  return erros;
}
