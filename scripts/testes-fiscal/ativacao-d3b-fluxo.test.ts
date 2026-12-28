// Os MESMOS cenários de fiscal-producao-ativar, com as funções SQL e as permissões REAIS
// das migrations da D3 em PGlite (papel service_role, como a Edge Function), e a Spedy
// falsa na camada de rede.
// Rodar: PGLITE_DIR=/tmp/pg deno test --no-lock --no-check --allow-all scripts/testes-fiscal/ativacao-d3b-fluxo.test.ts
import { tentativasSenhaReais } from "../../supabase/functions/_shared/fiscal/tentativasSenha.ts";
import { hashTermos, VERSAO_TERMOS_FISCAIS } from "../../supabase/functions/_shared/fiscal/termosFiscais.ts";
import { rodarCenarios } from "../../supabase/functions/_shared/testes/ativacaoCenarios.ts";
import { CADASTRO_PRONTO, CNPJ_LOJA, CONFIG_PRONTA, HOJE, ligarSpedy, type LojaAtivacao, spedyProducaoFake } from "../../supabase/functions/_shared/testes/ativacaoFake.ts";
import { montarDepsNfse, provedorNfseFake } from "../../supabase/functions/_shared/testes/nfseFake.ts";
import { CHAVE_TITULAR_PROD, TITULAR_PROD } from "../../supabase/functions/_shared/testes/producaoFake.ts";
import { bancoAtivacaoReal } from "../../supabase/functions/fiscal-producao-ativar/banco.ts";
import { A, ADMIN, bancoCom, FUNC, GER, B, lerMigration } from "./baseFiscalPglite.mjs";
import { CADASTRO, CFG, D3_BASE, D3_PAINEL, D3B_ATIVACAO, MIGRATIONS_ANTES, TABELAS_FISCAIS } from "./baseProducaoD3.mjs";

type Linha = Record<string, unknown>;
const TIPO = (v: unknown) => (typeof v === "boolean" ? "boolean" : typeof v === "number" ? "numeric" : "text");
const colunas = (t: string, o: Linha) => Object.entries(o).map(([k, v]) => `ALTER TABLE public.${t} ADD COLUMN IF NOT EXISTS ${k} ${TIPO(v)};`).join("");
const valores = (o: Linha) => Object.entries(o).map(([k, v]) => `${k} = ${typeof v === "string" ? `'${v}'` : v}`).join(", ");

const modelo = await bancoCom(...MIGRATIONS_ANTES);
await modelo.exec(TABELAS_FISCAIS);
await modelo.exec(CADASTRO);
for (const m of [D3_BASE, D3_PAINEL, D3B_ATIVACAO]) await modelo.exec(lerMigration(m));
await modelo.exec(`
  ${colunas("fiscal_config", CONFIG_PRONTA)}
  ALTER TABLE public.fiscal_config ADD COLUMN certificado_status text, ADD COLUMN certificado_validade date;
  ${colunas("configuracoes_loja", { ...CADASTRO_PRONTO, estado: "SP", logradouro: "Rua", numero: "1", bairro: "Centro", cep: "13600000" })}
  UPDATE public.fiscal_config SET ${valores(CONFIG_PRONTA)} WHERE id = '${CFG[A]}';
  UPDATE public.configuracoes_loja SET ${valores(CADASTRO_PRONTO)} WHERE user_id = '${A}' AND empresa_id IS NULL;
  INSERT INTO public.fiscal_aceites (user_id, versao, hash_sha256) VALUES ('${A}', '${VERSAO_TERMOS_FISCAIS}', '${await hashTermos()}');`);
const copia = await modelo.dumpDataDir("none");
const PGlite = modelo.constructor;
let anterior: { close: () => Promise<void> } | null = null;

const USUARIO: Record<string, string> = { "token-dono": A, "token-admin": ADMIN, "token-lojista": B, "token-funcionario": FUNC, "token-gerente": GER };

async function lojaNoPostgres(): Promise<LojaAtivacao> {
  await anterior?.close();
  const pg = new PGlite({ loadDataDir: copia });
  anterior = pg;
  const spedy = spedyProducaoFake();
  const freio = { ligado: false };
  const rpcFora = new Set<string>();
  const rodar = (papel: string, uid: string | null, sql: string, p: unknown[] = []): Promise<Linha[]> =>
    pg.transaction(async (tx: { query: (s: string, p?: unknown[]) => Promise<{ rows: Linha[] }> }) => {
      await tx.query(`SET LOCAL ROLE ${papel}`);
      await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
      return (await tx.query(sql, p)).rows;
    });
  const resposta = (p: Promise<unknown>) => p.then((data) => ({ data, error: null }), (e: Error) => ({ data: null, error: { message: e.message } }));
  // Como o supabase-js: argumentos por NOME; função escalar devolve o valor.
  const rpc = (fn: string, args: Linha) =>
    rpcFora.has(fn) ? Promise.resolve({ data: null, error: { message: "fora do ar" } }) : resposta(
      rodar("service_role", null, `SELECT * FROM public.${fn}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(", ")})`, Object.values(args))
        .then((r) => (r.length === 1 && Object.keys(r[0]).length === 1 && fn in r[0] ? r[0][fn] : r)),
    );
  const texto = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);
  const from = (tabela: string) => {
    const onde: string[] = [];
    const p: unknown[] = [];
    let campos = "*", fim = "", troca: Linha | null = null;
    const executar = () => {
      const set = troca ? Object.entries(troca).map(([k, v]) => `${k} = $${p.push(v)}`).join(", ") : "";
      const w = onde.length ? ` WHERE ${onde.join(" AND ")}` : "";
      return resposta(rodar("service_role", null, troca ? `UPDATE public.${tabela} SET ${set}${w}` : `SELECT ${campos} FROM public.${tabela}${w}${fim}`, p)
        .then((r) => r.map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, texto(v)])))));
    };
    // deno-lint-ignore no-explicit-any
    const b: any = {
      select: (c = "*") => (campos = c, b),
      eq: (c: string, v: unknown) => (onde.push(`${c}::text = $${p.push(String(v))}`), b),
      is: (c: string) => (onde.push(`${c} IS NULL`), b),
      in: (c: string, v: unknown[]) => (onde.push(`${c}::text = ANY($${p.push(v)}::text[])`), b),
      order: (c: string, o?: { ascending?: boolean }) => (fim += ` ORDER BY ${c} ${o?.ascending === false ? "DESC" : "ASC"}`, b),
      limit: (n: number) => (fim += ` LIMIT ${n}`, b),
      update: (v: Linha) => (troca = v, b),
      maybeSingle: async () => {
        const r = await executar();
        return { data: (r.data as Linha[] | null)?.[0] ?? null, error: r.error };
      },
      then: (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => executar().then(ok, erro),
    };
    return b;
  };
  const situacao = async (u: string) => {
    const { data, error } = await rpc("fiscal_producao_situacao", { p_user_id: u });
    if (error || typeof data !== "string") throw new Error("situacao");
    return data;
  };
  const adm = (sql: string, p: unknown[] = []) => rodar("authenticated", ADMIN, sql, p);
  const dono = async (sql: string, p: unknown[] = []) => (await pg.query(sql, p)).rows as Linha[];
  await adm("SELECT public.fiscal_admin_liberar_loja($1, true, 'piloto')", [A]);
  await adm("SELECT public.fiscal_admin_definir_producao_loja($1, 'liberada')", [A]);
  const nfse = provedorNfseFake().provedor;
  const { deps, logs } = montarDepsNfse({}, nfse, {
    usuarioDoToken: (t) => Promise.resolve(USUARIO[t] ?? null),
    ehAdmin: (u) => Promise.resolve(u === ADMIN),
    acessoDono: async (u) => (await rpc("fiscal_acesso_dono", { p_user_id: u })).data as "liberado",
    db: { from },
    hoje: () => HOJE,
    tentativasSenha: tentativasSenhaReais({ rpc }),
    producao: {
      nfse, chaveTitular: () => CHAVE_TITULAR_PROD, titularId: () => TITULAR_PROD, usuariosLiberados: () => ADMIN,
      loja: { freioLigado: () => freio.ligado, situacao },
    },
  });
  return {
    deps: { ...deps, ...ligarSpedy(spedy), banco: bancoAtivacaoReal({ rpc }) },
    spedy, logs, freio, rpcFora,
    linha: async () => (await dono("SELECT * FROM public.fiscal_empresas_producao WHERE estado <> 'liberada'"))[0] ?? null,
    vagas: async () => Number((await rodar("service_role", null, "SELECT public.fiscal_vagas_usadas() AS n"))[0].n),
    ambiente: async () => String((await dono("SELECT ambiente FROM public.fiscal_config WHERE id = $1", [CFG[A]]))[0].ambiente),
    liberar: async (d) => void await adm("SELECT public.fiscal_admin_definir_producao_loja($1, $2)", [A, d]),
    cnpjDoCadastro: async (c) => void await dono("UPDATE public.configuracoes_loja SET cnpj = $1 WHERE user_id = $2 AND empresa_id IS NULL", [c, A]),
    teto: async (n) => void await adm("SELECT public.fiscal_admin_definir_vagas($1, 1)", [n]),
    vencerPrazo: async () => void await dono("UPDATE public.fiscal_empresas_producao SET tentativa_ate = now() - interval '1 second' WHERE tentativa_ate IS NOT NULL"),
    aceitarTermos: async (sim) => void await dono("UPDATE public.fiscal_aceites SET versao = $1 WHERE user_id = $2", [sim ? VERSAO_TERMOS_FISCAIS : "antiga", A]),
    titular: async () => JSON.stringify([
      await dono("SELECT * FROM public.fiscal_config WHERE user_id = $1", [ADMIN]),
      await dono("SELECT * FROM public.fiscal_segredos WHERE config_id = $1", [CFG[ADMIN]]),
      await dono("SELECT * FROM public.notas_fiscais WHERE user_id = $1 ORDER BY numero", [ADMIN]),
    ]),
  };
}

if (CNPJ_LOJA !== "11222333000181") throw new Error("CNPJ da base mudou");
rodarCenarios("SQL real", lojaNoPostgres);
