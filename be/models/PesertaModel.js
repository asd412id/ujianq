const bcryptjs = require('bcryptjs');
const { Sequelize } = require('sequelize');
const db = require('../configs/Database.js');
const Jadwal = require('./JadwalModel.js');
const PesertaLogin = require('./PesertaLoginModel.js');
const JadwalPeserta = require('./JadwalPesertaModel.js');
const { encrypt, decrypt } = require('../utils/Crypto.js');

const { DataTypes } = Sequelize;

const Peserta = db.define('pesertas', {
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
  jk: {
    type: DataTypes.CHAR(1),
    defaultValue: 'L'
  },
  username: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  password: {
    type: DataTypes.STRING,
    allowNull: false
  },
  ruang: {
    type: DataTypes.STRING
  },
  token: {
    type: DataTypes.STRING
  },
  password_plain: {
    type: DataTypes.TEXT,
    set(value) {
      this.setDataValue('password_plain', encrypt(value));
    },
    get() {
      return decrypt(this.getDataValue('password_plain'));
    }
  }
}, {
  scopes: {
    hidePassword: {
      attributes: {
        exclude: ['password', 'password_plain']
      }
    }
  },
  indexes: [
    {
      fields: ['sekolahId']
    },
    {
      fields: ['sekolahId', 'ruang']
    },
    {
      fields: ['sekolahId', 'username']
    }
  ],
  charset: 'utf8mb4',
  collate: 'utf8mb4_unicode_ci'
});

const hashPasswordIfChanged = async (instance) => {
  if (instance.changed('password')) {
    const raw = instance.getDataValue('password');
    if (raw && !raw.startsWith('$2a$') && !raw.startsWith('$2b$')) {
      instance.setDataValue('password', await bcryptjs.hash(raw, 10));
    }
  }
};
Peserta.beforeCreate(hashPasswordIfChanged);
Peserta.beforeUpdate(hashPasswordIfChanged);

Peserta.belongsToMany(Jadwal, { through: JadwalPeserta, timestamps: false });
Jadwal.belongsToMany(Peserta, { through: JadwalPeserta, timestamps: false });
Peserta.hasMany(PesertaLogin, {
  onDelete: 'CASCADE'
});
PesertaLogin.belongsTo(Peserta);

module.exports = Peserta;