import { checkCustomer, GameballValidationError } from '../../src/models/customer-checks';

describe('checkCustomer', () => {
  it('accepts values at the limits, dates and missing fields', () => {
    expect(checkCustomer('c'.repeat(100), { displayName: 'a'.repeat(100), firstName: 'a'.repeat(50), email: `${'a'.repeat(44)}@x.com`, city: 'a'.repeat(1000), dateOfBirth: '1990-04-21', joinDate: new Date() })).toBeNull();
    expect(checkCustomer('c1', {})).toBeNull();
  });

  it('names the field, the limit and the length of the first value over a limit', () => {
    const e = checkCustomer('c1', { displayName: 'a'.repeat(500) })!;
    expect(e).toBeInstanceOf(GameballValidationError);
    expect(e).toMatchObject({ name: 'GameballValidationError', field: 'displayName', limit: 100, length: 500 });
    expect(e.message).toBe('identify: displayName is 500 characters; the limit is 100. Nothing was sent.');
    expect(checkCustomer('c1', { lastName: 'a'.repeat(51) })).toMatchObject({ field: 'lastName', limit: 50, length: 51 });
    expect(checkCustomer('c'.repeat(101), {})).toMatchObject({ field: 'customerId', limit: 100 });
  });

  it('refuses an empty customer id and a date that is not a date', () => {
    expect(checkCustomer('', {})).toMatchObject({ field: 'customerId' });
    expect(checkCustomer('  ', {})).toMatchObject({ field: 'customerId' });
    expect(checkCustomer('c1', { dateOfBirth: 'yesterday-ish' })).toMatchObject({ field: 'dateOfBirth' });
    expect(checkCustomer('c1', { joinDate: new Date('nope') })).toMatchObject({ field: 'joinDate' });
  });
});
