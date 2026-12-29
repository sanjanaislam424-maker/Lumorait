import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Film, Upload, Link2, Wand2, Download, Loader2, KeyRound,
  ExternalLink, Clapperboard, Gauge, CheckCircle2, FileVideo, Settings2,
  History, Eye, EyeOff, Palette, Sparkles, Type, Coins, Clock, Info,
} from 'lucide-react';
import { supabase, supabaseUrl, supabaseAnonKey } from '@/lib/supabase';
import { useApp } from '@/lib/AppContext';
import { Card, Button, Modal } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { CaptionStudioPanel } from '@/components/CaptionStudioPanel';
import {
  BUILTIN_FONTS, DEFAULT_STUDIO, VISUAL_STYLES, ENTRANCE_ANIMATIONS,
  ensureFontReady, registerCustomFont, renderCaptionFrame,
  type CaptionStudioConfig, type CustomFont, type VisualStyleId, type AnimationId, type CaptionLang,
} from '@/lib/captionStudio';

const EXTRA_GENERATION_COINS = 1000;
const WATERMARK_REMOVAL_COINS = 300;

const VIDEO_FETCH_API_URL = (import.meta.env.VITE_VIDEO_FETCH_API_URL as string | undefined) ?? '';

export type ShortsClip = {
  title: string;
  start_time: string;
  end_time: string;
  captions: { start: number; end: number; text: string }[];
};

type ExportRow = {
  id: string;
  video_title: string;
  clip_title: string;
  duration_seconds: number | null;
  file_size_bytes: number | null;
  created_at: string;
  expires_at: string;
};

const RETENTION_DAYS = 7;

function expiryLabel(expiresAt: string, lang: 'bn' | 'en'): string {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return lang === 'bn' ? 'আজই মুছে যাবে' : 'Expires today';
  const days = Math.ceil(ms / (24 * 60 * 60 * 1000));
  if (days <= 1) return lang === 'bn' ? 'আজই মুছে যাবে' : 'Expires today';
  return lang === 'bn' ? `${days} দিনে মুছে যাবে` : `Expires in ${days} days`;
}

function isExpired(expiresAt: string): boolean {
  return new Date(expiresAt).getTime() <= Date.now();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function timeToSeconds(t: string): number {
  const parts = t.split(':').map(Number);
  if (parts.length === 3) return (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
  if (parts.length === 2) return (parts[0] || 0) * 60 + (parts[1] || 0);
  return Number(t) || 0;
}

function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function fmtBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function watermarkToPngBase64(): string {
  const cnv = document.createElement('canvas');
  cnv.width = 300;
  cnv.height = 64;
  const ctx = cnv.getContext('2d');
  if (!ctx) return '';
  ctx.font = 'bold 32px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundedRectPath(ctx, 0, 8, 300, 48, 24);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText('lumorait', 150, 33);
  return cnv.toDataURL('image/png').split(',')[1] ?? '';
}

// Singleton loader for FFmpeg.wasm core (SharedArrayBuffer needs COOP/COEP headers).
let ffmpegSingleton: Promise<any> | null = null;
function loadFFmpeg(onProgress?: (p: number) => void): Promise<any> {
  if (!ffmpegSingleton) {
    ffmpegSingleton = (async () => {
      const { FFmpeg } = await import('@ffmpeg/ffmpeg');
      const { toBlobURL } = await import('@ffmpeg/util');
      const ffmpeg = new FFmpeg();
      if (onProgress) ffmpeg.on('progress', ({ progress }: { progress: number }) => onProgress(progress));
      const base = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd';
      await ffmpeg.load({
        coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      return ffmpeg;
    })();
  }
  return ffmpegSingleton;
}

async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

function resolveFont(config: CaptionStudioConfig, customFonts: CustomFont[]): { family: string; weight: string } {
  if (config.fontId.startsWith('custom:')) {
    const f = customFonts.find((c) => c.id === config.fontId);
    return { family: f ? f.family.replace(/"/g, '') : 'sans-serif', weight: '700' };
  }
  const f = BUILTIN_FONTS.find((b) => b.id === config.fontId);
  return { family: f ? f.family.replace(/"/g, '') : 'sans-serif', weight: f?.weight ?? '700' };
}

export function ShortsEditor() {
  const { profile, refreshProfile, lang } = useApp();
  const { notify } = useToast();
  const unlocked = !!profile?.editor_unlocked;
  const tier = profile?.membership_tier || 'free';
  const planLabel = tier === 'vip' ? 'VIP' : tier === 'pro' ? 'Pro' : 'Free';
  const limit = profile?.generation_limit ?? 3;
  const used = profile?.generations_used ?? 0;

  const [subTab, setSubTab] = useState<'editor' | 'history'>('editor');
  const [file, setFile] = useState<File | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoDuration, setVideoDuration] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [clips, setClips] = useState<ShortsClip[]>([]);
  const [exportingIndex, setExportingIndex] = useState<number | null>(null);
  const [exportProgress, setExportProgress] = useState(0);

  const [studio, setStudio] = useState<CaptionStudioConfig>(DEFAULT_STUDIO);
  const [customFonts, setCustomFonts] = useState<CustomFont[]>([]);
  const [styleMatched, setStyleMatched] = useState(false);

  // Edit mode: 'auto' = Match Reference Video (AI styles everything, manual
  // controls hidden); 'manual' = Custom Manual Edit (full Caption Studio).
  const [editMode, setEditMode] = useState<'auto' | 'manual'>('manual');
  // When the server reports quota_exceeded, offer a 1,000-coin fallback.
  const [quotaFallback, setQuotaFallback] = useState<{ balance: number } | null>(null);
  const [payingWithCoins, setPayingWithCoins] = useState(false);
  // Paid watermark removal (free/pro): server-verified 300-coin purchase.
  const [removeWatermark, setRemoveWatermark] = useState(false);
  const [buyingWatermark, setBuyingWatermark] = useState(false);

  // Reference video state
  const [refFile, setRefFile] = useState<File | null>(null);
  const [refUrl, setRefUrl] = useState<string | null>(null);
  const [refAnalyzing, setRefAnalyzing] = useState(false);
  const refInputRef = useRef<HTMLInputElement>(null);

  const [historyRows, setHistoryRows] = useState<ExportRow[]>([]);
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [keyEmail, setKeyEmail] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [keySubmitting, setKeySubmitting] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Keep the active font loaded whenever it changes so canvas renders immediately.
  useEffect(() => {
    const { family, weight } = resolveFont(studio, customFonts);
    ensureFontReady(family, weight);
  }, [studio.fontId, customFonts, studio]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshProfileSafe = useCallback(async () => {
    try { await refreshProfile(); } catch { /* non-fatal */ }
  }, [refreshProfile]);

  useEffect(() => {
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [objectUrl]);

  useEffect(() => {
    return () => { if (refUrl) URL.revokeObjectURL(refUrl); };
  }, [refUrl]);

  // Best-effort on-open cleanup so expired rows disappear even before the
  // daily cron fires; then load the fresh history.
  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const token = await getAccessToken();
      if (token && !cleanupRunning) {
        setCleanupRunning(true);
        try {
          await fetch(`${supabaseUrl}/functions/v1/shorts-cleanup-expired-videos`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, Apikey: supabaseAnonKey },
          });
        } catch { /* cleanup is best-effort */ } finally {
          setCleanupRunning(false);
        }
      }
    } catch { /* session lookup failed — still show history */ }
    const { data } = await supabase
      .from('shorts_export_history')
      .select('id, video_title, clip_title, duration_seconds, file_size_bytes, created_at, expires_at')
      .order('created_at', { ascending: false })
      .limit(100);
    setHistoryRows(((data as ExportRow[]) || []).filter((r) => !isExpired(r.expires_at)));
    setHistoryLoading(false);
  }, []);

  useEffect(() => {
    if (unlocked && subTab === 'history') loadHistory();
  }, [unlocked, subTab, loadHistory]);

  const pickFile = (f: File | null) => {
    if (!f) return;
    if (!f.type.startsWith('video/') && !/\.(mp4|mov|webm)$/i.test(f.name)) {
      notify(lang === 'bn' ? 'শুধু MP4/MOV/WEBM ভিডিও দাও।' : 'Only MP4/MOV/WEBM videos are supported.', 'error');
      return;
    }
    if (f.size > 500 * 1024 * 1024) {
      notify(lang === 'bn' ? 'ভিডিওটি খুব বড় (সর্বোচ্চ ৫০০ MB)।' : 'Video too large (max 500 MB).', 'error');
      return;
    }
    setClips([]);
    setFile(f);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    setObjectUrl(URL.createObjectURL(f));
    setVideoDuration(0);
  };

  const pickRefFile = (f: File | null) => {
    if (!f) return;
    if (!f.type.startsWith('video/') && !/\.(mp4|mov|webm)$/i.test(f.name)) {
      notify(lang === 'bn' ? 'রেফারেন্স ভিডিও MP4/MOV/WEBM হতে হবে।' : 'Reference video must be MP4/MOV/WEBM.', 'error');
      return;
    }
    if (f.size > 100 * 1024 * 1024) {
      notify(lang === 'bn' ? 'রেফারেন্স ভিডিও খুব বড়।' : 'Reference video is too large.', 'error');
      return;
    }
    setStyleMatched(false);
    setRefFile(f);
    if (refUrl) URL.revokeObjectURL(refUrl);
    setRefUrl(URL.createObjectURL(f));
  };

  // Mode A: analyze the source video, then automatically match the reference
  // video's caption style (no manual controls are shown in this mode).
  const analyzeAuto = async () => {
    if (!file || analyzing) return;
    if (!refFile) {
      notify(lang === 'bn' ? 'আগে রেফারেন্স ভিডিও আপলোড করো।' : 'Upload a reference video first.', 'error');
      return;
    }
    await analyze(true);
    if (refFile && !refAnalyzing) await analyzeRefStyle();
  };

  const analyze = async (isAutoRetry = false, useCoinsOverride?: boolean) => {
    if (!file || analyzing) return;
    if (file.size > 15 * 1024 * 1024) {
      notify(
        lang === 'bn'
          ? 'AI বিশ্লেষণের জন্য ভিডিও ১৫ MB এর কম হতে হবে — ছোট ক্লিপ দাও।'
          : 'AI analysis needs the video under 15 MB — use a shorter clip.',
        'error'
      );
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      notify(lang === 'bn' ? 'আবার লগইন করো।' : 'Please sign in again.', 'error');
      return;
    }
    setAnalyzing(true);
    try {
      const buf = await file.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buf);
      const CHUNK = 0x8000;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
      }
      const base64 = btoa(binary);

      const res = await fetch(`${supabaseUrl}/functions/v1/shorts-analyze-video`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Apikey: supabaseAnonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          videoBase64: base64,
          mimeType: file.type || 'video/mp4',
          useCoins: useCoinsOverride === true,
        }),
      });

      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        if (body?.code === 'quota_exceeded') {
          // Offer the 1,000-coin fallback instead of a hard block.
          setQuotaFallback({ balance: Number(body?.coinBalance ?? profile?.lumora_coins ?? 0) });
          notify(
            lang === 'bn' ? 'মাসিক কোটা শেষ — কয়েন দিয়ে চালিয়ে যেতে পারো।' : 'Monthly quota used — you can continue with coins.',
            'info'
          );
        } else {
          notify(body?.message || `Analysis failed (HTTP ${res.status})`, 'error');
        }
        return;
      }
      setQuotaFallback(null);
      if (isAutoRetry) setEditMode('auto');
      const found: ShortsClip[] = Array.isArray(body.clips) ? body.clips : [];
      if (found.length === 0) {
        notify(lang === 'bn' ? 'কোনো শর্টস পাওয়া যায়নি।' : 'No clips were returned.', 'error');
        return;
      }
      setClips(found);
      if (body.coins_spent > 0) {
        notify(
          lang === 'bn' ? `${body.coins_spent} কয়েন কাটা হয়েছে।` : `${body.coins_spent} coins deducted.`,
          'info'
        );
      }
      await refreshProfileSafe();
      notify(lang === 'bn' ? `${found.length}টি শর্টস পাওয়া গেছে!` : `${found.length} shorts found!`, 'success');
    } catch {
      notify(lang === 'bn' ? 'বিশ্লেষণ ব্যর্থ — আবার চেষ্টা করো।' : 'Analysis failed — try again.', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const analyzeWithCoins = async () => {
    setPayingWithCoins(true);
    try { await analyze(false, true); } finally { setPayingWithCoins(false); }
  };

  const urlLooksValid = /^(https?:\/\/)/i.test(videoUrl.trim());
  const canStart = editMode === 'auto'
    ? (!!file || urlLooksValid) && !!refFile
    : (!!file || urlLooksValid);
  const startHint = !file && !urlLooksValid
    ? (lang === 'bn' ? 'চালিয়ে যেতে একটি সোর্স ভিডিও আপলোড করো বা লিংক দাও।' : 'Please upload a source video or paste a link to continue.')
    : editMode === 'auto' && !refFile
      ? (lang === 'bn' ? 'রেফারেন্স মোডে চালিয়ে যেতে একটি রেফারেন্স ভিডিও আপলোড করো।' : 'Please upload a reference video to continue in Match Reference mode.')
      : '';

  const startEditing = async () => {
    if (analyzing) return;
    if (!file && urlLooksValid) {
      notify(lang === 'bn' ? 'লিংক ইমপোর্ট এখনো কনফিগার করা নেই — ফাইল আপলোড করো।' : 'Link import is not configured yet — upload the file directly.', 'info');
      return;
    }
    if (editMode === 'auto') await analyzeAuto();
    else await analyze();
  };

  const analyzeRefStyle = async () => {
    if (!refFile || refAnalyzing) return;
    if (refFile.size > 40 * 1024 * 1024) {
      notify(lang === 'bn' ? 'রেফারেন্স ভিডিও ৪০ MB এর কম হতে হবে।' : 'Reference video must be under 40 MB.', 'error');
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      notify(lang === 'bn' ? 'আবার লগইন করো।' : 'Please sign in again.', 'error');
      return;
    }
    setRefAnalyzing(true);
    try {
      const buf = await refFile.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buf);
      const CHUNK = 0x8000;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
      }
      const res = await fetch(`${supabaseUrl}/functions/v1/shorts-analyze-style`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Apikey: supabaseAnonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          videoBase64: btoa(binary),
          mimeType: refFile.type || 'video/mp4',
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok || !body?.style) {
        notify(body?.message || `Style analysis failed (HTTP ${res.status})`, 'error');
        return;
      }
      const s = body.style;
      const fontOk = s.matched_font && BUILTIN_FONTS.some((f) => f.id === s.matched_font);
      const styleOk = s.matched_visual_style && VISUAL_STYLES.some((v) => v.id === s.matched_visual_style);
      const animOk = s.matched_animation && ENTRANCE_ANIMATIONS.some((a) => a.id === s.matched_animation);
      setStudio((prev) => ({
        ...prev,
        lang: (s.matched_language === 'en' ? 'en' : 'bn') as CaptionLang,
        fontId: fontOk ? s.matched_font : prev.fontId,
        visualStyle: (styleOk ? s.matched_visual_style : prev.visualStyle) as VisualStyleId,
        animation: (animOk ? s.matched_animation : prev.animation) as AnimationId,
        primaryColor: typeof s.primary_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.primary_color) ? s.primary_color : prev.primaryColor,
        highlightColor: typeof s.highlight_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.highlight_color) ? s.highlight_color : prev.highlightColor,
        backgroundBox: typeof s.background_color === 'string' && s.background_color.toLowerCase() !== 'none' && s.background_color !== '',
        backgroundColor: typeof s.background_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.background_color) ? `${s.background_color}b3` : prev.backgroundColor,
        position: (['top', 'center', 'bottom'].includes(s.caption_position) ? s.caption_position : prev.position) as CaptionStudioConfig['position'],
        wordsPerLine: Number.isFinite(s.words_per_line) ? Math.min(6, Math.max(2, Math.round(s.words_per_line))) : prev.wordsPerLine,
      }));
      setStyleMatched(true);
      notify(
        lang === 'bn' ? `স্টাইল ম্যাচ হয়েছে: ${s.summary || ''}` : `Style matched: ${s.summary || ''}`,
        'success'
      );
    } catch {
      notify(lang === 'bn' ? 'স্টাইল বিশ্লেষণ ব্যর্থ।' : 'Style analysis failed.', 'error');
    } finally {
      setRefAnalyzing(false);
    }
  };

  const uploadFont = async (f: File) => {
    try {
      const isBengali = /[\u0980-\u09FF]/.test(f.name) || studio.lang === 'bn';
      const registered = await registerCustomFont(f, isBengali ? 'bn' : 'en');
      setCustomFonts((prev) => [...prev, registered]);
      setStudio((p) => ({ ...p, fontId: registered.id }));
      notify(lang === 'bn' ? `ফন্ট লোড হয়েছে: ${registered.label}` : `Font loaded: ${registered.label}`, 'success');
    } catch {
      notify(lang === 'bn' ? 'ফন্ট ফাইল লোড করা যায়নি।' : 'Could not load that font file.', 'error');
    }
  };

  const submitKey = async () => {
    const email = keyEmail.trim();
    if (!email || !keyInput.trim() || keySubmitting) return;
    if (!EMAIL_RE.test(email)) {
      setKeyError(lang === 'bn' ? 'সঠিক ইমেইল ঠিকানা দাও।' : 'Enter a valid email address.');
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      setKeyError(lang === 'bn' ? 'আবার লগইন করো।' : 'Please sign in again.');
      return;
    }
    setKeySubmitting(true);
    setKeyError(null);
    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/shorts-test-and-save-key`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Apikey: supabaseAnonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: keyInput.trim(), apiKeyEmail: email }),
      });
      const body = await res.json().catch(() => null);
      if (!body?.ok) {
        setKeyError(body?.message || 'Key test failed');
        return;
      }
      await refreshProfileSafe();
      setKeyModalOpen(false);
      setKeyInput('');
      setKeyEmail('');
      notify(lang === 'bn' ? 'কী সংরক্ষিত — এডিটর আনলক!' : 'Key saved — editor unlocked!', 'success');
    } catch {
      setKeyError(lang === 'bn' ? 'নেটওয়ার্ক সমস্যা — আবার চেষ্টা করো।' : 'Network error — try again.');
    } finally {
      setKeySubmitting(false);
    }
  };

  const fetchFromUrl = () => {
    if (!videoUrl.trim()) return;
    if (!VIDEO_FETCH_API_URL) {
      notify(
        lang === 'bn'
          ? 'লিংক থেকে আনার সার্ভিস এখনো কনফিগার করা নেই — সরাসরি ফাইল আপলোড করো।'
          : 'URL import service is not configured — please upload the file directly.',
        'info'
      );
      return;
    }
    notify(lang === 'bn' ? 'লিংক ইমপোর্ট শীঘ্রই আসছে।' : 'URL import coming soon.', 'info');
  };

  // Frame-accurate export: renders each caption overlay PNG via the Caption
  // Studio renderer (canvas), then composites with FFmpeg.wasm.
  const exportClip = async (clip: ShortsClip, index: number) => {
    if (!file || exportingIndex !== null) return;
    setExportingIndex(index);
    setExportProgress(0);
    try {
      const ffmpeg = await loadFFmpeg((p) => setExportProgress(Math.min(100, Math.max(0, Math.round(p * 100)))));
      const { fetchFile } = await import('@ffmpeg/util');

      const ext = (/\.(mp4|mov|webm)$/i.exec(file.name)?.[0] || '.mp4').toLowerCase();
      const inputName = `input${ext}`;
      await ffmpeg.writeFile(inputName, await fetchFile(file));

      const start = timeToSeconds(clip.start_time);
      const end = timeToSeconds(clip.end_time);
      const duration = Math.max(1, end - start);
      // Watermark: VIP always clean. Free/pro skip it only after a verified
      // 300-coin server purchase.
      let showWatermark = tier !== 'vip';
      if (showWatermark && removeWatermark) {
        const token = await getAccessToken();
        if (token) {
          const res = await fetch(`${supabaseUrl}/functions/v1/shorts-purchase-watermark-removal`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, Apikey: supabaseAnonKey, 'Content-Type': 'application/json' },
            body: '{}',
          });
          const body = await res.json().catch(() => null);
          if (res.ok && body?.ok && body?.watermarkRemoved) {
            showWatermark = false;
            setRemoveWatermark(false);
            await refreshProfileSafe();
            notify(lang === 'bn' ? '৩০০ কয়েনে ওয়াটারমার্ক সরানো হয়েছে।' : 'Watermark removed for 300 coins.', 'success');
          } else {
            setRemoveWatermark(false);
            notify(body?.message || 'Watermark removal failed — exporting with watermark.', 'error');
          }
        }
      }
      const { family, weight } = resolveFont(studio, customFonts);

      // Ensure the active font is ready before canvas rendering.
      await ensureFontReady(family, weight);

      const extraInputs: string[] = [];
      const chains: string[] = [];
      let prev = 'base';
      let inputIdx = 0;

      chains.push('[0:v]crop=ih*9/16:ih,scale=1080:1920,fps=30[base]');

      if (showWatermark) {
        const wmB64 = watermarkToPngBase64();
        if (wmB64) {
          inputIdx += 1;
          await ffmpeg.writeFile('wm.png', base64ToUint8(wmB64));
          extraInputs.push('-i', 'wm.png');
          const next = `v${inputIdx}`;
          chains.push(`[${prev}][${inputIdx}:v]overlay=1080-320:40[${next}]`);
          prev = next;
        }
      }

      // One PNG per caption: full-frame 1080x1920 with the caption rendered at
      // its settled (post-entrance) state, timed to clip-relative overlay windows.
      const caps = clip.captions.slice(0, 40);
      const written: string[] = [];
      for (let i = 0; i < caps.length; i++) {
        const cap = caps[i];
        if (!cap?.text?.trim()) continue;
        const from = Math.max(0, (cap.start || 0) - start);
        const to = Math.max(from + 0.1, (cap.end || cap.start || 0) - start);
        const cnv = document.createElement('canvas');
        cnv.width = 1080;
        cnv.height = 1920;
        const ctx = cnv.getContext('2d');
        if (!ctx) continue;
        const mid = (from + to) / 2;
        const drew = renderCaptionFrame(ctx, {
          text: cap.text,
          start: from,
          end: to,
          now: mid,
          config: studio,
          fontCssFamily: family,
          fontWeight: weight,
          canvasWidth: 1080,
          canvasHeight: 1920,
        });
        if (!drew) continue;
        const b64 = cnv.toDataURL('image/png').split(',')[1] ?? '';
        if (!b64) continue;
        const fname = `cap${i}.png`;
        await ffmpeg.writeFile(fname, base64ToUint8(b64));
        written.push(fname);
        inputIdx += 1;
        const next = `v${inputIdx}`;
        chains.push(
          `[${prev}][${inputIdx}:v]overlay=0:0:enable='between(t,${from.toFixed(2)},${to.toFixed(2)})'[${next}]`
        );
        prev = next;
      }

      const hasOverlays = inputIdx > 0;
      const commonArgs = [
        '-ss', String(start),
        '-t', String(duration),
        '-i', inputName,
        ...extraInputs,
      ];

      if (hasOverlays) {
        chains.push(`[${prev}]format=yuv420p[vout]`);
        await ffmpeg.exec([
          ...commonArgs,
          '-filter_complex', chains.join(';'),
          '-map', '[vout]', '-map', '0:a?',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
          '-c:a', 'aac', '-b:a', '128k',
          '-movflags', '+faststart',
          'output.mp4',
        ]);
      } else {
        await ffmpeg.exec([
          ...commonArgs,
          '-vf', 'crop=ih*9/16:ih,scale=1080:1920,fps=30,format=yuv420p',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
          '-c:a', 'aac', '-b:a', '128k',
          '-movflags', '+faststart',
          'output.mp4',
        ]);
      }

      const data = await ffmpeg.readFile('output.mp4');
      const blob = new Blob([data as BlobPart], { type: 'video/mp4' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `lumorait-short-${index + 1}.mp4`;
      a.click();
      URL.revokeObjectURL(blobUrl);

      await ffmpeg.deleteFile(inputName);
      await ffmpeg.deleteFile('output.mp4');
      for (const fname of written) await ffmpeg.deleteFile(fname).catch(() => undefined);
      if (showWatermark) await ffmpeg.deleteFile('wm.png').catch(() => undefined);

      // Log the export (non-fatal if it fails).
      try {
        await supabase.from('shorts_export_history').insert({
          video_title: file.name,
          clip_title: clip.title || `Short #${index + 1}`,
          duration_seconds: duration,
          file_size_bytes: blob.size,
        });
      } catch { /* history logging is best-effort */ }

      notify(lang === 'bn' ? 'এক্সপোর্ট সম্পন্ন!' : 'Export complete!', 'success');
    } catch (err) {
      console.error('export failed', err);
      notify(lang === 'bn' ? 'এক্সপোর্ট ব্যর্থ — আবার চেষ্টা করো।' : 'Export failed — try again.', 'error');
    } finally {
      setExportingIndex(null);
      setExportProgress(0);
    }
  };

  const keyForm = (compact: boolean) => (
    <div className={compact ? 'space-y-3' : 'max-w-md mx-auto space-y-3 text-left'}>
      <div>
        <label className="text-xs text-slate-400 block mb-1">
          {lang === 'bn' ? 'এই কী-এর ইমেইল (Google/Gmail)' : 'Email of this API key (Google/Gmail)'}
        </label>
        <input
          type="email"
          value={keyEmail}
          onChange={(e) => setKeyEmail(e.target.value)}
          placeholder="example@gmail.com"
          autoComplete="email"
          className="w-full bg-slate-700 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm outline-none focus:border-amber-400/50"
        />
      </div>
      <div>
        <label className="text-xs text-slate-400 block mb-1">{lang === 'bn' ? 'Gemini API কী' : 'Gemini API key'}</label>
        <div className="relative">
          <input
            type={showKey ? 'text' : 'password'}
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="AIza..."
            autoComplete="off"
            className="w-full bg-slate-700 border border-white/10 rounded-xl px-3 py-2.5 pr-12 text-white text-sm outline-none focus:border-amber-400/50"
          />
          <button
            type="button"
            onClick={() => setShowKey((s) => !s)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition"
            aria-label={showKey ? 'Hide key' : 'Show key'}
          >
            {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>
      {keyError && (
        <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{keyError}</p>
      )}
      <Button className="w-full" disabled={!keyEmail.trim() || !keyInput.trim() || keySubmitting} onClick={submitKey}>
        {keySubmitting
          ? <><Loader2 size={16} className="animate-spin" /> {lang === 'bn' ? 'যাচাই হচ্ছে...' : 'Testing...'}</>
          : <><CheckCircle2 size={16} /> {lang === 'bn' ? 'সাবমিট করো' : 'Submit key'}</>}
      </Button>
    </div>
  );

  // ---------- KEY GATE ----------
  if (!unlocked) {
    return (
      <div className="space-y-4">
        <Header lang={lang} used={used} limit={limit} planLabel={planLabel} coins={profile?.lumora_coins ?? 0} />
        <Card>
          <div className="text-center py-8 px-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-500/15 flex items-center justify-center mb-4">
              <KeyRound size={28} className="text-amber-400" />
            </div>
            <h2 className="text-lg font-bold text-white mb-2">
              {lang === 'bn' ? 'গেমিনি API কী দিয়ে আনলক করো' : 'Connect Gemini API Key to Unlock'}
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed mb-4 max-w-md mx-auto">
              {lang === 'bn'
                ? 'এডিটর চালাতে একটি ফ্রি Gemini API কী পুলে যোগ করতে হবে — কী-এর সাথে তার Gmail ঠিকানাও দাও। কী কখনো ব্রাউজারে দেখা যায় না।'
                : 'Add a free Gemini API key to the shared pool to power the editor — include the Gmail address the key was created with. Keys are never exposed in the browser.'}
            </p>
            <a
              href="https://aistudio.google.com"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm text-amber-300 hover:text-amber-200 underline mb-6"
            >
              {lang === 'bn' ? 'Google AI Studio থেকে ফ্রি কী নাও' : 'Get a free key at Google AI Studio'}
              <ExternalLink size={14} />
            </a>
            {keyForm(false)}
            <p className="text-[11px] text-slate-500 max-w-md mx-auto mt-3 text-left">
              {lang === 'bn'
                ? 'একাধিক কী দিতে পারো — আনলকের পর এডিটরে "আরেকটি কী যোগ করো"।'
                : 'You can submit multiple keys — use "Add another API key" in the editor after unlocking.'}
            </p>
          </div>
        </Card>
      </div>
    );
  }

  // ---------- HISTORY TAB ----------
  if (subTab === 'history') {
    return (
      <div className="space-y-4">
        <Header lang={lang} used={used} limit={limit} planLabel={planLabel} coins={profile?.lumora_coins ?? 0} />
        <div className="flex gap-2">
          <button onClick={() => setSubTab('editor')} className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-800 text-slate-300">
            {lang === 'bn' ? 'এডিটর' : 'Editor'}
          </button>
          <button onClick={() => setSubTab('history')} className="px-4 py-2 rounded-xl text-xs font-medium bg-amber-500 text-white flex items-center gap-1.5">
            <History size={14} /> {lang === 'bn' ? 'এক্সপোর্ট হিস্টোরি' : 'Export History'}
          </button>
        </div>
        <Card>
          <p className="mb-3 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2 flex items-start gap-1.5">
            <Clock size={13} className="mt-0.5 shrink-0" />
            {lang === 'bn'
              ? `এডিট করা ভিডিও ${RETENTION_DAYS} দিন রাখা হয় এবং এরপর অটো ডিলিট হয়। ক্লিপগুলো ডাউনলোড করে নাও।`
              : `Edited videos are kept for ${RETENTION_DAYS} days and automatically deleted after that. Please download your clips.`}
          </p>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-white">{lang === 'bn' ? 'আগের ডাউনলোড' : 'Previously downloaded clips'}</h3>
            <Button variant="ghost" className="text-xs" onClick={loadHistory} disabled={historyLoading}>
              {historyLoading ? <Loader2 size={14} className="animate-spin" /> : <History size={14} />}
            </Button>
          </div>
          {historyLoading && historyRows.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">{lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading...'}</p>
          ) : historyRows.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">
              {lang === 'bn' ? 'এখনো কোনো এক্সপোর্ট নেই — প্রথম শর্ট ডাউনলোড করো!' : 'No exports yet — download your first short!'}
            </p>
          ) : (
            <div className="space-y-2">
              {historyRows.map((row) => (
                <div key={row.id} className="bg-slate-800/50 border border-white/10 rounded-xl p-3 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-amber-500/15 flex items-center justify-center shrink-0">
                    <FileVideo size={16} className="text-amber-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-white font-medium truncate">{row.clip_title}</p>
                    <p className="text-xs text-slate-500 truncate">{lang === 'bn' ? 'উৎস' : 'From'}: {row.video_title}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs text-slate-300">{new Date(row.created_at).toLocaleDateString()}</p>
                    <p className="text-[11px] text-slate-500">
                      {row.duration_seconds ? fmtDuration(row.duration_seconds) : ''} {row.file_size_bytes ? `• ${fmtBytes(row.file_size_bytes)}` : ''}
                    </p>
                    <span className={`inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded-full border ${
                      isExpired(row.expires_at) || new Date(row.expires_at).getTime() - Date.now() < 24 * 60 * 60 * 1000
                        ? 'text-red-300 bg-red-500/10 border-red-500/25'
                        : 'text-slate-400 bg-slate-700/40 border-white/10'
                    }`}>
                      <Clock size={9} className="inline mr-0.5 -mt-0.5" />
                      {expiryLabel(row.expires_at, lang)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  }

  // ---------- MAIN WORKSPACE ----------
  return (
    <div className="space-y-4">
      <Header lang={lang} used={used} limit={limit} planLabel={planLabel} coins={profile?.lumora_coins ?? 0} />
      <div className="flex gap-2">
        <button onClick={() => setSubTab('editor')} className="px-4 py-2 rounded-xl text-xs font-medium bg-amber-500 text-white">
          {lang === 'bn' ? 'এডিটর' : 'Editor'}
        </button>
        <button onClick={() => setSubTab('history')} className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-800 text-slate-300 flex items-center gap-1.5">
          <History size={14} /> {lang === 'bn' ? 'এক্সপোর্ট হিস্টোরি' : 'Export History'}
        </button>
      </div>

      {/* 2-Mode edit selector (mutually exclusive) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          onClick={() => setEditMode('auto')}
          className={`rounded-2xl border-2 p-4 text-left transition ${
            editMode === 'auto' ? 'border-amber-400 bg-amber-500/10' : 'border-white/10 bg-slate-800/50 hover:border-white/25'
          }`}
        >
          <div className="flex items-center gap-2 mb-1">
            <Sparkles size={17} className={editMode === 'auto' ? 'text-amber-400' : 'text-slate-400'} />
            <span className="text-sm font-semibold text-white">{lang === 'bn' ? 'রেফারেন্স ভিডিও ম্যাচ (অটো AI)' : 'Match Reference Video (Auto AI)'}</span>
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            {lang === 'bn'
              ? 'রেফারেন্স ভিডিও থেকে ফন্ট, স্টাইল, অ্যানিমেশন, রং সব অটো সেট হবে।'
              : 'AI copies the font, style, animation and colors from your reference video.'}
          </p>
        </button>
        <button
          onClick={() => setEditMode('manual')}
          className={`rounded-2xl border-2 p-4 text-left transition ${
            editMode === 'manual' ? 'border-amber-400 bg-amber-500/10' : 'border-white/10 bg-slate-800/50 hover:border-white/25'
          }`}
        >
          <div className="flex items-center gap-2 mb-1">
            <Palette size={17} className={editMode === 'manual' ? 'text-amber-400' : 'text-slate-400'} />
            <span className="text-sm font-semibold text-white">{lang === 'bn' ? 'কাস্টম ম্যানুয়াল এডিট' : 'Custom Manual Edit'}</span>
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            {lang === 'bn'
              ? 'ফন্ট, স্টাইল, অ্যানিমেশন, রং — সব নিজে বেছে নাও।'
              : 'Choose the font, style, animation and colors yourself.'}
          </p>
        </button>
      </div>

      <Card>
        <div className="flex items-center gap-2 mb-3">
          <Upload size={18} className="text-amber-400" />
          <h3 className="font-semibold text-white">{lang === 'bn' ? 'ভিডিও আপলোড' : 'Upload video'}</h3>
        </div>
        <div
          className="border-2 border-dashed border-white/15 rounded-2xl p-8 text-center hover:border-amber-400/40 transition cursor-pointer"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer.files?.[0] ?? null); }}
        >
          <FileVideo size={36} className="mx-auto text-slate-500 mb-2" />
          <p className="text-sm text-slate-300">
            {lang === 'bn' ? 'ভিডিও টেনে আনো বা ক্লিক করো (MP4/MOV/WEBM)' : 'Drag & drop or click to browse (MP4/MOV/WEBM)'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {lang === 'bn' ? 'সর্বোচ্চ ৫০০ MB — AI বিশ্লেষণের জন্য ১৫ MB এর কম' : 'Up to 500 MB — under 15 MB for AI analysis'}
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/quicktime,video/webm,video/*"
            className="hidden"
            onChange={(e) => { pickFile(e.target.files?.[0] ?? null); e.target.value = ''; }}
          />
        </div>

        {/* Reference style video upload — Mode A only */}
        {editMode === 'auto' && (
        <div className="mt-3 border border-white/10 rounded-2xl p-3 bg-slate-800/40">
          <div className="flex items-center gap-2 mb-2">
            <Sparkles size={15} className="text-amber-400" />
            <p className="text-xs font-medium text-slate-200">
              {lang === 'bn' ? 'রেফারেন্স ভিডিও থেকে স্টাইল ম্যাচ (ঐচ্ছিক, সর্বোচ্চ ৪৫ সেকেন্ড)' : 'Match Style from Reference Video (Optional, max 45s)'}
            </p>
          </div>
          {!refUrl ? (
            <button
              onClick={() => refInputRef.current?.click()}
              className="w-full border border-dashed border-white/15 rounded-xl py-4 text-xs text-slate-400 hover:border-amber-400/40 transition"
            >
              {lang === 'bn' ? 'রেফারেন্স ভিডিও আপলোড করো' : 'Upload a reference video'}
            </button>
          ) : (
            <div className="space-y-2">
              <video src={refUrl} controls className="w-full max-h-44 rounded-xl bg-black" />
              <Button
                className="w-full"
                variant="ghost"
                disabled={refAnalyzing}
                onClick={analyzeRefStyle}
              >
                {refAnalyzing
                  ? <><Loader2 size={14} className="animate-spin" /> {lang === 'bn' ? 'স্টাইল বিশ্লেষণ হচ্ছে...' : 'Analyzing style...'}</>
                  : <><Sparkles size={14} /> {lang === 'bn' ? 'স্টাইল বিশ্লেষণ ও প্রয়োগ করো' : 'Analyze & Apply Style'}</>}
              </Button>
            </div>
          )}
          <input
            ref={refInputRef}
            type="file"
            accept="video/mp4,video/quicktime,video/webm,video/*"
            className="hidden"
            onChange={(e) => { pickRefFile(e.target.files?.[0] ?? null); e.target.value = ''; }}
          />
          {styleMatched && (
            <p className="mt-2 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-2.5 py-1.5">
              {lang === 'bn' ? 'রেফারেন্স ভিডিও থেকে স্টাইল ম্যাচ করা হয়েছে' : 'Style Matched from Reference Video'}
            </p>
          )}
        </div>
        )}

        {editMode === 'auto' && (
          <p className="mt-3 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
            <Sparkles size={12} />
            {lang === 'bn'
              ? 'রেফারেন্স ভিডিও থেকে স্টাইল অটো-ম্যাচ হচ্ছে'
              : 'Auto-matching style from your Reference Video'}
          </p>
        )}

        {editMode === 'manual' && (
        <div className="flex gap-2 mt-3">
          <input
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder={lang === 'bn' ? 'অথবা ভিডিও লিংক (YouTube/সোশ্যাল)' : 'or paste a video URL (YouTube/social)'}
            className="flex-1 bg-slate-700 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm outline-none"
          />
          <Button variant="ghost" onClick={fetchFromUrl}><Link2 size={16} /></Button>
        </div>
        )}

        {/* Quota fallback: pay with coins instead of a hard block */}
        {quotaFallback && (
          <div className="mt-3 rounded-xl border border-amber-400/40 bg-amber-500/10 p-3">
            <p className="text-xs text-amber-200 font-medium">
              {lang === 'bn' ? 'মাসিক কোটা শেষ' : 'Monthly quota used'}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {lang === 'bn'
                ? `বর্তমান ব্যালেন্স: ${quotaFallback.balance} কয়েন`
                : `Current balance: ${quotaFallback.balance} coins`}
            </p>
            {quotaFallback.balance >= EXTRA_GENERATION_COINS ? (
              <Button className="w-full mt-2" disabled={analyzing || payingWithCoins} onClick={analyzeWithCoins}>
                {analyzing || payingWithCoins
                  ? <><Loader2 size={16} className="animate-spin" /> {lang === 'bn' ? 'AI বিশ্লেষণ চলছে...' : 'AI analyzing...'}</>
                  : <><Wand2 size={16} /> {lang === 'bn' ? `কয়েন দিয়ে জেনারেট করো (১,০০০ কয়েন)` : 'Generate with 1,000 Coins'}</>}
              </Button>
            ) : (
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <p className="text-[11px] text-red-300">{lang === 'bn' ? 'অপর্যাপ্ত কয়েন (১,০০০ দরকার)' : 'Insufficient coins (1,000 needed)'}</p>
                <a href="/wallet" className="text-[11px] text-amber-300 underline hover:text-amber-200">{lang === 'bn' ? 'কয়েন আপ করো' : 'Top up coins'}</a>
                <a href="/membership" className="text-[11px] text-amber-300 underline hover:text-amber-200">{lang === 'bn' ? 'প্ল্যান আপগ্রেড' : 'Upgrade plan'}</a>
              </div>
            )}
          </div>
        )}

        {/* Prominent always-visible start button (source video OR URL link) */}
        <div className="mt-4 space-y-2">
          {objectUrl && (
            <>
              <video
                src={objectUrl}
                controls
                className="w-full max-h-72 rounded-xl bg-black"
                onLoadedMetadata={(e) => setVideoDuration(e.currentTarget.duration || 0)}
              />
              {videoDuration > 0 && (
                <p className="text-xs text-slate-400">{lang === 'bn' ? 'দৈর্ঘ্য:' : 'Duration:'} {fmtDuration(videoDuration)}</p>
              )}
            </>
          )}
          <Button
            className="w-full text-base py-4 font-bold shadow-lg shadow-amber-500/20"
            disabled={!canStart || analyzing || payingWithCoins}
            onClick={() => (editMode === 'auto' ? analyzeAuto() : startEditing())}
          >
            {analyzing || payingWithCoins
              ? <><Loader2 size={18} className="animate-spin" /> {lang === 'bn' ? 'AI বিশ্লেষণ চলছে...' : 'AI analyzing...'}</>
              : <><Wand2 size={18} /> {lang === 'bn' ? 'AI এডিটিং শুরু ও শর্টস জেনারেট' : 'Start AI Editing & Generate Shorts'}
                  {quotaFallback && (lang === 'bn' ? ' (১,০০০ কয়েন)' : ' (1,000 Coins)')}
                </>}
          </Button>
          {!canStart && (
            <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
              <Info size={12} /> {startHint}
            </p>
          )}
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <Gauge size={11} />
            {lang === 'bn'
              ? `এই মাসে ব্যবহৃত: ${used}/${limit} (${planLabel}) — সফল বিশ্লেষণেই কোটা কাটে`
              : `Used this month: ${used}/${limit} (${planLabel}) — quota only counts successful analyses`}
          </p>
        </div>
      </Card>

      {/* Caption Studio — Mode B only */}
      {editMode === 'manual' && (
      <Card>
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <Palette size={18} className="text-amber-400" />
          <h3 className="font-semibold text-white">{lang === 'bn' ? 'ক্যাপশন স্টুডিও' : 'Caption Studio'}</h3>
          {styleMatched && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
              {lang === 'bn' ? 'রেফারেন্স ভিডিও থেকে ম্যাচ করা' : 'Style Matched from Reference Video'}
            </span>
          )}
          <span className="text-[11px] text-slate-500">
            {lang === 'bn' ? '— সব ক্লিপের এক্সপোর্টে প্রযোজ্য' : '— applies to all clip exports'}
          </span>
        </div>
        <CaptionStudioPanel
          config={studio}
          onChange={setStudio}
          customFonts={customFonts}
          onUploadFont={uploadFont}
        />
      </Card>
      )}

      {/* Mode A read-only style badge */}
      {editMode === 'auto' && styleMatched && (
        <Card>
          <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2 flex items-center gap-2">
            <CheckCircle2 size={14} />
            {lang === 'bn' ? 'রেফারেন্স ভিডিও থেকে স্টাইল অটো-ম্যাচ হয়েছে' : 'Style auto-matched from your Reference Video'}
          </p>
        </Card>
      )}

      {clips.length > 0 && (
        <Card>
          <div className="flex items-center gap-2 mb-3">
            <Clapperboard size={18} className="text-amber-400" />
            <h3 className="font-semibold text-white">
              {lang === 'bn' ? `AI খুঁজে পাওয়া ${clips.length}টি শর্টস` : `${clips.length} AI-found shorts`}
            </h3>
          </div>
          <div className="space-y-3">
            <p className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2 flex items-start gap-1.5">
              <Clock size={13} className="mt-0.5 shrink-0" />
              {lang === 'bn'
                ? `এক্সপোর্ট রেকর্ড ${RETENTION_DAYS} দিন রাখা হয়, এরপর অটো ডিলিট হয় — ক্লিপগুলো ডাউনলোড করে নাও।`
                : `Export records are kept for ${RETENTION_DAYS} days and automatically deleted after that. Please download your clips.`}
            </p>
            {clips.map((clip, i) => (
              <ClipCard
                key={i}
                clip={clip}
                index={i}
                objectUrl={objectUrl}
                watermark={tier !== 'vip'}
                canRemoveWatermark={tier !== 'vip'}
                removeWatermark={removeWatermark}
                setRemoveWatermark={setRemoveWatermark}
                coinBalance={profile?.lumora_coins ?? 0}
                exporting={exportingIndex === i}
                progress={exportProgress}
                onExport={() => exportClip(clip, i)}
                onChange={(c) => setClips((prev) => prev.map((c2, i2) => (i2 === i ? c : c2)))}
                lang={lang}
              />
            ))}
          </div>
        </Card>
      )}

      <Card>
        <button className="w-full flex items-center justify-center gap-2 text-sm text-slate-300 py-1" onClick={() => setKeyModalOpen(true)}>
          <Settings2 size={16} className="text-amber-400" />
          {lang === 'bn' ? 'আরেকটি API কী যোগ করো' : 'Add another API key'}
        </button>
      </Card>

      <Modal open={keyModalOpen} onClose={() => setKeyModalOpen(false)} title={lang === 'bn' ? 'API কী যোগ করো' : 'Add API key'}>
        {keyForm(true)}
        <p className="text-[11px] text-slate-500 mt-3">
          {lang === 'bn' ? 'কী ডিলিট করা যায় না — শুধু অ্যাডমিন পারে।' : 'Keys cannot be deleted by users — admin only.'}
        </p>
      </Modal>
    </div>
  );
}

// Live 9:16 preview canvas that plays the first clip's captions with the
// selected animation while the source video plays.
function CaptionPreview({ objectUrl, clips, studio, customFonts }: {
  objectUrl: string | null;
  clips: ShortsClip[];
  studio: CaptionStudioConfig;
  customFonts: CustomFont[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const rafRef = useRef<number>(0);
  const clip = clips[0];
  const clipStart = clip ? timeToSeconds(clip.start_time) : 0;
  const clipEnd = clip ? timeToSeconds(clip.end_time) : 0;

  useEffect(() => {
    const loop = () => {
      const v = videoRef.current;
      const cnv = canvasRef.current;
      if (cnv) {
        const ctx = cnv.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, cnv.width, cnv.height);
          if (v && clip) {
            const nowAbs = v.currentTime;
            const cap = clip.captions.find((c) => nowAbs >= (c.start || 0) && nowAbs <= (c.end || 0));
            if (cap) {
              const { family, weight } = resolveFont(studio, customFonts);
              renderCaptionFrame(ctx, {
                text: cap.text,
                start: cap.start,
                end: cap.end,
                now: nowAbs,
                config: studio,
                fontCssFamily: family,
                fontWeight: weight,
                canvasWidth: cnv.width,
                canvasHeight: cnv.height,
              });
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [clips, clip, clipStart, studio, customFonts]);

  if (!clip) return null;

  return (
    <div className="flex flex-col sm:flex-row gap-3">
      <div className="relative w-full sm:w-44 shrink-0">
        <video
          ref={videoRef}
          src={objectUrl ? `${objectUrl}#t=${clipStart}` : undefined}
          className="w-full rounded-xl bg-black"
          style={{ aspectRatio: '9/16', objectFit: 'cover' }}
          muted
          playsInline
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (clipEnd > clipStart && v.currentTime >= clipEnd) v.currentTime = clipStart;
          }}
        />
        <canvas
          ref={canvasRef}
          width={1080}
          height={1920}
          className="absolute inset-0 w-full h-full rounded-xl pointer-events-none"
        />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-white flex items-center gap-1.5 mb-1">
          <Type size={12} className="text-amber-400" /> Live caption preview
        </p>
        <p className="text-[11px] text-slate-500 leading-relaxed">
          Play the clip to see captions animate in the selected style. The export bakes the settled caption state; entrance animations preview here in real time.
        </p>
      </div>
    </div>
  );
}

function Header({ lang, used, limit, planLabel, coins }: { lang: string; used: number; limit: number; planLabel: string; coins: number }) {
  return (
    <div className="flex items-center justify-between flex-wrap gap-3">
      <div className="flex items-center gap-2">
        <Film size={24} className="text-amber-400" />
        <div>
          <h1 className="text-xl font-bold text-white">AI Shorts Editor</h1>
          <p className="text-xs text-slate-400">
            {lang === 'bn' ? 'AI-চালিত ভাইরাল শর্টস মেকার — Lumora IT' : 'AI-powered viral shorts maker — Lumora IT'}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs px-3 py-1.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 font-medium flex items-center gap-1">
          <Coins size={12} /> {coins.toLocaleString()}
        </span>
        <span className="text-xs px-3 py-1.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25 font-medium">
          {planLabel} • {used}/{limit}
        </span>
      </div>
    </div>
  );
}

function ClipCard({ clip, index, objectUrl, watermark, canRemoveWatermark, removeWatermark, setRemoveWatermark, coinBalance, exporting, progress, onExport, onChange, lang }: {
  clip: ShortsClip;
  index: number;
  objectUrl: string | null;
  watermark: boolean;
  canRemoveWatermark: boolean;
  removeWatermark: boolean;
  setRemoveWatermark: (v: boolean) => void;
  coinBalance: number;
  exporting: boolean;
  progress: number;
  onExport: () => void;
  onChange: (c: ShortsClip) => void;
  lang: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const start = timeToSeconds(clip.start_time);
  const end = timeToSeconds(clip.end_time);

  const seek = (v: number) => {
    if (videoRef.current) videoRef.current.currentTime = Math.max(0, v);
  };

  return (
    <div className="bg-slate-800/50 border border-white/10 rounded-2xl p-3 space-y-2">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <label className="text-[10px] text-slate-400 block mb-0.5">
            {lang === 'bn' ? `শর্ট #${index + 1} নাম` : `Short #${index + 1} title`}
          </label>
          <input
            value={clip.title}
            onChange={(e) => onChange({ ...clip, title: e.target.value })}
            className="w-full bg-slate-700 border border-white/10 rounded-lg px-2 py-1.5 text-white text-sm outline-none focus:border-amber-400/50"
          />
        </div>
        <Button variant="ghost" onClick={onExport} disabled={exporting} className="mt-5 shrink-0">
          {exporting
            ? <><Loader2 size={14} className="animate-spin" /> {progress}%</>
            : <><Download size={14} /> MP4</>}
        </Button>
      </div>
      {exporting && (
        <div className="h-1.5 rounded-full bg-slate-700 overflow-hidden">
          <div className="h-full bg-amber-500 transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
      {objectUrl && (
        <video
          ref={videoRef}
          src={`${objectUrl}#t=${start}`}
          controls
          className="w-full max-h-64 rounded-xl bg-black"
          onTimeUpdate={() => {
            const v = videoRef.current;
            if (v && end > start && v.currentTime >= end) v.currentTime = start;
          }}
        />
      )}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] text-slate-400 block mb-0.5">Start (HH:MM:SS)</label>
          <input
            type="text"
            value={clip.start_time}
            onChange={(e) => onChange({ ...clip, start_time: e.target.value })}
            className="w-full bg-slate-700 border border-white/10 rounded-lg px-2 py-1.5 text-white text-xs tabular-nums"
          />
        </div>
        <div>
          <label className="text-[10px] text-slate-400 block mb-0.5">End (HH:MM:SS)</label>
          <input
            type="text"
            value={clip.end_time}
            onChange={(e) => onChange({ ...clip, end_time: e.target.value })}
            className="w-full bg-slate-700 border border-white/10 rounded-lg px-2 py-1.5 text-white text-xs tabular-nums"
          />
        </div>
      </div>
      <p className="text-[10px] text-slate-500">
        {lang === 'bn' ? 'দৈর্ঘ্য' : 'Length'}: {fmtDuration(Math.max(0, end - start))}
        {watermark
          ? (lang === 'bn' ? ' • "lumorait" ওয়াটারমার্ক যুক্ত হবে (VIP ছাড়া)' : ' • "lumorait" watermark will be added (VIP exports clean)')
          : (lang === 'bn' ? ' • ওয়াটারমার্ক নেই' : ' • No watermark')}
      </p>
      {/* Paid watermark removal (free/pro only) */}
      {watermark && canRemoveWatermark && (
        <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-slate-800/60 px-2.5 py-2 cursor-pointer">
          <input
            type="checkbox"
            checked={removeWatermark}
            onChange={(e) => setRemoveWatermark(e.target.checked)}
            className="accent-amber-500"
          />
          <span className="text-[11px] text-slate-200 flex-1">
            {lang === 'bn' ? '"lumorait" ওয়াটারমার্ক সরাও — ৩০০ কয়েন' : 'Remove "lumorait" Watermark — 300 Coins'}
          </span>
          <span className="text-[10px] text-emerald-300 flex items-center gap-1 shrink-0">
            <Coins size={10} /> {coinBalance.toLocaleString()}
          </span>
        </label>
      )}
      <div>
        <label className="text-[10px] text-slate-400 block mb-1">
          {lang === 'bn' ? 'ক্যাপশন' : 'Captions'}
        </label>
        <div className="space-y-1">
          {clip.captions.map((cap, ci) => (
            <div key={ci} className="flex gap-1">
              <input
                value={cap.text}
                onChange={(e) => onChange({ ...clip, captions: clip.captions.map((c, i) => (i === ci ? { ...c, text: e.target.value } : c)) })}
                className="flex-1 bg-slate-700 border border-white/10 rounded-lg px-2 py-1.5 text-white text-xs"
              />
              <button
                onClick={() => seek(start + (cap.start || 0))}
                className="px-2 rounded-lg bg-slate-600 text-[10px] text-white tabular-nums shrink-0"
              >
                {(cap.start || 0).toFixed(1)}s
              </button>
            </div>
          ))}
          <button
            onClick={() => onChange({ ...clip, captions: [...clip.captions, { start: 0, end: 3, text: '' }] })}
            className="text-[10px] text-amber-300"
          >
            + {lang === 'bn' ? 'ক্যাপশন যোগ করো' : 'Add caption'}
          </button>
        </div>
      </div>
    </div>
  );
}
