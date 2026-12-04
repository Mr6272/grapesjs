import type { Editor } from 'grapesjs';
import { AI_EVENTS, type AiApprovalRequest, type AiCopilotOptions } from './types';
import { AiCopilot } from './copilot';
import { MockProvider, OpenAiCompatibleProvider } from './providers';

const STORAGE_KEY = 'grapesjs-ai:settings';

interface StoredSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  autoApprove: boolean;
  collapsed?: boolean;
}

const DEFAULT_SETTINGS: StoredSettings = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  autoApprove: false,
};

const el = (tag: string, attrs: Record<string, string> = {}, html = '') => {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (html) node.innerHTML = html;
  return node;
};

/**
 * Floating chat panel. Pure DOM, no framework dependency, styled with one injected style tag.
 * Owns the approval cards that make the human-in-the-loop gate concrete.
 */
export class AiPanel {
  private editor: Editor;
  private copilot: AiCopilot;
  private settings: StoredSettings;
  private root: HTMLElement;
  private log!: HTMLElement;
  private input!: HTMLTextAreaElement;
  private settingsBox!: HTMLElement;
  private sendBtn!: HTMLButtonElement;
  private reopenBtn!: HTMLButtonElement;
  private collapsed = false;

  constructor(editor: Editor, copilot: AiCopilot, opts: AiCopilotOptions) {
    this.editor = editor;
    this.copilot = copilot;
    this.settings = { ...DEFAULT_SETTINGS, ...this.loadSettings() };
    this.collapsed = this.loadSettings().collapsed === true;

    this.root = el('div', { class: 'gjs-ai' });
    this.build();
    this.wireEditorEvents();

    // Never default to editor.getContainer(): GrapesJS renders into that element and clears
    // it during its own render, wiping anything a plugin appended during init. Body keeps the
    // panel outside the editor's render tree; body padding shifts the editor instead of overlaying it.
    const target =
      (typeof opts.container === 'string' ? document.querySelector(opts.container) : opts.container) ||
      document.body;
    target.appendChild(this.root);

    this.reopenBtn = el('button', { class: 'gjs-ai__reopen', title: '展开 AI 协作助手' }, 'AI') as HTMLButtonElement;
    this.reopenBtn.addEventListener('click', () => this.setCollapsed(false));
    document.body.appendChild(this.reopenBtn);

    this.applyCollapsed();

    copilot.setApprovalHandler((req) => this.showApproval(req));
    copilot.setAutoApprove(this.settings.autoApprove);
  }

  destroy() {
    this.root.remove();
    this.reopenBtn.remove();
    document.body.classList.remove('gjs-ai-open');
  }

  private setCollapsed(value: boolean) {
    this.collapsed = value;
    this.settings.collapsed = value;
    this.saveSettings();
    this.applyCollapsed();
  }

  private applyCollapsed() {
    this.root.classList.toggle('gjs-ai--collapsed', this.collapsed);
    this.reopenBtn.hidden = !this.collapsed;
    document.body.classList.toggle('gjs-ai-open', !this.collapsed);
    // Body width changed but no window resize fired: make GrapesJS reflow the canvas and tools.
    requestAnimationFrame(() => this.editor.refresh());
    setTimeout(() => this.editor.refresh(), 240);
  }

  private loadSettings(): Partial<StoredSettings> {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  }

  private saveSettings() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
  }

  private build() {
    const style = el('style');
    style.textContent = CSS;
    this.root.appendChild(style);

    const header = el('div', { class: 'gjs-ai__header' });
    header.appendChild(el('span', { class: 'gjs-ai__title' }, 'AI 协作助手'));
    const actions = el('div', { class: 'gjs-ai__header-actions' });
    const gear = el('button', { class: 'gjs-ai__icon-btn', title: '模型设置' }, '⚙');
    gear.addEventListener('click', () => {
      this.settingsBox.hidden = !this.settingsBox.hidden;
    });
    const close = el('button', { class: 'gjs-ai__icon-btn', title: '收起面板' }, '✕');
    close.addEventListener('click', () => this.setCollapsed(true));
    actions.appendChild(gear);
    actions.appendChild(close);
    header.appendChild(actions);
    this.root.appendChild(header);

    this.settingsBox = this.buildSettings();
    this.root.appendChild(this.settingsBox);

    this.log = el('div', { class: 'gjs-ai__log' });
    this.root.appendChild(this.log);

    const composer = el('div', { class: 'gjs-ai__composer' });
    this.input = document.createElement('textarea');
    this.input.placeholder = '描述你想改的地方，例如：给选中的按钮加圆角并改成蓝色';
    this.input.rows = 3;
    this.input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        this.submit();
      }
    });
    composer.appendChild(this.input);

    this.sendBtn = el('button', { class: 'gjs-ai__send' }, '发送') as HTMLButtonElement;
    this.sendBtn.addEventListener('click', () => this.submit());
    composer.appendChild(this.sendBtn);
    this.root.appendChild(composer);

    this.appendLine('system', '已就绪。默认使用离线 Mock 模型；在 ⚙ 设置中填入 OpenAI 兼容接口后切换到真实大模型。');
  }

  private buildSettings(): HTMLElement {
    const box = el('div', { class: 'gjs-ai__settings' });
    box.hidden = true;

    const fields: Array<[keyof StoredSettings, string, string]> = [
      ['baseUrl', 'Base URL', 'https://api.openai.com/v1'],
      ['apiKey', 'API Key', 'sk-...'],
      ['model', 'Model', 'gpt-4o-mini'],
    ];

    fields.forEach(([key, label, placeholder]) => {
      const wrap = el('label', { class: 'gjs-ai__field' });
      wrap.appendChild(el('span', {}, label));
      const input = document.createElement('input');
      input.value = String(this.settings[key] || '');
      input.placeholder = placeholder;
      if (key === 'apiKey') input.type = 'password';
      input.addEventListener('input', () => {
        (this.settings[key] as string) = input.value;
      });
      wrap.appendChild(input);
      box.appendChild(wrap);
    });

    const auto = el('label', { class: 'gjs-ai__field gjs-ai__field--row' });
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = this.settings.autoApprove;
    checkbox.addEventListener('change', () => {
      this.settings.autoApprove = checkbox.checked;
      this.copilot.setAutoApprove(checkbox.checked);
      this.saveSettings();
    });
    auto.appendChild(checkbox);
    auto.appendChild(el('span', {}, '自动批准修改（跳过人工确认）'));
    box.appendChild(auto);

    const save = el('button', { class: 'gjs-ai__send' }, '保存并切换模型');
    save.addEventListener('click', () => {
      this.saveSettings();
      if (this.settings.apiKey) {
        this.copilot.setProvider(
          new OpenAiCompatibleProvider({
            baseUrl: this.settings.baseUrl,
            apiKey: this.settings.apiKey,
            model: this.settings.model,
          }),
        );
        this.appendLine('system', `已切换到 OpenAI 兼容模型：${this.settings.model}`);
      } else {
        this.copilot.setProvider(new MockProvider());
        this.appendLine('system', '未填写 API Key，回退到离线 Mock 模型。');
      }
      box.hidden = true;
    });
    box.appendChild(save);
    return box;
  }

  private wireEditorEvents() {
    this.editor.on(AI_EVENTS.toolStart, ({ toolCall }: any) => {
      this.appendLine('tool', `🔧 调用工具 ${toolCall.name}${toolCall.preview ? `：${toolCall.preview}` : ''}`);
    });
    this.editor.on(AI_EVENTS.toolEnd, ({ toolCall, result, error }: any) => {
      if (error) {
        this.appendLine('tool error', `❌ ${toolCall.name} 失败：${(error as Error).message}`);
      } else if (typeof result === 'string' && result.includes('"skipped"')) {
        // rejected approvals are rendered by the card itself
      } else {
        this.appendLine('tool ok', `✅ ${toolCall.name} 完成`);
      }
    });
    this.editor.on(AI_EVENTS.error, ({ error }: any) => {
      this.appendLine('error', `⚠ ${(error as Error)?.message || error}`);
    });
  }

  private async submit() {
    const text = this.input.value.trim();
    if (!text || this.copilot.isRunning()) return;
    this.input.value = '';
    this.appendLine('user', text);
    this.setBusy(true);
    try {
      const reply = await this.copilot.send(text);
      if (reply) this.appendLine('assistant', reply);
    } catch (err) {
      this.appendLine('error', `⚠ ${(err as Error).message}`);
    } finally {
      this.setBusy(false);
    }
  }

  private setBusy(busy: boolean) {
    this.sendBtn.disabled = busy;
    this.input.disabled = busy;
    this.sendBtn.textContent = busy ? '思考中…' : '发送';
  }

  private appendLine(kind: string, text: string) {
    const row = el('div', { class: `gjs-ai__msg gjs-ai__msg--${kind}` });
    row.textContent = text;
    this.log.appendChild(row);
    this.log.scrollTop = this.log.scrollHeight;
  }

  private showApproval(request: AiApprovalRequest) {
    const { toolCall, resolve } = request;
    const card = el('div', { class: 'gjs-ai__approval' });
    card.appendChild(el('div', { class: 'gjs-ai__approval-title' }, `等待确认：${toolCall.name}`));
    if (toolCall.preview) card.appendChild(el('div', { class: 'gjs-ai__approval-preview' }, toolCall.preview));

    const editor = document.createElement('textarea');
    editor.className = 'gjs-ai__approval-args';
    editor.value = JSON.stringify(toolCall.arguments, null, 2);
    card.appendChild(editor);

    const actions = el('div', { class: 'gjs-ai__approval-actions' });
    const approve = el('button', { class: 'gjs-ai__send' }, '批准修改') as HTMLButtonElement;
    const reject = el('button', { class: 'gjs-ai__btn-ghost' }, '拒绝') as HTMLButtonElement;

    const close = () => card.remove();
    approve.addEventListener('click', () => {
      let args = toolCall.arguments;
      try {
        args = JSON.parse(editor.value);
      } catch {
        editor.classList.add('gjs-ai__approval-args--bad');
        return;
      }
      close();
      resolve({ approved: true, arguments: args });
    });
    reject.addEventListener('click', () => {
      close();
      resolve({ approved: false, reason: 'Rejected in panel' });
    });
    actions.appendChild(approve);
    actions.appendChild(reject);
    card.appendChild(actions);
    this.log.appendChild(card);
    this.log.scrollTop = this.log.scrollHeight;
  }
}

const PANEL_WIDTH = 340;

const CSS = `
/* Reserve space while open so the panel never overlaps GrapesJS's own side panels. */
body.gjs-ai-open { padding-right: ${PANEL_WIDTH}px; }
.gjs-ai {
  position: fixed;
  right: 0;
  top: 0;
  bottom: 0;
  width: ${PANEL_WIDTH}px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border-left: 1px solid #d9d9d9;
  box-shadow: -6px 0 20px rgba(0,0,0,.10);
  font: 13px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
  color: #222;
  overflow: hidden;
  transition: transform .22s ease;
}
.gjs-ai--collapsed { transform: translateX(100%); }
.gjs-ai__reopen {
  position: fixed;
  right: 0;
  top: 120px;
  z-index: 21;
  writing-mode: vertical-rl;
  padding: 14px 7px;
  border: 0;
  border-radius: 8px 0 0 8px;
  background: #1e1e1e;
  color: #fff;
  font: 600 13px system-ui, sans-serif;
  letter-spacing: 2px;
  cursor: pointer;
  box-shadow: -3px 3px 10px rgba(0,0,0,.18);
}
.gjs-ai__header { display:flex; align-items:center; justify-content:space-between; padding:10px 12px; background:#1e1e1e; color:#fff; }
.gjs-ai__header-actions { display:flex; gap:4px; }
.gjs-ai__title { font-weight:600; }
.gjs-ai__icon-btn { background:transparent; border:0; color:#fff; cursor:pointer; font-size:15px; padding:2px 6px; border-radius:4px; }
.gjs-ai__icon-btn:hover { background:rgba(255,255,255,.15); }
.gjs-ai__settings { padding:10px 12px; border-bottom:1px solid #eee; background:#fafafa; display:flex; flex-direction:column; gap:8px; }
.gjs-ai__field { display:flex; flex-direction:column; gap:3px; font-size:12px; color:#555; }
.gjs-ai__field--row { flex-direction:row; align-items:center; gap:6px; }
.gjs-ai__field input { padding:6px 8px; border:1px solid #ccc; border-radius:6px; font:inherit; }
.gjs-ai__log { flex:1; overflow:auto; padding:10px 12px; display:flex; flex-direction:column; gap:8px; background:#fff; }
.gjs-ai__msg { padding:7px 10px; border-radius:8px; white-space:pre-wrap; word-break:break-word; }
.gjs-ai__msg--user { background:#e8f0fe; align-self:flex-end; max-width:90%; }
.gjs-ai__msg--assistant { background:#f3f3f3; max-width:95%; }
.gjs-ai__msg--system { background:#fff8e1; color:#6d5600; font-size:12px; }
.gjs-ai__msg--tool { background:#eef7ee; color:#1d5c27; font-family:monospace; font-size:12px; }
.gjs-ai__msg--error { background:#fdecea; color:#8a1c12; }
.gjs-ai__composer { border-top:1px solid #eee; padding:10px 12px; display:flex; flex-direction:column; gap:8px; background:#fafafa; }
.gjs-ai__composer textarea { resize:none; border:1px solid #ccc; border-radius:6px; padding:8px; font:inherit; }
.gjs-ai__send { background:#1e1e1e; color:#fff; border:0; border-radius:6px; padding:8px 12px; cursor:pointer; font:inherit; }
.gjs-ai__send:disabled { opacity:.6; cursor:default; }
.gjs-ai__btn-ghost { background:#fff; color:#333; border:1px solid #ccc; border-radius:6px; padding:8px 12px; cursor:pointer; font:inherit; }
.gjs-ai__approval { border:1px solid #f0c36d; background:#fffaf0; border-radius:8px; padding:10px; display:flex; flex-direction:column; gap:8px; }
.gjs-ai__approval-title { font-weight:600; color:#6d4c00; }
.gjs-ai__approval-preview { font-size:12px; color:#7a5b12; }
.gjs-ai__approval-args { width:100%; box-sizing:border-box; min-height:90px; font:11px/1.4 monospace; border:1px solid #e0c98f; border-radius:6px; padding:6px; }
.gjs-ai__approval-args--bad { border-color:#d33; }
.gjs-ai__approval-actions { display:flex; gap:8px; }
`;
