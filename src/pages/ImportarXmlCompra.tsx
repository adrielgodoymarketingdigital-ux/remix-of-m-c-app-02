import { LeitorXmlCompra } from "@/components/fiscal/LeitorXmlCompra";
import { useImportacaoXmlCompraVisivel } from "@/hooks/useImportacaoXmlCompraVisivel";
import { useCandidatosVinculoXml } from "@/hooks/useCandidatosVinculoXml";
import { useDocumentoEmpresaAtiva } from "@/hooks/useGravarXmlCompra";

/**
 * Notas fiscais › Entrada › Importar XML (leitura, sugestão de vínculo, custo,
 * resumo e, na confirmação, gravação pela RPC importar_nfe_compra). Aberta só
 * por NotasFiscais.tsx, que já redireciona quem não passa em
 * useImportacaoXmlCompraVisivel (hoje admin). A leitura do arquivo é toda no
 * navegador (LeitorXmlCompra). Consultas ao abrir, só leitura: o CNPJ da
 * empresa ativa (destinatário) e os produtos/peças para as sugestões de
 * vínculo (useCandidatosVinculoXml).
 */
export default function ImportarXmlCompra() {
  const visivel = useImportacaoXmlCompraVisivel();
  const { documento } = useDocumentoEmpresaAtiva(visivel);
  const candidatos = useCandidatosVinculoXml(visivel);
  if (!visivel) return null;

  return (
    <div className="min-w-0 max-w-5xl space-y-5 sm:space-y-6">
      <p className="mt-1 text-sm text-muted-foreground">
        Leia o XML da NF-e que o fornecedor emitiu para a sua loja, confira os itens e dê entrada no estoque.
      </p>
      <LeitorXmlCompra documentosLoja={[documento]} candidatos={candidatos} />
    </div>
  );
}
