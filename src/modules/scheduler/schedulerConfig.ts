import type { SchedulerConfig, SchedulerJobType, WeekdayName } from "./schedulerTypes";

export const WEEKDAY_NAMES: WeekdayName[] = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];

export const DEFAULT_SCHEDULER_CONFIG: SchedulerConfig = {
  timezone: "Asia/Kolkata",
  enableProactiveScheduler: false,
  morningCheckinTime: "09:00",
  eveningReviewTime: "21:00",
  weeklyReviewDay: "Sunday",
  weeklyReviewTime: "20:00",
  enableMorningCheckin: true,
  enableEveningReview: true,
  enableWeeklyReview: true,
  enableCommitmentCheck: true,
  enableProductFocusPush: false,
  enableFundraisingFollowup: false,
  enableStrategicDriftWarning: false
};

export interface LoadSchedulerConfigOptions {
  env?: NodeJS.ProcessEnv;
}

export function loadSchedulerConfig(options: LoadSchedulerConfigOptions = {}): SchedulerConfig {
  const env = options.env ?? process.env;

  return {
    timezone: valueOrDefault(env.SAMA_TIMEZONE, DEFAULT_SCHEDULER_CONFIG.timezone),
    enableProactiveScheduler: parseBoolean(env.ENABLE_PROACTIVE_SCHEDULER, DEFAULT_SCHEDULER_CONFIG.enableProactiveScheduler),
    morningCheckinTime: parseTime(env.MORNING_CHECKIN_TIME, DEFAULT_SCHEDULER_CONFIG.morningCheckinTime),
    eveningReviewTime: parseTime(env.EVENING_REVIEW_TIME, DEFAULT_SCHEDULER_CONFIG.eveningReviewTime),
    weeklyReviewDay: parseWeekday(env.WEEKLY_REVIEW_DAY, DEFAULT_SCHEDULER_CONFIG.weeklyReviewDay),
    weeklyReviewTime: parseTime(env.WEEKLY_REVIEW_TIME, DEFAULT_SCHEDULER_CONFIG.weeklyReviewTime),
    enableMorningCheckin: parseBoolean(env.ENABLE_MORNING_CHECKIN, DEFAULT_SCHEDULER_CONFIG.enableMorningCheckin),
    enableEveningReview: parseBoolean(env.ENABLE_EVENING_REVIEW, DEFAULT_SCHEDULER_CONFIG.enableEveningReview),
    enableWeeklyReview: parseBoolean(env.ENABLE_WEEKLY_REVIEW, DEFAULT_SCHEDULER_CONFIG.enableWeeklyReview),
    enableCommitmentCheck: parseBoolean(env.ENABLE_COMMITMENT_CHECK, DEFAULT_SCHEDULER_CONFIG.enableCommitmentCheck),
    enableProductFocusPush: parseBoolean(env.ENABLE_PRODUCT_FOCUS_PUSH, DEFAULT_SCHEDULER_CONFIG.enableProductFocusPush),
    enableFundraisingFollowup: parseBoolean(env.ENABLE_FUNDRAISING_FOLLOWUP, DEFAULT_SCHEDULER_CONFIG.enableFundraisingFollowup),
    enableStrategicDriftWarning: parseBoolean(env.ENABLE_STRATEGIC_DRIFT_WARNING, DEFAULT_SCHEDULER_CONFIG.enableStrategicDriftWarning)
  };
}

export function isJobEnabled(job: SchedulerJobType, config: SchedulerConfig): boolean {
  const enabled: Record<SchedulerJobType, boolean> = {
    morning_checkin: config.enableMorningCheckin,
    evening_review: config.enableEveningReview,
    weekly_review: config.enableWeeklyReview,
    commitment_check: config.enableCommitmentCheck,
    product_focus_push: config.enableProductFocusPush,
    fundraising_followup: config.enableFundraisingFollowup,
    strategic_drift_warning: config.enableStrategicDriftWarning
  };

  return config.enableProactiveScheduler && enabled[job];
}

export function isJobDueNow(job: SchedulerJobType, config: SchedulerConfig, now: Date): boolean {
  if (!isJobEnabled(job, config)) {
    return false;
  }

  const local = getLocalDateParts(now, config.timezone);

  if (job === "morning_checkin") {
    return localMinutes(local) >= parseTimeToMinutes(config.morningCheckinTime);
  }

  if (job === "evening_review") {
    return localMinutes(local) >= parseTimeToMinutes(config.eveningReviewTime);
  }

  if (job === "weekly_review") {
    return local.weekday === config.weeklyReviewDay && localMinutes(local) >= parseTimeToMinutes(config.weeklyReviewTime);
  }

  if (job === "commitment_check") {
    return true;
  }

  return false;
}

export interface LocalDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: WeekdayName;
}

export function getLocalDateParts(date: Date, timezone: string): LocalDateParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "long",
    hourCycle: "h23"
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: parseWeekday(parts.weekday, DEFAULT_SCHEDULER_CONFIG.weeklyReviewDay)
  };
}

export function startOfLocalDay(date: Date, timezone: string): Date {
  const local = getLocalDateParts(date, timezone);
  return zonedLocalTimeToUtc(timezone, local.year, local.month, local.day, 0, 0, 0);
}

export function startOfLocalWeek(date: Date, timezone: string): Date {
  const local = getLocalDateParts(date, timezone);
  const weekdayIndex = WEEKDAY_NAMES.indexOf(local.weekday);
  const localMidnightUtc = startOfLocalDay(date, timezone);
  const weekStartApprox = new Date(localMidnightUtc.getTime() - weekdayIndex * 24 * 60 * 60 * 1000);
  const weekStartLocal = getLocalDateParts(weekStartApprox, timezone);
  return zonedLocalTimeToUtc(timezone, weekStartLocal.year, weekStartLocal.month, weekStartLocal.day, 0, 0, 0);
}

function zonedLocalTimeToUtc(
  timezone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset = getTimezoneOffsetMs(new Date(utcGuess), timezone);
  return new Date(utcGuess - offset);
}

function getTimezoneOffsetMs(date: Date, timezone: string): number {
  const local = getLocalDateParts(date, timezone);
  const asUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  return asUtc - date.getTime();
}

function valueOrDefault(value: string | undefined, defaultValue: string): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : defaultValue;
}

function parseBoolean(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value.trim() === "") {
    return defaultValue;
  }

  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function parseTime(value: string | undefined, defaultValue: string): string {
  const candidate = valueOrDefault(value, defaultValue);

  if (!/^\d{2}:\d{2}$/u.test(candidate)) {
    return defaultValue;
  }

  const [hourText, minuteText] = candidate.split(":", 2);
  const hour = Number(hourText);
  const minute = Number(minuteText);

  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return defaultValue;
  }

  return candidate;
}

function parseTimeToMinutes(value: string): number {
  const [hourText, minuteText] = value.split(":", 2);
  return Number(hourText) * 60 + Number(minuteText);
}

function localMinutes(local: Pick<LocalDateParts, "hour" | "minute">): number {
  return local.hour * 60 + local.minute;
}

function parseWeekday(value: string | undefined, defaultValue: WeekdayName): WeekdayName {
  const normalized = valueOrDefault(value, defaultValue).toLowerCase();
  return WEEKDAY_NAMES.find((day) => day.toLowerCase() === normalized) ?? defaultValue;
}
