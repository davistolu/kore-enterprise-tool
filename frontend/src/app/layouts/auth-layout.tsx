import { Outlet } from 'react-router';

export function AuthLayout() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="relative hidden overflow-hidden bg-brand p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <img src="/kore-logo-light-clean.png" alt="Korè" className="relative h-9 w-auto self-start" />
        {/* The accent from the Korè logo, enlarged. */}
        <svg aria-hidden viewBox="0 0 300 264" className="absolute top-1/2 left-1/2 w-3/5 -translate-x-1/2 -translate-y-1/2 fill-gold"><path d="M0 0 300 126V264L0 142Z" /></svg>
        <div className="relative">
          <p className="text-3xl font-semibold tracking-tight">Enterprise</p>
          <p className="mt-1 text-white/75">People, spending, assets and daily work for the whole company.</p>
        </div>
      </div>
      <main className="flex flex-col justify-center px-6 py-12 sm:px-16 xl:px-28">
        <img src="/kore-logo.png" alt="Korè" className="mb-10 h-8 w-auto self-start lg:hidden" />
        <div className="w-full max-w-md"><Outlet /></div>
      </main>
    </div>
  );
}
