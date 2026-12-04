import type { Editor, ProjectData } from 'grapesjs';
import { ProjectDb } from './idb';
import { PROJECT_EVENTS, type AssetRecord, type ProjectManagerOptions, type ProjectMeta, type ProjectRecord } from './types';

const DEFAULT_DB = 'grapesjs-projects';
const DEFAULT_AUTOSAVE = 1500;
const EXPORT_VERSION = 1;

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/**
 * Owns the project lifecycle on top of GrapesJS: named projects in IndexedDB, autosave,
 * page-file operations delegated to editor.Pages, and image assets shared across projects.
 */
export class ProjectManager {
  readonly db: ProjectDb;
  private editor: Editor;
  private autosaveMs: number;
  private currentId: string | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saving = false;

  constructor(editor: Editor, opts: ProjectManagerOptions = {}) {
    this.editor = editor;
    this.db = new ProjectDb(opts.dbName || DEFAULT_DB);
    this.autosaveMs = opts.autosaveMs === undefined ? DEFAULT_AUTOSAVE : opts.autosaveMs;
  }

  /** Open the database and make sure at least one project exists. Call once after construction. */
  async init() {
    const metas = await this.listProjects();
    if (!metas.length) {
      await this.createProject('未命名工程');
    } else {
      await this.openProject(metas[0].id);
    }
    if (this.autosaveMs > 0) {
      // 'update' fires on any project change: component edits, styles, page switches...
      this.editor.on('update', () => this.scheduleAutosave());
    }
  }

  getCurrentId() {
    return this.currentId;
  }

  // ---- projects -------------------------------------------------------------------------------

  async listProjects(): Promise<ProjectMeta[]> {
    const records = await this.db.listProjects();
    return records.map(({ id, name, createdAt, updatedAt }) => ({ id, name, createdAt, updatedAt }));
  }

  async createProject(name: string, data?: ProjectData): Promise<ProjectMeta> {
    const now = Date.now();
    const record: ProjectRecord = {
      id: uid(),
      name: name.trim() || '未命名工程',
      data: data || this.editor.getProjectData(),
      createdAt: now,
      updatedAt: now,
    };
    await this.db.putProject(record);
    this.currentId = record.id;
    this.editor.trigger(PROJECT_EVENTS.projectCreate, record);
    return this.toMeta(record);
  }

  async openProject(id: string): Promise<ProjectRecord> {
    const record = await this.db.getProject(id);
    if (!record) throw new Error(`Project "${id}" does not exist`);
    this.currentId = record.id;
    this.editor.loadProjectData(record.data);
    this.editor.trigger(PROJECT_EVENTS.projectOpen, record);
    return record;
  }

  /** Persist the live editor state onto the current project record. */
  async saveProject(name?: string): Promise<ProjectMeta> {
    if (!this.currentId) throw new Error('No project is open');
    const existing = await this.db.getProject(this.currentId);
    if (!existing) throw new Error(`Project "${this.currentId}" disappeared from storage`);
    this.saving = true;
    try {
      const record: ProjectRecord = {
        ...existing,
        name: name?.trim() || existing.name,
        data: this.editor.getProjectData(),
        updatedAt: Date.now(),
      };
      await this.db.putProject(record);
      this.editor.trigger(PROJECT_EVENTS.projectSave, this.toMeta(record));
      return this.toMeta(record);
    } finally {
      this.saving = false;
    }
  }

  async renameProject(id: string, name: string): Promise<ProjectMeta> {
    const record = await this.db.getProject(id);
    if (!record) throw new Error(`Project "${id}" does not exist`);
    const updated = { ...record, name: name.trim() || record.name, updatedAt: Date.now() };
    await this.db.putProject(updated);
    return this.toMeta(updated);
  }

  async duplicateProject(id: string): Promise<ProjectMeta> {
    const source = await this.db.getProject(id);
    if (!source) throw new Error(`Project "${id}" does not exist`);
    const now = Date.now();
    const copy: ProjectRecord = {
      ...source,
      id: uid(),
      name: `${source.name} 副本`,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.putProject(copy);
    return this.toMeta(copy);
  }

  async deleteProject(id: string): Promise<void> {
    const metas = await this.listProjects();
    if (metas.length <= 1) throw new Error('至少保留一个工程');
    await this.db.deleteProject(id);
    if (this.currentId === id) {
      const rest = await this.listProjects();
      await this.openProject(rest[0].id);
    }
    this.editor.trigger(PROJECT_EVENTS.projectRemove, { id });
  }

  /** Serialize one project (defaults to the current one) as a portable JSON file payload. */
  async exportProject(id?: string): Promise<{ name: string; content: string; mime: string }> {
    const targetId = id || this.currentId;
    const record = targetId ? await this.db.getProject(targetId) : undefined;
    if (!record) throw new Error('No project to export');
    const payload = { format: 'grapesjs-project', version: EXPORT_VERSION, exportedAt: Date.now(), ...record };
    return {
      name: `${record.name.replace(/[\\/:*?"<>|]/g, '_')}.grapes.json`,
      content: JSON.stringify(payload, null, 2),
      mime: 'application/json',
    };
  }

  /** Validate and store an exported JSON file, then open it. */
  async importProject(file: File): Promise<ProjectMeta> {
    const text = await file.text();
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('文件不是合法的 JSON');
    }
    const data: ProjectData | undefined = parsed?.data;
    if (!data || (!Array.isArray(data.pages) && !data.styles)) {
      throw new Error('缺少 GrapesJS 工程数据（pages/styles）');
    }
    const now = Date.now();
    const record: ProjectRecord = {
      id: uid(),
      name: parsed.name || file.name.replace(/\.grapes\.json$/i, '') || '导入的工程',
      data,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.putProject(record);
    await this.openProject(record.id);
    return this.toMeta(record);
  }

  // ---- page files -----------------------------------------------------------------------------

  addPage(name: string) {
    const page = this.editor.Pages.add({ name }, { select: true });
    return page;
  }

  selectPage(id: string) {
    const page = this.editor.Pages.get(id);
    if (page) this.editor.Pages.select(page);
  }

  renamePage(id: string, name: string) {
    this.editor.Pages.get(id)?.setName(name);
    this.scheduleAutosave();
  }

  removePage(id: string) {
    this.editor.Pages.remove(id);
    this.scheduleAutosave();
  }

  movePage(id: string, at: number) {
    return this.editor.Pages.move(id, { at });
  }

  // ---- assets ---------------------------------------------------------------------------------

  async addAsset(file: File): Promise<AssetRecord> {
    if (!file.type.startsWith('image/')) throw new Error('目前只支持图片资源');
    const src = await readFileAsDataUrl(file);
    const record: AssetRecord = {
      id: uid(),
      name: file.name,
      type: file.type,
      size: file.size,
      src,
      createdAt: Date.now(),
    };
    await this.db.putAsset(record);
    this.editor.Assets.add({ id: record.id, name: record.name, src });
    this.editor.trigger(PROJECT_EVENTS.assetAdd, record);
    this.scheduleAutosave();
    return record;
  }

  async listAssets(): Promise<AssetRecord[]> {
    return this.db.listAssets();
  }

  async removeAsset(id: string): Promise<void> {
    await this.db.deleteAsset(id);
    const asset = this.editor.Assets.getAll().find((a: any) => a.get('id') === id);
    if (asset) this.editor.Assets.remove(asset);
    this.editor.trigger(PROJECT_EVENTS.assetRemove, { id });
  }

  /** Insert an asset into the currently selected component (or the page wrapper as fallback). */
  insertAsset(src: string) {
    const selected = this.editor.getSelected();
    const target = selected || this.editor.DomComponents.getWrapper();
    target?.append(`<img src="${src}" alt="" style="max-width:100%;">`);
  }

  /** Restore assets from IDB into the editor's asset manager after a project load. */
  async hydrateAssets() {
    const assets = await this.listAssets();
    assets.forEach((a) => this.editor.Assets.add({ id: a.id, name: a.name, src: a.src }));
  }

  destroy() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.db.close();
  }

  // ---- internals ------------------------------------------------------------------------------

  private scheduleAutosave() {
    if (this.autosaveMs <= 0 || this.saving || !this.currentId) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveProject().catch((err) => this.editor.trigger(PROJECT_EVENTS.error, { error: err }));
    }, this.autosaveMs);
  }

  private toMeta(record: ProjectRecord): ProjectMeta {
    return { id: record.id, name: record.name, createdAt: record.createdAt, updatedAt: record.updatedAt };
  }
}
