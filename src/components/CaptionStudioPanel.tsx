import { useRef, useState } from 'react';
import {
  Type, Upload, Check, Languages,
} from 'lucide-react';
import {
  BUILTIN_FONTS, VISUAL_STYLES, ENTRANCE_ANIMATIONS,
  type CaptionStudioConfig, type CaptionLang, type VisualStyleId, type AnimationId,
  type CaptionPosition, type CustomFont,
  getVisualStyle,
} from '@/lib/captionStudio';

// Renders a small live canvas preview of one visual style preset.
function StyleMiniPreview({ styleId, active, onClick, label }: {
  styleId: VisualStyleId;
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  const s = getVisualStyle(styleId);
  return (
    <button
      onClick={onClick}
      className={`rounded-xl border-2 p-2 text-left transition ${active ? 'border-amber-400 bg-amber-500/10' : 'border-white/10 bg-slate-800/60 hover:border-white/25'}`}
    >
      <div
        className="h-9 rounded-md flex items-center justify-center mb-1.5"
        style={{ background: s.boxEnabled ? s.boxColor : 'transparent', border: s.boxEnabled ? 'none' : '2px solid rgba(255,255,255,0.08)' }}
      >
        <span
          className="text-[13px] font-bold leading-none"
          style={{
            color: s.primaryColor,
            textShadow: s.shadow === 'hard' ? '3px 3px 0 rgba(0,0,0,0.9)' : s.shadow === 'neon' ? '0 0 8px currentColor' : s.shadow === 'soft' ? '0 1px 4px rgba(0,0,0,0.9)' : 'none',
            WebkitTextStroke: s.outline > 8 ? '1px rgba(0,0,0,0.9)' : undefined,
            background: s.shadow === 'gradient' ? `linear-gradient(180deg, ${s.primaryColor}, ${s.highlightColor})` : undefined,
            WebkitBackgroundClip: s.shadow === 'gradient' ? 'text' : undefined,
            WebkitTextFillColor: s.shadow === 'gradient' ? 'transparent' : undefined,
          }}
        >
          Aa
        </span>
      </div>
      <p className="text-[10px] text-slate-300 flex items-center gap-1">
        {active && <Check size={10} className="text-amber-400" />} {label}
      </p>
    </button>
  );
}

export function CaptionStudioPanel({ config, onChange, customFonts, onUploadFont }: {
  config: CaptionStudioConfig;
  onChange: (c: CaptionStudioConfig) => void;
  customFonts: CustomFont[];
  onUploadFont: (file: File) => Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const set = (patch: Partial<CaptionStudioConfig>) => onChange({ ...config, ...patch });

  const visibleFonts = BUILTIN_FONTS.filter((f) => f.lang === config.lang);
  const langLabel = (l: CaptionLang) => (l === 'bn' ? 'বাংলা' : 'English');

  const handleFontFile = async (f: File | null) => {
    if (!f) return;
    if (!/\.(ttf|otf|woff2?)$/i.test(f.name)) return;
    setUploading(true);
    try { await onUploadFont(f); } finally { setUploading(false); }
  };

  return (
    <div className="space-y-4">
      {/* Language */}
      <div>
        <label className="text-[10px] text-slate-400 block mb-1 flex items-center gap-1">
          <Languages size={11} /> Caption language
        </label>
        <div className="flex gap-1">
          {(['bn', 'en'] as CaptionLang[]).map((l) => (
            <button
              key={l}
              onClick={() => set({ lang: l, fontId: l === 'bn' ? 'noto-bengali' : 'inter' })}
              className={`flex-1 px-3 py-2 rounded-xl text-xs font-medium transition ${
                config.lang === l ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-300'
              }`}
            >
              {l === 'bn' ? 'বাংলা (Bengali)' : 'English'}
            </button>
          ))}
        </div>
      </div>

      {/* Fonts */}
      <div>
        <label className="text-[10px] text-slate-400 block mb-1 flex items-center gap-1">
          <Type size={11} /> Font — {langLabel(config.lang)}
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {visibleFonts.map((f) => (
            <button
              key={f.id}
              onClick={() => set({ fontId: f.id })}
              style={{ fontFamily: f.family }}
              className={`px-2 py-1.5 rounded-lg text-[11px] transition truncate ${
                config.fontId === f.id ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
              }`}
            >
              {f.label}
            </button>
          ))}
          {customFonts.filter((f) => f.lang === config.lang).map((f) => (
            <button
              key={f.id}
              onClick={() => set({ fontId: f.id })}
              style={{ fontFamily: f.family }}
              className={`px-2 py-1.5 rounded-lg text-[11px] transition truncate ${
                config.fontId === f.id ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
              }`}
            >
              {f.label} (custom)
            </button>
          ))}
        </div>

        {/* Custom font upload */}
        <div className="mt-2 border border-dashed border-white/15 rounded-xl p-2.5">
          <button
            className="text-xs text-amber-300 flex items-center gap-1.5"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
          >
            <Upload size={13} /> {uploading ? 'Loading font...' : 'Upload custom font (.ttf / .otf / .woff2)'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".ttf,.otf,.woff,.woff2"
            className="hidden"
            onChange={(e) => { handleFontFile(e.target.files?.[0] ?? null); e.target.value = ''; }}
          />
          <p className="text-[10px] text-slate-500 mt-1 leading-snug">
            For Bengali fonts, please upload Unicode (Avro-compatible) fonts. Non-Unicode Bijoy (ANSI) fonts may render incorrectly.
          </p>
        </div>
      </div>

      {/* Visual style presets */}
      <div>
        <label className="text-[10px] text-slate-400 block mb-1">Visual style</label>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {VISUAL_STYLES.map((s) => (
            <StyleMiniPreview
              key={s.id}
              styleId={s.id}
              label={s.label}
              active={config.visualStyle === s.id}
              onClick={() => set({
                visualStyle: s.id,
                primaryColor: s.primaryColor,
                highlightColor: s.highlightColor,
                backgroundBox: s.boxEnabled,
                backgroundColor: s.boxColor,
              })}
            />
          ))}
        </div>
      </div>

      {/* Animation */}
      <div>
        <label className="text-[10px] text-slate-400 block mb-1">Entrance animation</label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {ENTRANCE_ANIMATIONS.map((a) => (
            <button
              key={a.id}
              onClick={() => set({ animation: a.id as AnimationId })}
              className={`px-2 py-1.5 rounded-lg text-[11px] transition ${
                config.animation === a.id ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tweak controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-[10px] text-slate-400 block mb-1">Primary color</label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={config.primaryColor}
              onChange={(e) => set({ primaryColor: e.target.value })}
              className="w-10 h-8 rounded cursor-pointer bg-transparent"
            />
            <span className="text-[11px] text-slate-400 font-mono">{config.primaryColor}</span>
          </div>
        </div>
        <div>
          <label className="text-[10px] text-slate-400 block mb-1">Highlight color</label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={config.highlightColor}
              onChange={(e) => set({ highlightColor: e.target.value })}
              className="w-10 h-8 rounded cursor-pointer bg-transparent"
            />
            <span className="text-[11px] text-slate-400 font-mono">{config.highlightColor}</span>
          </div>
        </div>
        <div>
          <label className="text-[10px] text-slate-400 block mb-1">
            Font size: <span className="text-amber-300">{config.fontSize}px</span>
          </label>
          <input
            type="range"
            min={36}
            max={96}
            step={2}
            value={config.fontSize}
            onChange={(e) => set({ fontSize: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </div>
        <div>
          <label className="text-[10px] text-slate-400 block mb-1">
            Words per line: <span className="text-amber-300">{config.wordsPerLine}</span>
          </label>
          <input
            type="range"
            min={2}
            max={6}
            step={1}
            value={config.wordsPerLine}
            onChange={(e) => set({ wordsPerLine: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </div>
        <div>
          <label className="text-[10px] text-slate-400 block mb-1">Position</label>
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
          <button
            onClick={() => set({ backgroundBox: !config.backgroundBox })}
            className={`w-full px-2 py-1.5 rounded-lg text-[11px] font-medium transition ${
              config.backgroundBox ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-300'
            }`}
          >
            {config.backgroundBox ? 'Box ON' : 'Box OFF'}
          </button>
        </div>
      </div>
    </div>
  );
}
