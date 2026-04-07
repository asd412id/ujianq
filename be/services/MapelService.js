const MapelRepository = require('../repositories/MapelRepository');
const Mapel = require('../models/MapelModel');
const User = require('../models/UserModel');
const { isOperatorLike } = require('../utils/ResponseHelper');

const repo = new MapelRepository(Mapel, User);

async function list({ user, page, size, search }) {
  if (isOperatorLike(user)) {
    return repo.findAllPaginated({ sekolahId: user.sekolahId, search, page, size });
  }
  return repo.findAllPaginatedByUser({ sekolahId: user.sekolahId, userId: user.id, search, page, size });
}

async function findOne(id, sekolahId) {
  return repo.findByIdAndSekolah(id, sekolahId);
}

async function save({ id, name, desc, sekolahId }) {
  if (!name) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }
  if (id) {
    await repo.updateByIdAndSekolah(id, sekolahId, { name, desc });
  } else {
    await repo.createForSekolah({ name, desc }, sekolahId);
  }
  return { message: 'Data berhasil disimpan', status: 201 };
}

async function remove(id, sekolahId) {
  await repo.destroyByIdAndSekolah(id, sekolahId);
  return { message: 'Data berhasil dihapus', status: 202 };
}

module.exports = { list, findOne, save, remove };
