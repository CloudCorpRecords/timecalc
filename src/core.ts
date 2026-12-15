/**
 * timecalc core: local date/time computation for the 8
 * captured tools of the hosted service at epochcalc.com.
 *
 * Everything is computed on this machine from the
 * caller-supplied inputs; there is no upstream call and
 * no network access at runtime. Zone math goes through
 * the platform IANA database via Intl.DateTimeFormat.
 * The current time enters only through the injectable
 * `now()` clock in TimecalcDeps (system clock in
 * production, fixed instants in tests).
 *
 * Invalid inputs (unparseable dates, unknown zones,
 * invalid cron expressions, unknown event slugs) become
 * an isError result whose text begins `timecalc error:`
 * and names the offending argument (that rendering is a
 * labelled reconstruction). No value is ever fabricated:
 * a computation that cannot be done honestly is an error.
 */
import { isKnownTool, TOOL_DEFS } from "./tools.js";

export const VERSION = "0.1.0";

export { TOOL_DEFS };

/** Error type for honest, argument-naming failures. */
export class TimecalcError extends Error {}

function errResult(message: string): ToolResult {
  return {
    content: [{ type: "text", text: `timecalc error: ${message}` }],
    isError: true,
  };
}

function okResult(payload: Record<string, unknown>): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}

/* ------------------------------------------------------------------ */
/* Argument validation                                                 */
/* ------------------------------------------------------------------ */

function reqString(args: ToolArgs, name: string): string {
  const v = args[name];
  if (typeof v !== "string" || v.length === 0) {
    throw new TimecalcError(`argument "${name}" is required and must be a non-empty string`);
  }
  return v;
}

function optString(args: ToolArgs, name: string): string | undefined {
  const v = args[name];
  if (v === undefined) return undefined;
  if (typeof v !== "string") {
    throw new TimecalcError(`argument "${name}" must be a string`);
  }
  return v;
}

function reqNumber(args: ToolArgs, name: string): number {
  const v = args[name];
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new TimecalcError(`argument "${name}" is required and must be a finite number`);
  }
  return v;
}

function optNumber(args: ToolArgs, name: string): number | undefined {
  const v = args[name];
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new TimecalcError(`argument "${name}" must be a finite number`);
  }
  return v;
}

function optBool(args: ToolArgs, name: string): boolean | undefined {
  const v = args[name];
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") {
    throw new TimecalcError(`argument "${name}" must be a boolean`);
  }
  return v;
}

function optUnitsObject(args: ToolArgs, name: string): Record<string, number> {
  const v = args[name];
  if (v === undefined) return {};
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new TimecalcError(`argument "${name}" must be an object of unit amounts`);
  }
  const out: Record<string, number> = {};
  for (const key of ["years", "months", "weeks", "days", "hours", "minutes", "seconds"]) {
    const amount = (v as Record<string, unknown>)[key];
    if (amount === undefined) continue;
    if (typeof amount !== "number" || !Number.isFinite(amount)) {
      throw new TimecalcError(`argument "${name}.${key}" must be a finite number`);
    }
    out[key] = amount;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Zone math (IANA via Intl)                                           */
/* ------------------------------------------------------------------ */

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(tz: string, argName: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(tz);
  if (fmt) return fmt;
  try {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    throw new TimecalcError(`argument "${argName}" is not a known IANA time zone: ${JSON.stringify(tz)}`);
  }
  formatterCache.set(tz, fmt);
  return fmt;
}

function optZone(args: ToolArgs, name = "timezone"): string {
  const tz = optString(args, name) ?? "UTC";
  zoneFormatter(tz, name);
  return tz;
}

export interface WallParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday .. 6 = Saturday */
  weekday: number;
}

function wallParts(ms: number, tz: string): WallParts {
  const parts = zoneFormatter(tz, "timezone").formatToParts(new Date(ms));
  const get = (type: string): number => {
    const p = parts.find((x) => x.type === type);
    return p ? Number(p.value) : 0;
  };
  const year = get("year");
  const month = get("month");
  const day = get("day");
  return {
    year,
    month,
    day,
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

/** UTC offset of `tz` at instant `ms`, in milliseconds (wall minus UTC). */
function offsetMsAt(ms: number, tz: string): number {
  const p = wallParts(ms, tz);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wallAsUtc - Math.floor(ms / 1000) * 1000;
}

function isDstAt(ms: number, tz: string): boolean {
  const year = wallParts(ms, tz).year;
  const jan = offsetMsAt(Date.UTC(year, 0, 1, 12, 0, 0), tz);
  const jul = offsetMsAt(Date.UTC(year, 6, 1, 12, 0, 0), tz);
  return offsetMsAt(ms, tz) > Math.min(jan, jul);
}

function formatOffset(offsetMs: number, colon: boolean): string {
  const sign = offsetMs < 0 ? "-" : "+";
  const totalMinutes = Math.round(Math.abs(offsetMs) / 60000);
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const mm = String(totalMinutes % 60).padStart(2, "0");
  return colon ? `${sign}${hh}:${mm}` : `${sign}${hh}${mm}`;
}

const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad2 = (n: number): string => String(n).padStart(2, "0");
const pad3 = (n: number): string => String(n).padStart(3, "0");

/** ISO 8601 rendering of instant `ms` as seen in zone `tz`, with offset. */
function isoInZone(ms: number, tz: string): string {
  const p = wallParts(ms, tz);
  const frac = pad3(((ms % 1000) + 1000) % 1000);
  return (
    `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}` +
    `.${frac}${formatOffset(offsetMsAt(ms, tz), true)}`
  );
}

/** RFC 2822 rendering of instant `ms` as seen in zone `tz`. */
function rfc2822InZone(ms: number, tz: string): string {
  const p = wallParts(ms, tz);
  return (
    `${WEEKDAY_SHORT[p.weekday]}, ${pad2(p.day)} ${MONTH_SHORT[p.month - 1]} ${p.year} ` +
    `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)} ${formatOffset(offsetMsAt(ms, tz), false)}`
  );
}

/** Instant (epoch ms) for a wall-clock time in zone `tz`. */
function zonedTimeToUtc(wall: Omit<WallParts, "weekday"> & { ms?: number }, tz: string): number {
  const wallAsUtc = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
    wall.ms ?? 0,
  );
  let utc = wallAsUtc - offsetMsAt(wallAsUtc, tz);
  utc = wallAsUtc - offsetMsAt(utc, tz);
  return utc;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/* ------------------------------------------------------------------ */
/* Parsing                                                             */
/* ------------------------------------------------------------------ */

/**
 * Interpret a Unix timestamp value. Auto-detection follows the
 * captured description: values with abs >= 1e11 are milliseconds,
 * anything smaller is seconds, unless `unit` says otherwise.
 */
function timestampToMs(value: number, unit: string, argName: string): number {
  if (!Number.isFinite(value)) {
    throw new TimecalcError(`argument "${argName}" must be a finite number`);
  }
  let ms: number;
  if (unit === "seconds") ms = value * 1000;
  else if (unit === "milliseconds") ms = value;
  else if (unit === "auto") ms = Math.abs(value) >= 1e11 ? value : value * 1000;
  else {
    throw new TimecalcError(
      `argument "unit" must be one of "auto", "seconds", "milliseconds", got ${JSON.stringify(unit)}`,
    );
  }
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) {
    throw new TimecalcError(`argument "${argName}" is outside the representable date range`);
  }
  return ms;
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DT_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;

/**
 * Parse a date/time string into epoch milliseconds. Strings with an
 * explicit offset (or Z) keep it; offset-less ISO/SQL strings are
 * read as wall time in `tz`; bare numbers are Unix timestamps.
 */
function parseDateTimeString(raw: string, tz: string, argName: string): number {
  const s = raw.trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    return timestampToMs(Number(s), "auto", argName);
  }
  let m = DATE_ONLY_RE.exec(s);
  if (m) {
    const [, y, mo, d] = m;
    if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > daysInMonth(Number(y), Number(mo))) {
      throw new TimecalcError(`argument "${argName}" is not a valid calendar date: ${JSON.stringify(raw)}`);
    }
    return zonedTimeToUtc(
      { year: Number(y), month: Number(mo), day: Number(d), hour: 0, minute: 0, second: 0 },
      tz,
    );
  }
  m = LOCAL_DT_RE.exec(s);
  if (m) {
    const [, y, mo, d, h, mi, sec, frac] = m;
    if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > daysInMonth(Number(y), Number(mo))) {
      throw new TimecalcError(`argument "${argName}" is not a valid calendar date: ${JSON.stringify(raw)}`);
    }
    return zonedTimeToUtc(
      {
        year: Number(y),
        month: Number(mo),
        day: Number(d),
        hour: Number(h),
        minute: Number(mi),
        second: sec ? Number(sec) : 0,
        ms: frac ? Number(frac.padEnd(3, "0")) : 0,
      },
      tz,
    );
  }
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) return parsed;
  throw new TimecalcError(`argument "${argName}" is not a parseable date/time: ${JSON.stringify(raw)}`);
}

/** "3 days ago" / "in 2 hours" style phrase, relative to `nowMs`. */
function relativePhrase(targetMs: number, nowMs: number): string {
  const diff = targetMs - nowMs;
  const absSec = Math.abs(diff) / 1000;
  if (absSec < 1) return "now";
  const units: [number, string][] = [
    [365.25 * 86400, "year"],
    [30.44 * 86400, "month"],
    [86400, "day"],
    [3600, "hour"],
    [60, "minute"],
    [1, "second"],
  ];
  for (const [size, name] of units) {
    if (absSec >= size) {
      const value = Math.floor(absSec / size);
      const label = `${value} ${name}${value === 1 ? "" : "s"}`;
      return diff < 0 ? `${label} ago` : `in ${label}`;
    }
  }
  return "now";
}

/** Full description block for one instant in one zone. */
function describeInstant(ms: number, tz: string, nowMs: number): Record<string, unknown> {
  const p = wallParts(ms, tz);
  return {
    epoch_seconds: Math.floor(ms / 1000),
    epoch_milliseconds: Math.round(ms),
    iso8601: isoInZone(ms, tz),
    utc_iso8601: new Date(ms).toISOString(),
    rfc2822: rfc2822InZone(ms, tz),
    timezone: tz,
    utc_offset: formatOffset(offsetMsAt(ms, tz), true),
    is_dst: isDstAt(ms, tz),
    weekday: WEEKDAY_LONG[p.weekday],
    relative: relativePhrase(ms, nowMs),
  };
}

/* ------------------------------------------------------------------ */
/* Tools                                                               */
/* ------------------------------------------------------------------ */

function toolTimeNow(args: ToolArgs, deps: TimecalcDeps): ToolResult {
  const tz = optZone(args);
  const nowMs = deps.now!();
  const p = wallParts(nowMs, tz);
  return okResult({
    ...describeInstant(nowMs, tz, nowMs),
    local_time: isoInZone(nowMs, tz),
    weekday: WEEKDAY_LONG[p.weekday],
    relative: "now",
  });
}

function toolConvertTimestamp(args: ToolArgs, deps: TimecalcDeps): ToolResult {
  const timestamp = reqNumber(args, "timestamp");
  const unit = optString(args, "unit") ?? "auto";
  const tz = optZone(args);
  const ms = timestampToMs(timestamp, unit, "timestamp");
  return okResult(describeInstant(ms, tz, deps.now!()));
}

function toolParseDatetime(args: ToolArgs, deps: TimecalcDeps): ToolResult {
  const input = reqString(args, "input");
  const tz = optZone(args);
  const ms = parseDateTimeString(input, tz, "input");
  return okResult({
    ...describeInstant(ms, tz, deps.now!()),
    input,
    description: `${rfc2822InZone(ms, tz)} (${isoInZone(ms, tz)})`,
  });
}

function toolConvertTimezone(args: ToolArgs, deps: TimecalcDeps): ToolResult {
  const datetime = reqString(args, "datetime");
  reqString(args, "from_timezone");
  reqString(args, "to_timezone");
  const fromTz = optZone(args, "from_timezone");
  const toTz = optZone(args, "to_timezone");
  const ms = parseDateTimeString(datetime, fromTz, "datetime");
  const nowMs = deps.now!();
  const fromOffset = offsetMsAt(ms, fromTz);
  const toOffset = offsetMsAt(ms, toTz);
  return okResult({
    from: {
      timezone: fromTz,
      iso8601: isoInZone(ms, fromTz),
      utc_offset: formatOffset(fromOffset, true),
      is_dst: isDstAt(ms, fromTz),
    },
    to: {
      timezone: toTz,
      iso8601: isoInZone(ms, toTz),
      utc_offset: formatOffset(toOffset, true),
      is_dst: isDstAt(ms, toTz),
    },
    ...describeInstant(ms, toTz, nowMs),
    difference_hours: (toOffset - fromOffset) / 3600000,
    difference: `${(toOffset - fromOffset) / 3600000 >= 0 ? "+" : ""}${(toOffset - fromOffset) / 3600000} hours`,
  });
}

function toolDateDuration(args: ToolArgs, _deps: TimecalcDeps): ToolResult {
  const startRaw = reqString(args, "start");
  const endRaw = reqString(args, "end");
  const tz = optZone(args);
  const includeEnd = optBool(args, "include_end") ?? false;
  const startMs = parseDateTimeString(startRaw, tz, "start");
  const endMs = parseDateTimeString(endRaw, tz, "end");
  if (endMs < startMs) {
    throw new TimecalcError(`argument "end" is before "start"`);
  }
  const s = wallParts(startMs, tz);
  const e = wallParts(endMs, tz);

  // Calendar difference over the wall-clock components in `tz`.
  let years = e.year - s.year;
  let months = e.month - s.month;
  let days = e.day - s.day;
  let todSec = (e.hour * 3600 + e.minute * 60 + e.second) - (s.hour * 3600 + s.minute * 60 + s.second);
  if (todSec < 0) {
    days -= 1;
    todSec += 86400;
  }
  if (days < 0) {
    months -= 1;
    const prevMonth = e.month === 1 ? 12 : e.month - 1;
    const prevYear = e.month === 1 ? e.year - 1 : e.year;
    days += daysInMonth(prevYear, prevMonth);
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const remHours = Math.floor(todSec / 3600);
  const remMinutes = Math.floor((todSec % 3600) / 60);
  const remSeconds = todSec % 60;

  // Weekdays: walk the wall calendar dates from start (inclusive) to
  // end (exclusive; inclusive when include_end is set).
  let weekdays = 0;
  const startDateUtc = Date.UTC(s.year, s.month - 1, s.day);
  let endDateUtc = Date.UTC(e.year, e.month - 1, e.day);
  if (includeEnd) endDateUtc += 86400000;
  for (let d = startDateUtc; d < endDateUtc; d += 86400000) {
    const wd = new Date(d).getUTCDay();
    if (wd >= 1 && wd <= 5) weekdays += 1;
  }

  const totalSeconds = Math.floor((endMs - startMs) / 1000) + (includeEnd ? 86400 : 0);
  return okResult({
    years,
    months,
    days: days + (includeEnd ? 1 : 0),
    hours: remHours,
    minutes: remMinutes,
    seconds: remSeconds,
    total_days: Math.floor(totalSeconds / 86400),
    total_hours: Math.floor(totalSeconds / 3600),
    total_minutes: Math.floor(totalSeconds / 60),
    total_seconds: totalSeconds,
    weekdays,
    timezone: tz,
    include_end: includeEnd,
    start: isoInZone(startMs, tz),
    end: isoInZone(endMs, tz),
  });
}

function toolEpochMath(args: ToolArgs, deps: TimecalcDeps): ToolResult {
  const tz = optZone(args);
  const unit = "auto";
  const baseMs = args["timestamp"] === undefined
    ? deps.now!()
    : timestampToMs(reqNumber(args, "timestamp"), unit, "timestamp");
  const add = optUnitsObject(args, "add");
  const subtract = optUnitsObject(args, "subtract");
  const net = (key: string): number => (add[key] ?? 0) - (subtract[key] ?? 0);

  const p = wallParts(baseMs, tz);
  // Apply years/months on the wall calendar, clamping the day.
  const totalMonths = p.year * 12 + (p.month - 1) + net("years") * 12 + net("months");
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const targetDay = Math.min(p.day, daysInMonth(targetYear, targetMonth));
  // Remaining units go through Date.UTC normalisation of wall fields.
  const norm = new Date(Date.UTC(
    targetYear,
    targetMonth - 1,
    targetDay + net("days") + net("weeks") * 7,
    p.hour + net("hours"),
    p.minute + net("minutes"),
    p.second + net("seconds"),
    ((baseMs % 1000) + 1000) % 1000,
  ));
  const resultMs = zonedTimeToUtc(
    {
      year: norm.getUTCFullYear(),
      month: norm.getUTCMonth() + 1,
      day: norm.getUTCDate(),
      hour: norm.getUTCHours(),
      minute: norm.getUTCMinutes(),
      second: norm.getUTCSeconds(),
      ms: norm.getUTCMilliseconds(),
    },
    tz,
  );
  if (!Number.isFinite(resultMs) || Math.abs(resultMs) > 8.64e15) {
    throw new TimecalcError(`the resulting timestamp is outside the representable date range`);
  }
  return okResult({
    ...describeInstant(resultMs, tz, deps.now!()),
    base: describeInstant(baseMs, tz, deps.now!()),
    add,
    subtract,
  });
}

/* ------------------------------------------------------------------ */
/* Cron                                                                */
/* ------------------------------------------------------------------ */

interface CronField {
  values: Set<number>;
  restricted: boolean;
}

const MONTH_NAMES: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};
const DOW_NAMES: Record<string, number> = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6,
};

function parseCronField(
  spec: string,
  min: number,
  max: number,
  names: Record<string, number> | undefined,
  label: string,
): CronField {
  const fail = (why: string): never => {
    throw new TimecalcError(`argument "expression" has an invalid ${label} field ${JSON.stringify(spec)}: ${why}`);
  };
  const resolve = (token: string): number => {
    const upper = token.toUpperCase();
    if (names && upper in names) return names[upper];
    if (!/^\d+$/.test(token)) fail(`bad value ${JSON.stringify(token)}`);
    const n = Number(token);
    if (n < min || n > max) fail(`value ${n} out of range ${min}-${max}`);
    return n;
  };
  const values = new Set<number>();
  for (const part of spec.split(",")) {
    if (part === "") fail("empty list entry");
    const [rangePart, stepPart, ...extra] = part.split("/");
    if (extra.length > 0) fail("too many '/' separators");
    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart) || Number(stepPart) < 1) fail(`bad step ${JSON.stringify(stepPart)}`);
      step = Number(stepPart);
    }
    let lo: number;
    let hi: number;
    if (rangePart === "*") {
      lo = min;
      hi = max;
    } else if (rangePart.includes("-")) {
      const [a, b, ...rest] = rangePart.split("-");
      if (rest.length > 0 || a === "" || b === "") fail(`bad range ${JSON.stringify(rangePart)}`);
      lo = resolve(a);
      hi = resolve(b);
      if (hi < lo) fail(`range end before start in ${JSON.stringify(rangePart)}`);
    } else {
      lo = resolve(rangePart);
      hi = stepPart !== undefined ? max : lo;
    }
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  if (values.size === 0) fail("matches nothing");
  return { values, restricted: spec !== "*" };
}

interface CronSpec {
  seconds: CronField;
  minutes: CronField;
  hours: CronField;
  dom: CronField;
  months: CronField;
  dow: CronField;
  hasSeconds: boolean;
}

function parseCron(expression: string): CronSpec {
  const fields = expression.trim().split(/\s+/).filter((f) => f.length > 0);
  if (fields.length !== 5 && fields.length !== 6) {
    throw new TimecalcError(
      `argument "expression" must have 5 or 6 fields, got ${fields.length}: ${JSON.stringify(expression)}`,
    );
  }
  const hasSeconds = fields.length === 6;
  const f = hasSeconds ? fields : ["0", ...fields];
  const dowRaw = parseCronField(f[5], 0, 7, DOW_NAMES, "day-of-week");
  // Normalise 7 -> 0 (both mean Sunday).
  const dowValues = new Set<number>();
  for (const v of dowRaw.values) dowValues.add(v === 7 ? 0 : v);
  return {
    seconds: parseCronField(f[0], 0, 59, undefined, "second"),
    minutes: parseCronField(f[1], 0, 59, undefined, "minute"),
    hours: parseCronField(f[2], 0, 23, undefined, "hour"),
    dom: parseCronField(f[3], 1, 31, undefined, "day-of-month"),
    months: parseCronField(f[4], 1, 12, MONTH_NAMES, "month"),
    dow: { values: dowValues, restricted: dowRaw.restricted },
    hasSeconds,
  };
}

function cronMatches(spec: CronSpec, wall: WallParts): boolean {
  if (!spec.minutes.values.has(wall.minute)) return false;
  if (!spec.hours.values.has(wall.hour)) return false;
  if (!spec.months.values.has(wall.month)) return false;
  const domMatch = spec.dom.values.has(wall.day);
  const dowMatch = spec.dow.values.has(wall.weekday);
  // Vixie rule: when both day fields are restricted, either may match.
  if (spec.dom.restricted && spec.dow.restricted) return domMatch || dowMatch;
  return domMatch && dowMatch;
}

function describeCronField(field: CronField, singular: string, plural: string): string {
  if (!field.restricted) return `every ${singular}`;
  const vals = [...field.values].sort((a, b) => a - b);
  if (vals.length === 1) return `${singular} ${vals[0]}`;
  return `${plural} ${vals.join(", ")}`;
}

function explainCron(expression: string, spec: CronSpec): string {
  const parts: string[] = [];
  if (spec.hasSeconds) parts.push(describeCronField(spec.seconds, "second", "seconds"));
  parts.push(describeCronField(spec.minutes, "minute", "minutes"));
  parts.push(describeCronField(spec.hours, "hour", "hours"));
  if (spec.dom.restricted) parts.push(describeCronField(spec.dom, "day-of-month", "days-of-month"));
  if (spec.dow.restricted) {
    const names = [...spec.dow.values].sort((a, b) => a - b).map((v) => WEEKDAY_LONG[v]);
    parts.push(`on ${names.join(", ")}`);
  }
  if (spec.months.restricted) {
    const names = [...spec.months.values].sort((a, b) => a - b).map((v) => MONTH_SHORT[v - 1]);
    parts.push(`in ${names.join(", ")}`);
  }
  const body = parts.join(", ");
  return `Runs at ${body} (${expression}).`;
}

function toolCronNextRuns(args: ToolArgs, deps: TimecalcDeps): ToolResult {
  const expression = reqString(args, "expression");
  const tz = optZone(args);
  const countRaw = optNumber(args, "count") ?? 5;
  if (!Number.isInteger(countRaw) || countRaw < 1 || countRaw > 20) {
    throw new TimecalcError(`argument "count" must be an integer between 1 and 20`);
  }
  const count = countRaw;
  const fromMs = args["from"] === undefined
    ? deps.now!()
    : parseDateTimeString(reqString(args, "from"), tz, "from");
  const spec = parseCron(expression);

  // Walk wall-clock minutes in `tz` (cheap component arithmetic);
  // convert only matching candidates to instants.
  const startWall = wallParts(fromMs, tz);
  // Start one minute back so the loop's first step lands on the
  // starting minute itself; the strictly-after check below then
  // keeps only runs genuinely after `from` (e.g. :30 in a 6-field
  // expression whose `from` is :00 of the same minute).
  let cursor = Date.UTC(
    startWall.year, startWall.month - 1, startWall.day,
    startWall.hour, startWall.minute, 0,
  ) - 60000;
  const runs: { iso8601: string; epoch_seconds: number; epoch_milliseconds: number }[] = [];
  let lastEmitted = fromMs;
  const MAX_MINUTES = 2200000; // ~4 years of minutes
  for (let i = 0; i < MAX_MINUTES && runs.length < count; i++) {
    cursor += 60000;
    const d = new Date(cursor);
    const wall: WallParts = {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: 0,
      weekday: d.getUTCDay(),
    };
    if (wall.day > daysInMonth(wall.year, wall.month)) continue;
    if (!cronMatches(spec, wall)) continue;
    const seconds = spec.hasSeconds
      ? [...spec.seconds.values].sort((a, b) => a - b)
      : [0];
    for (const sec of seconds) {
      if (runs.length >= count) break;
      const candidate = zonedTimeToUtc({ ...wall, second: sec }, tz);
      // Skip wall times that do not exist (spring-forward gap) and
      // any instant not strictly after `from` / the previous run.
      const back = wallParts(candidate, tz);
      if (back.hour !== wall.hour || back.minute !== wall.minute || back.day !== wall.day) continue;
      if (candidate <= lastEmitted) continue;
      lastEmitted = candidate;
      runs.push({
        iso8601: isoInZone(candidate, tz),
        epoch_seconds: Math.floor(candidate / 1000),
        epoch_milliseconds: Math.round(candidate),
      });
    }
  }
  if (runs.length === 0) {
    throw new TimecalcError(
      `argument "expression" has no run times within the search window: ${JSON.stringify(expression)}`,
    );
  }
  return okResult({
    expression,
    explanation: explainCron(expression, spec),
    timezone: tz,
    count: runs.length,
    next_runs: runs,
  });
}

/* ------------------------------------------------------------------ */
/* days_until: known events (labelled reconstruction of the captured   */
/* description's published behaviour: christmas, thanksgiving,        */
/* easter, super-bowl and the common US holidays)                      */
/* ------------------------------------------------------------------ */

interface KnownEvent {
  slug: string;
  name: string;
  /** Month/day (1-based) for `year`; Easter etc. computed per year. */
  dateFor: (year: number) => { month: number; day: number };
}

function nthWeekday(year: number, month: number, weekday: number, n: number): { month: number; day: number } {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const day = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  return { month, day };
}

function lastWeekday(year: number, month: number, weekday: number): { month: number; day: number } {
  const last = daysInMonth(year, month);
  const lastWd = new Date(Date.UTC(year, month - 1, last)).getUTCDay();
  return { month, day: last - ((lastWd - weekday + 7) % 7) };
}

/** Gregorian (Western) Easter Sunday for `year` (computus). */
function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

const fixed = (month: number, day: number) => (): { month: number; day: number } => ({ month, day });

export const KNOWN_EVENTS: KnownEvent[] = [
  { slug: "new-years-day", name: "New Year's Day", dateFor: fixed(1, 1) },
  { slug: "mlk-day", name: "Martin Luther King Jr. Day", dateFor: (y) => nthWeekday(y, 1, 1, 3) },
  { slug: "valentines-day", name: "Valentine's Day", dateFor: fixed(2, 14) },
  { slug: "super-bowl", name: "Super Bowl", dateFor: (y) => nthWeekday(y, 2, 0, 2) },
  { slug: "presidents-day", name: "Presidents' Day", dateFor: (y) => nthWeekday(y, 2, 1, 3) },
  { slug: "st-patricks-day", name: "St. Patrick's Day", dateFor: fixed(3, 17) },
  { slug: "easter", name: "Easter Sunday", dateFor: easterSunday },
  { slug: "mothers-day", name: "Mother's Day", dateFor: (y) => nthWeekday(y, 5, 0, 2) },
  { slug: "memorial-day", name: "Memorial Day", dateFor: (y) => lastWeekday(y, 5, 1) },
  { slug: "juneteenth", name: "Juneteenth", dateFor: fixed(6, 19) },
  { slug: "fathers-day", name: "Father's Day", dateFor: (y) => nthWeekday(y, 6, 0, 3) },
  { slug: "independence-day", name: "Independence Day", dateFor: fixed(7, 4) },
  { slug: "labor-day", name: "Labor Day", dateFor: (y) => nthWeekday(y, 9, 1, 1) },
  { slug: "columbus-day", name: "Columbus Day", dateFor: (y) => nthWeekday(y, 10, 1, 2) },
  { slug: "halloween", name: "Halloween", dateFor: fixed(10, 31) },
  { slug: "veterans-day", name: "Veterans Day", dateFor: fixed(11, 11) },
  { slug: "thanksgiving", name: "Thanksgiving Day", dateFor: (y) => nthWeekday(y, 11, 4, 4) },
  { slug: "christmas-eve", name: "Christmas Eve", dateFor: fixed(12, 24) },
  { slug: "christmas", name: "Christmas Day", dateFor: fixed(12, 25) },
  { slug: "new-years-eve", name: "New Year's Eve", dateFor: fixed(12, 31) },
];

function countdownPayload(
  label: Record<string, unknown>,
  targetMs: number,
  tz: string,
  nowMs: number,
): Record<string, unknown> {
  const diffMs = targetMs - nowMs;
  const past = diffMs < 0;
  const absMs = Math.abs(diffMs);
  const days = Math.floor(absMs / 86400000);
  const hours = Math.floor((absMs % 86400000) / 3600000);
  const minutes = Math.floor((absMs % 3600000) / 60000);
  const seconds = Math.floor((absMs % 60000) / 1000);
  const p = wallParts(targetMs, tz);
  const phrase = past
    ? `${days} days, ${hours} hours, ${minutes} minutes ago`
    : `in ${days} days, ${hours} hours, ${minutes} minutes`;
  return {
    ...label,
    target_date: `${p.year}-${pad2(p.month)}-${pad2(p.day)}`,
    target_iso8601: isoInZone(targetMs, tz),
    epoch_seconds: Math.floor(targetMs / 1000),
    timezone: tz,
    days,
    hours,
    minutes,
    seconds,
    total_hours: Math.floor(absMs / 3600000),
    total_minutes: Math.floor(absMs / 60000),
    is_past: past,
    countdown: phrase,
  };
}

function toolDaysUntil(args: ToolArgs, deps: TimecalcDeps): ToolResult {
  const tz = optZone(args);
  const nowMs = deps.now!();
  const event = optString(args, "event");
  const date = optString(args, "date");
  if (event !== undefined && date !== undefined) {
    throw new TimecalcError(`arguments "event" and "date" are mutually exclusive; pass only one`);
  }
  if (event === undefined && date === undefined) {
    return okResult({
      events: KNOWN_EVENTS.map((e) => ({ slug: e.slug, name: e.name })),
      count: KNOWN_EVENTS.length,
    });
  }
  if (date !== undefined) {
    const targetMs = parseDateTimeString(date, tz, "date");
    return okResult(countdownPayload({ date }, targetMs, tz, nowMs));
  }
  const slug = (event as string).trim().toLowerCase();
  const known = KNOWN_EVENTS.find((e) => e.slug === slug);
  if (!known) {
    throw new TimecalcError(
      `argument "event" is not a known event slug: ${JSON.stringify(event)} (call days_until with no arguments to list the known events)`,
    );
  }
  const thisYear = wallParts(nowMs, tz).year;
  let md = known.dateFor(thisYear);
  let targetMs = zonedTimeToUtc(
    { year: thisYear, month: md.month, day: md.day, hour: 0, minute: 0, second: 0 },
    tz,
  );
  if (targetMs <= nowMs) {
    md = known.dateFor(thisYear + 1);
    targetMs = zonedTimeToUtc(
      { year: thisYear + 1, month: md.month, day: md.day, hour: 0, minute: 0, second: 0 },
      tz,
    );
  }
  return okResult(countdownPayload({ event: known.slug, name: known.name }, targetMs, tz, nowMs));
}

/* ------------------------------------------------------------------ */
/* Dispatch                                                            */
/* ------------------------------------------------------------------ */

const HANDLERS: Record<string, (args: ToolArgs, deps: TimecalcDeps) => ToolResult> = {
  time_now: toolTimeNow,
  convert_timestamp: toolConvertTimestamp,
  parse_datetime: toolParseDatetime,
  convert_timezone: toolConvertTimezone,
  date_duration: toolDateDuration,
  epoch_math: toolEpochMath,
  cron_next_runs: toolCronNextRuns,
  days_until: toolDaysUntil,
};

/** Run one tools/call locally. Unknown names and bad inputs are honest errors. */
export function callTool(name: string, args: ToolArgs, deps: TimecalcDeps = {}): ToolResult {
  const fullDeps: TimecalcDeps = { now: deps.now ?? (() => Date.now()) };
  if (!isKnownTool(name)) {
    return errResult(`unknown tool: ${name}`);
  }
  try {
    return HANDLERS[name](args ?? {}, fullDeps);
  } catch (err) {
    if (err instanceof TimecalcError) return errResult(err.message);
    return errResult(err instanceof Error ? err.message : String(err));
  }
}

/* ---- shared types (folded from types.ts for the factory 20-file shape) ---- */
/**
 * timecalc types.
 *
 * This package computes everything locally: the captured
 * surface for the hosted service at epochcalc.com is kept
 * as plain data (ToolDef entries served verbatim for
 * tools/list) and each tools/call is a deterministic
 * date/time computation over caller-supplied inputs. The
 * only nondeterminism is the current time, which enters
 * through an injectable `now()` clock so the whole test
 * suite can run against fixed instants.
 */

/** One captured tool definition, served exactly as captured for tools/list. */
export interface ToolDef {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  [key: string]: unknown;
}

/** Arguments for a tool call, as decoded JSON. */
export type ToolArgs = Record<string, unknown>;

/** A tools/call result: a single text content item, plus the isError flag on failures. */
export interface ToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  [key: string]: unknown;
}

/** Injectable runtime dependencies for the local compute core. */
export interface TimecalcDeps {
  /** Clock: milliseconds since the Unix epoch. Defaults to Date.now. */
  now?: () => number;
}

