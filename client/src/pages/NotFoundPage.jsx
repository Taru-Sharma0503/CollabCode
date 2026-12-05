import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import Logo from '../components/common/Logo';
import Button from '../components/common/Button';
import ThemeSwitcher from '../components/common/ThemeSwitcher';

export default function NotFoundPage() {
  const { pathname } = useLocation();
  return (
    <div className="min-h-screen bg-bg-main flex flex-col">
      <header className="h-14 px-5 sm:px-8 flex items-center justify-between border-b border-border">
        <Logo />
        <ThemeSwitcher variant="icon" />
      </header>
      <main className="flex-1 flex justify-center px-5 sm:px-8">
        <div className="w-full max-w-md pt-[14vh]">
          <p className="font-mono text-xs text-text-faint">
            <span className="text-error">404</span> · no route matches{' '}
            <span className="text-text-muted break-all">{pathname}</span>
          </p>
          <h1 className="mt-4 text-[1.6rem] leading-tight font-semibold tracking-[-0.015em] text-text-main">
            This page doesn&apos;t exist
          </h1>
          <p className="mt-2 text-sm leading-6 text-text-muted">
            The page or workspace you were looking for was moved, deleted, or never existed.
          </p>
          <div className="mt-8 flex items-center gap-4">
            <Link to="/dashboard">
              <Button variant="primary">Go to workspaces</Button>
            </Link>
            <Link to="/" className="text-sm text-text-muted hover:text-text-main transition-colors">
              Home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
