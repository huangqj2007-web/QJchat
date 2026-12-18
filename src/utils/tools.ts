export type ToolIconKey =
  | 'graduation'
  | 'sliders'
  | 'globe'
  | 'palette'
  | 'shield'
  | 'pen'
  | 'chart'
  | 'book'
  | 'code'
  | 'sparkles'
  | 'briefcase'
  | 'calculator';

export type ToolKind =
  | 'builtin-study'
  | 'builtin-interactive'
  | 'builtin-web'
  | 'builtin-image'
  | 'custom';

export interface ToolDefinition {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  icon: ToolIconKey;
  trigger?: string;
  systemPrompt?: string;
  kind: ToolKind;
  visible: boolean;
  isBuiltin: boolean;
}

export type ChatMode = 'chat' | 'work' | 'study';
export type BranchTarget = 'chat' | 'side' | 'work';

export const DEFAULT_WORK_MODE_PROMPT = `【工作模式指令】
当前已进入「工作模式」，请以结果与交付为绝对导向：
1. 直奔目标，去除多余寒暄、客套与铺垫。
2. 复杂任务先用简短的 Markdown 待办清单（\`- [ ]\` / \`- [x]\`）拆解关键执行步骤，便于跟踪进度。
3. 优先输出可直接使用的成品（结构化方案、完整文档、可运行代码、清晰表格或邮件/汇报正文），减少空泛建议。
4. 若缺少关键前提导致无法落地，在开头用不超过 3 条精炼问题指出，并先给出基于合理假设的可用初稿。`;

export const DEFAULT_STUDY_PROMPT = `【学习模式指令】
当前已开启学习模式，请遵循以下教学引导规则：
1. 优先用通俗的逻辑、生活化类比和直观案例讲清核心概念，再自然衔接严谨定义或数学公式。
2. 采用分步引导思考的方式，避免一开始就一股脑抛出全部结论或标准答案；先给出关键思路与启发。
3. 每讲解完一个小节，提出 1~2 道简短的检验理解小问题，等待学习者思考后再继续推进。`;

export const DEFAULT_INTERACTIVE_PROMPT = `【互动图解输出规范】
当讲解数学函数、经济曲线、金融模型、统计分布或动态规律时，请附带输出一个**单个自包含**的交互代码块，使用语言标记 \`\`\`interactive-html\`\`\`：
1. 必须仅使用原生 HTML + CSS + Vanilla JS + SVG/Canvas，**严格禁止**引入任何外部 CDN 脚本、字体或样式表。
2. **严禁使用深色/黑色背景或暗黑主题**！视觉必须无缝融入 QJchat 米白暖灰风格：页面背景 \`#FAF8F5\`、卡片/控件底 \`#FFFFFF\`、细边框 \`#E6E0D6\`、主文字与主曲线 \`#2D2A26\`、辅助文字/网格线 \`#6E6961\` / \`#D8D2C7\`、克制强调色 \`#2E7D5B\` 或 \`#B07D2B\`。
3. **禁止设置固定超高容器或内部 overflow 滚动条**，让内容按自然高度平铺（支持手机 360px 宽度，避免横向溢出），提供直观的滑块/按钮控件与实时数值反馈，让学习者可以动手探索规律。`;

export const AUTO_INTERACTIVE_HINT = `【可选互动图解提示】
仅当用户的问题涉及数学函数、金融/经济曲线、动态参数模拟且交互图能显著帮助理解时，你可以自主附带一个**单个自包含**的 \`\`\`interactive-html\`\`\` 代码块（仅原生 HTML/CSS/JS/SVG/Canvas，禁止外部 CDN，**严禁深色/黑底背景**，必须使用米白暖灰配色：背景 \`#FAF8F5\`、卡片 \`#FFFFFF\`、边框 \`#E6E0D6\`、主文字 \`#2D2A26\`，不设内部滚动条）。普通问答保持纯文字，切勿随意输出交互图。`;

export const DEFAULT_TOOLS: ToolDefinition[] = [
  {
    id: 'builtin-study',
    name: '学习模式',
    shortLabel: '学习',
    description: '先讲直觉再讲公式，分步引导思考并附检验小题',
    icon: 'graduation',
    trigger: '@study',
    systemPrompt: DEFAULT_STUDY_PROMPT,
    kind: 'builtin-study',
    visible: false,
    isBuiltin: true,
  },
  {
    id: 'builtin-interactive',
    name: '互动图解',
    shortLabel: '图解',
    description: '生成可拖拽滑块/参数的米白风格交互式演示图',
    icon: 'sliders',
    trigger: '@widget',
    systemPrompt: DEFAULT_INTERACTIVE_PROMPT,
    kind: 'builtin-interactive',
    visible: true,
    isBuiltin: true,
  },
  {
    id: 'builtin-web',
    name: '联网搜索',
    shortLabel: '联网',
    description: '开启后端实时网页检索并在回复底部附带来源引用',
    icon: 'globe',
    trigger: '@web',
    kind: 'builtin-web',
    visible: true,
    isBuiltin: true,
  },
  {
    id: 'builtin-image',
    name: '画图',
    shortLabel: '画图',
    description: '直接调用后端图像生成引擎绘制插画、海报或照片',
    icon: 'palette',
    trigger: '@draw',
    kind: 'builtin-image',
    visible: true,
    isBuiltin: true,
  },
];

export const TOOL_ICON_OPTIONS: Array<{ key: ToolIconKey; label: string }> = [
  { key: 'sparkles', label: '星光' },
  { key: 'shield', label: '盾牌' },
  { key: 'pen', label: '润色' },
  { key: 'chart', label: '图表' },
  { key: 'book', label: '阅读' },
  { key: 'code', label: '代码' },
  { key: 'briefcase', label: '商务' },
  { key: 'calculator', label: '计算' },
  { key: 'graduation', label: '学习' },
  { key: 'sliders', label: '滑块' },
  { key: 'globe', label: '网络' },
  { key: 'palette', label: '画板' },
];

/**
 * Detects whether a user prompt clearly expresses an intent to generate an image/illustration/poster/photo,
 * while explicitly excluding technical diagrams, flowcharts, and math/curve plots.
 */
export function detectAutoImageIntent(prompt: string): boolean {
  const text = prompt.trim();
  if (!text || text.length > 300) return false;

  // Exclude diagrams, flowcharts, charts, and math plots
  const excludedRe =
    /(?:流程图|架构图|时序图|序列图|思维导图|脑图|甘特图|ER图|类图|状态图|泳道图|用例图|函数图|曲线图|折线图|柱状图|条形图|饼图|散点图|雷达图|K线图|示意图|拓扑图|结构图|关系图|组织图|对比图|uml|mermaid|graphviz|svg|表格|interactive-html)/i;
  if (excludedRe.test(text)) return false;

  // Match clear image/illustration drawing/generation phrasing
  const drawVerbObjectRe =
    /(?:^|[，。！？\s])(?:请|帮我|给我|帮忙|麻烦)?(?:画|绘制|手绘|生成|创作|做|来|出)(?:一张|一幅|一个个|一个|张|幅|个|几张|两张)?(?:.{0,18}?)(?:插画|海报|照片|摄影|壁纸|头像|图标|logo|漫画|二次元|素描|油画|水彩|国画|像素画|扁平风|极简风|图片|图像|画作|风景图|封面图|表情包|效果图|渲染图)/i;
  if (drawVerbObjectRe.test(text)) return true;

  // Also match direct "画一张..." / "画个..." / "draw a ..." when not a diagram
  const directDrawRe = /^(?:请|帮我|给我|麻烦)?(?:画|绘制)(?:一张|一幅|一个|张|幅|个)\s*\S+/i;
  if (directDrawRe.test(text)) return true;

  const enDrawRe = /^(?:please\s+)?(?:draw|paint|generate|create)\s+(?:an?\s+)?(?:\w+\s+){0,3}(?:image|picture|photo|illustration|poster|wallpaper|painting|sketch|avatar)\b/i;
  if (enDrawRe.test(text)) return true;

  return false;
}
