import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useLayoutEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router';

import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';

import { AppSidebar } from './components/AppSidebar';
import { Login } from './components/Auth/Login';
import { Register } from './components/Auth/Register';
import { CategoryPage } from './components/Catalog/Categories/CategoryPage';
import { ListCategories } from './components/Catalog/Categories/ListCategories';
import { ItemPage } from './components/Catalog/Items/ItemPage';
import { ListItems } from './components/Catalog/Items/ListItems';
import { ListMeasures } from './components/Catalog/Measures/ListMeasures';
import { MeasurePage } from './components/Catalog/Measures/MeasurePage';
import { FormContract } from './components/Contracts/FormContract';
import { ListContracts } from './components/Contracts/ListContracts';
import { Dashboard } from './components/Dashboard';
import { BankAccountPage } from './components/Financial/BankAccounts/BankAccountPage';
import { ListBankAccounts } from './components/Financial/BankAccounts/ListBankAccounts';
import { ListCashBook } from './components/Financial/CashBook/ListCashBook';
import { CashFlowView } from './components/Financial/CashFlow/CashFlowView';
import { CompanyCardPage } from './components/Financial/CompanyCards/CompanyCardPage';
import { CompanyCardsPage } from './components/Financial/CompanyCards/CompanyCardsPage';
import { IncomeStatementView } from './components/Financial/IncomeStatement/IncomeStatementView';
import { PayableList } from './components/Financial/Payables/PayableList';
import { PayablePage } from './components/Financial/Payables/PayablePage';
import { ReplicatePayablePage } from './components/Financial/Payables/ReplicatePayablePage';
import { ListPaymentMethods } from './components/Financial/PaymentMethods/ListPaymentMethods';
import { PaymentMethodPage } from './components/Financial/PaymentMethods/PaymentMethodPage';
import { ListPlanAccounts } from './components/Financial/PlanAccounts/ListPlanAccounts';
import { PlanAccountPage } from './components/Financial/PlanAccounts/PlanAccountPage';
import { ReceivableList } from './components/Financial/Receivables/ReceivableList';
import { ReceivablePage } from './components/Financial/Receivables/ReceivablePage';
import { ReplicateReceivablePage } from './components/Financial/Receivables/ReplicateReceivablePage';
import { FormInbound } from './components/Inbound/FormInbound';
import { FormInboundLinks } from './components/Inbound/FormInboundLinks';
import { ListInbounds } from './components/Inbound/ListInbounds';
import { CfopRulePage } from './components/Inbound/Setup/CfopRulePage';
import { InboundSetupPage } from './components/Inbound/Setup/InboundSetupPage';
import { NaturePage } from './components/Inbound/Setup/NaturePage';
import { Navbar } from './components/Navbar';
import { ListNfse } from './components/Nfse/ListNfse';
import { ListPersons } from './components/Persons/ListPersons';
import { PersonPage } from './components/Persons/PersonPage';
import { FormServiceOrder } from './components/ServiceOrders/FormServiceOrder';
import { ListServiceOrders } from './components/ServiceOrders/ListServiceOrders';
import { SettingsPage } from './components/Settings/SettingsPage';
import { ListStock } from './components/Stock/ListStock';
import { setUnauthorizedHandler } from './services/apiClient';
import { authStorage } from './utils/auth';

const rotasPorHash: Record<string, string> = {
  '#dashboard': '/dashboard',
  '#persons': '/persons',
  '#categories': '/categories',
  '#items': '/items',
  '#measures': '/measures',
  '#receivables': '/receivables',
  '#payables': '/payables',
  '#plan-accounts': '/plan-accounts',
  '#payment-methods': '/payment-methods',
  '#cash-book': '/cash-book',
  '#bank-accounts': '/bank-accounts',
  '#company-cards': '/company-cards',
  '#cash-flow': '/cash-flow',
  '#income-statement': '/income-statement',
  '#inbound': '/inbound',
  '#inbound-setup': '/inbound/setup',
  '#settings': '/settings',
  '#service-orders': '/service-orders',
  '#nfse': '/nfse',
  '#contracts': '/contracts',
  '#stock': '/stock',
};

function destinoDoHash(hash: string, autenticado: boolean) {
  if (!hash) return null;
  if (!autenticado) return hash === '#register' ? '/register' : '/login';
  return rotasPorHash[hash] ?? '/dashboard';
}

function Raiz() {
  const { pathname, search, hash } = useLocation();
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return <Navigate to={`${pathname.replace(/\/+$/, '')}${search}${hash}`} replace />;
  }

  const destino = destinoDoHash(hash, authStorage.isAuthenticated());
  if (destino) return <Navigate to={destino} replace />;
  return <Outlet />;
}

function RotaPublica({ children }: { children: ReactNode }) {
  if (authStorage.isAuthenticated()) return <Navigate to="/dashboard" replace />;
  return children;
}

function Pagina({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 md:p-6">
      {children}
    </main>
  );
}

function RolarAoTopo() {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    document.querySelectorAll('main').forEach((element) => {
      element.scrollTop = 0;
    });
  }, [pathname]);

  return null;
}

function SessaoExpirada() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void queryClient.cancelQueries();
      queryClient.clear();
      navigate('/login', { replace: true });
    });
    return () => setUnauthorizedHandler(null);
  }, [navigate, queryClient]);

  return null;
}

function AreaLogada() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  if (!authStorage.isAuthenticated()) return <Navigate to="/login" replace />;

  const sair = () => {
    void queryClient.cancelQueries();
    queryClient.clear();
    authStorage.removeToken();
    navigate('/login');
  };

  return (
    <SidebarProvider className="bg-zinc-50 text-zinc-900 font-sans">
      <AppSidebar />
      <SidebarInset className="flex min-w-0 flex-col overflow-x-hidden">
        <Navbar onLogout={sair} />
        <Outlet />
      </SidebarInset>
    </SidebarProvider>
  );
}

function App() {
  return (
    <BrowserRouter>
      <RolarAoTopo />
      <SessaoExpirada />
      <Routes>
        <Route element={<Raiz />}>
          <Route
            path="/login"
            element={
              <RotaPublica>
                <Login />
              </RotaPublica>
            }
          />
          <Route
            path="/register"
            element={
              <RotaPublica>
                <Register />
              </RotaPublica>
            }
          />
          <Route element={<AreaLogada />}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route
              path="/persons"
              element={
                <Pagina>
                  <ListPersons />
                </Pagina>
              }
            />
            <Route
              path="/persons/new"
              element={
                <Pagina>
                  <PersonPage />
                </Pagina>
              }
            />
            <Route
              path="/persons/:id"
              element={
                <Pagina>
                  <PersonPage />
                </Pagina>
              }
            />
            <Route
              path="/categories"
              element={
                <Pagina>
                  <ListCategories />
                </Pagina>
              }
            />
            <Route
              path="/categories/new"
              element={
                <Pagina>
                  <CategoryPage />
                </Pagina>
              }
            />
            <Route
              path="/categories/:id"
              element={
                <Pagina>
                  <CategoryPage />
                </Pagina>
              }
            />
            <Route
              path="/items"
              element={
                <Pagina>
                  <ListItems />
                </Pagina>
              }
            />
            <Route
              path="/items/new"
              element={
                <Pagina>
                  <ItemPage />
                </Pagina>
              }
            />
            <Route
              path="/items/:id"
              element={
                <Pagina>
                  <ItemPage />
                </Pagina>
              }
            />
            <Route
              path="/measures"
              element={
                <Pagina>
                  <ListMeasures />
                </Pagina>
              }
            />
            <Route
              path="/measures/new"
              element={
                <Pagina>
                  <MeasurePage />
                </Pagina>
              }
            />
            <Route
              path="/measures/:id"
              element={
                <Pagina>
                  <MeasurePage />
                </Pagina>
              }
            />
            <Route
              path="/payables"
              element={
                <Pagina>
                  <PayableList />
                </Pagina>
              }
            />
            <Route
              path="/payables/new"
              element={
                <Pagina>
                  <PayablePage />
                </Pagina>
              }
            />
            <Route
              path="/payables/:id/replicate"
              element={
                <Pagina>
                  <ReplicatePayablePage />
                </Pagina>
              }
            />
            <Route
              path="/payables/:id"
              element={
                <Pagina>
                  <PayablePage />
                </Pagina>
              }
            />
            <Route
              path="/receivables"
              element={
                <Pagina>
                  <ReceivableList />
                </Pagina>
              }
            />
            <Route
              path="/receivables/new"
              element={
                <Pagina>
                  <ReceivablePage />
                </Pagina>
              }
            />
            <Route
              path="/receivables/:id/replicate"
              element={
                <Pagina>
                  <ReplicateReceivablePage />
                </Pagina>
              }
            />
            <Route
              path="/receivables/:id"
              element={
                <Pagina>
                  <ReceivablePage />
                </Pagina>
              }
            />
            <Route
              path="/plan-accounts"
              element={
                <Pagina>
                  <ListPlanAccounts />
                </Pagina>
              }
            />
            <Route
              path="/plan-accounts/new"
              element={
                <Pagina>
                  <PlanAccountPage />
                </Pagina>
              }
            />
            <Route
              path="/plan-accounts/:id"
              element={
                <Pagina>
                  <PlanAccountPage />
                </Pagina>
              }
            />
            <Route
              path="/payment-methods"
              element={
                <Pagina>
                  <ListPaymentMethods />
                </Pagina>
              }
            />
            <Route
              path="/payment-methods/new"
              element={
                <Pagina>
                  <PaymentMethodPage />
                </Pagina>
              }
            />
            <Route
              path="/payment-methods/:id"
              element={
                <Pagina>
                  <PaymentMethodPage />
                </Pagina>
              }
            />
            <Route
              path="/cash-book"
              element={
                <Pagina>
                  <ListCashBook />
                </Pagina>
              }
            />
            <Route
              path="/bank-accounts"
              element={
                <Pagina>
                  <ListBankAccounts />
                </Pagina>
              }
            />
            <Route
              path="/bank-accounts/new"
              element={
                <Pagina>
                  <BankAccountPage />
                </Pagina>
              }
            />
            <Route
              path="/bank-accounts/:id"
              element={
                <Pagina>
                  <BankAccountPage />
                </Pagina>
              }
            />
            <Route
              path="/company-cards"
              element={
                <Pagina>
                  <CompanyCardsPage />
                </Pagina>
              }
            />
            <Route
              path="/company-cards/new"
              element={
                <Pagina>
                  <CompanyCardPage />
                </Pagina>
              }
            />
            <Route
              path="/company-cards/:id"
              element={
                <Pagina>
                  <CompanyCardPage />
                </Pagina>
              }
            />
            <Route
              path="/cash-flow"
              element={
                <Pagina>
                  <CashFlowView />
                </Pagina>
              }
            />
            <Route
              path="/income-statement"
              element={
                <Pagina>
                  <IncomeStatementView />
                </Pagina>
              }
            />
            <Route
              path="/inbound"
              element={
                <Pagina>
                  <ListInbounds />
                </Pagina>
              }
            />
            <Route
              path="/inbound/:id"
              element={
                <Pagina>
                  <FormInbound />
                </Pagina>
              }
            />
            <Route
              path="/inbound/:id/vinculos"
              element={
                <Pagina>
                  <FormInboundLinks />
                </Pagina>
              }
            />
            <Route
              path="/inbound/setup"
              element={
                <Pagina>
                  <InboundSetupPage />
                </Pagina>
              }
            />
            <Route
              path="/inbound/setup/natures/new"
              element={
                <Pagina>
                  <NaturePage />
                </Pagina>
              }
            />
            <Route
              path="/inbound/setup/natures/:id"
              element={
                <Pagina>
                  <NaturePage />
                </Pagina>
              }
            />
            <Route
              path="/inbound/setup/cfop/new"
              element={
                <Pagina>
                  <CfopRulePage />
                </Pagina>
              }
            />
            <Route
              path="/inbound/setup/cfop/:id"
              element={
                <Pagina>
                  <CfopRulePage />
                </Pagina>
              }
            />
            <Route
              path="/contracts"
              element={
                <Pagina>
                  <ListContracts />
                </Pagina>
              }
            />
            <Route
              path="/contracts/new"
              element={
                <Pagina>
                  <FormContract />
                </Pagina>
              }
            />
            <Route
              path="/contracts/:id"
              element={
                <Pagina>
                  <FormContract />
                </Pagina>
              }
            />
            <Route
              path="/service-orders"
              element={
                <Pagina>
                  <ListServiceOrders />
                </Pagina>
              }
            />
            <Route
              path="/service-orders/new"
              element={
                <Pagina>
                  <FormServiceOrder />
                </Pagina>
              }
            />
            <Route
              path="/service-orders/:id"
              element={
                <Pagina>
                  <FormServiceOrder />
                </Pagina>
              }
            />
            <Route
              path="/nfse"
              element={
                <Pagina>
                  <ListNfse />
                </Pagina>
              }
            />
            <Route
              path="/stock"
              element={
                <Pagina>
                  <ListStock />
                </Pagina>
              }
            />
            <Route
              path="/settings"
              element={
                <Pagina>
                  <SettingsPage />
                </Pagina>
              }
            />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
