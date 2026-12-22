/**
 * Rolled weather by climate and season. These tables are this system's own,
 * not the book's; the book only says that foul weather slows travel.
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

// Weights per condition. "rain" and "drizzle" turn to snow when it is freezing.
const PATTERNS = {
  temperate: {
    spring: { clear: 5, cloudy: 5, overcast: 3, fog: 1, wind: 2, drizzle: 3, rain: 2, storm: 1 },
    summer: { clear: 8, cloudy: 5, overcast: 2, wind: 1, drizzle: 1, rain: 1, storm: 1, heat: 1 },
    autumn: { clear: 4, cloudy: 5, overcast: 4, fog: 2, wind: 2, drizzle: 3, rain: 2, storm: 1 },
    winter: { clear: 4, cloudy: 4, overcast: 5, fog: 1, wind: 2, drizzle: 2, snow: 3, blizzard: 1 }
  },
  coastal: {
    spring: { clear: 4, cloudy: 5, overcast: 4, fog: 3, wind: 3, drizzle: 3, rain: 2, storm: 1 },
    summer: { clear: 7, cloudy: 5, overcast: 2, fog: 2, wind: 2, drizzle: 1, rain: 1, storm: 1 },
    autumn: { clear: 3, cloudy: 4, overcast: 4, fog: 3, wind: 3, drizzle: 3, rain: 3, storm: 2 },
    winter: { clear: 3, cloudy: 4, overcast: 5, fog: 3, wind: 3, drizzle: 3, rain: 3, storm: 2 }
  },
  mountain: {
    spring: { clear: 4, cloudy: 5, overcast: 3, fog: 2, wind: 4, drizzle: 2, rain: 2, storm: 1, snow: 2 },
    summer: { clear: 6, cloudy: 5, overcast: 2, fog: 1, wind: 3, drizzle: 1, rain: 1, storm: 2 },
    autumn: { clear: 3, cloudy: 4, overcast: 4, fog: 2, wind: 4, drizzle: 2, rain: 2, storm: 1, snow: 2 },
    winter: { clear: 3, cloudy: 3, overcast: 4, wind: 4, snow: 6, blizzard: 3 }
  },
  arid: {
    spring: { clear: 10, cloudy: 4, wind: 3, drizzle: 1, heat: 2, sandstorm: 1 },
    summer: { clear: 9, cloudy: 1, wind: 2, heat: 8, sandstorm: 1 },
    autumn: { clear: 10, cloudy: 4, wind: 3, drizzle: 1, heat: 2, sandstorm: 1 },
    winter: { clear: 9, cloudy: 5, overcast: 2, wind: 3, drizzle: 1, rain: 1 }
  },
  tropical: {
    spring: { clear: 5, cloudy: 5, overcast: 2, fog: 1, drizzle: 3, rain: 3, storm: 1, heat: 2 },
    summer: { clear: 3, cloudy: 4, overcast: 3, drizzle: 3, rain: 5, storm: 3, heat: 3 },
    autumn: { clear: 4, cloudy: 5, overcast: 3, fog: 1, drizzle: 3, rain: 4, storm: 2, heat: 1 },
    winter: { clear: 8, cloudy: 5, overcast: 2, fog: 1, wind: 1, drizzle: 2, rain: 1, heat: 1 }
  },
  cold: {
    spring: { clear: 5, cloudy: 5, overcast: 4, fog: 1, wind: 3, drizzle: 1, snow: 3, blizzard: 1 },
    summer: { clear: 7, cloudy: 5, overcast: 3, fog: 2, wind: 2, drizzle: 2, rain: 1 },
    autumn: { clear: 4, cloudy: 4, overcast: 4, fog: 1, wind: 3, drizzle: 1, snow: 4, blizzard: 1 },
    winter: { clear: 4, cloudy: 3, overcast: 4, wind: 4, snow: 5, blizzard: 4 }
  }
};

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

/**
 * Roll a day's weather.
 * @param {{climate:string, season:string, previous?:string|null, random?:()=>number}} opts
 * @returns {{key:string, temp:number}}
 */
export function rollWeather({ climate, season, previous = null, random = Math.random }) {
  const pattern = PATTERNS[climate]?.[season] ?? PATTERNS.temperate.spring;
  let key;
  if (previous && pattern[previous] && random() < PERSISTENCE) key = previous;
  else {
    const entries = Object.entries(pattern);
    let pick = random() * entries.reduce((n, [, w]) => n + w, 0);
    key = (entries.find(([, w]) => (pick -= w) < 0) ?? entries.at(-1))[0];
  }
  const base = TEMPERATURES[climate]?.[season] ?? 55;
  const swing = Math.round((random() + random() - 1) * 12);
  let temp = base + swing + (SHIFT[key] ?? 0);
  if (temp <= 30 && key === "drizzle") key = "snow";
  if (temp <= 30 && key === "rain") key = "snow";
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
