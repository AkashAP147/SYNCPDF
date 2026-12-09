import 'dart:convert';
import 'dart:io';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';
import '../models/workspace_models.dart';

class DriveException implements Exception {
  final String message;
  final String code;

  DriveException(this.message, {this.code = 'DRIVE_ERROR'});

  @override
  String toString() => message;
}

class DriveService {
  static const List<String> scopes = [
    'email',
    'profile',
    'https://www.googleapis.com/auth/drive.readonly',
    'https://www.googleapis.com/auth/drive.file',
  ];

  final GoogleSignIn _googleSignIn = GoogleSignIn(scopes: scopes);

  GoogleSignIn get googleSignIn => _googleSignIn;

  String? get connectedEmail => _googleSignIn.currentUser?.email;
  bool get isConnected => _googleSignIn.currentUser != null;

  Future<String?> switchDriveAccount() async {
    try {
      await _googleSignIn.disconnect();
    } catch (_) {
      // Ignore if no prior account was connected
    }
    final account = await _googleSignIn.signIn();
    if (account == null) {
      throw DriveException(
        'Google Drive account selection cancelled.',
        code: 'DRIVE_AUTH_REQUIRED',
      );
    }
    final hasScope = await _googleSignIn.requestScopes(scopes);
    if (!hasScope) {
      throw DriveException(
        'Google Drive read permission is required.',
        code: 'DRIVE_AUTH_REQUIRED',
      );
    }
    return account.email;
  }

  Future<Map<String, String>> getAuthHeaders() async {
    var account = _googleSignIn.currentUser ?? await _googleSignIn.signInSilently();
    account ??= await _googleSignIn.signIn();
    if (account == null) {
      throw DriveException(
        'Google Drive sign-in cancelled or expired.',
        code: 'DRIVE_AUTH_REQUIRED',
      );
    }
    final hasScope = await _googleSignIn.requestScopes(scopes);
    if (!hasScope) {
      throw DriveException(
        'Google Drive read permission is required.',
        code: 'DRIVE_AUTH_REQUIRED',
      );
    }
    return account.authHeaders;
  }

  static const String folderMimeType = 'application/vnd.google-apps.folder';

  Future<List<DriveFileItem>> listPdfs({
    String query = '',
    String folderId = 'root',
  }) async {
    final headers = await getAuthHeaders();
    final qParts = [
      'trashed = false',
      "(mimeType = '$folderMimeType' or mimeType = 'application/pdf')",
    ];
    if (query.trim().isNotEmpty) {
      final escaped = query.trim().replaceAll('\\', '\\\\').replaceAll("'", "\\'");
      qParts.add("name contains '$escaped'");
    } else {
      final safeFolder = folderId.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
      qParts.add("'$safeFolder' in parents");
    }

    final uri = Uri.https('www.googleapis.com', '/drive/v3/files', {
      'q': qParts.join(' and '),
      'fields': 'files(id, name, mimeType, size, modifiedTime)',
      'orderBy': 'folder,name',
      'pageSize': '100',
      'supportsAllDrives': 'true',
      'includeItemsFromAllDrives': 'true',
    });

    final res = await http.get(uri, headers: headers);
    if (res.statusCode == 401 || res.statusCode == 403) {
      throw DriveException(
        'Google Drive authorization expired or revoked.',
        code: 'DRIVE_AUTH_REQUIRED',
      );
    }
    if (res.statusCode != 200) {
      throw DriveException('Drive API error (${res.statusCode})');
    }

    final body = jsonDecode(res.body) as Map<String, dynamic>;
    final files = (body['files'] as List<dynamic>? ?? [])
        .map((e) => DriveFileItem.fromJson(e as Map<String, dynamic>))
        .toList();
    return files;
  }

  Future<List<DriveFileItem>> listFolders({String parentId = 'root'}) async {
    final all = await listPdfs(folderId: parentId);
    return all.where((f) => f.mimeType == folderMimeType).toList();
  }

  Future<DriveFileItem> createFolder(
    String name, {
    String parentId = 'root',
  }) async {
    final headers = await getAuthHeaders();
    final uri = Uri.https('www.googleapis.com', '/drive/v3/files', {
      'fields': 'id, name, mimeType, modifiedTime',
      'supportsAllDrives': 'true',
    });
    final body = jsonEncode({
      'name': name.trim(),
      'mimeType': folderMimeType,
      if (parentId != 'root') 'parents': [parentId],
    });
    final res = await http.post(
      uri,
      headers: {...headers, 'Content-Type': 'application/json'},
      body: body,
    );
    if (res.statusCode != 200) {
      throw DriveException('Failed to create folder (${res.statusCode})');
    }
    return DriveFileItem.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<DriveFileItem> uploadPdf(
    File file,
    String fileName, {
    String parentId = 'root',
  }) async {
    final headers = await getAuthHeaders();
    final boundary = 'syncpdf_${DateTime.now().millisecondsSinceEpoch}';
    final metadata = jsonEncode({
      'name': fileName,
      'mimeType': 'application/pdf',
      if (parentId != 'root') 'parents': [parentId],
    });

    final fileBytes = await file.readAsBytes();
    final preamble = utf8.encode(
      '--$boundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n$metadata\r\n--$boundary\r\nContent-Type: application/pdf\r\n\r\n',
    );
    final epilogue = utf8.encode('\r\n--$boundary--');
    final bodyBytes = <int>[...preamble, ...fileBytes, ...epilogue];

    final uri = Uri.https('www.googleapis.com', '/upload/drive/v3/files', {
      'uploadType': 'multipart',
      'fields': 'id, name, mimeType, size, modifiedTime',
      'supportsAllDrives': 'true',
    });

    final res = await http.post(
      uri,
      headers: {
        ...headers,
        'Content-Type': 'multipart/related; boundary=$boundary',
      },
      body: bodyBytes,
    );

    if (res.statusCode == 401 || res.statusCode == 403) {
      throw DriveException(
        'Missing Google Drive upload permission. Please reconnect Drive.',
        code: 'DRIVE_AUTH_REQUIRED',
      );
    }
    if (res.statusCode != 200) {
      throw DriveException('Drive upload failed (${res.statusCode})');
    }

    return DriveFileItem.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<void> verifyFileAccessible(String driveFileId) async {
    final headers = await getAuthHeaders();
    final uri = Uri.https(
      'www.googleapis.com',
      '/drive/v3/files/$driveFileId',
      {'fields': 'id,name,trashed', 'supportsAllDrives': 'true'},
    );
    final res = await http.get(uri, headers: headers);
    if (res.statusCode == 404) {
      throw DriveException(
        'File was deleted or moved from Google Drive.',
        code: 'FILE_NOT_FOUND',
      );
    }
    if (res.statusCode == 401) {
      throw DriveException(
        'Google Drive session expired. Please reconnect.',
        code: 'DRIVE_AUTH_REQUIRED',
      );
    }
    if (res.statusCode == 403) {
      var detail = 'Permission to this Drive file was revoked.';
      try {
        final errJson = jsonDecode(res.body) as Map<String, dynamic>;
        final msg = (errJson['error'] as Map<String, dynamic>?)?['message'] as String?;
        if (msg != null && msg.isNotEmpty) detail = msg;
      } catch (_) {}
      throw DriveException(
        detail,
        code: 'PERMISSION_REVOKED',
      );
    }
    if (res.statusCode != 200) {
      throw DriveException('Unable to access Drive file (${res.statusCode})');
    }
    final meta = jsonDecode(res.body) as Map<String, dynamic>;
    if (meta['trashed'] == true) {
      throw DriveException(
        'This PDF is in Google Drive Trash.',
        code: 'FILE_TRASHED',
      );
    }
  }

  Future<Directory> _getCacheDir() async {
    final supportDir = await getApplicationSupportDirectory();
    final dir = Directory('${supportDir.path}/syncpdf_pdfs');
    if (!await dir.exists()) {
      await dir.create(recursive: true);
    }
    return dir;
  }

  Future<File> _cacheFileFor(String driveFileId, String modifiedTime) async {
    final dir = await _getCacheDir();
    final safeId = driveFileId.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '_');
    return File('${dir.path}/$safeId.pdf');
  }

  bool _isPrecaching = false;

  Future<bool> _isValidPdfFile(File file) async {
    if (!await file.exists()) return false;
    final len = await file.length();
    if (len < 5) return false;
    try {
      final raf = await file.open();
      try {
        final header = await raf.read(4);
        return header.length == 4 &&
            header[0] == 0x25 && // %
            header[1] == 0x50 && // P
            header[2] == 0x44 && // D
            header[3] == 0x46;   // F
      } finally {
        await raf.close();
      }
    } catch (_) {
      return false;
    }
  }

  Future<bool> isPdfCached(String driveFileId) async {
    final file = await _cacheFileFor(driveFileId, '');
    return _isValidPdfFile(file);
  }

  /// Returns a persistent local cached copy of the Drive PDF for fast
  /// native PDFium rendering and full offline reading.
  Future<File> getTempPdfFile(String driveFileId, String modifiedTime) async {
    final cacheFile = await _cacheFileFor(driveFileId, modifiedTime);
    if (await _isValidPdfFile(cacheFile)) {
      return cacheFile;
    }
    if (await cacheFile.exists()) {
      try {
        await cacheFile.delete();
      } catch (_) {}
    }

    await verifyFileAccessible(driveFileId);

    final headers = await getAuthHeaders();
    final uri = Uri.https(
      'www.googleapis.com',
      '/drive/v3/files/$driveFileId',
      {'alt': 'media', 'supportsAllDrives': 'true'},
    );
    final res = await http.get(uri, headers: headers);
    if (res.statusCode != 200) {
      throw DriveException('Failed to download PDF (${res.statusCode})');
    }
    await cacheFile.writeAsBytes(res.bodyBytes, flush: true);
    return cacheFile;
  }

  Future<void> precacheDocuments(List<WorkspaceDocument> docs) async {
    if (_isPrecaching) return;
    _isPrecaching = true;
    try {
      final account =
          _googleSignIn.currentUser ?? await _googleSignIn.signInSilently();
      if (account == null) return;
      for (final doc in docs) {
        try {
          final already = await isPdfCached(doc.driveFileId);
          if (!already) {
            await getTempPdfFile(doc.driveFileId, doc.modifiedTime);
          }
        } catch (_) {
          // Ignore individual background failures (e.g. offline/revoked)
        }
      }
    } finally {
      _isPrecaching = false;
    }
  }

  Future<void> clearTempCache() async {
    final dir = await _getCacheDir();
    if (await dir.exists()) {
      await dir.delete(recursive: true);
    }
  }
}
