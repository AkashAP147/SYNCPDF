import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/workspace_provider.dart';
import '../widgets/drive_picker_sheet.dart';
import '../widgets/upload_to_drive_sheet.dart';
import 'pdf_reader_screen.dart';

class DashboardScreen extends StatelessWidget {
  const DashboardScreen({super.key});

  void _openReader(BuildContext context, String documentId) {
    if (ModalRoute.of(context)?.isCurrent != true) return;
    final provider = context.read<WorkspaceProvider>();
    provider.openTab(documentId);
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => PdfReaderScreen(documentId: documentId),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<WorkspaceProvider>();
    final ws = provider.workspace;
    final docs = provider.documentsList;

    final recentlyRead = docs
        .where((d) => ws.readingProgress.containsKey(d.id))
        .toList()
      ..sort((a, b) {
        final pa = ws.readingProgress[a.id]?.updatedAt ?? 0;
        final pb = ws.readingProgress[b.id]?.updatedAt ?? 0;
        return pb.compareTo(pa);
      });

    final continueDoc = (ws.activeDocumentId != null &&
            ws.documents.containsKey(ws.activeDocumentId))
        ? ws.documents[ws.activeDocumentId]
        : (recentlyRead.isNotEmpty
            ? recentlyRead.first
            : (docs.isNotEmpty ? docs.first : null));

    return Scaffold(
      appBar: AppBar(
        title: const Text('SYNCPDF'),
        actions: [
          IconButton(
            tooltip: provider.driveConnected
                ? 'Drive: ${provider.driveEmail ?? 'Connected'}'
                : 'Connect Google Drive',
            icon: Icon(
              provider.driveConnected ? Icons.cloud_done : Icons.cloud_off,
              color: provider.driveConnected ? Colors.green : Colors.amber,
            ),
            onPressed: () {
              showDialog(
                context: context,
                builder: (ctx) => AlertDialog(
                  title: Text(
                    provider.driveConnected
                        ? 'Google Drive Connected'
                        : 'Google Drive Not Connected',
                  ),
                  content: Text(
                    provider.driveConnected
                        ? 'Connected Gmail:\n${provider.driveEmail ?? 'Google Account'}'
                        : 'Connect a Gmail account to access your Drive PDFs.',
                  ),
                  actions: [
                    TextButton(
                      onPressed: () => Navigator.pop(ctx),
                      child: const Text('Close'),
                    ),
                    FilledButton(
                      onPressed: () async {
                        Navigator.pop(ctx);
                        try {
                          await provider.switchDriveAccount();
                        } catch (_) {}
                      },
                      child: Text(
                        provider.driveConnected
                            ? 'Switch Gmail'
                            : 'Connect Drive',
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: Chip(
              avatar: Icon(
                provider.isOnline ? Icons.cloud_done : Icons.cloud_off,
                size: 16,
                color: provider.isOnline ? Colors.green : Colors.orange,
              ),
              label: Text(
                provider.isOnline ? 'Synced' : 'Offline',
                style: const TextStyle(fontSize: 12),
              ),
            ),
          ),
        ],
      ),
      floatingActionButton: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          FloatingActionButton.small(
            heroTag: 'upload_pdf',
            tooltip: 'Upload PDF from Phone to Drive',
            onPressed: () {
              showModalBottomSheet(
                context: context,
                isScrollControlled: true,
                builder: (_) => const UploadToDriveSheet(),
              );
            },
            child: const Icon(Icons.upload_file),
          ),
          const SizedBox(height: 8),
          FloatingActionButton.extended(
            heroTag: 'add_drive_pdf',
            onPressed: () {
              showModalBottomSheet(
                context: context,
                isScrollControlled: true,
                builder: (_) => const DrivePickerSheet(),
              );
            },
            icon: const Icon(Icons.add),
            label: const Text('Add PDF'),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (continueDoc != null) ...[
            Card(
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
              ),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'CONTINUE READING',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        letterSpacing: 0.8,
                        color: Colors.indigo,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      continueDoc.name,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                      ),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 4),
                    Builder(
                      builder: (context) {
                        final p = ws.readingProgress[continueDoc.id];
                        return Text(
                          p != null
                              ? 'Page ${p.page}${p.totalPages > 0 ? ' of ${p.totalPages}' : ''}'
                              : 'Not started yet',
                          style: TextStyle(
                            fontSize: 13,
                            color: Theme.of(context).colorScheme.onSurfaceVariant,
                          ),
                        );
                      },
                    ),
                    const SizedBox(height: 12),
                    FilledButton.icon(
                      onPressed: () => _openReader(context, continueDoc.id),
                      icon: const Icon(Icons.menu_book),
                      label: const Text('Resume'),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
          ],
          Row(
            children: [
              Expanded(
                child: _StatCard(
                  label: 'Documents',
                  value: '${docs.length}',
                  icon: Icons.picture_as_pdf,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _StatCard(
                  label: 'Open Tabs',
                  value: '${provider.orderedTabs.length}',
                  icon: Icons.tab,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _StatCard(
                  label: 'Bookmarks',
                  value: '${ws.bookmarks.length}',
                  icon: Icons.bookmark,
                ),
              ),
            ],
          ),
          const SizedBox(height: 20),
          const Text(
            'Recently Read',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 8),
          if (recentlyRead.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 24),
              child: Center(
                child: Text('No reading history yet. Open a PDF to begin.'),
              ),
            )
          else
            ...recentlyRead.take(5).map((doc) {
              final p = ws.readingProgress[doc.id];
              return ListTile(
                leading: const Icon(Icons.picture_as_pdf, color: Colors.indigo),
                title: Text(doc.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: p != null
                    ? Text('Page ${p.page}${p.totalPages > 0 ? ' / ${p.totalPages}' : ''}')
                    : null,
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _openReader(context, doc.id),
              );
            }),
        ],
      ),
    );
  }
}

class _StatCard extends StatelessWidget {
  final String label;
  final String value;
  final IconData icon;

  const _StatCard({
    required this.label,
    required this.value,
    required this.icon,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            Icon(icon, color: Colors.indigo, size: 22),
            const SizedBox(height: 6),
            Text(
              value,
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
            ),
            Text(
              label,
              style: const TextStyle(fontSize: 11),
            ),
          ],
        ),
      ),
    );
  }
}
