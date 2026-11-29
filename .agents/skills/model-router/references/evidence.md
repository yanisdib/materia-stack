# Evidence

| Rule | Kind | Source and date |
|---|---|---|
| Haiku for reading-heavy work, Sonnet when judgment is needed; the lead keeps verification and synthesis | source | Anthropic claude-api guidance (bundled skill, cached 2026-11-03) |
| Sonnet 5.5 low for extraction and search, medium for agentic coding; Haiku low may skip searches or stop early on long prompts | source | Same |
| Reserve xhigh and max for measured gains; effort curves are nearly flat from medium to high; re-running only failures at higher effort kept the pass rate at about half the cost | source | Same |
| Multi-agent runs use about 15x the tokens of chat | source | https://www.anthropic.com/engineering/multi-agent-research-system |
| A brief needs objective, output format, tool and source guidance, boundaries; summaries of 1,000 to 2,000 tokens; early agents chose SEO farms over authoritative sources | source | Same post |
| A fork inherits the whole conversation; a fresh subagent sees only the brief; model resolution order; per-invocation `effort` (Claude Code 2.1.292+); `omitClaudeMd` (2.1.271+) | source | https://code.claude.com/docs/en/sub-agents.md and https://code.claude.com/docs/en/model-config.md, read 2026-11-29 |
| DeepSeek V4.1 Flash defaults to high and supports none; mandatory-reasoning models reject none; prices, context, supported efforts | source | https://openrouter.ai/api/v1/models, fetched 2026-11-29 |
| `models` fallback array, billed at the model used; `provider.data_collection`; reasoning tokens billed as output | source | OpenRouter docs (model fallbacks, provider routing, reasoning tokens), read 2026-11-29, index https://openrouter.ai/docs/llms.txt |
| Cap Sonnet coding at high; Opus high or xhigh; escalate only on the three triggers; Sonnet first-pass review at high or xhigh; red-team read-only with ranked, verified findings | user requirement | 2026-11-29 (the 5% pass-rate figure is the user's, not independently verified) |
| Pro-native first, OpenRouter only as fallback or for non-Anthropic assignments; implementer never low; scout is Haiku with DeepSeek fallback | user requirement | 2026-11-29 |
| Fallbacks cross family and keep class | user requirement | 2026-11-29 |
| Class tags (fast, mid, flagship) | design choice | By price and OpenRouter positioning |
| Red-team model must differ in family from the author; scout edit limits (3 files, 150 lines); `sensitive_paths` list; turn caps; output caps | design choice | 2026-11-29 |
