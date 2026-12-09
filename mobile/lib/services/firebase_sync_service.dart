import 'dart:async';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_database/firebase_database.dart';
import '../models/workspace_models.dart';
import 'device_service.dart';

class FirebaseSyncService {
  static const String defaultWorkspaceId = 'default';
  static const String syncPdfRoot = 'syncpdf/users';
  bool _persistenceEnabled = false;

  FirebaseDatabase get _db {
    final db = FirebaseDatabase.instance;
    if (!_persistenceEnabled) {
      try {
        db.setPersistenceEnabled(true);
      } catch (_) {
        // Ignore if already initialized
      }
      _persistenceEnabled = true;
    }
    return db;
  }

  DatabaseReference _wsRef(String uid, String workspaceId, [String path = '']) {
    final suffix = path.isEmpty ? '' : '/$path';
    return _db.ref('$syncPdfRoot/$uid/workspaces/$workspaceId$suffix');
  }

  Future<void> ensureUserAndWorkspace(User user, String googleAccountId) async {
    try {
      _db.ref('$syncPdfRoot/${user.uid}').keepSynced(true);
    } catch (_) {}
    final now = DateTime.now().millisecondsSinceEpoch;
    final deviceId = await DeviceService.getDeviceId();

    await _db.ref('$syncPdfRoot/${user.uid}/profile').update({
      'displayName': user.displayName ?? 'SYNCPDF User',
      'email': user.email ?? '',
      'photoURL': user.photoURL ?? '',
      'lastActiveAt': now,
    });

    await _db.ref('$syncPdfRoot/${user.uid}/connectedAccounts/googleDrive').update({
      'connected': true,
      'email': user.email ?? '',
      'googleAccountId': googleAccountId,
      'updatedAt': now,
    });

    final snap = await _db.ref('$syncPdfRoot/${user.uid}/workspaces').get();
    if (!snap.exists) {
      await _wsRef(user.uid, defaultWorkspaceId).set({
        'name': 'My Workspace',
        'createdAt': now,
        'activeDocumentId': null,
        'activeDocumentUpdatedAt': now,
        'activeDocumentDeviceId': deviceId,
        'settings': {
          'theme': 'system',
          'defaultZoom': 1.15,
          'updatedAt': now,
        },
      });
      await _db
          .ref('$syncPdfRoot/${user.uid}/activeWorkspaceId')
          .set(defaultWorkspaceId);
    }
  }

  Stream<String> watchActiveWorkspaceId(String uid) {
    return _db.ref('$syncPdfRoot/$uid/activeWorkspaceId').onValue.map((event) {
      final val = event.snapshot.value as String?;
      return (val == null || val.isEmpty) ? defaultWorkspaceId : val;
    });
  }

  Stream<bool> watchLiveSync(String uid) {
    return _db.ref('$syncPdfRoot/$uid/liveSyncEnabled').onValue.map((event) {
      return event.snapshot.value == true;
    });
  }

  Future<void> setLiveSyncEnabled(String uid, bool enabled) async {
    await _db.ref('$syncPdfRoot/$uid/liveSyncEnabled').set(enabled);
  }

  Stream<List<WorkspaceSummary>> watchWorkspacesList(String uid) {
    return _db.ref('$syncPdfRoot/$uid/workspaces').onValue.map((event) {
      final val = event.snapshot.value;
      if (val is! Map) {
        return [
          WorkspaceSummary(
            id: defaultWorkspaceId,
            name: 'My Workspace',
            docCount: 0,
            tabCount: 0,
            createdAt: 0,
          ),
        ];
      }
      final list = <WorkspaceSummary>[];
      val.forEach((key, raw) {
        if (raw is Map) {
          final docs = raw['documents'];
          final tabs = raw['tabs'];
          list.add(WorkspaceSummary(
            id: key.toString(),
            name: raw['name'] as String? ?? 'Workspace',
            docCount: docs is Map ? docs.length : 0,
            tabCount: tabs is Map ? tabs.length : 0,
            createdAt: (raw['createdAt'] as num?)?.toInt() ?? 0,
          ));
        }
      });
      list.sort((a, b) => a.createdAt.compareTo(b.createdAt));
      return list;
    });
  }

  Future<void> switchWorkspace(String uid, String workspaceId) async {
    await _db.ref('$syncPdfRoot/$uid/activeWorkspaceId').set(workspaceId);
  }

  Future<String> createWorkspace(String uid, String name) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final id = 'ws_$now';
    final deviceId = await DeviceService.getDeviceId();
    await _wsRef(uid, id).set({
      'name': name.trim().isEmpty ? 'New Workspace' : name.trim(),
      'createdAt': now,
      'activeDocumentId': null,
      'activeDocumentUpdatedAt': now,
      'activeDocumentDeviceId': deviceId,
      'settings': {
        'theme': 'system',
        'defaultZoom': 1.15,
        'updatedAt': now,
      },
    });
    await switchWorkspace(uid, id);
    return id;
  }

  Future<void> renameWorkspace(
    String uid,
    String workspaceId,
    String name,
  ) async {
    await _wsRef(uid, workspaceId, 'name').set(
      name.trim().isEmpty ? 'Untitled Workspace' : name.trim(),
    );
  }

  Future<void> deleteWorkspace(
    String uid,
    String workspaceId,
    String fallbackWorkspaceId,
  ) async {
    await _wsRef(uid, workspaceId).remove();
    await switchWorkspace(uid, fallbackWorkspaceId);
  }

  Stream<WorkspaceState> watchWorkspace(String uid, String workspaceId) {
    return _wsRef(uid, workspaceId).onValue.map((event) {
      final val = event.snapshot.value;
      if (val is Map) {
        return WorkspaceState.fromMap(val);
      }
      return WorkspaceState.empty();
    });
  }

  Stream<bool> watchConnected() {
    return _db.ref('.info/connected').onValue.map((event) {
      return event.snapshot.value == true;
    });
  }

  Future<WorkspaceDocument> addDocument(
    String uid,
    String workspaceId,
    DriveFileItem driveFile,
    String googleAccountId,
    Map<String, WorkspaceDocument> existingDocs,
  ) async {
    for (final doc in existingDocs.values) {
      if (doc.driveFileId == driveFile.id) return doc;
    }

    final now = DateTime.now().millisecondsSinceEpoch;
    final deviceId = await DeviceService.getDeviceId();
    final safeId = driveFile.id.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '_');
    final docId = 'doc_$safeId';

    final doc = WorkspaceDocument(
      id: docId,
      driveFileId: driveFile.id,
      googleAccountId: googleAccountId,
      name: driveFile.name,
      mimeType: driveFile.mimeType,
      size: driveFile.size,
      modifiedTime: driveFile.modifiedTime,
      addedAt: now,
      addedByDeviceId: deviceId,
    );

    await _wsRef(uid, workspaceId, 'documents/$docId').set(doc.toMap());
    return doc;
  }

  /// Removes document and its workspace references from Firebase without
  /// touching the original file in Google Drive.
  Future<void> removeDocument(
    String uid,
    String workspaceId,
    String documentId,
    WorkspaceState state,
  ) async {
    final base = '$syncPdfRoot/$uid/workspaces/$workspaceId';
    final updates = <String, dynamic>{
      '$base/documents/$documentId': null,
      '$base/readingProgress/$documentId': null,
    };

    for (final tab in state.tabs.values) {
      if (tab.documentId == documentId) {
        updates['$base/tabs/${tab.id}'] = null;
      }
    }
    for (final bm in state.bookmarks.values) {
      if (bm.documentId == documentId) {
        updates['$base/bookmarks/${bm.id}'] = null;
      }
    }
    for (final ann in state.annotations.values) {
      if (ann.documentId == documentId) {
        updates['$base/annotations/${ann.id}'] = null;
      }
    }

    if (state.activeDocumentId == documentId) {
      final remaining = state.tabs.values
          .where((t) => t.documentId != documentId)
          .toList()
        ..sort((a, b) => a.order.compareTo(b.order));
      updates['$base/activeDocumentId'] =
          remaining.isNotEmpty ? remaining.first.documentId : null;
      updates['$base/activeDocumentUpdatedAt'] =
          DateTime.now().millisecondsSinceEpoch;
      updates['$base/activeDocumentDeviceId'] =
          await DeviceService.getDeviceId();
    }

    await _db.ref().update(updates);
  }

  Future<void> openDocumentTab(
    String uid,
    String workspaceId,
    String documentId,
    Map<String, WorkspaceTab> existingTabs,
  ) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final deviceId = await DeviceService.getDeviceId();
    final base = '$syncPdfRoot/$uid/workspaces/$workspaceId';

    WorkspaceTab? existing;
    for (final t in existingTabs.values) {
      if (t.documentId == documentId) {
        existing = t;
        break;
      }
    }

    final updates = <String, dynamic>{
      '$base/activeDocumentId': documentId,
      '$base/activeDocumentUpdatedAt': now,
      '$base/activeDocumentDeviceId': deviceId,
    };

    if (existing != null) {
      updates['$base/tabs/${existing.id}/lastOpenedAt'] = now;
      updates['$base/tabs/${existing.id}/updatedAt'] = now;
      updates['$base/tabs/${existing.id}/updatedByDeviceId'] = deviceId;
    } else {
      var maxOrder = -1;
      for (final t in existingTabs.values) {
        if (t.order > maxOrder) maxOrder = t.order;
      }
      final tabId = 'tab_$documentId';
      updates['$base/tabs/$tabId'] = WorkspaceTab(
        id: tabId,
        documentId: documentId,
        order: maxOrder + 1,
        lastOpenedAt: now,
        updatedAt: now,
        updatedByDeviceId: deviceId,
      ).toMap();
    }

    await _db.ref().update(updates);
  }

  Future<void> closeTab(
    String uid,
    String workspaceId,
    String tabId,
    Map<String, WorkspaceTab> existingTabs,
    String? currentActiveDocumentId,
  ) async {
    final closing = existingTabs[tabId];
    if (closing == null) return;

    final remaining = existingTabs.values
        .where((t) => t.id != tabId)
        .toList()
      ..sort((a, b) => a.order.compareTo(b.order));

    final now = DateTime.now().millisecondsSinceEpoch;
    final deviceId = await DeviceService.getDeviceId();
    final base = '$syncPdfRoot/$uid/workspaces/$workspaceId';

    final updates = <String, dynamic>{
      '$base/tabs/$tabId': null,
    };

    for (var i = 0; i < remaining.length; i++) {
      if (remaining[i].order != i) {
        updates['$base/tabs/${remaining[i].id}/order'] = i;
        updates['$base/tabs/${remaining[i].id}/updatedAt'] = now;
        updates['$base/tabs/${remaining[i].id}/updatedByDeviceId'] = deviceId;
      }
    }

    if (currentActiveDocumentId == closing.documentId) {
      updates['$base/activeDocumentId'] =
          remaining.isNotEmpty ? remaining.first.documentId : null;
      updates['$base/activeDocumentUpdatedAt'] = now;
      updates['$base/activeDocumentDeviceId'] = deviceId;
    }

    await _db.ref().update(updates);
  }

  /// Saves reading progress with a stale-timestamp conflict guard.
  Future<void> saveReadingProgress(
    String uid,
    String workspaceId, {
    required String documentId,
    required int page,
    required int totalPages,
    double scrollPosition = 0.0,
    double zoom = 1.0,
    String fitMode = 'width',
    int? updatedAt,
  }) async {
    final ts = updatedAt ?? DateTime.now().millisecondsSinceEpoch;
    final deviceId = await DeviceService.getDeviceId();
    final progressRef =
        _wsRef(uid, workspaceId, 'readingProgress/$documentId');

    final snap = await progressRef.get();
    if (snap.value is Map) {
      final remote = ReadingProgress.fromMap(
        documentId,
        snap.value as Map<dynamic, dynamic>,
      );
      if (remote.updatedAt > ts) {
        return;
      }
    }

    await progressRef.set(ReadingProgress(
      documentId: documentId,
      page: page,
      totalPages: totalPages,
      scrollPosition: scrollPosition,
      zoom: zoom,
      fitMode: fitMode,
      updatedAt: ts,
      deviceId: deviceId,
    ).toMap());
  }

  Future<void> addBookmark(
    String uid,
    String workspaceId,
    String documentId,
    int page,
    String title,
  ) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final id = 'bm_$now';
    final deviceId = await DeviceService.getDeviceId();
    await _wsRef(uid, workspaceId, 'bookmarks/$id').set(BookmarkItem(
      id: id,
      documentId: documentId,
      page: page,
      title: title.trim().isEmpty ? 'Page $page' : title.trim(),
      createdAt: now,
      updatedAt: now,
      deviceId: deviceId,
    ).toMap());
  }

  Future<void> deleteBookmark(
    String uid,
    String workspaceId,
    String bookmarkId,
  ) async {
    await _wsRef(uid, workspaceId, 'bookmarks/$bookmarkId').remove();
  }

  Future<void> addAnnotation(
    String uid,
    String workspaceId, {
    required String documentId,
    required int page,
    required String type,
    required String text,
    required String note,
  }) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final id = 'ann_$now';
    final deviceId = await DeviceService.getDeviceId();
    await _wsRef(uid, workspaceId, 'annotations/$id').set(AnnotationItem(
      id: id,
      documentId: documentId,
      page: page,
      type: type,
      text: text,
      note: note,
      color: type == 'highlight' ? '#FDE047' : '#6366F1',
      createdAt: now,
      updatedAt: now,
      deviceId: deviceId,
    ).toMap());
  }

  Future<void> deleteAnnotation(
    String uid,
    String workspaceId,
    String annotationId,
  ) async {
    await _wsRef(uid, workspaceId, 'annotations/$annotationId').remove();
  }

  Future<void> updateTheme(
    String uid,
    String workspaceId,
    String theme,
  ) async {
    await _wsRef(uid, workspaceId, 'settings').update({
      'theme': theme,
      'updatedAt': DateTime.now().millisecondsSinceEpoch,
    });
  }
}
