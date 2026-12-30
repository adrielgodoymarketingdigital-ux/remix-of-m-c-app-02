import { useFiscalVisivel } from "@/hooks/useFiscalVisivel";
import { useImportacaoXmlCompraVisivel } from "@/hooks/useImportacaoXmlCompraVisivel";

/** Item "Notas fiscais" do menu: quem vê a Saída (Fiscal) ou a Entrada (importação de XML de compra). */
export function useNotasFiscaisVisivel(): boolean {
  const saida = useFiscalVisivel();
  const entrada = useImportacaoXmlCompraVisivel();
  return saida || entrada;
}
