#!/usr/bin/env bash
# Prova de que os testes da compactação do recibo personalizado pegam erros:
# estraga a regra/CSS de um jeito por vez, roda os testes e exige que FALHEM.
# Restaura o arquivo no fim de cada um.
# Uso (na raiz do repo): bash scripts/testes-recibo-os-layout/mutantes-compactacao.sh
set -u
cd "$(git rev-parse --show-toplevel)"
REGRA=src/lib/ordemServico/compactacaoReciboPersonalizado.ts
CSS=src/components/ordens/recibo-personalizado/cssReciboPersonalizado.ts
MEDICAO=src/components/ordens/recibo-personalizado/MedicaoReciboPersonalizado.tsx
PAGINAS=src/lib/ordemServico/paginasReciboPersonalizado.ts
PDF=src/lib/ordemServico/pdfReciboPersonalizado.ts
IMPRESSAO=src/components/ordens/ImpressaoOrdemServico.tsx
TESTES="scripts/testes-recibo-os-layout/compactacaoReciboPersonalizado.test.ts scripts/testes-recibo-os-layout/cssCompactacaoReciboPersonalizado.test.ts scripts/testes-recibo-os-layout/paginasReciboPersonalizado.test.ts"
sobreviventes=0
antes=$(cat "$REGRA" "$CSS" "$MEDICAO" "$PAGINAS" "$PDF" "$IMPRESSAO" | shasum)

# Base verde antes de estragar: com teste já vermelho, todo mutante seria "pego" de graça.
# shellcheck disable=SC2086
if ! deno test -A --no-check $TESTES >/dev/null 2>&1; then
  echo "ABORTADO: os testes já falham sem mutação. Rode: deno test -A --no-check $TESTES"
  exit 3
fi

mutar() { # nome arquivo de para
  local nome="$1" arq="$2" de="$3" para="$4"
  cp "$arq" "$arq.bak"
  if ! python3 -c 'import sys; p,a,b=sys.argv[1:]; s=open(p).read(); assert s.count(a)==1, "trecho não encontrado: "+a; open(p,"w").write(s.replace(a,b))' "$arq" "$de" "$para"; then
    mv "$arq.bak" "$arq"; echo "ERRO ao aplicar: $nome"; sobreviventes=$((sobreviventes+1)); return
  fi
  # shellcheck disable=SC2086
  if deno test -A --no-check $TESTES >/dev/null 2>&1; then
    echo "SOBREVIVEU: $nome"; sobreviventes=$((sobreviventes+1))
  else
    echo "pego:       $nome"
  fi
  mv "$arq.bak" "$arq"
}

# ── regra ──
mutar "limite 281 em vez de 270" "$REGRA" "export const LIMITE_UMA_FOLHA_MM = 270;" "export const LIMITE_UMA_FOLHA_MM = 281;"
mutar "cabe só abaixo do limite (< em vez de ≤)" "$REGRA" "if ((alturas[nivel] as number) <= limiteMm) {" "if ((alturas[nivel] as number) < limiteMm) {"
mutar "compacta mesmo quando cabe (pula o nível 0)" "$REGRA" "for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) {" "for (let nivel = 1; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) {"
mutar "escolhe o último nível que cabe, não o primeiro" "$REGRA" "for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) {" "for (let nivel = ULTIMO_NIVEL_TEXTO; nivel >= 0; nivel--) {"
mutar "ignora medida inválida" "$REGRA" "  for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) if (!valida(alturas[nivel])) return SEM_COMPACTACAO;" ""
mutar "aceita número de níveis errado" "$REGRA" "  if (alturas.length !== NIVEL_MAXIMO_COMPACTACAO + 1) return SEM_COMPACTACAO;" ""
mutar "medida zero vale" "$REGRA" "Number.isFinite(mm) && mm > 0" "Number.isFinite(mm) && mm >= 0"
mutar "2 folhas no nível 3 em vez de 0" "$REGRA" 'return { nivel: 0, agrupamento: comAnterior <= limiteMm ? "anteriorEFinal" : "final", motivo: "duasFolhas" };' 'return { nivel: 3, agrupamento: comAnterior <= limiteMm ? "anteriorEFinal" : "final", motivo: "duasFolhas" };'
mutar "nunca leva o bloco anterior" "$REGRA" 'agrupamento: comAnterior <= limiteMm ? "anteriorEFinal" : "final"' 'agrupamento: "final"'
mutar "sempre leva o bloco anterior, mesmo sem caber" "$REGRA" 'agrupamento: comAnterior <= limiteMm ? "anteriorEFinal" : "final"' 'agrupamento: "anteriorEFinal"'
mutar "agrupa termo maior que a folha" "$REGRA" '  if (final > limiteMm) return { nivel: 0, agrupamento: "nenhum", motivo: "finalMaiorQueFolha" };' ""
mutar "fim inválido não volta ao recibo de sempre" "$REGRA" "  if (!valida(final)) return SEM_COMPACTACAO;" ""
mutar "anterior inválido não volta ao recibo de sempre" "$REGRA" "  if (!valida(comAnterior) || comAnterior < final) return SEM_COMPACTACAO;" ""
mutar "SEM_COMPACTACAO no nível 1" "$REGRA" 'Object.freeze({ nivel: 0, agrupamento: "nenhum", motivo: "medicaoInvalida" })' 'Object.freeze({ nivel: 1, agrupamento: "nenhum", motivo: "medicaoInvalida" })'
# ── nível 4 (fotos menores) ──
mutar "nível 4 quando o nível 3 cabe (pula o nível 3)" "$REGRA" "for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) {" "for (let nivel = 0; nivel < ULTIMO_NIVEL_TEXTO; nivel++) {"
mutar "nível 4 antes dos níveis de texto" "$REGRA" "  for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) if (!valida(alturas[nivel])) return SEM_COMPACTACAO;" '  for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) if (!valida(alturas[nivel])) return SEM_COMPACTACAO;
  if (valida(alturas[4]) && (alturas[4] as number) <= limiteMm) return { nivel: 4, agrupamento: "nenhum", motivo: "compactado" };'
mutar "nível 4 vale acima do limite" "$REGRA" "if (valida(fotosMenores) && fotosMenores <= limiteMm)" "if (valida(fotosMenores) && fotosMenores > 0)"
mutar "nível 4 sem medida válida vale" "$REGRA" "if (valida(fotosMenores) && fotosMenores <= limiteMm)" "if ((fotosMenores as number) <= limiteMm)"
mutar "nível 4 exige 4 alturas em vez de 5" "$REGRA" "  if (alturas.length !== NIVEL_MAXIMO_COMPACTACAO + 1) return SEM_COMPACTACAO;" "  if (alturas.length !== NIVEL_MAXIMO_COMPACTACAO) return SEM_COMPACTACAO;"
mutar "medir pela largura do recibo (regra)" "$REGRA" "  return recibo.height / (larguraAreaPx / larguraAreaMm);" "  return recibo.height / (recibo.width / larguraAreaMm);"
mutar "medir pela largura do recibo (tela)" "$MEDICAO" "alturaEmMm(recibo.getBoundingClientRect(), larguraArea, LARGURA_UTIL_MM)" "(() => { const c = recibo.getBoundingClientRect(); return alturaEmMm(c, c.width, LARGURA_UTIL_MM); })()"
mutar "medida com largura zero vale" "$REGRA" "if (!(recibo.width > 0) || !(larguraAreaPx > 0) || !(larguraAreaMm > 0)) return null;" "if (!(larguraAreaPx > 0) || !(larguraAreaMm > 0)) return null;"
mutar "decisaoMudaRecibo sempre verdadeiro" "$REGRA" 'return !!decisao && (decisao.nivel > 0 || decisao.agrupamento !== "nenhum");' 'return true;'
mutar "decisaoMudaRecibo ignora agrupamento" "$REGRA" 'return !!decisao && (decisao.nivel > 0 || decisao.agrupamento !== "nenhum");' 'return !!decisao && decisao.nivel > 0;'
# ── CSS ──
mutar "CSS de sempre alterado" "$CSS" "  line-height: 1.3;" "  line-height: 1.31;"
mutar "nível 0 passa a ter CSS" "$CSS" '  if (!partes.length) return "";' '  if (!partes.length) return "/* */";'
mutar "CSS sem escopo de nível (vaza entre cópias)" "$CSS" '.join(`html body ${R}.osr-compacto.osr-nivel-${n}`)' '.join(`html body ${R}.osr-compacto`)'
mutar "termo abaixo de 7,5 pt" "$CSS" '${C} .osr-termo { font-size: 7.5pt; }' '${C} .osr-termo { font-size: 7pt; }'
mutar "texto abaixo de 8 pt" "$CSS" '${C} { font-size: 8pt; }' '${C} { font-size: 7.5pt; }'
mutar "títulos abaixo de 8 pt" "$CSS" '${C} .osr-card-titulo { font-size: 8pt; }' '${C} .osr-card-titulo { font-size: 7pt; }'
mutar "ícone do checklist abaixo de 3,2 mm" "$CSS" '${C} .osr-check-icone { width: 3.2mm; height: 3.2mm; }' '${C} .osr-check-icone { width: 2.6mm; height: 2.6mm; }'
mutar "espaço entre cartões abaixo de 1,5 mm" "$CSS" '${C} { gap: 1.5mm; }' '${C} { gap: 1mm; }'
mutar "espaço interno do cartão abaixo de 1 mm" "$CSS" '${C} .osr-card-body { padding: 1mm 3mm; }' '${C} .osr-card-body { padding: 0.6mm 3mm; }'
mutar "nível 1 mexe na fonte" "$CSS" '${C} .osr-campo { padding: 0.35mm 0; }' '${C} .osr-campo { padding: 0.35mm 0; font-size: 8pt; }'
mutar "nível 2 sem avarias menores" "$CSS" '${C} .osr-avarias .impressao-silhueta { max-width: 24mm; }' ''
mutar "níveis deixam de ser cumulativos" "$CSS" "  const partes = CSS_POR_NIVEL.slice(0, n);" "  const partes = CSS_POR_NIVEL.slice(n - 1, n);"
mutar "grupo final pode partir" "$CSS" "  display: flex; flex-direction: column; gap: 2.5mm; flex-shrink: 0;
  break-inside: avoid; page-break-inside: avoid;" "  display: flex; flex-direction: column; gap: 2.5mm; flex-shrink: 0;"
mutar "grupo final com espaço diferente do recibo" "$CSS" "  display: flex; flex-direction: column; gap: 2.5mm; flex-shrink: 0;" "  display: flex; flex-direction: column; gap: 1mm; flex-shrink: 0;"
mutar "ajuste sem o desenho das avarias do Tailwind (Android)" "$CSS" "  partes.unshift(CSS_DESENHO_AVARIAS);" ""
mutar "réplica do Tailwind com valor errado" "$CSS" '${C} .impressao-silhueta .absolute { position: absolute; }' '${C} .impressao-silhueta .absolute { position: static; }'
mutar "escala do desenho volta a valer na captura do iPhone" "$CSS" '${C}:not(.osr-captura) .impressao-silhueta .scale-' '${C} .impressao-silhueta .scale-'
mutar "captura do iPhone sem o limite de 28 mm" "$CSS" '${C}.osr-captura .impressao-silhueta { max-width: 28mm; }' ''
mutar "termo com endereço abaixo de 7 pt" "$CSS" '${C} .osr-termo.osr-termo-com-endereco { font-size: 7pt; }' '${C} .osr-termo.osr-termo-com-endereco { font-size: 6.5pt; }'
mutar "caixa da foto abaixo do piso de 28 mm" "$CSS" '${C} .osr-foto-caixa, ${C} .osr-fotos-2 .osr-foto-caixa { height: 30mm; }' '${C} .osr-foto-caixa, ${C} .osr-fotos-2 .osr-foto-caixa { height: 20mm; }'
mutar "caixa da foto acima de 34 mm" "$CSS" '${C} .osr-foto-caixa, ${C} .osr-fotos-2 .osr-foto-caixa { height: 30mm; }' '${C} .osr-foto-caixa, ${C} .osr-fotos-2 .osr-foto-caixa { height: 40mm; }'
mutar "grade de 2 fotos continua em 62 mm" "$CSS" '${C} .osr-foto-caixa, ${C} .osr-fotos-2 .osr-foto-caixa { height: 30mm; }' '${C} .osr-foto-caixa { height: 30mm; }'
mutar "coluna de 6 fotos abaixo de 28 mm" "$CSS" "justify-content: center; gap: 2mm; }" "justify-content: center; gap: 6mm; }"
mutar "fotos não vão para uma linha só" "$CSS" "grid-template-columns: none; grid-auto-flow: column; " "grid-template-columns: none; "
mutar "nível 4 corta a foto" "$CSS" '${C} .osr-foto figcaption {' '${C} .osr-foto-caixa img { object-fit: cover; }
${C} .osr-foto figcaption {'
mutar "legenda da foto abaixo de 8 pt" "$CSS" '${C} .osr-foto figcaption { font-size: 8pt;' '${C} .osr-foto figcaption { font-size: 7pt;'
mutar "nível 3 já mexe nas fotos" "$CSS" "const CSS_POR_NIVEL = [CSS_NIVEL_1, CSS_NIVEL_2, CSS_NIVEL_3, CSS_NIVEL_4];" "const CSS_POR_NIVEL = [CSS_NIVEL_1, CSS_NIVEL_2, CSS_NIVEL_3 + CSS_NIVEL_4, CSS_NIVEL_4];"
mutar "nível 4 mexe fora das fotos" "$CSS" "\${C} .osr-foto figcaption {" "\${C} .osr-card-titulo { font-size: 7pt; }
\${C} .osr-foto figcaption {"
# ── nível 5 (zoom) ──
mutar "piso do zoom 0,60" "$REGRA" "export const PISO_ZOOM = 0.7;" "export const PISO_ZOOM = 0.6;"
mutar "piso do zoom 0,80" "$REGRA" "export const PISO_ZOOM = 0.7;" "export const PISO_ZOOM = 0.8;"
mutar "zoom sem piso" "$REGRA" "  if (!(fator >= PISO_ZOOM)) return null;
" ""
mutar "fator arredondado para cima" "$REGRA" "Math.floor((limiteMm * 100) / alturaMm) / 100" "Math.ceil((limiteMm * 100) / alturaMm) / 100"
mutar "fator arredondado ao mais perto" "$REGRA" "Math.floor((limiteMm * 100) / alturaMm) / 100" "Math.round((limiteMm * 100) / alturaMm) / 100"
mutar "fator acima de 1" "$REGRA" "const fator = Math.min(1, Math.floor((limiteMm * 100) / alturaMm) / 100);" "const fator = Math.floor((limiteMm * 100) / alturaMm) / 100;"
mutar "zoom quando o nível 4 cabe" "$REGRA" "  // Nem o nível 3 cabe: fotos menores, se a medida do nível 4 existir e couber.
" '  { const f = fatorZoom(alturas[NIVEL_FOTOS_MENORES], limiteMm); if (f !== null) return { nivel: NIVEL_ZOOM, agrupamento: "nenhum", motivo: "reduzido", fator: f }; }
'
mutar "zoom quando o nível 3 cabe" "$REGRA" "  for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) if (!valida(alturas[nivel])) return SEM_COMPACTACAO;" '  for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) if (!valida(alturas[nivel])) return SEM_COMPACTACAO;
  { const f = fatorZoom(alturas[NIVEL_FOTOS_MENORES], limiteMm); if (f !== null && f < 1) return { nivel: NIVEL_ZOOM, agrupamento: "nenhum", motivo: "reduzido", fator: f }; }'
mutar "zoom sem re-medir (regra)" "$REGRA" "  if (fatorValido(decisao.fator) && valida(alturaReduzidaMm) && alturaReduzidaMm <= limiteMm) return decisao;" "  return decisao;"
mutar "re-medida acima do limite ainda vale" "$REGRA" "valida(alturaReduzidaMm) && alturaReduzidaMm <= limiteMm) return decisao;" "valida(alturaReduzidaMm)) return decisao;"
mutar "zoom sem re-medir (tela)" "$MEDICAO" "return concluir(confirmarZoom(decisao, alturaReduzida, atual));" "return concluir(decisao);"
mutar "re-medida pela largura do recibo" "$MEDICAO" "alturaEmMm(recibo.getBoundingClientRect(), area.getBoundingClientRect().width, LARGURA_UTIL_MM)" "(() => { const c = recibo.getBoundingClientRect(); return alturaEmMm(c, c.width, LARGURA_UTIL_MM); })()"
mutar "fator inválido aceito no zoom" "$REGRA" "return typeof fator === \"number\" && Number.isFinite(fator) && fator >= PISO_ZOOM && fator <= 1;" "return typeof fator === \"number\";"
mutar "iPhone usando CSS zoom" "$CSS" '${C}:not(.osr-captura) { zoom:' '${C} { zoom:'
mutar "iPhone sem reduzir a imagem" "$IMPRESSAO" "gerarPDFReciboPersonalizado(recibo, { fator: compactacaoRecibo?.fator })" "gerarPDFReciboPersonalizado(recibo)"
mutar "jsPDF sem a posição reduzida" "$PDF" "if (reduzida) pdf.addImage(jpeg, \"JPEG\", reduzida.x, reduzida.y, reduzida.largura, reduzida.altura, undefined, \"FAST\");" "if (reduzida) pdf.addImage(jpeg, \"JPEG\", PAGINA_A4_MM.margem, PAGINA_A4_MM.margem, LARGURA_UTIL_MM, z - a, undefined, \"FAST\");"
mutar "centralização removida (CSS)" "$CSS" "zoom: \${fator}; margin-left: auto; margin-right: auto; }" "zoom: \${fator}; }"
mutar "centralização removida (jsPDF)" "$PAGINAS" "x: PAGINA_A4_MM.margem + (LARGURA_UTIL_MM - largura) / 2," "x: PAGINA_A4_MM.margem,"
mutar "jsPDF escala só a largura" "$PAGINAS" "  const altura = alturaMm * fator;" "  const altura = alturaMm;"
mutar "jsPDF escala só a altura" "$PAGINAS" "  const largura = LARGURA_UTIL_MM * fator;" "  const largura = LARGURA_UTIL_MM;"
mutar "jsPDF reduzido passa da folha" "$PAGINAS" "  if (altura > ALTURA_UTIL_MM) return null;
" ""
mutar "overflow hidden no lugar de reduzir" "$CSS" "zoom: \${fator}; margin-left: auto;" "overflow: hidden; max-height: 270mm; margin-left: auto;"
mutar "zoom com fator sem validar" "$CSS" "if (n > CSS_POR_NIVEL.length && fatorValido(fator))" "if (n > CSS_POR_NIVEL.length && fator)"
mutar "zoom também no nível 4" "$CSS" "if (n > CSS_POR_NIVEL.length && fatorValido(fator))" "if (n >= CSS_POR_NIVEL.length && fatorValido(fator))"
mutar "medição sem a fonte da impressão" "$CSS" "overflow: visible; padding: 0; margin: 0; font-size: 9pt; font-weight: 400;" "overflow: visible; padding: 0; margin: 0; font-weight: 400;"
mutar "medição sem a silhueta de 28 mm do index.css" "$CSS" '${M} .impressao-silhueta { max-width: 28mm; }' ''
mutar "medição mais forte que a compactação" "$CSS" 'const M = `html ${R}.osr-medicao`;' 'const M = `html body ${R}.osr-medicao.osr-medicao`;'

# ── tempo máximo da medição × espera das imagens ──
mutar "tempo da medição menor que a espera das imagens (6 s)" "$PAGINAS" "export const TEMPO_MAXIMO_MEDICAO_MS = TEMPO_MAXIMO_IMAGEM_MS + FOLGA_MEDICAO_MS;" "export const TEMPO_MAXIMO_MEDICAO_MS = 6000;"
mutar "tempo da medição = espera das imagens (folga 0)" "$PAGINAS" "export const FOLGA_MEDICAO_MS = 4000;" "export const FOLGA_MEDICAO_MS = 0;"
mutar "folga negativa" "$PAGINAS" "export const FOLGA_MEDICAO_MS = 4000;" "export const FOLGA_MEDICAO_MS = -2000;"
mutar "medição com 6 s próprios" "$MEDICAO" 'import { LARGURA_UTIL_MM, TEMPO_MAXIMO_IMAGEM_MS, TEMPO_MAXIMO_MEDICAO_MS } from "@/lib/ordemServico/paginasReciboPersonalizado";' 'import { LARGURA_UTIL_MM, TEMPO_MAXIMO_IMAGEM_MS } from "@/lib/ordemServico/paginasReciboPersonalizado";
const TEMPO_MAXIMO_MEDICAO_MS = 6000;'
mutar "limite da medição usa a espera das imagens" "$MEDICAO" "concluir(SEM_COMPACTACAO), TEMPO_MAXIMO_MEDICAO_MS);" "concluir(SEM_COMPACTACAO), TEMPO_MAXIMO_IMAGEM_MS);"
mutar "limite da medição com número solto" "$MEDICAO" "concluir(SEM_COMPACTACAO), TEMPO_MAXIMO_MEDICAO_MS);" "concluir(SEM_COMPACTACAO), 6000);"
mutar "estouro do tempo não vira nível 0" "$MEDICAO" "setTimeout(() => concluir(SEM_COMPACTACAO), TEMPO_MAXIMO_MEDICAO_MS);" "setTimeout(() => concluir({ ...SEM_COMPACTACAO, nivel: 3 }), TEMPO_MAXIMO_MEDICAO_MS);"
mutar "estouro do tempo sem decidir" "$MEDICAO" "setTimeout(() => concluir(SEM_COMPACTACAO), TEMPO_MAXIMO_MEDICAO_MS);" "setTimeout(() => undefined, TEMPO_MAXIMO_MEDICAO_MS);"
mutar "medida instável não vira nível 0" "$MEDICAO" "concluir(SEM_COMPACTACAO); // não estabilizou" "concluir(decidirCompactacao(anterior)); // não estabilizou"
mutar "erro na medição não vira nível 0" "$MEDICAO" "        concluir(SEM_COMPACTACAO);
      }" "        concluir({ ...SEM_COMPACTACAO, nivel: 1 });
      }"

[ "$(cat "$REGRA" "$CSS" "$MEDICAO" "$PAGINAS" "$PDF" "$IMPRESSAO" | shasum)" = "$antes" ] || { echo "ARQUIVO NÃO RESTAURADO"; exit 2; }
rm -f deno.lock
echo "sobreviventes: $sobreviventes"
[ "$sobreviventes" -eq 0 ]
