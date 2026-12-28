// Anti força bruta da senha do certificado (D3, decisão 5): por loja, 5 senhas
// erradas por hora e 10 em 24 horas. O admin é isento (nem consulta nem grava).
//
// Contagem e trava ficam no BANCO (fiscal_certificado_tentar/_concluir): a tentativa
// é registrada antes de conferir a senha, e "pendente" já conta, então requisições
// ao mesmo tempo não furam o limite. Não deu para registrar = recusa (falha fechada).
// Nunca passa por aqui: senha, arquivo, CNPJ.
import type { AcessoFiscal } from "./acesso.ts";
import { ErroProvedor, type MotivoErroProvedor } from "./provedor.ts";

export type ResultadoTentativa = "senha_errada" | "ok" | "outro";

export interface TentativasSenha {
  registrar(userId: string, ambiente: "homologacao" | "producao"): Promise<{ permitido: boolean; id: number | null; tentarEm: string | null }>;
  concluir(id: number, resultado: ResultadoTentativa): Promise<void>;
}

interface ClienteRpc {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export function tentativasSenhaReais(supabase: ClienteRpc): TentativasSenha {
  return {
    registrar: async (userId, ambiente) => {
      const { data, error } = await supabase.rpc("fiscal_certificado_tentar", { p_user_id: userId, p_ambiente: ambiente });
      if (error) throw new Error("fiscal_certificado_tentar indisponível");
      const l = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
      return {
        permitido: l?.permitido === true,
        id: l?.tentativa_id === null || l?.tentativa_id === undefined ? null : Number(l.tentativa_id),
        tentarEm: typeof l?.tentar_em === "string" ? l.tentar_em : null,
      };
    },
    concluir: async (id, resultado) => {
      const { error } = await supabase.rpc("fiscal_certificado_concluir", { p_id: id, p_resultado: resultado });
      if (error) throw new Error("fiscal_certificado_concluir indisponível");
    },
  };
}

export const MSG_TENTATIVAS = {
  indisponivel: "Não foi possível conferir as tentativas de senha agora. Tente de novo em instantes.",
  bloqueado: (quando: string | null) =>
    `Muitas senhas erradas seguidas. ${quando ? `Tente de novo a partir de ${quando}` : "Tente de novo mais tarde"} e confira a senha com a certificadora.`,
} as const;

/** "28/12 às 15:40" no horário de Brasília; null se a data for ilegível. */
export function horarioBrasilia(iso: string | null): string | null {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month} às ${p.hour}:${p.minute}`;
}

/** Recusas em que a senha NÃO foi o problema (ou nem chegou a ser julgada). */
const NAO_CONTA: MotivoErroProvedor[] = [
  "certificado_vencido", "certificado_outro_cnpj", "certificado_invalido", "certificado_ja_cadastrado",
  "nao_configurado", "chave_invalida", "limite", "indisponivel", "tempo_esgotado", "rede",
];

/**
 * Como a tentativa termina. null = segue "pendente", que CONTA: recusa do emissor
 * sem motivo reconhecido pode ser uma senha errada com outro texto.
 */
export function resultadoDaTentativa(erro: unknown): ResultadoTentativa | null {
  if (erro === null) return "ok";
  if (!(erro instanceof ErroProvedor)) return null;
  if (erro.motivo === "senha_certificado") return "senha_errada";
  return NAO_CONTA.includes(erro.motivo) ? "outro" : null;
}

type Aberta =
  | { ok: true; concluir: (erro: unknown) => Promise<void> }
  | { ok: false; status: number; motivo: string; error: string };

/** Chame logo antes de conferir a senha; depois, concluir(null) no acerto ou concluir(erro). */
export async function abrirTentativa(
  deps: { tentativasSenha?: TentativasSenha; log?: (passo: string, detalhes?: Record<string, unknown>) => void },
  p: AcessoFiscal & { ambiente: "homologacao" | "producao" },
): Promise<Aberta> {
  if (p.papel === "admin") return { ok: true, concluir: () => Promise.resolve() };
  const indisponivel = { ok: false as const, status: 503, motivo: "tentativas_indisponivel", error: MSG_TENTATIVAS.indisponivel };
  const t = deps.tentativasSenha;
  if (!t) return indisponivel;
  let r: Awaited<ReturnType<TentativasSenha["registrar"]>>;
  try {
    r = await t.registrar(p.userId, p.ambiente);
  } catch {
    return indisponivel;
  }
  if (r.permitido !== true) {
    deps.log?.("muitas senhas erradas", { ambiente: p.ambiente });
    return { ok: false, status: 429, motivo: "muitas_tentativas", error: MSG_TENTATIVAS.bloqueado(horarioBrasilia(r.tentarEm)) };
  }
  const id = r.id;
  if (id === null || !Number.isFinite(id)) return indisponivel;
  return {
    ok: true,
    concluir: async (erro) => {
      const resultado = resultadoDaTentativa(erro);
      if (!resultado) return;
      try {
        await t.concluir(id, resultado);
      } catch {
        // Fica "pendente" (conta no limite): nunca a favor de quem tenta.
        deps.log?.("resultado da tentativa não gravado", { ambiente: p.ambiente });
      }
    },
  };
}
