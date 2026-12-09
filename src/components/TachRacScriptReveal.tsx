import { useCallback, useEffect, useRef, useState } from 'react';
import { Shuffle } from 'lucide-react';

export type WordmarkEffectId =
  | 'pixel-appear'
  | 'iris-aperture'
  | 'ribbon-curtain'
  | 'magnetic-assemble'
  | 'ink-stroke'
  | 'focus-pull';

export interface WordmarkPreset {
  id: WordmarkEffectId;
  label: string;
  fontName: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  durationMs: number;
}

export const WORDMARK_PRESETS: WordmarkPreset[] = [
  {
    id: 'pixel-appear',
    label: 'Pixel Appear',
    fontName: 'Syne',
    fontFamily: '"Syne", "Manrope", system-ui, sans-serif',
    fontSize: 76,
    fontWeight: 700,
    durationMs: 1150,
  },
  {
    id: 'iris-aperture',
    label: 'Iris Aperture',
    fontName: 'Unbounded',
    fontFamily: '"Unbounded", "Manrope", system-ui, sans-serif',
    fontSize: 64,
    fontWeight: 700,
    durationMs: 920,
  },
  {
    id: 'ribbon-curtain',
    label: 'Ribbon Curtain',
    fontName: 'Outfit',
    fontFamily: '"Outfit", "Manrope", system-ui, sans-serif',
    fontSize: 82,
    fontWeight: 700,
    durationMs: 880,
  },
  {
    id: 'magnetic-assemble',
    label: 'Magnetic Assemble',
    fontName: 'Chakra Petch',
    fontFamily: '"Chakra Petch", "Manrope", system-ui, sans-serif',
    fontSize: 80,
    fontWeight: 700,
    durationMs: 940,
  },
  {
    id: 'ink-stroke',
    label: 'Ink Stroke',
    fontName: 'Bricolage Grotesque',
    fontFamily: '"Bricolage Grotesque", "Manrope", system-ui, sans-serif',
    fontSize: 80,
    fontWeight: 700,
    durationMs: 1020,
  },
  {
    id: 'focus-pull',
    label: 'Focus Pull',
    fontName: 'Archivo Black',
    fontFamily: '"Archivo Black", "Manrope", system-ui, sans-serif',
    fontSize: 72,
    fontWeight: 400,
    durationMs: 860,
  },
];

interface SamplePoint {
  x: number;
  y: number;
}

interface RisingSquare {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  age: number;
  maxAge: number;
  seed: number;
  color: string;
}

interface GridCell {
  x: number;
  y: number;
  threshold: number;
  color: string;
}

const WORDMARK_TEXT = 'TachRac';
const WORDMARK_INK = '#f5f9f2';
const PRESET_STORAGE_KEY = 'tachrac-wordmark-preset-v3';
const LOGICAL_WIDTH = 500;
const LOGICAL_HEIGHT = 144;
const BASELINE_Y = 104;
const SQUARE_COLORS = ['#dafa9c', '#bef264', '#86efac', '#f5f9f2'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Matches transitions.dev --ease-smooth-out: cubic-bezier(0.22, 1, 0.36, 1) */
function easeSmoothOut(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3.4);
}

/** Non-uniform organic stagger (shrinking gaps, never metronomic) */
function organicStagger(index: number, total: number, maxSpread: number): number {
  if (total <= 1) return 0;
  const norm = index / (total - 1);
  return (1 - Math.pow(1 - norm, 1.65)) * maxSpread;
}

/** Deterministic pseudo-random value in [0, 1) */
function hashCell(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function getSteppedCellSize(eased: number): number {
  if (eased < 0.24) return 12;
  if (eased < 0.46) return 8;
  if (eased < 0.68) return 5;
  if (eased < 0.86) return 3;
  return 1;
}

export function pickNextPresetIndex(
  lastIndex: number | null,
  total: number,
  rng: () => number = Math.random
): number {
  if (total <= 1) return 0;
  const candidates: number[] = [];
  for (let i = 0; i < total; i += 1) {
    if (i !== lastIndex) candidates.push(i);
  }
  const idx = Math.floor(clamp(rng(), 0, 0.999999) * candidates.length);
  return candidates[idx] ?? 0;
}

function readInitialPresetIndex(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(PRESET_STORAGE_KEY);
    const parsed = raw !== null ? Number.parseInt(raw, 10) : Number.NaN;
    const lastIndex =
      Number.isInteger(parsed) && parsed >= 0 && parsed < WORDMARK_PRESETS.length
        ? parsed
        : null;
    const next = pickNextPresetIndex(lastIndex, WORDMARK_PRESETS.length);
    window.localStorage.setItem(PRESET_STORAGE_KEY, String(next));
    return next;
  } catch {
    return pickNextPresetIndex(null, WORDMARK_PRESETS.length);
  }
}

function persistPresetIndex(index: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRESET_STORAGE_KEY, String(index));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

function drawAccentRule(ctx: CanvasRenderingContext2D, progress = 1): void {
  const centerX = LOGICAL_WIDTH / 2;
  const half = 156 * clamp(progress, 0, 1);
  ctx.save();
  ctx.fillStyle = 'rgba(218, 250, 156, 0.72)';
  if (half > 1) {
    ctx.fillRect(centerX - half, BASELINE_Y + 13, half * 2, 2);
  }
  if (progress > 0.7) {
    ctx.fillRect(centerX - 163, BASELINE_Y + 12, 3, 4);
    ctx.fillRect(centerX + 160, BASELINE_Y + 12, 3, 4);
  }
  ctx.restore();
}

function drawFocusBrackets(
  ctx: CanvasRenderingContext2D,
  padX: number,
  padY: number,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  const x1 = 44 - padX;
  const x2 = LOGICAL_WIDTH - 44 + padX;
  const y1 = 22 - padY;
  const y2 = 122 + padY;
  const arm = 14;

  ctx.save();
  ctx.strokeStyle = `rgba(218, 250, 156, ${alpha.toFixed(3)})`;
  ctx.lineWidth = 2;
  ctx.lineCap = 'square';
  ctx.beginPath();
  // Top-left
  ctx.moveTo(x1, y1 + arm);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 + arm, y1);
  // Top-right
  ctx.moveTo(x2 - arm, y1);
  ctx.lineTo(x2, y1);
  ctx.lineTo(x2, y1 + arm);
  // Bottom-left
  ctx.moveTo(x1, y2 - arm);
  ctx.lineTo(x1, y2);
  ctx.lineTo(x1 + arm, y2);
  // Bottom-right
  ctx.moveTo(x2 - arm, y2);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2, y2 - arm);
  ctx.stroke();
  ctx.restore();
}

function buildSharpScriptCanvas(
  dpr: number,
  preset: WordmarkPreset
): {
  canvas: HTMLCanvasElement;
  points: SamplePoint[];
  tiers: Map<number, GridCell[]>;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(LOGICAL_WIDTH * dpr);
  canvas.height = Math.round(LOGICAL_HEIGHT * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { canvas, points: [], tiers: new Map() };
  }

  ctx.save();
  ctx.scale(dpr, dpr);

  ctx.font = `${preset.fontWeight} ${preset.fontSize}px ${preset.fontFamily}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';

  ctx.fillStyle = WORDMARK_INK;
  ctx.fillText(WORDMARK_TEXT, LOGICAL_WIDTH / 2, BASELINE_Y);

  drawAccentRule(ctx, 1);
  ctx.restore();

  const points: SamplePoint[] = [];
  const tiers = new Map<number, GridCell[]>();

  if (preset.id === 'pixel-appear') {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const sampleStep = Math.max(3, Math.round(4 * dpr));
    for (let py = 0; py < canvas.height; py += sampleStep) {
      for (let px = 0; px < canvas.width; px += sampleStep) {
        const alpha = imgData[(py * canvas.width + px) * 4 + 3];
        if (alpha > 110) {
          points.push({ x: px / dpr, y: py / dpr });
        }
      }
    }

    for (const size of [12, 8, 5, 3]) {
      const cells: GridCell[] = [];
      for (let ly = 0; ly < LOGICAL_HEIGHT; ly += size) {
        for (let lx = 0; lx < LOGICAL_WIDTH; lx += size) {
          const sx = Math.min(canvas.width - 1, Math.round((lx + size * 0.5) * dpr));
          const sy = Math.min(canvas.height - 1, Math.round((ly + size * 0.5) * dpr));
          const idx = (sy * canvas.width + sx) * 4;
          if (imgData[idx + 3] > 65) {
            const sweep = (lx / LOGICAL_WIDTH) * 0.34;
            const jitter = hashCell(lx, ly) * 0.38;
            const color = SQUARE_COLORS[Math.floor(hashCell(ly, lx) * SQUARE_COLORS.length)];
            cells.push({ x: lx, y: ly, threshold: sweep + jitter, color });
          }
        }
      }
      tiers.set(size, cells);
    }
  }

  return { canvas, points, tiers };
}

const PERIPHERAL_GLINTS = [
  { left: '6%', top: '18%', delay: '0.2s' },
  { left: '14%', top: '76%', delay: '1.1s' },
  { left: '84%', top: '20%', delay: '2.0s' },
  { left: '92%', top: '68%', delay: '2.9s' },
  { left: '72%', top: '14%', delay: '3.7s' },
  { left: '26%', top: '15%', delay: '4.4s' },
];

export function TachRacScriptReveal() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [presetIndex, setPresetIndex] = useState<number>(readInitialPresetIndex);
  const [playNonce, setPlayNonce] = useState(0);

  const activePreset = WORDMARK_PRESETS[presetIndex] ?? WORDMARK_PRESETS[0];

  const cycleNextPreset = useCallback(() => {
    setPresetIndex((prev) => {
      const next = (prev + 1) % WORDMARK_PRESETS.length;
      persistPresetIndex(next);
      return next;
    });
    setPlayNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const preset = WORDMARK_PRESETS[presetIndex] ?? WORDMARK_PRESETS[0];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(LOGICAL_WIDTH * dpr);
    canvas.height = Math.round(LOGICAL_HEIGHT * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isHeadlessShot =
      /HeadlessChrome/.test(navigator.userAgent) &&
      document.documentElement.dataset.motion !== 'live' &&
      playNonce === 0;

    const runAnimation = () => {
      if (cancelled) return;

      const { canvas: sharpCanvas, points, tiers } = buildSharpScriptCanvas(dpr, preset);

      if (reducedMotion || isHeadlessShot) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(sharpCanvas, 0, 0);
        return;
      }

      const squares: RisingSquare[] = [];
      let startTime: number | null = null;
      let lastEmit = 0;

      const spawnSquare = (count: number, boostUp: number) => {
        if (points.length === 0) return;
        for (let i = 0; i < count; i++) {
          const pt = points[Math.floor(Math.random() * points.length)];
          squares.push({
            x: pt.x + (Math.random() - 0.5) * 6,
            y: pt.y + (Math.random() - 0.5) * 4,
            vx: (Math.random() - 0.5) * 0.25,
            vy: -(0.7 + Math.random() * 1.1 + boostUp),
            size: Math.floor(3 + Math.random() * 4),
            alpha: 0.78 + Math.random() * 0.22,
            age: 0,
            maxAge: 520 + Math.random() * 380,
            seed: Math.random() * Math.PI * 2,
            color: SQUARE_COLORS[Math.floor(Math.random() * SQUARE_COLORS.length)],
          });
        }
      };

      if (preset.id === 'pixel-appear') {
        spawnSquare(14, 0.2);
      }

      // Pre-measure character x-positions for magnetic-assemble
      ctx.save();
      ctx.font = `${preset.fontWeight} ${preset.fontSize}px ${preset.fontFamily}`;
      const totalTextWidth = ctx.measureText(WORDMARK_TEXT).width;
      const charPositions: Array<{ ch: string; x: number; dx: number; dy: number }> = [];
      let cursorX = LOGICAL_WIDTH / 2 - totalTextWidth / 2;
      for (let i = 0; i < WORDMARK_TEXT.length; i += 1) {
        const ch = WORDMARK_TEXT[i];
        const w = ctx.measureText(ch).width;
        const fromLeft = i < WORDMARK_TEXT.length / 2 ? -1 : 1;
        const fromTop = i % 2 === 0 ? -1 : 1;
        charPositions.push({
          ch,
          x: cursorX,
          dx: fromLeft * (10 + (i % 3) * 3),
          dy: fromTop * (12 + ((i + 1) % 2) * 5),
        });
        cursorX += w;
      }
      ctx.restore();

      let prevTime = performance.now();

      const frame = (now: number) => {
        if (cancelled) return;
        if (startTime === null) startTime = now;
        const dt = Math.min(40, now - prevTime);
        prevTime = now;

        const elapsed = now - startTime;
        const linear = clamp(elapsed / preset.durationMs, 0, 1);
        const eased = easeSmoothOut(linear);
        const ruleProgress = easeSmoothOut(clamp((linear - 0.68) / 0.28, 0, 1));

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (preset.id === 'pixel-appear') {
          // Original Pixel Appear (preserved)
          const cellSize = getSteppedCellSize(eased);
          const mosaicCells = tiers.get(cellSize);
          const mosaicAlpha =
            linear < 1 ? clamp(1 - Math.max(0, eased - 0.56) / 0.44, 0, 1) : 0;

          if (mosaicCells && mosaicAlpha > 0.01) {
            const innerSize = Math.max(1, Math.round(cellSize * 0.84));
            ctx.save();
            ctx.scale(dpr, dpr);
            for (let i = 0; i < mosaicCells.length; i++) {
              const cell = mosaicCells[i];
              const delta = eased - cell.threshold;
              if (delta < 0) continue;
              const tierAlpha = delta < 0.1 ? 0.14 : delta < 0.22 ? 0.45 : 1;
              ctx.globalAlpha = tierAlpha * mosaicAlpha;
              ctx.fillStyle = cell.color;
              ctx.fillRect(cell.x, cell.y, innerSize, innerSize);
            }
            ctx.restore();
          }

          const sharpAlpha = clamp((eased - 0.44) / 0.56, 0, 1);
          if (sharpAlpha > 0) {
            ctx.save();
            ctx.globalAlpha = sharpAlpha;
            if (eased < 0.94 && 'filter' in ctx) {
              const haloBlur = (1 - sharpAlpha) * 3;
              if (haloBlur > 0.15) {
                ctx.filter = `blur(${haloBlur.toFixed(1)}px)`;
              }
            }
            ctx.drawImage(sharpCanvas, 0, 0);
            ctx.restore();
          }

          if (elapsed < preset.durationMs * 0.88 && now - lastEmit >= 45) {
            lastEmit = now;
            spawnSquare(2, (1 - eased) * 0.3);
          }

          ctx.save();
          ctx.scale(dpr, dpr);
          for (let i = squares.length - 1; i >= 0; i--) {
            const sq = squares[i];
            sq.age += dt;
            if (sq.age >= sq.maxAge || sq.y < -sq.size) {
              squares.splice(i, 1);
              continue;
            }
            const stepScale = dt / 16.67;
            sq.x += (sq.vx + Math.sin(sq.age * 0.005 + sq.seed) * 0.18) * stepScale;
            sq.y += sq.vy * stepScale;

            const lifePct = sq.age / sq.maxAge;
            const fadeIn = clamp(lifePct / 0.14, 0, 1);
            const fadeOut = clamp((1 - lifePct) / 0.45, 0, 1);

            ctx.globalAlpha = sq.alpha * fadeIn * fadeOut;
            ctx.fillStyle = sq.color;
            ctx.fillRect(Math.round(sq.x), Math.round(sq.y), sq.size, sq.size);
          }
          ctx.restore();
        } else if (preset.id === 'iris-aperture') {
          // Circular lens iris expanding from center with focal blur settle
          const cx = LOGICAL_WIDTH / 2;
          const cy = LOGICAL_HEIGHT / 2;
          const radius = 14 + eased * 255;

          ctx.save();
          ctx.beginPath();
          ctx.arc(cx * dpr, cy * dpr, radius * dpr, 0, Math.PI * 2);
          ctx.clip();
          if (eased < 0.92 && 'filter' in ctx) {
            const blurPx = (1 - eased) * 3;
            if (blurPx > 0.15) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
          }
          ctx.drawImage(sharpCanvas, 0, 0);
          ctx.restore();

          if (linear < 0.94) {
            const ringAlpha = clamp((1 - linear) * 1.4, 0, 0.72);
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.strokeStyle = `rgba(218, 250, 156, ${ringAlpha.toFixed(3)})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        } else if (preset.id === 'ribbon-curtain') {
          // Dual symmetrical sorting gates opening outward from center
          const cx = LOGICAL_WIDTH / 2;
          const halfW = eased * (LOGICAL_WIDTH / 2);

          ctx.save();
          ctx.beginPath();
          ctx.rect(
            Math.round((cx - halfW) * dpr),
            0,
            Math.round(halfW * 2 * dpr),
            canvas.height
          );
          ctx.clip();
          ctx.drawImage(sharpCanvas, 0, 0);
          ctx.restore();

          if (linear < 0.95) {
            const barAlpha = clamp((1 - linear) * 2.2, 0, 0.85);
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.fillStyle = `rgba(218, 250, 156, ${barAlpha.toFixed(3)})`;
            ctx.fillRect(cx - halfW - 1, 24, 2, 96);
            ctx.fillRect(cx + halfW - 1, 24, 2, 96);
            ctx.restore();
          }
        } else if (preset.id === 'magnetic-assemble') {
          // Characters glide smoothly inward along restrained diagonal vectors with organic stagger
          if (linear >= 1) {
            ctx.drawImage(sharpCanvas, 0, 0);
          } else {
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.font = `${preset.fontWeight} ${preset.fontSize}px ${preset.fontFamily}`;
            ctx.textBaseline = 'alphabetic';
            ctx.textAlign = 'left';

            charPositions.forEach((item, idx) => {
              const startAt = organicStagger(idx, charPositions.length, 0.22);
              const local = clamp((linear - startAt) / 0.62, 0, 1);
              if (local <= 0) return;
              const p = easeSmoothOut(local);
              const ox = (1 - p) * item.dx;
              const oy = (1 - p) * item.dy;

              ctx.save();
              ctx.globalAlpha = clamp(p * 1.15, 0, 1);
              if (p < 0.94 && 'filter' in ctx) {
                const blurPx = (1 - p) * 2.5;
                if (blurPx > 0.15) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
              }
              ctx.fillStyle = WORDMARK_INK;
              ctx.fillText(item.ch, item.x + ox, BASELINE_Y + oy);
              ctx.restore();
            });

            drawAccentRule(ctx, ruleProgress);
            ctx.restore();
          }
        } else if (preset.id === 'ink-stroke') {
          // Vector hairline contour draws first, then solid ink fills in smoothly
          if (linear >= 1) {
            ctx.drawImage(sharpCanvas, 0, 0);
          } else {
            const strokePhase = easeSmoothOut(clamp(linear / 0.65, 0, 1));
            const fillPhase = easeSmoothOut(clamp((linear - 0.38) / 0.56, 0, 1));

            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.font = `${preset.fontWeight} ${preset.fontSize}px ${preset.fontFamily}`;
            ctx.textBaseline = 'alphabetic';
            ctx.textAlign = 'center';

            if (fillPhase < 0.98) {
              ctx.save();
              ctx.strokeStyle = `rgba(218, 250, 156, ${(1 - fillPhase * 0.85).toFixed(3)})`;
              ctx.lineWidth = 1.6;
              ctx.setLineDash([strokePhase * 260, 260]);
              ctx.strokeText(WORDMARK_TEXT, LOGICAL_WIDTH / 2, BASELINE_Y);
              ctx.restore();
            }

            if (fillPhase > 0.01) {
              ctx.save();
              ctx.globalAlpha = fillPhase;
              ctx.fillStyle = WORDMARK_INK;
              ctx.fillText(WORDMARK_TEXT, LOGICAL_WIDTH / 2, BASELINE_Y);
              ctx.restore();
            }

            drawAccentRule(ctx, ruleProgress);
            ctx.restore();
          }
        } else {
          // focus-pull: optical autofocus lock (scale 1.05 -> 1, blur 7px -> 0, contracting brackets)
          const scale = 1 + (1 - eased) * 0.05;
          const blurPx = (1 - eased) * 7;

          ctx.save();
          ctx.globalAlpha = clamp(0.25 + eased * 0.75, 0, 1);
          if (blurPx > 0.15 && 'filter' in ctx) {
            ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
          }
          const cx = canvas.width / 2;
          const cy = canvas.height / 2;
          ctx.translate(cx, cy);
          ctx.scale(scale, scale);
          ctx.drawImage(sharpCanvas, -cx, -cy);
          ctx.restore();

          // Contracting optical autofocus brackets fading out cleanly as focus locks
          const bracketPad = (1 - eased) * 14;
          const bracketAlpha = linear < 0.96 ? clamp((1 - linear) * 1.9, 0, 0.8) : 0;
          ctx.save();
          ctx.scale(dpr, dpr);
          drawFocusBrackets(ctx, bracketPad, bracketPad * 0.45, bracketAlpha);
          ctx.restore();
        }

        if (linear < 1 || squares.length > 0) {
          rafRef.current = requestAnimationFrame(frame);
        }
      };

      rafRef.current = requestAnimationFrame(frame);
    };

    const waitFont = async () => {
      if (document.fonts?.load) {
        try {
          await Promise.race([
            document.fonts.load(`${preset.fontWeight} ${preset.fontSize}px "${preset.fontName}"`),
            new Promise((resolve) => setTimeout(resolve, 500)),
          ]);
        } catch {
          // Proceed with fallback font metrics
        }
      }
      runAnimation();
    };

    void waitFont();

    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [presetIndex, playNonce]);

  return (
    <div className="tr-script-stage">
      <div
        className="tr-script-frame"
        role="button"
        tabIndex={0}
        onClick={cycleNextPreset}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            cycleNextPreset();
          }
        }}
        title="Nhấn để đổi hiệu ứng & font chữ TachRac"
        aria-label="Đổi hiệu ứng và font chữ TachRac"
      >
        <div className="tr-script-cells" aria-hidden="true" />
        <div className="tr-script-glints" aria-hidden="true">
          {PERIPHERAL_GLINTS.map((g, i) => (
            <span
              key={i}
              className="tr-px-glint"
              style={{ left: g.left, top: g.top, animationDelay: g.delay }}
            />
          ))}
        </div>
        <canvas
          ref={canvasRef}
          className="tr-script-canvas"
          role="img"
          aria-label={`Chữ TachRac với hiệu ứng ${activePreset.label} và font ${activePreset.fontName}`}
        />
      </div>
      <div className="tr-script-meta">
        <span key={activePreset.id} className="tr-script-caption tr-caption-swap">
          <svg
            className="tr-px-icon"
            viewBox="0 0 8 8"
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            <path
              opacity="0.14"
              fill="currentColor"
              d="M0.07 0.07h.86v.86H0.07z M7.07 0.07h.86v.86H7.07z M0.07 7.07h.86v.86H0.07z M7.07 7.07h.86v.86H7.07z"
            />
            <path
              opacity="0.45"
              fill="currentColor"
              d="M1.07 1.07h.86v.86H1.07z M6.07 1.07h.86v.86H6.07z M1.07 6.07h.86v.86H1.07z M6.07 6.07h.86v.86H6.07z"
            />
            <path
              opacity="1"
              fill="currentColor"
              d="M3.07 2.07h1.86v.86H3.07z M2.07 3.07h3.86v1.86H2.07z M3.07 5.07h1.86v.86H3.07z"
            />
          </svg>
          <span className="tr-script-caption-text">
            {activePreset.label} · {activePreset.fontName}
          </span>
        </span>
        <button
          type="button"
          className="tr-replay-btn"
          onClick={cycleNextPreset}
          aria-label="Đổi sang hiệu ứng và font chữ tiếp theo"
        >
          <Shuffle size={13} aria-hidden="true" />
          Đổi hiệu ứng
        </button>
      </div>
    </div>
  );
}
