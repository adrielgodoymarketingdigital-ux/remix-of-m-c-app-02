import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Smartphone } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TIPOS_DISPOSITIVO_OS, getMarcasPorTipo, getModelosPorMarca, getCoresPorMarca } from "@/data/catalogoDispositivos";
import { useCatalogoDispositivosCustom } from "@/hooks/useCatalogoDispositivosCustom";
import { useCatalogoDispositivosOcultos } from "@/hooks/useCatalogoDispositivosOcultos";
import { ocultoDiretamente, tipoOculto, type ConjuntoOcultos, type TipoOpcao } from "@/lib/ordemServico/catalogoOcultos";
import { GerenciadorCatalogoCustomNivel } from "./catalogo-dispositivos-custom/GerenciadorCatalogoCustomNivel";
import { ConteudoSelectTipoDispositivo } from "./catalogo-dispositivos-custom/ConteudoSelectTipoDispositivo";

interface DialogConfiguracaoCatalogoDispositivosProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Seletor de "Tipo" reaproveitado nas abas Marcas/Modelos/Cores: tipos fixos +
 * personalizados da loja, TODOS (inclusive os ocultos, marcados), para poder
 * gerenciar o que está abaixo deles.
 */
function SeletorTipoEscopo({ value, onChange, tiposCustom, conjunto }: {
  value: string;
  onChange: (value: string) => void;
  tiposCustom: { id: string; nome: string }[];
  conjunto: ConjuntoOcultos;
}) {
  const { t } = useTranslation("servicos");
  const ocultos = [...TIPOS_DISPOSITIVO_OS.map((tp) => tp.value), ...tiposCustom.map((tp) => tp.nome)].filter((v) => tipoOculto(conjunto, v));
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-11 sm:h-9">
        <SelectValue placeholder={t("catalogoDispositivos.selecioneTipo")} />
      </SelectTrigger>
      <ConteudoSelectTipoDispositivo fixos={TIPOS_DISPOSITIVO_OS} custom={tiposCustom} ocultos={ocultos} />
    </Select>
  );
}

function SeletorMarcaEscopo({ tipo, value, onChange, marcas, conjunto }: {
  tipo: string;
  value: string;
  onChange: (value: string) => void;
  marcas: string[];
  conjunto: ConjuntoOcultos;
}) {
  const { t } = useTranslation("servicos");
  return (
    <Select value={value} onValueChange={onChange} disabled={!tipo}>
      <SelectTrigger className="h-11 sm:h-9">
        <SelectValue placeholder={t("catalogoDispositivos.selecioneMarca")} />
      </SelectTrigger>
      <SelectContent>
        {marcas.map((m) => (
          <SelectItem key={m} value={m}>
            {m}
            {ocultoDiretamente(conjunto, "marca", m, { tipoValor: tipo }) && (
              <span className="text-muted-foreground"> {t("catalogoDispositivos.ocultar.sufixo")}</span>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const comoItens = (nomes: string[]): TipoOpcao[] => nomes.map((n) => ({ value: n, label: n }));

export function DialogConfiguracaoCatalogoDispositivos({ open, onOpenChange }: DialogConfiguracaoCatalogoDispositivosProps) {
  const { t } = useTranslation("servicos");
  const { getTiposCustom, getMarcasCustom } = useCatalogoDispositivosCustom();
  const { conjunto } = useCatalogoDispositivosOcultos();
  const tiposCustom = getTiposCustom();

  const [tipoMarcas, setTipoMarcas] = useState("");
  const [tipoModelos, setTipoModelos] = useState("");
  const [marcaModelos, setMarcaModelos] = useState("");
  const [tipoCores, setTipoCores] = useState("");
  const [marcaCores, setMarcaCores] = useState("");

  // Sem duplicar: a marca da loja com o mesmo nome de uma fixa aparece uma vez no seletor.
  const marcasDoTipo = (tipo: string) => [...new Set([...getMarcasPorTipo(tipo), ...getMarcasCustom(tipo).map((r) => r.nome)])];
  const marcasDoTipoModelos = marcasDoTipo(tipoModelos);
  const marcasDoTipoCores = marcasDoTipo(tipoCores);

  const todosTipos = useMemo(
    () => [...TIPOS_DISPOSITIVO_OS.map((tp) => tp.value), ...tiposCustom.map((tp) => tp.nome)],
    [tiposCustom],
  );
  const fixosMarcas = useMemo(() => comoItens(getMarcasPorTipo(tipoMarcas)), [tipoMarcas]);
  const fixosModelos = useMemo(() => comoItens(getModelosPorMarca(tipoModelos, marcaModelos)), [tipoModelos, marcaModelos]);
  const fixosCores = useMemo(() => comoItens(getCoresPorMarca(tipoCores, marcaCores)), [tipoCores, marcaCores]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto overflow-x-hidden" data-dialogo-catalogo>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Smartphone className="h-5 w-5" />
            {t("catalogoDispositivos.titulo")}
          </DialogTitle>
          <DialogDescription>{t("catalogoDispositivos.descricao")}</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="tipos">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="tipos">{t("catalogoDispositivos.abas.tipos")}</TabsTrigger>
            <TabsTrigger value="marcas">{t("catalogoDispositivos.abas.marcas")}</TabsTrigger>
            <TabsTrigger value="modelos">{t("catalogoDispositivos.abas.modelos")}</TabsTrigger>
            <TabsTrigger value="cores">{t("catalogoDispositivos.abas.cores")}</TabsTrigger>
          </TabsList>

          <TabsContent value="tipos" className="mt-4">
            <GerenciadorCatalogoCustomNivel
              nivel="tipo"
              itensFixos={TIPOS_DISPOSITIVO_OS}
              todosTipos={todosTipos}
              placeholder={t("catalogoDispositivos.placeholderTipo")}
            />
          </TabsContent>

          <TabsContent value="marcas" className="mt-4 space-y-4">
            <div>
              <Label className="text-xs mb-1 block">{t("catalogoDispositivos.tipo")}</Label>
              <SeletorTipoEscopo value={tipoMarcas} onChange={setTipoMarcas} tiposCustom={tiposCustom} conjunto={conjunto} />
            </div>
            {tipoMarcas ? (
              <GerenciadorCatalogoCustomNivel
                nivel="marca"
                escopo={{ tipoValor: tipoMarcas }}
                itensFixos={fixosMarcas}
                placeholder={t("catalogoDispositivos.placeholderMarca")}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{t("catalogoDispositivos.escolhaTipo")}</p>
            )}
          </TabsContent>

          <TabsContent value="modelos" className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <Label className="text-xs mb-1 block">{t("catalogoDispositivos.tipo")}</Label>
                <SeletorTipoEscopo
                  value={tipoModelos}
                  onChange={(v) => { setTipoModelos(v); setMarcaModelos(""); }}
                  tiposCustom={tiposCustom}
                  conjunto={conjunto}
                />
              </div>
              <div className="min-w-0">
                <Label className="text-xs mb-1 block">{t("catalogoDispositivos.marca")}</Label>
                <SeletorMarcaEscopo tipo={tipoModelos} value={marcaModelos} onChange={setMarcaModelos} marcas={marcasDoTipoModelos} conjunto={conjunto} />
              </div>
            </div>
            {tipoModelos && marcaModelos ? (
              <GerenciadorCatalogoCustomNivel
                nivel="modelo"
                escopo={{ tipoValor: tipoModelos, marcaNome: marcaModelos }}
                itensFixos={fixosModelos}
                placeholder={t("catalogoDispositivos.placeholderModelo")}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{t("catalogoDispositivos.escolhaTipoMarcaModelos")}</p>
            )}
          </TabsContent>

          <TabsContent value="cores" className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <Label className="text-xs mb-1 block">{t("catalogoDispositivos.tipo")}</Label>
                <SeletorTipoEscopo
                  value={tipoCores}
                  onChange={(v) => { setTipoCores(v); setMarcaCores(""); }}
                  tiposCustom={tiposCustom}
                  conjunto={conjunto}
                />
              </div>
              <div className="min-w-0">
                <Label className="text-xs mb-1 block">{t("catalogoDispositivos.marca")}</Label>
                <SeletorMarcaEscopo tipo={tipoCores} value={marcaCores} onChange={setMarcaCores} marcas={marcasDoTipoCores} conjunto={conjunto} />
              </div>
            </div>
            {tipoCores && marcaCores ? (
              <GerenciadorCatalogoCustomNivel
                nivel="cor"
                escopo={{ tipoValor: tipoCores, marcaNome: marcaCores }}
                itensFixos={fixosCores}
                placeholder={t("catalogoDispositivos.placeholderCor")}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{t("catalogoDispositivos.escolhaTipoMarcaCores")}</p>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
