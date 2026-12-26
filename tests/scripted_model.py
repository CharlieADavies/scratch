"""An OpenAI-compatible Chat Completions server that replies from a script, not an LLM.

Each step is a function of the request's messages that returns either a string (the
assistant's text) or a (tool name, arguments) pair.
"""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def tool_output(messages):
    """The text of the latest tool result."""
    content = next(m for m in reversed(messages) if m["role"] == "tool")["content"]
    return content if isinstance(content, str) else "".join(part["text"] for part in content)


class ScriptedModel:
    def __init__(self, *steps):
        self.requests = []
        model = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                step = steps[len(model.requests)]
                model.requests.append({"path": self.path, "headers": dict(self.headers), **body})
                self.reply(body, step(body["messages"]))

            def reply(self, body, output):
                message = {"role": "assistant", "content": None}
                finish = "stop"
                if isinstance(output, str):
                    message["content"] = output
                else:
                    name, arguments = output
                    finish = "tool_calls"
                    message["tool_calls"] = [{
                        "index": 0, "id": f"call_{len(model.requests)}", "type": "function",
                        "function": {"name": name, "arguments": json.dumps(arguments)},
                    }]
                common = {"id": "scripted", "created": 0, "model": body["model"]}
                usage = {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}
                self.send_response(200)
                if body.get("stream"):
                    self.send_header("Content-Type", "text/event-stream")
                    self.end_headers()
                    chunks = [
                        {"choices": [{"index": 0, "delta": message, "finish_reason": None}]},
                        {"choices": [{"index": 0, "delta": {}, "finish_reason": finish}]},
                        {"choices": [], "usage": usage},
                    ]
                    for chunk in chunks:
                        event = {**common, "object": "chat.completion.chunk", **chunk}
                        self.wfile.write(f"data: {json.dumps(event)}\n\n".encode())
                    self.wfile.write(b"data: [DONE]\n\n")
                else:
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(json.dumps({
                        **common, "object": "chat.completion", "usage": usage,
                        "choices": [{"index": 0, "message": message, "finish_reason": finish}],
                    }).encode())

            def log_message(self, *args):
                pass

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.base_url = f"http://127.0.0.1:{self._server.server_port}/v1"

    def __enter__(self):
        threading.Thread(target=self._server.serve_forever, daemon=True).start()
        return self

    def __exit__(self, *exc):
        self._server.shutdown()
        self._server.server_close()
