const { Queue } = require('bullmq');

jest.mock('../../configs/Redis', () => ({
  createBullConnection: jest.fn(() => ({
    status: 'ready',
    disconnect: jest.fn()
  }))
}));

jest.mock('bullmq', () => {
  const mockQueue = jest.fn().mockImplementation((name, opts) => ({
    name,
    opts,
    add: jest.fn().mockResolvedValue({ id: 'job-1' }),
    upsertJobScheduler: jest.fn().mockResolvedValue({}),
    getJob: jest.fn().mockResolvedValue(null),
    close: jest.fn().mockResolvedValue()
  }));

  return {
    Queue: mockQueue,
    Worker: jest.fn().mockImplementation(() => ({
      on: jest.fn(),
      close: jest.fn().mockResolvedValue()
    }))
  };
});

describe('queues/index', () => {
  let backupQueue, examSchedulerQueue;

  beforeEach(() => {
    jest.clearAllMocks();
    // Re-require to get fresh instances
    jest.isolateModules(() => {
      const queues = require('../../queues');
      backupQueue = queues.backupQueue;
      examSchedulerQueue = queues.examSchedulerQueue;
    });
  });

  it('creates backup queue with correct name', () => {
    expect(backupQueue.name).toBe('backup');
  });

  it('creates exam-scheduler queue with correct name', () => {
    expect(examSchedulerQueue.name).toBe('exam-scheduler');
  });

  it('creates Queue instances with BullMQ', () => {
    expect(Queue).toHaveBeenCalledTimes(2);
    expect(Queue).toHaveBeenCalledWith('backup', expect.any(Object));
    expect(Queue).toHaveBeenCalledWith('exam-scheduler', expect.any(Object));
  });
});
