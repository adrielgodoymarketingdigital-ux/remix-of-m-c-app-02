// Supabase em memória para os testes das edge functions: só o que elas usam
// (select/eq/is/in/order/limit/maybeSingle/update/insert/delete). `falhar` simula erro do banco.
// update devolve em data as linhas alteradas (como update().select() do supabase-js).
type Linha = Record<string, unknown>;
type Op = "select" | "update" | "insert" | "delete";

export function bancoFake(
  tabelas: Record<string, Linha[]>,
  falhar: (tabela: string, op: Op, payload: Linha) => string | null = () => null,
) {
  const from = (tabela: string) => {
    let op: Op = "select";
    let payload: Linha = {};
    const filtros: [string, unknown][] = [];
    const filtrosIn: [string, unknown[]][] = [];
    const filtrosLte: [string, string][] = [];
    let ordem: { coluna: string; asc: boolean } | null = null;
    let limite: number | null = null;
    const linhas = () =>
      (tabelas[tabela] ??= []).filter((r) =>
        filtros.every(([c, v]) => r[c] === v) && filtrosIn.every(([c, vs]) => vs.includes(r[c])) &&
        filtrosLte.every(([c, v]) => String(r[c]) <= v)
      );
    const executar = () => {
      const erro = falhar(tabela, op, payload);
      if (erro) return { data: null, error: { message: erro } };
      if (op === "update") {
        const alteradas = linhas();
        alteradas.forEach((r) => Object.assign(r, payload));
        return { data: alteradas, error: null };
      }
      if (op === "insert") {
        const nova = { id: crypto.randomUUID(), ...payload };
        (tabelas[tabela] ??= []).push(nova);
        return { data: [nova], error: null };
      }
      if (op === "delete") {
        const apagar = new Set(linhas());
        tabelas[tabela] = tabelas[tabela].filter((r) => !apagar.has(r));
      }
      if (op !== "select") return { data: null, error: null };
      let sel = linhas();
      if (ordem) {
        const { coluna, asc } = ordem;
        sel = [...sel].sort((a, b) => (String(a[coluna]) < String(b[coluna]) ? -1 : 1) * (asc ? 1 : -1));
      }
      return { data: limite === null ? sel : sel.slice(0, limite), error: null };
    };
    // deno-lint-ignore no-explicit-any
    const b: any = {
      select: () => b,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), b),
      is: (c: string, v: unknown) => (filtros.push([c, v]), b),
      in: (c: string, vs: unknown[]) => (filtrosIn.push([c, vs]), b),
      lte: (c: string, v: string) => (filtrosLte.push([c, v]), b),
      order: (coluna: string, o?: { ascending?: boolean }) => ((ordem = { coluna, asc: o?.ascending !== false }), b),
      limit: (n: number) => ((limite = n), b),
      update: (p: Linha) => ((op = "update"), (payload = p), b),
      insert: (p: Linha) => ((op = "insert"), (payload = p), b),
      delete: () => ((op = "delete"), b),
      maybeSingle: () => {
        const r = executar();
        return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error });
      },
      then: (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => Promise.resolve(executar()).then(ok, erro),
    };
    return b;
  };
  return { from };
}

/** fetch falso que registra as chamadas e responde com o status pedido (ou lança). */
export function fetchFake(resposta: number | Error, aoChamar?: (url: string, init?: RequestInit) => void) {
  const chamadas: { url: string; method?: string }[] = [];
  const fn = ((url: string, init?: RequestInit) => {
    chamadas.push({ url, method: init?.method });
    aoChamar?.(url, init);
    if (resposta instanceof Error) return Promise.reject(resposta);
    return Promise.resolve(new Response('{"message":"resposta de teste"}', { status: resposta }));
  }) as typeof fetch;
  return { fn, chamadas };
}
