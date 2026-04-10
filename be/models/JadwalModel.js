const { Sequelize } = require('sequelize');
const db = require('../configs/Database.js');
const PesertaLogin = require('./PesertaLoginModel.js');
const Soal = require('./SoalModel.js');
const JadwalSoal = require('./JadwalSoalModel.js');

const { DataTypes } = Sequelize;

const Jadwal = db.define('jadwals', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    unique: true,
    primaryKey: true
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false
  },
  desc: {
    type: DataTypes.TEXT,
  },
  start: {
    type: DataTypes.DATE,
    allowNull: false
  },
  end: {
    type: DataTypes.DATE,
    allowNull: false
  },
  duration: {
    type: DataTypes.SMALLINT,
    allowNull: false,
    validate: { min: 1 }
  },
  soal_count: {
    type: DataTypes.SMALLINT,
    allowNull: false,
    validate: { min: 1 }
  },
  shuffle: {
    type: DataTypes.BOOLEAN,
    defaultValue: false
  },
  show_score: {
    type: DataTypes.BOOLEAN,
    defaultValue: false
  },
  partial_scoring: {
    type: DataTypes.BOOLEAN,
    defaultValue: true
  },
  strict_page: {
    type: DataTypes.BOOLEAN,
    defaultValue: false
  },
  active: {
    type: DataTypes.BOOLEAN,
    defaultValue: false
  }
}, {
  indexes: [
    {
      fields: ['jadwalKategoryId']
    },
    {
      fields: ['jadwalKategoryId', 'start']
    },
    {
      fields: ['active', 'start', 'end']
    }
  ],
  charset: 'utf8mb4',
  collate: 'utf8mb4_unicode_ci'
});

Jadwal.hasMany(PesertaLogin, {
  onDelete: 'CASCADE'
});
PesertaLogin.belongsTo(Jadwal);
Jadwal.belongsToMany(Soal, { through: JadwalSoal, timestamps: false });
Soal.belongsToMany(Jadwal, { through: JadwalSoal, timestamps: false });

module.exports = Jadwal;