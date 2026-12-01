import {
  OPCAO_OUTRA,
  getCoresPorMarca,
  getMarcasPorTipo,
  getModelosPorMarca,
} from "../../data/catalogoDispositivos.ts";
import { CONJUNTO_VAZIO, filtrarOpcoesOcultas, type ConjuntoOcultos } from "./catalogoOcultos.ts";

/**
 * Listas de marca, modelo e cor do formulário de um aparelho, pela mesma regra
 * nas três telas (aparelho 1 do assistente, aparelhos adicionais e OS
 * simplificada): marca "Outra" ou tipo sem marcas = texto livre, e aí modelo e
 * cor também não têm lista. Os cadastros próprios da loja chegam já buscados
 * para este tipo/marca.
 *
 * Com `ocultos`, tira o que a loja ocultou no Catálogo de Dispositivos (o item
 * ou o pai), menos o valor ATUAL de cada campo (edição de OS), que fica e vai
 * em *OcultasMantidas para ganhar "(oculto)". "Tudo oculto" = lista vazia =
 * texto livre, como um tipo sem catálogo.
 */
export interface OpcoesCatalogoDispositivo {
  marcas: string[];
  marcasCustom: string[];
  marcaEhTextoLivre: boolean;
  modelos: string[];
  modelosCustom: string[];
  cores: string[];
  coresCustom: string[];
  marcasOcultasMantidas: string[];
  modelosOcultosMantidos: string[];
  coresOcultasMantidas: string[];
  /** Modelos SEM a ocultação: o "+ Adicionar modelo" acha duplicado também entre os ocultos. */
  todosModelos: string[];
}

export interface OcultosNoFormulario {
  conjunto: ConjuntoOcultos;
  atuais?: { marca?: string | null; modelo?: string | null; cor?: string | null };
}

export function opcoesCatalogoDispositivo(
  tipo: string,
  marca: string,
  custom: { marcas: string[]; modelos: string[]; cores: string[] },
  ocultos?: OcultosNoFormulario,
): OpcoesCatalogoDispositivo {
  const c = ocultos?.conjunto ?? CONJUNTO_VAZIO;
  const atuais = ocultos?.atuais ?? {};
  const escopoTipo = { tipoValor: tipo };
  const escopoMarca = { tipoValor: tipo, marcaNome: marca };

  const mFixas = filtrarOpcoesOcultas(getMarcasPorTipo(tipo), c, "marca", escopoTipo, atuais.marca);
  const mCustom = filtrarOpcoesOcultas(custom.marcas, c, "marca", escopoTipo, atuais.marca);
  const marcaEhTextoLivre = marca === OPCAO_OUTRA || (mFixas.visiveis.length === 0 && mCustom.visiveis.length === 0);

  const modelosFixos = marcaEhTextoLivre ? [] : getModelosPorMarca(tipo, marca);
  const modelosCustom = marcaEhTextoLivre ? [] : custom.modelos;
  const moFixos = filtrarOpcoesOcultas(modelosFixos, c, "modelo", escopoMarca, atuais.modelo);
  const moCustom = filtrarOpcoesOcultas(modelosCustom, c, "modelo", escopoMarca, atuais.modelo);
  const coFixas = filtrarOpcoesOcultas(marcaEhTextoLivre ? [] : getCoresPorMarca(tipo, marca), c, "cor", escopoMarca, atuais.cor);
  const coCustom = filtrarOpcoesOcultas(marcaEhTextoLivre ? [] : custom.cores, c, "cor", escopoMarca, atuais.cor);

  const unicos = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  return {
    marcas: mFixas.visiveis,
    marcasCustom: mCustom.visiveis,
    marcaEhTextoLivre,
    modelos: moFixos.visiveis,
    modelosCustom: moCustom.visiveis,
    cores: coFixas.visiveis,
    coresCustom: coCustom.visiveis,
    marcasOcultasMantidas: unicos(mFixas.ocultasMantidas, mCustom.ocultasMantidas),
    modelosOcultosMantidos: unicos(moFixos.ocultasMantidas, moCustom.ocultasMantidas),
    coresOcultasMantidas: unicos(coFixas.ocultasMantidas, coCustom.ocultasMantidas),
    todosModelos: [...modelosFixos, ...modelosCustom],
  };
}
