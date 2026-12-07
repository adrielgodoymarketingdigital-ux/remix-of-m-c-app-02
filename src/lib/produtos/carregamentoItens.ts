// Regras do carregamento da lista de produtos/peças (useProdutos.carregarTodos)
// usadas pelo SelecionadorProduto da OS. Sem React e sem Supabase, para testar
// direto: deno test -A --no-check src/lib/produtos/carregamentoItens.test.ts

/** O que carregarTodos devolve. Telas antigas ignoram (antes era void). */
export type ResultadoCarregarTodos =
  | { status: "ok"; total: number }
  /** Não rodou (identidade ainda carregando) ou foi substituída por uma chamada mais nova. */
  | { status: "ignorado" }
  | { status: "sem_sessao" }
  | { status: "erro"; erroSessao: boolean; mensagem: string };

/** Mesmo critério que o hook já usava para não mostrar toast em erro de sessão. */
export function ehErroDeSessao(mensagem: string | undefined | null): boolean {
  if (!mensagem) return false;
  return mensagem.includes("Auth") || mensagem.includes("JWT") || mensagem.includes("refresh_token");
}

export function precisaRenovarSessao(r: ResultadoCarregarTodos): boolean {
  return r.status === "sem_sessao" || (r.status === "erro" && r.erroSessao);
}

/**
 * Carrega; se falhar por sessão (sem sessão, JWT vencido, refresh_token), renova
 * a sessão e tenta UMA vez de novo. Se a renovação falhar, devolve o 1º resultado.
 */
export async function carregarComRenovacaoDeSessao(
  carregar: () => Promise<ResultadoCarregarTodos>,
  renovarSessao: () => Promise<boolean>,
): Promise<ResultadoCarregarTodos> {
  const primeiro = await carregar();
  if (!precisaRenovarSessao(primeiro)) return primeiro;
  let renovou = false;
  try {
    renovou = await renovarSessao();
  } catch {
    renovou = false;
  }
  if (!renovou) return primeiro;
  return carregar();
}

/**
 * Ao abrir a lista: recarrega só se a última carga falhou ou se não há nenhum
 * item em memória. Com itens e sem erro, não consulta de novo.
 */
export function deveRecarregarAoAbrir(p: { totalItens: number; comErro: boolean; carregando: boolean }): boolean {
  if (p.carregando) return false;
  return p.comErro || p.totalItens === 0;
}

/** Contador de requisições: só a chamada mais recente pode gravar o resultado. */
export function criarControleRequisicao() {
  let ultima = 0;
  return {
    iniciar(): () => boolean {
      const minha = ++ultima;
      return () => minha === ultima;
    },
  };
}
