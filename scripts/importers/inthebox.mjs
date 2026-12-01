#!/usr/bin/env node
/**
 * In The Box (intheboxperfumes.com.br, loja Shopify, Brasil). Lê SÓ fatos das páginas públicas de produto:
 * nome, volume, público (quando a descrição diz), família olfativa, pirâmide (já em português) e o perfume
 * de referência que a própria marca cita ("agradará aqueles que apreciam a fragrância X").
 * Não copia fotos (o rodapé diz "todos os direitos reservados"), descrições, preços nem avaliações.
 *
 * Uso: node scripts/importers/inthebox.mjs [--limit 200]
 */
import fs from "node:fs";
import path from "node:path";
import { crawl, decode, get, ROOT, textOf } from "./lib.mjs";

const BASE = "https://intheboxperfumes.com.br";
const BRAND = "In The Box";
const args = process.argv.slice(2);
const LIMIT = Number(args.includes("--limit") ? args[args.indexOf("--limit") + 1] : 200);
const OUT = path.join(process.env.ZENITE_IMPORT_DIR ?? path.join(ROOT, "data/imports"), "in-the-box.json");

/* ——— Notas em português → nome canônico do dicionário de acordes ——— */
const norm = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[-–]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const ACCORDS = JSON.parse(fs.readFileSync(path.join(ROOT, "data/note-accords.json"), "utf8"));
const CANON = new Map(Object.entries(ACCORDS).map(([k, v]) => [norm(k), v.name]));
for (const v of Object.values(ACCORDS)) CANON.set(norm(v.name), v.name);
// Grafias da marca → nome do dicionário (só quando é a mesma matéria-prima).
const ALIAS = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/importers/inthebox-aliases.json"), "utf8"));

function canon(list, unknown) {
  return list.flatMap((raw) => {
    const n = norm(raw);
    if (ALIAS[n] === "") return [];
    const target = ALIAS[n] ?? raw;
    const hit = CANON.get(norm(target));
    if (hit) return [hit];
    unknown.push(raw);
    return [raw.charAt(0).toUpperCase() + raw.slice(1)];
  });
}

/**
 * Perfume de referência que a marca cita na descrição, nas várias redações usadas:
 * "agradará aqueles que apreciam a fragrância X", "agradará quem aprecia o perfume X",
 * "agradará àqueles que buscam características olfativas similares ao X".
 */
export function refFrom(text) {
  const m = text.match(
    /[Aa]gradará\s+(?:àqueles|aqueles|aos|quem)\s+(?:que\s+)?(?:apreciam|aprecia|buscam\s+características\s+olfativas\s+similares)\s+(?:(?:ao|à|às|a)\s+)?(?:versões\s+atuais\s+do\s+)?(?:(?:a\s+)?fragrância\s+(?:clássica\s+)?|o\s+perfume\s+)?([A-Z0-9ÀÁÂÉÍÓÚÊÔ'*][^.]{1,90}?)(?:\.(?:\s|$)|,|\s+lançad[oa]\s|\s+\(diferente|\s+em\s+suas|$)/,
  );
  return m?.[1]?.trim() || null;
}

/* ——— Leitura de uma página ——— */
const LABELS = /^(saída|impacto inicial|notas de corpo|ponto central do perfume|notas de fundo|impressão duradoura|descrição)$/i;

function section(lines, start, end) {
  const i = lines.findIndex((l) => start.test(l));
  if (i < 0) return null;
  const out = [];
  for (const l of lines.slice(i + 1)) {
    if (end.test(l)) break;
    if (LABELS.test(l)) continue;
    out.push(l);
  }
  return out.filter((l) => l.length >= 2 && l.length <= 40);
}

function extract(url, html) {
  const lines = textOf(html).split("\n");
  const titleLine = html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "";
  const rawName = decode(titleLine).replace(/\s+/g, " ").replace(/\s*[–|-]\s*In The Box Perfumes\s*$/i, "").trim();
  if (!rawName) return null;
  const size = rawName.match(/(\d{2,3})\s*ml\b/i)?.[1];
  const name = rawName
    .replace(/\s*[-–]\s*Coleção.*$/i, "")
    .replace(/\s*[-–]?\s*(Parfum\s*)?\d{2,3}\s*ml\b.*$/i, "")
    .trim();

  const fam = lines[lines.findIndex((l) => /^Família Olfativa:?$/i.test(l)) + 1];
  const top = section(lines, /^Saída$/i, /^Notas de corpo$/i);
  const heart = section(lines, /^Notas de corpo$/i, /^Notas de fundo$/i);
  const base = section(lines, /^Notas de fundo$/i, /^Descrição$/i);

  const text = lines.join(" ");
  const desc = text.slice(text.search(/\bDescrição\b/));
  const g = desc.match(/é um perfume [^.]*?\b(masculino|feminino|unissex|compartilhável)\b/i)?.[1]?.toLowerCase();
  const ref = refFrom(desc);

  const unknown = [];
  const notes = top || heart || base ? { top: canon(top ?? [], unknown), heart: canon(heart ?? [], unknown), base: canon(base ?? [], unknown) } : null;
  const total = notes ? notes.top.length + notes.heart.length + notes.base.length : 0;
  return {
    url,
    name,
    size: size ? `${size} ML` : null,
    gender: g === "masculino" ? "Masculino" : g === "feminino" ? "Feminino" : g ? "Unissex" : null,
    family: fam && fam.length <= 40 && !/pirâmide/i.test(fam) ? fam.replace(/\s+$/, "") : null,
    notes: total ? notes : null,
    notesRaw: { top, heart, base },
    unknownNotes: [...new Set(unknown)],
    inspiredName: ref ?? null,
    review: !total ? "sem pirâmide" : unknown.length ? "notas sem tradução" : "ok",
  };
}

async function productUrls() {
  const urls = [];
  for (let page = 1; page <= 5; page++) {
    const j = JSON.parse(await get(`${BASE}/products.json?limit=250&page=${page}`));
    if (!j.products.length) break;
    for (const p of j.products) if (p.product_type === "Perfume") urls.push(`${BASE}/products/${p.handle}`);
    if (j.products.length < 250) break;
  }
  return urls;
}

async function main() {
  if (args.includes("--retranslate")) {
    const db = JSON.parse(fs.readFileSync(OUT, "utf8"));
    // Descrições de todos os produtos numa só leitura (products.json), para reler a referência citada.
    const desc = new Map();
    for (let page = 1; page <= 5; page++) {
      const j = JSON.parse(await get(`${BASE}/products.json?limit=250&page=${page}`));
      for (const p of j.products) desc.set(`${BASE}/products/${p.handle}`, decode(p.body_html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " "));
      if (j.products.length < 250) break;
    }
    for (const it of db.items) {
      it.name = it.name.replace(/\s*[|–-]\s*In The Box Perfumes\s*$/i, "").trim();
      if (desc.has(it.url)) it.inspiredName = refFrom(desc.get(it.url));
      const unknown = [];
      const r = it.notesRaw ?? {};
      it.notes = r.top || r.heart || r.base ? { top: canon(r.top ?? [], unknown), heart: canon(r.heart ?? [], unknown), base: canon(r.base ?? [], unknown) } : null;
      it.unknownNotes = [...new Set(unknown)];
      it.review = !it.notes ? "sem pirâmide" : unknown.length ? "notas sem tradução" : "ok";
    }
    fs.writeFileSync(OUT, JSON.stringify(db, null, 2));
    const left = [...new Set(db.items.flatMap((i) => i.unknownNotes))];
    console.log(`completos: ${db.items.filter((i) => i.review === "ok").length}/${db.items.length}; sem tradução: ${left.join(", ")}`);
    return;
  }
  await crawl({ base: BASE, brand: BRAND, out: OUT, urls: await productUrls(), extract, limit: LIMIT });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
