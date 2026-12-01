import { BrowserRouter, Route, Routes } from 'react-router-dom'

import AppShell from '../components/AppShell.jsx'
import CustomersPage from '../pages/CustomersPage.jsx'
import DashboardPage from '../pages/DashboardPage.jsx'
import InstallationDetailPage from '../pages/InstallationDetailPage.jsx'
import InstallationsPage from '../pages/InstallationsPage.jsx'
import InventoryPage from '../pages/InventoryPage.jsx'
import InvoiceDetailPage from '../pages/InvoiceDetailPage.jsx'
import InvoicesPage from '../pages/InvoicesPage.jsx'
import LoginPage from '../pages/LoginPage.jsx'
import NotFoundPage from '../pages/NotFoundPage.jsx'
import QuotationDetailPage from '../pages/QuotationDetailPage.jsx'
import QuotationNewPage from '../pages/QuotationNewPage.jsx'
import QuotationsPage from '../pages/QuotationsPage.jsx'
import WarrantiesPage from '../pages/WarrantiesPage.jsx'
import { AuthProvider } from './AuthContext.jsx'
import ProtectedRoute from './ProtectedRoute.jsx'

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<LoginPage />} path="/login" />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route element={<InventoryPage />} path="inventory" />
          <Route element={<CustomersPage />} path="customers" />
          <Route element={<QuotationsPage />} path="quotations" />
          <Route element={<QuotationNewPage />} path="quotations/new" />
          <Route element={<QuotationDetailPage />} path="quotations/:id" />
          <Route element={<InstallationsPage />} path="installations" />
          <Route element={<InstallationDetailPage />} path="installations/:id" />
          <Route element={<InvoicesPage />} path="invoices" />
          <Route element={<InvoiceDetailPage />} path="invoices/:id" />
          <Route element={<WarrantiesPage />} path="warranties" />
          <Route element={<NotFoundPage />} path="*" />
        </Route>
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  )
}
