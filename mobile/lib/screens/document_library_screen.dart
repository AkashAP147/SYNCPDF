import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/workspace_provider.dart';
import '../widgets/drive_picker_sheet.dart';
import 'pdf_reader_screen.dart';

class DocumentLibraryScreen extends StatefulWidget {
  const DocumentLibraryScreen({super.key});

  @override
  State<DocumentLibraryScreen> createState() => _DocumentLibraryScreenState();
}

class _DocumentLibraryScreenState extends State<DocumentLibraryScreen> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<WorkspaceProvider>();
    final docs = provider.documentsList.where((d) {
      if (_query.trim().isEmpty) return true;
      return d.name.toLowerCase().contains(_query.trim().toLowerCase());
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Document Library'),
        actions: [
          IconButton(
            icon: const Icon(Icons.add),
            tooltip: 'Add PDF from Drive',
            onPressed: () {
              showModalBottomSheet(
                context: context,
                isScrollControlled: true,
                builder: (_) => const DrivePickerSheet(),
              );
            },
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(12),
            child: TextField(
              onChanged: (v) => setState(() => _query = v),
              decoration: InputDecoration(
                hintText: 'Search workspace documents...',
                prefixIcon: const Icon(Icons.search),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
                isDense: true,
              ),
            ),
          ),
          Expanded(
            child: docs.isEmpty
                ? const Center(child: Text('No documents in your workspace.'))
                : ListView.builder(
                    itemCount: docs.length,
                    itemBuilder: (context, idx) {
                      final doc = docs[idx];
                      final prog = provider.workspace.readingProgress[doc.id];
                      return ListTile(
                        leading: const Icon(
                          Icons.picture_as_pdf,
                          color: Colors.indigo,
                        ),
                        title: Text(
                          doc.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        subtitle: Text(
                          '${(doc.size / 1024).toStringAsFixed(0)} KB${prog != null ? ' • Page ${prog.page}' : ''}',
                        ),
                        trailing: IconButton(
                          icon: const Icon(Icons.delete_outline),
                          tooltip: 'Remove from workspace',
                          onPressed: () => provider.removeDocument(doc.id),
                        ),
                        onTap: () {
                          if (ModalRoute.of(context)?.isCurrent != true) return;
                          provider.openTab(doc.id);
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) =>
                                  PdfReaderScreen(documentId: doc.id),
                            ),
                          );
                        },
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
