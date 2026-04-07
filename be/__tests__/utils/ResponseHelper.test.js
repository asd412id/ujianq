// Unit tests for ResponseHelper
const { sendStatus, isOperatorLike } = require('../../utils/ResponseHelper');

describe('sendStatus', () => {
  test('sends JSON response with status and message', () => {
    const json = jest.fn();
    const status = jest.fn(() => ({ json }));
    const res = { status };

    sendStatus(res, 200, 'OK');
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ message: 'OK' });
  });

  test('returns the res chain', () => {
    const returnVal = { done: true };
    const json = jest.fn(() => returnVal);
    const status = jest.fn(() => ({ json }));
    const res = { status };

    const result = sendStatus(res, 500, 'Error');
    expect(result).toEqual(returnVal);
  });
});

describe('isOperatorLike', () => {
  test('returns true for OPERATOR', () => {
    expect(isOperatorLike({ role: 'OPERATOR' })).toBe(true);
  });

  test('returns true for SUPERADMIN', () => {
    expect(isOperatorLike({ role: 'SUPERADMIN' })).toBe(true);
  });

  test('returns false for GURU', () => {
    expect(isOperatorLike({ role: 'GURU' })).toBe(false);
  });

  test('returns false for null/undefined', () => {
    expect(isOperatorLike(null)).toBe(false);
    expect(isOperatorLike(undefined)).toBe(false);
  });
});
