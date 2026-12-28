#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <vector>

struct FirmwareMacroStep {
  enum Type { TAP, COMBO, DELAY } type;
  uint8_t hidUsageId;
  uint8_t modifiers;
  uint16_t delayMs;
};

enum FirmwareZoneStyle : uint8_t {
  ZONE_STYLE_INVISIBLE = 0,
  ZONE_STYLE_OUTLINE   = 1,
  ZONE_STYLE_TINTED    = 2,
  ZONE_STYLE_SOLID     = 3,
};

struct FirmwareButton {
  int slotIndex = 0;
  String label;
  uint16_t color565 = 0x18E3;
  bool enabled = true;
  String macroId;
  String executionMode; // "DEVICE_HID" | "PC_AGENT" | "HYBRID"
  bool hasRect = false;
  int16_t x = 0;
  int16_t y = 0;
  int16_t w = 64;
  int16_t h = 64;
  uint8_t zoneStyle = ZONE_STYLE_INVISIBLE;
  bool touchFeedback = true;
  bool showLabel = false;
  std::vector<FirmwareMacroStep> steps;
};

struct FirmwarePageConfig {
  int slotIndex = 1; // 1, 2, 3
  String name;
  String layout = "RADIAL_6_CENTER"; // "RADIAL_4_CENTER" | "RADIAL_6_CENTER" | "RADIAL_8_CENTER" | "CUSTOM_ZONES"
  uint16_t backgroundColor565 = 0x0842;
  String backgroundImageId;
  std::vector<FirmwareButton> buttons;
};

struct FirmwareDeviceConfig {
  String schemaVersion;
  String profileId;
  String profileName;
  String layout; // Active page layout
  uint16_t backgroundColor565 = 0x0842;
  String backgroundImageId;
  int activePageIndex = 1; // 1..3
  bool circularTransition = true; // true = CIRCULAR, false = STOP_AT_ENDS
  std::vector<FirmwareButton> buttons; // Active page buttons mirror
  std::vector<FirmwarePageConfig> pages;
  bool testMode = false;
  uint8_t mouseCursorSpeed = 2;
  uint16_t pomodoroFocusMin = 25;
  uint16_t pomodoroBreakMin = 5;
  bool loadedFromStorage = false;
};

class ConfigManager {
public:
  bool begin();
  bool loadFromStorage();
  bool applyAndSave(const JsonObjectConst& configObj, String& errorOut);
  bool resetStoredConfig(String& errorOut);
  bool switchActivePage(int direction); // +1 = next, -1 = prev

  const FirmwareDeviceConfig& getCurrent() const { return _current; }
  String getRawConfigJson() const { return _rawJson; }
  bool hasStoredConfig() const { return _current.loadedFromStorage; }
  static uint16_t hexToRgb565(const char* hex);

private:
  FirmwareDeviceConfig _current;
  String _rawJson;

  bool parseConfigJson(const String& jsonStr, FirmwareDeviceConfig& outCfg, String& errorOut);
  static uint8_t parseZoneStyle(const char* styleStr);
  static void parseButtonsArray(const JsonArrayConst& arr, std::vector<FirmwareButton>& outBtns);
  static void syncActivePageMirror(FirmwareDeviceConfig& cfg);
  void loadFallbackDefaults();
};
