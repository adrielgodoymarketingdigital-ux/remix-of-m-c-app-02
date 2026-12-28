// Cliente Supabase falso dos testes do assistente (D5): nada de rede. Cada teste
// define as respostas em `respostas` e lê o que foi chamado em `chamadas`.
type Resposta = { data: unknown; error: unknown };

export const chamadas: { tipo: "from" | "rpc" | "function"; nome: string; corpo?: unknown }[] = [];
export const respostas: Record<string, () => Resposta | Promise<Resposta>> = {};

export function limparFalso() {
  chamadas.length = 0;
  for (const k of Object.keys(respostas)) delete respostas[k];
}

const responder = async (chave: string): Promise<Resposta> => respostas[chave]?.() ?? { data: null, error: null };

function consulta(nome: string) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "order", "limit", "not"]) q[m] = () => q;
  const executar = () => {
    chamadas.push({ tipo: "from", nome });
    return responder(`from:${nome}`);
  };
  q.maybeSingle = executar;
  q.then = (ok: (r: Resposta) => unknown, erro?: (e: unknown) => unknown) => executar().then(ok, erro);
  return q;
}

export const supabase = {
  from: consulta,
  rpc: (nome: string, corpo?: unknown) => {
    chamadas.push({ tipo: "rpc", nome, corpo });
    return responder(`rpc:${nome}`);
  },
  functions: {
    invoke: (nome: string, o?: { body?: unknown }) => {
      chamadas.push({ tipo: "function", nome, corpo: o?.body });
      return responder(`function:${nome}`);
    },
  },
  auth: {
    getUser: () => Promise.resolve({ data: { user: { id: "usuario-falso" } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  },
};
