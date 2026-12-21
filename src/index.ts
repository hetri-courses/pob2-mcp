#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import {
  SERVER_NAME,
  SERVER_VERSION,
  TOOLS,
  runTool,
  recycleBridge,
  watchModules,
} from "./core.js";
const server = new Server(
  { name: SERVER_NAME, version: SERVER_VERSION },
  // Declare tools.listChanged so the client honors our hot-reload notifications
  { capabilities: { tools: { listChanged: true } } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS,
}));

let queue = Promise.resolve();
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const result = queue.then(() => runTool(params.name, params.arguments));
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
});
watchModules(() =>
  server.notification({ method: "notifications/tools/list_changed" }),
);
const shutdown = async () => {
  await recycleBridge("shutdown");
  process.exit(0);
};
process.stdin.on("end", shutdown);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(
  `[${SERVER_NAME} v${SERVER_VERSION}] ready on stdio` +
    (process.env.POB2_HOT_RELOAD === "1" ? " (hot-reload on)" : "") +
    (process.env.POB_FORK_PATH
      ? ` (lua bridge available)`
      : ` (Phase 1 only — POB_FORK_PATH not set)`),
);
