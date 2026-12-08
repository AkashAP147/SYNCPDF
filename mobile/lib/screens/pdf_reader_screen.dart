import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:pdfrx/pdfrx.dart';
import 'package:provider/provider.dart';
import '../models/workspace_models.dart';
import '../providers/workspace_provider.dart';

class PdfReaderScreen extends StatefulWidget {
  final String documentId;

  const PdfReaderScreen({super.key, required this.documentId});

  @override
  State<PdfReaderScreen> createState() => _PdfReaderScreenState();
}

class _PdfReaderScreenState extends State<PdfReaderScreen>
    with WidgetsBindingObserver {
  final PdfViewerController _controller = PdfViewerController();
  File? _pdfFile;
  bool _loading = true;
  String? _error;
  int _currentPage = 1;
  int _totalPages = 0;
  double _initialScrollRatio = 0.0;
  Timer? _debounce;
  int _lastLocalSaveAt = 0;
  bool _isProgrammaticScroll = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _controller.addListener(_onViewerChanged);
    _loadPdf();
  }

  void _onViewerChanged() {
    if (_isProgrammaticScroll || !_controller.isReady || _totalPages <= 0) return;
    _queueProgressSave(_currentPage, _totalPages);
  }

  double _getCurrentPageOffsetRatio() {
    if (!_controller.isReady) return 0.0;
    final layouts = _controller.layout.pageLayouts;
    if (_currentPage < 1 || _currentPage > layouts.length) return 0.0;
    final pageRect = layouts[_currentPage - 1];
    if (pageRect.height <= 0) return 0.0;
    final ratio =
        ((_controller.visibleRect.top - pageRect.top) / pageRect.height)
            .clamp(0.0, 1.0);
    return double.parse(ratio.toStringAsFixed(4));
  }

  Future<void> _scrollToSection(int targetPage, double offsetRatio) async {
    if (!_controller.isReady) return;
    final layouts = _controller.layout.pageLayouts;
    if (targetPage < 1 || targetPage > layouts.length) {
      await _controller.goToPage(pageNumber: targetPage);
      return;
    }
    final safeRatio = offsetRatio > 1.0 ? 0.0 : offsetRatio.clamp(0.0, 1.0);
    final pageRect = layouts[targetPage - 1];
    final targetRect = Rect.fromLTWH(
      pageRect.left,
      pageRect.top + safeRatio * pageRect.height,
      pageRect.width,
      1.0,
    );
    _isProgrammaticScroll = true;
    try {
      await _controller.goToArea(
        rect: targetRect,
        anchor: PdfPageAnchor.top,
      );
    } finally {
      Future.delayed(const Duration(milliseconds: 300), () {
        _isProgrammaticScroll = false;
      });
    }
  }

  Future<void> _loadPdf() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final provider = context.read<WorkspaceProvider>();
    final doc = provider.workspace.documents[widget.documentId];
    if (doc == null) {
      setState(() {
        _error = 'Document not found in workspace.';
        _loading = false;
      });
      return;
    }

    final initialProg = provider.workspace.readingProgress[widget.documentId];
    if (initialProg != null) {
      _currentPage = initialProg.page;
      _totalPages = initialProg.totalPages;
      _initialScrollRatio = initialProg.scrollPosition;
      _lastLocalSaveAt = initialProg.updatedAt;
    }

    try {
      final file = await provider.driveService.getTempPdfFile(
        doc.driveFileId,
        doc.modifiedTime,
      );
      if (mounted) {
        setState(() {
          _pdfFile = file;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _loading = false;
        });
      }
    }
  }

  void _queueProgressSave(int page, int totalPages) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 600), () {
      _flushProgress(page, totalPages);
    });
  }

  void _flushProgress(int page, int totalPages) {
    if (!mounted) return;
    _lastLocalSaveAt = DateTime.now().millisecondsSinceEpoch;
    context.read<WorkspaceProvider>().saveProgress(
          documentId: widget.documentId,
          page: page,
          totalPages: totalPages,
          scrollPosition: _getCurrentPageOffsetRatio(),
        );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.inactive) {
      _debounce?.cancel();
      _flushProgress(_currentPage, _totalPages);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _controller.removeListener(_onViewerChanged);
    _debounce?.cancel();
    _flushProgress(_currentPage, _totalPages);
    super.dispose();
  }

  void _showBookmarksAndNotes(BuildContext context) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (_) {
        return Consumer<WorkspaceProvider>(
          builder: (context, p, _) {
            final bookmarks = p.workspace.bookmarks.values
                .where((b) => b.documentId == widget.documentId)
                .toList()
              ..sort((a, b) => a.page.compareTo(b.page));
            final annotations = p.workspace.annotations.values
                .where((a) => a.documentId == widget.documentId)
                .toList()
              ..sort((a, b) => a.page.compareTo(b.page));

            return DefaultTabController(
              length: 2,
              child: SizedBox(
                height: MediaQuery.of(context).size.height * 0.65,
                child: Column(
                  children: [
                    const TabBar(
                      tabs: [
                        Tab(text: 'Bookmarks'),
                        Tab(text: 'Notes & Highlights'),
                      ],
                    ),
                    Expanded(
                      child: TabBarView(
                        children: [
                          bookmarks.isEmpty
                              ? const Center(child: Text('No bookmarks yet.'))
                              : ListView.builder(
                                  itemCount: bookmarks.length,
                                  itemBuilder: (_, idx) {
                                    final bm = bookmarks[idx];
                                    return ListTile(
                                      leading: const Icon(Icons.bookmark, color: Colors.amber),
                                      title: Text(bm.title),
                                      subtitle: Text('Page ${bm.page}'),
                                      trailing: IconButton(
                                        icon: const Icon(Icons.delete_outline),
                                        onPressed: () => p.deleteBookmark(bm.id),
                                      ),
                                      onTap: () {
                                        Navigator.pop(context);
                                        _controller.goToPage(pageNumber: bm.page);
                                      },
                                    );
                                  },
                                ),
                          annotations.isEmpty
                              ? const Center(child: Text('No notes or highlights yet.'))
                              : ListView.builder(
                                  itemCount: annotations.length,
                                  itemBuilder: (_, idx) {
                                    final ann = annotations[idx];
                                    return ListTile(
                                      leading: Icon(
                                        ann.type == 'highlight'
                                            ? Icons.highlight
                                            : Icons.sticky_note_2,
                                        color: Colors.indigo,
                                      ),
                                      title: Text(
                                        ann.text.isNotEmpty
                                            ? ann.text
                                            : 'Page ${ann.page}',
                                      ),
                                      subtitle: Text(
                                        'Page ${ann.page}${ann.note.isNotEmpty ? ' • ${ann.note}' : ''}',
                                      ),
                                      trailing: IconButton(
                                        icon: const Icon(Icons.delete_outline),
                                        onPressed: () => p.deleteAnnotation(ann.id),
                                      ),
                                      onTap: () {
                                        Navigator.pop(context);
                                        _controller.goToPage(pageNumber: ann.page);
                                      },
                                    );
                                  },
                                ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _showAddNoteDialog() async {
    final textCtrl = TextEditingController();
    final noteCtrl = TextEditingController();
    final result = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Add Note on Page $_currentPage'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: textCtrl,
              decoration: const InputDecoration(labelText: 'Quote / Heading (optional)'),
            ),
            TextField(
              controller: noteCtrl,
              decoration: const InputDecoration(labelText: 'Note'),
              maxLines: 3,
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (result == true && mounted) {
      await context.read<WorkspaceProvider>().addAnnotation(
            documentId: widget.documentId,
            page: _currentPage,
            type: 'note',
            text: textCtrl.text.trim(),
            note: noteCtrl.text.trim(),
          );
    }
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<WorkspaceProvider>();
    final WorkspaceDocument? doc =
        provider.workspace.documents[widget.documentId];
    final remoteProg = provider.workspace.readingProgress[widget.documentId];

    // Only auto-jump to exact section while reading if Live Page Sync (Auto-follow) is enabled
    if (provider.liveFollow &&
        remoteProg != null &&
        remoteProg.updatedAt > _lastLocalSaveAt &&
        _controller.isReady) {
      _lastLocalSaveAt = remoteProg.updatedAt;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _controller.isReady) {
          _scrollToSection(remoteProg.page, remoteProg.scrollPosition);
        }
      });
    }

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              doc?.name ?? 'PDF Reader',
              style: const TextStyle(fontSize: 15),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            if (_totalPages > 0)
              Text(
                'Page $_currentPage of $_totalPages',
                style: const TextStyle(fontSize: 11),
              ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.bookmark_add_outlined),
            tooltip: 'Bookmark page',
            onPressed: () {
              provider.addBookmark(
                widget.documentId,
                _currentPage,
                'Page $_currentPage',
              );
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(content: Text('Bookmarked page $_currentPage')),
              );
            },
          ),
          IconButton(
            icon: const Icon(Icons.note_add_outlined),
            tooltip: 'Add note',
            onPressed: _showAddNoteDialog,
          ),
          IconButton(
            icon: const Icon(Icons.bookmarks_outlined),
            tooltip: 'Bookmarks & Notes',
            onPressed: () => _showBookmarksAndNotes(context),
          ),
        ],
      ),
      body: _loading
          ? const Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircularProgressIndicator(),
                  SizedBox(height: 12),
                  Text('Loading PDF from Google Drive...'),
                ],
              ),
            )
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.error_outline, size: 48, color: Colors.amber),
                        const SizedBox(height: 12),
                        Text(_error!, textAlign: TextAlign.center),
                        const SizedBox(height: 16),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            FilledButton(
                              onPressed: _loadPdf,
                              child: const Text('Retry'),
                            ),
                            const SizedBox(width: 12),
                            OutlinedButton(
                              onPressed: () async {
                                await provider.removeDocument(widget.documentId);
                                if (context.mounted) Navigator.pop(context);
                              },
                              child: const Text('Remove from Workspace'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                )
              : PdfViewer.file(
                  _pdfFile!.path,
                  controller: _controller,
                  params: PdfViewerParams(
                    onViewerReady: (document, controller) {
                      setState(() => _totalPages = document.pages.length);
                      if ((_currentPage > 1 || _initialScrollRatio > 0) &&
                          _currentPage <= document.pages.length) {
                        _scrollToSection(_currentPage, _initialScrollRatio);
                      }
                    },
                    onPageChanged: (pageNumber) {
                      if (pageNumber == null || _isProgrammaticScroll) return;
                      setState(() => _currentPage = pageNumber);
                      _queueProgressSave(pageNumber, _totalPages);
                    },
                  ),
                ),
    );
  }
}
