"use client";

import { useState } from "react";
import type { Perfume } from "@/data/types";
import { ConstellationChat } from "./ConstellationChat";
import { QuizView } from "./QuizView";

/** Mapa olfativo: conversa com a guia (com IA) ou questionário por etapas (sem IA). */
export function MapaOlfativo({ catalog, aiEnabled }: { catalog: Perfume[]; aiEnabled: boolean }) {
  const [mode, setMode] = useState<"conversa" | "etapas">(aiEnabled ? "conversa" : "etapas");
  return (
    <>
      {aiEnabled && (
        <div className="astral-modes" role="group" aria-label="Como prefere descobrir">
          <button type="button" className="btn-ghost" aria-pressed={mode === "conversa"} onClick={() => setMode("conversa")}>
            Conversa astral
          </button>
          <button type="button" className="btn-ghost" aria-pressed={mode === "etapas"} onClick={() => setMode("etapas")}>
            Questionário por etapas
          </button>
        </div>
      )}
      {mode === "conversa" ? (
        <ConstellationChat catalog={catalog} onPreferQuiz={() => setMode("etapas")} />
      ) : (
        <QuizView catalog={catalog} aiEnabled={aiEnabled} />
      )}
    </>
  );
}
