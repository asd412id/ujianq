module.exports.getPagination = (page, size) => {
  const maxPageSize = Number(process.env.MAX_PAGE_SIZE || 100);
  const parsedSize = Number(size);
  const baseLimit = Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : 10;
  const limit = Number.isFinite(maxPageSize) && maxPageSize > 0 ? Math.min(baseLimit, maxPageSize) : baseLimit;
  const parsedPage = Number(page);
  const safePage = Number.isFinite(parsedPage) && parsedPage >= 0 ? parsedPage : 0;
  const offset = safePage * limit;

  return { limit, offset };
};

module.exports.getPagingData = (data, page, limit) => {
  const { count: totalItems, rows: datas } = data;
  const parsedPage = Number(page);
  const currentPage = Number.isFinite(parsedPage) && parsedPage >= 0 ? parsedPage : 0;
  const parsedLimit = Number(limit);
  const safeLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 10;
  const total = Array.isArray(totalItems) ? totalItems.length : totalItems;
  const totalPages = Math.ceil(total / safeLimit);

  return { totalItems: total, datas, totalPages, currentPage };
};