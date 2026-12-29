import { useCallback, useEffect, useRef, useState } from 'react';

export type WeatherCondition = 'sunny' | 'rainy' | 'cloudy' | 'snowy' | 'hot';

export type Weather = {
  temp: number;
  condition: WeatherCondition;
  city: string | null;
  stale: boolean;
  refreshing: boolean;
  refresh: () => void;
};

type WeatherCache = {
  lat: number;
  lon: number;
  cityBn: string | null;
  cityEn: string | null;
  temp: number;
  condition: WeatherCondition;
  fetchedAt: number;
};

const CACHE_KEY = 'lumora_weather_cache_v1';
const TTL_MS = 30 * 60 * 1000;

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

// WMO weather codes -> app condition
function codeToCondition(code: number, temp: number): WeatherCondition {
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snowy';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rainy';
  if (temp >= 33 && (code === 0 || code === 1)) return 'hot';
  if (code === 0 || code === 1) return 'sunny';
  return 'cloudy';
}

function seasonCondition(): WeatherCondition {
  const m = new Date().getMonth();
  if (m >= 5 && m <= 8) return Math.random() > 0.4 ? 'hot' : 'rainy';
  if (m === 11 || m === 0 || m === 1) return Math.random() > 0.5 ? 'snowy' : 'cloudy';
  if (m >= 2 && m <= 4) return Math.random() > 0.5 ? 'sunny' : 'cloudy';
  return 'cloudy';
}

function baseTemp(c: WeatherCondition): number {
  switch (c) {
    case 'hot': return 36;
    case 'sunny': return 28;
    case 'rainy': return 24;
    case 'cloudy': return 22;
    case 'snowy': return 4;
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

function getGpsCoords(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('no_geolocation'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => reject(err),
      { timeout: 8000, maximumAge: 5 * 60 * 1000 }
    );
  });
}

async function locate(lang: 'bn' | 'en'): Promise<WeatherCache> {
  let lat: number;
  let lon: number;
  let cityBn: string | null = null;
  let cityEn: string | null = null;

  try {
    const gps = await getGpsCoords();
    lat = gps.lat;
    lon = gps.lon;
    [cityBn, cityEn] = await Promise.all([
      reverseGeocode(lat, lon, 'bn'),
      reverseGeocode(lat, lon, 'en'),
    ]);
  } catch {
    // GPS denied/unavailable — fall back to IP-based location (city is English only)
    const d = await fetchJson('https://ipwho.is/');
    if (d?.success === false || typeof d?.latitude !== 'number' || typeof d?.longitude !== 'number') {
      throw new Error('ip_locate_failed');
    }
    lat = d.latitude;
    lon = d.longitude;
    cityEn = d.city || null;
    if (lang === 'bn') cityBn = cityEn;
  }

  return { lat, lon, cityBn, cityEn, temp: 0, condition: 'cloudy', fetchedAt: 0 };
}

async function fetchLiveWeather(draft: WeatherCache): Promise<void> {
  const d = await fetchJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${draft.lat}&longitude=${draft.lon}&current=temperature_2m,weather_code`
  );
  const temp = d?.current?.temperature_2m;
  if (typeof temp !== 'number') throw new Error('bad_weather_payload');
  draft.temp = Math.round(temp);
  draft.condition = codeToCondition(Number(d?.current?.weather_code ?? -1), draft.temp);
  draft.fetchedAt = Date.now();
}

export function useWeather(lang: 'bn' | 'en' = 'en'): Weather {
  const [cache, setCache] = useState<WeatherCache | null>(() => readCache());
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    try {
      const prev = readCache();
      const draft = await locate(lang);
      draft.temp = prev?.temp ?? baseTemp('cloudy');
      draft.condition = prev?.condition ?? 'cloudy';
      await fetchLiveWeather(draft);
      writeCache(draft);
      setCache(draft);
      setFailed(false);
    } catch {
      // Keep whatever is on screen; caller shows a retry control.
      setFailed(true);
    } finally {
      inFlight.current = false;
      setRefreshing(false);
    }
  }, [lang]);

  useEffect(() => {
    const c = readCache();
    if (!c || Date.now() - c.fetchedAt > TTL_MS) refresh();
  }, [refresh]);

  if (cache) {
    const city = lang === 'bn' ? cache.cityBn || cache.cityEn : cache.cityEn || cache.cityBn;
    return {
      temp: cache.temp,
      condition: cache.condition,
      city,
      stale: Date.now() - cache.fetchedAt > TTL_MS,
      refreshing,
      refresh,
    };
  }

  // No cache at all (first run / total failure): seasonal estimate so the UI is never blank.
  const condition = seasonCondition();
  return {
    temp: baseTemp(condition),
    condition,
    city: null,
    stale: failed || true,
    refreshing,
    refresh,
  };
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
