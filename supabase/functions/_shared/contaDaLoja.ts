// Critério único de "conta desta loja", usado antes de alterar o e-mail ou a
// senha de um funcionário ou gerente: criada por ela, ou de funcionário
// aproveitado por ela (recontratação). Na dúvida, recusa.
//
// A marca de origem é gravada na conta por criar-funcionario e criar-filial.

export type Papel = "funcionario" | "gerente";

export interface AssinaturaDaConta {
  plano_tipo: string | null;
  payment_provider: string | null;
  status: string | null;
  data_fim: string | null;
  updated_at: string | null;
}

export interface DadosDaConta {
  metadados: Record<string, unknown> | null | undefined;
  /** Lojas ligadas a esta conta, como funcionário (ativo ou não) ou gerente. */
  vinculos: { loja: string; ativo: boolean }[];
  assinaturas: AssinaturaDaConta[];
  temFilial: boolean;
  temFuncionarios: boolean;
  temLojaConfigurada: boolean;
  ehAdmin: boolean;
}

export const ERRO_CONTA_DE_FORA =
  "Não foi possível confirmar que este login foi criado pela sua loja, então ele não pode ser alterado por aqui. Fale com o suporte.";

const PLANOS_SEM_CONTRATO = ["free", "trial", "demonstracao"];
const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Plano contratado que está valendo: ativo ou em carência. O payment_provider
 * não entra: a linha padrão de todo usuário é free/active com "stripe".
 * Mesmos prazos de src/lib/carenciaAssinatura.ts (3 dias; cobrança que falhou
 * conta, no máximo, de 2 dias depois da falha).
 */
export function planoContratadoValendo(a: AssinaturaDaConta, agora: Date): boolean {
  if (PLANOS_SEM_CONTRATO.includes(a.plano_tipo ?? "free")) return false;
  const ms = (d: string | null) => (d ? new Date(d).getTime() : NaN);
  let fim = ms(a.data_fim);
  if (a.status === "active") return Number.isNaN(fim) || agora.getTime() < fim + 3 * DIA_MS;
  if (a.status !== "past_due" && a.status !== "unpaid") return false;
  const falha = ms(a.updated_at);
  if (!Number.isNaN(falha)) fim = Math.min(fim, falha + 2 * DIA_MS);
  return agora.getTime() < fim + 3 * DIA_MS; // sem data_fim = NaN = não vale
}

/** Motivo da recusa (vai para o log, sem dado pessoal) ou null = pode alterar. */
export function motivoRecusa(c: DadosDaConta, lojaUserId: string, papel: Papel, agora = new Date()): string | null {
  const m = c.metadados ?? {};
  const marcaDaLoja = m.loja_user_id;
  if (papel === "funcionario") {
    if (m.tipo !== "funcionario") return "sem_marca_de_origem";
    // Aproveitada de outra loja: só se não restar vínculo lá, nem inativo (a
    // outra loja pode reativar o funcionário).
    if (marcaDaLoja !== lojaUserId && c.vinculos.some((v) => v.loja !== lojaUserId)) return "criada_por_outra_loja";
  } else {
    if (m.tipo_usuario !== "gerente_filial") return "sem_marca_de_origem";
    // Gerentes antigos não têm o id da loja na marca: decidem as outras condições.
    if (marcaDaLoja != null && marcaDaLoja !== lojaUserId) return "criada_por_outra_loja";
    if (!c.assinaturas.some((a) => a.payment_provider === "multi_empresa")) return "gerente_sem_heranca_de_plano";
  }
  if (c.vinculos.some((v) => v.ativo && v.loja !== lojaUserId)) return "vinculada_a_outra_loja";
  if (c.ehAdmin) return "admin";
  const planoProprio = c.assinaturas.some((a) =>
    !(papel === "gerente" && a.payment_provider === "multi_empresa") &&
    planoContratadoValendo(a, agora));
  if (planoProprio) return "plano_proprio";
  if (c.temFilial) return "tem_filial";
  if (c.temFuncionarios) return "tem_funcionarios";
  // O gerente usa configuração própria (a da filial): não é sinal de outra loja.
  if (papel === "funcionario" && c.temLojaConfigurada) return "tem_loja_propria";
  return null;
}

interface Resposta { data: unknown; error: unknown }
interface Consulta extends PromiseLike<Resposta> {
  eq(coluna: string, valor: unknown): Consulta;
}
/** O que se usa do cliente service_role (as funções importam versões diferentes do SDK). */
interface ClienteServidor {
  auth: { admin: { getUserById(id: string): Promise<{ data: { user: { user_metadata?: Record<string, unknown> } | null }; error: unknown }> } };
  from(tabela: string): unknown;
}

/** Confere no banco e registra a recusa. Qualquer falha de leitura também recusa. */
export async function podeAlterarAcesso(
  cliente: unknown,
  { contaId, lojaUserId, papel, funcao }: { contaId: string; lojaUserId: string; papel: Papel; funcao: string },
): Promise<boolean> {
  const db = cliente as ClienteServidor;
  let motivo: string | null;
  try {
    const ler = async <T>(tabela: string, colunas: string, filtros: Record<string, unknown>): Promise<T[]> => {
      let q = (db.from(tabela) as { select(c: string): Consulta }).select(colunas);
      for (const [coluna, valor] of Object.entries(filtros)) q = q.eq(coluna, valor);
      const { data, error } = await q;
      if (error || !Array.isArray(data)) throw new Error("leitura:" + tabela);
      return data as T[];
    };
    const [conta, vinculos, gerencias, assinaturas, filiais, funcionarios, lojas, papeis] = await Promise.all([
      db.auth.admin.getUserById(contaId),
      ler<{ loja_user_id: string; ativo: boolean | null }>("loja_funcionarios", "loja_user_id, ativo", { funcionario_user_id: contaId }),
      ler<{ proprietario_id: string }>("empresa_usuarios", "proprietario_id", { gerente_id: contaId }),
      ler<AssinaturaDaConta>("assinaturas", "plano_tipo, payment_provider, status, data_fim, updated_at", { user_id: contaId }),
      ler<{ id: string }>("empresas", "id", { proprietario_id: contaId }),
      ler<{ id: string }>("loja_funcionarios", "id", { loja_user_id: contaId }),
      ler<{ nome_loja: string | null; cnpj: string | null }>("configuracoes_loja", "nome_loja, cnpj", { user_id: contaId }),
      ler<{ role: string }>("user_roles", "role", { user_id: contaId, role: "admin" }),
    ]);
    if (conta.error || !conta.data?.user) throw new Error("leitura:conta");
    motivo = motivoRecusa({
      metadados: conta.data.user.user_metadata,
      vinculos: [
        ...vinculos.map((v) => ({ loja: v.loja_user_id, ativo: v.ativo !== false })),
        ...gerencias.map((g) => ({ loja: g.proprietario_id, ativo: true })),
      ],
      assinaturas,
      temFilial: filiais.length > 0,
      temFuncionarios: funcionarios.length > 0,
      // "Minha Loja" sem CNPJ é a linha padrão que o app cria sozinho.
      temLojaConfigurada: lojas.some((l) => !!l.cnpj?.trim() || !["", "Minha Loja"].includes(l.nome_loja?.trim() ?? "")),
      ehAdmin: papeis.length > 0,
    }, lojaUserId, papel);
  } catch (e) {
    motivo = e instanceof Error && e.message.startsWith("leitura:") ? e.message : "erro_inesperado";
  }
  if (motivo) console.warn("[acesso-recusado]", JSON.stringify({ funcao, papel, motivo, conta: contaId, loja: lojaUserId }));
  return motivo === null;
}
