import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:pdfrx/pdfrx.dart';
import 'package:provider/provider.dart';
import '../models/workspace_models.dart';
import '../providers/workspace_provider.dart';
import '../services/device_service.dart';

class PdfReaderScreen extends StatefulWidget {
  final String documentId;

  const PdfReaderScreen({super.key, required this.documentId});

  @override
  State<PdfReaderScreen> createState() => _PdfReaderScreenState();
}

class _PdfReaderScreenState extends State<PdfReaderScreen>
    with WidgetsBindingObserver {
  final PdfViewerController _controller = PdfViewerController();
  late final PdfTextSearcher _textSearcher;
  final TextEditingController _searchCtrl = TextEditingController();

  File? _pdfFile;
  bool _loading = true;
  String? _error;
  int _currentPage = 1;
  int _totalPages = 0;
  double _initialScrollRatio = 0.0;
  double _initialZoom = 1.0;
  String _deviceId = '';
  Timer? _debounce;
  int _lastLocalSaveAt = 0;
  bool _isProgrammaticScroll = false;

  bool _showChrome = true;
  bool _searchOpen = false;
  Offset? _tapDownPos;
  DateTime? _tapDownAt;
  int _activePointers = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _textSearcher = PdfTextSearcher(_controller)..addListener(_onSearchUpdated);
    DeviceService.getDeviceId().then((id) {
      if (mounted) _deviceId = id;
    });
    _controller.addListener(_onViewerChanged);
    _loadPdf();
  }

  void _onSearchUpdated() {
    if (mounted) setState(() {});
  }

  void _toggleChrome() {
    if (_searchOpen) return;
    setState(() => _showChrome = !_showChrome);
    if (_showChrome) {
      SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    } else {
      SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    }
  }

  void _onViewerChanged() {
    if (_isProgrammaticScroll || !_controller.isReady || _totalPages <= 0) {
      return;
    }
    _queueProgressSave(_currentPage, _totalPages);
  }

  double _getFitWidthZoom() {
    if (!_controller.isReady) return 1.0;
    final layouts = _controller.layout.pageLayouts;
    if (_currentPage < 1 || _currentPage > layouts.length) return 1.0;
    final pageW = layouts[_currentPage - 1].width;
    if (pageW <= 0 || _controller.viewSize.width <= 0) return 1.0;
    return _controller.viewSize.width / pageW;
  }

  double _getNormalizedZoom() {
    if (!_controller.isReady) return 1.0;
    final fitW = _getFitWidthZoom();
    if (fitW <= 0) return 1.0;
    return double.parse((_controller.currentZoom / fitW).clamp(0.4, 3.0).toStringAsFixed(2));
  }

  double _getCurrentPageOffsetRatio() {
    if (!_controller.isReady) return 0.0;
    final layouts = _controller.layout.pageLayouts;
    if (_currentPage < 1 || _currentPage > layouts.length) return 0.0;
    final pageRect = layouts[_currentPage - 1];
    if (pageRect.height <= 0) return 0.0;
    final ratio =
        ((_controller.visibleRect.center.dy - pageRect.top) / pageRect.height)
            .clamp(0.0, 1.0);
    return double.parse(ratio.toStringAsFixed(4));
  }

  Future<void> _scrollToSection(
    int targetPage,
    double offsetRatio, {
    double? targetZoom,
  }) async {
    if (!_controller.isReady) return;
    _debounce?.cancel();
    _isProgrammaticScroll = true;
    try {
      if (targetZoom != null && targetZoom >= 0.4 && targetZoom <= 3.0) {
        final currentNorm = _getNormalizedZoom();
        if ((targetZoom - currentNorm).abs() > 0.12) {
          final desiredZoom =
              (_getFitWidthZoom() * targetZoom).clamp(0.3, 5.0);
          await _controller.setZoom(
            _controller.centerPosition,
            desiredZoom,
            duration: const Duration(milliseconds: 100),
          );
        }
      }
      final layouts = _controller.layout.pageLayouts;
      if (targetPage < 1 || targetPage > layouts.length) {
        await _controller.goToPage(
          pageNumber: targetPage,
          duration: const Duration(milliseconds: 100),
        );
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
      await _controller.goToArea(
        rect: targetRect,
        anchor: PdfPageAnchor.center,
        duration: const Duration(milliseconds: 100),
      );
    } finally {
      Future.delayed(const Duration(milliseconds: 700), () {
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
      _initialZoom = initialProg.zoom;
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
    if (!mounted) return;
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 600), () {
      _flushProgress(page, totalPages);
    });
  }

  void _flushProgress(int page, int totalPages) {
    if (!mounted) return;
    final provider = context.read<WorkspaceProvider>();
    _lastLocalSaveAt = DateTime.now().millisecondsSinceEpoch;
    provider.saveProgress(
      documentId: widget.documentId,
      page: page,
      totalPages: totalPages,
      scrollPosition: _getCurrentPageOffsetRatio(),
      zoom: _getNormalizedZoom(),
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
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    WidgetsBinding.instance.removeObserver(this);
    _controller.removeListener(_onViewerChanged);
    _textSearcher.removeListener(_onSearchUpdated);
    _textSearcher.dispose();
    _searchCtrl.dispose();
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
                                      leading: const Icon(
                                        Icons.bookmark,
                                        color: Colors.amber,
                                      ),
                                      title: Text(bm.title),
                                      subtitle: Text('Page ${bm.page}'),
                                      trailing: IconButton(
                                        icon: const Icon(Icons.delete_outline),
                                        onPressed: () =>
                                            p.deleteBookmark(bm.id),
                                      ),
                                      onTap: () {
                                        Navigator.pop(context);
                                        _controller.goToPage(
                                          pageNumber: bm.page,
                                        );
                                      },
                                    );
                                  },
                                ),
                          Column(
                            children: [
                              Padding(
                                padding: const EdgeInsets.all(8),
                                child: OutlinedButton.icon(
                                  onPressed: () {
                                    Navigator.pop(context);
                                    _showAddNoteDialog();
                                  },
                                  icon: const Icon(Icons.note_add_outlined),
                                  label: Text('Add Note on Page $_currentPage'),
                                ),
                              ),
                              Expanded(
                                child: annotations.isEmpty
                                    ? const Center(
                                        child: Text('No notes or highlights yet.'),
                                      )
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
                                              icon: const Icon(
                                                Icons.delete_outline,
                                              ),
                                              onPressed: () =>
                                                  p.deleteAnnotation(ann.id),
                                            ),
                                            onTap: () {
                                              Navigator.pop(context);
                                              _controller.goToPage(
                                                pageNumber: ann.page,
                                              );
                                            },
                                          );
                                        },
                                      ),
                              ),
                            ],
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
              decoration:
                  const InputDecoration(labelText: 'Quote / Heading (optional)'),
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

    // Only auto-jump to exact section & zoom from OTHER devices when Live Sync is ON
    if (provider.liveFollow &&
        _deviceId.isNotEmpty &&
        remoteProg != null &&
        remoteProg.deviceId != _deviceId &&
        remoteProg.updatedAt > _lastLocalSaveAt &&
        _controller.isReady) {
      _lastLocalSaveAt = remoteProg.updatedAt;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _controller.isReady) {
          _scrollToSection(
            remoteProg.page,
            remoteProg.scrollPosition,
            targetZoom: remoteProg.zoom,
          );
        }
      });
    }

    final topPadding = MediaQuery.of(context).padding.top;

    return Scaffold(
      body: Stack(
        children: [
          Positioned.fill(
            child: _loading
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
                              const Icon(
                                Icons.error_outline,
                                size: 48,
                                color: Colors.amber,
                              ),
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
                                      await provider
                                          .removeDocument(widget.documentId);
                                      if (context.mounted) {
                                        Navigator.pop(context);
                                      }
                                    },
                                    child: const Text('Remove from Workspace'),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      )
                    : Listener(
                        behavior: HitTestBehavior.translucent,
                        onPointerDown: (event) {
                          _activePointers += 1;
                          if (_activePointers == 1) {
                            _tapDownPos = event.position;
                            _tapDownAt = DateTime.now();
                          } else {
                            _tapDownPos = null;
                          }
                        },
                        onPointerUp: (event) {
                          if (_activePointers == 1 &&
                              _tapDownPos != null &&
                              _tapDownAt != null) {
                            final dist =
                                (event.position - _tapDownPos!).distance;
                            final elapsed = DateTime.now()
                                .difference(_tapDownAt!)
                                .inMilliseconds;
                            if (dist < 12 && elapsed < 280) {
                              _toggleChrome();
                            }
                          }
                          _activePointers =
                              (_activePointers - 1).clamp(0, 10);
                          if (_activePointers == 0) _tapDownPos = null;
                        },
                        onPointerCancel: (_) {
                          _activePointers =
                              (_activePointers - 1).clamp(0, 10);
                          _tapDownPos = null;
                        },
                        child: PdfViewer.file(
                          _pdfFile!.path,
                          controller: _controller,
                          params: PdfViewerParams(
                            pagePaintCallbacks: [
                              _textSearcher.pageTextMatchPaintCallback,
                            ],
                            onViewerReady: (document, controller) {
                              setState(
                                () => _totalPages = document.pages.length,
                              );
                              if ((_currentPage > 1 ||
                                      _initialScrollRatio > 0 ||
                                      (_initialZoom - 1.0).abs() > 0.05) &&
                                  _currentPage <= document.pages.length) {
                                _scrollToSection(
                                  _currentPage,
                                  _initialScrollRatio,
                                  targetZoom: _initialZoom,
                                );
                              }
                            },
                            onPageChanged: (pageNumber) {
                              if (pageNumber == null || _isProgrammaticScroll) {
                                return;
                              }
                              setState(() => _currentPage = pageNumber);
                              _queueProgressSave(pageNumber, _totalPages);
                            },
                          ),
                        ),
                      ),
          ),

          // Auto-hiding top bar & search bar (toggles on single tap like Google Drive)
          AnimatedPositioned(
            duration: const Duration(milliseconds: 200),
            curve: Curves.easeOut,
            top: _showChrome ? 0 : -(kToolbarHeight + topPadding + 72),
            left: 0,
            right: 0,
            child: Material(
              elevation: 2,
              color: Theme.of(context).colorScheme.surface.withValues(alpha: 0.96),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  SizedBox(height: topPadding),
                  SizedBox(
                    height: kToolbarHeight,
                    child: Row(
                      children: [
                        IconButton(
                          icon: const Icon(Icons.arrow_back),
                          onPressed: () => Navigator.pop(context),
                        ),
                        Expanded(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                doc?.name ?? 'PDF Reader',
                                style: const TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w500,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              if (_totalPages > 0)
                                Text(
                                  'Page $_currentPage of $_totalPages',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: Theme.of(context)
                                        .colorScheme
                                        .onSurfaceVariant,
                                  ),
                                ),
                            ],
                          ),
                        ),
                        IconButton(
                          icon: Icon(
                            _searchOpen ? Icons.search_off : Icons.search,
                          ),
                          tooltip: 'Search in PDF',
                          onPressed: () {
                            setState(() {
                              _searchOpen = !_searchOpen;
                              if (!_searchOpen) {
                                _searchCtrl.clear();
                                _textSearcher.resetTextSearch();
                              }
                            });
                          },
                        ),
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
                              SnackBar(
                                content: Text('Bookmarked page $_currentPage'),
                              ),
                            );
                          },
                        ),
                        IconButton(
                          icon: const Icon(Icons.bookmarks_outlined),
                          tooltip: 'Bookmarks & Notes',
                          onPressed: () => _showBookmarksAndNotes(context),
                        ),
                      ],
                    ),
                  ),
                  if (_searchOpen)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
                      child: Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _searchCtrl,
                              autofocus: true,
                              decoration: const InputDecoration(
                                hintText: 'Search text in PDF...',
                                isDense: true,
                                border: OutlineInputBorder(),
                              ),
                              onSubmitted: (val) {
                                if (val.trim().isNotEmpty) {
                                  _textSearcher.startTextSearch(
                                    val.trim(),
                                    caseInsensitive: true,
                                  );
                                }
                              },
                            ),
                          ),
                          if (_textSearcher.matches.isNotEmpty) ...[
                            const SizedBox(width: 8),
                            Text(
                              '${(_textSearcher.currentIndex ?? 0) + 1}/${_textSearcher.matches.length}',
                              style: const TextStyle(fontSize: 12),
                            ),
                            IconButton(
                              icon: const Icon(Icons.keyboard_arrow_up),
                              onPressed: () => _textSearcher.goToPrevMatch(),
                            ),
                            IconButton(
                              icon: const Icon(Icons.keyboard_arrow_down),
                              onPressed: () => _textSearcher.goToNextMatch(),
                            ),
                          ] else
                            IconButton(
                              icon: const Icon(Icons.arrow_forward),
                              onPressed: () {
                                if (_searchCtrl.text.trim().isNotEmpty) {
                                  _textSearcher.startTextSearch(
                                    _searchCtrl.text.trim(),
                                    caseInsensitive: true,
                                  );
                                }
                              },
                            ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
