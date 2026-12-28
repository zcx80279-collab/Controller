#pragma once

#include <Arduino.h>
#include <FS.h>
#include <LittleFS.h>

// Slots 1..3: macro page backgrounds. Slot 4: timer picture. Slot 5: calendar dashboard.
#define RMC_IMAGE_MAX_PAGES 5
#define RMC_IMAGE_TIMER_SLOT 4
#define RMC_IMAGE_CALENDAR_SLOT 5
#define RMC_IMAGE_BYTES     (360 * 360 * 2) // 259,200 bytes RGB565

class ImageManager {
public:
  bool begin();
  bool hasPageImage(int pageIndex) const;
  const uint16_t* getPageBuffer(int pageIndex) const;
  String getPageImageId(int pageIndex) const;

  // Atomic chunked upload: writes ONLY to /bg_upload.tmp and commits after length + CRC32 match.
  // Existing page images and config.json are never modified if transfer fails or disconnects.
  bool beginUpload(int pageIndex, const String& imageId, uint32_t totalBytes, uint32_t expectedCrc32, String& errorOut);
  bool writeChunk(int pageIndex, uint32_t chunkIndex, const char* base64Data, String& errorOut);
  bool finishUpload(int pageIndex, const String& imageId, uint32_t expectedCrc32, String& errorOut);
  void abortUpload();

  bool clearPageImage(int pageIndex, String& errorOut);
  void clearAllImages();

  static uint32_t crc32Update(uint32_t crc, const uint8_t* data, size_t len);

private:
  uint16_t* _pageBuffers[RMC_IMAGE_MAX_PAGES] = {};
  bool _hasImage[RMC_IMAGE_MAX_PAGES] = {};
  String _imageIds[RMC_IMAGE_MAX_PAGES];

  // Active upload state
  bool _uploadActive = false;
  int _uploadPageIndex = 0;
  String _uploadImageId;
  uint32_t _uploadExpectedBytes = 0;
  uint32_t _uploadExpectedCrc32 = 0;
  uint32_t _uploadWrittenBytes = 0;
  uint32_t _uploadRunningCrc = 0xFFFFFFFF;
  File _uploadFile;

  bool loadPageFromLittleFs(int pageIndex);
  bool loadMetadata();
  bool saveMetadata();
  static String getPagePath(int pageIndex);
  static size_t decodeBase64(const char* input, uint8_t* outBuf, size_t outMaxLen);
};
