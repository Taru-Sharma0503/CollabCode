import React from 'react';
import { RouterProvider } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { InvitationsProvider } from '../context/InvitationsContext';
import { router } from './router';
import InvitationPrompt from '../components/Invitations/InvitationPrompt';
import MembershipWatcher from '../components/Workspace/MembershipWatcher';

export default function App() {
  return (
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
  );
}
