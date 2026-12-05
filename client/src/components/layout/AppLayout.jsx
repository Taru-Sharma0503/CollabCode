import React, { useState } from 'react';
import Navbar from './Navbar';
import Sidebar from './Sidebar';

export default function AppLayout({ children, onNewWorkspace }) {
  const [navOpen, setNavOpen] = useState(false);

  return (
    <div className="h-screen flex flex-col bg-bg-main text-text-main">
      <Navbar onToggleNav={() => setNavOpen((o) => !o)} navOpen={navOpen} />
      <div className="flex-1 flex min-h-0">
        <Sidebar onNewWorkspace={onNewWorkspace} open={navOpen} onClose={() => setNavOpen(false)} />
        <main className="flex-1 min-w-0 overflow-y-auto">
          <div className="px-5 py-7 sm:px-8 md:px-10 md:py-10">{children}</div>
        </main>
      </div>
    </div>
  );
}
