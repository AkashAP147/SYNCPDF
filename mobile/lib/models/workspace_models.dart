class DriveFileItem {
  final String id;
  final String name;
  final String mimeType;
  final int size;
  final String modifiedTime;

  DriveFileItem({
    required this.id,
    required this.name,
    required this.mimeType,
    required this.size,
    required this.modifiedTime,
  });

  factory DriveFileItem.fromJson(Map<String, dynamic> json) {
    return DriveFileItem(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? 'Untitled.pdf',
      mimeType: json['mimeType'] as String? ?? 'application/pdf',
      size: int.tryParse(json['size']?.toString() ?? '0') ?? 0,
      modifiedTime: json['modifiedTime'] as String? ?? '',
    );
  }
}

class WorkspaceDocument {
  final String id;
  final String driveFileId;
  final String googleAccountId;
  final String name;
  final String mimeType;
  final int size;
  final String modifiedTime;
  final int addedAt;
  final String addedByDeviceId;

  WorkspaceDocument({
    required this.id,
    required this.driveFileId,
    required this.googleAccountId,
    required this.name,
    required this.mimeType,
    required this.size,
    required this.modifiedTime,
    required this.addedAt,
    required this.addedByDeviceId,
  });

  factory WorkspaceDocument.fromMap(String key, Map<dynamic, dynamic> map) {
    return WorkspaceDocument(
      id: map['id'] as String? ?? key,
      driveFileId: map['driveFileId'] as String? ?? '',
      googleAccountId: map['googleAccountId'] as String? ?? '',
      name: map['name'] as String? ?? 'Untitled.pdf',
      mimeType: map['mimeType'] as String? ?? 'application/pdf',
      size: (map['size'] as num?)?.toInt() ?? 0,
      modifiedTime: map['modifiedTime'] as String? ?? '',
      addedAt: (map['addedAt'] as num?)?.toInt() ?? 0,
      addedByDeviceId: map['addedByDeviceId'] as String? ?? '',
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'driveFileId': driveFileId,
        'googleAccountId': googleAccountId,
        'name': name,
        'mimeType': mimeType,
        'size': size,
        'modifiedTime': modifiedTime,
        'addedAt': addedAt,
        'addedByDeviceId': addedByDeviceId,
      };
}

class WorkspaceTab {
  final String id;
  final String documentId;
  final int order;
  final int lastOpenedAt;
  final int updatedAt;
  final String updatedByDeviceId;

  WorkspaceTab({
    required this.id,
    required this.documentId,
    required this.order,
    required this.lastOpenedAt,
    required this.updatedAt,
    required this.updatedByDeviceId,
  });

  factory WorkspaceTab.fromMap(String key, Map<dynamic, dynamic> map) {
    return WorkspaceTab(
      id: map['id'] as String? ?? key,
      documentId: map['documentId'] as String? ?? '',
      order: (map['order'] as num?)?.toInt() ?? 0,
      lastOpenedAt: (map['lastOpenedAt'] as num?)?.toInt() ?? 0,
      updatedAt: (map['updatedAt'] as num?)?.toInt() ?? 0,
      updatedByDeviceId: map['updatedByDeviceId'] as String? ?? '',
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'documentId': documentId,
        'order': order,
        'lastOpenedAt': lastOpenedAt,
        'updatedAt': updatedAt,
        'updatedByDeviceId': updatedByDeviceId,
      };
}

class ReadingProgress {
  final String documentId;
  final int page;
  final int totalPages;
  final double scrollPosition;
  final double zoom;
  final String fitMode;
  final int updatedAt;
  final String deviceId;

  ReadingProgress({
    required this.documentId,
    required this.page,
    required this.totalPages,
    required this.scrollPosition,
    required this.zoom,
    required this.fitMode,
    required this.updatedAt,
    required this.deviceId,
  });

  factory ReadingProgress.fromMap(String key, Map<dynamic, dynamic> map) {
    return ReadingProgress(
      documentId: map['documentId'] as String? ?? key,
      page: (map['page'] as num?)?.toInt() ?? 1,
      totalPages: (map['totalPages'] as num?)?.toInt() ?? 0,
      scrollPosition: (map['scrollPosition'] as num?)?.toDouble() ?? 0.0,
      zoom: (map['zoom'] as num?)?.toDouble() ?? 1.0,
      fitMode: map['fitMode'] as String? ?? 'width',
      updatedAt: (map['updatedAt'] as num?)?.toInt() ?? 0,
      deviceId: map['deviceId'] as String? ?? '',
    );
  }

  Map<String, dynamic> toMap() => {
        'documentId': documentId,
        'page': page,
        'totalPages': totalPages,
        'scrollPosition': scrollPosition,
        'zoom': zoom,
        'fitMode': fitMode,
        'updatedAt': updatedAt,
        'deviceId': deviceId,
      };
}

class BookmarkItem {
  final String id;
  final String documentId;
  final int page;
  final String title;
  final int createdAt;
  final int updatedAt;
  final String deviceId;

  BookmarkItem({
    required this.id,
    required this.documentId,
    required this.page,
    required this.title,
    required this.createdAt,
    required this.updatedAt,
    required this.deviceId,
  });

  factory BookmarkItem.fromMap(String key, Map<dynamic, dynamic> map) {
    return BookmarkItem(
      id: map['id'] as String? ?? key,
      documentId: map['documentId'] as String? ?? '',
      page: (map['page'] as num?)?.toInt() ?? 1,
      title: map['title'] as String? ?? 'Bookmark',
      createdAt: (map['createdAt'] as num?)?.toInt() ?? 0,
      updatedAt: (map['updatedAt'] as num?)?.toInt() ?? 0,
      deviceId: map['deviceId'] as String? ?? '',
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'documentId': documentId,
        'page': page,
        'title': title,
        'createdAt': createdAt,
        'updatedAt': updatedAt,
        'deviceId': deviceId,
      };
}

class AnnotationItem {
  final String id;
  final String documentId;
  final int page;
  final String type;
  final String text;
  final String note;
  final String color;
  final int createdAt;
  final int updatedAt;
  final String deviceId;

  AnnotationItem({
    required this.id,
    required this.documentId,
    required this.page,
    required this.type,
    required this.text,
    required this.note,
    required this.color,
    required this.createdAt,
    required this.updatedAt,
    required this.deviceId,
  });

  factory AnnotationItem.fromMap(String key, Map<dynamic, dynamic> map) {
    return AnnotationItem(
      id: map['id'] as String? ?? key,
      documentId: map['documentId'] as String? ?? '',
      page: (map['page'] as num?)?.toInt() ?? 1,
      type: map['type'] as String? ?? 'note',
      text: map['text'] as String? ?? '',
      note: map['note'] as String? ?? '',
      color: map['color'] as String? ?? '#6366F1',
      createdAt: (map['createdAt'] as num?)?.toInt() ?? 0,
      updatedAt: (map['updatedAt'] as num?)?.toInt() ?? 0,
      deviceId: map['deviceId'] as String? ?? '',
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'documentId': documentId,
        'page': page,
        'type': type,
        'text': text,
        'note': note,
        'color': color,
        'createdAt': createdAt,
        'updatedAt': updatedAt,
        'deviceId': deviceId,
      };
}

class WorkspaceSettings {
  final String theme;
  final double defaultZoom;
  final int updatedAt;

  WorkspaceSettings({
    required this.theme,
    required this.defaultZoom,
    required this.updatedAt,
  });

  factory WorkspaceSettings.fromMap(Map<dynamic, dynamic>? map) {
    if (map == null) {
      return WorkspaceSettings(theme: 'system', defaultZoom: 1.15, updatedAt: 0);
    }
    return WorkspaceSettings(
      theme: map['theme'] as String? ?? 'system',
      defaultZoom: (map['defaultZoom'] as num?)?.toDouble() ?? 1.15,
      updatedAt: (map['updatedAt'] as num?)?.toInt() ?? 0,
    );
  }
}

class WorkspaceSummary {
  final String id;
  final String name;
  final int docCount;
  final int tabCount;
  final int createdAt;

  WorkspaceSummary({
    required this.id,
    required this.name,
    required this.docCount,
    required this.tabCount,
    required this.createdAt,
  });
}

class WorkspaceState {
  final String name;
  final Map<String, WorkspaceDocument> documents;
  final Map<String, WorkspaceTab> tabs;
  final String? activeDocumentId;
  final int activeDocumentUpdatedAt;
  final Map<String, ReadingProgress> readingProgress;
  final Map<String, BookmarkItem> bookmarks;
  final Map<String, AnnotationItem> annotations;
  final WorkspaceSettings settings;

  WorkspaceState({
    required this.name,
    required this.documents,
    required this.tabs,
    required this.activeDocumentId,
    required this.activeDocumentUpdatedAt,
    required this.readingProgress,
    required this.bookmarks,
    required this.annotations,
    required this.settings,
  });

  factory WorkspaceState.empty() => WorkspaceState(
        name: 'My Workspace',
        documents: {},
        tabs: {},
        activeDocumentId: null,
        activeDocumentUpdatedAt: 0,
        readingProgress: {},
        bookmarks: {},
        annotations: {},
        settings: WorkspaceSettings(theme: 'system', defaultZoom: 1.15, updatedAt: 0),
      );

  factory WorkspaceState.fromMap(Map<dynamic, dynamic>? map) {
    if (map == null) return WorkspaceState.empty();

    final docs = <String, WorkspaceDocument>{};
    final rawDocs = map['documents'] as Map<dynamic, dynamic>?;
    rawDocs?.forEach((k, v) {
      if (v is Map) {
        docs[k.toString()] = WorkspaceDocument.fromMap(k.toString(), v);
      }
    });

    final tabs = <String, WorkspaceTab>{};
    final rawTabs = map['tabs'] as Map<dynamic, dynamic>?;
    rawTabs?.forEach((k, v) {
      if (v is Map) {
        tabs[k.toString()] = WorkspaceTab.fromMap(k.toString(), v);
      }
    });

    final progress = <String, ReadingProgress>{};
    final rawProgress = map['readingProgress'] as Map<dynamic, dynamic>?;
    rawProgress?.forEach((k, v) {
      if (v is Map) {
        progress[k.toString()] = ReadingProgress.fromMap(k.toString(), v);
      }
    });

    final bookmarks = <String, BookmarkItem>{};
    final rawBookmarks = map['bookmarks'] as Map<dynamic, dynamic>?;
    rawBookmarks?.forEach((k, v) {
      if (v is Map) {
        bookmarks[k.toString()] = BookmarkItem.fromMap(k.toString(), v);
      }
    });

    final annotations = <String, AnnotationItem>{};
    final rawAnnotations = map['annotations'] as Map<dynamic, dynamic>?;
    rawAnnotations?.forEach((k, v) {
      if (v is Map) {
        annotations[k.toString()] = AnnotationItem.fromMap(k.toString(), v);
      }
    });

    return WorkspaceState(
      name: map['name'] as String? ?? 'My Workspace',
      documents: docs,
      tabs: tabs,
      activeDocumentId: map['activeDocumentId'] as String?,
      activeDocumentUpdatedAt:
          (map['activeDocumentUpdatedAt'] as num?)?.toInt() ?? 0,
      readingProgress: progress,
      bookmarks: bookmarks,
      annotations: annotations,
      settings: WorkspaceSettings.fromMap(
        map['settings'] as Map<dynamic, dynamic>?,
      ),
    );
  }
}
