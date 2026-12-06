import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

/// Satu paket .deb yang dibutuhkan runtime.
class RuntimePackage {
  const RuntimePackage({
    required this.name,
    required this.version,
    required this.filename,
    required this.sha256,
    required this.size,
  });

  final String name;
  final String version;
  final String filename;
  final String sha256;
  final int size;

  factory RuntimePackage.fromJson(Map<String, dynamic> json) {
    return RuntimePackage(
      name: json['name'] as String,
      version: json['version'] as String,
      filename: json['filename'] as String,
      sha256: json['sha256'] as String,
      size: (json['size'] as num).toInt(),
    );
  }
}

/// Isi `assets/runtime.lock.json`: paket sudah urut dependensi.
class RuntimeLock {
  const RuntimeLock({
    required this.arch,
    required this.base,
    required this.totalBytes,
    required this.packages,
  });

  final String arch;
  final String base;
  final int totalBytes;
  final List<RuntimePackage> packages;

  static Future<RuntimeLock> load() async {
    final raw = await rootBundle.loadString('assets/runtime.lock.json');
    final json = jsonDecode(raw) as Map<String, dynamic>;
    final list = (json['packages'] as List)
        .map((item) => RuntimePackage.fromJson(item as Map<String, dynamic>))
        .toList();
    return RuntimeLock(
      arch: json['arch'] as String,
      base: json['base'] as String,
      totalBytes: (json['totalBytes'] as num).toInt(),
      packages: list,
    );
  }
}

class RuntimePaths {
  RuntimePaths(this.root);

  final Directory root;

  Directory get prefix => Directory('${root.path}/prefix');
  Directory get usr => Directory('${prefix.path}/usr');
  Directory get home => Directory('${prefix.path}/home');
  Directory get logs => Directory('${root.path}/logs');
  Directory get cache => Directory('${root.path}/cache');
  Directory get tmp => Directory('${root.path}/tmp');
  File get config => File('${root.path}/config.json');
}

class RuntimeService {
  RuntimePaths? _paths;
  RuntimeLock? _lock;

  Future<RuntimePaths> paths() async {
    final cached = _paths;
    if (cached != null) return cached;
    final base = await getApplicationSupportDirectory();
    final root = Directory('${base.path}/runtime');
    if (!root.existsSync()) root.createSync(recursive: true);
    _paths = RuntimePaths(root);
    return _paths!;
  }

  Future<RuntimeLock> lock() async => _lock ??= await RuntimeLock.load();

  Future<bool> isInstalled() async {
    final p = await paths();
    final node = File('${p.usr.path}/bin/node');
    final panel = File('${p.home.path}/whizyhome/server.js');
    return node.existsSync() && panel.existsSync();
  }

  /// Unduh semua paket, verifikasi SHA-256, lalu ekstrak ke prefix.
  Future<void> install({
    void Function(String label, double progress)? onProgress,
  }) async {
    final p = await paths();
    final manifest = await lock();

    p.cache.createSync(recursive: true);
    p.usr.createSync(recursive: true);
    p.home.createSync(recursive: true);
    p.logs.createSync(recursive: true);
    p.tmp.createSync(recursive: true);

    final total = manifest.packages.fold<int>(0, (sum, item) => sum + item.size);
    var done = 0;

    for (final pkg in manifest.packages) {
      final baseDone = done;
      final file = await download(
        pkg,
        base: manifest.base,
        onProgress: (received, _) {
          final ratio = total == 0 ? 0.0 : (baseDone + received) / total;
          onProgress?.call('Mengunduh ${pkg.name}', ratio.clamp(0.0, 0.9));
        },
      );
      onProgress?.call('Memasang ${pkg.name}', (0.9 + 0.1 * (done / total)).clamp(0.0, 1.0));
      await extractDeb(file, p.usr);
      done += pkg.size;
    }

    onProgress?.call('Runtime siap', 1);
  }

  Future<File> download(
    RuntimePackage pkg, {
    String? base,
    void Function(int received, int total)? onProgress,
  }) async {
    final p = await paths();
    p.cache.createSync(recursive: true);
    final target = File('${p.cache.path}/${pkg.filename.split('/').last}');

    if (target.existsSync() && await _digest(target) == pkg.sha256) {
      onProgress?.call(pkg.size, pkg.size);
      return target;
    }

    final source = '${base ?? 'https://packages.termux.dev/apt/termux-main'}/${pkg.filename}';
    final client = http.Client();
    try {
      final request = http.Request('GET', Uri.parse(source));
      final response = await client.send(request);
      if (response.statusCode != 200) {
        throw HttpException('HTTP ${response.statusCode} dari $source');
      }
      final expected = response.contentLength ?? pkg.size;
      final sink = target.openWrite();
      var received = 0;
      try {
        await for (final chunk in response.stream) {
          sink.add(chunk);
          received += chunk.length;
          onProgress?.call(received, expected);
        }
      } finally {
        await sink.close();
      }
    } finally {
      client.close();
    }

    final digest = await _digest(target);
    if (digest != pkg.sha256) {
      target.deleteSync();
      throw Exception('SHA-256 ${pkg.name} tidak cocok. Unduhan dibatalkan.');
    }
    return target;
  }

  Future<String> _digest(File file) async {
    final digest = await sha256.bind(file.openRead()).first;
    return digest.toString();
  }

  /// Bongkar `.deb` (format ar) lalu ekstrak `data.tar.*` ke folder tujuan.
  Future<void> extractDeb(File deb, Directory destination) async {
    final bytes = await deb.readAsBytes();
    final data = _readArMember(bytes, 'data.tar');
    if (data == null) {
      throw Exception('${deb.path} bukan paket .deb yang dikenal');
    }

    Uint8List tarBytes;
    if (data.name.endsWith('.xz')) {
      tarBytes = XZDecoder().decodeBytes(data.content);
    } else if (data.name.endsWith('.gz')) {
      tarBytes = GZipDecoder().decodeBytes(data.content);
    } else if (data.name.endsWith('.zst')) {
      tarBytes = ZstdDecoder().decodeBytes(data.content);
    } else {
      tarBytes = data.content;
    }

    final archive = TarDecoder().decodeBytes(tarBytes);
    destination.createSync(recursive: true);

    for (final entry in archive.files) {
      final relative = _relativePath(entry.name);
      if (relative == null || relative.isEmpty) continue;
      final target = '${destination.path}/$relative';

      if (entry.isSymbolicLink) {
        final linkTarget = entry.symbolicLink;
        if (linkTarget == null) continue;
        final link = Link(target);
        if (link.existsSync() || File(target).existsSync()) {
          await _remove(target);
        }
        Directory(File(target).parent.path).createSync(recursive: true);
        link.createSync(linkTarget);
        continue;
      }

      if (entry.isDirectory) {
        Directory(target).createSync(recursive: true);
        continue;
      }

      final file = File(target);
      file.parent.createSync(recursive: true);
      file.writeAsBytesSync(entry.content, flush: false);
      final mode = entry.mode & 0x1FF;
      if (mode != 0) {
        try {
          await Process.run('/system/bin/chmod', [mode.toRadixString(8), target]);
        } catch (_) {
          // chmod bisa gagal di beberapa perangkat; file tetap terpasang.
        }
      }
    }
  }

  Future<void> _remove(String target) async {
    final type = FileSystemEntity.typeSync(target, followLinks: false);
    if (type == FileSystemEntityType.directory) {
      Directory(target).deleteSync(recursive: true);
    } else if (type != FileSystemEntityType.notFound) {
      File(target).deleteSync();
    }
  }

  /// `data/data/com.termux/files/usr/x` -> `x`.
  static String? _relativePath(String name) {
    var path = name;
    while (path.startsWith('./')) {
      path = path.substring(2);
    }
    const marker = 'data/data/com.termux/files/usr/';
    final index = path.indexOf(marker);
    if (index >= 0) return path.substring(index + marker.length);
    if (path.startsWith('usr/')) return path.substring(4);
    return path;
  }

  static _ArMember? _readArMember(Uint8List bytes, String prefix) {
    const magic = '!<arch>\n';
    if (bytes.length < magic.length) return null;
    if (String.fromCharCodes(bytes.sublist(0, magic.length)) != magic) return null;

    var offset = magic.length;
    while (offset + 60 <= bytes.length) {
      final header = String.fromCharCodes(bytes.sublist(offset, offset + 60));
      final name = header.substring(0, 16).trim();
      final size = int.tryParse(header.substring(48, 58).trim()) ?? 0;
      final start = offset + 60;
      final end = start + size;
      if (end > bytes.length) return null;
      final clean = name.endsWith('/') ? name.substring(0, name.length - 1) : name;
      if (clean.startsWith(prefix)) {
        return _ArMember(clean, Uint8List.sublistView(bytes, start, end));
      }
      offset = end + (size.isOdd ? 1 : 0);
    }
    return null;
  }

  List<String> linkerArgs(String binary, List<String> args) {
    return ['/system/bin/linker64', binary, ...args];
  }

  /// Jalankan panel lewat linker64 karena Android 10+ melarang exec dari data app.
  Future<Process> startPanel({required int port}) async {
    final p = await paths();
    final env = <String, String>{
      'HOME': p.home.path,
      'PWD': p.home.path,
      'TMPDIR': p.tmp.path,
      'LD_LIBRARY_PATH': '${p.usr.path}/lib',
      'PATH': '${p.usr.path}/bin:/system/bin:/system/xbin',
      'WHIZY_HOME': '${p.home.path}/.whizyhome',
      'WHIZY_PORT': '$port',
    };
    p.tmp.createSync(recursive: true);
    return Process.start(
      '/system/bin/linker64',
      ['${p.usr.path}/bin/node', '${p.home.path}/whizyhome/server.js'],
      environment: env,
      workingDirectory: p.home.path,
    );
  }

  /// Ambil kode panel dari GitHub memakai git hasil runtime.
  Future<void> fetchPanel() async {
    final p = await paths();
    final target = Directory('${p.home.path}/whizyhome');
    if (File('${target.path}/server.js').existsSync()) return;
    target.parent.createSync(recursive: true);

    final git = '${p.usr.path}/bin/git';
    final result = await Process.run(
      '/system/bin/linker64',
      ['-e', git, 'clone', '--depth', '1', 'https://github.com/Whiziy/whizyhome.git', target.path],
      environment: {
        'HOME': p.home.path,
        'PATH': '${p.usr.path}/bin:/system/bin',
        'LD_LIBRARY_PATH': '${p.usr.path}/lib',
        'GIT_EXEC_PATH': '${p.usr.path}/libexec/git-core',
      },
    );
    if (result.exitCode != 0) {
      throw Exception('git clone gagal: ${result.stderr}');
    }
  }

  Future<Map<String, dynamic>> readConfig() async {
    final p = await paths();
    if (!p.config.existsSync()) return {'port': 8090};
    return jsonDecode(p.config.readAsStringSync()) as Map<String, dynamic>;
  }

  Future<void> writeConfig(Map<String, dynamic> config) async {
    final p = await paths();
    p.config.writeAsStringSync(const JsonEncoder.withIndent('  ').convert(config));
  }
}

class _ArMember {
  const _ArMember(this.name, this.content);

  final String name;
  final Uint8List content;
}
