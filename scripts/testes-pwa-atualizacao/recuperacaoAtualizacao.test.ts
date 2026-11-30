// deno test --no-check --allow-read scripts/testes-pwa-atualizacao/
// Decisões do "Atualizar agora" (src/lib/pwa/recuperacaoAtualizacao.ts): quando
// recuperar (desregistrar o SW + apagar caches + recarregar) e a proteção contra laço.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  ESPERA_CONTROLE_MS,
  INTERVALO_RECUPERACAO_MS,
  VALIDADE_CLIQUE_MS,
  decidirAoCarregar,
  decidirSemControle,
  ehRegistroDoApp,
  lerMarcadorClique,
  lerMomento,
  podeRecuperar,
} from "../../src/lib/pwa/recuperacaoAtualizacao.ts";

const AGORA = Date.UTC(2026, 10, 30, 15, 0, 0);
const V1 = "2026-11-30 10:52 · f754074";
const V2 = "2026-11-30 12:10 · abc1234";

Deno.test("espera de 4 s pela versão nova (como a recarga de reserva antiga)", () => {
  assertEquals(ESPERA_CONTROLE_MS, 4000);
});

Deno.test("marcador do clique: lê o JSON gravado e ignora lixo", () => {
  assertEquals(lerMarcadorClique(JSON.stringify({ de: V1, em: AGORA })), { de: V1, em: AGORA });
  assertEquals(lerMarcadorClique(null), null);
  assertEquals(lerMarcadorClique(""), null);
  assertEquals(lerMarcadorClique("{quebrado"), null);
  assertEquals(lerMarcadorClique(JSON.stringify({ de: V1 })), null);
  assertEquals(lerMarcadorClique(JSON.stringify({ de: 1, em: AGORA })), null);
});

Deno.test("momento da última recuperação: número positivo ou nada", () => {
  assertEquals(lerMomento(String(AGORA)), AGORA);
  assertEquals(lerMomento(null), null);
  assertEquals(lerMomento(""), null);
  assertEquals(lerMomento("abc"), null);
  assertEquals(lerMomento("0"), null);
  assertEquals(lerMomento("-5"), null);
});

Deno.test("proteção contra laço: no máximo uma recuperação a cada 10 min por aba", () => {
  assert(podeRecuperar(null, AGORA), "nunca recuperou");
  assert(!podeRecuperar(AGORA - 1000, AGORA), "recuperou há 1 s");
  assert(!podeRecuperar(AGORA - INTERVALO_RECUPERACAO_MS + 1, AGORA), "quase 10 min");
  assert(podeRecuperar(AGORA - INTERVALO_RECUPERACAO_MS, AGORA), "10 min depois");
  assert(podeRecuperar(AGORA + 60_000, AGORA), "relógio do aparelho voltou: não trava para sempre");
});

Deno.test("sem controle em 4 s: recupera; se já recuperou há pouco, só recarrega (sem laço)", () => {
  assertEquals(decidirSemControle(null, AGORA), "recuperar");
  assertEquals(decidirSemControle(AGORA - 5000, AGORA), "recarregar");
  assertEquals(decidirSemControle(AGORA - INTERVALO_RECUPERACAO_MS, AGORA), "recuperar");
});

Deno.test("ao carregar: sem clique, nada muda (a página nunca recarrega sozinha)", () => {
  for (const versaoEsperando of [true, false]) {
    assertEquals(decidirAoCarregar({ clique: null, buildAtual: V1, versaoEsperando, ultimaRecuperacao: null, agora: AGORA }), "nada");
  }
});

Deno.test("ao carregar: nada esperando e a versão mudou depois do clique = atualizou", () => {
  const clique = { de: V1, em: AGORA - 3000 };
  assertEquals(decidirAoCarregar({ clique, buildAtual: V2, versaoEsperando: false, ultimaRecuperacao: null, agora: AGORA }), "atualizou");
});

Deno.test("ao carregar: a versão nova ainda esperando = recupera uma vez, depois desiste", () => {
  const clique = { de: V1, em: AGORA - 5000 };
  for (const buildAtual of [V1, V2]) {
    assertEquals(decidirAoCarregar({ clique, buildAtual, versaoEsperando: true, ultimaRecuperacao: null, agora: AGORA }), "recuperar", buildAtual);
    assertEquals(decidirAoCarregar({ clique, buildAtual, versaoEsperando: true, ultimaRecuperacao: AGORA - 4000, agora: AGORA }), "desistir", buildAtual);
  }
});

Deno.test("ao carregar: build novo na tela NÃO prova que atualizou (index.html vem da rede)", () => {
  // Caso medido na reprodução: recarregou em 4 s, o código novo carregou, mas o
  // service worker novo continuou em waiting e o aviso voltou.
  const clique = { de: V1, em: AGORA - 4100 };
  assertEquals(decidirAoCarregar({ clique, buildAtual: V2, versaoEsperando: true, ultimaRecuperacao: null, agora: AGORA }), "recuperar");
});

Deno.test("ao carregar: mesma versão sem nada esperando = nada (não recupera à toa)", () => {
  const clique = { de: V1, em: AGORA - 5000 };
  assertEquals(decidirAoCarregar({ clique, buildAtual: V1, versaoEsperando: false, ultimaRecuperacao: null, agora: AGORA }), "nada");
});

Deno.test("ao carregar: marcador de clique velho (ou do futuro) não vale", () => {
  const velho = { de: V1, em: AGORA - VALIDADE_CLIQUE_MS - 1 };
  assertEquals(decidirAoCarregar({ clique: velho, buildAtual: V1, versaoEsperando: true, ultimaRecuperacao: null, agora: AGORA }), "nada");
  const futuro = { de: V1, em: AGORA + 60_000 };
  assertEquals(decidirAoCarregar({ clique: futuro, buildAtual: V1, versaoEsperando: true, ultimaRecuperacao: null, agora: AGORA }), "nada");
});

Deno.test("só o registro do app (/sw.js na raiz) é desfeito; o do OneSignal fica", () => {
  const o = "https://www.appmec.in";
  assert(ehRegistroDoApp(`${o}/`, o, [`${o}/sw.js`, null, undefined]));
  assert(ehRegistroDoApp(`${o}/`, o, [undefined, `${o}/sw.js`]), "só com versão esperando");
  assert(ehRegistroDoApp(`${o}/`, o, []), "registro sem worker nenhum (sobra quebrada)");
  assert(!ehRegistroDoApp(`${o}/push/onesignal/`, o, [`${o}/OneSignalSDKWorker.js`]));
  assert(!ehRegistroDoApp(`${o}/`, o, [`${o}/OneSignalSDKWorker.js`]), "outro worker na raiz");
  assert(!ehRegistroDoApp("https://outro.site/", o, ["https://outro.site/sw.js"]));
});
