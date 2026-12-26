"""`atlas score`: what share of each task's ground-truth claims does the answer cover?

The prompt, outcome values and pass thresholds are the ones upstream MCP-Atlas uses. Each
claim is judged on its own. Two differences: a claim the judge could not evaluate leaves its
task unscored instead of counting as wrong, and re-running only judges what is missing.
"""

import asyncio
import statistics

from .judge import JudgeError, verdict
from .run import read_json, write_json

THRESHOLDS = (0.75, 0.5)
OUTCOMES = {"fulfilled": 1.0, "partially_fulfilled": 0.5, "not_fulfilled": 0.0}
SCHEMA = {
    "type": "object",
    "properties": {
        "claim_text": {"type": "string"},
        "coverage_outcome": {"type": "string", "enum": list(OUTCOMES)},
        "justification": {"type": "string"},
        "confidence_level": {"type": "number"},
    },
    "required": ["claim_text", "coverage_outcome", "justification", "confidence_level"],
}
PROMPT = """You are evaluating how well a model's response addresses a specific expert-defined claim.
SCORING CRITERIA:
- fulfilled: Claim is completely and accurately addressed. The response covers all key details.
- partially_fulfilled: Claim is partially addressed. The response covers some but not all key details.
- not_fulfilled: Claim is not addressed. The response does not include any key details.
NUMERICAL COMPARISON GUIDELINES:
- For numerical values, use reasonable approximation thresholds:
  * Exact match NOT required for decimals
  * Values within 5% of the claimed number are considered matching
  * For percentages, ±1 percentage points is acceptable
  * Round to appropriate significant figures based on context
- Consider the precision appropriate to the domain:
  * Scientific measurements may need higher precision
  * General statistics/estimates can have looser matching
  * Financial figures should match to reasonable business precision (e.g., millions/billions don't need exact cents)
- If a number is expressed differently but mathematically equivalent (e.g., "0.5" vs "50%" vs "half"), consider it a match
CLAIM TO EVALUATE:
{claim}
MODEL RESPONSE TO ANALYZE:
{response}
INSTRUCTIONS:
1. Determine if the core requirement of the claim is met in the response
2. Check if all key components from the claim appear substantively in the response
   - For numerical values, apply the flexible matching guidelines above
   - Focus on whether the same magnitude and meaning are conveyed
3. Assign the appropriate coverage_outcome
4. Provide specific justification referencing what was/wasn't covered
   - When numbers differ slightly, note if they're within acceptable range
5. Provide a confidence level (0.0-1.0) for your assessment
Be rigorous but fair in your assessment. Focus on whether the response conveys the same information as the claim, not on exact numerical precision unless precision is critical to the claim's meaning."""


async def score_task(task, answer, judge, slots):
    if not answer:
        return {"coverage": 0.0, "claims": [], "note": "no answer"}

    async def judge_claim(claim):
        async with slots:
            reply = await verdict(judge, PROMPT.format(claim=claim, response=answer), SCHEMA)
        return {
            "claim": claim,
            "outcome": reply["coverage_outcome"],
            "reason": reply["justification"],
        }

    claims = await asyncio.gather(*(judge_claim(claim) for claim in task.claims))
    coverage = sum(OUTCOMES[c["outcome"]] for c in claims) / len(claims)
    return {"coverage": round(coverage, 3), "claims": claims}


def summarize(scored):
    """`scored` is a list of (result, score) pairs."""
    coverages = [score["coverage"] for _, score in scored]
    if not coverages:
        return {"tasks": 0}
    summary = {"tasks": len(scored), "mean_coverage": round(statistics.mean(coverages), 4)}
    for threshold in THRESHOLDS:
        passed = sum(coverage >= threshold for coverage in coverages)
        summary[f"pass_rate_{threshold:.2f}"] = round(passed / len(coverages), 4)
    summary["timeouts"] = sum(result["status"] == "timeout" for result, _ in scored)
    summary["mean_tool_calls"] = round(statistics.mean(r["tool_calls"] for r, _ in scored), 1)
    costs = [(result["usage"] or {}).get("cost_usd") for result, _ in scored]
    if None not in costs:
        summary["cost_usd"] = round(sum(costs), 4)
    return summary


async def score_run(tasks, out, judge, concurrency):
    """Scores the finished tasks of a run and writes summary.json. Returns the summary."""
    slots = asyncio.Semaphore(concurrency)
    unscored = {}

    async def score_one(task):
        result = read_json(out / task.id / "result.json")
        if not result:
            return None  # not run
        if result["status"] not in ("completed", "timeout"):
            unscored[task.id] = result["status"]
            return None
        path = out / task.id / "score.json"
        score = read_json(path)
        if not score or score["judge"] != judge.name:
            try:
                score = await score_task(task, result["answer"], judge, slots)
            except JudgeError as exc:
                unscored[task.id] = f"judge failed: {exc}"
                return None
            score["judge"] = judge.name
            write_json(path, score)
        return result, score

    scored = [pair for pair in await asyncio.gather(*map(score_one, tasks)) if pair]
    summary = {
        **read_json(out / "run.json"),
        "judge": judge.name,
        "keyfree": summarize(scored),
        "strict": summarize([pair for pair in scored if pair[0]["strict"]]),
        "unscored": unscored,
    }
    write_json(out / "summary.json", summary)
    return summary
