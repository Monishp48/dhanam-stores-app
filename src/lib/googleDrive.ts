import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
] as const;

const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory token cache (never stored in localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export class DriveAuthRequiredError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in with Google again.') {
    super(message);
    this.name = 'DriveAuthRequiredError';
  }
}

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function signInToGoogleDrive(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Drive access token. Please allow Drive permissions in the popup.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function getDriveAccessToken(): Promise<string | null> {
  return cachedAccessToken;
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  parents?: string[];
}

function requireToken(): string {
  if (!cachedAccessToken) {
    throw new DriveAuthRequiredError('Please sign in with Google to access Google Drive.');
  }
  return cachedAccessToken;
}

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = requireToken();
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new DriveAuthRequiredError('Your Google Drive access token has expired. Please sign in again.');
  }
  if (!res.ok) {
    let errText = `Google Drive request failed (${res.status})`;
    try {
      const json = await res.json();
      if (json?.error?.message) errText = String(json.error.message);
    } catch {
      // ignore JSON parse errors
    }
    throw new Error(errText);
  }
  return res;
}

export async function findOrCreateDriveFolder(folderName = 'Dhanam Stores Backups'): Promise<DriveFileItem> {
  const escaped = folderName.replace(/'/g, "\\'");
  const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${escaped}' and trashed = false`;
  const searchParams = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    pageSize: '5',
  });
  const listRes = await driveFetch(`https://www.googleapis.com/drive/v3/files?${searchParams.toString()}`);
  const listJson = (await listRes.json()) as { files?: DriveFileItem[] };
  if (listJson.files && listJson.files.length > 0) {
    return listJson.files[0];
  }

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,modifiedTime,webViewLink', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  return (await createRes.json()) as DriveFileItem;
}

export async function listDriveFiles(opts: {
  searchQuery?: string;
  folderId?: string;
  pageSize?: number;
} = {}): Promise<DriveFileItem[]> {
  const clauses = ['trashed = false'];
  if (opts.folderId) {
    clauses.push(`'${opts.folderId.replace(/'/g, "\\'")}' in parents`);
  }
  if (opts.searchQuery && opts.searchQuery.trim()) {
    const clean = opts.searchQuery.trim().replace(/'/g, "\\'");
    clauses.push(`name contains '${clean}'`);
  }
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    orderBy: 'modifiedTime desc',
    pageSize: String(opts.pageSize || 30),
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink,parents)',
  });
  const res = await driveFetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`);
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files || [];
}

export async function uploadFileToDrive(params: {
  name: string;
  mimeType: string;
  content: Blob | string;
  folderId?: string;
}): Promise<DriveFileItem> {
  const metadata: Record<string, unknown> = {
    name: params.name,
    mimeType: params.mimeType,
  };
  if (params.folderId) {
    metadata.parents = [params.folderId];
  }

  const formData = new FormData();
  formData.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  const contentBlob =
    params.content instanceof Blob
      ? params.content
      : new Blob([params.content], { type: params.mimeType });
  formData.append('file', contentBlob, params.name);

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink,parents',
    {
      method: 'POST',
      body: formData,
    }
  );
  return (await res.json()) as DriveFileItem;
}

export async function overwriteDriveFile(
  fileId: string,
  mimeType: string,
  content: Blob | string
): Promise<DriveFileItem> {
  const body = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const res = await driveFetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': mimeType },
      body,
    }
  );
  return (await res.json()) as DriveFileItem;
}

export async function renameDriveFile(fileId: string, newName: string): Promise<DriveFileItem> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName }),
    }
  );
  return (await res.json()) as DriveFileItem;
}

export async function deleteDriveFile(fileId: string): Promise<void> {
  await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
}

export async function downloadDriveFile(file: DriveFileItem): Promise<void> {
  const isGoogleDoc = file.mimeType.startsWith('application/vnd.google-apps.');
  if (isGoogleDoc && file.webViewLink) {
    window.open(file.webViewLink, '_blank', 'noopener,noreferrer');
    return;
  }
  const res = await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`);
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = file.name || 'drive-file';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(objectUrl);
}
