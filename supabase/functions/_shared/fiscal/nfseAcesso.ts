// Partes comuns de fiscal-nfse-emitir, fiscal-nfse-consultar e fiscal-nfse-info
// (fase 4), e da leitura em produção de fiscal-status-sincronizar. Estende
// DependenciasFiscais (acesso.ts) sem alterá-la.
import {
  type AcessoFiscal,
  autenticarDonoLiberado,
  chaveDaEmpresa,
  type DependenciasFiscais,
  hojeBrasilia,
  json,
  lerSegredo,
  type Linha,
  MARCADOR_TITULAR,
  MSG as MSG_ACESSO,
  RespostaPronta,
} from "./acesso.ts";
import type { ArmazenamentoCopias } from "./copiaNotas.ts";
import type { UsoNotas } from "./limiteNotas.ts";
import type { ProvedorNfse } from "./nfse.ts";
import {
  type AcessoProducaoLoja,
  chaveDaLojaEmProducao,
  conferirLeituraProducaoDono,
  conferirProducaoDono,
  configComEmpresaProducao,
  type EmpresaProducao,
} from "./producaoLoja.ts";
import type { ProvedorFiscal } from "./provedor.ts";
import type { AmbienteSpedy } from "./spedy.ts";

export interface Armazenamento {
  /** Grava no bucket privado notas-fiscais (service role). Sobrescreve se já existir. */
  gravar(caminho: string, bytes: Uint8Array, tipo: "application/xml" | "application/pdf"): Promise<void>;
}

/**
 * Acesso à PRODUÇÃO da Spedy: emissão e consulta (fiscal-nfse-emitir e
 * fiscal-nfse-consultar) e só leitura (fiscal-nfse-info e
 * fiscal-status-sincronizar). Nada daqui é usado por homologação. Valores vêm
 * de secrets; nunca logar.
 */
export interface AcessoProducaoNfse {
  /** Provedor criado com ambiente "producao" (SPEDY_PRODUCAO_URL). */
  nfse: ProvedorNfse;
  /** Secret SPEDY_PROD_API_KEY (chave da empresa titular em produção); "" se ausente. */
  chaveTitular: () => string;
  /** Secret SPEDY_PROD_TITULAR_ID (id da titular em produção); "" se ausente. */
  titularId: () => string;
  /** Secret FISCAL_PRODUCAO_USER_IDS (user_ids separados por vírgula); "" se ausente. */
  usuariosLiberados: () => string;
  /**
   * Só leitura do certificado na PRODUÇÃO (criarSpedyLeituraEmpresa com ambiente
   * "producao"). Ausente = fiscal-status-sincronizar em produção falha fechada.
   */
  empresa?: Pick<ProvedorFiscal, "lerEmpresa">;
  /** Travas do DONO de loja (D3, producaoLoja.ts). Ausente = nenhum dono emite nota real. O admin nunca usa. */
  loja?: AcessoProducaoLoja;
}

/** O mínimo para decidir/trocar o ambiente: as dependências fiscais e, se houver, o acesso de produção. */
export type DependenciasComProducao = DependenciasFiscais & { producao?: AcessoProducaoNfse; nfse?: ProvedorNfse };

export type DependenciasNfse = DependenciasFiscais & {
  /** Provedor de HOMOLOGAÇÃO (sandbox). chaveTitular/titularId de DependenciasFiscais são do sandbox. */
  nfse: ProvedorNfse;
  /** Ausente = produção bloqueada (falha fechada). */
  producao?: AcessoProducaoNfse;
  armazenamento: Armazenamento;
  /** Cópia privada de XML/PDF (Fiscal 7, D). Ausente = não copia. */
  copias?: ArmazenamentoCopias;
  /**
   * Uso e limite de notas do mês do dono (RPC fiscal_uso_e_limite_v2; Parte D, D6).
   * Só consultado para dono liberado (o admin nunca). Lança se a leitura falhar.
   */
  usoNotasMes: (userId: string) => Promise<UsoNotas>;
  /** Consulta leve (RPC fiscal_loja_sem_limite), só quando usoNotasMes falhou. */
  lojaSemLimite: (userId: string) => Promise<boolean>;
  /** De onde vem o limite (RPC fiscal_limite_origem), só para a mensagem do 429. */
  origemLimite?: (userId: string) => Promise<string>;
  /** ISO do instante atual (injetável nos testes). */
  agora?: () => string;
  /** Descrição padrão da NFS-e (só os testes trocam; o normal é DESCRICAO_PADRAO_SERVICO). */
  descricaoPadrao?: string;
};

export const MSG_NFSE_FLUXO = {
  corpo: "Envie o identificador da ordem de serviço.",
  corpoNota: "Envie o identificador da nota.",
  faltaDados: "Faltam dados na tela Fiscal para emitir a NFS-e.",
  osNaoEncontrada: "Ordem de serviço não encontrada.",
  notaNaoEncontrada: "Nota não encontrada.",
  filial: "Por enquanto a NFS-e é emitida só pela matriz.",
  semMaoDeObra: "Esta OS não tem mão de obra (serviço) com valor. A NFS-e é só do serviço; peças não entram.",
  pecaEmbutida:
    "Esta OS tem serviço com peça embutida no preço (regra antiga) e não dá para separar a mão de obra. Ajuste a OS antes de emitir.",
  desconto: "Esta OS tem desconto. Nesta fase de testes a NFS-e ainda não trata desconto.",
  descricaoVazia: "A descrição do serviço não pode ficar vazia.",
  issRetido: "Esta nota pode ter ISS retido. Confirme com seu contador antes de emitir.",
  ambienteEmpresa: "O ambiente desta empresa no emissor não está em homologação. Ajuste no painel do emissor.",
  ambienteEmpresaProducao: "O ambiente desta empresa no emissor não está em produção. Ajuste no painel do emissor.",
  portal: "Este município exige login da prefeitura. Ainda não suportado.",
  soNacional: "Nesta fase a NFS-e só é emitida pelo Emissor Nacional. Ajuste o método de emissão no painel do emissor.",
  ambienteInesperado:
    "Ambiente inesperado: o emissor devolveu a nota fora da homologação. Ela não vale como teste; confira o painel do emissor.",
  ambienteInesperadoProducao:
    "Ambiente inesperado: o emissor devolveu a nota fora da produção. Confira o painel do emissor antes de tentar de novo.",
  ambienteDesconhecido: "O ambiente fiscal da loja não é reconhecido. Fale com o suporte.",
  producaoNaoLiberada: "A emissão de nota fiscal real não está liberada para esta conta.",
  confirmacaoNotaReal: "Confirme que entende que esta é uma nota fiscal real antes de emitir.",
  producaoNaoConfigurada: "A emissão de nota fiscal real não está configurada no servidor. Fale com o suporte.",
  producaoSoTitular: "Em produção, a loja precisa estar ligada à empresa titular do emissor. Fale com o suporte.",
  notaOutroAmbiente:
    "Esta OS já tem uma NFS-e ativa em outro ambiente (teste ou real). Não é possível emitir outra para a mesma OS.",
  consultaOutroAmbiente:
    "Esta nota foi emitida em outro ambiente (teste ou real) e não pode ser atualizada com a configuração atual da loja.",
  incerto: "O emissor não respondeu a tempo. A nota ficou em conferência: clique em Atualizar status em alguns minutos.",
  conferirAntes: "Não foi possível conferir a tentativa anterior no emissor. Tente de novo em instantes.",
  arquivosPendentes: "Nota autorizada, mas o XML/PDF ainda não foi guardado. Clique em Atualizar status.",
} as const;

/**
 * Chave para LER GET /companies/{id}/settings. A Spedy confirmou (2026-12-17) que
 * as rotas /v1/companies recusam a chave da empresa (403) e exigem a chave da
 * TITULAR (Owner), secret SPEDY_SANDBOX_API_KEY. Emissão e consulta da nota
 * continuam com chaveDaEmpresa. Sem o secret: 500 (falha fechada). Nunca logar.
 */
export function chaveTitularParaLeitura(deps: DependenciasFiscais): string {
  const chave = deps.chaveTitular().trim();
  if (!chave) throw new RespostaPronta(json({ error: MSG_ACESSO.titularNaoConfigurada }, 500));
  return chave;
}

/** Nosso regime -> taxRegime da Spedy (mesma tabela de spedy.ts, que não a exporta). */
export const REGIME_SPEDY: Record<string, string> = {
  mei: "simplesNacionalMEI",
  simples_nacional: "simplesNacional",
  lucro_presumido: "regimeNormal",
  lucro_real: "regimeNormal",
};

/** Colunas da nota que podem voltar ao navegador (nada de payload nem retorno). */
export const COLUNAS_PUBLICAS_NOTA =
  "id,origem_id,tipo,status,tentativa,numero,protocolo,motivo_erro,incerto,spedy_status,ambiente_emissor,xml_url,pdf_url,emitida_em,created_at,motivo_cancelamento,cancelada_em";

export const notaPublica = (n: Linha) =>
  Object.fromEntries(COLUNAS_PUBLICAS_NOTA.split(",").map((c) => [c, n[c] ?? null]));

/**
 * Evento em notas_fiscais_eventos. payload SEM dados pessoais (nada de nome,
 * CPF/CNPJ, e-mail, chave). Só o motivo bruto do emissor (decisão da fase 4).
 * Falha ao registrar não derruba o fluxo (vai para o log sem detalhe sensível).
 */
export async function registrarEvento(
  deps: Pick<DependenciasFiscais, "db" | "log">,
  notaId: string | null,
  tipo: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const r = await deps.db.from("notas_fiscais_eventos").insert({
    evento_id: `mecapp:${crypto.randomUUID()}`,
    nota_id: notaId,
    tipo,
    payload,
    assinatura_valida: false,
    processado: true,
  });
  if (r?.error) (deps.log ?? (() => {}))("evento não registrado", { tipo, message: r.error.message });
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lê o corpo { [campo]: uuid }. null se inválido. */
export async function uuidDoCorpo(req: Request, campo: string): Promise<string | null> {
  try {
    const corpo = await req.json();
    const v = corpo && typeof corpo === "object" ? (corpo as Record<string, unknown>)[campo] : null;
    return typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Id da matriz ativa do dono (empresas: proprietario_id = dono, tipo = 'matriz',
 * ativa = true). Mesma consulta de buscarMatrizIdCore (src/lib/multiempresas/
 * identidadeGravacao.core.ts), mais o filtro de ativa. Nunca lança: erro de
 * leitura, nenhuma ou mais de uma matriz = desconhecida = null (falha fechada
 * em quem usa).
 */
export async function matrizIdDoDono(deps: DependenciasFiscais, donoId: string): Promise<string | null> {
  try {
    const r = await deps.db.from("empresas").select("id")
      .eq("proprietario_id", donoId).eq("tipo", "matriz").eq("ativa", true).limit(2);
    if (r.error) return null;
    const linhas = (r.data as Linha[] | null) ?? [];
    if (linhas.length !== 1) return null;
    const id = linhas[0].id;
    return typeof id === "string" && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Ambiente (homologação x produção controlada)
// ---------------------------------------------------------------------------

/**
 * fiscal_config da matriz para as funções de NFS-e (emitir/consultar) e as de
 * leitura (info/status): aceita 'homologacao' e 'producao'. Criar empresa e
 * enviar certificado continuam com lerMatrizHomologacao (acesso.ts), que recusa produção.
 */
export async function lerMatrizNfse(deps: DependenciasFiscais, userId: string): Promise<{ config: Linha; ambiente: AmbienteSpedy }> {
  const r = await deps.db.from("fiscal_config").select("*").eq("user_id", userId).is("empresa_id", null).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  if (!r.data) throw new RespostaPronta(json({ error: MSG_ACESSO.semConfig }, 400));
  const ambiente = (r.data as Linha).ambiente;
  if (ambiente === "homologacao" || ambiente === "producao") return { config: r.data as Linha, ambiente };
  throw new RespostaPronta(json({ error: MSG_NFSE_FLUXO.ambienteDesconhecido }, 403));
}

/**
 * Ambiente gravado na nota. Só 'producao' explícito é produção; 'homologacao'
 * (ou ausente, como nas linhas antigas de teste) é homologação. Outro valor: null.
 */
export function ambienteDaNota(nota: Linha): AmbienteSpedy | null {
  const a = nota.ambiente;
  if (a === "producao") return "producao";
  if (a === "homologacao" || a === undefined || a === null) return "homologacao";
  return null;
}

/** FISCAL_PRODUCAO_USER_IDS: lista separada por vírgula, espaços nas pontas ignorados, comparação exata. */
export function usuarioLiberadoProducao(lista: string | null | undefined, userId: string): boolean {
  if (!userId) return false;
  return String(lista ?? "").split(",").map((x) => x.trim()).filter(Boolean).includes(userId);
}

/**
 * Trava da produção do ADMIN/titular, a de sempre: user_id em
 * FISCAL_PRODUCAO_USER_IDS. Secret ausente/vazio, usuário fora da lista ou quem
 * não é admin: registra o bloqueio e responde 409 "producao_nao_liberada".
 * Nada é chamado no emissor. O dono de loja tem as próprias travas
 * (autorizarProducao); estar na lista não libera dono nenhum.
 */
export async function exigirLiberacaoProducao(deps: DependenciasComProducao, acesso: AcessoFiscal, contexto: Record<string, unknown>): Promise<void> {
  if (acesso.papel === "admin" && deps.producao && usuarioLiberadoProducao(deps.producao.usuariosLiberados(), acesso.userId)) return;
  const motivo = acesso.papel === "admin" ? "producao_nao_liberada" : "producao_so_admin";
  await registrarEvento(deps, null, "nfse.bloqueio", { motivo, ...contexto });
  throw new RespostaPronta(json({ error: MSG_NFSE_FLUXO.producaoNaoLiberada, motivo: "producao_nao_liberada" }, 409));
}

/**
 * Porta única da produção (D3). Admin: exigirLiberacaoProducao, sem mudança, e
 * devolve null (segue com a config e a chave da titular). Dono: travas de
 * producaoLoja.ts ("emitir" = todas; "ler" = empresa ativa) e devolve a empresa
 * REAL da loja. Recusa: registra o bloqueio e responde; nada é chamado no emissor.
 */
export async function autorizarProducao(
  deps: DependenciasComProducao,
  acesso: AcessoFiscal,
  uso: "emitir" | "ler",
  p: { configId: string; hoje: () => string; contexto: Record<string, unknown> },
): Promise<EmpresaProducao | null> {
  if (acesso.papel === "admin") {
    await exigirLiberacaoProducao(deps, acesso, p.contexto);
    return null;
  }
  const quem = { userId: acesso.userId, configId: p.configId };
  const d = uso === "emitir"
    ? await conferirProducaoDono(deps, deps.producao?.loja, { ...quem, hoje: p.hoje })
    : await conferirLeituraProducaoDono(deps, quem);
  if (d.ok) return d.empresa;
  const motivoEvento = uso === "ler" && d.motivo === "producao_nao_liberada" ? "producao_sem_empresa" : d.motivo;
  await registrarEvento(deps, null, "nfse.bloqueio", { motivo: motivoEvento, ...p.contexto });
  throw new RespostaPronta(json({ error: d.error, motivo: d.motivo }, d.status));
}

/**
 * Consultar e cancelar NOTA REAL já emitida continuam valendo com o fiscal
 * desligado (FISCAL_ATIVACAO_DESLIGADA) ou com a loja não liberada: esses
 * desligamentos param só a emissão. `autenticar` é o autenticarDonoLiberado de
 * sempre; se ele recusar com 403, a exceção só abre quando TUDO vale: token
 * válido, dono (nunca funcionário nem gerente; dúvida = recusa) e nota_id de uma
 * nota de PRODUÇÃO do próprio usuário, dos `tipos` pedidos (padrão: só NFS-e).
 * Senão, a recusa original.
 */
export async function autenticarOuNotaReal(
  req: Request,
  deps: DependenciasFiscais,
  autenticar: () => Promise<AcessoFiscal>,
  tipos: string[] = ["nfse"],
): Promise<AcessoFiscal> {
  try {
    return await autenticar();
  } catch (recusa) {
    if (!(recusa instanceof RespostaPronta) || recusa.resposta.status !== 403) throw recusa;
    try {
      const userId = await deps.usuarioDoToken((req.headers.get("Authorization") ?? "").replace(/^Bearer /, "").trim());
      if (!userId) throw recusa;
      const status = await deps.acessoDono(userId);
      if (status !== "liberado" && status !== "nao_liberado") throw recusa;
      const notaId = await uuidDoCorpo(req.clone(), "nota_id");
      if (!notaId) throw recusa;
      const r = await deps.db.from("notas_fiscais").select("id,ambiente")
        .eq("id", notaId).eq("user_id", userId).in("tipo", tipos).eq("ambiente", "producao").maybeSingle();
      if (r.error || !r.data) throw recusa;
      return { userId, papel: "dono" };
    } catch {
      throw recusa;
    }
  }
}

/**
 * Trocar o certificado da empresa REAL já ativa vale mesmo sem acesso ao fiscal (plano
 * vencido, loja bloqueada, fiscal desligado): sem certificado válido o dono não consegue
 * cancelar o que já emitiu. Mesmas regras de autenticarOuNotaReal, com a empresa ativa
 * no lugar da nota. Com a empresa ativa, fiscal-producao-ativar só RENOVA.
 */
export async function autenticarOuEmpresaAtiva(req: Request, deps: DependenciasFiscais): Promise<AcessoFiscal> {
  try {
    return await autenticarDonoLiberado(req, deps);
  } catch (recusa) {
    if (!(recusa instanceof RespostaPronta) || recusa.resposta.status !== 403) throw recusa;
    try {
      const userId = await deps.usuarioDoToken((req.headers.get("Authorization") ?? "").replace(/^Bearer /, "").trim());
      if (!userId) throw recusa;
      const status = await deps.acessoDono(userId);
      if (status !== "liberado" && status !== "nao_liberado") throw recusa;
      const r = await deps.db.from("fiscal_empresas_producao").select("id").eq("user_id", userId).eq("estado", "ativa").maybeSingle();
      if (r.error || !r.data) throw recusa;
      return { userId, papel: "dono" };
    } catch {
      throw recusa;
    }
  }
}

/**
 * Provedor de EMPRESA na produção: só lerEmpresa (leitura do certificado), e só
 * se o acesso de produção trouxer o leitor. Criar empresa, enviar certificado e
 * ler a titular nunca vão à produção por aqui: recusam sem chamar nada. Assim o
 * provedor do sandbox nunca sobra nas dependências de produção.
 */
function provedorEmpresaProducao(p: AcessoProducaoNfse): ProvedorFiscal {
  const proibido = () => Promise.reject(new Error("operação de empresa não permitida em produção"));
  return {
    lerEmpresa: (empresaId, chave) =>
      p.empresa
        ? p.empresa.lerEmpresa(empresaId, chave)
        : Promise.reject(new RespostaPronta(json({ error: MSG_NFSE_FLUXO.producaoNaoConfigurada, motivo: "producao_nao_configurada" }, 500))),
    criarEmpresa: proibido,
    enviarCertificado: proibido,
    lerEmpresaTitular: proibido,
  };
}

/**
 * Dependências do ambiente pedido. Homologação: as próprias deps (sandbox, nada
 * muda). Produção: provedores (NFS-e e leitura de empresa), chave e id da
 * titular de PRODUÇÃO no lugar dos do sandbox; qualquer secret de produção
 * ausente/vazio = 500 sem chamar o emissor. Chame exigirLiberacaoProducao antes.
 */
export async function depsDoAmbiente<T extends DependenciasComProducao>(
  deps: T,
  ambiente: AmbienteSpedy,
  contexto: Record<string, unknown>,
): Promise<T> {
  if (ambiente === "homologacao") return deps;
  const p = deps.producao;
  if (!p || !p.chaveTitular().trim() || !p.titularId().trim()) {
    await registrarEvento(deps, null, "nfse.bloqueio", { motivo: "producao_nao_configurada", ...contexto });
    (deps.log ?? (() => {}))("produção sem secrets configurados", contexto);
    throw new RespostaPronta(json({ error: MSG_NFSE_FLUXO.producaoNaoConfigurada, motivo: "producao_nao_configurada" }, 500));
  }
  return { ...deps, nfse: p.nfse, provedor: provedorEmpresaProducao(p), chaveTitular: p.chaveTitular, titularId: p.titularId };
}

/**
 * Chave da empresa no ambiente. Em produção só o modo titular vale (a loja do
 * dono, ligada à titular de produção pelo marcador): uma chave cifrada guardada
 * é de uma empresa do sandbox e nunca vai para a URL de produção.
 * `depsAmb` deve vir de depsDoAmbiente.
 * `loja` (de autorizarProducao; só para dono): a chave é a da empresa REAL dela, nunca a da titular.
 */
export async function chaveDaEmpresaNoAmbiente(
  depsAmb: DependenciasFiscais,
  config: Linha,
  ambiente: AmbienteSpedy,
  loja: EmpresaProducao | null = null,
): Promise<string> {
  if (loja) {
    if (ambiente !== "producao") throw new Error("empresa de produção fora da produção");
    return await chaveDaLojaEmProducao(depsAmb, loja);
  }
  if (ambiente === "producao") {
    if (!config.spedy_company_id) throw new RespostaPronta(json({ error: MSG_ACESSO.naoConectado }, 409));
    const segredo = await lerSegredo(depsAmb, String(config.id));
    if (segredo?.api_key_cifrada !== MARCADOR_TITULAR) {
      throw new RespostaPronta(json({ error: MSG_NFSE_FLUXO.producaoSoTitular, motivo: "producao_so_titular" }, 409));
    }
  }
  return await chaveDaEmpresa(depsAmb, config);
}

/**
 * Para as funções de SÓ LEITURA no emissor (fiscal-nfse-info e
 * fiscal-status-sincronizar): config da matriz em homologação ou produção.
 * Homologação: deps como estão (sandbox). Produção: admin com a mesma liberação
 * por usuário da emissão (FISCAL_PRODUCAO_USER_IDS; senão 409 producao_nao_liberada);
 * dono só com a empresa real ativa (`loja`, e `config` já com os dados dela). As
 * dependências são as de PRODUÇÃO. Os dois ambientes nunca se misturam: em
 * produção nada do sandbox sobra em `amb`.
 */
export async function matrizParaLeitura<T extends DependenciasComProducao>(
  deps: T,
  acesso: AcessoFiscal,
  funcao: string,
): Promise<{ config: Linha; ambiente: AmbienteSpedy; amb: T; loja: EmpresaProducao | null }> {
  const { config, ambiente } = await lerMatrizNfse(deps, acesso.userId);
  const loja = ambiente === "producao"
    ? await autorizarProducao(deps, acesso, "ler", { configId: String(config.id), hoje: deps.hoje ?? hojeBrasilia, contexto: { funcao } })
    : null;
  const amb = await depsDoAmbiente(deps, ambiente, { funcao });
  return { config: loja ? configComEmpresaProducao(config, loja) : config, ambiente, amb, loja };
}
