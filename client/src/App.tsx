import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/misc';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { PageLoader } from '@/components/common/PageLoader';
import { ScrollToTop } from '@/components/common/ScrollToTop';
import { refreshSession } from '@/services/api';
import { useAuth } from '@/store/auth';
import PublicLayout from '@/layouts/PublicLayout';
import DashboardLayout from '@/layouts/DashboardLayout';
import AdminLayout from '@/layouts/AdminLayout';

// Public
const HomePage = lazy(() => import('@/pages/public/HomePage'));
const CataloguePage = lazy(() => import('@/pages/public/CataloguePage'));
const DivisionPage = lazy(() => import('@/pages/public/DivisionPage'));
const ProductDetailPage = lazy(() => import('@/pages/public/ProductDetailPage'));
const GalleryPage = lazy(() => import('@/pages/public/GalleryPage'));
const CartPage = lazy(() => import('@/pages/public/CartPage'));
const CheckoutPage = lazy(() => import('@/pages/public/CheckoutPage'));
const CheckoutResultPage = lazy(() => import('@/pages/public/CheckoutResultPage'));
const NotFoundPage = lazy(() => import('@/pages/public/NotFoundPage'));
// Auth
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'));
const RegisterPage = lazy(() => import('@/pages/auth/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('@/pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/pages/auth/ResetPasswordPage'));
// Designer
const DesignerPage = lazy(() => import('@/pages/designer/DesignerPage'));
// Customer dashboard
const DashboardOverview = lazy(() => import('@/pages/dashboard/OverviewPage'));
const MyOrdersPage = lazy(() => import('@/pages/dashboard/OrdersPage'));
const MyOrderDetailPage = lazy(() => import('@/pages/dashboard/OrderDetailPage'));
const MyProofsPage = lazy(() => import('@/pages/dashboard/ProofsPage'));
const ProofDetailPage = lazy(() => import('@/pages/dashboard/ProofDetailPage'));
const MyDesignsPage = lazy(() => import('@/pages/dashboard/DesignsPage'));
const MyInvoicesPage = lazy(() => import('@/pages/dashboard/InvoicesPage'));
const NotificationsPage = lazy(() => import('@/pages/dashboard/NotificationsPage'));
const ProfilePage = lazy(() => import('@/pages/dashboard/ProfilePage'));
const SettingsPage = lazy(() => import('@/pages/dashboard/SettingsPage'));
// Admin
const AdminOverview = lazy(() => import('@/pages/admin/OverviewPage'));
const AdminOrders = lazy(() => import('@/pages/admin/OrdersPage'));
const AdminOrderDetail = lazy(() => import('@/pages/admin/OrderDetailPage'));
const AdminProduction = lazy(() => import('@/pages/admin/ProductionPage'));
const AdminCustomers = lazy(() => import('@/pages/admin/CustomersPage'));
const AdminProducts = lazy(() => import('@/pages/admin/ProductsPage'));
const AdminProductEdit = lazy(() => import('@/pages/admin/ProductEditPage'));
const AdminTemplates = lazy(() => import('@/pages/admin/TemplatesPage'));
const AdminProofs = lazy(() => import('@/pages/admin/ProofsPage'));
const AdminReports = lazy(() => import('@/pages/admin/ReportsPage'));
const AdminSettings = lazy(() => import('@/pages/admin/SettingsPage'));

// Warm the public route chunks once the browser is idle so first navigations are instant.
const publicChunks = [
  () => import('@/pages/public/CataloguePage'),
  () => import('@/pages/public/DivisionPage'),
  () => import('@/pages/public/ProductDetailPage'),
  () => import('@/pages/public/GalleryPage'),
  () => import('@/pages/public/CartPage'),
  () => import('@/pages/public/CheckoutPage'),
  () => import('@/pages/public/CheckoutResultPage'),
  () => import('@/pages/auth/LoginPage'),
  () => import('@/pages/auth/RegisterPage'),
];
function PrefetchRoutes() {
  useEffect(() => {
    const run = () => publicChunks.forEach((load) => void load().catch(() => undefined));
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(run);
    else setTimeout(run, 1500);
  }, []);
  return null;
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 20_000 } },
});

function SessionBootstrap() {
  useEffect(() => {
    // Restore the session from the httpOnly refresh cookie once on load.
    refreshSession().finally(() => useAuth.getState().markReady());
  }, []);
  return null;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <SessionBootstrap />
          <PrefetchRoutes />
          <ScrollToTop />
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route element={<PublicLayout />}>
                <Route index element={<HomePage />} />
                <Route path="products" element={<CataloguePage />} />
                <Route path="products/:categorySlug" element={<DivisionPage />} />
                <Route path="p/:productSlug" element={<ProductDetailPage />} />
                <Route path="gallery" element={<GalleryPage />} />
                <Route path="cart" element={<CartPage />} />
                <Route path="checkout" element={<ProtectedRoute><CheckoutPage /></ProtectedRoute>} />
                <Route path="checkout/result" element={<ProtectedRoute><CheckoutResultPage /></ProtectedRoute>} />
                <Route path="login" element={<LoginPage />} />
                <Route path="register" element={<RegisterPage />} />
                <Route path="forgot-password" element={<ForgotPasswordPage />} />
                <Route path="reset-password" element={<ResetPasswordPage />} />
              </Route>

              <Route path="designer/:productSlug" element={<ProtectedRoute><DesignerPage /></ProtectedRoute>} />

              <Route path="dashboard" element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
                <Route index element={<DashboardOverview />} />
                <Route path="orders" element={<MyOrdersPage />} />
                <Route path="orders/:orderId" element={<MyOrderDetailPage />} />
                <Route path="proofs" element={<MyProofsPage />} />
                <Route path="proofs/:proofId" element={<ProofDetailPage />} />
                <Route path="designs" element={<MyDesignsPage />} />
                <Route path="invoices" element={<MyInvoicesPage />} />
                <Route path="notifications" element={<NotificationsPage />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="settings" element={<SettingsPage />} />
              </Route>

              <Route path="admin" element={<ProtectedRoute role="admin"><AdminLayout /></ProtectedRoute>}>
                <Route index element={<AdminOverview />} />
                <Route path="orders" element={<AdminOrders />} />
                <Route path="orders/:orderId" element={<AdminOrderDetail />} />
                <Route path="production" element={<AdminProduction />} />
                <Route path="customers" element={<AdminCustomers />} />
                <Route path="products" element={<AdminProducts />} />
                <Route path="products/:productId" element={<AdminProductEdit />} />
                <Route path="templates" element={<AdminTemplates />} />
                <Route path="proofs" element={<AdminProofs />} />
                <Route path="proofs/:proofId" element={<ProofDetailPage />} />
                <Route path="reports" element={<AdminReports />} />
                <Route path="settings" element={<AdminSettings />} />
              </Route>

              <Route element={<PublicLayout />}>
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
          <Toaster position="top-center" richColors closeButton />
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
