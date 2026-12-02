// node --test src/components/dashboard/slidesBannerDashboard.test.ts
// Carrossel de novidades do Dashboard: ordem dos slides, data limite de cada um
// a regra de que só endereço https:// vira link externo e quando aparecem os pontinhos.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BANNER_NFE_DATA_LIMITE,
  BANNER_TRAFEGO_DATA_LIMITE,
  BANNER_TRAFEGO_LINK,
  SLIDES,
  linkExternoSeguro,
  slidesVisiveis,
  usaCarrossel,
  type SlideBanner,
} from "./slidesBannerDashboard.ts";

const nomes = (slides: readonly SlideBanner[]) =>
  slides.map((s) => s.celular.replace("/banners/", "").replace(/-celular(-v\d+)?\.webp$/, ""));

test("ordem dos slides: Marketing, Tráfego Pago, NF-e, Lojas", () => {
  assert.deepEqual(nomes(SLIDES), ["marketing", "trafego", "nfe", "lojas"]);
});

test("slide do Tráfego Pago: imagens, alt, sem data limite e link externo (não rota interna)", () => {
  const trafego = SLIDES[1];
  assert.equal(trafego.celular, "/banners/trafego-celular-v2.webp");
  assert.equal(trafego.desktop, "/banners/trafego-desktop-3x1.webp");
  assert.equal(
    trafego.alt,
    "Serviço profissional de tráfego pago: anuncie sua empresa nos principais canais e atraia clientes qualificados",
  );
  assert.equal(BANNER_TRAFEGO_DATA_LIMITE, null);
  assert.equal(trafego.limite, null);
  assert.equal(trafego.hrefExterno, BANNER_TRAFEGO_LINK);
  assert.equal(trafego.href, undefined);
});

test("os outros slides continuam como estavam", () => {
  assert.equal(SLIDES[0].href, "/marketing");
  assert.equal(SLIDES[0].hrefExterno, undefined);
  for (const s of SLIDES.slice(2)) {
    assert.equal(s.href, undefined);
    assert.equal(s.hrefExterno, undefined);
  }
  assert.equal(SLIDES[2].limite, BANNER_NFE_DATA_LIMITE);
});

test("link do Tráfego Pago: valor exato, https e sem dado de usuário", () => {
  assert.equal(
    BANNER_TRAFEGO_LINK,
    "https://wa.me/5519994710700?text=Ol%C3%A1!%20Vim%20pelo%20MecApp%20e%20quero%20saber%20sobre%20o%20servi%C3%A7o%20de%20Tr%C3%A1fego%20Pago",
  );
  assert.equal(linkExternoSeguro(BANNER_TRAFEGO_LINK), BANNER_TRAFEGO_LINK);
  const url = new URL(BANNER_TRAFEGO_LINK);
  assert.deepEqual([...url.searchParams.keys()], ["text"]);
  assert.equal(url.searchParams.get("text"), "Olá! Vim pelo MecApp e quero saber sobre o serviço de Tráfego Pago");
});

test("só https:// vira link externo", () => {
  assert.equal(linkExternoSeguro("https://exemplo.com/x"), "https://exemplo.com/x");
  for (const ruim of [
    undefined,
    "",
    "http://wa.me/5519994710700",
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "//wa.me/5519994710700",
    "/marketing",
    "wa.me/5519994710700",
    "ftp://exemplo.com",
    "https//faltou-dois-pontos.com",
  ]) {
    assert.equal(linkExternoSeguro(ruim), null, `deveria recusar: ${String(ruim)}`);
  }
});

test("data limite: slide some depois dela e os demais mantêm a ordem", () => {
  const antes = BANNER_NFE_DATA_LIMITE.getTime();
  assert.deepEqual(nomes(slidesVisiveis(SLIDES, antes)), ["marketing", "trafego", "nfe", "lojas"]);
  assert.deepEqual(nomes(slidesVisiveis(SLIDES, antes + 1)), ["marketing", "trafego", "lojas"]);
});

test("data limite do Tráfego Pago, quando definida, tira só ele", () => {
  const limite = new Date("2027-01-31T23:59:59-03:00");
  const comLimite = SLIDES.map((s) => (s.hrefExterno ? { ...s, limite } : s));
  assert.deepEqual(nomes(slidesVisiveis(comLimite, limite.getTime())), ["marketing", "trafego", "lojas"]); // NF-e já venceu em 2026-12-14
  assert.deepEqual(nomes(slidesVisiveis(comLimite, limite.getTime() + 1)), ["marketing", "lojas"]);
});

test("pontinhos: só com 2 slides ou mais (com 1, só a imagem, sem carrossel)", () => {
  assert.equal(usaCarrossel(0), false);
  assert.equal(usaCarrossel(1), false);
  for (const n of [2, 3, 4]) assert.equal(usaCarrossel(n), true, `${n} slides`);
});

test("depois que a NF-e vence ainda há carrossel (3 slides)", () => {
  const depois = BANNER_NFE_DATA_LIMITE.getTime() + 1;
  assert.equal(usaCarrossel(slidesVisiveis(SLIDES, depois).length), true);
});
