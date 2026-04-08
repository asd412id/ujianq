const bcryptjs = require('bcryptjs');
const { Sequelize } = require('sequelize');
const db = require('../configs/Database.js');
const Sekolah = require('./SekolahModel.js');
const Jadwal = require('./JadwalModel.js');
const Mapel = require('./MapelModel.js');
const Soal = require('./SoalModel.js');

const { DataTypes } = Sequelize;

const User = db.define('users', {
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
  email: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  password: {
    type: DataTypes.STRING,
    allowNull: false
  },
  role: {
    type: DataTypes.STRING,
    defaultValue: 'OPERATOR',
    allowNull: false,
    validate: {
      isIn: [['SUPERADMIN', 'OPERATOR', 'ADMIN', 'PENILAI']]
    }
  }
}, {
  scopes: {
    hidePassword: {
      attributes: {
        exclude: ['password']
      }
    }
  },
  indexes: [
    {
      fields: ['sekolahId']
    },
    {
      fields: ['sekolahId', 'role', 'name']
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
User.beforeCreate(hashPasswordIfChanged);
User.beforeUpdate(hashPasswordIfChanged);

Sekolah.hasMany(User, {
  onDelete: 'CASCADE'
});
User.hasMany(Soal, { onDelete: 'SET NULL', foreignKey: { allowNull: true } });
Soal.belongsTo(User);
User.belongsToMany(Mapel, { through: 'user_mapel', timestamps: false });
Mapel.belongsToMany(User, { through: 'user_mapel', timestamps: false });
User.belongsTo(Sekolah);
User.belongsToMany(Jadwal, { through: 'user_jadwal', timestamps: false });
Jadwal.belongsToMany(User, { through: 'user_jadwal', timestamps: false });

module.exports = User;