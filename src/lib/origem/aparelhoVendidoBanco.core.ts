import type { SupabaseClient } from "@supabase/supabase-js";
import { ativacaoDaCopia, ultimaVendaPorAparelho, type AparelhoOriginal, type LinhaVendaAparelho } from "./aparelhoVendido.ts";

/**
 * Núcleo (sem alias nem cliente real) das consultas e gravações da compra de
 * aparelho já vendido. O cliente Supabase entra por parâmetro para testar com
 * banco falso (scripts/testes-compra-aparelho-vendido/). Regras em
 * aparelhoVendido.ts.
 */
export type ClienteBancoLike = Pick<SupabaseClient, "from">;

/** Máximo de vendidos carregados (os mais recentes); a busca filtra em memória como a lista padrão. */
export const LIMITE_VENDIDOS = 1000;
const LOTE_IDS = 100;

/**
 * Dono cujos aparelhos o diálogo enxerga: a MESMA regra de
 * useDispositivos.carregarDispositivos (contexto resolvido; senão funcionário
 * com permissão de sincronizar vê os do dono da loja; senão os próprios).
 */
export function donoDaConsulta(p: {
  resolvidoNoContexto: string | null | undefined;
  sessaoUserId: string;
  isFuncionario: boolean;
  podeSincronizarDispositivos: boolean;
  lojaUserId: string | null | undefined;
}): string {
  return p.resolvidoNoContexto
    ?? (p.isFuncionario && p.podeSincronizarDispositivos && p.lojaUserId ? p.lojaUserId : p.sessaoUserId);
}

/** Filtro de empresa da lista de aparelhos (o mesmo de useDispositivos). */
export function filtroEmpresaAparelhos(empresaFiltro: string | null | undefined): string | null {
  return empresaFiltro ? `empresa_id.eq.${empresaFiltro},empresa_id.is.null` : null;
}

export type AparelhoVendidoComVenda<T> = T & { ultima_venda_data: string | null; ultima_venda_imei: string | null };

/**
 * Aparelhos vendidos do dono (não excluídos), na loja do filtro, com a data e
 * o IMEI da última venda ativa. Erro do banco LANÇA.
 *
 * Critério: vendido = true e fora da lixeira, SEM exigir linha em vendas:
 * aparelho cujas vendas foram apagadas em "Começar do zero" e aparelho de
 * venda cancelada sem devolver ao estoque continuam vendidos sem venda ativa
 * e precisam aparecer. A cópia de recompra não aparece porque nasce na
 * lixeira (montarCopiaAparelhoVendido) — o corte é feito no banco, antes do limite.
 */
export async function buscarAparelhosVendidosCore<T extends AparelhoOriginal>(
  client: ClienteBancoLike,
  p: { userId: string; empresaFiltro: string | null | undefined; limite?: number },
): Promise<AparelhoVendidoComVenda<T>[]> {
  let query = client
    .from("dispositivos")
    .select("*, fornecedores (nome), dispositivo_imeis (id, imei, vendido)")
    .eq("user_id", p.userId)
    .eq("vendido", true)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(p.limite ?? LIMITE_VENDIDOS);
  const orEmpresa = filtroEmpresaAparelhos(p.empresaFiltro);
  if (orEmpresa) query = query.or(orEmpresa);
  const { data, error } = await query;
  if (error) throw error;
  const aparelhos = (data ?? []) as unknown as T[];
  if (aparelhos.length === 0) return [];

  const linhas: LinhaVendaAparelho[] = [];
  const ids = aparelhos.map((d) => d.id);
  for (let i = 0; i < ids.length; i += LOTE_IDS) {
    const { data: vendas, error: erroVendas } = await client
      .from("vendas")
      .select("dispositivo_id, data, imei_dispositivo, cancelada, deleted_at")
      .eq("user_id", p.userId)
      .in("dispositivo_id", ids.slice(i, i + LOTE_IDS));
    if (erroVendas) throw erroVendas;
    linhas.push(...((vendas ?? []) as LinhaVendaAparelho[]));
  }
  const ultimas = ultimaVendaPorAparelho(linhas);
  return aparelhos.map((d) => ({
    ...d,
    ultima_venda_data: ultimas.get(d.id)?.data ?? null,
    ultima_venda_imei: ultimas.get(d.id)?.imei ?? null,
  }));
}

export type ResultadoGravacaoCompra<C> =
  | { ok: true; compra: C; avisoEstoque: string | null }
  | { ok: false; erro: unknown; etapa: "criar compra" };

export const AVISO_COPIA_FORA_DO_ESTOQUE =
  "Compra registrada, mas o aparelho ainda não entrou no estoque (ficou na lixeira de Dispositivos). Fale com o suporte para ajustar.";

/**
 * Insere a compra e liga os aparelhos a ela. A cópia de aparelho vendido só
 * entra no estoque aqui, no mesmo update que grava o compra_id (uma nova
 * tentativa automática se falhar). Falha no insert = nada mudou nos aparelhos.
 * Depois do insert não lança: a compra existe e não pode ser repetida.
 */
export async function gravarCompraEVincularCore<C extends { id: string }>(
  client: ClienteBancoLike,
  p: { dadosInsercao: Record<string, unknown>; idsVinculo: string[]; copiasDeVendidos: string[] },
): Promise<ResultadoGravacaoCompra<C>> {
  const { data, error } = await client
    .from("compras_dispositivos")
    .insert([p.dadosInsercao])
    .select()
    .single();
  if (error || !data) return { ok: false, erro: error ?? new Error("Compra não devolvida pelo servidor"), etapa: "criar compra" };
  const compra = data as unknown as C;

  const copias = new Set(p.copiasDeVendidos);
  const comuns = p.idsVinculo.filter((id) => !copias.has(id));
  const reativar = p.idsVinculo.filter((id) => copias.has(id));

  if (comuns.length > 0) {
    const { error: erroVinculo } = await client.from("dispositivos").update({ compra_id: compra.id }).in("id", comuns);
    if (erroVinculo) {
      console.error("[compra] etapa=vincular dispositivo", { codigo: erroVinculo.code, mensagem: erroVinculo.message, compraId: compra.id, dispositivos: comuns });
    }
  }

  let avisoEstoque: string | null = null;
  if (reativar.length > 0) {
    let erroAtivar: { code?: string; message?: string } | null = null;
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const { error: e } = await client.from("dispositivos").update(ativacaoDaCopia(compra.id)).in("id", reativar);
      erroAtivar = e;
      if (!e) break;
    }
    if (erroAtivar) {
      console.error("[compra] etapa=ativar cópia de aparelho vendido", { codigo: erroAtivar.code, mensagem: erroAtivar.message, compraId: compra.id, dispositivos: reativar });
      avisoEstoque = AVISO_COPIA_FORA_DO_ESTOQUE;
    }
  }
  return { ok: true, compra, avisoEstoque };
}
