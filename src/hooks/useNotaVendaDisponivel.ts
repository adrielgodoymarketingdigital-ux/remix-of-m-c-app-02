import { useConfigFiscal } from "@/hooks/useConfigFiscal";
import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";
import { useModoFiscal } from "@/hooks/useMeuPainelFiscal";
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
  const { modo } = useModoFiscal();
  const visivel = modo === "completo";
  // Perdeu o acesso, mas tem nota real: vê, baixa e cancela as notas; não emite.
  const soConsulta = modo === "consulta";
  const { data: isAdmin } = useIsAdminMecApp();
  const { empresaAtiva, matrizId } = useEmpresa();
  const { config, salvar } = useConfigFiscal(visivel || soConsulta);
  const ambiente = ambienteNfseOS(config);
  const conectada = (visivel || soConsulta) && ambiente !== null;
  const podeEmitir = visivel && ambiente !== null;
  const dono = isAdmin === false;
  const producao = podeEmitir && ambiente === "producao";
  const termos = useTermosFiscais(podeEmitir && dono);
  const { data: uso } = useUsoNotasFiscais(podeEmitir && dono);
  const producaoLoja = useProducaoLoja(producao);
  const producaoProdutos = useProducaoProdutos(producao);
  const certificado = producao && dono ? comCertificadoReal(config, producaoLoja.dados) : config;

  const camadas = {
    visivel,
    isAdmin: isAdmin === true,
    ambiente,
    naMatriz: !empresaAtiva || empresaAtiva === matrizId,
    certificado: { status: certificado?.certificado_status, validade: certificado?.certificado_validade },
    hoje: dataBrasiliaISO(),
    termosAceitos: termos.aceitou,
    limiteAtingido: producao && nivelUso(uso) === "limite",
    produtosLiberados: producaoProdutos.liberada,
    empresaRealAtiva: producaoLoja.etapa === "ativa",
  };
  const disponivel = notaVendaDisponivel(camadas);
  /** A loja emitiria, mas o limite do mês acabou: a tela explica por que a nota sumiu. */
  const noLimite = !disponivel && notaVendaDisponivel({ ...camadas, limiteAtingido: false });

  return { disponivel, noLimite, soConsulta, conectada, ambiente, config, producaoProdutos, aoFechar: lerPdvAoFechar(config?.pdv_ao_fechar), salvar };
}

export type NotaVendaDisponivel = ReturnType<typeof useNotaVendaDisponivel>;
