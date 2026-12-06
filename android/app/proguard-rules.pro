# R8 mempertahankan nama kelas aplikasi agar refleksi aman.
-keep class site.anisuba.whizyhome.** { *; }

# commons-compress dan xz membawa referensi opsional.
-dontwarn org.osgi.**
-dontwarn javax.annotation.**
-dontwarn org.tukaani.xz.**

# WebView.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
