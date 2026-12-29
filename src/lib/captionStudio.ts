// Caption Studio engine: font loading, visual presets, entrance animations,
// and the canvas caption renderer used by both the live preview and MP4 export.
// All text is drawn with HTML5 Canvas (never FFmpeg drawtext) so Bengali
// conjuncts and vowel signs always render correctly.

export type CaptionLang = 'bn' | 'en';

export type BuiltinFont = {
  id: string;
  label: string;
  family: string;
  lang: CaptionLang;
  weight: string;
  googleCss: string;
};

export const BUILTIN_FONTS: BuiltinFont[] = [
  // --- Bengali (10 families, 20 cards via weight/style pairings) ---
  { id: 'hind-siliguri-bold', label: 'Hind Siliguri Bold', family: '"Hind Siliguri"', lang: 'bn', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@300;400;600;700&display=swap' },
  { id: 'hind-siliguri-light', label: 'Hind Siliguri Light', family: '"Hind Siliguri"', lang: 'bn', weight: '300', googleCss: 'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@300;400;600;700&display=swap' },
  { id: 'noto-bengali-bold', label: 'Noto Sans Bengali', family: '"Noto Sans Bengali"', lang: 'bn', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap' },
  { id: 'noto-bengali-extrabold', label: 'Noto Bengali ExtraBold', family: '"Noto Sans Bengali"', lang: 'bn', weight: '800', googleCss: 'https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap' },
  { id: 'noto-serif-bengali', label: 'Noto Serif Bengali', family: '"Noto Serif Bengali"', lang: 'bn', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Noto+Serif+Bengali:wght@400;600;700&display=swap' },
  { id: 'noto-serif-bengali-light', label: 'Noto Serif Light', family: '"Noto Serif Bengali"', lang: 'bn', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Noto+Serif+Bengali:wght@400;600;700&display=swap' },
  { id: 'anek-bangla-bold', label: 'Anek Bangla Bold', family: '"Anek Bangla"', lang: 'bn', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Anek+Bangla:wght@400;500;600;700;800&display=swap' },
  { id: 'anek-bangla-medium', label: 'Anek Bangla Medium', family: '"Anek Bangla"', lang: 'bn', weight: '500', googleCss: 'https://fonts.googleapis.com/css2?family=Anek+Bangla:wght@400;500;600;700;800&display=swap' },
  { id: 'tiro-bangla', label: 'Tiro Bangla Classic', family: '"Tiro Bangla"', lang: 'bn', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Tiro+Bangla:ital@0;1&display=swap' },
  { id: 'tiro-bangla-italic', label: 'Tiro Bangla Italic', family: '"Tiro Bangla"', lang: 'bn', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Tiro+Bangla:ital@1&display=swap' },
  { id: 'baloo-da-2-bold', label: 'Baloo Da 2 Rounded', family: '"Baloo Da 2"', lang: 'bn', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Baloo+Da+2:wght@400;500;600;700;800&display=swap' },
  { id: 'baloo-da-2-medium', label: 'Baloo Da 2 Medium', family: '"Baloo Da 2"', lang: 'bn', weight: '500', googleCss: 'https://fonts.googleapis.com/css2?family=Baloo+Da+2:wght@400;500;600;700;800&display=swap' },
  { id: 'galada', label: 'Galada Handwriting', family: '"Galada"', lang: 'bn', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Galada&display=swap' },
  { id: 'mina', label: 'Mina Clean', family: '"Mina"', lang: 'bn', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Mina:wght@400;700&display=swap' },
  { id: 'mina-bold', label: 'Mina Bold', family: '"Mina"', lang: 'bn', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Mina:wght@400;700&display=swap' },
  { id: 'atma-light', label: 'Atma Light', family: '"Atma"', lang: 'bn', weight: '300', googleCss: 'https://fonts.googleapis.com/css2?family=Atma:wght@300;400;500;600;700&display=swap' },
  { id: 'atma-bold', label: 'Atma Playful', family: '"Atma"', lang: 'bn', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Atma:wght@300;400;500;600;700&display=swap' },
  { id: 'alkatra-medium', label: 'Alkatra Medium', family: '"Alkatra"', lang: 'bn', weight: '500', googleCss: 'https://fonts.googleapis.com/css2?family=Alkatra:wght@400;500;600;700&display=swap' },
  { id: 'alkatra-bold', label: 'Alkatra Bold', family: '"Alkatra"', lang: 'bn', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Alkatra:wght@400;500;600;700&display=swap' },
  { id: 'hind-siliguri-medium', label: 'Hind Siliguri Medium', family: '"Hind Siliguri"', lang: 'bn', weight: '500', googleCss: 'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@300;400;500;600;700&display=swap' },
  // --- English (20 families) ---
  { id: 'inter', label: 'Inter', family: '"Inter"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;900&display=swap' },
  { id: 'poppins', label: 'Poppins', family: '"Poppins"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700;900&display=swap' },
  { id: 'montserrat', label: 'Montserrat', family: '"Montserrat"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700;900&display=swap' },
  { id: 'bebas-neue', label: 'Bebas Neue', family: '"Bebas Neue"', lang: 'en', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap' },
  { id: 'anton', label: 'Anton', family: '"Anton"', lang: 'en', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Anton&display=swap' },
  { id: 'oswald', label: 'Oswald', family: '"Oswald"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Oswald:wght@400;600;700&display=swap' },
  { id: 'playfair', label: 'Playfair Display', family: '"Playfair Display"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700;900&display=swap' },
  { id: 'roboto-condensed', label: 'Roboto Condensed', family: '"Roboto Condensed"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Roboto+Condensed:wght@400;700&display=swap' },
  { id: 'plus-jakarta-sans', label: 'Plus Jakarta Sans', family: '"Plus Jakarta Sans"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap' },
  { id: 'raleway', label: 'Raleway', family: '"Raleway"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Raleway:wght@400;600;700;900&display=swap' },
  { id: 'merriweather', label: 'Merriweather', family: '"Merriweather"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Merriweather:wght@400;700;900&display=swap' },
  { id: 'barlow-condensed', label: 'Barlow Condensed', family: '"Barlow Condensed"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;600;700&display=swap' },
  { id: 'teko', label: 'Teko', family: '"Teko"', lang: 'en', weight: '600', googleCss: 'https://fonts.googleapis.com/css2?family=Teko:wght@400;500;600;700&display=swap' },
  { id: 'archivo-black', label: 'Archivo Black', family: '"Archivo Black"', lang: 'en', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Archivo+Black&display=swap' },
  { id: 'space-grotesk', label: 'Space Grotesk', family: '"Space Grotesk"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;600;700&display=swap' },
  { id: 'dm-sans', label: 'DM Sans', family: '"DM Sans"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,700;9..40,900&display=swap' },
  { id: 'outfit', label: 'Outfit', family: '"Outfit"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700;900&display=swap' },
  { id: 'syne', label: 'Syne', family: '"Syne"', lang: 'en', weight: '700', googleCss: 'https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&display=swap' },
  { id: 'permanent-marker', label: 'Permanent Marker', family: '"Permanent Marker"', lang: 'en', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Permanent+Marker&display=swap' },
  { id: 'pacifico', label: 'Pacifico', family: '"Pacifico"', lang: 'en', weight: '400', googleCss: 'https://fonts.googleapis.com/css2?family=Pacifico&display=swap' },
];

export type CustomFont = { id: string; label: string; family: string; lang: CaptionLang };

export type VisualStyleId =
  | 'bold_pop' | 'karaoke' | 'boxed_pill' | 'neon_glow' | 'clean_minimal'
  | 'thick_outline' | 'gradient_accent' | 'cinema' | 'dark_glass'
  | 'yellow_impact' | 'two_tone_shadow' | 'sticker_badge';

export type VisualStyleDef = {
  id: VisualStyleId;
  label: string;
  primaryColor: string;
  highlightColor: string;
  boxEnabled: boolean;
  boxColor: string;
  outline: number;
  shadow: 'none' | 'soft' | 'hard' | 'neon' | 'gradient';
};

export const VISUAL_STYLES: VisualStyleDef[] = [
  { id: 'bold_pop', label: 'Bold Pop (Hormozi)', primaryColor: '#ffffff', highlightColor: '#facc15', boxEnabled: false, boxColor: 'rgba(0,0,0,0)', outline: 10, shadow: 'hard' },
  { id: 'karaoke', label: 'Karaoke Highlight', primaryColor: '#ffffff', highlightColor: '#22c55e', boxEnabled: false, boxColor: 'rgba(0,0,0,0)', outline: 8, shadow: 'soft' },
  { id: 'boxed_pill', label: 'Boxed Pill', primaryColor: '#ffffff', highlightColor: '#f97316', boxEnabled: true, boxColor: 'rgba(0,0,0,0.78)', outline: 0, shadow: 'none' },
  { id: 'neon_glow', label: 'Neon Glow', primaryColor: '#22d3ee', highlightColor: '#f472b6', boxEnabled: false, boxColor: 'rgba(0,0,0,0)', outline: 0, shadow: 'neon' },
  { id: 'clean_minimal', label: 'Clean Minimal', primaryColor: '#ffffff', highlightColor: '#ffffff', boxEnabled: false, boxColor: 'rgba(0,0,0,0)', outline: 4, shadow: 'soft' },
  { id: 'thick_outline', label: 'Thick Outline', primaryColor: '#ffffff', highlightColor: '#ffffff', boxEnabled: false, boxColor: 'rgba(0,0,0,0)', outline: 14, shadow: 'none' },
  { id: 'gradient_accent', label: 'Gradient Accent', primaryColor: '#ffffff', highlightColor: '#a855f7', boxEnabled: false, boxColor: 'rgba(0,0,0,0)', outline: 8, shadow: 'gradient' },
  { id: 'cinema', label: 'Cinema Subtitle', primaryColor: '#ffffff', highlightColor: '#ffffff', boxEnabled: true, boxColor: 'rgba(0,0,0,0.55)', outline: 0, shadow: 'none' },
  { id: 'dark_glass', label: 'Dark Glass Card', primaryColor: '#f8fafc', highlightColor: '#38bdf8', boxEnabled: true, boxColor: 'rgba(15,23,42,0.66)', outline: 0, shadow: 'soft' },
  { id: 'yellow_impact', label: 'Yellow Impact', primaryColor: '#facc15', highlightColor: '#111827', boxEnabled: false, boxColor: 'rgba(0,0,0,0)', outline: 12, shadow: 'hard' },
  { id: 'two_tone_shadow', label: 'Two-Tone Shadow', primaryColor: '#ffffff', highlightColor: '#ef4444', boxEnabled: false, boxColor: 'rgba(0,0,0,0)', outline: 0, shadow: 'hard' },
  { id: 'sticker_badge', label: 'Sticker Badge', primaryColor: '#111827', highlightColor: '#f97316', boxEnabled: true, boxColor: 'rgba(255,255,255,0.94)', outline: 0, shadow: 'soft' },
];

export function getVisualStyle(id: VisualStyleId): VisualStyleDef {
  return VISUAL_STYLES.find((s) => s.id === id) ?? VISUAL_STYLES[0];
}

export type AnimationId =
  | 'pop_bounce' | 'karaoke_words' | 'slide_up' | 'slide_left' | 'typewriter'
  | 'fade' | 'scale_zoom' | 'blur_reveal' | 'elastic_spring' | 'line_wipe';

export type AnimationDef = { id: AnimationId; label: string };

export const ENTRANCE_ANIMATIONS: AnimationDef[] = [
  { id: 'pop_bounce', label: 'Pop / Bounce In' },
  { id: 'karaoke_words', label: 'Word-by-Word Karaoke' },
  { id: 'slide_up', label: 'Slide Up' },
  { id: 'slide_left', label: 'Slide From Left' },
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'fade', label: 'Fade In/Out' },
  { id: 'scale_zoom', label: 'Scale Zoom' },
  { id: 'blur_reveal', label: 'Blur Reveal' },
  { id: 'elastic_spring', label: 'Elastic Spring' },
  { id: 'line_wipe', label: 'Line Wipe' },
];

export type CaptionPosition = 'top' | 'center' | 'bottom';

export type CaptionStudioConfig = {
  lang: CaptionLang;
  fontId: string;              // builtin font id, or 'custom:<id>' for uploaded
  visualStyle: VisualStyleId;
  animation: AnimationId;
  primaryColor: string;
  highlightColor: string;
  backgroundBox: boolean;
  backgroundColor: string;
  fontSize: number;            // px at 1080x1920 canvas
  wordsPerLine: number;        // 2-6
  position: CaptionPosition;
};

export const DEFAULT_STUDIO: CaptionStudioConfig = {
  lang: 'bn',
  fontId: 'noto-bengali-bold',
  visualStyle: 'bold_pop',
  animation: 'pop_bounce',
  primaryColor: '#ffffff',
  highlightColor: '#facc15',
  backgroundBox: false,
  backgroundColor: 'rgba(0,0,0,0.7)',
  fontSize: 58,
  wordsPerLine: 4,
  position: 'bottom',
};

const FONT_CSS_LINK_ID = 'lumora-caption-fonts';

let fontsInjected = false;
export function injectBuiltinFontCss(): void {
  if (fontsInjected || typeof document === 'undefined') return;
  if (document.getElementById(FONT_CSS_LINK_ID)) { fontsInjected = true; return; }
  // One <link> per font using each font's exact weight set — a combined URL
  // would 400 when a family (e.g. Tiro Bangla, Anton) lacks weight 700.
  BUILTIN_FONTS.forEach((f, i) => {
    const link = document.createElement('link');
    link.id = `${FONT_CSS_LINK_ID}-${i}`;
    link.rel = 'stylesheet';
    link.href = f.googleCss;
    document.head.appendChild(link);
  });
  fontsInjected = true;
}

// Preload a builtin font family so canvas rendering is immediate (canvas
// cannot use CSS font-display: swap). Real glyphs come from the injected
// Google CSS; document.fonts.load() activates them for canvas use.
export async function ensureFontReady(family: string, weight = '700'): Promise<boolean> {
  injectBuiltinFontCss();
  try {
    await document.fonts.load(`${weight} 24px ${family}`);
    await document.fonts.ready;
    return document.fonts.check(`${weight} 24px ${family}`);
  } catch {
    return false;
  }
}

export async function registerCustomFont(file: File, lang: CaptionLang): Promise<CustomFont> {
  const buf = await file.arrayBuffer();
  const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_');
  const family = `Custom_${baseName}_${Date.now().toString(36)}`;
  const face = new FontFace(family, buf);
  await face.load();
  document.fonts.add(face);
  return { id: `custom:${family}`, label: baseName, family: `"${family}"`, lang };
}

// ---------- text layout ----------

export function layoutCaption(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  wordsPerLine: number
): string[][] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[][] = [];
  let line: string[] = [];
  for (const w of words) {
    line.push(w);
    if (line.length >= wordsPerLine) { lines.push(line); line = []; }
  }
  if (line.length) lines.push(line);
  // hard-break absurdly long single words is unnecessary for captions
  return lines.slice(0, 3);
}

// ---------- animation easing ----------

function easeOutBack(t: number): number { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
function easeOutCubic(t: number): number { return 1 - Math.pow(1 - t, 3); }
function easeOutElastic(t: number): number {
  const c4 = (2 * Math.PI) / 3;
  return t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
}
function clamp01(v: number): number { return Math.min(1, Math.max(0, v)); }

export type RenderParams = {
  text: string;
  start: number;              // caption start (s, clip-relative)
  end: number;
  now: number;                // current clip time (s)
  config: CaptionStudioConfig;
  fontCssFamily: string;      // resolved family string e.g. '"Hind Siliguri"' or '"Custom_xxx"'
  fontWeight: string;
  customFontId?: string;      // set when a custom font is active
  customFontData?: ArrayBuffer; // raw font bytes for re-registration in offscreen contexts
  canvasWidth?: number;
  canvasHeight?: number;
};

// Renders one animation frame of a caption line onto ctx. Returns false when
// the caption is not visible at `now`.
export function renderCaptionFrame(ctx: CanvasRenderingContext2D, p: RenderParams): boolean {
  const W = p.canvasWidth ?? 1080;
  const H = p.canvasHeight ?? 1920;
  const style = getVisualStyle(p.config.visualStyle);
  const local = p.now - p.start;
  const total = Math.max(0.1, p.end - p.start);
  if (p.now < p.start - 0.01 || p.now > p.end + 0.01) return false;

  const inDur = Math.min(0.45, total * 0.35);
  const outDur = Math.min(0.3, total * 0.25);
  const tIn = clamp01(local / inDur);
  const tOut = clamp01((local - (total - outDur)) / outDur);

  const fontSize = p.config.fontSize;
  const lineHeight = Math.round(fontSize * 1.28);
  const weight = p.fontWeight || '700';
  ctx.font = `${weight} ${fontSize}px ${p.fontCssFamily}, "Noto Sans Bengali", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lines = layoutCaption(ctx, p.text, W - 140, p.config.wordsPerLine);
  const blockH = lines.length * lineHeight;
  const vy = p.config.position === 'top' ? H * 0.16 : p.config.position === 'center' ? H / 2 - blockH / 2 : H - blockH - 260;

  ctx.save();

  // --- per-animation transforms ---
  let globalAlpha = 1;
  let offsetX = 0, offsetY = 0, scale = 1;
  let wipe = 1;
  let revealChars = Infinity;
  let blurPx = 0;

  switch (p.config.animation) {
    case 'pop_bounce': scale = 0.4 + 0.6 * easeOutBack(tIn); globalAlpha = tIn; break;
    case 'karaoke_words': globalAlpha = tIn; break;
    case 'slide_up': offsetY = (1 - easeOutCubic(tIn)) * 90; globalAlpha = tIn; break;
    case 'slide_left': offsetX = (1 - easeOutCubic(tIn)) * -140; globalAlpha = tIn; break;
    case 'typewriter': revealChars = Math.ceil(easeOutCubic(tIn) * p.text.length * 1.15); globalAlpha = tIn > 0.02 ? 1 : 0; break;
    case 'fade': globalAlpha = tIn * (1 - tOut); break;
    case 'scale_zoom': scale = 0.85 + 0.15 * easeOutCubic(tIn); globalAlpha = tIn; break;
    case 'blur_reveal': blurPx = (1 - easeOutCubic(tIn)) * 18; globalAlpha = tIn; break;
    case 'elastic_spring': scale = 0.5 + 0.5 * easeOutElastic(tIn); globalAlpha = clamp01(tIn * 1.4); break;
    case 'line_wipe': wipe = easeOutCubic(tIn); globalAlpha = tIn; break;
  }

  // fade-out applies to all but the fade anim (already handles it)
  if (p.config.animation !== 'fade') globalAlpha *= (1 - tOut);

  ctx.globalAlpha = clamp01(globalAlpha);
  ctx.translate(W / 2 + offsetX, vy + offsetY);
  ctx.scale(scale, scale);
  ctx.translate(-W / 2, -vy);
  if (blurPx > 0.2) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;

  // --- background box ---
  if (p.config.backgroundBox && style.boxEnabled) {
    const maxW = Math.max(...lines.map((l) => ctx.measureText(l.join(' ')).width), 0);
    const boxW = Math.min(W - 100, maxW + 60);
    const boxH = blockH + 36;
    ctx.fillStyle = p.config.backgroundColor || style.boxColor;
    const bx = (W - boxW) / 2;
    const by = vy - 18;
    const r = 22;
    ctx.beginPath();
    ctx.moveTo(bx + r, by);
    ctx.lineTo(bx + boxW - r, by);
    ctx.arcTo(bx + boxW, by, bx + boxW, by + r, r);
    ctx.lineTo(bx + boxW, by + boxH - r);
    ctx.arcTo(bx + boxW, by + boxH, bx + boxW - r, by + boxH, r);
    ctx.lineTo(bx + r, by + boxH);
    ctx.arcTo(bx, by + boxH, bx, by + boxH - r, r);
    ctx.lineTo(bx, by + r);
    ctx.arcTo(bx, by, bx + r, by, r);
    ctx.closePath();
    ctx.fill();
  }

  // --- per-line rendering ---
  lines.forEach((words, li) => {
    const lineText = words.join(' ');
    const y = vy + li * lineHeight + lineHeight / 2;
    const lineAlpha = ctx.globalAlpha;
    if (p.config.animation === 'line_wipe') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, y - lineHeight / 2 - 4, W * wipe, lineHeight + 8);
      ctx.clip();
    }

    // karaoke word highlight
    if (p.config.animation === 'karaoke_words' || p.config.visualStyle === 'karaoke') {
      const wordCount = words.length;
      const span = total / wordCount;
      const activeIdx = Math.min(wordCount - 1, Math.floor(local / span));
      let cx = W / 2 - ctx.measureText(lineText).width / 2;
      const prevAlign = ctx.textAlign;
      ctx.textAlign = 'left';
      words.forEach((w, wi) => {
        const wWidth = ctx.measureText(`${w} `).width;
        ctx.fillStyle = wi === activeIdx ? p.config.highlightColor : p.config.primaryColor;
        drawStyledText(ctx, w, cx, y, style, fontSize);
        cx += wWidth;
      });
      ctx.textAlign = prevAlign;
    } else if (p.config.animation === 'typewriter') {
      const shown = lineText.slice(0, Math.max(0, revealChars - lines.slice(0, li).join(' ').length));
      ctx.fillStyle = p.config.primaryColor;
      drawStyledText(ctx, shown, W / 2, y, style, fontSize);
    } else if (p.config.visualStyle === 'gradient_accent') {
      const grad = ctx.createLinearGradient(0, y - fontSize / 2, 0, y + fontSize / 2);
      grad.addColorStop(0, p.config.primaryColor);
      grad.addColorStop(1, p.config.highlightColor);
      ctx.fillStyle = grad;
      drawStyledText(ctx, lineText, W / 2, y, style, fontSize);
    } else if (p.config.visualStyle === 'two_tone_shadow') {
      ctx.save();
      ctx.fillStyle = p.config.highlightColor;
      ctx.fillText(lineText, W / 2 + 6, y + 6);
      ctx.restore();
      ctx.fillStyle = p.config.primaryColor;
      drawStyledText(ctx, lineText, W / 2, y, style, fontSize);
    } else {
      ctx.fillStyle = p.config.primaryColor;
      drawStyledText(ctx, lineText, W / 2, y, style, fontSize);
    }
    if (p.config.animation === 'line_wipe') ctx.restore();
    ctx.globalAlpha = lineAlpha;
  });

  ctx.restore();
  return true;
}

// Draws text with the style's outline/shadow. One pass: stroke behind, fill on top.
function drawStyledText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  style: VisualStyleDef,
  fontSize: number
): void {
  if (style.shadow === 'hard' || style.shadow === 'soft') {
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = style.shadow === 'hard' ? 0 : fontSize * 0.18;
    ctx.shadowOffsetX = style.shadow === 'hard' ? 4 : 0;
    ctx.shadowOffsetY = style.shadow === 'hard' ? 4 : 2;
  } else if (style.shadow === 'neon') {
    ctx.shadowColor = highlightGlow(ctx, text, x, y);
    ctx.shadowBlur = fontSize * 0.45;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }
  if (style.outline > 0) {
    ctx.strokeStyle = 'rgba(0,0,0,0.92)';
    ctx.lineWidth = style.outline;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeText(text, x, y);
  }
  ctx.fillText(text, x, y);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function highlightGlow(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): string {
  // Neon glow uses the current fillStyle's hue for a colored halo.
  return ctx.fillStyle && typeof ctx.fillStyle === 'string' && ctx.fillStyle !== '#000000'
    ? ctx.fillStyle
    : '#22d3ee';
}

// ---------- saved presets (caption_studio_presets) ----------
// RLS scopes every row to auth.uid(); the table's user_id column defaults to
// auth.uid() so inserts omit it.

import { supabase } from '@/lib/supabase';

export type CaptionPreset = {
  id: string;
  name: string;
  config: CaptionStudioConfig;
  created_at: string;
};

export async function listCaptionPresets(): Promise<CaptionPreset[]> {
  const { data, error } = await supabase
    .from('caption_studio_presets')
    .select('id, name, config, created_at')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: { id: string; name: string; config: unknown; created_at: string }) => ({
    id: r.id,
    name: r.name,
    config: { ...DEFAULT_STUDIO, ...(r.config as Partial<CaptionStudioConfig>) },
    created_at: r.created_at,
  }));
}

export async function saveCaptionPreset(name: string, config: CaptionStudioConfig): Promise<CaptionPreset> {
  const { data, error } = await supabase
    .from('caption_studio_presets')
    .insert({ name: name.trim(), config })
    .select('id, name, config, created_at')
    .single();
  if (error) throw new Error(error.message);
  return {
    id: data.id,
    name: data.name,
    config: { ...DEFAULT_STUDIO, ...(data.config as Partial<CaptionStudioConfig>) },
    created_at: data.created_at,
  };
}

export async function deleteCaptionPreset(id: string): Promise<void> {
  const { error } = await supabase
    .from('caption_studio_presets')
    .delete()
    .eq('id', id);
  if (error) throw new Error(error.message);
}
