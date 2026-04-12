const BaseRepository = require('./BaseRepository');
const { Op, literal } = require('sequelize');

/**
 * Build the common Soal search attributes with CASE expression.
 */
function soalTextAttributes() {
  return [
    'id',
    [
      literal(
        "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', soals.desc, ')') END"
      ),
      'text'
    ]
  ];
}

/**
 * Build the common search OR condition for soal fields.
 */
function soalSearchOr(safeSearch) {
  return [
    { name: { [Op.substring]: safeSearch } },
    { desc: { [Op.substring]: safeSearch } },
    { '$mapel.name$': { [Op.substring]: safeSearch } },
    { '$mapel.desc$': { [Op.substring]: safeSearch } }
  ];
}

class SearchRepository extends BaseRepository {
  /**
   * @param {Model} soalModel
   * @param {Model} mapelModel
   * @param {Model} pesertaModel
   * @param {Model} userModel
   * @param {Model} soalKategoriModel
   * @param {Model} jadwalKategoriModel
   */
  constructor(soalModel, mapelModel, pesertaModel, userModel, soalKategoriModel, jadwalKategoriModel) {
    super(soalModel);
    this.Soal = soalModel;
    this.Mapel = mapelModel;
    this.Peserta = pesertaModel;
    this.User = userModel;
    this.SoalKategori = soalKategoriModel;
    this.JadwalKategori = jadwalKategoriModel;
  }

  /**
   * Generic search helper — wraps findAll with Op.substring search across fields.
   */
  async searchAll({ search, where = {}, attributes, include, group, order, limit }) {
    const opts = { subQuery: false, where, limit };
    if (attributes) opts.attributes = attributes;
    if (include) opts.include = include;
    if (group) opts.group = group;
    if (order) opts.order = order;
    return this.findAll(opts);
  }

  // -----------------------------------------------------------------------
  // Soal search (plain — no jadwal filter)
  // -----------------------------------------------------------------------

  async searchSoals({ search, sekolahId, userId, isOperatorLike, limit }) {
    const safeSearch = String(search || '');
    const where = {
      [Op.or]: soalSearchOr(safeSearch),
      '$mapel.sekolahId$': { [Op.eq]: sekolahId }
    };
    if (!isOperatorLike) {
      where.userId = { [Op.eq]: userId };
    }
    return this.Soal.findAll({
      subQuery: false,
      where,
      attributes: soalTextAttributes(),
      include: [
        { model: this.Mapel, required: true, attributes: [] }
      ],
      order: [['name', 'asc']],
      limit
    });
  }

  // -----------------------------------------------------------------------
  // Soal search filtered by jadwal kategori
  // -----------------------------------------------------------------------

  async searchSoalsByJadwal({ search, sekolahId, userId, isOperatorLike, jid, limit }) {
    const safeSearch = String(search || '');
    const where = {
      [Op.or]: soalSearchOr(safeSearch),
      '$mapel.sekolahId$': { [Op.eq]: sekolahId }
    };
    if (!isOperatorLike) {
      where.userId = { [Op.eq]: userId };
    }

    const shouldFilter = await this.countKategoriesByJadwal(jid, sekolahId);
    const include = [
      { model: this.Mapel, required: true, attributes: [] }
    ];

    if (Number(shouldFilter) > 0) {
      include.push({
        model: this.SoalKategori,
        required: true,
        attributes: [],
        include: [
          {
            model: this.JadwalKategori,
            as: 'jadwal_kategories',
            attributes: [],
            where: { id: jid }
          }
        ]
      });
    }

    return this.Soal.findAll({
      subQuery: false,
      where,
      attributes: soalTextAttributes(),
      include,
      order: [['name', 'asc']],
      limit
    });
  }

  // -----------------------------------------------------------------------
  // Count kategori linked to a jadwal
  // -----------------------------------------------------------------------

  async countKategoriesByJadwal(jid, sekolahId) {
    return this.SoalKategori.count({
      distinct: true,
      col: 'id',
      include: [
        {
          model: this.JadwalKategori,
          as: 'jadwal_kategories',
          required: true,
          attributes: [],
          where: { id: jid }
        }
      ],
      where: {
        sekolahId: { [Op.eq]: sekolahId }
      }
    });
  }

  // -----------------------------------------------------------------------
  // Ruang search
  // -----------------------------------------------------------------------

  async searchRuangs({ search, sekolahId, limit }) {
    const safeSearch = String(search || '');
    return this.Peserta.findAll({
      where: {
        [Op.or]: [
          { ruang: { [Op.substring]: safeSearch } }
        ],
        sekolahId: { [Op.eq]: sekolahId }
      },
      attributes: [
        ['ruang', 'id'],
        ['ruang', 'text']
      ],
      group: 'ruang',
      order: [['ruang', 'asc']],
      limit
    });
  }

  // -----------------------------------------------------------------------
  // SoalKategori search
  // -----------------------------------------------------------------------

  async searchSoalKategori({ search, sekolahId, limit }) {
    const safeSearch = String(search || '');
    return this.SoalKategori.findAll({
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { desc: { [Op.substring]: safeSearch } }
        ],
        sekolahId: { [Op.eq]: sekolahId }
      },
      attributes: [
        'id',
        [
          literal(
            "CASE WHEN `desc` IS NULL OR `desc` = '' THEN `name` ELSE concat(`name`, ' (', `desc`, ')') END"
          ),
          'name'
        ]
      ],
      order: [['name', 'asc']],
      limit
    });
  }

  // -----------------------------------------------------------------------
  // Mapel search
  // -----------------------------------------------------------------------

  async searchMapels({ search, sekolahId, limit }) {
    const safeSearch = String(search || '');
    return this.Mapel.findAll({
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { desc: { [Op.substring]: safeSearch } }
        ],
        sekolahId: { [Op.eq]: sekolahId }
      },
      attributes: [
        'id',
        ['name', 'text']
      ],
      order: [['name', 'asc']],
      limit
    });
  }

  // -----------------------------------------------------------------------
  // Penilai (User) search
  // -----------------------------------------------------------------------

  async searchPenilais({ search, sekolahId, limit }) {
    const safeSearch = String(search || '');
    const escapedSearch = safeSearch.replace(/[%_\\']/g, c => '\\' + c);
    return this.User.findAll({
      subQuery: false,
      where: {
        [Op.and]: [
          literal(`(\`users\`.\`name\` LIKE '%${escapedSearch}%' OR \`users\`.\`email\` LIKE '%${escapedSearch}%' OR \`mapels\`.\`name\` LIKE '%${escapedSearch}%' OR \`mapels\`.\`desc\` LIKE '%${escapedSearch}%')`),
          { role: 'PENILAI' },
          { sekolahId: { [Op.eq]: sekolahId } }
        ]
      },
      attributes: [
        'id',
        ['name', 'text']
      ],
      include: [
        { model: this.Mapel, attributes: [] }
      ],
      group: ['users.id'],
      order: [['name', 'asc']],
      limit
    });
  }
}

module.exports = SearchRepository;
module.exports.soalTextAttributes = soalTextAttributes;
module.exports.soalSearchOr = soalSearchOr;
