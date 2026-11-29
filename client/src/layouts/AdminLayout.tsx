import { useQuery } from '@tanstack/react-query';
import { BarChart3, Boxes, Factory, FileCheck2, LayoutDashboard, LayoutTemplate, Package, Settings, Users } from 'lucide-react';
import { AppShell, type NavGroup } from '@/components/dashboard/AppShell';
import { qk } from '@/components/dashboard/lib';
import { get } from '@/services/api';
import type { AdminOverview } from '@/types/api';

/** Admin console shell (/admin/*) - dark ink sidebar, same brand. */
export default function AdminLayout() {
  const overview = useQuery({
    queryKey: [...qk.admin, 'overview'],
    queryFn: () => get<AdminOverview>('/admin/overview'),
    refetchInterval: 60_000,
  });
  const o = overview.data;

  const groups: NavGroup[] = [
    {
      label: 'Operations',
      items: [
        { to: '/admin', label: 'Overview', icon: <LayoutDashboard />, end: true },
        { to: '/admin/orders', label: 'Orders', icon: <Package /> },
        { to: '/admin/production', label: 'Production', icon: <Factory />, badge: o?.readyForProduction },
        { to: '/admin/proofs', label: 'Proofs', icon: <FileCheck2 />, badge: o?.awaitingProof },
        { to: '/admin/customers', label: 'Customers', icon: <Users /> },
      ],
    },
    {
      label: 'Catalogue',
      items: [
        { to: '/admin/products', label: 'Products & pricing', icon: <Boxes /> },
        { to: '/admin/templates', label: 'Templates', icon: <LayoutTemplate /> },
      ],
    },
    {
      label: 'Business',
      items: [
        { to: '/admin/reports', label: 'Reports', icon: <BarChart3 /> },
        { to: '/admin/settings', label: 'Settings', icon: <Settings /> },
      ],
    },
  ];

  return <AppShell variant="admin" sectionLabel="Admin console" groups={groups} />;
}
