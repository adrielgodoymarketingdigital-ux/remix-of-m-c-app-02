// deno test scripts/testes-fiscal/copiaNotaTela.test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { arquivosParaBaixar, copiaPendente, nomeArquivoNota, origemArquivoNota } from "../../src/lib/fiscal/copiaNota.ts";

const nota = (status: "autorizada" | "cancelada" | "processando", antigos = true) =>
  ({ status, xml_url: antigos ? "velho/a.xml" : null, pdf_url: antigos ? "velho/a.pdf" : null });
const copias = [{ tipo: "xml" as const, caminho: "u/n/xml.xml" }, { tipo: "pdf" as const, caminho: "u/n/pdf.pdf" }];

Deno.test("prefere a cópia nova; sem ela, o arquivo antigo", () => {
  assertEquals(origemArquivoNota(nota("autorizada"), copias, "xml"), { bucket: "notas-fiscais-arquivos", caminho: "u/n/xml.xml" });
  assertEquals(origemArquivoNota(nota("autorizada"), [], "xml"), { bucket: "notas-fiscais", caminho: "velho/a.xml" });
  assertEquals(origemArquivoNota(nota("autorizada", false), [], "pdf"), null);
});

Deno.test("botões: só autorizada ou cancelada; XML do cancelamento quando existe", () => {
  assertEquals(arquivosParaBaixar(nota("processando"), copias), []);
  assertEquals(arquivosParaBaixar(null, copias), []);
  assertEquals(arquivosParaBaixar(nota("autorizada"), null), ["pdf", "xml"]);
  assertEquals(arquivosParaBaixar(nota("cancelada"), [...copias, { tipo: "xml_cancelamento", caminho: "u/n/c.xml" }]), ["pdf", "xml", "xml_cancelamento"]);
});

Deno.test("cópia pendente: falta XML ou PDF; sem a lista não afirma nada", () => {
  assertEquals(copiaPendente(nota("autorizada"), []), true);
  assertEquals(copiaPendente(nota("cancelada"), copias.slice(0, 1)), true);
  assertEquals(copiaPendente(nota("autorizada"), copias), false);
  assertEquals(copiaPendente(nota("autorizada"), null), false);
  assertEquals(copiaPendente(nota("processando"), []), false);
});

Deno.test("nome do arquivo", () => {
  assertEquals(nomeArquivoNota("NFS-e", "123", "xml"), "NFS-e-123.xml");
  assertEquals(nomeArquivoNota("NFC-e", null, "pdf"), "NFC-e.pdf");
  assertEquals(nomeArquivoNota("NFS-e", "1/2", "xml_cancelamento"), "NFS-e-12-cancelamento.xml");
});
