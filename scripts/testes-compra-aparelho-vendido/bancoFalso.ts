// Banco em memória para aparelhoVendidoBanco.core.ts (só dados fictícios; nada vai à rede).
// Subconjunto usado: select/insert/update + eq/is/in/or/order/limit + single/maybeSingle.
// `falhar(tabela, op, payload)` devolve a mensagem de erro para simular falha do banco.
type Linha = Record<string, unknown>;
export type Op = "select" | "insert" | "update";
type Filtro = (r: Linha) => boolean;
type Resposta<T> = { data: T; error: { message: string } | null };

const valor = (v: string): unknown => (v === "null" ? null : v === "true" ? true : v === "false" ? false : v);

function filtroOr(expr: string): Filtro {
  const fs = expr.split(",").map((t): Filtro => {
    const [col, op, ...resto] = t.split(".");
    const arg = resto.join(".");
    if (op === "is") return (r) => (r[col] ?? null) === valor(arg);
    if (op === "eq") return (r) => r[col] != null && r[col] === valor(arg);
    throw new Error(`or não suportado: ${t}`);
  });
  return (r) => fs.some((f) => f(r));
}

export function bancoFalso(
  tabelas: Record<string, Linha[]>,
  falhar: (tabela: string, op: Op, payload: Linha) => string | null = () => null,
) {
  const chamadas: { tabela: string; op: Op; payload: Linha; filtros: string[] }[] = [];
  let seq = 0;
  const from = (tabela: string) => {
    let op: Op = "select";
    let payload: Linha = {};
    let inseridas: Linha[] = [];
    let limite = Infinity;
    const filtros: Filtro[] = [];
    const descricao: string[] = [];
    const executar = (): Resposta<Linha[] | null> => {
      chamadas.push({ tabela, op, payload, filtros: descricao });
      const erro = falhar(tabela, op, payload);
      if (erro) return { data: null, error: { message: erro } };
      const t = (tabelas[tabela] ??= []);
      if (op === "insert") {
        const novas = inseridas.map((r) => ({ id: `${tabela}-novo-${++seq}`, ...r }));
        t.push(...novas);
        return { data: novas.map((r) => ({ ...r })), error: null };
      }
      const alvo = t.filter((r) => filtros.every((f) => f(r))).slice(0, limite);
      if (op === "update") alvo.forEach((r) => Object.assign(r, payload));
      return { data: alvo.map((r) => structuredClone(r)), error: null };
    };
    const b = {
      select: () => b,
      insert: (linhas: Linha[]) => ((op = "insert"), (inseridas = linhas), (payload = linhas[0] ?? {}), b),
      update: (p: Linha) => ((op = "update"), (payload = p), b),
      eq: (c: string, v: unknown) => (descricao.push(`${c}=${v}`), filtros.push((r) => r[c] != null && r[c] === v), b),
      is: (c: string, v: unknown) => (descricao.push(`${c} is ${v}`), filtros.push((r) => (r[c] ?? null) === v), b),
      in: (c: string, vs: unknown[]) => (descricao.push(`${c} in`), filtros.push((r) => r[c] != null && vs.includes(r[c])), b),
      or: (expr: string) => (descricao.push(`or ${expr}`), filtros.push(filtroOr(expr)), b),
      order: () => b,
      limit: (n: number) => ((limite = n), b),
      maybeSingle: () => {
        const r = executar();
        return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error });
      },
      single: () => {
        const r = executar();
        if (!r.error && r.data?.length !== 1) return Promise.resolve({ data: null, error: { message: "0 ou várias linhas" } });
        return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error });
      },
      then: <T>(ok: (v: Resposta<Linha[] | null>) => T, erro?: (e: unknown) => T) => Promise.resolve(executar()).then(ok, erro),
    };
    return b;
  };
  // deno-lint-ignore no-explicit-any
  return { client: { from } as any, tabelas, chamadas };
}
