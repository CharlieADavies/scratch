import asyncio

import httpx
import pytest
from mcp import Client

from mcp_atlas import sandbox

from conftest import TOKEN


def in_session(gateway, tools, body, max_tool_calls=100, tool_timeout=30):
    """Run `body(client, session)` connected to the calculator endpoint of a new session."""

    async def main():
        async with sandbox.session(gateway, TOKEN, tools, max_tool_calls, tool_timeout) as session:
            url = session.mcp_config["mcpServers"]["calculator"]["url"]
            async with Client(url) as client:
                return await body(client, session)

    return asyncio.run(main())


def text(result):
    return result.content[0].text


def test_only_enabled_tools_can_be_seen_or_called(gateway):
    async def body(client, session):
        tools = [tool.name for tool in (await client.list_tools()).tools]
        return tools, await client.call_tool("secret", {}), await session.calls()

    tools, result, calls = in_session(gateway, ["calculator_add"], body)
    assert tools == ["add"]
    assert result.is_error and "unknown tool" in text(result)
    assert [(call["tool"], call["is_error"]) for call in calls] == [("secret", True)]


def test_calls_are_logged_with_their_results(gateway):
    async def body(client, session):
        await client.call_tool("add", {"a": 2, "b": 3})
        return await session.calls()

    [call] = in_session(gateway, ["calculator_add"], body)
    assert (call["server"], call["tool"], call["args"]) == ("calculator", "add", {"a": 2, "b": 3})
    assert call["result"][0]["text"] == "5" and not call["is_error"]


def test_call_limit(gateway):
    async def body(client, session):
        results = [await client.call_tool("add", {"a": 1, "b": 1}) for _ in range(3)]
        return [result.is_error for result in results], await session.calls()

    errors, calls = in_session(gateway, ["calculator_add"], body, max_tool_calls=2)
    assert errors == [False, False, True]
    assert calls[2]["over_limit"]


def test_argument_overrides(gateway):
    async def body(client, session):
        return await client.call_tool("echo", {"text": "hi"})

    assert text(in_session(gateway, ["calculator_echo"], body)) == "HI"


def test_slow_calls_time_out(gateway):
    async def body(client, session):
        return await client.call_tool("sleep", {"seconds": 5})

    result = in_session(gateway, ["calculator_sleep"], body, tool_timeout=0.5)
    assert result.is_error and "timed out" in text(result)


def test_a_crashed_server_is_restarted(gateway):
    async def body(client, session):
        return await client.call_tool("crash", {}), await client.call_tool("add", {"a": 1, "b": 2})

    crashed, after = in_session(gateway, ["calculator_crash", "calculator_add"], body)
    assert crashed.is_error and "crashed" in text(crashed)
    assert text(after) == "3"


@pytest.mark.parametrize("tools", [["whois_domain"], ["calculator_nope"], ["github_search"]])
def test_a_session_without_all_its_tools_is_an_error(gateway, tools):
    async def body(client, session):
        raise AssertionError("should not start")

    with pytest.raises(sandbox.SandboxError, match="|".join(["whois", *tools])):
        in_session(gateway, tools, body)


def test_access(gateway):
    with httpx.Client(base_url=gateway, trust_env=False) as http:
        assert http.post("/sessions", json={"tools": []}).status_code == 401
        assert http.get("/sessions/x/calls", headers={"Authorization": "Bearer no"}).status_code == 401
        assert http.post("/mcp/not-a-session/calculator", json={}).status_code == 404
