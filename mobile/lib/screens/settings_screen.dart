import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/workspace_provider.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<WorkspaceProvider>();
    final user = provider.user;
    final currentTheme = provider.workspace.settings.theme;

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        children: [
          if (user != null)
            ListTile(
              leading: CircleAvatar(
                backgroundImage:
                    user.photoURL != null ? NetworkImage(user.photoURL!) : null,
                child: user.photoURL == null ? const Icon(Icons.person) : null,
              ),
              title: Text(user.displayName ?? 'SYNCPDF User'),
              subtitle: Text(user.email ?? ''),
            ),
          const Divider(),
          const ListTile(
            title: Text('Theme', style: TextStyle(fontWeight: FontWeight.w600)),
          ),
          RadioListTile<String>(
            title: const Text('System'),
            value: 'system',
            groupValue: currentTheme,
            onChanged: (v) => provider.updateTheme(v!),
          ),
          RadioListTile<String>(
            title: const Text('Light'),
            value: 'light',
            groupValue: currentTheme,
            onChanged: (v) => provider.updateTheme(v!),
          ),
          RadioListTile<String>(
            title: const Text('Dark'),
            value: 'dark',
            groupValue: currentTheme,
            onChanged: (v) => provider.updateTheme(v!),
          ),
          const Divider(),
          ListTile(
            leading: Icon(
              provider.driveConnected ? Icons.cloud_done : Icons.cloud_off,
              color: provider.driveConnected ? Colors.green : Colors.amber,
            ),
            title: Text(
              provider.driveConnected
                  ? 'Google Drive Connected'
                  : 'Connect Google Drive',
            ),
            subtitle: Text(
              provider.driveEmail ?? 'No Gmail account connected',
            ),
            trailing: TextButton(
              onPressed: () async {
                try {
                  await provider.switchDriveAccount();
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        content: Text(
                          'Connected Drive to ${provider.driveEmail ?? 'Google Account'}',
                        ),
                      ),
                    );
                  }
                } catch (e) {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text(e.toString())),
                    );
                  }
                }
              },
              child: Text(provider.driveConnected ? 'Switch Gmail' : 'Connect'),
            ),
          ),
          const Divider(),
          SwitchListTile(
            secondary: const Icon(Icons.sync),
            title: const Text('Live Page Sync (Auto-follow)'),
            subtitle: const Text(
              'When ON, automatically scrolls to page changes from desktop while reading',
            ),
            value: provider.liveFollow,
            onChanged: (val) => provider.setLiveFollow(val),
          ),
          const Divider(),
          ListTile(
            leading: const Icon(Icons.cleaning_services_outlined),
            title: const Text('Clear Temporary PDF Cache'),
            subtitle: const Text('Frees local cached PDFs (Drive files untouched)'),
            onTap: () async {
              await provider.driveService.clearTempCache();
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('Temporary PDF cache cleared.')),
                );
              }
            },
          ),
          ListTile(
            leading: const Icon(Icons.logout, color: Colors.red),
            title: const Text('Sign Out', style: TextStyle(color: Colors.red)),
            onTap: provider.signOut,
          ),
        ],
      ),
    );
  }
}
