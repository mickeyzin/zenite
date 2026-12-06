import type { Metadata } from "next";
import { MapaOlfativo } from "@/components/quiz/MapaOlfativo";
import { getPerfumes } from "@/data/catalog";

export const metadata: Metadata = {
  title: "Mapa olfativo",
  description: "Converse com a guia da Zênite sobre ocasião, estilo e perfumes que você ama: suas preferências viram uma constelação e revelam o perfume mais indicado do catálogo.",
  alternates: { canonical: "/mapa-olfativo" },
};

export default async function MapaOlfativoPage() {
  return (
    <main id="conteudo" className="catalog-page quiz-page">
      <header className="catalog-head">
        <p className="eyebrow">
          <span>✦</span> Mapeamento olfativo
        </p>
        <h1 className="stage-title">Descubra o seu mapa</h1>
        <p className="review-method">
          Converse com a guia da Zênite: cada coisa que ela entender sobre você acende uma estrela. No fim, as estrelas formam a sua
          constelação e revelam o perfume do catálogo mais indicado para o que você procura.
        </p>
      </header>
      <MapaOlfativo catalog={await getPerfumes()} aiEnabled={Boolean(process.env.OPENAI_API_KEY)} />
    </main>
  );
}
