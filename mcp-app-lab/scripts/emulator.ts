/**
 * Start the MCP server and the emulated host over HTTPS, then keep them running
 * so you can poke at the views in a real browser:
 *
 *   npm run emulator
 *
 * The *.test hostnames only resolve inside a Chrome started with the flags printed below.
 */
import { startServers, HOST_ORIGIN } from "../tests/env.js";

const srv = await startServers();
const url = `${HOST_ORIGIN}/?profile=claude`;
console.log(`
MCP server   https://api.lab.test:3443/mcp   (data in ${srv.dataDir})
Emulated host ${url}

Open it with:
  google-chrome --user-data-dir=/tmp/mcp-app-lab-chrome \\
    --host-resolver-rules="MAP *.test 127.0.0.1" --ignore-certificate-errors \\
    "${url}"

Query params: profile=claude|spec|opaque|open  timing=during|after  domain=honor|ignore  conv=<id>
Ctrl+C to stop.`);
const stop = () => {
  srv.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
