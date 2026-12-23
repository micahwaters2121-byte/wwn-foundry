/**
 * Rolled weather by region climate and season. The daily procedure follows
 * "Random Weather Generation" in Into the Wild (Omnibus, pp. 145-151): a d20
 * for clear or cloudy skies, a d20 on the clear or cloudy table for the
 * region's climate to see if precipitation comes, then a d20 for how heavy it
 * is. A natural 1 or 20 on the sky roll is an unusual day. Temperatures are
 * this system's own; the book leaves them to the GM. WWN itself only says that
 * foul weather slows travel.
 */
export const CLIMATES = ["temperate", "coastal", "mountain", "arid", "tropical", "cold"];

/** foul: halves travel. harsh: a night outdoors without shelter or fire is dangerous. hot: people need twice the water. */
export const CONDITIONS = {
  clear: { icon: "fa-sun", nightIcon: "fa-moon" },
  cloudy: { icon: "fa-cloud-sun", nightIcon: "fa-cloud-moon" },
  overcast: { icon: "fa-cloud" },
  fog: { icon: "fa-smog" },
  wind: { icon: "fa-wind" },
  drizzle: { icon: "fa-cloud-rain" },
  rain: { icon: "fa-cloud-showers-heavy", foul: true, harsh: true },
  storm: { icon: "fa-cloud-bolt", foul: true, harsh: true },
  snow: { icon: "fa-snowflake", foul: true, harsh: true },
  blizzard: { icon: "fa-icicles", foul: true, harsh: true },
  heat: { icon: "fa-temperature-high", hot: true },
  sandstorm: { icon: "fa-tornado", foul: true, harsh: true }
};

/*
 * How each region climate uses the book's tables. table: which of the arid,
 * temperate or tropical tables to use. sky: the d4 the book adds for wet
 * climates or takes off for arid ones. fog: chance in 6 that mild rain is fog.
 * gusty: chance in 6 of a windy day when no rain falls.
 */
const CLIMATE_RULES = {
  temperate: { table: "temperate", sky: 0, fog: 1, gusty: 1 },
  coastal: { table: "temperate", sky: 1, fog: 3, gusty: 1 },
  mountain: { table: "temperate", sky: 0, fog: 2, gusty: 2 },
  arid: { table: "arid", sky: -1, fog: 0, gusty: 1 },
  tropical: { table: "tropical", sky: 1, fog: 1, gusty: 0 },
  cold: { table: "temperate", sky: 0, fog: 1, gusty: 1 }
};

// Rolls on the clear and cloudy tables at or above these bring precipitation (Tables 8.1, 8.2).
const PRECIPITATION_AT = {
  arid: { clear: 20, cloudy: 16 },
  temperate: { clear: 17, cloudy: 11 },
  tropical: { clear: 14, cloudy: 8 }
};
// The arid table adds 1d6-1 to the intensity roll and the tropical one takes it off: higher is lighter.
const INTENSITY_SHIFT = { arid: 1, temperate: 0, tropical: -1 };

// Daytime average in Fahrenheit: spring, summer, autumn, winter.
const TEMPERATURES = {
  temperate: { spring: 55, summer: 76, autumn: 55, winter: 34 },
  coastal: { spring: 54, summer: 70, autumn: 57, winter: 43 },
  mountain: { spring: 40, summer: 60, autumn: 42, winter: 18 },
  arid: { spring: 80, summer: 98, autumn: 80, winter: 58 },
  tropical: { spring: 84, summer: 88, autumn: 84, winter: 78 },
  cold: { spring: 26, summer: 50, autumn: 28, winter: -2 }
};
const SHIFT = { clear: 3, overcast: -3, fog: -4, drizzle: -4, rain: -6, storm: -6, snow: -4, blizzard: -14, heat: 14, wind: -3 };

/** Chance that a day simply repeats the weather of the day before. */
const PERSISTENCE = 0.35;

const die = (random, faces) => Math.floor(random() * faces) + 1;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** Table 9: violent, moderate or mild. 1, 8 and 15 are violent; 2-4, 9-11 and 16-18 moderate; the rest mild. */
export function precipitationIntensity(roll) {
  const r = ((clamp(roll, 1, 20) - 1) % 7) + 1;
  if (roll >= 15) return roll === 15 ? "violent" : roll <= 18 ? "moderate" : "mild";
  return r === 1 ? "violent" : r <= 4 ? "moderate" : "mild";
}

/** The unusual-day table, keeping the results that are weather (1-63); the omens and portents are left to the GM. */
function unusualDay(random) {
  const roll = die(random, 100);
  if (roll <= 20) return { temp: 10 };
  if (roll <= 40) return { temp: -10 };
  if (roll <= 45) return { temp: 10 + die(random, 10) };
  if (roll <= 50) return { temp: -10 - die(random, 10) };
  if (roll <= 55) return { calm: true };
  if (roll <= 63) return { wind: true, gale: roll >= 61 };
  return {};
}

/**
 * Roll a day's weather.
 * @param {{climate:string, season:string, previous?:string|null, random?:()=>number}} opts
 * @returns {{key:string, temp:number}}
 */
export function rollWeather({ climate, season, previous = null, random = Math.random }) {
  const rules = CLIMATE_RULES[climate] ?? CLIMATE_RULES.temperate;
  const base = TEMPERATURES[climate]?.[season] ?? 55;
  const swing = Math.round((random() + random() - 1) * 12);
  let key;
  let unusual = {};
  if (previous && CONDITIONS[previous] && random() < PERSISTENCE) key = previous;
  else {
    // Table 7: clear on 1-10, cloudy on 11-20, before the climate's d4.
    const natural = die(random, 20);
    if (natural === 1 || natural === 20) unusual = unusualDay(random);
    const sky = natural + rules.sky * die(random, 4);
    const cloudy = sky >= 11;
    const wet = die(random, 20) >= PRECIPITATION_AT[rules.table][cloudy ? "cloudy" : "clear"];
    if (wet) {
      const intensity = precipitationIntensity(clamp(die(random, 20) + INTENSITY_SHIFT[rules.table] * (die(random, 6) - 1), 1, 20));
      if (intensity === "violent") key = "storm";
      else if (intensity === "moderate") key = "rain";
      else key = die(random, 6) <= rules.fog ? "fog" : "drizzle";
    } else if (unusual.wind || (!unusual.calm && die(random, 6) <= rules.gusty)) key = "wind";
    else key = !cloudy ? "clear" : sky >= 16 ? "overcast" : "cloudy";
    if (unusual.gale && key === "wind" && rules.table === "arid") key = "sandstorm";
  }
  let temp = base + swing + (SHIFT[key] ?? 0) + (unusual.temp ?? 0);
  if (temp <= 30 && (key === "drizzle" || key === "rain")) key = "snow";
  if (temp <= 30 && key === "storm") key = "blizzard";
  if (temp >= 95 && key === "clear") key = "heat";
  if (key === "snow" || key === "blizzard") temp = Math.min(temp, 32);
  return { key, temp };
}

export function weatherEffects(weather) {
  const c = CONDITIONS[weather?.key] ?? {};
  return { foul: !!c.foul, harsh: !!c.harsh || (weather?.temp ?? 50) <= 32, hot: !!c.hot || (weather?.temp ?? 50) >= 100 };
}

export function formatTemp(f, unit = "F") {
  return unit === "C" ? `${Math.round((f - 32) * 5 / 9)}°C` : `${Math.round(f)}°F`;
}
