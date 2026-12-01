import { TIPOS_DISPOSITIVO_OS } from "@/data/catalogoDispositivos";
import { useCatalogoDispositivosCustom } from "@/hooks/useCatalogoDispositivosCustom";
import { useCatalogoDispositivosOcultos } from "@/hooks/useCatalogoDispositivosOcultos";
import { filtrarTiposOcultos } from "@/lib/ordemServico/catalogoOcultos";
import { opcoesCatalogoDispositivo } from "@/lib/ordemServico/opcoesCatalogoDispositivo";
import { useAdicionarModeloNaOS } from "./useAdicionarModeloNaOS";

interface ValoresAparelho {
  tipo: string;
  marca: string;
  modelo: string;
  cor: string;
}

/**
 * Listas de Tipo/Marca/Modelo/Cor de UM aparelho na criação/edição de OS, já
 * sem o que a loja ocultou no Catálogo de Dispositivos — o mesmo nas três
 * telas (aparelho 1 do assistente, aparelhos adicionais, OS simplificada).
 * O valor atual de cada campo fica na lista mesmo oculto (edição), marcado.
 * Sem a tabela de ocultos no banco, as listas são as de sempre.
 */
export function useCatalogoNaOS({ tipo, marca, modelo, cor }: ValoresAparelho) {
  const { getTiposCustom, getMarcasCustom, getModelosCustom, getCoresCustom, criar } = useCatalogoDispositivosCustom();
  const ocultos = useCatalogoDispositivosOcultos();
  const propsAdicionarModelo = useAdicionarModeloNaOS(criar, ocultos);

  const tipos = filtrarTiposOcultos(TIPOS_DISPOSITIVO_OS, getTiposCustom(), ocultos.conjunto, tipo);
  const opcoes = opcoesCatalogoDispositivo(
    tipo,
    marca,
    {
      marcas: getMarcasCustom(tipo).map((r) => r.nome),
      modelos: getModelosCustom(tipo, marca).map((r) => r.nome),
      cores: getCoresCustom(tipo, marca).map((r) => r.nome),
    },
    { conjunto: ocultos.conjunto, atuais: { marca, modelo, cor } },
  );
  const adicionarModelo = propsAdicionarModelo({
    tipo,
    marca,
    marcas: [...opcoes.marcas, ...opcoes.marcasCustom],
    modelosExistentes: opcoes.todosModelos,
  });

  return { tipos, opcoes, adicionarModelo };
}
