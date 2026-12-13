// deno test --no-check scripts/testes-compra-celular/
// Roda as funções reais de src/lib/origem/formularioCompra.ts e de
// src/lib/origem/fluxoCompra.ts (Registrar Nova Compra no celular).
// Caso real (dez/2026): cliente cadastrou 21 vendedores e 27 aparelhos pelas
// janelas de "+ Novo", mas só 1 compra foi gravada: o botão ficava no fim do
// formulário, o aviso de campo faltando era só um toast, o diálogo fechava sem
// avisar e o botão podia ficar preso em "Aguarde o envio da foto...".
// Dados 100% fictícios.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  PERGUNTA_SAIR_SEM_COMPRA,
  abasComPendencia,
  camposFaltando,
  deveConfirmarSaida,
  enviarArquivoComLimite,
  enviarLote,
  envioFalhou,
  listarRotulos,
  mensagemFalhaEnvio,
} from "../../src/lib/origem/formularioCompra.ts";
import { idsParaTentativa } from "../../src/lib/origem/fluxoCompra.ts";

const completo = {
  tipo_origem: "terceiro",
  pessoa_id: "pessoa-1",
  fornecedor_id: "",
  dispositivo_id: "disp-1",
  data_compra: "2026-12-12",
  valor_pago: "350,00",
  forma_pagamento: "pix",
  condicao_aparelho: "usado",
};

// ── Campos obrigatórios ───────────────────────────────────────────────────

Deno.test("formulário completo não tem pendência", () => {
  assertEquals(camposFaltando(completo), []);
});

Deno.test("lista o que falta na ordem da tela e marca a aba Dados", () => {
  const f = camposFaltando({ ...completo, pessoa_id: "", dispositivo_id: "", valor_pago: "  ", condicao_aparelho: "" });
  assertEquals(f.map((c) => c.rotulo), ["Pessoa", "Dispositivo", "Valor pago", "Condição do aparelho"]);
  assertEquals([...abasComPendencia(f)], ["compra"]);
  assertEquals(listarRotulos(f), "Pessoa, Dispositivo, Valor pago e Condição do aparelho");
});

Deno.test("todos os obrigatórios vazios: origem, pessoa, dispositivo, data, valor, forma e condição", () => {
  const f = camposFaltando({});
  assertEquals(f.map((c) => c.campo), [
    "tipo_origem", "dispositivo_id", "data_compra", "valor_pago", "forma_pagamento", "condicao_aparelho",
  ]);
  const terceiro = camposFaltando({ tipo_origem: "terceiro" });
  assertEquals(terceiro.map((c) => c.campo), [
    "pessoa_id", "dispositivo_id", "data_compra", "valor_pago", "forma_pagamento", "condicao_aparelho",
  ]);
});

Deno.test("pessoa só na origem terceiro, fornecedor só na origem fornecedor", () => {
  assertEquals(camposFaltando({ ...completo, tipo_origem: "fornecedor", pessoa_id: "" }).map((c) => c.campo), ["fornecedor_id"]);
  assertEquals(camposFaltando({ ...completo, tipo_origem: "fornecedor", fornecedor_id: "f-1", pessoa_id: "" }), []);
});

Deno.test("modo inline não exige dispositivo (vinculado depois)", () => {
  assertEquals(camposFaltando({ ...completo, dispositivo_id: "" }, { modoInline: true }), []);
});

Deno.test("só campos da parte de cima: nenhuma aba marcada", () => {
  const f = camposFaltando({ ...completo, pessoa_id: "" });
  assertEquals(abasComPendencia(f).size, 0);
  assertEquals(listarRotulos(f), "Pessoa");
});

// ── Sair sem registrar ────────────────────────────────────────────────────

Deno.test("pergunta ao sair quando criou vendedor ou aparelho e não gravou a compra", () => {
  assert(deveConfirmarSaida({ pessoaCriadaId: "pessoa-nova", dispositivosCriados: 0, compraGravada: false }));
  assert(deveConfirmarSaida({ pessoaCriadaId: null, dispositivosCriados: 1, compraGravada: false }));
  assert(deveConfirmarSaida({ pessoaCriadaId: "p", dispositivosCriados: 3, compraGravada: false }));
  assertEquals(
    PERGUNTA_SAIR_SEM_COMPRA,
    "Você cadastrou vendedor ou aparelho, mas ainda não registrou a compra. Sair mesmo assim?",
  );
});

Deno.test("não pergunta sem nada criado, nem depois de gravar a compra", () => {
  assertEquals(deveConfirmarSaida({ compraGravada: false }), false);
  assertEquals(deveConfirmarSaida({ pessoaCriadaId: null, dispositivosCriados: 0, compraGravada: false }), false);
  assertEquals(deveConfirmarSaida({ pessoaCriadaId: "p", dispositivosCriados: 2, compraGravada: true }), false);
});

Deno.test("sem regressão (23a5c4e): nova tentativa reaproveita pessoa e dispositivo criados na sessão", () => {
  const criados = { pessoaId: "pessoa-criada", dispositivoId: "disp-criado" };
  assertEquals(
    idsParaTentativa({ tipo_origem: "terceiro", pessoa_id: "", dispositivo_id: "" }, criados),
    { pessoaId: "pessoa-criada", dispositivoId: "disp-criado" },
  );
  assertEquals(
    idsParaTentativa({ tipo_origem: "terceiro", pessoa_id: "escolhida", dispositivo_id: "escolhido" }, criados),
    { pessoaId: "escolhida", dispositivoId: "escolhido" },
  );
});

// ── Envio de foto: o botão sempre é liberado ──────────────────────────────

const nuncaTermina = <T>() => new Promise<T>(() => {});

/** Simula o componente: "enviando" liga, roda o lote, desliga no finally. */
async function simularEnvio<T>(enviar: () => Promise<T>, opcoes: { ms: number; signal?: AbortSignal }) {
  let enviando = true;
  let resultado;
  try {
    resultado = await enviarLote(["foto-1.jpg"], () => enviar(), { msPorItem: opcoes.ms, signal: opcoes.signal });
  } finally {
    enviando = false;
  }
  return { enviando, resultado };
}

Deno.test("upload que nunca responde: tempo esgotado libera o botão", async () => {
  const { enviando, resultado } = await simularEnvio(nuncaTermina, { ms: 30 });
  assertEquals(enviando, false);
  assertEquals(resultado.enviados, []);
  assertEquals(resultado.falhas, [{ item: "foto-1.jpg", motivo: "tempo_esgotado" }]);
  assertEquals(resultado.cancelado, false);
});

Deno.test("upload com erro libera o botão e informa a falha", async () => {
  const { enviando, resultado } = await simularEnvio(() => Promise.reject(new Error("storage 500")), { ms: 1000 });
  assertEquals(enviando, false);
  assertEquals(resultado.falhas[0].motivo, "erro");
});

Deno.test("upload que lança na hora (síncrono) também libera", async () => {
  const r = await enviarArquivoComLimite(() => { throw new Error("quebrou"); }, { ms: 1000, etapa: "x" });
  assert(envioFalhou(r));
  assertEquals(r.motivo, "erro");
});

Deno.test("cancelar envio libera na hora, sem esperar o limite de tempo", async () => {
  const controle = new AbortController();
  const inicio = Date.now();
  setTimeout(() => controle.abort(), 10);
  const { enviando, resultado } = await simularEnvio(nuncaTermina, { ms: 60_000, signal: controle.signal });
  assertEquals(enviando, false);
  assertEquals(resultado.cancelado, true);
  assert(Date.now() - inicio < 5_000);
});

Deno.test("foto que chega depois de descartada vai para a limpeza, não para a compra", async () => {
  let entregar: (v: string) => void = () => {};
  const tardia = new Promise<string>((ok) => { entregar = ok; });
  const limpos: string[] = [];
  const r = await enviarArquivoComLimite(() => tardia, { ms: 20, etapa: "Enviar", aoTerminarTarde: (v) => limpos.push(v) });
  assert(envioFalhou(r));
  assertEquals(r.motivo, "tempo_esgotado");
  entregar("caminho/da-foto.jpg");
  await new Promise((ok) => setTimeout(ok, 0));
  assertEquals(limpos, ["caminho/da-foto.jpg"]);
});

Deno.test("lote: a que trava é descartada e as outras seguem", async () => {
  const r = await enviarLote(
    ["a", "trava", "c"],
    (item) => (item === "trava" ? nuncaTermina<string>() : Promise.resolve(`url-${item}`)),
    { msPorItem: 20 },
  );
  assertEquals(r.enviados, ["url-a", "url-c"]);
  assertEquals(r.falhas, [{ item: "trava", motivo: "tempo_esgotado" }]);
});

Deno.test("envio que deu certo devolve o valor", async () => {
  const r = await enviarArquivoComLimite(() => Promise.resolve("url-ok"), { ms: 1000, etapa: "x" });
  assert(!envioFalhou(r));
  assertEquals(r.valor, "url-ok");
});

Deno.test("mensagens claras e que deixam registrar sem o arquivo", () => {
  assert(mensagemFalhaEnvio("Foto", "tempo_esgotado").includes("demorou demais"));
  assert(mensagemFalhaEnvio("Foto", "tempo_esgotado").includes("registre a compra sem esse arquivo"));
  assert(mensagemFalhaEnvio("Documento (frente)", "erro").startsWith("Documento (frente): não foi possível enviar"));
  assert(mensagemFalhaEnvio("Foto", "cancelado").includes("registrar a compra sem esse arquivo"));
});
