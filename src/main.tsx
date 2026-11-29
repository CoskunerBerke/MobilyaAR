import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

const ArchitecturalStudioPage = lazy(() => import('./architect/ArchitecturalStudioPage'));
const AdminPanelPage = lazy(() => import('./admin/AdminPanelPage'));
const ClientPresentationPage = lazy(() => import('./architect/ClientPresentationPage'));

function getNormalizedPath(): string {
  return window.location.pathname.replace(/\/+$/, '').toLowerCase();
}

function getPresentationShareId(): string | null {
  const m = window.location.pathname.match(/^\/sunum\/([a-zA-Z0-9_-]+)\/?$/);
  return m ? m[1] : null;
}

function isAdminRoute(): boolean {
  const path = getNormalizedPath();
  return path === '/admin';
}

function isArchitecturalStudioRoute(): boolean {
  const path = getNormalizedPath();
  const q = new URLSearchParams(window.location.search);
  return path === '/mimari' || path === '/mimar' || q.get('mod') === 'mimari';
}

const isAdmin = isAdminRoute();
const shareId = !isAdmin ? getPresentationShareId() : null;
const isArchRoute = !isAdmin && !shareId && isArchitecturalStudioRoute();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isAdmin ? (
      <Suspense
        fallback={
          <div className="h-[100dvh] w-full flex items-center justify-center bg-[#0c0b0a] text-stone-300 text-xs font-mono">
            Yönetici erişimi doğrulanıyor...
          </div>
        }
      >
        <AdminPanelPage />
      </Suspense>
    ) : shareId ? (
      <Suspense
        fallback={
          <div className="h-[100dvh] w-full flex items-center justify-center bg-[#f6f5f1] text-stone-800 text-xs font-mono">
            Canlı 3B müşteri sunumu yükleniyor...
          </div>
        }
      >
        <ClientPresentationPage shareId={shareId} />
      </Suspense>
    ) : isArchRoute ? (
      <Suspense
        fallback={
          <div className="h-[100dvh] w-full flex items-center justify-center bg-[#f5f4f0] text-stone-800 text-xs font-mono">
            MekanAR Mimari 3B Stüdyo yükleniyor...
          </div>
        }
      >
        <ArchitecturalStudioPage />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>
);
