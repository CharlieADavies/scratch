# MCP-Atlas, key-free

A refactored version of [MCP-Atlas](https://github.com/scaleapi/mcp-atlas) ([paper](https://arxiv.org/abs/2602.00933), [local copy](assets/MCP_Atlas.pdf)), a benchmark of how well agents use real MCP servers.

- **No API keys for tools.** It keeps the 20 MCP servers that work without credentials, and the tasks that can be solved with them.
- **Any agent harness.** A harness is a command that gets a prompt and a standard MCP config and prints an answer. The default is [pi](https://pi.dev) calling the MCP tools in code mode.
- **One sandbox per task.** Each task gets a fresh container, so tasks can't affect each other.

| Suite | Tasks | |
|---|---|---|
| `keyfree` (default) | 89 | The reference solution calls only key-free servers. Tools of servers that need keys are removed from what the agent sees. |
| `strict` | 30 | The subset where every tool the task enables is key-free, so nothing is removed. |

Scores are not comparable with the published MCP-Atlas leaderboard: these are 89 of its 500 public tasks, mostly with fewer distractor tools.

## Quick start

Needs Docker, [uv](https://docs.astral.sh/uv/) and Node 22.19 or later.

```bash
docker build -t mcp-atlas-keyfree sandbox
npm ci --prefix harnesses/pi
cp env.template .env          # set LLM_BASE_URL and LLM_API_KEY

uv run atlas doctor           # one real call to each MCP server
uv run atlas run --model openai/gpt-4o --limit 3
uv run atlas score results/pi-openai-gpt-4o
```

Run `atlas doctor` before a full run. Many tasks use live services, and some of those refuse certain networks: DuckDuckGo often blocks cloud IP addresses (22 tasks search with it), and `whois` needs outbound port 43. The answers can also drift as the live data changes.

## Running

`atlas run` skips tasks that already have a result, so repeat the command to resume. Tasks that failed because of the sandbox or the harness are retried; timeouts count as results. `atlas run --help` lists every option.

| Option | Default | |
|---|---|---|
| `--harness` | `pi` | `pi`, `claude-code`, or any shell command |
| `--suite` | `keyfree` | or `strict` |
| `--task ID`, `--limit N` | | run only some tasks |
| `--concurrency` | 4 | tasks, and so containers, at once |
| `--timeout` | 1800 | seconds per task |
| `--max-tool-calls` | 100 | per task; further calls return an error telling the agent to answer |
| `--tool-timeout` | 60 | seconds per tool call |
| `--out` | `results/<harness>-<model>` | |

Each task's directory holds `result.json`, `calls.jsonl` (every tool call, as logged by the sandbox) and `artifacts/` (the harness's transcript and stderr).

## Harnesses

A harness is run in an empty directory with:

| | |
|---|---|
| stdin | the prompt |
| `ATLAS_PROMPT_FILE` | the same prompt, as a file |
| `ATLAS_MCP_CONFIG` | JSON file: `{"mcpServers": {"git": {"type": "http", "url": "http://..."}}}` |
| `ATLAS_MODEL` | the `--model` argument |
| `ATLAS_ARTIFACTS_DIR` | a directory kept with the results |

It prints its answer to stdout and exits 0. A nonzero exit means the run broke, not that the agent did badly. It may write `usage.json` to the artifacts directory; `cost_usd` in it is added up in the scores.

So a harness can be a one-liner:

```bash
uv run atlas run --model my-model --out results/mine \
  --harness 'my-agent --model "$ATLAS_MODEL" --mcp-config "$ATLAS_MCP_CONFIG"'
```

The tool allowlist, call limit and call log are enforced by the sandbox, so a harness needs no benchmark-specific code. What the sandbox can't do is stop a harness from using tools of its own. Turn those off, as the built-in harnesses do, or the results measure something else. To add a built-in harness, create an executable `harnesses/<name>/run`.

**pi** gives the model a single `codemode` tool, in which it writes JavaScript that finds and calls the MCP tools. With `LLM_BASE_URL` set, `--model` is a model at that OpenAI-compatible endpoint; without it, one of pi's own, such as `anthropic/claude-sonnet-5-6`. pi assumes a 128k context window for models at custom endpoints; set `PI_MODEL_CONFIG` to change that.

**claude-code** runs `claude --print` with regular MCP tool calls, using whatever login `claude` has.

## Scoring

An LLM judges each ground-truth claim against the answer as fulfilled (1), partially fulfilled (0.5) or not (0). A task's coverage is the mean, and it passes at 0.75 or more. The judging prompt and thresholds are upstream's.

```bash
uv run atlas score results/<run>                  # writes summary.json
uv run atlas diagnose results/<run>               # classifies failures, writes diagnosis.json
```

The judge is `EVAL_LLM_MODEL` at an OpenAI-compatible endpoint, or any command that reads a prompt and prints JSON:

```bash
uv run atlas score results/<run> --judge-cmd 'claude -p --model sonnet --tools ""'
```

If the judge fails on a claim, its task is listed as unscored rather than counted as wrong. Run the command again to fill it in.

## Sandbox

[`sandbox/servers.json`](sandbox/servers.json) defines the servers: pinned package, command, and the call `atlas doctor` makes. The build resolves their dependencies as of the `resolvedBefore` date. Inside the container a small [gateway](sandbox/gateway/atlas_gateway/app.py) serves each one as a streamable HTTP MCP endpoint, limited to the task's tools.

**Sharing one sandbox.** To run the gateway somewhere else, start the image with `ATLAS_GATEWAY_TOKEN` set, then pass `--sandbox-url` and the same variable to `atlas run`. All tasks then share its `/data`. The code-execution servers run whatever the agent writes, so don't expose the port publicly.

**Building behind a proxy.** If your network intercepts TLS, build from a base image that trusts its CA: `--build-arg BASE_IMAGE=<image>`.

## Development

```bash
uv run pytest
```

The tests need neither Docker nor an LLM. They run the real gateway with a toy MCP server, and the real pi against a scripted OpenAI-compatible server.

## Citation

If you use MCP-Atlas in your research, please cite:

```bibtex
@misc{bandi2026mcpatlas,
  title         = {MCP-Atlas: A Large-Scale Benchmark for Tool-Use Competency with Real MCP Servers},
  author        = {Bandi, Chaithanya and Dumitru, Razvan-Gabriel and Hertzberg, Ben and Agarwal, Divyansh and Boo, Geobio and Polakam, Tejas and Hassaan, Sami and Da, Jeff and Kim, HiJae and Gupta, Vipul and Sharma, Manasi and Park, Andrew and Dimakis, Martin and Hernandez Montoya, Ernesto Gabriel and Rambado, Dan and Salazar, Ivan and Cruz, Rafael and Rezaei, MohammadHossein and Rane, Chetan and Levin, Ben and Zhang, Daniel Yue and Kenstler, Brad and Liu, Bing},
  year          = {2026},
  eprint        = {2602.00933},
  archivePrefix = {arXiv},
  primaryClass  = {cs.SE},
  url           = {https://arxiv.org/abs/2602.00933}
}
```
