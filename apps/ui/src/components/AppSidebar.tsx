import {
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  BookOpen,
  Box,
  ChevronRight,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Landmark,
  LayoutDashboard,
  type LucideIcon,
  Package,
  PackagePlus,
  Ruler,
  ScrollText,
  Settings,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@/components/ui/sidebar';
import { useSidebar } from '@/components/ui/sidebar-context';

type FilhoMenu = {
  title: string;
  icon: LucideIcon;
  url: string;
};

type ItemMenu = {
  title: string;
  icon: LucideIcon;
  url?: string;
  filhos?: FilhoMenu[];
};

const itensMenu: ItemMenu[] = [
  { title: 'Dashboard', icon: LayoutDashboard, url: '/dashboard' },
  { title: 'Pessoas', icon: Users, url: '/persons' },
  { title: 'Ordens de serviço', icon: ClipboardList, url: '/service-orders' },
  { title: 'NFS-e', icon: FileSpreadsheet, url: '/nfse' },
  { title: 'Contratos', icon: ScrollText, url: '/contracts' },
  {
    title: 'Catálogo',
    icon: Package,
    filhos: [
      { title: 'Categorias', icon: FolderTree, url: '/categories' },
      { title: 'Itens', icon: Box, url: '/items' },
      { title: 'Medidas', icon: Ruler, url: '/measures' },
    ],
  },
  { title: 'Estoque', icon: Warehouse, url: '/stock' },
  {
    title: 'Financeiro',
    icon: CreditCard,
    filhos: [
      { title: 'Pagar', icon: CreditCard, url: '/payables' },
      { title: 'Receber', icon: ArrowUpRight, url: '/receivables' },
      { title: 'Caixa', icon: Wallet, url: '/cash-book' },
      { title: 'Bancos', icon: Landmark, url: '/bank-accounts' },
      { title: 'Cartões', icon: CreditCard, url: '/company-cards' },
      { title: 'Fluxo de caixa', icon: BookOpen, url: '/cash-flow' },
      { title: 'DRE', icon: FileText, url: '/income-statement' },
      { title: 'Plano de Contas', icon: BookOpen, url: '/plan-accounts' },
      { title: 'Formas de pagamento', icon: Banknote, url: '/payment-methods' },
    ],
  },
  {
    title: 'Entradas',
    icon: PackagePlus,
    filhos: [
      { title: 'Notas', icon: PackagePlus, url: '/inbound' },
      { title: 'Naturezas e CFOP', icon: ArrowLeftRight, url: '/inbound/setup' },
    ],
  },
  { title: 'Configurações', icon: Settings, url: '/settings' },
];

function rotaAtiva(url: string, path: string) {
  if (url === '/inbound') {
    return (
      path === '/inbound' ||
      (path.startsWith('/inbound/') && !path.startsWith('/inbound/setup'))
    );
  }
  return path === url || path.startsWith(`${url}/`);
}

export function AppSidebar() {
  const { pathname } = useLocation();
  const pathAtivo = pathname.replace(/\/$/, '') || '/';
  const { isMobile, setOpenMobile, state } = useSidebar();
  const grupoDaRota = itensMenu.find((item) =>
    item.filhos?.some((filho) => rotaAtiva(filho.url, pathAtivo)),
  )?.title;
  const [abertos, setAbertos] = useState<Record<string, boolean>>(() =>
    grupoDaRota ? { [grupoDaRota]: true } : {},
  );

  useEffect(() => {
    if (!grupoDaRota) return;
    setAbertos((atual) => ({ ...atual, [grupoDaRota]: true }));
  }, [grupoDaRota]);

  const fecharNoCelular = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <Sidebar collapsible="icon" className="border-zinc-200">
      <SidebarHeader className="flex h-16 shrink-0 flex-row items-center gap-2 border-b border-zinc-200 px-4">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-zinc-900 text-sm font-bold text-white">
          E
        </div>
        <span className="font-bold text-zinc-900 group-data-[collapsible=icon]:hidden">
          ERP Core
        </span>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navegação</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {itensMenu.map((item) => {
                if (item.filhos?.length) {
                  const aberto = abertos[item.title] ?? false;
                  const ativo = item.filhos.some((filho) =>
                    rotaAtiva(filho.url, pathAtivo),
                  );
                  const secaoAberta = ativo && (isMobile || state !== 'collapsed');
                  return (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton
                        tooltip={item.title}
                        isActive={ativo && !secaoAberta}
                        className={
                          secaoAberta
                            ? 'font-semibold text-sidebar-foreground before:pointer-events-none before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-sidebar-primary'
                            : undefined
                        }
                        onClick={() =>
                          setAbertos((atual) => ({
                            ...atual,
                            [item.title]: !atual[item.title],
                          }))
                        }
                      >
                        <item.icon className="h-4 w-4" />
                        <span>{item.title}</span>
                        <ChevronRight
                          className={`ml-auto h-4 w-4 transition-transform ${
                            aberto ? 'rotate-90' : ''
                          }`}
                        />
                      </SidebarMenuButton>

                      {aberto && (
                        <SidebarMenuSub>
                          {item.filhos.map((filho) => (
                            <SidebarMenuSubItem key={filho.url}>
                              <SidebarMenuSubButton
                                asChild
                                isActive={rotaAtiva(filho.url, pathAtivo)}
                              >
                                <Link
                                  to={filho.url}
                                  aria-current={
                                    rotaAtiva(filho.url, pathAtivo) ? 'page' : undefined
                                  }
                                  onClick={fecharNoCelular}
                                >
                                  <filho.icon className="h-4 w-4" />
                                  <span>{filho.title}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          ))}
                        </SidebarMenuSub>
                      )}
                    </SidebarMenuItem>
                  );
                }

                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      tooltip={item.title}
                      isActive={item.url ? rotaAtiva(item.url, pathAtivo) : false}
                    >
                      <Link
                        to={item.url ?? '/dashboard'}
                        aria-current={
                          item.url && rotaAtiva(item.url, pathAtivo) ? 'page' : undefined
                        }
                        className="flex items-center gap-3"
                        onClick={fecharNoCelular}
                      >
                        <item.icon className="h-4 w-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
