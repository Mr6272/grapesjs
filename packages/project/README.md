# @grapesjs/project

Project and file management for GrapesJS, stored entirely in the browser:

- **工程系统** — multiple named projects in IndexedDB, autosave, duplicate/delete
- **文件管理** — pages as files (add / rename / switch / delete) over the native `editor.Pages` API
- **图片资源** — upload images to IndexedDB, browse thumbnails, click to insert into the canvas
- **可移植** — export any project as a `.grapes.json` file and import it back on another machine

## Run the demo

```sh
pnpm build:core          # the demo consumes the built core dist
pnpm --filter @grapesjs/project start
```

## Usage

```js
import grapesjs from 'grapesjs';
import projectPlugin from '@grapesjs/project';

grapesjs.init({
  container: '#gjs',
  plugins: [projectPlugin],
  pluginsOpts: {
    [projectPlugin]: { autosaveMs: 1500 /* set 0 to disable */ },
  },
});

const manager = editor.runCommand('projectManager');
await manager.saveProject();
const file = await manager.exportProject();
```

## Architecture

```
ProjectPanel (panel.ts)          left sidebar: project switcher + pages/assets tabs
      │ calls
      ▼
ProjectManager (manager.ts)      project lifecycle, page files, assets, autosave debounce
      │ uses
      ▼
ProjectDb (idb.ts)               zero-dependency IndexedDB wrapper
      │                            stores: projects | assets
      ▼
GrapesJS public APIs             editor.Pages / Assets / getProjectData / loadProjectData
```

### Storage layout

| Store | Key | Contents |
| --- | --- | --- |
| `projects` | project id | metadata + full `editor.getProjectData()` payload |
| `assets` | asset id | image metadata and data-URL src |

The export file wraps the project record with `{ format: 'grapesjs-project', version: 1, ... }`,
so future schema versions can be migrated on import.

## Events

Emitted on the editor: `project:create`, `project:open`, `project:save`, `project:remove`,
`asset:add`, `asset:remove`, `project:error`.

## Roadmap

- [ ] Folders and drag-to-reorder for pages
- [ ] Asset usage tracking (which pages reference an image)
- [ ] Replace data-URL assets with Blob storage + object URLs for large libraries
- [ ] Optional remote backend behind the same manager interface
