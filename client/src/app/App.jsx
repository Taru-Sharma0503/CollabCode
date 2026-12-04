import React from 'react';
import { RouterProvider } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { router } from './router';
import InvitationPrompt from '../components/Invitations/InvitationPrompt';

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
      <InvitationPrompt
        onAccepted={(workspaceId) =>
          router.navigate(workspaceId ? `/workspaces/${workspaceId}/editor` : '/dashboard')
        }
      />
    </AuthProvider>
  );
}
