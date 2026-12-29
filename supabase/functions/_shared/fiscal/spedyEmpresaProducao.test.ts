// deno test --allow-read supabase/functions/_shared/fiscal/spedyEmpresaProducao.test.ts
// Adaptadores separados: sandbox (criarSpedy) x produção (criarSpedyEmpresaProducao),
// e o ponto único da chave do certificado. Sem rede; valores FALSOS.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { CHAVE_DO_CERTIFICADO, chaveParaCertificado } from "./chaveCertificado.ts";
import { type DadosEmpresa, ErroProvedor } from "./provedor.ts";
import { criarSpedy, SPEDY_PRODUCAO_URL, SPEDY_SANDBOX_URL } from "./spedy.ts";
import { criarSpedyEmpresaProducao } from "./spedyEmpresaProducao.ts";
import { configurarNfseProducao, validarNumeracao } from "./configurarNfseProducao.ts";

const TITULAR = "titular-falsa";
const EMPRESA = "empresa-falsa";
const DADOS: DadosEmpresa = {
  nomeFantasia: "Loja Teste", razaoSocial: "Loja Teste Ltda", cnpj: "11222333000181", regime: "simples_nacional",
  endereco: { codigoIbge: "3503307" },
};

function rede(status = 200) {
  const chamadas: { metodo?: string; url: string; chave: string | null }[] = [];
  const fn = ((url: string, init?: RequestInit) => {
    chamadas.push({ metodo: init?.method, url, chave: new Headers(init?.headers).get("X-Api-Key") });
    const corpo = init?.method === "GET" ? [] : { id: "emp-1", apiCredentials: { apiKey: "k-falsa" } };
    return Promise.resolve(new Response(JSON.stringify(corpo), { status }));
  }) as typeof fetch;
  return { fn, chamadas };
}

Deno.test("produção: criar (titular), enviar e ler certificado sempre em api.spedy; nunca no sandbox", async () => {
  const r = rede();
  const p = criarSpedyEmpresaProducao({ fetch: r.fn, chaveTitular: TITULAR });
  await p.criarEmpresa(DADOS);
  await p.enviarCertificado("emp-1", EMPRESA, { nome: "c.pfx", bytes: new Uint8Array([1]) }, "senha-falsa");
  await p.lerEmpresa("emp-1", EMPRESA);
  const cert = CHAVE_DO_CERTIFICADO === "titular" ? TITULAR : EMPRESA;
  assertEquals(r.chamadas, [
    { metodo: "POST", url: `${SPEDY_PRODUCAO_URL}/companies`, chave: TITULAR },
    { metodo: "POST", url: `${SPEDY_PRODUCAO_URL}/companies/emp-1/certificates`, chave: cert },
    { metodo: "GET", url: `${SPEDY_PRODUCAO_URL}/companies/emp-1/certificates`, chave: cert },
  ]);
  assert(!("atualizarConfiguracoes" in p));
});

Deno.test("sandbox: as mesmas operações ficam no sandbox, com a chave da empresa no certificado (como hoje)", async () => {
  const r = rede();
  const s = criarSpedy({ fetch: r.fn, chaveTitular: TITULAR });
  await s.criarEmpresa(DADOS);
  await s.enviarCertificado("emp-1", EMPRESA, { nome: "c.pfx", bytes: new Uint8Array([1]) }, "senha-falsa");
  assert(r.chamadas.every((c) => c.url.startsWith(SPEDY_SANDBOX_URL)));
  assertEquals(r.chamadas[1].chave, EMPRESA);
});

Deno.test("chave do certificado: ponto único; hoje 'empresa'; a troca para 'titular' só muda a chave", () => {
  assertEquals(CHAVE_DO_CERTIFICADO, "empresa");
  assertEquals(chaveParaCertificado({ empresa: "e", titular: "t" }), "e");
  assertEquals(chaveParaCertificado({ empresa: "e", titular: "t" }, "titular"), "t");
});

Deno.test("produção: 403 vira chave_invalida sem incerteza; sem chave da titular nada é chamado", async () => {
  const r = rede(403);
  const p = criarSpedyEmpresaProducao({ fetch: r.fn, chaveTitular: TITULAR });
  const e = await assertRejects(() => p.enviarCertificado("emp-1", EMPRESA, { nome: "c.pfx", bytes: new Uint8Array([1]) }, "senha-falsa"), ErroProvedor);
  assertEquals([e.motivo, e.resultadoIncerto, e.message.includes("senha-falsa")], ["chave_invalida", false, false]);
  const s = rede();
  await assertRejects(() => criarSpedyEmpresaProducao({ fetch: s.fn, chaveTitular: "" }).criarEmpresa(DADOS), ErroProvedor);
  assertEquals(s.chamadas.length, 0);
});

Deno.test({
  name: "código: só fiscal-producao-ativar usa o adaptador de empresa em produção (Entrega B)",
  ignore: (await Deno.permissions.query({ name: "read" })).state !== "granted",
  fn: async () => {
    const raiz = new URL("../../", import.meta.url);
    for await (const d of Deno.readDir(raiz)) {
      if (!d.isDirectory || d.name === "_shared" || d.name === "fiscal-producao-ativar") continue;
      for await (const f of Deno.readDir(new URL(`${d.name}/`, raiz))) {
        if (!f.name.endsWith(".ts") || f.name.endsWith(".test.ts")) continue;
        const fonte = await Deno.readTextFile(new URL(`${d.name}/${f.name}`, raiz));
        assert(!/spedyEmpresaProducao|criarClienteEmpresa|configurarNfseProducao/.test(fonte), `${d.name}/${f.name}`);
      }
    }
  },
});

const leitura = (await Deno.permissions.query({ name: "read" })).state === "granted";
async function* fontes(pasta: URL): AsyncGenerator<[string, string]> {
  for await (const e of Deno.readDir(pasta)) {
    if (e.name === "node_modules") continue;
    if (e.isDirectory) yield* fontes(new URL(`${e.name}/`, pasta));
    else if (/\.(ts|tsx)$/.test(e.name) && !e.name.includes(".test.")) yield [new URL(e.name, pasta).pathname, await Deno.readTextFile(new URL(e.name, pasta))];
  }
}

Deno.test({
  name: "código: NENHUMA exclusão de empresa na Spedy; os únicos DELETE fiscais são os cancelamentos de nota",
  ignore: !leitura,
  fn: async () => {
    const achados: string[] = [];
    for (const raiz of ["../../", "../../../../src/"]) {
      for await (const [arquivo, fonte] of fontes(new URL(raiz, import.meta.url))) {
        if (!/spedy/i.test(fonte) || arquivo.includes("/testes/")) continue;
        // Qualquer texto DELETE usado como método HTTP (os comentários ficam de fora).
        for (const linha of fonte.split("\n").filter((x) => /["'`]delete["'`]/i.test(x) && !/^\s*(\/\/|\*)/.test(x))) {
          if (/chamar|method|metodo|fetch/i.test(linha)) achados.push(`${arquivo.split("/").pop()}: ${linha.trim()}`);
        }
      }
    }
    achados.sort();
    assertEquals(achados.length, 2, achados.join("\n"));
    assert(achados[0].startsWith("spedyNfse.ts") && achados[0].includes("/service-invoices/") && !achados[0].includes("companies"), achados[0]);
    // Fiscal 8: ROTA só tem /consumer-invoices e /product-invoices.
    assert(achados[1].startsWith("spedyProdutos.ts") && achados[1].includes("${ROTA[modelo]}/${id(notaId)}") && !achados[1].includes("companies"), achados[1]);
  },
});

Deno.test({
  name: "certificado: os DOIS caminhos da chave (empresa e titular) ativam a loja, trocando só a constante, em uma CÓPIA do código",
  ignore: !leitura || (await Deno.permissions.query({ name: "run" })).state !== "granted" || (await Deno.permissions.query({ name: "write" })).state !== "granted",
  fn: async () => {
    const pasta = await Deno.makeTempDir();
    try {
      const raiz = new URL("../../", import.meta.url).pathname;
      for await (const [arquivo, fonte] of fontes(new URL("../../", import.meta.url))) {
        const alvo = `${pasta}/${arquivo.slice(raiz.length)}`;
        if (!/\/(_shared|fiscal-[a-z-]+)\//.test(alvo)) continue;
        await Deno.mkdir(alvo.slice(0, alvo.lastIndexOf("/")), { recursive: true });
        await Deno.writeTextFile(alvo, fonte);
      }
      const teste = "fiscal-producao-ativar/ativar.test.ts";
      await Deno.copyFile(`${raiz}${teste}`, `${pasta}/${teste}`);
      const chave = `${pasta}/_shared/fiscal/chaveCertificado.ts`;
      const original = await Deno.readTextFile(chave);
      for (const escolha of ["empresa", "titular"]) {
        const trocado = original.replace(/(CHAVE_DO_CERTIFICADO: EscolhaChave = )"\w+"/, `$1"${escolha}"`);
        assert(trocado.includes(`EscolhaChave = "${escolha}";`));
        await Deno.writeTextFile(chave, trocado);
        const r = await new Deno.Command(Deno.execPath(), { args: ["test", "--no-lock", "--no-check", "--allow-all", `${pasta}/${teste}`], env: { NO_COLOR: "1" }, stdout: "piped", stderr: "piped" }).output();
        assert(r.success, `${escolha}: ${new TextDecoder().decode(r.stdout).slice(-600)}`);
      }
    } finally {
      await Deno.remove(pasta, { recursive: true });
    }
  },
});

Deno.test("configurar NFS-e de produção: nunca a titular; sem o id da titular configurado, nada é chamado", async () => {
  for (const [id, titularId] of [["tit", "tit"], ["tit", " tit "], ["", "tit"], ["emp", ""]]) {
    const r = rede();
    await assertRejects(() => configurarNfseProducao({ fetch: r.fn, chaveTitular: TITULAR, titularId }, id, { serie: "1", proximoNumero: 1 }), ErroProvedor);
    assertEquals(r.chamadas.length, 0);
  }
  assertEquals(validarNumeracao(" 007 ", "43"), { serie: "7", proximoNumero: 43 });
  for (const [s, n] of [["0", "1"], ["00000", "1"], ["1", "0"], ["1", "1e3"], ["-1", "1"], [null, "1"], ["1", 5]]) assertEquals(validarNumeracao(s, n), null);
});
