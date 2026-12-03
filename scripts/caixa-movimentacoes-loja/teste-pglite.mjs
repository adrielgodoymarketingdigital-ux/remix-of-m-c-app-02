// Teste da policy de leitura de caixa_movimentacoes num Postgres 17 local
// (PGlite, WebAssembly). Não toca em produção: monta uma réplica mínima de
// auth.uid(), loja_funcionarios, is_funcionario_of (copiada da migration
// 20260207001545), caixas (com a policy do repo) e caixa_movimentacoes com a
// policy ANTIGA de produção; depois aplica o 2-aplicar.sql e testa.
//
// Rodar (o PGlite não é dependência do projeto; 0.3.4 quebra em RAISE):
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/caixa-movimentacoes-loja/teste-pglite.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const ler = (p) => readFileSync(join(raiz, p), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const MIGRATION = ler("supabase/migrations/20261203120000_caixa_movimentacoes_leitura_loja.sql");
const DIAGNOSTICO = ler("scripts/caixa-movimentacoes-loja/1-diagnostico-antes.sql");
const APLICAR = ler("scripts/caixa-movimentacoes-loja/2-aplicar.sql");
const VERIFICACAO = ler("scripts/caixa-movimentacoes-loja/3-verificacao.sql");
const ROLLBACK = ler("scripts/caixa-movimentacoes-loja/4-rollback.sql");

// Usuários (uuids fixos)
const U = {
  donoA: "aaaaaaaa-0000-0000-0000-000000000001",
  manhaA: "aaaaaaaa-0000-0000-0000-000000000002",
  tardeA: "aaaaaaaa-0000-0000-0000-000000000003",
  inativaA: "aaaaaaaa-0000-0000-0000-000000000004",
  donoB: "bbbbbbbb-0000-0000-0000-000000000001",
  funcB: "bbbbbbbb-0000-0000-0000-000000000002",
  semVinculo: "cccccccc-0000-0000-0000-000000000001",
};
const CX = {
  abertoA: "10000000-0000-0000-0000-00000000000a",
  antigoA: "10000000-0000-0000-0000-00000000000b", // proprietario_id nulo, user_id = dono A
  abertoB: "20000000-0000-0000-0000-00000000000a",
};

const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

CREATE TABLE public.loja_funcionarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loja_user_id uuid NOT NULL,
  funcionario_user_id uuid,
  nome text NOT NULL,
  email text NOT NULL,
  ativo boolean DEFAULT true,
  eh_dono boolean NOT NULL DEFAULT false
);
ALTER TABLE public.loja_funcionarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Funcionario ve proprio registro" ON public.loja_funcionarios
  FOR SELECT TO authenticated USING (funcionario_user_id = auth.uid() OR loja_user_id = auth.uid());

-- Cópia de supabase/migrations/20260207001545_*.sql
CREATE OR REPLACE FUNCTION public.is_funcionario_of(owner_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.loja_funcionarios
    WHERE funcionario_user_id = auth.uid() AND loja_user_id = owner_user_id AND ativo = true
  )
$$;

CREATE TABLE public.caixas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  proprietario_id uuid REFERENCES auth.users(id),
  data_abertura timestamptz NOT NULL DEFAULT now(),
  data_fechamento timestamptz,
  saldo_inicial numeric(10,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'aberto'
);
ALTER TABLE public.caixas ENABLE ROW LEVEL SECURITY;
-- Só a policy do repo (a produção pode ter mais); a função nova NÃO depende dela.
CREATE POLICY "Usuário vê próprios caixas" ON public.caixas FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE public.caixa_movimentacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caixa_id uuid NOT NULL REFERENCES public.caixas(id),
  user_id uuid NOT NULL,
  tipo text NOT NULL,
  valor numeric NOT NULL,
  motivo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.caixa_movimentacoes ENABLE ROW LEVEL SECURITY;
-- Policy antiga, igual à de produção (roles public, FOR ALL).
CREATE POLICY "usuarios podem gerenciar suas movimentacoes" ON public.caixa_movimentacoes
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
`;

const DADOS = `
INSERT INTO auth.users (id) VALUES
 ('${U.donoA}'),('${U.manhaA}'),('${U.tardeA}'),('${U.inativaA}'),
 ('${U.donoB}'),('${U.funcB}'),('${U.semVinculo}');
INSERT INTO public.loja_funcionarios (loja_user_id, funcionario_user_id, nome, email, ativo, eh_dono) VALUES
 ('${U.donoA}', NULL,            'dono A (vendedor)', 'x', true,  true),
 ('${U.donoA}', '${U.manhaA}',   'manha A',  'x', true,  false),
 ('${U.donoA}', '${U.tardeA}',   'tarde A',  'x', true,  false),
 ('${U.donoA}', '${U.inativaA}', 'inativa A','x', false, false),
 ('${U.donoB}', '${U.funcB}',    'func B',   'x', true,  false);
-- Caixa aberto da loja A, aberto pela funcionária da manhã.
INSERT INTO public.caixas (id, user_id, proprietario_id, saldo_inicial) VALUES
 ('${CX.abertoA}', '${U.manhaA}', '${U.donoA}', 100),
 ('${CX.antigoA}', '${U.donoA}',  NULL,         0),
 ('${CX.abertoB}', '${U.donoB}',  '${U.donoB}', 50);
INSERT INTO public.caixa_movimentacoes (caixa_id, user_id, tipo, valor, motivo) VALUES
 ('${CX.abertoA}', '${U.manhaA}', 'sangria',    30,   'manha sangria 1'),
 ('${CX.abertoA}', '${U.manhaA}', 'sangria',    20.5, 'manha sangria 2'),
 ('${CX.abertoA}', '${U.manhaA}', 'suprimento', 10,   'manha suprimento'),
 ('${CX.abertoA}', '${U.tardeA}', 'sangria',    5,    'tarde sangria'),
 ('${CX.antigoA}', '${U.donoA}',  'sangria',    7,    'antigo dono'),
 ('${CX.abertoB}', '${U.donoB}',  'sangria',    99,   'loja B dono'),
 ('${CX.abertoB}', '${U.funcB}',  'suprimento', 11,   'loja B func');
`;

const db = new PGlite();
await db.exec(BASE);
await db.exec(DADOS);

let falhas = 0;
const resultado = (nome, ok, detalhe = "") => {
  if (!ok) falhas++;
  console.log(`${ok ? "OK   " : "FALHA"} ${nome}${detalhe ? "  — " + detalhe : ""}`);
};

/** Roda fn como usuário autenticado (RLS ativa) e volta a postgres. */
async function como(uid, fn) {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`);
  }
}
const motivosVistos = async (uid, caixaId) =>
  como(uid, async () => {
    const filtro = caixaId ? `WHERE caixa_id = '${caixaId}'` : "";
    const r = await db.query(`SELECT motivo FROM public.caixa_movimentacoes ${filtro} ORDER BY motivo`);
    return r.rows.map((x) => x.motivo);
  });
/** Mesma conta de useCaixa.ts (calcularTotaisDoCaixa): SELECT tipo, valor por caixa_id e soma. */
const totaisComoUseCaixa = async (uid, caixaId) =>
  como(uid, async () => {
    const { rows } = await db.query(
      `SELECT tipo, valor FROM public.caixa_movimentacoes WHERE caixa_id = $1`,
      [caixaId],
    );
    const totalSangrias = rows.filter((m) => m.tipo === "sangria").reduce((a, m) => a + Number(m.valor), 0);
    const totalSuprimentos = rows.filter((m) => m.tipo === "suprimento").reduce((a, m) => a + Number(m.valor), 0);
    return { totalSangrias, totalSuprimentos };
  });
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------------------
console.log("\n== ANTES (só a policy antiga) ==");
const tardeAntes = await totaisComoUseCaixa(U.tardeA, CX.abertoA);
resultado(
  "reprodução: tarde A só soma a própria sangria",
  tardeAntes.totalSangrias === 5 && tardeAntes.totalSuprimentos === 0,
  JSON.stringify(tardeAntes),
);
const diag = (await db.query(DIAGNOSTICO)).rows[0];
resultado(
  "1-diagnostico-antes roda e conta",
  Number(diag.caixas_abertos) === 3 &&
    Number(diag.abertos_mov_de_mais_de_um_usuario) === 2 &&
    Number(diag.movs_lancadas_por_quem_nao_e_dono) === 5 &&
    Number(diag.abertos_proprietario_nulo) === 1 &&
    Number(diag.policies_em_caixa_movimentacoes) === 1 &&
    Number(diag.policy_nova_ja_existe) === 0 &&
    Number(diag.is_funcionario_of_ok) === 1,
  JSON.stringify(diag),
);

// ---------------------------------------------------------------------------
console.log("\n== APLICAR (2-aplicar.sql, duas vezes: idempotente) ==");
resultado("2-aplicar.sql contém a migration inteira", APLICAR.includes(MIGRATION.trim()));
await db.exec(APLICAR);
await db.exec(APLICAR);
const verif = (await db.query(VERIFICACAO)).rows[0];
const verifOk =
  Number(verif.policies_em_caixa_movimentacoes) === 2 &&
  Object.entries(verif).filter(([k]) => k.startsWith("ok_")).every(([, v]) => v === true);
resultado("3-verificacao: tudo true e 2 policies", verifOk, JSON.stringify(verif));

console.log("\n== CASOS ==");
const todasA = ["manha sangria 1", "manha sangria 2", "manha suprimento", "tarde sangria"];

let v = await motivosVistos(U.tardeA, CX.abertoA);
resultado("func. da tarde (A) VÊ as movimentações da manhã (A)", igual(v, todasA), v.join(" | "));

v = await motivosVistos(U.donoA);
resultado("dono de A vê as duas (e o caixa antigo)", igual(v, ["antigo dono", ...todasA].sort()), v.join(" | "));

v = await motivosVistos(U.manhaA);
resultado("func. da manhã continua vendo as próprias (e agora as da tarde)", igual(v, todasA), v.join(" | "));

v = await motivosVistos(U.donoB);
resultado("dono de B NÃO vê nada da loja A", igual(v, ["loja B dono", "loja B func"]), v.join(" | "));

v = await motivosVistos(U.funcB);
resultado("funcionária de B NÃO vê nada da loja A", igual(v, ["loja B dono", "loja B func"]), v.join(" | "));

v = await motivosVistos(U.semVinculo);
resultado("usuário sem vínculo não vê nada", v.length === 0, `${v.length} linhas`);

v = await motivosVistos(U.inativaA);
resultado("funcionária INATIVA de A não vê nada", v.length === 0, `${v.length} linhas`);

v = await motivosVistos(null);
resultado("sem login (auth.uid() nulo) não vê nada", v.length === 0, `${v.length} linhas`);

// UPDATE / DELETE na sangria da manhã pela tarde
const upd = await como(U.tardeA, () =>
  db.query(`UPDATE public.caixa_movimentacoes SET valor = 0 WHERE motivo = 'manha sangria 1'`),
);
const del = await como(U.tardeA, () =>
  db.query(`DELETE FROM public.caixa_movimentacoes WHERE motivo = 'manha sangria 1'`),
);
const intacta = (await db.query(`SELECT valor FROM public.caixa_movimentacoes WHERE motivo = 'manha sangria 1'`)).rows;
resultado(
  "func. da tarde NÃO consegue UPDATE/DELETE na sangria da manhã",
  upd.affectedRows === 0 && del.affectedRows === 0 && intacta.length === 1 && Number(intacta[0].valor) === 30,
  `update=${upd.affectedRows} delete=${del.affectedRows} valor=${intacta[0]?.valor}`,
);
const updDono = await como(U.donoA, () =>
  db.query(`UPDATE public.caixa_movimentacoes SET valor = 0 WHERE motivo = 'manha sangria 1'`),
);
resultado("dono de A também não edita o que não lançou (igual a hoje)", updDono.affectedRows === 0);

const updPropria = await como(U.tardeA, () =>
  db.query(`UPDATE public.caixa_movimentacoes SET motivo = 'tarde sangria' WHERE motivo = 'tarde sangria'`),
);
resultado("func. da tarde continua editando a própria", updPropria.affectedRows === 1);

// INSERT
let erroInsert = null;
try {
  await como(U.tardeA, () =>
    db.query(
      `INSERT INTO public.caixa_movimentacoes (caixa_id, user_id, tipo, valor) VALUES ($1, $2, 'sangria', 1)`,
      [CX.abertoA, U.manhaA],
    ),
  );
} catch (e) {
  erroInsert = e;
}
resultado(
  "INSERT com user_id de outra pessoa é recusado",
  !!erroInsert && /row-level security/i.test(erroInsert.message),
  erroInsert?.message ?? "não deu erro",
);
const insOk = await como(U.tardeA, () =>
  db.query(
    `INSERT INTO public.caixa_movimentacoes (caixa_id, user_id, tipo, valor, motivo) VALUES ($1, $2, 'suprimento', 2, 'tarde suprimento')`,
    [CX.abertoA, U.tardeA],
  ),
);
resultado("INSERT com user_id = auth.uid() continua funcionando", insOk.affectedRows === 1);

v = await motivosVistos(U.donoA, CX.antigoA);
resultado("caixa antigo (proprietario_id nulo, user_id = dono): dono vê", igual(v, ["antigo dono"]), v.join(" | "));
v = await motivosVistos(U.tardeA, CX.antigoA);
resultado("caixa antigo: funcionária não vê (fallback é só user_id)", v.length === 0, `${v.length} linhas`);

const tot = await totaisComoUseCaixa(U.tardeA, CX.abertoA);
// sangrias 30 + 20,5 + 5 = 55,5; suprimentos 10 + 2 = 12
resultado(
  "fechamento (conta do useCaixa.ts) bate para a func. da tarde",
  tot.totalSangrias === 55.5 && tot.totalSuprimentos === 12,
  JSON.stringify(tot),
);
const totDono = await totaisComoUseCaixa(U.donoA, CX.abertoA);
resultado("mesmo total para o dono de A", igual(tot, totDono), JSON.stringify(totDono));

// Função chamada direto por anon: sem permissão
let erroAnon = null;
await db.exec(`SET ROLE anon`);
try {
  await db.query(`SELECT public.caixa_e_da_loja_do_usuario('${CX.abertoA}')`);
} catch (e) {
  erroAnon = e;
}
await db.exec(`RESET ROLE`);
resultado("anon não executa a função", !!erroAnon && /permission denied/i.test(erroAnon.message), erroAnon?.message);

// ---------------------------------------------------------------------------
console.log("\n== ROLLBACK ==");
await db.exec(ROLLBACK);
const pols = (await db.query(
  `SELECT policyname FROM pg_policies WHERE tablename = 'caixa_movimentacoes' ORDER BY 1`,
)).rows.map((r) => r.policyname);
const fnExiste = (await db.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'caixa_e_da_loja_do_usuario'`)).rows[0].n;
resultado(
  "rollback deixa só a policy antiga e remove a função",
  igual(pols, ["usuarios podem gerenciar suas movimentacoes"]) && fnExiste === 0,
  pols.join(" | "),
);
const tardeDepoisRollback = await totaisComoUseCaixa(U.tardeA, CX.abertoA);
resultado(
  "após rollback a tarde volta a ver só as próprias",
  tardeDepoisRollback.totalSangrias === 5 && tardeDepoisRollback.totalSuprimentos === 2,
  JSON.stringify(tardeDepoisRollback),
);

console.log(falhas === 0 ? "\nTODOS OS CASOS PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
