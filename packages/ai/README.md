# @grapesjs/ai

AI copilot plugin for GrapesJS: a chat panel that drives an LLM through a **tool-using agent loop** over the editor APIs, with a **human-in-the-loop approval gate** on every mutation.

> Status: first scaffold on `feat/ai-copilot`. The loop, tools, panel and OpenAI-compatible provider work; the tool catalog and prompt are intentionally small and will grow.

## Why not just call the LLM with the whole HTML?

GrapesJS already has a structured component model, undo stack and selection state. This plugin lets the model act through small, typed tools (`get_component_tree`, `add_component`, `set_style`, `undo`...) instead of rewriting the document, so:

- every change is one reversible editor action, visible in the undo history;
- the human designer approves (or edits the arguments of) each change before it is applied;
- read-only inspection never blocks, mutations do.

## Run the demo

```sh
pnpm --filter @grapesjs/ai start
# open the printed local URL (Vite default 5173)
```

The demo starts with the offline `MockProvider` (no key needed). Open ⚙ in the panel and fill an OpenAI-compatible endpoint to use a real model:

| Provider | baseUrl | model example |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| Moonshot | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| Ollama (local) | `http://localhost:11434/v1` | `qwen2.5:7b` |

## Usage

```js
import grapesjs from 'grapesjs';
import aiPlugin from '@grapesjs/ai';

grapesjs.init({
  container: '#gjs',
  plugins: [aiPlugin],
  pluginsOpts: {
    [aiPlugin]: {
      endpoint: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-...', model: 'deepseek-chat' },
    },
  },
});

const copilot = editor.runCommand('aiCopilot');
```

## Architecture

```
Chat panel (panel.ts)
   │ user text
   ▼
AiCopilot (copilot.ts) ── chat() ──► AiProvider (providers/*)
   ▲                                      │ tool_call
   │                                      ▼
   │                          approval gate (mutations only)
   │                                      │ approved / edited args
   │                                      ▼
   └──────────────────────────── editor tools (tools/editor-tools.ts)
                                  GrapesJS public APIs + undo stack
```

- `providers/` — model wire formats. `OpenAiCompatibleProvider` speaks the Chat Completions tool-calling format used by OpenAI/DeepSeek/Moonshot/Qwen/OpenRouter/Ollama.
- `tools/editor-tools.ts` — the tool catalog. All tools use public GrapesJS APIs, so changes flow through normal events and undo history.
- `copilot.ts` — the agent loop, max-step guard, error-to-data recovery.
- `panel.ts` — dependency-free DOM panel; approval cards allow editing the JSON arguments before applying.

## Roadmap

- [ ] Richer tools: text editing, traits, blocks insertion, pages, CSS rule composer
- [ ] Streaming responses and partial tool-call rendering
- [ ] Diff preview in approval cards (instead of raw JSON)
- [ ] Anthropic / Gemini native providers
- [ ] Context budget management (summarize the component tree for large pages)
