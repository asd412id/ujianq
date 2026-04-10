const { Sequelize } = require('sequelize');
const db = require('../configs/Database.js');
const JadwalKategori = require('./JadwalKategoriModel.js');
const Mapel = require('./MapelModel.js');
const Peserta = require('./PesertaModel.js');
const SoalKategori = require('./SoalKategoriModel.js');

const { DataTypes } = Sequelize;

const Sekolah = db.define('sekolahs', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    unique: true,
    primaryKey: true
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  maxStorageBytes: {
    type: DataTypes.BIGINT,
    allowNull: false,
    defaultValue: 0,
    get() {
      const v = this.getDataValue('maxStorageBytes');
      return v == null ? 0 : Number(v);
    }
  },
  storageUsedBytes: {
    type: DataTypes.BIGINT,
    allowNull: false,
    defaultValue: 0,
    get() {
      const v = this.getDataValue('storageUsedBytes');
      return v == null ? 0 : Number(v);
    }
  },
  opt: {
    type: DataTypes.TEXT,
    get: function () {
      try {
        const raw = this.getDataValue('opt');
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    set: function (value) {
      this.setDataValue('opt', value == null ? null : JSON.stringify(value));
    }
  }
}, {
  indexes: [
    {
      fields: ['name']
    }
  ],
  charset: 'utf8mb4',
  collate: 'utf8mb4_unicode_ci'
});

Sekolah.hasMany(Mapel, {
  onDelete: 'CASCADE'
});
Sekolah.hasMany(Peserta, {
  onDelete: 'CASCADE'
});
Sekolah.hasMany(SoalKategori, {
  onDelete: 'CASCADE'
});
Sekolah.hasMany(JadwalKategori, {
  onDelete: 'CASCADE'
});
Mapel.belongsTo(Sekolah);
Peserta.belongsTo(Sekolah);
SoalKategori.belongsTo(Sekolah);
JadwalKategori.belongsTo(Sekolah);

module.exports = Sekolah;