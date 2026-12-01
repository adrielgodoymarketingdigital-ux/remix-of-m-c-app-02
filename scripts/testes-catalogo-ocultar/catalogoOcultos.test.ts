// deno test --no-check --no-lock scripts/testes-catalogo-ocultar/
// Catálogo de Dispositivos: itens OCULTOS da criação de OS
// (src/lib/ordemServico/catalogoOcultos.ts + opcoesCatalogoDispositivo.ts). Sem rede.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  CONJUNTO_VAZIO,
  casaBusca,
  chaveOcultacao,
  ehOpcaoManual,
  filtrarOpcoesOcultas,
  filtrarTiposOcultos,
  linhaOcultacao,
  linhasDaChave,
  marcaOculta,
  montarConjuntoOcultos,
  nomeExisteNaLista,
  ocultacoesOrfas,
  ocultoDiretamente,
  ocultoEfetivo,
  paiQueOculta,
  tiposVisiveisRestantes,
  type LinhaOcultacao,
} from "../../src/lib/ordemServico/catalogoOcultos.ts";
import { opcoesCatalogoDispositivo } from "../../src/lib/ordemServico/opcoesCatalogoDispositivo.ts";
import {
  OPCAO_OUTRA,
  OPCAO_OUTRA_COR,
  OPCAO_OUTRO_MODELO,
  TIPOS_DISPOSITIVO_OS,
  getCoresPorMarca,
  getMarcasPorTipo,
  getModelosPorMarca,
} from "../../src/data/catalogoDispositivos.ts";

const L = (nivel: LinhaOcultacao["nivel"], nome: string, tipo: string | null = null, marca: string | null = null): LinhaOcultacao => ({
  nivel,
  nome,
  tipo_valor: tipo,
  marca_nome: marca,
});
const SEM_CUSTOM = { marcas: [] as string[], modelos: [] as string[], cores: [] as string[] };

Deno.test("catálogo fixo usado no teste existe (senão os testes não provam nada)", () => {
  assert(getMarcasPorTipo("Celular").includes("Samsung"));
  assert(getModelosPorMarca("Celular", "Apple").includes("iPhone 13"));
  assert(getCoresPorMarca("Celular", "Apple").length > 0);
  assert(getMarcasPorTipo("Tablet").includes("Apple"));
});

Deno.test("chave: nivel + tipo + marca + nome, sem caixa, espaço extra nem acento", () => {
  assertEquals(chaveOcultacao("tipo", "Celular"), "tipo|celular");
  assertEquals(chaveOcultacao("marca", "  SAMSUNG ", { tipoValor: "Celular" }), "marca|celular|samsung");
  assertEquals(chaveOcultacao("modelo", "iPhone   13", { tipoValor: "Celular", marcaNome: "Apple" }), "modelo|celular|apple|iphone 13");
  assertEquals(chaveOcultacao("cor", "Azul-Céu", { tipoValor: "Celular", marcaNome: "Apple" }), chaveOcultacao("cor", "azul-ceu", { tipoValor: "celular", marcaNome: "APPLE" }));
  assertEquals(chaveOcultacao("tipo", "Relógio"), chaveOcultacao("tipo", "relogio"));
  // modelo e cor com o mesmo nome NÃO são a mesma chave; nem o mesmo modelo em outra marca
  assert(chaveOcultacao("modelo", "X", { tipoValor: "Celular", marcaNome: "A" }) !== chaveOcultacao("cor", "X", { tipoValor: "Celular", marcaNome: "A" }));
  assert(chaveOcultacao("modelo", "X", { tipoValor: "Celular", marcaNome: "A" }) !== chaveOcultacao("modelo", "X", { tipoValor: "Celular", marcaNome: "B" }));
  assert(chaveOcultacao("marca", "Apple", { tipoValor: "Celular" }) !== chaveOcultacao("marca", "Apple", { tipoValor: "Tablet" }));
});

Deno.test("ocultação gravada com outra caixa/acento vale para o item fixo", () => {
  const c = montarConjuntoOcultos([L("marca", "samsung", "celular"), L("modelo", "IPHONE 13", "Celular", "apple")]);
  assert(ocultoDiretamente(c, "marca", "Samsung", { tipoValor: "Celular" }));
  assert(ocultoDiretamente(c, "modelo", "iPhone 13", { tipoValor: "Celular", marcaNome: "Apple" }));
  assert(!ocultoDiretamente(c, "modelo", "iPhone 13 Pro", { tipoValor: "Celular", marcaNome: "Apple" }));
});

Deno.test("opções manuais nunca são ocultas, nem gravadas por engano", () => {
  for (const o of [OPCAO_OUTRA, OPCAO_OUTRO_MODELO, OPCAO_OUTRA_COR]) assert(ehOpcaoManual(o));
  const c = montarConjuntoOcultos([L("marca", OPCAO_OUTRA, "Celular"), L("modelo", OPCAO_OUTRO_MODELO, "Celular", "Apple")]);
  assertEquals(c.size, 0);
  const lista = [OPCAO_OUTRA, "Samsung"];
  const c2 = montarConjuntoOcultos([L("tipo", "Celular")]); // tipo oculto esconde TODAS as marcas
  assertEquals(filtrarOpcoesOcultas(lista, c2, "marca", { tipoValor: "Celular" }).visiveis, [OPCAO_OUTRA]);
});

Deno.test("sem ocultação: lista igual (mesma ordem)", () => {
  const marcas = getMarcasPorTipo("Celular");
  assertEquals(filtrarOpcoesOcultas(marcas, CONJUNTO_VAZIO, "marca", { tipoValor: "Celular" }), { visiveis: marcas, ocultasMantidas: [] });
  const antes = opcoesCatalogoDispositivo("Celular", "Apple", SEM_CUSTOM);
  const depois = opcoesCatalogoDispositivo("Celular", "Apple", SEM_CUSTOM, { conjunto: CONJUNTO_VAZIO, atuais: { marca: "Apple" } });
  assertEquals(depois, antes);
});

Deno.test("ocultar uma marca: some só ela, na ordem original", () => {
  const c = montarConjuntoOcultos([L("marca", "Samsung", "Celular")]);
  const r = filtrarOpcoesOcultas(getMarcasPorTipo("Celular"), c, "marca", { tipoValor: "Celular" });
  assertEquals(r.visiveis, getMarcasPorTipo("Celular").filter((m) => m !== "Samsung"));
  // a mesma marca em outro tipo continua
  assert(filtrarOpcoesOcultas(getMarcasPorTipo("Tablet"), c, "marca", { tipoValor: "Tablet" }).visiveis.includes("Samsung"));
});

Deno.test("hierarquia: tipo oculto esconde marcas, modelos e cores dele", () => {
  const c = montarConjuntoOcultos([L("tipo", "Celular")]);
  assert(marcaOculta(c, "Celular", "Apple"));
  assert(ocultoEfetivo(c, "modelo", "iPhone 13", { tipoValor: "Celular", marcaNome: "Apple" }));
  assert(ocultoEfetivo(c, "cor", "Preto", { tipoValor: "Celular", marcaNome: "Apple" }));
  // mas não foi gravado nenhum filho
  assert(!ocultoDiretamente(c, "marca", "Apple", { tipoValor: "Celular" }));
  assertEquals(paiQueOculta(c, "modelo", { tipoValor: "Celular", marcaNome: "Apple" }), "tipo");
  // outro tipo intacto
  assert(!marcaOculta(c, "Tablet", "Apple"));
});

Deno.test("hierarquia: marca oculta esconde os modelos e cores dela (e só dela)", () => {
  const c = montarConjuntoOcultos([L("marca", "Apple", "Celular")]);
  const r = opcoesCatalogoDispositivo("Celular", "Apple", { marcas: [], modelos: ["iPhone Loja"], cores: ["Cor Loja"] }, { conjunto: c });
  assertEquals([r.modelos, r.modelosCustom, r.cores, r.coresCustom], [[], [], [], []]);
  assertEquals(paiQueOculta(c, "cor", { tipoValor: "Celular", marcaNome: "Apple" }), "marca");
  const s = opcoesCatalogoDispositivo("Celular", "Samsung", SEM_CUSTOM, { conjunto: c });
  assertEquals(s.modelos, getModelosPorMarca("Celular", "Samsung"));
});

Deno.test("hierarquia: reexibir o pai devolve os filhos que não foram ocultados um a um", () => {
  const linhas = [L("marca", "Apple", "Celular"), L("modelo", "iPhone 13", "Celular", "Apple")];
  const comPai = montarConjuntoOcultos(linhas);
  assertEquals(opcoesCatalogoDispositivo("Celular", "Apple", SEM_CUSTOM, { conjunto: comPai }).modelos, []);
  // "Mostrar" a marca = apagar só a linha dela
  const semPai = montarConjuntoOcultos(linhas.filter((l) => l.nivel !== "marca"));
  const modelos = opcoesCatalogoDispositivo("Celular", "Apple", SEM_CUSTOM, { conjunto: semPai }).modelos;
  assertEquals(modelos, getModelosPorMarca("Celular", "Apple").filter((m) => m !== "iPhone 13"));
});

Deno.test("edição: valor atual oculto continua na lista e vai para ocultasMantidas", () => {
  const c = montarConjuntoOcultos([L("modelo", "iPhone 13", "Celular", "Apple"), L("cor", "Preto", "Celular", "Apple")]);
  const r = opcoesCatalogoDispositivo("Celular", "Apple", SEM_CUSTOM, { conjunto: c, atuais: { marca: "Apple", modelo: "iPhone 13", cor: "Preto" } });
  assert(r.modelos.includes("iPhone 13"));
  assertEquals(r.modelosOcultosMantidos, ["iPhone 13"]);
  // mesma posição da lista original
  assertEquals(r.modelos, getModelosPorMarca("Celular", "Apple"));
  if (getCoresPorMarca("Celular", "Apple").includes("Preto")) assertEquals(r.coresOcultasMantidas, ["Preto"]);
  // quem está criando (sem valor atual) não vê
  const novo = opcoesCatalogoDispositivo("Celular", "Apple", SEM_CUSTOM, { conjunto: c, atuais: { marca: "Apple" } });
  assert(!novo.modelos.includes("iPhone 13"));
  assertEquals(novo.modelosOcultosMantidos, []);
});

Deno.test("edição com o TIPO oculto: a marca/modelo atuais ficam, o resto some", () => {
  const c = montarConjuntoOcultos([L("tipo", "Tablet")]);
  const r = opcoesCatalogoDispositivo("Tablet", "Apple", SEM_CUSTOM, { conjunto: c, atuais: { marca: "Apple", modelo: "iPad (7ª geração)" } });
  assertEquals(r.marcas, ["Apple"]);
  assertEquals(r.marcasOcultasMantidas, ["Apple"]);
  assertEquals(r.marcaEhTextoLivre, false);
  assertEquals(r.modelos, ["iPad (7ª geração)"]);
  const t = filtrarTiposOcultos(TIPOS_DISPOSITIVO_OS, [], c, "Tablet");
  assert(t.fixos.some((x) => x.value === "Tablet"));
  assertEquals(t.ocultosMantidos, ["Tablet"]);
  const novo = filtrarTiposOcultos(TIPOS_DISPOSITIVO_OS, [], c, "");
  assert(!novo.fixos.some((x) => x.value === "Tablet"));
});

Deno.test("lista toda oculta: marca cai no texto livre (só a opção manual)", () => {
  const c = montarConjuntoOcultos(getMarcasPorTipo("Celular").map((m) => L("marca", m, "Celular")));
  const r = opcoesCatalogoDispositivo("Celular", "", SEM_CUSTOM, { conjunto: c });
  assertEquals([r.marcas, r.marcasCustom, r.marcaEhTextoLivre, r.modelos], [[], [], true, []]);
  // com marca da loja visível, continua seletor
  const r2 = opcoesCatalogoDispositivo("Celular", "", { marcas: ["Minha Marca"], modelos: [], cores: [] }, { conjunto: c });
  assertEquals([r2.marcas, r2.marcasCustom, r2.marcaEhTextoLivre], [[], ["Minha Marca"], false]);
  // modelos todos ocultos: lista vazia (a tela mostra "Outro (digitar)" / "Adicionar")
  const c3 = montarConjuntoOcultos(getModelosPorMarca("Celular", "Apple").map((m) => L("modelo", m, "Celular", "Apple")));
  const r3 = opcoesCatalogoDispositivo("Celular", "Apple", SEM_CUSTOM, { conjunto: c3 });
  assertEquals([r3.modelos.length, r3.marcaEhTextoLivre], [0, false]);
  assertEquals(r3.todosModelos, getModelosPorMarca("Celular", "Apple"));
});

Deno.test("tipos: todos ocultos → a lista volta inteira (o Tipo não tem opção manual)", () => {
  const c = montarConjuntoOcultos([...TIPOS_DISPOSITIVO_OS.map((t) => L("tipo", t.value)), L("tipo", "Drone")]);
  const r = filtrarTiposOcultos(TIPOS_DISPOSITIVO_OS, [{ id: "1", nome: "Drone" }], c, "");
  assertEquals(r.todosOcultosRestaurados, true);
  assertEquals(r.fixos.length, TIPOS_DISPOSITIVO_OS.length);
  // só o atual (oculto) sobraria → também conta como "nenhum visível"
  const r2 = filtrarTiposOcultos(TIPOS_DISPOSITIVO_OS, [{ id: "1", nome: "Drone" }], c, "Celular");
  assertEquals(r2.todosOcultosRestaurados, true);
  // um visível basta
  const c3 = montarConjuntoOcultos(TIPOS_DISPOSITIVO_OS.filter((t) => t.value !== "Celular").map((t) => L("tipo", t.value)));
  const r3 = filtrarTiposOcultos(TIPOS_DISPOSITIVO_OS, [], c3, "");
  assertEquals(r3.fixos.map((t) => t.value), ["Celular"]);
  assertEquals(tiposVisiveisRestantes(["Celular", "Tablet"], c3, ["Celular"]), 0);
  assertEquals(tiposVisiveisRestantes(["Celular", "Tablet"], CONJUNTO_VAZIO, ["Celular"]), 1);
});

Deno.test("tipo personalizado oculto some do grupo 'Minhas'", () => {
  const c = montarConjuntoOcultos([L("tipo", "drone")]);
  const r = filtrarTiposOcultos(TIPOS_DISPOSITIVO_OS, [{ id: "1", nome: "Drone" }, { id: "2", nome: "Caixa de Som" }], c, "");
  assertEquals(r.custom.map((t) => t.nome), ["Caixa de Som"]);
  assertEquals(r.fixos.length, TIPOS_DISPOSITIVO_OS.length);
});

Deno.test("linha para gravar: só os pais que o nível usa", () => {
  assertEquals(linhaOcultacao("tipo", " Celular ", { tipoValor: "x", marcaNome: "y" }), L("tipo", "Celular"));
  assertEquals(linhaOcultacao("marca", "Apple", { tipoValor: "Celular", marcaNome: "y" }), L("marca", "Apple", "Celular"));
  assertEquals(linhaOcultacao("cor", "Preto", { tipoValor: "Celular", marcaNome: "Apple" }), L("cor", "Preto", "Celular", "Apple"));
});

Deno.test("mostrar apaga TODAS as linhas da mesma chave", () => {
  const linhas = [{ id: "a", ...L("marca", "Samsung", "Celular") }, { id: "b", ...L("marca", "samsung ", "celular") }, { id: "c", ...L("marca", "LG", "Celular") }];
  assertEquals(linhasDaChave(linhas, "marca", "SAMSUNG", { tipoValor: "Celular" }).map((l) => l.id), ["a", "b"]);
});

Deno.test("item personalizado excluído/renomeado: limpa a ocultação órfã e a dos filhos", () => {
  const linhas = [
    { id: "1", ...L("tipo", "Drone") },
    { id: "2", ...L("marca", "DJI", "Drone") },
    { id: "3", ...L("modelo", "Mini 4", "Drone", "DJI") },
    { id: "4", ...L("marca", "DJI", "Celular") },
    { id: "5", ...L("modelo", "Mini 4", "Celular", "Outra") },
  ];
  assertEquals(ocultacoesOrfas(linhas, { nivel: "tipo", nome: "drone" }, false).map((l) => l.id), ["1", "2", "3"]);
  assertEquals(ocultacoesOrfas(linhas, { nivel: "marca", nome: "DJI", escopo: { tipoValor: "Drone" } }, false).map((l) => l.id), ["2", "3"]);
  assertEquals(ocultacoesOrfas(linhas, { nivel: "modelo", nome: "Mini 4", escopo: { tipoValor: "Drone", marcaNome: "DJI" } }, false).map((l) => l.id), ["3"]);
  // ainda existe outro item com o nome (ex.: o fixo "Samsung" e o personalizado "samsung"): nada sai
  assertEquals(ocultacoesOrfas(linhas, { nivel: "tipo", nome: "Drone" }, true), []);
});

Deno.test("nome existe na lista (regra da chave) e busca do diálogo", () => {
  assert(nomeExisteNaLista(["Samsung", "LG"], " samsung"));
  assert(!nomeExisteNaLista(["Samsung"], "Samsung Galaxy"));
  assert(casaBusca("iPhone 13 Pro", "13 pro"));
  assert(casaBusca("Câmera", "camera"));
  assert(casaBusca("Qualquer", "  "));
  assert(!casaBusca("Galaxy", "iphone"));
});

Deno.test("desempenho: 2 mil ocultações e a lista inteira do celular em poucos ms", () => {
  const linhas: LinhaOcultacao[] = [];
  for (let i = 0; i < 2000; i++) linhas.push(L("modelo", `Modelo ${i}`, "Celular", "Apple"));
  const c = montarConjuntoOcultos(linhas);
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) {
    for (const m of getMarcasPorTipo("Celular")) opcoesCatalogoDispositivo("Celular", m, SEM_CUSTOM, { conjunto: c });
  }
  const ms = (performance.now() - t0) / 200;
  assert(ms < 5, `uma passada levou ${ms.toFixed(2)} ms`);
});
