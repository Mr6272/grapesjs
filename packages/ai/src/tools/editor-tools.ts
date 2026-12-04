import type { Component, Editor } from 'grapesjs';
import type { AiTool } from '../types';

export interface SerializedComponent {
  id: string;
  type: string;
  tagName?: string;
  name?: string;
  classes: string[];
  text?: string;
  childCount: number;
  children?: SerializedComponent[];
}

const MAX_TREE_DEPTH = 6;

const serialize = (cmp: Component, depth = 0): SerializedComponent => {
  const node: SerializedComponent = {
    id: cmp.getId(),
    type: cmp.get('type') || 'unknown',
    tagName: cmp.get('tagName'),
    name: cmp.get('name') || undefined,
    classes: cmp.getClasses ? cmp.getClasses() : [],
    childCount: cmp.components().length,
  };
  const text = (cmp.get('content') || '').toString().replace(/<[^>]*>/g, '').trim();
  if (text) node.text = text.slice(0, 120);
  if (depth < MAX_TREE_DEPTH) {
    const children = cmp.components().map((child) => serialize(child, depth + 1));
    if (children.length) node.children = children;
  }
  return node;
};

const findById = (root: Component, id: string): Component | undefined => {
  if (root.getId() === id) return root;
  for (const child of root.components()) {
    const hit = findById(child, id);
    if (hit) return hit;
  }
  return undefined;
};

/**
 * Build the default tool catalog bound to one editor.
 * Read-only tools never touch the document; the rest are mutations and go through
 * the copilot's approval gate (unless autoApprove is on).
 */
export const createEditorTools = (editor: Editor): AiTool[] => {
  const wrapper = () => editor.DomComponents.getWrapper()!;

  const resolveTarget = (targetId?: string): Component => {
    if (targetId) {
      const found = findById(wrapper(), targetId);
      if (!found) throw new Error(`Component "${targetId}" not found (it may have been removed)`);
      return found;
    }
    const selected = editor.getSelected();
    if (selected) return selected;
    return wrapper();
  };

  const getTree: AiTool = {
    name: 'get_component_tree',
    description:
      'Get the component tree of the current page with ids, tag names, classes and text. Use the ids to target later edits.',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: () => serialize(wrapper()),
  };

  const getState: AiTool = {
    name: 'get_editor_state',
    description: 'Get the selected component id, device and undo/redo availability.',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: () => ({
      selected: editor.getSelected()?.getId() || null,
      device: editor.getDevice?.() || null,
      canUndo: editor.UndoManager.hasUndo(),
      canRedo: editor.UndoManager.hasRedo(),
    }),
  };

  const getCode: AiTool = {
    name: 'get_page_code',
    description: 'Get the full HTML and CSS of the current page.',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: () => ({ html: editor.getHtml(), css: editor.getCss() }),
  };

  const addComponent: AiTool = {
    name: 'add_component',
    description:
      'Append an HTML snippet or component object into a target component. Target defaults to the current selection, then the page root.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        targetId: { type: 'string', description: 'Id of the parent component. Omit for selection/root.' },
        html: { type: 'string', description: 'Raw HTML to append, e.g. "<button class=\"btn\">Go</button>"' },
      },
      required: ['html'],
    },
    execute: async (input) => {
      const target = resolveTarget(input.targetId);
      const added = target.append(input.html);
      return { added: added.map((c) => serialize(c)) };
    },
  };

  const setStyle: AiTool = {
    name: 'set_style',
    description:
      'Set CSS style properties on a component. Pass either one property/value pair or a full style object. Target defaults to the current selection.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        targetId: { type: 'string', description: 'Component id. Omit for the current selection.' },
        property: { type: 'string', description: 'CSS property, e.g. "color" or "font-size"' },
        value: { type: 'string', description: 'CSS value, e.g. "#fff"' },
        style: { type: 'string', description: 'Alternative: JSON object of CSS properties' },
      },
    },
    execute: async (input) => {
      const target = resolveTarget(input.targetId);
      const style = input.style
        ? typeof input.style === 'string'
          ? JSON.parse(input.style)
          : input.style
        : { [input.property]: input.value };
      target.setStyle(style);
      return { targetId: target.getId(), style: target.getStyle() };
    },
  };

  const removeComponent: AiTool = {
    name: 'remove_component',
    description: 'Remove a component from the page by id.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: { targetId: { type: 'string', description: 'Id of the component to remove' } },
      required: ['targetId'],
    },
    execute: async (input) => {
      const target = findById(wrapper(), input.targetId);
      if (!target) throw new Error(`Component "${input.targetId}" not found`);
      target.destroy();
      return { removed: input.targetId };
    },
  };

  const undo: AiTool = {
    name: 'undo',
    description: 'Undo the last change, including changes made by the human designer.',
    readOnly: false,
    inputSchema: { type: 'object', properties: {} },
    execute: () => {
      editor.UndoManager.undo();
      return { ok: true };
    },
  };

  const redo: AiTool = {
    name: 'redo',
    description: 'Redo the last undone change.',
    readOnly: false,
    inputSchema: { type: 'object', properties: {} },
    execute: () => {
      editor.UndoManager.redo();
      return { ok: true };
    },
  };

  return [getState, getTree, getCode, addComponent, setStyle, removeComponent, undo, redo];
};
