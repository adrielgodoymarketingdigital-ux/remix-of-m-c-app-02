// Dispositivo de Entrada (troca): a tela de verdade (dev/entrada-troca.html) com
// dados fictícios. Rede externa bloqueada; o ViaCEP é respondido aqui com um
// endereço fictício; qualquer escrita no Supabase é falha. Nada é gravado.
//
//   npx vite --port 8241 --strictPort --host 127.0.0.1        (no worktree)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-troca-pdv-tela/tela.playwright.mjs <pasta-capturas> [chromium|webkit|ambos]
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-entrada-troca");
const NAVEGADORES = (process.argv[3] ?? "ambos") === "ambos" ? ["chromium", "webkit"] : [process.argv[3]];
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8241/dev/entrada-troca.html";
mkdirSync(SAIDA, { recursive: true });

const VIACEP_FICTICIO = { cep: "01001-000", logradouro: "Avenida Exemplo", complemento: "", bairro: "Bairro Exemplo", localidade: "Cidade Exemplo", uf: "SP" };

let falhas = 0;
const ok = (c, m, x) => { if (c) console.log("  ✓", m); else { falhas++; console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 500)); } };

async function abrir(navegador, { largura, altura, lugar, tema, lang, mercado }) {
  const movel = largura < 600;
  const ctx = await navegador.newContext({
    viewport: { width: largura, height: altura }, deviceScaleFactor: 2,
    isMobile: movel && navegador._tipo === "chromium", hasTouch: movel, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  });
  const estado = { escritas: [], erros: [], viacep: 0, externos: [] };
  await ctx.route("**/*", async (rota) => {
    const url = new URL(rota.request().url());
    if (["127.0.0.1", "localhost"].includes(url.hostname) || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (url.hostname === "viacep.com.br") {
      estado.viacep++;
      const cep = url.pathname.split("/")[2];
      return rota.fulfill({ status: 200, json: cep === "99999999" ? { erro: true } : VIACEP_FICTICIO });
    }
    if (url.hostname.endsWith(".supabase.co")) {
      if (!["GET", "HEAD"].includes(rota.request().method())) estado.escritas.push(url.pathname);
      return rota.fulfill({ status: 200, json: [] });
    }
    estado.externos.push(url.hostname);
    return rota.abort();
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => estado.erros.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") estado.erros.push(m.text()); });
  const qs = new URLSearchParams({ lugar, ...(tema ? { tema } : {}), ...(lang ? { lang } : {}), ...(mercado ? { mercado } : {}) });
  await page.goto(`${BASE}?${qs}`);
  await page.locator("[role=dialog]").first().waitFor();
  await page.waitForTimeout(400);
  return { ctx, page, estado };
}

const secao = (page) => page.locator("[data-secao=complementares-vendedor]");
const aberta = async (page) => (await secao(page).getAttribute("data-state")) === "open" && (await page.locator("#vendedor-cep").isVisible());
const valor = (page, id) => page.locator(`#${id}`).inputValue();

async function capturar(page, nome, alvo = "#vendedor-nome") {
  await page.locator(alvo).first().evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SAIDA, `${nome}.png`) });
  console.log("  📷", `${nome}.png`);
}

const semRolagemHorizontal = (page) => page.evaluate(() => {
  const dlg = document.querySelector("[role=dialog]");
  const sec = dlg.querySelector("[data-secao=complementares-vendedor]")?.parentElement;
  const lim = dlg.getBoundingClientRect();
  const fora = [...(sec?.querySelectorAll("*") ?? [])].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && (r.right > lim.right + 0.5 || r.left < lim.left - 0.5);
  }).map((e) => e.id || e.tagName);
  return { doc: document.documentElement.scrollWidth <= document.documentElement.clientWidth, dialogo: dlg.scrollWidth <= dlg.clientWidth + 1, fora };
});

/** Texto preenchido cabe inteiro em cada campo da seção aberta (CEP com a lupa, UF...). */
async function semCortes(page) {
  const { conferidos, cortados } = await page.evaluate(() => {
    const campos = [...document.querySelectorAll("[data-secao=complementares-vendedor] ~ * input")].filter((i) => i.type !== "date" && i.value);
    return { conferidos: campos.length, cortados: campos.filter((i) => i.scrollWidth > i.clientWidth + 1).map((i) => `${i.id}: ${i.value}`) };
  });
  ok(conferidos >= 6 && cortados.length === 0, `nenhum valor cortado nos campos da seção (${conferidos} conferidos)`, cortados);
}

async function preencherAparelho(page) {
  await page.fill("#marca", "Marca Teste");
  await page.fill("#modelo", "Modelo Teste");
  await page.fill("#valor-custo", "500");
  await page.fill("#valor-venda", "800");
}

async function main() {
  for (const tipo of NAVEGADORES) {
    const navegador = await pw[tipo].launch();
    navegador._tipo = tipo;
    const telas = tipo === "chromium"
      ? [[390, 844, "celular"], [1280, 800, "desktop"]]
      : [[390, 844, "celular"]];
    const temas = tipo === "chromium" ? ["claro", "escuro"] : ["claro"];
    for (const [largura, altura, nomeTela] of telas) {
      for (const tema of temas) {
        for (const lugar of ["pdv", "cartao"]) {
          const pre = `${tipo}-${nomeTela}-${tema}-${lugar}`;
          console.log(`\n== ${pre}`);
          const { ctx, page, estado } = await abrir(navegador, { largura, altura, lugar, tema: tema === "escuro" ? "escuro" : undefined });

          ok(await secao(page).isVisible(), "botão da seção visível");
          ok(!(await aberta(page)), "seção começa FECHADA");
          ok((await secao(page).innerText()).includes("Endereço e dados pessoais"), "título pt-BR");
          await capturar(page, `${pre}-1-fechada`);

          if (lugar === "pdv") {
            await page.getByRole("button", { name: /Usar o cliente desta venda/ }).click();
            await page.waitForTimeout(300);
            ok(await aberta(page), "\"Usar cliente da venda\" com endereço ABRE a seção");
            const v = {};
            for (const id of ["vendedor-cep", "vendedor-rua", "vendedor-numero", "vendedor-bairro", "vendedor-complemento", "vendedor-cidade", "vendedor-estado", "vendedor-nascimento"]) v[id] = await valor(page, id);
            ok(JSON.stringify(v) === JSON.stringify({
              "vendedor-cep": "13010-000", "vendedor-rua": "Rua das Flores", "vendedor-numero": "120", "vendedor-bairro": "Jardim Exemplo",
              "vendedor-complemento": "Casa 2", "vendedor-cidade": "Campinas", "vendedor-estado": "SP", "vendedor-nascimento": "1988-07-15",
            }), "endereço e nascimento copiados do cliente", v);
            ok(await valor(page, "vendedor-nome") === "Cliente Exemplo Com Endereço", "nome copiado");
            await capturar(page, `${pre}-2-cliente-da-venda`, "[data-secao=complementares-vendedor]");
            await semCortes(page);

            // Cliente sem endereço: copia, mas a seção (já aberta) não é forçada; fecho e escolho de novo.
            await secao(page).click();
            await page.fill("#busca-cliente-troca", "Sem Endereço");
            await page.getByRole("option", { name: /Sem Endereço/ }).or(page.locator("[role=listbox] button").filter({ hasText: "Sem Endereço" })).first().click();
            await page.waitForTimeout(250);
            ok(!(await aberta(page)), "cliente SEM endereço não abre a seção");
          } else {
            await secao(page).click();
            await page.waitForTimeout(250);
            ok(await aberta(page), "clique abre a seção");
            ok(await page.getByRole("button", { name: "Buscar endereço pelo CEP" }).isVisible(), "lupa do CEP visível (Brasil)");
            await page.fill("#vendedor-cep", "01001000");
            ok(await valor(page, "vendedor-cep") === "01001-000", "máscara do CEP");
            await page.locator("#vendedor-cep").blur();
            await page.waitForTimeout(500);
            ok(estado.viacep === 1, "ViaCEP consultado (simulado) ao sair do campo");
            const preenchidos = [await valor(page, "vendedor-rua"), await valor(page, "vendedor-bairro"), await valor(page, "vendedor-cidade"), await valor(page, "vendedor-estado")];
            ok(JSON.stringify(preenchidos) === JSON.stringify(["Avenida Exemplo", "Bairro Exemplo", "Cidade Exemplo", "SP"]), "CEP válido preenche rua/bairro/cidade/UF", preenchidos);
            await page.fill("#vendedor-numero", "1000");
            await page.fill("#vendedor-complemento", "Apto 12");
            await capturar(page, `${pre}-2-cep-preenchido`, "[data-secao=complementares-vendedor]");
            // CEP inexistente: aviso e nada apagado.
            await page.fill("#vendedor-cep", "99999-999");
            await page.getByRole("button", { name: "Buscar endereço pelo CEP" }).click();
            await page.waitForTimeout(500);
            ok(await page.getByText("CEP não encontrado").isVisible(), "CEP inexistente → aviso");
            ok(await valor(page, "vendedor-rua") === "Avenida Exemplo", "CEP inexistente não apaga a rua");
            await page.fill("#vendedor-cep", "01001-000");
            await page.fill("#vendedor-nome", "Pessoa Teste");
            await page.fill("#vendedor-cpf", "111.444.777-35");
          }

          const h = await semRolagemHorizontal(page);
          ok(h.doc && h.dialogo && h.fora.length === 0, "sem rolagem horizontal; seção cabe no diálogo", h);
          // Texto preenchido cabe inteiro no campo (CEP com a lupa, UF, data...).
          if (lugar === "cartao") await semCortes(page);

          // Validações: e-mail inválido abre a seção e foca o campo.
          if (!(await aberta(page))) await secao(page).click();
          await page.waitForTimeout(200);
          await page.fill("#vendedor-email", "email-invalido");
          await page.fill("#vendedor-rg", "12.345.678-9");
          await page.fill("#vendedor-nascimento", "1990-05-20");
          await secao(page).click();
          await page.waitForTimeout(200);
          ok(!(await aberta(page)), "seção fechada antes de confirmar");
          ok((await secao(page).innerText()).includes("Preenchido"), "selo \"Preenchido\" com a seção fechada");
          await preencherAparelho(page);
          await page.getByRole("button", { name: "Usar na venda" }).click();
          await page.waitForTimeout(400);
          ok(await page.getByText("E-mail inválido").first().isVisible(), "e-mail inválido → aviso");
          ok(await aberta(page), "erro de e-mail ABRE a seção");
          ok(await page.evaluate(() => document.activeElement?.id) === "vendedor-email", "foco no e-mail");
          if (lugar === "cartao" && nomeTela === "celular" && tema === "claro") await capturar(page, `${pre}-3-erro-email`, "[data-secao=complementares-vendedor]");

          await page.fill("#vendedor-email", "pessoa@teste.com");
          await page.fill("#vendedor-nascimento", "2027-01-01");
          await page.getByRole("button", { name: "Usar na venda" }).click();
          await page.waitForTimeout(400);
          ok(await page.getByText("Data de nascimento inválida").first().isVisible(), "nascimento no futuro → aviso");
          await page.fill("#vendedor-nascimento", "1990-05-20");
          await page.getByRole("button", { name: "Usar na venda" }).click();
          await page.waitForTimeout(400);
          const txt = await page.locator("[data-resultado]").textContent();
          const r = JSON.parse(txt);
          const esperado = lugar === "pdv"
            // 2º cliente escolhido não tem endereço: o endereço copiado do 1º é trocado pelo dele (vazio).
            ? { nome: "Cliente Exemplo Sem Endereço", cpf: "987.654.321-00", telefone: "(11) 90000-0002", endereco: null, cidade: null, estado: null, cep: null, dataNascimento: "1990-05-20", rg: "12.345.678-9", email: "pessoa@teste.com" }
            : { nome: "Pessoa Teste", cpf: "111.444.777-35", telefone: null, endereco: "Avenida Exemplo, 1000, Bairro Exemplo, Apto 12", cidade: "Cidade Exemplo", estado: "SP", cep: "01001-000", dataNascimento: "1990-05-20", rg: "12.345.678-9", email: "pessoa@teste.com" };
          ok(JSON.stringify(r.vendedor) === JSON.stringify(esperado), "\"Usar na venda\" entrega o vendedor completo ao PDV", r.vendedor);
          if (tipo === "chromium" && nomeTela === "celular" && tema === "claro") writeFileSync(path.join(SAIDA, `resultado-${lugar}.json`), txt);
          ok(estado.escritas.length === 0, "nenhuma escrita no Supabase", estado.escritas);
          // "Erro ao buscar CEP" é o console.error do próprio buscarCEP (lib antiga) no CEP inexistente testado acima.
          ok(estado.erros.filter((e) => !/Download the React DevTools|favicon|Erro ao buscar CEP/.test(e)).length === 0, "sem erro no console", estado.erros);
          await ctx.close();
        }
      }
    }

    // Espanhol: ?lang=es (mercado Brasil) e mercado ES_LATAM → sem lupa, CEP livre.
    for (const [rotulo, opcoes] of [["lang-es", { lang: "es" }], ["mercado-es-latam", { mercado: "ES_LATAM" }]]) {
      for (const [largura, altura, nomeTela] of tipo === "chromium" ? [[390, 844, "celular"], [1280, 800, "desktop"]] : [[390, 844, "celular"]]) {
        const pre = `${tipo}-${nomeTela}-${rotulo}`;
        console.log(`\n== ${pre}`);
        const { ctx, page, estado } = await abrir(navegador, { largura, altura, lugar: "cartao", ...opcoes });
        ok((await secao(page).innerText()).includes("Dirección y datos personales"), "título em espanhol");
        await secao(page).click();
        await page.waitForTimeout(250);
        ok(await page.locator("#vendedor-cep").isVisible(), "campo de código postal visível");
        ok(await page.locator("#vendedor-cep").locator("xpath=following-sibling::button").count() === 0, "SEM a lupa do CEP");
        await page.fill("#vendedor-cep", "C1043AAX");
        ok(await valor(page, "vendedor-cep") === "C1043AAX", "código postal livre (sem máscara)");
        await page.locator("#vendedor-cep").blur();
        await page.waitForTimeout(300);
        ok(estado.viacep === 0, "não consulta o ViaCEP");
        await page.fill("#vendedor-estado", "Jalisco");
        ok(await valor(page, "vendedor-estado") === "Jalisco", "estado/provincia livre (sem limite de 2 letras)");
        const h = await semRolagemHorizontal(page);
        ok(h.doc && h.dialogo && h.fora.length === 0, "sem rolagem horizontal", h);
        await capturar(page, `${pre}-secao`, "[data-secao=complementares-vendedor]");
        await ctx.close();
      }
    }
    await navegador.close();
  }
  console.log(falhas ? `\n✗ ${falhas} falha(s)` : "\n✓ tudo certo");
  process.exit(falhas ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
