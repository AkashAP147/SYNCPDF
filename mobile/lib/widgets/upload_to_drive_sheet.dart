import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/workspace_models.dart';
import '../providers/workspace_provider.dart';

class UploadToDriveSheet extends StatefulWidget {
  const UploadToDriveSheet({super.key});

  @override
  State<UploadToDriveSheet> createState() => _UploadToDriveSheetState();
}

class _UploadToDriveSheetState extends State<UploadToDriveSheet> {
  File? _pickedFile;
  String? _pickedName;
  late String _targetWorkspaceId;
  final List<Map<String, String>> _crumbs = [
    {'id': 'root', 'name': 'My Drive'}
  ];
  List<DriveFileItem> _folders = [];
  bool _loadingFolders = true;
  bool _uploading = false;
  String? _error;

  String get _currentFolderId => _crumbs.last['id']!;
  String get _currentFolderName => _crumbs.last['name']!;

  @override
  void initState() {
    super.initState();
    _targetWorkspaceId = context.read<WorkspaceProvider>().activeWorkspaceId;
    _loadFolders();
  }

  Future<void> _loadFolders() async {
    setState(() {
      _loadingFolders = true;
      _error = null;
    });
    try {
      final drive = context.read<WorkspaceProvider>().driveService;
      final res = await drive.listFolders(parentId: _currentFolderId);
      if (mounted) {
        setState(() {
          _folders = res;
          _loadingFolders = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _loadingFolders = false;
        });
      }
    }
  }

  Future<void> _pickPdf() async {
    final res = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf'],
    );
    if (res != null && res.isNotEmpty && res.first.path != null) {
      setState(() {
        _pickedFile = File(res.first.path!);
        _pickedName = res.first.name;
      });
    }
  }

  Future<void> _createFolder() async {
    final ctrl = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('New Folder in $_currentFolderName'),
        content: TextField(
          controller: ctrl,
          decoration: const InputDecoration(hintText: 'Folder name'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, ctrl.text.trim()),
            child: const Text('Create'),
          ),
        ],
      ),
    );
    if (name == null || name.isEmpty || !mounted) return;
    try {
      final drive = context.read<WorkspaceProvider>().driveService;
      await drive.createFolder(name, parentId: _currentFolderId);
      await _loadFolders();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<WorkspaceProvider>();

    return Padding(
      padding: EdgeInsets.fromLTRB(
        16,
        16,
        16,
        16 + MediaQuery.of(context).viewInsets.bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Expanded(
                child: Text(
                  'Upload PDF to Google Drive',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600),
                ),
              ),
              IconButton(
                icon: const Icon(Icons.close),
                onPressed: () => Navigator.pop(context),
              ),
            ],
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: _uploading ? null : _pickPdf,
            icon: const Icon(Icons.upload_file),
            label: Text(
              _pickedName ?? 'Choose PDF from Phone Storage',
              overflow: TextOverflow.ellipsis,
            ),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            value: _targetWorkspaceId,
            decoration: const InputDecoration(
              labelText: 'Add to SYNCPDF Workspace',
              border: OutlineInputBorder(),
              isDense: true,
            ),
            items: provider.workspacesList
                .map(
                  (w) => DropdownMenuItem(
                    value: w.id,
                    child: Text(w.name),
                  ),
                )
                .toList(),
            onChanged: (v) {
              if (v != null) setState(() => _targetWorkspaceId = v);
            },
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              if (_crumbs.length > 1)
                IconButton(
                  icon: const Icon(Icons.arrow_back),
                  onPressed: () {
                    _crumbs.removeLast();
                    _loadFolders();
                  },
                ),
              Expanded(
                child: Text(
                  'Drive Folder: $_currentFolderName',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              TextButton.icon(
                onPressed: _createFolder,
                icon: const Icon(Icons.create_new_folder_outlined, size: 18),
                label: const Text('New'),
              ),
            ],
          ),
          SizedBox(
            height: 160,
            child: _loadingFolders
                ? const Center(child: CircularProgressIndicator())
                : _folders.isEmpty
                    ? Center(
                        child: Text(
                          'No subfolders in $_currentFolderName.\nFile will upload here.',
                          textAlign: TextAlign.center,
                        ),
                      )
                    : ListView.builder(
                        itemCount: _folders.length,
                        itemBuilder: (_, idx) {
                          final f = _folders[idx];
                          return ListTile(
                            dense: true,
                            leading: const Icon(Icons.folder, color: Colors.amber),
                            title: Text(f.name),
                            trailing: const Icon(Icons.chevron_right),
                            onTap: () {
                              _crumbs.add({'id': f.id, 'name': f.name});
                              _loadFolders();
                            },
                          );
                        },
                      ),
          ),
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(
              _error!,
              style: const TextStyle(color: Colors.red, fontSize: 12),
            ),
          ],
          const SizedBox(height: 12),
          FilledButton(
            onPressed: _pickedFile == null || _uploading
                ? null
                : () async {
                    setState(() {
                      _uploading = true;
                      _error = null;
                    });
                    try {
                      await provider.uploadPdfToWorkspace(
                        file: _pickedFile!,
                        fileName: _pickedName!,
                        targetWorkspaceId: _targetWorkspaceId,
                        driveParentId: _currentFolderId,
                      );
                      if (context.mounted) Navigator.pop(context);
                    } catch (e) {
                      if (mounted) {
                        setState(() {
                          _error = e.toString();
                          _uploading = false;
                        });
                      }
                    }
                  },
            child: Text(_uploading ? 'Uploading to Drive...' : 'Upload & Add'),
          ),
        ],
      ),
    );
  }
}
