// node --test src/components/dashboard/slidesBannerDashboard.test.ts
// (ou: deno test src/components/dashboard/slidesBannerDashboard.test.ts)
// Carrossel de novidades do Dashboard: ordem dos slides, data limite de cada um,
// a regra de que só endereço https:// vira link externo, quando aparecem os pontinhos,
// o tempo de cada slide e quando o slide de vídeo toca o vídeo ou fica só na capa.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BANNER_NFE_DATA_LIMITE,
  BANNER_SITES_DATA_LIMITE,
  BANNER_SITES_LINK,
  BANNER_TRAFEGO_DATA_LIMITE,
  BANNER_TRAFEGO_LINK,
  INTERVALO_PADRAO_MS,
  SLIDES,
  duracaoDoSlide,
  linkExternoSeguro,
  podeTocarVideo,
  slidesVisiveis,
  usaCarrossel,
  videoDoSlide,
  type SlideBanner,
} from "./slidesBannerDashboard.ts";

const nomes = (slides: readonly SlideBanner[]) =>
  slides.map((s) =>
    s.celular.replace("/banners/", "").replace(/-capa/, "").replace(/-celular(-v\d+)?\.webp$/, ""),
  );

test("ordem dos slides: Criação de sites, Tráfego Pago, Marketing, NF-e, Lojas", () => {
  assert.deepEqual(nomes(SLIDES), ["sites", "trafego", "marketing", "nfe", "lojas"]);
});

test("slide Criação de sites: capas, vídeos -v1, alt, 7 s, sem data limite e link externo", () => {
  const sites = SLIDES[0];
  assert.equal(sites.celular, "/banners/sites-capa-celular-v1.webp");
  assert.equal(sites.desktop, "/banners/sites-capa-desktop-v1.webp");
  assert.deepEqual(sites.video, {
    celular: "/banners/sites-celular-1080x540-v1.mp4",
    desktop: "/banners/sites-desktop-1920x640-v1.mp4",
  });
  assert.equal(sites.alt, "Criação de sites profissionais para o seu negócio");
  assert.equal(sites.duracaoMs, 7000);
  assert.equal(BANNER_SITES_DATA_LIMITE, null);
  assert.equal(sites.limite, null);
  assert.equal(sites.hrefExterno, BANNER_SITES_LINK);
  assert.equal(sites.href, undefined);
});

test("link de Criação de sites: valor exato, https, mesmo WhatsApp do Tráfego e sem dado de usuário", () => {
  assert.equal(
    BANNER_SITES_LINK,
    "https://wa.me/5519994710700?text=Ol%C3%A1!%20Vim%20pelo%20MecApp%20e%20quero%20saber%20sobre%20a%20cria%C3%A7%C3%A3o%20de%20sites",
  );
  assert.equal(linkExternoSeguro(BANNER_SITES_LINK), BANNER_SITES_LINK);
  const url = new URL(BANNER_SITES_LINK);
  assert.equal(url.origin + url.pathname, new URL(BANNER_TRAFEGO_LINK).origin + new URL(BANNER_TRAFEGO_LINK).pathname);
  assert.deepEqual([...url.searchParams.keys()], ["text"]);
  assert.equal(url.searchParams.get("text"), "Olá! Vim pelo MecApp e quero saber sobre a criação de sites");
});

test("todos os links externos dos slides são https", () => {
  for (const s of SLIDES) {
    if (s.hrefExterno !== undefined) assert.equal(linkExternoSeguro(s.hrefExterno), s.hrefExterno, s.alt);
  }
});

test("tempo de cada slide: vídeo 7 s, todos os outros 5 s", () => {
  assert.equal(INTERVALO_PADRAO_MS, 5000);
  assert.deepEqual(SLIDES.map(duracaoDoSlide), [7000, 5000, 5000, 5000, 5000]);
  assert.equal(duracaoDoSlide(undefined), 5000);
  const base = SLIDES[2];
  for (const ruim of [0, -1, 999, 60001, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(duracaoDoSlide({ ...base, duracaoMs: ruim }), 5000, `duracaoMs ${ruim}`);
  }
  assert.equal(duracaoDoSlide({ ...base, duracaoMs: 1000 }), 1000);
  assert.equal(duracaoDoSlide({ ...base, duracaoMs: 60000 }), 60000);
});

test("só o slide de sites tem vídeo; os outros não mudaram de tipo", () => {
  assert.deepEqual(SLIDES.map((s) => Boolean(s.video)), [true, false, false, false, false]);
  for (const s of SLIDES) if (!s.video) assert.equal(s.duracaoMs, undefined);
});

test("vídeo escolhido: um só, pelo corte celular × desktop", () => {
  const sites = SLIDES[0];
  assert.equal(videoDoSlide(sites, true), "/banners/sites-desktop-1920x640-v1.mp4");
  assert.equal(videoDoSlide(sites, false), "/banners/sites-celular-1080x540-v1.mp4");
  assert.equal(videoDoSlide(SLIDES[2], true), null);
  assert.equal(videoDoSlide(SLIDES[2], false), null);
});

test("vídeo ou só capa: movimento reduzido, economia de dados e rede lenta ficam na capa", () => {
  const livre = { reduzirMovimento: false, economiaDados: false };
  assert.equal(podeTocarVideo(livre), true); // Safari/Firefox: sem effectiveType
  for (const tipo of ["3g", "4g"]) assert.equal(podeTocarVideo({ ...livre, tipoConexao: tipo }), true, tipo);
  for (const tipo of ["slow-2g", "2g"]) assert.equal(podeTocarVideo({ ...livre, tipoConexao: tipo }), false, tipo);
  assert.equal(podeTocarVideo({ ...livre, reduzirMovimento: true }), false);
  assert.equal(podeTocarVideo({ ...livre, economiaDados: true }), false);
  assert.equal(podeTocarVideo({ ...livre, economiaDados: true, tipoConexao: "4g" }), false);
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
  assert.equal(SLIDES[2].href, "/marketing");
  assert.equal(SLIDES[2].hrefExterno, undefined);
  for (const s of SLIDES.slice(3)) {
    assert.equal(s.href, undefined);
    assert.equal(s.hrefExterno, undefined);
  }
  assert.equal(SLIDES[3].limite, BANNER_NFE_DATA_LIMITE);
  assert.deepEqual(
    SLIDES.filter((s) => !s.video).map((s) => [s.celular, s.desktop]),
    [
      ["/banners/trafego-celular-v2.webp", "/banners/trafego-desktop-3x1.webp"],
      ["/banners/marketing-celular.webp", "/banners/marketing-desktop-3x1.webp"],
      ["/banners/nfe-celular.webp", "/banners/nfe-desktop-3x1.webp"],
      ["/banners/lojas-celular.webp", "/banners/lojas-desktop-3x1.webp"],
    ],
  );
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
  assert.deepEqual(nomes(slidesVisiveis(SLIDES, antes)), ["sites", "trafego", "marketing", "nfe", "lojas"]);
  assert.deepEqual(nomes(slidesVisiveis(SLIDES, antes + 1)), ["sites", "trafego", "marketing", "lojas"]);
});

test("data limite do Tráfego Pago, quando definida, tira só ele", () => {
  const limite = new Date("2027-01-31T23:59:59-03:00");
  const comLimite = SLIDES.map((s) => (s.hrefExterno === BANNER_TRAFEGO_LINK ? { ...s, limite } : s));
  assert.deepEqual(nomes(slidesVisiveis(comLimite, limite.getTime())), ["sites", "trafego", "marketing", "lojas"]); // NF-e já venceu em 2026-12-14
  assert.deepEqual(nomes(slidesVisiveis(comLimite, limite.getTime() + 1)), ["sites", "marketing", "lojas"]);
});

test("data limite de Criação de sites, quando definida, tira só ele", () => {
  const limite = new Date("2027-01-31T23:59:59-03:00");
  const comLimite = SLIDES.map((s) => (s.video ? { ...s, limite } : s));
  assert.deepEqual(nomes(slidesVisiveis(comLimite, limite.getTime())), ["sites", "trafego", "marketing", "lojas"]);
  assert.deepEqual(nomes(slidesVisiveis(comLimite, limite.getTime() + 1)), ["trafego", "marketing", "lojas"]);
});

test("pontinhos: só com 2 slides ou mais (com 1, só a imagem, sem carrossel)", () => {
  assert.equal(usaCarrossel(0), false);
  assert.equal(usaCarrossel(1), false);
  for (const n of [2, 3, 4, 5]) assert.equal(usaCarrossel(n), true, `${n} slides`);
});

test("hoje são 5 slides; depois que a NF-e vence ainda há carrossel (4 slides)", () => {
  assert.equal(slidesVisiveis(SLIDES, BANNER_NFE_DATA_LIMITE.getTime()).length, 5);
  const depois = BANNER_NFE_DATA_LIMITE.getTime() + 1;
  assert.equal(slidesVisiveis(SLIDES, depois).length, 4);
  assert.equal(usaCarrossel(slidesVisiveis(SLIDES, depois).length), true);
});
