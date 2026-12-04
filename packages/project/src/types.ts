import type { ProjectData } from 'grapesjs';

/** Metadata row stored in the `projects` IndexedDB store. The heavy project JSON lives inline. */
export interface ProjectRecord {
  /** Stable primary key, generated once and never reused. */
  id: string;
  /** User-visible project name. */
  name: string;
  /** Full GrapesJS project payload (pages, styles, assets...) from editor.getProjectData(). */
  data: ProjectData;
  /** Epoch milliseconds of creation. */
  createdAt: number;
  /** Epoch milliseconds of the last save. */
  updatedAt: number;
}

/** Lightweight projection used by the project list UI, without dragging the whole JSON around. */
export type ProjectMeta = Omit<ProjectRecord, 'data'>;

export interface AssetRecord {
  /** Stable primary key. */
  id: string;
  /** Original file name, kept for display and download. */
  name: string;
  /** Mime type, e.g. image/png. */
  type: string;
  /** Size in bytes. */
  size: number;
  /** Data URL kept in IndexedDB; also the src handed to GrapesJS. */
  src: string;
  /** Epoch milliseconds of upload. */
  createdAt: number;
}

export interface ProjectManagerOptions {
  /** IndexedDB database name. Defaults to `grapesjs-projects`. */
  dbName?: string;
  /** Auto-save debounce in milliseconds after an editor change. Set 0 to disable. */
  autosaveMs?: number;
  /** Where the sidebar mounts. Defaults to document.body (the editor container is cleared on render). */
  container?: HTMLElement | string;
  /** Sidebar width in pixels. */
  sidebarWidth?: number;
}

export interface ProjectExportFile {
  /** File name including extension. */
  name: string;
  /** Serialized payload. */
  content: string;
  mime: string;
}

export const PROJECT_EVENTS = {
  projectCreate: 'project:create',
  projectOpen: 'project:open',
  projectSave: 'project:save',
  projectRemove: 'project:remove',
  pageSelect: 'page:select',
  // Prefixed to avoid colliding with GrapesJS's own strongly-typed `asset:add`/`asset:remove` events.
  assetAdd: 'project:asset:add',
  assetRemove: 'project:asset:remove',
  error: 'project:error',
} as const;
