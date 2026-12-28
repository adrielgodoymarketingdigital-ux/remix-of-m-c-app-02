import { useState } from "react";
import { toast } from "sonner";
import type { EmpresaPeloCnpjProps } from "@/components/fiscal/EmpresaPeloCnpj";
import type { PreviaDadosCnpjProps } from "@/components/fiscal/PreviaDadosCnpj";
import { useConsultaCnpj } from "@/hooks/useConsultaCnpj";
import { tipoDocumentoLoja } from "@/lib/documentoLoja";
import { cnpjCom14Digitos, formatarCnpj, soDigitosCnpj } from "@/lib/fiscal/cnpj";
import {
  alternarSelecao,
  buscarPrevia,
  confirmarPrevia,
  previaFiscal,
  previaLoja,
  type Escolha,
  type EstadoBusca,
  type ValoresFiscais,
} from "@/lib/fiscal/consultaCnpj";
import type { ConfiguracaoLoja } from "@/types/configuracao-loja";

interface Opcoes {
  /** configuracoes_loja da matriz. */
  loja: ConfiguracaoLoja | null;
  carregandoLoja: boolean;
  atualizarLoja: (dados: Partial<ConfiguracaoLoja>) => Promise<boolean>;
  /** Filial: não busca nem grava. */
  bloqueado: boolean;
  /** Campos desligados por outro motivo (carregando, salvando). */
  desabilitado: boolean;
  /** Regime, CNAE e município que estão na tela. */
  valoresFiscais: ValoresFiscais;
  /** Grava os dados fiscais escolhidos na prévia. Lança Error com texto para a tela. */
  salvarFiscal: (escolhidos: Escolha["fiscal"]) => Promise<void>;
}

/**
 * "Dados da empresa" pelo CNPJ: busca, prévia e gravação do que foi marcado.
 * Usado pela tela Fiscal e pelo assistente de ativação. O cadastro vai para
 * Dados da loja (só se a loja ainda não tem CNPJ); o fiscal, por salvarFiscal.
 */
export function useDadosEmpresaFiscal(o: Opcoes) {
  const consulta = useConsultaCnpj();
  const [cnpjDigitado, setCnpjDigitado] = useState("");
  const [busca, setBusca] = useState<EstadoBusca>({ fase: "ocioso" });
  const [aplicando, setAplicando] = useState(false);

  // Perfil da loja em CPF: nota fiscal exige CNPJ; o cnpj antigo da linha não vale.
  const perfilCpf = !o.carregandoLoja && tipoDocumentoLoja(o.loja) === "cpf";
  const temCnpjLoja = !perfilCpf && cnpjCom14Digitos(o.loja?.cnpj);

  const buscar = async () => {
    if (o.bloqueado || perfilCpf) return;
    const cnpj = soDigitosCnpj(temCnpjLoja ? o.loja?.cnpj : cnpjDigitado);
    setBusca({ fase: "ocioso" });
    // Com CNPJ na loja, a busca daqui só propõe os dados fiscais (o cadastro se edita em Dados da loja).
    const proximo = await buscarPrevia(cnpj, (c) => consulta.mutateAsync(c), (dados) =>
      temCnpjLoja
        ? previaFiscal(o.valoresFiscais, dados)
        : [...previaLoja(o.loja ?? {}, dados), ...previaFiscal(o.valoresFiscais, dados)],
    );
    setBusca(proximo);
  };

  const aplicar = async () => {
    if (o.bloqueado || perfilCpf || busca.fase !== "previa") return;
    setAplicando(true);
    try {
      const ok = await confirmarPrevia(busca, async (escolha, cnpj) => {
        if (!temCnpjLoja) {
          const okLoja = await o.atualizarLoja({ cnpj, ...escolha.loja });
          if (!okLoja) {
            toast.error("Não foi possível salvar em Dados da loja. Nada foi alterado na configuração fiscal.");
            return false;
          }
        }
        if (Object.keys(escolha.fiscal).length > 0) {
          try {
            await o.salvarFiscal(escolha.fiscal);
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Não foi possível salvar a configuração fiscal.";
            toast.error(temCnpjLoja ? msg : `CNPJ e dados da loja salvos, mas os dados fiscais não: ${msg}`);
            return false;
          }
        }
        return true;
      });
      if (ok) {
        toast.success("Dados aplicados e salvos.");
        setBusca({ fase: "ocioso" });
        setCnpjDigitado("");
      }
    } finally {
      setAplicando(false);
    }
  };

  const propsEmpresa: Omit<EmpresaPeloCnpjProps, "previa"> = {
    cnpjLoja: o.loja?.cnpj ?? null,
    razaoSocialLoja: o.loja?.razao_social ?? null,
    cnpjDigitado,
    onCnpjDigitado: (v) => {
      setCnpjDigitado(v);
      if (busca.fase !== "ocioso") setBusca({ fase: "ocioso" });
    },
    buscando: consulta.isPending,
    desabilitado: o.desabilitado || o.carregandoLoja || aplicando,
    erroBusca: busca.fase === "erro" ? busca.mensagem : null,
    onBuscar: () => void buscar(),
  };

  /** null = sem prévia para mostrar. */
  const propsPrevia: PreviaDadosCnpjProps | null = busca.fase === "previa"
    ? {
        dados: busca.dados,
        itens: busca.itens,
        selecionados: busca.selecionados,
        onAlternar: (chave) =>
          setBusca((b) => (b.fase === "previa" ? { ...b, selecionados: alternarSelecao(b.selecionados, chave) } : b)),
        onAplicar: () => void aplicar(),
        onCancelar: () => setBusca({ fase: "ocioso" }),
        aplicando,
        mostrarRegime: true,
        textoAplicar: "Aplicar e salvar",
        permitirSemItens: !temCnpjLoja,
        observacao: temCnpjLoja
          ? undefined
          : `O CNPJ ${formatarCnpj(busca.cnpj)} será gravado em Dados da loja; os itens marcados também.`,
      }
    : null;

  return { perfilCpf, propsEmpresa, propsPrevia };
}
