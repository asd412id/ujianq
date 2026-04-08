const BaseRepository = require('./BaseRepository');
const { Op, literal } = require('sequelize');

class ExamSchedulerRepository extends BaseRepository {
  constructor(pesertaLoginModel, jadwalModel) {
    super(pesertaLoginModel);
    this.Jadwal = jadwalModel;
  }

  async findExpiredLogins(graceSeconds, batchSize) {
    const grace = Number(graceSeconds);
    if (!Number.isFinite(grace) || grace < 0) {
      throw new Error(`Invalid graceSeconds: ${graceSeconds}`);
    }
    return this.model.findAll({
      where: {
        end: { [Op.eq]: null },
        [Op.and]: [
          literal(`NOW() > \`peserta_logins\`.\`start\` + INTERVAL \`jadwal\`.\`duration\` MINUTE + INTERVAL ${Math.floor(grace)} SECOND`)
        ]
      },
      include: [{
        model: this.Jadwal,
        attributes: ['id', 'duration'],
        required: true
      }],
      attributes: ['id', 'start'],
      limit: batchSize,
      raw: false
    });
  }

  async closeExpiredLogins(ids, endTime) {
    return this.model.update(
      { end: endTime },
      { where: { id: { [Op.in]: ids }, end: { [Op.eq]: null } } }
    );
  }
}

module.exports = ExamSchedulerRepository;
