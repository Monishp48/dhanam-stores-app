import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  CloudUpload,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  FolderOpen,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import { formatDateTimeIST, getAuthToken, todayIST } from '../lib/api';
import {
  deleteDriveFile,
  downloadDriveFile,
  DriveAuthRequiredError,
  findOrCreateDriveFolder,
  getDriveAccessToken,
  initDriveAuth,
  listDriveFiles,
  overwriteDriveFile,
  renameDriveFile,
  signInToGoogleDrive,
  signOutGoogleDrive,
  uploadFileToDrive,
  type DriveFileItem,
} from '../lib/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';
import { EmptyState, Modal, useToast } from './UiPrimitives';

type PendingDriveMutation =
  | { type: 'delete'; file: DriveFileItem }
  | { type: 'rename'; file: DriveFileItem; newName: string }
  | { type: 'overwrite_backup'; file: DriveFileItem };

function formatFileSize(bytesStr?: string): string {
  const bytes = Number(bytesStr || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GoogleDriveBackupPanel() {
  const { notify } = useToast();
  const [driveUser, setDriveUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [signingIn, setSigningIn] = useState(false);

  const [scopeMode, setScopeMode] = useState<'store_folder' | 'all_drive'>('store_folder');
  const [backupFolder, setBackupFolder] = useState<DriveFileItem | null>(null);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Rename input state + explicit confirmation dialog state
  const [renameTarget, setRenameTarget] = useState<DriveFileItem | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [pendingMutation, setPendingMutation] = useState<PendingDriveMutation | null>(null);
  const [executingMutation, setExecutingMutation] = useState(false);

  const loadFiles = useCallback(
    async (explicitFolder?: DriveFileItem | null, explicitSearch?: string) => {
      const token = await getDriveAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setLoadingFiles(true);
      try {
        let folder = explicitFolder ?? backupFolder;
        if (scopeMode === 'store_folder' && !folder) {
          folder = await findOrCreateDriveFolder('Dhanam Stores Backups');
          setBackupFolder(folder);
        }
        const results = await listDriveFiles({
          folderId: scopeMode === 'store_folder' ? folder?.id : undefined,
          searchQuery: explicitSearch ?? searchQuery,
          pageSize: 30,
        });
        setFiles(results);
        setNeedsAuth(false);
      } catch (err: any) {
        if (err instanceof DriveAuthRequiredError) {
          setNeedsAuth(true);
          setFiles([]);
        }
        notify(err?.message || 'Could not load Google Drive files.', 'error');
      } finally {
        setLoadingFiles(false);
      }
    },
    [backupFolder, scopeMode, searchQuery, notify]
  );

  useEffect(() => {
    const unsub = initDriveAuth(
      (user) => {
        setDriveUser(user);
        setNeedsAuth(false);
      },
      () => {
        setDriveUser(null);
        setNeedsAuth(true);
        setFiles([]);
        setBackupFolder(null);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!needsAuth) {
      void loadFiles();
    }
  }, [needsAuth, scopeMode]);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      const res = await signInToGoogleDrive();
      setDriveUser(res.user);
      setNeedsAuth(false);
      const folder = await findOrCreateDriveFolder('Dhanam Stores Backups');
      setBackupFolder(folder);
      notify(`Connected Google Drive (${res.user.email || res.user.displayName || 'Google Account'}).`, 'success');
      await loadFiles(folder, searchQuery);
    } catch (err: any) {
      notify(err?.message || 'Google Drive sign-in was cancelled or failed.', 'error');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleDrive();
    setDriveUser(null);
    setNeedsAuth(true);
    setFiles([]);
    setBackupFolder(null);
    notify('Disconnected Google Drive session.', 'info');
  };

  const fetchStoreBackupPayload = async (): Promise<string> => {
    const storeJwt = getAuthToken();
    const res = await fetch('/api/backup/export', {
      headers: storeJwt ? { Authorization: `Bearer ${storeJwt}` } : {},
    });
    if (!res.ok) {
      throw new Error('Could not export store backup from the Dhanam Stores server.');
    }
    return await res.text();
  };

  const handleBackupStoreToDrive = async () => {
    setBackingUp(true);
    try {
      const folder = backupFolder || (await findOrCreateDriveFolder('Dhanam Stores Backups'));
      setBackupFolder(folder);
      const jsonText = await fetchStoreBackupPayload();
      const stamp = `${todayIST()}_${new Date().toTimeString().slice(0, 5).replace(':', '')}`;
      const fileName = `dhanam-stores-backup-${stamp}.json`;
      await uploadFileToDrive({
        name: fileName,
        mimeType: 'application/json',
        content: jsonText,
        folderId: folder.id,
      });
      notify(`Uploaded ${fileName} to Google Drive ("Dhanam Stores Backups").`, 'success');
      await loadFiles(folder, searchQuery);
    } catch (err: any) {
      if (err instanceof DriveAuthRequiredError) setNeedsAuth(true);
      notify(err?.message || 'Failed to upload backup to Google Drive.', 'error');
    } finally {
      setBackingUp(false);
    }
  };

  const handleUploadLocalFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    try {
      const folder = backupFolder || (await findOrCreateDriveFolder('Dhanam Stores Backups'));
      setBackupFolder(folder);
      await uploadFileToDrive({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        content: file,
        folderId: scopeMode === 'store_folder' ? folder.id : undefined,
      });
      notify(`Uploaded "${file.name}" to Google Drive.`, 'success');
      await loadFiles(folder, searchQuery);
    } catch (err: any) {
      if (err instanceof DriveAuthRequiredError) setNeedsAuth(true);
      notify(err?.message || 'Could not upload file to Google Drive.', 'error');
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  const handleConfirmMutation = async () => {
    if (!pendingMutation) return;
    setExecutingMutation(true);
    try {
      if (pendingMutation.type === 'delete') {
        await deleteDriveFile(pendingMutation.file.id);
        notify(`Deleted "${pendingMutation.file.name}" from Google Drive.`, 'info');
      } else if (pendingMutation.type === 'rename') {
        await renameDriveFile(pendingMutation.file.id, pendingMutation.newName);
        notify(`Renamed file to "${pendingMutation.newName}".`, 'success');
      } else if (pendingMutation.type === 'overwrite_backup') {
        const jsonText = await fetchStoreBackupPayload();
        await overwriteDriveFile(pendingMutation.file.id, 'application/json', jsonText);
        notify(`Updated "${pendingMutation.file.name}" with latest store backup.`, 'success');
      }
      setPendingMutation(null);
      await loadFiles();
    } catch (err: any) {
      if (err instanceof DriveAuthRequiredError) setNeedsAuth(true);
      notify(err?.message || 'Google Drive operation failed.', 'error');
    } finally {
      setExecutingMutation(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Cloud className="w-5 h-5 text-[#5B21B6]" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Google Drive Cloud Backup &amp; Archive</h2>
            <p className="text-xs text-slate-500">
              Back up store databases, invoices, and spreadsheets directly to your Google Drive.
            </p>
          </div>
        </div>

        {needsAuth ? (
          <GoogleSignInButton onClick={handleSignIn} disabled={signingIn} label={signingIn ? 'Connecting...' : 'Sign in with Google'} />
        ) : (
          <div className="flex items-center gap-2.5">
            <div className="text-right hidden sm:block">
              <p className="text-xs font-medium text-slate-900">{driveUser?.displayName || 'Google Account'}</p>
              <p className="text-[11px] text-slate-500">{driveUser?.email}</p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 hover:border-red-200"
            >
              <LogOut className="w-3.5 h-3.5" />
              Disconnect
            </button>
          </div>
        )}
      </div>

      {needsAuth ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
          <p className="leading-relaxed">
            Sign in with your Google account to save automated JSON store backups, upload receipts or price sheets, and browse files in your Google Drive. Access stays strictly in memory for your active browser session.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleBackupStoreToDrive}
                disabled={backingUp}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-medium"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                {backingUp ? 'Uploading Backup...' : 'Save JSON Backup to Drive'}
              </button>

              <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#5B21B6]" />
                {uploadingFile ? 'Uploading...' : 'Upload Document'}
                <input type="file" className="hidden" disabled={uploadingFile} onChange={handleUploadLocalFile} />
              </label>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 text-xs">
                <button
                  type="button"
                  onClick={() => setScopeMode('store_folder')}
                  className={`h-7 px-2.5 rounded-md font-medium transition-colors ${
                    scopeMode === 'store_folder' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Dhanam Backups
                </button>
                <button
                  type="button"
                  onClick={() => setScopeMode('all_drive')}
                  className={`h-7 px-2.5 rounded-md font-medium transition-colors ${
                    scopeMode === 'all_drive' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  All Drive Files
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void loadFiles(backupFolder, searchQuery);
                    }
                  }}
                  placeholder="Search Drive files..."
                  className="h-9 pl-8 pr-3 text-xs border border-slate-300 rounded-lg w-44 sm:w-56"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadFiles(backupFolder, searchQuery)}
                disabled={loadingFiles}
                className="h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs text-slate-700 inline-flex items-center gap-1"
                title="Refresh Drive files"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          {/* Files Table */}
          {loadingFiles ? (
            <div className="py-8 text-center text-xs text-slate-500 border border-slate-200 rounded-lg">
              Loading files from Google Drive...
            </div>
          ) : files.length === 0 ? (
            <div className="border border-slate-200 rounded-lg">
              <EmptyState
                icon={<FolderOpen className="w-5 h-5" />}
                title={scopeMode === 'store_folder' ? 'No backups in Dhanam Stores Backups yet' : 'No matching Drive files'}
                description='Click "Save JSON Backup to Drive" above to create your first cloud backup.'
              />
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">File Name</th>
                    <th className="px-4 py-2.5 text-left font-medium">Size</th>
                    <th className="px-4 py-2.5 text-left font-medium">Modified</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {files.map((f) => {
                    const isJsonBackup =
                      f.mimeType === 'application/json' || f.name.toLowerCase().endsWith('.json');
                    return (
                      <tr key={f.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-3.5 h-3.5 text-[#5B21B6] shrink-0" />
                            <span className="font-medium text-slate-900 truncate max-w-xs">{f.name}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{formatFileSize(f.size)}</td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {f.modifiedTime ? formatDateTimeIST(f.modifiedTime) : '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void downloadDriveFile(f)}
                              className="h-7 px-2 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 inline-flex items-center gap-1"
                              title="Download file"
                            >
                              <Download className="w-3 h-3" />
                              Download
                            </button>
                            {f.webViewLink && (
                              <a
                                href={f.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="h-7 px-2 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 inline-flex items-center gap-1"
                                title="Open in Google Drive"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {isJsonBackup && (
                              <button
                                type="button"
                                onClick={() => setPendingMutation({ type: 'overwrite_backup', file: f })}
                                className="h-7 px-2 rounded border border-amber-200 bg-amber-50/60 hover:bg-amber-100 text-amber-900 inline-flex items-center gap-1"
                                title="Overwrite with latest store backup"
                              >
                                Update
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setRenameTarget(f);
                                setRenameDraft(f.name);
                              }}
                              className="h-7 px-2 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 inline-flex items-center"
                              title="Rename file"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingMutation({ type: 'delete', file: f })}
                              className="h-7 px-2 rounded border border-red-200 hover:bg-red-50 text-red-700 inline-flex items-center"
                              title="Delete file"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Rename Input Modal -> Routes to Confirmation Modal before patching */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename Google Drive File"
        subtitle={renameTarget ? `Current name: ${renameTarget.name}` : ''}
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">New File Name</label>
            <input
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRenameTarget(null)}
              className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!renameDraft.trim() || renameDraft.trim() === renameTarget?.name}
              onClick={() => {
                if (!renameTarget) return;
                setPendingMutation({
                  type: 'rename',
                  file: renameTarget,
                  newName: renameDraft.trim(),
                });
                setRenameTarget(null);
              }}
              className="h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-50 text-white text-xs font-medium"
            >
              Continue
            </button>
          </div>
        </div>
      </Modal>

      {/* Mandatory Explicit User Confirmation Modal for All Mutating / Destructive Drive Calls */}
      <Modal
        open={Boolean(pendingMutation)}
        onClose={() => !executingMutation && setPendingMutation(null)}
        title={
          pendingMutation?.type === 'delete'
            ? 'Confirm Delete from Google Drive'
            : pendingMutation?.type === 'overwrite_backup'
            ? 'Confirm Overwrite Google Drive File'
            : 'Confirm Rename Google Drive File'
        }
      >
        {pendingMutation && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                {pendingMutation.type === 'delete' && (
                  <>
                    <p className="font-semibold">
                      Permanently delete "{pendingMutation.file.name}" from Google Drive?
                    </p>
                    <p>This action removes the file from your Google Drive account and cannot be undone.</p>
                  </>
                )}
                {pendingMutation.type === 'rename' && (
                  <>
                    <p className="font-semibold">Rename file on Google Drive?</p>
                    <p>
                      "{pendingMutation.file.name}" will be renamed to{' '}
                      <strong>"{pendingMutation.newName}"</strong>.
                    </p>
                  </>
                )}
                {pendingMutation.type === 'overwrite_backup' && (
                  <>
                    <p className="font-semibold">
                      Overwrite "{pendingMutation.file.name}" with the current store backup?
                    </p>
                    <p>The previous contents of this Drive file will be replaced with the latest store data.</p>
                  </>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={executingMutation}
                onClick={() => setPendingMutation(null)}
                className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executingMutation}
                onClick={() => void handleConfirmMutation()}
                className={`h-9 px-4 rounded-lg text-white text-xs font-medium ${
                  pendingMutation.type === 'delete'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#5B21B6] hover:bg-[#4C1D95]'
                } disabled:opacity-60`}
              >
                {executingMutation
                  ? 'Applying...'
                  : pendingMutation.type === 'delete'
                  ? 'Confirm Delete'
                  : pendingMutation.type === 'overwrite_backup'
                  ? 'Confirm Overwrite'
                  : 'Confirm Rename'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
