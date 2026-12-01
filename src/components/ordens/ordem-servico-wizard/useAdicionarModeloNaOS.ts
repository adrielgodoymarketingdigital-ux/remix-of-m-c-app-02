import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { useCatalogoDispositivosCustom } from "@/hooks/useCatalogoDispositivosCustom";
import type { useCatalogoDispositivosOcultos } from "@/hooks/useCatalogoDispositivosOcultos";
import { ocultoDiretamente } from "@/lib/ordemServico/catalogoOcultos";
import {
  NOVO_MODELO_MAX,
  NOVO_MODELO_MIN,
  podeAdicionarModelo,
  validarNovoModelo,
} from "@/lib/ordemServico/novoModeloCatalogo";

type CriarCatalogo = ReturnType<typeof useCatalogoDispositivosCustom>["criar"];
type Ocultos = Pick<ReturnType<typeof useCatalogoDispositivosOcultos>, "conjunto" | "reexibirSeOculto">;

interface ContextoModelo {
  tipo: string;
  marca: string;
  /** Marcas da lista do tipo (fixas + da loja). */
  marcas: readonly string[];
  /** Modelos já existentes deste tipo + marca (fixos + da loja), INCLUSIVE os ocultos. */
  modelosExistentes: readonly string[];
}

/**
 * Props do "Adicionar novo modelo" para o ComboboxComTextoLivre do Modelo.
 * `criar` tem de ser da MESMA instância de useCatalogoDispositivosCustom que
 * alimenta a lista: é ela que recarrega e mostra o modelo novo na hora.
 *
 * Com `ocultos`: digitar um modelo que a loja ocultou é intenção explícita de
 * usá-lo — o dono vê o modelo voltar a aparecer (e um aviso); funcionário e
 * gerente, que não mexem no catálogo, só o usam nesta OS (fica "(oculto)").
 */
export function useAdicionarModeloNaOS(criar: CriarCatalogo, ocultos?: Ocultos) {
  const { t } = useTranslation("servicos");

  return ({ tipo, marca, marcas, modelosExistentes }: ContextoModelo) => {
    if (!podeAdicionarModelo(tipo, marca, marcas)) {
      return { dicaAdicionarIndisponivel: t("novoModeloOS.escolhaMarcaPrimeiro") };
    }
    const onAdicionarNovo = async (nomeDigitado: string): Promise<string | null> => {
      const r = validarNovoModelo(nomeDigitado, modelosExistentes);
      if (r.ok === false) {
        if (r.motivo === "duplicado" && r.existente) {
          const escopo = { tipoValor: tipo, marcaNome: marca };
          if (ocultos && ocultoDiretamente(ocultos.conjunto, "modelo", r.existente, escopo)) {
            const reexibido = await ocultos.reexibirSeOculto({ nivel: "modelo", nome: r.existente, escopo });
            toast.info(reexibido ? t("catalogoDispositivos.ocultar.reexibido", { nome: r.existente }) : t("novoModeloOS.duplicado"));
            return r.existente;
          }
          toast.info(t("novoModeloOS.duplicado"));
          return r.existente;
        }
        if (r.motivo === "curto") toast.error(t("novoModeloOS.curto", { min: NOVO_MODELO_MIN }));
        else if (r.motivo === "longo") toast.error(t("novoModeloOS.longo", { max: NOVO_MODELO_MAX }));
        else toast.error(t("novoModeloOS.vazio"));
        return null;
      }
      try {
        // Em falha (rede/RLS) o hook já mostra o toast de erro e devolve null.
        const criado = await criar("modelo", r.nome, { tipoValor: tipo, marcaNome: marca });
        // Ocultação antiga com o mesmo nome (de um item que já não existe) não esconde o novo.
        if (criado && ocultos) await ocultos.reexibirSeOculto({ nivel: "modelo", nome: criado.nome, escopo: { tipoValor: tipo, marcaNome: marca } });
        return criado ? criado.nome : null;
      } catch (error) {
        // Só quando o hook lança antes de tentar (sem usuário identificado).
        console.error("Erro ao adicionar modelo ao catálogo:", error);
        toast.error(t("novoModeloOS.erroSalvar"));
        return null;
      }
    };
    return { onAdicionarNovo, rotuloAdicionar: t("novoModeloOS.adicionar") };
  };
}
