/**
 * Exclusão permanente de aparelho (lixeira › Excluir permanentemente).
 *
 * 1) Não devolve vaga do plano: o banco (trigger trg_dispositivos_fantasma_cota,
 *    migration 20261201120000) grava um "fantasma" em cota_registros_apagados
 *    com a data de cadastro original, e o limite soma vivos + fantasmas
 *    (ver limiteDispositivosPeriodo.ts e cotaComApagados.ts).
 *    Carência: aparelho cadastrado há MENOS de 30 min sai sem custar vaga
 *    (cadastro errado/duplicado). A regra vale no banco; aqui só para o texto.
 *
 * 2) Aparelho com histórico NÃO é excluído permanentemente (fica na lixeira).
 *    "Ligado" = qualquer uma destas linhas apontando para o aparelho:
 *      vendas.dispositivo_id ............ (FK NO ACTION: o banco já barra, erro 23503)
 *      vendas_trocas.dispositivo_entrada_id (FK SET NULL: o banco NÃO barra e apagaria a ligação)
 *      dispositivo_imeis com vendido = true (FK CASCADE: o banco apagaria o IMEI vendido)
 *    OS não tem ligação por id com o estoque (guarda marca/modelo/IMEI em texto).
 *
 * Sem dependências (testado com Deno em scripts/testes-limite-dispositivos-apagados/).
 */

/** Mesmo valor de c_carencia no trigger do banco — mudar os dois juntos. */
export const CARENCIA_FANTASMA_MINUTOS = 30;
const CARENCIA_MS = CARENCIA_FANTASMA_MINUTOS * 60 * 1000;

export const MENSAGEM_BLOQUEIO_EXCLUSAO =
  "Este aparelho tem venda ou OS ligada e fica na lixeira para preservar o histórico.";
export const AVISO_LIXEIRA_VAGA = "Excluir permanentemente não libera vaga do plano.";
export const MENSAGEM_ERRO_VERIFICACAO =
  "Não foi possível conferir o histórico do aparelho. Tente de novo em instantes.";

/**
 * A exclusão permanente ocupa vaga (gera fantasma)? Igual ao trigger:
 * sem data (ou data inválida) ocupa; idade < 30 min não ocupa; 30 min ou mais ocupa.
 */
export function exclusaoOcupaVaga(createdAt: string | null | undefined, agora: Date = new Date()): boolean {
  if (!createdAt) return true;
  const criado = new Date(createdAt).getTime();
  if (Number.isNaN(criado)) return true;
  return agora.getTime() - criado >= CARENCIA_MS;
}

/** Texto da confirmação: dentro da carência avisa que não custa vaga; fora, que não libera. */
export function textoVagaNaConfirmacao(createdAt: string | null | undefined, agora: Date = new Date()): string {
  return exclusaoOcupaVaga(createdAt, agora)
    ? "A vaga que ele ocupa no limite do plano não é liberada."
    : `Cadastrado há menos de ${CARENCIA_FANTASMA_MINUTOS} minutos: a exclusão não conta no limite do plano.`;
}

export interface VinculosDispositivo {
  vendas: number;
  trocas: number;
  imeisVendidos: number;
}

/** Mensagem de bloqueio, ou null quando o aparelho pode ser excluído permanentemente. */
export function motivoBloqueioExclusao(v: VinculosDispositivo): string | null {
  return v.vendas > 0 || v.trocas > 0 || v.imeisVendidos > 0 ? MENSAGEM_BLOQUEIO_EXCLUSAO : null;
}

/** Erro de FK do Postgres (23503): o banco barrou porque ainda existe linha ligada. */
export function ehErroDeVinculo(erro: unknown): boolean {
  return typeof erro === "object" && erro !== null && (erro as { code?: unknown }).code === "23503";
}

export type ResultadoVerificacaoExclusao =
  | { estado: "liberado" }
  | { estado: "bloqueado"; mensagem: string }
  | { estado: "erro"; mensagem: string };

export interface ContagemConsulta {
  count: number | null;
  error: unknown;
}

/** Resultado da conferência (as 3 contagens). Consulta com erro ou sem número: não exclui. */
export function resultadoVerificacao(contagens: {
  vendas: ContagemConsulta;
  trocas: ContagemConsulta;
  imeisVendidos: ContagemConsulta;
}): ResultadoVerificacaoExclusao {
  const lista = [contagens.vendas, contagens.trocas, contagens.imeisVendidos];
  if (lista.some((c) => c.error || typeof c.count !== "number")) {
    return { estado: "erro", mensagem: MENSAGEM_ERRO_VERIFICACAO };
  }
  const motivo = motivoBloqueioExclusao({
    vendas: contagens.vendas.count as number,
    trocas: contagens.trocas.count as number,
    imeisVendidos: contagens.imeisVendidos.count as number,
  });
  return motivo ? { estado: "bloqueado", mensagem: motivo } : { estado: "liberado" };
}
