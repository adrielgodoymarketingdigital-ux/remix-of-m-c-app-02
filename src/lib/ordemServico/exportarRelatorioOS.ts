import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import type { OrdemServico } from "../../hooks/useOrdensServico.ts";
import { juntarDispositivos, juntarImeis, type ResumoDispositivoAdicional } from "./dispositivosAdicionaisOS.ts";
import { ORIGEM_LABELS, MIDIA_LABELS } from "./origemClienteOS.ts";

/**
 * Colunas e valores do relatório CSV de OS (DialogExportarRelatorio).
 * Módulo puro (sem React nem banco), testado com Deno em exportarRelatorioOS.test.ts.
 * A ordem de COLUNAS_DISPONIVEIS é a ordem das colunas no arquivo.
 */
export const COLUNAS_DISPONIVEIS = [
  { id: "numero_os", label: "Nº OS" },
  { id: "created_at", label: "Data de Entrada" },
  { id: "data_saida", label: "Data de Saída" },
  { id: "cliente", label: "Cliente" },
  { id: "telefone", label: "Telefone" },
  { id: "origem_cliente", label: "Origem do Cliente" },
  { id: "tipo_midia", label: "Tipo de Mídia" },
  { id: "dispositivo", label: "Dispositivo" },
  { id: "imei", label: "IMEI / Série" },
  { id: "defeito_relatado", label: "Defeito Relatado" },
  { id: "status", label: "Status" },
  { id: "total", label: "Valor Total" },
  { id: "localizacao_fisica", label: "Localização Física" },
];

/** Relatório padrão: não incluir as colunas opcionais (origem, mídia...). */
export const COLUNAS_PADRAO = ["numero_os", "created_at", "cliente", "dispositivo", "defeito_relatado", "status", "total"];

/** Rótulo do mapa; código fora do mapa sai cru; nulo/vazio sai vazio. */
function rotulo(mapa: Record<string, string>, valor: string | null | undefined): string {
  if (!valor) return "";
  return Object.prototype.hasOwnProperty.call(mapa, valor) ? mapa[valor] : valor;
}

export function resolverValorColuna(
  ordem: OrdemServico,
  colId: string,
  statusLabel: string,
  adicionais?: ResumoDispositivoAdicional[],
): string {
  switch (colId) {
    case "numero_os":
      return ordem.numero_os || "";
    case "created_at":
      return ordem.created_at
        ? format(new Date(ordem.created_at), "dd/MM/yyyy HH:mm", { locale: ptBR })
        : "";
    case "data_saida":
      return ordem.data_saida
        ? format(new Date(ordem.data_saida), "dd/MM/yyyy", { locale: ptBR })
        : "";
    case "cliente":
      return ordem.cliente?.nome || "";
    case "telefone":
      return ordem.cliente?.telefone || "";
    case "origem_cliente":
      return rotulo(ORIGEM_LABELS, ordem.origem_cliente);
    case "tipo_midia":
      return rotulo(MIDIA_LABELS, ordem.tipo_midia);
    case "dispositivo":
      return juntarDispositivos([ordem.dispositivo_marca, ordem.dispositivo_modelo].filter(Boolean).join(" ") || "", adicionais, " / ");
    case "imei":
      return juntarImeis(ordem.dispositivo_imei || ordem.dispositivo_numero_serie || "", adicionais);
    case "defeito_relatado":
      return ordem.defeito_relatado || "";
    case "status":
      return statusLabel;
    case "total":
      return ordem.total != null ? String(ordem.total).replace(".", ",") : "";
    case "localizacao_fisica":
      return ordem.localizacao_fisica || "";
    default:
      return "";
  }
}
