// Fiscal simples nas telas REAIS: Dashboard, Configurações, assistente, painel do admin, PDV (app de
// verdade) e a nota da OS no modo só consulta. Supabase simulado; rede externa bloqueada.
//   npx vite build && npx vite preview --port 8275 --strictPort --host 127.0.0.1
//   npx vite --port 8263 --strictPort --host 127.0.0.1
//   npx vite --port 8273 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-fiscal/fiscal-simples.playwright.mjs <pasta-saida>
import { mkdirSync } from "node:fs";
import path from "node:path";
import { abasNaTela, abrir, assentar, navegador } from "../testes-config-abas/apoio.mjs";

const BASE = "http://127.0.0.1:8275", DEV = "http://127.0.0.1:8263", VENDAS = "http://127.0.0.1:8273";
const SAIDA = path.resolve(process.argv[2] ?? "capturas-fiscal-simples");
mkdirSync(SAIDA, { recursive: true });
let feitos = 0, falhas = 0;

const PAINEL = {
  acesso: "liberado", por_plano: true, bloqueado: false, plano: "profissional", plano_motivo: "ok", conectada: true, ambiente: "homologacao",
  certificado_status: "valido", certificado_validade: "2030-12-31", termos_versao: null, termos_hash: null, csc: false, testes: [],
  producao_situacao: "nao_liberada", empresa_real: null, tem_nota_real: false, pedido_status: null, pedido_tipos: null, pedido_em: null,
  pedido_decidido_em: null, pedido_motivo: null, pedido_servico: null, pedido_produtos: null,
};
const SEM = { ...PAINEL, acesso: "nao_liberado", plano: null, plano_motivo: "gratuito", conectada: false };
const CONFIG = {
  id: "fc", empresa_id: null, ambiente: "homologacao", ativo: true, spedy_company_id: "sp1", regime_tributario: "simples_nacional", cnae: "9511800",
  codigo_ibge_municipio: "3550308", certificado_status: "valido", certificado_validade: "2030-12-31", nfse_codigo_tributacao_nacional: "140201",
  nfse_aliquota_simples: 6, nfse_atividade_simples: "servicesAnnexIII", nfse_revisado_contador: true, pdv_ao_fechar: "perguntar",
};
// O aceite atual (versão e hash) vem do mesmo código da tela.
const termos = await import("../../supabase/functions/_shared/fiscal/termosFiscais.ts");
const ACEITE = { versao: termos.VERSAO_TERMOS_FISCAIS, hash_sha256: await termos.hashTermos(), aceito_em: "2027-01-05T12:00:00Z" };
const COM_TERMOS = { termos_versao: ACEITE.versao, termos_hash: ACEITE.hash_sha256 };

/** Abre com as RPCs em `rpcs` (valor ou função do corpo). Devolve também as gravações por RPC. */
async function tela(papel, largura, { rpcs = {}, config, plano, funcoes = {}, tabelas = {} } = {}) {
  const a = await abrir(papel, { largura, altura: largura < 600 ? 740 : 900 });
  Object.assign(a.tabelas, tabelas);
  if (config) a.tabelas.fiscal_config[0] = { ...a.tabelas.fiscal_config[0], ...config };
  if (plano) a.tabelas.assinaturas.forEach((x) => (x.plano_tipo = plano));
  const chamadas = [];
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  await a.ctx.route(/\/(rpc|functions\/v1)\//, (r) => {
    const nome = new URL(r.request().url()).pathname.split("/").pop(), fonte = { ...rpcs, ...funcoes };
    if (r.request().method() === "OPTIONS" || !(nome in fonte)) return r.fallback();
    const corpo = r.request().postDataJSON?.() ?? null;
    chamadas.push({ nome, corpo });
    const v = typeof fonte[nome] === "function" ? fonte[nome](corpo) : fonte[nome];
    return v?.__status ? r.fulfill({ status: v.__status, json: v.corpo, headers }) : r.fulfill({ json: v, headers });
  });
  a.pg.setDefaultTimeout(12000);
  return { ...a, chamadas, id: (x) => a.pg.getByTestId(x), ultima: (n) => chamadas.filter((c) => c.nome === n).at(-1)?.corpo };
}

async function cenario(largura) {
  const linhas = [`\n${largura}px`];
  const ok = (v, m, x) => { feitos++; if (!v) falhas++; linhas.push(`  ${v ? "✓" : "✗"} ${m} ${v || x === undefined ? "" : JSON.stringify(x).slice(0, 400)}`); };
  const fim = async (a, m, foto) => {
    const sobra = await a.pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(sobra <= 1, `${m}: sem rolagem lateral`, sobra);
    ok(!/fiscalSimples\.|\{\{/.test(await a.pg.locator("body").innerText()) && a.erros.length === 0, `${m}: sem chave crua e sem erro de página`, a.erros);
    if (foto) await a.pg.screenshot({ path: path.join(SAIDA, `${largura}-${foto}.png`) });
  };
  const ir = async (a, rota, base = BASE) => { await a.pg.goto(base + rota); await assentar(a.pg); };

  const dashboard = async () => {
    const a = await tela("dono com fiscal", largura, { rpcs: { fiscal_meu_painel: [{ ...PAINEL, conectada: false }] } });
    await ir(a, "/dashboard");
    const c = a.id("cartao-ative-notas"); await c.waitFor();
    ok(/Ative suas notas fiscais, passo 1 de 6/.test(await c.innerText()) && await c.getAttribute("data-chave") === "termos", "Dashboard: passo 1 de 6", await c.innerText());
    await c.scrollIntoViewIfNeeded(); await fim(a, "Dashboard", "1-dashboard");
    await c.getByRole("button").click(); ok(await c.count() === 0, "o X esconde");
    await a.pg.reload(); await assentar(a.pg); ok(await c.count() === 0, "continua escondido ao voltar");
    await ir(a, "/configuracoes"); ok(await c.isVisible(), "em Configurações o cartão fica");
    await c.getByRole("link").click(); await assentar(a.pg);
    ok(/aba=fiscal&secao=ativacao/.test(a.pg.url()) && await c.count() === 0 && await a.id("progresso-ativacao").isVisible(), "o botão abre o assistente, sem repetir o cartão", a.pg.url());
    await a.ctx.close();
  };
  const passos = async () => {
    for (const [extra, chave, n] of [
      [COM_TERMOS, "testar", 6], [{ ...COM_TERMOS, testes: ["nfse"] }, "pedir", 6], [{ ...COM_TERMOS, testes: ["nfse"], pedido_status: "pendente" }, "analise", 6],
      [{ ...COM_TERMOS, producao_situacao: "liberada_admin" }, "ativar", 6], [{ ...COM_TERMOS, certificado_validade: "2020-01-01" }, "certificado", 3],
    ]) {
      const a = await tela("dono com fiscal", largura, { rpcs: { fiscal_meu_painel: [{ ...PAINEL, ...extra }] } });
      await ir(a, "/configuracoes"); const c = a.id("cartao-ative-notas"); await c.waitFor();
      ok(await c.getAttribute("data-chave") === chave && (await c.innerText()).includes(`passo ${n} de 6`), `Configurações: ${chave}, passo ${n}`, await c.innerText());
      await a.ctx.close();
    }
  };
  const nadaNovo = async () => {
    for (const [nome, papel, painel] of [
      ["chave desligada, loja liberada à mão", "dono com fiscal", [{ ...PAINEL, por_plano: false }]], ["já emite nota real", "dono com fiscal", [{ ...PAINEL, empresa_real: "ativa" }]],
      ["chave desligada, sem fiscal", "dono", [{ ...SEM, por_plano: false }]], ["fora do Brasil", "dono", [{ ...SEM, plano_motivo: "fora_do_brasil" }]],
      ["fiscal bloqueado", "dono", [{ ...SEM, bloqueado: true }]], ["funcionário", "funcionário com todos os módulos", [{ ...SEM, acesso: "funcionario" }]],
      ["SQL não aplicado", "dono", { __status: 404, corpo: { code: "PGRST202", message: "não existe" } }],
    ]) {
      const a = await tela(papel, largura, { rpcs: { fiscal_meu_painel: painel } });
      await ir(a, "/configuracoes");
      const abas = await abasNaTela(a.pg, 0);
      ok(await a.id("cartao-ative-notas").count() === 0 && abas.includes("Fiscal") === (papel === "dono com fiscal"), `${nome}: nada novo aparece`, abas);
      await a.ctx.close();
    }
    const adm = await tela("admin", largura, { rpcs: { fiscal_meu_painel: [PAINEL] } });
    await ir(adm, "/configuracoes");
    ok(await adm.id("cartao-ative-notas").count() === 0 && adm.chamadas.length === 0, "admin: sem cartão e sem chamada nova", adm.chamadas);
    await adm.ctx.close();
  };
  const plano = async () => {
    const a = await tela("dono", largura, { plano: "intermediario_anual", rpcs: { fiscal_meu_painel: [{ ...SEM, plano_motivo: "plano_menor" }] } });
    await ir(a, "/dashboard"); ok(await a.id("cartao-ative-notas").count() === 0, "sem o plano: Dashboard sem cartão");
    await ir(a, "/configuracoes/fiscal");
    const av = a.id("fiscal-aviso-plano"); await av.waitFor();
    ok(/disponível no plano Ultra\. Se você tem filiais/.test(await av.innerText()) && JSON.stringify(await abasNaTela(a.pg, 1)) === '["Notas fiscais"]', "aviso do plano na aba Fiscal", await abasNaTela(a.pg, 1));
    ok(await a.id("fiscal-ver-planos").getAttribute("href") === "/plano?highlight=profissional_ultra_anual", "botão leva ao Ultra do mesmo período");
    await fim(a, "aviso do plano", "2-aviso-plano");
    await a.ctx.close();
  };
  const pedir = async () => {
    let painel = { ...PAINEL, ...COM_TERMOS };
    const a = await tela("dono com fiscal", largura, {
      config: CONFIG,
      rpcs: { fiscal_meu_painel: () => [painel], fiscal_meu_aceite_termos: [ACEITE], fiscal_csc_configurado: false, fiscal_minha_producao: [{ situacao: "nao_liberada", estado: null, certificado_status: null, certificado_validade: null, ativada_em: null }] },
      funcoes: { "fiscal-producao-pedir": () => { painel = { ...painel, pedido_status: "pendente", pedido_tipos: ["nfse"] }; return { status: "pendente", novo: true }; } },
    });
    await ir(a, "/configuracoes?aba=fiscal&secao=ativacao");
    const falta = a.id("pedir-falta"); await falta.waitFor();
    ok(/nota de teste/.test(await falta.innerText()) && await a.id("pedir-enviar").isDisabled(), "sem nota de teste: explica e não deixa pedir", await falta.innerText());
    await fim(a, "pedir travado", "3-pedir-falta");
    painel = { ...painel, testes: ["nfse"], pedido_status: "recusado", pedido_motivo: "CNPJ não confere com o certificado" };
    await a.pg.reload(); await a.id("pedido-recusado").waitFor();
    ok(/CNPJ não confere/.test(await a.id("pedido-recusado").innerText()) && await a.id("pedir-enviar").isEnabled(), "recusado: mostra o motivo e pode pedir de novo", await a.id("cartao-pedir-nota-real").innerText());
    await a.id("pedir-nfce").click();
    ok(/CSC/.test(await falta.innerText()) && await a.id("pedir-enviar").isDisabled(), "NFC-e sem CSC: trava");
    await a.id("pedir-nfce").click(); await a.id("cartao-pedir-nota-real").scrollIntoViewIfNeeded(); await fim(a, "recusado", "4-recusado");
    await a.id("pedir-enviar").click(); await a.id("pedido-analise").waitFor();
    ok(JSON.stringify(a.ultima("fiscal-producao-pedir")) === '{"tipos":["nfse"]}', "pedido enviado só com o marcado", a.ultima("fiscal-producao-pedir"));
    await a.id("pedido-analise").scrollIntoViewIfNeeded(); await fim(a, "em análise", "5-analise");
    await a.ctx.close();
  };
  const recusaServidor = async () => {
    const a = await tela("dono com fiscal", largura, {
      config: CONFIG,
      rpcs: { fiscal_meu_painel: [{ ...PAINEL, ...COM_TERMOS, testes: ["nfse"] }], fiscal_meu_aceite_termos: [ACEITE], fiscal_csc_configurado: false },
      funcoes: { "fiscal-producao-pedir": { __status: 400, corpo: { error: "Falta concluir a configuração antes de pedir a nota real.", faltando: ["Inscrição municipal"] } } },
    });
    await ir(a, "/configuracoes?aba=fiscal&secao=ativacao"); await a.id("pedir-enviar").click(); await a.id("pedir-erro").waitFor();
    ok(/Inscrição municipal/.test(await a.id("pedir-erro").innerText()), "recusa do servidor: mostra o que falta");
    await a.ctx.close();
  };
  const consulta = async () => {
    const a = await tela("dono", largura, {
      config: { ...CONFIG, ambiente: "producao" },
      rpcs: { fiscal_meu_painel: [{ ...SEM, plano_motivo: "vencido", empresa_real: "ativa", tem_nota_real: true }], fiscal_meu_aceite_termos: [ACEITE], fiscal_minha_producao: [{ situacao: "liberada_admin", estado: "ativa", certificado_status: "valido", certificado_validade: "2030-01-01", ativada_em: null }] },
    });
    await ir(a, "/configuracoes?aba=fiscal&secao=empresa"); const c = a.id("fiscal-so-consulta"); await c.waitFor();
    ok(/consultar, baixar ou cancelar/.test(await c.innerText()) && await a.id("fiscal-ver-planos").isVisible(), "consulta: explica e oferece os planos");
    await fim(a, "só consulta", "6-consulta");
    await a.id("consulta-trocar-certificado").click(); await a.id("passo-producao").waitFor();
    ok(await a.id("passo-producao").getAttribute("data-etapa") === "renovar", "consulta: troca o certificado", await a.id("passo-producao").getAttribute("data-etapa"));
    await a.ctx.close();
  };
  const osConsulta = async () => {
    const nota = (x) => ({ id: "n1", origem: "os", origem_id: "os-1", tipo: "nfse", ambiente: "producao", status: "autorizada", tentativa: 1, numero: "7", motivo_erro: null, incerto: false, xml_url: "u/n.xml", pdf_url: "u/n.pdf", created_at: "2027-01-05T12:00:00Z", motivo_cancelamento: null, cancelada_em: null, ...x });
    for (const [nome, n, deve] of [["autorizada", nota(), true], ["rejeitada", nota({ status: "rejeitada", motivo_erro: "Falhou" }), true], ["de teste", nota({ ambiente: "homologacao" }), false], ["nenhuma", null, false]]) {
      const a = await tela("dono", largura, {
        config: { ...CONFIG, ambiente: "producao" }, tabelas: { notas_fiscais: n ? [n] : [], ordens_servico: [{ id: "os-1", numero_os: "77", avarias: { servicos_realizados: [{ id: "s", nome: "Troca", preco: 100 }] }, cliente: null }] },
        rpcs: { fiscal_meu_painel: [{ ...SEM, plano_motivo: "vencido", tem_nota_real: true, empresa_real: "ativa" }], fiscal_minha_producao: [{ situacao: "liberada_admin", estado: "ativa", certificado_status: "valido", certificado_validade: "2030-01-01", ativada_em: null }] },
      });
      await ir(a, "/dev/produtos-producao.html?tela=os", DEV);
      if (!deve) { ok(await a.id("nfse-os").count() === 0, `OS só consulta, nota ${nome}: nada aparece`); await a.ctx.close(); continue; }
      await a.id("nfse-os").waitFor();
      ok(await a.id("nfse-os-so-consulta").isVisible() && await a.id("nfse-os-emitir").count() === 0, `OS só consulta, ${nome}: sem Emitir nem Tentar de novo`);
      if (nome === "autorizada") {
        ok(await a.id("nfse-os-cancelar").isVisible() && await a.pg.getByRole("button", { name: /PDF/ }).isVisible(), "OS só consulta: cancelar e baixar continuam");
        await fim(a, "OS só consulta", "7-os-consulta");
      }
      await a.ctx.close();
    }
  };
  const vendaConsulta = async () => {
    const a = await tela("dono", largura, {
      config: { ...CONFIG, ambiente: "producao" },
      tabelas: {
        notas_fiscais: [{ id: "n2", origem: "venda", origem_id: "g-1", tipo: "nfce", ambiente: "producao", status: "autorizada", tentativa: 1, numero: "9", motivo_erro: null, incerto: false, xml_url: "u/n.xml", pdf_url: "u/n.pdf", created_at: "2027-01-05T12:00:00Z", motivo_cancelamento: null, cancelada_em: null }],
        vendas: [{ id: "v1", user_id: "00000000-0000-4000-8000-0000000000aa", tipo: "produto", produto_id: "p1", quantidade: 1, total: 40, custo_unitario: 5, grupo_venda: "g-1", numero_venda: "1", forma_pagamento: "pix", recebido: true, cancelada: false, deleted_at: null, empresa_id: null, observacoes: "Película 3D", data: new Date().toISOString(), clientes: null, produtos: { nome: "Película 3D" } }],
      },
      rpcs: { fiscal_meu_painel: [{ ...SEM, plano_motivo: "vencido", tem_nota_real: true, empresa_real: "ativa" }] },
    });
    await ir(a, "/dev/pdv-nota.html?tela=vendas", VENDAS);
    const linha = a.pg.locator(largura < 768 ? "article" : "tr").filter({ has: a.pg.locator('[data-selo="autorizada"]') }).first();
    if (largura < 768) await linha.getByRole("button", { name: /Nota fiscal/ }).click();
    else { await linha.getByTitle(/Mais ações/).click(); await a.id("venda-acao-nota").last().click(); }
    await a.id("venda-nota-dialogo").waitFor(); await assentar(a.pg);
    ok(await a.id("nota-produtos-so-consulta").isVisible() && await a.id("nota-produtos-emitir").count() === 0 && await a.id("nota-produtos-cancelar").isVisible(), "Vendas só consulta: abre, cancela e não emite");
    await fim(a, "Vendas só consulta", "11-venda-consulta");
    await a.ctx.close();
  };
  const pdvLimite = async () => {
    for (const [usadas, ambiente, deve] of [[100, "producao", "limite"], [85, "producao", "atencao"], [10, "producao", null]]) {
      const a = await tela("dono com fiscal", largura, {
        config: { ...CONFIG, ambiente },
        rpcs: { fiscal_meu_painel: [{ ...PAINEL, empresa_real: "ativa" }], fiscal_meu_aceite_termos: [ACEITE], fiscal_meu_uso_v2: [{ usadas, limite: 100, mes: "2027-01-01", sem_limite: false }],
          fiscal_minha_producao: [{ situacao: "liberada_admin", estado: "ativa", certificado_status: "valido", certificado_validade: "2030-01-01", ativada_em: null }],
          fiscal_minha_producao_produtos: [{ decisao: "liberada", csc_salvo: true, csc_enviado: true, nfce_serie: "1", nfce_proximo: 1, nfe_serie: "1", nfe_proximo: 1 }] },
      });
      await ir(a, "/pdv");
      const txt = deve ? await a.id(`aviso-uso-notas-${deve}`).innerText().catch(() => "não apareceu") : "";
      ok(deve ? /dia 1º/.test(txt) && !/Ultra/.test(txt) : await a.pg.getByTestId(/^aviso-uso-notas/).count() === 0, `PDV com ${usadas}/100: ${deve ?? "sem aviso"}`, txt);
      if (deve === "limite") await fim(a, "PDV no limite", "8-pdv-limite");
      await a.ctx.close();
    }
  };
  const admin = async () => {
    const pedido = (x) => ({ id: "ped-1", user_id: "u1", nome_loja: "Loja Um", cnpj: "11222333000181", cnpj_mudou: false, tipos: ["nfse", "nfce"], status: "pendente", solicitado_em: "2027-01-06T12:00:00Z", decidido_em: null, motivo: null, aprovado_servico: null, aprovado_produtos: null, com_acesso: true, plano: "profissional", testes: ["nfse"], certificado_validade: "2030-01-01", servico_liberado: false, produtos_liberados: false, ...x });
    const grava = Object.fromEntries(["decidir_pedido", "definir_acesso_por_plano", "definir_limite_plano", "bloquear_loja", "definir_capacidade"].map((n) => [`fiscal_admin_${n}`, true]));
    const a = await tela("admin", largura, { rpcs: {
      ...grava,
      fiscal_admin_pedidos: [pedido(), pedido({ id: "ped-2", user_id: "u2", nome_loja: "Loja Dois", cnpj_mudou: true, plano: "ultra" }), pedido({ id: "ped-3", user_id: "u3", nome_loja: "Loja Três", status: "recusado", decidido_em: "2027-01-05T12:00:00Z", motivo: "CNPJ errado" })],
      fiscal_admin_planos: [{ acesso_por_plano: false, limite_profissional: 100, limite_ultra: null, lojas_profissional: 12, lojas_ultra: 40, bloqueadas: ["u1"] }],
      fiscal_admin_capacidade: [{ teto_homologacao: 30, externas_homologacao: 1, usadas_homologacao: 6, franquia: 1000, notas_mes: 12 }],
      fiscal_admin_estado_v2: [{ ligada: false, limite_padrao: 50, sem_limite_padrao: false, alterado_em: "2027-01-01T12:00:00Z", alterado_por_email: null }],
      fiscal_admin_lojas_v2: ["u1", "u4"].map((user_id, i) => ({ user_id, nome_loja: ["Loja Um", "Loja Quatro"][i], liberada: true, limite_efetivo: 50, limite_notas_mes: null, observacao: null, sem_limite: false, sem_limite_efetivo: false, usadas_mes: 0, alterado_em: "2027-01-01T12:00:00Z" })),
      fiscal_admin_uso_mes_v2: [], fiscal_admin_historico_v2: [], fiscal_admin_producao_lojas_v2: [], fiscal_admin_produtos_producao: [],
      fiscal_admin_producao_estado: [{ automatica: false, externas: 1, incertas: 0, livres: 10, lojas_pela_automatica: 0, teto: 12, usadas: 2 }],
    } });
    await ir(a, "/admin/fiscal-liberacao");
    const fila = a.id("linha-pedido"); await fila.first().waitFor();
    ok(await fila.count() === 2 && await a.id("fila-quantidade").innerText() === "2", "fila: 2 pendentes");
    ok(/Sem nota de teste autorizada: NFC-e/.test(await fila.nth(0).innerText()) && /11\.222\.333/.test(await fila.nth(0).innerText()), "pedido: CNPJ e aviso do que não testou");
    ok(/CNPJ da loja mudou/.test(await fila.nth(1).innerText()) && await fila.nth(1).getByRole("button", { name: "Aprovar" }).isDisabled(), "CNPJ mudou: não aprova");
    ok(await a.id("aviso-vagas-plano").isVisible(), "40 lojas Ultra para 24 vagas: avisa");
    await fim(a, "painel do admin", "9-admin");
    await fila.nth(0).getByRole("button", { name: "Aprovar" }).click();
    await a.id("aprovar-servico").click();
    ok(await a.id("confirmar-aprovar").isDisabled(), "produtos sem serviço: não deixa");
    await a.id("aprovar-servico").click(); await a.id("aprovar-produtos").click(); await fim(a, "aprovar", "10-aprovar");
    await a.id("confirmar-aprovar").click(); await assentar(a.pg);
    ok(JSON.stringify(a.ultima("fiscal_admin_decidir_pedido")) === '{"p_pedido_id":"ped-1","p_servico":true,"p_produtos":false,"p_motivo":null}', "aprova só o serviço", a.ultima("fiscal_admin_decidir_pedido"));
    await fila.nth(1).getByRole("button", { name: "Recusar" }).click(); await a.pg.getByLabel("Motivo (opcional)").fill("CNPJ mudou"); await a.id("confirmar-recusar").click(); await assentar(a.pg);
    ok(JSON.stringify(a.ultima("fiscal_admin_decidir_pedido")) === '{"p_pedido_id":"ped-2","p_servico":false,"p_produtos":false,"p_motivo":"CNPJ mudou"}', "recusa com o motivo", a.ultima("fiscal_admin_decidir_pedido"));
    await a.pg.getByRole("button", { name: /Ver decididos/ }).click(); ok(/CNPJ errado/.test(await a.id("pedidos-decididos").innerText()), "decididos com o motivo");
    await a.id("chave-plano").click(); const ligar = a.pg.getByRole("alertdialog").getByRole("button", { name: "Ligar" });
    ok(await ligar.isDisabled() && a.ultima("fiscal_admin_definir_acesso_por_plano") === undefined, "ligar o plano exige LIGAR");
    await a.id("confirmar-ligar-plano").fill("LIGAR"); await ligar.click(); await assentar(a.pg);
    ok(a.ultima("fiscal_admin_definir_acesso_por_plano")?.p_ligada === true, "liga");
    ok(await a.pg.locator("#limite-profissional").count() === 0, "sem campo de limite do Profissional");
    await a.pg.locator("#limite-ultra").fill("150"); await a.id("salvar-limite-ultra").click(); await assentar(a.pg);
    ok(JSON.stringify(a.ultima("fiscal_admin_definir_limite_plano")) === '{"p_plano":"ultra","p_limite":150}', "limite do Ultra editável", a.ultima("fiscal_admin_definir_limite_plano"));
    await a.pg.locator("#capacidade-teto").fill("60"); await a.id("salvar-capacidade").click(); await assentar(a.pg);
    ok(JSON.stringify(a.ultima("fiscal_admin_definir_capacidade")) === '{"p_teto_homologacao":60,"p_externas_homologacao":1,"p_franquia":1000}', "capacidade editável", a.ultima("fiscal_admin_definir_capacidade"));
    const b = a.id("bloquear-fiscal"); ok(await b.nth(0).innerText() === "Desbloquear fiscal" && await b.nth(1).innerText() === "Bloquear fiscal", "botão certo por loja", await b.allInnerTexts());
    await b.nth(1).click(); await a.id("confirmar-bloquear").click(); await assentar(a.pg);
    ok(JSON.stringify(a.ultima("fiscal_admin_bloquear_loja")) === '{"p_user_id":"u4","p_bloqueada":true}', "bloqueia", a.ultima("fiscal_admin_bloquear_loja"));
    ok(await a.pg.getByRole("switch", { name: "Produção automática" }).count() === 0, "a produção automática sumiu");
    await a.ctx.close();
  };

  const partes = { dashboard, passos, nadaNovo, plano, pedir, recusaServidor, consulta, osConsulta, vendaConsulta, pdvLimite, admin };
  const fila = Object.entries(partes).filter(([n]) => !process.env.SO || process.env.SO.split(",").includes(n));
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (fila.length) { const [n, f] = fila.shift(); await f().catch((e) => ok(false, `${n} parou: ${e.message.split("\n").slice(0, 3).join(" ")}`)); }
  }));
  console.log(linhas.join("\n"));
}
await Promise.all((process.env.LARGURAS ?? "1280,375").split(",").map((l) => cenario(Number(l))));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok, capturas em ${SAIDA}`); process.exit(falhas ? 1 : 0);
