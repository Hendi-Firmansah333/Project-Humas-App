import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:image_picker/image_picker.dart';
import 'package:poli_humas/config/api_config.dart';
import 'package:poli_humas/services/local_storage.dart';

class CloudinaryService {
  static const String _tokenKey = 'auth_token';

  /// Mengunggah gambar langsung ke server backend VPS (/api/uploads) dan mengembalikan URL publik.
  static Future<String?> uploadImage(String filePath) async {
    try {
      final file = XFile(filePath);
      final rawName = file.name.isNotEmpty
          ? file.name
          : filePath.split(RegExp(r'[/\\]')).last;
      final fileName = rawName.isNotEmpty ? rawName : 'upload.jpg';

      final MultipartFile multipartFile;
      if (kIsWeb) {
        final bytes = await file.readAsBytes();
        if (bytes.isEmpty) {
          throw Exception('File gambar kosong atau tidak ditemukan di perangkat.');
        }
        multipartFile = MultipartFile.fromBytes(bytes, filename: fileName);
      } else {
        final length = await file.length();
        if (length <= 0) {
          throw Exception('File gambar kosong atau tidak ditemukan di perangkat.');
        }
        multipartFile = await MultipartFile.fromFile(filePath, filename: fileName);
      }

      final token = await LocalStorage.getString(_tokenKey);
      final headers = <String, dynamic>{
        'Accept': 'application/json',
      };
      if (token != null && token.isNotEmpty) {
        headers['Authorization'] = 'Bearer $token';
      }

      final dio = Dio(
        BaseOptions(
          connectTimeout: const Duration(seconds: 15),
          sendTimeout: const Duration(seconds: 45),
          receiveTimeout: const Duration(seconds: 30),
          headers: headers,
        ),
      );
      final formData = FormData.fromMap({
        'file': multipartFile,
      });

      final baseUrl = ApiConfig.baseUrl.replaceAll(RegExp(r'/+$'), '');
      final response = await dio.post(
        '$baseUrl/uploads',
        data: formData,
      );

      if (response.statusCode == 200 || response.statusCode == 201) {
        final raw = response.data;
        if (raw is Map<String, dynamic>) {
          final payload = raw['data'] is Map<String, dynamic>
              ? raw['data'] as Map<String, dynamic>
              : raw;
          final url = (payload['url'] ?? payload['fileUrl'] ?? payload['secure_url']) as String?;
          if (url != null && url.isNotEmpty) {
            return url;
          }
        }
        throw Exception('URL foto tidak diterima dari server.');
      } else {
        throw Exception('Gagal mengunggah ke server (Status: ${response.statusCode})');
      }
    } on DioException catch (e) {
      if (e.type == DioExceptionType.connectionTimeout ||
          e.type == DioExceptionType.sendTimeout ||
          e.type == DioExceptionType.receiveTimeout) {
        throw Exception(
          'Koneksi timeout saat mengunggah foto. Periksa sinyal internet Anda.',
        );
      }
      throw Exception('Gagal mengunggah foto ke server: ${e.message ?? e}');
    } catch (e) {
      throw Exception('Gagal mengunggah foto ke server: $e');
    }
  }
}
