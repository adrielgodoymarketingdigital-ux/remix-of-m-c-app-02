// Fluxo de fiscal-termos-aceitar (Parte D, fase D4), com dependências injetadas
// para os testes (aceitarTermos.test.ts).
//
// Corpo: { versao, hash_sha256 } do texto que a tela MOSTROU. Se não for o
// texto atual (termosFiscais.ts), 409: a pessoa precisa ler de novo. Grava em
// fiscal_aceites (user_id SEMPRE do token, versão e hash do servidor,
// user_agent truncado). Idempotente: aceitar de novo a mesma versão devolve o
// aceite que já existe (UNIQUE user_id+versao+hash).
// Acesso: autenticarDonoLiberado (admin, ou dono liberado; nunca funcionário
// nem gerente de filial). Ainda não é exigido por nenhuma outra função.
import { autenticarDonoLiberado, comTratamento, type DependenciasAcesso, json } from "../_shared/fiscal/acesso.ts";
import { hashTermos, TEXTO_TERMOS_FISCAIS, VERSAO_TERMOS_FISCAIS } from "../_shared/fiscal/termosFiscais.ts";

export interface Dependencias extends DependenciasAcesso {
  /** Cliente service role (ou o bancoFake dos testes). */
  // deno-lint-ignore no-explicit-any
  db: { from: (tabela: string) => any };
  /** Texto e versão (os testes trocam para simular mudança de texto). */
  termos?: { versao: string; texto: string };
}

export const LIMITE_USER_AGENT = 512;

export const MSG_TERMOS = {
  corpo: "Envie a versão e o código do texto dos termos que você leu.",
  mudou: "O texto dos termos foi atualizado. Leia de novo antes de aceitar.",
} as const;

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const termos = deps.termos ?? { versao: VERSAO_TERMOS_FISCAIS, texto: TEXTO_TERMOS_FISCAIS };

  return comTratamento("fiscal-termos-aceitar", deps, async (req) => {
    const { userId } = await autenticarDonoLiberado(req, deps);

    let corpo: Record<string, unknown> | null = null;
    try {
      const c = await req.json();
      corpo = c && typeof c === "object" && !Array.isArray(c) ? c as Record<string, unknown> : null;
    } catch {
      corpo = null;
    }
    if (!corpo || typeof corpo.versao !== "string" || typeof corpo.hash_sha256 !== "string") {
      return json({ error: MSG_TERMOS.corpo }, 400);
    }

    const hash = await hashTermos(termos.texto);
    if (corpo.versao !== termos.versao || corpo.hash_sha256 !== hash) {
      return json({ error: MSG_TERMOS.mudou, motivo: "termos_mudaram", versao: termos.versao, hash_sha256: hash }, 409);
    }

    const ua = (req.headers.get("User-Agent") ?? "").slice(0, LIMITE_USER_AGENT) || null;
    const ins = await deps.db.from("fiscal_aceites")
      .insert({ user_id: userId, versao: termos.versao, hash_sha256: hash, user_agent: ua })
      .select("versao,hash_sha256,aceito_em").maybeSingle();

    if (ins.error) {
      if (ins.error.code !== "23505") throw new Error(ins.error.message);
      // Já aceitou esta versão: devolve o aceite original (não cria outro).
      const ja = await deps.db.from("fiscal_aceites").select("versao,hash_sha256,aceito_em")
        .eq("user_id", userId).eq("versao", termos.versao).eq("hash_sha256", hash).maybeSingle();
      if (ja.error || !ja.data) throw new Error(ja.error?.message ?? "aceite não encontrado após conflito");
      return json({ aceite: ja.data, ja_aceito: true });
    }

    log("termos aceitos", { versao: termos.versao });
    return json({ aceite: ins.data, ja_aceito: false });
  });
}
