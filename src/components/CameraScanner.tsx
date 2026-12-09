import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Aperture, Camera, CameraOff, RefreshCw } from 'lucide-react';
import type { PredictionItem } from '../types/waste';
import {
  createPredictionSmoother,
  predictFromElement,
  type LoadedModel,
} from '../services/tmModel';
import {
  analyzeBottleMaterialCue,
  expandSquareCropRect,
  fuseDetectionsWithClassifier,
  getCocoLabelVi,
  mapBboxToDisplayRect,
  selectPrimaryDetection,
  shouldShowDetectionHint,
  type DetectedObject,
  type LoadedObjectDetector,
} from '../services/objectDetector';

interface CameraScannerProps {
  loadedModel: LoadedModel;
  objectDetector?: LoadedObjectDetector | null;
  detectorStatus?: 'loading' | 'ready' | 'unavailable';
  onPredictions: (items: PredictionItem[], source: 'camera' | 'image') => void;
  onScanComplete?: (items: PredictionItem[]) => void;
  onStreamStateChange?: (active: boolean) => void;
}

const DESKTOP_PREDICT_INTERVAL_MS = 240;
const MOBILE_PREDICT_INTERVAL_MS = 320;
const DETECTION_HOLD_MS = 650;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

export function CameraScanner({
  loadedModel,
  objectDetector = null,
  detectorStatus,
  onPredictions,
  onScanComplete,
  onStreamStateChange,
}: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const smootherRef = useRef(createPredictionSmoother(0.35));
  const lastDetectionRef = useRef<{ detection: DetectedObject; timestamp: number } | null>(null);

  const [isActive, setIsActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isMirrored, setIsMirrored] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [predictError, setPredictError] = useState<string | null>(null);
  const [captureFlash, setCaptureFlash] = useState(false);
  const [detectedSummary, setDetectedSummary] = useState<string | null>(null);

  const drawOverlay = useCallback(
    (
      primary: DetectedObject | null,
      topPrediction: PredictionItem | undefined,
      video: HTMLVideoElement | null,
      mirrored: boolean
    ) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const displayW = canvas.clientWidth;
      const displayH = canvas.clientHeight;
      if (displayW <= 0 || displayH <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(displayW * dpr);
      const targetH = Math.round(displayH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, displayW, displayH);

      if (!primary || !video || video.videoWidth <= 0 || video.videoHeight <= 0) {
        ctx.restore();
        return;
      }

      const rect = mapBboxToDisplayRect(
        primary.bbox,
        video.videoWidth,
        video.videoHeight,
        displayW,
        displayH,
        mirrored
      );

      const x = Math.max(4, Math.min(displayW - 24, rect.x));
      const y = Math.max(4, Math.min(displayH - 24, rect.y));
      const w = Math.max(20, Math.min(displayW - x - 4, rect.width));
      const h = Math.max(20, Math.min(displayH - y - 4, rect.height));

      const radius = 10;
      ctx.strokeStyle = '#dafa9c';
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, x, y, w, h, radius);
      ctx.stroke();

      ctx.fillStyle = 'rgba(218, 250, 156, 0.08)';
      ctx.fill();

      const objLabel = getCocoLabelVi(primary.class);
      const labelText = topPrediction
        ? `${objLabel} · ${topPrediction.className} (${Math.round(topPrediction.probability * 100)}%)`
        : `${objLabel} (${Math.round(primary.score * 100)}%)`;

      ctx.font = '600 12px "Manrope", system-ui, sans-serif';
      const padX = 8;
      const pillH = 22;
      const textW = ctx.measureText(labelText).width;
      const pillW = Math.min(displayW - 16, textW + padX * 2);
      const pillX = Math.max(8, Math.min(displayW - pillW - 8, x));
      const pillY = y >= pillH + 10 ? y - pillH - 6 : y + 6;

      ctx.fillStyle = 'rgba(15, 15, 15, 0.88)';
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 11);
      ctx.fill();

      ctx.strokeStyle = 'rgba(218, 250, 156, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, pillX + padX, pillY + pillH / 2, pillW - padX * 2);

      ctx.restore();
    },
    []
  );

  const analyzeVideoFrame = useCallback(
    async (video: HTMLVideoElement): Promise<{ items: PredictionItem[]; summary: string | null }> => {
      if (objectDetector && loadedModel.kind === 'tm') {
        const detections = await objectDetector.detect(video, 6, 0.22);
        const now = performance.now();
        let primary = selectPrimaryDetection(detections, video.videoWidth, video.videoHeight);

        if (primary) {
          lastDetectionRef.current = { detection: primary, timestamp: now };
        } else if (
          lastDetectionRef.current &&
          now - lastDetectionRef.current.timestamp <= DETECTION_HOLD_MS
        ) {
          primary = lastDetectionRef.current.detection;
        } else {
          lastDetectionRef.current = null;
        }

        if (primary) {
          const cropRect = expandSquareCropRect(
            primary.bbox,
            video.videoWidth,
            video.videoHeight
          );
          const rawItems = await predictFromElement(loadedModel, video, { cropRect });
          const bottleMaterialCue =
            primary.class.toLowerCase().trim() === 'bottle'
              ? analyzeBottleMaterialCue(video, cropRect)
              : undefined;
          const items = fuseDetectionsWithClassifier(primary, rawItems, { bottleMaterialCue });
          const showHint = shouldShowDetectionHint(primary, items[0]);
          const summary = showHint
            ? `${getCocoLabelVi(primary.class)} · ${Math.round(primary.score * 100)}%`
            : null;
          drawOverlay(showHint ? primary : null, items[0], video, isMirrored);
          return { items, summary };
        }
      }

      drawOverlay(null, undefined, video, isMirrored);
      const items = await predictFromElement(loadedModel, video, { flipped: isMirrored });
      return { items, summary: null };
    },
    [drawOverlay, isMirrored, loadedModel, objectDetector]
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (flashTimerRef.current !== null) {
      clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    inFlightRef.current = false;
    lastDetectionRef.current = null;
    smootherRef.current.reset();
    drawOverlay(null, undefined, null, false);
    setDetectedSummary(null);
    setCaptureFlash(false);
    setPredictError(null);
    setIsActive(false);
    onStreamStateChange?.(false);
  }, [drawOverlay, onStreamStateChange]);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopCamera();
      setCameraError(null);
      setPredictError(null);
      setDetectedSummary(null);
      lastDetectionRef.current = null;
      smootherRef.current.reset();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Trình duyệt hiện tại không hỗ trợ truy cập camera. Hãy chuyển sang tab Tải ảnh.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        streamRef.current = stream;

        const actualFacing = stream.getVideoTracks()[0]?.getSettings?.().facingMode;
        setIsMirrored(actualFacing === 'user' || (actualFacing === undefined && mode === 'user'));

        setIsActive(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        onStreamStateChange?.(true);
      } catch (err) {
        stopCamera();
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError('Bạn chưa cấp quyền camera cho trang web. Hãy bật quyền camera hoặc dùng tab Tải ảnh.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('Không tìm thấy thiết bị camera trên máy này.');
        } else {
          setCameraError('Không thể khởi động camera. Hãy kiểm tra thiết bị hoặc dùng tab Tải ảnh.');
        }
      }
    },
    [onStreamStateChange, stopCamera]
  );

  useEffect(() => {
    if (!isActive) return;

    smootherRef.current.reset();
    let cancelled = false;
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const intervalMs = isCoarsePointer ? MOBILE_PREDICT_INTERVAL_MS : DESKTOP_PREDICT_INTERVAL_MS;

    const tick = (now: number) => {
      if (cancelled) return;
      const video = videoRef.current;
      if (
        video &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.videoHeight > 0 &&
        !inFlightRef.current &&
        now - lastTickRef.current >= intervalMs
      ) {
        lastTickRef.current = now;
        inFlightRef.current = true;
        void analyzeVideoFrame(video)
          .then(({ items, summary }) => {
            if (cancelled) return;
            setPredictError(null);
            setDetectedSummary(summary);
            const smoothed = smootherRef.current.update(items);
            onPredictions(smoothed, 'camera');
          })
          .catch((err) => {
            console.error('[TachRac] Webcam prediction error:', err);
            if (!cancelled) {
              setPredictError(
                'Không thể phân tích khung hình webcam. Hãy kiểm tra WebGL hoặc thử tải lại trang.'
              );
            }
          })
          .finally(() => {
            inFlightRef.current = false;
          });
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [analyzeVideoFrame, isActive, onPredictions]);

  useEffect(() => stopCamera, [stopCamera]);

  const handleToggleFacing = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (isActive) {
      void startCamera(next);
    }
  };

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return;
    }
    if (inFlightRef.current) return;

    if (flashTimerRef.current !== null) {
      clearTimeout(flashTimerRef.current);
    }
    setCaptureFlash(true);
    flashTimerRef.current = setTimeout(() => {
      setCaptureFlash(false);
      flashTimerRef.current = null;
    }, 280);

    inFlightRef.current = true;
    try {
      const { items, summary } = await analyzeVideoFrame(video);
      setPredictError(null);
      setDetectedSummary(summary);
      smootherRef.current.reset();
      smootherRef.current.update(items);
      onPredictions(items, 'camera');
      onScanComplete?.(items);
    } catch (err) {
      console.error('[TachRac] Webcam capture prediction error:', err);
      setPredictError(
        'Không thể phân tích khung hình webcam. Hãy kiểm tra WebGL hoặc thử tải lại trang.'
      );
    } finally {
      inFlightRef.current = false;
    }
  };

  const scanHintText = detectedSummary
    ? `Đã khoanh vùng: ${detectedSummary}`
    : detectorStatus === 'ready'
      ? 'Đưa 1 món rác vào khung hình để tự khoanh vùng'
      : 'Đặt 1 món rác vào khung vuông';

  return (
    <div className="stack-3">
      <div className={`tr-video-wrap ${isActive ? 'is-scanning' : ''}`}>
        <video
          ref={videoRef}
          muted
          playsInline
          className={isMirrored ? 'is-mirrored' : undefined}
        />
        <canvas ref={overlayCanvasRef} className="tr-detect-overlay" aria-hidden="true" />
        {isActive ? (
          <>
            <div
              className={`tr-scan-reticle ${detectedSummary ? 'is-locked' : ''} ${captureFlash ? 'is-flash' : ''}`}
              aria-hidden="true"
            >
              <div className="tr-scan-beam" />
            </div>
            <span className="tr-scan-badge">
              <span className="tr-live-dot" aria-hidden="true" />
              {detectedSummary ? 'Đã bắt vật thể' : 'Đang quét trực tiếp'}
            </span>
            <span className="tr-scan-hint">{scanHintText}</span>
          </>
        ) : (
          <div className="tr-empty-box">
            <Camera size={26} aria-hidden="true" />
            <p className="t-small">Nhấn Bật webcam để quét trực tiếp.</p>
          </div>
        )}
      </div>

      {isActive && loadedModel.kind === 'demo' ? (
        <div className="tr-warn" role="status">
          <AlertTriangle size={16} className="tr-inline-icon" aria-hidden="true" />
          Đang chạy chế độ Demo dự phòng — kết quả webcam hiện chưa phải từ AI thật.
        </div>
      ) : null}

      {cameraError ? (
        <div className="tr-error" role="alert">
          {cameraError}
        </div>
      ) : null}

      {predictError ? (
        <div className="tr-error" role="alert">
          {predictError}
        </div>
      ) : null}

      <div className="btn-row">
        {!isActive ? (
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void startCamera(facingMode)}
          >
            <Camera size={16} aria-hidden="true" />
            Bật webcam
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void handleCaptureFrame()}
            >
              <Aperture size={16} aria-hidden="true" />
              Chụp &amp; lưu
            </button>
            <button type="button" className="btn btn--secondary" onClick={stopCamera}>
              <CameraOff size={16} aria-hidden="true" />
              Tắt webcam
            </button>
          </>
        )}

        <button
          type="button"
          className="btn btn--secondary"
          onClick={handleToggleFacing}
        >
          <RefreshCw size={16} aria-hidden="true" />
          Đổi camera ({facingMode === 'environment' ? 'Sau' : 'Trước'})
        </button>
      </div>
    </div>
  );
}
