import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, User, SlidersHorizontal, Play, ChevronDown, Menu, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import Button from '../common/Button';
import Avatar from '../common/Avatar';
import Logo, { LogoMark } from '../common/Logo';
import ThemeSwitcher from '../common/ThemeSwitcher';

function SyncStatus({ isSynced, syncLabel }) {
  return (
    <span
      className={`hidden sm:inline-flex items-center gap-1.5 font-mono text-2xs ${isSynced ? 'text-text-faint' : 'text-warning'}`}
      role="status"
    >
      <span className={`w-1.5 h-1.5 rounded-full ${isSynced ? 'bg-success' : 'bg-warning'}`} />
      {isSynced ? 'synced' : syncLabel.toLowerCase()}
    </span>
  );
}

export default function Navbar({
  workspace = null,
  collaborators = [],
  onRun = null,
  isExecuting = false,
  isSynced = true,
  syncLabel = 'Syncing...',
  onToggleNav = null,
  navOpen = false
}) {
  const { user, logout } = useAuth();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const menuRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!dropdownOpen) return undefined;
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setDropdownOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setDropdownOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [dropdownOpen]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const shown = collaborators.slice(0, 4);
  const overflow = collaborators.length - shown.length;

  return (
    <header className="h-12 shrink-0 border-b border-border bg-bg-main px-3 sm:px-4 flex items-center justify-between gap-3 select-none z-30">
      <div className="flex items-center gap-3 min-w-0">
        {onToggleNav && (
          <button
            onClick={onToggleNav}
            className="md:hidden -ml-1 p-1.5 rounded-[3px] text-text-muted hover:text-text-main hover:bg-bg-raised"
            aria-label={navOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={navOpen}
          >
            {navOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        )}

        {workspace ? (
          <>
            <Link to="/dashboard" aria-label="All workspaces" className="shrink-0">
              <LogoMark className="w-6 h-6" />
            </Link>
            <nav className="flex items-center gap-2 min-w-0 text-[13px]" aria-label="Breadcrumb">
              <Link to="/dashboard" className="hidden sm:inline text-text-faint hover:text-text-main transition-colors">
                workspaces
              </Link>
              <span className="hidden sm:inline text-text-faint">/</span>
              <Link
                to={`/workspaces/${workspace.id}`}
                className="font-medium text-text-main truncate hover:text-text-strong"
              >
                {workspace.name}
              </Link>
              <span className="tag hidden sm:inline-flex">{workspace.role || 'member'}</span>
            </nav>
            <SyncStatus isSynced={isSynced} syncLabel={syncLabel} />
          </>
        ) : (
          <Logo to="/dashboard" size="sm" />
        )}
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {collaborators.length > 0 && (
          <div className="hidden md:flex items-center -space-x-1" aria-label={`${collaborators.length} people in this workspace`}>
            {shown.map((c, idx) => (
              <Avatar
                key={c.userId || idx}
                id={c.userId}
                name={c.name}
                src={c.avatarUrl}
                size="sm"
                ring
                title={`${c.name} · ${c.status}`}
              />
            ))}
            {overflow > 0 && (
              <span className="w-6 h-6 rounded-[3px] ring-2 ring-bg-main bg-bg-raised text-text-muted font-mono text-[10px] flex items-center justify-center">
                +{overflow}
              </span>
            )}
          </div>
        )}

        {onRun && (
          <Button variant="primary" size="sm" onClick={onRun} loading={isExecuting} icon={Play} title="Run the active file (sandboxed)">
            {isExecuting ? 'Running' : 'Run'}
          </Button>
        )}

        {user && (
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setDropdownOpen(!dropdownOpen)}
              className="flex items-center gap-2 h-8 pl-1 pr-1.5 rounded-[3px] hover:bg-bg-raised transition-colors text-text-main text-[13px]"
              aria-haspopup="menu"
              aria-expanded={dropdownOpen}
            >
              <Avatar id={user.id} name={user.name} src={user.avatarUrl} size="sm" />
              <span className="hidden lg:inline max-w-[10rem] truncate">{user.name}</span>
              <ChevronDown className="w-3.5 h-3.5 text-text-faint" />
            </button>

            {dropdownOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-56 rounded-surface bg-bg-card border border-border-strong shadow-pop py-1 z-50 animate-fade-in"
                onClick={() => setDropdownOpen(false)}
              >
                <div className="px-3 py-2.5 border-b border-border mb-1">
                  <p className="text-[13px] font-medium text-text-main truncate">{user.name}</p>
                  <p className="font-mono text-2xs text-text-faint truncate">{user.email}</p>
                </div>
                <Link role="menuitem" to="/profile" className="flex items-center gap-2.5 px-3 h-8 text-[13px] text-text-muted hover:text-text-main hover:bg-bg-raised">
                  <User className="w-4 h-4" strokeWidth={1.75} />
                  Profile
                </Link>
                <Link role="menuitem" to="/settings/account" className="flex items-center gap-2.5 px-3 h-8 text-[13px] text-text-muted hover:text-text-main hover:bg-bg-raised">
                  <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} />
                  Account settings
                </Link>
                <div
                  className="flex items-center justify-between gap-2 px-3 py-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="text-[13px] text-text-muted">Theme</span>
                  <ThemeSwitcher showLabels={false} />
                </div>
                <div className="border-t border-border my-1" />
                <button
                  role="menuitem"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 px-3 h-8 text-[13px] text-text-muted hover:text-error hover:bg-bg-raised text-left"
                >
                  <LogOut className="w-4 h-4" strokeWidth={1.75} />
                  Sign out
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
