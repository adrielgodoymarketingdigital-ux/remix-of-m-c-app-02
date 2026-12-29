// Validação do corpo de fiscal-config-salvar: pura (sem rede nem banco), testada
// em validarCorpo.test.ts. Aceita SÓ a lista fixa de campos; qualquer outro
// (user_id, empresa_id, ambiente, ativo, spedy_company_id...) faz a chamada
// inteira ser recusada — o user_id vem do token; ambiente/ativo só têm valor
// inicial na criação e nunca mudam por esta função.
import { ATIVIDADES_SIMPLES_NFSE, atividadeSimplesValida } from "../_shared/fiscal/reformaTributaria.ts";

export const CAMPOS_PERMITIDOS = [
  "regime_tributario",
  "cnae",
  "codigo_ibge_municipio",
  "serie_nfse",
  "serie_nfe",
  "serie_nfce",
  // Fase 4 (NFS-e da OS). Tributação nacional: 6 dígitos; serviço municipal: 3 dígitos
  // (formato confirmado pela Spedy em 2026-12-17). NBS e item da lista: texto livre.
  "nfse_codigo_tributacao_nacional",
  "nfse_codigo_servico_municipal",
  "nfse_codigo_nbs",
  "nfse_item_lista_servico",
  "nfse_aliquota_simples",
  "nfse_revisado_contador",
  // Reforma tributária: simplesNacionalActivity da NFS-e (ME/EPP). Só um dos 9
  // valores da Spedy; vazio/null limpa. Nenhum valor sugerido (decisão do contador).
  "nfse_atividade_simples",
  // Fiscal 9: cartão já marcado ao fechar a venda no PDV. Não é dado fiscal da nota.
  "pdv_ao_fechar",
] as const;

export const OPCOES_PDV_AO_FECHAR = ["perguntar", "emitir", "so_fechar"] as const;

/** Únicos campos booleanos (o resto é texto ou null). */
const BOOLEANOS: readonly string[] = ["nfse_revisado_contador"];

export type CampoPermitido = typeof CAMPOS_PERMITIDOS[number];
export type DadosConfigFiscal = Partial<Record<CampoPermitido, string | boolean | null>>;

export const REGIMES = ["mei", "simples_nacional", "lucro_presumido", "lucro_real"] as const;

export type ResultadoValidacao = { ok: true; dados: DadosConfigFiscal } | { ok: false; erro: string };

const ROTULOS: Record<CampoPermitido, string> = {
  regime_tributario: "Regime tributário",
  cnae: "CNAE",
  codigo_ibge_municipio: "Código IBGE do município",
  serie_nfse: "Série da NFS-e",
  serie_nfe: "Série da NF-e",
  serie_nfce: "Série da NFC-e",
  nfse_codigo_tributacao_nacional: "Código de tributação nacional",
  nfse_codigo_servico_municipal: "Código do serviço no município",
  nfse_codigo_nbs: "Código NBS",
  nfse_item_lista_servico: "Item da lista de serviços",
  nfse_aliquota_simples: "Alíquota do Simples Nacional sobre serviços",
  nfse_revisado_contador: "Revisado pelo contador",
  nfse_atividade_simples: "Atividade do Simples Nacional",
  pdv_ao_fechar: "Ao fechar a venda",
};

/** Validação leve de NBS e item da lista: sem espaço e tamanho razoável; o valor fica como digitado. */
const codigoNfse = (v: string) => (/^\S{1,30}$/.test(v) ? { valor: v } : { erro: "use até 30 caracteres, sem espaço" });

/**
 * Código só de dígitos com tamanho fixo. Aceita como a loja digitar (pontos,
 * espaços, hífen ou barra são tirados: "01.07.01" -> "010701"); grava só os dígitos.
 * Mesma regra em src/lib/fiscal/nfse.ts (codigoSoDigitos); se mudar uma, mude a outra.
 */
const codigoDigitos = (tamanho: number) => (v: string) => {
  const digitos = v.replace(/[.\s\-/]/g, "");
  return new RegExp(`^\\d{${tamanho}}$`).test(digitos)
    ? { valor: digitos }
    : { erro: `deve ter ${tamanho} dígitos, só números` };
};

/** Texto já sem espaços nas pontas (não vazio) -> valor a gravar, ou mensagem de erro. */
const REGRAS: Record<CampoPermitido, (v: string) => { valor: string } | { erro: string }> = {
  regime_tributario: (v) =>
    (REGIMES as readonly string[]).includes(v) ? { valor: v } : { erro: `deve ser um de: ${REGIMES.join(", ")}` },
  // Aceita a máscara (9511-8/00); grava só os dígitos.
  cnae: (v) => {
    const digitos = v.replace(/\D/g, "");
    return /^[\d.\-/\s]+$/.test(v) && digitos.length === 7 ? { valor: digitos } : { erro: "deve ter 7 dígitos" };
  },
  codigo_ibge_municipio: (v) => (/^\d{7}$/.test(v) ? { valor: v } : { erro: "deve ter 7 dígitos" }),
  // NFS-e: cada município tem seu padrão (ex.: 1, A1, RPS).
  serie_nfse: (v) => (/^[A-Za-z0-9]{1,5}$/.test(v) ? { valor: v.toUpperCase() } : { erro: "use até 5 letras ou números" }),
  serie_nfe: (v) => (/^\d{1,3}$/.test(v) ? { valor: v } : { erro: "use de 1 a 3 dígitos" }),
  serie_nfce: (v) => (/^\d{1,3}$/.test(v) ? { valor: v } : { erro: "use de 1 a 3 dígitos" }),
  nfse_codigo_tributacao_nacional: codigoDigitos(6),
  nfse_codigo_servico_municipal: codigoDigitos(3),
  nfse_codigo_nbs: codigoNfse,
  nfse_item_lista_servico: codigoNfse,
  // Percentual (6 ou 6,5 ou 6.25): maior que 0, até 100, até 2 casas. Grava com ponto.
  nfse_aliquota_simples: (v) => {
    const t = v.replace(",", ".");
    const n = Number(t);
    return /^\d{1,3}(\.\d{1,2})?$/.test(t) && n > 0 && n <= 100 ? { valor: t } : { erro: "informe um percentual entre 0 e 100 (ex.: 6 ou 6,5)" };
  },
  nfse_revisado_contador: () => ({ erro: "envie true ou false" }),
  // Exatamente como a Spedy escreve (maiúsculas importam): a coluna tem CHECK com a mesma lista.
  nfse_atividade_simples: (v) =>
    atividadeSimplesValida(v) ? { valor: v } : { erro: `deve ser um de: ${ATIVIDADES_SIMPLES_NFSE.join(", ")}` },
  pdv_ao_fechar: (v) =>
    (OPCOES_PDV_AO_FECHAR as readonly string[]).includes(v) ? { valor: v } : { erro: `deve ser um de: ${OPCOES_PDV_AO_FECHAR.join(", ")}` },
};

export function validarCorpo(corpo: unknown): ResultadoValidacao {
  if (corpo === null || typeof corpo !== "object" || Array.isArray(corpo)) {
    return { ok: false, erro: "Corpo inválido: envie um objeto JSON." };
  }

  const chaves = Object.keys(corpo);
  const proibidas = chaves.filter((c) => !(CAMPOS_PERMITIDOS as readonly string[]).includes(c));
  if (proibidas.length > 0) {
    return { ok: false, erro: `Campos não permitidos: ${proibidas.join(", ")}.` };
  }

  const dados: DadosConfigFiscal = {};
  for (const campo of chaves as CampoPermitido[]) {
    const bruto = (corpo as Record<string, unknown>)[campo];
    if (BOOLEANOS.includes(campo)) {
      if (typeof bruto !== "boolean") return { ok: false, erro: `${ROTULOS[campo]}: envie true ou false.` };
      dados[campo] = bruto;
      continue;
    }
    // Coluna sem vazio: limpar volta ao padrão.
    if (campo === "pdv_ao_fechar" && (bruto === null || (typeof bruto === "string" && bruto.trim() === ""))) {
      dados[campo] = "perguntar";
      continue;
    }
    if (bruto === null) {
      dados[campo] = null;
      continue;
    }
    if (typeof bruto !== "string") {
      return { ok: false, erro: `${ROTULOS[campo]}: envie texto ou null.` };
    }
    const texto = bruto.trim();
    if (texto === "") {
      dados[campo] = null;
      continue;
    }
    const r = REGRAS[campo](texto);
    if ("erro" in r) return { ok: false, erro: `${ROTULOS[campo]}: ${r.erro}.` };
    dados[campo] = r.valor;
  }
  return { ok: true, dados };
}
