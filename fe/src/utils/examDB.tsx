import Dexie, { type Table } from 'dexie';

class ExamDB extends Dexie {
  jawaban!: Table<any, string>;
  progress!: Table<any, string>;
  examSnapshot!: Table<any, string>;
  meta!: Table<any, string>;
  pendingFinish!: Table<any, string>;

  constructor() {
    super('UjianQExam');

    this.version(1).stores({
      jawaban: 'examId',
      progress: 'examId',
      examSnapshot: 'examId',
      meta: 'key'
    });

    this.version(2).stores({
      jawaban: 'examId',
      progress: 'examId',
      examSnapshot: 'examId',
      meta: 'key',
      pendingFinish: 'examId'
    });
  }
}

const db = new ExamDB();

export default db;
