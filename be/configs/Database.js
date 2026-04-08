const dotenv = require('dotenv');
const { Sequelize } = require('sequelize');

dotenv.config();

const requiredVars = ['DB_DATABASE', 'DB_USERNAME'];
for (const v of requiredVars) {
  if (!process.env[v]) {
    throw new Error(`Environment variable ${v} is required`);
  }
}

const db = new Sequelize(process.env.DB_DATABASE, process.env.DB_USERNAME, process.env.DB_PASSWORD, {
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 3306,
  dialect: process.env.DB_CONNECTION || 'mysql',
  timezone: process.env.TIMEZONE || '+08:00',
  pool: {
    max: Number(process.env.DB_POOL_MAX || 20),
    min: Number(process.env.DB_POOL_MIN || 0),
    acquire: Number(process.env.DB_POOL_ACQUIRE || 30000),
    idle: Number(process.env.DB_POOL_IDLE || 10000)
  },
  dialectOptions: {
    charset: 'utf8mb4'
  },
  logging: false
});

module.exports = db;