#!/usr/bin/env bash
# Prova de que os testes Deno da fase 2 pegam erros na função pura do valor do
# PIX (_shared/valorPix.ts) e no HMAC do CPF (_shared/cpfHmac.ts): estraga uma
# regra por vez, roda os testes e exige que FALHEM. Restaura no fim de cada um.
# Saída 0 = todos pegos; 1 = algum sobreviveu; 3 = base já vermelha.
# Uso (na raiz do repo): bash scripts/indicacao-fase2/mutantes-valor-pix.sh
# Mutantes do SQL: scripts/indicacao-fase2/mutantes-sql.sh (precisa de PGlite).
set -u
cd "$(git rev-parse --show-toplevel)"
VALOR=supabase/functions/_shared/valorPix.ts
HMAC=supabase/functions/_shared/cpfHmac.ts
TESTES="supabase/functions/_shared/valorPix.test.ts supabase/functions/_shared/cpfHmac.test.ts"
sobreviventes=0
pegos=0
antes=$(cat "$VALOR" "$HMAC" | shasum)

# shellcheck disable=SC2086
if ! deno test --no-lock --no-check $TESTES >/dev/null 2>&1; then
  echo "ABORTADO: os testes já falham sem mutação. Rode: deno test --no-lock $TESTES"
  exit 3
fi

mutar() { # nome arquivo de para
  local nome="$1" arq="$2" de="$3" para="$4"
  cp "$arq" "$arq.bak"
  if ! python3 -c 'import sys; p,a,b=sys.argv[1:]; s=open(p).read(); assert s.count(a)==1, "trecho não encontrado: "+a; open(p,"w").write(s.replace(a,b))' "$arq" "$de" "$para"; then
    mv "$arq.bak" "$arq"; echo "ERRO ao aplicar: $nome"; sobreviventes=$((sobreviventes+1)); return
  fi
  # shellcheck disable=SC2086
  if deno test --no-lock --no-check $TESTES >/dev/null 2>&1; then
    echo "SOBREVIVEU: $nome"; sobreviventes=$((sobreviventes+1))
  else
    echo "pego:       $nome"; pegos=$((pegos+1))
  fi
  mv "$arq.bak" "$arq"
}

# ── valorPix: cupom × indicação ──
mutar "soma cupom + indicação" "$VALOR" "    desconto = indicacaoEfetiva;" "    desconto = Math.min(indicacaoEfetiva + cupomEfetivo, limite);"
mutar "empate vai para a indicação" "$VALOR" "  if (indicacaoEfetiva > cupomEfetivo) {" "  if (indicacaoEfetiva >= cupomEfetivo && indicacaoEfetiva > 0) {"
mutar "vale o MENOR desconto" "$VALOR" "  if (indicacaoEfetiva > cupomEfetivo) {" "  if (indicacaoEfetiva < cupomEfetivo && indicacaoEfetiva > 0) {"
mutar "indicação sobre o valor já com cupom (aplica duas vezes)" "$VALOR" "  const descontoIndicacaoBruto = Math.floor((base * percent) / 100);" "  const descontoIndicacaoBruto = Math.floor(((base - descontoCupomBruto) * percent) / 100) + descontoCupomBruto;"
mutar "valor final desconta duas vezes" "$VALOR" "    valorFinal: base - desconto," "    valorFinal: Math.max(base - 2 * desconto, VALOR_MINIMO_CENTAVOS),"
mutar "compara sem limitar o cupom a base − 100" "$VALOR" "  const cupomEfetivo = Math.min(descontoCupomBruto, limite);" "  const cupomEfetivo = descontoCupomBruto;"
mutar "compara sem limitar a indicação a base − 100" "$VALOR" "  const indicacaoEfetiva = Math.min(descontoIndicacaoBruto, limite);" "  const indicacaoEfetiva = descontoIndicacaoBruto;"
mutar "desconto abaixo de R\$ 1,00 (sem mínimo)" "$VALOR" "  const limite = base - VALOR_MINIMO_CENTAVOS;" "  const limite = base;"
mutar "cupom com Math.floor (muda o preço do cupom)" "$VALOR" "  if (cupom.tipo === \"percent\") return Math.round(base * (cupom.valor / 100));" "  if (cupom.tipo === \"percent\") return Math.floor(base * (cupom.valor / 100));"
mutar "cupom ignorado" "$VALOR" "  const descontoCupomBruto = descontoDoCupom(base, entrada.cupom ?? null);" "  const descontoCupomBruto = 0;"
mutar "centavos de indicação gravados mesmo quando o cupom ganha" "$VALOR" "    descontoIndicacaoCentavos: origem === \"indicacao\" ? desconto : 0," "    descontoIndicacaoCentavos: indicacaoEfetiva,"
mutar "faixa some quando o cupom ganha" "$VALOR" "    descontoIndicacaoPercent: percent," "    descontoIndicacaoPercent: origem === \"indicacao\" ? percent : 0,"
# ── valorPix: plano e faixa ──
mutar "aplica no plano anual" "$VALOR" "  const percent = PLANOS_MENSAIS.has(entrada.plano) ? sanearFaixa(entrada.faixaIndicacao) : 0;" "  const percent = sanearFaixa(entrada.faixaIndicacao);"
mutar "básico anual na lista de planos com desconto" "$VALOR" "  \"basico_mensal\",
  \"intermediario_mensal\"," "  \"basico_mensal\",
  \"basico_anual\",
  \"intermediario_mensal\","
mutar "ultra mensal fora da lista" "$VALOR" "  \"profissional_ultra_mensal\",
];" "];"
mutar "arredonda a indicação para cima" "$VALOR" "  const descontoIndicacaoBruto = Math.floor((base * percent) / 100);" "  const descontoIndicacaoBruto = Math.ceil((base * percent) / 100);"
mutar "arredonda a indicação para o mais próximo" "$VALOR" "  const descontoIndicacaoBruto = Math.floor((base * percent) / 100);" "  const descontoIndicacaoBruto = Math.round((base * percent) / 100);"
mutar "ignora o teto (25% passa)" "$VALOR" "  if (faixa >= FAIXA_MAXIMA_INDICACAO) return FAIXA_MAXIMA_INDICACAO;" "  if (faixa >= FAIXA_MAXIMA_INDICACAO) return Math.floor(faixa);"
mutar "teto em 25%" "$VALOR" "export const FAIXA_MAXIMA_INDICACAO = 20;" "export const FAIXA_MAXIMA_INDICACAO = 25;"
mutar "faixa errada (15 vira 10)" "$VALOR" "  if (faixa >= 15) return 15;" "  if (faixa >= 15) return 10;"
mutar "faixa intermediária arredonda para cima (12 → 15)" "$VALOR" "  if (faixa >= 15) return 15;" "  if (faixa > 10) return 15;"
mutar "faixa 5 vira 10" "$VALOR" "  if (faixa >= 10) return 10;" "  if (faixa > 0) return 10;"
mutar "NaN/infinito não saneados" "$VALOR" "  if (typeof faixa !== \"number\" || !Number.isFinite(faixa) || faixa <= 0) return 0;" "  if (typeof faixa !== \"number\" || faixa <= 0) return 0;"
# ── valorPix: entradas inválidas ──
mutar "aceita valor-base decimal" "$VALOR" "  if (!Number.isSafeInteger(base) || base < VALOR_MINIMO_CENTAVOS) {" "  if (!Number.isFinite(base) || base < VALOR_MINIMO_CENTAVOS) {"
mutar "aceita valor-base abaixo de 100" "$VALOR" "  if (!Number.isSafeInteger(base) || base < VALOR_MINIMO_CENTAVOS) {" "  if (!Number.isSafeInteger(base) || base < 0) {"
mutar "aceita plano desconhecido" "$VALOR" "  if (!PLANOS_CONHECIDOS.has(entrada.plano)) {" "  if (false) {"
mutar "aceita cupom negativo" "$VALOR" "!Number.isFinite(cupom.valor) || cupom.valor < 0) {" "!Number.isFinite(cupom.valor)) {"
mutar "aceita cupom NaN/infinito" "$VALOR" "!Number.isFinite(cupom.valor) || cupom.valor < 0) {" "cupom.valor < 0) {"
mutar "recusa cupom percentual decimal (derrubaria a venda)" "$VALOR" "  if (typeof cupom.valor !== \"number\" || !Number.isFinite(cupom.valor) || cupom.valor < 0) {" "  if (!Number.isSafeInteger(cupom.valor) || cupom.valor < 0) {"
mutar "cupom percentual decimal truncado" "$VALOR" "  if (cupom.tipo === \"percent\") return Math.round(base * (cupom.valor / 100));" "  if (cupom.tipo === \"percent\") return Math.round(base * (Math.floor(cupom.valor) / 100));"
mutar "aceita cupom flat decimal" "$VALOR" "    if (!Number.isSafeInteger(cupom.valor)) throw new Error(\"Cupom com valor inválido.\");" ""
mutar "cupom de tipo desconhecido vira flat" "$VALOR" "  if (cupom.tipo === \"flat\") {" "  {"
# ── cpfHmac ──
mutar "sha256 simples (sem chave)" "$HMAC" "  const assinatura = await crypto.subtle.sign(\"HMAC\", chaveCripto, codificador.encode(PREFIXO_CPF_HMAC + digitos));" "  const assinatura = await crypto.subtle.digest(\"SHA-256\", codificador.encode(PREFIXO_CPF_HMAC + digitos));"
mutar "sem o prefixo de domínio" "$HMAC" "codificador.encode(PREFIXO_CPF_HMAC + digitos)" "codificador.encode(digitos)"
mutar "CPF em texto no lugar do HMAC" "$HMAC" "  return Array.from(new Uint8Array(assinatura))" "  return digitos + Array.from(new Uint8Array(assinatura))"
mutar "hex maiúsculo" "$HMAC" "    .map((b) => b.toString(16).padStart(2, \"0\"))" "    .map((b) => b.toString(16).padStart(2, \"0\").toUpperCase())"
mutar "sem chave usa chave vazia (não lança)" "$HMAC" "  if (typeof chave !== \"string\" || chave.length < TAMANHO_MINIMO_CHAVE) {
    throw new ChaveCpfHmacAusenteError();
  }" "  if (typeof chave !== \"string\") chave = \"\";"
mutar "aceita chave curta" "$HMAC" "  if (typeof chave !== \"string\" || chave.length < TAMANHO_MINIMO_CHAVE) {" "  if (typeof chave !== \"string\" || chave.length === 0) {"
mutar "não remove a formatação do CPF" "$HMAC" "cpf.replace(/\\D/g, \"\")" "cpf"
mutar "aceita CPF de 10 dígitos" "$HMAC" "  if (digitos.length !== 11) {" "  if (digitos.length < 10 || digitos.length > 11) {"
mutar "CPF na mensagem de erro" "$HMAC" "    throw new CpfInvalidoParaHmacError();" "    throw new Error(\"CPF inválido: \" + digitos);"
mutar "loga o CPF" "$HMAC" "  const codificador = new TextEncoder();" "  console.log(\"[cpfHmac] calculando\", digitos);
  const codificador = new TextEncoder();"
mutar "lerChaveCpfHmac lê outra variável" "$HMAC" "  const chave = ler(NOME_CHAVE_CPF_HMAC);" "  const chave = ler(\"CPF_HMAC_KEY\");"

depois=$(cat "$VALOR" "$HMAC" | shasum)
if [ "$antes" != "$depois" ]; then echo "ERRO: os arquivos não voltaram ao original"; exit 2; fi
echo
echo "$pegos pegos, $sobreviventes sobreviventes (de $((pegos+sobreviventes)))"
[ "$sobreviventes" -eq 0 ]
