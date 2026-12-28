// Fluxo de fiscal-cidade-verificar: SÓ LEITURA. Diz se a cidade da loja é
// atendida pela NFS-e do MecApp, que hoje só emite pelo Emissor Nacional
// (issueType "annfs") e só para Simples Nacional e MEI.
//
// A consulta é sempre na PRODUÇÃO da Spedy: o sandbox não tem as mesmas cidades
// (ex.: Araras só tem sistema próprio no sandbox e tem Emissor Nacional em
// produção). Não emite nada e não grava nada, nem no MecApp nem no emissor. Quem
// chama: admin ou dono liberado (Parte D; antes, qualquer autenticado). Não usa
// FISCAL_PRODUCAO_USER_IDS.
//
// Status:
//   atendida      existe provedor annfs que cobre o regime
//   nao_atendida  a cidade não tem annfs para o regime (ou não é integrada, 404)
//   indisponivel  falha de rede/Spedy, secret ausente ou erro inesperado.
//                 Erro NUNCA vira nao_atendida.
// A chave (SPEDY_PROD_API_KEY) nunca vai para a resposta nem para o log.
import { corsHeaders } from "../_shared/cors.ts";
import { autenticarDonoLiberado, type DependenciasAcesso, json, RespostaPronta } from "../_shared/fiscal/acesso.ts";
import { METODO_EMISSOR_NACIONAL, type MunicipioNfse, type ProvedorNfse } from "../_shared/fiscal/nfse.ts";
import { REGIME_SPEDY } from "../_shared/fiscal/nfseAcesso.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";

export type StatusCidade = "atendida" | "nao_atendida" | "indisponivel";
export type MotivoNaoAtendida = "sem_emissor_nacional" | "cidade_nao_integrada" | "regime_nao_suportado";

/** Regimes que a NFS-e do MecApp emite hoje. */
export const REGIMES_SUPORTADOS = ["simples_nacional", "mei"] as const;
export type RegimeSuportado = typeof REGIMES_SUPORTADOS[number];

export const MSG_CIDADE = {
  atendida: "Sua cidade é atendida: a NFS-e sai pelo Emissor Nacional.",
  semEmissorNacional:
    "Ainda não atendemos sua cidade. A prefeitura usa um sistema próprio que o MecApp ainda não integra.",
  naoIntegrada: "Ainda não atendemos sua cidade. O emissor ainda não tem integração com esta prefeitura.",
  regime: "Por enquanto a NFS-e do MecApp é só para Simples Nacional e MEI.",
  indisponivel: "Não foi possível verificar agora. Tente de novo em instantes.",
  limite: "Muitas verificações seguidas. Aguarde alguns minutos e tente de novo.",
  codigo: "Informe o código IBGE do município (7 dígitos).",
  regimeInvalido: "Regime inválido. Use simples_nacional ou mei.",
} as const;

/** Código IBGE de município: 7 dígitos, começando pela região (1 a 5). */
export const IBGE_MUNICIPIO = /^[1-5]\d{6}$/;

/** Resultado da Spedy guardado por código IBGE dentro da instância (só sucesso; erro não entra). */
export const CACHE_MS = 10 * 60_000;
/** Consultas que de fato vão à Spedy (cache não conta), por usuário, na janela. */
export const LIMITE_CONSULTAS = 10;
export const JANELA_LIMITE_MS = 5 * 60_000;
/** Teto das tabelas em memória (proteção contra crescimento sem fim). */
const TETO_MAPAS = 2_000;

/** O único caminho de leitura usado: select().eq().is().maybeSingle(). */
interface LeituraConfig {
  select(colunas: string): {
    eq(coluna: string, valor: string): {
      is(coluna: string, valor: null): {
        maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }>;
      };
    };
  };
}

/** Quem chama: admin do MecApp ou dono liberado (autenticarDonoLiberado, Parte D). */
export interface Dependencias extends DependenciasAcesso {
  /** Cliente service role (ou o bancoFake dos testes). Só lê fiscal_config.regime_tributario. */
  db: { from: (tabela: string) => LeituraConfig };
  /** Provedor de NFS-e criado com ambiente "producao" (SPEDY_PRODUCAO_URL). Só lerMunicipio é usado. */
  nfseProducao: Pick<ProvedorNfse, "lerMunicipio">;
  /** Secret SPEDY_PROD_API_KEY; "" se ausente. Nunca logar. */
  chaveProducao: () => string;
  /** Relógio em ms (injetável nos testes). */
  agoraMs?: () => number;
}

export interface RespostaCidade {
  status: StatusCidade;
  motivo?: MotivoNaoAtendida | "limite";
  mensagem: string;
  /** Só nome e UF, quando a Spedy devolveu. */
  municipio: { nome: string | null; uf: string | null } | null;
  /** Regime considerado; null = conferiu Simples Nacional e MEI. */
  regime: string | null;
}

/**
 * Atendida quando algum provedor da cidade emite pelo Emissor Nacional para um
 * dos regimes pedidos (códigos da Spedy, ex.: "simplesNacional").
 */
export function classificarMunicipio(
  m: MunicipioNfse | null,
  regimesSpedy: string[],
): { status: "atendida" } | { status: "nao_atendida"; motivo: "sem_emissor_nacional" | "cidade_nao_integrada" } {
  if (!m || m.provedores.length === 0) return { status: "nao_atendida", motivo: "cidade_nao_integrada" };
  const ok = m.provedores.some((p) =>
    p.metodoEmissao === METODO_EMISSOR_NACIONAL && regimesSpedy.some((r) => p.regimes.includes(r))
  );
  return ok ? { status: "atendida" } : { status: "nao_atendida", motivo: "sem_emissor_nacional" };
}

const ehRegimeSuportado = (v: unknown): v is RegimeSuportado =>
  typeof v === "string" && (REGIMES_SUPORTADOS as readonly string[]).includes(v);

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agoraMs ?? (() => Date.now());
  const cache = new Map<string, { municipio: MunicipioNfse | null; expira: number }>();
  const consultas = new Map<string, number[]>();

  const responder = (r: RespostaCidade, status = 200) => json(r, status);
  const indisponivel = (regime: string | null): RespostaCidade => ({
    status: "indisponivel",
    mensagem: MSG_CIDADE.indisponivel,
    municipio: null,
    regime,
  });

  /** true se o usuário ainda pode consultar a Spedy; registra a consulta. */
  const dentroDoLimite = (userId: string): boolean => {
    const t = agora();
    const recentes = (consultas.get(userId) ?? []).filter((x) => t - x < JANELA_LIMITE_MS);
    if (recentes.length >= LIMITE_CONSULTAS) {
      consultas.set(userId, recentes);
      return false;
    }
    recentes.push(t);
    if (!consultas.has(userId) && consultas.size >= TETO_MAPAS) consultas.clear();
    consultas.set(userId, recentes);
    return true;
  };

  const doCache = (ibge: string): { municipio: MunicipioNfse | null } | null => {
    const c = cache.get(ibge);
    if (!c) return null;
    if (c.expira <= agora()) {
      cache.delete(ibge);
      return null;
    }
    return { municipio: c.municipio };
  };

  const guardar = (ibge: string, municipio: MunicipioNfse | null) => {
    if (!cache.has(ibge) && cache.size >= TETO_MAPAS) cache.clear();
    cache.set(ibge, { municipio, expira: agora() + CACHE_MS });
  };

  /** Regime da fiscal_config da matriz do usuário; null se não houver ou se a leitura falhar. */
  const regimeDaConfig = async (userId: string): Promise<string | null> => {
    try {
      const r = await deps.db.from("fiscal_config").select("regime_tributario")
        .eq("user_id", userId).is("empresa_id", null).maybeSingle();
      if (r.error) {
        log("regime não lido", { message: r.error.message });
        return null;
      }
      const v = (r.data as { regime_tributario?: unknown } | null)?.regime_tributario;
      return typeof v === "string" && v.trim() ? v.trim() : null;
    } catch (err) {
      log("regime não lido", { tipo: err instanceof Error ? err.name : typeof err });
      return null;
    }
  };

  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

    let userId: string;
    try {
      // Antes: qualquer usuário autenticado. Agora: admin ou dono liberado (o mesmo das outras fiscais).
      userId = (await autenticarDonoLiberado(req, {
        ...deps,
        usuarioDoToken: (t) => deps.usuarioDoToken(t).catch(() => null),
      })).userId;
    } catch (err) {
      if (err instanceof RespostaPronta) return err.resposta;
      log("autenticação falhou", { tipo: err instanceof Error ? err.name : typeof err });
      return json({ error: MSG_CIDADE.indisponivel }, 503);
    }

    let corpo: Record<string, unknown> | null = null;
    try {
      const c = await req.json();
      corpo = c && typeof c === "object" && !Array.isArray(c) ? c as Record<string, unknown> : null;
    } catch {
      corpo = null;
    }
    const ibge = corpo?.codigo_ibge;
    if (typeof ibge !== "string" || !IBGE_MUNICIPIO.test(ibge)) return json({ error: MSG_CIDADE.codigo }, 400);
    if (corpo!.regime !== undefined && corpo!.regime !== null && !ehRegimeSuportado(corpo!.regime)) {
      return json({ error: MSG_CIDADE.regimeInvalido }, 400);
    }

    let regime: string | null = ehRegimeSuportado(corpo!.regime) ? corpo!.regime : null;
    try {
      if (!regime) regime = await regimeDaConfig(userId);
      if (regime && !ehRegimeSuportado(regime)) {
        return responder({ status: "nao_atendida", motivo: "regime_nao_suportado", mensagem: MSG_CIDADE.regime, municipio: null, regime });
      }
      const regimesSpedy = (regime ? [regime] : [...REGIMES_SUPORTADOS]).map((r) => REGIME_SPEDY[r]);

      // Falha fechada: sem o secret de produção não consulta nada (motivo só no log).
      const chave = deps.chaveProducao().trim();
      if (!chave) {
        log("produção sem secret configurado; verificação indisponível", { codigo_ibge: ibge });
        return responder(indisponivel(regime));
      }

      let lido = doCache(ibge);
      if (!lido) {
        if (!dentroDoLimite(userId)) {
          return responder({ status: "indisponivel", motivo: "limite", mensagem: MSG_CIDADE.limite, municipio: null, regime }, 429);
        }
        try {
          lido = { municipio: await deps.nfseProducao.lerMunicipio(ibge, chave) };
        } catch (err) {
          if (err instanceof ErroProvedor) {
            log("município não lido", { codigo_ibge: ibge, motivo: err.motivo, status: err.status });
          } else {
            log("município não lido: erro inesperado", { codigo_ibge: ibge, tipo: err instanceof Error ? err.name : typeof err });
          }
          return responder(indisponivel(regime));
        }
        guardar(ibge, lido.municipio);
      }

      const m = lido.municipio;
      const municipio = m ? { nome: m.nome, uf: m.uf } : null;
      const c = classificarMunicipio(m, regimesSpedy);
      if (c.status === "atendida") return responder({ status: "atendida", mensagem: MSG_CIDADE.atendida, municipio, regime });
      return responder({
        status: "nao_atendida",
        motivo: c.motivo,
        mensagem: c.motivo === "cidade_nao_integrada" ? MSG_CIDADE.naoIntegrada : MSG_CIDADE.semEmissorNacional,
        municipio,
        regime,
      });
    } catch (err) {
      log("fiscal-cidade-verificar: erro inesperado", { tipo: err instanceof Error ? err.name : typeof err });
      return responder(indisponivel(regime), 500);
    }
  };
}
