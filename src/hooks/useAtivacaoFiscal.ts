import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useConexaoEmissor } from "@/hooks/useConexaoEmissor";
import { useConfigFiscal } from "@/hooks/useConfigFiscal";
import { useConfiguracaoLoja } from "@/hooks/useConfiguracaoLoja";
import { useCscNfce } from "@/hooks/useCscNfce";
import { CHAVE_MEU_PAINEL_FISCAL, useMeuPainelFiscal } from "@/hooks/useMeuPainelFiscal";
import { useProducaoLoja } from "@/hooks/useProducaoLoja";
import { useTermosFiscais } from "@/hooks/useTermosFiscais";
import { useUsoNotasFiscais } from "@/hooks/useUsoNotasFiscais";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import type { EstadoAtivacao } from "@/lib/fiscal/ativacao";
import { pendenciasConexao } from "@/lib/fiscal/consultaCnpj";
import { ambienteConfigFiscal } from "@/lib/fiscal/nfse";
import { comCertificadoReal } from "@/lib/fiscal/producaoLoja";

const CHAVES = [["fiscal-config-matriz"], ["fiscal-meu-aceite-termos"], ["fiscal-csc-configurado"], ["fiscal-meu-uso"], ["fiscal-minha-producao"], CHAVE_MEU_PAINEL_FISCAL];

/**
 * Estado do assistente de ativação (Parte D, D5), todo lido do servidor. Ao
 * abrir, busca de novo mesmo que haja cache, para retomar no passo certo (ex.:
 * o dono continuou em outro aparelho). Só montar com o fiscal visível e na matriz.
 */
export function useAtivacaoFiscal() {
  const queryClient = useQueryClient();
  const { config: configSalva, carregando: carregandoConfig, erro: erroConfig, salvar } = useConfigFiscal(true);
  const { config: loja, loading: carregandoLoja, atualizarConfiguracao: atualizarLoja } = useConfiguracaoLoja();
  const termos = useTermosFiscais();
  const { configurado: csc } = useCscNfce(true);
  const { data: uso } = useUsoNotasFiscais(true);
  const conexao = useConexaoEmissor();
  // Só para dono: o admin (titular) não faz nenhuma chamada a mais.
  const producaoLoja = useProducaoLoja(true);
  const painelDono = useMeuPainelFiscal();
  const config = comCertificadoReal(configSalva, producaoLoja.dados);
  const [sincronizado, setSincronizado] = useState(false);

  const buscar = () =>
    Promise.all(CHAVES.map((queryKey) => queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false })));

  useEffect(() => {
    let montado = true;
    void buscar().finally(() => {
      if (montado) setSincronizado(true);
    });
    return () => {
      montado = false;
      // O que mudou aqui (termos, conexão, certificado) aparece no cartão das outras telas.
      void queryClient.invalidateQueries({ queryKey: CHAVE_MEU_PAINEL_FISCAL });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pendencias = carregandoLoja ? [] : pendenciasConexao(loja, config);
  const estado: EstadoAtivacao = {
    termosAceitos: termos.aceitou,
    dadosCompletos: !carregandoLoja && pendencias.length === 0,
    conectada: !!config?.spedy_company_id,
    certificadoStatus: config?.certificado_status ?? null,
    certificadoValidade: config?.certificado_validade ?? null,
    hoje: dataBrasiliaISO(),
  };

  return {
    carregando: !sincronizado || carregandoConfig || carregandoLoja || termos.carregando || producaoLoja.carregando,
    /** Sem conseguir ler, não dá para saber o passo: a tela pede para tentar de novo. */
    erro: !!erroConfig || !!termos.erroLeitura,
    buscar,
    estado,
    /** Em produção o assistente mostra a situação; o dono só pode trocar o certificado. */
    producao: ambienteConfigFiscal(config?.ambiente) === "producao",
    config,
    salvar,
    loja,
    carregandoLoja,
    atualizarLoja,
    pendencias,
    /** true/false; null = não deu para conferir. */
    cscConfigurado: csc.data ?? null,
    uso: uso ?? null,
    conexao,
    /** Nota REAL na loja do dono (D3). */
    producaoLoja,
    /** Fiscal simples: pedido de nota real e plano. null = admin, erro ou carregando. */
    painelDono: painelDono.data ?? null,
  };
}

export type AtivacaoFiscal = ReturnType<typeof useAtivacaoFiscal>;

/** Props comuns dos passos. */
export interface PropsPasso {
  ativacao: AtivacaoFiscal;
  onVoltar: () => void;
  onContinuar: () => void;
}
