export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface ParsedPagination {
  enabled: boolean;
  page: number;
  pageSize: number;
}

export function parseOptionalPagination(
  searchParams: URLSearchParams,
  defaultPageSize = 25,
  maxPageSize = 200
): ParsedPagination {
  const rawPage = searchParams.get('page');
  const rawPageSize = searchParams.get('pageSize');

  const parsedPageSize = Number.parseInt(rawPageSize ?? '', 10);
  const pageSize =
    Number.isFinite(parsedPageSize) && parsedPageSize >= 1
      ? Math.min(maxPageSize, parsedPageSize)
      : defaultPageSize;

  if (rawPage === null || rawPage.trim() === '') {
    return { enabled: false, page: 1, pageSize };
  }

  const parsedPage = Number.parseInt(rawPage, 10);
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  return { enabled: true, page, pageSize };
}

export function paginateList<T>(
  items: T[],
  options: ParsedPagination
): { items: T[]; pagination: PaginationMeta } {
  const totalItems = items.length;
  if (!options.enabled) {
    return {
      items,
      pagination: {
        page: 1,
        pageSize: totalItems > 0 ? totalItems : options.pageSize,
        totalItems,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    };
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / options.pageSize));
  const safePage = Math.min(Math.max(1, options.page), totalPages);
  const start = (safePage - 1) * options.pageSize;
  const sliced = items.slice(start, start + options.pageSize);

  return {
    items: sliced,
    pagination: {
      page: safePage,
      pageSize: options.pageSize,
      totalItems,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPrevPage: safePage > 1,
    },
  };
}
