import { describe, it, expect } from 'vitest';
import {
  expandSquareCropRect,
  fuseDetectionsWithClassifier,
  getCocoLabelVi,
  mapBboxToDisplayRect,
  selectPrimaryDetection,
  shouldShowDetectionHint,
  type DetectedObject,
} from './objectDetector';
import type { PredictionItem } from '../types/waste';

const BASE_PREDS = (overrides: Partial<Record<string, number>>): PredictionItem[] => {
  const labels = [
    'Nhựa tái chế',
    'Giấy & Carton',
    'Thủy tinh',
    'Kim loại / Vỏ lon',
    'Rác hữu cơ',
    'Pin',
    'Nền / Vật lạ',
  ];
  return labels.map((className) => ({
    className,
    probability: overrides[className] ?? 0,
  }));
};

describe('selectPrimaryDetection', () => {
  it('filters out people, furniture, tiny noise, and picks centered waste object', () => {
    const detections: DetectedObject[] = [
      { class: 'person', score: 0.96, bbox: [50, 20, 400, 440] },
      { class: 'dining table', score: 0.85, bbox: [0, 200, 640, 280] },
      { class: 'bottle', score: 0.35, bbox: [10, 10, 15, 20] }, // too small (<1.2% area)
      { class: 'bottle', score: 0.72, bbox: [240, 140, 150, 220] },
    ];
    const picked = selectPrimaryDetection(detections, 640, 480);
    expect(picked?.class).toBe('bottle');
    expect(picked?.bbox).toEqual([240, 140, 150, 220]);
  });

  it('selects a close-up bottle filling 93% of frame with score 0.25', () => {
    const detections: DetectedObject[] = [
      { class: 'bottle', score: 0.25, bbox: [10, 10, 600, 476] },
    ];
    const picked = selectPrimaryDetection(detections, 640, 480);
    expect(picked?.class).toBe('bottle');
  });

  it('returns null when only ignored or low-score detections exist', () => {
    const detections: DetectedObject[] = [
      { class: 'person', score: 0.92, bbox: [100, 50, 300, 400] },
      { class: 'cup', score: 0.2, bbox: [260, 180, 100, 120] },
    ];
    expect(selectPrimaryDetection(detections, 640, 480)).toBeNull();
  });
});

describe('expandSquareCropRect', () => {
  it('returns a square crop clamped inside the frame', () => {
    const [x, y, w, h] = expandSquareCropRect([520, 380, 100, 90], 640, 480, 0.14);
    expect(w).toBe(h);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(x + w).toBeLessThanOrEqual(640);
    expect(y + h).toBeLessThanOrEqual(480);
  });
});

describe('fuseDetectionsWithClassifier', () => {
  it('overcomes background bias when COCO-SSD detects a foreground bottle', () => {
    const primary: DetectedObject = { class: 'bottle', score: 0.84, bbox: [200, 100, 160, 280] };
    const tm = BASE_PREDS({ 'Nền / Vật lạ': 0.92, 'Nhựa tái chế': 0.05, 'Thủy tinh': 0.03 });
    const fused = fuseDetectionsWithClassifier(primary, tm);
    expect(fused[0].className).toBe('Nhựa tái chế');
    expect(fused[0].probability).toBeGreaterThan(0.5);
    const total = fused.reduce((s, i) => s + i.probability, 0);
    expect(total).toBeCloseTo(1, 2);
  });

  it('breaks ties toward Nhựa tái chế on an uncertain clear bottle', () => {
    const primary: DetectedObject = { class: 'bottle', score: 0.65, bbox: [200, 100, 160, 280] };
    const tm = BASE_PREDS({ 'Thủy tinh': 0.52, 'Nhựa tái chế': 0.36, 'Nền / Vật lạ': 0.12 });
    const fused = fuseDetectionsWithClassifier(primary, tm);
    expect(fused[0].className).toBe('Nhựa tái chế');
    expect(fused[0].probability).toBeGreaterThanOrEqual(0.5);
  });

  it('preserves confident Thủy tinh (84%) from label-smoothed RealWaste v2 on a glass bottle', () => {
    const primary: DetectedObject = { class: 'bottle', score: 0.78, bbox: [200, 100, 160, 280] };
    const tm = BASE_PREDS({ 'Thủy tinh': 0.84, 'Nhựa tái chế': 0.1, 'Nền / Vật lạ': 0.06 });
    const fused = fuseDetectionsWithClassifier(primary, tm);
    expect(fused[0].className).toBe('Thủy tinh');
    expect(fused[0].probability).toBeGreaterThanOrEqual(0.75);
  });

  it('preserves confident Pin and Kim loại predictions even if COCO-SSD mis-boxes them as bottle or cup', () => {
    const bottleBox: DetectedObject = { class: 'bottle', score: 0.45, bbox: [200, 120, 90, 180] };
    const tmPin = BASE_PREDS({ Pin: 0.88, 'Nhựa tái chế': 0.08, 'Nền / Vật lạ': 0.04 });
    const fusedPin = fuseDetectionsWithClassifier(bottleBox, tmPin);
    expect(fusedPin[0].className).toBe('Pin');
    expect(fusedPin[0].probability).toBeGreaterThanOrEqual(0.7);

    const cupBox: DetectedObject = { class: 'cup', score: 0.55, bbox: [200, 120, 120, 160] };
    const tmCan = BASE_PREDS({ 'Kim loại / Vỏ lon': 0.78, 'Nhựa tái chế': 0.14, 'Nền / Vật lạ': 0.08 });
    const fusedCan = fuseDetectionsWithClassifier(cupBox, tmCan);
    expect(fusedCan[0].className).toBe('Kim loại / Vỏ lon');
    expect(fusedCan[0].probability).toBeGreaterThanOrEqual(0.6);
  });

  it('does not override an empty background on a weak low-confidence COCO detection', () => {
    const weakBottle: DetectedObject = { class: 'bottle', score: 0.26, bbox: [200, 120, 120, 180] };
    const tmBg = BASE_PREDS({ 'Nền / Vật lạ': 0.94, 'Giấy & Carton': 0.06 });
    const fused = fuseDetectionsWithClassifier(weakBottle, tmBg);
    expect(fused[0].className).toBe('Nền / Vật lạ');
  });

  it('classifies a PET bottle with bright cap/label cue as Nhựa tái chế even when classifier outputs Thủy tinh 80%', () => {
    const primary: DetectedObject = { class: 'bottle', score: 0.72, bbox: [200, 100, 160, 280] };
    const tm = BASE_PREDS({ 'Thủy tinh': 0.8, 'Nhựa tái chế': 0.15, 'Nền / Vật lạ': 0.05 });
    const fused = fuseDetectionsWithClassifier(primary, tm, { bottleMaterialCue: 'pet-plastic' });
    expect(fused[0].className).toBe('Nhựa tái chế');
    expect(fused[0].probability).toBeGreaterThanOrEqual(0.55);
  });

  it('preserves strong Thủy tinh prediction on a genuine glass bottle (99.5% or dark-glass cue)', () => {
    const primary: DetectedObject = { class: 'bottle', score: 0.8, bbox: [200, 100, 160, 280] };
    const tmClearGlass = BASE_PREDS({ 'Thủy tinh': 0.995, 'Nhựa tái chế': 0.003, 'Nền / Vật lạ': 0.002 });
    const fusedClear = fuseDetectionsWithClassifier(primary, tmClearGlass);
    expect(fusedClear[0].className).toBe('Thủy tinh');
    expect(fusedClear[0].probability).toBeGreaterThanOrEqual(0.8);

    const tmDarkGlass = BASE_PREDS({ 'Thủy tinh': 0.72, 'Nhựa tái chế': 0.18, 'Nền / Vật lạ': 0.1 });
    const fusedDark = fuseDetectionsWithClassifier(primary, tmDarkGlass, {
      bottleMaterialCue: 'dark-glass',
    });
    expect(fusedDark[0].className).toBe('Thủy tinh');
    expect(fusedDark[0].probability).toBeGreaterThanOrEqual(0.7);
  });

  it('overcomes background bias when COCO-SSD detects a banana', () => {
    const primary: DetectedObject = { class: 'banana', score: 0.78, bbox: [180, 160, 220, 140] };
    const tm = BASE_PREDS({ 'Nền / Vật lạ': 0.95, 'Rác hữu cơ': 0.05 });
    const fused = fuseDetectionsWithClassifier(primary, tm);
    expect(fused[0].className).toBe('Rác hữu cơ');
    expect(fused[0].probability).toBeGreaterThan(0.8);
  });

  it('returns original predictions unchanged when no primary object is detected', () => {
    const tm = BASE_PREDS({ 'Nền / Vật lạ': 0.99, 'Pin': 0.01 });
    expect(fuseDetectionsWithClassifier(null, tm)).toBe(tm);
  });
});

describe('mapBboxToDisplayRect and getCocoLabelVi', () => {
  it('maps cover-scaled coordinates and mirrors horizontally when front camera is mirrored', () => {
    const unmirrored = mapBboxToDisplayRect([100, 120, 80, 100], 640, 480, 320, 240, false);
    expect(unmirrored).toEqual({ x: 50, y: 60, width: 40, height: 50 });

    const mirrored = mapBboxToDisplayRect([100, 120, 80, 100], 640, 480, 320, 240, true);
    expect(mirrored).toEqual({ x: 230, y: 60, width: 40, height: 50 });
  });

  it('returns Vietnamese labels for common COCO waste items', () => {
    expect(getCocoLabelVi('bottle')).toBe('Chai');
    expect(getCocoLabelVi('banana')).toBe('Chuối / Vỏ chuối');
  });
});

describe('shouldShowDetectionHint', () => {
  it('shows hint when detected COCO object matches the classifier waste category', () => {
    const bottle: DetectedObject = { class: 'bottle', score: 0.66, bbox: [100, 80, 120, 240] };
    expect(shouldShowDetectionHint(bottle, { className: 'Nhựa tái chế', probability: 0.79 })).toBe(true);
  });

  it('hides misleading low-confidence or conflicting hints when classifier is confident', () => {
    const weakMetal: DetectedObject = { class: 'fork', score: 0.31, bbox: [80, 60, 140, 120] };
    expect(shouldShowDetectionHint(weakMetal, { className: 'Giấy & Carton', probability: 0.81 })).toBe(false);

    const misboxedPin: DetectedObject = { class: 'bottle', score: 0.45, bbox: [100, 80, 100, 160] };
    expect(shouldShowDetectionHint(misboxedPin, { className: 'Pin', probability: 0.95 })).toBe(false);
  });
});
