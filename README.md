# timecalc

Time math: timestamps, time zones, durations, cron schedules and countdowns, computed locally. timecalc is a local-compute MCP server: it answers `tools/list` on your own machine from the captured tool definitions and executes every call locally — deterministic date/time computation over the arguments you pass, with no network access at runtime and no upstream service.

## The tools

- **`time_now`** — The current time: Unix epoch in seconds and milliseconds, ISO 8601, and the local wall-clock time in a given IANA time zone with its current UTC offset and DST status. Optional: `timezone`.
- **`convert_timestamp`** — Convert a Unix timestamp (seconds or milliseconds; auto-detected unless `unit` is given) to a human-readable date in a time zone, with ISO 8601, RFC 2822, UTC offset, DST flag, weekday, and a relative phrase. Required: `timestamp`.
- **`parse_datetime`** — Parse a date/time string (ISO 8601, RFC 2822, HTTP date, SQL `YYYY-MM-DD HH:mm:ss`, or a Unix timestamp) into a Unix timestamp and a normalized description. Strings without an offset are interpreted in the given `timezone`. Required: `input`.
- **`convert_timezone`** — Convert a wall-clock date/time from one IANA time zone to another, correctly across daylight-saving transitions. Returns both sides with offsets, the hour difference at that instant, and whether either zone is on DST. Required: `datetime`, `from_timezone`, `to_timezone`.
- **`date_duration`** — The exact duration between two dates or date-times: calendar years/months/days, plus total days, hours, minutes and seconds, and the number of weekdays (Mon–Fri). Handles leap years and DST via the IANA database. Required: `start`, `end`.
- **`epoch_math`** — Add to or subtract from a Unix timestamp in calendar-aware units (years, months, weeks, days, hours, minutes, seconds) in a time zone, e.g. "now + 30 days". `timestamp` is optional and defaults to now.
- **`cron_next_runs`** — Explain a 5- or 6-field cron expression in plain English and list its next run times in a time zone (as ISO 8601 and Unix timestamps). Required: `expression`. Optional: `timezone`, `count` (1–20, default 5), `from`.
- **`days_until`** — Countdown to a holiday or to a date: days, hours and minutes remaining, and the next occurrence date. Pass an event slug (e.g. `christmas`, `thanksgiving`, `easter`, `super-bowl`) or a date (YYYY-MM-DD). Called with no arguments it lists the known events.

## Install and run

As an MCP server via npm:

```bash
npx -y @reneturcios/timecalc mcp
```

MCP client configuration:

```json
{
  "mcpServers": {
    "timecalc": {
      "command": "npx",
      "args": ["-y", "@reneturcios/timecalc", "mcp"]
    }
  }
}
```

As a container:

```bash
docker run -i ghcr.io/cloudcorprecords/timecalc
docker run --rm ghcr.io/cloudcorprecords/timecalc time_now '{"timezone":"America/New_York"}'
```

## CLI

One binary serves both the command line and the MCP server. Each tool is a subcommand taking a single JSON string with that tool's arguments:

```bash
timecalc convert_timestamp '{"timestamp":1748736543,"timezone":"America/New_York"}'
timecalc cron_next_runs '{"expression":"0 9 * * 1-5","count":3}'
timecalc --version
```

Exit codes: `0` when the computation succeeds, `1` when the result is an error, and `2` for usage problems such as an unknown subcommand or a malformed JSON argument.

## Configuration

None. timecalc takes no environment variables, sends no authentication header of any kind, and makes no network requests: every answer is computed locally from the call arguments. Zone data comes from the platform IANA database via `Intl`.

Invalid inputs — unparseable dates, unknown zones, invalid cron expressions, unknown event slugs — are reported to the caller as an error result whose text starts with `timecalc error:` and names the offending argument. No value is ever fabricated.

## How local computation works

The only nondeterminism is the current time, and it enters through a single injectable clock (`now()`), so behaviour is fully reproducible in tests. Timestamp auto-detection follows the captured description: values with absolute value ≥ 1e11 are treated as milliseconds, anything smaller as seconds, unless `unit` is given. Cron schedules are evaluated in the requested zone's wall clock with strictly-after semantics; day-of-month/day-of-week follow the standard Vixie rule (when both are restricted, either may match). The full captured surface is 8 tools.

## Development

```bash
npm install
npm run build   # tsc -> dist/ (dist/cli.js is the bin)
npm test        # tsx --test test/*.test.ts — fixed injected clock, no network
npm run dev     # run the CLI from source
```

The test suite checks the served tool list against the captured fixture, exercises every tool against a fixed clock (DST transitions, leap years, calendar clamping, cron steps and names, holiday computus), and verifies that failures surface as `timecalc error:` results naming the offending argument.

## License

MIT — see `LICENSE`. Copyright (c) 2026 Rene Turcios.
