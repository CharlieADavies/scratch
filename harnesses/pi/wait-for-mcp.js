// A pi extension that holds the prompt until every MCP server has connected. pi connects them
// in the background, so without this the system prompt lists them as "connecting" or not
// depending on timing.
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const TIMEOUT_MS = 60_000;

export default function (pi) {
  const { mcpServers } = JSON.parse(readFileSync(process.env.ATLAS_MCP_CONFIG, "utf8"));
  const prefixes = Object.keys(mcpServers).map((name) => `mcp__${name.replace(/\W/g, "_")}__`);

  pi.on("input", async () => {
    const deadline = Date.now() + TIMEOUT_MS;
    const missing = () => {
      const tools = pi.getAllTools().map((tool) => tool.name);
      return prefixes.filter((prefix) => !tools.some((name) => name.startsWith(prefix)));
    };
    while (missing().length) {
      if (Date.now() > deadline) {
        console.error(`MCP servers did not connect: ${missing().join(", ")}`);
        process.exit(1);
      }
      await sleep(50);
    }
  });
}
