import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/workspace_provider.dart';
import '../widgets/drive_picker_sheet.dart';
import 'pdf_reader_screen.dart';

class WorkspaceScreen extends StatelessWidget {
  const WorkspaceScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<WorkspaceProvider>();
    final ws = provider.workspace;
    final tabs = provider.orderedTabs;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Synchronized Tabs'),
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
      body: tabs.isEmpty
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.tab_unselected, size: 52, color: Colors.grey),
                    const SizedBox(height: 12),
                    const Text(
                      'No open tabs in your workspace.',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Tabs opened on desktop or Android appear here in exact order.',
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 16),
                    FilledButton.icon(
                      onPressed: () {
                        showModalBottomSheet(
                          context: context,
                          isScrollControlled: true,
                          builder: (_) => const DrivePickerSheet(),
                        );
                      },
                      icon: const Icon(Icons.add),
                      label: const Text('Add PDF from Drive'),
                    ),
                  ],
                ),
              ),
            )
          : ListView.builder(
              padding: const EdgeInsets.all(12),
              itemCount: tabs.length,
              itemBuilder: (context, idx) {
                final tab = tabs[idx];
                final doc = ws.documents[tab.documentId];
                if (doc == null) return const SizedBox.shrink();

                final isActive = ws.activeDocumentId == doc.id;
                final progress = ws.readingProgress[doc.id];

                return Card(
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                    side: isActive
                        ? const BorderSide(color: Colors.indigo, width: 1.5)
                        : BorderSide.none,
                  ),
                  child: ListTile(
                    leading: CircleAvatar(
                      backgroundColor:
                          isActive ? Colors.indigo : Colors.indigo.withValues(alpha: 0.12),
                      child: Text(
                        '${idx + 1}',
                        style: TextStyle(
                          color: isActive ? Colors.white : Colors.indigo,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                    title: Text(
                      doc.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    subtitle: Text(
                      [
                        if (isActive) 'Active tab',
                        if (progress != null)
                          'Page ${progress.page}${progress.totalPages > 0 ? ' / ${progress.totalPages}' : ''}'
                        else
                          'Page 1',
                      ].join(' • '),
                    ),
                    trailing: IconButton(
                      icon: const Icon(Icons.close),
                      tooltip: 'Close tab',
                      onPressed: () => provider.closeTab(tab.id),
                    ),
                    onTap: () async {
                      await provider.openTab(doc.id);
                      if (!context.mounted) return;
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => PdfReaderScreen(documentId: doc.id),
                        ),
                      );
                    },
                  ),
                );
              },
            ),
    );
  }
}
