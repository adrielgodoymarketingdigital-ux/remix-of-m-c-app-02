// Nota de PRODUTOS (NFC-e/NF-e) em PRODUÇÃO (Fiscal 8). As travas da NFS-e real são
// reaproveitadas inteiras (autorizarProducao, em nfseAcesso.ts e producaoLoja.ts); aqui
// fica só o que é da nota de produtos:
//   - liberação própria da loja (fiscal_produtos_producao_decisao = 'liberada'), que vale
//     também para o admin/titular; e o freio FISCAL_PRODUCAO_DESLIGADA também para ele;
//   - CSC de produção, em colunas separadas do CSC de teste;
//   - série e próximo número: o dono informa, o MecApp grava no emissor UMA vez, relê, e
//     daí em diante só o emissor controla o número.
// Erro de leitura ou resposta estranha sempre RECUSA.
import { type AcessoFiscal, json, type Linha, lerSegredo, MSG, RespostaPronta } from "./acesso.ts";
import { cifrar, decifrar, ErroCifra } from "./cifra.ts";
import { type AcessoProducaoNfse, autorizarProducao, chaveDaEmpresaNoAmbiente, chaveTitularParaLeitura, depsDoAmbiente, registrarEvento } from "./nfseAcesso.ts";
import type { ModeloNotaProdutos } from "./notaProdutosOS.ts";
import { configComEmpresaProducao, type EmpresaProducao, MSG_PRODUCAO } from "./producaoLoja.ts";
import type { ProvedorProdutos } from "./produtos.ts";
import type { DependenciasProdutos } from "./produtosAcesso.ts";
import { ErroProvedor } from "./provedor.ts";
import type { AmbienteSpedy } from "./spedy.ts";

export type OperacaoNumeracao = "numerar" | "csc";
export type ResultadoIniciar = "ok" | "em_andamento" | "ja_gravada" | "sem_numeracao" | "sem_config";

export interface AcessoProducaoProdutos extends AcessoProducaoNfse {
  /** Adaptador criado com ambiente "producao". */
  produtos: ProvedorProdutos;
  /** RPC fiscal_produtos_producao_decisao(user_id). Lança se a leitura falhar. */
  decisaoProdutos: (userId: string) => Promise<string>;
  numeracao: {
    /** RPC fiscal_produtos_numeracao_iniciar. */
    iniciar(configId: string, empresaId: string, modelo: ModeloNotaProdutos, operacao: OperacaoNumeracao): Promise<{ resultado: ResultadoIniciar; token: string | null }>;
    /** RPC fiscal_produtos_numeracao_encerrar. `gravada` só quando o emissor confirmou. */
    encerrar(configId: string, modelo: ModeloNotaProdutos, token: string, gravada?: NumeracaoInformada): Promise<boolean>;
  };
}

export const MSG_PRODUTOS_PRODUCAO = {
  naoLiberada: "A nota de produtos em produção ainda não está liberada para esta loja. Fale com o suporte.",
  confirmacao: "Confirme que entende que esta nota tem valor fiscal e não pode ser apagada.",
  semNumeracao: "Informe a série e o próximo número desta nota na tela Fiscal antes de emitir.",
  cscNaoEnviado: "O CSC de produção ainda não chegou ao emissor. Salve o CSC de novo na tela Fiscal.",
  numeracaoEmAndamento: "A numeração desta nota está sendo gravada. Nada foi emitido. Tente de novo em alguns minutos.",
  configuracaoEmissor: "A empresa não está pronta no emissor para esta nota em produção. Nada foi emitido. Fale com o suporte.",
  outroAmbiente: "Esta OS já tem uma nota de produtos ativa em outro ambiente (teste ou real). Não é possível emitir outra para a mesma OS.",
} as const;

/** A recusa: registra o bloqueio (sem dado pessoal) e lança a resposta. */
async function recusar(deps: DependenciasProdutos, motivo: string, error: string, status: number, contexto: Linha): Promise<never> {
  await registrarEvento(deps, null, "produtos.bloqueio", { motivo, ...contexto });
  throw new RespostaPronta(json({ error, motivo }, status));
}

/**
 * Todas as travas da NFS-e real para "emitir", mais a liberação própria da nota de
 * produtos. Devolve a empresa REAL do dono, ou null para o admin/titular.
 */
export async function autorizarProdutosProducao(
  deps: DependenciasProdutos,
  acesso: AcessoFiscal,
  p: { configId: string; hoje: () => string; contexto: Linha },
): Promise<EmpresaProducao | null> {
  const contexto = { ...p.contexto, nota: "produtos" };
  // Na NFS-e o freio não para o titular; na nota de produtos para todos.
  if (acesso.papel === "admin" && deps.producao?.loja?.freioLigado() !== false) {
    return await recusar(deps, "producao_desligada", MSG_PRODUCAO.freio, 503, contexto);
  }
  const loja = await autorizarProducao(deps, acesso, "emitir", { ...p, contexto });
  let decisao: string;
  try {
    decisao = await deps.producao!.decisaoProdutos(acesso.userId);
  } catch {
    return await recusar(deps, "producao_indisponivel", MSG_PRODUCAO.indisponivel, 503, contexto);
  }
  if (decisao !== "liberada") return await recusar(deps, "produtos_producao_nao_liberada", MSG_PRODUTOS_PRODUCAO.naoLiberada, 409, contexto);
  return loja;
}

/** depsDoAmbiente (NFS-e) mais o emissor de produtos do MESMO ambiente: nada do sandbox sobra em produção. */
export async function depsProdutosDoAmbiente(deps: DependenciasProdutos, ambiente: AmbienteSpedy, contexto: Linha): Promise<DependenciasProdutos> {
  const amb = await depsDoAmbiente(deps, ambiente, contexto);
  return ambiente === "producao" ? { ...amb, produtos: deps.producao!.produtos } : amb;
}

// ---------------------------------------------------------------------------
// CSC de produção
// ---------------------------------------------------------------------------

/** Contexto próprio: o CSC de produção não abre como o de teste nem como a chave da empresa. */
const contextoCsc = (configId: string) => `${configId}:csc-producao`;

export const cifrarCscProducao = (token: string, mestra: CryptoKey, configId: string) => cifrar(token, mestra, contextoCsc(configId));
export const decifrarCscProducao = (cifrado: string, mestra: CryptoKey, configId: string) => decifrar(cifrado, mestra, contextoCsc(configId));
export const temCscProducao = (s: Linha | null): boolean => !!s?.csc_producao_id && !!s?.csc_producao_token_cifrado;

// ---------------------------------------------------------------------------
// Numeração
// ---------------------------------------------------------------------------

export interface NumeracaoInformada {
  serie: string;
  proximoNumero: number;
}

/** Série de 1 a 999 e próximo número de 1 a 999999999, só números. null = inválido. */
export function validarNumeracaoProdutos(serie: unknown, proximo: unknown): NumeracaoInformada | null {
  const s = typeof serie === "string" ? serie.trim() : "";
  const n = typeof proximo === "string" ? proximo.trim() : "";
  if (!/^\d{1,3}$/.test(s) || Number(s) < 1 || !/^\d{1,9}$/.test(n) || Number(n) < 1) return null;
  return { serie: String(Number(s)), proximoNumero: Number(n) };
}

/** O que está gravado para ESTA empresa do emissor. emAndamento = alguém está configurando agora. */
export function numeracaoProducao(segredo: Linha | null, modelo: ModeloNotaProdutos, empresaId: string, agora: string): { serie: string | null; emAndamento: boolean } {
  const n = (segredo?.numeracao_producao as Record<string, Linha> | null | undefined)?.[modelo];
  if (!n || n.empresa !== empresaId) return { serie: null, emAndamento: false };
  return {
    serie: n.gravada_em && typeof n.serie === "string" ? n.serie : null,
    emAndamento: typeof n.tentativa_ate === "string" && Date.parse(n.tentativa_ate) > Date.parse(agora),
  };
}

export type ResultadoConfigurar =
  | { ok: true }
  | { ok: false; motivo: Exclude<ResultadoIniciar, "ok"> | "nota_processando" | "numero_menor" | "fora_de_producao" | "sem_csc"; proximo?: number };

/**
 * Grava no emissor o bloco do modelo em PRODUÇÃO: numeração (só na primeira vez) e, na
 * NFC-e, o CSC. Quem chama já passou por autorizarProdutosProducao.
 *
 * O PUT da Spedy leva o próximo número junto; por isso só roda com a trava aberta no
 * banco, que para a emissão real do modelo, e nunca com nota do modelo em processamento.
 * Lança ErroProvedor (sem texto do emissor). Resultado incerto NÃO abre a trava: ela
 * vence sozinha em 5 minutos.
 */
export async function configurarProdutosProducao(
  amb: DependenciasProdutos,
  p: { userId: string; config: Linha; loja: EmpresaProducao | null; modelo: ModeloNotaProdutos; numeracao?: NumeracaoInformada },
): Promise<ResultadoConfigurar> {
  const { modelo, numeracao } = p;
  const configId = String(p.config.id);
  const config = p.loja ? configComEmpresaProducao(p.config, p.loja) : p.config;
  const empresaId = String(config.spedy_company_id ?? "");
  // Só para conferir que a empresa é mesmo desta loja (e, no dono, nunca a titular).
  await chaveDaEmpresaNoAmbiente(amb, config, "producao", p.loja);
  const segredo = await lerSegredo(amb, configId);
  if (modelo === "nfce" && !temCscProducao(segredo)) return { ok: false, motivo: "sem_csc" };

  const trava = amb.producao!.numeracao;
  const inicio = await trava.iniciar(configId, empresaId, modelo, numeracao ? "numerar" : "csc");
  if (inicio.resultado !== "ok" || !inicio.token) return { ok: false, motivo: inicio.resultado === "ok" ? "em_andamento" : inicio.resultado };
  const token = inicio.token;
  const agora = amb.agora ?? (() => new Date().toISOString());

  try {
    // Depois da trava: a emissão grava a linha e só então confere a trava. Um dos dois sempre vê o outro.
    const r = await amb.db.from("notas_fiscais").select("id").eq("user_id", p.userId).eq("tipo", modelo)
      .eq("ambiente", "producao").eq("status", "processando").limit(1);
    if (r.error) throw new Error("notas_fiscais: leitura falhou");
    if (((r.data as Linha[] | null) ?? []).length > 0) {
      await trava.encerrar(configId, modelo, token);
      return { ok: false, motivo: "nota_processando" };
    }

    const cifrado = String(segredo?.csc_producao_token_cifrado ?? "");
    let csc: { tokenId: string; token: string } | undefined;
    if (modelo === "nfce") {
      try {
        csc = { tokenId: String(segredo!.csc_producao_id), token: await decifrarCscProducao(cifrado, await amb.chaveMestra(), configId) };
      } catch (err) {
        if (err instanceof ErroCifra) throw new RespostaPronta(json({ error: MSG.cifraServidor }, 500));
        throw new Error("CSC: leitura falhou");
      }
    }
    const feito = await amb.produtos.configurarProducao(modelo, empresaId, chaveTitularParaLeitura(amb), { numeracao, csc });
    if (feito.resultado !== "configurada") {
      await trava.encerrar(configId, modelo, token);
      return { ok: false, motivo: feito.resultado, proximo: feito.resultado === "numero_menor" ? feito.proximo : undefined };
    }
    if (csc) {
      // Só marca se o CSC guardado ainda é o que foi enviado (outra aba pode ter trocado).
      const up = await amb.db.from("fiscal_segredos").update({ csc_producao_enviado_em: agora() })
        .eq("config_id", configId).eq("csc_producao_token_cifrado", cifrado);
      if (up.error) throw new Error("fiscal_segredos: atualização falhou");
    }
    if (!(await trava.encerrar(configId, modelo, token, numeracao))) throw new Error("numeração: a trava foi perdida");
    return { ok: true };
  } catch (err) {
    if (!(err instanceof ErroProvedor && err.resultadoIncerto)) await trava.encerrar(configId, modelo, token).catch(() => false);
    throw err;
  }
}
