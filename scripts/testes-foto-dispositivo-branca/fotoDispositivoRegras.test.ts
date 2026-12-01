// deno test --no-check scripts/testes-foto-dispositivo-branca/
// Roda as funções reais de src/lib/dispositivos/fotoDispositivoRegras.ts.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  arquivoOriginal,
  avisoDoFallback,
  canvasRecebeuFoto,
  dimensoesAlvo,
  ehHeic,
  mensagemAvisos,
} from "../../src/lib/dispositivos/fotoDispositivoRegras.ts";

/** ImageData fictício: n pixels com a cor e o alfa dados. */
function pixels(n: number, [r, g, b, a]: [number, number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < d.length; i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; }
  return d;
}

Deno.test("canvas vazio (drawImage não desenhou): nenhum pixel com alfa → sem foto", () => {
  assertEquals(canvasRecebeuFoto(pixels(400 * 300, [0, 0, 0, 0])), false);
  assertEquals(canvasRecebeuFoto(new Uint8ClampedArray(0)), false);
});

Deno.test("foto toda branca (aparelho branco em fundo branco) conta como foto", () => {
  assertEquals(canvasRecebeuFoto(pixels(400 * 300, [255, 255, 255, 255])), true);
});

Deno.test("PNG quase todo transparente: um único pixel visível já basta", () => {
  const d = pixels(400 * 300, [0, 0, 0, 0]);
  d[(400 * 300 - 1) * 4 + 3] = 1; // último pixel, alfa mínimo
  assertEquals(canvasRecebeuFoto(d), true);
});

Deno.test("cor sem alfa não engana: só o canal alfa decide", () => {
  assertEquals(canvasRecebeuFoto(pixels(10, [255, 255, 255, 0])), false);
});

Deno.test("dimensoesAlvo: reduz pelo maior lado, mantém proporção e nunca amplia", () => {
  assertEquals(dimensoesAlvo(4000, 3000, 1600), { largura: 1600, altura: 1200 });
  assertEquals(dimensoesAlvo(3000, 4000, 1600), { largura: 1200, altura: 1600 });
  assertEquals(dimensoesAlvo(8064, 6048, 1600), { largura: 1600, altura: 1200 });
  assertEquals(dimensoesAlvo(800, 600, 1600), { largura: 800, altura: 600 });
  assertEquals(dimensoesAlvo(1600, 1200, 400), { largura: 400, altura: 300 });
  assertEquals(dimensoesAlvo(10000, 1, 400), { largura: 400, altura: 1 }); // nunca 0
});

Deno.test("nenhum canvas passa do limite de área do iOS (16.777.216 px)", () => {
  for (const [w, h] of [[8064, 6048], [12000, 9000], [20000, 500], [1, 30000]]) {
    const a = dimensoesAlvo(w, h, 1600);
    assert(a.largura * a.altura <= 16_777_216, `${w}x${h}`);
    assert(Math.max(a.largura, a.altura) <= 1600);
  }
});

Deno.test("ehHeic: pelo tipo ou pela extensão quando o tipo vem vazio", () => {
  assertEquals(ehHeic("IMG_0001.HEIC", ""), true);
  assertEquals(ehHeic("foto.heif", ""), true);
  assertEquals(ehHeic("qualquer", "image/heic"), true);
  assertEquals(ehHeic("qualquer", "image/heif-sequence"), true);
  assertEquals(ehHeic("foto.jpg", "image/jpeg"), false);
  assertEquals(ehHeic("heic.jpg", "image/jpeg"), false);
});

Deno.test("arquivoOriginal: mantém o nome antigo e não deixa HEIC virar octet-stream", () => {
  assertEquals(arquivoOriginal("IMG_1.HEIC", "", "0.42"), { caminho: "0.42.heic", contentType: "image/heic" });
  assertEquals(arquivoOriginal("a.jpg", "image/jpeg", "0.5"), { caminho: "0.5.jpg", contentType: "image/jpeg" });
  assertEquals(arquivoOriginal("sem-extensao", "", "0.7"), { caminho: "0.7.jpg", contentType: "image/jpeg" });
  assertEquals(arquivoOriginal("x.png", "", "0.1"), { caminho: "0.1.png", contentType: "image/png" });
  // extensão desconhecida e tipo vazio: sem content-type (o storage decide, como antes)
  assertEquals(arquivoOriginal("x.qqq", "", "0.1"), { caminho: "0.1.qqq" });
});

Deno.test("escolha do aviso no fallback", () => {
  assertEquals(avisoDoFallback("decodificacao", true), "heic");
  assertEquals(avisoDoFallback("decodificacao", false), "nao_abriu");
  // canvas/JPEG falharam, mas o original é uma foto que abre: nada a avisar
  assertEquals(avisoDoFallback("canvas_vazio", false), null);
  assertEquals(avisoDoFallback("canvas_indisponivel", true), null);
  assertEquals(avisoDoFallback("jpeg", false), null);
  assertEquals(avisoDoFallback("dimensao_invalida", false), null);
});

Deno.test("mensagemAvisos: nada quando não há aviso; singular e plural", () => {
  assertEquals(mensagemAvisos([null, null]), null);
  assertEquals(mensagemAvisos([]), null);
  const um = mensagemAvisos(["heic", null]);
  assert(um && um.descricao.startsWith("1 foto está em HEIC"));
  assert(um.descricao.includes("Ela foi enviada como está e pode não aparecer"));
  const dois = mensagemAvisos(["heic", "heic", "nao_abriu"]);
  assert(dois && dois.descricao.startsWith("2 fotos estão em HEIC"));
  assert(dois.descricao.includes("Elas foram enviadas como está e podem não aparecer"));
  assert(dois.descricao.includes("1 foto não pôde ser aberta"));
});
