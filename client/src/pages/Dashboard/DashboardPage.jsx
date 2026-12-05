import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, ArrowRight, ChevronRight } from 'lucide-react';
import { workspaceApi } from '../../services/workspaceApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/layout/PageHeader';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';
import Input from '../../components/common/Input';

export default function DashboardPage() {
  const navigate = useNavigate();
  const [workspaces, setWorkspaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    template: 'javascript'
  });
  const [error, setError] = useState(null);

  const fetchWorkspaces = async () => {
    try {
      const data = await workspaceApi.list({ limit: 50 });
      setWorkspaces(data?.items || []);
    } catch (err) {
      console.error('Failed to load workspaces:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWorkspaces();
  }, []);

  const handleCreateWorkspace = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    setCreating(true);
    setError(null);

    try {
      const res = await workspaceApi.create(formData);
      setCreateModalOpen(false);
      navigate(`/workspaces/${res.workspace.id}`);
    } catch (err) {
      setError(err.message || 'Failed to create workspace.');
    } finally {
      setCreating(false);
    }
  };

  const TEMPLATES = [
    { id: 'javascript', label: 'Node.js', files: 'index.js · package.json · README.md' },
    { id: 'html-css-js', label: 'HTML / CSS / JS', files: 'index.html · styles.css · script.js' },
    { id: 'blank', label: 'Blank', files: 'main.js' }
  ];

  const formatUpdated = (date) => {
    const d = new Date(date);
    const days = Math.floor((Date.now() - d.getTime()) / 86400000);
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: days > 300 ? 'numeric' : undefined });
  };

  return (
    <AppLayout onNewWorkspace={() => setCreateModalOpen(true)}>
      <div className="max-w-5xl mx-auto">
        <PageHeader
          title="Workspaces"
          meta={!loading && workspaces.length > 0 ? <span className="font-mono text-xs text-text-faint">{workspaces.length}</span> : null}
          description="Projects you own or have joined. Open one to see its members and history, or jump straight into the editor."
          actions={
            !loading && workspaces.length > 0 ? (
              <Button variant="primary" icon={Plus} onClick={() => setCreateModalOpen(true)}>
                New workspace
              </Button>
            ) : null
          }
        />

        {loading ? (
          <div className="mt-2" aria-busy="true" aria-label="Loading workspaces">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-4 py-4 border-b border-border">
                <div className="h-4 w-48 rounded-[2px] bg-bg-raised animate-pulse" />
                <div className="h-3 flex-1 max-w-xs rounded-[2px] bg-bg-card animate-pulse" />
              </div>
            ))}
          </div>
        ) : workspaces.length === 0 ? (
          <div className="mt-10 grid gap-8 md:grid-cols-[1fr_auto] md:items-center border border-dashed border-border-strong rounded-surface p-8">
            <div>
              <p className="font-mono text-xs text-text-faint mb-3">
                <span className="text-text-muted">~/workspaces</span> is empty
              </p>
              <h2 className="text-lg font-semibold text-text-main">Start your first workspace</h2>
              <p className="mt-1.5 text-sm leading-6 text-text-muted max-w-md">
                Pick a starter template, then invite people by email from the workspace page. If someone has invited
                you, it will be waiting under <Link to="/invitations" className="text-text-main underline underline-offset-4 decoration-border-strong hover:decoration-accent">Invitations</Link>.
              </p>
            </div>
            <Button variant="primary" icon={Plus} onClick={() => setCreateModalOpen(true)}>
              New workspace
            </Button>
          </div>
        ) : (
          <div className="mt-2">
            <div className="hidden md:grid grid-cols-[minmax(0,1fr)_6rem_5rem_6rem_1.5rem] gap-4 py-2.5 border-b border-border label-mono">
              <span>Name</span>
              <span>Role</span>
              <span className="text-right">Members</span>
              <span className="text-right">Updated</span>
              <span />
            </div>
            <ul>
              {workspaces.map((ws) => (
                <li key={ws.id}>
                  <Link
                    to={`/workspaces/${ws.id}`}
                    className="group grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_6rem_5rem_6rem_1.5rem] gap-x-4 gap-y-1 items-center py-4 border-b border-border hover:bg-bg-card -mx-3 px-3 rounded-[2px] transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-text-main truncate group-hover:text-text-strong">{ws.name}</p>
                      <p className="text-[13px] text-text-muted truncate">{ws.description || <span className="text-text-faint">No description</span>}</p>
                    </div>
                    <span className="md:hidden row-span-2 self-center">
                      <ChevronRight className="w-4 h-4 text-text-faint" />
                    </span>
                    <span className="hidden md:block">
                      <span className="tag">{ws.role}</span>
                    </span>
                    <span className="hidden md:block text-right font-mono text-xs text-text-muted tabular-nums">{ws.memberCount}</span>
                    <span className="hidden md:block text-right font-mono text-xs text-text-muted">{formatUpdated(ws.updatedAt)}</span>
                    <span className="hidden md:flex justify-end text-text-faint group-hover:text-accent-fg transition-colors">
                      <ArrowRight className="w-4 h-4" />
                    </span>
                    <p className="md:hidden col-start-1 font-mono text-2xs text-text-faint">
                      {ws.role} · {ws.memberCount} {ws.memberCount === 1 ? 'member' : 'members'} · {formatUpdated(ws.updatedAt)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <Modal isOpen={createModalOpen} onClose={() => setCreateModalOpen(false)} title="New workspace">
        <form onSubmit={handleCreateWorkspace} className="space-y-5">
          {error && <div className="alert-error" role="alert">{error}</div>}

          <Input
            label="Name"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            placeholder="Real-time chat engine"
            required
            autoFocus
          />

          <Input
            label="Description"
            hint="optional"
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            placeholder="What are you building?"
          />

          <fieldset>
            <legend className="text-[13px] font-medium text-text-main mb-2">Starter files</legend>
            <div className="rounded-surface border border-border divide-y divide-border overflow-hidden">
              {TEMPLATES.map((tpl) => {
                const checked = formData.template === tpl.id;
                return (
                  <label
                    key={tpl.id}
                    className={`flex items-start gap-3 px-3 py-2.5 cursor-pointer transition-colors ${
                      checked ? 'bg-bg-raised' : 'hover:bg-bg-raised/50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="template"
                      value={tpl.id}
                      checked={checked}
                      onChange={() => setFormData({ ...formData, template: tpl.id })}
                      className="mt-1 accent-[rgb(var(--c-accent))]"
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium text-text-main">{tpl.label}</span>
                      <span className="block font-mono text-2xs text-text-faint truncate">{tpl.files}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={creating}>
              Create workspace
            </Button>
          </div>
        </form>
      </Modal>
    </AppLayout>
  );
}
