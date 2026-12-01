/**
 * Página de teste de "enviar orçamento por WhatsApp" — SÓ desenvolvimento
 * (dev/orcamento-whatsapp.html, fora do build). Componentes REAIS com
 * orçamentos e telefones 100% fictícios; o Supabase é trocado por um simulado
 * em memória (nenhuma requisição sai, e o CSP da página bloqueia outras origens).
 * Abrir com `npx vite --port 8131` em /dev/orcamento-whatsapp.html
 *   ?cena=desktop     → TabelaOrcamentosDesktop (computador)
 *   ?cena=celular     → TabelaOrcamentos (cartões, < 1024px)
 *   ?cena=visualizar  → DialogVisualizarOrcamento aberto (&orc=2 = sem telefone)
 *   &tema=escuro  &idioma=es
 * Para não abrir o WhatsApp de verdade, window.open só registra o link em
 * window.__linksAbertos (e no elemento [data-link-aberto]).
 */
import "@/index.css";
import { aplicarIdioma } from "@/lib/i18n/instancia";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster as ToasterSonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { supabase } from "@/integrations/supabase/client";
import { TabelaOrcamentosDesktop } from "@/components/orcamentos/desktop/TabelaOrcamentosDesktop";
import { TabelaOrcamentos } from "@/components/orcamentos/TabelaOrcamentos";
import { DialogVisualizarOrcamento } from "@/components/orcamentos/DialogVisualizarOrcamento";
import { paginar } from "@/lib/orcamentos/listaOrcamentosDesktop";
import type { Orcamento } from "@/types/orcamento";

const params = new URLSearchParams(location.search);
const cena = params.get("cena") ?? "desktop";
if (params.get("tema") === "escuro") document.documentElement.classList.add("dark");
if (params.get("idioma") === "es") void aplicarIdioma("es");

// ---------- Supabase simulado (só leitura, em memória) ----------
const UID = "11111111-1111-4111-8111-111111111111";
const LOJA = {
  id: "33333333-3333-4333-8333-333333333333",
  user_id: UID,
  empresa_id: null,
  nome_loja: "Assistência Exemplo",
  telefone: "(00) 0000-0000",
  whatsapp: "(00) 90000-0000",
  logo_url: null,
  layout_orcamento_config: null,
};
function consulta(tabela: string) {
  let unico = false;
  const resposta = () => ({
    data: tabela === "configuracoes_loja" ? (unico ? LOJA : [LOJA]) : unico ? null : [],
    error: null,
    count: 0,
  });
  const alvo: Record<string, unknown> = {};
  const proxy: unknown = new Proxy(alvo, {
    get(_, prop) {
      if (prop === "then") return (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => Promise.resolve(resposta()).then(ok, erro);
      if (prop === "single" || prop === "maybeSingle") unico = true;
      return () => proxy;
    },
  });
  return proxy;
}
const sb = supabase as unknown as Record<string, unknown> & { auth: Record<string, unknown> };
sb.from = consulta;
sb.rpc = () => consulta("rpc");
sb.auth.getUser = async () => ({ data: { user: { id: UID, email: "teste@exemplo.invalid" } }, error: null });
sb.auth.getSession = async () => ({
  data: { session: { access_token: "ficticio", user: { id: UID, email: "teste@exemplo.invalid" } } },
  error: null,
});

// ---------- window.open registra em vez de abrir ----------
const links: string[] = [];
(window as unknown as { __linksAbertos: string[] }).__linksAbertos = links;
window.open = ((url?: string | URL) => {
  links.push(String(url));
  const el = document.querySelector("[data-link-aberto]");
  if (el) el.textContent = String(url);
  return { opener: null, closed: false } as unknown as Window;
}) as typeof window.open;

// ---------- Orçamentos fictícios ----------
const agora = new Date();
const dia = (d: number) => new Date(agora.getTime() + d * 86400000).toISOString();
const item = (descricao: string, quantidade: number, valor: number, tipo: "servico" | "produto" = "servico") => ({
  id: `${descricao}-${quantidade}`,
  tipo,
  descricao,
  quantidade,
  valor_unitario: valor,
  valor_total: valor * quantidade,
});
const orc = (n: number, extra: Partial<Orcamento>): Orcamento => ({
  id: `orc-${n}`,
  user_id: UID,
  numero_orcamento: `ORC-${String(n).padStart(4, "0")}`,
  status: "pendente",
  itens: [],
  subtotal: 0,
  desconto: 0,
  valor_total: 0,
  validade_dias: 15,
  empresa_id: null,
  created_at: dia(-2),
  updated_at: dia(-2),
  ...extra,
});
const ORCAMENTOS: Orcamento[] = [
  orc(1, {
    cliente_nome: "Maria Fictícia da Silva",
    cliente_telefone: "(11) 90000-0001",
    itens: [item("Troca de tela", 1, 350), item("Película 3D", 2, 30, "produto")],
    subtotal: 410,
    desconto: 20,
    valor_total: 390,
    data_validade: dia(13),
  }),
  orc(2, {
    cliente_nome: "João Exemplo",
    itens: [item("Troca de bateria", 1, 199.9)],
    subtotal: 199.9,
    valor_total: 199.9,
    data_validade: dia(5),
    status: "aprovado",
  }),
  orc(3, {
    cliente_telefone: "11 3000-0003",
    itens: Array.from({ length: 7 }, (_, i) => item(`Serviço fictício ${i + 1}`, 1, 50)),
    subtotal: 350,
    valor_total: 350,
    data_validade: null as unknown as string,
    validade_dias: 7,
  }),
];

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
const nada = () => undefined;

function Pagina() {
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState(true);
  const escolhido = ORCAMENTOS[Math.max(0, Number(params.get("orc") ?? 1) - 1)] ?? ORCAMENTOS[0];
  return (
    <div className="min-h-screen bg-background p-4 text-foreground lg:p-6">
      {cena === "celular" ? (
        <TabelaOrcamentos
          orcamentos={ORCAMENTOS}
          onVisualizar={nada}
          onEditar={nada}
          onExcluir={nada}
          onAtualizarStatus={nada}
          onConverterOS={nada}
        />
      ) : cena === "visualizar" ? (
        <DialogVisualizarOrcamento aberto={aberto} onFechar={() => setAberto(false)} orcamento={escolhido} />
      ) : (
        <TabelaOrcamentosDesktop
          pagina={paginar(ORCAMENTOS, pagina, 20)}
          porPagina={20}
          onPagina={setPagina}
          onPorPagina={nada}
          carregando={false}
          totalGeral={ORCAMENTOS.length}
          onNovoOrcamento={nada}
          onLimparFiltros={nada}
          onVisualizar={nada}
          onEditar={nada}
          onExcluir={nada}
          onAtualizarStatus={nada}
          onConverterOS={nada}
        />
      )}
      <p className="mt-6 break-all text-xs text-muted-foreground" data-link-aberto />
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={["/orcamentos"]}>
          <Pagina />
          <Toaster />
          <ToasterSonner />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
