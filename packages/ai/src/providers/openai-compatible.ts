import type { AiChatRequest, AiModelTurn, AiProvider, AiToolCall, ChatMessage } from '../types';

export interface OpenAiCompatibleOptions {
  baseUrl?: string;
  apiKey?: string;
  model: string;
  extraBody?: Record<string, unknown>;
  /** Fetch override, handy for tests. */
  fetchImpl?: typeof fetch;
}

interface OpenAiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
  name?: string;
}

/**
 * Provider for the OpenAI Chat Completions tool-calling wire format, also used by
 * DeepSeek, Moonshot, Qwen (DashScope compatibility mode), OpenRouter, Ollama (/v1), etc.
 */
export class OpenAiCompatibleProvider implements AiProvider {
  readonly id = 'openai-compatible';
  private baseUrl: string;
  private apiKey?: string;
  private model: string;
  private extraBody: Record<string, unknown>;
  private fetchImpl: typeof fetch;

  constructor(opts: OpenAiCompatibleOptions) {
    this.baseUrl = (opts.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    this.apiKey = opts.apiKey;
    this.model = opts.model;
    this.extraBody = opts.extraBody || {};
    // The default global fetch must keep its receiver: `this.fetchImpl(...)` otherwise invokes
    // it without the Window object and browsers reject it with "Illegal invocation".
    // A caller-supplied impl is kept untouched (it carries its own binding semantics).
    this.fetchImpl = (opts.fetchImpl || fetch.bind(globalThis)) as typeof fetch;
  }

  async chat(request: AiChatRequest): Promise<AiModelTurn> {
    const messages: OpenAiMessage[] = request.messages.map(this.toWireMessage);
    const tools = request.tools.map((tool) => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      },
    }));

    const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: this.model,
        messages,
        ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
        ...this.extraBody,
      }),
      signal: request.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`LLM request failed: ${res.status} ${res.statusText}${text ? ` - ${text.slice(0, 300)}` : ''}`);
    }

    const data = await res.json();
    const choice = data?.choices?.[0];
    const message: OpenAiMessage | undefined = choice?.message;
    if (!message) throw new Error('LLM response contained no message');

    const call = message.tool_calls?.[0];
    if (call) {
      let args: Record<string, any> = {};
      try {
        args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch {
        throw new Error(`Model returned invalid JSON arguments for tool "${call.function.name}"`);
      }
      const toolCall: AiToolCall = {
        id: call.id,
        name: call.function.name,
        arguments: args,
      };
      return { type: 'tool_call', toolCall };
    }

    return { type: 'message', content: message.content || '' };
  }

  private toWireMessage(msg: ChatMessage): OpenAiMessage {
    if (msg.role === 'tool') {
      return {
        role: 'tool',
        content: msg.content,
        tool_call_id: msg.toolCallId || '',
        name: msg.toolName,
      };
    }
    if (msg.role === 'assistant' && msg.toolCall) {
      return {
        role: 'assistant',
        content: msg.content || null,
        tool_calls: [
          {
            id: msg.toolCall.id,
            type: 'function',
            function: { name: msg.toolCall.name, arguments: JSON.stringify(msg.toolCall.arguments) },
          },
        ],
      };
    }
    return { role: msg.role, content: msg.content };
  }
}
