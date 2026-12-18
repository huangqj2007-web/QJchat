import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  FileText,
  Folder,
  FolderMinus,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ChatSummary,
  FileAttachment,
  KnowledgeItem,
  LibraryFileItem,
  ProjectDetail,
  ProjectResource,
} from '../api';
import { pollFileProcessing, uploadFileToBackend } from '../api';
import { formatFileSize, uid } from '../utils/format';

interface ProjectHomeViewProps {
  project: ProjectDetail | null;
  loading: boolean;
  chats: ChatSummary[];
  loadingChats: boolean;
  baseUrl: string;
  token: string;
  libraryFiles: LibraryFileItem[];
  knowledgeBases: KnowledgeItem[];
  onRefreshLibrary: () => Promise<void>;
  onRenameProject: (projectId: string, newName: string) => Promise<void>;
  onDeleteProject: (projectId: string, deleteContents: boolean) => Promise<void>;
  onSaveInstructions: (projectId: string, systemPrompt: string) => Promise<void>;
  onSaveResources: (projectId: string, resources: ProjectResource[]) => Promise<void>;
  onSelectChat: (chatId: string) => void;
  onRemoveChatFromProject: (chatId: string) => Promise<void>;
  onPreviewResourceFile: (fileId: string, name: string) => void;
  onOpenStudyNotebook?: (projectId: string) => void;
  composerSlot: React.ReactNode;
}

function formatRelativeDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}

export const ProjectHomeView: React.FC<ProjectHomeViewProps> = ({
  project,
  loading,
  chats,
  loadingChats,
  baseUrl,
  token,
  libraryFiles,
  knowledgeBases,
  onRefreshLibrary,
  onRenameProject,
  onDeleteProject,
  onSaveInstructions,
  onSaveResources,
  onSelectChat,
  onRemoveChatFromProject,
  onPreviewResourceFile,
  onOpenStudyNotebook,
  composerSlot,
}) => {
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [instructionsDraft, setInstructionsDraft] = useState('');
  const [savingInstructions, setSavingInstructions] = useState(false);

  const [resourcesModalOpen, setResourcesModalOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [uploadingFiles, setUploadingFiles] = useState<FileAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteContents, setDeleteContents] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setRenaming(false);
    setInstructionsOpen(false);
    setResourcesModalOpen(false);
    setPickerOpen(false);
    setDeleteModalOpen(false);
    setDeleteContents(false);
    setUploadingFiles([]);
    if (project) {
      setNameDraft(project.name);
      setInstructionsDraft(project.systemPrompt);
    }
  }, [project?.id]);

  if (loading || !project) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-[#6E6961] gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>正在加载项目工作区…</span>
      </div>
    );
  }

  const handleCommitRename = async () => {
    const next = nameDraft.trim();
    setRenaming(false);
    if (next && next !== project.name) {
      await onRenameProject(project.id, next);
    } else {
      setNameDraft(project.name);
    }
  };

  const handleSaveInstructionsClick = async () => {
    setSavingInstructions(true);
    try {
      await onSaveInstructions(project.id, instructionsDraft);
      setInstructionsOpen(false);
    } finally {
      setSavingInstructions(false);
    }
  };

  const handleRemoveResource = async (res: ProjectResource) => {
    const next = project.resources.filter((r) => !(r.id === res.id && r.type === res.type));
    await onSaveResources(project.id, next);
  };

  const handleToggleBindResource = async (item: ProjectResource) => {
    const exists = project.resources.some((r) => r.id === item.id && r.type === item.type);
    const next = exists
      ? project.resources.filter((r) => !(r.id === item.id && r.type === item.type))
      : [...project.resources, item];
    await onSaveResources(project.id, next);
  };

  // Explicit upload guard for project files
  const handleUploadProjectFiles = (fileList: File[]) => {
    for (const file of fileList) {
      const localId = uid('pfile');
      setUploadingFiles((prev) => [
        ...prev,
        {
          localId,
          name: file.name,
          size: file.size,
          mimeType: file.type,
          status: 'uploading',
        },
      ]);

      void (async () => {
        try {
          const uploaded = await uploadFileToBackend(baseUrl, token, file);
          setUploadingFiles((prev) =>
            prev.map((f) =>
              f.localId === localId ? { ...f, fileId: uploaded.id, status: 'processing' } : f,
            ),
          );

          const polled = await pollFileProcessing(baseUrl, token, uploaded.id);
          if (polled.ok) {
            setUploadingFiles((prev) =>
              prev.map((f) =>
                f.localId === localId
                  ? {
                      ...f,
                      status: 'ready',
                      extractedText: polled.extractedText || uploaded.initialContent || '',
                      isEmptyText: polled.isEmptyText,
                    }
                  : f,
              ),
            );
            const newRes: ProjectResource = {
              id: uploaded.id,
              type: 'file',
              name: uploaded.filename || file.name,
              size: file.size,
              mimeType: file.type,
            };
            const merged = [
              ...project.resources.filter((r) => !(r.id === newRes.id && r.type === 'file')),
              newRes,
            ];
            await onSaveResources(project.id, merged);
            window.setTimeout(() => {
              setUploadingFiles((prev) => prev.filter((f) => f.localId !== localId));
            }, 1200);
          } else {
            setUploadingFiles((prev) =>
              prev.map((f) =>
                f.localId === localId ? { ...f, status: 'failed', error: polled.error } : f,
              ),
            );
          }
        } catch (err) {
          setUploadingFiles((prev) =>
            prev.map((f) =>
              f.localId === localId
                ? {
                    ...f,
                    status: 'failed',
                    error: err instanceof Error ? err.message : '上传失败',
                  }
                : f,
            ),
          );
        }
      })();
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDeleteProject(project.id, deleteContents);
      setDeleteModalOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  const q = pickerQuery.trim().toLowerCase();
  const filteredLibFiles = q
    ? libraryFiles.filter((f) => f.name.toLowerCase().includes(q))
    : libraryFiles;
  const filteredKnowledge = q
    ? knowledgeBases.filter(
        (k) => k.name.toLowerCase().includes(q) || k.description.toLowerCase().includes(q),
      )
    : knowledgeBases;

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden">
      <div className="w-full max-w-3xl mx-auto px-3 sm:px-5 pt-7 sm:pt-12 pb-12">
        {/* Header: Project Title + Rename & Delete */}
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-2xl bg-[#F2EFE9] border border-[#E6E1D8] flex items-center justify-center shrink-0">
              <Folder className="w-5 h-5 text-[#2D2A26]" />
            </div>
            {renaming ? (
              <div className="flex items-center gap-1.5 min-w-0 flex-1 max-w-md">
                <input
                  type="text"
                  autoFocus
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCommitRename();
                    if (e.key === 'Escape') {
                      setRenaming(false);
                      setNameDraft(project.name);
                    }
                  }}
                  onBlur={() => void handleCommitRename()}
                  className="flex-1 min-w-0 px-3 py-1.5 text-lg font-semibold bg-[#FFFFFF] border border-[#2D2A26]/40 rounded-xl text-[#24221F] focus:outline-none"
                />
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    void handleCommitRename();
                  }}
                  className="p-2 rounded-lg text-[#2E7D5B] hover:bg-[#EFECE6] cursor-pointer"
                  aria-label="保存项目名称"
                >
                  <Check className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#24221F] truncate">
                {project.name}
              </h1>
            )}
          </div>

          {!renaming && (
            <div className="flex items-center gap-1 shrink-0">
              {onOpenStudyNotebook && (
                <button
                  type="button"
                  onClick={() => onOpenStudyNotebook(project.id)}
                  title="以学习笔记本模式打开此项目"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F2EFE9] hover:bg-[#E6E0D6] border border-[#E6E1D8] text-xs font-medium text-[#24221F] transition-colors cursor-pointer mr-1"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">学习笔记本</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setNameDraft(project.name);
                  setRenaming(true);
                }}
                title="重命名项目"
                aria-label="重命名项目"
                className="p-2 rounded-xl text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] transition-colors cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setDeleteModalOpen(true)}
                title="删除项目"
                aria-label="删除项目"
                className="p-2 rounded-xl text-[#6E6961] hover:text-[#C44536] hover:bg-[#C44536]/8 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Center: Reused Floating Pill Composer */}
        <div className="-mx-3 sm:-mx-4 mb-5">{composerSlot}</div>

        {/* Two concise warm off-white cards: Instructions & Resources */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-8">
          {/* Card 1: Project Instructions */}
          <button
            type="button"
            onClick={() => {
              setInstructionsDraft(project.systemPrompt);
              setInstructionsOpen(true);
            }}
            className="text-left p-4 rounded-2xl bg-[#FFFFFF] border border-[#E6E1D8] hover:border-[#CFC8BC] transition-colors cursor-pointer flex flex-col justify-between min-h-[104px]"
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="text-sm font-medium text-[#24221F]">项目指令</span>
              <span className="text-[11px] text-[#6E6961]">
                {project.systemPrompt.trim() ? '编辑' : '添加'}
              </span>
            </div>
            <p className="mt-2 text-xs text-[#6E6961] leading-relaxed line-clamp-2 break-words">
              {project.systemPrompt.trim()
                ? project.systemPrompt.trim()
                : '设定该项目专属的系统提示词、角色或回答规范'}
            </p>
          </button>

          {/* Card 2: Project Resources */}
          <button
            type="button"
            onClick={() => setResourcesModalOpen(true)}
            className="text-left p-4 rounded-2xl bg-[#FFFFFF] border border-[#E6E1D8] hover:border-[#CFC8BC] transition-colors cursor-pointer flex flex-col justify-between min-h-[104px]"
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="text-sm font-medium text-[#24221F]">项目资料</span>
              <span className="text-[11px] text-[#6E6961]">
                {project.resources.length > 0 ? `${project.resources.length} 份` : '管理'}
              </span>
            </div>
            <p className="mt-2 text-xs text-[#6E6961] leading-relaxed line-clamp-2 break-words">
              {project.resources.length > 0
                ? project.resources.map((r) => r.name).join('、')
                : '上传文档或从资料库关联文件与知识库'}
            </p>
          </button>
        </div>

        {/* Project chat history list */}
        <div>
          <div className="flex items-center justify-between mb-3 px-1">
            <h2 className="text-xs font-medium text-[#6E6961]">
              项目对话（{chats.length}）
            </h2>
          </div>

          {loadingChats ? (
            <div className="py-10 text-center text-xs text-[#6E6961] flex items-center justify-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>正在加载对话…</span>
            </div>
          ) : chats.length === 0 ? (
            <div className="py-12 px-4 rounded-2xl border border-dashed border-[#E6E1D8] text-center text-xs text-[#6E6961]">
              该项目还没有对话，直接在上方输入框发送即可新建一条归属此项目的对话。
            </div>
          ) : (
            <div className="bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl divide-y divide-[#EFECE6] overflow-hidden">
              {chats.map((chat) => (
                <div
                  key={chat.id}
                  onClick={() => onSelectChat(chat.id)}
                  className="group flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#FAF8F5] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <MessageSquare className="w-4 h-4 text-[#6E6961] shrink-0" />
                    <span className="text-sm text-[#24221F] truncate">{chat.title}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-[#6E6961] tabular-nums">
                      {formatRelativeDate(chat.updatedAt)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onRemoveChatFromProject(chat.id);
                      }}
                      title="移出项目"
                      aria-label="移出项目"
                      className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      <FolderMinus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal: Project Instructions */}
      {instructionsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#24221F]/30 backdrop-blur-[2px] p-4"
          onClick={() => setInstructionsOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl shadow-[0_14px_44px_rgba(36,34,31,0.14)] overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6E1D8]">
              <h3 className="text-sm font-semibold text-[#24221F]">
                项目指令 · {project.name}
              </h3>
              <button
                type="button"
                onClick={() => setInstructionsOpen(false)}
                className="p-1.5 rounded-lg text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 flex-1 overflow-y-auto space-y-2.5">
              <p className="text-xs text-[#6E6961] leading-relaxed">
                在该项目内新建或续聊时，这段指令会自动优先注入系统提示词，与全局自定义指令、学习模式和平叠加。
              </p>
              <textarea
                rows={10}
                value={instructionsDraft}
                onChange={(e) => setInstructionsDraft(e.target.value)}
                placeholder="例如：你正在协助我推进该项目的架构设计与文档撰写，请始终基于项目绑定的资料回答，优先给出清晰结论…"
                className="w-full p-3.5 text-sm leading-relaxed bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] resize-y"
              />
            </div>
            <div className="px-5 py-3.5 border-t border-[#E6E1D8] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setInstructionsOpen(false)}
                className="px-3.5 py-2 rounded-xl text-xs text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingInstructions}
                onClick={() => void handleSaveInstructionsClick()}
                className="px-4 py-2 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-xs font-medium cursor-pointer"
              >
                {savingInstructions ? '保存中…' : '保存指令'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Project Resources */}
      {resourcesModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#24221F]/30 backdrop-blur-[2px] p-4"
          onClick={() => setResourcesModalOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl shadow-[0_14px_44px_rgba(36,34,31,0.14)] overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6E1D8]">
              <h3 className="text-sm font-semibold text-[#24221F]">
                项目资料 · {project.name}
              </h3>
              <button
                type="button"
                onClick={() => setResourcesModalOpen(false)}
                className="p-1.5 rounded-lg text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-4 pb-3 border-b border-[#EFECE6] flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.txt,.md,.csv,.json,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.html,.xml,.py,.ts,.tsx,.js,.jsx"
                className="hidden"
                onChange={(e) => {
                  const selected = Array.from(e.target.files || []);
                  if (selected.length > 0) handleUploadProjectFiles(selected);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] text-xs font-medium cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>上传文件</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPickerQuery('');
                  setPickerOpen(true);
                  void onRefreshLibrary();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF8F5] hover:bg-[#F2EFE9] border border-[#E6E1D8] text-[#24221F] text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>从资料库关联</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
              {/* Active upload guard chips */}
              {uploadingFiles.map((f) => (
                <div
                  key={f.localId}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {f.status === 'uploading' || f.status === 'processing' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#B07D2B] shrink-0" />
                    ) : f.status === 'ready' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#2E7D5B] shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-[#C44536] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-[#24221F] font-medium truncate">{f.name}</p>
                      <p
                        className={`text-[11px] ${
                          f.status === 'failed'
                            ? 'text-[#C44536]'
                            : f.status === 'ready'
                              ? 'text-[#2E7D5B]'
                              : 'text-[#B07D2B]'
                        }`}
                      >
                        {f.status === 'uploading'
                          ? '上传中…'
                          : f.status === 'processing'
                            ? '解析中，完成后自动绑定…'
                            : f.status === 'ready'
                              ? f.isEmptyText
                                ? '已就绪并绑定（注意：未提取到文本）'
                                : '已就绪并绑定'
                              : f.error || '解析失败'}
                      </p>
                    </div>
                  </div>
                  {f.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() =>
                        setUploadingFiles((prev) => prev.filter((x) => x.localId !== f.localId))
                      }
                      className="p-1 text-[#6E6961] hover:text-[#24221F] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}

              {/* Bound resources */}
              {project.resources.length === 0 && uploadingFiles.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#6E6961]">
                  暂未绑定任何文件或知识库
                </div>
              ) : (
                project.resources.map((res) => (
                  <div
                    key={`${res.type}:${res.id}`}
                    className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (res.type === 'file') {
                          onPreviewResourceFile(res.id, res.name);
                        }
                      }}
                      className={`flex items-center gap-2.5 min-w-0 text-left ${
                        res.type === 'file' ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      {res.type === 'collection' ? (
                        <BookOpen className="w-4 h-4 text-[#6E6961] shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#6E6961] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-[#24221F] font-medium truncate">{res.name}</p>
                        <p className="text-[11px] text-[#6E6961]">
                          {res.type === 'collection'
                            ? '知识库'
                            : res.size
                              ? `文件 · ${formatFileSize(res.size)}`
                              : '文件'}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {res.type === 'file' && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextMode = res.readMode === 'full' ? 'retrieval' : 'full';
                            const next = project.resources.map((r) =>
                              r.id === res.id && r.type === 'file' ? { ...r, readMode: nextMode as 'retrieval' | 'full' } : r,
                            );
                            void onSaveResources(project.id, next);
                          }}
                          title={
                            res.readMode === 'full'
                              ? '当前：全文直读（点击切换为检索模式）'
                              : '当前：检索模式（点击切换为全文直读）'
                          }
                          className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors cursor-pointer ${
                            res.readMode === 'full'
                              ? 'bg-[#2D2A26] text-[#FAF8F5] border-[#2D2A26]'
                              : 'bg-[#FFFFFF] text-[#6E6961] border-[#E4DFD5] hover:text-[#24221F]'
                          }`}
                        >
                          {res.readMode === 'full' ? '全文直读' : '检索'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRemoveResource(res)}
                        title="取消绑定"
                        className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#C44536] hover:bg-[#C44536]/8 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Pick from Library */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#24221F]/35 backdrop-blur-[2px] p-4"
          onClick={() => setPickerOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl shadow-[0_14px_44px_rgba(36,34,31,0.16)] overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#E6E1D8]">
              <h4 className="text-sm font-semibold text-[#24221F]">从资料库勾选关联</h4>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="p-1 rounded-lg text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-4 py-2.5 border-b border-[#EFECE6]">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-[#6E6961] absolute left-3 pointer-events-none" />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="搜索文件或知识库…"
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E1D8] rounded-lg text-[#24221F] focus:outline-none focus:border-[#2D2A26]"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {filteredKnowledge.length > 0 && (
                <div>
                  <p className="px-2 pb-1 text-[11px] font-medium text-[#6E6961]">知识库</p>
                  <div className="space-y-1">
                    {filteredKnowledge.map((kb) => {
                      const bound = project.resources.some(
                        (r) => r.type === 'collection' && r.id === kb.id,
                      );
                      return (
                        <button
                          key={kb.id}
                          type="button"
                          onClick={() =>
                            void handleToggleBindResource({
                              id: kb.id,
                              type: 'collection',
                              name: kb.name,
                              description: kb.description,
                            })
                          }
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                            bound ? 'bg-[#F4F1EB]' : 'hover:bg-[#FAF8F5]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <BookOpen className="w-4 h-4 text-[#6E6961] shrink-0" />
                            <div className="min-w-0">
                              <p className="font-medium text-[#24221F] truncate">{kb.name}</p>
                              <p className="text-[11px] text-[#6E6961] truncate">
                                {kb.fileCount} 份文档
                                {kb.description ? ` · ${kb.description}` : ''}
                              </p>
                            </div>
                          </div>
                          {bound && <Check className="w-4 h-4 text-[#2D2A26] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <p className="px-2 pb-1 text-[11px] font-medium text-[#6E6961]">已上传文件</p>
                {filteredLibFiles.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-[#6E6961]">暂无可选文件</p>
                ) : (
                  <div className="space-y-1">
                    {filteredLibFiles.map((file) => {
                      const bound = project.resources.some(
                        (r) => r.type === 'file' && r.id === file.id,
                      );
                      return (
                        <button
                          key={file.id}
                          type="button"
                          onClick={() =>
                            void handleToggleBindResource({
                              id: file.id,
                              type: 'file',
                              name: file.name,
                              size: file.size,
                              mimeType: file.mimeType,
                            })
                          }
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                            bound ? 'bg-[#F4F1EB]' : 'hover:bg-[#FAF8F5]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText className="w-4 h-4 text-[#6E6961] shrink-0" />
                            <div className="min-w-0">
                              <p className="font-medium text-[#24221F] truncate">{file.name}</p>
                              <p className="text-[11px] text-[#6E6961]">
                                {formatFileSize(file.size)}
                              </p>
                            </div>
                          </div>
                          {bound && <Check className="w-4 h-4 text-[#2D2A26] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            <div className="px-4 py-3 border-t border-[#E6E1D8] flex justify-end">
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="px-4 py-1.5 rounded-xl bg-[#2D2A26] text-[#FAF8F5] text-xs font-medium cursor-pointer"
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Delete Project Confirmation */}
      {deleteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#24221F]/35 backdrop-blur-[2px] p-4"
          onClick={() => setDeleteModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl shadow-[0_14px_44px_rgba(36,34,31,0.16)] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#C44536] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-[#24221F]">确认删除项目？</h3>
                <p className="mt-1 text-xs text-[#6E6961] leading-relaxed">
                  即将删除项目「{project.name}」。此操作不可撤销，请确认是否保留项目内的历史对话。
                </p>
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] text-xs text-[#24221F] cursor-pointer">
              <input
                type="checkbox"
                checked={deleteContents}
                onChange={(e) => setDeleteContents(e.target.checked)}
                className="mt-0.5 accent-[#C44536]"
              />
              <span className="leading-relaxed">
                同时永久删除该项目内的全部历史对话（不勾选则仅移除项目文件夹，保留对话）
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteModalOpen(false)}
                className="px-3.5 py-2 rounded-xl text-xs text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-xl bg-[#C44536] hover:bg-[#A9392C] disabled:opacity-60 text-white text-xs font-medium cursor-pointer"
              >
                {deleting ? '删除中…' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
