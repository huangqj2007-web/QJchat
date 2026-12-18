export type AuthMode = 'jwt' | 'apiKey' | 'cookie';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  profileImageUrl?: string;
}

export interface AuthSession {
  mode: AuthMode;
  token: string;
  user: AuthUser;
}

export interface ModelItem {
  id: string;
  name: string;
  ownedBy?: string;
  description?: string;
  baseModelId?: string | null;
}

export type DocumentReadMode = 'retrieval' | 'full';

export interface CitationItem {
  id: string;
  title: string;
  url: string;
  snippet?: string;
  domain?: string;
}

export interface BackendProfile {
  id: string;
  name: string;
  baseUrl: string;
  session: AuthSession | null;
}

export type ReasoningEffort = 'default' | 'none' | 'low' | 'medium' | 'high' | 'xhigh';

export interface ImageAttachment {
  id: string;
  name: string;
  dataUrl: string;
  mimeType: string;
  size: number;
}

export type FileStatus = 'uploading' | 'processing' | 'ready' | 'failed';

export interface FileAttachment {
  localId: string;
  fileId?: string;
  name: string;
  size: number;
  mimeType: string;
  status: FileStatus;
  error?: string;
  extractedText?: string;
  isEmptyText?: boolean;
  readMode?: DocumentReadMode;
}

export type MessageErrorCode =
  | 'reasoning_effort_unsupported'
  | 'image_gen_unconfigured'
  | 'generic';

export type InterruptReason = 'stopped' | 'network' | 'timeout';

export interface GeneratedImage {
  url: string;
  revisedPrompt?: string;
}

export interface MessageVariant {
  content: string;
  reasoning?: string;
  reasoningDurationMs?: number;
  model?: string;
  citations?: CitationItem[];
  createdAt: number;
}

export type TtsEngine = 'auto' | 'backend' | 'browser';

export interface TtsPreferences {
  engine: TtsEngine;
  voice: string;
  rate: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  quote?: string;
  reasoning?: string;
  reasoningDurationMs?: number;
  createdAt: number;
  model?: string;
  images?: ImageAttachment[];
  files?: FileAttachment[];
  error?: string;
  errorCode?: MessageErrorCode;
  retryModelId?: string;
  interrupted?: boolean;
  interruptedReason?: InterruptReason;
  autoTriggeredImage?: boolean;
  citations?: CitationItem[];
  variants?: MessageVariant[];
  activeVariantIndex?: number;
}

export interface ChatSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  archived?: boolean;
  folderId?: string | null;
}

export interface ChatDetail extends ChatSummary {
  model?: string;
  messages: ChatMessage[];
}

export interface ProjectResource {
  id: string;
  type: 'file' | 'collection';
  name: string;
  description?: string;
  size?: number;
  mimeType?: string;
  readMode?: DocumentReadMode;
}

export interface ProjectSummary {
  id: string;
  name: string;
  parentId: string | null;
  isExpanded: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectDetail extends ProjectSummary {
  systemPrompt: string;
  resources: ProjectResource[];
  _rawData?: Record<string, unknown>;
}

export interface LibraryFileItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeItem {
  id: string;
  name: string;
  description: string;
  fileCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryItem {
  id: string;
  content: string;
  type: 'user' | 'context';
  createdAt: number;
  updatedAt: number;
  folderId?: string | null;
}

export interface MemoryProvider {
  readonly name: string;
  list(): Promise<MemoryItem[]>;
  add(
    content: string,
    options?: { type?: 'user' | 'context'; folderId?: string | null },
  ): Promise<MemoryItem>;
  update(id: string, content: string): Promise<MemoryItem>;
  remove(id: string): Promise<void>;
}

export interface StreamCompletionParams {
  baseUrl: string;
  token: string;
  model: string;
  messages: ChatMessage[];
  customInstructions?: string;
  reasoningEffort?: ReasoningEffort;
  files?: FileAttachment[];
  extraResources?: Array<{ type: 'file' | 'collection'; id: string; readMode?: DocumentReadMode }>;
  webSearch?: boolean;
  signal?: AbortSignal;
  onToken: (delta: string) => void;
  onReasoningToken?: (delta: string) => void;
  onCitations?: (citations: CitationItem[]) => void;
}
