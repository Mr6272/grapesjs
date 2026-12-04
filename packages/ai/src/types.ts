/**
 * Shared types for the GrapesJS AI copilot.
 *
 * The copilot is a classic tool-using agent loop:
 *   prompt -> LLM -> (tool call) -> human approval (mutations only) -> tool result -> LLM -> ... -> final message
 */

/** A JSON-Schema-ish description of a tool parameter, kept intentionally small. */
export interface AiToolSchema {
  type: 'object';
  properties: Record<string, { type: string; description?: string; enum?: string[] }>;
  required?: string[];
}

/** A tool the model is allowed to call. */
export interface AiTool {
  /** Stable name, e.g. `add_component`. */
  name: string;
  description: string;
  inputSchema: AiToolSchema;
  /**
   * Read-only tools run without asking the user.
   * Any tool that mutates the document is treated as a mutation and goes through the approval gate.
   */
  readOnly: boolean;
  execute: (input: Record<string, any>) => Promise<unknown> | unknown;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  /** Present on assistant messages that requested a tool call. */
  toolCall?: AiToolCall;
  /** Present on tool result messages. */
  toolCallId?: string;
  toolName?: string;
}

export interface AiToolCall {
  id: string;
  name: string;
  /** Raw arguments as parsed JSON (validated again by the tool loop). */
  arguments: Record<string, any>;
  /** Human readable preview rendered in the approval card. */
  preview?: string;
}

/** What the model returns on each turn. Either it wants to call a tool, or it is done. */
export type AiModelTurn =
  | { type: 'tool_call'; toolCall: AiToolCall }
  | { type: 'message'; content: string };

/** One chat request: the running conversation plus the catalog of available tools. */
export interface AiChatRequest {
  messages: ChatMessage[];
  tools: AiTool[];
  signal?: AbortSignal;
}

/**
 * A model provider. Implementations only have to turn a chat request into the next turn;
 * everything editor-specific lives in the tool loop.
 */
export interface AiProvider {
  readonly id: string;
  chat(request: AiChatRequest): Promise<AiModelTurn>;
}

export interface AiProviderConfig {
  /** Provider id, e.g. `openai-compatible` or the built-in `mock`. */
  provider: string;
  /** Chat completions endpoint. Defaults to the OpenAI one for the compatible provider. */
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  /** Extra fields merged into every request body (e.g. custom headers are not supported here on purpose). */
  extraBody?: Record<string, unknown>;
}

/** A pending mutation the human has to approve, reject or edit before it touches the document. */
export interface AiApprovalRequest {
  toolCall: AiToolCall;
  /** Resolve with the (possibly edited) arguments to apply, or reject to skip. */
  resolve: (decision: AiApprovalDecision) => void;
}

export type AiApprovalDecision =
  | { approved: true; arguments?: Record<string, any> }
  | { approved: false; reason?: string };

/**
 * Approval gate. The default implementation shows a card inside the copilot panel.
 * Pass `autoApprove: true` in the plugin options to replace it with an automatic yes
 * (still logged, still undoable), useful for tests and headless flows.
 */
export type AiApprovalHandler = (request: AiApprovalRequest) => void;

export interface AiCopilotOptions {
  provider: AiProvider;
  /** System prompt prepended to every conversation. */
  systemPrompt?: string;
  /** Skip the human approval gate for mutating tools. Default false. */
  autoApprove?: boolean;
  /** Max tool calls in a single user turn, to stop runaway loops. Default 12. */
  maxToolCalls?: number;
  /** Where the panel mounts. Defaults to a fixed panel inside the editor container. */
  container?: HTMLElement | string;
  /** Panel title. */
  title?: string;
  /**
   * Additional tools beyond the built-in editor catalog, e.g. project/page/asset operations
   * from an external manager. They follow the same approval rules: readOnly tools run free,
   * mutating tools go through the human gate.
   */
  extraTools?: AiTool[];
}

export const AI_EVENTS = {
  message: 'ai:message',
  toolStart: 'ai:tool:start',
  toolApproval: 'ai:tool:approval',
  toolEnd: 'ai:tool:end',
  error: 'ai:error',
} as const;
