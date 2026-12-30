import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { getAllBooks } from "../../api/books.api";
import { getCategories, type Category, type Subcategory } from "../../api/categories.api";
import { addToCart, getCart } from "../../api/cart.api";
import ProductListingGrid from "../../components/ui/ProductListingGrid";
import SubcategorySidebar from "../../components/ui/SubcategorySidebar";
import { getErrorMessage, useToast, ToastViewport } from "../../components/ui/Toast";
import { useAuthStore } from "../../store/auth.store";
import type { Book } from "../../types";

export default function SubcategoryPage() {
  const { slug } = useParams<{ slug: string }>();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const queryClient     = useQueryClient();
  const navigate        = useNavigate();
  const { toast, showToast } = useToast();

  const { data: catsData, isLoading: catsLoading } = useQuery({ queryKey: ["categories"], queryFn: getCategories });
  const categories: Category[] = catsData?.data ?? [];

  let categoryName    = "";
  let subcategory: Subcategory | undefined;
  let parentCategory: Category | undefined;

  for (const cat of categories) {
    const sub = cat.subcategories.find((s) => s.slug === slug);
    if (sub) {
      categoryName    = cat.name;
      subcategory     = sub;
      parentCategory  = cat;
      break;
    }
  }

  const subcategoryName      = subcategory?.name ?? "";
  const siblingSubcategories = parentCategory?.subcategories.filter((s) => s.isActive) ?? [];

  const { data: booksData, isLoading: booksLoading } = useQuery({
    queryKey: ["books-subcategory", slug],
    queryFn:  () => getAllBooks({ subcategory: slug }),
    enabled:  !!slug,
  });

  const { data: cartData } = useQuery({
    queryKey: ["cart"],
    queryFn:  getCart,
    enabled:  isAuthenticated,
  });

  const addToCartMutation = useMutation({
    mutationFn: ({ bookId, quantity }: { bookId: string; quantity: number }) => addToCart(bookId, quantity),
    onSuccess:  () => void queryClient.invalidateQueries({ queryKey: ["cart"] }),
    onError:    (e) => showToast(false, getErrorMessage(e, "Couldn't add to cart. Please try again.")),
  });

  const books: Book[]  = booksData?.data?.books ?? [];
  const cartBookIds    = new Map(cartData?.data?.items.map((i) => [i.bookId, i.quantity]) ?? []);
  const addingBookId   = addToCartMutation.isPending ? (addToCartMutation.variables?.bookId ?? null) : null;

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
  if (!subcategory) {
    return (
      <div className={outerClass}>
        <div className="flex-1 flex items-center justify-center py-20">
          <div className="text-center px-4">
            <p className="font-serif text-2xl text-text-primary">Subcategory not found</p>
            <Link to="/" className="mt-4 inline-flex items-center gap-2 text-sm text-text-muted hover:text-text-primary">
              <ArrowLeft size={14} /> Back to home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ── Same layout as CategoryPage: subcategories left, books right ─────────────
  return (
    <div className={outerClass}>
      <ToastViewport toast={toast} />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Parent category name header */}
        <div className="px-3 py-2.5 border-b border-gray-100 bg-white">
          <h1 className="font-serif text-base text-text-primary sm:text-lg leading-tight">{categoryName}</h1>
        </div>

        <div className="flex flex-1">
          {/* Subcategory sidebar — sibling subcategories, current one highlighted */}
          {siblingSubcategories.length > 0 && (
            <SubcategorySidebar subcategories={siblingSubcategories} activeSlug={slug} hrefFor={(sub) => `/subcategory/${sub}`} />
          )}

          {/* Product content */}
          <div className="flex-1 min-w-0 px-2 pt-3 pb-20">
            <div className="mb-3">
              <h2 className="font-serif text-sm font-medium text-text-primary leading-tight">
                {subcategoryName}
              </h2>
            </div>
            <ProductListingGrid
              key={slug}
              books={books}
              isLoading={booksLoading}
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
