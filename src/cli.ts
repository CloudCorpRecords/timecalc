#!/usr/bin/env node
/**
 * timecalc CLI.
 *
 *   timecalc <tool> '<json-args>'
 *   timecalc mcp
 *   timecalc --version
 *
 * <tool> is one of the 8 captured tools. Each tool
 * subcommand takes a single JSON argument string holding
 * that tool's arguments, computes the result locally the
 * same way the MCP path does, and prints the result
 * content. Exit codes: 0 success, 1 on an isError
 * result, 2 usage error.
 */
import { callTool, VERSION } from "./core.js";
import { TOOL_NAMES } from "./tools.js";
import type { ToolResult } from "./core.js";

function usage(): never {
  console.error(`Usage:
  timecalc <tool> '<json-args>'     one of: ${TOOL_NAMES.join(", ")}
  timecalc mcp
  timecalc --version`);
  process.exit(2);
}

function firstText(result: ToolResult): string {
  const content = result.content;
  if (Array.isArray(content)) {
    for (const item of content) {
      if (
        item !== null &&
        typeof item === "object" &&
        (item as { type?: unknown }).type === "text" &&
        typeof (item as { text?: unknown }).text === "string"
      ) {
        return (item as { text: string }).text;
      }
    }
  }
  return JSON.stringify(content);
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "--version" || cmd === "-v") {
    console.log(VERSION);
    return;
  }
  if (cmd === "mcp") {
    if (rest.length !== 0) usage();
    const { startMcpServer } = await import("./mcp.js");
    await startMcpServer();
    return;
  }
  if (!TOOL_NAMES.includes(cmd ?? "")) usage();
  if (rest.length > 1) usage();
  let args: Record<string, unknown> = {};
  if (rest.length === 1) {
    try {
      const parsed: unknown = JSON.parse(rest[0]);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        usage();
      }
      args = parsed as Record<string, unknown>;
    } catch {
      console.error("error: argument must be a JSON object string");
      process.exit(2);
    }
  }
  const result = callTool(cmd, args);
  if (result.isError) {
    console.error(`error: ${firstText(result)}`);
    process.exit(1);
  }
  console.log(firstText(result));
}

void main();
