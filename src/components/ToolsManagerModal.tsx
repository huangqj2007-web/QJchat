import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_TOOLS,
  TOOL_ICON_OPTIONS,
  type ToolDefinition,
  type ToolIconKey,
} from '../utils/tools';
import { uid } from '../utils/format';
import { ToolIcon } from './ToolIcon';

interface ToolsManagerModalProps {
  open: boolean;
  tools: ToolDefinition[];
  onChangeTools: (next: ToolDefinition[]) => void;
  onClose: () => void;
}

interface EditorState {
  id: string | null; // null = create new
  name: string;
  shortLabel: string;
  description: string;
  icon: ToolIconKey;
  trigger: string;
  systemPrompt: string;
  isBuiltin: boolean;
}

const EMPTY_EDITOR: EditorState = {
  id: null,
  name: '',
  shortLabel: '',
  description: '',
  icon: 'sparkles',
  trigger: '',
  systemPrompt: '',
  isBuiltin: false,
};

export const ToolsManagerModal: React.FC<ToolsManagerModalProps> = ({
  open,
  tools,
  onChangeTools,
  onClose,
}) => {
  const [editor, setEditor] = useState<EditorState | null>(null);

  useEffect(() => {
    if (open) {
      setEditor(null);
    }
  }, [open]);

  if (!open) return null;

  const handleToggleVisible = (id: string) => {
    onChangeTools(tools.map((t) => (t.id === id ? { ...t, visible: !t.visible } : t)));
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= tools.length) return;
    const next = [...tools];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    onChangeTools(next);
  };

  const handleDelete = (id: string) => {
    onChangeTools(tools.filter((t) => t.id !== id));
  };

  const handleRestoreDefaults = () => {
    const customTools = tools.filter((t) => !t.isBuiltin);
    const restored = DEFAULT_TOOLS.map((t) => ({ ...t }));
    onChangeTools([...restored, ...customTools]);
  };

  const openEdit = (tool: ToolDefinition) => {
    setEditor({
      id: tool.id,
      name: tool.name,
      shortLabel: tool.shortLabel,
      description: tool.description,
      icon: tool.icon,
      trigger: tool.trigger || '',
      systemPrompt: tool.systemPrompt || '',
      isBuiltin: tool.isBuiltin,
    });
  };

  const handleSaveEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor || !editor.name.trim()) return;
    const name = editor.name.trim();
    const shortLabel = editor.shortLabel.trim() || name.slice(0, 4);
    let trigger = editor.trigger.trim();
    if (trigger && !trigger.startsWith('@')) {
      trigger = `@${trigger}`;
    }

    if (editor.id) {
      onChangeTools(
        tools.map((t) =>
          t.id === editor.id
            ? {
                ...t,
                name,
                shortLabel,
                description: editor.description.trim(),
                icon: editor.icon,
                trigger: trigger || undefined,
                systemPrompt: editor.systemPrompt.trim() || undefined,
              }
            : t,
        ),
      );
    } else {
      const created: ToolDefinition = {
        id: uid('tool'),
        name,
        shortLabel,
        description: editor.description.trim() || '自定义系统提示词工具',
        icon: editor.icon,
        trigger: trigger || undefined,
        systemPrompt: editor.systemPrompt.trim() || undefined,
        kind: 'custom',
        visible: true,
        isBuiltin: false,
      };
      onChangeTools([...tools, created]);
    }
    setEditor(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#24221F]/30 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="管理工具栏"
        className="w-full max-w-xl max-h-[86vh] flex flex-col bg-[#FFFFFF] border border-[#E6E0D6] rounded-2xl shadow-[0_14px_44px_rgba(36,34,31,0.14)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6E0D6]">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-[#24221F]">
              {editor ? (editor.id ? '编辑工具' : '新建自定义工具') : '工具栏管理'}
            </h2>
            {!editor && (
              <p className="text-[11px] text-[#6E6961] mt-0.5">
                控制底部栏显示项、调整顺序，或创建带 `@触发词` 的专属提示词工具。
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭工具管理"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {editor ? (
            <form id="qj-tool-editor-form" onSubmit={handleSaveEditor} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#24221F] mb-1">
                    工具名称 *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={editor.name}
                    onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                    placeholder="例如：金融风险分析"
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#24221F] mb-1">
                    底部栏短标签（选填）
                  </label>
                  <input
                    type="text"
                    maxLength={8}
                    value={editor.shortLabel}
                    onChange={(e) => setEditor({ ...editor, shortLabel: e.target.value })}
                    placeholder="留空默认取前 4 字"
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#24221F] mb-1">
                    @快捷触发词（选填）
                  </label>
                  <input
                    type="text"
                    value={editor.trigger}
                    onChange={(e) => setEditor({ ...editor, trigger: e.target.value })}
                    placeholder="例如：@risk"
                    className="w-full px-3 py-2 text-xs font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#24221F] mb-1">
                    简短说明
                  </label>
                  <input
                    type="text"
                    value={editor.description}
                    onChange={(e) => setEditor({ ...editor, description: e.target.value })}
                    placeholder="悬停按钮时显示的提示"
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#24221F] mb-1.5">
                  选择图标
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {TOOL_ICON_OPTIONS.map((opt) => {
                    const selected = editor.icon === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setEditor({ ...editor, icon: opt.key })}
                        title={opt.label}
                        className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#2D2A26] text-[#FAF8F5] border-[#2D2A26]'
                            : 'bg-[#FAF8F5] text-[#6E6961] border-[#E6E0D6] hover:text-[#24221F]'
                        }`}
                      >
                        <ToolIcon icon={opt.key} className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#24221F] mb-1">
                  激活时注入的系统提示词
                </label>
                <textarea
                  rows={5}
                  value={editor.systemPrompt}
                  onChange={(e) => setEditor({ ...editor, systemPrompt: e.target.value })}
                  placeholder="例如：请作为资深金融风险分析师，从市场风险、信用风险、流动性风险三个维度拆解用户的问题，并给出量化观察指标…"
                  className="w-full p-3 text-xs leading-relaxed bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] resize-y"
                />
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setEditor({ ...EMPTY_EDITOR })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] text-xs font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新建工具</span>
                </button>
                <button
                  type="button"
                  onClick={handleRestoreDefaults}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>恢复默认内置工具</span>
                </button>
              </div>

              <div className="rounded-xl border border-[#E6E0D6] divide-y divide-[#EFECE6] overflow-hidden">
                {tools.map((tool, index) => (
                  <div
                    key={tool.id}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-2.5 ${
                      tool.visible ? 'bg-[#FFFFFF]' : 'bg-[#FAF8F5]/80 opacity-70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-xl bg-[#F2EFE9] flex items-center justify-center shrink-0 text-[#2D2A26]">
                        <ToolIcon icon={tool.icon} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-medium text-[#24221F] truncate">
                            {tool.name}
                          </span>
                          {tool.trigger && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F2EFE9] text-[#6E6961]">
                              {tool.trigger}
                            </span>
                          )}
                          {!tool.isBuiltin && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#2D2A26]/8 text-[#2D2A26]">
                              自定义
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#6E6961] truncate mt-0.5">
                          {tool.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => handleMove(index, -1)}
                        title="上移"
                        className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={index === tools.length - 1}
                        onClick={() => handleMove(index, 1)}
                        title="下移"
                        className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleVisible(tool.id)}
                        title={tool.visible ? '从底部栏隐藏' : '显示在底部栏'}
                        aria-label={tool.visible ? `隐藏 ${tool.name}` : `显示 ${tool.name}`}
                        className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                      >
                        {tool.visible ? (
                          <Eye className="w-3.5 h-3.5 text-[#2D2A26]" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(tool)}
                        title="编辑"
                        className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {!tool.isBuiltin && (
                        <button
                          type="button"
                          onClick={() => handleDelete(tool.id)}
                          title="删除"
                          className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#C44536] hover:bg-[#C44536]/8 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer when editing */}
        {editor && (
          <div className="px-5 py-3.5 border-t border-[#E6E0D6] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditor(null)}
              className="px-3.5 py-1.5 rounded-xl text-xs text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
            >
              返回列表
            </button>
            <button
              type="submit"
              form="qj-tool-editor-form"
              disabled={!editor.name.trim()}
              className="px-4 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[#FAF8F5] text-xs font-medium cursor-pointer"
            >
              保存工具
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
