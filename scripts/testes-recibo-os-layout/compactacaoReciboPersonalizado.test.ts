// deno test -A --no-check scripts/testes-recibo-os-layout/
// Recibo personalizado em uma folha: regra que escolhe o nível de compactação
// (ou o agrupamento do fim, em 2 folhas) a partir das alturas medidas.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  LIMITE_UMA_FOLHA_MM,
  NIVEL_MAXIMO_COMPACTACAO,
  PISO_ZOOM,
  SEM_COMPACTACAO,
  alturaEmMm,
  confirmarZoom,
  decidirCompactacao,
  fatorValido,
  fatorZoom,
  decisaoMudaRecibo,
  type MedidasCompactacao,
} from "../../src/lib/ordemServico/compactacaoReciboPersonalizado.ts";
import { COMMIT_NIVEL_4, importarDaMain, importarDe } from "./daMain.ts";

// Medidas reais do harness (Chromium, mm): checklist + avarias e cenários de 2 folhas.
const CHECKLIST_AVARIAS: MedidasCompactacao = { alturasPorNivel: [313.9, 276, 268.9, 251.4, 251.4], alturaFinalMm: 54.1, alturaAnteriorEFinalMm: 119.9 };
/** Com 4 alturas (níveis 0 a 3), o nível 4 recebe a do nível 3: recibo sem fotos, nível 4 igual ao 3. */
const med = (alturas: (number | null | undefined)[], final: number | null | undefined = 54, comAnterior: number | null | undefined = 120): MedidasCompactacao =>
  ({ alturasPorNivel: alturas.length === 4 ? [...alturas, alturas[3]] : alturas, alturaFinalMm: final, alturaAnteriorEFinalMm: comAnterior });

Deno.test("limite de 270 mm e 5 níveis (0 a 4)", () => {
  assertEquals(LIMITE_UMA_FOLHA_MM, 270);
  assertEquals(NIVEL_MAXIMO_COMPACTACAO, 4);
});

Deno.test("cabe sem compactar: nível 0, nada muda", () => {
  const d = decidirCompactacao(med([217, 200, 198, 185]));
  assertEquals(d, { nivel: 0, agrupamento: "nenhum", motivo: "cabe" });
  assertEquals(decisaoMudaRecibo(d), false);
});

Deno.test("exatamente no limite ainda cabe (≤ 270)", () => {
  assertEquals(decidirCompactacao(med([270, 260, 250, 240])).nivel, 0);
  assertEquals(decidirCompactacao(med([270.01, 270, 250, 240])).nivel, 1);
});

Deno.test("vale o PRIMEIRO nível que cabe", () => {
  assertEquals(decidirCompactacao(CHECKLIST_AVARIAS), { nivel: 2, agrupamento: "nenhum", motivo: "compactado" });
  assertEquals(decidirCompactacao(med([300, 265, 250, 240])).nivel, 1);
  assertEquals(decidirCompactacao(med([300, 290, 280, 262])).nivel, 3);
  assert(decisaoMudaRecibo(decidirCompactacao(med([300, 265, 250, 240]))));
});

Deno.test("limite configurável (ex.: Android 273)", () => {
  assertEquals(decidirCompactacao(med([272, 260, 250, 240]), 273).nivel, 0);
  assertEquals(decidirCompactacao(med([272, 260, 250, 240])).nivel, 1);
});

Deno.test("nem o nível 3 cabe: nível 0 em 2 folhas, levando o bloco anterior junto", () => {
  assertEquals(decidirCompactacao(med([446, 400, 397, 386], 54, 186)), { nivel: 0, agrupamento: "anteriorEFinal", motivo: "duasFolhas" });
});

Deno.test("2 folhas com bloco anterior grande demais: só termo + assinaturas juntos", () => {
  assertEquals(decidirCompactacao(med([500, 480, 470, 460], 54, 300)), { nivel: 0, agrupamento: "final", motivo: "duasFolhas" });
  // anterior + fim exatamente no limite ainda vai junto
  assertEquals(decidirCompactacao(med([500, 480, 470, 460], 54, 270)).agrupamento, "anteriorEFinal");
  assertEquals(decidirCompactacao(med([500, 480, 470, 460], 54, 270.5)).agrupamento, "final");
});

Deno.test("termo + assinaturas maiores que a folha: recibo de sempre (nada a proteger)", () => {
  assertEquals(decidirCompactacao(med([600, 590, 580, 570], 280, 300)), { nivel: 0, agrupamento: "nenhum", motivo: "finalMaiorQueFolha" });
});

Deno.test("sem termo nem assinaturas: 2 folhas sem agrupamento", () => {
  assertEquals(decidirCompactacao(med([500, 480, 470, 460], null, null)), { nivel: 0, agrupamento: "nenhum", motivo: "duasFolhas" });
});

Deno.test("medida inválida ou ausente em qualquer nível: recibo de sempre", () => {
  for (const ruim of [null, undefined, NaN, Infinity, 0, -5]) {
    for (let i = 0; i < 4; i++) {
      const alturas: (number | null | undefined)[] = [300, 265, 250, 240];
      alturas[i] = ruim as number;
      assertEquals(decidirCompactacao(med(alturas)), SEM_COMPACTACAO, `nível ${i} = ${ruim}`);
    }
  }
  assertEquals(decidirCompactacao(med([300, 265])), SEM_COMPACTACAO); // faltam níveis
  assertEquals(decidirCompactacao(med([300, 265, 250, 240, 230, 220])), SEM_COMPACTACAO); // sobra nível
  assertEquals(decidirCompactacao(med([])), SEM_COMPACTACAO);
});

Deno.test("2 folhas com medida do fim inválida: recibo de sempre", () => {
  const altas = [446, 400, 397, 386, 400]; // nível 4 com fator 0,67: abaixo do piso, sem zoom
  const fim = (final: number | null | undefined, comAnterior: number | null | undefined) =>
    decidirCompactacao({ alturasPorNivel: altas, alturaFinalMm: final, alturaAnteriorEFinalMm: comAnterior });
  for (const ruim of [undefined, NaN, 0, -1]) assertEquals(fim(ruim, 120), SEM_COMPACTACAO, `fim = ${ruim}`);
  for (const ruim of [undefined, null, NaN, 0, -1]) assertEquals(fim(54, ruim), SEM_COMPACTACAO, `anterior + fim = ${ruim}`);
  // anterior + fim menor que o fim sozinho não faz sentido
  assertEquals(decidirCompactacao(med(altas, 54, 40)), SEM_COMPACTACAO);
});

Deno.test("recibo de sempre não muda o recibo; decisão nula também não", () => {
  assertEquals(SEM_COMPACTACAO.nivel, 0);
  assertEquals(SEM_COMPACTACAO.agrupamento, "nenhum");
  assertEquals(decisaoMudaRecibo(SEM_COMPACTACAO), false);
  assertEquals(decisaoMudaRecibo(null), false);
  assertEquals(decisaoMudaRecibo(undefined), false);
  assert(decisaoMudaRecibo({ nivel: 0, agrupamento: "final", motivo: "duasFolhas" }));
});

Deno.test("a decisão nunca escolhe nível que não cabe nem compacta quando cabe (varredura)", () => {
  for (let a0 = 150; a0 <= 450; a0 += 7) {
    const alturas = [a0, a0 * 0.88, a0 * 0.86, a0 * 0.81];
    const d = decidirCompactacao(med(alturas));
    if (d.motivo === "duasFolhas") {
      assertEquals(d.nivel, 0);
      assert(alturas.every((h) => h > LIMITE_UMA_FOLHA_MM));
      assert(fatorZoom(alturas[3]) === null, "2 folhas com zoom possível");
    } else if (d.nivel === 5) {
      assert(alturas.every((h) => h > LIMITE_UMA_FOLHA_MM));
      assert(d.fator! >= PISO_ZOOM && d.fator! <= 1 && alturas[3] * d.fator! <= LIMITE_UMA_FOLHA_MM);
    } else {
      assert(alturas[d.nivel] <= LIMITE_UMA_FOLHA_MM);
      for (let n = 0; n < d.nivel; n++) assert(alturas[n] > LIMITE_UMA_FOLHA_MM);
    }
  }
});

Deno.test("nível 4 (fotos menores) só quando nem o nível 3 cabe", () => {
  // medidas do harness: 4 a 6 fotos (nível 3 = 378,8) e 3 fotos (317,7)
  assertEquals(decidirCompactacao(med([446, 400, 397, 386, 265])), { nivel: 4, agrupamento: "nenhum", motivo: "compactado" });
  assertEquals(decidirCompactacao(med([446, 400, 397, 386, 270])).nivel, 4); // no limite ainda cabe
  // o nível 3 cabe: vale ele, mesmo com o nível 4 menor
  assertEquals(decidirCompactacao(med([300, 290, 280, 262, 200])).nivel, 3);
  assertEquals(decidirCompactacao(med([300, 265, 250, 240, 200])).nivel, 1);
  assertEquals(decidirCompactacao(med([217, 200, 198, 185, 150])).nivel, 0);
  assert(decisaoMudaRecibo(decidirCompactacao(med([446, 400, 397, 386, 265]))));
});

Deno.test("nem o nível 4 cabe e o zoom passaria do piso, ou ele não foi medido: a decisão de 2 folhas de sempre", () => {
  const hoje = { nivel: 0, agrupamento: "anteriorEFinal", motivo: "duasFolhas" };
  assertEquals(decidirCompactacao(med([446, 400, 397, 386, 386], 54, 186)), hoje); // fator 0,69
  for (const ruim of [null, undefined, NaN, Infinity, 0, -5]) {
    assertEquals(decidirCompactacao(med([446, 400, 397, 386, ruim as number], 54, 186)), hoje, `nível 4 = ${ruim}`);
  }
});

Deno.test("até o nível 3 a decisão é IGUAL à da main de antes do recibo (ed01264, 20 000 medidas sorteadas)", async () => {
  type Mod = typeof import("../../src/lib/ordemServico/compactacaoReciboPersonalizado.ts");
  const main = await importarDaMain<Mod>("src/lib/ordemServico/compactacaoReciboPersonalizado.ts");
  let semente = 20261210;
  const sorteio = () => ((semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648);
  const RUINS = [null, undefined, NaN, Infinity, 0, -3];
  const altura = (ruim: number) => (sorteio() < ruim ? RUINS[Math.floor(sorteio() * RUINS.length)] : 150 + sorteio() * 450);
  let nivel4 = 0;
  let iguais = 0;
  for (let i = 0; i < 20000; i++) {
    const a0 = altura(0.03);
    const caindo = sorteio() < 0.5; // metade com alturas decrescentes (como o recibo real), metade solta
    const tres = caindo && typeof a0 === "number" && a0 > 0
      ? [a0, a0 * (0.8 + sorteio() * 0.2), 0, 0].map((h, n, v) => (n < 2 ? h : (v[n - 1] as number) * (0.9 + sorteio() * 0.1)))
      : [a0, altura(0.03), altura(0.03), altura(0.03)];
    const a4 = altura(0.15);
    const final = sorteio() < 0.1 ? null : altura(0.05);
    const comAnterior = altura(0.05);
    const novo = decidirCompactacao({ alturasPorNivel: [...tres, a4], alturaFinalMm: final, alturaAnteriorEFinalMm: comAnterior });
    const antigo = main.decidirCompactacao({ alturasPorNivel: tres, alturaFinalMm: final, alturaAnteriorEFinalMm: comAnterior });
    const validas = tres.every((h) => typeof h === "number" && Number.isFinite(h) && h > 0);
    const nenhumCabe = validas && tres.every((h) => (h as number) > LIMITE_UMA_FOLHA_MM);
    const quatroCabe = typeof a4 === "number" && Number.isFinite(a4) && a4 > 0 && a4 <= LIMITE_UMA_FOLHA_MM;
    const fator = nenhumCabe && !quatroCabe ? fatorZoom(a4) : null;
    if (nenhumCabe && quatroCabe) {
      assertEquals(novo, { nivel: 4, agrupamento: "nenhum", motivo: "compactado" }, `#${i}`);
      nivel4++;
    } else if (fator !== null) {
      assertEquals(novo, { nivel: 5, agrupamento: "nenhum", motivo: "reduzido", fator }, `#${i}`);
    } else {
      assertEquals(novo, antigo, `#${i}: ${JSON.stringify([...tres, a4, final, comAnterior])}`);
      iguais++;
    }
  }
  // o sorteio passou pelos dois lados
  assert(nivel4 > 500 && iguais > 10000, `nível 4: ${nivel4}, iguais: ${iguais}`);
});

Deno.test("medição em mm pela largura da ÁREA, não do recibo (recibo reduzido)", () => {
  // área de 194 mm com 733 px; recibo de 1000 px de altura → 264,7 mm
  assertEquals(alturaEmMm({ width: 733, height: 1000 }, 733, 194)!.toFixed(1), "264.7");
  // recibo reduzido a 70%: largura E altura encolhem; a escala continua a da área
  assertEquals(alturaEmMm({ width: 513.1, height: 700 }, 733, 194)!.toFixed(1), "185.3");
  for (const [w, area] of [[0, 733], [733, 0], [-1, 733], [NaN, 733], [733, NaN]]) {
    assertEquals(alturaEmMm({ width: w, height: 1000 }, area, 194), null, `${w}/${area}`);
  }
  assertEquals(alturaEmMm({ width: 733, height: 1000 }, 733, 0), null);
});

Deno.test("a medição do recibo usa a largura da área (MedicaoReciboPersonalizado)", async () => {
  const fonte = await Deno.readTextFile(new URL("../../src/components/ordens/recibo-personalizado/MedicaoReciboPersonalizado.tsx", import.meta.url));
  assert(/const larguraArea = area\.getBoundingClientRect\(\)\.width;/.test(fonte), "largura da área");
  assert(/alturaEmMm\(recibo\.getBoundingClientRect\(\), larguraArea, LARGURA_UTIL_MM\)/.test(fonte), "alturaEmMm com a largura da área");
});

// ── nível 5 (zoom) ──

Deno.test("piso do zoom é 0,70 (8 pt × 0,70 = 5,6 pt no papel)", () => {
  assertEquals(PISO_ZOOM, 0.7);
});

Deno.test("fator do zoom: limite / altura em centésimos, sempre para baixo, nunca acima de 1", () => {
  assertEquals(fatorZoom(300), 0.9);
  assertEquals(fatorZoom(294.4), 0.91); // 0,917…
  assertEquals(fatorZoom(333.5), 0.8); // 0,8095…
  assertEquals(fatorZoom(271), 0.99); // 0,9963… nunca 1,00
  assertEquals(fatorZoom(385.7), 0.7); // 0,70002…
  assertEquals(fatorZoom(270), 1);
  assertEquals(fatorZoom(100), 1); // nunca acima de 1
  assertEquals(fatorZoom(300, 273), 0.91); // limite configurável
  for (let h = 271; h <= 386; h += 0.37) {
    const f = fatorZoom(h)!;
    assert(f <= 1 && f >= PISO_ZOOM, `${h}: ${f}`);
    assert(h * f <= LIMITE_UMA_FOLHA_MM + 1e-9, `${h} × ${f} passa do limite`);
    assert(h * (f + 0.01) > LIMITE_UMA_FOLHA_MM, `${h}: ${f} não é o maior centésimo que cabe`);
    assert(Math.abs(f * 100 - Math.round(f * 100)) < 1e-9, `${f}: mais de duas casas`);
  }
});

Deno.test("fator abaixo do piso (ou medida inválida) não aplica zoom", () => {
  assertEquals(fatorZoom(386), null); // 0,699…
  assertEquals(fatorZoom(444), null); // 0,60 (o pior caso)
  assertEquals(fatorZoom(1000), null);
  for (const ruim of [null, undefined, NaN, Infinity, -Infinity, 0, -300]) assertEquals(fatorZoom(ruim as number), null, `${ruim}`);
  assertEquals(fatorZoom(300, NaN), null);
  assertEquals(fatorZoom(300, 0), null);
  for (const ruim of [null, undefined, NaN, Infinity, 0, -1, 0.69, 0.6, 1.01, 2]) assertEquals(fatorValido(ruim as number), false, `${ruim}`);
  for (const bom of [0.7, 0.85, 1]) assertEquals(fatorValido(bom), true);
});

Deno.test("nível 5 (zoom) só quando nem o nível 4 cabe", () => {
  assertEquals(decidirCompactacao(med([449.7, 404.7, 397.6, 378.8, 294.4])), { nivel: 5, agrupamento: "nenhum", motivo: "reduzido", fator: 0.91 });
  assertEquals(decidirCompactacao(med([414.8, 362.3, 352.2, 333.5, 333.5])), { nivel: 5, agrupamento: "nenhum", motivo: "reduzido", fator: 0.8 });
  // o nível 4 cabe: vale ele (sem zoom)
  assertEquals(decidirCompactacao(med([352.6, 315.2, 315.2, 299.9, 215.6])), { nivel: 4, agrupamento: "nenhum", motivo: "compactado" });
  // níveis 0 a 3 cabem: os de sempre, sem fator
  assertEquals(decidirCompactacao(med([300, 290, 280, 262, 262])), { nivel: 3, agrupamento: "nenhum", motivo: "compactado" });
  assertEquals(decidirCompactacao(med([217, 200, 198, 185, 185])), { nivel: 0, agrupamento: "nenhum", motivo: "cabe" });
  // abaixo do piso: 2 folhas, como antes (pior caso: nível 4 = 444 → 0,60)
  assertEquals(decidirCompactacao(med([619.9, 560.5, 550.4, 528.4, 444], 54, 186)), { nivel: 0, agrupamento: "anteriorEFinal", motivo: "duasFolhas" });
  assert(decisaoMudaRecibo(decidirCompactacao(med([449.7, 404.7, 397.6, 378.8, 294.4]))));
});

Deno.test("zoom conferido: só vale se a altura MEDIDA já reduzida couber; senão 2 folhas", () => {
  const medidas = med([449.7, 404.7, 397.6, 378.8, 294.4], 54, 186);
  const zoom = decidirCompactacao(medidas);
  const duasFolhas = { nivel: 0, agrupamento: "anteriorEFinal", motivo: "duasFolhas" };
  assertEquals(confirmarZoom(zoom, 268.4, medidas), zoom);
  assertEquals(confirmarZoom(zoom, 270, medidas), zoom);
  assertEquals(confirmarZoom(zoom, 270.2, medidas), duasFolhas); // a conta dizia que cabia; a medida, não
  assertEquals(confirmarZoom(zoom, 294.4, medidas), duasFolhas); // navegador sem zoom (Firefox < 126)
  for (const ruim of [null, undefined, NaN, Infinity, 0, -1]) assertEquals(confirmarZoom(zoom, ruim as number, medidas), duasFolhas, `${ruim}`);
  // fator ruim nunca passa, mesmo com a medida boa
  for (const fator of [0.6, 1.2, NaN, undefined]) assertEquals(confirmarZoom({ ...zoom, fator }, 200, medidas), duasFolhas, `fator ${fator}`);
  // decisões sem zoom passam sem mudar
  for (const d of [SEM_COMPACTACAO, { nivel: 4, agrupamento: "nenhum", motivo: "compactado" } as const, duasFolhas as never]) {
    assertEquals(confirmarZoom(d, 999, medidas), d);
  }
});

Deno.test("níveis 0 a 4: decisão IGUAL à do commit 2 (a9ea29f) em 20 000 medidas sorteadas; zoom só em [0,70; 1]", async () => {
  type Mod = typeof import("../../src/lib/ordemServico/compactacaoReciboPersonalizado.ts");
  const commit2 = await importarDe<Mod>(COMMIT_NIVEL_4, "src/lib/ordemServico/compactacaoReciboPersonalizado.ts");
  let semente = 777;
  const sorteio = () => ((semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648);
  const RUINS = [null, undefined, NaN, Infinity, 0, -3];
  const altura = (ruim: number) => (sorteio() < ruim ? RUINS[Math.floor(sorteio() * RUINS.length)] : 150 + sorteio() * 450);
  let comZoom = 0, iguais = 0;
  for (let i = 0; i < 20000; i++) {
    const alturas = [altura(0.03), altura(0.03), altura(0.03), altura(0.03), altura(0.1)];
    const final = sorteio() < 0.1 ? null : altura(0.05);
    const comAnterior = altura(0.05);
    const m = { alturasPorNivel: alturas, alturaFinalMm: final, alturaAnteriorEFinalMm: comAnterior };
    const novo = decidirCompactacao(m);
    const antes = commit2.decidirCompactacao(m);
    if (novo.nivel === 5) {
      comZoom++;
      assert(fatorValido(novo.fator), `#${i}: fator ${novo.fator}`);
      assert(antes.nivel === 0 && antes.motivo !== "cabe", `#${i}: zoom onde o commit 2 já resolvia (${JSON.stringify(antes)})`);
      assert((alturas[4] as number) * novo.fator! <= LIMITE_UMA_FOLHA_MM + 1e-9);
    } else {
      assertEquals(novo, antes, `#${i}: ${JSON.stringify(m)}`);
      assertEquals(novo.fator, undefined);
      iguais++;
    }
  }
  assert(comZoom > 500 && iguais > 10000, `zoom: ${comZoom}, iguais: ${iguais}`);
});

Deno.test("a medição confere o zoom com a altura medida de novo (MedicaoReciboPersonalizado)", async () => {
  const fonte = await Deno.readTextFile(new URL("../../src/components/ordens/recibo-personalizado/MedicaoReciboPersonalizado.tsx", import.meta.url));
  assert(/const alturaReduzida = await medirReduzido\(area, /.test(fonte), "mede de novo a cópia reduzida");
  assert(/return concluir\(confirmarZoom\(decisao, alturaReduzida, atual\)\);/.test(fonte), "decide com a medida reduzida");
  assert(/alturaEmMm\(recibo\.getBoundingClientRect\(\), area\.getBoundingClientRect\(\)\.width, LARGURA_UTIL_MM\)/.test(fonte), "medida reduzida pela largura da área");
});

Deno.test("o PDF do iPhone recebe o fator (reduz a imagem, não usa zoom)", async () => {
  const fonte = await Deno.readTextFile(new URL("../../src/components/ordens/ImpressaoOrdemServico.tsx", import.meta.url));
  assert(fonte.includes("gerarPDFReciboPersonalizado(recibo, { fator: compactacaoRecibo?.fator })"));
  const pdf = await Deno.readTextFile(new URL("../../src/lib/ordemServico/pdfReciboPersonalizado.ts", import.meta.url));
  assert(/pdf\.addImage\(jpeg, "JPEG", reduzida\.x, reduzida\.y, reduzida\.largura, reduzida\.altura/.test(pdf));
  assert(!/zoom/.test(pdf.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")), "PDF do iPhone mexendo em zoom");
});

// PDF do iPhone: os cortes são o começo de cada filho do recibo. Agrupado, o fim
// (anterior + termo + assinaturas) é UM filho — a página só quebra antes dele.
import { quebrasDePagina } from "../../src/lib/ordemServico/paginasReciboPersonalizado.ts";

Deno.test("PDF do iPhone: bloco final agrupado vai inteiro para a folha 2", () => {
  // cenário "com fotos" medido: blocos começam em 0, 28.8, 59.8, 82.1, 117.6, 135.6, 193.9, 259.7; o grupo final
  // (fotos 132.1 + termo 28.6 + assinaturas 25.5 + espaços) começa em 259.7 e termina em 446.1.
  const paginas = quebrasDePagina(446.1, [0, 28.8, 59.8, 82.1, 117.6, 135.6, 193.9, 259.7]);
  assertEquals(paginas, [[0, 259.7], [259.7, 446.1]]);
  // sem agrupar, termo e assinaturas seriam cortes próprios e a folha 2 poderia ficar só com eles
  const soltos = quebrasDePagina(446.1, [0, 28.8, 59.8, 82.1, 117.6, 135.6, 193.9, 259.7, 394.6, 420.6]);
  assertEquals(soltos[0], [0, 259.7]);
});
