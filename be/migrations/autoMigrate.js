/**
 * Auto-migration system for UjianQ.
 * Checks column existence before adding — safe to run repeatedly (idempotent).
 * Called on app startup (production only; dev uses db.sync({ alter: true })).
 */
const { DataTypes } = require('sequelize');

const autoMigrate = async (sequelize) => {
  const qi = sequelize.getQueryInterface();

  const migrations = [
    {
      table: 'peserta_logins',
      column: 'total_bobot',
      attributes: { type: DataTypes.DOUBLE, allowNull: false, defaultValue: 1 }
    },
    {
      table: 'peserta_logins',
      column: 'partial_scoring',
      attributes: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
    },
    {
      table: 'jadwals',
      column: 'partial_scoring',
      attributes: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
    },
    {
      table: 'pesertas',
      column: 'password_plain',
      attributes: { type: DataTypes.TEXT, allowNull: true }
    }
  ];

  for (const m of migrations) {
    try {
      const desc = await qi.describeTable(m.table);
      if (!desc[m.column]) {
        await qi.addColumn(m.table, m.column, m.attributes);
        console.log(`[Migration] Added ${m.table}.${m.column}`);
      }
    } catch (err) {
      if (err.original && err.original.code === 'ER_NO_SUCH_TABLE') {
        continue;
      }
      // Race condition: another instance already added the column
      if (err.original && err.original.code === 'ER_DUP_FIELDNAME') {
        console.log(`[Migration] Skipped ${m.table}.${m.column} (already exists)`);
        continue;
      }
      console.error(`[Migration] FATAL: ${m.table}.${m.column}:`, err.message);
      throw err;
    }
  }
};

module.exports = autoMigrate;
