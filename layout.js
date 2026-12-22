// Appli mobile MEZ — affichage personnalisable (22/12/2026) : quelles mesures, dans quel ordre, en grand ou non.
// Fonctions pures (testées par tests/test_app_layout.mjs) ; l'appli garde le choix sur le téléphone (localStorage).
// Les alertes et la carto ne font pas partie de l'affichage : elles restent toujours visibles.

export const MEASURES = [
  { k: "rpm", label: "Régime moteur" },
  { k: "boost", label: "Pression turbo" },
  { k: "lambda", label: "Lambda (cible)" },
  { k: "clt", label: "Température eau" },
  { k: "iat", label: "Température air" },
  { k: "oil", label: "Pression huile" },
  { k: "vbat", label: "Batterie" },
  { k: "advance", label: "Avance à l'allumage" },
  { k: "speed", label: "Vitesse" },
  { k: "tps", label: "Papillon" },
  { k: "fuel", label: "Pression essence" },
];
const KEYS = new Set(MEASURES.map((m) => m.k));

const L = (...items) => items.map((x) => (x.endsWith("!") ? { k: x.slice(0, -1), big: true } : { k: x, big: false }));

// Affichages prêts. « Route » est l'affichage par défaut : peu de valeurs, lisibles d'un coup d'œil.
export const PRESETS = {
  route: { label: "Route", hint: "Vitesse, régime, eau et batterie : l'essentiel pour rouler.", items: L("speed!", "rpm", "clt", "vbat", "boost") },
  circuit: { label: "Circuit", hint: "Régime en grand, pressions et températures à surveiller en piste.", items: L("rpm!", "boost", "oil", "clt", "lambda", "iat", "fuel", "speed") },
  reglage: { label: "Réglage", hint: "Richesse, avance et charge pour régler une carto.", items: L("rpm!", "lambda!", "boost", "advance", "tps", "iat", "clt", "fuel") },
  tout: { label: "Tout", hint: "Les 11 mesures.", items: L("rpm!", ...MEASURES.slice(1).map((m) => m.k)) },
};
export const DEFAULT_PRESET = "route";

export const presetLayout = (name) => ({ preset: name in PRESETS ? name : DEFAULT_PRESET, items: (PRESETS[name] ?? PRESETS[DEFAULT_PRESET]).items.map((x) => ({ ...x })) });

// Relit un affichage enregistré : mesures inconnues et doublons retirés ; illisible ou vide = affichage par défaut.
export function sanitize(raw) {
  let v = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { v = null; } }
  if (!v || !Array.isArray(v.items)) return presetLayout(DEFAULT_PRESET);
  const seen = new Set(), items = [];
  for (const x of v.items) {
    if (!x || !KEYS.has(x.k) || seen.has(x.k)) continue;
    seen.add(x.k); items.push({ k: x.k, big: x.big === true });
  }
  if (!items.length) return presetLayout(DEFAULT_PRESET);
  const preset = v.preset in PRESETS && same(items, PRESETS[v.preset].items) ? v.preset : "perso";
  return { preset, items };
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x.k === b[i].k && x.big === b[i].big);
const done = (items) => {
  const preset = Object.keys(PRESETS).find((p) => same(items, PRESETS[p].items)) ?? "perso";
  return { preset, items };
};

export const shown = (layout, k) => layout.items.some((x) => x.k === k);

// Affiche ou masque une mesure (ajoutée à la fin). La dernière mesure ne peut pas être masquée.
export function toggle(layout, k) {
  if (!KEYS.has(k)) return layout;
  if (shown(layout, k)) return layout.items.length > 1 ? done(layout.items.filter((x) => x.k !== k)) : layout;
  return done([...layout.items, { k, big: false }]);
}

// Monte (-1) ou descend (+1) une mesure affichée.
export function move(layout, k, dir) {
  const i = layout.items.findIndex((x) => x.k === k), j = i + dir;
  if (i < 0 || j < 0 || j >= layout.items.length) return layout;
  const items = layout.items.map((x) => ({ ...x }));
  [items[i], items[j]] = [items[j], items[i]];
  return done(items);
}

// Grande tuile (toute la largeur) ou normale.
export function setBig(layout, k, big) {
  if (!shown(layout, k)) return layout;
  return done(layout.items.map((x) => (x.k === k ? { ...x, big: !!big } : { ...x })));
}
