const { Op } = require('sequelize');
const BaseRepository = require('../../repositories/BaseRepository');

// Mock Pagination utils
jest.mock('../../utils/Pagination', () => ({
  getPagination: jest.fn((page, size) => {
    const limit = size || 10;
    const offset = (page || 0) * limit;
    return { limit, offset };
  }),
  getPagingData: jest.fn((data, page, size) => {
    const { count: totalItems, rows: datas } = data;
    const currentPage = page || 0;
    const totalPages = Math.ceil(totalItems / (size || 10));
    return { totalItems, datas, totalPages, currentPage };
  }),
}));

const { getPagination, getPagingData } = require('../../utils/Pagination');

function createMockModel() {
  return {
    findAll: jest.fn(),
    findAndCountAll: jest.fn(),
    findByPk: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    destroy: jest.fn(),
    count: jest.fn(),
    bulkCreate: jest.fn(),
  };
}

describe('BaseRepository', () => {
  let model;
  let repo;

  beforeEach(() => {
    model = createMockModel();
    repo = new BaseRepository(model);
    jest.clearAllMocks();
  });

  describe('constructor', () => {
    it('should store the model reference', () => {
      expect(repo.model).toBe(model);
    });
  });

  describe('findAll', () => {
    it('should delegate to model.findAll with default options', async () => {
      const rows = [{ id: 1 }, { id: 2 }];
      model.findAll.mockResolvedValue(rows);

      const result = await repo.findAll();

      expect(model.findAll).toHaveBeenCalledWith({});
      expect(result).toEqual(rows);
    });

    it('should pass options through', async () => {
      model.findAll.mockResolvedValue([]);
      const opts = { where: { active: true }, order: [['id', 'ASC']] };

      await repo.findAll(opts);

      expect(model.findAll).toHaveBeenCalledWith(opts);
    });
  });

  describe('findAndCountAll', () => {
    it('should delegate to model.findAndCountAll', async () => {
      const data = { count: 2, rows: [{ id: 1 }, { id: 2 }] };
      model.findAndCountAll.mockResolvedValue(data);

      const result = await repo.findAndCountAll({ where: { active: true } });

      expect(model.findAndCountAll).toHaveBeenCalledWith({ where: { active: true } });
      expect(result).toEqual(data);
    });

    it('should use empty options by default', async () => {
      model.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

      await repo.findAndCountAll();

      expect(model.findAndCountAll).toHaveBeenCalledWith({});
    });
  });

  describe('findByPk', () => {
    it('should delegate to model.findByPk', async () => {
      const row = { id: 5, name: 'Test' };
      model.findByPk.mockResolvedValue(row);

      const result = await repo.findByPk(5);

      expect(model.findByPk).toHaveBeenCalledWith(5, {});
      expect(result).toEqual(row);
    });

    it('should pass extra options', async () => {
      model.findByPk.mockResolvedValue(null);
      const opts = { include: ['assoc'] };

      await repo.findByPk(10, opts);

      expect(model.findByPk).toHaveBeenCalledWith(10, opts);
    });
  });

  describe('findOne', () => {
    it('should delegate to model.findOne', async () => {
      const row = { id: 1, name: 'Found' };
      model.findOne.mockResolvedValue(row);

      const result = await repo.findOne({ where: { name: 'Found' } });

      expect(model.findOne).toHaveBeenCalledWith({ where: { name: 'Found' } });
      expect(result).toEqual(row);
    });

    it('should return null when not found', async () => {
      model.findOne.mockResolvedValue(null);

      const result = await repo.findOne({ where: { id: 999 } });

      expect(result).toBeNull();
    });
  });

  describe('create', () => {
    it('should delegate to model.create', async () => {
      const newRow = { id: 1, name: 'New' };
      model.create.mockResolvedValue(newRow);

      const result = await repo.create({ name: 'New' });

      expect(model.create).toHaveBeenCalledWith({ name: 'New' }, {});
      expect(result).toEqual(newRow);
    });

    it('should pass transaction option', async () => {
      const t = { id: 'tx1' };
      model.create.mockResolvedValue({ id: 2 });

      await repo.create({ name: 'X' }, { transaction: t });

      expect(model.create).toHaveBeenCalledWith({ name: 'X' }, { transaction: t });
    });
  });

  describe('update', () => {
    it('should delegate to model.update', async () => {
      model.update.mockResolvedValue([1]);

      const result = await repo.update({ name: 'Updated' }, { where: { id: 1 } });

      expect(model.update).toHaveBeenCalledWith({ name: 'Updated' }, { where: { id: 1 } });
      expect(result).toEqual([1]);
    });
  });

  describe('destroy', () => {
    it('should delegate to model.destroy', async () => {
      model.destroy.mockResolvedValue(1);

      const result = await repo.destroy({ where: { id: 1 } });

      expect(model.destroy).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(result).toBe(1);
    });
  });

  describe('count', () => {
    it('should delegate to model.count', async () => {
      model.count.mockResolvedValue(42);

      const result = await repo.count({ where: { active: true } });

      expect(model.count).toHaveBeenCalledWith({ where: { active: true } });
      expect(result).toBe(42);
    });

    it('should use empty options by default', async () => {
      model.count.mockResolvedValue(0);

      await repo.count();

      expect(model.count).toHaveBeenCalledWith({});
    });
  });

  describe('bulkCreate', () => {
    it('should delegate to model.bulkCreate', async () => {
      const records = [{ name: 'A' }, { name: 'B' }];
      const created = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }];
      model.bulkCreate.mockResolvedValue(created);

      const result = await repo.bulkCreate(records);

      expect(model.bulkCreate).toHaveBeenCalledWith(records, {});
      expect(result).toEqual(created);
    });

    it('should pass options like updateOnDuplicate', async () => {
      model.bulkCreate.mockResolvedValue([]);
      const opts = { updateOnDuplicate: ['name'] };

      await repo.bulkCreate([{ name: 'X' }], opts);

      expect(model.bulkCreate).toHaveBeenCalledWith([{ name: 'X' }], opts);
    });
  });

  describe('findPaginated', () => {
    it('should build search where and call findAndCountAll', async () => {
      const rows = [{ id: 1 }, { id: 2 }];
      model.findAndCountAll.mockResolvedValue({ count: 2, rows });

      const result = await repo.findPaginated({
        page: 0,
        size: 10,
        search: 'math',
        searchField: 'name',
      });

      expect(getPagination).toHaveBeenCalledWith(0, 10);
      expect(model.findAndCountAll).toHaveBeenCalledWith({
        where: { name: { [Op.substring]: 'math' } },
        limit: 10,
        offset: 0,
      });
      expect(getPagingData).toHaveBeenCalledWith({ count: 2, rows }, 0, 10);
      expect(result).toEqual({
        totalItems: 2,
        datas: rows,
        totalPages: 1,
        currentPage: 0,
      });
    });

    it('should skip search when no search/searchField', async () => {
      model.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

      await repo.findPaginated({ page: 1, size: 5 });

      expect(model.findAndCountAll).toHaveBeenCalledWith({
        where: {},
        limit: 5,
        offset: 5,
      });
    });

    it('should merge extra where conditions', async () => {
      model.findAndCountAll.mockResolvedValue({ count: 1, rows: [{ id: 3 }] });

      await repo.findPaginated({
        page: 0,
        size: 10,
        search: 'test',
        searchField: 'title',
        where: { schoolId: 5 },
      });

      expect(model.findAndCountAll).toHaveBeenCalledWith({
        where: { schoolId: 5, title: { [Op.substring]: 'test' } },
        limit: 10,
        offset: 0,
      });
    });

    it('should pass extra sequelize options like include/order', async () => {
      model.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

      await repo.findPaginated({
        page: 0,
        size: 10,
        include: ['Association'],
        order: [['id', 'DESC']],
      });

      expect(model.findAndCountAll).toHaveBeenCalledWith({
        where: {},
        limit: 10,
        offset: 0,
        include: ['Association'],
        order: [['id', 'DESC']],
      });
    });

    it('should handle search with empty string gracefully', async () => {
      model.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });

      await repo.findPaginated({
        page: 0,
        size: 10,
        search: '',
        searchField: 'name',
      });

      // Empty search string is falsy, so no search where
      expect(model.findAndCountAll).toHaveBeenCalledWith({
        where: {},
        limit: 10,
        offset: 0,
      });
    });
  });
});
