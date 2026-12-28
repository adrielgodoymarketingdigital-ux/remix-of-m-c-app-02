/**
 * Assistente de ativação do fiscal (Parte D, D5): regras puras. Diz em que passo
 * o dono está a partir do que o SERVIDOR devolve; nada é guardado no navegador.
 *
 * Sem imports "@/": testado com node --test (ativacao.test.ts).
 */
export const PASSOS_ATIVACAO = ["termos", "empresa", "certificado", "verificacao", "csc", "conclusao"] as const;
export type PassoAtivacao = (typeof PASSOS_ATIVACAO)[number];

export interface EstadoAtivacao {
  /** Aceite da versão e do texto atuais dos termos. */
  termosAceitos: boolean;
  /** Nada pendente em pendenciasConexao (sobre o que está salvo). */
  dadosCompletos: boolean;
  /** fiscal_config.spedy_company_id preenchido. */
  conectada: boolean;
  certificadoStatus: string | null;
  /** YYYY-MM-DD. */
  certificadoValidade: string | null;
  /** YYYY-MM-DD de Brasília. */
  hoje: string;
}

/** Certificado enviado, aceito pelo emissor e ainda na validade. */
export function certificadoOk(e: Pick<EstadoAtivacao, "certificadoStatus" | "certificadoValidade" | "hoje">): boolean {
  return e.certificadoStatus === "valido" && !!e.certificadoValidade && e.certificadoValidade >= e.hoje;
}

/** Passos obrigatórios. Verificação e CSC não são gravados e nunca travam. */
export function passoConcluido(passo: "termos" | "empresa" | "certificado", e: EstadoAtivacao): boolean {
  if (passo === "termos") return e.termosAceitos;
  if (passo === "empresa") return e.dadosCompletos && e.conectada;
  return e.conectada && certificadoOk(e);
}

/** Onde o assistente abre: o primeiro passo obrigatório em aberto; tudo pronto = conclusão. */
export function passoAtual(e: EstadoAtivacao): PassoAtivacao {
  for (const p of ["termos", "empresa", "certificado"] as const) if (!passoConcluido(p, e)) return p;
  return "conclusao";
}

export function passoVizinho(passo: PassoAtivacao, direcao: 1 | -1): PassoAtivacao {
  return PASSOS_ATIVACAO[PASSOS_ATIVACAO.indexOf(passo) + direcao] ?? passo;
}

export interface DadosEmpresaForm {
  regime_tributario: string;
  cnae: string;
  codigo_ibge_municipio: string;
}

/**
 * Corpo do salvar do assistente: SÓ estes três campos. fiscal-config-salvar não
 * mexe no que não vem no corpo, então os códigos da NFS-e e as séries ficam como estão.
 */
export function envioParcial(f: DadosEmpresaForm): Record<keyof DadosEmpresaForm, string | null> {
  const n = (v: string) => v.trim() || null;
  return { regime_tributario: n(f.regime_tributario), cnae: n(f.cnae), codigo_ibge_municipio: n(f.codigo_ibge_municipio) };
}

/** O formulário difere do que está salvo? CNAE compara só os números (o servidor tira a pontuação). */
export function dadosAlterados(f: DadosEmpresaForm, salvo: Partial<Record<keyof DadosEmpresaForm, string | null>> | null): boolean {
  const t = (v: string | null | undefined) => (v ?? "").trim();
  const d = (v: string | null | undefined) => t(v).replace(/\D/g, "");
  return t(f.regime_tributario) !== t(salvo?.regime_tributario) || d(f.cnae) !== d(salvo?.cnae) ||
    t(f.codigo_ibge_municipio) !== t(salvo?.codigo_ibge_municipio);
}

/**
 * Erro que só o suporte resolve (ex.: conexão interrompida no meio): o
 * assistente esconde o botão para o dono não ficar repetindo.
 */
export const exigeSuporte = (mensagem: string): boolean => /suporte/i.test(mensagem);

/** "Acesso negado" sozinho não ajuda o dono; o resto já vem do servidor em português. */
export const mensagemParaDono = (mensagem: string): string =>
  mensagem.trim() === "Acesso negado" ? "Sua loja não tem permissão para esta etapa. Fale com o suporte." : mensagem;
