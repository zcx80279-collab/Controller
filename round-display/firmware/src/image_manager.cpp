#include "image_manager.h"
#include <ArduinoJson.h>
#include <esp_heap_caps.h>

static const char* BG_META_PATH = "/bg_meta.json";
static const char* BG_META_TMP_PATH = "/bg_meta.tmp";
static const char* BG_UPLOAD_TMP_PATH = "/bg_upload.tmp";

String ImageManager::getPagePath(int pageIndex) {
  return String("/bg_p") + String(pageIndex) + ".rgb565";
}

uint32_t ImageManager::crc32Update(uint32_t crc, const uint8_t* data, size_t len) {
  for (size_t i = 0; i < len; ++i) {
    crc ^= data[i];
    for (int k = 0; k < 8; ++k) {
      if (crc & 1) {
        crc = (crc >> 1) ^ 0xEDB88320UL;
      } else {
        crc >>= 1;
      }
    }
  }
  return crc;
}

static int b64Val(char c) {
  if (c >= 'A' && c <= 'Z') return c - 'A';
  if (c >= 'a' && c <= 'z') return c - 'a' + 26;
  if (c >= '0' && c <= '9') return c - '0' + 52;
  if (c == '+') return 62;
  if (c == '/') return 63;
  return -1;
}

size_t ImageManager::decodeBase64(const char* input, uint8_t* outBuf, size_t outMaxLen) {
  if (!input || !outBuf) return 0;
  size_t outLen = 0;
  uint32_t accum = 0;
  int bits = 0;

  for (const char* p = input; *p != '\0'; ++p) {
    char c = *p;
    if (c == '=' || c == '\r' || c == '\n' || c == ' ') continue;
    int v = b64Val(c);
    if (v < 0) continue;
    accum = (accum << 6) | static_cast<uint32_t>(v);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (outLen < outMaxLen) {
        outBuf[outLen++] = static_cast<uint8_t>((accum >> bits) & 0xFF);
      }
    }
  }
  return outLen;
}

bool ImageManager::begin() {
  // Allocate 360x360 RGB565 buffers in 8MB OPI PSRAM for instant 0ms swipe rendering
  for (int i = 0; i < RMC_IMAGE_MAX_PAGES; ++i) {
    if (!_pageBuffers[i]) {
      _pageBuffers[i] = static_cast<uint16_t*>(
          heap_caps_malloc(RMC_IMAGE_BYTES, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
    }
    _hasImage[i] = false;
    _imageIds[i] = "";
  }

  // Clean up any abandoned partial upload from a previous interrupted transfer
  if (LittleFS.exists(BG_UPLOAD_TMP_PATH)) {
    LittleFS.remove(BG_UPLOAD_TMP_PATH);
  }

  loadMetadata();
  for (int page = 1; page <= RMC_IMAGE_MAX_PAGES; ++page) {
    loadPageFromLittleFs(page);
  }
  return true;
}

bool ImageManager::hasPageImage(int pageIndex) const {
  if (pageIndex < 1 || pageIndex > RMC_IMAGE_MAX_PAGES) return false;
  return _hasImage[pageIndex - 1] && _pageBuffers[pageIndex - 1] != nullptr;
}

const uint16_t* ImageManager::getPageBuffer(int pageIndex) const {
  if (!hasPageImage(pageIndex)) return nullptr;
  return _pageBuffers[pageIndex - 1];
}

String ImageManager::getPageImageId(int pageIndex) const {
  if (pageIndex < 1 || pageIndex > RMC_IMAGE_MAX_PAGES) return "";
  return _hasImage[pageIndex - 1] ? _imageIds[pageIndex - 1] : "";
}

bool ImageManager::loadMetadata() {
  if (!LittleFS.exists(BG_META_PATH)) return false;
  File f = LittleFS.open(BG_META_PATH, "r");
  if (!f) return false;
  String raw = f.readString();
  f.close();

  JsonDocument doc;
  if (deserializeJson(doc, raw) != DeserializationError::Ok) return false;
  JsonArray ids = doc["pageImageIds"].as<JsonArray>();
  if (!ids.isNull()) {
    for (int i = 0; i < RMC_IMAGE_MAX_PAGES && i < static_cast<int>(ids.size()); ++i) {
      _imageIds[i] = ids[i] | "";
    }
  }
  return true;
}

bool ImageManager::saveMetadata() {
  JsonDocument doc;
  JsonArray ids = doc["pageImageIds"].to<JsonArray>();
  for (int i = 0; i < RMC_IMAGE_MAX_PAGES; ++i) {
    ids.add(_hasImage[i] ? _imageIds[i] : "");
  }

  File f = LittleFS.open(BG_META_TMP_PATH, "w");
  if (!f) return false;
  serializeJson(doc, f);
  f.close();

  LittleFS.remove(BG_META_PATH);
  return LittleFS.rename(BG_META_TMP_PATH, BG_META_PATH);
}

bool ImageManager::loadPageFromLittleFs(int pageIndex) {
  if (pageIndex < 1 || pageIndex > RMC_IMAGE_MAX_PAGES) return false;
  int idx = pageIndex - 1;
  if (!_pageBuffers[idx]) return false;

  String path = getPagePath(pageIndex);
  if (!LittleFS.exists(path)) {
    _hasImage[idx] = false;
    return false;
  }

  File f = LittleFS.open(path, "r");
  if (!f || f.size() != RMC_IMAGE_BYTES) {
    if (f) f.close();
    _hasImage[idx] = false;
    return false;
  }

  size_t readBytes = f.read(reinterpret_cast<uint8_t*>(_pageBuffers[idx]), RMC_IMAGE_BYTES);
  f.close();
  _hasImage[idx] = (readBytes == RMC_IMAGE_BYTES);
  return _hasImage[idx];
}

void ImageManager::abortUpload() {
  if (_uploadFile) {
    _uploadFile.close();
  }
  _uploadActive = false;
  _uploadPageIndex = 0;
  _uploadWrittenBytes = 0;
  _uploadRunningCrc = 0xFFFFFFFF;
  if (LittleFS.exists(BG_UPLOAD_TMP_PATH)) {
    LittleFS.remove(BG_UPLOAD_TMP_PATH);
  }
}

bool ImageManager::beginUpload(
    int pageIndex,
    const String& imageId,
    uint32_t totalBytes,
    uint32_t expectedCrc32,
    String& errorOut) {
  abortUpload();

  if (pageIndex < 1 || pageIndex > RMC_IMAGE_MAX_PAGES) {
    errorOut = "Invalid pageIndex (expected 1..3)";
    return false;
  }
  if (totalBytes != RMC_IMAGE_BYTES) {
    errorOut = "Invalid totalBytes (expected 259200 for 360x360 RGB565)";
    return false;
  }

  _uploadFile = LittleFS.open(BG_UPLOAD_TMP_PATH, "w");
  if (!_uploadFile) {
    errorOut = "Failed to open temporary image upload file";
    return false;
  }

  _uploadActive = true;
  _uploadPageIndex = pageIndex;
  _uploadImageId = imageId;
  _uploadExpectedBytes = totalBytes;
  _uploadExpectedCrc32 = expectedCrc32;
  _uploadWrittenBytes = 0;
  _uploadRunningCrc = 0xFFFFFFFF;
  return true;
}

bool ImageManager::writeChunk(
    int pageIndex,
    uint32_t chunkIndex,
    const char* base64Data,
    String& errorOut) {
  (void)chunkIndex;
  if (!_uploadActive || pageIndex != _uploadPageIndex || !_uploadFile) {
    errorOut = "No active image upload session for this page";
    return false;
  }
  if (!base64Data || base64Data[0] == '\0') {
    errorOut = "Empty image chunk payload";
    return false;
  }

  static uint8_t decodeBuf[8192];
  size_t decodedLen = decodeBase64(base64Data, decodeBuf, sizeof(decodeBuf));
  if (decodedLen == 0) {
    abortUpload();
    errorOut = "Base64 decode returned 0 bytes";
    return false;
  }

  if (_uploadWrittenBytes + decodedLen > _uploadExpectedBytes) {
    abortUpload();
    errorOut = "Image upload exceeded expected byte length";
    return false;
  }

  size_t written = _uploadFile.write(decodeBuf, decodedLen);
  if (written != decodedLen) {
    abortUpload();
    errorOut = "LittleFS write failure during image upload (existing image preserved)";
    return false;
  }

  _uploadRunningCrc = crc32Update(_uploadRunningCrc, decodeBuf, decodedLen);
  _uploadWrittenBytes += static_cast<uint32_t>(decodedLen);
  return true;
}

bool ImageManager::finishUpload(
    int pageIndex,
    const String& imageId,
    uint32_t expectedCrc32,
    String& errorOut) {
  if (!_uploadActive || pageIndex != _uploadPageIndex || !_uploadFile) {
    errorOut = "No active image upload session to finalize";
    return false;
  }

  _uploadFile.close();
  uint32_t finalCrc = _uploadRunningCrc ^ 0xFFFFFFFFUL;
  uint32_t written = _uploadWrittenBytes;
  _uploadActive = false;

  if (written != _uploadExpectedBytes) {
    LittleFS.remove(BG_UPLOAD_TMP_PATH);
    errorOut = "Incomplete image upload byte count (existing image preserved)";
    return false;
  }
  if (finalCrc != expectedCrc32 || finalCrc != _uploadExpectedCrc32) {
    LittleFS.remove(BG_UPLOAD_TMP_PATH);
    errorOut = "Image CRC32 checksum mismatch (existing image preserved)";
    return false;
  }

  // Atomic swap: replace target page image ONLY after full verification succeeded
  String targetPath = getPagePath(pageIndex);
  String backupPath = targetPath + ".bak";
  if (LittleFS.exists(targetPath)) {
    LittleFS.remove(backupPath);
    LittleFS.rename(targetPath, backupPath);
  }

  if (!LittleFS.rename(BG_UPLOAD_TMP_PATH, targetPath)) {
    if (LittleFS.exists(backupPath)) {
      LittleFS.rename(backupPath, targetPath);
    }
    LittleFS.remove(BG_UPLOAD_TMP_PATH);
    errorOut = "Failed to commit verified image atomically (rolled back)";
    return false;
  }

  if (LittleFS.exists(backupPath)) {
    LittleFS.remove(backupPath);
  }

  int idx = pageIndex - 1;
  _imageIds[idx] = imageId.length() > 0 ? imageId : _uploadImageId;
  loadPageFromLittleFs(pageIndex);
  saveMetadata();
  return true;
}

bool ImageManager::clearPageImage(int pageIndex, String& errorOut) {
  if (pageIndex < 1 || pageIndex > RMC_IMAGE_MAX_PAGES) {
    errorOut = "Invalid pageIndex (expected 1..3)";
    return false;
  }
  int idx = pageIndex - 1;
  String targetPath = getPagePath(pageIndex);
  if (LittleFS.exists(targetPath)) {
    LittleFS.remove(targetPath);
  }
  _hasImage[idx] = false;
  _imageIds[idx] = "";
  saveMetadata();
  return true;
}

void ImageManager::clearAllImages() {
  abortUpload();
  String err;
  for (int p = 1; p <= RMC_IMAGE_MAX_PAGES; ++p) {
    clearPageImage(p, err);
  }
}
