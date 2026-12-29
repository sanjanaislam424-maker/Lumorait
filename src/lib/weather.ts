import { useCallback, useEffect, useRef, useState } from 'react';

export type WeatherCondition = 'sunny' | 'rainy' | 'cloudy' | 'snowy' | 'hot' | 'clearNight';

export type Weather = {
  temp: number;
  condition: WeatherCondition;
  city: string | null;
  isDay: boolean;
  source: 'gps' | 'ip' | 'cache' | 'estimate';
  stale: boolean;
  refreshing: boolean;
  refresh: () => void;
  syncNow: () => Promise<boolean>;
  setManualCity: (name: string, lat: number, lon: number) => void;
};

export type ForecastDay = {
  date: string;
  tempMax: number;
  tempMin: number;
  condition: WeatherCondition;
};

type WeatherCache = {
  lat: number;
  lon: number;
  cityBn: string | null;
  cityEn: string | null;
  temp: number;
  condition: WeatherCondition;
  isDay: boolean;
  source: 'gps' | 'ip';
  fetchedAt: number;
};

const CACHE_KEY = 'lumora_weather_cache_v1';
const CITY_OVERRIDE_KEY = 'lumora_weather_city_override_v1';
const TTL_MS = 30 * 60 * 1000;

type CityOverride = { name: string; lat: number; lon: number };

function readCache(): WeatherCache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (typeof c?.lat !== 'number' || typeof c?.lon !== 'number') return null;
    return c as WeatherCache;
  } catch {
    return null;
  }
}

function writeCache(c: WeatherCache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch {
    /* storage unavailable — cache is optional */
  }
}

function clearCache() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* ignore */
  }
}

function readCityOverride(): CityOverride | null {
  try {
    const raw = localStorage.getItem(CITY_OVERRIDE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (typeof c?.name !== 'string' || typeof c?.lat !== 'number' || typeof c?.lon !== 'number') return null;
    return c as CityOverride;
  } catch {
    return null;
  }
}

function writeCityOverride(c: CityOverride | null) {
  try {
    if (c) localStorage.setItem(CITY_OVERRIDE_KEY, JSON.stringify(c));
    else localStorage.removeItem(CITY_OVERRIDE_KEY);
  } catch {
    /* ignore */
  }
}

// WMO weather codes -> app condition (night-aware for clear skies)
function codeToCondition(code: number, temp: number, isDay: boolean): WeatherCondition {
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snowy';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rainy';
  if (isDay && temp >= 33 && (code === 0 || code === 1)) return 'hot';
  if (code === 0 || code === 1) return isDay ? 'sunny' : 'clearNight';
  return 'cloudy';
}

function seasonCondition(): WeatherCondition {
  const h = new Date().getHours();
  const night = h < 6 || h >= 19;
  const m = new Date().getMonth();
  let day: WeatherCondition;
  if (m >= 5 && m <= 8) day = Math.random() > 0.4 ? 'hot' : 'rainy';
  else if (m === 11 || m === 0 || m === 1) day = Math.random() > 0.5 ? 'snowy' : 'cloudy';
  else if (m >= 2 && m <= 4) day = Math.random() > 0.5 ? 'sunny' : 'cloudy';
  else day = 'cloudy';
  if (night && (day === 'sunny' || day === 'hot')) return 'clearNight';
  return day;
}

function baseTemp(c: WeatherCondition): number {
  switch (c) {
    case 'hot': return 36;
    case 'sunny': return 28;
    case 'rainy': return 24;
    case 'cloudy': return 22;
    case 'snowy': return 4;
    case 'clearNight': return 20;
  }
}

async function fetchJson(url: string, timeoutMs = 8000): Promise<any> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`http_${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function reverseGeocode(lat: number, lon: number, lang: 'bn' | 'en'): Promise<string | null> {
  try {
    const d = await fetchJson(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&accept-language=${lang === 'bn' ? 'bn' : 'en'}&zoom=10`
    );
    const a = d?.address || {};
    return a.city || a.town || a.village || a.county || d?.name || null;
  } catch {
    return null;
  }
}

// Manual city search (Open-Meteo geocoding, no key required)
export async function searchCity(query: string): Promise<{ name: string; lat: number; lon: number }[]> {
  if (!query.trim()) return [];
  const d = await fetchJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=5&language=bn&format=json`
  );
  return (d?.results || []).map((r: any) => ({
    name: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

function getGpsCoords(): Promise<{ lat: number; lon: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('no_geolocation'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) => reject(err),
      { timeout: 10000, maximumAge: 0, enableHighAccuracy: true }
    );
  });
}

async function locate(lang: 'bn' | 'en'): Promise<WeatherCache> {  let lat: number;
  let lon: number;
  let cityBn: string | null = null;
  let cityEn: string | null = null;
  let source: 'gps' | 'ip';

  try {
    // GPS/coordinates always first — IP geolocation is only a fallback and is
    // often wrong on mobile data, proxies and VPNs.
    const gps = await getGpsCoords();
    lat = gps.lat;
    lon = gps.lon;
    source = 'gps';
    [cityBn, cityEn] = await Promise.all([
      reverseGeocode(lat, lon, 'bn'),
      reverseGeocode(lat, lon, 'en'),
    ]);
  } catch {
    const d = await fetchJson('https://ipwho.is/');
    if (d?.success === false || typeof d?.latitude !== 'number' || typeof d?.longitude !== 'number') {
      throw new Error('ip_locate_failed');
    }
    lat = d.latitude;
    lon = d.longitude;
    cityEn = d.city || null;
    if (lang === 'bn') cityBn = cityEn;
    source = 'ip';
  }

  return { lat, lon, cityBn, cityEn, temp: 0, condition: 'cloudy', isDay: true, source, fetchedAt: 0 };
}

// Strict sync: GPS coordinates ONLY — never silently falls back to an IP guess.
async function locateGpsStrict(lang: 'bn' | 'en'): Promise<WeatherCache> {
  const gps = await getGpsCoords();
  const [cityBn, cityEn] = await Promise.all([
    reverseGeocode(gps.lat, gps.lon, 'bn'),
    reverseGeocode(gps.lat, gps.lon, 'en'),
  ]);
  return { lat: gps.lat, lon: gps.lon, cityBn, cityEn, temp: 0, condition: 'cloudy', isDay: true, source: 'gps', fetchedAt: 0 };
}

async function fetchLiveWeather(draft: WeatherCache): Promise<void> {
  const d = await fetchJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${draft.lat}&longitude=${draft.lon}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=7`
  );
  const temp = d?.current?.temperature_2m;
  if (typeof temp !== 'number') throw new Error('bad_weather_payload');
  draft.temp = Math.round(temp);
  draft.isDay = d?.current?.is_day === 1;
  draft.condition = codeToCondition(Number(d?.current?.weather_code ?? -1), draft.temp, draft.isDay);
  draft.fetchedAt = Date.now();
}

export function useWeather(lang: 'bn' | 'en' = 'en'): Weather {
  const [cache, setCache] = useState<WeatherCache | null>(() => readCache());
  const [override, setOverride] = useState<CityOverride | null>(() => readCityOverride());
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);

  // Full reset: wipe every cached location/weather key, then re-detect from GPS only.
  const syncNow = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setRefreshing(true);
    try {
      clearCache();
      writeCityOverride(null);
      setOverride(null);
      const draft = await locateGpsStrict(lang);
      await fetchLiveWeather(draft);
      writeCache(draft);
      setCache(draft);
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    } finally {
      inFlight.current = false;
      setRefreshing(false);
    }
  }, [lang]);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    try {
      const prev = readCache();
      // A forced refresh must not resurface a stale city: wipe the old cache first.
      if (!override) clearCache();

      const draft = override
        ? { lat: override.lat, lon: override.lon, cityBn: override.name, cityEn: override.name, temp: prev?.temp ?? baseTemp('cloudy'), condition: prev?.condition ?? 'cloudy', isDay: true, source: 'gps' as const, fetchedAt: 0 }
        : await locate(lang);

      await fetchLiveWeather(draft);
      writeCache(draft);
      setCache(draft);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setRefreshing(false);
    }
  }, [lang, override]);

  useEffect(() => {
    const c = readCache();
    if (!c || Date.now() - c.fetchedAt > TTL_MS) refresh();
  }, [refresh]);

  const setManualCity = useCallback((name: string, lat: number, lon: number) => {
    const next = { name, lat, lon };
    writeCityOverride(next);
    setOverride(next);
    clearCache();
    setCache(null);
    // Fetch immediately for the chosen city.
    (async () => {
      inFlight.current = true;
      setRefreshing(true);
      try {
        const draft: WeatherCache = { lat, lon, cityBn: name, cityEn: name, temp: baseTemp('cloudy'), condition: 'cloudy', isDay: true, source: 'gps', fetchedAt: 0 };
        await fetchLiveWeather(draft);
        writeCache(draft);
        setCache(draft);
        setFailed(false);
      } catch {
        setFailed(true);
      } finally {
        inFlight.current = false;
        setRefreshing(false);
      }
    })();
  }, []);

  if (cache) {
    const city = override
      ? override.name
      : (lang === 'bn' ? cache.cityBn || cache.cityEn : cache.cityEn || cache.cityBn);
    return {
      temp: cache.temp,
      condition: cache.condition,
      city,
      isDay: cache.isDay,
      source: cache.source,
      stale: Date.now() - cache.fetchedAt > TTL_MS,
      refreshing,
      refresh,
      syncNow,
      setManualCity,
    };
  }

  const condition = seasonCondition();
  return {
    temp: baseTemp(condition),
    condition,
    city: override?.name ?? null,
    isDay: condition !== 'clearNight',
    source: 'estimate',
    stale: true,
    refreshing,
    refresh,
    syncNow,
    setManualCity,
  };
}

export async function fetchForecast(lat: number, lon: number): Promise<ForecastDay[]> {
  const d = await fetchJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=7`
  );
  const days = d?.daily;
  if (!days || !Array.isArray(days.time)) throw new Error('bad_forecast_payload');
  return days.time.map((t: string, i: number) => ({
    date: t,
    tempMax: Math.round(days.temperature_2m_max[i]),
    tempMin: Math.round(days.temperature_2m_min[i]),
    condition: codeToCondition(Number(days.weather_code[i] ?? -1), Math.round(days.temperature_2m_max[i]), true),
  }));
}

export function cacheCoords(): { lat: number; lon: number } | null {
  const c = readCache();
  return c ? { lat: c.lat, lon: c.lon } : null;
}

export function clearWeatherStorage() {
  clearCache();
  writeCityOverride(null);
}

export function useClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);
  return now;
}

export function greetingKey(hour: number) {
  if (hour < 6) return 'goodNight' as const;
  if (hour < 12) return 'goodMorning' as const;
  if (hour < 17) return 'goodAfternoon' as const;
  if (hour < 21) return 'goodEvening' as const;
  return 'goodNight' as const;
}
