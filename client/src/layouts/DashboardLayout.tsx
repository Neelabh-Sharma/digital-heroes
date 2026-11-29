import { useQuery } from '@tanstack/react-query';
import { Bell, FileCheck2, LayoutDashboard, Package, Palette, Receipt, Settings, User } from 'lucide-react';
import { AppShell, type NavGroup, type NavItem } from '@/components/dashboard/AppShell';
import { fetchPage, qk } from '@/components/dashboard/lib';
import type { Proof } from '@/types/api';

/** Customer dashboard shell (/dashboard/*). */
export default function DashboardLayout() {
  // Proofs waiting on the customer drive a sidebar badge - the most important call to action.
  const awaiting = useQuery({
    queryKey: [...qk.proofs, 'awaiting-count'],
    queryFn: () => fetchPage<Proof>('/proofs', { status: 'awaiting_customer', limit: 1 }),
    refetchInterval: 60_000,
  });
  const proofBadge = awaiting.data?.meta.total ?? 0;

  const overview: NavItem = { to: '/dashboard', label: 'Overview', icon: <LayoutDashboard />, end: true };
  const orders: NavItem = { to: '/dashboard/orders', label: 'Orders', icon: <Package /> };
  const proofs: NavItem = { to: '/dashboard/proofs', label: 'Proofs', icon: <FileCheck2 />, badge: proofBadge };
  const designs: NavItem = { to: '/dashboard/designs', label: 'Designs', icon: <Palette /> };
  const invoices: NavItem = { to: '/dashboard/invoices', label: 'Invoices', icon: <Receipt /> };

  const groups: NavGroup[] = [
    { items: [overview, orders, proofs, designs, invoices] },
    {
      label: 'Account',
      items: [
        { to: '/dashboard/notifications', label: 'Notifications', icon: <Bell /> },
        { to: '/dashboard/profile', label: 'Profile', icon: <User /> },
        { to: '/dashboard/settings', label: 'Settings', icon: <Settings /> },
      ],
    },
  ];

  return <AppShell variant="customer" sectionLabel="Customer dashboard" groups={groups} bottomNav={[{ ...overview, label: 'Home' }, orders, proofs, designs, invoices]} />;
}
