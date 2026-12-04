import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { History, ArrowLeft, RotateCcw, GitCompare, Clock, User, ArrowLeftRight, CheckCircle2 } from 'lucide-react';
import { revisionApi } from '../../services/revisionApi';
import { workspaceApi } from '../../services/workspaceApi';
import AppLayout from '../../components/layout/AppLayout';
import Card from '../../components/common/Card';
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

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <Link to={`/workspaces/${workspaceId}/editor`}>
              <Button variant="secondary" size="sm" icon={ArrowLeft}>
                Back to Editor
              </Button>
            </Link>
            <div>
              <h1 className="text-xl font-bold text-text-main flex items-center space-x-2">
                <History className="w-5 h-5 text-accent" />
                <span>Revision History & Diffs</span>
              </h1>
              <p className="text-xs text-text-muted">Compare snapshots and restore previous checkpoints</p>
            </div>
          </div>

          {/* Comparison summary status in top bar */}
          {fromRev && toRev && (
            <div className="flex items-center space-x-2 text-xs">
              <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-bg-card border border-border">
                <span className="text-text-muted">Base:</span>
                <span className="font-bold text-text-main">v{fromRev.version}</span>
                <span className="text-text-muted">➔</span>
                <span className="text-text-muted">Target:</span>
                <span className="font-bold text-accent">v{toRev.version}</span>
              </div>
              <button
                onClick={handleSwap}
                className="px-2.5 py-1.5 rounded bg-bg-card border border-border text-text-muted hover:text-text-main hover:bg-border-hover/50 text-xs transition-colors flex items-center space-x-1.5"
                title="Swap Base and Target"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-accent" />
                <span>Swap</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Revisions Timeline */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-text-main">Timeline Snapshots ({revisions.length})</h2>
              {revisions.length > 0 && (
                <span className="text-[11px] text-text-muted">Newest to oldest</span>
              )}
            </div>

            <Card className="divide-y divide-border/60 p-0 overflow-hidden max-h-[75vh] overflow-y-auto">
              {revisions.length === 0 ? (
                <div className="p-6 text-center text-xs text-text-muted">
                  No revisions yet. Click &quot;Save Revision&quot; inside the editor to create snapshots.
                </div>
              ) : (
                revisions.map((rev, idx) => {
                  const rId = rev.id || rev._id;
                  const isFrom = fromRevId === rId;
                  const isTo = toRevId === rId;

                  return (
                    <div
                      key={rId}
                      className={`p-4 space-y-2.5 transition-colors ${
                        isTo ? 'bg-accent/15 border-l-4 border-accent' :
                        isFrom ? 'bg-border-hover/40 border-l-4 border-text-muted' : 'hover:bg-bg-editor/40'
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center space-x-2">
                            <span className="text-[11px] font-bold text-accent bg-accent/20 px-1.5 py-0.5 rounded">
                              v{rev.version}
                            </span>
                            {isTo && (
                              <span className="text-[10px] font-semibold text-accent bg-accent/20 px-1.5 py-0.5 rounded">
                                Target (To)
                              </span>
                            )}
                            {isFrom && (
                              <span className="text-[10px] font-semibold text-text-muted bg-border px-1.5 py-0.5 rounded">
                                Base (From)
                              </span>
                            )}
                          </div>
                          <h4 className="text-xs font-semibold text-text-main mt-1">{rev.message}</h4>
                        </div>
                        {canRestore && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleRestore(rId)}
                          loading={restoring}
                          icon={RotateCcw}
                          className="text-[11px] hover:text-warning"
                        >
                          Restore
                        </Button>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-text-muted">
                        <span className="flex items-center space-x-1">
                          <User className="w-3 h-3" />
                          <span>{rev.createdBy?.name || 'User'}</span>
                        </span>
                        <span className="flex items-center space-x-1">
                          <Clock className="w-3 h-3" />
                          <span>{new Date(rev.createdAt).toLocaleString()}</span>
                        </span>
                      </div>

                      {/* Action buttons: Base, Target, and Compare with previous */}
                      <div className="flex items-center justify-between pt-1 border-t border-border/40 text-[11px]">
                        <div className="flex items-center space-x-1.5">
                          <button
                            type="button"
                            onClick={() => handleSelectBase(rId)}
                            className={`px-2 py-1 rounded transition-colors text-xs ${
                              isFrom
                                ? 'bg-text-muted text-bg-main font-bold shadow-sm'
                                : 'bg-bg-card text-text-muted hover:text-text-main border border-border hover:border-text-muted'
                            }`}
                          >
                            {isFrom ? '✓ Base' : 'Set as Base'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectTarget(rId)}
                            className={`px-2 py-1 rounded transition-colors text-xs ${
                              isTo
                                ? 'bg-accent text-white font-bold shadow-sm'
                                : 'bg-bg-card text-text-muted hover:text-text-main border border-border hover:border-accent'
                            }`}
                          >
                            {isTo ? '✓ Target' : 'Set as Target'}
                          </button>
                        </div>

                        {idx < revisions.length - 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              handleCompareWithPrevious(rId, revisions[idx + 1].id || revisions[idx + 1]._id)
                            }
                            className="text-accent hover:underline text-[11px] flex items-center space-x-1 font-medium"
                            title={`Compare v${rev.version} with previous v${revisions[idx + 1].version}`}
                          >
                            <GitCompare className="w-3 h-3" />
                            <span>vs v{revisions[idx + 1].version}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </Card>
          </div>

          {/* Right: Diff Viewer */}
          <div className="lg:col-span-2 space-y-3 h-[75vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-text-main flex items-center space-x-2">
                <GitCompare className="w-4 h-4 text-accent" />
                <span>Changed Files ({diffFiles.length})</span>
              </h2>

              {diffFiles.length > 0 && (
                <div className="flex items-center space-x-1 overflow-x-auto max-w-md">
                  {diffFiles.map((file, idx) => {
                    const badgeColor =
                      file.status === 'added'
                        ? 'text-emerald-400'
                        : file.status === 'deleted'
                        ? 'text-rose-400'
                        : 'text-amber-400';

                    return (
                      <button
                        key={idx}
                        onClick={() => setSelectedFileIdx(idx)}
                        className={`px-2.5 py-1 rounded text-xs transition-colors flex items-center space-x-1.5 shrink-0 ${
                          selectedFileIdx === idx
                            ? 'bg-accent/20 text-accent font-semibold border border-accent/40 shadow-sm'
                            : 'bg-bg-card border border-border text-text-muted hover:text-text-main'
                        }`}
                      >
                        <span>{file.name}</span>
                        <span className={`text-[10px] font-bold uppercase ${badgeColor}`}>
                          {file.status}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex-1 bg-bg-card border border-border rounded-surface overflow-hidden">
              {comparing ? (
                <div className="h-full flex items-center justify-center text-xs text-text-muted">
                  Calculating line diffs...
                </div>
              ) : !fromRevId || !toRevId ? (
                <div className="h-full flex items-center justify-center text-xs text-text-muted p-6 text-center">
                  Select Base (From) and Target (To) revisions on the left to inspect file differences.
                </div>
              ) : fromRevId === toRevId ? (
                <div className="h-full flex items-center justify-center text-xs text-text-muted p-6 text-center">
                  Base and Target are the same revision (v{fromRev?.version}). Select two different revisions to compare.
                </div>
              ) : diffFiles.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-xs text-text-muted p-6 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400 opacity-80" />
                  <p className="font-medium text-text-main">No file changes detected</p>
                  <p>All files in Revision v{fromRev?.version} and v{toRev?.version} have identical contents.</p>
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
        </div>
      </div>
    </AppLayout>
  );
}
