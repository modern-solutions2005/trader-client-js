import type { Currency, Symbol } from './types/market.js';

/**
 * Move the decimal point by `digits` in the string form, so `1.1` with 5 digits stays `110000`.
 *
 * @param by - `1` toward an integer, `-1` back to a float.
 * @throws {RangeError} `value` is not finite, or `digits` is not a non-negative integer.
 */
const shift = (value: number, digits: number, by: 1 | -1): number => {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Not a finite number: ${value}`);
  }
  if (!Number.isInteger(digits) || digits < 0) {
    throw new RangeError(`Invalid digits: ${digits}`);
  }
  const [mantissa, exponent = '0'] = String(value).split('e');
  return Number(`${mantissa}e${Number(exponent) + by * digits}`);
};

/**
 * Float to a server integer. Extra fraction digits are truncated toward zero.
 * `-0` becomes `0`.
 *
 * @throws {RangeError} Same cases as the decimal shift.
 */
export const toInt = (value: number, digits: number): number =>
  Math.trunc(shift(value, digits, 1)) || 0;

/**
 * Server integer back to a float.
 *
 * @throws {RangeError} Same cases as the decimal shift.
 */
export const toFloat = (value: number, digits: number): number =>
  shift(value, digits, -1);

type PriceDigits = Pick<Symbol, 'FractionalDigits'>;

type VolumeDigits = Pick<Currency, 'VolumeFractionalDigits'>;

type MoneyDigits = Pick<Currency, 'DepositFractionalDigits'>;

/** Price in `symbol.FractionalDigits`. */
export const priceToFloat = (price: number, symbol: PriceDigits): number =>
  toFloat(price, symbol.FractionalDigits);

/** Price in `symbol.FractionalDigits`. */
export const priceToInt = (price: number, symbol: PriceDigits): number =>
  toInt(price, symbol.FractionalDigits);

/** Volume in `marginCurrency.VolumeFractionalDigits` (`currencies[symbol.MarginCurrencyId]`). */
export const volumeToFloat = (
  volume: number,
  marginCurrency: VolumeDigits,
): number => toFloat(volume, marginCurrency.VolumeFractionalDigits);

/** Volume in `marginCurrency.VolumeFractionalDigits` (`currencies[symbol.MarginCurrencyId]`). */
export const volumeToInt = (
  volume: number,
  marginCurrency: VolumeDigits,
): number => toInt(volume, marginCurrency.VolumeFractionalDigits);

/** Balance, margin, profit, swap and commission, in the account currency's `DepositFractionalDigits`. */
export const moneyToFloat = (value: number, currency: MoneyDigits): number =>
  toFloat(value, currency.DepositFractionalDigits);

/** Balance, margin, profit, swap and commission, in the account currency's `DepositFractionalDigits`. */
export const moneyToInt = (value: number, currency: MoneyDigits): number =>
  toInt(value, currency.DepositFractionalDigits);

const PRICE_FIELDS = [
  'OpenPrice',
  'ClosePrice',
  'Price',
  'Sl',
  'Tp',
  'TrailingStop',
  'Ask',
  'Bid',
  'AskOpen',
  'AskHigh',
  'AskLow',
  'AskClose',
  'BidOpen',
  'BidHigh',
  'BidLow',
  'BidClose',
  'Markup',
  'OpenMarkup',
  'CloseMarkup',
  'MarkupAsk',
  'MarkupBid',
] as const;

const VOLUME_FIELDS = ['Volume'] as const;

const MONEY_FIELDS = [
  'Balance',
  'Bonus',
  'Credit',
  'Profit',
  'Swap',
  'Commission',
  'Margin',
  'Equity',
  'FreeMargin',
] as const;

/** Copy. Only numeric fields change, so a missing field stays missing and the input stays as it was. */
const convertFields = <T extends object>(
  value: T,
  fields: readonly string[],
  convert: (value: number) => number,
): T => {
  const next = { ...value };
  const record = next as Record<string, unknown>;
  fields.forEach((field) => {
    const current = record[field];
    if (typeof current === 'number') {
      record[field] = convert(current);
    }
  });
  return next;
};

/**
 * Copy with price fields as floats.
 * `OpenPrice`, `ClosePrice`, `Price`, `Sl`, `Tp`, `TrailingStop`, quote and bar prices, markups.
 */
export const pricesToFloat = <T extends object>(
  value: T,
  symbol: PriceDigits,
): T =>
  convertFields(value, PRICE_FIELDS, (price) => priceToFloat(price, symbol));

/** Copy with those price fields as server integers. */
export const pricesToInt = <T extends object>(
  value: T,
  symbol: PriceDigits,
): T =>
  convertFields(value, PRICE_FIELDS, (price) => priceToInt(price, symbol));

/** Copy with `Volume` as a float. This is the wire volume, not the lots display format. */
export const volumesToFloat = <T extends object>(
  value: T,
  marginCurrency: VolumeDigits,
): T =>
  convertFields(value, VOLUME_FIELDS, (volume) =>
    volumeToFloat(volume, marginCurrency),
  );

/** Copy with `Volume` as a server integer. */
export const volumesToInt = <T extends object>(
  value: T,
  marginCurrency: VolumeDigits,
): T =>
  convertFields(value, VOLUME_FIELDS, (volume) =>
    volumeToInt(volume, marginCurrency),
  );

/**
 * Copy with money fields as floats.
 * `Balance`, `Bonus`, `Credit`, `Profit`, `Swap`, `Commission`, `Margin`, `Equity`, `FreeMargin`.
 */
export const moneyFieldsToFloat = <T extends object>(
  value: T,
  currency: MoneyDigits,
): T =>
  convertFields(value, MONEY_FIELDS, (amount) =>
    moneyToFloat(amount, currency),
  );

/** Copy with those money fields as server integers. */
export const moneyFieldsToInt = <T extends object>(
  value: T,
  currency: MoneyDigits,
): T =>
  convertFields(value, MONEY_FIELDS, (amount) => moneyToInt(amount, currency));
