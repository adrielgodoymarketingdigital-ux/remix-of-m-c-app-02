// deno test -A --no-check scripts/testes-recibo-os-layout/
// PDF do recibo personalizado no iPhone instalado: quebra só na borda dos blocos e limite do canvas.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  ALTURA_UTIL_MM,
  FOLGA_MEDICAO_MS,
  LARGURA_UTIL_MM,
  TEMPO_MAXIMO_IMAGEM_MS,
  TEMPO_MAXIMO_MEDICAO_MS,
  escalaDaCaptura,
  posicaoReduzida,
  primeiraMaiuscula,
  quebrasDePagina,
} from "../../src/lib/ordemServico/paginasReciboPersonalizado.ts";

Deno.test("A4 útil = 194 × 281 mm (margem de 8 mm)", () => {
  assertEquals([LARGURA_UTIL_MM, ALTURA_UTIL_MM], [194, 281]);
});

Deno.test("cabe em uma página: uma página só", () => {
  assertEquals(quebrasDePagina(200, [0, 30, 80, 150]), [[0, 200]]);
  assertEquals(quebrasDePagina(281, [30, 100]), [[0, 281]]);
  assertEquals(quebrasDePagina(0, []), [[0, 0]]);
});

Deno.test("quebra no último começo de bloco que cabe (nenhum cartão partido)", () => {
  // blocos começam em 0, 40, 120, 250, 300; total 400
  assertEquals(quebrasDePagina(400, [0, 40, 120, 250, 300]), [[0, 250], [250, 400]]);
  // três páginas
  assertEquals(quebrasDePagina(700, [100, 270, 300, 520, 560]), [[0, 270], [270, 520], [520, 700]]);
});

Deno.test("bloco maior que a página: corta na altura da página", () => {
  assertEquals(quebrasDePagina(600, [10, 500]), [[0, 281], [281, 500], [500, 600]]);
});

Deno.test("cortes fora de ordem, repetidos ou inválidos não atrapalham", () => {
  assertEquals(quebrasDePagina(400, [300, NaN, 250, 250, -5, 900, 0]), [[0, 250], [250, 400]]);
});

Deno.test("cada página tem no máximo 281 mm e as páginas são contínuas", () => {
  const cortes = Array.from({ length: 40 }, (_, i) => i * 37 + 5);
  const p = quebrasDePagina(1500, cortes);
  assertEquals(p[0][0], 0);
  assertEquals(p[p.length - 1][1], 1500);
  for (let i = 0; i < p.length; i++) {
    assert(p[i][1] - p[i][0] <= 281 + 1e-9);
    if (i > 0) assertEquals(p[i][0], p[i - 1][1]);
  }
});

Deno.test("escala: 2× quando cabe no teto; menor quando passaria de 4 MP", () => {
  assertEquals(escalaDaCaptura(733, 1062), 2); // 1466×2124 ≈ 3,1 MP
  const s = escalaDaCaptura(1200, 2000);
  assert(s < 2 && Math.abs(1200 * s * 2000 * s - 4_000_000) < 10);
  assertEquals(escalaDaCaptura(100000, 100000), 0.5); // piso
  assertEquals(escalaDaCaptura(733, 1062, { escalaMaxima: 1.5 }), 1.5);
});

Deno.test("primeira letra maiúscula (sem ::first-letter na captura)", () => {
  assertEquals(primeiraMaiuscula("camera traseira"), "Camera traseira");
  assertEquals(primeiraMaiuscula("ícone"), "Ícone");
  assertEquals(primeiraMaiuscula(""), "");
});

import { amostraTemConteudo, jpegValido } from "../../src/lib/ordemServico/paginasReciboPersonalizado.ts";

const pixels = (n: number, rgba: [number, number, number, number]) => {
  const d = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) d.set(rgba, i * 4);
  return d;
};

Deno.test("página em branco, transparente ou vazia: sem conteúdo", () => {
  assertEquals(amostraTemConteudo(pixels(10000, [255, 255, 255, 255])), false);
  assertEquals(amostraTemConteudo(pixels(10000, [0, 0, 0, 0])), false); // transparente
  assertEquals(amostraTemConteudo(pixels(10000, [240, 240, 240, 255])), false); // quase branco
  assertEquals(amostraTemConteudo(new Uint8ClampedArray(0)), false);
});

Deno.test("página com texto/cartões: com conteúdo", () => {
  const d = pixels(10000, [255, 255, 255, 255]);
  for (let i = 0; i < 30; i++) d.set([30, 41, 59, 255], i * 4 * 7); // 0,3% escuro (texto)
  assertEquals(amostraTemConteudo(d), true);
  assertEquals(amostraTemConteudo(pixels(100, [10, 26, 63, 255])), true); // cabeçalho azul
});

Deno.test("JPEG vazio ou quebrado não vale", () => {
  assertEquals(jpegValido("data:,"), false);
  assertEquals(jpegValido(""), false);
  assertEquals(jpegValido(null), false);
  assertEquals(jpegValido("data:image/png;base64," + "A".repeat(5000)), false);
  assertEquals(jpegValido("data:image/jpeg;base64," + "A".repeat(100)), false);
  assertEquals(jpegValido("data:image/jpeg;base64," + "A".repeat(5000)), true);
});

Deno.test("nível 5 no PDF do iPhone: imagem reduzida pelo fator, largura E altura, centralizada, no topo", () => {
  // "fotos": nível 4 com 294,4 mm, fator 0,91
  const p = posicaoReduzida(294.4, 0.91)!;
  assertEquals(+p.largura.toFixed(3), +(194 * 0.91).toFixed(3));
  assertEquals(+p.altura.toFixed(3), +(294.4 * 0.91).toFixed(3));
  assertEquals(+p.y.toFixed(3), 8); // topo, como a impressão
  assertEquals(+(p.x - 8).toFixed(3), +((194 - p.largura) / 2).toFixed(3)); // margens iguais dos dois lados
  assertEquals(+(p.x + p.largura + p.x).toFixed(3), 210);
  // proporção da imagem mantida (nada esticado)
  assertEquals(+(p.largura / p.altura).toFixed(6), +(194 / 294.4).toFixed(6));
  assert(p.altura <= ALTURA_UTIL_MM);
  // fator 1: a página de sempre
  assertEquals(posicaoReduzida(250, 1), { x: 8, y: 8, largura: 194, altura: 250 });
  // não cabe, ou entrada ruim: null (vale a paginação de sempre)
  assertEquals(posicaoReduzida(400, 0.71), null); // 284 mm > 281
  for (const [h, f] of [[0, 0.8], [-1, 0.8], [NaN, 0.8], [300, 0], [300, -0.5], [300, 1.2], [300, NaN], [Infinity, 0.8]]) {
    assertEquals(posicaoReduzida(h, f), null, `${h} × ${f}`);
  }
});

Deno.test("nível 5: a escala da captura da página reduzida deixa o texto nítido (≥ 192 dpi no papel)", () => {
  // pior caso aceito: nível 4 com 385,7 mm (fator 0,70), 194 mm de largura a 96 dpi
  const pxMm = 96 / 25.4;
  for (const [h, f] of [[294.4, 0.91], [333.5, 0.8], [385.7, 0.7]]) {
    const escala = escalaDaCaptura(194 * pxMm, h * pxMm);
    const dpiNoPapel = (96 * escala) / f;
    assert(dpiNoPapel >= 192, `${h} mm × ${f}: escala ${escala.toFixed(2)} → ${dpiNoPapel.toFixed(0)} dpi`);
  }
});

// ── Tempo máximo da medição × espera das imagens ──
const MEDICAO_TSX = new URL("../../src/components/ordens/recibo-personalizado/MedicaoReciboPersonalizado.tsx", import.meta.url);
const PAGINAS_TS = new URL("../../src/lib/ordemServico/paginasReciboPersonalizado.ts", import.meta.url);

Deno.test("tempo da medição é maior que a espera das imagens, com folga", () => {
  assertEquals(TEMPO_MAXIMO_IMAGEM_MS, 8000);
  assert(FOLGA_MEDICAO_MS >= 2000, `folga de ${FOLGA_MEDICAO_MS} ms é pouca para desenhar e medir as cópias`);
  assert(TEMPO_MAXIMO_MEDICAO_MS > TEMPO_MAXIMO_IMAGEM_MS, `${TEMPO_MAXIMO_MEDICAO_MS} ≤ ${TEMPO_MAXIMO_IMAGEM_MS}`);
  assertEquals(TEMPO_MAXIMO_MEDICAO_MS, TEMPO_MAXIMO_IMAGEM_MS + FOLGA_MEDICAO_MS);
});

Deno.test("tempo da medição derivado da espera das imagens, sem número solto", async () => {
  const paginas = await Deno.readTextFile(PAGINAS_TS);
  assert(/export const TEMPO_MAXIMO_MEDICAO_MS = TEMPO_MAXIMO_IMAGEM_MS \+ FOLGA_MEDICAO_MS;/.test(paginas), "não derivado da espera das imagens");
  const medicao = await Deno.readTextFile(MEDICAO_TSX);
  assert(/import \{[^}]*\bTEMPO_MAXIMO_MEDICAO_MS\b[^}]*\} from "@\/lib\/ordemServico\/paginasReciboPersonalizado";/.test(medicao), "a medição não usa a constante de paginasReciboPersonalizado");
  assert(!/TEMPO_MAXIMO_MEDICAO_MS\s*=/.test(medicao), "a medição redefine o tempo com outro valor");
  assert(!/setTimeout\([^;]*\b\d{3,}\s*\)/.test(medicao), "setTimeout com número solto na medição");
});

Deno.test("estouro do tempo, erro ou medida instável = recibo de sempre (nível 0)", async () => {
  const medicao = await Deno.readTextFile(MEDICAO_TSX);
  // estouro do tempo
  assertEquals((medicao.match(/setTimeout\(\(\) => concluir\(SEM_COMPACTACAO\), TEMPO_MAXIMO_MEDICAO_MS\)/g) ?? []).length, 1);
  // imagens que não estabilizam, medida que não estabiliza, erro
  assert(medicao.includes("if (!(await esperarImagensEstaveis(area))) return concluir(SEM_COMPACTACAO);"));
  assert(medicao.includes("concluir(SEM_COMPACTACAO); // não estabilizou"));
  assert(/catch \(erro\) \{[^}]*concluir\(SEM_COMPACTACAO\);/.test(medicao));
  // todo concluir(...) que não vem da regra é o SEM_COMPACTACAO
  const outros = [...medicao.matchAll(/concluir\(([^)]*\)?)\)/g)].map((m) => m[1])
    .filter((a) => a !== "SEM_COMPACTACAO" && a !== "decisao" && !a.startsWith("confirmarZoom("));
  assertEquals(outros, []);
  // e o SEM_COMPACTACAO é o nível 0, sem agrupamento
  const { SEM_COMPACTACAO, decisaoMudaRecibo } = await import("../../src/lib/ordemServico/compactacaoReciboPersonalizado.ts");
  assertEquals([SEM_COMPACTACAO.nivel, SEM_COMPACTACAO.agrupamento, decisaoMudaRecibo(SEM_COMPACTACAO)], [0, "nenhum", false]);
});
