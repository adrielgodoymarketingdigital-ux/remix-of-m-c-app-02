// deno test supabase/functions/_shared/fiscal/
// Cifra dos segredos fiscais: ida e volta, IV novo a cada gravação, adulteração
// detectada e chave mestra ausente/inválida falhando fechado. Valores FALSOS.
import { assert, assertEquals, assertNotEquals, assertRejects } from "jsr:@std/assert@1";
import { cifrar, decifrar, ErroCifra, importarChaveMestra, pareceCifrado } from "./cifra.ts";
import { MARCADOR_TITULAR, PREFIXO_RESERVA } from "./acesso.ts";

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
/** Chave de teste: 32 bytes fixos e óbvios (não é segredo de lugar nenhum). */
const CHAVE_TESTE = b64(new Uint8Array(32).map((_, i) => i));
const OUTRA_CHAVE = b64(new Uint8Array(32).fill(7));
const SEGREDO = "chave-falsa-de-teste-0000";

Deno.test("ida e volta: decifra o que cifrou, no formato v1:iv:cifrado", async () => {
  const k = await importarChaveMestra(CHAVE_TESTE);
  const c = await cifrar(SEGREDO, k, "cfg-1");
  assert(pareceCifrado(c));
  assertEquals(c.split(":")[0], "v1");
  assert(!c.includes(SEGREDO));
  assertEquals(await decifrar(c, k, "cfg-1"), SEGREDO);
});

Deno.test("IV diferente a cada gravação (mesmo texto, cifrados diferentes)", async () => {
  const k = await importarChaveMestra(CHAVE_TESTE);
  const a = await cifrar(SEGREDO, k, "cfg-1");
  const b = await cifrar(SEGREDO, k, "cfg-1");
  assertNotEquals(a, b);
  assertNotEquals(a.split(":")[1], b.split(":")[1]);
  assertEquals(await decifrar(b, k, "cfg-1"), SEGREDO);
});

Deno.test("adulteração detectada: cifrado, IV, contexto ou chave errados", async () => {
  const k = await importarChaveMestra(CHAVE_TESTE);
  const c = await cifrar(SEGREDO, k, "cfg-1");
  const [v, iv, dados] = c.split(":");
  const bytes = Uint8Array.from(atob(dados), (ch) => ch.charCodeAt(0));
  bytes[0] ^= 1;
  await assertRejects(() => decifrar(`${v}:${iv}:${b64(bytes)}`, k, "cfg-1"), ErroCifra);
  const ivBytes = Uint8Array.from(atob(iv), (ch) => ch.charCodeAt(0));
  ivBytes[0] ^= 1;
  await assertRejects(() => decifrar(`${v}:${b64(ivBytes)}:${dados}`, k, "cfg-1"), ErroCifra);
  // Copiado para outra loja (contexto diferente): recusa.
  await assertRejects(() => decifrar(c, k, "cfg-2"), ErroCifra);
  await assertRejects(async () => decifrar(c, await importarChaveMestra(OUTRA_CHAVE), "cfg-1"), ErroCifra);
  await assertRejects(() => decifrar(`v2:${iv}:${dados}`, k, "cfg-1"), ErroCifra);
  await assertRejects(() => decifrar("reserva:2026-12-16T00:00:00.000Z", k, "cfg-1"), ErroCifra);
});

Deno.test("chave mestra ausente ou inválida: falha fechada (ErroCifra)", async () => {
  for (const ruim of [undefined, null, "", "   ", "não é base64!", b64(new Uint8Array(16)), b64(new Uint8Array(31)), b64(new Uint8Array(33))]) {
    await assertRejects(() => importarChaveMestra(ruim), ErroCifra, undefined, String(ruim));
  }
});

Deno.test("marcador da titular e reserva NUNCA passam por valor cifrado", async () => {
  assertEquals(MARCADOR_TITULAR, "titular:v1");
  assertEquals(pareceCifrado(MARCADOR_TITULAR), false);
  assertEquals(pareceCifrado(`${PREFIXO_RESERVA}2026-12-16T00:00:00.000Z`), false);
  const k = await importarChaveMestra(CHAVE_TESTE);
  await assertRejects(() => decifrar(MARCADOR_TITULAR, k, "cfg-1"), ErroCifra);
});
