import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, RotateCcw, Trash2, Upload, X, ZoomIn, ZoomOut } from 'lucide-react';
import { BackgroundImageAsset, DISPLAY_HEIGHT, DISPLAY_WIDTH } from '../shared/types';
import { computeCrc32, formatCrc32Hex } from '../shared/imageEncoding';

interface BackgroundImageModalProps {
  isOpen: boolean;
  pageName: string;
  currentImage: BackgroundImageAsset | null;
  onClose: () => void;
  onApply: (asset: BackgroundImageAsset | null, applyToAllPages: boolean) => void;
}

export const BackgroundImageModal: React.FC<BackgroundImageModalProps> = ({
  isOpen,
  pageName,
  currentImage,
  onClose,
  onApply,
}) => {
  const [sourceDataUrl, setSourceDataUrl] = useState<string | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [scale, setScale] = useState<number>(1);
  const [offsetX, setOffsetX] = useState<number>(0);
  const [offsetY, setOffsetY] = useState<number>(0);
  const [applyToAllPages, setApplyToAllPages] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setApplyToAllPages(false);
    if (currentImage?.dataUrl) {
      setSourceDataUrl(currentImage.dataUrl);
      setScale(1);
      setOffsetX(0);
      setOffsetY(0);
    } else {
      setSourceDataUrl(null);
      setLoadedImg(null);
      setScale(1);
      setOffsetX(0);
      setOffsetY(0);
    }
  }, [isOpen, currentImage]);

  useEffect(() => {
    if (!sourceDataUrl) {
      setLoadedImg(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      setLoadedImg(img);
      setError(null);
    };
    img.onerror = () => {
      setError('이미지 파일을 읽을 수 없습니다. PNG, JPG, WebP 파일을 선택해 주세요.');
      setLoadedImg(null);
    };
    img.src = sourceDataUrl;
  }, [sourceDataUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);

    if (loadedImg) {
      // Cover-fit image to 360x360 first, then apply user zoom & pan
      const baseScale = Math.max(DISPLAY_WIDTH / loadedImg.width, DISPLAY_HEIGHT / loadedImg.height);
      const drawW = loadedImg.width * baseScale * scale;
      const drawH = loadedImg.height * baseScale * scale;
      const drawX = (DISPLAY_WIDTH - drawW) / 2 + offsetX;
      const drawY = (DISPLAY_HEIGHT - drawH) / 2 + offsetY;
      ctx.drawImage(loadedImg, drawX, drawY, drawW, drawH);
    }

    // Dim outside circular display area to show exact round crop preview
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.beginPath();
    ctx.rect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
    ctx.arc(DISPLAY_WIDTH / 2, DISPLAY_HEIGHT / 2, DISPLAY_WIDTH / 2 - 1, 0, Math.PI * 2, true);
    ctx.fill('evenodd');

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(DISPLAY_WIDTH / 2, DISPLAY_HEIGHT / 2, DISPLAY_WIDTH / 2 - 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }, [loadedImg, scale, offsetX, offsetY]);

  if (!isOpen) return null;

  const handleFileChange = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('이미지 파일(PNG, JPG, WebP)만 불러올 수 있습니다.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourceDataUrl(reader.result);
        setScale(1);
        setOffsetX(0);
        setOffsetY(0);
        setError(null);
      }
    };
    reader.onerror = () => setError('파일 읽기에 실패했습니다.');
    reader.readAsDataURL(file);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!loadedImg) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offsetX,
      origY: offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffsetX(Math.round(dragRef.current.origX + dx));
    setOffsetY(Math.round(dragRef.current.origY + dy));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleConfirmApply = () => {
    if (!loadedImg) {
      onApply(null, applyToAllPages);
      onClose();
      return;
    }

    // Render clean unmasked 360x360 cropped output
    const outCanvas = document.createElement('canvas');
    outCanvas.width = DISPLAY_WIDTH;
    outCanvas.height = DISPLAY_HEIGHT;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
    const baseScale = Math.max(DISPLAY_WIDTH / loadedImg.width, DISPLAY_HEIGHT / loadedImg.height);
    const drawW = loadedImg.width * baseScale * scale;
    const drawH = loadedImg.height * baseScale * scale;
    const drawX = (DISPLAY_WIDTH - drawW) / 2 + offsetX;
    const drawY = (DISPLAY_HEIGHT - drawH) / 2 + offsetY;
    ctx.drawImage(loadedImg, drawX, drawY, drawW, drawH);

    // Compact WebP or PNG dataUrl for config storage & export
    let dataUrl = outCanvas.toDataURL('image/webp', 0.9);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = outCanvas.toDataURL('image/png');
    }

    const bytes = new TextEncoder().encode(dataUrl);
    const imageId = `bg-${formatCrc32Hex(computeCrc32(bytes))}`;

    onApply(
      {
        imageId,
        dataUrl,
        fit: { scale, offsetX, offsetY },
      },
      applyToAllPages
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              원형 디스플레이 배경 그림 설정 — {pageName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-col items-center gap-3">
            <canvas
              ref={canvasRef}
              width={DISPLAY_WIDTH}
              height={DISPLAY_HEIGHT}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="w-[260px] h-[260px] rounded-lg border border-slate-300 cursor-grab active:cursor-grabbing touch-none shadow-inner"
            />
            <p className="text-xs text-slate-500">
              파란 원 안쪽 영역이 실제 360×360 원형 디스플레이에 표시됩니다. 드래그하여 위치를 맞추세요.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5" />
              <span>그림 파일 선택 (PNG/JPG/WebP)</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0])}
              />
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setScale(1);
                  setOffsetX(0);
                  setOffsetY(0);
                }}
                disabled={!loadedImg}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>위치 초기화</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceDataUrl(null);
                  setLoadedImg(null);
                }}
                disabled={!sourceDataUrl}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 disabled:opacity-40 rounded-md"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>그림 제거</span>
              </button>
            </div>
          </div>

          {loadedImg && (
            <div className="space-y-1.5 bg-slate-50 p-3 rounded-lg border border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <ZoomOut className="w-3.5 h-3.5" /> 확대/축소
                </span>
                <span className="font-mono">{Math.round(scale * 100)}%</span>
                <ZoomIn className="w-3.5 h-3.5" />
              </div>
              <input
                type="range"
                min={0.5}
                max={3.0}
                step={0.05}
                value={scale}
                onChange={(e) => setScale(parseFloat(e.target.value))}
                className="w-full accent-blue-600"
              />
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={applyToAllPages}
              onChange={(e) => setApplyToAllPages(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>이 프로필의 모든 페이지(1·2·3페이지)에 동일한 배경 그림 적용</span>
          </label>

          {error && (
            <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={handleConfirmApply}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700"
          >
            배경 적용
          </button>
        </div>
      </div>
    </div>
  );
};
