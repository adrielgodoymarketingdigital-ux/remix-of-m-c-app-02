/**
 * Regras puras do formulário "Registrar Nova Compra" no celular: o que falta
 * preencher (aviso perto do botão e aba marcada), quando perguntar antes de
 * sair sem registrar e o envio de foto/documento com limite de tempo e
 * cancelamento (o botão nunca fica preso em "Aguarde o envio da foto...").
 * Sem dependências além de fluxoCompra.ts (testado com Deno em
 * scripts/testes-compra-celular/).
 *
 * Caso real (dez/2026, celular): 21 vendedores e 27 aparelhos cadastrados nas
 * janelas de "+ Novo", mas só 1 compra gravada — o botão ficava no fim de um
 * formulário longo, o aviso de campo faltando era só um toast e o diálogo
 * fechava sem avisar que a compra não tinha sido registrada.
 */
import { TempoEsgotado, comLimiteDeTempo } from "./fluxoCompra.ts";

// ── Campos obrigatórios ────────────────────────────────────────────────────

export type AbaCompra = "compra" | "documentos" | "fotos" | "assinaturas" | "observacoes";

export interface CampoObrigatorio {
  campo: string;
  rotulo: string;
  /** Aba onde o campo fica; sem aba = parte de cima do formulário (sempre visível). */
  aba?: AbaCompra;
}

/** Na ordem da tela. */
export const CAMPOS_OBRIGATORIOS_COMPRA: readonly CampoObrigatorio[] = [
  { campo: "tipo_origem", rotulo: "Origem" },
  { campo: "pessoa_id", rotulo: "Pessoa" },
  { campo: "fornecedor_id", rotulo: "Fornecedor" },
  { campo: "dispositivo_id", rotulo: "Dispositivo" },
  { campo: "data_compra", rotulo: "Data da compra", aba: "compra" },
  { campo: "valor_pago", rotulo: "Valor pago", aba: "compra" },
  { campo: "forma_pagamento", rotulo: "Forma de pagamento", aba: "compra" },
  { campo: "condicao_aparelho", rotulo: "Condição do aparelho", aba: "compra" },
];

export interface ValoresObrigatoriosCompra {
  tipo_origem?: string | null;
  pessoa_id?: string | null;
  fornecedor_id?: string | null;
  dispositivo_id?: string | null;
  data_compra?: string | null;
  valor_pago?: string | null;
  forma_pagamento?: string | null;
  condicao_aparelho?: string | null;
}

const vazio = (v: string | null | undefined) => !v || !v.trim();

/**
 * Campos obrigatórios ainda vazios, na ordem da tela. Mesma regra do schema do
 * diálogo: pessoa só na origem "terceiro", fornecedor só na "fornecedor" e
 * dispositivo só fora do modo inline (lá ele é vinculado depois).
 */
export function camposFaltando(valores: ValoresObrigatoriosCompra, opcoes: { modoInline?: boolean } = {}): CampoObrigatorio[] {
  const tipo = valores.tipo_origem;
  return CAMPOS_OBRIGATORIOS_COMPRA.filter(({ campo }) => {
    switch (campo) {
      case "tipo_origem":
        return tipo !== "terceiro" && tipo !== "fornecedor";
      case "pessoa_id":
        return tipo === "terceiro" && vazio(valores.pessoa_id);
      case "fornecedor_id":
        return tipo === "fornecedor" && vazio(valores.fornecedor_id);
      case "dispositivo_id":
        return !opcoes.modoInline && vazio(valores.dispositivo_id);
      default:
        return vazio(valores[campo as keyof ValoresObrigatoriosCompra]);
    }
  });
}

/** Abas que têm campo obrigatório vazio (para marcar a aba). */
export function abasComPendencia(faltando: readonly CampoObrigatorio[]): Set<AbaCompra> {
  return new Set(faltando.map((c) => c.aba).filter((a): a is AbaCompra => !!a));
}

/** "Pessoa, Valor pago e Condição do aparelho". */
export function listarRotulos(faltando: readonly CampoObrigatorio[]): string {
  const r = faltando.map((c) => c.rotulo);
  if (r.length <= 1) return r.join("");
  return `${r.slice(0, -1).join(", ")} e ${r[r.length - 1]}`;
}

// ── Sair sem registrar ─────────────────────────────────────────────────────

export const PERGUNTA_SAIR_SEM_COMPRA =
  "Você cadastrou vendedor ou aparelho, mas ainda não registrou a compra. Sair mesmo assim?";

/**
 * Pergunta antes de fechar só quando algo foi criado nesta sessão do diálogo
 * (vendedor pelo "Nova Pessoa", aparelho pelo "Novo Dispositivo" ou pelo "+")
 * e a compra ainda não foi gravada. Nada criado = fecha direto.
 */
export function deveConfirmarSaida(estado: {
  pessoaCriadaId?: string | null;
  dispositivosCriados?: number;
  compraGravada: boolean;
}): boolean {
  if (estado.compraGravada) return false;
  return !!estado.pessoaCriadaId || (estado.dispositivosCriados ?? 0) > 0;
}

// ── Envio de foto/documento com limite de tempo e cancelamento ─────────────

export type MotivoFalhaEnvio = "tempo_esgotado" | "erro" | "cancelado";

export type FalhaEnvioArquivo = { ok: false; motivo: MotivoFalhaEnvio; erro?: unknown };
export type ResultadoEnvioArquivo<T> = { ok: true; valor: T } | FalhaEnvioArquivo;

/** Guarda de tipo (o projeto não usa strictNullChecks, então `!r.ok` não estreita a união). */
export function envioFalhou<T>(r: ResultadoEnvioArquivo<T>): r is FalhaEnvioArquivo {
  return r.ok === false;
}

export class EnvioCancelado extends Error {
  constructor() {
    super("Envio cancelado");
    this.name = "EnvioCancelado";
  }
}

function quandoAbortar(signal: AbortSignal | undefined): Promise<never> | null {
  if (!signal) return null;
  return new Promise<never>((_, rejeitar) => {
    if (signal.aborted) rejeitar(new EnvioCancelado());
    else signal.addEventListener("abort", () => rejeitar(new EnvioCancelado()), { once: true });
  });
}

/**
 * Roda um envio e sempre termina: com o valor, com erro, ao estourar `ms` ou ao
 * cancelar pelo `signal`. Se o envio original ainda terminar depois (o arquivo
 * chegou ao storage mas já foi descartado), `aoTerminarTarde` recebe o valor
 * para limpar o arquivo órfão.
 */
export async function enviarArquivoComLimite<T>(
  enviar: () => Promise<T>,
  opcoes: { ms: number; etapa: string; signal?: AbortSignal; aoTerminarTarde?: (valor: T) => void },
): Promise<ResultadoEnvioArquivo<T>> {
  if (opcoes.signal?.aborted) return { ok: false, motivo: "cancelado" };
  let promessa: Promise<T>;
  try {
    promessa = enviar();
  } catch (erro) {
    return { ok: false, motivo: "erro", erro };
  }
  const corrida: Promise<T>[] = [comLimiteDeTempo(promessa, opcoes.ms, opcoes.etapa)];
  const aborto = quandoAbortar(opcoes.signal);
  if (aborto) corrida.push(aborto);
  try {
    const valor = await Promise.race(corrida);
    return { ok: true, valor };
  } catch (erro) {
    const motivo: MotivoFalhaEnvio =
      erro instanceof EnvioCancelado ? "cancelado" : erro instanceof TempoEsgotado ? "tempo_esgotado" : "erro";
    if (motivo !== "erro") promessa.then((v) => opcoes.aoTerminarTarde?.(v), () => {});
    return { ok: false, motivo, erro };
  }
}

export interface ResultadoLote<I, T> {
  enviados: T[];
  falhas: { item: I; motivo: MotivoFalhaEnvio }[];
  cancelado: boolean;
}

/**
 * Envia os arquivos um por um, cada um com seu limite de tempo. Sempre resolve
 * (nunca fica pendurado): quem chama libera o botão no finally. Cancelado, os
 * itens que faltavam não são enviados.
 */
export async function enviarLote<I, T>(
  itens: readonly I[],
  enviarUm: (item: I) => Promise<T>,
  opcoes: { msPorItem: number; signal?: AbortSignal; aoTerminarTarde?: (valor: T) => void },
): Promise<ResultadoLote<I, T>> {
  const enviados: T[] = [];
  const falhas: { item: I; motivo: MotivoFalhaEnvio }[] = [];
  for (const item of itens) {
    if (opcoes.signal?.aborted) return { enviados, falhas, cancelado: true };
    const r = await enviarArquivoComLimite(() => enviarUm(item), {
      ms: opcoes.msPorItem,
      etapa: "Enviar arquivo",
      signal: opcoes.signal,
      aoTerminarTarde: opcoes.aoTerminarTarde,
    });
    if (!envioFalhou(r)) enviados.push(r.valor);
    else if (r.motivo === "cancelado") return { enviados, falhas, cancelado: true };
    else falhas.push({ item, motivo: r.motivo });
  }
  return { enviados, falhas, cancelado: false };
}

/** Mensagem curta para a falha de um arquivo (toast e aviso na aba). `nome`: "Foto", "2 fotos", "Documento (frente)". */
export function mensagemFalhaEnvio(nome: string, motivo: MotivoFalhaEnvio): string {
  if (motivo === "tempo_esgotado") {
    return `${nome}: o envio demorou demais e foi interrompido. Tente de novo com uma internet melhor ou registre a compra sem esse arquivo.`;
  }
  if (motivo === "cancelado") return "Envio cancelado. Você pode registrar a compra sem esse arquivo.";
  return `${nome}: não foi possível enviar. Tente de novo ou registre a compra sem esse arquivo.`;
}
