import React, { useEffect, useState } from 'react';
import { Download, Minus, Plus, RotateCcw, Wand2, X } from 'lucide-react';

interface ImageLightboxModalProps {
  image: { src: string; alt?: string } | null;
  onClose: () => void;
  onReferenceImage: (src: string, alt?: string) => void;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  image,
  onClose,
  onReferenceImage,
}) => {
  const [scale, setScale] = useState(1);

  useEffect(() => {
    setScale(1);
    if (!image) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === '+' || e.key === '=') setScale((s) => Math.min(3, +(s + 0.25).toFixed(2)));
      if (e.key === '-') setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)));
      if (e.key === '0') setScale(1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [image, onClose]);

  if (!image) return null;

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = image.src;
    const safeName = (image.alt || 'qjchat-image').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_').slice(0, 40);
    a.download = `${safeName || 'image'}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="图片预览灯箱"
      className="fixed inset-0 z-[70] bg-[#24221F]/82 backdrop-blur-[2px] flex flex-col"
      onClick={onClose}
    >
      {/* Top toolbar */}
      <div
        className="flex items-center justify-between gap-2 px-3 sm:px-5 py-3 text-[#FAF8F5] shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="inline-flex items-center gap-1 bg-[#2D2A26]/90 border border-[#FAF8F5]/15 rounded-full px-2 py-1 text-xs">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)))}
            aria-label="缩小"
            className="p-1 rounded-full hover:bg-[#FAF8F5]/15 cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setScale(1)}
            title="重置缩放"
            className="px-2 tabular-nums hover:bg-[#FAF8F5]/15 rounded-full cursor-pointer"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(3, +(s + 0.25).toFixed(2)))}
            aria-label="放大"
            className="p-1 rounded-full hover:bg-[#FAF8F5]/15 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          {scale !== 1 && (
            <button
              type="button"
              onClick={() => setScale(1)}
              aria-label="恢复原始大小"
              className="p-1 rounded-full hover:bg-[#FAF8F5]/15 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              onReferenceImage(image.src, image.alt);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FAF8F5] text-[#24221F] hover:bg-[#EFECE6] text-xs font-medium cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">引用此图继续修改</span>
            <span className="sm:hidden">引用</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#2D2A26]/90 border border-[#FAF8F5]/15 hover:bg-[#FAF8F5]/20 text-xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">下载原图</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭灯箱"
            className="p-2 rounded-full bg-[#2D2A26]/90 border border-[#FAF8F5]/15 hover:bg-[#FAF8F5]/20 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Image stage */}
      <div
        className="flex-1 overflow-auto flex items-center justify-center p-4"
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.15 : -0.15;
          setScale((s) => Math.min(3, Math.max(0.5, +(s + delta).toFixed(2))));
        }}
      >
        <img
          src={image.src}
          alt={image.alt || '预览图片'}
          onClick={(e) => e.stopPropagation()}
          style={{ transform: `scale(${scale})`, transformOrigin: 'center center' }}
          className="max-w-[90vw] max-h-[80vh] rounded-xl object-contain transition-transform duration-100 select-none"
        />
      </div>
    </div>
  );
};
