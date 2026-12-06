import { createElement, lazy } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'
import { RouteErrorPage } from '@/components/system/RouteErrorPage'
import { NotFoundPage } from '@/components/system/NotFoundPage'
import { PlannedModulePage } from '@/components/system/PlannedModulePage'
import type { ModuleKey } from '@/features/restaurant/types'
import { MODULES } from './modules'
import { ModuleGate, PageSuspense, ProtectedApp, PublicOnly } from './RouteGates'

// Route-level code splitting: each screen downloads only when first visited.
const WelcomePage = lazy(() =>
  import('@/features/auth/WelcomePage').then((m) => ({ default: m.WelcomePage })),
)
const LoginPage = lazy(() =>
  import('@/features/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
)
const JoinPage = lazy(() =>
  import('@/features/auth/JoinPage').then((m) => ({ default: m.JoinPage })),
)
const ResetPasswordPage = lazy(() =>
  import('@/features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
)
const DashboardPage = lazy(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)
const TeamPage = lazy(() =>
  import('@/features/team/TeamPage').then((m) => ({ default: m.TeamPage })),
)
const InvitationsPage = lazy(() =>
  import('@/features/team/InvitationsPage').then((m) => ({ default: m.InvitationsPage })),
)
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
)
const ProfilePage = lazy(() =>
  import('@/features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage })),
)
const TasksHubPage = lazy(() =>
  import('@/features/navigation/HubPages').then((m) => ({ default: m.TasksHubPage })),
)
const MorePage = lazy(() =>
  import('@/features/navigation/HubPages').then((m) => ({ default: m.MorePage })),
)

const InventoryPage = lazy(() =>
  import('@/features/inventory/InventoryPage').then((m) => ({ default: m.InventoryPage })),
)
const QuickReviewPage = lazy(() =>
  import('@/features/inventory/QuickReviewPage').then((m) => ({ default: m.QuickReviewPage })),
)
const ProductDetailPage = lazy(() =>
  import('@/features/inventory/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage })),
)
const ProductFormPage = lazy(() =>
  import('@/features/inventory/ProductFormPage').then((m) => ({ default: m.ProductFormPage })),
)
const CatalogPage = lazy(() =>
  import('@/features/inventory/CatalogPage').then((m) => ({ default: m.CatalogPage })),
)

const PurchasingPage = lazy(() =>
  import('@/features/purchasing/PurchasingPage').then((m) => ({ default: m.PurchasingPage })),
)
const PreparePage = lazy(() =>
  import('@/features/purchasing/PreparePage').then((m) => ({ default: m.PreparePage })),
)
const OrderDetailPage = lazy(() =>
  import('@/features/purchasing/OrderDetailPage').then((m) => ({ default: m.OrderDetailPage })),
)
const SuppliersPage = lazy(() =>
  import('@/features/suppliers/SuppliersPage').then((m) => ({ default: m.SuppliersPage })),
)
const SupplierDetailPage = lazy(() =>
  import('@/features/suppliers/SupplierDetailPage').then((m) => ({
    default: m.SupplierDetailPage,
  })),
)
const SupplierFormPage = lazy(() =>
  import('@/features/suppliers/SupplierFormPage').then((m) => ({ default: m.SupplierFormPage })),
)

const ChecklistsPage = lazy(() =>
  import('@/features/operations/RunsBoard').then((m) => ({ default: m.ChecklistsPage })),
)
const CleaningPage = lazy(() =>
  import('@/features/operations/RunsBoard').then((m) => ({ default: m.CleaningPage })),
)
const RunPage = lazy(() =>
  import('@/features/operations/RunPage').then((m) => ({ default: m.RunPage })),
)
const TemplatesPage = lazy(() =>
  import('@/features/operations/TemplatesPage').then((m) => ({ default: m.TemplatesPage })),
)
const TemplateFormPage = lazy(() =>
  import('@/features/operations/TemplateFormPage').then((m) => ({ default: m.TemplateFormPage })),
)
const MiseEnPlacePage = lazy(() =>
  import('@/features/operations/MiseEnPlacePage').then((m) => ({ default: m.MiseEnPlacePage })),
)

const HaccpPage = lazy(() =>
  import('@/features/haccp/HaccpPage').then((m) => ({ default: m.HaccpPage })),
)
const EquipmentDetailPage = lazy(() =>
  import('@/features/haccp/EquipmentDetailPage').then((m) => ({ default: m.EquipmentDetailPage })),
)
const EquipmentFormPage = lazy(() =>
  import('@/features/haccp/EquipmentFormPage').then((m) => ({ default: m.EquipmentFormPage })),
)
const IncidentsPage = lazy(() =>
  import('@/features/incidents/IncidentsPage').then((m) => ({ default: m.IncidentsPage })),
)
const IncidentFormPage = lazy(() =>
  import('@/features/incidents/IncidentFormPage').then((m) => ({ default: m.IncidentFormPage })),
)
const IncidentDetailPage = lazy(() =>
  import('@/features/incidents/IncidentDetailPage').then((m) => ({
    default: m.IncidentDetailPage,
  })),
)

const s = (el: React.ReactNode) => <PageSuspense>{el}</PageSuspense>
const WastePage = lazy(() =>
  import('@/features/waste/WastePage').then((m) => ({ default: m.WastePage })),
)
const WasteFormPage = lazy(() =>
  import('@/features/waste/WasteFormPage').then((m) => ({ default: m.WasteFormPage })),
)
const WasteReasonsPage = lazy(() =>
  import('@/features/waste/WasteReasonsPage').then((m) => ({ default: m.WasteReasonsPage })),
)
const RecipesPage = lazy(() =>
  import('@/features/recipes/RecipesPage').then((m) => ({ default: m.RecipesPage })),
)
const RecipeDetailPage = lazy(() =>
  import('@/features/recipes/RecipeDetailPage').then((m) => ({ default: m.RecipeDetailPage })),
)
const RecipeFormPage = lazy(() =>
  import('@/features/recipes/RecipeFormPage').then((m) => ({ default: m.RecipeFormPage })),
)
const RecipeAllergensPage = lazy(() =>
  import('@/features/recipes/RecipeAllergensPage').then((m) => ({
    default: m.RecipeAllergensPage,
  })),
)
const SchedulePage = lazy(() =>
  import('@/features/schedules/SchedulePage').then((m) => ({ default: m.SchedulePage })),
)
const ShiftTemplatesPage = lazy(() =>
  import('@/features/schedules/ShiftTemplatesPage').then((m) => ({
    default: m.ShiftTemplatesPage,
  })),
)
const ReportsPage = lazy(() =>
  import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
)
const NotificationsPage = lazy(() =>
  import('@/features/notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
)
const NotificationSettingsPage = lazy(() =>
  import('@/features/notifications/NotificationSettingsPage').then((m) => ({
    default: m.NotificationSettingsPage,
  })),
)
const DataPage = lazy(() =>
  import('@/features/data/DataPage').then((m) => ({ default: m.DataPage })),
)
const SyncPage = lazy(() =>
  import('@/features/offline/SyncPage').then((m) => ({ default: m.SyncPage })),
)
const ExpiryPage = lazy(() =>
  import('@/features/expiry/ExpiryPage').then((m) => ({ default: m.ExpiryPage })),
)
const LotFormPage = lazy(() =>
  import('@/features/expiry/LotFormPage').then((m) => ({ default: m.LotFormPage })),
)
const LotDetailPage = lazy(() =>
  import('@/features/expiry/LotDetailPage').then((m) => ({ default: m.LotDetailPage })),
)
const AllergensPage = lazy(() =>
  import('@/features/allergens/AllergensPage').then((m) => ({ default: m.AllergensPage })),
)
const ProductAllergensPage = lazy(() =>
  import('@/features/allergens/ProductAllergensPage').then((m) => ({
    default: m.ProductAllergensPage,
  })),
)

const inv = (el: React.ReactNode) => <ModuleGate module="inventory">{s(el)}</ModuleGate>
const pur = (el: React.ReactNode) => <ModuleGate module="purchasing">{s(el)}</ModuleGate>
const sup = (el: React.ReactNode) => <ModuleGate module="suppliers">{s(el)}</ModuleGate>
const hac = (el: React.ReactNode) => <ModuleGate module="haccp">{s(el)}</ModuleGate>
const inc = (el: React.ReactNode) => <ModuleGate module="incidents">{s(el)}</ModuleGate>
const exp = (el: React.ReactNode) => <ModuleGate module="expiry">{s(el)}</ModuleGate>
const alg = (el: React.ReactNode) => <ModuleGate module="allergens">{s(el)}</ModuleGate>
const wst = (el: React.ReactNode) => <ModuleGate module="waste">{s(el)}</ModuleGate>
const rcp = (el: React.ReactNode) => <ModuleGate module="recipes">{s(el)}</ModuleGate>
const sch = (el: React.ReactNode) => <ModuleGate module="schedules">{s(el)}</ModuleGate>
const rep = (el: React.ReactNode) => <ModuleGate module="reports">{s(el)}</ModuleGate>

const plannedRoutes: RouteObject[] = MODULES.filter((m) => m.status === 'planned').map((m) => ({
  path: `${m.path.slice(1)}/*`,
  element: <PlannedModulePage module={m.key as ModuleKey} />,
}))

export const router = createBrowserRouter([
  {
    errorElement: <RouteErrorPage />,
    children: [
      {
        element: <PublicOnly />,
        children: [
          { path: 'welcome', element: s(<WelcomePage />) },
          { path: 'login', element: s(<LoginPage />) },
          { path: 'join', element: s(<JoinPage />) },
          { path: 'reset-password', element: s(<ResetPasswordPage />) },
        ],
      },
      // Internal design-system reference: development builds only (the branch is removed from
      // production bundles because import.meta.env.DEV is replaced with false at build time).
      ...(import.meta.env.DEV
        ? [
            {
              path: 'dev/design',
              element: s(
                createElement(
                  lazy(() =>
                    import('@/features/dev/DesignSystemPage').then((m) => ({
                      default: m.DesignSystemPage,
                    })),
                  ),
                ),
              ),
            },
          ]
        : []),
      {
        path: '/',
        element: <ProtectedApp />,
        children: [
          { index: true, element: s(<DashboardPage />) },
          { path: 'team', element: s(<TeamPage />) },
          { path: 'team/invitations', element: s(<InvitationsPage />) },
          { path: 'settings', element: s(<SettingsPage />) },
          { path: 'data', element: s(<DataPage />) },
          { path: 'profile', element: s(<ProfilePage />) },
          { path: 'tasks', element: s(<TasksHubPage />) },
          { path: 'inventory', element: inv(<InventoryPage />) },
          { path: 'inventory/review', element: inv(<QuickReviewPage />) },
          { path: 'inventory/new', element: inv(<ProductFormPage />) },
          { path: 'inventory/catalog', element: inv(<CatalogPage />) },
          { path: 'inventory/p/:id', element: inv(<ProductDetailPage />) },
          { path: 'inventory/p/:id/edit', element: inv(<ProductFormPage />) },
          { path: 'purchasing', element: pur(<PurchasingPage />) },
          { path: 'purchasing/prepare/:supplierKey', element: pur(<PreparePage />) },
          { path: 'purchasing/orders/:id', element: pur(<OrderDetailPage />) },
          {
            path: 'mise-en-place',
            element: <ModuleGate module="mise_en_place">{s(<MiseEnPlacePage />)}</ModuleGate>,
          },
          {
            path: 'checklists',
            element: <ModuleGate module="checklists">{s(<ChecklistsPage />)}</ModuleGate>,
          },
          {
            path: 'checklists/run/:id',
            element: <ModuleGate module="checklists">{s(<RunPage />)}</ModuleGate>,
          },
          { path: 'checklists/templates', element: s(<TemplatesPage />) },
          { path: 'checklists/templates/new', element: s(<TemplateFormPage />) },
          { path: 'checklists/templates/:id', element: s(<TemplateFormPage />) },
          {
            path: 'cleaning',
            element: <ModuleGate module="cleaning">{s(<CleaningPage />)}</ModuleGate>,
          },
          {
            path: 'cleaning/run/:id',
            element: <ModuleGate module="cleaning">{s(<RunPage />)}</ModuleGate>,
          },
          { path: 'suppliers', element: sup(<SuppliersPage />) },
          { path: 'suppliers/new', element: sup(<SupplierFormPage />) },
          { path: 'suppliers/:id', element: sup(<SupplierDetailPage />) },
          { path: 'suppliers/:id/edit', element: sup(<SupplierFormPage />) },
          { path: 'haccp', element: hac(<HaccpPage />) },
          { path: 'haccp/equipment/new', element: hac(<EquipmentFormPage />) },
          { path: 'haccp/equipment/:id', element: hac(<EquipmentDetailPage />) },
          { path: 'haccp/equipment/:id/edit', element: hac(<EquipmentFormPage />) },
          { path: 'expiry', element: exp(<ExpiryPage />) },
          { path: 'expiry/new', element: exp(<LotFormPage />) },
          { path: 'expiry/:id', element: exp(<LotDetailPage />) },
          { path: 'waste', element: wst(<WastePage />) },
          { path: 'waste/new', element: wst(<WasteFormPage />) },
          { path: 'waste/reasons', element: wst(<WasteReasonsPage />) },
          { path: 'recipes', element: rcp(<RecipesPage />) },
          { path: 'recipes/new', element: rcp(<RecipeFormPage />) },
          { path: 'recipes/:id', element: rcp(<RecipeDetailPage />) },
          { path: 'recipes/:id/edit', element: rcp(<RecipeFormPage />) },
          { path: 'recipes/:id/allergens', element: rcp(<RecipeAllergensPage />) },
          { path: 'schedules', element: sch(<SchedulePage />) },
          { path: 'schedules/templates', element: sch(<ShiftTemplatesPage />) },
          { path: 'reports', element: rep(<ReportsPage />) },
          { path: 'allergens', element: alg(<AllergensPage />) },
          { path: 'allergens/:productId', element: alg(<ProductAllergensPage />) },
          { path: 'incidents', element: inc(<IncidentsPage />) },
          { path: 'incidents/new', element: inc(<IncidentFormPage />) },
          { path: 'incidents/:id', element: inc(<IncidentDetailPage />) },
          { path: 'notifications', element: s(<NotificationsPage />) },
          { path: 'notifications/settings', element: s(<NotificationSettingsPage />) },
          { path: 'sync', element: s(<SyncPage />) },
          { path: 'more', element: s(<MorePage />) },
          ...plannedRoutes,
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
