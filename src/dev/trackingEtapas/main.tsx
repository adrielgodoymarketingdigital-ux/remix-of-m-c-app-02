/**
 * Página de teste da linha do tempo do link de acompanhamento — SÓ desenvolvimento
 * (dev/tracking-etapas.html, fora do build). Componentes REAIS; supabase.rpc é
 * trocado aqui por respostas fictícias (nada sai da página, nada é gravado).
 *   ?cena=cards            → um CardStatusOS por status (&status=x mostra só um)
 *   ?cena=cliente          → a página AcompanharCliente inteira (link por cliente)
 *   &tema=claro|escuro     → cores do link (tracking_config) clara ou escura (padrão)
 */
import "@/index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { CardStatusOS, OSTrackingCardData } from "@/components/tracking/CardStatusOS";
import AcompanharCliente from "@/pages/AcompanharCliente";
import { TRACKING_CONFIG_PADRAO, TrackingPageConfig } from "@/types/configuracao-loja";

const params = new URLSearchParams(location.search);
const cena = params.get("cena") ?? "cards";
const so = params.get("status");

const TC: TrackingPageConfig = params.get("tema") === "claro"
  ? { ...TRACKING_CONFIG_PADRAO, cor_fundo: "#f1f5f9", cor_card: "#ffffff", cor_primaria: "#2563eb", cor_texto: "#0f172a", cor_texto_secundario: "#475569" }
  : TRACKING_CONFIG_PADRAO;

// status, nome que a loja configurou (null = rótulo padrão do card)
const CASOS: [string, string | null][] = [
  ["aguardando_aprovacao", "Aguardando Aprovação"],
  ["em_andamento", "Serviço em Andamento"],
  ["finalizado", "Serviço Finalizado"],
  ["aguardando_retirada", "Aguardando Retirada"],
  ["entregue", "Serviço Entregue"],
  ["garantia", "Em Garantia"],
  ["cancelada", "Cancelada"],
  ["estornado", "Estornado"],
  ["aguardando_peca", null], // OS antiga, status legado sem nome configurado
  ["minha_etapa", "Em teste na bancada"], // personalizado da loja, fora do mapa
];

const osFicticia = (i: number, status: string, nome: string | null): OSTrackingCardData & { os_id: string } => ({
  os_id: `os-${i}`,
  numero_os: String(1001 + i),
  status,
  status_nome: nome,
  defeito_relatado: "Tela trincada",
  total: 350,
  created_at: `2026-11-${String(10 + i).padStart(2, "0")}T12:00:00.000Z`,
  data_saida: null,
  dispositivo_marca: "Marca Y",
  dispositivo_modelo: `Modelo ${i + 1}`,
  dispositivo_imei: "",
});

const casos = CASOS.filter(([s]) => !so || s === so);

// Resposta fictícia das RPCs do link por cliente (mesmas colunas de LinhaClienteTracking).
const linhas = CASOS.map(([s, n], i) => {
  const os = osFicticia(i, s, n);
  return {
    cliente_nome: "Cliente Exemplo", nome_loja: "Loja Exemplo", logo_url: null, cor_primaria: TC.cor_primaria,
    loja_telefone: null, loja_endereco: null, cores_personalizadas: { tracking_config: TC },
    os_id: os.os_id, numero_os: os.numero_os, status: s, status_nome: n, defeito_relatado: os.defeito_relatado,
    total: os.total, os_created_at: os.created_at, data_saida: null, dispositivo_marca: os.dispositivo_marca,
    dispositivo_modelo: os.dispositivo_modelo, dispositivo_imei: "", fotos: [], dispositivos_adicionais: [],
  };
});
(supabase as unknown as { rpc: (fn: string) => Promise<{ data: unknown; error: null }> }).rpc = async () => ({ data: linhas, error: null });

function Cards() {
  return (
    <div className="min-h-screen p-4" style={{ background: TC.cor_fundo }}>
      <div className="mx-auto grid max-w-6xl gap-6 [grid-template-columns:repeat(auto-fill,minmax(min(100%,22rem),1fr))]">
        {casos.map(([s, n], i) => (
          <div key={s} data-status={s}>
            <p className="mb-2 font-mono text-xs" style={{ color: TC.cor_texto_secundario }}>status = {s}</p>
            <CardStatusOS os={osFicticia(i, s, n)} tc={TC} nomeLoja="Loja Exemplo" clienteNome="Cliente Exemplo" />
          </div>
        ))}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {cena === "cliente" ? (
      <MemoryRouter initialEntries={["/acompanhar-cliente/token-ficticio"]}>
        <Routes>
          <Route path="/acompanhar-cliente/:token" element={<AcompanharCliente />} />
        </Routes>
      </MemoryRouter>
    ) : (
      <Cards />
    )}
  </StrictMode>,
);
