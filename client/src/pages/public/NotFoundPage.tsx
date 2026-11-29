import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CropFrame, RegistrationMark, SpecLabel } from '@/components/site/Decor';
import { useDocumentTitle } from '@/components/site/useDocumentTitle';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <section className="grid-paper">
      <div className="container flex min-h-[62vh] flex-col items-center justify-center py-20 text-center">
        <CropFrame className="px-10 py-8">
          <div className="flex items-center justify-center gap-3 text-copper">
            <RegistrationMark size={22} className="text-copper" />
            <SpecLabel k="Error" v="404 · off the sheet" />
            <RegistrationMark size={22} className="text-copper" />
          </div>
          <h1 className="mt-5 font-display text-5xl font-bold text-ink sm:text-6xl">Misregistered.</h1>
          <p className="mx-auto mt-4 max-w-md text-ink-600">This page fell outside the trim line. It may have moved, or the link was mistyped.</p>
        </CropFrame>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg">
            <Link to="/products">Browse products</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/">
              <ArrowLeft /> Back home
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
