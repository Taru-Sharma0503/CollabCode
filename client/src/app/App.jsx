import React from 'react';
import { RouterProvider } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { ThemeProvider } from '../context/ThemeContext';
import { InvitationsProvider } from '../context/InvitationsContext';
import { router } from './router';
import InvitationPrompt from '../components/Invitations/InvitationPrompt';
import MembershipWatcher from '../components/Workspace/MembershipWatcher';

export default function App() {
  return (
    <ThemeProvider>
    <ToastProvider>
    <AuthProvider>
      <InvitationsProvider>
        <RouterProvider router={router} />
        <MembershipWatcher router={router} />
        <InvitationPrompt
          onAccepted={(workspaceId) =>
            router.navigate(workspaceId ? `/workspaces/${workspaceId}/editor` : '/dashboard')
          }
        />
      </InvitationsProvider>
    </AuthProvider>
    </ToastProvider>
    </ThemeProvider>
  );
}
