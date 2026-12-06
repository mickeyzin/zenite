"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { SaveToProfile } from "@/components/account/SaveToProfile";
import { AiBadge } from "@/components/ui/AiBadge";
import { PerfumeArt } from "@/components/ui/PerfumeArt";
import type { Perfume } from "@/data/types";
import { ACCORDS, normalize, type AccordKey } from "@/lib/olfactory";
import { EMPTY_ANSWERS, OCCASIONS, rankMatches, type Answers, type Climate, type Gender, type Intensity, type Moment, type Occasion } from "@/lib/quiz";

/* ——— Tipos da conversa ——— */
type Msg = { role: "user" | "assistant"; content: string };
interface AiProfile {
  families: AccordKey[];
  loved: string[];
  avoided: string[];
  intensity: Intensity | null;
  moment: Moment | null;
  climate: Climate | null;
  occasions: Occasion[];
  gender: Gender | null;
  references: string[];
}
const EMPTY_PROFILE: AiProfile = { families: [], loved: [], avoided: [], intensity: null, moment: null, climate: null, occasions: [], gender: null, references: [] };
type Star = { id: string; label: string; kind: "ocasiao" | "periodo" | "familia" | "nota" | "evitar" | "intensidade" | "clima" | "publico" | "referencia" };

const OPENING: Msg = {
  role: "assistant",
  content: "Olá, viajante. Conte o que você procura num perfume: para quando, que cheiro te atrai, ou um perfume que você já ama.",
};
const STARTERS = ["Algo fresco para o dia a dia", "Um perfume marcante para festas", "Para o trabalho, discreto", "Amo o Sauvage, quero parecido"];

const MOMENT_LABEL: Record<Moment, string> = { dia: "De dia", noite: "À noite", ambos: "Dia e noite" };
const CLIMATE_LABEL: Record<Climate, string> = { calor: "Dias quentes", frio: "Dias frios", todos: "O ano todo" };
const INTENSITY_LABEL: Record<Intensity, string> = { suave: "Discreto", moderada: "Moderado", marcante: "Marcante" };
const familyLabel = (k: AccordKey) => ACCORDS.find((a) => a.key === k)?.label ?? k;

/** Perfume citado pela pessoa → perfume do catálogo (nome exato primeiro; depois nome completo contendo o citado). */
function matchRef(ref: string, catalog: Perfume[]) {
  const r = normalize(ref).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (r.length < 3) return null;
  const clean = (s: string) => normalize(s).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  return (
    catalog.find((p) => clean(p.fullName) === r) ??
    catalog.find((p) => clean(p.name) === r) ??
    catalog.find((p) => ` ${clean(p.fullName)} `.includes(` ${r} `)) ??
    null
  );
}

/** Cada coisa que a guia entendeu vira uma estrela (na ordem em que apareceu). */
function starsOf(p: AiProfile, refs: { name: string; perfume: Perfume | null }[]): Star[] {
  const out: Star[] = [];
  p.occasions.forEach((o) => out.push({ id: `o:${o}`, label: OCCASIONS.find((x) => x.v === o)?.label ?? o, kind: "ocasiao" }));
  if (p.moment) out.push({ id: "m", label: MOMENT_LABEL[p.moment], kind: "periodo" });
  p.families.forEach((f) => out.push({ id: `f:${f}`, label: familyLabel(f), kind: "familia" }));
  refs.forEach((r) => out.push({ id: `r:${normalize(r.name)}`, label: `Como ${r.perfume?.name ?? r.name}`, kind: "referencia" }));
  p.loved.slice(0, 3).forEach((n) => out.push({ id: `n:${n}`, label: n, kind: "nota" }));
  if (p.intensity) out.push({ id: "i", label: INTENSITY_LABEL[p.intensity], kind: "intensidade" });
  if (p.climate && p.climate !== "todos") out.push({ id: "c", label: CLIMATE_LABEL[p.climate], kind: "clima" });
  if (p.gender) out.push({ id: "g", label: p.gender === "unissex" ? "Unissex" : p.gender === "masculino" ? "Masculino" : "Feminino", kind: "publico" });
  p.avoided.slice(0, 2).forEach((n) => out.push({ id: `x:${n}`, label: `Sem ${n.toLowerCase()}`, kind: "evitar" }));
  return out;
}

/* ——— Céu ——— */
const W = 640;
const H = 360;
// Fundo de estrelinhas fixas (determinístico, igual no servidor e no navegador).
const DUST = Array.from({ length: 70 }, (_, i) => {
  const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
  const y = (Math.sin(i * 78.233) * 12345.678) % 1;
  return { x: Math.abs(x) * W, y: Math.abs(y) * H, r: 0.4 + (i % 4) * 0.25, d: (i % 7) * 0.6 };
});
/** Posição da estrela n: espalhadas pelo céu, sem amontoar (espiral com passo áureo, achatada). */
function place(n: number) {
  const a = n * 2.39996 + 0.6;
  const rad = 0.28 + 0.62 * Math.sqrt((n + 0.6) / 12);
  return { x: W / 2 + Math.cos(a) * rad * (W / 2 - 70), y: H / 2 + Math.sin(a) * rad * (H / 2 - 40) };
}

function Sky({ stars, phase }: { stars: Star[]; phase: "chat" | "linking" | "revealed" }) {
  const pts = stars.map((_, i) => place(i));
  // Constelação: liga cada estrela à mais próxima já ligada (árvore curta, parece desenho de constelação).
  const edges: [number, number][] = [];
  for (let i = 1; i < pts.length; i++) {
    let best = 0;
    for (let j = 1; j < i; j++) if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < Math.hypot(pts[i].x - pts[best].x, pts[i].y - pts[best].y)) best = j;
    edges.push([best, i]);
  }
  return (
    <svg className={`astral-sky is-${phase}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={stars.length ? `Estrelas do seu mapa: ${stars.map((s) => s.label).join(", ")}` : "Céu ainda sem estrelas"}>
      <defs>
        <radialGradient id="astral-glow">
          <stop offset="0" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.25" stopColor="#9fe6ff" stopOpacity="0.8" />
          <stop offset="1" stopColor="#7928ca" stopOpacity="0" />
        </radialGradient>
      </defs>
      {DUST.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={d.r} className="astral-dust" style={{ animationDelay: `${d.d}s` }} />
      ))}
      {phase !== "chat" &&
        edges.map(([a, b], i) => (
          <line
            key={`${a}-${b}`}
            x1={pts[a].x}
            y1={pts[a].y}
            x2={pts[b].x}
            y2={pts[b].y}
            className="astral-line"
            pathLength={1}
            style={{ animationDelay: `${i * 0.35}s` }}
          />
        ))}
      {stars.map((s, i) => (
        <g key={s.id} className={`kind-${s.kind}`} transform={`translate(${pts[i].x} ${pts[i].y})`}>
          <g className="astral-star">
            <circle r={22} fill="url(#astral-glow)" className="astral-halo" />
            <path d="M0 -9 L2 -2 L9 0 L2 2 L0 9 L-2 2 L-9 0 L-2 -2 Z" className="astral-core" />
          </g>
          <text y={pts[i].y > H - 50 ? -18 : 26} textAnchor="middle" className="astral-label">
            {s.label}
          </text>
        </g>
      ))}
      {!stars.length && (
        <text x={W / 2} y={H / 2} textAnchor="middle" className="astral-empty">
          Cada coisa que eu entender vira uma estrela.
        </text>
      )}
    </svg>
  );
}

/* ——— Conversa ——— */
export function ConstellationChat({ catalog, onPreferQuiz }: { catalog: Perfume[]; onPreferQuiz: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([OPENING]);
  const [options, setOptions] = useState<string[]>(STARTERS);
  const [profile, setProfile] = useState<AiProfile>(EMPTY_PROFILE);
  const [order, setOrder] = useState<string[]>([]); // ids das estrelas na ordem em que acenderam
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"chat" | "linking" | "revealed">("chat");
  const [ready, setReady] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLHeadingElement>(null);

  const refs = useMemo(() => profile.references.map((name) => ({ name, perfume: matchRef(name, catalog) })), [profile.references, catalog]);
  const current = useMemo(() => starsOf(profile, refs), [profile, refs]);
  // Estrelas em ordem de chegada; as que a guia "desentendeu" somem.
  const stars = useMemo(() => {
    const byId = new Map(current.map((s) => [s.id, s]));
    return [...order.filter((id) => byId.has(id)).map((id) => byId.get(id)!), ...current.filter((s) => !order.includes(s.id))];
  }, [current, order]);

  const answers: Answers = useMemo(
    () => ({
      ...EMPTY_ANSWERS,
      families: profile.families,
      loved: profile.loved,
      avoided: profile.avoided,
      intensity: profile.intensity,
      moment: profile.moment,
      climate: profile.climate,
      occasions: profile.occasions,
      gender: profile.gender,
      references: refs.map((r) => r.perfume?.slug).filter((s): s is string => !!s),
    }),
    [profile, refs],
  );
  const result = useMemo(() => (phase === "revealed" ? rankMatches(answers, catalog) : null), [phase, answers, catalog]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy]);

  const send = async (content: string) => {
    const t = content.trim();
    if (!t || busy) return;
    const next = [...msgs, { role: "user" as const, content: t }];
    setMsgs(next);
    setText("");
    setOptions([]);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/mapa-conversa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(1), profile }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "A guia não respondeu agora.");
      setMsgs((m) => [...m, { role: "assistant", content: j.reply }]);
      setOptions(j.options ?? []);
      setProfile(j.profile);
      const newIds = starsOf(j.profile, (j.profile.references as string[]).map((name) => ({ name, perfume: matchRef(name, catalog) }))).map((s) => s.id);
      setOrder((o) => [...o, ...newIds.filter((id) => !o.includes(id))]);
      if (j.done) setReady(true);
    } catch (e) {
      setError((e as Error).message);
      setOptions(["Tentar de novo"]);
      setMsgs((m) => m.slice(0, -1));
      setText(t);
    }
    setBusy(false);
  };

  const reveal = () => {
    const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPhase("linking");
    const wait = reduce ? 0 : Math.min(4200, 900 + Math.max(0, stars.length - 1) * 350 + 1200);
    setTimeout(() => {
      setPhase("revealed");
      setTimeout(() => resultRef.current?.focus(), 50);
    }, wait);
  };

  const restart = () => {
    setMsgs([OPENING]);
    setOptions(STARTERS);
    setProfile(EMPTY_PROFILE);
    setOrder([]);
    setReady(false);
    setPhase("chat");
    setError(null);
  };

  const top = result?.matches.slice(0, 3) ?? [];
  const best = top[0];

  return (
    <section className={`astral is-${phase}`} aria-label="Conversa do mapa olfativo">
      <Sky stars={stars} phase={phase} />
      {phase === "linking" && (
        <p className="astral-status" role="status">
          Ligando as suas estrelas…
        </p>
      )}

      {phase === "chat" && (
        <div className="astral-chat">
          <div className="astral-log" ref={log} aria-live="polite">
            {msgs.map((m, i) => (
              <p key={i} className={`astral-msg is-${m.role}`}>
                {m.role === "assistant" && (
                  <span className="astral-avatar" aria-hidden>
                    ✦
                  </span>
                )}
                <span>{m.content}</span>
              </p>
            ))}
            {busy && (
              <p className="astral-msg is-assistant is-typing" aria-label="A guia está escrevendo">
                <span className="astral-avatar" aria-hidden>
                  ✦
                </span>
                <span>
                  <i />
                  <i />
                  <i />
                </span>
              </p>
            )}
          </div>
          {error && (
            <p className="admin-error" role="alert">
              {error}
            </p>
          )}
          {ready ? (
            <div className="astral-ready">
              <button type="button" className="btn-primary" onClick={reveal}>
                Revelar meu perfume
              </button>
              <button type="button" className="admin-link" onClick={() => setReady(false)}>
                Quero contar mais
              </button>
            </div>
          ) : (
            <>
              {options.length > 0 && (
                <div className="astral-options">
                  {options.map((o) => (
                    <button key={o} type="button" className="astral-chip" disabled={busy} onClick={() => send(o === "Tentar de novo" ? text : o)}>
                      {o}
                    </button>
                  ))}
                </div>
              )}
              <form
                className="astral-input"
                onSubmit={(e) => {
                  e.preventDefault();
                  send(text);
                }}
              >
                <label className="sr-only" htmlFor="astral-text">
                  Sua mensagem
                </label>
                <input
                  id="astral-text"
                  value={text}
                  maxLength={500}
                  autoComplete="off"
                  placeholder="Escreva com suas palavras…"
                  onChange={(e) => setText(e.target.value)}
                />
                <button className="btn-primary" disabled={busy || !text.trim()}>
                  Enviar
                </button>
              </form>
              <div className="astral-foot">
                {stars.length >= 2 && (
                  <button type="button" className="admin-link" disabled={busy} onClick={reveal}>
                    Já pode revelar
                  </button>
                )}
                <button type="button" className="admin-link" onClick={onPreferQuiz}>
                  Prefiro responder por etapas
                </button>
              </div>
            </>
          )}
          <p className="astral-note">
            Conversa com IA: suas mensagens vão para a OpenAI só para interpretar o pedido e não ficam guardadas. A escolha do perfume é
            feita pelo site, comparando o seu mapa com o catálogo.
          </p>
        </div>
      )}

      {phase === "revealed" && result && (
        <div className="astral-result">
          <p className="eyebrow">
            <span>✦</span> Sua constelação
          </p>
          {best ? (
            <>
              <h2 className="quiz-title" tabIndex={-1} ref={resultRef}>
                {best.perfume.fullName}
              </h2>
              <article className="astral-best">
                <Link href={`/perfumes/${best.perfume.slug}`} className="astral-best-img has-ai" tabIndex={-1} aria-hidden>
                  <AiBadge show={!!best.perfume.poster && best.perfume.posterAi} />
                  {best.perfume.poster ? (
                    <Image src={best.perfume.poster} alt="" width={300} height={367} />
                  ) : (
                    <PerfumeArt perfume={best.perfume} className="poster-art" />
                  )}
                </Link>
                <div>
                  <p className="quiz-match-rank">Afinidade {Math.round(best.score * 100)}%</p>
                  <p>{best.reason}</p>
                  <p className="astral-stars-used">Escolhido pelas suas estrelas: {stars.map((s) => s.label).join(" · ")}</p>
                  <Link href={`/perfumes/${best.perfume.slug}`} className="btn-primary inline-block">
                    Ver a resenha
                  </Link>
                </div>
              </article>
              {top.length > 1 && (
                <>
                  <h3 className="review-h3">Também brilham para você</h3>
                  <ul className="astral-more">
                    {top.slice(1).map((m) => (
                      <li key={m.perfume.slug}>
                        <Link href={`/perfumes/${m.perfume.slug}`}>{m.perfume.fullName}</Link>
                        <span>afinidade {Math.round(m.score * 100)}%</span>
                        <p>{m.reason}</p>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {refs.some((r) => !r.perfume) && (
                <p className="quiz-help">
                  {refs
                    .filter((r) => !r.perfume)
                    .map((r) => r.name)
                    .join(", ")}{" "}
                  ainda não está no catálogo: usei o estilo dele como referência.
                </p>
              )}
            </>
          ) : (
            <h2 className="quiz-title" tabIndex={-1} ref={resultRef}>
              O catálogo ainda não tem perfumes para comparar.
            </h2>
          )}
          <div className="quiz-nav">
            <button type="button" className="btn-ghost" onClick={restart}>
              Conversar de novo
            </button>
            <button type="button" className="btn-ghost" onClick={() => setPhase("chat")}>
              Ajustar a conversa
            </button>
          </div>
          {result.profile && <SaveToProfile answers={answers} profile={result.profile} />}
        </div>
      )}
    </section>
  );
}
