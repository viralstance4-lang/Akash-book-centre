import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getAllBooks } from "../../api/books.api";
import { addToCart, getCart } from "../../api/cart.api";
import { getCategories, type Category } from "../../api/categories.api";
import ProductListingGrid from "../../components/ui/ProductListingGrid";
import SubcategorySidebar from "../../components/ui/SubcategorySidebar";
import { getErrorMessage, useToast, ToastViewport } from "../../components/ui/Toast";
import { useAuthStore } from "../../store/auth.store";
import type { Book } from "../../types";

export default function CategoryPage() {
  const { slug } = useParams<{ slug: string }>();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const queryClient     = useQueryClient();
  const navigate        = useNavigate();
  const { toast, showToast } = useToast();

  const [searchParams] = useSearchParams();

  const { data: catsData, isLoading: catsLoading } = useQuery({
    queryKey: ["categories"],
    queryFn:  getCategories,
  });

  const { data: cartData } = useQuery({
    queryKey: ["cart"],
    queryFn:  getCart,
    enabled:  isAuthenticated,
  });

  const addToCartMutation = useMutation({
    mutationFn: ({ bookId, quantity }: { bookId: string; quantity: number }) =>
      addToCart(bookId, quantity),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["cart"] }),
    onError:   (e) => showToast(false, getErrorMessage(e, "Couldn't add to cart. Please try again.")),
  });

  const categories: Category[] = catsData?.data ?? [];
  const category = categories.find((c) => c.slug === slug);
  const subcategories = category?.subcategories.filter((s) => s.isActive) ?? [];
  const cartBookIds   = new Map(cartData?.data?.items.map((i) => [i.bookId, i.quantity]) ?? []);
  const addingBookId  = addToCartMutation.isPending ? (addToCartMutation.variables?.bookId ?? null) : null;

  // The chosen subcategory lives in the URL, so Back from a book returns to it.
  const requestedSub    = searchParams.get("sub");
  const selectedSub     = subcategories.find((s) => s.slug === requestedSub) ?? subcategories[0];
  const selectedSubSlug = selectedSub?.slug ?? null;

  const { data: booksData, isLoading: booksLoading } = useQuery({
    queryKey: ["books-subcategory", selectedSubSlug],
    queryFn:  () => getAllBooks({ subcategory: selectedSubSlug! }),
    enabled:  !!selectedSubSlug,
    staleTime: 2 * 60 * 1000,
  });

  const { data: catBooksData, isLoading: catBooksLoading } = useQuery({
    queryKey: ["books-category", slug],
    queryFn:  () => getAllBooks({ category: slug }),
    enabled:  !!slug && subcategories.length === 0 && !catsLoading,
    staleTime: 2 * 60 * 1000,
  });

  const books: Book[] = selectedSubSlug
    ? (booksData?.data?.books ?? [])
    : (catBooksData?.data?.books ?? []);

  const isLoadingBooks = selectedSubSlug ? booksLoading : catBooksLoading;

  const handleAddToCart = (book: Book) => {
    if (!isAuthenticated) { navigate("/login"); return; }
    addToCartMutation.mutate({ bookId: book.id, quantity: 1 });
  };

  const outerClass = "-mx-4 -my-5 sm:-mx-6 sm:-my-6 lg:-mx-8 lg:-my-8 flex min-h-screen";

  // ── Loading ───────────────────────────────────────────────────────────────────
  if (catsLoading) {
    return (
      <div className={outerClass}>
        {/* Subcategory sidebar skeleton */}
        <aside className="w-[80px] sm:w-[104px] shrink-0 border-r border-gray-100 bg-white">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="flex flex-col items-center gap-1.5 px-2 py-3">
              <div className="h-11 w-11 animate-pulse rounded-xl bg-black/8" />
              <div className="h-2 w-10 animate-pulse rounded bg-black/8" />
            </div>
          ))}
        </aside>
        <div className="flex-1 px-3 pt-4">
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="aspect-[3/4] animate-pulse rounded-2xl bg-black/8" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ── Not found ─────────────────────────────────────────────────────────────────
  if (!category) {
    return (
      <div className={outerClass}>
        <div className="flex-1 flex items-center justify-center py-20">
          <div className="text-center px-4">
            <p className="font-serif text-2xl text-text-primary">Category not found</p>
            <Link to="/" className="mt-4 inline-flex items-center gap-2 text-sm text-text-muted hover:text-text-primary">
              <ArrowLeft size={14} /> Back to home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ── No subcategories ─────────────────────────────────────────────────────────
  if (subcategories.length === 0) {
    return (
      <div className={outerClass}>
        <div className="flex-1 min-w-0 px-4 py-6 space-y-4">
          <nav className="flex items-center gap-2 text-xs text-text-muted">
            <Link to="/" className="hover:text-text-primary">Home</Link>
            <span>/</span>
            <span className="text-text-primary font-medium">{category.name}</span>
          </nav>
          <h1 className="font-serif text-2xl text-text-primary">{category.name}</h1>
          <ProductListingGrid
            key={slug}
            books={books}
            isLoading={catBooksLoading}
            cartBookIds={cartBookIds}
            onAddToCart={handleAddToCart}
            addingBookId={addingBookId}
            emptyTitle="No products found"
            emptyMessage="No books in this category yet."
          />
        </div>
      </div>
    );
  }

  // ── With subcategories (subcategories left, books right) ───────────────────────────────
  return (
    <div className={outerClass}>
      <ToastViewport toast={toast} />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Category name header */}
        <div className="px-3 py-2.5 border-b border-gray-100 bg-white">
          <h1 className="font-serif text-base text-text-primary sm:text-lg leading-tight">{category.name}</h1>
        </div>

        <div className="flex flex-1">
          <SubcategorySidebar subcategories={subcategories} activeSlug={selectedSubSlug} replace
            hrefFor={(sub) => `/category/${slug}?sub=${encodeURIComponent(sub)}`} />

          {/* Product content */}
          <div className="flex-1 min-w-0 px-2 pt-3 pb-20">
            <div className="mb-3">
              <h2 className="font-serif text-sm font-medium text-text-primary leading-tight">
                {selectedSub?.name ?? category.name}
              </h2>
            </div>
            <ProductListingGrid
              key={selectedSubSlug}
              books={books}
              isLoading={isLoadingBooks}
              cartBookIds={cartBookIds}
              onAddToCart={handleAddToCart}
              addingBookId={addingBookId}
              emptyTitle="No products found"
              emptyMessage="No books in this subcategory yet."
              enableSearch={false}
              enableSort={false}
              enablePriceFilter={false}
              columns={2}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
