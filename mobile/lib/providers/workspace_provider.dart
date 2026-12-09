import 'dart:async';
import 'dart:io';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/workspace_models.dart';
import '../services/drive_service.dart';
import '../services/firebase_sync_service.dart';

class WorkspaceProvider extends ChangeNotifier {
  final DriveService driveService = DriveService();
  final FirebaseSyncService _syncService = FirebaseSyncService();

  User? _user;
  bool _authLoading = true;
  bool _isOnline = true;
  bool _liveFollow = false;
  String _localTheme = 'system';
  String? _authError;
  String _activeWorkspaceId = FirebaseSyncService.defaultWorkspaceId;
  List<WorkspaceSummary> _workspacesList = [];
  WorkspaceState _workspace = WorkspaceState.empty();
  int _lastLocalActionAt = 0;
  bool _initialLoaded = false;

  StreamSubscription<User?>? _authSub;
  StreamSubscription<bool>? _liveSyncSub;
  StreamSubscription<String>? _activeWsIdSub;
  StreamSubscription<List<WorkspaceSummary>>? _wsListSub;
  StreamSubscription<WorkspaceState>? _wsSub;
  StreamSubscription<bool>? _connSub;

  User? get user => _user;
  bool get authLoading => _authLoading;
  bool get isOnline => _isOnline;
  bool get liveFollow => _liveFollow;
  bool get driveConnected => driveService.isConnected;
  String? get driveEmail => driveService.connectedEmail ?? _user?.email;
  String? get authError => _authError;
  String get activeWorkspaceId => _activeWorkspaceId;
  List<WorkspaceSummary> get workspacesList => _workspacesList;
  WorkspaceState get workspace => _workspace;

  List<WorkspaceTab> get orderedTabs {
    final list = _workspace.tabs.values.toList();
    list.sort((a, b) => a.order.compareTo(b.order));
    return list;
  }

  List<WorkspaceDocument> get documentsList {
    final list = _workspace.documents.values.toList();
    list.sort((a, b) => b.addedAt.compareTo(a.addedAt));
    return list;
  }

  ThemeMode get themeMode {
    switch (_localTheme) {
      case 'dark':
        return ThemeMode.dark;
      case 'light':
        return ThemeMode.light;
      default:
        return ThemeMode.system;
    }
  }

  String get currentTheme => _localTheme;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    _liveFollow = prefs.getBool('syncpdf_live_follow') ?? false;
    _localTheme = prefs.getString('syncpdf_theme') ?? 'system';
    _activeWorkspaceId = prefs.getString('syncpdf_active_workspace_id') ??
        FirebaseSyncService.defaultWorkspaceId;

    // Immediately surface cached FirebaseAuth user so offline startup never stalls on SplashScreen
    final initialUser = FirebaseAuth.instance.currentUser;
    if (initialUser != null) {
      _user = initialUser;
      _authLoading = false;
      notifyListeners();
    }

    _authSub = FirebaseAuth.instance.authStateChanges().listen((nextUser) async {
      _user = nextUser;
      _authLoading = false;

      await _liveSyncSub?.cancel();
      await _activeWsIdSub?.cancel();
      await _wsListSub?.cancel();
      await _wsSub?.cancel();
      await _connSub?.cancel();

      if (nextUser == null) {
        _liveFollow = false;
        _workspace = WorkspaceState.empty();
        _workspacesList = [];
        _activeWorkspaceId = FirebaseSyncService.defaultWorkspaceId;
        notifyListeners();
        return;
      }

      // Notify immediately so SplashScreen dismisses even when offline
      notifyListeners();

      final googleUid = nextUser.providerData.isNotEmpty
          ? nextUser.providerData.first.uid ?? nextUser.uid
          : nextUser.uid;

      // Attach listeners immediately so Firebase RTDB disk cache emits offline
      _liveSyncSub = _syncService.watchLiveSync(nextUser.uid).listen((enabled) {
        if (_liveFollow != enabled) {
          _liveFollow = enabled;
          notifyListeners();
        }
      });

      _activeWsIdSub =
          _syncService.watchActiveWorkspaceId(nextUser.uid).listen((wsId) async {
        if (!_liveFollow && _wsSub != null) return;
        if (_activeWorkspaceId != wsId || _wsSub == null) {
          final targetId = _liveFollow ? wsId : _activeWorkspaceId;
          _activeWorkspaceId = targetId;
          _initialLoaded = false;
          await _wsSub?.cancel();
          _wsSub = _syncService
              .watchWorkspace(nextUser.uid, targetId)
              .listen((state) {
            final now = DateTime.now().millisecondsSinceEpoch;
            final isRecentLocal = now - _lastLocalActionAt < 2000;
            if (!_initialLoaded || _liveFollow || isRecentLocal) {
              _initialLoaded = true;
              _workspace = state;
              notifyListeners();
              if (_isOnline) {
                unawaited(
                  driveService.precacheDocuments(state.documents.values.toList()),
                );
              }
            }
          });
          notifyListeners();
        }
      });

      _wsListSub =
          _syncService.watchWorkspacesList(nextUser.uid).listen((list) {
        _workspacesList = list;
        notifyListeners();
      });

      _connSub = _syncService.watchConnected().listen((connected) {
        final becameOnline = !_isOnline && connected;
        _isOnline = connected;
        notifyListeners();
        if (becameOnline && _workspace.documents.isNotEmpty) {
          unawaited(
            driveService.precacheDocuments(
              _workspace.documents.values.toList(),
            ),
          );
        }
      });

      // Run profile/workspace initialization in background without blocking offline startup
      unawaited(
        _syncService
            .ensureUserAndWorkspace(nextUser, googleUid)
            .catchError((_) {}),
      );
    });
  }

  Future<void> signInWithEmail(String email, String password) async {
    _authError = null;
    notifyListeners();
    try {
      await FirebaseAuth.instance.signInWithEmailAndPassword(
        email: email.trim(),
        password: password,
      );
    } catch (e) {
      _authError = e.toString();
      notifyListeners();
    }
  }

  Future<void> signUpWithEmail(
    String email,
    String password, {
    String? displayName,
  }) async {
    _authError = null;
    notifyListeners();
    try {
      final cred = await FirebaseAuth.instance.createUserWithEmailAndPassword(
        email: email.trim(),
        password: password,
      );
      if (displayName != null && displayName.trim().isNotEmpty) {
        await cred.user?.updateDisplayName(displayName.trim());
      }
    } catch (e) {
      _authError = e.toString();
      notifyListeners();
    }
  }

  Future<bool> resetPassword(String email) async {
    _authError = null;
    notifyListeners();
    try {
      await FirebaseAuth.instance.sendPasswordResetEmail(email: email.trim());
      return true;
    } catch (e) {
      _authError = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<void> signInWithGoogle() async {
    _authError = null;
    notifyListeners();
    try {
      final googleUser = await driveService.googleSignIn.signIn();
      if (googleUser == null) {
        _authError = 'Sign-in was cancelled.';
        notifyListeners();
        return;
      }

      final GoogleSignInAuthentication googleAuth =
          await googleUser.authentication;

      final credential = GoogleAuthProvider.credential(
        accessToken: googleAuth.accessToken,
        idToken: googleAuth.idToken,
      );

      await FirebaseAuth.instance.signInWithCredential(credential);
    } catch (e) {
      _authError = e.toString();
      notifyListeners();
    }
  }

  Future<void> signOut() async {
    await driveService.googleSignIn.signOut();
    await FirebaseAuth.instance.signOut();
  }

  Future<void> switchDriveAccount() async {
    await driveService.switchDriveAccount();
    notifyListeners();
  }

  Future<void> switchWorkspace(String workspaceId) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    _activeWorkspaceId = workspaceId;
    _initialLoaded = false;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('syncpdf_active_workspace_id', workspaceId);
    final u = _user;
    if (u != null) {
      await _wsSub?.cancel();
      _wsSub = _syncService.watchWorkspace(u.uid, workspaceId).listen((state) {
        final now = DateTime.now().millisecondsSinceEpoch;
        if (!_initialLoaded || _liveFollow || now - _lastLocalActionAt < 2000) {
          _initialLoaded = true;
          _workspace = state;
          notifyListeners();
        }
      });
      if (_liveFollow) {
        await _syncService.switchWorkspace(u.uid, workspaceId);
      }
    }
    notifyListeners();
  }

  Future<void> createWorkspace(String name) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    final id = await _syncService.createWorkspace(u.uid, name);
    await switchWorkspace(id);
  }

  Future<void> renameWorkspace(String workspaceId, String name) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    await _syncService.renameWorkspace(u.uid, workspaceId, name);
  }

  Future<void> uploadPdfToWorkspace({
    required File file,
    required String fileName,
    required String targetWorkspaceId,
    required String driveParentId,
  }) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    final uploaded = await driveService.uploadPdf(
      file,
      fileName,
      parentId: driveParentId,
    );
    final googleId = u.providerData.isNotEmpty
        ? u.providerData.first.uid ?? u.uid
        : u.uid;
    await _syncService.addDocument(
      u.uid,
      targetWorkspaceId,
      uploaded,
      googleId,
      targetWorkspaceId == _activeWorkspaceId ? _workspace.documents : {},
    );
    if (targetWorkspaceId != _activeWorkspaceId) {
      await switchWorkspace(targetWorkspaceId);
    }
  }

  Future<void> addDriveDocuments(List<DriveFileItem> files) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    final googleId = u.providerData.isNotEmpty
        ? u.providerData.first.uid ?? u.uid
        : u.uid;

    for (final f in files) {
      await _syncService.addDocument(
        u.uid,
        _activeWorkspaceId,
        f,
        googleId,
        _workspace.documents,
      );
    }
  }

  Future<void> removeDocument(String documentId) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    await _syncService.removeDocument(
      u.uid,
      _activeWorkspaceId,
      documentId,
      _workspace,
    );
  }

  Future<void> openTab(String documentId) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;

    // Optimistically update local workspace state so offline taps open immediately
    // without blocking on Firebase RTDB server acknowledgement.
    final now = DateTime.now().millisecondsSinceEpoch;
    final updatedTabs = Map<String, WorkspaceTab>.from(_workspace.tabs);
    WorkspaceTab? existing;
    for (final t in updatedTabs.values) {
      if (t.documentId == documentId) {
        existing = t;
        break;
      }
    }
    if (existing != null) {
      updatedTabs[existing.id] = WorkspaceTab(
        id: existing.id,
        documentId: existing.documentId,
        order: existing.order,
        lastOpenedAt: now,
        updatedAt: now,
        updatedByDeviceId: existing.updatedByDeviceId,
      );
    } else {
      var maxOrder = -1;
      for (final t in updatedTabs.values) {
        if (t.order > maxOrder) maxOrder = t.order;
      }
      final tabId = 'tab_$documentId';
      updatedTabs[tabId] = WorkspaceTab(
        id: tabId,
        documentId: documentId,
        order: maxOrder + 1,
        lastOpenedAt: now,
        updatedAt: now,
        updatedByDeviceId: '',
      );
    }

    final snapshotTabs = Map<String, WorkspaceTab>.from(_workspace.tabs);
    _workspace = WorkspaceState(
      name: _workspace.name,
      documents: _workspace.documents,
      tabs: updatedTabs,
      activeDocumentId: documentId,
      activeDocumentUpdatedAt: now,
      readingProgress: _workspace.readingProgress,
      bookmarks: _workspace.bookmarks,
      annotations: _workspace.annotations,
      settings: _workspace.settings,
    );
    notifyListeners();

    unawaited(
      _syncService
          .openDocumentTab(
            u.uid,
            _activeWorkspaceId,
            documentId,
            snapshotTabs,
          )
          .catchError((_) {}),
    );
  }

  Future<void> closeTab(String tabId) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    await _syncService.closeTab(
      u.uid,
      _activeWorkspaceId,
      tabId,
      _workspace.tabs,
      _workspace.activeDocumentId,
    );
  }

  Future<void> saveProgress({
    required String documentId,
    required int page,
    required int totalPages,
    double scrollPosition = 0.0,
    double zoom = 1.0,
  }) async {
    final u = _user;
    if (u == null) return;
    await _syncService.saveReadingProgress(
      u.uid,
      _activeWorkspaceId,
      documentId: documentId,
      page: page,
      totalPages: totalPages,
      scrollPosition: scrollPosition,
      zoom: zoom,
    );
  }

  Future<void> addBookmark(String documentId, int page, String title) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    await _syncService.addBookmark(
      u.uid,
      _activeWorkspaceId,
      documentId,
      page,
      title,
    );
  }

  Future<void> deleteBookmark(String bookmarkId) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    await _syncService.deleteBookmark(u.uid, _activeWorkspaceId, bookmarkId);
  }

  Future<void> addAnnotation({
    required String documentId,
    required int page,
    required String type,
    required String text,
    required String note,
  }) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    await _syncService.addAnnotation(
      u.uid,
      _activeWorkspaceId,
      documentId: documentId,
      page: page,
      type: type,
      text: text,
      note: note,
    );
  }

  Future<void> deleteAnnotation(String annotationId) async {
    _lastLocalActionAt = DateTime.now().millisecondsSinceEpoch;
    final u = _user;
    if (u == null) return;
    await _syncService.deleteAnnotation(
      u.uid,
      _activeWorkspaceId,
      annotationId,
    );
  }

  Future<void> setLiveFollow(bool enabled) async {
    _liveFollow = enabled;
    notifyListeners();
    final u = _user;
    if (u != null) {
      await _syncService.setLiveSyncEnabled(u.uid, enabled);
    }
  }

  Future<void> updateTheme(String theme) async {
    _localTheme = theme;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('syncpdf_theme', theme);
  }

  @override
  void dispose() {
    _authSub?.cancel();
    _liveSyncSub?.cancel();
    _activeWsIdSub?.cancel();
    _wsListSub?.cancel();
    _wsSub?.cancel();
    _connSub?.cancel();
    super.dispose();
  }
}
