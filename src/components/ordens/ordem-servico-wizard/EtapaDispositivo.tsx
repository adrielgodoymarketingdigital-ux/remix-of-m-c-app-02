import { useEffect, useState, type ReactNode } from "react";
import { Smartphone } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { UploadFotosOS } from "../UploadFotosOS";
import { SenhaDesbloqueio } from "../SenhaDesbloqueio";
import { EtapaCabecalho } from "./EtapaCabecalho";
import { ConteudoSecaoRecolhivel } from "../SecaoRecolhivel";
import { CampoLabel } from "./CampoLabel";
import { FormData } from "./tipos";
import { ComboboxComTextoLivre } from "./ComboboxComTextoLivre";
import { useCatalogoNaOS } from "./useCatalogoNaOS";
import { ConteudoSelectTipoDispositivo } from "../catalogo-dispositivos-custom/ConteudoSelectTipoDispositivo";
import { OPCAO_OUTRA, OPCAO_OUTRO_MODELO, OPCAO_OUTRA_COR } from "@/data/catalogoDispositivos";

const CAMPOS_ERRO_SUB_ABA_DADOS = ["dispositivoTipo", "dispositivoMarca", "dispositivoModelo"];

interface EtapaDispositivoProps {
  formData: FormData;
  setFormData: (formData: FormData) => void;
  campoComErro: string | null;
  /** Conteúdo extra no fim da etapa (aparelhos adicionais no cartão do PWA), recolhido junto. */
  children?: ReactNode;
}

export function EtapaDispositivo({ formData, setFormData, campoComErro, children }: EtapaDispositivoProps) {
  const [subAba, setSubAba] = useState("dados");

  // Se o erro de validação for de um campo da sub-aba "Dados", troca
  // automaticamente para ela — evita o campo destacado ficar escondido
  // numa sub-aba não visível.
  useEffect(() => {
    if (campoComErro && CAMPOS_ERRO_SUB_ABA_DADOS.includes(campoComErro)) {
      setSubAba("dados");
    }
  }, [campoComErro]);

  // Listas sem o que a loja ocultou no Catálogo de Dispositivos (o valor atual fica, marcado).
  const { tipos, opcoes, adicionarModelo } = useCatalogoNaOS({
    tipo: formData.dispositivoTipo,
    marca: formData.dispositivoMarca,
    modelo: formData.dispositivoModelo,
    cor: formData.dispositivoCor,
  });
  const marcasDisponiveis = opcoes.marcas;
  const marcasCustom = opcoes.marcasCustom;
  const modelosDisponiveis = opcoes.modelos;
  const modelosCustom = opcoes.modelosCustom;
  const coresDisponiveis = opcoes.cores;
  const coresCustom = opcoes.coresCustom;

  return (
    <div>
      <EtapaCabecalho
        icone={Smartphone}
        titulo="Dados do Dispositivo"
        descricao="Informe os detalhes do aparelho, fotos e senha de desbloqueio."
      />
      <ConteudoSecaoRecolhivel>
      <Tabs value={subAba} onValueChange={setSubAba}>
        <TabsList className="grid w-full grid-cols-3 rounded-xl h-11">
          <TabsTrigger value="dados" className="rounded-lg">Dados</TabsTrigger>
          <TabsTrigger value="fotos" className="rounded-lg">Fotos</TabsTrigger>
          <TabsTrigger value="senha" className="rounded-lg">Senha</TabsTrigger>
        </TabsList>

        <TabsContent value="dados" className="mt-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-5">
            <div>
              <CampoLabel htmlFor="dispositivoTipo" texto="Tipo" obrigatorio />
              <Select
                value={formData.dispositivoTipo}
                onValueChange={(value) =>
                  setFormData({
                    ...formData,
                    dispositivoTipo: value,
                    // Zera Marca/Modelo/Cor: o catálogo de marcas muda por tipo e
                    // uma marca "órfã" (que não existe no novo tipo) travaria o
                    // Combobox em texto livre e deixaria o Modelo sem lista.
                    dispositivoMarca: "",
                    dispositivoModelo: "",
                    dispositivoCor: "",
                    dispositivoSistema: "",
                    dispositivoFabricante: "",
                    dispositivoSubtipo: "",
                    checklist: { entrada: {}, saida: {} },
                    avarias: []
                  })
                }
              >
                <SelectTrigger className={cn("h-10 rounded-xl", campoComErro === "dispositivoTipo" && "border-destructive")}>
                  <SelectValue placeholder="Selecione o tipo" />
                </SelectTrigger>
                <ConteudoSelectTipoDispositivo fixos={tipos.fixos} custom={tipos.custom} ocultos={tipos.ocultosMantidos} />
              </Select>
            </div>

            <div>
              <CampoLabel htmlFor="dispositivoMarca" texto="Marca" obrigatorio />
              {(marcasDisponiveis.length > 0 || marcasCustom.length > 0) ? (
                <ComboboxComTextoLivre
                  id="dispositivoMarca"
                  value={formData.dispositivoMarca}
                  opcoes={marcasDisponiveis}
                  opcoesCustom={marcasCustom}
                  opcaoOutra={OPCAO_OUTRA}
                  opcoesOcultas={opcoes.marcasOcultasMantidas}
                  placeholder="Selecione a marca"
                  buscaPlaceholder="Buscar marca..."
                  onChange={(value) =>
                    setFormData({ ...formData, dispositivoMarca: value, dispositivoModelo: "", dispositivoCor: "" })
                  }
                  className="h-10 rounded-xl"
                  erro={campoComErro === "dispositivoMarca"}
                />
              ) : (
                <Input
                  id="dispositivoMarca"
                  value={formData.dispositivoMarca}
                  onChange={(e) =>
                    setFormData({ ...formData, dispositivoMarca: e.target.value })
                  }
                  className={cn("h-10 rounded-xl", campoComErro === "dispositivoMarca" && "border-destructive")}
                />
              )}
            </div>

            <div>
              <CampoLabel htmlFor="dispositivoModelo" texto="Modelo" obrigatorio />
              {(modelosDisponiveis.length > 0 || modelosCustom.length > 0 || adicionarModelo.onAdicionarNovo) ? (
                <ComboboxComTextoLivre
                  id="dispositivoModelo"
                  value={formData.dispositivoModelo}
                  opcoes={modelosDisponiveis}
                  opcoesCustom={modelosCustom}
                  opcaoOutra={OPCAO_OUTRO_MODELO}
                  opcoesOcultas={opcoes.modelosOcultosMantidos}
                  placeholder="Selecione o modelo"
                  buscaPlaceholder="Buscar modelo..."
                  onChange={(value) => setFormData({ ...formData, dispositivoModelo: value })}
                  className="h-10 rounded-xl"
                  erro={campoComErro === "dispositivoModelo"}
                  {...adicionarModelo}
                />
              ) : (
                <Input
                  id="dispositivoModelo"
                  value={formData.dispositivoModelo}
                  onChange={(e) =>
                    setFormData({ ...formData, dispositivoModelo: e.target.value })
                  }
                  className={cn("h-10 rounded-xl", campoComErro === "dispositivoModelo" && "border-destructive")}
                />
              )}
            </div>

            <div>
              <CampoLabel htmlFor="dispositivoCor" texto="Cor" />
              {(coresDisponiveis.length > 0 || coresCustom.length > 0) ? (
                <ComboboxComTextoLivre
                  id="dispositivoCor"
                  value={formData.dispositivoCor}
                  opcoes={coresDisponiveis}
                  opcoesCustom={coresCustom}
                  opcaoOutra={OPCAO_OUTRA_COR}
                  opcoesOcultas={opcoes.coresOcultasMantidas}
                  placeholder="Selecione a cor"
                  buscaPlaceholder="Buscar cor..."
                  onChange={(value) => setFormData({ ...formData, dispositivoCor: value })}
                  className="h-10 rounded-xl"
                />
              ) : (
                <Input
                  id="dispositivoCor"
                  value={formData.dispositivoCor}
                  onChange={(e) =>
                    setFormData({ ...formData, dispositivoCor: e.target.value })
                  }
                  className="h-10 rounded-xl"
                />
              )}
            </div>

            <div>
              <CampoLabel htmlFor="dispositivoNumeroSerie" texto="Número de Série" />
              <Input
                id="dispositivoNumeroSerie"
                value={formData.dispositivoNumeroSerie}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    dispositivoNumeroSerie: e.target.value,
                  })
                }
                className="h-10 rounded-xl"
              />
            </div>

            <div>
              <CampoLabel htmlFor="dispositivoIMEI" texto="IMEI" />
              <Input
                id="dispositivoIMEI"
                value={formData.dispositivoIMEI}
                onChange={(e) =>
                  setFormData({ ...formData, dispositivoIMEI: e.target.value })
                }
                className="h-10 rounded-xl"
              />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="fotos" className="mt-5">
          <UploadFotosOS
            fotos={formData.fotosDispositivo}
            onFotosChange={(fotos) => setFormData({ ...formData, fotosDispositivo: fotos })}
            maxFotos={10}
          />
        </TabsContent>

        <TabsContent value="senha" className="mt-5">
          <SenhaDesbloqueio
            value={formData.senhaDesbloqueio}
            onChange={(senha) => setFormData({ ...formData, senhaDesbloqueio: senha })}
          />
        </TabsContent>
      </Tabs>
      {children}
      </ConteudoSecaoRecolhivel>
    </div>
  );
}
