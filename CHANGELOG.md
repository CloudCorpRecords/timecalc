# Changelog

## 0.1.0 (2026-12-15)

- First release: a local-compute rebuild of the com.epochcalc/epochcalc MCP server (v1.0.0). All captured tools are answered locally for tools/list, and every tools/call is computed on this machine — no upstream forwarding, no network access at runtime, no auth headers.
- Tools: `time_now`, `convert_timestamp`, `parse_datetime`, `convert_timezone`, `date_duration`, `epoch_math`, `cron_next_runs`, `days_until` — the full captured surface, 8 of 8 tools.
- The current time enters through an injectable clock, so every computation is deterministic under test. Timestamp auto-detection follows the captured description (absolute values ≥ 1e11 are milliseconds unless `unit` is given); offset-less date/time strings are interpreted in the caller's zone; cron uses 5- or 6-field expressions with lists, ranges, steps and names, evaluated in the requested zone with strictly-after semantics.
- Invalid inputs (unparseable dates, unknown zones, invalid cron expressions, unknown event slugs) surface as `timecalc error:` text results naming the offending argument; no value is ever fabricated.
- One bin serves the CLI (one subcommand per tool, plus `--version`) and the stdio MCP server (`mcp` subcommand).
