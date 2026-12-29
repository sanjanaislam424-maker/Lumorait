import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Type, Upload, Check, Languages, Sparkles, Wand2,
  Palette, Bookmark, BookmarkPlus, Trash2, Search, X, MoveVertical,
} from 'lucide-react';
import { Modal } from '@/components/ui';
import {
  BUILTIN_FONTS, VISUAL_STYLES, ENTRANCE_ANIMATIONS,
  listCaptionPresets, saveCaptionPreset, deleteCaptionPreset,
  type CaptionStudioConfig, type CaptionLang, type VisualStyleId, type AnimationId,
  type CaptionPosition, type CustomFont, type CaptionPreset,
  getVisualStyle,
} from '@/lib/captionStudio';

const SAMPLE_BN = 'সুন্দর বাংলা ক্যাপশন';
const SAMPLE_EN = 'Viral Short Caption';

function sampleFor(lang: CaptionLang): string {
  return lang === 'bn' ? SAMPLE_BN : SAMPLE_EN;
}

// CSS approximation of a visual style for live picker cards.
function styleCss(s: ReturnType<typeof getVisualStyle>): React.CSSProperties {
  const shadow =
    s.shadow === 'hard' ? '3px 3px 0 rgba(0,0,0,0.9)'
    : s.shadow === 'neon' ? '0 0 10px currentColor, 0 0 18px currentColor'
    : s.shadow === 'soft' ? '0 2px 5px rgba(0,0,0,0.9)'
    : 'none';
  return {
    color: s.primaryColor,
    textShadow: shadow,
    WebkitTextStroke: s.outline > 8 ? '1.2px rgba(0,0,0,0.9)' : undefined,
    background: s.shadow === 'gradient' ? `linear-gradient(180deg, ${s.primaryColor}, ${s.highlightColor})` : undefined,
    WebkitBackgroundClip: s.shadow === 'gradient' ? 'text' : undefined,
    WebkitTextFillColor: s.shadow === 'gradient' ? 'transparent' : undefined,
  };
}

// Looping CSS animation for the animation picker cards (one line exits, next enters).
const ANIM_CARD_CSS = `
@keyframes studio-a-pop { 0%,15% { transform: scale(.4); opacity: 0; } 30% { transform: scale(1.08); opacity: 1; } 40%,80% { transform: scale(1); opacity: 1; } 95%,100% { transform: scale(.6); opacity: 0; } }
@keyframes studio-a-slideup { 0%,15% { transform: translateY(26px); opacity: 0; } 35%,80% { transform: translateY(0); opacity: 1; } 95%,100% { transform: translateY(10px); opacity: 0; } }
@keyframes studio-a-slideleft { 0%,15% { transform: translateX(-32px); opacity: 0; } 35%,80% { transform: translateX(0); opacity: 1; } 95%,100% { transform: translateX(14px); opacity: 0; } }
@keyframes studio-a-typewriter { 0%,12% { width: 0; opacity: 1; } 55%,80% { width: 100%; opacity: 1; } 95%,100% { width: 100%; opacity: 0; } }
@keyframes studio-a-fade { 0%,15% { opacity: 0; } 35%,78% { opacity: 1; } 95%,100% { opacity: 0; } }
@keyframes studio-a-zoom { 0%,15% { transform: scale(.8); opacity: 0; } 40%,80% { transform: scale(1); opacity: 1; } 95%,100% { transform: scale(1.12); opacity: 0; } }
@keyframes studio-a-blur { 0%,15% { filter: blur(8px); opacity: 0; } 45%,80% { filter: blur(0); opacity: 1; } 95%,100% { filter: blur(6px); opacity: 0; } }
@keyframes studio-a-elastic { 0%,15% { transform: scale(.3); opacity: 0; } 30% { transform: scale(1.15); opacity: 1; } 38% { transform: scale(.92); } 46%,80% { transform: scale(1); opacity: 1; } 95%,100% { transform: scale(.6); opacity: 0; } }
@keyframes studio-a-wipe { 0%,15% { clip-path: inset(0 100% 0 0); opacity: 1; } 45%,80% { clip-path: inset(0 0 0 0); opacity: 1; } 95%,100% { clip-path: inset(0 0 0 0); opacity: 0; } }
`;

const ANIM_PREVIEW_STYLE: Record<AnimationId, React.CSSProperties> = {
  pop_bounce: { animation: 'studio-a-pop 2.6s ease-in-out infinite' },
  karaoke_words: { animation: 'studio-a-fade 2.6s ease-in-out infinite' },
  slide_up: { animation: 'studio-a-slideup 2.6s ease-in-out infinite' },
  slide_left: { animation: 'studio-a-slideleft 2.6s ease-in-out infinite' },
  typewriter: { overflow: 'hidden', whiteSpace: 'nowrap', animation: 'studio-a-typewriter 2.6s ease-in-out infinite' },
  fade: { animation: 'studio-a-fade 2.6s ease-in-out infinite' },
  scale_zoom: { animation: 'studio-a-zoom 2.6s ease-in-out infinite' },
  blur_reveal: { animation: 'studio-a-blur 2.6s ease-in-out infinite' },
  elastic_spring: { animation: 'studio-a-elastic 2.6s ease-in-out infinite' },
  line_wipe: { animation: 'studio-a-wipe 2.6s ease-in-out infinite' },
};

type ModalKind = 'font' | 'style' | 'animation' | 'tweak' | 'presets' | null;

export function CaptionStudioPanel({ config, onChange, customFonts, onUploadFont }: {
  config: CaptionStudioConfig;
  onChange: (c: CaptionStudioConfig) => void;
  customFonts: CustomFont[];
  onUploadFont: (file: File) => Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [modal, setModal] = useState<ModalKind>(null);
  const [fontSearch, setFontSearch] = useState('');

  const [presets, setPresets] = useState<CaptionPreset[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const set = (patch: Partial<CaptionStudioConfig>) => onChange({ ...config, ...patch });

  const langFonts = useMemo(() => BUILTIN_FONTS.filter((f) => f.lang === config.lang), [config.lang]);
  const myFonts = customFonts.filter((f) => f.lang === config.lang);
  const searchLower = fontSearch.trim().toLowerCase();
  const filteredBuiltin = searchLower
    ? langFonts.filter((f) => f.label.toLowerCase().includes(searchLower) || f.family.toLowerCase().includes(searchLower))
    : langFonts;
  const filteredCustom = searchLower
    ? myFonts.filter((f) => f.label.toLowerCase().includes(searchLower))
    : myFonts;

  const activeFont = config.fontId.startsWith('custom:')
    ? customFonts.find((f) => f.id === config.fontId)?.label ?? 'Custom font'
    : BUILTIN_FONTS.find((f) => f.id === config.fontId)?.label ?? config.fontId;
  const activeStyle = getVisualStyle(config.visualStyle);
  const activeAnim = ENTRANCE_ANIMATIONS.find((a) => a.id === config.animation)?.label ?? config.animation;
  const fontFamilyCss = config.fontId.startsWith('custom:')
    ? customFonts.find((f) => f.id === config.fontId)?.family ?? 'sans-serif'
    : BUILTIN_FONTS.find((f) => f.id === config.fontId)?.family ?? 'sans-serif';

  const loadPresets = async () => {
    setPresetsLoading(true);
    try { setPresets(await listCaptionPresets()); } catch { setPresets([]); } finally { setPresetsLoading(false); }
  };

  useEffect(() => {
    if (modal === 'presets') loadPresets();
  }, [modal]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSavePreset = async () => {
    const name = presetName.trim();
    if (!name || savingPreset) return;
    setSavingPreset(true);
    try {
      const saved = await saveCaptionPreset(name, config);
      setPresets((prev) => [saved, ...prev]);
      setPresetName('');
    } catch { /* toast handled by caller on next action */ } finally {
      setSavingPreset(false);
    }
  };

  const handleDeletePreset = async (id: string) => {
    try {
      await deleteCaptionPreset(id);
      setPresets((prev) => prev.filter((p) => p.id !== id));
    } catch { /* keep row on failure */ }
  };

  const handleFontFile = async (f: File | null) => {
    if (!f) return;
    if (!/\.(ttf|otf|woff2?)$/i.test(f.name)) return;
    setUploading(true);
    try { await onUploadFont(f); } finally { setUploading(false); }
  };

  const selectFont = (fontId: string) => {
    set({ fontId });
    setModal(null);
    setFontSearch('');
  };

  const applyStyle = (id: VisualStyleId) => {
    const s = getVisualStyle(id);
    set({
      visualStyle: id,
      primaryColor: s.primaryColor,
      highlightColor: s.highlightColor,
      backgroundBox: s.boxEnabled,
      backgroundColor: s.boxColor,
    });
    setModal(null);
  };

  const langLabel = (l: CaptionLang) => (l === 'bn' ? 'বাংলা' : 'English');

  const triggerCard = (icon: React.ReactNode, label: string, value: string, onClick: () => void) => (
    <button
      onClick={onClick}
      className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2.5 text-left transition hover:border-amber-400/60 hover:bg-slate-800"
    >
      <span className="text-amber-400">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[10px] uppercase tracking-wide text-slate-400">{label}</span>
        <span className="block truncate text-xs font-medium text-slate-100">{value}</span>
      </span>
    </button>
  );

  return (
    <div className="space-y-4">
      <style>{ANIM_CARD_CSS}</style>

      {/* Language toggle */}
      <div>
        <label className="text-[10px] text-slate-400 block mb-1 flex items-center gap-1">
          <Languages size={11} /> Caption language
        </label>
        <div className="flex gap-1">
          {(['bn', 'en'] as CaptionLang[]).map((l) => (
            <button
              key={l}
              onClick={() => set({ lang: l, fontId: l === 'bn' ? 'noto-bengali-bold' : 'inter' })}
              className={`flex-1 px-3 py-2 rounded-xl text-xs font-medium transition ${
                config.lang === l ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-300'
              }`}
            >
              {l === 'bn' ? 'বাংলা (Bengali)' : 'English'}
            </button>
          ))}
        </div>
      </div>

      {/* Selector trigger cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {triggerCard(<Type size={16} />, 'Font', activeFont, () => setModal('font'))}
        {triggerCard(<Sparkles size={16} />, 'Visual style', activeStyle.label, () => setModal('style'))}
        {triggerCard(<Wand2 size={16} />, 'Animation', activeAnim, () => setModal('animation'))}
        {triggerCard(<Palette size={16} />, 'Colors & layout', `${config.fontSize}px • ${config.wordsPerLine} wpl • ${config.position}`, () => setModal('tweak'))}
      </div>

      {/* Presets bar */}
      <div>
        <button
          onClick={() => setModal('presets')}
          className="flex w-full items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2.5 text-left transition hover:bg-amber-500/20"
        >
          <Bookmark size={16} className="text-amber-400" />
          <span>
            <span className="block text-[10px] uppercase tracking-wide text-amber-300/80">My presets</span>
            <span className="block text-xs font-medium text-amber-200">
              {config.lang === 'bn' ? 'সেভ করা স্টাইল দেখো / সেভ করো' : 'Save this style or apply a saved one'}
            </span>
          </span>
        </button>
      </div>

      {/* ===================== Font Picker Modal ===================== */}
      <Modal open={modal === 'font'} onClose={() => setModal(null)} title={`Font — ${langLabel(config.lang)}`}>
        {/* Upload section — very top */}
        <div className="mb-4 rounded-xl border-2 border-dashed border-amber-400/50 bg-amber-500/5 p-3">
          <button
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-400 disabled:opacity-60"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
          >
            <Upload size={15} /> {uploading ? 'Loading font…' : 'Upload Custom Font (.ttf / .otf / .woff2)'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".ttf,.otf,.woff,.woff2"
            className="hidden"
            onChange={(e) => { handleFontFile(e.target.files?.[0] ?? null); e.target.value = ''; }}
          />
          {config.lang === 'bn' && (
            <p className="mt-2 text-[11px] leading-snug text-amber-200/80">
              Please upload Unicode (Avro-compatible) Bengali fonts. Old Bijoy (ANSI) fonts may render incorrectly.
            </p>
          )}
        </div>

        {/* Search */}
        <div className="relative mb-4">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={fontSearch}
            onChange={(e) => setFontSearch(e.target.value)}
            placeholder="Search fonts…"
            className="w-full rounded-xl border border-white/10 bg-slate-800 py-2 pl-9 pr-8 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-amber-400/60"
          />
          {fontSearch && (
            <button onClick={() => setFontSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200">
              <X size={14} />
            </button>
          )}
        </div>

        {/* My uploaded fonts — only when non-empty */}
        {filteredCustom.length > 0 && (
          <div className="mb-4">
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">My Uploaded Fonts</p>
            <div className="grid grid-cols-2 gap-2">
              {filteredCustom.map((f) => (
                <button
                  key={f.id}
                  onClick={() => selectFont(f.id)}
                  className={`rounded-xl border-2 p-2.5 text-center transition ${
                    config.fontId === f.id ? 'border-amber-400 bg-amber-500/10' : 'border-white/10 bg-slate-800/60 hover:border-white/30'
                  }`}
                >
                  <div
                    className="truncate text-base leading-tight text-slate-100"
                    style={{ fontFamily: f.family }}
                  >
                    {sampleFor(config.lang)}
                  </div>
                  <div className="mt-1.5 flex items-center justify-center gap-1">
                    <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                      {config.lang === 'bn' ? 'আপনার আপলোড করা' : 'Uploaded by you'}
                    </span>
                    {config.fontId === f.id && <Check size={11} className="text-amber-400" />}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Built-in fonts */}
        <div>
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
            Built-in Fonts ({filteredBuiltin.length})
          </p>
          <div className="grid grid-cols-2 gap-2">
            {filteredBuiltin.map((f) => (
              <button
                key={f.id}
                onClick={() => selectFont(f.id)}
                className={`rounded-xl border-2 p-2.5 text-center transition ${
                  config.fontId === f.id ? 'border-amber-400 bg-amber-500/10' : 'border-white/10 bg-slate-800/60 hover:border-white/30'
                }`}
              >
                <div
                  className="truncate text-base leading-tight text-slate-100"
                  style={{ fontFamily: f.family, fontWeight: Number(f.weight) || 400 }}
                >
                  {sampleFor(config.lang)}
                </div>
                <div className="mt-1.5 flex items-center justify-center gap-1">
                  <span className="truncate text-[10px] text-slate-300">{f.label}</span>
                  {config.fontId === f.id && <Check size={11} className="shrink-0 text-amber-400" />}
                </div>
              </button>
            ))}
            {filteredBuiltin.length === 0 && filteredCustom.length === 0 && (
              <p className="col-span-2 py-4 text-center text-xs text-slate-500">No fonts match "{fontSearch}"</p>
            )}
          </div>
        </div>
      </Modal>

      {/* ===================== Visual Style Picker Modal ===================== */}
      <Modal open={modal === 'style'} onClose={() => setModal(null)} title="Visual Style">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {VISUAL_STYLES.map((s) => (
            <button
              key={s.id}
              onClick={() => applyStyle(s.id)}
              className={`rounded-xl border-2 p-2 text-left transition ${
                config.visualStyle === s.id ? 'border-amber-400 bg-amber-500/10' : 'border-white/10 bg-slate-800/60 hover:border-white/25'
              }`}
            >
              <div
                className="flex h-16 items-center justify-center rounded-md px-2"
                style={{
                  background: s.boxEnabled ? s.boxColor : 'linear-gradient(135deg, #1e293b, #0f172a)',
                  border: s.boxEnabled ? 'none' : '2px solid rgba(255,255,255,0.08)',
                }}
              >
                <span
                  className="text-[15px] font-bold leading-tight"
                  style={{ ...styleCss(s), fontFamily: fontFamilyCss, fontWeight: Number(BUILTIN_FONTS.find((f) => f.id === config.fontId)?.weight ?? 700) || 700 }}
                >
                  {sampleFor(config.lang).split(' ').slice(0, 2).join(' ')}
                </span>
              </div>
              <p className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-300">
                {config.visualStyle === s.id && <Check size={10} className="shrink-0 text-amber-400" />} {s.label}
              </p>
            </button>
          ))}
        </div>
      </Modal>

      {/* ===================== Animation Picker Modal ===================== */}
      <Modal open={modal === 'animation'} onClose={() => setModal(null)} title="Animation">
        <div className="grid grid-cols-2 gap-2.5">
          {ENTRANCE_ANIMATIONS.map((a) => (
            <button
              key={a.id}
              onClick={() => { set({ animation: a.id }); setModal(null); }}
              className={`rounded-xl border-2 p-2 text-left transition ${
                config.animation === a.id ? 'border-amber-400 bg-amber-500/10' : 'border-white/10 bg-slate-800/60 hover:border-white/25'
              }`}
            >
              <div className="flex h-14 items-center justify-center overflow-hidden rounded-md bg-gradient-to-br from-slate-900 to-slate-800 px-2">
                <span
                  className="text-[13px] font-bold text-white"
                  style={{
                    ...ANIM_PREVIEW_STYLE[a.id],
                    fontFamily: fontFamilyCss,
                    fontWeight: Number(BUILTIN_FONTS.find((f) => f.id === config.fontId)?.weight ?? 700) || 700,
                  }}
                >
                  {sampleFor(config.lang).split(' ').slice(0, 2).join(' ')}
                </span>
              </div>
              <p className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-300">
                {config.animation === a.id && <Check size={10} className="shrink-0 text-amber-400" />} {a.label}
              </p>
            </button>
          ))}
        </div>
      </Modal>

      {/* ===================== Colors / Position / Size Modal ===================== */}
      <Modal open={modal === 'tweak'} onClose={() => setModal(null)} title="Colors & Layout">
        <div className="space-y-4">
          {/* live preview */}
          <div
            className="flex h-24 items-center justify-center rounded-xl px-3"
            style={{
              background: config.backgroundBox ? config.backgroundColor : 'linear-gradient(135deg, #1e293b, #0f172a)',
            }}
          >
            <span
              className="text-center font-bold leading-tight"
              style={{
                ...styleCss(activeStyle),
                color: config.visualStyle === 'gradient_accent' ? undefined : config.primaryColor,
                fontFamily: fontFamilyCss,
                fontSize: Math.max(16, config.fontSize / 3),
                fontWeight: Number(BUILTIN_FONTS.find((f) => f.id === config.fontId)?.weight ?? 700) || 700,
              }}
            >
              {sampleFor(config.lang)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Text color</label>
              <div className="flex items-center gap-2">
                <input type="color" value={config.primaryColor} onChange={(e) => set({ primaryColor: e.target.value })} className="h-8 w-10 cursor-pointer rounded bg-transparent" />
                <span className="font-mono text-[11px] text-slate-400">{config.primaryColor}</span>
              </div>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Highlight color</label>
              <div className="flex items-center gap-2">
                <input type="color" value={config.highlightColor} onChange={(e) => set({ highlightColor: e.target.value })} className="h-8 w-10 cursor-pointer rounded bg-transparent" />
                <span className="font-mono text-[11px] text-slate-400">{config.highlightColor}</span>
              </div>
            </div>
          </div>

          <div>
            <label className="text-[10px] text-slate-400 block mb-1">
              Font size: <span className="text-amber-300">{config.fontSize}px</span>
            </label>
            <input
              type="range" min={36} max={96} step={2} value={config.fontSize}
              onChange={(e) => set({ fontSize: Number(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </div>

          <div>
            <label className="text-[10px] text-slate-400 block mb-1">
              Words per line: <span className="text-amber-300">{config.wordsPerLine}</span>
            </label>
            <input
              type="range" min={2} max={6} step={1} value={config.wordsPerLine}
              onChange={(e) => set({ wordsPerLine: Number(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </div>

          <div>
            <label className="text-[10px] text-slate-400 block mb-1 flex items-center gap-1">
              <MoveVertical size={11} /> Position
            </label>
            <div className="flex gap-1">
              {(['top', 'center', 'bottom'] as CaptionPosition[]).map((p) => (
                <button
                  key={p}
                  onClick={() => set({ position: p })}
                  className={`flex-1 px-2 py-1.5 rounded-lg text-[11px] capitalize transition ${
                    config.position === p ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Background box</label>
            <div className="flex items-center gap-3">
              <button
                onClick={() => set({ backgroundBox: !config.backgroundBox })}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition ${
                  config.backgroundBox ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-300'
                }`}
              >
                {config.backgroundBox ? 'Box ON' : 'Box OFF'}
              </button>
              <input
                type="color" value={config.backgroundColor.startsWith('#') ? config.backgroundColor.slice(0, 7) : '#000000'}
                onChange={(e) => set({ backgroundColor: `${e.target.value}b3` })}
                className="h-8 w-10 cursor-pointer rounded bg-transparent"
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* ===================== Presets Modal ===================== */}
      <Modal open={modal === 'presets'} onClose={() => setModal(null)} title="Caption Studio Presets">
        <div className="mb-4 flex gap-2">
          <input
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder={config.lang === 'bn' ? 'প্রিসেটের নাম দাও…' : 'Preset name…'}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-amber-400/60"
          />
          <button
            onClick={handleSavePreset}
            disabled={!presetName.trim() || savingPreset}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-sm font-semibold text-white transition hover:bg-amber-400 disabled:opacity-50"
          >
            <BookmarkPlus size={14} /> {config.lang === 'bn' ? 'সেভ' : 'Save'}
          </button>
        </div>

        {presetsLoading ? (
          <p className="py-6 text-center text-xs text-slate-500">Loading…</p>
        ) : presets.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            {config.lang === 'bn' ? 'এখনো কোনো প্রিসেট নেই।' : 'No saved presets yet.'}
          </p>
        ) : (
          <div className="space-y-2">
            {presets.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-2 rounded-xl border border-white/10 bg-slate-800/60 p-2"
              >
                <div
                  className="flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md"
                  style={{ background: p.config.backgroundBox ? p.config.backgroundColor : 'linear-gradient(135deg, #1e293b, #0f172a)' }}
                >
                  <span
                    className="truncate text-[10px] font-bold"
                    style={{
                      color: p.config.primaryColor,
                      fontFamily: p.config.fontId.startsWith('custom:')
                        ? customFonts.find((f) => f.id === p.config.fontId)?.family ?? 'sans-serif'
                        : BUILTIN_FONTS.find((f) => f.id === p.config.fontId)?.family ?? 'sans-serif',
                    }}
                  >
                    Aa
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-100">{p.name}</p>
                  <p className="text-[10px] text-slate-500">
                    {new Date(p.created_at).toLocaleDateString()} • {getVisualStyle(p.config.visualStyle).label}
                  </p>
                </div>
                <button
                  onClick={() => { onChange({ ...p.config, lang: config.lang }); setModal(null); }}
                  className="shrink-0 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/30"
                >
                  {config.lang === 'bn' ? 'প্রয়োগ' : 'Apply'}
                </button>
                <button
                  onClick={() => handleDeletePreset(p.id)}
                  className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-red-500/10 hover:text-red-400"
                  title="Delete preset"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
