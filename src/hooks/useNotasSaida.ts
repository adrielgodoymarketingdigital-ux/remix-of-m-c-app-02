import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { type CopiaDaConsulta, useNfseOS } from "@/hooks/useNfse";
import { useNotaProdutosEmissao } from "@/hooks/useNotaProdutosEmissao";
import { motivoDaFalha } from "@/hooks/useNotaVenda";
import { instantesDoPeriodo, type NotaSaida } from "@/lib/fiscal/listaNotas";

const CHAVE = "notas-saida";
const POR_LEITURA = 1000;
// `string`: a tabela de arquivos não está nos tipos gerados e o parser do supabase-js não a conhece.
const COLUNAS: string = "id,tipo,numero,serie,status,ambiente,origem,origem_id,valor_total,created_at,xml_url,pdf_url,copias:notas_fiscais_arquivos(tipo,caminho)";

/** Filial ainda não emite: as notas são da matriz e não aparecem com uma filial selecionada. */
export function useNaMatriz(): boolean {
  const { empresaAtiva, matrizId } = useEmpresa();
  return !empresaAtiva || empresaAtiva === matrizId;
}

/**
 * Notas emitidas pela loja no período, com as cópias guardadas. O filtro por user_id é
 * obrigatório: a RLS deixa o admin do MecApp ler as notas de TODAS as lojas. Usa o id do
 * próprio usuário e empresa_id nulo (matriz), como useConfigFiscal.
 */
export function useNotasSaida(dias: { inicio: string; fim: string } | null, habilitado: boolean) {
  return useQuery({
    queryKey: [CHAVE, dias?.inicio, dias?.fim],
    enabled: habilitado && !!dias,
    // Nota emitida, consultada ou cancelada em outra tela: sempre lê de novo ao abrir.
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async (): Promise<NotaSaida[]> => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];
      const { de, ate } = instantesDoPeriodo(dias!);
      const notas: NotaSaida[] = [];
      for (let inicio = 0; ; inicio += POR_LEITURA) {
        const { data, error } = await supabase
          .from("notas_fiscais")
          .select(COLUNAS)
          .eq("user_id", user.id)
          .is("empresa_id", null)
          .gte("created_at", de)
          .lte("created_at", ate)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(inicio, inicio + POR_LEITURA - 1);
        if (error) throw error;
        const lidas = (data ?? []) as unknown as NotaSaida[];
        notas.push(...lidas.map((n) => ({ ...n, copias: n.copias ?? [] })));
        if (lidas.length < POR_LEITURA) return notas;
      }
    },
  });
}

/** Número das OS da página atual (origem_id não é chave estrangeira: não dá para embutir na leitura das notas). */
export function useNumerosOS(ids: string[]): Map<string, string> {
  const consulta = useQuery({
    queryKey: ["notas-saida-os", ids],
    enabled: ids.length > 0,
    queryFn: async (): Promise<[string, string][]> => {
      const { data, error } = await supabase.from("ordens_servico").select("id,numero_os").in("id", ids);
      if (error) throw error;
      return (data ?? []).map((o) => [o.id, o.numero_os]);
    },
  });
  return new Map(consulta.data ?? []);
}

/**
 * "Guardar cópia agora": a MESMA consulta dos painéis da OS e da venda (o servidor guarda o que
 * falta; nada é emitido). Não há função nem regra nova aqui.
 */
export function useGuardarCopia() {
  const { t } = useTranslation("configuracoes");
  const queryClient = useQueryClient();
  const nfse = useNfseOS(null, false).atualizar;
  const produtos = useNotaProdutosEmissao("", false).atualizar;
  const [guardando, setGuardando] = useState<string | null>(null);

  const guardar = async (nota: Pick<NotaSaida, "id" | "tipo">): Promise<void> => {
    setGuardando(nota.id);
    try {
      const r: CopiaDaConsulta = await (nota.tipo === "nfse" ? nfse : produtos).mutateAsync(nota.id);
      if (r?.copia?.pendentes.length === 0) toast.success(t("nfse.os.copia.guardada"));
      else toast.warning(t("nfse.os.copia.falhou"));
    } catch (err) {
      toast.error(motivoDaFalha(err, t("nfse.os.erroCarregar")));
    } finally {
      setGuardando(null);
      // A consulta pode ter mudado a nota: a lista e os painéis da OS/venda leem de novo.
      for (const chave of [CHAVE, "nfse-os", "nota-produtos-emitida"]) void queryClient.invalidateQueries({ queryKey: [chave] });
    }
  };
  return { guardando, guardar };
}
