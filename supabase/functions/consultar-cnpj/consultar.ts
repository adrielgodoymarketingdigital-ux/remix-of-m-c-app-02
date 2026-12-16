// Fluxo de consultar-cnpj com as dependências injetadas (token -> usuário, fetch,
// relógio) para os testes rodarem sem rede (consultar.test.ts). index.ts só liga
// isto ao Supabase real.
//
// Regras:
//   - Qualquer usuário logado (Dados da loja é de todos); user_id vem do token.
//   - CNPJ validado (14 dígitos + verificadores) ANTES de chamar qualquer fonte.
//   - Principal BrasilAPI; se ela falhar ou não achar, tenta a reserva CNPJ.ws.
//     Tempo total limitado (principal + reserva <= 8 s por padrão).
//   - Só leitura: nada é gravado. Devolve só os campos de DadosCnpj.
//   - Log sem CNPJ, sem nome e sem a resposta da fonte.
import { corsHeaders } from "../_shared/cors.ts";
import { cnpjValido, soDigitos } from "./cnpj.ts";
import { BRASILAPI, CNPJWS, consultarFonte, type DadosCnpj, type Fonte, type NomeFonte } from "./fontes.ts";

export interface Dependencias {
  /** user_id dono do JWT, ou null se o token não vale. */
  usuarioDoToken: (token: string) => Promise<string | null>;
  fetch: typeof fetch;
  agora?: () => Date;
  log?: (passo: string, detalhes?: Record<string, unknown>) => void;
  /** Fontes em ordem (padrão: BrasilAPI e depois CNPJ.ws). */
  fontes?: Fonte[];
  /** Tempo de cada fonte, na mesma ordem (padrão 5 s e 3 s: 8 s no total). */
  temposMs?: number[];
  /** Consultas por usuário por minuto nesta instância (padrão 10). */
  limitePorMinuto?: number;
}

export const MSG = {
  invalido: "CNPJ inválido. Confira os 14 números.",
  naoEncontrado: "CNPJ não encontrado na Receita. Confira o número ou preencha os dados manualmente.",
  indisponivel: "O serviço de consulta de CNPJ não respondeu agora. Preencha os dados manualmente ou tente de novo mais tarde.",
  muitas: "Muitas consultas seguidas. Espere um minuto e tente de novo.",
} as const;

export interface RespostaConsulta {
  dados: DadosCnpj & { fonte: NomeFonte; consultadoEm: string };
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agora ?? (() => new Date());
  const fontes = deps.fontes ?? [BRASILAPI, CNPJWS];
  const tempos = deps.temposMs ?? [5000, 3000];
  const limite = deps.limitePorMinuto ?? 10;
  // Limite simples por instância (não compartilhado entre instâncias): só segura rajada.
  const recentes = new Map<string, number[]>();

  const dentroDoLimite = (userId: string): boolean => {
    const t = agora().getTime();
    const lista = (recentes.get(userId) ?? []).filter((x) => t - x < 60_000);
    if (lista.length >= limite) {
      recentes.set(userId, lista);
      return false;
    }
    lista.push(t);
    recentes.set(userId, lista);
    return true;
  };

  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

    try {
      const auth = req.headers.get("Authorization") ?? "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      if (!token) return json({ error: "Não autorizado" }, 401);
      const userId = await deps.usuarioDoToken(token);
      if (!userId) return json({ error: "Não autorizado" }, 401);

      let corpo: unknown;
      try {
        corpo = await req.json();
      } catch {
        return json({ error: MSG.invalido }, 400);
      }
      const cnpj = soDigitos((corpo as { cnpj?: unknown } | null)?.cnpj);
      if (!cnpjValido(cnpj)) return json({ error: MSG.invalido }, 400);

      if (!dentroDoLimite(userId)) return json({ error: MSG.muitas }, 429);

      let algumNaoAchou = false;
      for (let i = 0; i < fontes.length; i++) {
        const fonte = fontes[i];
        const r = await consultarFonte(fonte, cnpj, { fetch: deps.fetch, tempoMs: tempos[i] ?? 3000 });
        if (r.tipo === "ok") {
          log("encontrado", { fonte: fonte.nome, tentativa: i + 1 });
          const resposta: RespostaConsulta = {
            dados: { ...r.dados, fonte: fonte.nome, consultadoEm: agora().toISOString() },
          };
          return json(resposta);
        }
        log("fonte sem resultado", { fonte: fonte.nome, resultado: r.tipo, motivo: r.tipo === "indisponivel" ? r.motivo : undefined });
        // Já validamos os dígitos: "inválido" da fonte é tratado como não encontrado.
        if (r.tipo === "nao_encontrado" || r.tipo === "invalido") algumNaoAchou = true;
      }
      // Uma fonte disse "não existe" e a outra não respondeu: o mais útil é "não encontrado".
      return algumNaoAchou ? json({ error: MSG.naoEncontrado }, 404) : json({ error: MSG.indisponivel }, 503);
    } catch (err) {
      log("erro inesperado", { tipo: err instanceof Error ? err.name : typeof err });
      return json({ error: MSG.indisponivel }, 503);
    }
  };
}
