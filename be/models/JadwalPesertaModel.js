const { Sequelize } = require('sequelize');
const db = require('../configs/Database.js');

const { DataTypes } = Sequelize;

const JadwalPeserta = db.define('jadwal_peserta', {
  jadwalId: {
    type: DataTypes.UUID,
    allowNull: false,
    primaryKey: true
  },
  pesertaId: {
    type: DataTypes.UUID,
    allowNull: false,
    primaryKey: true
  }
}, {
  tableName: 'jadwal_peserta',
  freezeTableName: true,
  timestamps: false,
  indexes: [
    {
      unique: true,
      fields: ['jadwalId', 'pesertaId'],
      name: 'uniq_jadwal_peserta_jadwal_peserta'
    },
    {
      fields: ['jadwalId']
    },
    {
      fields: ['pesertaId']
    }
  ],
  charset: 'utf8mb4',
  collate: 'utf8mb4_unicode_ci'
});

module.exports = JadwalPeserta;
