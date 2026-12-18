import { Outlet } from '@tanstack/react-router';

export function PublicLayout() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 p-6">
      <Outlet />
    </main>
  );
}
