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

  /// Downloads or returns a temporary cached copy of the Drive PDF for fast
  /// native PDFium rendering. Uses OS temp directory so PDFs are never
  /// permanently duplicated in Firebase Storage.
  Future<File> getTempPdfFile(String driveFileId, String modifiedTime) async {
    final tempDir = await getTemporaryDirectory();
    final safeKey = '${driveFileId}_${modifiedTime.hashCode}';
    final cacheFile = File('${tempDir.path}/syncpdf_$safeKey.pdf');
    if (await cacheFile.exists() && await cacheFile.length() > 0) {
      return cacheFile;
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

  Future<void> clearTempCache() async {
    final tempDir = await getTemporaryDirectory();
    final entries = tempDir.listSync();
    for (final entry in entries) {
      if (entry is File && entry.path.contains('syncpdf_')) {
        await entry.delete();
      }
    }
  }
}
