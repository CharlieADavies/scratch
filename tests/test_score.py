import asyncio
import json

import pytest

from mcp_atlas import judge as judging
from mcp_atlas.diagnose import diagnose_run
from mcp_atlas.judge import CommandJudge, EndpointJudge, JudgeError, verdict
from mcp_atlas.run import write_json
from mcp_atlas.score import SCHEMA, score_run
from mcp_atlas.tasks import Task

from scripted_model import ScriptedModel


class FakeJudge:
    """Finds a claim fulfilled if it appears in the answer, half so if its first word does."""

    name = "fake"

    def __init__(self):
        self.asked = 0

    async def ask(self, prompt, schema):
        self.asked += 1
        if "primary_mode" in schema["properties"]:
            assert "calculator_add" in prompt
            return json.dumps({"primary_mode": "wrong_tool", "contributing_modes": [],
                               "confidence": 1, "summary": "s"})
        claim = prompt.split("CLAIM TO EVALUATE:\n")[1].split("\nMODEL RESPONSE")[0]
        answer = prompt.split("TO ANALYZE:\n")[1].split("\nINSTRUCTIONS")[0]
        if claim == "unjudgeable":
            raise JudgeError("no")
        outcome = ("fulfilled" if claim in answer
                   else "partially_fulfilled" if claim.split()[0] in answer else "not_fulfilled")
        return json.dumps({"claim_text": claim, "coverage_outcome": outcome,
                           "justification": "j", "confidence_level": 1})


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    async def no_sleep(seconds):
        pass

    monkeypatch.setattr(judging.asyncio, "sleep", no_sleep)


def make_run(tmp_path, tasks):
    """`tasks` is {id: (claims, status, answer, strict)}."""
    write_json(tmp_path / "run.json", {"harness": "h"})
    parsed = []
    for id, (claims, status, answer, strict) in tasks.items():
        (tmp_path / id).mkdir()
        write_json(tmp_path / id / "result.json", {
            "task": id, "status": status, "answer": answer, "strict": strict,
            "tool_calls": 1, "usage": None,
        })
        call = {"index": 0, "server": "calculator", "tool": "add", "args": {}, "result": []}
        (tmp_path / id / "calls.jsonl").write_text(json.dumps(call) + "\n")
        parsed.append(Task(id, "prompt", [], claims, [], strict))
    return parsed


def test_scores(tmp_path):
    tasks = make_run(tmp_path, {
        "full": (["red fox", "blue sky"], "completed", "red fox, blue sky", True),
        "partial": (["red fox", "blue sky"], "completed", "red fox, blue sea", False),
        "half": (["red fox", "blue sky"], "completed", "red fox", False),
        "late": (["red fox"], "timeout", "", False),
        "broken": (["red fox"], "harness_error", "red fox", False),
        "unclear": (["red fox", "unjudgeable"], "completed", "red fox", False),
    })
    tasks.append(Task("not-run", "", [], ["x"], [], False))
    fake = FakeJudge()
    summary = asyncio.run(score_run(tasks, tmp_path, fake, 4))
    assert summary["keyfree"] == {
        "tasks": 4, "mean_coverage": 0.5625, "pass_rate_0.75": 0.5, "pass_rate_0.50": 0.75,
        "timeouts": 1, "mean_tool_calls": 1,
    }
    assert summary["strict"]["tasks"] == 1
    assert summary["unscored"] == {"broken": "harness_error", "unclear": "judge failed: no"}

    # Scoring again only asks about what is still missing.
    fake.asked = 0
    asyncio.run(score_run(tasks[:4], tmp_path, fake, 4))
    assert fake.asked == 0

    report = asyncio.run(diagnose_run(tasks, tmp_path, fake, 4))
    assert {d["task"] for d in report["tasks"]} == {"partial", "half", "late"}
    assert report["families"] == {"tool_call": 3}


GOOD = {"claim_text": "c", "coverage_outcome": "fulfilled", "justification": "j", "confidence_level": 1}


def test_command_judge():
    judge = CommandJudge(f"grep -q 'the prompt' && echo '```json' && echo '{json.dumps(GOOD)}' && echo '```'")
    assert asyncio.run(verdict(judge, "the prompt", SCHEMA)) == GOOD


def test_endpoint_judge_retries_unusable_replies(monkeypatch):
    bad = {**GOOD, "coverage_outcome": "maybe"}
    replies = [lambda m, r=r: r for r in ("not json", json.dumps(bad), json.dumps(GOOD))]
    with ScriptedModel(*replies) as model:
        monkeypatch.setenv("EVAL_LLM_BASE_URL", model.base_url)
        monkeypatch.setenv("EVAL_LLM_API_KEY", "k")
        assert asyncio.run(verdict(EndpointJudge("judge-model"), "p", SCHEMA)) == GOOD
    assert model.requests[0]["model"] == "judge-model"
    assert len(model.requests) == 3
