/**
 * Página de teste de "converter orçamento em OS" — SÓ desenvolvimento
 * (dev/converter-orcamento-os.html, fora do build). Diálogo REAL com orçamentos
 * 100% fictícios; o Supabase é trocado por um simulado em memória (nenhuma
 * requisição sai, e o CSP da página bloqueia outras origens).
 * Abrir com `npx vite --port 8132` em /dev/converter-orcamento-os.html
 *   ?cena=dialogo     → diálogo aberto (cliente avulso + peças)
 *   ?cena=sucesso     → "Criar OS" grava e vai para /os (lista simulada)
 *   ?cena=limite      → contador do mês acima do limite → diálogo de limite
 *   ?cena=erro        → insert da OS falha com erro desconhecido
 *   ?cena=permissao   → insert da OS barrado pelo RLS (42501)
 *   ?cena=duplicada   → orçamento já tinha virado OS: só marca o orçamento
 *   ?cena=semcliente  → orçamento sem cliente (botão desabilitado + aviso)
 *   ?cena=visualizar  → Visualizar → "Converter em OS" abre o mesmo diálogo
 *   &tema=escuro
 * Cada gravação simulada é registrada em window.__gravacoes.
 */
import "@/index.css";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/toaster";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { DialogConverterOrcamentoOS } from "@/components/orcamentos/DialogConverterOrcamentoOS";
import { DialogVisualizarOrcamento } from "@/components/orcamentos/DialogVisualizarOrcamento";
import type { Orcamento } from "@/types/orcamento";

const params = new URLSearchParams(location.search);
const cena = params.get("cena") ?? "dialogo";
if (params.get("tema") === "escuro") document.documentElement.classList.add("dark");

// ---------- Supabase simulado (em memória) ----------
const agora = new Date().toISOString();
const UID = "11111111-1111-4111-8111-111111111111";
const gravacoes: { tabela: string; op: string; dados?: unknown }[] = [];
(window as unknown as { __gravacoes: typeof gravacoes }).__gravacoes = gravacoes;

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

// Plano Básico ativo (fictício): os limites carregam na hora.
const ASSINATURA = {
  id: "44444444-4444-4444-8444-444444444444",
  user_id: UID,
  plano_tipo: "basico_mensal",
  status: "active",
  created_at: agora,
  updated_at: agora,
  data_inicio: agora,
  data_fim: null,
};

function consulta(tabela: string) {
  let unico = false;
  let op = "select";
  let head = false;
  let filtroMarcador = false;
  const resposta = () => {
    if (op === "insert" && tabela === "ordens_servico") {
      if (cena === "erro") return { data: null, error: { code: "XX000", message: "internal error", details: null, hint: null } };
      if (cena === "permissao") {
        return { data: null, error: { code: "42501", message: 'new row violates row-level security policy for table "ordens_servico"', details: null, hint: null } };
      }
      return { data: null, error: null };
    }
    if (op === "insert" && tabela === "clientes") return { data: { id: "cli-novo" }, error: null };
    if (op === "update") return { data: null, error: null };
    if (tabela === "ordens_servico" && head) return { data: null, error: null, count: cena === "limite" ? 999 : 0 };
    if (tabela === "ordens_servico" && filtroMarcador) {
      return { data: cena === "duplicada" ? [{ numero_os: "OS-000098" }] : [], error: null };
    }
    if (tabela === "assinaturas") return { data: unico ? ASSINATURA : [ASSINATURA], error: null };
    if (tabela === "configuracoes_loja") return { data: unico ? LOJA : [LOJA], error: null };
    return { data: unico ? null : [], error: null, count: 0 };
  };
  const alvo: Record<string, unknown> = {};
  const proxy: unknown = new Proxy(alvo, {
    get(_, prop) {
      if (prop === "then") return (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => Promise.resolve(resposta()).then(ok, erro);
      return (...args: unknown[]) => {
        if (prop === "single" || prop === "maybeSingle") unico = true;
        if (prop === "insert" || prop === "update") {
          op = prop;
          gravacoes.push({ tabela, op: prop, dados: args[0] });
        }
        if (prop === "select" && (args[1] as { head?: boolean } | undefined)?.head) head = true;
        if (prop === "eq" && String(args[0]).startsWith("avarias->>")) filtroMarcador = true;
        return proxy;
      };
    },
  });
  return proxy;
}
const sb = supabase as unknown as Record<string, unknown> & { auth: Record<string, unknown> };
sb.from = consulta;
sb.rpc = async (nome: string) => (nome === "generate_os_number" ? { data: "OS-000124", error: null } : { data: null, error: null });
// Realtime desligado (no WebKit o WebSocket barrado pelo CSP lança na hora).
const canal: Record<string, unknown> = {};
canal.on = () => canal;
canal.subscribe = () => canal;
canal.unsubscribe = async () => "ok";
sb.channel = () => canal;
sb.removeChannel = async () => "ok";
sb.auth.getUser = async () => ({ data: { user: { id: UID, email: "teste@exemplo.invalid" } }, error: null });
sb.auth.getSession = async () => ({
  data: { session: { access_token: "ficticio", user: { id: UID, email: "teste@exemplo.invalid" } } },
  error: null,
});

// ---------- Orçamentos fictícios ----------
const ORC: Orcamento = {
  id: "orc-1",
  user_id: UID,
  numero_orcamento: "ORC-0007",
  cliente_nome: "José da Conceição Exemplo",
  cliente_telefone: "(00) 90000-0000",
  status: "pendente",
  itens: [
    { id: "i1", tipo: "servico", descricao: "Troca de tela", quantidade: 1, valor_unitario: 250, valor_total: 250 },
    { id: "i2", tipo: "servico", descricao: "Limpeza interna", quantidade: 1, valor_unitario: 50, valor_total: 50 },
    { id: "i3", tipo: "produto", descricao: "Película 3D", quantidade: 1, valor_unitario: 50, valor_total: 50 },
  ],
  subtotal: 350,
  desconto: 0,
  valor_total: 350,
  validade_dias: 7,
  marca_dispositivo: "Marca Exemplo",
  modelo_dispositivo: "Modelo X 128GB",
  cor_dispositivo: "Azul",
  tipo_dispositivo: "celular",
  created_at: agora,
  updated_at: agora,
};
const orcamento: Orcamento = cena === "semcliente" ? { ...ORC, cliente_nome: "", cliente_telefone: "" } : ORC;

function Tela() {
  const [visualizar, setVisualizar] = useState(cena === "visualizar");
  const [converter, setConverter] = useState<Orcamento | null>(cena === "visualizar" ? null : orcamento);
  return (
    <div className="min-h-screen bg-background p-4 text-foreground">
      <h1 className="text-lg font-semibold">Orçamentos (simulado)</h1>
      <Button className="mt-3" onClick={() => setConverter(orcamento)}>Reabrir conversão</Button>
      <DialogVisualizarOrcamento
        aberto={visualizar}
        onFechar={() => setVisualizar(false)}
        orcamento={visualizar ? orcamento : null}
        onConverterOS={(o) => setConverter(o)}
      />
      <DialogConverterOrcamentoOS
        aberto={!!converter}
        onFechar={() => setConverter(null)}
        orcamento={converter}
        onConvertido={() => setConverter(null)}
      />
    </div>
  );
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={["/orcamentos"]}>
          <Routes>
            <Route path="/orcamentos" element={<Tela />} />
            <Route path="/os" element={<div className="min-h-screen bg-background p-4 text-foreground" data-rota="os"><h1 className="text-lg font-semibold">Ordens de Serviço (lista simulada)</h1></div>} />
            <Route path="*" element={<div data-rota="404">404</div>} />
          </Routes>
        </MemoryRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
