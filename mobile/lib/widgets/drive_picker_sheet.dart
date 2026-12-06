import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/workspace_models.dart';
import '../providers/workspace_provider.dart';
import '../services/drive_service.dart';

class _FolderCrumb {
  final String id;
  final String name;
  _FolderCrumb(this.id, this.name);
}

class DrivePickerSheet extends StatefulWidget {
  const DrivePickerSheet({super.key});

  @override
  State<DrivePickerSheet> createState() => _DrivePickerSheetState();
}

class _DrivePickerSheetState extends State<DrivePickerSheet> {
  final _searchCtrl = TextEditingController();
  final List<_FolderCrumb> _breadcrumbs = [_FolderCrumb('root', 'My Drive')];
  List<DriveFileItem> _files = [];
  final Map<String, DriveFileItem> _selectedMap = {};
  bool _loading = true;
  bool _adding = false;
  String? _error;

  String get _currentFolderId => _breadcrumbs.last.id;

  @override
  void initState() {
    super.initState();
    _loadFiles();
  }

  Future<void> _loadFiles([String query = '']) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final drive = context.read<WorkspaceProvider>().driveService;
      final res = await drive.listPdfs(
        query: query,
        folderId: _currentFolderId,
      );
      if (mounted) {
        setState(() {
          _files = res;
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

  void _openFolder(DriveFileItem folder) {
    _searchCtrl.clear();
    _breadcrumbs.add(_FolderCrumb(folder.id, folder.name));
    _loadFiles();
  }

  void _navigateUp() {
    if (_breadcrumbs.length <= 1) return;
    _searchCtrl.clear();
    _breadcrumbs.removeLast();
    _loadFiles();
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<WorkspaceProvider>();
    final existingIds = provider.documentsList.map((d) => d.driveFileId).toSet();

    return DraggableScrollableSheet(
      initialChildSize: 0.85,
      minChildSize: 0.5,
      maxChildSize: 0.95,
      expand: false,
      builder: (context, scrollController) {
        return Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: Row(
                children: [
                  if (_breadcrumbs.length > 1)
                    IconButton(
                      icon: const Icon(Icons.arrow_back),
                      onPressed: _navigateUp,
                    ),
                  Expanded(
                    child: Text(
                      _breadcrumbs.last.name,
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w600,
                      ),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: TextField(
                controller: _searchCtrl,
                decoration: InputDecoration(
                  hintText: 'Search all folders & PDFs...',
                  prefixIcon: const Icon(Icons.search),
                  suffixIcon: IconButton(
                    icon: const Icon(Icons.arrow_forward),
                    onPressed: () => _loadFiles(_searchCtrl.text),
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  isDense: true,
                ),
                onSubmitted: _loadFiles,
              ),
            ),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(_error!, textAlign: TextAlign.center),
                                const SizedBox(height: 12),
                                FilledButton(
                                  onPressed: () => _loadFiles(_searchCtrl.text),
                                  child: const Text('Retry'),
                                ),
                              ],
                            ),
                          ),
                        )
                      : _files.isEmpty
                          ? const Center(
                              child: Text('No folders or PDFs found.'),
                            )
                          : ListView.builder(
                              controller: scrollController,
                              itemCount: _files.length,
                              itemBuilder: (context, idx) {
                                final file = _files[idx];
                                if (file.mimeType ==
                                    DriveService.folderMimeType) {
                                  return ListTile(
                                    leading: const Icon(
                                      Icons.folder,
                                      color: Colors.amber,
                                    ),
                                    title: Text(
                                      file.name,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                    subtitle: const Text('Folder'),
                                    trailing: const Icon(Icons.chevron_right),
                                    onTap: () => _openFolder(file),
                                  );
                                }

                                final inWorkspace = existingIds.contains(file.id);
                                final selected = _selectedMap.containsKey(file.id);
                                return CheckboxListTile(
                                  value: inWorkspace || selected,
                                  onChanged: inWorkspace
                                      ? null
                                      : (val) {
                                          setState(() {
                                            if (val == true) {
                                              _selectedMap[file.id] = file;
                                            } else {
                                              _selectedMap.remove(file.id);
                                            }
                                          });
                                        },
                                  title: Text(
                                    file.name,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                  subtitle: Text(
                                    '${(file.size / 1024).toStringAsFixed(0)} KB${inWorkspace ? ' • Already in workspace' : ''}',
                                  ),
                                  secondary: const Icon(Icons.picture_as_pdf),
                                );
                              },
                            ),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: _selectedMap.isEmpty || _adding
                      ? null
                      : () async {
                          setState(() => _adding = true);
                          await provider
                              .addDriveDocuments(_selectedMap.values.toList());
                          if (context.mounted) Navigator.pop(context);
                        },
                  child: Text(
                    _adding
                        ? 'Adding...'
                        : 'Add ${_selectedMap.length} PDF(s) to Workspace',
                  ),
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}
