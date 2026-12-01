import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useIdentidade } from "@/hooks/useResolvedUserId";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import {
  chaveDaLinha,
  chaveOcultacao,
  ehOpcaoManual,
  linhaOcultacao,
  montarConjuntoOcultos,
  ocultacoesOrfas,
  type ConjuntoOcultos,
  type EscopoCatalogo,
  type LinhaOcultacao,
  type NivelCatalogo,
} from "@/lib/ordemServico/catalogoOcultos";

export const CHAVE_CATALOGO_OCULTOS = "catalogo-dispositivos-ocultos";

/**
 * Tabela ausente (front publicado antes da migration): na primeira resposta
 * "tabela não existe", para de consultar até recarregar a página.
 */
let tabelaAusenteNaSessao = false;

export interface LinhaOcultaBanco extends LinhaOcultacao {
  id: string;
  empresa_id: string | null;
}

interface LeituraOcultos {
  linhas: LinhaOcultaBanco[];
  tabelaDisponivel: boolean;
  falhou: boolean;
}

const LEITURA_VAZIA: LeituraOcultos = { linhas: [], tabelaDisponivel: true, falhou: false };

interface ErroPostgrest {
  code?: string | null;
  message?: string | null;
}

/** PGRST205 / 42P01, ou a mensagem de "schema cache" com o nome da tabela. */
export function ehTabelaOcultosAusente(erro: ErroPostgrest | null | undefined): boolean {
  if (!erro) return false;
  if (erro.code === "PGRST205" || erro.code === "42P01") return true;
  const msg = erro.message ?? "";
  return msg.includes("catalogo_dispositivos_ocultos") && (msg.includes("schema cache") || msg.includes("does not exist"));
}

export interface ItemCatalogo {
  nivel: NivelCatalogo;
  nome: string;
  escopo?: EscopoCatalogo;
}

const NIVEIS = new Set<NivelCatalogo>(["tipo", "marca", "modelo", "cor"]);
const LOTE = 150;
const COLUNAS = "id, nivel, nome, tipo_valor, marca_nome, empresa_id";

/** Linhas que o banco CONFIRMOU (com id real), por loja; a fila de gravação lê daqui. */
const confirmadasPorLoja = new Map<string, LinhaOcultaBanco[]>();
let filaGravacao: Promise<void> = Promise.resolve();
let pendentesGravacao = 0;

function emLotes<T>(lista: T[], tamanho = LOTE): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < lista.length; i += tamanho) lotes.push(lista.slice(i, i + tamanho));
  return lotes;
}

/**
 * Itens do Catálogo de Dispositivos que a loja ocultou da criação de OS
 * (tabela catalogo_dispositivos_ocultos). Uma leitura por sessão/loja (React
 * Query, 5 min), aplicada em memória com Set. Dono grava; funcionário e gerente
 * de filial só leem. Sem a tabela, ou com erro de leitura, nada fica oculto e
 * `podeGerenciar` = false (o diálogo desliga os controles).
 */
export function useCatalogoDispositivosOcultos() {
  const queryClient = useQueryClient();
  const { userId, empresaId, carregando: identidadeCarregando, isGerenteFilial } = useIdentidade();
  const { isFuncionario, carregando: permissoesCarregando } = useFuncionarioPermissoes();
  const identidadePronta = !identidadeCarregando && !permissoesCarregando && !!userId;
  const ehDono = identidadePronta && !isFuncionario && !isGerenteFilial;
  const queryKey = [CHAVE_CATALOGO_OCULTOS, userId, empresaId] as const;

  const consulta = useQuery({
    queryKey,
    enabled: identidadePronta && !tabelaAusenteNaSessao,
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async (): Promise<LeituraOcultos> => {
      let q = supabase
        .from("catalogo_dispositivos_ocultos")
        .select(COLUNAS)
        .eq("user_id", userId as string)
        .limit(5000);
      if (empresaId) q = q.or(`empresa_id.eq.${empresaId},empresa_id.is.null`);
      const { data, error } = await q;
      if (error) {
        const ausente = ehTabelaOcultosAusente(error);
        if (ausente) tabelaAusenteNaSessao = true;
        else console.error("Erro ao ler itens ocultos do catálogo:", error);
        return { linhas: [], tabelaDisponivel: !ausente, falhou: true };
      }
      const linhas = (data ?? []).filter(
        (l): l is LinhaOcultaBanco => !!l && typeof l.nome === "string" && NIVEIS.has(l.nivel as NivelCatalogo),
      );
      // Leitura com gravação na fila seria anterior a ela: a fila segue com o que já confirmou.
      if (pendentesGravacao === 0) confirmadasPorLoja.set(JSON.stringify([CHAVE_CATALOGO_OCULTOS, userId, empresaId]), linhas);
      return { linhas, tabelaDisponivel: true, falhou: false };
    },
  });

  const leitura: LeituraOcultos = tabelaAusenteNaSessao
    ? { ...LEITURA_VAZIA, tabelaDisponivel: false }
    : (consulta.data ?? LEITURA_VAZIA);
  const linhas = leitura.linhas;
  const conjunto: ConjuntoOcultos = useMemo(() => montarConjuntoOcultos(linhas), [linhas]);
  const [salvando, setSalvando] = useState(0);
  const podeGerenciar = ehDono && leitura.tabelaDisponivel && !leitura.falhou && consulta.isSuccess;

  const exigirDono = () => {
    if (!podeGerenciar || !userId) throw new Error("sem_permissao");
    return userId;
  };
  const chaveCache = JSON.stringify(queryKey);
  const lerCache = () => queryClient.getQueryData<LeituraOcultos>(queryKey) ?? LEITURA_VAZIA;
  const gravarCache = (novas: LinhaOcultaBanco[]) =>
    queryClient.setQueryData<LeituraOcultos>(queryKey, (atual) => ({ ...(atual ?? LEITURA_VAZIA), linhas: novas }));
  const lerConfirmadas = () => confirmadasPorLoja.get(chaveCache) ?? [];
  const gravarConfirmadas = (l: LinhaOcultaBanco[]) => confirmadasPorLoja.set(chaveCache, l);

  /**
   * Gravações em fila (uma por vez, na ordem dos toques): "ocultar e logo
   * mostrar" apaga a linha que o ocultar acabou de criar (id real, devolvido
   * pelo insert), nunca um id provisório. A tela muda na hora (cache otimista);
   * quando a fila esvazia, relê o banco (corrige qualquer falha).
   */
  function enfileirar(op: () => Promise<void>): Promise<void> {
    pendentesGravacao++;
    setSalvando((n) => n + 1);
    const p = filaGravacao.then(op);
    filaGravacao = p
      .catch(() => undefined)
      .finally(() => {
        pendentesGravacao--;
        setSalvando((n) => n - 1);
        if (pendentesGravacao === 0) void queryClient.invalidateQueries({ queryKey: [CHAVE_CATALOGO_OCULTOS] });
      });
    return p;
  }

  async function inserirConfirmando(dono: string, chavesNovas: ReadonlySet<string>, linhasNovas: LinhaOcultacao[]) {
    const jaNoBanco = new Set(lerConfirmadas().map(chaveDaLinha));
    const aGravar = linhasNovas
      .filter((l) => chavesNovas.has(chaveDaLinha(l)) && !jaNoBanco.has(chaveDaLinha(l)))
      .map((l) => ({ ...l, user_id: dono, empresa_id: empresaId }));
    const gravadas: LinhaOcultaBanco[] = [];
    for (const lote of emLotes(aGravar)) {
      const { data, error } = await supabase.from("catalogo_dispositivos_ocultos").insert(lote).select(COLUNAS);
      if (!error) {
        gravadas.push(...((data ?? []) as LinhaOcultaBanco[]));
        continue;
      }
      if (error.code !== "23505") throw error;
      // Outra aba já ocultou algum: grava um a um e ignora os repetidos (a releitura no fim traz o id).
      for (const l of lote) {
        const r = await supabase.from("catalogo_dispositivos_ocultos").insert(l).select(COLUNAS);
        if (r.error && r.error.code !== "23505") throw r.error;
        gravadas.push(...((r.data ?? []) as LinhaOcultaBanco[]));
      }
    }
    gravarConfirmadas([...lerConfirmadas(), ...gravadas]);
  }

  async function apagarConfirmadas(dono: string, deveSair: (l: LinhaOcultaBanco) => boolean) {
    const conf = lerConfirmadas();
    const ids = conf.filter(deveSair).map((l) => l.id);
    for (const lote of emLotes(ids)) {
      const { error } = await supabase.from("catalogo_dispositivos_ocultos").delete().eq("user_id", dono).in("id", lote);
      if (error) throw error;
    }
    const saiu = new Set(ids);
    gravarConfirmadas(lerConfirmadas().filter((l) => !saiu.has(l.id)));
  }

  const ocultar = async (itens: ItemCatalogo[]) => {
    const dono = exigirDono();
    await queryClient.cancelQueries({ queryKey });
    const atuais = lerCache().linhas;
    const jaOcultas = new Set(atuais.map(chaveDaLinha));
    const novas: LinhaOcultacao[] = [];
    for (const i of itens) {
      if (!i.nome || ehOpcaoManual(i.nome)) continue;
      const l = linhaOcultacao(i.nivel, i.nome, i.escopo);
      const k = chaveDaLinha(l);
      if (jaOcultas.has(k)) continue;
      jaOcultas.add(k);
      novas.push(l);
    }
    if (novas.length === 0) return;
    const agora = Date.now();
    gravarCache([...atuais, ...novas.map((l, n) => ({ ...l, id: `tmp-${agora}-${n}`, empresa_id: empresaId }))]);
    const chaves = new Set(novas.map(chaveDaLinha));
    await enfileirar(() => inserirConfirmando(dono, chaves, novas));
  };

  const mostrar = async (itens: ItemCatalogo[]) => {
    const dono = exigirDono();
    await queryClient.cancelQueries({ queryKey });
    const chaves = new Set(itens.map((i) => chaveOcultacao(i.nivel, i.nome, i.escopo)));
    gravarCache(lerCache().linhas.filter((l) => !chaves.has(chaveDaLinha(l))));
    await enfileirar(() => apagarConfirmadas(dono, (l) => chaves.has(chaveDaLinha(l))));
  };

  /**
   * Item personalizado excluído: apaga as ocultações que ficariam órfãs — dele
   * e dos filhos —, a menos que outro item do escopo ainda tenha o mesmo nome.
   * Silencioso: quem não pode gravar não apaga nada.
   */
  const limparOrfas = async (removido: ItemCatalogo, nomeAindaExisteNoEscopo: boolean) => {
    if (!podeGerenciar || !userId) return;
    const dono = userId;
    const alvo = { nivel: removido.nivel, nome: removido.nome, escopo: removido.escopo };
    const sair = new Set(ocultacoesOrfas(lerCache().linhas, alvo, nomeAindaExisteNoEscopo).map(chaveDaLinha));
    if (sair.size === 0) return;
    gravarCache(lerCache().linhas.filter((l) => !sair.has(chaveDaLinha(l))));
    try {
      await enfileirar(() => apagarConfirmadas(dono, (l) => sair.has(chaveDaLinha(l))));
    } catch (e) {
      console.error("Erro ao limpar ocultação órfã do catálogo:", e);
    }
  };

  /**
   * Renomear um personalizado oculto: o novo nome continua oculto; a linha do
   * nome antigo sai se nenhum outro item do escopo tiver esse nome. Os filhos
   * personalizados continuam com o nome antigo do pai (o renomear não os move).
   */
  const aoRenomear = async (nivel: NivelCatalogo, antigo: string, novo: string, escopo: EscopoCatalogo, antigoAindaExiste: boolean) => {
    if (!podeGerenciar || !userId) return;
    const estavaOculto = conjunto.has(chaveOcultacao(nivel, antigo, escopo));
    try {
      if (estavaOculto) await ocultar([{ nivel, nome: novo, escopo }]);
      if (estavaOculto && !antigoAindaExiste) await mostrar([{ nivel, nome: antigo, escopo }]);
    } catch (e) {
      console.error("Erro ao acompanhar a ocultação do item renomeado:", e);
    }
  };

  /**
   * Item criado (no diálogo ou pelo "+ Adicionar modelo") com o nome de um oculto:
   * é intenção explícita de usar, então volta a aparecer. Devolve true se reexibiu.
   */
  const reexibirSeOculto = async (item: ItemCatalogo): Promise<boolean> => {
    if (!podeGerenciar) return false;
    if (!conjunto.has(chaveOcultacao(item.nivel, item.nome, item.escopo))) return false;
    try {
      await mostrar([item]);
      return true;
    } catch (e) {
      console.error("Erro ao reexibir item do catálogo:", e);
      return false;
    }
  };

  return {
    conjunto,
    linhas,
    // Enquanto a identidade (dono/funcionário) não resolve, também é "carregando": sem aviso piscando.
    carregando: !tabelaAusenteNaSessao && (!identidadePronta || consulta.isLoading),
    tabelaDisponivel: leitura.tabelaDisponivel,
    falhouLeitura: leitura.falhou && leitura.tabelaDisponivel,
    ehDono,
    podeGerenciar,
    ocultar,
    mostrar,
    limparOrfas,
    aoRenomear,
    reexibirSeOculto,
    salvando: salvando > 0,
  };
}
