import { useConfigFiscal } from "@/hooks/useConfigFiscal";
import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";
import { useFiscalVisivel } from "@/hooks/useFiscalVisivel";
import { useProducaoLoja } from "@/hooks/useProducaoLoja";
import { useProducaoProdutos } from "@/hooks/useProducaoProdutos";
import { useTermosFiscais } from "@/hooks/useTermosFiscais";
import { useUsoNotasFiscais } from "@/hooks/useUsoNotasFiscais";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { ambienteNfseOS } from "@/lib/fiscal/nfse";
import { lerPdvAoFechar, notaVendaDisponivel } from "@/lib/fiscal/pdvNota";
import { comCertificadoReal } from "@/lib/fiscal/producaoLoja";
import { nivelUso } from "@/lib/fiscal/usoNotas";

/**
 * A loja tem a nota de produtos disponível para a venda (Fiscal 9)? Junta as camadas que
 * o servidor confere. Sem o fiscal visível nenhuma consulta nova é feita; carregando ou
 * com erro = não disponível, e o PDV segue exatamente como sempre.
 */
export function useNotaVendaDisponivel() {
  const visivel = useFiscalVisivel();
  const { data: isAdmin } = useIsAdminMecApp();
  const { empresaAtiva, matrizId } = useEmpresa();
  const { config, salvar } = useConfigFiscal(visivel);
  const ambiente = ambienteNfseOS(config);
  const conectada = visivel && ambiente !== null;
  const dono = isAdmin === false;
  const producao = conectada && ambiente === "producao";
  const termos = useTermosFiscais(conectada && dono);
  const { data: uso } = useUsoNotasFiscais(conectada && dono);
  const producaoLoja = useProducaoLoja(producao);
  const producaoProdutos = useProducaoProdutos(producao);
  const certificado = producao && dono ? comCertificadoReal(config, producaoLoja.dados) : config;

  const disponivel = notaVendaDisponivel({
    visivel,
    isAdmin: isAdmin === true,
    ambiente,
    naMatriz: !empresaAtiva || empresaAtiva === matrizId,
    certificado: { status: certificado?.certificado_status, validade: certificado?.certificado_validade },
    hoje: dataBrasiliaISO(),
    termosAceitos: termos.aceitou,
    limiteAtingido: nivelUso(uso) === "limite",
    produtosLiberados: producaoProdutos.liberada,
    empresaRealAtiva: producaoLoja.etapa === "ativa",
  });

  return { disponivel, conectada, ambiente, config, producaoProdutos, aoFechar: lerPdvAoFechar(config?.pdv_ao_fechar), salvar };
}

export type NotaVendaDisponivel = ReturnType<typeof useNotaVendaDisponivel>;
