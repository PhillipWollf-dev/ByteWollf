import { PageSkeleton } from "@/components/layout/skeletons";

/**
 * Shared `loading.tsx` for every signed-in page.
 *
 * Each route folder re-exports this from its own `loading.tsx`. That matters:
 * on a client navigation (say Accounts → Reports) only the part *below* the
 * shared `(app)` layout re-renders, so a loading boundary must live in the
 * page's own folder for the skeleton to appear the instant you click.
 */
export default function PageLoading() {
  return <PageSkeleton />;
}
