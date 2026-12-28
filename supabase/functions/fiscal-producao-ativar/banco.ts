// As funções SQL da ativação (migrations 20261230120000 e 20261231120000). Só a
// service role as executa. Erro de leitura ou gravação LANÇA: quem chama recusa.
export type ResultadoInicio =
  | "criar"
  | "continuar"
  | "renovar"
  | "em_andamento"
  | "incerta"
  | "nao_liberada"
  | "cnpj_diferente"
  | "cnpj_em_uso"
  | "sem_vaga";

export interface Tentativa {
  resultado: ResultadoInicio;
  /** Linha de fiscal_empresas_producao e o código DESTA tentativa; nulos quando recusada. */
  vagaId: string | null;
  codigo: string | null;
  /** Id da empresa no emissor, se já criada. */
  empresaId: string | null;
}

export interface BancoAtivacao {
  iniciar(userId: string, configId: string, cnpj: string): Promise<Tentativa>;
  criacaoIniciada(vagaId: string, codigo: string): Promise<boolean>;
  gravarEmpresa(vagaId: string, codigo: string, empresaId: string, chaveCifrada: string): Promise<boolean>;
  marcarIncerta(vagaId: string, codigo: string): Promise<boolean>;
  devolver(vagaId: string, codigo: string, motivo: string): Promise<boolean>;
  ativar(vagaId: string, codigo: string): Promise<boolean>;
  encerrar(vagaId: string, codigo: string): Promise<boolean>;
}

interface ClienteRpc {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

const RESULTADOS: readonly string[] = ["criar", "continuar", "renovar", "em_andamento", "incerta", "nao_liberada", "cnpj_diferente", "cnpj_em_uso", "sem_vaga"];

export function bancoAtivacaoReal(supabase: ClienteRpc): BancoAtivacao {
  const chamar = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw new Error(`${fn} indisponível`);
    return data;
  };
  const simNao = async (fn: string, args: Record<string, unknown>) => (await chamar(fn, args)) === true;
  const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    iniciar: async (userId, configId, cnpj) => {
      const data = await chamar("fiscal_producao_iniciar", { p_user_id: userId, p_config_id: configId, p_cnpj: cnpj });
      const l = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
      const resultado = String(l?.resultado ?? "");
      const t = { resultado: resultado as ResultadoInicio, vagaId: texto(l?.empresa_id), codigo: texto(l?.token), empresaId: texto(l?.company_id) };
      const comecou = resultado === "criar" || resultado === "continuar" || resultado === "renovar";
      if (!RESULTADOS.includes(resultado) || (comecou && (!t.vagaId || !t.codigo)) || (comecou && resultado !== "criar" && !t.empresaId)) {
        throw new Error("fiscal_producao_iniciar: resposta inesperada");
      }
      return t;
    },
    criacaoIniciada: (id, codigo) => simNao("fiscal_producao_criacao_iniciada", { p_id: id, p_token: codigo }),
    gravarEmpresa: (id, codigo, empresaId, chaveCifrada) =>
      simNao("fiscal_gravar_empresa_producao", { p_id: id, p_token: codigo, p_company_id: empresaId, p_chave_cifrada: chaveCifrada }),
    marcarIncerta: (id, codigo) => simNao("fiscal_marcar_vaga_incerta", { p_id: id, p_token: codigo }),
    devolver: (id, codigo, motivo) => simNao("fiscal_devolver_vaga", { p_id: id, p_token: codigo, p_motivo: motivo }),
    ativar: (id, codigo) => simNao("fiscal_ativar_empresa_producao", { p_id: id, p_token: codigo }),
    encerrar: (id, codigo) => simNao("fiscal_producao_encerrar", { p_id: id, p_token: codigo }),
  };
}
