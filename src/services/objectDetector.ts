import type { PredictionItem, WasteCategoryId } from '../types/waste';
import { resolveWasteGuide } from '../data/wasteGuides';
import { ensureTfBackend } from './tmModel';

export interface DetectedObject {
  bbox: [number, number, number, number];
  class: string;
  score: number;
}

export interface LoadedObjectDetector {
  detect: (
    element: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    maxNumBoxes?: number,
    minScore?: number
  ) => Promise<DetectedObject[]>;
  dispose: () => void;
}

export interface DisplayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type BottleMaterialCue = 'dark-glass' | 'pet-plastic' | 'neutral';

const COCO_LABELS_VI: Record<string, string> = {
  bottle: 'Chai',
  cup: 'Ly / Cốc',
  'wine glass': 'Ly thủy tinh',
  bowl: 'Bát / Hộp',
  banana: 'Chuối / Vỏ chuối',
  apple: 'Táo / Trái cây',
  orange: 'Cam / Trái cây',
  broccoli: 'Rau củ',
  carrot: 'Rau củ',
  sandwich: 'Thức ăn',
  'hot dog': 'Thức ăn',
  pizza: 'Thức ăn',
  donut: 'Thức ăn',
  cake: 'Thức ăn',
  book: 'Sách / Giấy',
  fork: 'Kim loại',
  knife: 'Kim loại',
  spoon: 'Kim loại',
  scissors: 'Kim loại',
  vase: 'Bình / Lọ',
  toothbrush: 'Nhựa',
};

const IGNORED_COCO_CLASSES = new Set<string>([
  'person',
  'chair',
  'couch',
  'bed',
  'dining table',
  'bench',
  'tv',
  'laptop',
  'mouse',
  'keyboard',
  'clock',
  'potted plant',
  'refrigerator',
  'oven',
  'sink',
  'microwave',
  'toaster',
  'toilet',
  'backpack',
  'handbag',
  'suitcase',
  'tie',
  'umbrella',
  'bicycle',
  'car',
  'motorcycle',
  'airplane',
  'bus',
  'train',
  'truck',
  'boat',
  'traffic light',
  'fire hydrant',
  'stop sign',
  'parking meter',
  'bird',
  'cat',
  'dog',
  'horse',
  'sheep',
  'cow',
  'elephant',
  'bear',
  'zebra',
  'giraffe',
  'frisbee',
  'skis',
  'snowboard',
  'sports ball',
  'kite',
  'baseball bat',
  'baseball glove',
  'skateboard',
  'surfboard',
  'tennis racket',
]);

const COCO_WASTE_PRIORS: Record<string, Partial<Record<WasteCategoryId, number>>> = {
  banana: { organic: 0.94, other: 0.06 },
  apple: { organic: 0.94, other: 0.06 },
  orange: { organic: 0.94, other: 0.06 },
  broccoli: { organic: 0.94, other: 0.06 },
  carrot: { organic: 0.94, other: 0.06 },
  sandwich: { organic: 0.94, other: 0.06 },
  'hot dog': { organic: 0.94, other: 0.06 },
  pizza: { organic: 0.94, other: 0.06 },
  donut: { organic: 0.94, other: 0.06 },
  cake: { organic: 0.94, other: 0.06 },
  bottle: { plastic: 0.8, glass: 0.16, metal: 0.04 },
  cup: { plastic: 0.54, paper: 0.28, glass: 0.18 },
  'wine glass': { glass: 0.9, plastic: 0.1 },
  vase: { glass: 0.8, plastic: 0.2 },
  bowl: { plastic: 0.48, glass: 0.3, paper: 0.22 },
  book: { paper: 0.94, other: 0.06 },
  fork: { metal: 0.88, plastic: 0.12 },
  knife: { metal: 0.88, plastic: 0.12 },
  spoon: { metal: 0.88, plastic: 0.12 },
  scissors: { metal: 0.88, plastic: 0.12 },
  toothbrush: { plastic: 0.9, other: 0.1 },
};

export function getCocoLabelVi(cocoClass: string): string {
  const normalized = cocoClass.toLowerCase().trim();
  if (COCO_LABELS_VI[normalized]) {
    return COCO_LABELS_VI[normalized];
  }
  if (!normalized) return 'Vật thể';
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export async function loadObjectDetector(): Promise<LoadedObjectDetector> {
  await ensureTfBackend();
  const mod = (await import('@tensorflow-models/coco-ssd')) as unknown as {
    load?: (config?: { base?: 'mobilenet_v1' | 'mobilenet_v2' | 'lite_mobilenet_v2' }) => Promise<{
      detect: (
        img: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
        maxNumBoxes?: number,
        minScore?: number
      ) => Promise<DetectedObject[]>;
      dispose: () => void;
    }>;
    default?: {
      load?: (config?: { base?: 'mobilenet_v1' | 'mobilenet_v2' | 'lite_mobilenet_v2' }) => Promise<{
        detect: (
          img: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
          maxNumBoxes?: number,
          minScore?: number
        ) => Promise<DetectedObject[]>;
        dispose: () => void;
      }>;
    };
  };
  const cocoSsd = typeof mod.load === 'function' ? mod : mod.default;
  if (!cocoSsd || typeof cocoSsd.load !== 'function') {
    throw new Error('Không tìm thấy hàm load() trong @tensorflow-models/coco-ssd.');
  }

  const detector = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
  if (typeof document !== 'undefined') {
    await new Promise((resolve) => setTimeout(resolve, 0));
    try {
      const warmupCanvas = document.createElement('canvas');
      warmupCanvas.width = 300;
      warmupCanvas.height = 300;
      await detector.detect(warmupCanvas, 1, 0.99);
    } catch {
      // Non-fatal: first real detection compiles shaders if warm-up fails
    }
  }
  return {
    detect: (element, maxNumBoxes = 6, minScore = 0.28) =>
      detector.detect(element, maxNumBoxes, minScore),
    dispose: () => {
      try {
        detector.dispose();
      } catch {
        // Ignore disposal errors when WebGL context is already released
      }
    },
  };
}

export function selectPrimaryDetection(
  detections: DetectedObject[],
  frameWidth: number,
  frameHeight: number
): DetectedObject | null {
  if (frameWidth <= 0 || frameHeight <= 0 || detections.length === 0) {
    return null;
  }

  const frameArea = frameWidth * frameHeight;
  const centerX = frameWidth / 2;
  const centerY = frameHeight / 2;
  const maxHalfDiag = Math.hypot(centerX, centerY) || 1;

  let best: DetectedObject | null = null;
  let bestRank = -1;

  for (const det of detections) {
    const cls = det.class.toLowerCase().trim();
    const hasPrior = Boolean(COCO_WASTE_PRIORS[cls]);
    const minScore = hasPrior ? 0.22 : 0.3;
    if (IGNORED_COCO_CLASSES.has(cls) || det.score < minScore) {
      continue;
    }

    const [x, y, w, h] = det.bbox;
    if (w <= 0 || h <= 0) continue;

    const areaRatio = (w * h) / frameArea;
    const minArea = hasPrior ? 0.01 : 0.015;
    const maxArea = hasPrior ? 0.98 : 0.88;
    if (areaRatio < minArea || areaRatio > maxArea) {
      continue;
    }

    const boxCenterX = x + w / 2;
    const boxCenterY = y + h / 2;
    const distFromCenter = Math.hypot(boxCenterX - centerX, boxCenterY - centerY);
    const centerProximity = Math.max(0, 1 - distFromCenter / maxHalfDiag);
    const priorBonus = hasPrior ? 0.15 : 0;

    const rank = det.score * (0.6 + 0.4 * centerProximity) + priorBonus;
    if (rank > bestRank) {
      bestRank = rank;
      best = det;
    }
  }

  return best;
}

export function expandSquareCropRect(
  bbox: [number, number, number, number],
  frameWidth: number,
  frameHeight: number,
  padRatio = 0.14
): [number, number, number, number] {
  const [bx, by, bw, bh] = bbox;
  const paddedW = bw * (1 + padRatio * 2);
  const paddedH = bh * (1 + padRatio * 2);
  const maxSide = Math.min(frameWidth, frameHeight);
  const side = Math.max(1, Math.min(Math.max(paddedW, paddedH), maxSide));

  const cx = bx + bw / 2;
  const cy = by + bh / 2;

  const clampedX = Math.max(0, Math.min(frameWidth - side, cx - side / 2));
  const clampedY = Math.max(0, Math.min(frameHeight - side, cy - side / 2));

  return [clampedX, clampedY, side, side];
}

let cueCanvas: HTMLCanvasElement | null = null;

export function analyzeBottleMaterialCue(
  element: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  cropRect: [number, number, number, number]
): BottleMaterialCue {
  if (typeof document === 'undefined') {
    return 'neutral';
  }
  try {
    if (!cueCanvas) {
      cueCanvas = document.createElement('canvas');
    }
    const size = 32;
    cueCanvas.width = size;
    cueCanvas.height = size;
    const ctx = cueCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return 'neutral';

    const [sx, sy, sw, sh] = cropRect;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(element, sx, sy, Math.max(1, sw), Math.max(1, sh), 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const totalPixels = size * size;
    let darkGlassCount = 0;
    let brightPetCount = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      const isDarkGreen = g > r * 1.15 && g > b * 1.15 && lum < 155;
      const isDarkAmber = r > 55 && r > g * 1.3 && g > b * 1.4 && lum < 145;
      if (isDarkGreen || isDarkAmber) {
        darkGlassCount += 1;
      }

      const isBrightBlue = b > r * 1.35 && b > g * 1.12 && b > 95;
      const isVividRed = r > g * 1.45 && r > b * 1.45 && r > 115;
      if (isBrightBlue || isVividRed) {
        brightPetCount += 1;
      }
    }

    const darkGlassRatio = darkGlassCount / totalPixels;
    const brightPetRatio = brightPetCount / totalPixels;

    if (brightPetRatio >= 0.035 && darkGlassRatio < 0.15) {
      return 'pet-plastic';
    }
    if (darkGlassRatio >= 0.16) {
      return 'dark-glass';
    }
    return 'neutral';
  } catch {
    return 'neutral';
  }
}

export function fuseDetectionsWithClassifier(
  primary: DetectedObject | null,
  tmPredictions: PredictionItem[],
  options?: { bottleMaterialCue?: BottleMaterialCue }
): PredictionItem[] {
  if (!primary || tmPredictions.length === 0) {
    return tmPredictions;
  }

  const cls = primary.class.toLowerCase().trim();
  const categories = tmPredictions.map((item) => ({
    item,
    categoryId: resolveWasteGuide(item.className).categoryId,
  }));

  const basePriorSpec = COCO_WASTE_PRIORS[cls];

  if (!basePriorSpec) {
    const adjusted = categories.map(({ item, categoryId }) => ({
      className: item.className,
      raw: categoryId === 'other' ? item.probability * 0.35 : item.probability,
    }));
    const sum = adjusted.reduce((acc, row) => acc + row.raw, 0);
    if (sum <= 0) return tmPredictions;
    return adjusted
      .map((row) => ({
        className: row.className,
        probability: Number((row.raw / sum).toFixed(4)),
      }))
      .sort((a, b) => b.probability - a.probability);
  }

  let bgProb = 0;
  let topNonBgProb = 0;
  let topNonBgCategory: WasteCategoryId | null = null;
  const rawCatSums = new Map<WasteCategoryId, number>();
  for (const { item, categoryId } of categories) {
    const nextSum = (rawCatSums.get(categoryId) ?? 0) + item.probability;
    rawCatSums.set(categoryId, nextSum);
    if (categoryId === 'other') {
      bgProb += item.probability;
    } else if (nextSum > topNonBgProb) {
      topNonBgProb = nextSum;
      topNonBgCategory = categoryId;
    }
  }

  const isBgFallback = bgProb > 0.5 && primary.score >= 0.35;
  const otherDamping = isBgFallback ? 0.08 : bgProb > 0.5 ? 0.35 : 0.65;
  const tmSuppressed = categories.map(({ item, categoryId }) =>
    categoryId === 'other' ? item.probability * otherDamping : item.probability
  );
  const tmSuppressedSum = tmSuppressed.reduce((acc, val) => acc + val, 0);

  let priorSpec = basePriorSpec;
  let priorWeight = 0.32 + 0.16 * Math.min(1, primary.score);

  if (isBgFallback) {
    priorWeight = 0.76;
  } else if (cls === 'bottle') {
    const rawGlassProb = rawCatSums.get('glass') ?? 0;
    const cue = options?.bottleMaterialCue ?? 'neutral';
    const isNonBottleWasteConfident =
      topNonBgCategory !== null &&
      topNonBgCategory !== 'plastic' &&
      topNonBgCategory !== 'glass' &&
      topNonBgProb >= 0.62;
    const isConfidentGlass =
      (rawGlassProb >= 0.72 && cue !== 'pet-plastic') ||
      (cue === 'dark-glass' && rawGlassProb >= 0.55);

    if (isNonBottleWasteConfident) {
      priorWeight = 0.16;
    } else if (isConfidentGlass) {
      priorSpec = { glass: 0.72, plastic: 0.24, metal: 0.04 };
      priorWeight = 0.22;
    } else if (cue === 'pet-plastic' && topNonBgProb < 0.9) {
      priorWeight = 0.66;
    } else if (topNonBgProb >= 0.65 && bgProb <= 0.35) {
      priorWeight = 0.2;
    } else {
      priorWeight = 0.48;
    }
  } else if (topNonBgProb >= 0.65 && bgProb <= 0.35) {
    priorWeight = 0.18;
  } else if (bgProb > 0.5) {
    priorWeight = 0.38;
  }

  const categoryCounts = new Map<WasteCategoryId, number>();
  for (const { categoryId } of categories) {
    categoryCounts.set(categoryId, (categoryCounts.get(categoryId) ?? 0) + 1);
  }

  const priorRaw = categories.map(({ categoryId }) => {
    const count = categoryCounts.get(categoryId) ?? 1;
    return (priorSpec[categoryId] ?? 0) / count;
  });
  const priorSum = priorRaw.reduce((acc, val) => acc + val, 0);

  const combined = categories.map(({ item }, idx) => {
    const tmNorm = tmSuppressedSum > 0 ? tmSuppressed[idx] / tmSuppressedSum : item.probability;
    const priorNorm = priorSum > 0 ? priorRaw[idx] / priorSum : 0;
    return {
      className: item.className,
      raw: priorWeight * priorNorm + (1 - priorWeight) * tmNorm,
    };
  });

  const total = combined.reduce((acc, row) => acc + row.raw, 0);
  if (total <= 0) return tmPredictions;

  return combined
    .map((row) => ({
      className: row.className,
      probability: Number((row.raw / total).toFixed(4)),
    }))
    .sort((a, b) => b.probability - a.probability);
}

export function shouldShowDetectionHint(
  primary: DetectedObject,
  topPrediction?: PredictionItem
): boolean {
  const cls = primary.class.toLowerCase().trim();
  const prior = COCO_WASTE_PRIORS[cls];
  if (!topPrediction || !prior) {
    return primary.score >= 0.45;
  }
  const topCategory = resolveWasteGuide(topPrediction.className).categoryId;
  if ((prior[topCategory] ?? 0) > 0) {
    return true;
  }
  return primary.score >= 0.65 && topPrediction.probability < 0.65;
}

export function mapBboxToDisplayRect(
  bbox: [number, number, number, number],
  videoWidth: number,
  videoHeight: number,
  displayWidth: number,
  displayHeight: number,
  mirrored: boolean
): DisplayRect {
  if (videoWidth <= 0 || videoHeight <= 0 || displayWidth <= 0 || displayHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const [bx, by, bw, bh] = bbox;
  const scale = Math.max(displayWidth / videoWidth, displayHeight / videoHeight);
  const scaledW = videoWidth * scale;
  const scaledH = videoHeight * scale;
  const offsetX = (displayWidth - scaledW) / 2;
  const offsetY = (displayHeight - scaledH) / 2;

  const rawX = bx * scale + offsetX;
  const rawY = by * scale + offsetY;
  const rectW = bw * scale;
  const rectH = bh * scale;

  const displayX = mirrored ? displayWidth - (rawX + rectW) : rawX;
  return {
    x: displayX,
    y: rawY,
    width: rectW,
    height: rectH,
  };
}
