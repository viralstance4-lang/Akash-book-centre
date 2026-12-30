import api from "./axios";
import type { ApiSuccessResponse, Book, PaginatedBooks } from "../types";

type GetBooksParams = {
  q?: string;
  category?: string;
  categoryId?: string;
  subcategory?: string;
  subcategoryId?: string;
  author?: string;
  minPrice?: number;
  maxPrice?: number;
  maxStock?: number;
  page?: number;
  limit?: number;
};

type UpdateStockType = "absolute" | "delta";

export const getBooks = async (params?: GetBooksParams) => {
  const response = await api.get<ApiSuccessResponse<PaginatedBooks>>("/books", {
    params,
  });

  return response.data;
};

// Fetches every matching book by walking all pages. Use this wherever a page
// needs the whole (filtered) catalogue — a single fixed `limit` silently drops
// the oldest books once the catalogue grows past it.
const ALL_BOOKS_PAGE_SIZE = 100;
export const getAllBooks = async (params?: Omit<GetBooksParams, "page" | "limit">) => {
  const first = await getBooks({ ...params, page: 1, limit: ALL_BOOKS_PAGE_SIZE });
  const { totalPages } = first.data;
  if (totalPages <= 1) return first;

  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, i) =>
      getBooks({ ...params, page: i + 2, limit: ALL_BOOKS_PAGE_SIZE })),
  );
  // Dedupe by id: a book added mid-walk shifts later pages by one row.
  const seen  = new Set<string>();
  const books = [first, ...rest].flatMap((r) => r.data.books).filter((b) => !seen.has(b.id) && !!seen.add(b.id));
  return { ...first, data: { ...first.data, books, page: 1, limit: books.length, totalPages: 1 } };
};

/** Ids of every book matching a search, best match first. */
export const searchBookIds = async (q: string) => {
  const response = await api.get<ApiSuccessResponse<{ ids: string[] }>>("/books/search", { params: { q: q.slice(0, 200) } });

  return response.data.data.ids;
};

export const getBook = async (id: string) => {
  const response = await api.get<ApiSuccessResponse<Book>>(`/books/${id}`);

  return response.data;
};

export const createBook = async (formData: FormData) => {
  const response = await api.post<ApiSuccessResponse<Book>>("/books", formData);

  return response.data;
};

export const updateBook = async (id: string, formData: FormData) => {
  const response = await api.patch<ApiSuccessResponse<Book>>(`/books/${id}`, formData);

  return response.data;
};

export const deleteBook = async (id: string) => {
  const response = await api.delete(`/books/${id}`);

  return response.data;
};

export const updateStock = async (
  id: string,
  quantity: number,
  type: UpdateStockType,
) => {
  const response = await api.patch<ApiSuccessResponse<Book>>(`/books/${id}/stock`, {
    quantity,
    type,
  });

  return response.data;
};

export const addBookImages = async (bookId: string, files: File[]) => {
  const fd = new FormData();
  files.forEach((f) => fd.append("images", f));
  const response = await api.post(`/books/${bookId}/images`, fd);
  return response.data;
};

export const deleteBookImage = async (bookId: string, imageId: string) => {
  const response = await api.delete(`/books/${bookId}/images/${imageId}`);
  return response.data;
};

export const reorderBookImages = async (bookId: string, images: { id: string; order: number }[]) => {
  const response = await api.patch(`/books/${bookId}/images/reorder`, { images });
  return response.data;
};
