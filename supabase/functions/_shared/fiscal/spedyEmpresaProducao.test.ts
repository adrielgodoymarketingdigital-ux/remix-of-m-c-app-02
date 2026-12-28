// deno test --allow-read supabase/functions/_shared/fiscal/spedyEmpresaProducao.test.ts
// Adaptadores separados: sandbox (criarSpedy) x produção (criarSpedyEmpresaProducao),
// e o ponto único da chave do certificado. Sem rede; valores FALSOS.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { CHAVE_DO_CERTIFICADO, chaveParaCertificado } from "./chaveCertificado.ts";
import { type DadosEmpresa, ErroProvedor } from "./provedor.ts";
import { criarSpedy, SPEDY_PRODUCAO_URL, SPEDY_SANDBOX_URL } from "./spedy.ts";
import { criarSpedyEmpresaProducao } from "./spedyEmpresaProducao.ts";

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
  name: "código: nenhuma função importa o adaptador de empresa em produção (Entrega A)",
  ignore: (await Deno.permissions.query({ name: "read" })).state !== "granted",
  fn: async () => {
    const raiz = new URL("../../", import.meta.url);
    for await (const d of Deno.readDir(raiz)) {
      if (!d.isDirectory || !d.name.startsWith("fiscal-")) continue;
      for await (const f of Deno.readDir(new URL(`${d.name}/`, raiz))) {
        if (!f.name.endsWith(".ts") || f.name.endsWith(".test.ts")) continue;
        const fonte = await Deno.readTextFile(new URL(`${d.name}/${f.name}`, raiz));
        assert(!fonte.includes("spedyEmpresaProducao") && !fonte.includes("criarClienteEmpresa"), `${d.name}/${f.name}`);
      }
    }
  },
});
