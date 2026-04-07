import Dexie from 'dexie';

const db = new Dexie('UjianQExam');

db.version(1).stores({
  jawaban: 'examId',
  progress: 'examId',
  examSnapshot: 'examId',
  meta: 'key'
});

db.version(2).stores({
  jawaban: 'examId',
  progress: 'examId',
  examSnapshot: 'examId',
  meta: 'key',
  pendingFinish: 'examId'
});

export default db;
