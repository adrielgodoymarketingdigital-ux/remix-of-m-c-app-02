// Banco falso em memória com os comandos que contaFornecedorOS.core.ts usa. Dados fictícios.
import type { ClienteContasFornecedor } from "../../src/lib/ordemServico/contaFornecedorOS.core.ts";

export type Linha = Record<string, unknown>;

const contem = (alvo: unknown, parte: unknown): boolean => {
  if (Array.isArray(parte)) return Array.isArray(alvo) && parte.every((p) => alvo.some((a) => contem(a, p)));
  if (parte && typeof parte === "object") {
    return !!alvo && typeof alvo === "object" && Object.entries(parte).every(([k, v]) => contem((alvo as Linha)[k], v));
  }
  return alvo === parte;
};

export function criarBanco(contas: Linha[] = [], ordens: Linha[] = [], falhar?: (tabela: string, op: string) => boolean) {
  const tabelas: Record<string, Linha[]> = { contas: contas.map((c) => ({ ...c })), ordens_servico: ordens.map((o) => ({ ...o })) };
  const escritas: Array<{ tabela: string; op: string; dados: Linha }> = [];
  const cliente = {
    from(tabela: string) {
      const filtros: Array<(l: Linha) => boolean> = [];
      let op = "select";
      let dados: Linha = {};
      const q: Record<string, unknown> = {};
      const f = (fn: (l: Linha) => boolean) => { filtros.push(fn); return q; };
      Object.assign(q, {
        select: () => q,
        update: (d: Linha) => { op = "update"; dados = d; return q; },
        insert: (d: Linha) => { op = "insert"; dados = d; return q; },
        order: () => q,
        eq: (c: string, v: unknown) => f((l) => l[c] === v),
        neq: (c: string, v: unknown) => f((l) => l[c] !== v),
        is: (c: string, v: unknown) => f((l) => (l[c] ?? null) === v),
        gte: (c: string, v: string) => f((l) => Date.parse(String(l[c])) >= Date.parse(v)),
        lte: (c: string, v: string) => f((l) => Date.parse(String(l[c])) <= Date.parse(v)),
        contains: (c: string, v: unknown) => f((l) => contem(l[c], v)),
        then(ok: (r: unknown) => unknown, erro?: (e: unknown) => unknown) {
          const rodar = () => {
            if (falhar?.(tabela, op)) return { data: null, error: { message: `falha simulada em ${tabela}.${op}` } };
            if (op === "insert") {
              escritas.push({ tabela, op, dados });
              tabelas[tabela].push({ id: `auto-${tabelas[tabela].length}`, ...dados });
              return { data: null, error: null };
            }
            const achadas = tabelas[tabela].filter((l) => filtros.every((fn) => fn(l)));
            if (op === "update") {
              escritas.push({ tabela, op, dados });
              achadas.forEach((l) => Object.assign(l, dados));
            }
            const copia = achadas.map((l) => ({ ...l, servicos: (l.avarias as Linha | undefined)?.servicos_realizados ?? null }));
            return { data: copia, error: null };
          };
          return Promise.resolve(rodar()).then(ok, erro);
        },
      });
      return q;
    },
  };
  return { cliente: cliente as unknown as ClienteContasFornecedor, contas: tabelas.contas, ordens: tabelas.ordens_servico, escritas };
}
