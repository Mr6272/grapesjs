import type { Editor, Plugin } from 'grapesjs';
import { ProjectManager } from './manager';
import { ProjectPanel } from './panel';
import { PROJECT_EVENTS } from './types';
import type { ProjectManagerOptions } from './types';

export type { ProjectManagerOptions, ProjectRecord, ProjectMeta, AssetRecord } from './types';
export { ProjectManager } from './manager';
export { ProjectPanel } from './panel';
export { PROJECT_EVENTS };

export const PROJECT_COMMAND = 'projectManager';

/**
 * GrapesJS plugin: left sidebar with project switching, page-file tree and image assets,
 * backed by IndexedDB. Registers the `projectManager` command returning the manager instance.
 *
 * @example
 * grapesjs.init({ container: '#gjs', plugins: [projectPlugin] });
 * const manager = editor.runCommand('projectManager');
 */
export const plugin: Plugin<ProjectManagerOptions> = (editor: Editor, opts: ProjectManagerOptions = {}) => {
  const manager = new ProjectManager(editor, opts);
  const panel = new ProjectPanel(editor, manager, opts);

  editor.Commands.add(PROJECT_COMMAND, () => manager);

  // The panel already listens for project:open to render itself; here we only restore assets.
  manager
    .init()
    .then(() => manager.hydrateAssets())
    .catch((err) => editor.trigger(PROJECT_EVENTS.error, { error: err }));

  editor.on('destroy', () => {
    panel.destroy();
    manager.destroy();
    editor.Commands.remove(PROJECT_COMMAND);
  });
};

export default plugin;
