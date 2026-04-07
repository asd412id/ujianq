const BaseRepository = require('./BaseRepository');
const { Op, literal } = require('sequelize');

class SearchRepository extends BaseRepository {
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
}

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
function soalSearchOr(safeSearch, MapelModel) {
  return [
    { name: { [Op.substring]: safeSearch } },
    { desc: { [Op.substring]: safeSearch } },
    { '$mapel.name$': { [Op.substring]: safeSearch } },
    { '$mapel.desc$': { [Op.substring]: safeSearch } }
  ];
}

module.exports = SearchRepository;
module.exports.soalTextAttributes = soalTextAttributes;
module.exports.soalSearchOr = soalSearchOr;
