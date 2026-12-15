/**
 * timecalc MCP server. Tools: the 8 captured tools for
 * the hosted service at epochcalc.com (see core.ts).
 *
 * This file uses the low-level Server API rather than
 * McpServer: the high-level helper rebuilds schemas from
 * zod and rewrites what is served, which would break
 * exact parity with the captured tools/list. Here
 * tools/list is answered locally from the core's literal
 * definitions — the verbatim objects from the upstream
 * capture — and every tools/call is executed locally by
 * the compute core; there is no upstream hop.
 *
 * A failed computation arrives as an isError result
 * carrying a `timecalc error:` text, built by the core.
 * Unknown tool names are rejected with McpError
 * MethodNotFound, and non-object arguments with McpError
 * InvalidParams, before any computation happens.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { callTool, TOOL_DEFS, VERSION } from "./core.js";
import { isKnownTool } from "./tools.js";
import type { TimecalcDeps, ToolResult } from "./core.js";

/**
 * Validate and execute a single tools/call through the
 * local core. Exported so this layer can be tested
 * directly without a stdio transport.
 */
export async function handleCallTool(
  name: string,
  args: unknown,
  deps: TimecalcDeps = {},
): Promise<ToolResult> {
  if (!isKnownTool(name)) {
    throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
  }
  if (
    args !== undefined &&
    (typeof args !== "object" || args === null || Array.isArray(args))
  ) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Arguments for tool ${name} must be a JSON object`,
    );
  }
  return callTool(name, (args ?? {}) as Record<string, unknown>, deps);
}

/** Build the stdio MCP server (transport not yet connected). */
export function createServer(deps: TimecalcDeps = {}): Server {
  const server = new Server(
    { name: "timecalc", version: VERSION },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOL_DEFS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const result = await handleCallTool(name, args, deps);
    return result as never;
  });

  return server;
}

/** Connect the MCP server over stdio. */
export async function startMcpServer(deps: TimecalcDeps = {}): Promise<void> {
  await createServer(deps).connect(new StdioServerTransport());
}
