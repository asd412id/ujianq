const BaseRepository = require('./BaseRepository');
const { QueryTypes } = require('sequelize');

class SekolahBackupRepository extends BaseRepository {
  /**
   * @param {import('sequelize').Sequelize} sequelize – the shared db instance
   * @param {import('../models/SekolahModel')} sekolahModel
   */
  constructor(sequelize, sekolahModel) {
    super(sekolahModel);
    this.db = sequelize;
  }

  /* ───── generic raw-query helpers ───── */

  async rawSelect(sql, replacements, transaction) {
    const opts = { replacements, type: QueryTypes.SELECT };
    if (transaction) opts.transaction = transaction;
    return this.db.query(sql, opts);
  }

  async rawDelete(sql, replacements, transaction) {
    const opts = { replacements };
    if (transaction) opts.transaction = transaction;
    return this.db.query(sql, opts);
  }

  async bulkInsertRaw(table, rows, transaction) {
    if (!Array.isArray(rows) || !rows.length) return;
    const qi = this.db.getQueryInterface();
    await qi.bulkInsert(table, rows, { transaction });
  }

  async beginTransaction() {
    return this.db.transaction();
  }

  /* ───── sekolah ───── */

  async findSekolahByPk(id, transaction) {
    const opts = transaction ? { transaction } : {};
    return this.model.findByPk(id, opts);
  }

  async updateSekolah(instance, data, transaction) {
    return instance.update(data, { transaction });
  }

  /* ───── backup: data fetching ───── */

  async fetchUsersBySekolah(sekolahId) {
    return this.rawSelect('SELECT * FROM users WHERE sekolahId = :sekolahId', { sekolahId });
  }

  async fetchMapelsBySekolah(sekolahId) {
    return this.rawSelect('SELECT * FROM mapels WHERE sekolahId = :sekolahId', { sekolahId });
  }

  async fetchPesertasBySekolah(sekolahId) {
    return this.rawSelect('SELECT * FROM pesertas WHERE sekolahId = :sekolahId', { sekolahId });
  }

  async fetchSoalKategoriesBySekolah(sekolahId) {
    return this.rawSelect('SELECT * FROM soal_kategories WHERE sekolahId = :sekolahId', { sekolahId });
  }

  async fetchSoalsBySekolah(sekolahId) {
    return this.rawSelect(
      'SELECT s.* FROM soals s INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
      { sekolahId }
    );
  }

  async fetchSoalItemsBySoalIds(soalIds) {
    if (!soalIds.length) return [];
    return this.rawSelect('SELECT * FROM soal_items WHERE soalId IN (:soalIds)', { soalIds });
  }

  async fetchJadwalKategoriesBySekolah(sekolahId) {
    return this.rawSelect('SELECT * FROM jadwal_kategories WHERE sekolahId = :sekolahId', { sekolahId });
  }

  async fetchJadwalsByKategoriIds(jkids) {
    if (!jkids.length) return [];
    return this.rawSelect('SELECT * FROM jadwals WHERE jadwalKategoryId IN (:jkids)', { jkids });
  }

  async fetchPesertaLoginsByPesertaIds(pids) {
    if (!pids.length) return [];
    return this.rawSelect('SELECT * FROM peserta_logins WHERE pesertaId IN (:pids)', { pids });
  }

  async fetchPesertaTestsByLoginIds(lids) {
    if (!lids.length) return [];
    return this.rawSelect('SELECT * FROM peserta_tests WHERE pesertaLoginId IN (:lids)', { lids });
  }

  async fetchUserMapel(uids, mids) {
    if (!uids.length || !mids.length) return [];
    return this.rawSelect('SELECT * FROM user_mapel WHERE userId IN (:uids) AND mapelId IN (:mids)', { uids, mids });
  }

  async fetchUserJadwal(uids, jids) {
    if (!uids.length || !jids.length) return [];
    return this.rawSelect('SELECT * FROM user_jadwal WHERE userId IN (:uids) AND jadwalId IN (:jids)', { uids, jids });
  }

  async fetchJadwalKategoriSoalKategori(jkids, skids) {
    if (!jkids.length || !skids.length) return [];
    return this.rawSelect(
      'SELECT * FROM jadwalkategori_soalkategori WHERE jadwalKategoryId IN (:jkids) AND soalKategoryId IN (:skids)',
      { jkids, skids }
    );
  }

  async fetchJadwalSoal(jids, sids) {
    if (!jids.length || !sids.length) return [];
    return this.rawSelect('SELECT * FROM jadwal_soal WHERE jadwalId IN (:jids) AND soalId IN (:sids)', { jids, sids });
  }

  async fetchJadwalPeserta(jids, pids) {
    if (!jids.length || !pids.length) return [];
    return this.rawSelect('SELECT * FROM jadwal_peserta WHERE jadwalId IN (:jids) AND pesertaId IN (:pids)', { jids, pids });
  }

  /* ───── restore: conflict checks ───── */

  async fetchExistingIds(table, ids, transaction) {
    const ALLOWED_TABLES = [
      'users', 'mapels', 'pesertas', 'soal_kategories', 'soals', 'soal_items',
      'jadwal_kategories', 'jadwals', 'peserta_logins', 'peserta_tests',
      'user_mapel', 'user_jadwal', 'jadwalkategori_soalkategori', 'jadwal_soal', 'jadwal_peserta'
    ];
    if (!ALLOWED_TABLES.includes(table)) {
      throw new Error(`Invalid table name: ${table}`);
    }
    if (!ids.length) return [];
    return this.rawSelect(`SELECT id FROM ${table} WHERE id IN (:ids)`, { ids }, transaction);
  }

  async fetchExistingEmails(emails, transaction) {
    if (!emails.length) return [];
    return this.rawSelect('SELECT email FROM users WHERE email IN (:emails)', { emails }, transaction);
  }

  async fetchExistingUsernames(usernames, transaction) {
    if (!usernames.length) return [];
    return this.rawSelect('SELECT username FROM pesertas WHERE username IN (:usernames)', { usernames }, transaction);
  }

  /* ───── restore: soal ids before delete ───── */

  async fetchSoalIdsBySekolah(sekolahId, transaction) {
    const rows = await this.rawSelect(
      'SELECT s.id FROM soals s INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
      { sekolahId },
      transaction
    );
    return rows;
  }

  /* ───── restore: delete existing school data ───── */

  async deleteExistingSchoolData(sekolahId, tr) {
    const t = { transaction: tr };
    const rep = { sekolahId };

    const soalRowsBefore = await this.rawSelect(
      'SELECT s.id FROM soals s INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
      rep,
      tr
    );

    await this.rawDelete(
      'DELETE pt FROM peserta_tests pt INNER JOIN peserta_logins pl ON pl.id = pt.pesertaLoginId INNER JOIN pesertas p ON p.id = pl.pesertaId WHERE p.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE pl FROM peserta_logins pl INNER JOIN pesertas p ON p.id = pl.pesertaId WHERE p.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE jp FROM jadwal_peserta jp INNER JOIN pesertas p ON p.id = jp.pesertaId WHERE p.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE jp FROM jadwal_peserta jp INNER JOIN jadwals j ON j.id = jp.jadwalId INNER JOIN jadwal_kategories jk ON jk.id = j.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE js FROM jadwal_soal js INNER JOIN jadwals j ON j.id = js.jadwalId INNER JOIN jadwal_kategories jk ON jk.id = j.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE js FROM jadwal_soal js INNER JOIN soals s ON s.id = js.soalId INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE um FROM user_mapel um INNER JOIN users u ON u.id = um.userId WHERE u.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE um FROM user_mapel um INNER JOIN mapels m ON m.id = um.mapelId WHERE m.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE uj FROM user_jadwal uj INNER JOIN users u ON u.id = uj.userId WHERE u.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE uj FROM user_jadwal uj INNER JOIN jadwals j ON j.id = uj.jadwalId INNER JOIN jadwal_kategories jk ON jk.id = j.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE jksk FROM jadwalkategori_soalkategori jksk INNER JOIN jadwal_kategories jk ON jk.id = jksk.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE jksk FROM jadwalkategori_soalkategori jksk INNER JOIN soal_kategories sk ON sk.id = jksk.soalKategoryId WHERE sk.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE si FROM soal_items si INNER JOIN soals s ON s.id = si.soalId INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete(
      'DELETE s FROM soals s INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete('DELETE FROM soal_kategories WHERE sekolahId = :sekolahId', rep, tr);
    await this.rawDelete('DELETE FROM mapels WHERE sekolahId = :sekolahId', rep, tr);
    await this.rawDelete('DELETE FROM pesertas WHERE sekolahId = :sekolahId', rep, tr);
    await this.rawDelete('DELETE FROM users WHERE sekolahId = :sekolahId', rep, tr);
    await this.rawDelete(
      'DELETE j FROM jadwals j INNER JOIN jadwal_kategories jk ON jk.id = j.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
      rep, tr
    );
    await this.rawDelete('DELETE FROM jadwal_kategories WHERE sekolahId = :sekolahId', rep, tr);

    return soalRowsBefore;
  }
}

module.exports = SekolahBackupRepository;
