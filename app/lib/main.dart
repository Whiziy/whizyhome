import 'package:flutter/material.dart';

import 'panel.dart';
import 'service.dart';
import 'setup.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const WhizyHomeApp());
}

class WhizyHomeApp extends StatelessWidget {
  const WhizyHomeApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'WhizyHome',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFFE5A13C),
          brightness: Brightness.dark,
        ),
        useMaterial3: true,
      ),
      home: const RootScreen(),
    );
  }
}

class RootScreen extends StatefulWidget {
  const RootScreen({super.key});

  @override
  State<RootScreen> createState() => _RootScreenState();
}

class _RootScreenState extends State<RootScreen> {
  final RuntimeService _runtime = RuntimeService();
  bool _loading = true;
  bool _ready = false;

  @override
  void initState() {
    super.initState();
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    final ready = await _runtime.isInstalled();
    if (!mounted) return;
    setState(() {
      _ready = ready;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (!_ready) {
      return SetupScreen(
        runtime: _runtime,
        onFinished: () => setState(() => _ready = true),
      );
    }
    return PanelScreen(runtime: _runtime);
  }
}
