import type { Editor, Plugin } from 'grapesjs';
import { AiCopilot } from './copilot';
import { AiPanel } from './panel';
import { MockProvider, OpenAiCompatibleProvider } from './providers';
import { AI_EVENTS } from './types';
import type { AiCopilotOptions, AiProvider } from './types';

export type { AiCopilotOptions, AiProvider, AiToolCall, ChatMessage, AiApprovalRequest, AiApprovalDecision } from './types';
export { AiCopilot } from './copilot';
export { AiPanel } from './panel';
export { MockProvider, OpenAiCompatibleProvider } from './providers';
export { AI_EVENTS };

export interface AiPluginOptions extends Omit<AiCopilotOptions, 'provider'> {
  /** Explicit provider. When omitted the panel starts with the offline MockProvider. */
  provider?: AiProvider;
  /** OpenAI-compatible endpoint settings; convenience alternative to passing a provider. */
  endpoint?: { baseUrl?: string; apiKey?: string; model: string };
}

export const AI_COPILOT_COMMAND = 'aiCopilot';

/**
 * GrapesJS plugin: mounts the AI copilot panel and registers the `aiCopilot` command
 * which returns the underlying {@link AiCopilot} instance.
 *
 * @example
 * grapesjs.init({
 *   container: '#gjs',
 *   plugins: [aiPlugin],
 *   pluginsOpts: { [aiPlugin]: { endpoint: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-...', model: 'deepseek-chat' } } },
 * });
 */
export const plugin: Plugin<AiPluginOptions> = (editor: Editor, opts: AiPluginOptions = {}) => {
  const provider: AiProvider =
    opts.provider ||
    (opts.endpoint
      ? new OpenAiCompatibleProvider({
          baseUrl: opts.endpoint.baseUrl,
          apiKey: opts.endpoint.apiKey,
          model: opts.endpoint.model,
        })
      : new MockProvider());

  const copilot = new AiCopilot(editor, { ...opts, provider });
  const panel = new AiPanel(editor, copilot, { ...opts, provider });

  editor.Commands.add(AI_COPILOT_COMMAND, () => copilot);

  editor.on('destroy', () => {
    panel.destroy();
    editor.Commands.remove(AI_COPILOT_COMMAND);
  });
};

export default plugin;
