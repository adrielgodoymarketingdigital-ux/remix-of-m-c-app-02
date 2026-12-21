// deno test supabase/functions/fiscal-certificado-enviar/
// Envio do certificado A1 com token, banco e emissor simulados. Arquivo e senha
// são FALSOS e servem também de marcador: não podem aparecer em log nem no banco.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { erroProvedor } from "../_shared/fiscal/spedy.ts";
import type { ArquivoCertificado } from "../_shared/fiscal/provedor.ts";
import {
  CHAVE_EMPRESA_FALSA,
  CHAVE_TITULAR_FALSA,
  CONFIG_ID,
  configMatriz,
  type Linha,
  montarDeps,
  provedorFake,
  segredoCifrado,
  TITULAR_ID_FALSO,
} from "../_shared/testes/fiscalFake.ts";
import { MARCADOR_TITULAR, MSG } from "../_shared/fiscal/acesso.ts";
import { criarHandler, LIMITE_ARQUIVO_BYTES, MSG_CERT } from "./enviarCertificado.ts";

const SENHA = "senha-falsa-de-teste-123";
const CONTEUDO = "CONTEUDO-PFX-FALSO-NAO-E-CERTIFICADO";

async function tabelasConectadas(cfg: Linha = {}): Promise<Record<string, Linha[]>> {
  return {
    fiscal_config: [configMatriz({ spedy_company_id: "emp-falsa-1", certificado_status: "nao_enviado", ...cfg })],
    fiscal_segredos: [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: await segredoCifrado() }],
  };
}

function montar(tabelas: Record<string, Linha[]>, roteiro: Parameters<typeof provedorFake>[0] = {}, extra = {}) {
  const p = provedorFake(roteiro);
  const { deps, logs } = montarDeps(tabelas, p.provedor, extra);
  return { handler: criarHandler(deps), chamadas: p.chamadas, logs };
}

function pedido(token: string | undefined, campos: { arquivo?: Blob | string; nome?: string; senha?: string } = {}) {
  const form = new FormData();
  const arquivo = campos.arquivo ?? new Blob([new TextEncoder().encode(CONTEUDO)]);
  if (typeof arquivo === "string") form.append("certificado", arquivo);
  else form.append("certificado", arquivo, campos.nome ?? "loja.pfx");
  if (campos.senha !== "") form.append("senha", campos.senha ?? SENHA);
  return new Request("http://local/fiscal-certificado-enviar", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
}

/** Prova de que arquivo e senha não vazaram: logs do fluxo, console e tudo que ficou no banco. */
function semVazamento(logs: string[], console_: string[], tabelas: Record<string, Linha[]>) {
  const tudo = [...logs, ...console_, JSON.stringify(tabelas)].join("\n");
  for (const marcador of [SENHA, CONTEUDO, btoa(CONTEUDO), CHAVE_EMPRESA_FALSA]) {
    assert(!tudo.includes(marcador), `vazou: ${marcador.slice(0, 8)}...`);
  }
}

/** Captura console.* durante o teste. */
function espiarConsole() {
  const linhas: string[] = [];
  const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(orig) as (keyof typeof orig)[]) {
    console[k] = (...a: unknown[]) => linhas.push(a.map(String).join(" "));
  }
  return { linhas, restaurar: () => Object.assign(console, orig) };
}

Deno.test("sem token, token inválido e não admin: 401/403 sem chamar o emissor", async () => {
  const { handler, chamadas } = montar(await tabelasConectadas());
  assertEquals((await handler(pedido(undefined))).status, 401);
  assertEquals((await handler(pedido("token-que-nao-vale"))).status, 401);
  assertEquals((await handler(pedido("token-lojista"))).status, 403);
  assertEquals(chamadas.length, 0);
});

Deno.test("produção: recusado com o aviso de configuração manual, sem chamar o emissor", async () => {
  const tabelas = await tabelasConectadas({ ambiente: "producao" });
  const { handler, chamadas } = montar(tabelas);
  const r = await handler(pedido("token-admin"));
  const corpo = await r.json();
  assertEquals([r.status, corpo.error, corpo.motivo], [403, MSG.configuracaoManualProducao, "producao_manual"]);
  assertEquals(corpo.error, "Em produção, o certificado e a empresa são configurados à mão. Fale com o suporte.");
  assertEquals(chamadas.length, 0);
  assertEquals(tabelas.fiscal_config[0].ambiente, "producao");
  // Ambiente desconhecido continua com a mensagem de "só homologação".
  const outro = montar(await tabelasConectadas({ ambiente: "teste" }));
  const r2 = await outro.handler(pedido("token-admin"));
  assertEquals(r2.status, 403);
  assert((await r2.json()).error.includes("homologação"));
  assertEquals(outro.chamadas.length, 0);
});

Deno.test("ainda não conectada: 409 pedindo para conectar", async () => {
  const { handler } = montar({ fiscal_config: [configMatriz()], fiscal_segredos: [] });
  assertEquals((await handler(pedido("token-admin"))).status, 409);
});

Deno.test("caminho feliz: repassa com a chave DA EMPRESA e grava só validade e status; nada vaza", async () => {
  const espiao = espiarConsole();
  try {
    const tabelas = await tabelasConectadas();
    const antes = Object.keys(tabelas.fiscal_config[0]).sort();
    const { handler, chamadas, logs } = montar(tabelas);
    const r = await handler(pedido("token-admin"));
    assertEquals(r.status, 200);
    const corpo = await r.json();
    assertEquals([corpo.config.certificado_validade, corpo.config.certificado_status], ["2027-03-09", "valido"]);

    const [id, chave, arq, senha] = chamadas[0].args as [string, string, ArquivoCertificado, string];
    assertEquals([id, chave, senha], ["emp-falsa-1", CHAVE_EMPRESA_FALSA, SENHA]);
    assertEquals(new TextDecoder().decode(arq.bytes), CONTEUDO);
    assertEquals(chamadas[1].metodo, "lerEmpresa");

    assertEquals(tabelas.fiscal_config[0].certificado_validade, "2027-03-09");
    assertEquals(tabelas.fiscal_config[0].certificado_status, "valido");
    assertEquals(Object.keys(tabelas.fiscal_config[0]).sort(), antes); // nenhuma coluna nova
    assertEquals(Object.keys(tabelas).sort(), ["fiscal_config", "fiscal_segredos"]); // nada gravado em outra tabela
    semVazamento(logs, espiao.linhas, tabelas);
  } finally {
    espiao.restaurar();
  }
});

Deno.test("senha errada, vencido, CNPJ diferente e arquivo inválido: mensagens amigáveis, nada gravado, nada vaza", async () => {
  const casos: [ReturnType<typeof erroProvedor>, string][] = [
    [erroProvedor("senha_certificado", false, 400), "senha do certificado está errada"],
    [erroProvedor("certificado_vencido", false, 400), "vencido"],
    [erroProvedor("certificado_outro_cnpj", false, 400), "outro CNPJ"],
    [erroProvedor("certificado_invalido", false, 400), "A1 válido"],
  ];
  for (const [erro, trecho] of casos) {
    const espiao = espiarConsole();
    try {
      const tabelas = await tabelasConectadas();
      const { handler, chamadas, logs } = montar(tabelas, { certificado: erro });
      const r = await handler(pedido("token-admin"));
      assertEquals(r.status, 400, erro.motivo);
      const corpo = await r.json();
      assert(corpo.error.includes(trecho), corpo.error);
      assertEquals(corpo.motivo, erro.motivo);
      assertEquals(chamadas.length, 1); // não lê estado depois de recusado
      assertEquals(tabelas.fiscal_config[0].certificado_status, "nao_enviado");
      semVazamento(logs, espiao.linhas, tabelas);
    } finally {
      espiao.restaurar();
    }
  }
});

Deno.test("certificado já cadastrado no emissor: não é erro, segue e lê o estado", async () => {
  const tabelas = await tabelasConectadas();
  const { handler } = montar(tabelas, { certificado: erroProvedor("certificado_ja_cadastrado", false, 400) });
  assertEquals((await handler(pedido("token-admin"))).status, 200);
  assertEquals(tabelas.fiscal_config[0].certificado_status, "valido");
});

Deno.test("estado lido como vencido grava status vencido", async () => {
  const tabelas = await tabelasConectadas();
  const { handler } = montar(tabelas, { ler: { certificado: { validade: "2026-12-01", ativo: true, documentoTitular: null } } });
  assertEquals((await handler(pedido("token-admin"))).status, 200);
  assertEquals([tabelas.fiscal_config[0].certificado_validade, tabelas.fiscal_config[0].certificado_status], ["2026-12-01", "vencido"]);
});

Deno.test("arquivo grande demais: 413 antes de chamar o emissor (pelo arquivo e pelo corpo)", async () => {
  const { handler, chamadas } = montar(await tabelasConectadas());
  const grande = new Blob([new Uint8Array(LIMITE_ARQUIVO_BYTES + 1)]);
  const r = await handler(pedido("token-admin", { arquivo: grande }));
  assertEquals([r.status, (await r.json()).error], [413, MSG_CERT.grandeDemais]);
  const enorme = new Blob([new Uint8Array(LIMITE_ARQUIVO_BYTES * 3)]);
  assertEquals((await handler(pedido("token-admin", { arquivo: enorme }))).status, 413);
  assertEquals(chamadas.length, 0);
});

Deno.test("extensão, arquivo ausente e senha ausente: 400 sem chamar o emissor", async () => {
  const { handler, chamadas } = montar(await tabelasConectadas());
  assertEquals((await handler(pedido("token-admin", { nome: "foto.jpg" }))).status, 400);
  assertEquals((await handler(pedido("token-admin", { arquivo: "texto" }))).status, 400);
  assertEquals((await handler(pedido("token-admin", { senha: "" }))).status, 400);
  const json = new Request("http://local/x", { method: "POST", headers: { Authorization: "Bearer token-admin", "Content-Type": "application/json" }, body: "{}" });
  assertEquals((await handler(json)).status, 400);
  assertEquals(chamadas.length, 0);
});

Deno.test("emissor fora do ar: 502 sem gravar nada", async () => {
  const tabelas = await tabelasConectadas();
  const { handler } = montar(tabelas, { certificado: erroProvedor("indisponivel", true, 503) });
  assertEquals((await handler(pedido("token-admin"))).status, 502);
  assertEquals(tabelas.fiscal_config[0].certificado_status, "nao_enviado");
});

Deno.test("chave guardada adulterada ou chave mestra errada: 500 de intervenção sem chamar o emissor", async () => {
  const tabelas = await tabelasConectadas();
  tabelas.fiscal_segredos[0].api_key_cifrada = String(tabelas.fiscal_segredos[0].api_key_cifrada).slice(0, -4) + "AAA=";
  const { handler, chamadas } = montar(tabelas);
  assertEquals((await handler(pedido("token-admin"))).status, 500);
  assertEquals(chamadas.length, 0);
});

// Modo titular: marcador "titular:v1" -> a chave vem do secret da titular, nunca do banco.
const tabelasTitular = (cfg: Linha = {}): Record<string, Linha[]> => ({
  fiscal_config: [configMatriz({ spedy_company_id: TITULAR_ID_FALSO, certificado_status: "nao_enviado", ...cfg })],
  fiscal_segredos: [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR }],
});

Deno.test("titular: marcador faz o certificado ir com a chave do secret da titular; nada vaza", async () => {
  const espiao = espiarConsole();
  try {
    const tabelas = tabelasTitular();
    const { handler, chamadas, logs } = montar(tabelas, {}, { chaveMestra: () => Promise.reject(new Error("não deveria precisar da chave mestra")) });
    const r = await handler(pedido("token-admin"));
    assertEquals(r.status, 200);
    assert(!(await r.text()).includes(CHAVE_TITULAR_FALSA));
    const [id, chave] = chamadas[0].args as [string, string];
    assertEquals([chamadas[0].metodo, id, chave], ["enviarCertificado", TITULAR_ID_FALSO, CHAVE_TITULAR_FALSA]);
    assertEquals(chamadas[1].args, [TITULAR_ID_FALSO, CHAVE_TITULAR_FALSA]);
    assertEquals(tabelas.fiscal_config[0].certificado_status, "valido");
    assertEquals(tabelas.fiscal_segredos[0].api_key_cifrada, MARCADOR_TITULAR);
    semVazamento([...logs], espiao.linhas, tabelas);
    assert(![...logs, ...espiao.linhas, JSON.stringify(tabelas)].join("\n").includes(CHAVE_TITULAR_FALSA));
  } finally {
    espiao.restaurar();
  }
});

Deno.test("titular: marcador com spedy_company_id diferente do secret -> 409, emissor não chamado", async () => {
  const { handler, chamadas, logs } = montar(tabelasTitular({ spedy_company_id: "emp-de-outro-lojista" }));
  const r = await handler(pedido("token-admin"));
  assertEquals([r.status, (await r.json()).error], [409, MSG.titularInconsistente]);
  assertEquals(chamadas.length, 0);
  assert(logs.some((l) => l.includes("INTERVENCAO")));
});

Deno.test("titular: secret da titular (id ou chave) ausente -> 500, emissor não chamado", async () => {
  for (const extra of [{ titularId: () => "" }, { chaveTitular: () => "" }]) {
    const { handler, chamadas } = montar(tabelasTitular(), {}, extra);
    const r = await handler(pedido("token-admin"));
    assertEquals([r.status, (await r.json()).error], [500, MSG.titularNaoConfigurada]);
    assertEquals(chamadas.length, 0);
  }
});

Deno.test("titular: não admin continua 403 mesmo com o marcador", async () => {
  const { handler, chamadas } = montar(tabelasTitular());
  assertEquals((await handler(pedido("token-lojista"))).status, 403);
  assertEquals(chamadas.length, 0);
});
