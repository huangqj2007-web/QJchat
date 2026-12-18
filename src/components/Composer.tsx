import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FileText,
  Folder,
  ImagePlus,
  Loader2,
  Mic,
  Paperclip,
  Plus,
  Quote,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import { transcribeAudio, type FileAttachment, type ImageAttachment } from '../api';
import { formatTokenCount } from '../utils/format';
import { isWebSpeechSupported } from '../utils/speech';
import type { ToolDefinition } from '../utils/tools';
import { ToolIcon } from './ToolIcon';

export interface ContextEstimate {
  totalTokens: number;
  historyTokens: number;
  systemTokens: number;
  fileTokens: number;
  totalChars: number;
}

interface ComposerProps {
  value: string;
  images: ImageAttachment[];
  files: FileAttachment[];
  isStreaming: boolean;
  disabledSendReason?: string | null;
  tools: ToolDefinition[];
  activeToolIds: string[];
  onToggleTool: (toolId: string) => void;
  onOpenToolsManager: () => void;
  contextEstimate?: ContextEstimate | null;
  showScrollToBottom?: boolean;
  onScrollToBottom?: () => void;
  quotedText?: string | null;
  onClearQuote?: () => void;
  baseUrl?: string;
  token?: string;
  onNotify?: (msg: string) => void;
  projectContext?: { name: string; resourceCount: number; hasInstructions: boolean } | null;
  onOpenProjectHome?: () => void;
  placeholder?: string;
  onChange: (val: string) => void;
  onSend: () => void;
  onStop: () => void;
  onEditLastUserMessage?: () => void;
  onAddImages: (files: File[]) => void;
  onRemoveImage: (id: string) => void;
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (localId: string) => void;
  onToggleFileReadMode?: (localId: string) => void;
  onPreviewFile: (file: FileAttachment) => void;
}

export const Composer: React.FC<ComposerProps> = ({
  value,
  images,
  files,
  isStreaming,
  disabledSendReason,
  tools,
  activeToolIds,
  onToggleTool,
  onOpenToolsManager,
  contextEstimate,
  showScrollToBottom = false,
  onScrollToBottom,
  quotedText,
  onClearQuote,
  baseUrl = '',
  token = '',
  onNotify,
  projectContext,
  onOpenProjectHome,
  placeholder,
  onChange,
  onSend,
  onStop,
  onEditLastUserMessage,
  onAddImages,
  onRemoveImage,
  onAddFiles,
  onRemoveFile,
  onToggleFileReadMode,
  onPreviewFile,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // STT voice input state (Web Speech API -> Open WebUI /api/v1/audio/transcriptions fallback)
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleToggleVoice = async () => {
    if (recording) {
      setRecording(false);
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    // 1. Prefer native Web Speech API
    if (isWebSpeechSupported()) {
      try {
        const w = window as unknown as {
          SpeechRecognition?: new () => {
            lang: string;
            continuous: boolean;
            interimResults: boolean;
            onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
            onerror: ((ev: { error?: string }) => void) | null;
            onend: (() => void) | null;
            start: () => void;
            stop: () => void;
          };
          webkitSpeechRecognition?: new () => {
            lang: string;
            continuous: boolean;
            interimResults: boolean;
            onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
            onerror: ((ev: { error?: string }) => void) | null;
            onend: (() => void) | null;
            start: () => void;
            stop: () => void;
          };
        };
        const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
        if (Ctor) {
          const rec = new Ctor();
          rec.lang = 'zh-CN';
          rec.continuous = true;
          rec.interimResults = false;
          rec.onresult = (ev) => {
            let chunk = '';
            for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
              if (ev.results[i].isFinal) {
                chunk += ev.results[i][0].transcript;
              }
            }
            if (chunk.trim()) {
              const cur = valueRef.current;
              onChange(cur ? `${cur}${cur.endsWith(' ') ? '' : ' '}${chunk.trim()}` : chunk.trim());
            }
          };
          rec.onerror = (ev) => {
            setRecording(false);
            if (ev.error === 'not-allowed') {
              onNotify?.('麦克风权限被拒绝，请在浏览器地址栏允许麦克风访问');
            } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
              onNotify?.(`语音识别异常：${ev.error || '请稍后重试'}`);
            }
          };
          rec.onend = () => {
            setRecording(false);
            recognitionRef.current = null;
          };
          recognitionRef.current = rec;
          rec.start();
          setRecording(true);
          return;
        }
      } catch {
        // Fall through to MediaRecorder backend transcription
      }
    }

    // 2. Fallback: MediaRecorder -> POST /api/v1/audio/transcriptions
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size === 0) return;
          setTranscribing(true);
          try {
            const text = await transcribeAudio(baseUrl, token, blob);
            if (text) {
              const cur = valueRef.current;
              onChange(cur ? `${cur} ${text}` : text);
            } else {
              onNotify?.('未识别到有效语音内容');
            }
          } catch (err) {
            onNotify?.(
              err instanceof Error
                ? `音频转写失败（请确认后端已配置 STT）：${err.message}`
                : '当前环境不支持语音转写',
            );
          } finally {
            setTranscribing(false);
          }
        };
        mediaRecorderRef.current = recorder;
        recorder.start();
        setRecording(true);
        return;
      } catch {
        onNotify?.('无法访问麦克风或当前浏览器环境不支持语音输入');
        return;
      }
    }

    onNotify?.('当前浏览器环境不支持原生语音输入，请在 Chrome/Edge 等现代浏览器中使用');
  };

  // Auto-grow textarea height smoothly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const hasUnreadyFiles = files.some((f) => f.status === 'uploading' || f.status === 'processing');
  const hasFailedFiles = files.some((f) => f.status === 'failed');
  const emptyTextFiles = files.filter((f) => f.status === 'ready' && f.isEmptyText);
  const largeFullModeFiles = files.filter(
    (f) => f.status === 'ready' && f.readMode === 'full' && (f.extractedText?.length || 0) >= 30_000,
  );

  const visibleTools = tools.filter((t) => t.visible);
  const activeTools = tools.filter((t) => activeToolIds.includes(t.id));
  const isImageGenActive = activeTools.some((t) => t.kind === 'builtin-image');

  const canSend =
    !isStreaming &&
    !hasUnreadyFiles &&
    !hasFailedFiles &&
    !disabledSendReason &&
    (value.trim().length > 0 || images.length > 0 || files.some((f) => f.status === 'ready'));

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSend) {
        onSend();
      }
      return;
    }
    if (e.key === 'ArrowUp' && !value.trim() && !isStreaming && onEditLastUserMessage) {
      e.preventDefault();
      onEditLastUserMessage();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedImages: File[] = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) pastedImages.push(f);
      }
    }
    if (pastedImages.length > 0) {
      e.preventDefault();
      onAddImages(pastedImages);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dropped = Array.from(e.dataTransfer?.files || []);
    if (dropped.length === 0) return;
    const imgs = dropped.filter((f) => f.type.startsWith('image/'));
    const docs = dropped.filter((f) => !f.type.startsWith('image/'));
    if (imgs.length > 0) onAddImages(imgs);
    if (docs.length > 0) onAddFiles(docs);
  };

  return (
    <div
      className="relative w-full max-w-3xl mx-auto px-3 sm:px-4 pb-3 sm:pb-5 pt-2 shrink-0"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      {/* Floating "Scroll to bottom" button */}
      {showScrollToBottom && onScrollToBottom && (
        <button
          type="button"
          onClick={onScrollToBottom}
          aria-label="回到底部"
          title="回到底部"
          className="absolute -top-11 right-4 sm:right-5 z-20 w-9 h-9 rounded-full bg-[#FFFFFF] border border-[#E6E1D8] shadow-[0_4px_16px_rgba(36,34,31,0.1)] text-[#24221F] hover:bg-[#F2EFE9] flex items-center justify-center transition-all cursor-pointer"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      )}

      {/* Active context pills (Project Context + Active Tools) */}
      {(projectContext || activeTools.length > 0) && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
          {projectContext && (
            <button
              type="button"
              onClick={onOpenProjectHome}
              title={`当前归属项目：${projectContext.name}`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F2EFE9] border border-[#E6E1D8] text-[11px] text-[#6E6961] max-w-full ${
                onOpenProjectHome ? 'hover:text-[#24221F] hover:border-[#CFC8BC] cursor-pointer' : ''
              }`}
            >
              <Folder className="w-3 h-3 shrink-0 text-[#2D2A26]" />
              <span className="truncate">
                项目上下文已生效 · {projectContext.resourceCount} 份资料
                {projectContext.hasInstructions ? ' · 含指令' : ''}
              </span>
            </button>
          )}
          {activeTools.map((tool) => {
            const isImg = tool.kind === 'builtin-image';
            return (
              <span
                key={tool.id}
                className={`inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full border text-[11px] font-medium ${
                  isImg
                    ? 'bg-[#2D2A26] border-[#2D2A26] text-[#FAF8F5]'
                    : 'bg-[#FFFFFF] border-[#D8D2C7] text-[#24221F]'
                }`}
              >
                <ToolIcon
                  icon={tool.icon}
                  className={`w-3 h-3 shrink-0 ${isImg ? 'text-[#FAF8F5]' : 'text-[#2D2A26]'}`}
                />
                <span>{tool.name}</span>
                <button
                  type="button"
                  onClick={() => onToggleTool(tool.id)}
                  aria-label={`关闭${tool.name}`}
                  className={`p-0.5 rounded-full cursor-pointer ${
                    isImg
                      ? 'text-[#D8D2C7] hover:text-white'
                      : 'text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6]'
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {largeFullModeFiles.length > 0 && (
        <div className="mb-2 px-3.5 py-2 rounded-xl bg-[#B07D2B]/10 border border-[#B07D2B]/25 text-xs text-[#8A5F1B] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#B07D2B] shrink-0 mt-0.5" />
          <span className="leading-relaxed">
            提示：{largeFullModeFiles.map((f) => f.name).join('、')} 提取字数较多，开启「全文直读」可能占用较多上下文；如非精读建议切回「检索」。
          </span>
        </div>
      )}

      {/* Prominent warnings for file upload guard */}
      {emptyTextFiles.length > 0 && (
        <div className="mb-2 px-3.5 py-2 rounded-xl bg-[#B07D2B]/10 border border-[#B07D2B]/30 text-xs text-[#8A5F1B] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#B07D2B] shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <span className="font-medium text-[#24221F]">
              警告：{emptyTextFiles.map((f) => f.name).join('、')} 提取出的文本为空
            </span>
            （可能是纯图片扫描件或未启用 OCR）。点击文件芯片可查看详情。
          </div>
        </div>
      )}

      {(hasUnreadyFiles || hasFailedFiles) && (
        <div
          className={`mb-2 px-3.5 py-2 rounded-xl border text-xs flex items-center gap-2 ${
            hasFailedFiles
              ? 'bg-[#C44536]/8 border-[#C44536]/25 text-[#C44536]'
              : 'bg-[#B07D2B]/10 border-[#B07D2B]/25 text-[#8A5F1B]'
          }`}
        >
          {hasFailedFiles ? (
            <>
              <XCircle className="w-4 h-4 shrink-0" />
              <span>存在解析失败的文件，请先移除失败附件后再发送。</span>
            </>
          ) : (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#B07D2B]" />
              <span>文件正在上传或解析中，待状态变为「已就绪」后即可发送。</span>
            </>
          )}
        </div>
      )}

      {/* Compact Quote Reply bar */}
      {quotedText && (
        <div className="mb-2 px-3 py-2 rounded-xl bg-[#F4F1EB] border border-[#E6E0D6] flex items-start justify-between gap-2 text-xs">
          <div className="flex items-start gap-2 min-w-0">
            <Quote className="w-3.5 h-3.5 text-[#6E6961] shrink-0 mt-0.5" />
            <p className="text-[#6E6961] leading-snug line-clamp-2 break-words">{quotedText}</p>
          </div>
          {onClearQuote && (
            <button
              type="button"
              onClick={onClearQuote}
              aria-label="取消引用"
              className="p-0.5 rounded text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6] shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Floating pill composer */}
      <div className="bg-[#FFFFFF] border border-[#E6E1D8] rounded-[24px] shadow-[0_6px_26px_rgba(36,34,31,0.05)] focus-within:border-[#CFC8BC] transition-colors">
        {/* Attachment previews (images + files) */}
        {(images.length > 0 || files.length > 0) && (
          <div className="px-3.5 pt-3 pb-1 flex flex-wrap gap-2">
            {/* Image thumbnails */}
            {images.map((img) => (
              <div
                key={img.id}
                className="relative group w-16 h-16 rounded-xl overflow-hidden border border-[#E6E1D8] bg-[#FAF8F5] shrink-0"
              >
                <img src={img.dataUrl} alt={img.name} className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => onRemoveImage(img.id)}
                  aria-label={`移除图片 ${img.name}`}
                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#24221F]/75 text-white flex items-center justify-center hover:bg-[#24221F] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            {/* Document chips with explicit state machine */}
            {files.map((file) => {
              const isUploading = file.status === 'uploading';
              const isProcessing = file.status === 'processing';
              const isReady = file.status === 'ready';
              const isFailed = file.status === 'failed';

              const statusText = isUploading
                ? '上传中'
                : isProcessing
                  ? '解析中'
                  : isFailed
                    ? '解析失败'
                    : file.isEmptyText
                      ? '已就绪 · 文本为空'
                      : '已就绪';

              const statusColorClass = isFailed
                ? 'text-[#C44536]'
                : isUploading || isProcessing || file.isEmptyText
                  ? 'text-[#B07D2B]'
                  : 'text-[#2E7D5B]';

              const borderClass = isFailed
                ? 'border-[#C44536]/35 bg-[#C44536]/5'
                : isUploading || isProcessing || file.isEmptyText
                  ? 'border-[#B07D2B]/35 bg-[#B07D2B]/5'
                  : 'border-[#E6E1D8] bg-[#FAF8F5]';

              return (
                <div
                  key={file.localId}
                  className={`inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1.5 rounded-xl border text-xs max-w-[260px] ${borderClass}`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (isReady || isFailed) onPreviewFile(file);
                    }}
                    disabled={isUploading || isProcessing}
                    title={isReady ? '点击预览提取出的文本' : file.error || statusText}
                    className={`flex items-center gap-2 min-w-0 text-left ${
                      isReady || isFailed ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <FileText className="w-4 h-4 text-[#6E6961] shrink-0" />
                    <div className="min-w-0">
                      <p className="font-medium text-[#24221F] truncate">{file.name}</p>
                      <p className={`text-[11px] flex items-center gap-1 ${statusColorClass}`}>
                        {(isUploading || isProcessing) && (
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                        )}
                        {isReady && !file.isEmptyText && (
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                        )}
                        {isReady && file.isEmptyText && (
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                        )}
                        {isFailed && <XCircle className="w-3 h-3 shrink-0" />}
                        <span className="truncate">{statusText}</span>
                      </p>
                    </div>
                  </button>

                  {isReady && onToggleFileReadMode && (
                    <button
                      type="button"
                      onClick={() => onToggleFileReadMode(file.localId)}
                      title={
                        file.readMode === 'full'
                          ? '当前：全文直读（点击切换为检索模式）'
                          : '当前：检索模式（点击切换为全文直读）'
                      }
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium border transition-colors shrink-0 cursor-pointer ${
                        file.readMode === 'full'
                          ? 'bg-[#2D2A26] text-[#FAF8F5] border-[#2D2A26]'
                          : 'bg-[#FFFFFF] text-[#6E6961] border-[#E4DFD5] hover:text-[#24221F]'
                      }`}
                    >
                      {file.readMode === 'full' ? '全文直读' : '检索'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onRemoveFile(file.localId)}
                    aria-label={`移除文件 ${file.name}`}
                    className="p-1 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E1D8]/70 shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Text input */}
        <div className="px-4 pt-3 pb-2">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => {
              const nextVal = e.target.value;
              if (/\s$/.test(nextVal)) {
                for (const tool of tools) {
                  if (!tool.trigger || activeToolIds.includes(tool.id)) continue;
                  const escaped = tool.trigger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                  const re = new RegExp(`(^|\\s)${escaped}\\s+$`, 'i');
                  if (re.test(nextVal)) {
                    onToggleTool(tool.id);
                    onChange(nextVal.replace(re, '$1'));
                    return;
                  }
                }
              }
              onChange(nextVal);
            }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={
              isImageGenActive
                ? '描述你想生成的画面，如：极简米白色书桌上的咖啡杯与阳光，胶片质感…'
                : placeholder ||
                  '给 QJchat 发消息…（Enter 发送，Shift+Enter 换行，输入 @触发词 快速调用工具）'
            }
            className="w-full bg-transparent text-[15px] leading-relaxed text-[#24221F] placeholder:text-[#9D968C] resize-none focus:outline-none max-h-[180px]"
          />
        </div>

        {/* Bottom toolbar inside pill */}
        <div className="px-3 pb-2.5 pt-0.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 sm:gap-1 min-w-0 overflow-x-auto no-scrollbar">
            {/* Hidden file inputs */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.txt,.md,.csv,.json,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.html,.xml,.py,.ts,.tsx,.js,.jsx"
              className="hidden"
              onChange={(e) => {
                const selected = Array.from(e.target.files || []);
                if (selected.length > 0) onAddFiles(selected);
                e.target.value = '';
              }}
            />
            <input
              ref={imageInputRef}
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const selected = Array.from(e.target.files || []);
                if (selected.length > 0) onAddImages(selected);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="上传文档（PDF / TXT / Markdown / Office 等）"
              aria-label="上传文档"
              className="p-2 rounded-full text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] transition-colors cursor-pointer"
            >
              <Paperclip className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              title="上传图片（看图识图）"
              aria-label="上传图片"
              className="p-2 rounded-full text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] transition-colors cursor-pointer shrink-0"
            >
              <ImagePlus className="w-[18px] h-[18px]" />
            </button>
            {visibleTools.map((tool) => {
              const active = activeToolIds.includes(tool.id);
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onToggleTool(tool.id)}
                  title={`${tool.name}${tool.trigger ? ` (${tool.trigger})` : ''}${tool.description ? ` — ${tool.description}` : ''}`}
                  aria-label={tool.name}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#2D2A26] text-[#FAF8F5]'
                      : 'text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9]'
                  }`}
                >
                  <ToolIcon icon={tool.icon} className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">{tool.shortLabel}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onOpenToolsManager}
              title="管理或新建工具"
              aria-label="管理或新建工具"
              className="p-1.5 rounded-full text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {transcribing && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#6E6961]">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span className="hidden sm:inline">转写中…</span>
              </span>
            )}
            <button
              type="button"
              disabled={transcribing}
              onClick={() => void handleToggleVoice()}
              title={recording ? '点击结束语音输入' : '语音输入（转文字）'}
              aria-label={recording ? '停止语音输入' : '语音输入'}
              className={`p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
                recording
                  ? 'bg-[#C44536]/12 text-[#C44536] qj-breathe'
                  : 'text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9]'
              }`}
            >
              <Mic className="w-[18px] h-[18px]" />
            </button>
            {contextEstimate && contextEstimate.totalTokens > 0 && (() => {
              const t = contextEstimate.totalTokens;
              const isDanger = t >= 96_000;
              const isWarn = t >= 48_000 && !isDanger;
              const colorClass = isDanger
                ? 'text-[#C44536] bg-[#C44536]/8 border-[#C44536]/25'
                : isWarn
                  ? 'text-[#B07D2B] bg-[#B07D2B]/10 border-[#B07D2B]/25'
                  : 'text-[#8E887E] bg-transparent border-transparent';
              const tooltip = [
                `当前上下文估算：约 ${t.toLocaleString()} tokens（约 ${contextEstimate.totalChars.toLocaleString()} 字）`,
                `• 历史对话：~${formatTokenCount(contextEstimate.historyTokens)}`,
                `• 指令与记忆：~${formatTokenCount(contextEstimate.systemTokens)}`,
                `• 资料与附件：~${formatTokenCount(contextEstimate.fileTokens)}`,
                isWarn || isDanger ? '建议：上下文已较长，可点击左上角新建对话以保持响应速度与质量。' : '',
              ]
                .filter(Boolean)
                .join('\n');
              return (
                <span
                  title={tooltip}
                  className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] tabular-nums select-none ${colorClass}`}
                >
                  ~{formatTokenCount(t)} tok
                </span>
              );
            })()}
            {disabledSendReason && !isStreaming && (
              <span className="text-[11px] text-[#6E6961] hidden sm:inline">
                {disabledSendReason}
              </span>
            )}
            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                title="停止生成"
                aria-label="停止生成"
                className="w-9 h-9 rounded-full bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSend}
                disabled={!canSend}
                title="发送 (Enter)"
                aria-label="发送消息"
                className="w-9 h-9 rounded-full bg-[#2D2A26] hover:bg-[#1E1C19] disabled:bg-[#D8D2C7] disabled:text-[#FAF8F5] text-[#FAF8F5] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <ArrowUp className="w-[18px] h-[18px]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
