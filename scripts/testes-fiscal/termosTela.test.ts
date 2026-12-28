// deno test --no-check scripts/testes-fiscal/termosTela.test.ts
// Regras puras da caixa de termos (src/lib/fiscal/termos.ts): a tela usa o MESMO
// texto, versão e hash do servidor (arquivo único), e o botão só libera marcado.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { aceiteVale, dataBrasilia, hashTermos, podeAceitarTermos, TEXTO_TERMOS_FISCAIS, VERSAO_TERMOS_FISCAIS } from "../../src/lib/fiscal/termos.ts";
import * as servidor from "../../supabase/functions/_shared/fiscal/termosFiscais.ts";

Deno.test("tela e servidor: mesmo texto, mesma versão, mesmo hash", async () => {
  assertEquals(TEXTO_TERMOS_FISCAIS, servidor.TEXTO_TERMOS_FISCAIS);
  assertEquals(VERSAO_TERMOS_FISCAIS, servidor.VERSAO_TERMOS_FISCAIS);
  assertEquals(await hashTermos(), await servidor.hashTermos());
});

Deno.test("podeAceitarTermos: só marcado, sem envio em andamento e ainda não aceito", () => {
  assertEquals(podeAceitarTermos({ marcado: true, enviando: false, jaAceito: false }), true);
  assertEquals(podeAceitarTermos({ marcado: false, enviando: false, jaAceito: false }), false);
  assertEquals(podeAceitarTermos({ marcado: true, enviando: true, jaAceito: false }), false);
  assertEquals(podeAceitarTermos({ marcado: true, enviando: false, jaAceito: true }), false);
});

Deno.test("aceite de versão antiga não vale depois que o texto muda", async () => {
  const atual = { versao: VERSAO_TERMOS_FISCAIS, hash: await hashTermos() };
  assert(aceiteVale({ versao: VERSAO_TERMOS_FISCAIS, hash_sha256: atual.hash }, atual));
  assert(!aceiteVale({ versao: VERSAO_TERMOS_FISCAIS, hash_sha256: await hashTermos("texto antigo") }, atual));
});

Deno.test("dataBrasilia: instante perto da meia-noite UTC cai no dia de Brasília", () => {
  assertEquals(dataBrasilia("2026-12-29T01:30:00Z"), "28/12/2026");
  assertEquals(dataBrasilia("2026-12-28T15:00:00Z"), "28/12/2026");
  assertEquals(dataBrasilia(null), "");
  assertEquals(dataBrasilia("lixo"), "");
});
