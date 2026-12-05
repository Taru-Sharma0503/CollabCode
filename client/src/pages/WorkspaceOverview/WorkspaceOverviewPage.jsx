import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { Play, Settings, UserPlus, ArrowRight, LogOut } from 'lucide-react';
import { workspaceApi } from '../../services/workspaceApi';
import { getSocket } from '../../collaboration/socket';
import { SOCKET_EVENTS } from '../../../../shared/contracts/socketEvents';
import { revisionApi } from '../../services/revisionApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/layout/PageHeader';
import Avatar from '../../components/common/Avatar';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import Modal from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';

export default function WorkspaceOverviewPage() {
  const toast = useToast();
  const { workspaceId } = useParams();
  const navigate = useNavigate();

  const [workspace, setWorkspace] = useState(null);
  const [members, setMembers] = useState([]);
  const [revisions, setRevisions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [inviting, setInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState(null);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState(null);

  const fetchDetails = async () => {
    try {
      const [wsData, membersData, revsData] = await Promise.all([
        workspaceApi.getById(workspaceId),
        workspaceApi.getMembers(workspaceId),
        revisionApi.list(workspaceId, { limit: 5 })
      ]);

      setWorkspace(wsData.workspace);
      setMembers(membersData.members || []);
      setRevisions(revsData.items || []);
    } catch (err) {
      console.error('Failed to load workspace overview:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();
  }, [workspaceId]);

  // When an invitee accepts, refresh the member list so they show up right away.
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;

    const handleResponded = (payload) => {
      if (payload?.workspaceId !== workspaceId) return;
      if (payload.status === 'accepted') {
        workspaceApi
          .getMembers(workspaceId)
          .then((data) => setMembers(data.members || []))
          .catch(() => {});
      }
    };

    // Someone else left or was removed: drop them from the list.
    const handleMemberLeft = (payload) => {
      if (payload?.workspaceId !== workspaceId) return;
      setMembers((prev) => prev.filter((m) => String(m.userId) !== String(payload.userId)));
    };

    socket.on(SOCKET_EVENTS.INVITATION_RESPONDED, handleResponded);
    socket.on(SOCKET_EVENTS.MEMBER_LEFT, handleMemberLeft);
    return () => {
      socket.off(SOCKET_EVENTS.INVITATION_RESPONDED, handleResponded);
      socket.off(SOCKET_EVENTS.MEMBER_LEFT, handleMemberLeft);
    };
  }, [workspaceId]);

  const handleLeave = async () => {
    setLeaving(true);
    setLeaveError(null);
    try {
      await workspaceApi.leave(workspaceId);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setLeaveError(err.message || 'Failed to leave the workspace.');
      setLeaving(false);
    }
  };

  const handleInvite = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;

    setInviting(true);
    setInviteResult(null);

    try {
      const res = await workspaceApi.inviteMember(workspaceId, {
        email: inviteEmail.trim(),
        role: inviteRole
      });

      setInviteResult({
        email: res.invitation.email,
        registered: res.inviteeRegistered
      });
      setInviteEmail('');
    } catch (err) {
      toast.error(err.message || 'Failed to send invite.');
    } finally {
      setInviting(false);
    }
  };

  if (loading) {
    return (
      <AppLayout>
        <div className="max-w-5xl mx-auto font-mono text-xs text-text-faint" aria-busy="true">
          loading workspace…
        </div>
      </AppLayout>
    );
  }

  if (!workspace) {
    return (
      <AppLayout>
        <div className="max-w-md space-y-4">
          <p className="font-mono text-xs text-text-faint">404 · workspace</p>
          <h1 className="text-xl font-semibold text-text-main">This workspace isn&apos;t available</h1>
          <p className="text-sm text-text-muted">It may have been deleted, or you are no longer a member.</p>
          <Link to="/dashboard">
            <Button variant="secondary">Back to workspaces</Button>
          </Link>
        </div>
      </AppLayout>
    );
  }

  const isOwnerOrAdmin = workspace.role === 'owner' || workspace.role === 'admin';

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto">
        <PageHeader
          trail={[{ label: 'workspaces', to: '/dashboard' }, { label: workspace.name }]}
          title={workspace.name}
          meta={<span className="tag">{workspace.role}</span>}
          description={workspace.description || 'No description yet.'}
          actions={
            <>
              {workspace.role !== 'owner' && (
                <Button variant="ghost" icon={LogOut} onClick={() => setLeaveModalOpen(true)}>
                  Leave
                </Button>
              )}
              {isOwnerOrAdmin && (
                <Link to={`/workspaces/${workspaceId}/settings`}>
                  <Button variant="secondary" icon={Settings}>
                    Settings
                  </Button>
                </Link>
              )}
              <Link to={`/workspaces/${workspaceId}/editor`}>
                <Button variant="primary" icon={Play}>
                  Open editor
                </Button>
              </Link>
            </>
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_18rem] gap-x-12 gap-y-10 mt-8">
          {/* Members */}
          <section aria-labelledby="members-h">
            <div className="flex items-center justify-between mb-2">
              <h2 id="members-h" className="text-sm font-semibold text-text-main">
                Members <span className="ml-1 font-mono text-xs font-normal text-text-faint">{members.length}</span>
              </h2>
              {isOwnerOrAdmin && (
                <Button size="sm" variant="secondary" icon={UserPlus} onClick={() => setInviteModalOpen(true)}>
                  Invite
                </Button>
              )}
            </div>

            <ul className="border-t border-border">
              {members.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-3 border-b border-border">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar id={m.user?.id || m.userId} name={m.user?.name || 'Collaborator'} src={m.user?.avatarUrl} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-text-main truncate">{m.user?.name || 'Collaborator'}</p>
                      <p className="font-mono text-2xs text-text-faint truncate">{m.user?.email}</p>
                    </div>
                  </div>
                  <span className="tag shrink-0">{m.role}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Revisions as a compact timeline */}
          <section aria-labelledby="revisions-h">
            <div className="flex items-center justify-between mb-2">
              <h2 id="revisions-h" className="text-sm font-semibold text-text-main">Recent revisions</h2>
              <Link
                to={`/workspaces/${workspaceId}/history`}
                className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-main transition-colors"
              >
                History <ArrowRight className="w-3 h-3" />
              </Link>
            </div>

            {revisions.length === 0 ? (
              <p className="border-t border-border pt-4 text-xs leading-5 text-text-muted">
                No revisions yet. Use <span className="text-text-main">Save revision</span> in the editor to record a
                snapshot you can compare and restore later.
              </p>
            ) : (
              <ol className="border-t border-border pt-4 relative">
                <span className="absolute left-[3px] top-6 bottom-3 w-px bg-border-strong" aria-hidden="true" />
                {revisions.map((rev, i) => (
                  <li key={rev.id} className="relative pl-5 pb-4 last:pb-0">
                    <span
                      className={`absolute left-0 top-[7px] w-[7px] h-[7px] rounded-full ${i === 0 ? 'bg-accent' : 'bg-bg-main border border-text-faint'}`}
                      aria-hidden="true"
                    />
                    <p className="text-[13px] text-text-main line-clamp-2">{rev.message}</p>
                    <p className="font-mono text-2xs text-text-faint mt-0.5">
                      {rev.version != null && <>v{rev.version} · </>}
                      {rev.createdBy?.name || 'unknown'} · {new Date(rev.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>

      {/* Leave Workspace Modal */}
      <Modal
        isOpen={leaveModalOpen}
        onClose={() => {
          if (leaving) return;
          setLeaveModalOpen(false);
          setLeaveError(null);
        }}
        title="Leave workspace?"
      >
        <div className="space-y-4">
          <p className="text-sm text-text-main">
            You&apos;ll lose access to <span className="font-semibold">{workspace.name}</span> and its files right away.
          </p>
          <p className="text-xs text-text-muted">To come back, an owner or admin will need to invite you again.</p>
          {leaveError && (
            <div className="alert-error" role="alert">{leaveError}</div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setLeaveModalOpen(false)} disabled={leaving}>
              Cancel
            </Button>
            <Button variant="danger" icon={LogOut} onClick={handleLeave} loading={leaving}>
              Leave workspace
            </Button>
          </div>
        </div>
      </Modal>

      {/* Invite Member Modal */}
      <Modal
        isOpen={inviteModalOpen}
        onClose={() => {
          setInviteModalOpen(false);
          setInviteResult(null);
        }}
        title={`Invite to ${workspace.name}`}
      >
        {inviteResult ? (
          <div className="space-y-4">
            <div className="alert-success" role="status">
              Invitation sent to <span className="font-semibold">{inviteResult.email}</span>.
            </div>
            <p className="text-xs text-text-muted">
              {inviteResult.registered
                ? "They'll see a pop-up to accept it right away if they're online, or the next time they sign in."
                : "No account uses this email yet. They'll see the invitation as soon as they sign up with it."}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setInviteResult(null)}>
                Invite another
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setInviteModalOpen(false);
                  setInviteResult(null);
                }}
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInvite} className="space-y-5">
            <Input
              label="Email"
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="collaborator@example.com"
              required
              autoFocus
            />

            <div>
              <label htmlFor="invite-role" className="block text-[13px] font-medium text-text-main mb-1.5">
                Role
              </label>
              <select
                id="invite-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="field-select"
              >
                <option value="member">Member (Can edit and collaborate)</option>
                <option value="admin">Admin (Can manage files and members)</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={() => setInviteModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={inviting}>
                Send Invitation
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </AppLayout>
  );
}
