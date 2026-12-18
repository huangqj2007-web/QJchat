import React, { useEffect, useState } from 'react';
import { Download, ImageOff, Loader2, Wand2, ZoomIn } from 'lucide-react';
import {
  fetchAuthenticatedImageAsDataUrl,
  isProtectedBackendImageUrl,
  resolveBackendImageUrl,
} from '../api';
import { useMediaContext } from './MediaContext';

interface AuthImageProps {
  src: string;
  alt?: string;
  className?: string;
  compact?: boolean;
}

export const AuthImage: React.FC<AuthImageProps> = ({
  src,
  alt = '图片',
  className = '',
  compact = false,
}) => {
  const { baseUrl, token, onOpenLightbox, onReferenceImage } = useMediaContext();
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    if (!src) return '';
    if (isProtectedBackendImageUrl(src, baseUrl)) return '';
    return resolveBackendImageUrl(src, baseUrl);
  });
  const [loading, setLoading] = useState<boolean>(() =>
    Boolean(src && isProtectedBackendImageUrl(src, baseUrl)),
  );
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    if (!src) {
      setError(true);
      setLoading(false);
      return;
    }

    if (!isProtectedBackendImageUrl(src, baseUrl)) {
      setResolvedSrc(resolveBackendImageUrl(src, baseUrl));
      setLoading(false);
      setError(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(false);
    void (async () => {
      try {
        const dataUrl = await fetchAuthenticatedImageAsDataUrl(src, baseUrl, token);
        if (!cancelled) {
          setResolvedSrc(dataUrl);
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [src, baseUrl, token]);

  const handleDownload = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!resolvedSrc) return;
    const a = document.createElement('a');
    a.href = resolvedSrc;
    const safeName = (alt || 'qjchat-image').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_').slice(0, 40);
    a.download = `${safeName || 'image'}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (loading) {
    return (
      <div
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#EFECE6] border border-[#E4DFD5] text-xs text-[#6E6961] ${
          compact ? 'w-32 h-32' : 'w-56 h-40 my-2'
        }`}
      >
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>加载图片…</span>
      </div>
    );
  }

  if (error || !resolvedSrc) {
    return (
      <div
        className={`inline-flex flex-col items-center justify-center gap-1 rounded-xl bg-[#F3F0EA] border border-[#E4DFD5] text-xs text-[#6E6961] px-4 py-5 ${
          compact ? 'w-32 h-32' : 'my-2'
        }`}
      >
        <ImageOff className="w-4 h-4 text-[#8E887E]" />
        <span className="text-[11px] truncate max-w-[160px]">{alt || '图片加载失败'}</span>
      </div>
    );
  }

  return (
    <span className={`relative inline-block group/img max-w-full align-top ${compact ? '' : 'my-2.5'}`}>
      <img
        src={resolvedSrc}
        alt={alt}
        onClick={() => onOpenLightbox(resolvedSrc, alt)}
        onError={() => setError(true)}
        className={`block rounded-xl border border-[#E4DFD5] bg-[#FAF8F5] cursor-zoom-in transition-opacity hover:opacity-95 ${
          className || (compact ? 'max-h-48 max-w-[220px] object-cover' : 'max-w-full max-h-[460px] object-contain')
        }`}
      />
      <span
        data-qj-ui="true"
        className="absolute top-2 right-2 flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover/img:opacity-100 transition-opacity"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenLightbox(resolvedSrc, alt);
          }}
          title="放大查看"
          className="p-1.5 rounded-lg bg-[#24221F]/70 hover:bg-[#24221F] text-[#FAF8F5] cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleDownload}
          title="下载原图"
          className="p-1.5 rounded-lg bg-[#24221F]/70 hover:bg-[#24221F] text-[#FAF8F5] cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReferenceImage(resolvedSrc, alt);
          }}
          title="引用此图继续修改"
          className="p-1.5 rounded-lg bg-[#24221F]/70 hover:bg-[#24221F] text-[#FAF8F5] cursor-pointer"
        >
          <Wand2 className="w-3.5 h-3.5" />
        </button>
      </span>
    </span>
  );
};
