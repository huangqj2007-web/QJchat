import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Wifi,
} from 'lucide-react';
import {
  getAudioConfig,
  getAuthAdminConfig,
  getEmbeddingConfig,
  getImagesConfig,
  getOpenAIConfig,
  getRetrievalConfig,
  triggerRetrievalReindex,
  updateAudioConfig,
  updateAuthAdminConfig,
  updateEmbeddingConfig,
  updateImagesConfig,
  updateOpenAIConfig,
  updateRetrievalConfig,
  verifyOpenAIConnection,
  type OpenAIConnectionEntry,
} from '../api';

interface AdminPanelProps {
  baseUrl: string;
  token: string;
}

const StatusBanner: React.FC<{ msg: { ok: boolean; text: string } | null }> = ({ msg }) => {
  if (!msg) return null;
  return (
    <div
      className={`text-xs rounded-xl px-3.5 py-2.5 border flex items-center gap-2 ${
        msg.ok
          ? 'text-[#2E7D5B] bg-[#2E7D5B]/8 border-[#2E7D5B]/25'
          : 'text-[#C44536] bg-[#C44536]/8 border-[#C44536]/25'
      }`}
    >
      {msg.ok ? (
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
      )}
      <span className="leading-relaxed break-words">{msg.text}</span>
    </div>
  );
};

/* ================= 1. Models & Connections ================= */

export const AdminModelsPanel: React.FC<AdminPanelProps & { onRefreshModels: () => Promise<void> }> = ({
  baseUrl,
  token,
  onRefreshModels,
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [connections, setConnections] = useState<OpenAIConnectionEntry[]>([]);
  const [revealedIdx, setRevealedIdx] = useState<Set<number>>(new Set());
  const [testingIdx, setTestingIdx] = useState<number | null>(null);
  const [testResults, setTestResults] = useState<Record<number, { ok: boolean; text: string }>>({});
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setStatus(null);
    try {
      const cfg = await getOpenAIConfig(baseUrl, token);
      setEnabled(cfg.enabled);
      setConnections(cfg.connections);
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : '加载模型接口配置失败' });
    } finally {
      setLoading(false);
    }
  }, [baseUrl, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTest = async (idx: number) => {
    const conn = connections[idx];
    if (!conn || !conn.url.trim()) return;
    setTestingIdx(idx);
    try {
      await verifyOpenAIConnection(baseUrl, token, conn.url, conn.key, conn.config);
      setTestResults((prev) => ({ ...prev, [idx]: { ok: true, text: '连通正常' } }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [idx]: { ok: false, text: err instanceof Error ? err.message : '连接失败' },
      }));
    } finally {
      setTestingIdx(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatus(null);
    try {
      const updated = await updateOpenAIConfig(baseUrl, token, { enabled, connections });
      setEnabled(updated.enabled);
      setConnections(updated.connections);
      await onRefreshModels();
      setStatus({ ok: true, text: '已安全合并保存 OpenAI 接口配置，并刷新模型列表。' });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : '保存失败' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#6E6961]">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>正在读取后端模型接口配置…</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#24221F]">模型与接口（OpenAI 兼容）</h3>
          <p className="text-xs text-[#6E6961] mt-0.5">
            管理 Open WebUI 中的 OpenAI 官方或中转站接口，保存时严格保留其余原有字段。
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={() => setEnabled((v) => !v)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            enabled ? 'bg-[#2D2A26]' : 'bg-[#D8D2C7]'
          }`}
          title={enabled ? '已启用 OpenAI 接口' : '已禁用 OpenAI 接口'}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-[#FAF8F5] transition-transform ${
              enabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      <div className="space-y-2.5">
        {connections.length === 0 ? (
          <div className="py-8 rounded-xl border border-dashed border-[#E6E0D6] text-center text-xs text-[#6E6961]">
            暂无 OpenAI 兼容接口
          </div>
        ) : (
          connections.map((conn, idx) => {
            const revealed = revealedIdx.has(idx);
            const res = testResults[idx];
            return (
              <div
                key={idx}
                className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E6E0D6] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#6E6961]">接口 #{idx + 1}</span>
                  <div className="flex items-center gap-1.5">
                    {res && (
                      <span className={`text-[11px] ${res.ok ? 'text-[#2E7D5B]' : 'text-[#C44536]'}`}>
                        {res.text}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={testingIdx === idx || !conn.url.trim()}
                      onClick={() => void handleTest(idx)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] disabled:opacity-40 cursor-pointer"
                    >
                      {testingIdx === idx ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Wifi className="w-3 h-3" />
                      )}
                      <span>测试</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConnections((prev) => prev.filter((_, i) => i !== idx))}
                      title="删除此接口"
                      className="p-1 rounded-lg text-[#6E6961] hover:text-[#C44536] hover:bg-[#C44536]/8 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <input
                  type="url"
                  value={conn.url}
                  onChange={(e) =>
                    setConnections((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, url: e.target.value } : c)),
                    )
                  }
                  placeholder="Base URL，如 https://api.openai.com/v1"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg text-[#24221F] focus:outline-none focus:border-[#2D2A26]"
                />
                <div className="relative flex items-center">
                  <input
                    type={revealed ? 'text' : 'password'}
                    value={conn.key}
                    onChange={(e) =>
                      setConnections((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, key: e.target.value } : c)),
                      )
                    }
                    placeholder="API Key (sk-...)"
                    className="w-full pl-3 pr-9 py-1.5 text-xs font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg text-[#24221F] focus:outline-none focus:border-[#2D2A26]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setRevealedIdx((prev) => {
                        const next = new Set(prev);
                        if (next.has(idx)) next.delete(idx);
                        else next.add(idx);
                        return next;
                      })
                    }
                    aria-label={revealed ? '隐藏密钥' : '显示密钥'}
                    className="absolute right-2 p-1 text-[#6E6961] hover:text-[#24221F] cursor-pointer"
                  >
                    {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <StatusBanner msg={status} />

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => setConnections((prev) => [...prev, { url: '', key: '', config: {} }])}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F2EFE9] hover:bg-[#E6E0D6] text-xs font-medium text-[#24221F] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>新增接口</span>
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="px-4 py-2 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-xs font-medium cursor-pointer"
        >
          {saving ? '保存中…' : '保存并刷新模型列表'}
        </button>
      </div>
    </div>
  );
};

/* ================= 2. Documents & Reading ================= */

export const AdminDocsPanel: React.FC<AdminPanelProps> = ({ baseUrl, token }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const [pdfLoaderMode, setPdfLoaderMode] = useState('single');
  const [chunkSize, setChunkSize] = useState(1000);
  const [chunkOverlap, setChunkOverlap] = useState(100);
  const [topK, setTopK] = useState(5);
  const [hybridSearch, setHybridSearch] = useState(false);
  const [hybridSearchEnriched, setHybridSearchEnriched] = useState(false);
  const [bm25Weight, setBm25Weight] = useState(0.5);
  const [fullTextThreshold, setFullTextThreshold] = useState(0);

  const [embeddingModel, setEmbeddingModel] = useState('');
  const [embeddingBatchSize, setEmbeddingBatchSize] = useState(1);
  const [origEmbeddingModel, setOrigEmbeddingModel] = useState('');
  const [origEmbeddingBatch, setOrigEmbeddingBatch] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setStatus(null);
    try {
      const [ret, emb] = await Promise.all([
        getRetrievalConfig(baseUrl, token),
        getEmbeddingConfig(baseUrl, token).catch(() => null),
      ]);
      setPdfLoaderMode(ret.pdfLoaderMode);
      setChunkSize(ret.chunkSize);
      setChunkOverlap(ret.chunkOverlap);
      setTopK(ret.topK);
      setHybridSearch(ret.hybridSearch);
      setHybridSearchEnriched(ret.hybridSearchEnriched);
      setBm25Weight(ret.bm25Weight);
      setFullTextThreshold(ret.fullTextThreshold);
      if (emb) {
        setEmbeddingModel(emb.model);
        setEmbeddingBatchSize(emb.batchSize);
        setOrigEmbeddingModel(emb.model);
        setOrigEmbeddingBatch(emb.batchSize);
      }
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : '读取文档配置失败' });
    } finally {
      setLoading(false);
    }
  }, [baseUrl, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyPreset = (preset: 'textbook' | 'light') => {
    if (preset === 'textbook') {
      setPdfLoaderMode('single');
      setChunkSize(1500);
      setChunkOverlap(200);
      setHybridSearch(true);
      setHybridSearchEnriched(true);
      setTopK(15);
      setBm25Weight(0.6);
      setStatus({
        ok: true,
        text: '已填入「中文教材精读」推荐参数（单页 / 块1500 / 重叠200 / 增强混合搜索 / TopK 15 / BM25 0.6），点击下方「保存文档配置」生效。',
      });
    } else {
      setPdfLoaderMode('single');
      setChunkSize(800);
      setChunkOverlap(100);
      setHybridSearch(false);
      setHybridSearchEnriched(false);
      setTopK(5);
      setBm25Weight(0.5);
      setStatus({
        ok: true,
        text: '已填入「日常轻检索」省 Token 参数，点击下方「保存文档配置」生效。',
      });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatus(null);
    try {
      await updateRetrievalConfig(baseUrl, token, {
        pdfLoaderMode,
        chunkSize,
        chunkOverlap,
        topK,
        hybridSearch,
        hybridSearchEnriched,
        bm25Weight,
        fullTextThreshold,
      });
      if (embeddingModel !== origEmbeddingModel || embeddingBatchSize !== origEmbeddingBatch) {
        await updateEmbeddingConfig(baseUrl, token, {
          model: embeddingModel,
          batchSize: embeddingBatchSize,
        });
        setOrigEmbeddingModel(embeddingModel);
        setOrigEmbeddingBatch(embeddingBatchSize);
      }
      setStatus({ ok: true, text: '文档与阅读配置已安全合并保存。' });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : '保存失败' });
    } finally {
      setSaving(false);
    }
  };

  const handleReindex = async () => {
    setReindexing(true);
    setStatus(null);
    try {
      await triggerRetrievalReindex(baseUrl, token);
      setStatus({ ok: true, text: '已触发后端重建文档向量索引（仅更新索引，不删除任何文件）。' });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : '触发重建索引失败' });
    } finally {
      setReindexing(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#6E6961]">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>正在读取文档检索配置…</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold text-[#24221F]">文档与阅读</h3>
        <p className="text-xs text-[#6E6961] mt-0.5">
          选择适合的阅读场景预设，或按需展开调整底层切片与混合检索参数。
        </p>
      </div>

      {/* Control 1: Scene Presets */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-[#24221F]">① 场景一键预设</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => applyPreset('textbook')}
            className="text-left p-3.5 rounded-xl bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E6E0D6] transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#24221F]">中文教材精读</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#2D2A26] text-[#FAF8F5]">
                推荐
              </span>
            </div>
            <p className="text-[11px] text-[#6E6961] mt-1 leading-relaxed">
              单页模式 · 块 1500 / 重叠 200 · 增强混合搜索 · TopK 15 · BM25 0.6
            </p>
          </button>

          <button
            type="button"
            onClick={() => applyPreset('light')}
            className="text-left p-3.5 rounded-xl bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E6E0D6] transition-colors cursor-pointer"
          >
            <span className="text-xs font-semibold text-[#24221F]">日常轻检索</span>
            <p className="text-[11px] text-[#6E6961] mt-1 leading-relaxed">
              更省 Token · 块 800 / 重叠 100 · 标准向量检索 · TopK 5
            </p>
          </button>
        </div>
      </div>

      {/* Control 2: Full-text direct read threshold */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-medium text-[#24221F]">
            ② 单文件全文直读上限（RAG_FULL_TEXT_THRESHOLD）
          </label>
          <span className="text-xs font-mono text-[#6E6961] tabular-nums">
            {fullTextThreshold === 0 ? '默认（0）' : fullTextThreshold.toLocaleString()}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={100000}
            step={1000}
            value={Math.min(100000, fullTextThreshold)}
            onChange={(e) => setFullTextThreshold(Number(e.target.value))}
            className="flex-1 accent-[#2D2A26]"
          />
          <input
            type="number"
            min={0}
            value={fullTextThreshold}
            onChange={(e) => setFullTextThreshold(Math.max(0, Number(e.target.value) || 0))}
            className="w-24 px-2.5 py-1.5 text-xs font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-lg text-[#24221F] focus:outline-none focus:border-[#2D2A26]"
          />
        </div>
        <p className="text-[11px] text-[#6E6961]">
          低于该阈值的短文档可自动整篇直读；填 0 表示交由后端默认/手动切换。
        </p>
      </div>

      {/* Control 3: Safe reindex only */}
      <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E6E0D6] flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#24221F]">③ 重建文档向量索引</p>
          <p className="text-[11px] text-[#6E6961] mt-0.5">
            修改切片或嵌入模型后使用。仅重新计算索引，绝不删除或清空原有文件。
          </p>
        </div>
        <button
          type="button"
          disabled={reindexing}
          onClick={() => void handleReindex()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] disabled:opacity-50 text-xs font-medium text-[#24221F] shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${reindexing ? 'animate-spin' : ''}`} />
          <span>{reindexing ? '重建中…' : '重建索引'}</span>
        </button>
      </div>

      {/* Collapsible Advanced Parameters */}
      <div className="rounded-xl border border-[#E6E0D6] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full flex items-center justify-between px-3.5 py-2.5 bg-[#FAF8F5] text-xs font-medium text-[#6E6961] hover:text-[#24221F] cursor-pointer"
        >
          <span>展开高级参数</span>
          {showAdvanced ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronRight className="w-4 h-4" />
          )}
        </button>
        {showAdvanced && (
          <div className="p-4 bg-[#FFFFFF] border-t border-[#E6E0D6] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-[#6E6961] mb-1">嵌入模型名</label>
              <input
                type="text"
                value={embeddingModel}
                onChange={(e) => setEmbeddingModel(e.target.value)}
                className="w-full px-3 py-1.5 font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#6E6961] mb-1">嵌入批处理大小</label>
              <input
                type="number"
                min={1}
                value={embeddingBatchSize}
                onChange={(e) => setEmbeddingBatchSize(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-1.5 font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#6E6961] mb-1">PDF 解析模式</label>
              <select
                value={pdfLoaderMode}
                onChange={(e) => setPdfLoaderMode(e.target.value)}
                className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#E6E0D6] rounded-lg"
              >
                <option value="single">single（单页合并）</option>
                <option value="page">page（按页拆分）</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#6E6961] mb-1">Chunk Size（分块大小）</label>
              <input
                type="number"
                min={100}
                value={chunkSize}
                onChange={(e) => setChunkSize(Number(e.target.value) || 1000)}
                className="w-full px-3 py-1.5 font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#6E6961] mb-1">Chunk Overlap（重叠）</label>
              <input
                type="number"
                min={0}
                value={chunkOverlap}
                onChange={(e) => setChunkOverlap(Number(e.target.value) || 0)}
                className="w-full px-3 py-1.5 font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#6E6961] mb-1">Top K（召回条数）</label>
              <input
                type="number"
                min={1}
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value) || 5)}
                className="w-full px-3 py-1.5 font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#6E6961] mb-1">BM25 权重（0–1）</label>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={bm25Weight}
                onChange={(e) => setBm25Weight(Number(e.target.value))}
                className="w-full px-3 py-1.5 font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-lg"
              />
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={hybridSearch}
                onChange={(e) => setHybridSearch(e.target.checked)}
                className="accent-[#2D2A26]"
              />
              <span>启用混合搜索（Hybrid Search）</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={hybridSearchEnriched}
                onChange={(e) => setHybridSearchEnriched(e.target.checked)}
                className="accent-[#2D2A26]"
              />
              <span>启用增强混合文本</span>
            </label>
          </div>
        )}
      </div>

      <StatusBanner msg={status} />

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="px-4 py-2 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-xs font-medium cursor-pointer"
        >
          {saving ? '保存中…' : '保存文档配置'}
        </button>
      </div>
    </div>
  );
};

/* ================= 3. Images & Web Search ================= */

export const AdminMediaPanel: React.FC<AdminPanelProps> = ({ baseUrl, token }) => {
  const [loading, setLoading] = useState(true);
  const [savingWeb, setSavingWeb] = useState(false);
  const [savingImg, setSavingImg] = useState(false);
  const [savingTts, setSavingTts] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  // Web search
  const [webEnabled, setWebEnabled] = useState(false);
  const [webEngine, setWebEngine] = useState('');
  const [webCount, setWebCount] = useState(5);

  // Images
  const [imgEnabled, setImgEnabled] = useState(false);
  const [imgUrl, setImgUrl] = useState('');
  const [imgKey, setImgKey] = useState('');
  const [imgKeyVisible, setImgKeyVisible] = useState(false);
  const [imgModel, setImgModel] = useState('');

  // TTS
  const [ttsEngine, setTtsEngine] = useState('');
  const [ttsVoice, setTtsVoice] = useState('zh-CN-XiaoxiaoNeural');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [ret, img, audio] = await Promise.all([
          getRetrievalConfig(baseUrl, token),
          getImagesConfig(baseUrl, token),
          getAudioConfig(baseUrl, token).catch(() => null),
        ]);
        if (cancelled) return;
        setWebEnabled(ret.webSearchEnabled);
        setWebEngine(ret.webSearchEngine);
        setWebCount(ret.webSearchResultCount);
        setImgEnabled(img.enabled);
        setImgModel(img.defaultModel);
        setImgUrl(img.connections[0]?.url || '');
        setImgKey(img.connections[0]?.key || '');
        if (audio) {
          setTtsEngine(audio.ttsEngine);
          setTtsVoice(audio.ttsVoice || 'zh-CN-XiaoxiaoNeural');
        }
      } catch (err) {
        if (!cancelled) {
          setStatus({ ok: false, text: err instanceof Error ? err.message : '读取配置失败' });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [baseUrl, token]);

  const handleSaveWeb = async () => {
    setSavingWeb(true);
    setStatus(null);
    try {
      await updateRetrievalConfig(baseUrl, token, {
        webSearchEnabled: webEnabled,
        webSearchEngine: webEngine.trim(),
        webSearchResultCount: webCount,
      });
      setStatus({ ok: true, text: '联网搜索配置已安全合并保存。' });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : '保存联网配置失败' });
    } finally {
      setSavingWeb(false);
    }
  };

  const handleSaveImg = async () => {
    setSavingImg(true);
    setStatus(null);
    try {
      await updateImagesConfig(baseUrl, token, {
        enabled: imgEnabled,
        primaryUrl: imgUrl,
        primaryKey: imgKey,
        defaultModel: imgModel,
      });
      setStatus({ ok: true, text: '图像生成配置已保存，主界面「画图」模式现已同步。' });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : '保存画图配置失败' });
    } finally {
      setSavingImg(false);
    }
  };

  const handleSaveTts = async () => {
    setSavingTts(true);
    setStatus(null);
    try {
      await updateAudioConfig(baseUrl, token, {
        ttsEngine,
        ttsVoice: ttsVoice.trim() || 'zh-CN-XiaoxiaoNeural',
      });
      setStatus({ ok: true, text: '后端语音朗读引擎已安全合并保存。' });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : '保存语音配置失败' });
    } finally {
      setSavingTts(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#6E6961]">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>正在读取画图与联网配置…</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <StatusBanner msg={status} />

      {/* Web Search */}
      <section className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#E6E0D6] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#24221F]">联网搜索</h3>
            <p className="text-[11px] text-[#6E6961] mt-0.5">
              控制后端全局联网搜索开关、搜索引擎与返回结果条数。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={webEnabled}
            onClick={() => setWebEnabled((v) => !v)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              webEnabled ? 'bg-[#2D2A26]' : 'bg-[#D8D2C7]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-[#FAF8F5] transition-transform ${
                webEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="block text-[11px] text-[#6E6961] mb-1">搜索引擎（如 tavily / searxng / ddgs）</label>
            <input
              type="text"
              value={webEngine}
              onChange={(e) => setWebEngine(e.target.value)}
              placeholder="留空或填写引擎标识"
              className="w-full px-3 py-1.5 font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#6E6961] mb-1">搜索结果条数</label>
            <input
              type="number"
              min={1}
              max={20}
              value={webCount}
              onChange={(e) => setWebCount(Math.max(1, Number(e.target.value) || 5))}
              className="w-full px-3 py-1.5 font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingWeb}
            onClick={() => void handleSaveWeb()}
            className="px-3.5 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-xs font-medium cursor-pointer"
          >
            {savingWeb ? '保存中…' : '保存联网配置'}
          </button>
        </div>
      </section>

      {/* Image Generation */}
      <section className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#E6E0D6] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#24221F]">图像生成</h3>
            <p className="text-[11px] text-[#6E6961] mt-0.5">
              配置后即可与主界面「画图」模式无缝打通。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={imgEnabled}
            onClick={() => setImgEnabled((v) => !v)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              imgEnabled ? 'bg-[#2D2A26]' : 'bg-[#D8D2C7]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-[#FAF8F5] transition-transform ${
                imgEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="space-y-2.5 text-xs">
          <div>
            <label className="block text-[11px] text-[#6E6961] mb-1">图像接口地址（OpenAI 兼容）</label>
            <input
              type="url"
              value={imgUrl}
              onChange={(e) => setImgUrl(e.target.value)}
              placeholder="例如 https://api.openai.com/v1"
              className="w-full px-3 py-1.5 font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg"
            />
          </div>
          <div className="relative">
            <label className="block text-[11px] text-[#6E6961] mb-1">API Key</label>
            <div className="relative flex items-center">
              <input
                type={imgKeyVisible ? 'text' : 'password'}
                value={imgKey}
                onChange={(e) => setImgKey(e.target.value)}
                placeholder="sk-..."
                className="w-full pl-3 pr-9 py-1.5 font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg"
              />
              <button
                type="button"
                onClick={() => setImgKeyVisible((v) => !v)}
                className="absolute right-2 p-1 text-[#6E6961] hover:text-[#24221F] cursor-pointer"
              >
                {imgKeyVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-[#6E6961] mb-1">默认生图模型</label>
            <input
              type="text"
              value={imgModel}
              onChange={(e) => setImgModel(e.target.value)}
              placeholder="例如 gpt-image-1 / dall-e-3"
              className="w-full px-3 py-1.5 font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingImg}
            onClick={() => void handleSaveImg()}
            className="px-3.5 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-xs font-medium cursor-pointer"
          >
            {savingImg ? '保存中…' : '保存画图配置'}
          </button>
        </div>
      </section>

      {/* Backend TTS Engine */}
      <section className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#E6E0D6] space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[#24221F]">语音朗读引擎（TTS）</h3>
          <p className="text-[11px] text-[#6E6961] mt-0.5">
            推荐启用免费的 Edge TTS（微软拟真中文音色，如 Xiaoxiao / Yunxi），告别系统机械音。
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="block text-[11px] text-[#6E6961] mb-1">后端 TTS 引擎</label>
            <select
              value={ttsEngine}
              onChange={(e) => setTtsEngine(e.target.value)}
              className="w-full px-3 py-1.5 bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg text-[#24221F]"
            >
              <option value="">默认 / 仅浏览器语音</option>
              <option value="edge">edge（免费微软拟真语音，推荐）</option>
              <option value="openai">openai（OpenAI TTS）</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[#6E6961] mb-1">默认音色</label>
            <input
              type="text"
              value={ttsVoice}
              onChange={(e) => setTtsVoice(e.target.value)}
              placeholder="zh-CN-XiaoxiaoNeural"
              className="w-full px-3 py-1.5 font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingTts}
            onClick={() => void handleSaveTts()}
            className="px-3.5 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-xs font-medium cursor-pointer"
          >
            {savingTts ? '保存中…' : '保存语音配置'}
          </button>
        </div>
      </section>
    </div>
  );
};

/* ================= 4. Security & Access ================= */

export const AdminSecurityPanel: React.FC<AdminPanelProps> = ({ baseUrl, token }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enableSignup, setEnableSignup] = useState(false);
  const [defaultRole, setDefaultRole] = useState('pending');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const cfg = await getAuthAdminConfig(baseUrl, token);
        if (!cancelled) {
          setEnableSignup(cfg.enableSignup);
          setDefaultRole(cfg.defaultUserRole);
        }
      } catch (err) {
        if (!cancelled) {
          setStatus({ ok: false, text: err instanceof Error ? err.message : '读取安全配置失败' });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [baseUrl, token]);

  const handleSave = async () => {
    setSaving(true);
    setStatus(null);
    try {
      const updated = await updateAuthAdminConfig(baseUrl, token, {
        enableSignup,
        defaultUserRole: defaultRole,
      });
      setEnableSignup(updated.enableSignup);
      setDefaultRole(updated.defaultUserRole);
      setStatus({ ok: true, text: '安全与访问配置已安全合并保存。' });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : '保存失败' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#6E6961]">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>正在读取安全与访问配置…</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold text-[#24221F]">安全与访问</h3>
        <p className="text-xs text-[#6E6961] mt-0.5">
          控制注册入口与新账号默认权限。
        </p>
      </div>

      <section className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-medium text-[#24221F]">允许新用户注册</h4>
          <p className="text-xs text-[#6E6961] mt-0.5 leading-relaxed">
            公网部署时强烈建议保持关闭，防止陌生人注册并消耗你的模型 API 额度。
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enableSignup}
          onClick={() => setEnableSignup((v) => !v)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            enableSignup ? 'bg-[#2D2A26]' : 'bg-[#D8D2C7]'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-[#FAF8F5] transition-transform ${
              enableSignup ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </section>

      <section className="space-y-1.5">
        <label className="block text-xs font-medium text-[#24221F]">默认新用户角色</label>
        <select
          value={defaultRole}
          onChange={(e) => setDefaultRole(e.target.value)}
          className="w-full sm:w-64 px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26]"
        >
          <option value="pending">pending（需管理员审核，推荐）</option>
          <option value="user">user（直接成为普通用户）</option>
        </select>
      </section>

      <StatusBanner msg={status} />

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="px-4 py-2 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-xs font-medium cursor-pointer"
        >
          {saving ? '保存中…' : '保存安全配置'}
        </button>
      </div>
    </div>
  );
};
