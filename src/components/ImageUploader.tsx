import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { ImageUp } from 'lucide-react';
import type { PredictionItem } from '../types/waste';
import { predictFromElement, type LoadedModel } from '../services/tmModel';
import {
  analyzeBottleMaterialCue,
  expandSquareCropRect,
  fuseDetectionsWithClassifier,
  getCocoLabelVi,
  selectPrimaryDetection,
  shouldShowDetectionHint,
  type LoadedObjectDetector,
} from '../services/objectDetector';

const QUICK_SAMPLES = [
  { id: 'plastic', label: 'Chai nhựa', src: 'demo/pet-bottle.jpg' },
  { id: 'paper', label: 'Bìa carton', src: 'demo/cardboard-box-3.jpg' },
  { id: 'glass', label: 'Thủy tinh', src: 'demo/glass-jar.jpg' },
  { id: 'metal', label: 'Vỏ lon', src: 'demo/aluminum-can-2.jpg' },
  { id: 'organic', label: 'Hữu cơ', src: 'demo/organic-fruit.jpg' },
  { id: 'battery', label: 'Pin', src: 'demo/used-battery-3.jpg' },
  { id: 'background', label: 'Nền / Vật lạ', src: 'demo/background-object-2.jpg' },
] as const;

interface ImageUploaderProps {
  loadedModel: LoadedModel;
  objectDetector?: LoadedObjectDetector | null;
  onPredictions: (items: PredictionItem[], source: 'camera' | 'image') => void;
  onScanComplete?: (items: PredictionItem[]) => void;
}

export function ImageUploader({
  loadedModel,
  objectDetector = null,
  onPredictions,
  onScanComplete,
}: ImageUploaderProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const prevModelRef = useRef<LoadedModel>(loadedModel);
  const prevDetectorRef = useRef<LoadedObjectDetector | null>(objectDetector);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [detectedLabel, setDetectedLabel] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const handleSelectedFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFileError('Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WebP).');
      return;
    }
    setFileError(null);
    setDetectedLabel(null);
    const nextUrl = URL.createObjectURL(file);
    setPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return nextUrl;
    });
  };

  const handlePickSample = (sampleSrc: string) => {
    setFileError(null);
    setDetectedLabel(null);
    setPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return sampleSrc;
    });
  };

  const runPredictOnImage = useCallback(
    async (recordHistory: boolean) => {
      const img = imgRef.current;
      if (!img) return;
      try {
        let items: PredictionItem[];
        if (objectDetector && loadedModel.kind === 'tm') {
          const detections = await objectDetector.detect(img, 6, 0.22);
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          const primary = selectPrimaryDetection(detections, w, h);
          if (primary) {
            const cropRect = expandSquareCropRect(primary.bbox, w, h);
            const rawItems = await predictFromElement(loadedModel, img, { cropRect });
            const bottleMaterialCue =
              primary.class.toLowerCase().trim() === 'bottle'
                ? analyzeBottleMaterialCue(img, cropRect)
                : undefined;
            items = fuseDetectionsWithClassifier(primary, rawItems, { bottleMaterialCue });
            const showHint = shouldShowDetectionHint(primary, items[0]);
            setDetectedLabel(
              showHint ? `${getCocoLabelVi(primary.class)} · ${Math.round(primary.score * 100)}%` : null
            );
          } else {
            setDetectedLabel(null);
            items = await predictFromElement(loadedModel, img);
          }
        } else {
          setDetectedLabel(null);
          items = await predictFromElement(loadedModel, img);
        }

        setFileError(null);
        onPredictions(items, 'image');
        if (recordHistory) {
          onScanComplete?.(items);
        }
      } catch (err) {
        console.error('[TachRac] Image prediction error:', err);
        setFileError('Không thể phân tích ảnh này. Vui lòng thử ảnh khác hoặc tải lại trang.');
      }
    },
    [loadedModel, objectDetector, onPredictions, onScanComplete]
  );

  useEffect(() => {
    const prevModel = prevModelRef.current;
    const prevDetector = prevDetectorRef.current;
    prevModelRef.current = loadedModel;
    prevDetectorRef.current = objectDetector;

    const modelReady = prevModel !== loadedModel && loadedModel.kind === 'tm';
    const detectorReady = prevDetector !== objectDetector && objectDetector !== null;

    if (
      (modelReady || detectorReady) &&
      previewUrl &&
      imgRef.current?.complete &&
      imgRef.current.naturalWidth > 0
    ) {
      void runPredictOnImage(false);
    }
  }, [loadedModel, objectDetector, previewUrl, runPredictOnImage]);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleSelectedFile(e.dataTransfer.files?.[0]);
  };

  return (
    <div className="stack-3">
      <div
        className={`tr-dropzone ${isDragging ? 'is-drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
      >
        <label className="tr-label" htmlFor="waste-image-input">
          Kéo thả ảnh hoặc chọn từ thiết bị
        </label>
        <input
          id="waste-image-input"
          className="tr-file-input"
          type="file"
          accept="image/*"
          onChange={(e) => handleSelectedFile(e.target.files?.[0])}
        />
        <div className="btn-row">
          <label htmlFor="waste-image-input" className="btn btn--primary">
            <ImageUp size={16} aria-hidden="true" />
            Chọn ảnh
          </label>
        </div>
      </div>

      <div className="tr-sample-strip">
        <span className="t-label muted">Thử nhanh ảnh mẫu ({QUICK_SAMPLES.length} nhóm):</span>
        <div className="tr-labels-row" role="group" aria-label="Chọn ảnh mẫu">
          {QUICK_SAMPLES.map((sample) => {
            const active = previewUrl === sample.src;
            return (
              <button
                key={sample.id}
                type="button"
                aria-pressed={active}
                className={`tr-sample-btn ${active ? 'is-selected' : ''}`}
                onClick={() => handlePickSample(sample.src)}
              >
                <img
                  className="tr-chip-thumb"
                  src={sample.src}
                  alt=""
                  width={20}
                  height={20}
                  loading="lazy"
                  decoding="async"
                />
                <span>{sample.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {fileError ? (
        <div className="tr-error" role="alert">
          {fileError}
        </div>
      ) : null}

      {previewUrl ? (
        <div className="tr-video-wrap">
          <img
            ref={imgRef}
            className="tr-preview-img"
            src={previewUrl}
            alt="Ảnh rác cần phân loại"
            onLoad={() => void runPredictOnImage(true)}
          />
          {detectedLabel ? (
            <span className="tr-scan-hint">Đã khoanh vùng: {detectedLabel}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
