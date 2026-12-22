// Appli mobile MEZ — alertes en langage simple (ce qui se passe, quoi faire), lues sur le téléphone sans PC.
// Mêmes règles et mêmes textes que Studio (MEZ ECU V1, MEZ.CalibrationCatalog/LiveAlerts.cs, 22/12/2026) :
// toute modification se fait des deux côtés. Testé par tests/test_app_alerts.mjs (cas repris de LiveAlertCases.cs).
// Lecture seule : sans mesure, aucune alerte n'est inventée.

// Bits des protections du calculateur (MEZ_SAFETY_FAULT_*, champ « défauts » de la trame 0x5F4), même ordre que Studio.
export const FAULT_NAMES = [
  "capteur d'huile absent", "pression d'huile basse", "pression d'huile critique", "capteur d'essence absent",
  "pression d'essence basse", "pression d'essence critique", "alerte de surpression", "coupure de surpression",
  "eau chaude", "eau critique", "air chaud", "air critique", "mélange pauvre (alerte)", "mélange pauvre critique",
  "échappement chaud", "échappement critique", "batterie basse", "batterie haute", "moteur froid",
  "capteur MAP ou papillon en défaut", "capteur d'eau ou d'air en défaut", "sonde lambda en défaut",
  "injecteurs au plafond", "sonde d'échappement en défaut",
];

// Page de Studio où agir (la clé est celle de Studio).
export const STUDIO_PAGE = {
  safety: "Sécurités", turbo: "Turbo", maps: "Cartographies", lambda: "Richesse", engine: "Moteur", diagnostic: "Diagnostic",
};

const B = (...bits) => bits.reduce((m, b) => (m | (1 << b)) >>> 0, 0);

// Les plus graves en premier (même ordre que Studio).
const RULES = [
  ["oil", B(1, 2), B(2), "Pression d'huile basse", "Pression d'huile trop basse",
    "Coupez le moteur. Vérifiez le niveau d'huile, puis le capteur et son câblage avant de repartir.", "safety"],
  ["overboost", B(6, 7), B(7), "Pression de turbo élevée", "Pression de turbo trop haute",
    "Levez le pied. Vérifiez la wastegate et sa durite, puis baissez la pression visée.", "turbo"],
  ["lean", B(12, 13), B(13), "Mélange trop pauvre en charge", "Mélange dangereusement pauvre",
    "Levez le pied. Vérifiez la pression d'essence, puis enrichissez la zone dans la table de remplissage.", "maps"],
  ["fuel", B(4, 5), B(5), "Pression d'essence basse", "Pression d'essence trop basse",
    "Levez le pied. Vérifiez la pompe, le filtre et le régulateur d'essence.", "safety"],
  ["coolant", B(8, 9), B(9), "Eau du moteur chaude", "Moteur en surchauffe",
    "Levez le pied et laissez refroidir. Vérifiez le niveau d'eau et le ventilateur, moteur froid.", "safety"],
  ["egt", B(14, 15), B(15), "Échappement chaud", "Échappement trop chaud",
    "Levez le pied. Vérifiez la richesse et l'avance dans cette zone.", "lambda"],
  ["duty", B(22), 0, "Injecteurs au maximum", "",
    "Baissez la pression de turbo ou le régime. Sinon, il faut des injecteurs plus gros.", "engine"],
  ["air", B(10, 11), B(11), "Air d'admission chaud", "Air d'admission trop chaud",
    "Laissez refroidir. Vérifiez l'échangeur et sa circulation d'air.", "safety"],
  ["battery-low", B(16), 0, "Batterie faible", "",
    "Vérifiez l'alternateur, les cosses et les masses.", "diagnostic"],
  ["battery-high", B(17), 0, "Tension de batterie trop haute", "",
    "Vérifiez le régulateur de l'alternateur et débranchez tout chargeur.", "diagnostic"],
  ["sensor", B(0, 3, 19, 20, 21, 23), 0, "Un capteur ne répond plus", "",
    "Ouvrez le diagnostic : il dit quel capteur vérifier et comment.", "diagnostic"],
  ["cold", B(18), 0, "Moteur froid : régime limité", "",
    "Rien à réparer. Roulez doucement jusqu'à la bonne température.", "safety"],
];

export const EXPLAINED_FAULTS = RULES.reduce((m, r) => (m | r[1]) >>> 0, 0);

const n0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const d = (v, digits) => v.toFixed(digits).replace(".", ",");
const num = (v) => typeof v === "number" && Number.isFinite(v);

function alert(key, critical, title, action, route) {
  return { key, critical, title, action, route, where: `Dans Studio : ${STUDIO_PAGE[route]}` };
}

// input : { rpm, mapKpa, coolantC, batteryV, lambda, lambdaTarget, injectorDuty, faults } ; null / absent = pas de mesure.
export function evaluate(input) {
  const i = input ?? {};
  const faults = num(i.faults) ? i.faults >>> 0 : 0;
  const list = [];
  for (const [key, bits, criticalBits, title, criticalTitle, action, route] of RULES) {
    if ((faults & bits) === 0) continue;
    const critical = (faults & criticalBits) !== 0;
    list.push(alert(key, critical, critical ? criticalTitle : title, action, route));
  }
  const has = (k) => list.some((a) => a.key === k);
  const { rpm, mapKpa, coolantC, batteryV, lambda, lambdaTarget, injectorDuty } = i;

  // Sans protection active : le mélange mesuré, moteur chaud et en charge, face à la cible.
  if (!has("lean") && num(rpm) && rpm >= 500 && num(lambda) && lambda >= 0.5 && lambda <= 1.6 &&
      num(lambdaTarget) && lambdaTarget >= 0.5 && lambdaTarget <= 1.3 && num(coolantC) && coolantC >= 60 &&
      num(mapKpa) && mapKpa >= 80 && lambda - lambdaTarget > 0.08)
    list.push(alert("lean-live", mapKpa >= 100 && lambda >= 1.0,
      `Mélange trop pauvre à ${n0.format(Math.round(rpm / 100) * 100)} tr/min`,
      `Levez le pied. Mesuré ${d(lambda, 2)} pour ${d(lambdaTarget, 2)} visé : ajoutez du remplissage dans cette zone.`, "maps"));
  if (!has("duty") && num(rpm) && rpm >= 500 && num(injectorDuty) && injectorDuty >= 0.9)
    list.push(alert("duty-live", false, `Injecteurs ouverts à ${d(injectorDuty * 100, 0)} %`,
      "Ils sont presque au maximum : baissez la pression de turbo ou montez des injecteurs plus gros.", "engine"));
  if (!has("battery-low") && num(rpm) && rpm >= 500 && num(batteryV) && batteryV > 0 && batteryV < 12.0)
    list.push(alert("battery-live", false, `Batterie faible : ${d(batteryV, 1)} V moteur tournant`,
      "Vérifiez l'alternateur, les cosses et les masses.", "diagnostic"));
  return list.sort((a, b) => Number(b.critical) - Number(a.critical));
}

// Entrées des alertes à partir d'un paquet LIVE décodé (voies périmées = pas de mesure).
export function alertInput(live) {
  if (!live) return {};
  const e = live.engine, s = live.sensors;
  return {
    rpm: e ? live.rpm : null, mapKpa: e ? live.mapKpa : null, coolantC: e ? live.clt : null,
    batteryV: s ? live.vbat : null, lambda: s ? live.lambda : null, lambdaTarget: s && live.lambdaTarget > 0 ? live.lambdaTarget : null,
    injectorDuty: null, faults: live.safety ? live.faults : null,
  };
}
