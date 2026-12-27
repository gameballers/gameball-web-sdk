/**
 * Limits the customers API enforces, checked before identify() sends anything, so an integrator
 * learns at once which value to fix instead of finding a customer missing later. The public API
 * docs list none of these; they were measured against the API on 2026-12-23 (e2e/support keeps a
 * check that fails if the API moves them).
 */
export const CUSTOMER_ID_MAX_LENGTH = 100;
export const ATTRIBUTE_MAX_LENGTH: Readonly<Record<string, number>> = {
  displayName: 100, firstName: 50, lastName: 50, email: 50, gender: 50,
  mobile: 1000, country: 1000, city: 1000, zip: 1000, preferredLanguage: 1000,
};
const DATE_ATTRIBUTES = ['dateOfBirth', 'joinDate'];

/** Thrown (as a rejection) by identify() when a value breaks a rule the API enforces. Nothing was sent. */
export class GameballValidationError extends Error {
  override readonly name = 'GameballValidationError';
  constructor(message: string, readonly field: string, readonly limit?: number, readonly length?: number) {
    super(message);
  }
}

/** The first rule the customer breaks, or null. */
export function checkCustomer(customerId: unknown, attributes: Record<string, unknown>): GameballValidationError | null {
  if (typeof customerId !== 'string' || customerId.trim() === '') {
    return new GameballValidationError('identify: customerId must be a non-empty string. Nothing was sent.', 'customerId');
  }
  if (customerId.length > CUSTOMER_ID_MAX_LENGTH) return tooLong('customerId', CUSTOMER_ID_MAX_LENGTH, customerId.length);
  for (const [field, limit] of Object.entries(ATTRIBUTE_MAX_LENGTH)) {
    const value = attributes[field];
    if (typeof value === 'string' && value.length > limit) return tooLong(field, limit, value.length);
  }
  for (const field of DATE_ATTRIBUTES) {
    const value = attributes[field];
    if (value === undefined || value === null || value instanceof Date && !Number.isNaN(value.getTime())) continue;
    if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
      return new GameballValidationError(`identify: ${field} must be a date (for example "1990-04-21"). Nothing was sent.`, field);
    }
  }
  return null;
}

function tooLong(field: string, limit: number, length: number): GameballValidationError {
  return new GameballValidationError(`identify: ${field} is ${length} characters; the limit is ${limit}. Nothing was sent.`, field, limit, length);
}
