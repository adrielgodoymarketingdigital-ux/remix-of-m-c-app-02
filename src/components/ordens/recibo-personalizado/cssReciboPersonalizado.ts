/**
 * CSS do recibo A4 PERSONALIZADO da OS. Vai num <style> DENTRO do próprio
 * recibo: assim ele acompanha o HTML quando a impressão do Android copia o
 * recibo para o documento isolado do iframe (handlePrintAndroid só copia
 * regras com certos nomes). Tudo sob .impressao-ordem-container.os-recibo-personalizado
 * e com !important em cada declaração: as regras gerais de index.css e do
 * documento do Android (várias com !important) não alcançam este recibo, e as
 * deste recibo não alcançam o Padrão/Tech. Fonte: a mesma do recibo de sempre
 * (Arial/Helvetica); nada externo.
 */

import { misturar, normalizarCorHex, paletaCabecalhoRecibo } from "../../../lib/recibo/corCabecalhoRecibo.ts";
import { fatorValido } from "../../../lib/ordemServico/compactacaoReciboPersonalizado.ts";

const R = ".impressao-ordem-container.os-recibo-personalizado";

const AZUL_ESCURO = "#0a1a3f";
const AZUL_ESCURO_2 = "#0f2a6b";
const AZUL = "#1d4ed8";
const AZUL_CLARO = "#60a5fa";
const FUNDO_TITULO = "#eef4ff";
const BORDA = "#9ca3af"; // divisórias e contornos do corpo (não entra no cabeçalho)
const TEXTO = "#0f172a";
const TEXTO_SUAVE = "#475569";
const VERDE = "#16a34a";
const VERMELHO = "#dc2626";

/*
 * Cabeçalho: cor SÓLIDA (sem degradê) e cores de texto/borda sem transparência
 * — degradê e cor translúcida saem em faixas ou falhados em várias impressoras.
 * As cores "suaves" são a mistura do branco com o fundo na mesma proporção do
 * rgba() de antes, então na tela fica praticamente igual.
 */
const CAB_FUNDO = AZUL_ESCURO;
const CAB_TEXTO_SUAVE = misturar(CAB_FUNDO, "#ffffff", 0.92);
const CAB_CONTORNO_SELO = misturar(CAB_FUNDO, "#ffffff", 0.85);
/**
 * Dados da loja: faixa clara com texto escuro, legível mesmo se o fundo do
 * cabeçalho não sair no papel. O padding vertical da faixa é compensado por
 * margem negativa (avança sobre o padding do cabeçalho): a altura do cabeçalho
 * não muda por causa dela, e a compactação de uma folha segue igual.
 */
const LOJA_FUNDO = "#ffffff";
const LOJA_TEXTO = "#334155";

/**
 * Reforço do fundo do cabeçalho: sombra interna da mesma cor (alguns
 * navegadores pulam o background quando "gráficos de segundo plano" está
 * desligado) e contorno da mesma cor (contorno não é fundo: sai sempre; outline
 * e não border, para não mudar a altura do cabeçalho).
 */
const reforcoFundo = (cor: string) =>
  `background: ${cor}; box-shadow: inset 0 0 0 100vmax ${cor}; outline: 0.3mm solid ${cor}; outline-offset: -0.3mm;`;
/**
 * Contorno do texto claro, da cor do fundo: some sobre o fundo, mas se o fundo
 * não sair no papel o texto branco continua legível (letra contornada).
 * paint-order: o traço fica por baixo do preenchimento, então só a metade de
 * fora aparece (contorno visível = metade da espessura) e a letra não afina.
 * Traço e não text-shadow: a sombra vira cópias do texto no PDF.
 */
const contornoTexto = (cor: string, mm = 0.4) => `-webkit-text-stroke: ${mm}mm ${cor}; paint-order: stroke fill;`;

const CSS_BASE = `
${R} {
  font-family: Arial, Helvetica, sans-serif;
  font-size: 8.5pt;
  font-weight: 400;
  line-height: 1.3;
  color: ${TEXTO};
  background: #fff;
  padding: 3mm;
  gap: 2.5mm;
  display: flex;
  flex-direction: column;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
${R} * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
${R} > * { flex-shrink: 0; }
${R} svg { display: inline-block; vertical-align: middle; }
${R} h1, ${R} h2, ${R} p, ${R} figure { margin: 0; padding: 0; }
${R} h1, ${R} h2 { line-height: 1.2; }

${R} .osr-header {
  display: flex; align-items: stretch; gap: 4mm;
  padding: 3mm 4mm; border-radius: 2.5mm;
  ${reforcoFundo(CAB_FUNDO)}
  color: #ffffff;
}
${R} .osr-logo-box {
  position: relative;
  width: 42mm; min-height: 24mm; flex-shrink: 0; padding: 1mm;
  border: 0; border-radius: 2mm; background: transparent;
  display: flex; align-items: center; justify-content: center; overflow: hidden;
}
/* Logo até 40×32 mm, mas só na altura que a faixa já tem: o título e o cartão da
   loja decidem a altura (a caixa ainda garante o mínimo de 24 mm). O logo fica
   fora do fluxo (absolute) e nunca aumenta a faixa nem empurra o título ou o
   cartão. Centralizado na caixa, sem distorcer nem cortar (contain). */
${R} .osr-logo-box img {
  position: absolute; top: 1mm; right: 1mm; bottom: 1mm; left: 1mm; margin: auto;
  width: calc(100% - 2mm); height: calc(100% - 2mm); max-height: 32mm;
  object-fit: contain; display: block;
}
/* Duas OS por folha: a OS é reduzida para caber na metade da folha (corte no fim
   do slot); lá a caixa do logo fica no tamanho antigo para não empurrar o conteúdo. */
${R}:is(.impressao-duas-os-slot *) .osr-logo-box { width: 34mm; min-height: 19mm; padding: 2mm; }
${R}:is(.impressao-duas-os-slot *) .osr-logo-box img {
  top: 2mm; right: 2mm; bottom: 2mm; left: 2mm;
  width: calc(100% - 4mm); height: calc(100% - 4mm); max-height: 17mm;
}
${R} .osr-logo-nome { font-size: 11pt; font-weight: 800; text-align: center; line-height: 1.15; color: #ffffff; overflow-wrap: anywhere; ${contornoTexto(CAB_FUNDO)} }
${R} .osr-titulo-area { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 1mm; }
${R} .osr-titulo { font-size: 17pt; font-weight: 800; letter-spacing: 0.3px; line-height: 1.1; color: #ffffff; ${contornoTexto(CAB_FUNDO, 0.5)} }
${R} .osr-numero { font-size: 13pt; font-weight: 800; color: ${AZUL_CLARO}; overflow-wrap: anywhere; ${contornoTexto(CAB_FUNDO, 0.5)} }
${R} .osr-data-status { display: flex; align-items: center; flex-wrap: wrap; gap: 3mm; font-size: 9pt; color: ${CAB_TEXTO_SUAVE}; ${contornoTexto(CAB_FUNDO, 0.3)} }
${R} .osr-status {
  display: inline-flex; align-items: center; gap: 1.5mm; padding: 0.8mm 3mm;
  border: 0.3mm solid ${CAB_CONTORNO_SELO}; border-radius: 10mm;
  font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; color: #ffffff;
}
${R} .osr-status-ponto { width: 2mm; height: 2mm; border-radius: 50%; background: #f59e0b; box-shadow: inset 0 0 0 2mm #f59e0b; display: inline-block; flex-shrink: 0; }
${R} .osr-loja {
  width: 64mm; flex-shrink: 0; padding: 1.2mm 3mm; margin: -1.2mm 0; border-radius: 1.8mm;
  background: ${LOJA_FUNDO}; box-shadow: inset 0 0 0 100vmax ${LOJA_FUNDO};
  display: flex; flex-direction: column; justify-content: center; gap: 1mm;
  font-size: 8.5pt; color: ${LOJA_TEXTO};
}
${R} .osr-loja-nome { font-size: 9.5pt; font-weight: 800; color: ${TEXTO}; overflow-wrap: anywhere; }
${R} .osr-loja-linha { display: flex; align-items: flex-start; gap: 2mm; overflow-wrap: anywhere; }
${R} .osr-loja-linha svg { width: 3.5mm; height: 3.5mm; flex-shrink: 0; margin-top: 0.2mm; color: ${CAB_FUNDO}; }

${R} .osr-linha-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 2.5mm; }
${R} .osr-linha-defeito { display: grid; grid-template-columns: 7fr 3fr; gap: 2.5mm; }
${R} .osr-linha-senha { display: grid; grid-template-columns: 1fr 2fr; gap: 2.5mm; }

${R} .osr-card { border: 0.3mm solid ${BORDA}; border-radius: 2.5mm; background: #fff; overflow: hidden; break-inside: avoid; page-break-inside: avoid; }
${R} .osr-card-header { display: flex; align-items: center; gap: 2.5mm; padding: 1.4mm 4mm; background: ${FUNDO_TITULO}; }
${R} .osr-card-header svg { width: 4.5mm; height: 4.5mm; flex-shrink: 0; color: ${AZUL}; }
${R} .osr-card-titulo { font-size: 9pt; line-height: 1.25; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px; color: ${TEXTO}; }
${R} .osr-card-body { padding: 1.8mm 4mm; }
${R} .osr-campo { display: grid; grid-template-columns: 26mm 1fr; gap: 2mm; padding: 0.7mm 0; border-bottom: 0.2mm solid ${BORDA}; }
${R} .osr-campo:last-child { border-bottom: 0; }
${R} .osr-campo-cheio { grid-template-columns: 1fr; }
/* Endereço do cliente: faixa de largura inteira abaixo de Cliente | Aparelho (só com endereço). Rótulo alinhado aos campos dos cartões; espaçamento mínimo (margin-top negativo deixa 1 mm até o cartão de cima). */
${R} .osr-faixa-endereco { display: grid; grid-template-columns: 26mm 1fr; gap: 2mm; padding: 0.4mm 4mm; margin-top: -1.5mm; line-height: 1.15; border: 0.3mm solid ${BORDA}; border-radius: 2.5mm; background: #fff; break-inside: avoid; page-break-inside: avoid; }
${R} .osr-rotulo { color: ${TEXTO_SUAVE}; }
${R} .osr-valor { font-weight: 700; color: ${TEXTO}; overflow-wrap: anywhere; }
${R} .osr-texto { white-space: pre-wrap; overflow-wrap: anywhere; }

${R} .osr-card-valor .osr-card-header { background: #e9f8ef; }
${R} .osr-card-valor .osr-card-header svg { color: ${VERDE}; }
${R} .osr-valor-body { display: flex; flex-direction: column; align-items: stretch; justify-content: center; min-height: 12mm; }
${R} .osr-valor-total { font-size: 16pt; font-weight: 800; color: ${VERDE}; text-align: center; overflow-wrap: anywhere; }
${R} .osr-valor-linha { display: flex; justify-content: space-between; gap: 2mm; font-size: 8pt; color: ${TEXTO_SUAVE}; }
${R} .osr-valor-linha-desconto { color: ${VERMELHO}; margin-bottom: 1mm; }

${R} .osr-card-senha .osr-card-header { background: #f3effe; }
${R} .osr-card-senha .osr-card-header svg { color: #7c3aed; }
${R} .osr-senha-valor { font-size: 13pt; font-weight: 800; letter-spacing: 0.5px; overflow-wrap: anywhere; }

${R} .osr-checklist { display: grid; grid-template-columns: 1fr 1fr; column-gap: 6mm; }
${R} .osr-check-item { display: flex; align-items: center; gap: 2mm; padding: 0.45mm 0; }
${R} .osr-check-icone { width: 4mm; height: 4mm; flex-shrink: 0; color: #334155; }
${R} .osr-check-rotulo { flex: 1; min-width: 0; }
${R} .osr-check-rotulo::first-letter { text-transform: uppercase; }
${R} .osr-marca { width: 4.2mm; height: 4.2mm; border-radius: 50%; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; }
${R} .osr-marca svg { width: 3mm; height: 3mm; color: #fff; }
${R} .osr-marca-ok { background: ${VERDE}; }
${R} .osr-marca-erro { background: ${VERMELHO}; }
${R} .osr-check-detalhe { font-size: 8pt; font-style: italic; padding-left: 6mm; color: ${TEXTO_SUAVE}; }
${R} .osr-aviso { font-style: italic; margin-bottom: 1.5mm; }

${R} .osr-itens-titulo { font-size: 8pt; font-weight: 700; text-transform: uppercase; color: ${TEXTO_SUAVE}; margin-bottom: 0.8mm; }
${R} .osr-itens + .osr-itens { margin-top: 2mm; }
${R} .osr-item { display: flex; justify-content: space-between; gap: 3mm; padding: 0.6mm 0; border-bottom: 0.2mm dotted ${BORDA}; }
${R} .osr-item:last-child { border-bottom: 0; }
${R} .osr-item-nome { flex: 1; min-width: 0; overflow-wrap: anywhere; }
${R} .osr-item-valor { font-weight: 700; white-space: nowrap; }
${R} .osr-item-obs { font-size: 0.85em; color: #666; margin-left: 4px; }

${R} .osr-fotos { display: grid; gap: 4mm; }
${R} .osr-fotos-2 { grid-template-columns: 1fr 1fr; }
${R} .osr-fotos-3 { grid-template-columns: 1fr 1fr 1fr; }
${R} .osr-foto { break-inside: avoid; page-break-inside: avoid; }
${R} .osr-foto-caixa { height: 52mm; border-radius: 2mm; background: #f8fafc; border: 0.2mm solid ${BORDA}; display: flex; align-items: center; justify-content: center; overflow: hidden; }
${R} .osr-fotos-2 .osr-foto-caixa { height: 62mm; }
${R} .osr-foto-caixa img { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; display: block; }
${R} .osr-foto figcaption { text-align: center; font-size: 8.5pt; padding-top: 1.2mm; color: #334155; }
${R} .osr-fotos-excedentes { font-size: 8pt; color: #555; margin-top: 2mm; }

${R} .osr-termo { font-size: 8pt; color: #334155; white-space: pre-line; overflow-wrap: anywhere; }
${R} .osr-termo.osr-termo-com-endereco { font-size: 7.5pt; }

${R} .osr-assinaturas {
  display: flex; align-items: stretch; margin-top: auto;
  padding: 3mm 2mm 2.5mm; border-radius: 2.5mm; background: #f1f5f9;
  break-inside: avoid; page-break-inside: avoid;
}
${R} .osr-assinatura { flex: 1; min-width: 0; padding: 0 4mm; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; text-align: center; }
${R} .osr-assinatura + .osr-assinatura { border-left: 0.3mm solid ${BORDA}; }
${R} .osr-assinatura-linha { width: 85%; height: 10mm; border-bottom: 0.3mm solid #334155; margin-bottom: 1.5mm; }
${R} .osr-assinatura-imagem { max-width: 40mm; max-height: 14mm; margin-bottom: 1mm; display: block; }
${R} .osr-assinatura-rotulo { font-size: 8.5pt; color: #334155; }
${R} .osr-assinatura-data { font-size: 8pt; color: #64748b; margin-top: 1mm; }

${R} .osr-avarias .impressao-avarias-container { display: flex; justify-content: center; gap: 4mm; }

/* Dispositivos adicionais: componente compartilhado (DispositivosAdicionaisImpressao),
   usado como está — só o visual é ajustado aqui, por fora. */
${R} .impressao-dispositivos-adicionais { display: flex; flex-direction: column; gap: 3mm; }
${R} .impressao-dispositivos-adicionais .impressao-block { border: 0.3mm solid ${BORDA}; border-left: 0.3mm solid ${BORDA}; border-radius: 2.5mm; overflow: hidden; margin: 0; padding: 0; background: #fff; break-inside: avoid; page-break-inside: avoid; }
${R} .impressao-dispositivos-adicionais .impressao-block-header { display: flex; align-items: center; gap: 2.5mm; padding: 2mm 4mm; margin: 0; background: ${FUNDO_TITULO}; border-bottom: 0; }
${R} .impressao-dispositivos-adicionais .impressao-block-title { font-size: 9pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px; color: ${TEXTO}; margin: 0; }
${R} .impressao-dispositivos-adicionais .impressao-icon { width: 5mm; height: 5mm; color: ${AZUL}; }
${R} .impressao-dispositivos-adicionais .impressao-block-content { padding: 2.5mm 4mm; font-size: 9pt; }
${R} .impressao-dispositivos-adicionais .impressao-field { display: flex; gap: 2mm; padding: 0.8mm 0; margin: 0; }
${R} .impressao-dispositivos-adicionais .impressao-label { color: ${TEXTO_SUAVE}; font-size: 9pt; font-weight: 400; }
${R} .impressao-dispositivos-adicionais .impressao-value { color: ${TEXTO}; font-size: 9pt; font-weight: 700; }
${R} .impressao-dispositivos-adicionais .impressao-grid-adaptativo { display: grid; grid-template-columns: repeat(auto-fill, minmax(55mm, 1fr)); gap: 3mm; margin-top: 2mm; }
${R} .impressao-dispositivos-adicionais .impressao-checklist { display: grid; grid-template-columns: 1fr 1fr; gap: 0.8mm 3mm; }
${R} .impressao-dispositivos-adicionais .impressao-checklist-item { display: flex; align-items: center; gap: 1.5mm; font-size: 8.5pt; }
${R} .impressao-dispositivos-adicionais .impressao-checklist-icon { width: 3.5mm; height: 3.5mm; color: #334155; }
${R} .impressao-dispositivos-adicionais .impressao-check-ok { width: 3.8mm; height: 3.8mm; color: ${VERDE}; }
${R} .impressao-dispositivos-adicionais .impressao-check-erro { width: 3.8mm; height: 3.8mm; color: ${VERMELHO}; }

/* Modo captura (PDF do iPhone com o app instalado, via html2canvas): só vale
   com .osr-captura, que existe apenas na cópia escondida usada para o PDF —
   a impressão do navegador não muda. Mesmas medidas da impressão (194 mm, sem
   altura mínima) e sem ::first-letter (o html2canvas desenha errado; o texto
   já vem com a primeira letra maiúscula). */
${R}.osr-captura {
  width: 194mm; max-width: 194mm; min-height: 0; height: auto; max-height: none;
  overflow: visible; padding: 0; margin: 0;
}
${R}.osr-captura .osr-assinaturas { margin-top: 0; }
${R}.osr-captura .osr-check-rotulo::first-letter { text-transform: none; }

@media print {
  ${R} {
    width: 194mm; max-width: 194mm; min-height: 0; height: auto;
    max-height: none; overflow: visible; padding: 0; margin: 0;
    font-size: 9pt; font-weight: 400; color: ${TEXTO};
  }
  ${R} .osr-header, ${R} .osr-card, ${R} .osr-linha-2, ${R} .osr-linha-defeito,
  ${R} .osr-linha-senha, ${R} .osr-assinaturas, ${R} .osr-foto { break-inside: avoid; page-break-inside: avoid; }
  ${R} .osr-assinaturas { margin-top: 0; }
}
`;

/** Põe !important em cada declaração (o recibo não pode herdar nada das regras gerais). */
function comImportant(css: string): string {
  return css.replace(/([a-z-]+\s*:\s*[^;{}]+?)\s*;/g, (_, declaracao: string) =>
    declaracao.includes("!important") ? `${declaracao};` : `${declaracao} !important;`,
  );
}

export const CSS_RECIBO_PERSONALIZADO = comImportant(CSS_BASE);

/**
 * Cor do cabeçalho escolhida pela loja (Configurações → Cores). Vai num
 * <style> a mais, depois do CSS_RECIBO_PERSONALIZADO, SÓ quando há cor
 * válida: sem cor, o recibo não ganha nenhum elemento e fica no azul de
 * sempre. Mesmo escopo e !important do CSS base (as regras vêm depois e
 * ganham pela ordem). Cor inválida → "" (nada muda).
 */
export function cssCorCabecalhoReciboPersonalizado(cor: string | null | undefined): string {
  const hex = normalizarCorHex(cor);
  if (!hex) return "";
  const p = paletaCabecalhoRecibo(hex);
  // Mesmas proporções da paleta (texto suave 92%/85%, contorno do selo 85%/70%), mas
  // como cor sólida sobre o fundo escolhido: nada translúcido no cabeçalho.
  const suave = misturar(p.fundo, p.texto, p.textoClaro ? 0.92 : 0.85);
  const contornoSelo = misturar(p.fundo, p.texto, p.textoClaro ? 0.85 : 0.7);
  // Contorno de texto só faz sentido com texto claro (texto escuro já sai no papel branco).
  const contorno = (mm?: number) => (p.textoClaro ? contornoTexto(p.fundo, mm) : "-webkit-text-stroke: 0 transparent;");
  // Ícones da faixa clara da loja: o tom escuro entre a cor e o destaque.
  const iconeLoja = p.textoClaro ? p.fundo : p.acento;
  return comImportant(`
${R} .osr-header { ${reforcoFundo(p.fundo)} color: ${p.texto}; }
${R} .osr-logo-nome { color: ${p.texto}; ${contorno()} }
${R} .osr-titulo { color: ${p.texto}; ${contorno(0.5)} }
${R} .osr-numero { color: ${p.acento}; ${contorno(0.5)} }
${R} .osr-data-status { color: ${suave}; ${contorno(0.3)} }
${R} .osr-status { border-color: ${contornoSelo}; color: ${p.texto}; }
${R} .osr-loja-linha svg { color: ${iconeLoja}; }
`);
}

/*
 * ── Uma folha: compactação em níveis e agrupamento do fim (2 folhas) ──
 * Só existem quando a regra (lib/ordemServico/compactacaoReciboPersonalizado)
 * manda; no nível 0 sem agrupamento nada disto entra no recibo, que fica
 * idêntico ao de sempre. Vão num <style> próprio DENTRO do recibo (acompanham a
 * cópia do Android). O prefixo "html body" + a classe .osr-compacto deixa estas
 * regras mais fortes que as do recibo (CSS_BASE, inclusive as de @media print)
 * e que as do modo medição (CSS_MEDICAO_RECIBO_PERSONALIZADO). Cada <style> só
 * alcança o recibo do PRÓPRIO nível (.osr-nivel-N): as cópias de medição de
 * níveis diferentes convivem no mesmo documento.
 * Mínimos (aprovados): texto 8 pt, títulos dos cartões 8 pt, termo 7,5 pt,
 * ícones do checklist 3,2 mm, espaço entre cartões 1,5 mm, espaço interno ≥ 1 mm;
 * no nível 4, caixas de foto de 28 a 34 mm.
 * Exceção aprovada pelo dono (2026-11-25): com endereço do cliente, o termo sai 0,5 pt
 * menor em todos os níveis (no nível 3: 7 pt) e a faixa do endereço usa espaçamento
 * mínimo (1 mm até o cartão de cima, entrelinha 1,15).
 */
const C = "{{C}}";

const CSS_NIVEL_1 = `
${C} { gap: 1.5mm; }
${C} .osr-header { padding: 2mm 4mm; }
${C} .osr-logo-box { min-height: 14mm; }
/* O logo não ocupa espaço na faixa (absolute): ele acompanha a altura que sobrar, até 32 mm. */
${C} .osr-linha-2, ${C} .osr-linha-defeito, ${C} .osr-linha-senha { gap: 1.5mm; }
${C} .osr-card-header { padding: 1mm 3mm; }
${C} .osr-card-body { padding: 1mm 3mm; }
${C} .osr-faixa-endereco { margin-top: -0.5mm; }
${C} .osr-campo { padding: 0.35mm 0; }
${C} .osr-check-item { padding: 0.1mm 0; }
${C} .osr-assinaturas { padding: 2mm 2mm 1.5mm; }
${C} .osr-assinatura-linha { height: 7mm; }
${C} .impressao-dispositivos-adicionais { gap: 1.5mm; }
${C} .impressao-dispositivos-adicionais .impressao-block-header { padding: 1mm 3mm; }
${C} .impressao-dispositivos-adicionais .impressao-block-content { padding: 1mm 3mm; }
`;

const CSS_NIVEL_2 = `
${C} .osr-avarias .impressao-silhueta { max-width: 24mm; }
${C} .impressao-dispositivos-adicionais .impressao-silhueta { max-width: 24mm; }
`;

const CSS_NIVEL_3 = `
${C} { font-size: 8pt; }
${C} .osr-titulo { font-size: 14pt; }
${C} .osr-numero { font-size: 11pt; }
${C} .osr-loja { font-size: 8pt; }
${C} .osr-card-titulo { font-size: 8pt; }
${C} .osr-card-header svg { width: 3.8mm; height: 3.8mm; }
${C} .osr-valor-total { font-size: 14pt; }
${C} .osr-senha-valor { font-size: 11pt; }
${C} .osr-check-icone { width: 3.2mm; height: 3.2mm; }
${C} .osr-marca { width: 3.4mm; height: 3.4mm; }
${C} .osr-marca svg { width: 2.4mm; height: 2.4mm; }
${C} .osr-termo { font-size: 7.5pt; }
${C} .osr-termo.osr-termo-com-endereco { font-size: 7pt; }
`;

/**
 * Nível 4 (só quando nem o nível 3 cabe): as fotos, que os níveis 1 a 3 não
 * encolhem (caixas fixas de 52/62 mm), vão todas para UMA linha (até 6, o máximo
 * da impressão), em colunas de até 34 mm repartidas na largura do cartão — com 6
 * fotos, (187,4 − 5 × 2) / 6 ≈ 29,6 mm — e caixas de 30 mm de altura. A foto
 * continua inteira (contain do CSS de sempre: sem distorcer nem cortar) e a
 * legenda fica no mínimo de 8 pt, quebrando linha se precisar.
 */
const CSS_NIVEL_4 = `
${C} .osr-fotos { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 34mm); justify-content: center; gap: 2mm; }
${C} .osr-foto-caixa, ${C} .osr-fotos-2 .osr-foto-caixa { height: 30mm; }
${C} .osr-foto figcaption { font-size: 8pt; padding-top: 0.6mm; line-height: 1.15; }
`;

/** Agrupamento do fim (só no nível 0): blocos que não se partem nem se separam. Mesmo espaço do recibo (2,5 mm). */
const CSS_AGRUPAMENTO = `
${C} .osr-bloco-final, ${C} .osr-bloco-garantia {
  display: flex; flex-direction: column; gap: 2.5mm; flex-shrink: 0;
  break-inside: avoid; page-break-inside: avoid;
}
`;

/**
 * Sempre que há ajuste (qualquer nível ou o agrupamento): o desenho das avarias
 * (SilhuetaComAvarias) usa classes do Tailwind, que o documento isolado do
 * Android não leva — lá as marcações e a legenda saíam fora do lugar e o
 * cartão ficava bem mais alto que o medido. Aqui vão as mesmas regras, com os
 * mesmos valores do Tailwind (no computador nada muda). E a cópia do PDF do
 * iPhone ganha o mesmo limite de 28 mm do desenho que a impressão já tem
 * (index.css, @media print). No nível 0 sem agrupamento nada disto entra.
 * A escala do desenho fica fora da cópia do iPhone: lá o Tailwind existe (é o
 * documento principal) e o html2canvas desenha errado este transform escrito à
 * mão — o cartão saía ~6 mm mais baixo e o corte da página caía no cartão seguinte.
 */
const CSS_DESENHO_AVARIAS = `
${C}.osr-captura .impressao-silhueta { max-width: 28mm; }
${C} .impressao-silhueta .relative { position: relative; }
${C} .impressao-silhueta .absolute { position: absolute; }
${C} .impressao-silhueta .border { border: 1px solid hsl(var(--border)); }
${C} .impressao-silhueta .rounded-lg { border-radius: var(--radius); }
${C} .impressao-silhueta .bg-muted\\/20 { background-color: hsl(var(--muted) / .2); }
${C} .impressao-silhueta .p-2 { padding: .5rem; }
${C} .impressao-silhueta .origin-top-left { transform-origin: top left; }
${C}:not(.osr-captura) .impressao-silhueta .scale-\\[0\\.85\\] { transform: scale(.85); }
${C} .impressao-silhueta .space-y-0\\.5 > * + * { margin-top: .125rem; }
${C} .impressao-silhueta .w-full { width: 100%; }
${C} .impressao-silhueta .h-full { height: 100%; }
${C} .impressao-silhueta .w-2\\.5 { width: .625rem; }
${C} .impressao-silhueta .h-2\\.5 { height: .625rem; }
${C} .impressao-silhueta .w-1\\.5 { width: .375rem; }
${C} .impressao-silhueta .h-1\\.5 { height: .375rem; }
${C} .impressao-silhueta .rounded-full { border-radius: 9999px; }
${C} .impressao-silhueta .opacity-80 { opacity: .8; }
${C} .impressao-silhueta .border-2 { border: 2px solid rgb(255 255 255); }
${C} .impressao-silhueta .flex { display: flex; }
${C} .impressao-silhueta .flex-wrap { flex-wrap: wrap; }
${C} .impressao-silhueta .items-center { align-items: center; }
${C} .impressao-silhueta .justify-center { justify-content: center; }
${C} .impressao-silhueta .gap-0\\.5 { gap: .125rem; }
${C} .impressao-silhueta .mt-0\\.5 { margin-top: .125rem; }
${C} .impressao-silhueta .text-\\[6px\\] { font-size: 6px; }
${C} .impressao-silhueta .font-bold { font-weight: 700; }
${C} .impressao-silhueta .text-white { color: rgb(255 255 255); }
${C} .impressao-silhueta .leading-none { line-height: 1; }
${C} .impressao-silhueta .bg-red-500 { background-color: rgb(239 68 68); }
${C} .impressao-silhueta .bg-orange-500 { background-color: rgb(249 115 22); }
${C} .impressao-silhueta .bg-yellow-500 { background-color: rgb(234 179 8); }
${C} .impressao-silhueta .bg-purple-500 { background-color: rgb(168 85 247); }
${C} .impressao-silhueta .bg-blue-500 { background-color: rgb(59 130 246); }
`;

const CSS_POR_NIVEL = [CSS_NIVEL_1, CSS_NIVEL_2, CSS_NIVEL_3, CSS_NIVEL_4];

/**
 * Nível 5 (só quando nem o nível 4 cabe): o recibo do nível 4 reduzido por
 * inteiro pelo fator (zoom: a página quebra pela altura JÁ reduzida, e nada é
 * cortado nem escondido) e centralizado na largura da folha. Fora da cópia do
 * PDF do iPhone (.osr-captura): o html2canvas não entende zoom; lá a cópia fica
 * no nível 4 e a imagem é reduzida no jsPDF (pdfReciboPersonalizado).
 * Fator fora de PISO_ZOOM..1 = sem zoom.
 */
const cssZoom = (fator: number) => `
${C}:not(.osr-captura) { zoom: ${fator}; margin-left: auto; margin-right: auto; }
`;

/**
 * CSS dos ajustes de uma folha. "" = recibo de sempre (nível 0 sem agrupamento):
 * nesse caso o recibo não ganha <style> nem classe nova. `fator` só vale no nível 5.
 */
export function cssAjustesReciboPersonalizado(nivel: number, agrupado: boolean, fator?: number): string {
  const n = Number.isInteger(nivel) ? Math.max(0, Math.min(CSS_POR_NIVEL.length + 1, nivel)) : 0;
  const partes = CSS_POR_NIVEL.slice(0, n);
  if (n > CSS_POR_NIVEL.length && fatorValido(fator)) partes.push(cssZoom(fator));
  if (agrupado) partes.push(CSS_AGRUPAMENTO);
  if (!partes.length) return "";
  partes.unshift(CSS_DESENHO_AVARIAS);
  return comImportant(partes.join("")).split(C).join(`html body ${R}.osr-compacto.osr-nivel-${n}`);
}

/**
 * Modo MEDIÇÃO: cópias escondidas (fora da área de impressão) medidas na tela
 * com as medidas da IMPRESSÃO — as regras de @media print do recibo e as de
 * index.css (@media print) que alcançam o recibo personalizado. Só vale com
 * .osr-medicao, que existe apenas nessas cópias. Fica fora do recibo (num
 * <style> da área de medição), mais fraco que .osr-compacto.
 */
const M = `html ${R}.osr-medicao`;
export const CSS_MEDICAO_RECIBO_PERSONALIZADO = comImportant(`
${M} {
  width: 194mm; max-width: 194mm; min-height: 0; height: auto; max-height: none;
  overflow: visible; padding: 0; margin: 0; font-size: 9pt; font-weight: 400;
}
${M} .osr-assinaturas { margin-top: 0; }
${M} .impressao-silhueta { max-width: 28mm; }
${M} .impressao-checklist-item { padding: 0.3mm 0.5mm; }
${M} .impressao-grid-adaptativo { margin-bottom: 1.5mm; }
`);
