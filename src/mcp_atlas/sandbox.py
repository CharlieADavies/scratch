"""Starting sandboxes and talking to the gateway inside them."""

import asyncio
import os
import secrets
import shlex
import time
from contextlib import asynccontextmanager

import httpx

DEFAULT_IMAGE = "mcp-atlas-keyfree"
TOKEN_VAR = "ATLAS_GATEWAY_TOKEN"


class SandboxError(Exception):
    pass


async def docker(*args, env=None):
    process = await asyncio.create_subprocess_exec(
        "docker", *args,
        env=os.environ | (env or {}),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await process.communicate()
    if process.returncode:
        raise SandboxError(f"docker {args[0]}: {stderr.decode().strip()}")
    return stdout.decode().strip()


def extra_docker_args():
    return shlex.split(os.environ.get("ATLAS_DOCKER_ARGS", ""))


@asynccontextmanager
async def container(image):
    """A fresh sandbox container; yields its (url, token)."""
    token = secrets.token_urlsafe(24)
    # Naming it up front means it can be removed even if `docker run` is interrupted.
    name = f"mcp-atlas-{secrets.token_hex(6)}"
    try:
        await docker(
            "run", "--detach", "--rm", "--init", "--name", name,
            "--publish", "127.0.0.1::1984", "--env", TOKEN_VAR,
            *extra_docker_args(), image,
            env={TOKEN_VAR: token},
        )
        address = (await docker("port", name, "1984/tcp")).splitlines()[0]
        url = f"http://{address}"
        await wait_until_healthy(url)
        yield url, token
    finally:
        try:
            await asyncio.shield(docker("rm", "--force", name))
        except SandboxError:
            pass  # already gone


async def wait_until_healthy(url, timeout=60):
    deadline = time.monotonic() + timeout
    async with httpx.AsyncClient(trust_env=False) as client:
        while time.monotonic() < deadline:
            try:
                if (await client.get(f"{url}/health")).status_code == 200:
                    return
            except httpx.TransportError:
                pass
            await asyncio.sleep(0.2)
    raise SandboxError(f"the gateway at {url} was not healthy within {timeout}s")


@asynccontextmanager
async def existing(url):
    """An already running gateway, shared between tasks."""
    token = os.environ.get(TOKEN_VAR)
    if not token:
        raise SandboxError(f"--sandbox-url needs {TOKEN_VAR} to be set to the gateway's token")
    yield url.rstrip("/"), token


class Session:
    """One task's restricted view of the servers. See sandbox/gateway/atlas_gateway/app.py."""

    def __init__(self, client, info):
        self._client = client
        self._id = info["id"]
        self.mcp_config = {
            "mcpServers": {
                name: {"type": "http", "url": str(client.base_url).rstrip("/") + path}
                for name, path in info["servers"].items()
            }
        }

    async def calls(self):
        response = await self._client.get(f"/sessions/{self._id}/calls")
        response.raise_for_status()
        return response.json()


@asynccontextmanager
async def session(url, token, tools, max_tool_calls, tool_timeout):
    async with httpx.AsyncClient(
        base_url=url, headers={"Authorization": f"Bearer {token}"}, timeout=180, trust_env=False
    ) as client:
        try:
            response = await client.post("/sessions", json={
                "tools": tools, "max_tool_calls": max_tool_calls, "tool_timeout": tool_timeout,
            })
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise SandboxError(f"could not start a session: {exc!r}") from exc
        info = response.json()
        try:
            # Without all of its tools a task may be unsolvable, so don't score it.
            if info["failed"] or info["unknown"]:
                raise SandboxError(f"failed servers: {info['failed']}, unknown tools: {info['unknown']}")
            yield Session(client, info)
        finally:
            try:
                await client.delete(f"/sessions/{info['id']}")
            except httpx.HTTPError:
                pass  # the container is about to be removed anyway
