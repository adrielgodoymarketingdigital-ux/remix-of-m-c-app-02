// Fiscal simples (20270110130000 e 20270110140000): fila de nota real, vagas de teste e avisos.
//   PGLITE_DIR=<pasta com node_modules/@electric-sql/pglite> node scripts/testes-fiscal/fiscal-simples-fila-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, B, C, FUNC, GER, lerMigration } from "./baseFiscalPglite.mjs";
import { CFG, CNPJ } from "./baseProducaoD3.mjs";
import { bancoSimples, ferramentas, NOVAS } from "./fiscal-simples-base.mjs";

const db = await bancoSimples(NOVAS.plano);
const { teste, como, recusa, fim, linhas, adm, srv, dono, nota, assinar, funcoes } = ferramentas(db);
const pedir = async (u, tipos) => (await srv("SELECT * FROM public.fiscal_producao_pedir($1, $2)", [u, tipos]))[0];
const situacao = async (u) => (await srv("SELECT public.fiscal_producao_situacao($1) AS r", [u]))[0].r;
const decidir = (id, s, p, m = null) => adm("SELECT public.fiscal_admin_decidir_pedido($1, $2, $3, $4) AS r", [id, s, p, m]);
const pedidos = () => linhas("SELECT user_id, status, tipos, motivo, aprovado_servico, aprovado_produtos FROM public.fiscal_pedidos_producao ORDER BY solicitado_em, id");
const teste_ = (u, tipo = "nfse", status = "autorizada") => nota(u, tipo, "homologacao", status, "development");

await adm("SELECT public.fiscal_admin_liberar_loja($1, true, 'piloto')", [A]);
await adm("SELECT public.fiscal_admin_liberar_loja($1, true, 'piloto')", [C]);
await adm("SELECT public.fiscal_admin_definir_producao_loja($1, 'liberada')", [A]);
const f0 = await funcoes();

await teste("com a produção automática LIGADA a migration aborta e não deixa nada pela metade", async () => {
  await adm("SELECT public.fiscal_admin_definir_producao_automatica(true, 'LIGAR')");
  await assert.rejects(db.exec(lerMigration(NOVAS.fila)), /produção automática está LIGADA/);
  await db.exec("ROLLBACK");
  assert.equal((await linhas("SELECT to_regclass('public.fiscal_pedidos_producao') AS r"))[0].r, null);
  await adm("SELECT public.fiscal_admin_definir_producao_automatica(false)");
});

await teste("aplica as duas DUAS vezes: loja liberada continua, só 3 funções trocadas e _zerar_catalogo com 1 linha a mais", async () => {
  const n0 = (await linhas("SELECT count(*)::int AS n FROM public._zerar_catalogo()"))[0].n;
  for (let i = 0; i < 2; i++) for (const m of [NOVAS.fila, NOVAS.capacidade]) await db.exec(lerMigration(m));
  const f1 = await funcoes();
  assert.deepEqual(Object.keys(f0).filter((k) => f1[k].def !== f0[k].def).map((k) => f0[k].nome).sort(),
    ["_zerar_catalogo", "fiscal_admin_definir_producao_automatica", "fiscal_producao_situacao", "fiscal_tem_nota_teste_autorizada"]);
  for (const k of Object.keys(f0)) assert.equal(f1[k].acl, f0[k].acl, k);
  assert.equal((await linhas("SELECT count(*)::int AS n FROM public._zerar_catalogo()"))[0].n, n0 + 1);
  assert.deepEqual(await linhas("SELECT * FROM public._zerar_catalogo() WHERE tabela = 'public.fiscal_pedidos_producao'"),
    [{ ordem: 1076, lista: "MANTER", categoria: null, tabela: "public.fiscal_pedidos_producao", filtro: "user_id = $1" }]);
  assert.deepEqual([await situacao(A), await situacao(B), await situacao(null)], ["liberada_admin", "nao_liberada", "nao_liberada"]);
});

await teste("produção automática acabou: ligar é recusado, desligar segue valendo, nota de teste não libera", async () => {
  await recusa(adm("SELECT public.fiscal_admin_definir_producao_automatica(true, 'LIGAR')"), /desativada/);
  await adm("SELECT public.fiscal_admin_definir_producao_automatica(false)");
  await db.exec("UPDATE public.fiscal_liberacao_global SET producao_automatica = true WHERE id");
  await teste_(C, "nfce");
  assert.equal(await situacao(C), "nao_liberada");
  await db.exec("UPDATE public.fiscal_liberacao_global SET producao_automatica = false WHERE id; DELETE FROM public.notas_fiscais");
});

await teste("pedir: cada recusa do banco, e nota de teste de qualquer tipo vale", async () => {
  assert.equal((await pedir(B, ["nfse"])).resultado, "sem_acesso");
  assert.equal((await pedir(FUNC, ["nfse"])).resultado, "sem_acesso");
  assert.equal((await pedir(GER, ["nfse"])).resultado, "sem_acesso");
  assert.equal((await pedir(A, ["nfse"])).resultado, "ja_liberada");
  assert.equal((await pedir(C, ["nfse"])).resultado, "falta_teste");
  for (const s of ["rejeitada", "processando", "erro"]) await teste_(C, "nfse", s);
  await nota(C, "nfse", "producao");
  assert.equal((await pedir(C, ["nfse"])).resultado, "falta_teste", "rejeitada, em análise e nota real não contam");
  await teste_(C, "nfce", "cancelada");
  await adm("SELECT public.fiscal_admin_definir_producao_loja($1, 'bloqueada')", [C]);
  assert.equal((await pedir(C, ["nfse"])).resultado, "bloqueada");
  await adm("SELECT public.fiscal_admin_definir_producao_loja($1, 'nao_decidida')", [C]);
  for (const t of [[], ["boleto"], null]) await recusa(pedir(C, t), /Informe a loja/);
  assert.equal((await pedidos()).length, 0);
});

let idC;
await teste("pedir: cria um só; repetir devolve o mesmo; CNPJ trocado cancela o antigo", async () => {
  const p1 = await pedir(C, ["nfse", "nfce", "nfse"]);
  assert.equal(p1.resultado, "criado");
  assert.deepEqual(await pedir(C, ["nfse"]), { resultado: "ja_pendente", pedido_id: p1.pedido_id });
  await assert.rejects(db.query("INSERT INTO public.fiscal_pedidos_producao (user_id, cnpj, tipos) VALUES ($1, $2, '{nfse}')", [C, CNPJ[C]]), /um_pendente/);
  await db.query("UPDATE public.configuracoes_loja SET cnpj = '99888777000166' WHERE user_id = $1 AND empresa_id IS NULL", [C]);
  await recusa(decidir(p1.pedido_id, true, false), /CNPJ da loja mudou/);
  const p2 = await pedir(C, ["nfse", "nfce"]);
  assert.equal(p2.resultado, "criado");
  assert.deepEqual((await pedidos()).map((p) => p.status), ["cancelado", "pendente"]);
  idC = p2.pedido_id;
});

await teste("quem lê e quem escreve: só o servidor pede, só o admin decide, dono vê só o seu", async () => {
  await recusa(dono(C, "SELECT * FROM public.fiscal_producao_pedir($1, '{nfse}')", [C]), /permission denied/);
  await recusa(dono(C, "SELECT public.fiscal_admin_decidir_pedido($1, true, true)", [idC]), /Acesso negado/);
  await recusa(dono(C, "SELECT * FROM public.fiscal_admin_pedidos()"), /Acesso negado/);
  await recusa(dono(C, "UPDATE public.fiscal_pedidos_producao SET status = 'aprovado'"), /permission denied/);
  await recusa(como("anon", null, "SELECT * FROM public.fiscal_pedidos_producao"), /permission denied/);
  await recusa(como("anon", null, "SELECT * FROM public.fiscal_meu_painel()"), /permission denied/);
  for (const f of ["fiscal_admin_capacidade()", "fiscal_admin_definir_capacidade(1, 1, 1)"]) await recusa(dono(C, `SELECT * FROM public.${f}`), /Acesso negado/);
  for (const f of ["fiscal_alertas_novos()", "fiscal_vaga_homologacao_livre()"]) await recusa(dono(C, `SELECT * FROM public.${f}`), /permission denied/);
  assert.equal((await dono(C, "SELECT * FROM public.fiscal_pedidos_producao")).length, 2);
  assert.equal((await dono(A, "SELECT * FROM public.fiscal_pedidos_producao")).length, 0);
  assert.equal((await dono(FUNC, "SELECT * FROM public.fiscal_pedidos_producao")).length, 0);
});

await teste("decidir: só produtos sem serviço é recusado; recusa com motivo não muda a liberação e avisa o dono", async () => {
  await recusa(decidir(idC, false, true), /começa pela nota de serviço/);
  await recusa(decidir(idC, null, true), /Informe o que foi aprovado/);
  assert.equal((await decidir(idC, false, false, "  falta foto do alvará  "))[0].r, "recusado");
  assert.equal(await situacao(C), "nao_liberada");
  await recusa(decidir(idC, true, true), /já foi decidido/);
  const av = await linhas("SELECT user_id, title, body FROM public.notifications");
  assert.deepEqual(av, [{ user_id: C, title: "Pedido de nota real não aprovado", body: "Motivo: falta foto do alvará" }]);
  assert.deepEqual((await linhas("SELECT detalhe, observacao, feito_por FROM public.fiscal_liberacao_eventos ORDER BY id DESC LIMIT 1")),
    [{ detalhe: "pedido recusado", observacao: "falta foto do alvará", feito_por: ADMIN }]);
});

await teste("decidir: aprovar serviço congela o CNPJ; depois a loja pede e recebe só produtos", async () => {
  const p = await pedir(C, ["nfse"]);
  assert.equal((await decidir(p.pedido_id, true, false))[0].r, "aprovado");
  assert.equal(await situacao(C), "liberada_admin");
  assert.deepEqual(await linhas("SELECT producao_cnpj, produtos_producao_decisao AS d FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [C]),
    [{ producao_cnpj: "99888777000166", d: "nao_decidida" }]);
  assert.equal((await pedir(C, ["nfse"])).resultado, "ja_liberada");
  const q = await pedir(C, ["nfce", "nfe"]);
  assert.equal(q.resultado, "criado");
  assert.equal((await decidir(q.pedido_id, false, true))[0].r, "aprovado");
  assert.equal(await situacao(C), "liberada_admin");
  assert.equal((await pedir(C, ["nfce"])).resultado, "ja_liberada");
});

await teste("loja que perdeu o acesso no meio: aprovar é recusado, recusar funciona", async () => {
  await adm("SELECT public.fiscal_admin_liberar_loja($1, true, null)", [B]);
  await teste_(B);
  const p = await pedir(B, ["nfse"]);
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, true)", [B]);
  await recusa(decidir(p.pedido_id, true, false), /não tem mais acesso/);
  const lista = await adm("SELECT user_id, status, com_acesso, testes FROM public.fiscal_admin_pedidos()");
  assert.deepEqual(lista[0], { user_id: B, status: "pendente", com_acesso: false, testes: ["nfse"] });
  assert.equal(lista.length, 5);
  assert.equal((await decidir(p.pedido_id, false, false))[0].r, "recusado");
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, false)", [B]);
});

await teste("aviso no app falhando não desfaz a decisão", async () => {
  const p = await pedir(B, ["nfse"]);
  await db.exec("ALTER TABLE public.notifications RENAME TO notifications_fora");
  assert.equal((await decidir(p.pedido_id, false, false))[0].r, "recusado");
  await db.exec("ALTER TABLE public.notifications_fora RENAME TO notifications");
});

await teste("fiscal_meu_painel: só a própria conta, com o pedido mais novo e sem segredo", async () => {
  const [c] = await dono(C, "SELECT * FROM public.fiscal_meu_painel()");
  assert.deepEqual([c.acesso, c.por_plano, c.plano_motivo, c.conectada, c.testes, c.tem_nota_real, c.producao_situacao, c.empresa_real, c.pedido_status, c.pedido_produtos],
    ["liberado", false, "sem_assinatura", false, ["nfce"], true, "liberada_admin", null, "aprovado", true]);
  await assinar(B, "profissional_ultra_mensal");
  const [b] = await dono(B, "SELECT * FROM public.fiscal_meu_painel()");
  assert.deepEqual([b.plano, b.plano_motivo, b.conectada, b.ambiente, b.pedido_status, b.tem_nota_real], ["ultra", "ok", true, "homologacao", "recusado", false]);
  const [f] = await dono(FUNC, "SELECT * FROM public.fiscal_meu_painel()");
  assert.deepEqual([f.acesso, f.conectada, f.pedido_status], ["funcionario", false, null]);
  assert.ok(!Object.keys(c).some((k) => /chave|segredo|token|cnpj/.test(k)));
});

await teste("vagas de teste: conta loja conectada, reserva e chave solta; nunca a titular duas vezes", async () => {
  const usadas = async () => (await srv("SELECT public.fiscal_vagas_homologacao_usadas() AS r"))[0].r;
  const livre = async () => (await srv("SELECT public.fiscal_vaga_homologacao_livre() AS r"))[0].r;
  assert.equal(await usadas(), 3, "A, B e a titular (externa)");
  await db.query("INSERT INTO public.fiscal_segredos (config_id, api_key_cifrada) VALUES ($1, 'reserva:2027-01-10')", [CFG[C]]);
  assert.equal(await usadas(), 4);
  await adm("SELECT public.fiscal_admin_definir_capacidade(4, 1, 1000)");
  assert.equal(await livre(), false);
  await adm("SELECT public.fiscal_admin_definir_capacidade(5, 1, 1000)");
  assert.equal(await livre(), true);
  for (const v of ["-1, 1, 1000", "10, null, 1000", "10, 1, 0"]) await recusa(adm(`SELECT public.fiscal_admin_definir_capacidade(${v})`), /fora do intervalo/);
  assert.deepEqual((await linhas("SELECT limite, detalhe FROM public.fiscal_liberacao_eventos ORDER BY id DESC LIMIT 1")), [{ limite: 5, detalhe: "teste, externas: 1, franquia: 1000 notas" }]);
});

await teste("avisos: cada limite sai uma vez, o maior cruzado; teto novo avisa de novo", async () => {
  const novos = async () => (await srv("SELECT * FROM public.fiscal_alertas_novos()")).map((a) => `${a.assunto} ${a.percentual} ${a.usadas}/${a.total}`);
  assert.deepEqual(await novos(), ["vagas_teste 80 4/5"]);
  assert.deepEqual(await novos(), []);
  await db.exec("DELETE FROM public.notas_fiscais");
  for (let i = 0; i < 19; i++) await nota(A);
  await nota(A, "nfse", "producao", "rejeitada"); await teste_(A);
  await adm("SELECT public.fiscal_admin_definir_capacidade(5, 1, 20)");
  assert.deepEqual(await novos(), ["notas 95 19/20"], "pulou o 80: só o maior");
  assert.deepEqual(await novos(), []);
  await nota(B);
  assert.deepEqual(await novos(), ["notas 100 20/20"]);
  for (let i = 0; i < 3; i++) await nota(B);
  assert.deepEqual(await novos(), [], "passar da franquia não repete nem bloqueia");
  await adm("SELECT public.fiscal_admin_definir_capacidade(4, 1, 20)");
  assert.deepEqual(await novos(), ["vagas_teste 100 4/4"]);
  assert.deepEqual((await adm("SELECT * FROM public.fiscal_admin_capacidade()"))[0],
    { teto_homologacao: 4, externas_homologacao: 1, usadas_homologacao: 4, franquia: 20, notas_mes: 23 });
});

await fim();
