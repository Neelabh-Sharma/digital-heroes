import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CropFrame, RegistrationMark, SpecLabel } from '@/components/site/Decor';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';
import { useNavDivisions } from '@/components/site/useNavDivisions';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  const { pathname } = useLocation();
  const divisions = useNavDivisions();
  return (
    <section className="grid-paper">
      <div className="container flex min-h-[62vh] flex-col items-center justify-center py-16 text-center sm:py-20">
        <CropFrame className="w-full max-w-xl px-5 py-8 sm:px-10">
          <div className="flex items-center justify-center gap-3 text-copper">
            <RegistrationMark size={20} className="text-copper" />
            <SpecLabel k="Error" v="404 · off the sheet" />
            <RegistrationMark size={20} className="text-copper" />
          </div>
          <h1 className="mt-5 font-display text-4xl font-bold text-ink sm:text-6xl">Misregistered.</h1>
          <p className="mx-auto mt-4 max-w-md text-ink-600">
            We couldn’t find <code className="break-all rounded bg-paper-200 px-1.5 py-0.5 font-mono text-[13px] text-ink">{pathname}</code>. It may have moved, or the link was
            mistyped.
          </p>
        </CropFrame>
        <div className="mt-10 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
          <Button asChild size="lg">
            <Link to="/products">
              Browse products <ArrowRight />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/">
              <ArrowLeft /> Back home
            </Link>
          </Button>
        </div>
        <nav aria-label="Popular divisions" className="mt-10 w-full max-w-2xl">
          <div className="eyebrow mb-3">Or jump to a division</div>
          <ul className="flex flex-wrap justify-center gap-2">
            {divisions.map((d) => (
              <li key={d.slug}>
                <Link
                  to={`/products/${d.slug}`}
                  className="inline-flex h-10 items-center rounded-full border border-ink/15 bg-card px-4 text-sm font-medium text-ink-700 transition hover:border-ink/40 hover:text-ink"
                >
                  {d.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </section>
  );
}
