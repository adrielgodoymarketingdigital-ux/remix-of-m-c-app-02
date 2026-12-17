import type { TermoGarantiaConfig, LayoutOSConfig } from "@/types/configuracao-loja";
import { formatarDocumento } from "./formatarDocumento.ts";

export interface TermoDispositivoVars {
  cliente?: string;
  cpf?: string;
  telefone?: string;
  dispositivo?: string;
  imei?: string;
  numero_serie?: string;
  cor?: string;
  capacidade?: string;
  condicao?: string;
  garantia_meses?: string;
  valor?: string;
  data_venda?: string;
  loja?: string;
  loja_telefone?: string;
  /** Documento da loja (CNPJ ou, com perfil em CPF, o CPF). */
  loja_cnpj?: string;
  /** "cpf": o rótulo "CNPJ:" colado em {{loja_cnpj}} vira "CPF:". Ausente = CNPJ (igual a antes). */
  loja_documento_tipo?: "cnpj" | "cpf";
  loja_endereco?: string;
}

interface SecaoTermoBasica {
  visivel: boolean;
  conteudo: string;
}

interface TermoGarantiaDispositivoConfigBasico {
  modo?: "livre" | "secoes";
  secoes_com_garantia?: SecaoTermoBasica[];
  secoes_sem_garantia?: SecaoTermoBasica[];
  termo_com_garantia?: string;
  termo_sem_garantia?: string;
}

/**
 * Resolve o texto base do termo de garantia para dispositivos.
 * Prioridade: se modo === "secoes" (ou se há seções salvas), constrói o texto
 * a partir das seções visíveis. Caso contrário, usa o texto livre.
 */
export const resolverTextoTermoDispositivo = (
  termoConfig: TermoGarantiaDispositivoConfigBasico | null | undefined,
  temGarantia: boolean,
  textoPadraoComGarantia: string,
  textoPadraoSemGarantia: string
): string => {
  if (!termoConfig) {
    return temGarantia ? textoPadraoComGarantia : textoPadraoSemGarantia;
  }

  // Modo explicitamente "livre" → sempre usa texto livre
  if (termoConfig.modo === "livre") {
    const textoLivre = temGarantia
      ? termoConfig.termo_com_garantia
      : termoConfig.termo_sem_garantia;
    return textoLivre || (temGarantia ? textoPadraoComGarantia : textoPadraoSemGarantia);
  }

  // Modo "secoes" (explícito ou padrão quando há seções salvas)
  const secoes = temGarantia
    ? termoConfig.secoes_com_garantia
    : termoConfig.secoes_sem_garantia;

  if (secoes?.length) {
    return secoes
      .filter((s) => s.visivel)
      .map((s) => s.conteudo.trim())
      .join("\n\n");
  }

  // Fallback: texto livre se não há seções
  const textoLivre = temGarantia
    ? termoConfig.termo_com_garantia
    : termoConfig.termo_sem_garantia;

  return textoLivre || (temGarantia ? textoPadraoComGarantia : textoPadraoSemGarantia);
};

/**
 * Remove o bloco fixo "1. GARANTIA LEGAL (CDC - Lei 8.078/90)... 90 dias..." do texto
 * quando há garantia contratual ativa, para que apenas o prazo escolhido (garantia_meses)
 * apareça no termo — evitando a impressão simultânea de "90 dias" e do prazo selecionado.
 */
const removerBlocoGarantiaLegal90Dias = (texto: string): string => {
  return texto
    .replace(/1\.\s*GARANTIA LEGAL[\s\S]*?(?=\n\s*\n2\.|\n\s*\n[A-Z0-9])/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

export const formatarTermoDispositivo = (texto: string, vars: TermoDispositivoVars): string => {
  const semBlocoLegal = vars.garantia_meses
    ? removerBlocoGarantiaLegal90Dias(texto)
    : texto;
  // Loja com CPF: "CNPJ: {{loja_cnpj}}" dos textos padrão (e dos salvos pela loja) vira "CPF: ...".
  const textoBase = vars.loja_documento_tipo === "cpf"
    ? semBlocoLegal.replace(/CNPJ(\s*:?\s*)\{\{loja_cnpj\}\}/g, "CPF$1{{loja_cnpj}}")
    : semBlocoLegal;

  return textoBase
    .replace(/\{\{cliente\}\}/g, vars.cliente || 'Cliente')
    .replace(/\{\{cpf\}\}/g, formatarDocumento(vars.cpf) || '—')
    .replace(/\{\{telefone\}\}/g, vars.telefone || '—')
    .replace(/\{\{dispositivo\}\}/g, vars.dispositivo || 'Dispositivo')
    .replace(/\{\{imei\}\}/g, vars.imei && vars.imei.trim() ? vars.imei : '')
    .replace(/\{\{numero_serie\}\}/g, vars.numero_serie || '—')
    .replace(/\{\{cor\}\}/g, vars.cor || '—')
    .replace(/\{\{capacidade\}\}/g, vars.capacidade || '—')
    .replace(/\{\{condicao\}\}/g, vars.condicao && vars.condicao.trim() ? vars.condicao : '')
    .replace(/\{\{garantia_meses\}\}/g, vars.garantia_meses || '—')
    .replace(/\{\{valor\}\}/g, vars.valor || '—')
    .replace(/\{\{data_venda\}\}/g, vars.data_venda || '—')
    .replace(/\{\{loja\}\}/g, vars.loja || 'Loja')
    .replace(/\{\{loja_telefone\}\}/g, vars.loja_telefone || '—')
    .replace(/\{\{loja_cnpj\}\}/g, formatarDocumento(vars.loja_cnpj) || '—')
    .replace(/\{\{loja_endereco\}\}/g, vars.loja_endereco || '—');
};

// Valores padrão para os termos de garantia
export const TERMOS_PADRAO: TermoGarantiaConfig = {
  termo_90_dias:
    "Este serviço possui garantia de {{dias}} ({{dias_extenso}}) dias contados a partir da data de entrega do equipamento, conforme previsto no Código de Defesa do Consumidor (CDC - Lei 8.078/90). A garantia cobre defeitos relacionados ao serviço executado. Não estão cobertos: danos causados por mau uso, queda, contato com líquidos, modificações não autorizadas, ou desgaste natural. Para acionamento da garantia, é obrigatória a apresentação desta ordem de serviço.",
  termo_outros_dias:
    "Este serviço possui garantia de {{dias}} ({{dias_extenso}}) dias contados a partir da data de entrega do equipamento. A garantia cobre defeitos relacionados ao serviço executado. Não estão cobertos: danos causados por mau uso, queda, contato com líquidos, modificações não autorizadas, ou desgaste natural. Para acionamento da garantia, é obrigatória a apresentação desta ordem de serviço.",
  termo_sem_garantia:
    "Este serviço não possui garantia. O cliente declara estar ciente das condições do equipamento conforme checklist e avarias registradas neste documento.",
};

// Valores padrão para o layout
export const LAYOUT_PADRAO: LayoutOSConfig = {
  mostrar_logo_impressao: true,
  mostrar_logo_whatsapp: true,
  mostrar_checklist: true,
  mostrar_avarias: true,
  mostrar_senha: true,
  mostrar_assinaturas: true,
  mostrar_termos_condicoes: true,
  cor_primaria: "#000000",
  tamanho_fonte: "normal",
  formato_papel: 'a4',
  config_80mm: {
    mostrar_logo: true,
    mostrar_dados_loja: true,
    mostrar_dados_cliente: true,
    mostrar_dados_dispositivo: true,
    mostrar_defeito: true,
    mostrar_servicos: true,
    mostrar_valor: true,
    mostrar_checklist: false,
    mostrar_avarias: false,
    mostrar_senha: true,
    mostrar_assinaturas: true,
    mostrar_termos_condicoes: false,
    mostrar_forma_pagamento: true,
  },
};

// Converter número de dias para texto por extenso
export const formatGarantiaPorExtenso = (dias: number): string => {
  const extenso: Record<number, string> = {
    7: "sete",
    15: "quinze",
    30: "trinta",
    60: "sessenta",
    90: "noventa",
    180: "cento e oitenta",
    365: "trezentos e sessenta e cinco",
  };
  return extenso[dias] || dias.toString();
};

interface FormatarTermoParams {
  texto: string;
  dias: number;
  nomeLoja?: string;
  nomeCliente?: string;
  dispositivo?: string;
}

// Formatar termo substituindo variáveis
export const formatarTermo = ({
  texto,
  dias,
  nomeLoja = "Loja",
  nomeCliente = "Cliente",
  dispositivo = "Dispositivo",
}: FormatarTermoParams): string => {
  return texto
    .replace(/\{\{dias\}\}/g, dias.toString())
    .replace(/\{\{dias_extenso\}\}/g, formatGarantiaPorExtenso(dias))
    .replace(/\{\{loja\}\}/g, nomeLoja)
    .replace(/\{\{cliente\}\}/g, nomeCliente)
    .replace(/\{\{dispositivo\}\}/g, dispositivo);
};

interface ObterTermoGarantiaParams {
  tempoGarantia: number | null | undefined;
  termoConfig?: TermoGarantiaConfig;
  nomeLoja?: string;
  nomeCliente?: string;
  dispositivo?: string;
}

// Obter o termo de garantia apropriado baseado no tempo
export const obterTermoGarantia = ({
  tempoGarantia,
  termoConfig,
  nomeLoja,
  nomeCliente,
  dispositivo,
}: ObterTermoGarantiaParams): string => {
  const config = termoConfig || TERMOS_PADRAO;
  const dias = tempoGarantia || 0;

  let textoBase: string;

  if (dias === 0) {
    textoBase = config.termo_sem_garantia || TERMOS_PADRAO.termo_sem_garantia!;
  } else if (dias === 90) {
    textoBase = config.termo_90_dias || TERMOS_PADRAO.termo_90_dias!;
  } else {
    textoBase = config.termo_outros_dias || TERMOS_PADRAO.termo_outros_dias!;
  }

  return formatarTermo({
    texto: textoBase,
    dias,
    nomeLoja,
    nomeCliente,
    dispositivo,
  });
};
