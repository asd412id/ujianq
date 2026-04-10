const { Sequelize } = require('sequelize');
const db = require('../configs/Database.js');
const PesertaTest = require('./PesertaTestModel.js');

const { DataTypes } = Sequelize;

const PesertaLogin = db.define('peserta_logins', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    unique: true,
    primaryKey: true
  },
  start: {
    type: DataTypes.DATE
  },
  end: {
    type: DataTypes.DATE
  },
  current_number: {
    type: DataTypes.SMALLINT,
    defaultValue: 0
  },
  checked: {
    type: DataTypes.BOOLEAN,
    defaultValue: false
  },
  total_bobot: {
    type: DataTypes.DOUBLE,
    allowNull: false,
    defaultValue: 0
  },
  partial_scoring: {
    type: DataTypes.BOOLEAN,
    defaultValue: true
  }
}, {
  indexes: [
    {
      unique: true,
      fields: ['jadwalId', 'pesertaId'],
      name: 'uniq_peserta_logins_jadwal_peserta'
    },
    {
      fields: ['pesertaId', 'end']
    },
    {
      fields: ['pesertaId', 'start']
    },
    {
      fields: ['jadwalId']
    }
  ],
  charset: 'utf8mb4',
  collate: 'utf8mb4_unicode_ci'
});

PesertaLogin.hasMany(PesertaTest, {
  onDelete: 'CASCADE'
});
PesertaTest.belongsTo(PesertaLogin);

module.exports = PesertaLogin;