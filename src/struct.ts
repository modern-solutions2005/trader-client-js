export type StructArray = {
  fields: string[];
  data: unknown[][];
};

/** Server table `{ fields, data }`. */
export const isStructArray = (value: unknown): value is StructArray => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as { fields?: unknown; data?: unknown };
  return Array.isArray(record.fields) && Array.isArray(record.data);
};

/**
 * Table, list, one object, or nothing.
 * `null` and `undefined` are `[]`. A lone object is a one-element array.
 */
export const unpack = <T>(
  value: T[] | StructArray | T | null | undefined,
): T[] => {
  if (value == null) {
    return [];
  }

  if (Array.isArray(value)) {
    return value;
  }

  if (isStructArray(value)) {
    return value.data.map((row) => {
      const item: Record<string, unknown> = {};
      value.fields.forEach((field, index) => {
        item[String(field)] = row[index];
      });
      return item as T;
    });
  }

  return [value];
};

/** Leave a value alone unless it is a `{ fields, data }` table. */
export const unpackIfStruct = <T>(value: T): T => {
  if (!isStructArray(value)) {
    return value;
  }
  return unpack(value) as T;
};
