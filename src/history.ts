/** Seconds in one bar for the frames `quotesHistory` stores. */
export const historyFrameSeconds = {
  M1: 60,
  H1: 3_600,
  W1: 604_800,
  MN1: 2_592_000,
} as const;

export type HistoryTimeFrame = keyof typeof historyFrameSeconds;

/**
 * Seconds in one bar.
 *
 * @throws {RangeError} The frame is not one `quotesHistory` stores.
 */
const frameSeconds = (timeFrame: string): number => {
  const seconds = historyFrameSeconds[timeFrame as HistoryTimeFrame];
  if (!seconds) {
    throw new RangeError(`Invalid time frame: ${timeFrame}`);
  }
  return seconds;
};

/**
 * Seconds covered by one package.
 *
 * @throws {RangeError} `packageSize` is not a positive integer, or the frame is unknown.
 */
const packageSpan = (timeFrame: string, packageSize: number): number => {
  if (!Number.isInteger(packageSize) || packageSize < 1) {
    throw new RangeError(`Invalid package size: ${packageSize}`);
  }
  return frameSeconds(timeFrame) * packageSize;
};

// A value past this is a millisecond timestamp. Seconds reach it in year 2286.
const MILLISECOND_TIME = 9_999_999_999;

/** Unix seconds. A value past year 2286 is treated as milliseconds. */
const toSeconds = (time: number): number =>
  time > MILLISECOND_TIME ? Math.floor(time / 1000) : Math.floor(time);

/**
 * Package id of a unix time for `quotesHistory`.
 * Second 1 belongs to package 0, because that package starts at 1.
 *
 * @param time - Unix seconds, or milliseconds when the value is past year 2286.
 * @param packageSize - `historyPackageSize` from the initial data.
 * @throws {RangeError} Unknown frame, or a package size that is not a positive integer.
 */
export const historyPackageId = (
  time: number,
  timeFrame: HistoryTimeFrame,
  packageSize: number,
): number => {
  if (time === 1) {
    return 0;
  }
  return Math.floor(toSeconds(time) / packageSpan(timeFrame, packageSize));
};

/**
 * First unix second of a `quotesHistory` package. Package 0 starts at 1.
 *
 * @param packageSize - `historyPackageSize` from the initial data.
 * @throws {RangeError} Unknown frame, or a package size that is not a positive integer.
 */
export const historyPackageTime = (
  packageId: number,
  timeFrame: HistoryTimeFrame,
  packageSize: number,
): number => Math.max(1, packageId * packageSpan(timeFrame, packageSize));
