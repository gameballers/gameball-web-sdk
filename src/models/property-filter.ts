import { iamLog } from '../log';

export type FilterOperator =
  | 'equals'
  | 'not_equals'
  | 'greater_than'
  | 'greater_than_or_equal'
  | 'less_than'
  | 'less_than_or_equal'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'ends_with'
  | 'is_empty'
  | 'has_value'
  | 'between';

/** Operators that compare against nothing, so the campaign sends no value with them. */
export const VALUELESS_OPERATORS: readonly FilterOperator[] = ['is_empty', 'has_value'];

export interface PropertyFilter {
  property: string;
  operator: FilterOperator;
  value: unknown;
}

/**
 * The sync carries the dashboard's enum names verbatim (Is, Greater, Between…); long spellings and symbols are accepted too.
 * The plain `Greater` and `Less` are the dashboard's "or equal" options; its strict ones are `GreaterThan` and `LessThan`.
 */
export function parseOperator(raw: unknown): FilterOperator | null {
  if (typeof raw !== 'string') return null;
  switch (raw.toLowerCase().replace(/_/g, '')) {
    case 'is': case 'equals': case 'equal': case 'eq': case '==':
      return 'equals';
    case 'isnot': case 'notequals': case 'notequal': case 'ne': case '!=':
      return 'not_equals';
    case 'greaterthan': case 'gt': case '>':
      return 'greater_than';
    case 'greater': case 'greaterorequal': case 'greaterthanorequal': case 'greaterthanorequals': case 'gte': case '>=':
      return 'greater_than_or_equal';
    case 'lessthan': case 'lt': case '<':
      return 'less_than';
    case 'less': case 'lessorequal': case 'lessthanorequal': case 'lessthanorequals': case 'lte': case '<=':
      return 'less_than_or_equal';
    case 'between':
      return 'between';
    case 'contains':
      return 'contains';
    case 'notcontains': case 'doesnotcontain':
      return 'not_contains';
    case 'startswith':
      return 'starts_with';
    case 'endswith':
      return 'ends_with';
    case 'isempty':
      return 'is_empty';
    case 'hasvalue': case 'isnotempty':
      return 'has_value';
    default:
      return null;
  }
}

function asNum(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function looseEquals(a: unknown, b: unknown): boolean {
  const na = asNum(a);
  const nb = asNum(b);
  if (na !== null && nb !== null) return na === nb;
  return text(a) === text(b);
}

/** Text compares trimmed and case-insensitively, as on the server. */
const text = (value: unknown): string => String(value).trim().toLowerCase();

/** What the event carried for a property: each item of a list, with blank values left out. */
function valuesOf(actual: unknown): unknown[] {
  return (Array.isArray(actual) ? actual : [actual])
    .filter((value) => value !== undefined && value !== null && String(value).trim() !== '');
}

function bounds(value: unknown): [number, number] | null {
  const parts: unknown[] = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  if (parts.length !== 2) return null;
  const low = asNum(typeof parts[0] === 'string' ? parts[0].trim() : parts[0]);
  const high = asNum(typeof parts[1] === 'string' ? parts[1].trim() : parts[1]);
  if (low === null || high === null) return null;
  return low <= high ? [low, high] : [high, low];
}

/**
 * Gives the same answer as the server (`EventMetadataHelper` in Messages-Service), so a campaign doesn't change its
 * audience with the place its event is matched. A missing property matches only `is_empty`: any other filter is a
 * requirement. On a list, the negative operators need every item to pass and the others need one.
 */
export function filterMatches(filter: PropertyFilter, properties: Record<string, unknown>): boolean {
  const values = valuesOf(properties[filter.property]);
  if (filter.operator === 'is_empty') return values.length === 0;
  if (filter.operator === 'has_value') return values.length > 0;
  if (values.length === 0 || valuesOf(filter.value).length === 0) return false;

  const every = filter.operator === 'not_equals' || filter.operator === 'not_contains';
  return every ? values.every((value) => valueMatches(filter, value)) : values.some((value) => valueMatches(filter, value));
}

function valueMatches(filter: PropertyFilter, actual: unknown): boolean {
  switch (filter.operator) {
    case 'equals':
      return looseEquals(actual, filter.value);
    case 'not_equals':
      return !looseEquals(actual, filter.value);
    case 'contains':
      return text(actual).includes(text(filter.value));
    case 'not_contains':
      return !text(actual).includes(text(filter.value));
    case 'starts_with':
      return text(actual).startsWith(text(filter.value));
    case 'ends_with':
      return text(actual).endsWith(text(filter.value));
    case 'between': {
      const a = asNum(actual);
      const range = bounds(filter.value);
      if (a === null || range === null) {
        iamLog(`filter "${filter.property}" between skipped: "${String(actual)}" and "${String(filter.value)}" do not give a number and a numeric range`);
        return false;
      }
      return a >= range[0] && a <= range[1];
    }
    default: {
      const a = asNum(actual);
      const b = asNum(filter.value);
      if (a === null || b === null) {
        iamLog(`filter "${filter.property}" ${filter.operator} skipped: "${String(actual)}" and "${String(filter.value)}" are not both numeric`);
        return false;
      }
      if (filter.operator === 'greater_than') return a > b;
      if (filter.operator === 'greater_than_or_equal') return a >= b;
      if (filter.operator === 'less_than') return a < b;
      return a <= b;
    }
  }
}

/** Every filter must pass. An empty list matches anything. */
export function allFiltersMatch(filters: PropertyFilter[], properties: Record<string, unknown>): boolean {
  for (const filter of filters) {
    if (!filterMatches(filter, properties)) return false;
  }
  return true;
}
