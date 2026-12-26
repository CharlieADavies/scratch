"""The LLM behind scoring and diagnosis: an OpenAI-compatible endpoint, or any command."""

import asyncio
import json
import os
import random
import tempfile

import httpx

DEFAULT_MODEL = "gemini/gemini-3.1-pro-preview"
ATTEMPTS = 5
RETRY_STATUSES = {408, 409, 429, 500, 502, 503, 504, 529}


class JudgeError(Exception):
    pass


class EndpointJudge:
    """Chat Completions with a JSON schema. EVAL_LLM_* falls back to LLM_*."""

    def __init__(self, model=None):
        self.name = model or os.environ.get("EVAL_LLM_MODEL") or DEFAULT_MODEL
        base_url = os.environ.get("EVAL_LLM_BASE_URL") or os.environ.get("LLM_BASE_URL")
        api_key = os.environ.get("EVAL_LLM_API_KEY") or os.environ.get("LLM_API_KEY")
        if not base_url or not api_key:
            raise SystemExit(
                "Set EVAL_LLM_BASE_URL and EVAL_LLM_API_KEY (or LLM_*), or use --judge-cmd"
            )
        self._url = f"{base_url.rstrip('/')}/chat/completions"
        self._headers = {"Authorization": f"Bearer {api_key}"}

    async def ask(self, prompt, schema):
        body = {
            "model": self.name,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0,
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "verdict", "schema": schema},
            },
        }
        async with httpx.AsyncClient(timeout=180) as client:
            response = await client.post(self._url, headers=self._headers, json=body)
            if response.status_code == 400 and "temperature" in response.text:
                del body["temperature"]  # some reasoning models only accept their default
                response = await client.post(self._url, headers=self._headers, json=body)
        if response.status_code != 200:
            error = JudgeError(f"HTTP {response.status_code}: {response.text[:300]}")
            error.retryable = response.status_code in RETRY_STATUSES
            raise error
        return response.json()["choices"][0]["message"]["content"]


class CommandJudge:
    """A shell command that reads the prompt on stdin and prints the JSON verdict."""

    def __init__(self, command):
        self.name = command

    async def ask(self, prompt, schema):
        prompt += (
            "\n\nReply with only a JSON object, no other text, matching this JSON schema:\n"
            + json.dumps(schema)
        )
        with tempfile.TemporaryDirectory(prefix="atlas-judge-") as workdir:
            process = await asyncio.create_subprocess_exec(
                "sh", "-c", self.name, cwd=workdir,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, stderr = await process.communicate(prompt.encode())
        if process.returncode:
            raise JudgeError(f"exit status {process.returncode}: {(stderr or stdout).decode()[:300]}")
        return stdout.decode()


def parse_object(text):
    """The JSON object in a reply, which may be wrapped in a code fence or prose."""
    start, end = text.find("{"), text.rfind("}")
    return json.loads(text[start : end + 1])


async def verdict(judge, prompt, schema, attempts=ATTEMPTS):
    """Ask the judge until it gives a usable reply. Raises JudgeError if it never does."""
    for attempt in range(1, attempts + 1):
        try:
            reply = parse_object(await judge.ask(prompt, schema))
            missing = [key for key in schema["required"] if key not in reply]
            if missing:
                raise JudgeError(f"reply lacks {', '.join(missing)}")
            for key, spec in schema["properties"].items():
                if "enum" in spec and reply.get(key) not in spec["enum"]:
                    raise JudgeError(f"unexpected {key}: {reply.get(key)!r}")
            return reply
        except (JudgeError, httpx.HTTPError, ValueError, KeyError) as exc:
            if attempt == attempts or not getattr(exc, "retryable", True):
                raise JudgeError(str(exc) or repr(exc)) from exc
            await asyncio.sleep(min(2**attempt, 30) * random.uniform(0.5, 1.5))
