"""`atlas diagnose`: classify why each imperfect task fell short.

Uses upstream MCP-Atlas's taxonomy and judging instructions. What the agent did comes from
the gateway's call log, so diagnosis works the same for every harness.
"""

import asyncio
import json
from collections import Counter

from .judge import JudgeError, verdict
from .run import read_json, write_json

MODES = {
    "malformed_call": ("tool_call", "Right tool, wrong parameters: missing arguments, bad types, or wrong values."),
    "wrong_tool": ("tool_call", "Picked a tool that cannot answer the subtask, even though a correct tool was available."),
    "no_tool_use": ("tool_call", "Answered from internal knowledge without calling any tool, even though tools were required."),
    "err_recovery": ("tool_call", "A tool returned an error and the model could not adapt: it retried identically, looped, or gave up."),
    "task_misunderstanding": ("cognitive", "Answered a different question than the one asked, or missed a key requirement in the prompt."),
    "faulty_synthesis": ("cognitive", "Had the right tool outputs but combined or interpreted them incorrectly. Not a logic error."),
    "response_misparsing": ("cognitive", "Got valid tool output but misread its structure or extracted the wrong field."),
    "early_termination": ("cognitive", "Understood the task but stopped before completing all the required steps."),
    "hallucinated_fact": ("cognitive", "Stated something in the final answer that did not appear in any tool output."),
    "logical_error": ("cognitive", "Multi-step reasoning chain was flawed even though the underlying data were correct."),
    "constraint_violation": ("cognitive", "Ignored an explicit condition or filter stated in the prompt."),
}
SCHEMA = {
    "type": "object",
    "properties": {
        "primary_mode": {"type": "string", "enum": list(MODES)},
        "contributing_modes": {"type": "array", "items": {"type": "string", "enum": list(MODES)}},
        "confidence": {"type": "number"},
        "summary": {"type": "string"},
    },
    "required": ["primary_mode", "contributing_modes", "confidence", "summary"],
}
PROMPT = """You are diagnosing why a model failed on an MCP (Model Context Protocol) tool-use evaluation task.

The model had to use live MCP tools to answer a multi-step question. Its final text response was scored against ground-truth claims.

TASK PROMPT:
{prompt}

COVERAGE SCORE: {coverage:.0%}
{context}
EXPECTED BEHAVIOR (reference solution):
{reference}

WHAT THE MODEL DID (every tool call, in order):
{calls}

THE MODEL'S FINAL RESPONSE (this is what was scored):
{answer}

MISSED OR PARTIAL CLAIMS, with the scorer's reasons:
{missed}

FAILURE MODES:
{modes}

HOW TO DECIDE:
1. Locate where the model went off-track and what should have happened instead.
2. Decide whether the failure is in tool interaction or in reasoning, then pick the most specific mode. Tricky boundaries:
   - response_misparsing = read the wrong field or row; faulty_synthesis = read everything right but combined it wrong.
   - logical_error = the reasoning chain itself was flawed (wrong condition or filter); use faulty_synthesis only when no other mode explains it better.
   - hallucinated_fact = stated a fact not in any tool output; no_tool_use = bypassed tools entirely.
   - malformed_call = first incorrect use of parameters; err_recovery = the same error repeated without adapting.
3. primary_mode is the one that best explains the coverage gap. contributing_modes lists any others.
4. In summary, say in one or two sentences what went wrong, citing the specific call or sentence."""


def shorten(value, limit):
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text if len(text) <= limit else f"{text[:limit]}… [{len(text) - limit} more characters]"


def render_calls(calls):
    lines = []
    for call in calls[:150]:
        text = " ".join(block.get("text", f"[{block['type']}]") for block in call.get("result", []))
        outcome = "ERROR" if call.get("is_error") else "ok"
        lines.append(
            f"{call['index'] + 1}. {call['server']}_{call['tool']}({shorten(call['args'], 800)})\n"
            f"   {outcome}: {shorten(text, 600)}"
        )
    if len(calls) > 150:
        lines.append(f"… and {len(calls) - 150} more calls")
    return "\n".join(lines) or "(no tool calls)"


def render_reference(messages):
    lines = []
    for message in messages:
        for call in message.get("tool_calls") or []:
            function = call["function"]
            lines.append(f"call {function['name']}({shorten(function['arguments'], 800)})")
        content = message.get("content")
        if isinstance(content, list):
            content = " ".join(block.get("text", "") for block in content)
        if content:
            lines.append(f"{message['role']}: {shorten(content, 1000)}")
    return "\n".join(lines)


def build_prompt(task, result, score, calls):
    context = ""
    if result["status"] == "timeout":
        context = "The model was cut off by the time limit; it did not choose to stop.\n"
    elif any(call.get("over_limit") for call in calls):
        context = "The model used up its limit on tool calls; it did not choose to stop.\n"
    missed = [c for c in score["claims"] if c["outcome"] != "fulfilled"]
    return PROMPT.format(
        prompt=task.prompt,
        coverage=score["coverage"],
        context=context,
        reference=render_reference(task.reference),
        calls=render_calls(calls),
        answer=shorten(result["answer"], 8000) or "(no answer)",
        missed="\n".join(f"- [{c['outcome']}] {c['claim']}\n  {c['reason']}" for c in missed)
        or "\n".join(f"- {claim}" for claim in task.claims),
        modes="\n".join(f"- {mode} ({family}): {text}" for mode, (family, text) in MODES.items()),
    )


async def diagnose_run(tasks, out, judge, concurrency):
    """Diagnoses tasks scored below full coverage and writes diagnosis.json."""
    slots = asyncio.Semaphore(concurrency)
    failed = {}

    async def diagnose_one(task):
        score = read_json(out / task.id / "score.json")
        if not score or score["coverage"] == 1:
            return None
        lines = (out / task.id / "calls.jsonl").read_text().splitlines()
        calls = [json.loads(line) for line in lines]
        prompt = build_prompt(task, read_json(out / task.id / "result.json"), score, calls)
        try:
            async with slots:
                reply = await verdict(judge, prompt, SCHEMA)
        except JudgeError as exc:
            failed[task.id] = str(exc)
            return None
        family = MODES[reply["primary_mode"]][0]
        return {"task": task.id, "coverage": score["coverage"], "family": family, **reply}

    found = [d for d in await asyncio.gather(*map(diagnose_one, tasks)) if d]
    report = {
        "judge": judge.name,
        "families": dict(Counter(d["family"] for d in found).most_common()),
        "modes": dict(Counter(d["primary_mode"] for d in found).most_common()),
        "tasks": found,
        "undiagnosed": failed,
    }
    write_json(out / "diagnosis.json", report)
    return report
