// Tela Configurações em abas: cada seção abre pela URL e pelo clique, no celular (375px) e no
// computador, em pt-BR e es. Preparo em apoio.mjs.
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-config-abas/tela.playwright.mjs <pasta-saida> [base]
import { mkdirSync } from "node:fs";
import path from "node:path";
import { abasNaTela, abrir, assentar, navegador } from "./apoio.mjs";

const SAIDA = path.resolve(process.argv[2] ?? "capturas-config-abas"), BASE = process.argv[3] ?? "http://127.0.0.1:8275";
mkdirSync(SAIDA, { recursive: true });
let feitos = 0, falhas = 0;

const ativas = async (pg) => (await Promise.all([0, 1].map((n) => pg.getByRole("tablist").nth(n).locator('[data-state="active"]').innerText()))).map((s) => s.trim()).join();

async function cenario(largura, idioma, tema) {
  const nome = `${largura}-${idioma}-${tema}`, linhas = [`\n${nome}`];
  const ok = (v, m, x) => { feitos++; if (!v) falhas++; if (!v) linhas.push(`  ✗ ${m} ${x === undefined ? "" : JSON.stringify(x).slice(0, 400)}`); };
  const a = await abrir("admin", { largura, idioma, tema }), { pg, erros } = a;
  try {
    await pg.goto(`${BASE}/configuracoes?lang=${idioma}`); await assentar(pg);
    const abas = await abasNaTela(pg, 0);
    linhas.push(`  abas: ${abas.join(" | ")}`);
    const medir = async (m) => {
      const r = await pg.evaluate(() => {
        const [abas, secoes] = document.querySelectorAll('[role="tablist"]');
        const ativa = secoes.querySelector('[data-state="active"]').getBoundingClientRect(), s = secoes.getBoundingClientRect();
        const cortada = [...abas.children].filter((b) => b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1).length;
        return { pagina: document.documentElement.scrollWidth - document.documentElement.clientWidth, abas: abas.scrollWidth - abas.clientWidth, cortada, ativaVisivel: ativa.left >= s.left - 1 && ativa.right <= s.right + 1, main: document.querySelector("main").scrollWidth - document.querySelector("main").clientWidth, alturas: [...abas.children].map((b) => b.offsetHeight) };
      });
      ok(r.pagina <= 1 && r.main <= 1, `${m}: página sem rolagem lateral`, r);
      ok(r.abas <= 1 && r.cortada === 0, `${m}: as abas principais cabem inteiras`, r);
      ok(r.ativaVisivel, `${m}: seção atual à vista na barra`, r);
      ok(!/\b(grupos|abas|secoes)\.[a-z-]+|\{\{/.test(await pg.locator("main").last().innerText()), `${m}: sem chave de tradução crua`);
    };
    for (let i = 0; i < abas.length; i++) {
      await pg.getByRole("tablist").nth(0).getByRole("tab").nth(i).click(); await assentar(pg);
      const secoes = await abasNaTela(pg, 1);
      linhas.push(`    ${abas[i]}: ${secoes.join(" | ")}`);
      for (let j = 0; j < secoes.length; j++) {
        await pg.getByRole("tablist").nth(1).getByRole("tab").nth(j).click(); await assentar(pg);
        const url = new URL(pg.url()), m = `${url.searchParams.get("aba")}-${url.searchParams.get("secao")}`;
        // Só a primeira de todas pode estar implícita (/configuracoes puro abre o Perfil).
        ok(url.pathname === "/configuracoes" && (i + j === 0 || url.searchParams.get("secao")) && url.searchParams.get("lang") === idioma, `${secoes[j]}: URL diz onde está e guarda ?lang`, pg.url());
        ok((await pg.locator('[role="tabpanel"]:visible').nth(1).innerText()).trim().length > 10, `${m}: tem conteúdo`);
        await medir(m);
        await pg.screenshot({ path: path.join(SAIDA, `${nome}-${m}.png`) });
        if (idioma === "pt-BR") {
          await pg.reload(); await assentar(pg);
          ok((await ativas(pg)) === `${abas[i]},${secoes[j]}`, `${m}: recarregar volta à mesma seção`, await ativas(pg));
        }
      }
    }
    ok(erros.length === 0, "sem erro de página", erros);
  } catch (e) { ok(false, `parou: ${e.message.split("\n")[0]}`); }
  await a.ctx.close();
  console.log(linhas.join("\n"));
}
await Promise.all([[375, "pt-BR", "light"], [375, "es", "dark"], [1280, "pt-BR", "light"], [1280, "es", "light"]].map((c) => cenario(...c)));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok`);
process.exit(falhas ? 1 : 0);
