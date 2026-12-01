// deno test --no-check scripts/testes-dispositivo-ver-fotos/
// Roda as funções reais de src/lib/dispositivos/fotosCartaoDispositivo.ts.
import { assertEquals } from "jsr:@std/assert@1";
import {
  direcaoDoArrasto,
  fotosDoCartao,
  textoPosicaoFoto,
  textoVerFotos,
} from "../../src/lib/dispositivos/fotosCartaoDispositivo.ts";

const A = "https://exemplo.test/dispositivos-fotos/v2-1-a.jpg";
const B = "https://exemplo.test/dispositivos-fotos/v2-2-b.jpg";
const LEGADO = "https://exemplo.test/dispositivos-fotos/0.123.jpg";

Deno.test("sem fotos: lista vazia (a opção não aparece)", () => {
  assertEquals(fotosDoCartao({}), []);
  assertEquals(fotosDoCartao({ fotos: [], foto_url: null }), []);
  assertEquals(fotosDoCartao({ fotos: null, foto_url: "" }), []);
  assertEquals(fotosDoCartao({ fotos: ["", "  ", null, undefined], foto_url: "   " }), []);
});

Deno.test("fotos[] válidas: na ordem, foto_url ignorada (como a miniatura e a edição)", () => {
  assertEquals(fotosDoCartao({ fotos: [A, B], foto_url: LEGADO }), [A, B]);
});

Deno.test("fotos[] null ou vazio: usa foto_url (cadastro antigo)", () => {
  assertEquals(fotosDoCartao({ fotos: null, foto_url: LEGADO }), [LEGADO]);
  assertEquals(fotosDoCartao({ fotos: [], foto_url: LEGADO }), [LEGADO]);
  assertEquals(fotosDoCartao({ foto_url: LEGADO }), [LEGADO]);
});

Deno.test("fotos[] só com itens vazios: cai na foto_url", () => {
  assertEquals(fotosDoCartao({ fotos: ["", null], foto_url: LEGADO }), [LEGADO]);
});

Deno.test("itens vazios no meio são pulados", () => {
  assertEquals(fotosDoCartao({ fotos: ["", A, null, B, " "] }), [A, B]);
});

Deno.test("foto_url igual a fotos[0] não duplica; URL repetida em fotos[] entra uma vez", () => {
  assertEquals(fotosDoCartao({ fotos: [A], foto_url: A }), [A]);
  assertEquals(fotosDoCartao({ fotos: [A, B, A], foto_url: A }), [A, B]);
});

Deno.test("não altera o objeto recebido", () => {
  const d = { fotos: ["", A, A], foto_url: A };
  fotosDoCartao(d);
  assertEquals(d, { fotos: ["", A, A], foto_url: A });
});

Deno.test("texto do contador e posição", () => {
  assertEquals(textoVerFotos(1), "Ver fotos (1)");
  assertEquals(textoVerFotos(5), "Ver fotos (5)");
  assertEquals(textoPosicaoFoto(1, 5), "Foto 2 de 5");
  assertEquals(textoPosicaoFoto(0, 1), "Foto 1 de 1");
});

Deno.test("arrasto: só horizontal e acima do mínimo", () => {
  assertEquals(direcaoDoArrasto(-80, 10), 1); // para a esquerda → próxima
  assertEquals(direcaoDoArrasto(80, 10), -1); // para a direita → anterior
  assertEquals(direcaoDoArrasto(-30, 0), 0); // curto
  assertEquals(direcaoDoArrasto(-60, 90), 0); // mais vertical que horizontal (rolagem)
  assertEquals(direcaoDoArrasto(0, 0), 0);
});
