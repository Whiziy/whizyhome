import 'package:flutter_test/flutter_test.dart';
import 'package:whizyhome/service.dart';

void main() {
  test('runtime lock memuat daftar paket dari aset', () async {
    TestWidgetsFlutterBinding.ensureInitialized();
    final lock = await RuntimeLock.load();
    expect(lock.arch, 'aarch64');
    expect(lock.packages, isNotEmpty);
    expect(lock.packages.every((pkg) => pkg.sha256.length == 64), isTrue);
    expect(lock.packages.map((pkg) => pkg.name), contains('nodejs'));
  });
}
