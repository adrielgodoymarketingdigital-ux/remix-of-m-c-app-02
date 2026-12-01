/**
 * Página de teste das fotos de dispositivo — SÓ desenvolvimento
 * (dev/foto-dispositivo-branca.html, fora do build). Renderiza o
 * UploadFotosDispositivo REAL e miniaturas como no card de Dispositivos, com o
 * storage simulado em memória (mock.ts). Fotos fictícias geradas por código.
 * Abrir com `npx vite --port 8251 --strictPort --host 127.0.0.1` em
 * /dev/foto-dispositivo-branca.html (?tema=escuro).
 */
import { guardar } from "./mock";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import "@/index.css";
import "@/fontes.css";
import { Toaster } from "@/components/ui/toaster";
import { UploadFotosDispositivo } from "@/components/dispositivos/UploadFotosDispositivo";
import { FotoMiniaturaDispositivo } from "@/components/dispositivos/FotoMiniaturaDispositivo";

const tema = new URLSearchParams(location.search).get("tema") === "escuro" ? "dark" : "light";

/** Foto fictícia: gradiente + faixa, no tamanho pedido. */
function fotoFicticia(largura: number, altura: number, cor1: string, cor2: string, qualidade = 0.85): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = largura;
  c.height = altura;
  const x = c.getContext("2d");
  if (!x) return Promise.reject(new Error("sem canvas"));
  const g = x.createLinearGradient(0, 0, largura, altura);
  g.addColorStop(0, cor1);
  g.addColorStop(1, cor2);
  x.fillStyle = g;
  x.fillRect(0, 0, largura, altura);
  x.fillStyle = "rgba(255,255,255,.85)";
  x.fillRect(largura * 0.3, altura * 0.15, largura * 0.4, altura * 0.7);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/jpeg", qualidade));
}

async function iniciar() {
  // Já no "storage": uma foto v2 (principal + miniatura) e uma foto quebrada (arquivo que não abre)
  const principal = await fotoFicticia(1200, 900, "#1e3a8a", "#0ea5e9");
  const miniatura = await fotoFicticia(400, 300, "#1e3a8a", "#0ea5e9");
  guardar("v2-1764600000000-exemplo1_thumb.jpg", miniatura);
  const urlV2 = guardar("v2-1764600000000-exemplo1.jpg", principal);
  const antiga = guardar("0.123456789.jpg", await fotoFicticia(900, 1200, "#065f46", "#a3e635"));
  const quebrada = guardar("0.987654321.heic", new Blob([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 1, 2, 3])], { type: "image/heic" }));

  function Pagina() {
    const [fotos, setFotos] = useState<string[]>([urlV2, antiga, quebrada]);
    const lista = [
      { nome: "iPhone 13 128GB", foto: urlV2 },
      { nome: "Galaxy A54 5G", foto: antiga },
      { nome: "Moto G84 (foto quebrada)", foto: quebrada },
    ];
    return (
      <main className="mx-auto max-w-5xl space-y-8 p-4 md:p-8 bg-background text-foreground min-h-screen">
        <h1 className="text-xl font-semibold">Fotos de dispositivo (página de teste)</h1>
        <section className="rounded-xl border bg-card p-4" data-secao="cadastro">
          <UploadFotosDispositivo fotos={fotos} onFotosChange={setFotos} maxFotos={10} />
        </section>
        <section className="space-y-3" data-secao="lista">
          <h2 className="text-sm font-semibold">Lista de aparelhos (miniatura como no card do celular)</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {lista.map((item) => (
              <div key={item.nome} className="rounded-[18px] border border-border bg-card shadow-sm overflow-hidden" data-card-lista>
                <div className="relative h-32 bg-gradient-to-br from-muted/60 to-muted flex items-center justify-center p-3">
                  <FotoMiniaturaDispositivo src={item.foto} alt={item.nome} className="max-w-full max-h-full object-contain" />
                </div>
                <p className="p-3 text-sm font-medium">{item.nome}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    );
  }

  const raiz = document.getElementById("root");
  if (raiz) {
    createRoot(raiz).render(
      <ThemeProvider attribute="class" defaultTheme={tema} enableSystem={false}>
        <Toaster />
        <Pagina />
      </ThemeProvider>,
    );
  }
  document.documentElement.dataset.pronto = "1";
}

void iniciar();
