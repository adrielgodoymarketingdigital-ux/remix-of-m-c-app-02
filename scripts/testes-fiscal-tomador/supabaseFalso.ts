// Cliente Supabase falso para useSalvarDocumentoTomador: registra o update e os filtros.
export const registro: { tabela?: string; dados?: unknown; filtros: [string, unknown][]; select?: string } = { filtros: [] };
export const roteiro: { linhas: unknown[] | null; erro: { message: string } | null; usuario: { id: string } | null } = {
  linhas: [{ id: "cli-1" }],
  erro: null,
  usuario: { id: "dono-1" },
};
export function limpar() {
  registro.tabela = undefined;
  registro.dados = undefined;
  registro.filtros = [];
  registro.select = undefined;
  roteiro.linhas = [{ id: "cli-1" }];
  roteiro.erro = null;
  roteiro.usuario = { id: "dono-1" };
}
export const supabase = {
  auth: { getUser: async () => ({ data: { user: roteiro.usuario } }) },
  from(tabela: string) {
    registro.tabela = tabela;
    const q = {
      update(d: unknown) { registro.dados = d; return q; },
      eq(c: string, v: unknown) { registro.filtros.push([c, v]); return q; },
      select(s: string) {
        registro.select = s;
        return Promise.resolve({ data: roteiro.erro ? null : roteiro.linhas, error: roteiro.erro });
      },
    };
    return q;
  },
};
