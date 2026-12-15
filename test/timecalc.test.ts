import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { callTool, KNOWN_EVENTS } from "../src/core.js";
import type { ToolResult } from "../src/core.js";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { TOOL_DEFS, VERSION } from "../src/core.js";
import { TOOL_NAMES } from "../src/tools.js";
import { handleCallTool } from "../src/mcp.js";
import type { ToolDef } from "../src/core.js";
/**
 * Every test runs against the injectable clock seam: a
 * fixed "now" of Sunday 2026-09-06T12:00:00Z, so the
 * whole suite is deterministic and never touches the
 * live system clock or any network.
 */

const NOW = Date.UTC(2026, 8, 6, 12, 0, 0); // 2026-09-06T12:00:00Z, a Sunday
const deps = { now: () => NOW };

function payload(result: ToolResult): Record<string, unknown> {
  assert.equal(result.isError, undefined, `unexpected error result: ${result.content[0]?.text}`);
  return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

function errorText(result: ToolResult): string {
  assert.equal(result.isError, true, "expected an isError result");
  const text = result.content[0].text;
  assert.ok(text.startsWith("timecalc error:"), `error text must start with 'timecalc error:': ${text}`);
  return text;
}

describe("time_now", () => {
  it("reports the injected clock in UTC", () => {
    const out = payload(callTool("time_now", {}, deps));
    assert.equal(out.epoch_seconds, NOW / 1000);
    assert.equal(out.epoch_milliseconds, NOW);
    assert.equal(out.iso8601, "2026-09-06T12:00:00.000+00:00");
    assert.equal(out.utc_offset, "+00:00");
    assert.equal(out.is_dst, false);
    assert.equal(out.weekday, "Sunday");
  });

  it("reports the wall clock in an IANA zone with offset and DST", () => {
    const out = payload(callTool("time_now", { timezone: "America/New_York" }, deps));
    assert.equal(out.iso8601, "2026-09-06T08:00:00.000-04:00");
    assert.equal(out.utc_offset, "-04:00");
    assert.equal(out.is_dst, true);
  });

  it("rejects an unknown zone, naming the argument", () => {
    const text = errorText(callTool("time_now", { timezone: "Not/AZone" }, deps));
    assert.match(text, /"timezone"/);
  });
});

describe("convert_timestamp", () => {
  it("auto-detects seconds", () => {
    const out = payload(callTool("convert_timestamp", { timestamp: 1748736543 }, deps));
    assert.equal(out.utc_iso8601, "2025-06-01T00:09:03.000Z");
    assert.equal(out.epoch_seconds, 1748736543);
    assert.equal(out.epoch_milliseconds, 1748736543000);
    assert.equal(out.weekday, "Sunday");
    assert.match(out.relative as string, /ago$/);
  });

  it("auto-detects milliseconds at >= 1e11", () => {
    const out = payload(callTool("convert_timestamp", { timestamp: 1748736543000 }, deps));
    assert.equal(out.epoch_seconds, 1748736543);
  });

  it("honours an explicit unit over auto-detection", () => {
    const out = payload(
      callTool("convert_timestamp", { timestamp: 1748736543000, unit: "seconds" }, deps),
    );
    assert.equal(out.epoch_milliseconds, 1748736543000000);
  });

  it("renders RFC 2822 and zone offset", () => {
    const out = payload(
      callTool("convert_timestamp", { timestamp: 1748736543, timezone: "America/New_York" }, deps),
    );
    assert.equal(out.rfc2822, "Sat, 31 May 2025 20:09:03 -0400");
    assert.equal(out.utc_offset, "-04:00");
    assert.equal(out.is_dst, true);
  });

  it("errors on a missing timestamp and a bad unit", () => {
    assert.match(errorText(callTool("convert_timestamp", {}, deps)), /"timestamp"/);
    assert.match(
      errorText(callTool("convert_timestamp", { timestamp: 1, unit: "fortnights" }, deps)),
      /"unit"/,
    );
  });
});

describe("parse_datetime", () => {
  it("parses an ISO string with an explicit offset", () => {
    const out = payload(callTool("parse_datetime", { input: "2026-09-06T09:30:00+02:00" }, deps));
    assert.equal(out.epoch_seconds, Date.UTC(2026, 8, 6, 7, 30, 0) / 1000);
  });

  it("reads offset-less SQL strings in the given zone", () => {
    const out = payload(
      callTool("parse_datetime", { input: "2026-09-06 09:30:00", timezone: "America/New_York" }, deps),
    );
    assert.equal(out.epoch_seconds, Date.UTC(2026, 8, 6, 13, 30, 0) / 1000);
  });

  it("parses RFC 2822 and bare Unix timestamps", () => {
    const rfc = payload(callTool("parse_datetime", { input: "Sun, 06 Sep 2026 12:00:00 GMT" }, deps));
    assert.equal(rfc.epoch_seconds, NOW / 1000);
    const bare = payload(callTool("parse_datetime", { input: "1748736543" }, deps));
    assert.equal(bare.epoch_seconds, 1748736543);
  });

  it("errors honestly on unparseable input", () => {
    assert.match(errorText(callTool("parse_datetime", { input: "next tuesdayish" }, deps)), /"input"/);
  });
});

describe("convert_timezone", () => {
  it("converts wall time across zones", () => {
    const out = payload(
      callTool(
        "convert_timezone",
        { datetime: "2026-09-06T09:30", from_timezone: "Asia/Tokyo", to_timezone: "Europe/London" },
        deps,
      ),
    );
    const from = out.from as Record<string, unknown>;
    const to = out.to as Record<string, unknown>;
    assert.equal(from.utc_offset, "+09:00");
    assert.equal(to.utc_offset, "+01:00");
    assert.equal(to.iso8601, "2026-09-06T01:30:00.000+01:00");
    assert.equal(out.difference_hours, -8);
  });

  it("is correct across a DST transition", () => {
    // US spring forward 2026: 2026-03-08 02:00 EST -> 03:00 EDT.
    const out = payload(
      callTool(
        "convert_timezone",
        { datetime: "2026-03-08T01:30", from_timezone: "America/New_York", to_timezone: "UTC" },
        deps,
      ),
    );
    const from = out.from as Record<string, unknown>;
    assert.equal(from.utc_offset, "-05:00");
    assert.equal(from.is_dst, false);
    assert.equal(out.epoch_seconds, Date.UTC(2026, 2, 8, 6, 30, 0) / 1000);
  });

  it("errors on an unknown zone, naming it", () => {
    assert.match(
      errorText(
        callTool(
          "convert_timezone",
          { datetime: "2026-09-06T09:30", from_timezone: "Asia/Tokyo", to_timezone: "Mars/Olympus" },
          deps,
        ),
      ),
      /"to_timezone"/,
    );
  });
});

describe("date_duration", () => {
  it("computes calendar and total durations", () => {
    const out = payload(
      callTool("date_duration", { start: "2026-01-15", end: "2026-03-20" }, deps),
    );
    assert.equal(out.years, 0);
    assert.equal(out.months, 2);
    assert.equal(out.days, 5);
    assert.equal(out.total_days, 64);
    assert.equal(out.total_seconds, 64 * 86400);
  });

  it("counts weekdays Mon-Fri and honours include_end", () => {
    // Fri 2026-09-04 -> Mon 2026-09-07: Fri counts, Sat/Sun do not, Mon is end-exclusive.
    const out = payload(
      callTool("date_duration", { start: "2026-09-04", end: "2026-09-07" }, deps),
    );
    assert.equal(out.weekdays, 1);
    const incl = payload(
      callTool("date_duration", { start: "2026-09-04", end: "2026-09-07", include_end: true }, deps),
    );
    assert.equal(incl.weekdays, 2);
    assert.equal(incl.total_days, 4);
  });

  it("handles leap years", () => {
    const out = payload(
      callTool("date_duration", { start: "2024-02-28", end: "2024-03-01" }, deps),
    );
    assert.equal(out.total_days, 2);
  });

  it("errors when end is before start", () => {
    assert.match(
      errorText(callTool("date_duration", { start: "2026-03-20", end: "2026-01-15" }, deps)),
      /"end"/,
    );
  });
});

describe("epoch_math", () => {
  it("adds calendar days to a timestamp", () => {
    const base = Date.UTC(2025, 5, 1, 0, 9, 3) / 1000;
    const out = payload(callTool("epoch_math", { timestamp: base, add: { days: 30 } }, deps));
    assert.equal(out.epoch_seconds, base + 30 * 86400);
  });

  it("adds months calendar-aware, clamping the day", () => {
    const base = Date.UTC(2026, 0, 31, 12, 0, 0) / 1000; // Jan 31
    const out = payload(callTool("epoch_math", { timestamp: base, add: { months: 1 } }, deps));
    assert.equal(out.utc_iso8601, "2026-02-28T12:00:00.000Z");
  });

  it("subtracts units and defaults the base to the injected now", () => {
    const out = payload(callTool("epoch_math", { subtract: { hours: 2 } }, deps));
    assert.equal(out.epoch_seconds, NOW / 1000 - 7200);
  });

  it("applies days across a DST boundary in the given zone", () => {
    // 2026-03-07 12:00 EST + 1 day = 2026-03-08 12:00 EDT (23 elapsed hours).
    const base = Date.UTC(2026, 2, 7, 17, 0, 0) / 1000;
    const out = payload(
      callTool("epoch_math", { timestamp: base, add: { days: 1 }, timezone: "America/New_York" }, deps),
    );
    assert.equal(out.epoch_seconds, Date.UTC(2026, 2, 8, 16, 0, 0) / 1000);
    assert.equal(out.utc_offset, "-04:00");
  });
});

describe("cron_next_runs", () => {
  it("lists weekday 09:00 runs strictly after from", () => {
    const out = payload(
      callTool(
        "cron_next_runs",
        { expression: "0 9 * * 1-5", from: "2026-09-06T12:00:00Z", count: 3 },
        deps,
      ),
    );
    const runs = out.next_runs as { iso8601: string; epoch_seconds: number }[];
    assert.equal(runs.length, 3);
    assert.equal(runs[0].iso8601, "2026-09-07T09:00:00.000+00:00"); // Monday
    assert.equal(runs[1].iso8601, "2026-09-08T09:00:00.000+00:00");
    assert.equal(runs[2].iso8601, "2026-09-09T09:00:00.000+00:00");
    assert.match(out.explanation as string, /Monday/);
  });

  it("supports 6-field expressions with seconds and steps", () => {
    const out = payload(
      callTool(
        "cron_next_runs",
        { expression: "*/30 * * * * *", from: "2026-09-06T12:00:00Z", count: 3 },
        deps,
      ),
    );
    const runs = out.next_runs as { epoch_seconds: number }[];
    assert.deepEqual(
      runs.map((r) => r.epoch_seconds),
      [NOW / 1000 + 30, NOW / 1000 + 60, NOW / 1000 + 90],
    );
  });

  it("evaluates the schedule in the given zone", () => {
    const out = payload(
      callTool(
        "cron_next_runs",
        { expression: "0 9 * * *", timezone: "America/New_York", from: "2026-09-06T12:00:00Z", count: 1 },
        deps,
      ),
    );
    const runs = out.next_runs as { iso8601: string }[];
    assert.equal(runs[0].iso8601, "2026-09-06T09:00:00.000-04:00");
  });

  it("supports month and day names", () => {
    const out = payload(
      callTool(
        "cron_next_runs",
        { expression: "0 0 25 DEC *", from: "2026-09-06T12:00:00Z", count: 1 },
        deps,
      ),
    );
    const runs = out.next_runs as { iso8601: string }[];
    assert.equal(runs[0].iso8601, "2026-12-25T00:00:00.000+00:00");
  });

  it("errors on invalid expressions, naming the argument", () => {
    assert.match(errorText(callTool("cron_next_runs", { expression: "0 9 * *" }, deps)), /"expression"/);
    assert.match(errorText(callTool("cron_next_runs", { expression: "99 9 * * *" }, deps)), /"expression"/);
    assert.match(
      errorText(callTool("cron_next_runs", { expression: "0 9 * * *", count: 99 }, deps)),
      /"count"/,
    );
  });
});

describe("days_until", () => {
  it("lists the known events with no arguments", () => {
    const out = payload(callTool("days_until", {}, deps));
    const events = out.events as { slug: string }[];
    assert.equal(events.length, KNOWN_EVENTS.length);
    const slugs = events.map((e) => e.slug);
    for (const slug of ["christmas", "thanksgiving", "easter", "super-bowl"]) {
      assert.ok(slugs.includes(slug), `missing slug ${slug}`);
    }
  });

  it("counts down to Christmas 2026", () => {
    const out = payload(callTool("days_until", { event: "christmas" }, deps));
    assert.equal(out.target_date, "2026-12-25");
    assert.equal(out.days, 109);
    assert.equal(out.hours, 12);
    assert.equal(out.is_past, false);
  });

  it("computes Thanksgiving and Easter for the year", () => {
    const fromJan = { now: () => Date.UTC(2026, 0, 15, 12, 0, 0) };
    const tg = payload(callTool("days_until", { event: "thanksgiving" }, fromJan));
    assert.equal(tg.target_date, "2026-11-26");
    const ea = payload(callTool("days_until", { event: "easter" }, fromJan));
    assert.equal(ea.target_date, "2026-04-05");
    const sb = payload(callTool("days_until", { event: "super-bowl" }, fromJan));
    assert.equal(sb.target_date, "2026-02-08");
  });

  it("rolls a passed event to next year", () => {
    const out = payload(callTool("days_until", { event: "new-years-day" }, deps));
    assert.equal(out.target_date, "2027-01-01");
  });

  it("counts down to an explicit date and flags a past date", () => {
    const out = payload(callTool("days_until", { date: "2026-09-16" }, deps));
    assert.equal(out.days, 9);
    assert.equal(out.hours, 12);
    const past = payload(callTool("days_until", { date: "2026-09-01" }, deps));
    assert.equal(past.is_past, true);
  });

  it("errors on an unknown slug, naming the argument", () => {
    assert.match(errorText(callTool("days_until", { event: "festivus" }, deps)), /"event"/);
  });
});

describe("dispatch", () => {
  it("returns an honest error for an unknown tool", () => {
    assert.match(errorText(callTool("not_a_tool", {}, deps)), /unknown tool/);
  });
});

/**
 * Surface tests: the served tools/list must match the
 * captured fixture exactly, and the package/registry
 * metadata must carry the pinned identity. The fixture
 * lives in the build harness, outside the published repo
 * tree, so fixture-dependent tests skip cleanly when it
 * is absent; with the fixture present they run in full.
 */

const FIXTURE_URL = new URL(
  "../../../harness/fixtures/epochcalc-tools.json",
  import.meta.url,
);
const FIXTURE_AVAILABLE = existsSync(FIXTURE_URL);
const fixture = (
  FIXTURE_AVAILABLE
    ? JSON.parse(readFileSync(FIXTURE_URL, "utf-8"))
    : { tools: [] }
) as { tools: ToolDef[] };

function skipWithoutFixture(t: { skip: (message: string) => void }): boolean {
  if (FIXTURE_AVAILABLE) return false;
  t.skip("parity fixture lives in the build harness, not the repo tree");
  return true;
}

const EXPECTED_TOOLS = [
  "time_now",
  "convert_timestamp",
  "parse_datetime",
  "convert_timezone",
  "date_duration",
  "epoch_math",
  "cron_next_runs",
  "days_until",
];

describe("tools/list surface", () => {
  it("serves exactly the 8 captured tools, in capture order", () => {
    assert.deepEqual(TOOL_NAMES, EXPECTED_TOOLS);
    assert.equal(TOOL_DEFS.length, 8);
  });

  it("matches the parity fixture exactly (name, description, inputSchema)", (t) => {
    if (skipWithoutFixture(t)) return;
    assert.deepEqual(TOOL_DEFS, fixture.tools);
  });

  it("every tool definition carries only the served identity keys", () => {
    for (const def of TOOL_DEFS) {
      assert.deepEqual(Object.keys(def).sort(), ["description", "inputSchema", "name"]);
    }
  });
});

describe("package and registry metadata", () => {
  const pkg = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf-8"),
  ) as Record<string, unknown>;
  const server = JSON.parse(
    readFileSync(new URL("../server.json", import.meta.url), "utf-8"),
  ) as Record<string, unknown>;

  it("package identity is pinned", () => {
    assert.equal(pkg.name, "@reneturcios/timecalc");
    assert.equal(pkg.version, "0.1.0");
    assert.equal(VERSION, "0.1.0");
    assert.equal(pkg.mcpName, "io.github.CloudCorpRecords/timecalc");
    assert.deepEqual(pkg.bin, { timecalc: "dist/cli.js" });
  });

  it("server.json carries the pinned 94-character description", () => {
    assert.equal(server.name, "io.github.CloudCorpRecords/timecalc");
    assert.equal(
      server.description,
      "Time math: timestamps, time zones, durations, cron schedules and countdowns, computed locally.",
    );
    assert.equal((server.description as string).length, 94);
  });

  it("npm package entry carries a version; the OCI entry carries none", () => {
    const packages = server.packages as Record<string, unknown>[];
    const npm = packages.find((p) => p.registryType === "npm");
    const oci = packages.find((p) => p.registryType === "oci");
    assert.ok(npm && oci);
    assert.equal(npm.version, "0.1.0");
    assert.equal(npm.identifier, "@reneturcios/timecalc");
    assert.ok(!("version" in oci), "OCI entry must not carry a version field");
    assert.equal(oci.identifier, "ghcr.io/cloudcorprecords/timecalc:0.1.0");
  });

  it("Dockerfile carries the registry server-name label", () => {
    const dockerfile = readFileSync(new URL("../Dockerfile", import.meta.url), "utf-8");
    assert.ok(
      dockerfile.includes('io.modelcontextprotocol.server.name="io.github.CloudCorpRecords/timecalc"'),
    );
  });
});

describe("handleCallTool validation", () => {
  it("rejects unknown tools with McpError MethodNotFound", async () => {
    await assert.rejects(
      () => handleCallTool("not_a_tool", {}),
      (err: unknown) => err instanceof McpError && err.code === ErrorCode.MethodNotFound,
    );
  });

  it("rejects non-object arguments with McpError InvalidParams", async () => {
    await assert.rejects(
      () => handleCallTool("time_now", [1, 2, 3]),
      (err: unknown) => err instanceof McpError && err.code === ErrorCode.InvalidParams,
    );
  });

  it("executes a call through the MCP layer with the injected clock", async () => {
    const result = await handleCallTool("time_now", {}, { now: () => Date.UTC(2026, 8, 6, 12) });
    assert.equal(result.isError, undefined);
    const out = JSON.parse(result.content[0].text) as Record<string, unknown>;
    assert.equal(out.iso8601, "2026-09-06T12:00:00.000+00:00");
  });
});

describe("CLI", () => {
  it("--version prints 0.1.0 from the built bin", (t) => {
    const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
    if (!existsSync(cliPath)) {
      t.skip("dist/cli.js not built yet");
      return;
    }
    const run = spawnSync(process.execPath, [cliPath, "--version"], { encoding: "utf-8" });
    assert.equal(run.status, 0);
    assert.equal(run.stdout.trim(), "0.1.0");
  });
});
