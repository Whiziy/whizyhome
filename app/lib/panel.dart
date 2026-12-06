import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:webview_flutter/webview_flutter.dart';

import 'service.dart';

class PanelScreen extends StatefulWidget {
  const PanelScreen({super.key, required this.runtime});

  final RuntimeService runtime;

  @override
  State<PanelScreen> createState() => _PanelScreenState();
}

class _PanelScreenState extends State<PanelScreen> {
  static const _channel = MethodChannel('site.anisuba.whizyhome/panel');

  WebViewController? _web;
  int _port = 8090;
  String _status = 'berhenti';
  bool _busy = false;
  bool _autostart = false;
  String _log = '';
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _boot();
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _boot() async {
    final config = await widget.runtime.readConfig();
    _port = (config['port'] as num?)?.toInt() ?? 8090;

    try {
      final info = await _channel.invokeMapMethod<String, dynamic>('getAutostart');
      _autostart = info?['enabled'] == true;
    } catch (_) {
      _autostart = false;
    }

    final running = await _isRunning();
    if (running) {
      await _waitForPanel();
      _openWebView();
      if (mounted) setState(() => _status = 'berjalan');
    }
    _startPolling();
  }

  void _startPolling() {
    _poll?.cancel();
    _poll = Timer.periodic(const Duration(seconds: 3), (_) async {
      final running = await _isRunning();
      if (!mounted) return;
      if (running && _web == null) {
        await _waitForPanel();
        _openWebView();
      }
      if (mounted) {
        setState(() => _status = running ? 'berjalan' : 'berhenti');
      }
    });
  }

  Future<bool> _isRunning() async {
    try {
      return await _channel.invokeMethod<bool>('status') ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<void> _start() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _status = 'menyala…';
      _log = '';
    });
    try {
      await _channel.invokeMethod('start', {'port': _port});
      await _waitForPanel();
      if (!mounted) return;
      _openWebView();
      setState(() {
        _busy = false;
        _status = 'berjalan';
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _status = 'gagal: $error';
      });
    }
  }

  Future<void> _stop() async {
    setState(() {
      _busy = true;
      _status = 'menghentikan…';
    });
    try {
      await _channel.invokeMethod('stop');
    } catch (_) {
      // proses mungkin sudah mati
    }
    if (!mounted) return;
    setState(() {
      _busy = false;
      _status = 'berhenti';
      _web = null;
    });
  }

  Future<void> _toggleAutostart(bool value) async {
    setState(() => _autostart = value);
    try {
      await _channel.invokeMethod('setAutostart', {'enabled': value, 'port': _port});
    } catch (_) {
      if (mounted) setState(() => _autostart = !value);
    }
  }

  Future<void> _refreshLog() async {
    try {
      final text = await _channel.invokeMethod<String>('logs') ?? '';
      if (mounted) setState(() => _log = text);
    } catch (_) {
      // abaikan
    }
  }

  Future<void> _waitForPanel() async {
    final client = HttpClient();
    try {
      for (var attempt = 0; attempt < 60; attempt++) {
        try {
          final request = await client.getUrl(Uri.parse('http://127.0.0.1:$_port/api/health'));
          final response = await request.close();
          await response.drain<void>();
          if (response.statusCode == 200) return;
        } catch (_) {
          // panel belum siap
        }
        await Future<void>.delayed(const Duration(milliseconds: 500));
      }
    } finally {
      client.close();
    }
    throw Exception('panel tidak merespons di port $_port');
  }

  void _openWebView() {
    final controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xFF121315))
      ..loadRequest(Uri.parse('http://127.0.0.1:$_port/'));
    setState(() => _web = controller);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final web = _web;

    return Scaffold(
      appBar: AppBar(
        title: const Text('WhizyHome'),
        actions: [
          IconButton(
            tooltip: 'Muat ulang log',
            onPressed: _refreshLog,
            icon: const Icon(Icons.receipt_long_outlined),
          ),
          IconButton(
            tooltip: _busy ? 'Tunggu…' : (_status == 'berjalan' ? 'Hentikan panel' : 'Nyalakan panel'),
            onPressed: _busy ? null : (_status == 'berjalan' ? _stop : _start),
            icon: Icon(_status == 'berjalan' ? Icons.stop : Icons.play_arrow),
          ),
        ],
      ),
      body: web != null
          ? WebViewWidget(controller: web)
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Row(
                  children: [
                    Icon(
                      _status == 'berjalan' ? Icons.circle : Icons.circle_outlined,
                      size: 10,
                      color: _status == 'berjalan' ? theme.colorScheme.primary : theme.colorScheme.outline,
                    ),
                    const SizedBox(width: 8),
                    Text(_status, style: theme.textTheme.bodyMedium),
                    const Spacer(),
                    Text('port $_port', style: theme.textTheme.bodySmall),
                  ],
                ),
                const SizedBox(height: 20),
                Text('Panel lokal', style: theme.textTheme.titleMedium),
                const SizedBox(height: 6),
                Text(
                  'Panel berjalan di 127.0.0.1 dan hanya bisa dibuka dari HP ini. Pakai menu Tunnel di panel untuk akses dari luar.',
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
                const SizedBox(height: 20),
                FilledButton.icon(
                  onPressed: _busy ? null : _start,
                  icon: const Icon(Icons.play_arrow),
                  label: Text(_busy ? 'Menyala…' : 'Nyalakan panel'),
                ),
                const SizedBox(height: 8),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  value: _autostart,
                  onChanged: _busy ? null : _toggleAutostart,
                  title: const Text('Nyalakan otomatis setelah reboot'),
                  subtitle: const Text('Butuh izin notifikasi untuk service latar belakang.'),
                ),
                const Divider(height: 32),
                Row(
                  children: [
                    Text('Log', style: theme.textTheme.titleSmall),
                    const Spacer(),
                    TextButton(onPressed: _refreshLog, child: const Text('Muat')),
                  ],
                ),
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFF0D0E10),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    _log.isEmpty ? '(kosong)' : _log,
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 11.5,
                      color: Color(0xFFD6DAE0),
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}
