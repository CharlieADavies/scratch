import json

from mcp_atlas.tasks import SERVERS_JSON, load_tasks


def row(id, enabled, used, claims='["a"]'):
    calls = [{"function": {"name": name, "arguments": "{}"}} for name in used]
    return {
        "TASK": id, "PROMPT": "p", "GTFA_CLAIMS": claims, "ENABLED_TOOLS": json.dumps(enabled),
        "TRAJECTORY": json.dumps([{"role": "assistant", "content": "", "tool_calls": calls}]),
    }


def test_suites(tmp_path):
    dataset = tmp_path / "tasks.jsonl"
    dataset.write_text("\n".join(map(json.dumps, [
        row("all-free", ["git_git_log", {"name": "fetch_fetch"}], ["git_git_log"]),
        row("distractor", ["git_git_log", "slack_post"], ["git_git_log"], "['it\\'s', \"b\"]"),
        row("needs-key", ["git_git_log", "slack_post"], ["slack_post"]),
    ])))
    tasks = {task.id: task for task in load_tasks("keyfree", dataset)}
    assert list(tasks) == ["all-free", "distractor"]
    assert tasks["all-free"].tools == ["git_git_log", "fetch_fetch"]
    assert tasks["distractor"].tools == ["git_git_log"]
    assert tasks["distractor"].claims == ["it's", "b"]
    assert [task.id for task in load_tasks("strict", dataset)] == ["all-free"]


def test_no_server_takes_credentials():
    servers = json.loads(SERVERS_JSON.read_text())["servers"]
    assert len(servers) == 20
    for name, spec in servers.items():
        assert "_" not in name  # tool names are split on the first underscore
        assert "${" not in json.dumps(spec)
        assert spec["check"]["expect"]
