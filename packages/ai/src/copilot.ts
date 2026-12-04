import type { Editor } from 'grapesjs';
import {
  AI_EVENTS,
  type AiApprovalDecision,
  type AiApprovalHandler,
  type AiApprovalRequest,
  type AiCopilotOptions,
  type ChatMessage,
} from './types';
import { createEditorTools } from './tools/editor-tools';

const DEFAULT_SYSTEM_PROMPT = [
  'You are an in-app web design copilot working inside GrapesJS.',
  'Before editing, call get_component_tree (and get_editor_state) to understand the page and the current selection.',
  'Prefer small, reversible steps. Every mutation is shown to a human for approval before it is applied.',
  'When the task is complete, reply with a short summary of what changed and what the designer might want to review.',
].join(' ');

/**
 * The agent loop itself: provider agnostic, editor agnostic except for the tool catalog.
 * Mutations are blocked behind an approval handler; the panel provides the default one.
 */
export class AiCopilot {
  editor: Editor;
  private provider: AiCopilotOptions['provider'];
  private systemPrompt: string;
  private autoApprove: boolean;
  private maxToolCalls: number;
  private approvalHandler: AiApprovalHandler;
  private tools = new Map<string, ReturnType<typeof createEditorTools>[number]>();
  private messages: ChatMessage[] = [];
  private running = false;

  constructor(editor: Editor, opts: AiCopilotOptions) {
    this.editor = editor;
    this.provider = opts.provider;
    this.systemPrompt = opts.systemPrompt || DEFAULT_SYSTEM_PROMPT;
    this.autoApprove = !!opts.autoApprove;
    this.maxToolCalls = opts.maxToolCalls ?? 12;
    this.approvalHandler = () => {};

    createEditorTools(editor).forEach((tool) => this.tools.set(tool.name, tool));
    (opts.extraTools || []).forEach((tool) => {
      if (this.tools.has(tool.name)) throw new Error(`Duplicate AI tool name: ${tool.name}`);
      this.tools.set(tool.name, tool);
    });
  }

  /** The panel registers its approval UI here. */
  setApprovalHandler(handler: AiApprovalHandler) {
    this.approvalHandler = handler;
  }

  /** Swap the model provider at runtime (e.g. after the user edits settings in the panel). */
  setProvider(provider: AiCopilotOptions['provider']) {
    this.provider = provider;
  }

  setAutoApprove(value: boolean) {
    this.autoApprove = value;
  }

  getMessages(): readonly ChatMessage[] {
    return this.messages;
  }

  isRunning() {
    return this.running;
  }

  reset() {
    this.messages = [];
    this.editor.trigger(AI_EVENTS.message, { messages: this.messages });
  }

  /** Send one user message and run the tool loop until the model answers in plain text. */
  async send(text: string, signal?: AbortSignal) {
    if (this.running) throw new Error('A copilot turn is already running');
    this.running = true;
    this.messages.push({ role: 'user', content: text });
    this.editor.trigger(AI_EVENTS.message, { messages: this.messages });

    try {
      let toolCalls = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const turn = await this.provider.chat({
          messages: [
            { role: 'system', content: this.systemPrompt },
            ...this.messages,
          ],
          tools: [...this.tools.values()],
          signal,
        });

        if (turn.type === 'message') {
          this.messages.push({ role: 'assistant', content: turn.content });
          this.editor.trigger(AI_EVENTS.message, { messages: this.messages });
          return turn.content;
        }

        const { toolCall } = turn;
        const tool = this.tools.get(toolCall.name);
        if (!tool) {
          const error = `Unknown tool "${toolCall.name}"`;
          this.messages.push({
            role: 'tool',
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            content: JSON.stringify({ error }),
          });
          continue;
        }

        this.messages.push({ role: 'assistant', content: '', toolCall });

        let args = toolCall.arguments;
        if (!tool.readOnly && !this.autoApprove) {
          const decision = await this.requestApproval({ toolCall });
          if (!decision.approved) {
            const content = JSON.stringify({
              skipped: true,
              reason: decision.reason || 'Rejected by the human designer',
            });
            this.messages.push({
              role: 'tool',
              toolCallId: toolCall.id,
              toolName: toolCall.name,
              content,
            });
            this.editor.trigger(AI_EVENTS.toolEnd, { toolCall, result: content });
            continue;
          }
          args = decision.arguments || args;
        }

        if (++toolCalls > this.maxToolCalls) {
          this.messages.push({
            role: 'tool',
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            content: JSON.stringify({ error: `Max tool calls (${this.maxToolCalls}) reached for this turn` }),
          });
          continue;
        }

        this.editor.trigger(AI_EVENTS.toolStart, { toolCall });
        try {
          const result = await tool.execute(args);
          const content = JSON.stringify(result ?? { ok: true });
          this.messages.push({
            role: 'tool',
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            content,
          });
          this.editor.trigger(AI_EVENTS.toolEnd, { toolCall, result });
        } catch (err) {
          const content = JSON.stringify({
            error: { code: 'tool_error', message: (err as Error).message },
          });
          this.messages.push({
            role: 'tool',
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            content,
          });
          this.editor.trigger(AI_EVENTS.toolEnd, { toolCall, error: err });
        }
      }
    } catch (err) {
      this.editor.trigger(AI_EVENTS.error, { error: err });
      throw err;
    } finally {
      this.running = false;
    }
  }

  private requestApproval(request: Omit<AiApprovalRequest, 'resolve'>): Promise<AiApprovalDecision> {
    return new Promise((resolve) => {
      this.approvalHandler({ ...request, resolve });
      this.editor.trigger(AI_EVENTS.toolApproval, { toolCall: request.toolCall });
    });
  }
}
