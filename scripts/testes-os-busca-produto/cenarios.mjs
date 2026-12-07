// Os 6 cenários do relato "a busca de produto/peça da OS não acha nada".
// Cada um roda o carregarTodos do hook empacotado e devolve o que a tela veria.
import path from "node:path";
import { fileURLToPath } from "node:url";
const aqui = path.dirname(fileURLToPath(import.meta.url));
const R = await import(path.join(aqui, "fakes/react.mjs"));
const S = await import(path.join(aqui, "fakes/supabase.mjs"));
const T = await import(path.join(aqui, "fakes/sonner.mjs"));
const I = await import(path.join(aqui, "fakes/identidade.mjs"));

const linha = (id, nome, extra = {}) => ({ id, nome, custo: 1, preco: 2, quantidade: 3, ...extra });
const lojaCom3 = (nome, f) => {
  if (nome === "produtos") return { data: f.user_id === "dono" ? [linha("p1", "Capinha"), linha("p2", "Película")] : [], error: null };
  if (nome === "pecas") return { data: f.user_id === "dono" ? [linha("k1", "Tela iPhone 11")] : [], error: null };
  return { data: [], error: null };
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export function preparar() {
  R.reiniciar();
  T.toasts.length = 0;
  S.cenario.consultas.length = 0;
  S.cenario.chamadasRefresh = 0;
  S.cenario.sessao = { user: { id: "dono" } };
  S.cenario.refreshSessao = null;
  S.cenario.tabela = async (n, f) => lojaCom3(n, f);
  Object.assign(I.identidade, { userId: "dono", empresaId: null, carregando: false, isFilial: false });
  Object.assign(I.permissoes, { lojaUserId: "dono", isFuncionario: false });
}

function foto(h, extra = {}) {
  return {
    itens: h.items.length,
    loading: h.loading,
    erroCarregamento: "erroCarregamento" in h ? h.erroCarregamento : "(não existe)",
    toasts: T.toasts.map((t) => t.titulo).join(" | ") || "—",
    consultasProdutos: S.cenario.consultas.filter((c) => c.tabela === "produtos").length,
    ...extra,
  };
}

export async function rodar(useProdutos) {
  const res = {};
  const montar = () => R.render(useProdutos);

  // (a) rede caiu: PostgREST devolve { error } com "Failed to fetch"
  preparar();
  S.cenario.tabela = async () => ({ data: null, error: { message: "TypeError: Failed to fetch", code: "" } });
  let h = montar(); let r = await h.carregarTodos();
  res.a_rede = foto(montar(), { retorno: JSON.stringify(r) });

  // (b) token vencido: "JWT expired" (PGRST301)
  preparar();
  S.cenario.tabela = async () => ({ data: null, error: { message: "JWT expired", code: "PGRST301" } });
  h = montar(); r = await h.carregarTodos();
  res.b_jwt = foto(montar(), { retorno: JSON.stringify(r) });

  // (b2) refresh_token inválido vindo do auth-js (lança)
  preparar();
  S.cenario.tabela = async () => { throw new Error("Invalid Refresh Token: Refresh Token Not Found (refresh_token)"); };
  h = montar(); r = await h.carregarTodos();
  res.b2_refresh = foto(montar(), { retorno: JSON.stringify(r) });

  // (c) sessão ainda não existe quando monta
  preparar();
  S.cenario.sessao = null;
  h = montar(); r = await h.carregarTodos();
  res.c_sem_sessao = foto(montar(), { retorno: JSON.stringify(r) });

  // (d) identidade carregando → depois pronta (o efeito do Selecionador roda de novo
  //     porque carregarTodos muda de identidade quando a dep muda)
  preparar();
  I.identidade.carregando = true;
  h = montar(); await h.carregarTodos();
  const antes = montar().items.length;
  I.identidade.carregando = false;
  h = montar(); r = await h.carregarTodos();
  res.d_identidade = foto(montar(), { itensAntes: antes, retorno: JSON.stringify(r) });

  // (e) duas chamadas: a 1ª (funcionário antes do lojaUserId chegar → user_id próprio,
  //     lista vazia) termina DEPOIS da 2ª (lojaUserId certo)
  preparar();
  Object.assign(I.identidade, { userId: "func" });
  S.cenario.tabela = async (n, f) => { if (f.user_id === "func") await espera(50); return lojaCom3(n, f); };
  const velha = montar().carregarTodos();
  Object.assign(I.identidade, { userId: "dono" });
  const nova = montar().carregarTodos();
  await Promise.all([velha, nova]);
  res.e_fora_de_ordem = foto(montar());

  // (f) filial sem itens próprios: filtro empresa_id exato → vazio legítimo
  preparar();
  Object.assign(I.identidade, { empresaId: "filial-1", isFilial: true });
  S.cenario.tabela = async (n, f) => (f.empresa_id === "filial-1" ? { data: [], error: null } : lojaCom3(n, f));
  h = montar(); r = await h.carregarTodos();
  res.f_filial_vazia = foto(montar(), { filtro: JSON.stringify(S.cenario.consultas[0]), retorno: JSON.stringify(r) });

  return res;
}
