import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Film, Upload, Link2, Wand2, Download, Loader2, KeyRound,
  ExternalLink, Clapperboard, Gauge, CheckCircle2, FileVideo, Settings2,
  History, Eye, EyeOff, Palette,
} from 'lucide-react';
import { supabase, supabaseUrl, supabaseAnonKey } from '@/lib/supabase';
import { useApp } from '@/lib/AppContext';
import { Card, Button, Modal } from '@/components/ui';
import { useToast } from '@/components/Toast';

const VIDEO_FETCH_API_URL = (import.meta.env.VITE_VIDEO_FETCH_API_URL as string | undefined) ?? '';

export type ShortsClip = {
  title: string;
  start_time: string;
  end_time: string;
  captions: { start: number; end: number; text: string }[];
};

export type CaptionStyle = {
  size: 'small' | 'medium' | 'large';
  bg: 'black' | 'white' | 'yellow' | 'green' | 'none';
  outline: 'none' | 'light' | 'heavy';
};

type ExportRow = {
  id: string;
  video_title: string;
  clip_title: string;
  duration_seconds: number | null;
  file_size_bytes: number | null;
  created_at: string;
};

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

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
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

const CAPTION_SIZES: Record<CaptionStyle['size'], number> = { small: 44, medium: 54, large: 68 };
const BG_PRESETS: Record<CaptionStyle['bg'], string> = {
  black: 'rgba(0,0,0,0.65)',
  white: 'rgba(255,255,255,0.88)',
  yellow: 'rgba(250,204,21,0.88)',
  green: 'rgba(34,197,94,0.78)',
  none: 'rgba(0,0,0,0)',
};
const OUTLINE_WIDTHS: Record<CaptionStyle['outline'], number> = { none: 0, light: 4, heavy: 9 };

// Captions render on canvas (PNG overlays) so Bangla conjuncts never break in drawtext.
function captionToPngBase64(text: string, style: CaptionStyle): string {
  const fontSize = CAPTION_SIZES[style.size] ?? 54;
  const lineHeight = Math.round(fontSize * 1.26);
  const width = 1080;
  const height = 260;
  const cnv = document.createElement('canvas');
  cnv.width = width;
  cnv.height = height;
  const ctx = cnv.getContext('2d');
  if (!ctx) return '';
  ctx.font = `bold ${fontSize}px "Noto Sans Bengali", "Hind Siliguri", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrapText(ctx, text, 930).slice(0, 2);
  const bgHeight = lines.length * lineHeight + 30;
  const by = height - bgHeight - 6;
  const lightBg = style.bg === 'white' || style.bg === 'yellow';
  if (style.bg !== 'none') {
    ctx.fillStyle = BG_PRESETS[style.bg] ?? BG_PRESETS.black;
    roundedRect(ctx, 60, by, width - 120, bgHeight, 20);
    ctx.fill();
  }
  const outlineWidth = OUTLINE_WIDTHS[style.outline] ?? 0;
  if (outlineWidth > 0) {
    ctx.lineWidth = outlineWidth;
    ctx.strokeStyle = lightBg ? 'rgba(255,255,255,0.95)' : 'rgba(0,0,0,0.92)';
    ctx.lineJoin = 'round';
  }
  ctx.fillStyle = lightBg ? '#111827' : '#ffffff';
  lines.forEach((line, li) => {
    const y = by + 36 + li * lineHeight;
    if (outlineWidth > 0) ctx.strokeText(line, width / 2, y);
    ctx.fillText(line, width / 2, y);
  });
  return cnv.toDataURL('image/png').split(',')[1] ?? '';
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
  roundedRect(ctx, 0, 8, 300, 48, 24);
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
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>({ size: 'medium', bg: 'black', outline: 'heavy' });
  const [historyRows, setHistoryRows] = useState<ExportRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [keyEmail, setKeyEmail] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [keySubmitting, setKeySubmitting] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshProfileSafe = useCallback(async () => {
    try { await refreshProfile(); } catch { /* non-fatal */ }
  }, [refreshProfile]);

  useEffect(() => {
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [objectUrl]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    const { data } = await supabase
      .from('shorts_export_history')
      .select('id, video_title, clip_title, duration_seconds, file_size_bytes, created_at')
      .order('created_at', { ascending: false })
      .limit(100);
    setHistoryRows((data as ExportRow[]) || []);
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

  const analyze = async () => {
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
        body: JSON.stringify({ videoBase64: base64, mimeType: file.type || 'video/mp4' }),
      });

      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        notify(body?.message || `Analysis failed (HTTP ${res.status})`, 'error');
        if (body?.code === 'quota_exceeded') {
          notify(lang === 'bn' ? 'বেশি বিশ্লেষণের জন্য প্ল্যান আপগ্রেড করো!' : 'Upgrade your plan for more analyses!', 'info');
        }
        return;
      }
      const found: ShortsClip[] = Array.isArray(body.clips) ? body.clips : [];
      if (found.length === 0) {
        notify(lang === 'bn' ? 'কোনো শর্টস পাওয়া যায়নি।' : 'No clips were returned.', 'error');
        return;
      }
      setClips(found);
      await refreshProfileSafe();
      notify(lang === 'bn' ? `${found.length}টি শর্টস পাওয়া গেছে!` : `${found.length} shorts found!`, 'success');
    } catch {
      notify(lang === 'bn' ? 'বিশ্লেষণ ব্যর্থ — আবার চেষ্টা করো।' : 'Analysis failed — try again.', 'error');
    } finally {
      setAnalyzing(false);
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
      const showWatermark = tier !== 'vip';

      // Overlay inputs: [0] = video, then watermark and caption PNGs.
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

      const caps = clip.captions.slice(0, 40);
      const written: string[] = [];
      for (let i = 0; i < caps.length; i++) {
        const cap = caps[i];
        if (!cap?.text?.trim()) continue;
        const pngB64 = captionToPngBase64(cap.text, captionStyle);
        if (!pngB64) continue;
        const fname = `cap${i}.png`;
        await ffmpeg.writeFile(fname, base64ToUint8(pngB64));
        written.push(fname);
        inputIdx += 1;
        const from = Math.max(0, (cap.start || 0) - start);
        const to = Math.max(from + 0.1, (cap.end || cap.start || 0) - start);
        const next = `v${inputIdx}`;
        chains.push(
          `[${prev}][${inputIdx}:v]overlay=(main_w-overlay_w)/2:main_h-overlay_h-120:enable='between(t,${from.toFixed(2)},${to.toFixed(2)})'[${next}]`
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
        <Header lang={lang} used={used} limit={limit} planLabel={planLabel} />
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
        <Header lang={lang} used={used} limit={limit} planLabel={planLabel} />
        <div className="flex gap-2">
          <button onClick={() => setSubTab('editor')} className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-800 text-slate-300">
            {lang === 'bn' ? 'এডিটর' : 'Editor'}
          </button>
          <button onClick={() => setSubTab('history')} className="px-4 py-2 rounded-xl text-xs font-medium bg-amber-500 text-white flex items-center gap-1.5">
            <History size={14} /> {lang === 'bn' ? 'এক্সপোর্ট হিস্টোরি' : 'Export History'}
          </button>
        </div>
        <Card>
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
      <Header lang={lang} used={used} limit={limit} planLabel={planLabel} />
      <div className="flex gap-2">
        <button onClick={() => setSubTab('editor')} className="px-4 py-2 rounded-xl text-xs font-medium bg-amber-500 text-white">
          {lang === 'bn' ? 'এডিটর' : 'Editor'}
        </button>
        <button onClick={() => setSubTab('history')} className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-800 text-slate-300 flex items-center gap-1.5">
          <History size={14} /> {lang === 'bn' ? 'এক্সপোর্ট হিস্টোরি' : 'Export History'}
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

        <div className="flex gap-2 mt-3">
          <input
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder={lang === 'bn' ? 'অথবা ভিডিও লিংক (YouTube/সোশ্যাল)' : 'or paste a video URL (YouTube/social)'}
            className="flex-1 bg-slate-700 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm outline-none"
          />
          <Button variant="ghost" onClick={fetchFromUrl}><Link2 size={16} /></Button>
        </div>

        {objectUrl && (
          <div className="mt-4 space-y-3">
            <video
              src={objectUrl}
              controls
              className="w-full max-h-72 rounded-xl bg-black"
              onLoadedMetadata={(e) => setVideoDuration(e.currentTarget.duration || 0)}
            />
            {videoDuration > 0 && (
              <p className="text-xs text-slate-400">{lang === 'bn' ? 'দৈর্ঘ্য:' : 'Duration:'} {fmtDuration(videoDuration)}</p>
            )}
            <Button className="w-full" disabled={!file || analyzing} onClick={analyze}>
              {analyzing
                ? <><Loader2 size={16} className="animate-spin" /> {lang === 'bn' ? 'AI বিশ্লেষণ চলছে...' : 'AI analyzing...'}</>
                : <><Wand2 size={16} /> {lang === 'bn' ? 'AI দিয়ে শর্টস খোঁজো' : 'Find shorts with AI'}</>}
            </Button>
            <p className="text-[11px] text-slate-500 flex items-center gap-1">
              <Gauge size={11} />
              {lang === 'bn'
                ? `এই মাসে ব্যবহৃত: ${used}/${limit} (${planLabel}) — সফল বিশ্লেষণেই কোটা কাটে`
                : `Used this month: ${used}/${limit} (${planLabel}) — quota only counts successful analyses`}
            </p>
          </div>
        )}
      </Card>

      {/* Caption style options */}
      <Card>
        <div className="flex items-center gap-2 mb-3">
          <Palette size={18} className="text-amber-400" />
          <h3 className="font-semibold text-white">{lang === 'bn' ? 'ক্যাপশন স্টাইল' : 'Caption style'}</h3>
          <span className="text-[11px] text-slate-500">{lang === 'bn' ? '— সব ক্লিপের এক্সপোর্টে প্রযোজ্য' : '— applies to all clip exports'}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">{lang === 'bn' ? 'ফন্ট সাইজ' : 'Font size'}</label>
            <div className="flex gap-1">
              {(['small', 'medium', 'large'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setCaptionStyle((p) => ({ ...p, size: s }))}
                  className={`flex-1 px-2 py-1.5 rounded-lg text-[11px] font-medium transition ${
                    captionStyle.size === s ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {s === 'small' ? (lang === 'bn' ? 'ছোট' : 'Small') : s === 'medium' ? (lang === 'bn' ? 'মধ্যম' : 'Medium') : (lang === 'bn' ? 'বড়' : 'Large')}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">{lang === 'bn' ? 'ব্যাকগ্রাউন্ড বক্স' : 'Background box'}</label>
            <div className="flex gap-1">
              {([
                ['black', '#000000'], ['white', '#ffffff'], ['yellow', '#facc15'], ['green', '#22c55e'], ['none', 'transparent'],
              ] as const).map(([key, color]) => (
                <button
                  key={key}
                  onClick={() => setCaptionStyle((p) => ({ ...p, bg: key }))}
                  aria-label={`Background: ${key}`}
                  className={`flex-1 h-7 rounded-lg border-2 transition ${
                    captionStyle.bg === key ? 'border-amber-400 scale-105' : 'border-white/20'
                  }`}
                  style={{ background: color === 'transparent' ? 'repeating-conic-gradient(#555 0% 25%, #333 0% 50%) 50% / 8px 8px' : color }}
                />
              ))}
            </div>
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">{lang === 'bn' ? 'টেক্সট আউটলাইন' : 'Text outline'}</label>
            <div className="flex gap-1">
              {(['none', 'light', 'heavy'] as const).map((o) => (
                <button
                  key={o}
                  onClick={() => setCaptionStyle((p) => ({ ...p, outline: o }))}
                  className={`flex-1 px-2 py-1.5 rounded-lg text-[11px] font-medium transition ${
                    captionStyle.outline === o ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {o === 'none' ? (lang === 'bn' ? 'নেই' : 'None') : o === 'light' ? (lang === 'bn' ? 'হালকা' : 'Light') : (lang === 'bn' ? 'মোটা' : 'Heavy')}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {clips.length > 0 && (
        <Card>
          <div className="flex items-center gap-2 mb-3">
            <Clapperboard size={18} className="text-amber-400" />
            <h3 className="font-semibold text-white">
              {lang === 'bn' ? `AI খুঁজে পাওয়া ${clips.length}টি শর্টস` : `${clips.length} AI-found shorts`}
            </h3>
          </div>
          <div className="space-y-3">
            {clips.map((clip, i) => (
              <ClipCard
                key={i}
                clip={clip}
                index={i}
                objectUrl={objectUrl}
                watermark={tier !== 'vip'}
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

function Header({ lang, used, limit, planLabel }: { lang: string; used: number; limit: number; planLabel: string }) {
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
      <span className="text-xs px-3 py-1.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25 font-medium">
        {planLabel} • {used}/{limit}
      </span>
    </div>
  );
}

function ClipCard({ clip, index, objectUrl, watermark, exporting, progress, onExport, onChange, lang }: {
  clip: ShortsClip;
  index: number;
  objectUrl: string | null;
  watermark: boolean;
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
          : (lang === 'bn' ? ' • VIP: ওয়াটারমার্ক নেই' : ' • VIP: no watermark')}
      </p>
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