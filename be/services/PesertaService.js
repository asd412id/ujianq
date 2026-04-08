const PesertaRepository = require('../repositories/PesertaRepository');
const Peserta = require('../models/PesertaModel.js');
const Sekolah = require('../models/SekolahModel.js');

const repo = new PesertaRepository(Peserta, Sekolah);

async function list({ sekolahId, page, size, search }) {
  const data = await repo.findAllPaginated({ sekolahId, page, size, search });
  return { data, status: 200 };
}

async function findOne(id, sekolahId) {
  const data = await repo.findByIdAndSekolah(id, sekolahId);
  return { data, status: 200 };
}

async function save({ id, name, jk, username, password, ruang, sekolahId }) {
  // Check duplicate username
  const checkUsername = await repo.findByUsernameInSekolah(username, sekolahId, id);
  if (checkUsername) {
    return { error: `Email "${username}" sudah digunakan`, status: 406 };
  }

  if (id) {
    // Update
    if (!name || !username) {
      return { error: 'Data yang dikirim tidak lengkap', status: 406 };
    }

    const data = { name, username, ruang };
    if (password) {
      data.password = password;
      data.password_plain = password;
    }

    await repo.updateByIdAndSekolah(id, sekolahId, data);
  } else {
    // Create
    if (!name || !username || !password) {
      return { error: 'Data yang dikirim tidak lengkap', status: 406 };
    }

    await repo.createForSekolah({
      name,
      jk,
      username,
      password,
      password_plain: password,
      ruang,
      sekolahId
    });
  }

  return { message: 'Data berhasil disimpan', status: 201 };
}

async function remove({ id, sekolahId, ruang }) {
  let destroyed = null;

  if (id === 'all') {
    if (ruang) {
      destroyed = await repo.destroyByRuangAndSekolah(ruang, sekolahId);
    } else {
      destroyed = await repo.destroyAllBySekolah(sekolahId);
    }
  } else {
    destroyed = await repo.destroyByIdAndSekolah(id, sekolahId);
  }

  if (destroyed) {
    return { message: 'Data berhasil dihapus', status: 202 };
  }
  return { error: 'Data gagal dihapus', status: 500 };
}

async function importExcel(dataArray, sekolahId) {
  const arr = Array.isArray(dataArray) ? dataArray : [];
  if (!arr.length) {
    return { message: 'Tidak ada data yang diimpor', status: 200 };
  }

  const tr = await repo.model.sequelize.transaction();
  try {
    let count = 0;
    for (const v of arr) {
      if (v.username !== '' && v.name !== '' && v.password !== '') {
        const { username, name, jk, password, ruang } = v;
        const checkUsername = await repo.findByUsernameInSekolah(username, sekolahId);
        if (checkUsername) {
          await repo.updateById(checkUsername.id, {
            username, name, jk, password, password_plain: password, ruang, token: null
          }, { transaction: tr });
        } else {
          await repo.createForSekolah({
            username, name, jk, password, password_plain: password, ruang, sekolahId
          }, { transaction: tr });
        }
        count++;
      }
    }
    await tr.commit();
    return { message: count + ' data berhasil diimpor', status: 201 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function getRuangs(sekolahId) {
  const data = await repo.findDistinctRuangs(sekolahId);
  return { data, status: 200 };
}

async function getPesertasByRuang(ruang, sekolahId) {
  const data = await repo.findByRuangAndSekolah(ruang, sekolahId);
  return { data, status: 200 };
}

async function resetLogin(id, sekolahId) {
  const peserta = await repo.findByIdAndSekolah(id, sekolahId);
  if (!peserta) {
    return { error: 'Data peserta tidak ditemukan', status: 404 };
  }
  await repo.resetTokenById(id);
  return { message: 'Data login ' + peserta.name + ' berhasil direset', status: 202 };
}

async function resetAll(sekolahId) {
  await repo.resetAllTokensBySekolah(sekolahId);
  return { message: 'Semua data login berhasil direset', status: 202 };
}

module.exports = { list, findOne, save, remove, importExcel, getRuangs, getPesertasByRuang, resetLogin, resetAll };
