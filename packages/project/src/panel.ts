import type { Editor, Page } from 'grapesjs';
import { ProjectManager } from './manager';
import { PROJECT_EVENTS, type ProjectManagerOptions, type ProjectMeta } from './types';

const el = (tag: string, attrs: Record<string, string> = {}, html = '') => {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (html) node.innerHTML = html;
  return node;
};

const STORAGE_KEY = 'grapesjs-project:ui';

/**
 * Left sidebar: project switcher on top, tabbed file tree for pages and image assets.
 * Mounts on document.body (the editor container is cleared during GrapesJS render) and
 * reserves body padding-left so it never overlaps the editor's own panels.
 */
export class ProjectPanel {
  private editor: Editor;
  private manager: ProjectManager;
  private root: HTMLElement;
  private reopenBtn!: HTMLButtonElement;
  private projectSelect!: HTMLSelectElement;
  private pageList!: HTMLElement;
  private assetGrid!: HTMLElement;
  private tabPages!: HTMLElement;
  private tabAssets!: HTMLElement;
  private btnPages!: HTMLButtonElement;
  private btnAssets!: HTMLButtonElement;
  private collapsed = false;

  constructor(editor: Editor, manager: ProjectManager, opts: ProjectManagerOptions) {
    this.editor = editor;
    this.manager = manager;
    this.collapsed = this.loadUi().collapsed === true;

    this.root = el('div', { class: 'gjs-pj' });
    this.build();
    this.wireEvents();

    const target =
      (typeof opts.container === 'string' ? document.querySelector(opts.container) : opts.container) ||
      document.body;
    target.appendChild(this.root);

    this.reopenBtn = el('button', { class: 'gjs-pj__reopen', title: '展开工程面板' }, '工程') as HTMLButtonElement;
    this.reopenBtn.addEventListener('click', () => this.setCollapsed(false));
    document.body.appendChild(this.reopenBtn);

    this.applyCollapsed();
  }

  destroy() {
    this.root.remove();
    this.reopenBtn.remove();
    document.body.classList.remove('gjs-project-open');
  }

  private loadUi(): { collapsed?: boolean } {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  }

  private saveUi() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ collapsed: this.collapsed }));
  }

  private setCollapsed(value: boolean) {
    this.collapsed = value;
    this.saveUi();
    this.applyCollapsed();
  }

  private applyCollapsed() {
    this.root.classList.toggle('gjs-pj--collapsed', this.collapsed);
    this.reopenBtn.hidden = !this.collapsed;
    document.body.classList.toggle('gjs-project-open', !this.collapsed);
    requestAnimationFrame(() => this.editor.refresh());
    setTimeout(() => this.editor.refresh(), 240);
  }

  private build() {
    this.root.appendChild(el('style', {}, CSS));

    const header = el('div', { class: 'gjs-pj__header' });
    header.appendChild(el('span', { class: 'gjs-pj__title' }, '工程'));
    const close = el('button', { class: 'gjs-pj__icon-btn', title: '收起面板' }, '✕');
    close.addEventListener('click', () => this.setCollapsed(true));
    header.appendChild(close);
    this.root.appendChild(header);

    this.root.appendChild(this.buildProjectSection());

    const tabs = el('div', { class: 'gjs-pj__tabs' });
    this.btnPages = el('button', { class: 'gjs-pj__tab is-active' }, '页面') as HTMLButtonElement;
    this.btnAssets = el('button', { class: 'gjs-pj__tab' }, '资源') as HTMLButtonElement;
    this.btnPages.addEventListener('click', () => this.switchTab('pages'));
    this.btnAssets.addEventListener('click', () => this.switchTab('assets'));
    tabs.appendChild(this.btnPages);
    tabs.appendChild(this.btnAssets);
    this.root.appendChild(tabs);

    this.tabPages = el('div', { class: 'gjs-pj__tabpane' });
    this.pageList = el('div', { class: 'gjs-pj__list' });
    this.tabPages.appendChild(this.pageList);
    const addPage = el('button', { class: 'gjs-pj__add' }, '+ 新建页面');
    addPage.addEventListener('click', () => {
      const name = window.prompt('页面名称', `page-${this.editor.Pages.getAll().length + 1}.html`);
      if (name) {
        this.manager.addPage(name);
        this.renderPages();
      }
    });
    this.tabPages.appendChild(addPage);
    this.root.appendChild(this.tabPages);

    this.tabAssets = el('div', { class: 'gjs-pj__tabpane', hidden: '' });
    const upload = el('label', { class: 'gjs-pj__add' }, '＋ 上传图片');
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.multiple = true;
    fileInput.hidden = true;
    fileInput.addEventListener('change', async () => {
      const files = Array.from(fileInput.files || []);
      for (const file of files) {
        try {
          await this.manager.addAsset(file);
        } catch (e) {
          window.alert((e as Error).message);
        }
      }
      fileInput.value = '';
      this.renderAssets();
    });
    upload.appendChild(fileInput);
    this.tabAssets.appendChild(upload);
    this.assetGrid = el('div', { class: 'gjs-pj__assets' });
    this.tabAssets.appendChild(this.assetGrid);
    this.root.appendChild(this.tabAssets);
  }

  private buildProjectSection(): HTMLElement {
    const section = el('div', { class: 'gjs-pj__projects' });
    this.projectSelect = document.createElement('select');
    this.projectSelect.className = 'gjs-pj__select';
    this.projectSelect.addEventListener('change', () => this.manager.openProject(this.projectSelect.value));
    section.appendChild(this.projectSelect);

    const row = el('div', { class: 'gjs-pj__btn-row' });
    const mkBtn = (label: string, title: string, fn: () => unknown | Promise<unknown>) => {
      const b = el('button', { class: 'gjs-pj__mini', title }, label);
      b.addEventListener('click', () => Promise.resolve(fn()).catch((e) => window.alert(e.message)));
      return b;
    };
    row.appendChild(mkBtn('新建', '新建工程', async () => {
      const name = window.prompt('工程名称', '未命名工程');
      if (name) {
        await this.manager.createProject(name, this.editor.getProjectData());
        await this.manager.saveProject(name);
        this.renderProjects();
      }
    }));
    row.appendChild(mkBtn('保存', '立即保存', () => this.manager.saveProject()));
    row.appendChild(mkBtn('复制', '复制当前工程', async () => {
      const id = this.manager.getCurrentId();
      if (id) {
        await this.manager.duplicateProject(id);
        this.renderProjects();
      }
    }));
    row.appendChild(mkBtn('导出', '导出 .grapes.json 文件', async () => {
      const file = await this.manager.exportProject();
      this.download(file.name, file.content, file.mime);
    }));
    row.appendChild(mkBtn('导入', '从 .grapes.json 导入', () => this.pickImportFile()));
    row.appendChild(mkBtn('删除', '删除当前工程', async () => {
      const id = this.manager.getCurrentId();
      if (id && window.confirm('确定删除当前工程？此操作不可恢复。')) {
        await this.manager.deleteProject(id);
        this.renderProjects();
      }
    }));
    section.appendChild(row);
    return section;
  }

  private switchTab(tab: 'pages' | 'assets') {
    const isPages = tab === 'pages';
    this.btnPages.classList.toggle('is-active', isPages);
    this.btnAssets.classList.toggle('is-active', !isPages);
    this.tabPages.hidden = !isPages;
    this.tabAssets.hidden = isPages;
    if (!isPages) this.renderAssets();
  }

  private wireEvents() {
    this.editor.on('page:add page:remove page:select', () => this.renderPages());
    this.editor.on(PROJECT_EVENTS.projectOpen, () => {
      this.renderProjects();
      this.renderPages();
    });
    this.editor.on(PROJECT_EVENTS.projectSave, () => this.renderProjects());
    this.editor.on(PROJECT_EVENTS.assetAdd, () => this.renderAssets());
  }

  async renderProjects() {
    const metas = await this.manager.listProjects();
    const current = this.manager.getCurrentId();
    this.projectSelect.innerHTML = '';
    metas.forEach((m: ProjectMeta) => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.name;
      opt.selected = m.id === current;
      this.projectSelect.appendChild(opt);
    });
  }

  private renderPages() {
    this.pageList.innerHTML = '';
    const selectedId = this.editor.Pages.getSelected()?.getId();
    this.editor.Pages.getAll().forEach((page: Page) => {
      const row = el('div', { class: 'gjs-pj__file' + (page.getId() === selectedId ? ' is-active' : '') });
      const label = el('span', { class: 'gjs-pj__file-name', title: '点击切换页面' }, page.getName());
      label.addEventListener('click', () => this.manager.selectPage(page.getId()));
      row.appendChild(label);

      const actions = el('span', { class: 'gjs-pj__file-actions' });
      const rename = el('button', { title: '重命名' }, '✎');
      rename.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const name = window.prompt('新页面名称', page.getName());
        if (name) this.manager.renamePage(page.getId(), name);
      });
      const del = el('button', { title: '删除页面' }, '🗑');
      del.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (window.confirm(`删除页面「${page.getName()}」？`)) this.manager.removePage(page.getId());
      });
      actions.appendChild(rename);
      actions.appendChild(del);
      row.appendChild(actions);
      this.pageList.appendChild(row);
    });
  }

  private async renderAssets() {
    this.assetGrid.innerHTML = '';
    const assets = await this.manager.listAssets();
    if (!assets.length) {
      this.assetGrid.appendChild(el('div', { class: 'gjs-pj__empty' }, '还没有图片资源'));
      return;
    }
    assets.forEach((a) => {
      const card = el('div', { class: 'gjs-pj__asset', title: `${a.name}\n点击插入到选中位置` });
      const img = document.createElement('img');
      img.src = a.src;
      img.addEventListener('click', () => this.manager.insertAsset(a.src));
      card.appendChild(img);
      const cap = el('div', { class: 'gjs-pj__asset-cap' });
      cap.appendChild(el('span', {}, a.name.length > 14 ? a.name.slice(0, 13) + '…' : a.name));
      const del = el('button', { title: '删除资源' }, '✕');
      del.addEventListener('click', () => {
        if (window.confirm(`删除资源「${a.name}」？`)) this.manager.removeAsset(a.id).then(() => this.renderAssets());
      });
      cap.appendChild(del);
      card.appendChild(cap);
      this.assetGrid.appendChild(card);
    });
  }

  private pickImportFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (file) {
        try {
          await this.manager.importProject(file);
          this.renderProjects();
        } catch (e) {
          window.alert((e as Error).message);
        }
      }
    });
    input.click();
  }

  private download(name: string, content: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }
}

const CSS = `
body.gjs-project-open { padding-left: 260px; }
.gjs-pj {
  position: fixed; left: 0; top: 0; bottom: 0; width: 260px; z-index: 20;
  display: flex; flex-direction: column; background: #fff;
  border-right: 1px solid #d9d9d9; box-shadow: 4px 0 16px rgba(0,0,0,.08);
  font: 13px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #222;
  transition: transform .22s ease;
}
.gjs-pj--collapsed { transform: translateX(-100%); }
.gjs-pj__reopen {
  position: fixed; left: 0; top: 120px; z-index: 21; writing-mode: vertical-rl;
  padding: 14px 7px; border: 0; border-radius: 0 8px 8px 0; background: #1e1e1e; color: #fff;
  font: 600 13px system-ui, sans-serif; letter-spacing: 2px; cursor: pointer;
  box-shadow: 3px 3px 10px rgba(0,0,0,.18);
}
.gjs-pj__header { display:flex; align-items:center; justify-content:space-between; padding:10px 12px; background:#1e1e1e; color:#fff; }
.gjs-pj__title { font-weight:600; }
.gjs-pj__icon-btn { background:transparent; border:0; color:#fff; cursor:pointer; padding:2px 6px; border-radius:4px; }
.gjs-pj__icon-btn:hover { background:rgba(255,255,255,.15); }
.gjs-pj__projects { padding:10px 12px; border-bottom:1px solid #eee; display:flex; flex-direction:column; gap:8px; }
.gjs-pj__select { padding:6px 8px; border:1px solid #ccc; border-radius:6px; font:inherit; width:100%; box-sizing:border-box; }
.gjs-pj__btn-row { display:flex; flex-wrap:wrap; gap:5px; }
.gjs-pj__mini { flex:1 1 30%; padding:5px 4px; border:1px solid #ccc; background:#fafafa; border-radius:6px; cursor:pointer; font:inherit; }
.gjs-pj__mini:hover { background:#eee; }
.gjs-pj__tabs { display:flex; border-bottom:1px solid #eee; }
.gjs-pj__tab { flex:1; padding:9px; border:0; background:transparent; cursor:pointer; font:inherit; color:#666; border-bottom:2px solid transparent; }
.gjs-pj__tab.is-active { color:#111; font-weight:600; border-bottom-color:#1e1e1e; }
.gjs-pj__tabpane { flex:1; overflow:auto; padding:10px 12px; display:flex; flex-direction:column; gap:8px; }
.gjs-pj__list { display:flex; flex-direction:column; gap:4px; }
.gjs-pj__file { display:flex; align-items:center; justify-content:space-between; padding:7px 9px; border-radius:7px; cursor:pointer; border:1px solid transparent; }
.gjs-pj__file:hover { background:#f5f5f5; }
.gjs-pj__file.is-active { background:#e8f0fe; border-color:#c3d4f5; }
.gjs-pj__file-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.gjs-pj__file-actions { display:none; gap:2px; flex-shrink:0; }
.gjs-pj__file:hover .gjs-pj__file-actions { display:flex; }
.gjs-pj__file-actions button { border:0; background:transparent; cursor:pointer; padding:2px 4px; border-radius:4px; }
.gjs-pj__file-actions button:hover { background:#e0e0e0; }
.gjs-pj__add { text-align:center; padding:9px; border:1px dashed #aaa; border-radius:7px; background:#fafafa; cursor:pointer; font:inherit; }
.gjs-pj__add:hover { background:#f0f0f0; }
.gjs-pj__assets { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.gjs-pj__asset { border:1px solid #e5e5e5; border-radius:8px; overflow:hidden; background:#fff; }
.gjs-pj__asset img { width:100%; height:80px; object-fit:cover; display:block; cursor:pointer; }
.gjs-pj__asset-cap { display:flex; align-items:center; justify-content:space-between; padding:4px 6px; font-size:11px; gap:4px; }
.gjs-pj__asset-cap span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.gjs-pj__asset-cap button { border:0; background:transparent; cursor:pointer; color:#a33; flex-shrink:0; }
.gjs-pj__empty { color:#999; font-size:12px; text-align:center; padding:20px 0; }
`;
