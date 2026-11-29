import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '@/components/common/PageHeader';
import { RegistrationMark, Ruler } from './Decor';
import { useNavDivisions } from './useNavDivisions';

export function SiteFooter() {
  const divisions = useNavDivisions();
  const year = new Date().getFullYear();
  return (
    <footer className="grid-paper-dark relative mt-24 overflow-hidden bg-ink text-paper">
      <Ruler dark className="opacity-60" />
      <div className="container grid gap-10 py-14 md:grid-cols-[1.3fr_1fr_1fr_1fr]">
        <div>
          <Logo light />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-paper/65">
            A web-to-print studio for clubs, makers and event teams. Configure online, design or upload, approve a proof, and we produce.
          </p>
          <div className="mt-6 flex items-center gap-3 font-mono text-[10.5px] uppercase tracking-[0.16em] text-paper/45">
            <RegistrationMark size={18} className="text-copper" />
            300 dpi · 2 mm bleed · proof-approved
          </div>
        </div>
        <FooterCol title="Divisions">
          {divisions.map((d) => (
            <FooterLink key={d.slug} to={`/products/${d.slug}`}>
              {d.name}
            </FooterLink>
          ))}
        </FooterCol>
        <FooterCol title="Studio">
          <FooterLink to="/products">Catalogue</FooterLink>
          <FooterLink to="/gallery">Gallery</FooterLink>
          <FooterLink to="/#how-it-works">How it works</FooterLink>
          <FooterLink to="/cart">Cart</FooterLink>
        </FooterCol>
        <FooterCol title="Account">
          <FooterLink to="/dashboard">Dashboard</FooterLink>
          <FooterLink to="/dashboard/orders">Orders</FooterLink>
          <FooterLink to="/dashboard/proofs">Proofs</FooterLink>
          <FooterLink to="/dashboard/invoices">Invoices</FooterLink>
        </FooterCol>
      </div>
      <div className="border-t border-paper/10">
        <div className="container flex flex-col gap-2 py-5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-paper/45 sm:flex-row sm:items-center sm:justify-between">
          <span>© {year} Digital Heroes Print Studio</span>
          <span>Prices shown include GST · Secure payments by Stripe</span>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-4 font-mono text-[10.5px] uppercase tracking-[0.18em] text-copper-500">{title}</div>
      <ul className="space-y-2.5">{children}</ul>
    </div>
  );
}

function FooterLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <li>
      <Link to={to} className="text-sm text-paper/75 transition-colors hover:text-paper">
        {children}
      </Link>
    </li>
  );
}
