import type { AiChatRequest, AiModelTurn, AiProvider } from '../types';

let callSeq = 0;

/**
 * Deterministic offline provider for demos and tests.
 *
 * It answers simple keyword intents with tool calls so the whole loop (including the
 * approval gate) can be exercised without any API key:
 *  - "undo"            -> undo
 *  - "red button/..."  -> style the selected component
 *  - anything else     -> a plain chat message
 */
export class MockProvider implements AiProvider {
  readonly id = 'mock';

  async chat(request: AiChatRequest): Promise<AiModelTurn> {
    // Once a tool has run, the next turn must be the closing summary instead of re-emitting
    // the same intent forever (the mock has no memory beyond the message list).
    if (request.messages[request.messages.length - 1]?.role === 'tool') {
      return {
        type: 'message',
        content: '已按要求完成修改，请在画布上确认效果；不满意可以让我继续调整或撤销。',
      };
    }

    const lastUser = [...request.messages].reverse().find((m) => m.role === 'user');
    const text = (lastUser?.content || '').toLowerCase();

    if (text.includes('undo') || text.includes('撤销')) {
      return {
        type: 'tool_call',
        toolCall: {
          id: `mock-${++callSeq}`,
          name: 'undo',
          arguments: {},
          preview: '撤销上一步操作',
        },
      };
    }

    const colorMatch = text.match(/(red|blue|green|black|white|#[0-9a-f]{3,6}|红|蓝|绿|黑|白)/);
    if (colorMatch && request.tools.some((t) => t.name === 'set_style')) {
      const colorMap: Record<string, string> = {
        red: 'red',
        blue: 'blue',
        green: 'green',
        black: 'black',
        white: 'white',
        红: 'red',
        蓝: 'blue',
        绿: 'green',
        黑: 'black',
        白: 'white',
      };
      return {
        type: 'tool_call',
        toolCall: {
          id: `mock-${++callSeq}`,
          name: 'set_style',
          arguments: { property: 'color', value: colorMap[colorMatch[1]] || colorMatch[1] },
          preview: `把选中元素文字颜色改为 ${colorMap[colorMatch[1]] || colorMatch[1]}`,
        },
      };
    }

    return {
      type: 'message',
      content:
        '这是 Mock 提供商的离线回复。接入真实大模型请在面板设置里填写 OpenAI 兼容接口的 baseUrl / apiKey / model，例如 DeepSeek、通义或本地 Ollama。',
    };
  }
}
