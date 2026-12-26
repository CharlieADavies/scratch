import asyncio
import json
import sys
import time
from pathlib import Path

import pytest

from mcp_atlas.harness import HARNESSES_DIR
from mcp_atlas.run import run_suite
from mcp_atlas.tasks import Task

from scripted_model import ScriptedModel, tool_output

ADDING = f"{sys.executable} {Path(__file__).with_name('adding_harness.py')}"


def make_task(prompt="What is 19 + 23?", tools=("calculator_add",)):
    return Task(id="t1", prompt=prompt, tools=list(tools), claims=["It is 42"], reference=[], strict=True)


def run(gateway, out, harness, task=None, **overrides):
    settings = {
        "harness": harness, "model": "m1", "image": None,
        "timeout": 60, "max_tool_calls": 100, "tool_timeout": 30, **overrides,
    }
    failed = asyncio.run(run_suite([task or make_task()], settings, out, 1, gateway))
    return failed, json.loads((out / "t1" / "result.json").read_text())


def test_any_command_can_be_a_harness(gateway, tmp_path):
    failed, result = run(gateway, tmp_path, ADDING)
    assert failed == 0
    assert (result["status"], result["answer"]) == ("completed", "m1 says 42")
    assert result["tool_calls"] == 1
    [call] = (tmp_path / "t1" / "calls.jsonl").read_text().splitlines()
    assert json.loads(call)["args"] == {"a": 19, "b": 23}


def test_harness_contract(gateway, tmp_path):
    harness = (
        'cat; cat "$ATLAS_PROMPT_FILE"; ls -A | wc -l; '
        'echo \'{"cost_usd": 1}\' > "$ATLAS_ARTIFACTS_DIR/usage.json"'
    )
    _, result = run(gateway, tmp_path, harness, make_task(prompt="-p @x"))
    assert result["answer"].split() == ["-p", "@x-p", "@x0"]
    assert result["usage"] == {"cost_usd": 1}


def test_finished_tasks_are_kept_and_failed_ones_retried(gateway, tmp_path):
    flag = tmp_path / "flag"
    harness = f"test -e {flag} && echo done && exit; touch {flag}; echo broken >&2; exit 3"
    out = tmp_path / "out"
    failed, result = run(gateway, out, harness)
    assert failed == 1
    assert result["status"] == "harness_error" and "broken" in result["error"]
    failed, result = run(gateway, out, harness)
    assert (failed, result["answer"]) == (0, "done")
    before = (out / "t1" / "result.json").stat().st_mtime_ns
    run(gateway, out, harness)
    assert (out / "t1" / "result.json").stat().st_mtime_ns == before


def test_resuming_with_other_settings_is_refused(gateway, tmp_path):
    run(gateway, tmp_path, "echo hi")
    with pytest.raises(SystemExit, match="different model"):
        run(gateway, tmp_path, "echo hi", model="m2")


def test_timeout_kills_the_whole_process_group(gateway, tmp_path):
    marker = tmp_path / "survived"
    failed, result = run(gateway, tmp_path / "out", f"(sleep 2; touch {marker}) & wait", timeout=0.5)
    assert (failed, result["status"], result["answer"]) == (0, "timeout", "")
    time.sleep(2)
    assert not marker.exists()


def test_missing_tools_are_not_the_harness_fault(gateway, tmp_path):
    failed, result = run(gateway, tmp_path, "echo hi", make_task(tools=["calculator_nope"]))
    assert failed == 1 and result["status"] == "sandbox_error"


@pytest.mark.skipif(
    not (HARNESSES_DIR / "pi" / "node_modules").exists(), reason="npm ci --prefix harnesses/pi"
)
def test_pi_uses_mcp_through_code_mode(gateway, tmp_path, monkeypatch):
    explore = 'return { tools: ALL_TOOLS.map((t) => t.name), api: await api("calculator") };'
    solve = """
        const sums = await Promise.all([[19, 23], [1, 2]].map(
          ([a, b]) => tools.mcp__calculator__add({ a, b })));
        return sums.map((s) => s.content[0].text).join(" and ");
    """
    steps = [
        lambda messages: ("codemode", {"code": explore}),
        lambda messages: ("codemode", {"code": solve}),
        lambda messages: f"Tools said: {tool_output(messages).splitlines()[-1]}",
    ]
    with ScriptedModel(*steps) as model:
        monkeypatch.setenv("LLM_BASE_URL", model.base_url)
        monkeypatch.setenv("LLM_API_KEY", "key-from-env")
        failed, result = run(gateway, tmp_path, "pi", model="vendor/some-model")
    assert (failed, result["answer"]) == (0, "Tools said: 42 and 3"), result
    assert result["tool_calls"] == 2
    assert result["usage"]["input_tokens"] == 30

    first, second, _ = model.requests
    assert first["model"] == "vendor/some-model"
    assert "key-from-env" in str(first["headers"])
    assert [tool["function"]["name"] for tool in first["tools"]] == ["codemode"]
    system = next(m["content"] for m in first["messages"] if m["role"] in ("system", "developer"))
    assert "mcp__calculator" in str(system) and "connecting" not in str(system)
    # Scripts can reach the task's tools and nothing else, such as pi's bash.
    explored = json.loads(tool_output(second["messages"]).splitlines()[-1])
    assert explored["tools"] == ["mcp__calculator__add"]


@pytest.mark.skipif(
    not (HARNESSES_DIR / "pi" / "node_modules").exists(), reason="npm ci --prefix harnesses/pi"
)
def test_pi_reports_model_errors(gateway, tmp_path, monkeypatch):
    monkeypatch.setenv("LLM_BASE_URL", f"{gateway}/no-such-api")
    failed, result = run(gateway, tmp_path, "pi")
    assert failed == 1
    assert result["status"] == "harness_error" and "404" in result["error"]
