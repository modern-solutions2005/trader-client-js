import { describe, expect, it } from 'vitest';

import {
  moneyFieldsToFloat,
  moneyFieldsToInt,
  moneyToFloat,
  moneyToInt,
  priceToFloat,
  priceToInt,
  pricesToFloat,
  pricesToInt,
  toFloat,
  toInt,
  volumeToFloat,
  volumeToInt,
  volumesToFloat,
  volumesToInt,
} from './convert.js';

describe('convert', () => {
  it('converts without binary float drift', () => {
    expect(toInt(1.1, 5)).toBe(110000);
    expect(toInt(0.1 + 0.2, 2)).toBe(30);
    expect(toInt(1.005, 3)).toBe(1005);
    expect(toFloat(110000, 5)).toBe(1.1);
    expect(toFloat(1005, 3)).toBe(1.005);
  });

  it('handles exponent notation and signs', () => {
    expect(toInt(1e-7, 8)).toBe(10);
    expect(toFloat(1, 8)).toBe(1e-8);
    expect(toInt(-12.345, 2)).toBe(-1234);
    expect(toInt(-0.001, 2)).toBe(0);
    expect(Object.is(toInt(-0.001, 2), 0)).toBe(true);
  });

  it('cuts extra fraction digits', () => {
    expect(toInt(1.123456, 5)).toBe(112345);
  });

  it('rejects values the server cannot take', () => {
    expect(() => toInt(Number.NaN, 2)).toThrow(RangeError);
    expect(() => toInt(Number.POSITIVE_INFINITY, 2)).toThrow(RangeError);
    expect(() => toInt(1, -1)).toThrow(RangeError);
    expect(() => toFloat(1, 1.5)).toThrow(RangeError);
  });

  it('uses the digits of the symbol and currency', () => {
    const symbol = { FractionalDigits: 5 };
    const currency = { VolumeFractionalDigits: 2, DepositFractionalDigits: 2 };

    expect(priceToInt(1.23456, symbol)).toBe(123456);
    expect(priceToFloat(123456, symbol)).toBe(1.23456);
    expect(volumeToInt(0.5, currency)).toBe(50);
    expect(volumeToFloat(50, currency)).toBe(0.5);
    expect(moneyToInt(1000.25, currency)).toBe(100025);
    expect(moneyToFloat(100025, currency)).toBe(1000.25);
  });

  it('converts price, volume and money fields both ways', () => {
    const symbol = { FractionalDigits: 5 };
    const marginCurrency = { VolumeFractionalDigits: 2 };
    const currency = { DepositFractionalDigits: 2 };
    const order = {
      Ticket: 7,
      OpenPrice: 108520,
      Sl: 108000,
      Tp: 109000,
      TrailingStop: 50,
      Volume: 50,
      Profit: 10025,
      Swap: 15,
      Commission: -30,
      Balance: 250000,
    };

    const shown = moneyFieldsToFloat(
      volumesToFloat(pricesToFloat(order, symbol), marginCurrency),
      currency,
    );
    expect(shown).toEqual({
      Ticket: 7,
      OpenPrice: 1.0852,
      Sl: 1.08,
      Tp: 1.09,
      TrailingStop: 0.0005,
      Volume: 0.5,
      Profit: 100.25,
      Swap: 0.15,
      Commission: -0.3,
      Balance: 2500,
    });
    expect(order.OpenPrice).toBe(108520);

    expect(
      moneyFieldsToInt(
        volumesToInt(pricesToInt(shown, symbol), marginCurrency),
        currency,
      ),
    ).toEqual(order);
  });
});
