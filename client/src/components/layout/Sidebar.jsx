import React, { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { LayoutGrid, Inbox, User, SlidersHorizontal, Plus } from 'lucide-react';
import { useInvitations } from '../../context/InvitationsContext';

export default function Sidebar({ onNewWorkspace, open = false, onClose }) {
  const { invitations } = useInvitations();
  const location = useLocation();

  // Close the mobile drawer whenever the route changes
  useEffect(() => {
    onClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const groups = [
    {
      label: 'Work',
      items: [
        { label: 'Workspaces', to: '/dashboard', icon: LayoutGrid },
        { label: 'Invitations', to: '/invitations', icon: Inbox, badge: invitations.length }
      ]
    },
    {
      label: 'You',
      items: [
        { label: 'Profile', to: '/profile', icon: User },
        { label: 'Account', to: '/settings/account', icon: SlidersHorizontal }
      ]
    }
  ];

  return (
    <>
      {open && (
        <div className="fixed inset-0 top-12 z-30 bg-scrim md:hidden" onClick={onClose} aria-hidden="true" />
      )}
      <aside
        className={`fixed top-12 bottom-0 left-0 z-40 w-60 border-r border-border bg-bg-main flex flex-col select-none transition-transform duration-150 md:static md:z-auto md:w-52 md:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Main navigation"
      >
        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
          {groups.map((group) => (
            <div key={group.label}>
              <p className="label-mono px-2 mb-1.5">{group.label}</p>
              <ul className="space-y-px">
                {group.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      className={({ isActive }) =>
                        `relative flex items-center gap-2.5 h-8 px-2 rounded-[3px] text-[13px] transition-colors ${
                          isActive
                            ? 'bg-bg-raised text-text-main font-medium before:absolute before:-left-3 before:top-1.5 before:bottom-1.5 before:w-[2px] before:bg-accent'
                            : 'text-text-muted hover:text-text-main hover:bg-bg-card'
                        }`
                      }
                    >
                      <item.icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span className="flex-1">{item.label}</span>
                      {item.badge > 0 && (
                        <span className="font-mono text-2xs text-accent-fg tabular-nums" aria-label={`${item.badge} pending`}>
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {onNewWorkspace && (
          <div className="p-3 border-t border-border">
            <button
              onClick={onNewWorkspace}
              className="w-full flex items-center gap-2 h-8 px-2 rounded-[3px] text-[13px] text-text-muted hover:text-text-main hover:bg-bg-card transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span className="flex-1 text-left">New workspace</span>
            </button>
          </div>
        )}
      </aside>
    </>
  );
}
