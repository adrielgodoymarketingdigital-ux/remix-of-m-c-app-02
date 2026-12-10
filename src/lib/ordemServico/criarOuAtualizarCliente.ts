import { supabase } from "@/integrations/supabase/client";
import { ClienteRowOS, DadosClienteOS, clienteAlterado, payloadClienteOS } from "@/lib/clientes/dadosCliente";
import {
  ConfirmacaoClienteNecessaria,
  DecisaoAlteracaoCliente,
  precisaConfirmarAlteracaoCliente,
} from "@/lib/ordemServico/confirmacaoAlteracaoCliente";

export type { DadosClienteOS } from "@/lib/clientes/dadosCliente";

/**
 * Pergunta antes de atualizar um cliente que tem outras OS. Ausente = grava
 * direto, como sempre (OS Simplificada).
 */
export interface ConfirmacaoAlteracaoClienteOpcoes {
  /** OS que está sendo salva (null na criação): não entra na contagem de "outras OS". */
  osIdAtual: string | null;
  /** Resposta do usuário no diálogo; ausente = ainda não perguntou. */
  decisao?: DecisaoAlteracaoCliente;
}

/** OS ativas do cliente, sem contar a que está sendo salva. */
async function contarOutrasOS(clienteId: string, osIdAtual: string | null): Promise<number> {
  let query = supabase
    .from("ordens_servico")
    .select("id", { count: "exact", head: true })
    .eq("cliente_id", clienteId)
    .is("deleted_at", null);
  if (osIdAtual) query = query.neq("id", osIdAtual);
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

/**
 * Atualiza o cliente se algo mudou. Com `confirmacao`, quando o cliente tem
 * outras OS e um campo do cadastro mudou de verdade, lança
 * ConfirmacaoClienteNecessaria (nada gravado) até o usuário decidir; "novo"
 * cria outro cliente com os dados do formulário e devolve o id dele.
 */
async function atualizarSeAlterado(
  clienteId: string,
  effectiveUserId: string,
  payload: ClienteRowOS,
  confirmacao?: ConfirmacaoAlteracaoClienteOpcoes
): Promise<string> {
  const { data: atual } = await supabase
    .from("clientes")
    .select("*")
    .eq("id", clienteId)
    .eq("user_id", effectiveUserId)
    .single();

  if (!atual || !clienteAlterado(atual, payload)) return clienteId;

  if (confirmacao) {
    if (confirmacao.decisao === "novo") {
      // Cliente novo só para esta OS; o cadastro antigo fica como está.
      const { data: novo, error } = await supabase
        .from("clientes")
        .insert({ ...payload, user_id: effectiveUserId, empresa_id: atual.empresa_id ?? null })
        .select("id")
        .single();
      if (error) throw error;
      return novo.id;
    }

    if (confirmacao.decisao !== "atualizar") {
      const qtdOutrasOS = await contarOutrasOS(clienteId, confirmacao.osIdAtual);
      const decisao = precisaConfirmarAlteracaoCliente(atual, payload, qtdOutrasOS);
      if (decisao.precisa) {
        throw new ConfirmacaoClienteNecessaria({
          clienteId,
          nomeAtual: atual.nome ?? "",
          qtdOutrasOS,
          diferencas: decisao.diferencas,
        });
      }
    }
  }

  const { error } = await supabase
    .from("clientes")
    .update(payload)
    .eq("id", clienteId)
    .eq("user_id", effectiveUserId);

  if (error) throw error;
  return clienteId;
}

export async function criarOuAtualizarCliente(
  effectiveUserId: string,
  dados: DadosClienteOS,
  clienteSelecionadoId: string | null,
  clienteIdExistente: string | null | undefined,
  confirmacao?: ConfirmacaoAlteracaoClienteOpcoes
): Promise<string> {
  // Partes do endereço (número, bairro…) só entram se a tela as enviou: quem não
  // tem esses campos (OS simplificada) não apaga o que já está no cadastro.
  const payload = payloadClienteOS(dados);

  // Se o usuário selecionou um cliente diferente do cliente atual da OS,
  // apenas trocar o vínculo — não atualizar dados de nenhum cliente
  if (clienteSelecionadoId && clienteIdExistente && clienteSelecionadoId !== clienteIdExistente) {
    return clienteSelecionadoId;
  }

  if (clienteSelecionadoId && !clienteIdExistente) {
    return atualizarSeAlterado(clienteSelecionadoId, effectiveUserId, payload, confirmacao);
  }

  if (clienteIdExistente) {
    return atualizarSeAlterado(clienteIdExistente, effectiveUserId, payload, confirmacao);
  }

  const { data: clienteData, error } = await supabase
    .from("clientes")
    .insert({ ...payload, user_id: effectiveUserId })
    .select()
    .single();

  if (error) throw error;
  return clienteData.id;
}
