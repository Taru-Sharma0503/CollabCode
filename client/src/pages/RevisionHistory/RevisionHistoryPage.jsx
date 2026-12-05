import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, RotateCcw, GitCompare, ArrowLeftRight, CheckCircle2 } from 'lucide-react';
import { revisionApi } from '../../services/revisionApi';
import { workspaceApi } from '../../services/workspaceApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/layout/PageHeader';
import Button from '../../components/common/Button';
import DiffViewer from '../../components/DiffViewer/DiffViewer';
import { useToast } from '../../context/ToastContext';

export default function RevisionHistoryPage() {
  const toast = useToast();
  const { workspaceId } = useParams();

  const [workspace, setWorkspace] = useState(null);
  const [revisions, setRevisions] = useState([]);
  const [loading, setLoading] = useState(true);

  // Selected for comparison
  const [fromRevId, setFromRevId] = useState(null);
  const [toRevId, setToRevId] = useState(null);
  const [diffFiles, setDiffFiles] = useState([]);
  const [selectedFileIdx, setSelectedFileIdx] = useState(0);
  const [comparing, setComparing] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    async function loadData() {
      try {
        const [wsData, revsData] = await Promise.all([
          workspaceApi.getById(workspaceId),
          revisionApi.list(workspaceId, { limit: 50 })
        ]);
        setWorkspace(wsData.workspace);
        const items = revsData.items || [];
        setRevisions(items);

        if (items.length >= 2) {
          setFromRevId(items[1].id || items[1]._id);
          setToRevId(items[0].id || items[0]._id);
        } else if (items.length === 1) {
          setToRevId(items[0].id || items[0]._id);
        }
      } catch (err) {
        console.error('Failed to load revisions:', err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [workspaceId]);

  useEffect(() => {
    // Ignore responses of comparisons that were superseded by a newer selection
    let cancelled = false;

    async function compare() {
      if (!fromRevId || !toRevId || fromRevId === toRevId) {
        setDiffFiles([]);
        return;
      }

      setComparing(true);
      try {
        const res = await revisionApi.compare(workspaceId, fromRevId, toRevId);
        if (cancelled) return;
        setDiffFiles(res.files || []);
        setSelectedFileIdx(0);
      } catch (err) {
        if (cancelled) return;
        console.warn('Comparison failed:', err.message);
        setDiffFiles([]);
      } finally {
        if (!cancelled) setComparing(false);
      }
    }

    compare();
    return () => {
      cancelled = true;
    };
  }, [fromRevId, toRevId, workspaceId]);

  const handleSelectBase = (id) => {
    if (toRevId === id) {
      setToRevId(fromRevId);
    }
    setFromRevId(id);
  };

  const handleSelectTarget = (id) => {
    if (fromRevId === id) {
      setFromRevId(toRevId);
    }
    setToRevId(id);
  };

  const handleSwap = () => {
    if (!fromRevId || !toRevId) return;
    const temp = fromRevId;
    setFromRevId(toRevId);
    setToRevId(temp);
  };

  const handleCompareWithPrevious = (targetId, baseId) => {
    setToRevId(targetId);
    setFromRevId(baseId);
  };

  // Restoring overwrites everyone's files, so the server only allows admins and the owner.
  const canRestore = workspace?.role === 'owner' || workspace?.role === 'admin';

  const handleRestore = async (revisionId) => {
    if (!window.confirm('Restore workspace to this historical version? Current changes will be automatically backed up.')) {
      return;
    }

    setRestoring(true);
    try {
      await revisionApi.restore(workspaceId, revisionId, workspace?.version);
      toast.success('Workspace restored. Reloading...');
      // Give the confirmation a moment to show before reloading the restored files
      setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      toast.error(err.message || 'Restore failed.');
    } finally {
      setRestoring(false);
    }
  };

  const fromRev = revisions.find((r) => (r.id || r._id) === fromRevId);
  const toRev = revisions.find((r) => (r.id || r._id) === toRevId);

  const pickBtn = (active, kind) =>
    `h-6 px-2 rounded-[2px] font-mono text-2xs transition-colors ${
      active
        ? kind === 'target'
          ? 'bg-accent text-accent-ink'
          : 'bg-text-muted text-bg-main'
        : 'text-text-faint border border-border hover:text-text-main hover:border-border-strong'
    }`;

  const statusColor = (st) => (st === 'added' ? 'text-success' : st === 'deleted' ? 'text-error' : 'text-warning');

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto">
        <PageHeader
          trail={[
            { label: 'workspaces', to: '/dashboard' },
            { label: workspace?.name || '…', to: `/workspaces/${workspaceId}` },
            { label: 'history' }
          ]}
          title="Revision history"
          description="Choose a base and a target snapshot to compare them file by file."
          actions={
            <>
              {fromRev && toRev && (
                <div className="inline-flex items-center h-9 rounded-surface border border-border font-mono text-xs">
                  <span className="px-3 text-text-muted">
                    v{fromRev.version} <span className="text-text-faint">→</span>{' '}
                    <span className="text-accent-fg">v{toRev.version}</span>
                  </span>
                  <button
                    onClick={handleSwap}
                    className="h-full px-2.5 border-l border-border text-text-faint hover:text-text-main hover:bg-bg-raised transition-colors"
                    title="Swap base and target"
                    aria-label="Swap base and target"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <Link to={`/workspaces/${workspaceId}/editor`}>
                <Button variant="secondary" icon={ArrowLeft}>
                  Editor
                </Button>
              </Link>
            </>
          }
        />

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-[20rem_minmax(0,1fr)] gap-6">
          {/* Timeline */}
          <section aria-labelledby="timeline-h" className="min-w-0">
            <div className="flex items-center justify-between mb-2">
              <h2 id="timeline-h" className="text-sm font-semibold text-text-main">
                Snapshots <span className="ml-1 font-mono text-xs font-normal text-text-faint">{revisions.length}</span>
              </h2>
              {revisions.length > 0 && <span className="label-mono">newest first</span>}
            </div>

            <div className="border border-border rounded-surface bg-bg-card max-h-[70vh] overflow-y-auto">
              {loading ? (
                <p className="p-4 font-mono text-xs text-text-faint">loading…</p>
              ) : revisions.length === 0 ? (
                <p className="p-4 text-xs leading-5 text-text-muted">
                  No revisions yet. Use <span className="text-text-main">Save revision</span> in the editor to create one.
                </p>
              ) : (
                <ol className="divide-y divide-border">
                  {revisions.map((rev, idx) => {
                    const rId = rev.id || rev._id;
                    const isFrom = fromRevId === rId;
                    const isTo = toRevId === rId;
                    const prev = revisions[idx + 1];

                    return (
                      <li
                        key={rId}
                        className={`relative px-3.5 py-3 space-y-2 ${isTo || isFrom ? 'bg-bg-raised' : ''} ${
                          isTo ? 'before:absolute before:left-0 before:inset-y-0 before:w-[2px] before:bg-accent' : ''
                        } ${isFrom ? 'before:absolute before:left-0 before:inset-y-0 before:w-[2px] before:bg-text-muted' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-2xs text-text-faint">
                              <span className={isTo ? 'text-accent-fg' : 'text-text-muted'}>v{rev.version}</span>
                              {' · '}
                              {rev.createdBy?.name || 'unknown'}
                            </p>
                            <h3 className="mt-0.5 text-[13px] leading-5 font-medium text-text-main">{rev.message}</h3>
                            <p className="font-mono text-2xs text-text-faint mt-0.5">
                              {new Date(rev.createdAt).toLocaleString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </p>
                          </div>
                          {canRestore && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleRestore(rId)}
                              loading={restoring}
                              icon={RotateCcw}
                              className="shrink-0 -mr-1.5"
                              title={`Restore the workspace to v${rev.version}`}
                            >
                              Restore
                            </Button>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <button type="button" onClick={() => handleSelectBase(rId)} aria-pressed={isFrom} className={pickBtn(isFrom, 'base')}>
                              base
                            </button>
                            <button type="button" onClick={() => handleSelectTarget(rId)} aria-pressed={isTo} className={pickBtn(isTo, 'target')}>
                              target
                            </button>
                          </div>

                          {prev && (
                            <button
                              type="button"
                              onClick={() => handleCompareWithPrevious(rId, prev.id || prev._id)}
                              className="inline-flex items-center gap-1 font-mono text-2xs text-text-faint hover:text-text-main transition-colors"
                              title={`Compare v${rev.version} with previous v${prev.version}`}
                            >
                              <GitCompare className="w-3 h-3" />
                              vs v{prev.version}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </section>

          {/* Diff */}
          <section aria-labelledby="diff-h" className="min-w-0 flex flex-col h-[70vh] min-h-[420px] lg:mt-0">
            <div className="flex items-center justify-between gap-4 mb-2 min-w-0">
              <h2 id="diff-h" className="text-sm font-semibold text-text-main shrink-0">
                Changed files <span className="ml-1 font-mono text-xs font-normal text-text-faint">{diffFiles.length}</span>
              </h2>
            </div>

            <div className="flex-1 min-h-0 flex flex-col border border-border rounded-surface overflow-hidden bg-bg-card">
              {diffFiles.length > 0 && !comparing && fromRevId !== toRevId && (
                <div className="flex items-stretch gap-0 overflow-x-auto border-b border-border bg-bg-main shrink-0" role="tablist" aria-label="Changed files">
                  {diffFiles.map((file, idx) => (
                    <button
                      key={idx}
                      role="tab"
                      aria-selected={selectedFileIdx === idx}
                      onClick={() => setSelectedFileIdx(idx)}
                      className={`relative shrink-0 flex items-center gap-2 h-9 px-3 border-r border-border font-mono text-xs transition-colors ${
                        selectedFileIdx === idx
                          ? 'bg-bg-card text-text-main before:absolute before:top-0 before:inset-x-0 before:h-[2px] before:bg-accent'
                          : 'text-text-faint hover:text-text-main'
                      }`}
                    >
                      {file.name}
                      <span className={`text-2xs ${statusColor(file.status)}`}>
                        {file.status === 'added' ? 'A' : file.status === 'deleted' ? 'D' : 'M'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex-1 min-h-0">
                {comparing ? (
                  <div className="h-full flex items-center justify-center font-mono text-xs text-text-faint">computing diff…</div>
                ) : !fromRevId || !toRevId ? (
                  <div className="h-full flex items-center justify-center p-6">
                    <p className="max-w-xs text-xs leading-5 text-text-muted">
                      Mark one snapshot as <span className="font-mono text-text-main">base</span> and another as{' '}
                      <span className="font-mono text-accent-fg">target</span> to see what changed between them.
                    </p>
                  </div>
                ) : fromRevId === toRevId ? (
                  <div className="h-full flex items-center justify-center p-6">
                    <p className="max-w-xs text-xs leading-5 text-text-muted">
                      Base and target are both v{fromRev?.version}. Pick two different snapshots to compare.
                    </p>
                  </div>
                ) : diffFiles.length === 0 ? (
                  <div className="h-full flex items-center justify-center p-6">
                    <div className="max-w-xs text-xs leading-5">
                      <p className="font-medium text-text-main flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-success" /> Identical
                      </p>
                      <p className="text-text-muted mt-1">
                        Every file in v{fromRev?.version} and v{toRev?.version} has the same contents.
                      </p>
                    </div>
                  </div>
                ) : (
                  <DiffViewer
                    fileName={diffFiles[selectedFileIdx]?.name}
                    oldCode={diffFiles[selectedFileIdx]?.oldContent || ''}
                    newCode={diffFiles[selectedFileIdx]?.newContent || ''}
                    language={diffFiles[selectedFileIdx]?.language}
                    status={diffFiles[selectedFileIdx]?.status}
                  />
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </AppLayout>
  );
}
