# SYNCPDF Architecture

## 1. Overview

SYNCPDF is a cross-device cloud PDF workspace consisting of:
- **Desktop Web App (`web/`)**: Next.js (App Router), React, TypeScript, Tailwind CSS, PDF.js, Firebase Auth + Realtime Database.
- **Android App (`mobile/`)**: Flutter, Dart, `pdfrx` native PDFium rendering, Firebase Auth + Realtime Database, Google Sign-In.
- **Shared Backend (`firebase/`)**: Firebase Authentication, Firebase Realtime Database, and Firebase Cloud Functions.
- **PDF Storage**: **Google Drive** (read-only access via `drive.readonly` OAuth 2.0 scope). PDFs are never permanently uploaded or duplicated to Firebase Storage.

---

## 2. Data & Storage Separation

| Data | Stored In | Purpose |
| --- | --- | --- |
| Original PDF files | Google Drive | Single source of truth for PDF bytes |
| Drive file references (`driveFileId`, `name`, `mimeType`, `size`, `modifiedTime`) | Firebase RTDB | Workspace document catalog |
| Open tabs, tab order, active document | Firebase RTDB | Cross-device workspace restoration |
| Reading progress (`page`, `scrollPosition`, `zoom`, `fitMode`) | Firebase RTDB | Resume where you left off |
| Bookmarks, highlights, and notes | Firebase RTDB | Cross-device annotations |
| User profile & settings | Firebase RTDB | Theme, preferences |
| OAuth Refresh Token (web server-side) | Firebase RTDB (`googleDriveSecrets`, Admin-only) or HTTP-only cookie | Secure token refresh without exposing secrets |
| Temporary PDF cache | Browser memory/Cache API & Android temp dir | Fast page navigation & offline resilience |

---

## 3. Google Drive Integration & Security

1. **Minimum OAuth Scope**:
   - `https://www.googleapis.com/auth/drive.readonly`
   - Combined with Google Sign-In (`email`, `profile`).
2. **Private PDF Streaming with HTTP Range Requests**:
   - **Desktop**: PDF.js never receives a public sharing URL. It requests `/api/drive/file/[fileId]` with the user's Firebase ID token and Drive access token (or server-stored refresh token via Firebase Admin / OAuth cookie). The Next.js route handler forwards `Range: bytes=...` headers to `https://www.googleapis.com/drive/v3/files/{fileId}?alt=media` and returns `206 Partial Content` with `Accept-Ranges: bytes`.
   - **Android**: `google_sign_in` obtains an OAuth Bearer token natively via Google Play Services. `pdfrx` streams or caches the PDF using authorized HTTP requests with `Authorization: Bearer <token>`.
3. **Graceful Error Handling**:
   - Before opening a document, SYNCPDF verifies file accessibility via Drive `files.get?fields=id,name,mimeType,size,modifiedTime,trashed`.
   - Deleted, trashed, or revoked files are flagged with clear status (`404` / `403` / `401`) and prompt the user to reconnect Drive or remove the dead reference without losing workspace notes.

---

## 4. Firebase Realtime Database Schema

```text
syncpdf/
  users/
    {uid}/
    profile/
      displayName: string
      email: string
      photoURL: string
      lastActiveAt: number
    connectedAccounts/
      googleDrive/
        connected: boolean
        email: string
        googleAccountId: string
        updatedAt: number
      googleDriveSecrets/          # .read: false, .write: false (Admin SDK only)
        refreshToken: string
        updatedAt: number
    workspaces/
      default/
        name: string
        activeDocumentId: string | null
        activeDocumentUpdatedAt: number
        activeDocumentDeviceId: string
        documents/
          {documentId}/
            driveFileId: string
            googleAccountId: string
            name: string
            mimeType: string
            size: number
            modifiedTime: string
            addedAt: number
            addedByDeviceId: string
        tabs/
          {tabId}/
            documentId: string
            order: number
            lastOpenedAt: number
            updatedAt: number
            updatedByDeviceId: string
        readingProgress/
          {documentId}/
            page: number
            totalPages: number
            scrollPosition: number
            zoom: number
            fitMode: "custom" | "width" | "page"
            updatedAt: number
            deviceId: string
        bookmarks/
          {bookmarkId}/
            documentId: string
            page: number
            title: string
            createdAt: number
            updatedAt: number
            deviceId: string
        annotations/
          {annotationId}/
            documentId: string
            page: number
            type: "highlight" | "note"
            text: string
            note: string
            color: string
            rects: Array<{ x: number, y: number, width: number, height: number }>
            createdAt: number
            updatedAt: number
            deviceId: string
        settings/
          theme: "light" | "dark" | "system"
          defaultZoom: number
          updatedAt: number
```

---

## 5. Real-Time Synchronization & Conflict Resolution

- **Device IDs**: Each browser profile and Android installation generates and persists a unique `deviceId` (UUID v4).
- **Timestamp-Based Last-Write-Wins (LWW) with Stale-State Guard**:
  - Every mutable entity stores `updatedAt` (UTC epoch ms).
  - Incoming remote updates are ignored if `remote.updatedAt <= localLastAppliedAt` for that entity, preventing stale device state from overwriting newer edits.
  - Local writes check the latest known `updatedAt` before committing.
- **Debouncing & Flushing**:
  - Scroll/page/zoom updates are debounced (600ms) to avoid excessive RTDB writes.
  - Pending updates are flushed immediately on tab switch, document close, `visibilitychange` (web), and `AppLifecycleState.paused` (Android).
- **Offline Support**:
  - Android enables Firebase RTDB disk persistence (`FirebaseDatabase.instance.setPersistenceEnabled(true)`).
  - Web queues pending local progress in `localStorage` if offline and reconciles on `connected` / `.info/connected`.
