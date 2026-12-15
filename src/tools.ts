/**
 * timecalc tool definitions (tools/list literals, verbatim
 * from the live capture in
 * harness/fixtures/epochcalc-tools.json; generated
 * programmatically by parsing and re-serialising the
 * fixture JSON, never retyped).
 */
import type { ToolDef } from "./core.js";

export const TOOL_DEFS: ToolDef[] = [
  {
    "description": "The current time: Unix epoch in seconds and milliseconds, ISO 8601, and the local wall-clock time in a given IANA time zone with its current UTC offset and DST status. Use this before any relative date reasoning.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "timezone": {
          "type": "string",
          "description": "IANA time zone, e.g. \"America/New_York\". Defaults to UTC."
        }
      },
      "additionalProperties": false
    },
    "name": "time_now"
  },
  {
    "description": "Convert a Unix timestamp (seconds or milliseconds; auto-detected unless unit is given) to a human-readable date in a time zone, with ISO 8601, RFC 2822, UTC offset, DST flag, weekday, and a relative phrase like \"3 days ago\".",
    "inputSchema": {
      "type": "object",
      "properties": {
        "timestamp": {
          "type": "number",
          "description": "Unix timestamp. Values >= 1e11 are treated as milliseconds unless unit is set."
        },
        "unit": {
          "type": "string",
          "enum": [
            "auto",
            "seconds",
            "milliseconds"
          ],
          "description": "Interpretation of timestamp. Default auto."
        },
        "timezone": {
          "type": "string",
          "description": "IANA time zone, e.g. \"America/New_York\". Defaults to UTC."
        }
      },
      "required": [
        "timestamp"
      ],
      "additionalProperties": false
    },
    "name": "convert_timestamp"
  },
  {
    "description": "Parse a date/time string (ISO 8601, RFC 2822, HTTP date, SQL \"YYYY-MM-DD HH:mm:ss\", or a Unix timestamp) into a Unix timestamp and a normalized description. Strings without an offset are interpreted in the given time zone.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "input": {
          "type": "string",
          "description": "The date/time text to parse."
        },
        "timezone": {
          "type": "string",
          "description": "Zone to assume when the input carries no offset, and to report the result in. Defaults to UTC."
        }
      },
      "required": [
        "input"
      ],
      "additionalProperties": false
    },
    "name": "parse_datetime"
  },
  {
    "description": "Convert a wall-clock date/time from one IANA time zone to another, correctly across daylight-saving transitions. Returns both sides with offsets, the hour difference at that instant, and whether either zone is on DST.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "datetime": {
          "type": "string",
          "description": "ISO 8601 date/time, e.g. \"2026-09-06T09:30\". If it has no offset it is read as wall time in from_timezone."
        },
        "from_timezone": {
          "type": "string",
          "description": "Source IANA zone, e.g. \"Asia/Tokyo\"."
        },
        "to_timezone": {
          "type": "string",
          "description": "Target IANA zone, e.g. \"Europe/London\"."
        }
      },
      "required": [
        "datetime",
        "from_timezone",
        "to_timezone"
      ],
      "additionalProperties": false
    },
    "name": "convert_timezone"
  },
  {
    "description": "The exact duration between two dates or date-times: calendar years/months/days, plus total days, hours, minutes and seconds, and the number of weekdays (Mon-Fri). Handles leap years and DST via the IANA database.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "start": {
          "type": "string",
          "description": "Start date/time (ISO 8601 or Unix timestamp)."
        },
        "end": {
          "type": "string",
          "description": "End date/time (ISO 8601 or Unix timestamp)."
        },
        "timezone": {
          "type": "string",
          "description": "IANA time zone, e.g. \"America/New_York\". Defaults to UTC."
        },
        "include_end": {
          "type": "boolean",
          "description": "Count the end date as a full day (adds one day). Default false."
        }
      },
      "required": [
        "start",
        "end"
      ],
      "additionalProperties": false
    },
    "name": "date_duration"
  },
  {
    "description": "Add to or subtract from a Unix timestamp in calendar-aware units (years, months, weeks, days, hours, minutes, seconds) in a time zone, e.g. \"now + 30 days\" or \"1748736543 - 3 months\". Returns the resulting timestamp in every format.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "timestamp": {
          "type": "number",
          "description": "Base Unix timestamp (seconds or milliseconds, auto-detected). Omit for now."
        },
        "add": {
          "type": "object",
          "properties": {
            "years": {
              "type": "number"
            },
            "months": {
              "type": "number"
            },
            "weeks": {
              "type": "number"
            },
            "days": {
              "type": "number"
            },
            "hours": {
              "type": "number"
            },
            "minutes": {
              "type": "number"
            },
            "seconds": {
              "type": "number"
            }
          },
          "additionalProperties": false,
          "description": "Units to add."
        },
        "subtract": {
          "type": "object",
          "properties": {
            "years": {
              "type": "number"
            },
            "months": {
              "type": "number"
            },
            "weeks": {
              "type": "number"
            },
            "days": {
              "type": "number"
            },
            "hours": {
              "type": "number"
            },
            "minutes": {
              "type": "number"
            },
            "seconds": {
              "type": "number"
            }
          },
          "additionalProperties": false,
          "description": "Units to subtract."
        },
        "timezone": {
          "type": "string",
          "description": "Zone in which calendar units (months, days across DST) are applied. Defaults to UTC."
        }
      },
      "additionalProperties": false
    },
    "name": "epoch_math"
  },
  {
    "description": "Explain a 5- or 6-field cron expression in plain English and list its next run times in a time zone (as ISO 8601 and Unix timestamps). Use to answer \"when does this cron job run next?\" or to validate an expression.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "expression": {
          "type": "string",
          "description": "Cron expression, e.g. \"0 9 * * 1-5\"."
        },
        "timezone": {
          "type": "string",
          "description": "Zone the schedule is evaluated in. Defaults to UTC."
        },
        "count": {
          "type": "integer",
          "minimum": 1,
          "maximum": 20,
          "description": "How many upcoming runs to return. Default 5."
        },
        "from": {
          "type": "string",
          "description": "Start evaluating after this date/time (ISO 8601). Defaults to now."
        }
      },
      "required": [
        "expression"
      ],
      "additionalProperties": false
    },
    "name": "cron_next_runs"
  },
  {
    "description": "Countdown to a holiday or to a date: days, hours and minutes remaining, and the next occurrence date. Pass an event slug (e.g. \"christmas\", \"thanksgiving\", \"easter\", \"super-bowl\") or a date (YYYY-MM-DD). Call with no arguments to list the known events.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "event": {
          "type": "string",
          "description": "Event slug from the known list, e.g. \"christmas\"."
        },
        "date": {
          "type": "string",
          "description": "A target date (YYYY-MM-DD) or date-time (ISO 8601) instead of an event."
        },
        "timezone": {
          "type": "string",
          "description": "Zone whose midnight starts the target day. Defaults to UTC."
        }
      },
      "additionalProperties": false
    },
    "name": "days_until"
  }
];

export const TOOL_NAMES: string[] = TOOL_DEFS.map((t) => t.name);

export function isKnownTool(name: string): boolean {
  return TOOL_NAMES.includes(name);
}
