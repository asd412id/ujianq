jest.mock('../../services/SekolahBackupService', () => ({
  backup: jest.fn()
}));

jest.mock('../../queues', () => ({
  backupQueue: {
    add: jest.fn(),
    getJob: jest.fn()
  }
}));

jest.mock('../../utils/ResponseHelper', () => ({
  sendStatus: jest.fn()
}));

const SekolahBackupController = require('../../controllers/SekolahBackupController');

describe('SekolahBackupController.__parseBooleanFlag', () => {
  test.each([
    [true, true],
    ['true', true],
    ['TRUE', true],
    [1, true],
    ['1', true],
    ['yes', true],
    ['y', true],
    [false, false],
    ['false', false],
    [0, false],
    ['0', false],
    [null, false],
    [undefined, false]
  ])('parses %p into %p', (input, expected) => {
    expect(SekolahBackupController.__parseBooleanFlag(input)).toBe(expected);
  });
});
