import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'service.dart';

class SetupScreen extends StatefulWidget {
  const SetupScreen({super.key, required this.runtime, required this.onFinished});

  final RuntimeService runtime;
  final VoidCallback onFinished;

  @override
  State<SetupScreen> createState() => _SetupScreenState();
}

class _SetupScreenState extends State<SetupScreen> {
  final _portController = TextEditingController(text: '8090');
  double _progress = 0;
  String _status = 'Runtime diunduh sekali saat setup.';
  bool _busy = false;
  bool _failed = false;

  @override
  void dispose() {
    _portController.dispose();
    super.dispose();
  }

  Future<void> _install() async {
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _failed = false;
      _progress = 0;
      _status = 'Menyiapkan folder runtime…';
    });

    try {
      final port = int.tryParse(_portController.text.trim()) ?? 8090;
      if (port < 1024 || port > 65535) {
        throw Exception('Port harus antara 1024 dan 65535.');
      }
      await widget.runtime.writeConfig({'port': port});

      await widget.runtime.install(
        onProgress: (label, progress) {
          if (!mounted) return;
          setState(() {
            _status = label;
            _progress = progress.clamp(0, 1);
          });
        },
      );

      if (!mounted) return;
      setState(() {
        _status = 'Mengambil kode panel…';
        _progress = 1;
      });
      await widget.runtime.fetchPanel();

      if (!mounted) return;
      setState(() {
        _busy = false;
        _status = 'Siap.';
      });
      widget.onFinished();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _failed = true;
        _status = 'Gagal: $error';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final percent = (_progress * 100).round();

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 460),
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 34,
                        height: 34,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: theme.colorScheme.primary,
                          borderRadius: BorderRadius.circular(9),
                        ),
                        child: Text(
                          'W',
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            color: theme.colorScheme.onPrimary,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Text('WhizyHome', style: theme.textTheme.titleMedium),
                    ],
                  ),
                  const SizedBox(height: 32),
                  Text('Siapkan server', style: theme.textTheme.headlineSmall),
                  const SizedBox(height: 8),
                  Text(
                    'Runtime diunduh sekali saat setup, sekitar 50 MB. Butuh koneksi internet dan ruang kosong sekitar 250 MB.',
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 24),
                  TextField(
                    controller: _portController,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    enabled: !_busy,
                    decoration: const InputDecoration(
                      labelText: 'Port panel',
                      helperText: 'Panel hanya bisa dibuka dari HP ini.',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 24),
                  if (_busy || _progress > 0)
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        LinearProgressIndicator(value: _progress),
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Expanded(
                              child: Text(_status, style: theme.textTheme.bodySmall),
                            ),
                            Text('$percent%', style: theme.textTheme.bodySmall),
                          ],
                        ),
                      ],
                    ),
                  if (_failed)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Text(
                        _status,
                        style: TextStyle(color: theme.colorScheme.error),
                      ),
                    ),
                  const SizedBox(height: 24),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: _busy ? null : _install,
                      child: Text(_busy ? 'Memasang…' : 'Mulai pasang'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
