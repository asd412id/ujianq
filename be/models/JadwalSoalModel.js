const { Sequelize } = require('sequelize');
const db = require('../configs/Database.js');

const { DataTypes } = Sequelize;

const JadwalSoal = db.define('jadwal_soal', {
  jadwalId: {
    type: DataTypes.UUID,
    allowNull: false,
    primaryKey: true
  },
  soalId: {
    type: DataTypes.UUID,
    allowNull: false,
    primaryKey: true
  }
}, {
  tableName: 'jadwal_soal',
  freezeTableName: true,
  timestamps: false,
  indexes: [
    {
      unique: true,
      fields: ['jadwalId', 'soalId'],
      name: 'uniq_jadwal_soal_jadwal_soal'
    },
    {
      fields: ['jadwalId']
    },
    {
      fields: ['soalId']
    }
  ],
  charset: 'utf8mb4',
  collate: 'utf8mb4_unicode_ci'
});

module.exports = JadwalSoal;
